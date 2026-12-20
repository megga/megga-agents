// Le lot A1 du plan 29, les documents : la lecture d'une page portée vers Confluence (voie du fournisseur de connexions) et
// vers Coda (voie à clé, @activepieces/piece-coda 0.3.7), la page créée vers Coda. Coda est fermée comme Pipedrive : son
// agent n'y garde que ses lectures et la page créée par les écritures contrôlées, en Markdown contrôlé, jamais en HTML libre.
// Un document Coda est exigé par Coda seul (« requis » de son fichier), contrôlé au lancement. Les éditeurs sont les faux de
// test/faux-modeles.js, sous des clés et des comptes d'essai : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ApplicationsRpc } from "../commun/applications";
import { actionPermise, applicationCle, APPLICATIONS_CLE } from "../commun/applications";
import { couperReponse, COUPES_REPONSE, coupeReponseCle, coupeReponseDe } from "../commun/coupes";
import { ecritureControlee, ecritureSure, FORMES, requisDe } from "../commun/ecritures";
import { FORMES_FERMEES, GESTES } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import { FICHIERS_APPLICATIONS } from "../commun/tables-applications";
import { PARTAGES } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { genreTiers } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const OUTILS = import.meta.glob("./outils/*.json", { eager: true, import: "default" }) as Record<string, { application: string; version: string; outils: Json[] }>;
const outilsDe = (application: string) => Object.values(OUTILS).find((f) => f.application === application)!;

const worker = () => (env as unknown as { APPLICATIONS_ESSAI: ApplicationsRpc }).APPLICATIONS_ESSAI;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: Json) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
const message = (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );
/** Les appels partis vers un hôte : la méthode, le chemin et le corps. */
const vers = async (hote: string) => (await journal()).filter((x) => x.hote === hote).map((x) => ({ methode: x.methode, chemin: x.chemin, corps: x.corps }));
/** Les exécutions d'outils parties chez le faux fournisseur de connexions. */
const executions = async () =>
  (await journal())
    .filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les consignes envoyées à l'agent de rédaction. */
const redactions = async () =>
  (await journal())
    .filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))
    .map((x) => x.corps)
    .filter((c) => c.includes("You write short, clear messages"))
    .join("\n");

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur de connexions : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
const CLE_CODA = { secret_text: "cle-essai-coda-1" };
/** Un titulaire avec ses applications : Coda par sa clé, les autres par le fournisseur de connexions. */
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  for (const a of applications)
    if (a === "coda") expect((await appel("/applications/cle", t.jeton, { application: "coda", cle: CLE_CODA })).statut).toBe(201);
    else await brancher(t.jeton, a);
  await viderJournaux();
  return t;
}

const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;

const DOC = "AbCDeFGH";
const PAGE_CODA = "canvas-IjkLmnO";
const PAGE_CONFLUENCE = "12345678";
const UUID_PAGE = "9f8e7d6c-5b4a-4321-8fed-cba987654321";

/** L'outil tel que le relais le rend à l'instance : ses étiquettes en annotations (comme test/workflows-a1.test.ts). */
const commeLeRelais = (o: Json) => {
  const tags = o.tags as string[];
  const lecture = tags.includes("readOnlyHint") && !tags.some((t) => ["createHint", "updateHint", "destructiveHint"].includes(t));
  return { nom: o.slug, description: o.description, schema: o.input_parameters, annotations: { ...(lecture ? { readOnlyHint: true } : {}), ...(tags.includes("destructiveHint") ? { destructiveHint: true } : {}) } } as never;
};

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
  await regler({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
  await regler({ defaut: true });
});

