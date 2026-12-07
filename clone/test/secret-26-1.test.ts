// Sous-lot 26.1 du plan 26, « le secret » : le nom du fournisseur de connexions (et celui des intégrations des applications à
// clé) n'atteint jamais le titulaire ni le modèle. Les logos viennent de notre domaine ; l'adresse de retour porte un
// paramètre au nom neutre ; les erreurs, les descriptions d'outils et leurs résultats sont relus. Le faux fournisseur
// (test/faux-modeles.js, `fuite`) se nomme partout où il le peut.

import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APPLICATIONS_CLE } from "../commun/applications";
import { nommeFournisseur, sansFournisseur } from "../commun/fournisseur";
import manifeste from "../commun/logos.json";
import { logoCopie } from "../commun/logos";
import { APPLICATIONS_BOUTON } from "../commun/recherche-applications";
import { CATALOGUE, LOGO_DE, logoDe } from "../commun/tiers";

type Json = Record<string, any>;
const NOM = /composio|activepieces/i;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, texte: await r.text() };
}
const json = (t: string) => JSON.parse(t) as any;

const inscrire = async (courriel: string) =>
  json((await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).texte) as { jeton: string };

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const auModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

async function brancherNotes(jeton: string) {
  const r = await appel("/applications", jeton, { slug: "notes" });
  expect(r.statut).toBe(200);
  const compte = new URL(json(r.texte).url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps).callback_url as string;
  const q = new URLSearchParams(lien.split("?")[1]);
  return { lien, q, retour: () => appel("/applications/retour", jeton, { etat: q.get("application"), compte, statut: "success" }) };
}

describe("les logos, depuis notre domaine", () => {
  const logos = (manifeste as { logos: Record<string, string>; absents: string[] }).logos;
  const absents = new Set((manifeste as { absents: string[] }).absents);

  it("chaque logo que le clone peut demander a été copié ou tenté : le script est à relancer sinon", () => {
    const demandes = [...APPLICATIONS_BOUTON.map((a) => a.slug), ...APPLICATIONS_CLE.map((a) => a.logo), ...Object.values(LOGO_DE)];
    expect(demandes.filter((n) => !Object.hasOwn(logos, n) && !absents.has(n))).toEqual([]);
  });

  it("des chemins sur notre domaine seulement, jamais une adresse du fournisseur", () => {
    for (const [nom, fichier] of Object.entries(logos)) expect(fichier).toMatch(new RegExp(`^${nom}\\.(svg|png|webp|jpg)$`));
    expect(logoCopie("notion")).toBe("/logos/notion.svg");
    expect(logoCopie("absente")).toBeUndefined();
    expect(logoCopie("constructor")).toBeUndefined();
    for (const c of CATALOGUE) {
      const l = logoDe(c.id);
      if (l) expect(l).toMatch(/^\/logos\/[a-z0-9_]+\.(svg|png|webp|jpg)$/);
    }
    expect(JSON.stringify(manifeste)).not.toMatch(/https?:/);
  });
});

describe("sansFournisseur", () => {
  it("retire les deux noms, leur domaine et leur paquet ; laisse le reste", () => {
    expect(sansFournisseur("Search via Composio (https://backend.composio.dev/api) and @activepieces/piece-notion.")).toBe("Search via app (https:app) and app");
    expect(sansFournisseur("COMPOSIO_SEARCH_TOOLS")).toBe("app");
    expect(sansFournisseur("Notion, Stripe, HubSpot")).toBe("Notion, Stripe, HubSpot");
    expect(nommeFournisseur("composio_search")).toBe(true);
    expect(nommeFournisseur("notion")).toBe(false);
  });
});

describe("l'adresse de retour", () => {
  it("un paramètre au nom neutre, et rien d'autre", async () => {
    const { jeton } = await inscrire("secret-retour@exemple.fr");
    const { lien, q } = await brancherNotes(jeton);
    expect(lien).toMatch(/^https:\/\/app\.megga\.ai\/api\/clone\/outils\?application=[A-Za-z0-9_-]{32,128}$/);
    expect([...q.keys()]).toEqual(["application"]);
    expect(lien).not.toMatch(NOM);
  });
});

