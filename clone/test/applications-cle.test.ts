// Sous-lot 26.4 : les applications à clé d'API (docs/clone-agent/27-applications-a-cle.md). La clé collée dans la fenêtre
// de l'app est vérifiée par l'application, gardée chiffrée dans l'instance, relue pour un seul appel ; chaque action passe
// par le même sas que les autres outils tiers (genre, plancher, liste figée, plafond). Stripe en lecture seule ; Notion, ses
// lectures seules, le reste proposé. Les intégrations tournent dans le Worker d'applications de la famille « a », face à de
// faux Stripe et Notion (test/faux-modeles.js).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { clesPermises, type OutilGarde } from "../src/titulaire/tiers";

type Json = Record<string, any>;

const STRIPE = { secret_text: "rk_test_cle-essai-stripe" };
const NOTION = { accessToken: "ntn_cle-essai-notion" };

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const outil = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const outilsDe = async (titulaire: string, id: string) => dans(titulaire, async (m) => JSON.parse(String(m.sql("SELECT outils FROM serveurs WHERE id = ?", id)[0].outils)) as OutilGarde[]);

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("brancher une application à clé (26.4)", () => {
  it("Stripe : la clé vérifiée chez Stripe, gardée chiffrée, jamais rendue ; seulement les lectures", async () => {
    const { jeton, titulaire } = await inscrire("cle-stripe@exemple.fr");
    const avant = ((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe");
    expect(avant).toEqual({ id: "k-stripe", nom: "Stripe", etat: "non_branche", outils: 0, champs: ["secret_text"] });
    const r = await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    expect(r.statut).toBe(201);
    expect(r.corps.outils).toBeGreaterThan(20);
    // La vérification est partie chez Stripe.
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(true);
    const liste = (await appel("/outils", jeton)).corps as Json[];
    expect(liste.find((x) => x.id === "k-stripe")).toMatchObject({ etat: "actif", outils: r.corps.outils });
    expect(JSON.stringify(liste)).not.toContain(STRIPE.secret_text);
    // Gardée chiffrée : nulle part en clair dans l'instance.
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain("cle-essai-stripe");
    // Lecture seule : aucune action qui crée, rembourse, annule ou paie n'arrive au modèle ; un moyen de paiement non plus.
    const outils = await outilsDe(titulaire, "k-stripe");
    expect(outils.every((o) => o.genre === "lire")).toBe(true);
    const noms = outils.map((o) => o.nom);
    expect(noms).toEqual(expect.arrayContaining(["list_customers", "get_invoice", "list_invoices", "search_customers"]));
    expect(noms.some((n) => /create|update|refund|cancel|confirm|capture|payment_method|custom_api_call/.test(n))).toBe(false);
    // Le plancher de MEGGA garde aussi hors du modèle des lectures sensibles d'argent : le solde, les remboursements, les
    // virements, les moyens de paiement.
    expect(noms.some((n) => /balance|refund|payout|transfer|charge/.test(n))).toBe(false);
  });

  it("une clé refusée par l'application : rien n'est gardé, et la clé ne revient jamais dans l'erreur", async () => {
    const { jeton, titulaire } = await inscrire("cle-refusee@exemple.fr");
    const r = await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: "rk_test_mauvaise-cle-123" } });
    expect(r.statut).toBe(400);
    expect(JSON.stringify(r.corps)).not.toContain("mauvaise");
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Une clé mal formée, un champ de trop, une application inconnue : refusés avant tout appel.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { secret_text: "court" } })).statut).toBe(400);
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: { ...STRIPE, autre: "rk_test_xxxxxxxx" } })).statut).toBe(400);
    expect((await appel("/applications/cle", jeton, { application: "inconnue", cle: STRIPE })).statut).toBe(400);
    expect((await journal()).some((x) => x.hote === "api.stripe.com")).toBe(false);
  });

  it("une application déjà branchée ne se rebranche pas par-dessus", async () => {
    const { jeton } = await inscrire("cle-deux-fois@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(400);
  });

  it("l'interrupteur de la voie : fermé, en essai pour certains titulaires, ouvert", () => {
    expect(clesPermises({}, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "ferme" }, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "essai", APPLICATIONS_CLE_TITULAIRES: "t_2, t_1" }, "t_1")).toBe(true);
    expect(clesPermises({ APPLICATIONS_CLE: "essai", APPLICATIONS_CLE_TITULAIRES: "t_2" }, "t_1")).toBe(false);
    expect(clesPermises({ APPLICATIONS_CLE: "ouvert" }, "t_1")).toBe(true);
  });
});