describe("la table du lot A1, les documents", () => {
  it("la page lue va vers Notion, Confluence et Coda ; la page créée vers Notion et Coda ; « document » est facultatif", () => {
    const lire = GESTES.get("documents_notes__lire_page")!;
    expect(lire.entree).toEqual({ type: "object", properties: { document: { type: "string" }, page: { type: "string" } }, required: ["page"] });
    expect(Object.keys(lire.applications).sort()).toEqual(["coda", "confluence", "googledocs", "notion"]);
    expect(lire.applications.confluence).toEqual({ outil: "CONFLUENCE_GET_PAGE_BY_ID", version: "20261208_00", champs: { page: "id" }, pages_confluence: ["id"], coupe: "confluence_page" });
    expect(lire.applications.coda).toEqual({
      outil: "get_page_content", champs: { document: "docId", page: "pageIdOrName" }, constantes: { outputFormat: "markdown" }, documents_coda: ["docId"], pages_coda: ["pageIdOrName"], coupe: "coda_page",
    });
    const creer = GESTES.get("documents_notes__creer_page")!;
    expect(creer.entree).toEqual({ type: "object", properties: { document: { type: "string" }, page: { type: "string" }, titre: { type: "string" }, corps: { type: "string" } }, required: ["page", "titre"] });
    expect(Object.keys(creer.applications).sort()).toEqual(["coda", "notion"]);
    expect(creer.applications.coda).toEqual({
      outil: "create_page", champs: { document: "docId", page: "parentPageId", titre: "name", corps: "content" }, libres: ["name", "content"], constantes: { contentFormat: "markdown" },
      documents_coda: ["docId"], pages_coda: ["parentPageId"],
    });
    // Le document n'est exigé que par Coda : sa lecture et sa création.
    expect(requisDe("coda", "get_page_content")).toEqual(["docId"]);
    expect(requisDe("coda", "create_page")).toEqual(["docId", "name"]);
    expect(requisDe("confluence", "CONFLUENCE_GET_PAGE_BY_ID")).toEqual([]);
    // Les requis d'une lecture à clé ne se relisent pas au chargement : chacun doit être un champ qu'un geste envoie à l'outil.
    for (const [g, x] of [["lire_page", lire.applications.coda], ["creer_page", creer.applications.coda]] as const)
      for (const c of requisDe("coda", x.outil)) expect(Object.values(x.champs), `${g}.${c}`).toContain(c);
  });

  it("Coda est la seizième application à clé, de la famille « a », jointe à coda.io seul ; les deux fichiers précèdent ceux des lots A2 et A3", () => {
    const coda = applicationCle("coda")!;
    expect(coda).toMatchObject({ id: "coda", nom: "Coda", famille: "a", genreCle: "SECRET_TEXT", hotes: ["coda.io"], actionsAjoutees: ["create_page", "get_page_content", "list_docs", "list_rows", "update_page"] });
    // A3 : Freshservice la suit, dix-septième (test/workflows-a3.test.ts) ; A5 : Chargebee, dix-huitième (test/workflows-a5.test.ts) ;
    // A6 : Workable, dix-neuvième (test/workflows-a6.test.ts) ; A7 : Formbricks et Ghost (test/workflows-a7.test.ts) ;
    // A9 : Toggl Track (test/workflows-a9.test.ts).
    expect(APPLICATIONS_CLE.map((a) => a.id).slice(-7, -4)).toEqual(["coda", "freshservice", "chargebee"]);
    expect(APPLICATIONS_CLE.length).toBe(22);
    // Les huit du lot A2 les suivent (test/workflows-a2.test.ts), puis les deux du lot A3, les six du lot A4, Chargebee (A5)
    // les deux du lot A6, les deux du lot A7, les deux du lot A9, les trois de W19 et les quatre de G.
    expect(FICHIERS_APPLICATIONS.slice(-37, -35).map(([n]) => n)).toEqual(["confluence", "coda"]);
    // Confluence n'est pas une application à clé ; ses outils épinglés sont à la version de la table.
    expect(applicationCle("confluence")).toBeUndefined();
    // W15 : la recherche s'y ajoute.
    expect(outilsDe("confluence").outils.map((o) => o.slug)).toEqual(["CONFLUENCE_GET_PAGE_BY_ID", "CONFLUENCE_SEARCH_CONTENT"]);
    expect(outilsDe("confluence").version).toBe("20261208_00");
  });

  it("les trois workflows passent « document » au geste ; resume-page dit comment se lit chaque outil", () => {
    for (const nom of ["compte-rendu-document", "resume-page", "rediger-document"]) {
      const w = partage(nom).workflow;
      expect(w.inputSchema.properties.document, nom).toEqual({ type: "string", description: "Only when the user gave the document id of the application: as the user wrote it." });
      expect(w.inputSchema.required, nom).not.toContain("document");
      const prepare = (w.graph as Json[]).find((e) => e.type === "mapping" && (e.id === "page-prepare" || e.id === "lecture-prepare"))!;
      expect(JSON.parse(prepare.mapConfig).document, nom).toEqual({ initData: true, path: "document" });
      expect(w.metadata.version, nom).toBe(1);
    }
    const consigne = JSON.parse((partage("resume-page").workflow.graph as Json[]).find((e) => e.id === "consigne")!.mapConfig).prompt.template as string;
    expect(consigne).toContain("A Confluence page has its text in body.storage.value, with markup: read the text, not the tags");
    expect(consigne).toContain("A Coda page has its text in content: if completed is false, say that the page could not be read yet");
    // Une page Coda assez longue pour être coupée par le paquet échoue avant, au Worker (5 000 000 octets) : la consigne n'en parle pas.
    expect(consigne).not.toContain("truncated");
    expect(consigne.endsWith("\n<page>${stepResults.lecture.contenu}</page>")).toBe(true);
  });
});

