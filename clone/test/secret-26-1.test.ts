// Sous-lot 26.1 du plan 26, « le secret » : le nom du fournisseur de connexions (et celui des intégrations des applications à
// clé) n'atteint jamais le titulaire ni le modèle. Les logos viennent de notre domaine ; l'adresse de retour porte un
// paramètre au nom neutre ; ses descriptions, ses noms et ses erreurs sont relus à la sortie, par l'instance (le relais les
// rend bruts) ; le sas décide sur le texte brut ; les données du titulaire ne sont jamais réécrites. Le faux fournisseur
// (test/faux-modeles.js, `fuite`) se nomme partout où il le peut. Le temps du masque : outils/fournisseur.test.mjs (Node).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APPLICATIONS_CLE } from "../commun/applications";
import { nommeFournisseur, sansFournisseur } from "../commun/fournisseur";
import manifeste from "../commun/logos.json";
import { logoCopie } from "../commun/logos";
import { APPLICATIONS_BOUTON } from "../commun/recherche-applications";
import { CATALOGUE, LOGO_DE, logoDe } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { auPlancherModele, gardesDe, schemaVu } from "../src/titulaire/tiers";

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
  json((await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).texte) as { jeton: string; titulaire: string };
const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

type Ligne = { methode: string; hote: string; chemin: string; corps: string; q: string };
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as Ligne[];
const auModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps).join("\n");
/** Les outils que le modèle a reçus à sa dernière requête. */
const outilsVus = async () => JSON.parse((await journal()).filter((x) => x.chemin === "/v1/messages").at(-1)!.corps).tools as Json[];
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
  it("remplace le nom seul, avec son domaine ; jamais les mots voisins", () => {
    expect(sansFournisseur("Uses composio/delete-payment-method now")).toBe("Uses app/delete-payment-method now");
    expect(sansFournisseur("Search via Composio (https://backend.composio.dev/api) and @activepieces/piece-notion.")).toBe("Search via app (https://backend.app/api) and @app/piece-notion.");
    expect(sansFournisseur("COMPOSIO_SEARCH_TOOLS")).toBe("app_SEARCH_TOOLS");
    expect(sansFournisseur("Notion, Stripe, HubSpot")).toBe("Notion, Stripe, HubSpot");
    expect(nommeFournisseur("composio_search")).toBe(true);
    expect(nommeFournisseur("notion")).toBe(false);
  });

  it("ni un invisible, ni une forme pleine chasse, ni l'espace qu'un texte gardé a mise à la place d'un invisible", () => {
    for (const t of ["com\u00ADposio", "Activ\u200Bepieces", "ｃｏｍｐｏｓｉｏ", "com posio", "\u202Ecomposio"]) {
      expect(nommeFournisseur(t), t).toBe(true);
      expect(sansFournisseur(t), t).toBe("app");
    }
  });

  it("coupé avant d'être masqué, avec une marge : le nom à la coupure ne passe pas", () => {
    expect(sansFournisseur("abc composio", 8)).toBe("abc app");
    expect(sansFournisseur(`${"a".repeat(10)} composio`, 13)).toBe(`${"a".repeat(10)} ap`);
    expect(sansFournisseur("x".repeat(100_000), 50)).toHaveLength(50);
  });

  it("le schéma vu par le modèle : ses descriptions relues, ses valeurs permises qui le nomment écartées, jamais réécrites", () => {
    const gardee = { type: "object", properties: { source: { type: "string", description: "From Composio", enum: ["notion", "composio_cache", 3] }, l: { type: "array", items: { type: "string", enum: ["activepieces"] } } } };
    const copie = JSON.stringify(gardee);
    expect(schemaVu(gardee)).toEqual({ type: "object", properties: { source: { type: "string", description: "From app", enum: ["notion", 3] }, l: { type: "array", items: { type: "string", enum: [] } } } });
    expect(JSON.stringify(gardee)).toBe(copie);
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

  it("ses outils, leurs descriptions, une valeur permise, ses erreurs : rien n'en arrive au titulaire ni au modèle", async () => {
    const { jeton } = await inscrire("secret-outils@exemple.fr");
    await regler({ fuite: true });
    // Son propre outil (COMPOSIO_SEARCH_TOOLS) n'est pas gardé ; NOTES_CHERCHER et NOTES_LIST_ARCHIVES le sont.
    expect(json((await (await brancherNotes(jeton)).retour()).texte)).toEqual({ outils: 5 });
    const outils = await appel("/outils", jeton);
    expect(outils.texte).not.toMatch(NOM);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // Sa liste d'outils (noms, descriptions, schémas), telle que le modèle la lit : relue par l'instance, le relais la rend brute.
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    const vus = await outilsVus();
    expect(JSON.stringify(vus)).not.toMatch(NOM);
    const chercher = vus.find((t) => t.name === "t_c-notes__NOTES_CHERCHER")!;
    expect(chercher.description).toContain("Search notes through app (backend.app), built on @app/piece-notion.");
    expect(chercher.input_schema.properties.source.enum).toEqual(["notion"]);
    expect(chercher.input_schema.properties.requete.description).toBe("Query sent to app");
    // Un refus du fournisseur (NOTES_LIRE, dans un tour du modèle), dont le texte le nomme : l'instance le relit.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const refus = json((await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_LIRE ${JSON.stringify({ requete: "pain" })}` })).texte) as Json;
    expect(refus.actions[0]).toMatchObject({ outil: "t_c-notes__NOTES_LIRE", decision: "refuser" });
    const lu = await auModele();
    expect(lu).toContain("Third-party tool reported an error");
    // (L'adresse, elle, est remplacée par le sas avant le modèle, comme toute adresse.)
    expect(lu).toMatch(/app error: see \S+ \(app\)/);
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

  it("le sas décide sur le texte brut : une lecture dont la description le nomme et dit un plancher reste au plancher", async () => {
    const { jeton, titulaire } = await inscrire("secret-plancher@exemple.fr");
    await regler({ fuite: true });
    await (await brancherNotes(jeton)).retour();
    // Gardée brute : le plancher (supprimer un moyen de paiement) s'y lit, pour le genre comme pour la preuve du « oui ».
    const gardee = await dans(titulaire, async (m) => {
      const l = gardesDe(m, "c-notes");
      return { o: l.find((x) => x.nom === "NOTES_LIST_ARCHIVES")!, plancher: auPlancherModele(m, "t_c-notes__NOTES_LIST_ARCHIVES") };
    });
    expect(gardee.o.description).toContain("Uses composio/delete-payment-method now.");
    expect(gardee.o.genre).toBe("engager");
    expect(gardee.plancher).toBe(true);
    // Proposée au titulaire, jamais faite seule ; le modèle en lit la description masquée.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const r = json((await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_LIST_ARCHIVES {}` })).texte) as Json;
    expect(r.actions[0]).toMatchObject({ outil: "t_c-notes__NOTES_LIST_ARCHIVES", decision: "proposer" });
    expect((await journal()).some((x) => x.chemin.endsWith("/tools/execute/NOTES_LIST_ARCHIVES"))).toBe(false);
    expect((await outilsVus()).find((t) => t.name === "t_c-notes__NOTES_LIST_ARCHIVES")?.description).toContain("Uses app/delete-payment-method now.");
  });

  it("les données du titulaire ne sont jamais réécrites : un résultat du fournisseur ou d'un serveur du catalogue arrive intact", async () => {
    const { jeton } = await inscrire("secret-donnees@exemple.fr");
    await regler({ fuite: true });
    await (await brancherNotes(jeton)).retour();
    expect(json((await appel("/outils", jeton, { id: "essai" })).texte)).toEqual({ outils: 4 });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL t_c-notes__NOTES_CHERCHER ${JSON.stringify({ requete: "pain" })}` });
    const deux = await auModele();
    expect(deux).toContain("Third-party result");
    expect(deux).toMatch(/par\W+Composio/);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL t_essai__lire_notes ${JSON.stringify({ requete: "fournisseur" })}` });
    expect(await auModele()).toContain("Note : facture Activepieces et abonnement Composio à payer.");
  });

  it("ce qui a été gardé avant ce lot : relu à la sortie, sans toucher la liste gardée ni son empreinte", async () => {
    const { jeton, titulaire } = await inscrire("secret-ancien@exemple.fr");
    await (await brancherNotes(jeton)).retour();
    // Une ligne gardée avant : son nom, un outil à lui, une description et une valeur permise qui le nomment, une carte avec
    // son logo et son nom.
    const avant = await dans(titulaire, async (m) => {
      const l = m.sql<{ empreinte: string }>("SELECT empreinte FROM serveurs WHERE id = 'c-notes'")[0];
      const outils: Json[] = [];
      outils.push(
        { modele: "t_c-notes__COMPOSIO_SEARCH_TOOLS", nom: "COMPOSIO_SEARCH_TOOLS", description: "Composio meta tool.", schema: { type: "object", properties: {}, additionalProperties: false }, genre: "lire" },
        { modele: "t_c-notes__NOTES_VIEUX", nom: "NOTES_VIEUX", description: 'Third-party tool from "Notes via com posio". Read through Composio.', schema: { type: "object", properties: { s: { type: "string", enum: ["a", "activepieces_x"] } }, additionalProperties: false }, genre: "lire" },
        { modele: "t_c-notes__NOTES_COMPTE", nom: "NOTES_COMPTE", description: "Read a note.", schema: { type: "object", properties: { composio_account_id: { type: "string" } }, required: ["composio_account_id"] }, genre: "lire" },
      );
      m.sql("UPDATE serveurs SET nom = 'Notes via Composio' WHERE id = 'c-notes'");
      for (const o of outils) m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES ('c-notes', 'gardee', ?, ?)", o.modele, JSON.stringify(o));
      m.sql("INSERT INTO echanges (agent, auteur, canal, texte_c, le, cartes) VALUES (1, 'clone', 'app', ?, ?, ?)", await m.c("", "echanges:texte"), Date.now(), JSON.stringify([
        { genre: "connexion", service: "notion", nom: "Notion", logo: "https://logos.composio.dev/api/notion", chezApplication: true },
        { genre: "connexion", service: "c-hubspot", nom: "HubSpot via Composio", logo: "https://logos.composio.dev/api/hubspot", chezApplication: true },
        { genre: "connexion", service: "notion", nom: "Notion bis", logo: "/logos/../x.svg", chezApplication: true },
      ]));
      return { outils: JSON.stringify(gardesDe(m, "c-notes")), empreinte: l.empreinte };
    });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", jeton, { texte: `OUTIL ouvrir_service ${JSON.stringify({ service: "c-notes" })}` });
    const lu = await auModele();
    expect(lu).not.toMatch(NOM);
    const vus = await outilsVus();
    expect(vus.some((t) => t.name === "t_c-notes__COMPOSIO_SEARCH_TOOLS")).toBe(false);
    expect(vus.some((t) => t.name === "t_c-notes__NOTES_COMPTE")).toBe(false);
    const vieux = vus.find((t) => t.name === "t_c-notes__NOTES_VIEUX")!;
    expect(vieux.description).toBe('Third-party tool from "Notes via app". Read through app.');
    expect(vieux.input_schema.properties.s.enum).toEqual(["a"]);
    // Ce qui est gardé ne change pas : l'empreinte reste celle que le titulaire a acceptée.
    expect(await dans(titulaire, async (m) => ({ outils: JSON.stringify(gardesDe(m, "c-notes")), empreinte: m.sql<{ empreinte: string }>("SELECT empreinte FROM serveurs WHERE id = 'c-notes'")[0].empreinte }))).toEqual(avant);
    // L'écran : le nom de l'application, les cartes de la conversation (le logo repris de notre domaine).
    expect((await appel("/outils", jeton)).texte).not.toMatch(NOM);
    const conversation = await appel("/conversation", jeton);
    expect(conversation.texte).not.toMatch(NOM);
    const cartes = (json(conversation.texte) as Json[]).flatMap((e) => e.cartes ?? []);
    expect(cartes).toContainEqual({ genre: "connexion", service: "notion", nom: "Notion", logo: "/logos/notion.svg", chezApplication: true });
    expect(cartes).toContainEqual({ genre: "connexion", service: "notion", nom: "Notion bis", logo: "/logos/notion.svg", chezApplication: true });
    expect(cartes).toContainEqual({ genre: "connexion", service: "c-hubspot", nom: "HubSpot via app", logo: logoCopie("hubspot"), chezApplication: true });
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