describe("dans le sas", () => {
  it("Stripe : une lecture part seule, avec la clé du titulaire, et son résultat revient comme une donnée", async () => {
    const { jeton } = await inscrire("cle-stripe-lire@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = await outil(jeton, "t_k-stripe__list_customers", { limit: 5 });
    expect(r.actions[0]).toMatchObject({ decision: "lu" });
    expect((await journal()).some((x) => x.hote === "api.stripe.com" && x.chemin === "/v1/customers")).toBe(true);
    // Le résultat est arrivé au modèle (le second appel au faux modèle le porte), jamais la clé.
    const auModele = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join();
    expect(auModele).toContain("cus_ESSAI1");
    expect(auModele).not.toContain("cle-essai-stripe");
  });

  it("Notion : une recherche part seule ; une écriture est proposée, rien ne part ; une destruction aussi", async () => {
    const { jeton, titulaire } = await inscrire("cle-notion@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "notion", cle: NOTION })).statut).toBe(201);
    const outils = await outilsDe(titulaire, "k-notion");
    const genre = (n: string) => outils.find((o) => o.nom === n)?.genre;
    expect(genre("notion_search")).toBe("lire");
    expect(genre("notion_get_page")).toBe("lire");
    expect(genre("notion_create_page")).toBe("engager");
    expect(genre("notion_delete_block")).toBe("engager");
    // Les actions écrites pour un écran (listes lues chez l'éditeur) ne sont pas offertes : seulement celles pour un agent.
    expect(outils.some((o) => o.nom === "createPage" || o.nom === "custom_api_call")).toBe(false);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_k-notion__notion_search", { query: "ventes" })).actions[0]).toMatchObject({ decision: "lu" });
    const recherche = (await journal()).find((x) => x.hote === "api.notion.com" && x.chemin === "/v1/search");
    expect(JSON.parse(recherche!.corps)).toMatchObject({ query: "ventes" });
    // Le résultat arrive au modèle comme une donnée, ses noms masqués par la passerelle comme tout texte venu d'ailleurs.
    const auModele = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join();
    expect(auModele).toContain("p_ventes");
    expect(auModele).not.toContain("Ventes Genève");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await outil(jeton, "t_k-notion__notion_create_page", { parent_page_id: "p_ventes", title: "Bilan" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await outil(jeton, "t_k-notion__notion_delete_block", { block_id: "b1" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await journal()).some((x) => x.hote === "api.notion.com")).toBe(false);
  });

  it("une clé retirée chez l'éditeur : l'application à rebrancher, la clé oubliée, le titulaire prévenu ; rebranchée, elle repart", async () => {
    const { jeton, titulaire } = await inscrire("cle-retiree@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await regler({ retiree: true });
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0]).toMatchObject({ decision: "refuser" });
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe")).toMatchObject({ etat: "a_rebrancher" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT connexion_c FROM serveurs WHERE id = 'k-stripe'")[0].connexion_c)).toBeNull();
    expect(((await appel("/notifications", jeton)).corps as Json[]).map((n) => n.texte)).toContain("Stripe : la connexion est à refaire.");
    await regler({ retiree: false });
    expect((await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE })).statut).toBe(201);
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0]).toMatchObject({ decision: "lu" });
  });

  it("une panne chez l'éditeur pendant l'appel : rien n'est dit fait", async () => {
    const { jeton } = await inscrire("cle-panne@exemple.fr");
    await appel("/applications/cle", jeton, { application: "stripe", cle: STRIPE });
    await regler({ panne: true });
    expect((await outil(jeton, "t_k-stripe__list_customers", {})).actions[0].decision).not.toBe("lu");
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-stripe")).toMatchObject({ etat: "actif" });
  });

  it("retirer : la ligne et la clé partent ensemble", async () => {
    const { jeton, titulaire } = await inscrire("cle-retirer@exemple.fr");
    await appel("/applications/cle", jeton, { application: "notion", cle: NOTION });
    expect((await appel("/outils/retirer", jeton, { id: "k-notion" })).statut).toBe(200);
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    expect(((await appel("/outils", jeton)).corps as Json[]).find((x) => x.id === "k-notion")).toMatchObject({ etat: "non_branche" });
  });

  it("la carte qui propose de connecter une application à clé ouvre la fenêtre de la clé", async () => {
    const { jeton } = await inscrire("cle-carte@exemple.fr");
    const r = await outil(jeton, "proposer_connexion", { service: "k-notion" });
    expect(r.cartes ?? r.actions).toBeDefined();
    expect(JSON.stringify(r)).toContain('"parCle":true');
  });
});

describe("le Worker d'applications", () => {
  it("garde les avis de licence des intégrations qu'il porte", async () => {
    const licences = await (env as unknown as { APPLICATIONS_ESSAI: { licences(): Promise<string> } }).APPLICATIONS_ESSAI.licences();
    expect(licences).toContain("Copyright (c) 2020-2024 Activepieces Inc.");
    expect(licences).toContain("@notionhq/client");
  });
});