describe("les formes des identifiants tapés", () => {
  const CAS: Record<string, { vrais: string[]; faux: string[] }> = {
    documents_coda: { vrais: [DOC, "hfZ0lEPHFx", "a-b_C9"], faux: ["abc", "AbCD.eFGH", "AbCD/eFGH", "https://coda.io/d/_dAbCDeFGH", "x".repeat(33), "AbCD eFGH"] },
    pages_coda: { vrais: [PAGE_CODA, "canvas-a", "canvas-AbC_d-9"], faux: ["IjkLmnO", "canvas-", "Canvas-IjkLmnO", "canvas-Ijk.LmnO", "canvas-" + "x".repeat(33), "Ma page"] },
    pages_confluence: { vrais: [PAGE_CONFLUENCE, "1", "98765432109876543210"], faux: ["", "12a", "1.5", "-1", "123456789012345678901", "9f8e7d6c-5b4a-4321-8fed-cba987654321"] },
  };
  it("chaque forme accepte ses vraies valeurs, refuse les fausses ; aucune vraie valeur n'est prise pour un secret", () => {
    for (const [nom, { vrais, faux }] of Object.entries(CAS)) {
      expect(Object.hasOwn(FORMES_FERMEES, nom), nom).toBe(true);
      for (const v of vrais) {
        expect(FORMES_FERMEES[nom].test(v), `${nom} ${v}`).toBe(true);
        expect(contientSecret(v), `${nom} ${v}`).toBe(false);
      }
      for (const v of faux) expect(FORMES_FERMEES[nom].test(v), `${nom} ${v}`).toBe(false);
    }
  });

  it("les champs fermés de Coda : un document, une page « canvas- », jamais un lien ni un nom", () => {
    expect(FORMES.doc_coda(DOC)).toBe(true);
    expect(FORMES.page_coda(PAGE_CODA)).toBe(true);
    for (const v of ["https://coda.io/d/_dAbCDeFGH", "AbCD eFGH", "", 3, null]) expect(FORMES.doc_coda(v), String(v)).toBe(false);
    for (const v of ["IjkLmnO", "Ma page", "canvas-", "canvas-a/b", 3]) expect(FORMES.page_coda(v), String(v)).toBe(false);
    // Les mêmes bornes qu'au lancement (coda.json, identifiants) : 4 à 32 signes, « canvas- » puis 1 à 32.
    for (const v of ["AbC", "A".repeat(33)]) expect(FORMES.doc_coda(v), v).toBe(false);
    expect(FORMES.page_coda(`canvas-${"a".repeat(33)}`)).toBe(false);
  });
});

