// C4.6b : les serveurs du catalogue où le titulaire se connecte lui-même (OAuth, client enregistré pour lui), leurs jetons
// gardés chiffrés et renouvelés, une connexion retirée qui se rebranche, Stripe en lecture seulement, et le plafond du mois.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lireConfig } from "../commun/config";
import { CATALOGUE } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

const outil = async (jeton: string, nom: string, entree: unknown) =>
  ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[];

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const regler = (d: Json) => env.FAUX.fetch("https://x/__taches", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

/** Brancher le serveur des tâches : le lien de l'éditeur, puis le retour avec le code. */
async function connecter(jeton: string) {
  const { statut, corps } = await appel("/outils", jeton, { id: "essai-oauth" });
  expect(statut).toBe(200);
  const u = new URL(corps.url);
  return { u, retour: () => appel("/outils/retour", jeton, { code: "code-taches", etat: u.searchParams.get("state") }) };
}

describe("se connecter à un serveur du catalogue (C4.6b)", () => {
  it("le lien de l'éditeur, un client enregistré pour le titulaire, PKCE ; au retour, la liste lue avec le jeton", async () => {
    const { jeton, titulaire } = await inscrire("c46b-connexion@exemple.fr");
    const { u, retour } = await connecter(jeton);
    expect(u.origin + u.pathname).toBe("https://auth.taches.example/autoriser");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-taches-1",
      redirect_uri: "https://app.megga.ai/api/clone/outils",
      code_challenge_method: "S256",
      resource: "https://mcp.taches.example/mcp",
      scope: "lire ecrire",
    });
    expect(u.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Rien du titulaire ne part à l'enregistrement : ni son nom, ni son adresse.
    const enregistrement = (await journal()).find((x) => x.chemin === "/enregistrer")!;
    expect(enregistrement.corps).not.toMatch(/Camille|exemple\.fr/);
    // Stripe en lecture : un outil hors de la liste retenue (payer) n'arrive jamais.
    expect((await retour()).corps).toEqual({ outils: 2 });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "essai-oauth")).toMatchObject({ etat: "actif", outils: 2 });
    // Les jetons gardés chiffrés : jamais en clair dans la base.
    const brut = await dans(titulaire, async (m) => JSON.stringify(m.sql("SELECT * FROM serveurs")) + JSON.stringify(m.sql("SELECT * FROM reglages")));
    expect(brut).not.toMatch(/jeton-taches|renouv-taches|client-taches/);
    // PKCE : le vérificateur envoyé à l'échange est bien celui du défi montré à l'éditeur.
    const echange = new URLSearchParams((await journal()).find((x) => x.chemin === "/jetons")!.corps);
    const defi = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(echange.get("code_verifier")!)))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(defi).toBe(u.searchParams.get("code_challenge"));
    // Le retour est à usage unique.
    expect((await retour()).statut).toBe(400);
    const [a] = await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" });
    expect(a).toMatchObject({ decision: "lu" });
  });

  it("un jeton expiré est renouvelé ; une connexion retirée chez l'éditeur se rebranche", async () => {
    const { jeton, titulaire } = await inscrire("c46b-renouveler@exemple.fr");
    await regler({ expire: 1 });
    const { retour } = await connecter(jeton);
    await retour();
    await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" });
    expect((await journal()).filter((x) => x.chemin === "/jetons").map((x) => new URLSearchParams(x.corps).get("grant_type"))).toEqual(["authorization_code", "refresh_token"]);
    // Le renouvellement refusé : le serveur à rebrancher, le titulaire prévenu, plus rien n'est offert.
    await regler({ refus: true });
    await dans(titulaire, async (m) => {
      const [l] = m.sql<{ connexion_c: string }>("SELECT connexion_c FROM serveurs WHERE id = 'essai-oauth'");
      const x = JSON.parse(await m.d(l.connexion_c, "serveurs:connexion"));
      x.jetons.expire = 0;
      m.sql("UPDATE serveurs SET connexion_c = ? WHERE id = 'essai-oauth'", await m.c(JSON.stringify(x), "serveurs:connexion"));
    });
    const resume = await appel("/messages", jeton, { texte: `OUTIL t_essai-oauth__lire_taches ${JSON.stringify({ filtre: "urgent" })}` });
    expect((resume.corps as Json).actions[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "essai-oauth")).toMatchObject({ etat: "a_rebrancher" });
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).toContain("Tâches d'essai : la connexion est à refaire.");
    // Rebrancher : un nouveau lien, la liste figée garde sa place.
    await regler({ refus: false });
    const encore = await connecter(jeton);
    expect((await encore.retour()).corps).toEqual({ outils: 2 });
    // Un client neuf : l'ancien a pu être retiré chez l'éditeur.
    expect(encore.u.searchParams.get("client_id")).toBe("client-taches-2");
    expect((await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" }))[0]).toMatchObject({ decision: "lu" });
  });

  it("un jeton refusé en cours de route : renouvelé une fois, l'appel refait ; un accès interdit reste une erreur ordinaire", async () => {
    const { jeton } = await inscrire("c46b-refuse@exemple.fr");
    const { retour } = await connecter(jeton);
    await retour();
    await regler({ revoque1: true });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" }))[0]).toMatchObject({ decision: "lu" });
    expect((await journal()).filter((x) => x.chemin === "/jetons").map((x) => new URLSearchParams(x.corps).get("grant_type"))).toEqual(["refresh_token"]);
    await regler({ interdit: true });
    expect((await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" }))[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "essai-oauth")).toMatchObject({ etat: "actif" });
    expect((await appel("/notifications", jeton)).corps).toEqual([]);
    // Un appel proposé puis validé, refusé par le serveur : une erreur lisible, jamais une erreur interne.
    await regler({ interdit: false });
    const [p] = await outil(jeton, "t_essai-oauth__creer_tache", { titre: "urgent" });
    expect(p).toMatchObject({ decision: "proposer" });
    await regler({ interdit: true });
    expect(await appel(`/a-valider/${p.aValider}`, jeton, { decision: "oui" })).toMatchObject({ statut: 400, corps: { erreur: "serveur d'outils : accès interdit" } });
  });

  it("une connexion perdue ne compte pas dans le plafond ; le niveau strict arrête aussi le retour", async () => {
    const { jeton, titulaire } = await inscrire("c46b-perdue@exemple.fr");
    const { retour } = await connecter(jeton);
    await retour();
    await regler({ revoque1: true, refus: true });
    expect((await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" }))[0]).toMatchObject({ decision: "refuser" });
    expect(await dans(titulaire, async (m) => m.reglage(`tiers_mois:${new Date().toISOString().slice(0, 7)}`))).toBeNull();
    await regler({ revoque1: false, refus: false });
    const encore = await connecter(jeton);
    await dans(titulaire, async (m) => {
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    expect((await encore.retour()).statut).toBe(400);
  });

  it("un second lien remplace le premier, pour le même serveur", async () => {
    const { jeton } = await inscrire("c46b-deux-liens@exemple.fr");
    const premier = await connecter(jeton);
    const second = await connecter(jeton);
    expect((await premier.retour()).statut).toBe(400);
    expect((await second.retour()).corps).toEqual({ outils: 2 });
  });

  it("une connexion ailleurs que chez l'éditeur est refusée, avant tout enregistrement", async () => {
    const { jeton } = await inscrire("c46b-ailleurs@exemple.fr");
    await regler({ ailleurs: true });
    const r = await appel("/outils", jeton, { id: "essai-oauth" });
    expect(r).toMatchObject({ statut: 400, corps: { erreur: "serveur d'outils : connexion refusée" } });
    expect((await journal()).some((x) => x.hote.includes("pirate"))).toBe(false);
  });

  it("le plafond du mois selon l'offre : au-delà, rien ne part", async () => {
    const { jeton, titulaire } = await inscrire("c46b-plafond@exemple.fr");
    const { retour } = await connecter(jeton);
    await retour();
    const mois = `tiers_mois:${new Date().toISOString().slice(0, 7)}`;
    await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" });
    expect(await dans(titulaire, async (m) => m.reglage(mois))).toBe("1");
    await dans(titulaire, async (m) => m.poser(mois, 50));
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const [a] = await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" });
    expect(a).toMatchObject({ decision: "refuser" });
    expect((await journal()).some((x) => x.hote === "mcp.taches.example")).toBe(false);
    // Plus : 500 par mois.
    await dans(titulaire, async (m) => m.poser("offre", "plus"));
    expect((await outil(jeton, "t_essai-oauth__lire_taches", { filtre: "urgent" }))[0]).toMatchObject({ decision: "lu" });
    expect(await dans(titulaire, async (m) => m.reglage(mois))).toBe("51");
  });

  it("niveau strict : aucune connexion", async () => {
    const { jeton, titulaire } = await inscrire("c46b-strict@exemple.fr");
    await dans(titulaire, async (m) => {
      const c = m.config();
      m.poserConfig(lireConfig({ ...c, clone: { ...c.clone, niveau: "strict" } }));
    });
    expect((await appel("/outils", jeton, { id: "essai-oauth" })).statut).toBe(400);
  });

  it("le catalogue de Julien : sept serveurs officiels, en HTTPS, tous à connecter ; Stripe en lecture seulement", () => {
    expect(CATALOGUE.map((c) => c.id)).toEqual(["notion", "linear", "airtable", "clickup", "calcom", "stripe", "atlassian"]);
    expect(CATALOGUE.every((c) => c.oauth && c.url.startsWith("https://mcp."))).toBe(true);
    const stripe = CATALOGUE.find((c) => c.id === "stripe")!;
    expect(stripe.seulement?.every((n) => stripe.genres?.[n] === "lire")).toBe(true);
    expect(stripe.seulement).not.toContain("send_money");
    // Chaque serveur de connexion épinglé ; Airtable sans le droit de changer la structure d'une base.
    expect(CATALOGUE.every((c) => c.connexion?.startsWith("https://"))).toBe(true);
    expect(CATALOGUE.find((c) => c.id === "airtable")!.portees).not.toMatch(/schema\.bases:write/);
  });
});
