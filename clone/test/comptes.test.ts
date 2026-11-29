// Le branchement des comptes Google par le titulaire lui-même (lot C2.2) : le lien de consentement (état à usage unique,
// PKCE), le retour échangé par le relais, les jetons chiffrés dans l'instance, l'accès décoché, un autre compte, le
// débranchement et l'effacement qui retirent l'autorisation chez Google. Google est le faux fournisseur (faux-modeles.js).

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

async function journal() {
  return (await (await env.FAUX.fetch("https://x/__journal")).json()) as { par: string; hote: string; chemin: string; corps: string }[];
}
const versGoogle = async () => (await journal()).filter((x) => x.hote === "oauth2.google.example");

/** Le lien de consentement pour un service, et son état. */
async function lien(jeton: string, service: string) {
  const r = await appel("/comptes/lien", jeton, { service });
  expect(r.statut).toBe(200);
  const u = new URL(r.corps.url);
  return { u, etat: u.searchParams.get("state")! };
}

const b64url = (o: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les comptes Google", () => {
  it("se branchent par le titulaire lui-même : lien, retour, jetons chiffrés, un état à usage unique", async () => {
    const { jeton, titulaire } = await inscrire("comptes1@exemple.fr");
    const { u, etat } = await lien(jeton, "gmail");
    expect(u.origin + u.pathname).toBe("https://accounts.google.example/o/oauth2/v2/auth");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: "client-essai.apps.googleusercontent.com",
      redirect_uri: "https://app.megga.ai/api/clone/google",
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/gmail.readonly",
      access_type: "offline",
      code_challenge_method: "S256",
    });
    // Rien de personnel dans l'adresse ; ni la porte ni l'instance n'ont appelé l'extérieur (seul le relais le peut).
    expect(u.toString()).not.toMatch(/comptes1|Camille/);
    expect(await (await env.GARDE.fetch("https://x/__journal")).json()).toEqual([]);

    // Un état faux ne vaut rien (et n'use pas le vrai) ; le bon, une seule fois ; un lien plus ancien, remplacé, plus jamais.
    const { etat: etat2, u: u2 } = await lien(jeton, "gmail");
    expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: "x".repeat(43) })).statut).toBe(400);
    expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat })).statut).toBe(400);
    const r = await appel("/comptes/retour", jeton, { code: "code-gmail", etat: etat2 });
    expect(r.corps).toEqual({ services: ["gmail"] });
    expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: etat2 })).statut).toBe(400);

    // PKCE : le vérificateur envoyé à Google répond au défi du lien.
    const [echange] = (await versGoogle()).filter((x) => x.chemin === "/token");
    const verificateur = new URLSearchParams(echange.corps).get("code_verifier")!;
    expect(b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificateur)))).toBe(u2.searchParams.get("code_challenge"));

    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([{ service: "gmail", etat: "branche", compte: "camille@gmail.example", agir: false }]);
    expect((await appel("/comptes/lien", jeton, { service: "gmail" })).statut).toBe(400); // déjà branché
    // Les jetons, chiffrés en base ; l'export dit ce qui est branché, sans jeton.
    const brut = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, e) => JSON.stringify(e.storage.sql.exec("SELECT * FROM comptes").toArray()));
    expect(brut).not.toMatch(/rt-gmail|at-code|camille@/);
    const ex = (await appel("/export", jeton)).corps as Json;
    expect(ex.comptes).toEqual([{ service: "gmail", etat: "branche", compte: "camille@gmail.example", agir: false }]);
    expect(JSON.stringify(ex)).not.toMatch(/rt-gmail|at-code/);
  });

  it("l'agenda après Gmail : la même autorisation grandit, et le jeton de longue durée est gardé", async () => {
    const { jeton } = await inscrire("comptes2@exemple.fr");
    let { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    ({ etat } = await lien(jeton, "google_agenda"));
    expect((await appel("/comptes/retour", jeton, { code: "code-agenda", etat })).corps).toEqual({ services: ["gmail", "google_agenda"] });
    // Débrancher retire l'autorisation chez Google avec le jeton de longue durée du premier branchement.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).corps).toEqual({ revoque: true });
    const [revocation] = await versGoogle();
    expect(revocation.chemin).toBe("/revoke");
    expect(new URLSearchParams(revocation.corps).get("token")).toBe("rt-gmail");
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).statut).toBe(400);
  });

  it("refuse un accès décoché, un autre compte Google, un lien expiré ; retire chez Google ce qui ne sert pas", async () => {
    const { jeton, titulaire } = await inscrire("comptes3@exemple.fr");
    let { etat } = await lien(jeton, "gmail");
    expect((await appel("/comptes/retour", jeton, { code: "code-sans-acces", etat })).corps.erreur).toMatch(/pas été accordé/);
    expect(new URLSearchParams((await versGoogle()).find((x) => x.chemin === "/revoke")!.corps).get("token")).toBe("rt-rien");
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);

    ({ etat } = await lien(jeton, "gmail"));
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    ({ etat } = await lien(jeton, "google_agenda"));
    expect((await appel("/comptes/retour", jeton, { code: "code-autre-compte", etat })).corps.erreur).toMatch(/autre compte Google/);
    expect(new URLSearchParams((await versGoogle()).find((x) => x.chemin === "/revoke")!.corps).get("token")).toBe("rt-autre");
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([{ service: "gmail", etat: "branche", compte: "camille@gmail.example", agir: false }]);

    // Un lien de plus de 10 minutes.
    ({ etat } = await lien(jeton, "google_agenda"));
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, e) => {
      const a = JSON.parse(String(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'google_attente'").one().valeur));
      e.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'google_attente'", JSON.stringify({ ...a, expire: Date.now() - 1 }));
    });
    expect((await appel("/comptes/retour", jeton, { code: "code-agenda", etat })).corps.erreur).toMatch(/expiré/);
    expect((await appel("/comptes/lien", jeton, { service: "outlook" })).statut).toBe(400);
  });

  it("pendant l'accueil : la durée jusqu'au premier compte est notée, et l'agent ne repropose pas un compte branché", async () => {
    const { jeton, titulaire } = await inscrire("comptes4@exemple.fr");
    const { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    const r = (await appel("/accueil", jeton, { message: "Mes factures partent de mon Gmail." })).corps;
    expect(r.cartes).toEqual([]);
    const compteurs = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, e) =>
      Object.fromEntries(e.storage.sql.exec("SELECT nom, valeur FROM compteurs").toArray().map((c) => [c.nom, c.valeur])));
    expect(compteurs).toMatchObject({ branchement_gmail: 1, accueil_compte_s: expect.any(Number) });
  });

  it("ne garde que ce que Google accorde encore : un accès retiré chez Google ne revient pas", async () => {
    const { jeton } = await inscrire("comptes6@exemple.fr");
    let { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    ({ etat } = await lien(jeton, "google_agenda"));
    expect((await appel("/comptes/retour", jeton, { code: "code-agenda-seul", etat })).corps).toEqual({ services: ["google_agenda"] });
    // Gmail peut se rebrancher.
    expect((await appel("/comptes/lien", jeton, { service: "gmail" })).statut).toBe(200);
  });

  it("reconnaît le compte à son identifiant, jamais à son adresse ; sans identifiant, rien n'est gardé", async () => {
    const { jeton } = await inscrire("comptes7@exemple.fr");
    let { etat } = await lien(jeton, "gmail");
    expect((await appel("/comptes/retour", jeton, { code: "code-sans-identite", etat })).corps.erreur).toMatch(/illisible/);
    expect((await versGoogle()).filter((x) => x.chemin === "/revoke").map((x) => new URLSearchParams(x.corps).get("token"))).toEqual(["rt-sans"]);
    ({ etat } = await lien(jeton, "gmail"));
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    ({ etat } = await lien(jeton, "google_agenda"));
    expect((await appel("/comptes/retour", jeton, { code: "code-adresse-non-verifiee", etat })).corps.erreur).toMatch(/autre compte Google/);
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([{ service: "gmail", etat: "branche", compte: "camille@gmail.example", agir: false }]);
  });

  it("une révocation que Google n'a pas confirmée est réessayée, et l'ancienne autorisation ne revient pas", async () => {
    const { jeton } = await inscrire("comptes8@exemple.fr");
    let { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-panne", etat });
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).corps).toEqual({ revoque: false });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // Au prochain branchement, la révocation est d'abord réessayée ; Google rend encore Gmail, qui n'est pas repris.
    ({ etat } = await lien(jeton, "google_agenda"));
    expect((await versGoogle()).map((x) => [x.chemin, new URLSearchParams(x.corps).get("token")])).toEqual([["/revoke", "rt-panne"]]);
    expect((await appel("/comptes/retour", jeton, { code: "code-agenda", etat })).corps).toEqual({ services: ["google_agenda"] });
  });

  it("une révocation en attente est réessayée seule, par l'alarme, même si le titulaire ne revient pas", async () => {
    const { jeton, titulaire } = await inscrire("comptes9@exemple.fr");
    // Le faux Google refuse la première révocation de « rt-panne-alarme », à cet essai seul.
    const { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-panne-alarme", etat });
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).corps).toEqual({ revoque: false });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const stub = await instanceDe(env, titulaire, "europe");
    // L'échéance, avancée à maintenant ; l'alarme la joue.
    await runInDurableObject(stub, async (_o, e) => e.storage.sql.exec("UPDATE echeances SET quand = 0 WHERE genre = 'revocations'"));
    await runDurableObjectAlarm(stub);
    expect((await versGoogle()).map((x) => [x.chemin, new URLSearchParams(x.corps).get("token")])).toEqual([["/revoke", "rt-panne-alarme"]]);
    const reste = await runInDurableObject(stub, async (_o, e) => e.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'google_a_revoquer_c'").one().n);
    expect(reste).toBe(0);
  });

  it("tout effacer retire aussi l'autorisation chez Google", async () => {
    const { jeton } = await inscrire("comptes5@exemple.fr");
    const { etat } = await lien(jeton, "gmail");
    await appel("/comptes/retour", jeton, { code: "code-gmail", etat });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const recu = await appel("/compte", jeton, undefined, "DELETE");
    expect(recu).toMatchObject({ statut: 200, corps: { google: "retire" } });
    expect((await versGoogle()).map((x) => [x.chemin, new URLSearchParams(x.corps).get("token")])).toEqual([["/revoke", "rt-gmail"]]);
  });
});