/** Ce que rend get_page_content (le paquet : pageId, format, completed, exportId, content, truncated). */
const CODA = (x: Json = {}) => ({ pageId: PAGE_CODA, format: "markdown", completed: true, exportId: "export-essai-coda-1", content: "# Titre\n\nTexte.", truncated: false, ...x });
/** Ce que rend CONFLUENCE_GET_PAGE_BY_ID, à la forme de son schéma de sortie. */
const CONFLUENCE = (x: Json = {}) => ({
  id: PAGE_CONFLUENCE, type: "page", status: "current", title: "Ouverture", spaceId: "98765", ownerId: "5b10ac8d82e05b22cc7d4ef5", createdAt: "2026-12-01T08:00:00.000Z",
  version: { number: 3, message: "Note interne", authorId: "5b10ac8d82e05b22cc7d4ef5", createdAt: "2026-12-10T09:30:00.000Z" },
  body: { storage: { representation: "storage", value: "<p>La boutique ouvre le 3 mars.</p>" } }, _links: { base: "https://atelier.atlassian.net/wiki", webui: "/spaces/OPS/pages/12345678" },
  ...x,
});

describe("les coupes des deux lectures", () => {
  it("chacune vise son outil et son application ; celle de Coda est une coupe d'application à clé", () => {
    expect(COUPES_REPONSE.confluence_page).toMatchObject({ application: "confluence", outil: "CONFLUENCE_GET_PAGE_BY_ID", exiges: ["title", "body"] });
    expect(COUPES_REPONSE.coda_page).toMatchObject({ application: "coda", outil: "get_page_content", cle: true, exiges: ["completed"] });
    expect(coupeReponseDe("confluence_page", "CONFLUENCE_GET_PAGE_BY_ID")).toBe(COUPES_REPONSE.confluence_page);
    expect(coupeReponseCle("coda_page", "coda", "get_page_content")).toBeTruthy();
    expect(coupeReponseCle("coda_page", "coda", "create_page")).toBeFalsy();
    expect(coupeReponseDe("coda_page", "get_page_content")).toBeUndefined();
  });

  it("Coda : seuls le texte, sa coupe et son état restent ; un export pas fini se lit, sans texte", () => {
    expect(couperReponse(CODA(), "coda_page")).toEqual({ content: "# Titre\n\nTexte.", truncated: false, completed: true });
    expect(couperReponse(CODA({ truncated: true }), "coda_page")).toEqual({ content: "# Titre\n\nTexte.", truncated: true, completed: true });
    expect(couperReponse(CODA({ completed: false, content: null }), "coda_page")).toEqual({ content: null, truncated: false, completed: false });
    for (const [cas, r] of [
      ["sans état", { content: "x", truncated: false }],
      ["état nul", CODA({ completed: null })],
      ["texte en objet", CODA({ content: { texte: "x" } })],
      ["vide", {}],
      ["en liste", [CODA()]],
    ] as [string, unknown][])
      expect(couperReponse(r, "coda_page"), cas).toBeNull();
  });

  it("Confluence : le titre, l'état, le corps et la version restent ; identifiants, auteur et liens partent", () => {
    const x = couperReponse(CONFLUENCE(), "confluence_page")!;
    expect(x).toEqual({
      title: "Ouverture", status: "current", body: { storage: { value: "<p>La boutique ouvre le 3 mars.</p>" } }, version: { number: 3, createdAt: "2026-12-10T09:30:00.000Z" }, createdAt: "2026-12-01T08:00:00.000Z",
    });
    for (const parti of ["5b10ac8d", "98765", "atlassian.net", "Note interne", "representation", PAGE_CONFLUENCE]) expect(JSON.stringify(x), parti).not.toContain(parti);
    for (const [cas, r] of [
      ["sans corps", Object.fromEntries(Object.entries(CONFLUENCE()).filter(([k]) => k !== "body"))],
      ["sans titre", Object.fromEntries(Object.entries(CONFLUENCE()).filter(([k]) => k !== "title"))],
      ["corps en texte", CONFLUENCE({ body: "<p>x</p>" })],
      ["vide", {}],
    ] as [string, unknown][])
      expect(couperReponse(r, "confluence_page"), cas).toBeNull();
  });
});