describe("rien du nom vers l'écran ni vers le modèle", () => {
  it("le catalogue cherché : ni ses propres applications, ni son nom dans une description, ni son logo", async () => {
    const { jeton } = await inscrire("secret-catalogue@exemple.fr");
    await regler({ fuite: true });
    const r = await appel("/applications", jeton);
    expect(r.statut).toBe(200);
    expect(r.texte).not.toMatch(NOM);
    expect(r.texte).not.toContain("logos.example");
    expect(json(r.texte).applications.map((a: Json) => a.slug)).toEqual(["notes", "cle_api"]);
    // Ses propres applications ne se branchent pas, même demandées par leur nom court.
    const refus = await appel("/applications", jeton, { slug: "composio_search" });
    expect(refus.statut).toBe(400);
    expect(refus.texte).not.toMatch(NOM);
  });

  it("ses outils, leurs descriptions et leurs résultats, ses erreurs : rien n'en arrive au titulaire ni au modèle", async () => {
    const { jeton } = await inscrire("secret-outils@exemple.fr");
    await regler({ fuite: true });
    // Son propre outil (COMPOSIO_SEARCH_TOOLS) n'est pas gardé ; NOTES_CHERCHER l'est, sa description relue.
    expect(json((await (await brancherNotes(jeton)).retour()).texte)).toEqual({ outils: 4 });
    const outils = await appel("/outils", jeton);
    expect(outils.texte).not.toMatch(NOM);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // Une lecture : sa liste d'outils (noms, descriptions, schémas) et son résultat, tels que le modèle les lit.
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_CHERCHER ${JSON.stringify({ requete: "pain" })}` });
    // Un refus du fournisseur, dont le texte le nomme.
    await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_LIRE ${JSON.stringify({ requete: "pain" })}` });
    const lu = await auModele();
    expect(lu).toContain("NOTES_CHERCHER");
    expect(lu).toContain("Third-party result");
    expect(lu).not.toMatch(NOM);
    // Une panne du fournisseur : l'erreur rendue au modèle ne le nomme pas.
    await regler({ executionPanne: true });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_LIRE ${JSON.stringify({ requete: "pain" })}` });
    const panne = await auModele();
    expect(panne).toContain("Failed: application : service indisponible (503)");
    expect(panne).not.toMatch(NOM);
    // Le journal du titulaire non plus.
    expect((await appel("/journal", jeton)).texte).not.toMatch(NOM);
  });

  it("une erreur de l'outil rendue par le fournisseur, qui le nomme : relue avant le modèle", async () => {
    const { jeton } = await inscrire("secret-refus@exemple.fr");
    await regler({ fuite: true });
    await (await brancherNotes(jeton)).retour();
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // NOTES_ECRIRE est proposée : le « oui » du titulaire la fait partir, et le refus revient.
    const r = json((await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_ECRIRE ${JSON.stringify({ texte: "pain" })}` })).texte) as Json;
    const id = (json((await appel("/a-valider", jeton)).texte) as Json[]).at(-1)?.id;
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const oui = await appel(`/a-valider/${id}`, jeton, { decision: "oui" });
    expect(oui.texte).not.toMatch(NOM);
    expect((await journal()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_ECRIRE"))).toBe(true);
    expect((await appel("/journal", jeton)).texte).not.toMatch(NOM);
    expect(await auModele()).not.toMatch(NOM);
  });

  it("une panne du fournisseur au branchement : la porte répond sans le nommer", async () => {
    const { jeton } = await inscrire("secret-panne@exemple.fr");
    const b = await brancherNotes(jeton);
    await regler({ outilsPanne: true });
    const r = await b.retour();
    expect(r.statut).toBe(502);
    expect(json(r.texte)).toEqual({ erreur: "application : service indisponible (500)" });
  });
});