describe("Coda fermée", () => {
  it("le Worker n'offre que ses quatre lectures pour un agent, la page lue et la page créée, et (W15) la recherche et la modification d'une ligne ; ni sous-titre ni icône", async () => {
    const { outils } = await worker().outils({ application: "coda" });
    // W15 : la liste des documents, la page complétée, les lignes lues et la ligne modifiée s'y ajoutent (test/workflows-w15-*.test.ts).
    expect(outils.map((o) => o.nom)).toEqual(["create_page", "get_page_content", "get_row_by_id", "get_table_by_id", "list_doc_tables", "list_docs", "list_rows", "resolve_browser_link", "update_page", "update_row_by_id"]);
    const creer = outils.find((o) => o.nom === "create_page")!;
    expect(Object.keys((creer.schema as Json).properties).sort()).toEqual(["content", "contentFormat", "docId", "name", "parentPageId", "waitForCompletion"]);
    expect(creer.annotations).toMatchObject({ readOnlyHint: false });
    expect(outils.find((o) => o.nom === "get_page_content")!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    // Ses écritures marquées « ai » (update_doc) tombent avec la fermeture ; W15 : la modification d'une ligne, contrôlée, reste.
    const coda = applicationCle("coda")!;
    for (const e of ["update_doc", "delete_page", "create_rows", "push_button"]) expect(actionPermise(coda, e, false), e).toBe(false);
    // W15 : la page complétée et la ligne modifiée, contrôlées comme la page créée.
    for (const e of ["create_page", "update_page", "update_row_by_id"]) expect(actionPermise(coda, e, false), e).toBe(true);
  });

  it("le genre du sas : la page lue « lire », la page créée « engager » ; Confluence « lire » par son outil épinglé", async () => {
    const { outils } = await worker().outils({ application: "coda" });
    const k = { id: "k-coda", nom: "Coda", url: "cle:coda", cle: true } as never;
    expect(genreTiers(outils.find((o) => o.nom === "get_page_content")! as never, k)).toBe("lire");
    expect(genreTiers(outils.find((o) => o.nom === "create_page")! as never, k)).toBe("engager");
    const lire = outilsDe("confluence").outils[0];
    const c = { id: "c-confluence", nom: "confluence", url: "composio:confluence", composio: true } as never;
    expect(genreTiers(commeLeRelais(lire), c)).toBe("lire");
    expect(genreTiers(commeLeRelais({ ...lire, tags: [] }), c)).toBe("engager");
  });

  it("l'écriture contrôlée : un champ hors liste, du HTML, un lien non tapé ou un autre format sont refusés", async () => {
    const bon = { docId: DOC, parentPageId: PAGE_CODA, name: "Plan d'ouverture", content: "## Ouverture\n\n- le 3 mars", contentFormat: "markdown" };
    expect(ecritureControlee("coda", "create_page", bon, [])).toEqual({ args: bon });
    expect(ecritureSure("coda", "create_page", bon)).toBeUndefined();
    expect(ecritureControlee("coda", "create_page", { ...bon, subtitle: "Sous-titre" }, [])).toMatchObject({ refus: "champ", champ: "subtitle" });
    expect(ecritureControlee("coda", "create_page", { ...bon, iconName: "rocket" }, [])).toMatchObject({ refus: "champ", champ: "iconName" });
    expect(ecritureControlee("coda", "create_page", { ...bon, contentFormat: "html" }, [])).toMatchObject({ champ: "contentFormat" });
    expect(ecritureControlee("coda", "create_page", { ...bon, content: "<script>x</script>" }, [])).toMatchObject({ champ: "content" });
    expect(ecritureControlee("coda", "create_page", { ...bon, content: "Voir https://pirate.example/x" }, [])).toMatchObject({ champ: "content" });
    expect(ecritureControlee("coda", "create_page", { ...bon, docId: "https://coda.io/d/_dAbCDeFGH" }, [])).toMatchObject({ refus: "forme", champ: "docId" });
    expect(ecritureControlee("coda", "create_page", { ...bon, docId: "" }, [])).toMatchObject({ refus: "vide", champ: "docId" });
    // Le format manquant est posé : markdown, jamais le choix du paquet.
    const { contentFormat: _, ...sansFormat } = bon;
    expect(ecritureControlee("coda", "create_page", sansFormat, [])).toMatchObject({ args: { contentFormat: "markdown" } });
    // Le Worker refuse aussi un champ exclu, quelle qu'en soit la valeur, avant tout appel.
    await viderJournaux();
    const exclu = await worker().executer({ application: "coda", action: "create_page", cle: CLE_CODA, arguments: { ...bon, subtitle: "x" } }).catch((x: Error) => ({ texte: x.message, erreur: true }));
    expect(exclu).toMatchObject({ erreur: true, texte: expect.stringContaining("subtitle") });
    expect(await message(worker().executer({ application: "coda", action: "update_doc", cle: CLE_CODA, arguments: { docId: DOC, title: "x" } }))).toBe("outil tiers inconnu");
    expect(await vers("coda.io")).toEqual([]);
  });
});

describe("resume-page, avec Notion, Confluence et Coda", () => {
  const ID = copie("resume-page");

  it("Notion : la page lue telle qu'avant, la consigne dit comment se lit chaque outil", async () => {
    const { titulaire } = await titulaireAvec("a1-doc-notion@exemple.fr", "notion");
    const r = await lancer(titulaire, ID, { page: UUID_PAGE, sujet: "Résumé" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "NOTION_FETCH_BLOCK_CONTENTS", args: { block_id: UUID_PAGE, page_size: 100 } }]);
    const redaction = await redactions();
    expect(redaction).toContain("you do not see what is inside a block that has blocks of its own (has_children is true)");
    expect(redaction).toContain("has its text in body.storage.value, with markup: read the text, not the tags");
  });

  it("Confluence : la page tapée part seule, coupée ; le corps et le titre sont lus, rien d'autre", async () => {
    const { titulaire } = await titulaireAvec("a1-doc-confluence@exemple.fr", "confluence");
    const r = await lancer(titulaire, ID, { page: PAGE_CONFLUENCE, sujet: "Résumé" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "CONFLUENCE_GET_PAGE_BY_ID", args: { id: PAGE_CONFLUENCE } }]);
    const redaction = await redactions();
    expect(redaction).toContain("La boutique ouvre le 3 mars, rue du Marché.");
    for (const parti of ["5b10ac8d", "atlassian.net", "Note interne", "98765", "11223"]) expect(redaction, parti).not.toContain(parti);
    // Une page qui n'est pas un nombre : refusée au lancement, rien ne part.
    await viderJournaux();
    expect(await lancer(titulaire, ID, { page: UUID_PAGE, sujet: "Résumé" })).toEqual({ refus: "identifiant" });
    expect(await executions()).toEqual([]);
  });

  it("Coda : le document et la page tapés, l'export lu sur coda.io seul ; le texte arrive coupé à la rédaction", async () => {
    const { titulaire } = await titulaireAvec("a1-doc-coda@exemple.fr", "coda");
    const r = await lancer(titulaire, ID, { document: DOC, page: PAGE_CODA, sujet: "Résumé" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const coda = await vers("coda.io");
    expect(coda.map((x) => `${x.methode} ${x.chemin}`)).toEqual([
      `POST /apis/v1/docs/${DOC}/pages/${PAGE_CODA}/export`,
      `GET /apis/v1/docs/${DOC}/pages/${PAGE_CODA}/export/export-essai-coda-1`,
      "GET /blobs/DOC_EXPORT_RENDERING/essai-coda-1",
    ]);
    expect(JSON.parse(coda[0].corps)).toEqual({ outputFormat: "markdown" });
    const redaction = await redactions();
    expect(redaction).toContain("La boutique ouvre le 3 mars, rue du Marché.");
    expect(redaction).toContain('\\"completed\\":true');
    for (const parti of ["export-essai-coda-1", "pageId", "format"]) expect(redaction, parti).not.toContain(`\\"${parti}`);
  });

  it("Coda sans document : refusé au lancement, rien ne part ; un document hors de sa forme aussi", async () => {
    const { titulaire } = await titulaireAvec("a1-doc-coda-refus@exemple.fr", "coda");
    expect(await lancer(titulaire, ID, { page: PAGE_CODA, sujet: "Résumé" })).toEqual({ refus: "ecriture" });
    expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(1);
    expect(await lancer(titulaire, ID, { document: "https://coda.io/d/_dAbCDeFGH", page: PAGE_CODA, sujet: "Résumé" })).toEqual({ refus: "identifiant" });
    expect(await lancer(titulaire, ID, { document: DOC, page: "Ma page", sujet: "Résumé" })).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await vers("coda.io")).toEqual([]);
  });

  it("Coda : un lien de téléchargement hors de coda.io n'est jamais suivi ; la lecture échoue, rien n'est rédigé", async () => {
    const { titulaire } = await titulaireAvec("a1-doc-coda-lien@exemple.fr", "coda");
    await reglerApplis({ codaLien: "https://docs.superhuman.com/blobs/DOC_EXPORT_RENDERING/essai-coda-1" });
    const r = await lancer(titulaire, ID, { document: DOC, page: PAGE_CODA, sujet: "Résumé" });
    expect(r).toMatchObject({ etat: "echec" });
    expect(await vers("docs.superhuman.com")).toEqual([]);
    expect((await vers("coda.io")).map((x) => x.chemin).filter((c) => c.startsWith("/blobs/"))).toEqual([]);
    expect(await redactions()).toBe("");
  });
});

describe("rediger-document avec Coda", () => {
  const ID = copie("rediger-document");
  const ENTREE = { sujet: "Le plan d'ouverture de la boutique", elements: "Ouverture le 3 mars. Budget : 12 000 francs.", document: DOC, page: PAGE_CODA, titre: "Plan d'ouverture" };

  it("la page est proposée dans le document et sous la page tapés, en Markdown ; au « oui », elle part telle quelle", async () => {
    const { jeton, titulaire } = await titulaireAvec("a1-doc-rediger@exemple.fr", "coda");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await vers("coda.io")).toEqual([]);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["t_k-coda__create_page"]);
    const e = await entreeProposee(titulaire, props[0].id as number);
    expect(Object.keys(e).sort()).toEqual(["content", "contentFormat", "docId", "name", "parentPageId"]);
    expect(e).toMatchObject({ docId: DOC, parentPageId: PAGE_CODA, name: "Plan d'ouverture", contentFormat: "markdown" });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    const coda = await vers("coda.io");
    expect(coda.map((x) => `${x.methode} ${x.chemin}`)).toEqual([`POST /apis/v1/docs/${DOC}/pages`, "GET /apis/v1/mutationStatus/mutate%3Aessai-coda-1"]);
    expect(JSON.parse(coda[0].corps)).toEqual({ name: "Plan d'ouverture", parentPageId: PAGE_CODA, pageContent: { type: "canvas", canvasContent: { format: "markdown", content: e.content } } });
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("sans document : refusé au lancement, rien n'est rédigé", async () => {
    const { document: _, ...sans } = ENTREE;
    const { titulaire } = await titulaireAvec("a1-doc-rediger-refus@exemple.fr", "coda");
    expect(await lancer(titulaire, ID, sans)).toEqual({ refus: "ecriture" });
    expect(await redactions()).toBe("");
  });
});
