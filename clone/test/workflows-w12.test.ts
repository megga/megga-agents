// Les workflows des spécialistes, sous-lot W12 (choix de Julien du 12.12.2026) : ajouter une ligne dans une table Airtable, sans
// aucune lecture. La base et la table sont tapées par le titulaire (formes fermées), les noms de colonnes et les valeurs
// viennent de l'entrée, et la ligne est toujours proposée. W13 : l'outil d'une seule ligne est déprécié chez le fournisseur ;
// la ligne part comme la seule de la liste de l'outil qui en crée plusieurs (« records.0.fields »). L'application est celle du
// faux fournisseur (test/faux-modeles.js), sous les noms et la version relevés le 12.12.2026 : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import {
  CELLULES, CELLULES_MAX, COLONNE_AIRTABLE, cellulesDe, FORMES_FERMEES, GESTES, GestesInvalides, lireGeste, lireGestes, TABLE_AIRTABLE,
} from "../commun/gestes";
import { applicationsDe, definition } from "../commun/specialistes";
import { copieDuClone, litUneApplication, PARTAGES, PARTAGES_PAR_FAMILLE, reserveAuTitulaire, toutesLesEtapes, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, reglerConnexions as regler, viderJournaux } from "./c3-outils";
import { ajouteUneLigneCommeW12, verifierChacun, verifierOrdre } from "./invariants";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const episodes = (titulaire: string, id: string) => lignes(titulaire, "SELECT genre, resultat FROM episodes WHERE tache = ? ORDER BY id", id);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const REFUS_IDENTIFIANT = { status: "refused", reason: "an identifier in the input has the wrong form or is not exactly what the user wrote: ask the user for the exact identifier" };
/** Un lancement direct par le titulaire : chaque champ de l'entrée tapé, `exacts` ceux écrits exactement (tous, par défaut). */
const lancer = (titulaire: string, id: string, entree: Json, exacts: string[] = Object.keys(entree)) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: Object.keys(entree), exacts })) as Promise<Json>;
/** Un lancement par le clone, depuis la demande du titulaire : seuls les champs que la demande porte comptent comme tapés. */
const parLeClone = (titulaire: string, id: string, entree: Json, demande: string) => {
  const tache = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: demande }] }], id: crypto.randomUUID() };
  return dans(titulaire, async (m) =>
    workflows.lanceur(m as unknown as VraiMagasin)!.executer(
      { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: id, entree } }, tache as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
    ),
  ) as Promise<Json>;
};
const derniere = async (titulaire: string) => ((await lignes(titulaire, "SELECT id, etat FROM workflows ORDER BY cree_le DESC, rowid DESC LIMIT 1")) as Json[])[0];
/** Les exécutions d'outils d'application parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
const appelsModeles = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur. */
async function brancher(jeton: string, slug: string): Promise<void> {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
  const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}
async function titulaireAvec(courriel: string, ...slugs: string[]) {
  const t = await inscrire(courriel);
  for (const s of slugs) await brancher(t.jeton, s);
  return t;
}

const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const NOM = "ajouter-ligne";
const ID = `${partage(NOM).specialistes[0]}.${NOM}`;
const OUTIL = "t_c-airtable__AIRTABLE_CREATE_RECORDS";
/** La liste de lignes qui part : la seule ligne du workflow. */
const ligne = (fields: Json) => [{ fields }];
const BASE = "appR7kQ2mXv9Lt4Wz";
const TABLE = "tblH3pN8sDf2Jc6Yb";
const ENTREE = { base: BASE, table: TABLE, colonne_1: "Nom", valeur_1: "Boulangerie Rive", colonne_2: "Ville", valeur_2: "Genève" };
const DEMANDE = `Ajoute la Boulangerie Rive, à Genève, dans la table ${TABLE} de la base ${BASE}.`;
/** Les invisibles refusés dans un nom de table ou de colonne et dans une valeur : U+034F, U+3164, U+115F, U+FFA0, U+FE0F, U+E0100, U+2800, U+200D, U+00AD. */
const INVISIBLES = ["\u034F", "\u3164", "\u115F", "\uFFA0", "\uFE0F", "\u{E0100}", "\u2800", "\u200D", "\u00AD"];
const RETENUS = [
  "data-consolidation-agent", "sales-data-extraction-agent", "project-management-experiment-tracker", "finance-fpa-analyst", "specialized-pricing-analyst", "gis-analyst",
  "marketing-x-twitter-intelligence-analyst",
  // Le bloc RF du plan 29, en fin de liste.
  "accounts-payable-agent", "finance-bookkeeper-controller",
];

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});

describe("la table de W12 : relue au chargement", () => {
  it("un geste qui engage, à son seul outil : la base et la table à leurs formes fermées, huit paires de cellules", () => {
    const paires = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`colonne_${i + 1}`, `valeur_${i + 1}`]));
    const g = lireGestes(table).get("tableurs_bases__ajouter_ligne")!;
    expect(g.genre).toBe("engager");
    expect(g.entree.required).toEqual(["base", "table", "colonne_1", "valeur_1"]);
    expect(Object.keys(g.entree.properties)).toEqual(["base", "table", ...Object.entries(paires).flat()]);
    expect(g.applications).toEqual({
      airtable: {
        outil: "AIRTABLE_CREATE_RECORDS", version: "20261116_00", champs: { base: "baseId", table: "tableIdOrName" }, bases_airtable: ["baseId"], tables_airtable: ["tableIdOrName"], cellules: paires,
      },
      // A8 : Sheets par la lettre des colonnes (workflows-a8.test.ts).
      googlesheets: {
        outil: "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", version: "20261215_00", champs: { base: "spreadsheetId" }, classeurs_google: ["spreadsheetId"], grille: { onglet: "table" },
        constantes: { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", majorDimension: "ROWS" }, cellules: paires,
      },
    });
    expect(GESTES.get("tableurs_bases__ajouter_ligne")).toEqual(g);
    // Ni conversion des valeurs, ni colonne créée : aucune constante, aucun autre champ de l'outil.
    expect(JSON.stringify(g)).not.toContain("typecast");
    expect(Object.keys(CELLULES)).toEqual(["airtable"]);
    expect(Object.isFrozen(CELLULES) && Object.isFrozen(CELLULES.airtable) && Object.isFrozen(CELLULES.airtable.formes)).toBe(true);
    expect(CELLULES.airtable).toMatchObject({ outil: "AIRTABLE_CREATE_RECORDS", chemin: "records.0.fields", liste: "records", ligne: "fields", formes: { baseId: "bases_airtable", tableIdOrName: "tables_airtable" } });
    for (const n of ["notion", "constructor", "__proto__", "toString"]) expect(cellulesDe(n), n).toBeUndefined();
    expect(CELLULES_MAX).toBe(8);
  });

  it("les formes de la base, de la table et d'un nom de colonne ; les deux formes à la suite, dans le fichier d'Airtable", () => {
    const formes = Object.keys(FORMES_FERMEES);
    expect(formes.slice(formes.indexOf("bases_airtable"), formes.indexOf("bases_airtable") + 2)).toEqual(["bases_airtable", "tables_airtable"]);
    expect(FORMES_FERMEES.tables_airtable).toBe(TABLE_AIRTABLE);
    const cas: [RegExp, string[], string[]][] = [
      [FORMES_FERMEES.bases_airtable, [BASE, "app00000000000000"], ["", "app123", `${BASE}x`, "APPR7kQ2mXv9Lt4Wz", "tblH3pN8sDf2Jc6Yb", "appR7kQ2mXv9Lt4W-", ` ${BASE}`, `https://airtable.com/${BASE}`]],
      [
        TABLE_AIRTABLE,
        [TABLE, "Clients", "Ventes 2026", "Suivi des dépenses", "Prospects (Suisse)", "Chef d'équipe", "stock_magasin", "Été-Automne"],
        ["", " Clients", "Clients ", "Ventes/2026", "site.web", "Clients?x=1", "Clients#a", "100%", "Clients\nAutre", "a".repeat(101), "-Clients", "Clients​Autre", "{Clients}", ...INVISIBLES.map((i) => `Clients${i}Autre`), ...INVISIBLES.map((i) => `Clients${i}`)],
      ],
      [
        COLONNE_AIRTABLE,
        ["Nom", "Ville", "Prix (CHF)", "N° client", "Date d'entrée", "Taux %", "E-mail", "Date/heure", "Total 2026.", "Q&R", "Montant (€)", "Payé ?", "Urgent !", "Prix $", "Café", "2026"],
        ["", " Nom", "Nom ", "https://exemple.ch", "lea@exemple.ch", "Nom\nAutre", "Nom​Autre", "\"Nom\"", "[Nom]", "{Nom}", "a".repeat(101), "-Nom", "?Nom", "€", "Nom 🎉", "Note ❤️", "Équipe 👩‍💻", ...INVISIBLES.map((i) => `Nom${i}Autre`), ...INVISIBLES.map((i) => `Nom${i}`)],
      ],
    ];
    // Un accent combinant, visible, reste permis.
    expect(TABLE_AIRTABLE.test("Cafe\u0301s")).toBe(true);
    expect(COLONNE_AIRTABLE.test("Re\u0301gion")).toBe(true);
    for (const [forme, bonnes, mauvaises] of cas) {
      for (const v of bonnes) expect(forme.test(v), v).toBe(true);
      for (const v of mauvaises) expect(forme.test(v), v).toBe(false);
    }
  });

  it("une application des cellules est fermée : un autre outil, une lecture, une constante, un autre champ ou une cellule mal faite sont refusés", () => {
    const ENT = { properties: { base: { type: "string" }, table: { type: "string" }, colonne_1: { type: "string" }, valeur_1: { type: "string" }, titre: { type: "string" }, n: { type: "number" } }, required: ["base", "table"] };
    const BON = { outil: "AIRTABLE_CREATE_RECORDS", champs: { base: "baseId", table: "tableIdOrName" }, bases_airtable: ["baseId"], tables_airtable: ["tableIdOrName"], cellules: { colonne_1: "valeur_1" } };
    const NEUF = Array.from({ length: 9 }, (_, i) => i);
    // Neuf paires et la base et la table : vingt champs, la borne d'un geste ; seule la borne des cellules les refuse.
    expect(() => lireGeste("tableurs_bases__essai", { genre: "engager", entree: { type: "object", properties: { base: { type: "string" }, table: { type: "string" }, ...Object.fromEntries(NEUF.flatMap((i) => [[`c${i}`, { type: "string" }], [`v${i}`, { type: "string" }]])) } }, applications: { airtable: { ...BON, cellules: Object.fromEntries(NEUF.slice(0, 8).map((i) => [`c${i}`, `v${i}`])) } } })).not.toThrow();
    const geste = (c: Json, genre = "engager", app = "airtable", entree: Json = ENT) => () => lireGeste("tableurs_bases__essai", { genre, entree: { type: "object", ...entree }, applications: { [app]: c } });
    expect(geste(BON)().applications.airtable.cellules).toEqual({ colonne_1: "valeur_1" });
    const refuses: [string, () => unknown][] = [
      ["un autre outil", geste({ ...BON, outil: "AIRTABLE_UPDATE_RECORD" })],
      ["l'outil déprécié d'une seule ligne", geste({ ...BON, outil: "AIRTABLE_CREATE_RECORD" })],
      ["une suppression", geste({ ...BON, outil: "AIRTABLE_DELETE_RECORD" })],
      ["une lecture", geste({ ...BON, outil: "AIRTABLE_LIST_RECORDS" }, "lire")],
      ["la création en lecture", geste(BON, "lire")],
      ["sans cellules", geste({ outil: BON.outil, champs: BON.champs, bases_airtable: BON.bases_airtable, tables_airtable: BON.tables_airtable })],
      ["une conversion des valeurs", geste({ ...BON, constantes: { typecast: true } })],
      ["une conversion tirée de l'entrée", geste({ ...BON, champs: { ...BON.champs, titre: "typecast" } })],
      ["une base sans sa forme", geste({ ...BON, bases_airtable: undefined, uuids: ["baseId"] })],
      ["une table sans forme", geste({ ...BON, tables_airtable: undefined })],
      ["la base et la table échangées", geste({ ...BON, bases_airtable: ["tableIdOrName"], tables_airtable: ["baseId"] })],
      ["une cellule de texte libre", geste({ ...BON, cellules: { colonne_1: "titre" } })],
      ["une cellule en nombre", geste({ ...BON, cellules: { colonne_1: "n" } })],
      ["un champ deux fois", geste({ ...BON, cellules: { colonne_1: "colonne_1" } })],
      ["un champ repris par champs", geste({ ...BON, cellules: { base: "valeur_1" } })],
      ["un champ inconnu", geste({ ...BON, cellules: { colonne_1: "valeur_9" } })],
      ["une cellule hors de son application", geste({ outil: "NOTION_CREATE_NOTION_PAGE", champs: { base: "parent_id" }, uuids: ["parent_id"], cellules: { colonne_1: "valeur_1" } }, "engager", "notion")],
      ["neuf paires", geste({ ...BON, cellules: Object.fromEntries(NEUF.map((i) => [`c${i}`, `v${i}`])) }, "engager", "airtable", { properties: { base: { type: "string" }, table: { type: "string" }, ...Object.fromEntries(NEUF.flatMap((i) => [[`c${i}`, { type: "string" }], [`v${i}`, { type: "string" }]])) } })],
      ["un champ requis sans correspondance", geste({ ...BON, cellules: { colonne_1: "valeur_1" } }, "engager", "airtable", { ...ENT, required: ["base", "titre"] })],
    ];
    for (const [quoi, f] of refuses) expect(f, quoi).toThrow(GestesInvalides);
  });
});

describe("ajouter une ligne", () => {
  it("lancée par le titulaire : aucune lecture, la ligne proposée avec la base, la table et les cellules exactes ; rien avant le « oui », un seul appel après", async () => {
    const { jeton, titulaire } = await titulaireAvec("w12-ligne@exemple.fr", "airtable");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    expect(await appelsModeles()).toEqual([]);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => [x.outil, x.etat])).toEqual([[OUTIL, "en_attente"]]);
    // Tout est tapé par le titulaire, et la ligne reste proposée.
    expect(await entreeProposee(titulaire, props[0].id as number)).toEqual({ baseId: BASE, tableIdOrName: TABLE, records: ligne({ Nom: "Boulangerie Rive", Ville: "Genève" }) });
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await executions()).toEqual([{ outil: "AIRTABLE_CREATE_RECORDS", args: { baseId: BASE, tableIdOrName: TABLE, records: ligne({ Nom: "Boulangerie Rive", Ville: "Genève" }) } }]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    expect(await episodes(titulaire, r.id)).not.toContainEqual(expect.objectContaining({ genre: "lire" }));
  });

  it("un « non » : rien ne part, le workflow se clôt", async () => {
    const { jeton, titulaire } = await titulaireAvec("w12-ligne-non@exemple.fr", "airtable");
    const r = await lancer(titulaire, ID, { ...ENTREE, table: "Clients" });
    const [p] = await propositions(titulaire, r.id);
    expect((await entreeProposee(titulaire, p.id as number)).tableIdOrName).toBe("Clients");
    await decider(jeton, titulaire, p.id as number, "non");
    expect(await executions()).toEqual([]);
    expect((await etat(titulaire, r.id)).etat).not.toBe("en_pause");
  });

  it("lancée par un agent spécialisé avec ses droits : la ligne est proposée, rien ne part seul ; en lecture seule, il ne la voit pas", async () => {
    const { jeton, titulaire } = await titulaireAvec("w12-ligne-agent@exemple.fr", "airtable");
    expect((await appel("/agents", jeton, { prenom: "Noé", specialite: { catalogue: "sales-data-extraction-agent" }, outils: ["envoyer_mail"] })).statut).toBe(201);
    const id = `sales-data-extraction-agent.${NOM}`;
    const cles = Object.keys(ENTREE);
    const droits = { outils: ["envoyer_mail"], applications: ["airtable"], lecture: false };
    const r = (await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, ENTREE, { parLeTitulaire: true, agent: 2, droits, tapes: cles, exacts: cles }))) as Json;
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([]);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual([OUTIL]);
    expect((await entreeProposee(titulaire, props[0].id as number)).records).toEqual(ligne({ Nom: "Boulangerie Rive", Ville: "Genève" }));
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect((await executions()).map((x) => x.outil)).toEqual(["AIRTABLE_CREATE_RECORDS"]);
    expect(await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, ENTREE, { parLeTitulaire: true, agent: 2, droits: { ...droits, lecture: true } }))).toEqual({ refus: "inconnu" });
    // Sans l'application dans ses droits, non plus.
    expect(await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, ENTREE, { parLeTitulaire: true, agent: 2, droits: { ...droits, applications: [] }, tapes: cles, exacts: cles }))).toEqual({ refus: "inconnu" });
  });

  it("une base ou une table pas tapée exactement, ou hors de sa forme : refusée au lancement, rien n'est proposé", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-forme@exemple.fr", "airtable");
    for (const [k, v] of [["base", "app123"], ["base", `https://airtable.com/${BASE}`], ["base", TABLE], ["table", "Ventes/2026"], ["table", "site.web"], ["table", " Clients"]])
      expect(await lancer(titulaire, ID, { ...ENTREE, [k]: v }), `${k} ${v}`).toEqual({ refus: "identifiant" });
    // De la bonne forme, mais pas écrites exactement dans la demande.
    expect(await lancer(titulaire, ID, ENTREE, ["table", "colonne_1", "valeur_1"])).toEqual({ refus: "identifiant" });
    expect(await lancer(titulaire, ID, ENTREE, ["base", "colonne_1", "valeur_1"])).toEqual({ refus: "identifiant" });
    expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(8);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("par le clone : la base et la table comparées exactement à la demande", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-clone@exemple.fr", "airtable");
    const entree = { ...ENTREE, table: "Clients" };
    for (const demande of [
      `Ajoute la Boulangerie Rive, à Genève, dans la table clients de la base ${BASE}.`,
      `Ajoute la Boulangerie Rive, à Genève, dans la table Clients de la base ${BASE.slice(0, -1)}.`,
      `Ajoute la Boulangerie Rive, à Genève, dans la table Clients2026 de la base ${BASE}.`,
    ])
      expect(JSON.parse((await parLeClone(titulaire, ID, entree, demande)).contenu), demande).toMatchObject(REFUS_IDENTIFIANT);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    const r = JSON.parse((await parLeClone(titulaire, ID, entree, `Ajoute la Boulangerie Rive, à Genève, dans la table Clients de la base ${BASE}.`)).contenu);
    expect(r).toMatchObject({ status: "started" });
    const w = await derniere(titulaire);
    expect(w.etat).toBe("en_pause");
    expect((await propositions(titulaire, w.id as string)).map((x) => x.outil)).toEqual([OUTIL]);
    expect(await executions()).toEqual([]);
    const id = JSON.parse((await parLeClone(titulaire, ID, ENTREE, DEMANDE)).contenu);
    expect(id).toMatchObject({ status: "started" });
  });

  it("les cellules au lancement : une paire à moitié vide, une colonne en double ou hors de sa forme, une valeur avec un invisible sont refusées, rien ne démarre ; une paire vide est laissée", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-cellules@exemple.fr", "airtable");
    const mauvaises: Json[] = [
      { colonne_3: "Pays" },
      { valeur_3: "Suisse" },
      { colonne_3: "Pays", valeur_3: "" },
      { colonne_3: "", valeur_3: "Suisse" },
      { colonne_3: "Nom", valeur_3: "Autre" },
      { colonne_3: "constructor", valeur_3: "x" },
      { colonne_3: "__proto__", valeur_3: "x" },
      { colonne_3: "https://exemple.ch", valeur_3: "x" },
      { colonne_3: "Nom​", valeur_3: "x" },
      { colonne_3: "Pays", valeur_3: "Sui​sse" },
      ...INVISIBLES.map((i) => ({ colonne_3: `Pa${i}ys`, valeur_3: "Suisse" })),
      ...INVISIBLES.map((i) => ({ colonne_3: "Pays", valeur_3: `Sui${i}sse` })),
    ];
    for (const x of mauvaises) expect(await lancer(titulaire, ID, { ...ENTREE, ...x }), JSON.stringify(x)).toEqual({ refus: "entree" });
    expect(await compteur(titulaire, "workflows_refus_cellules")).toBe(mauvaises.length);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    // Par le clone aussi : le refus d'une entrée hors de son schéma, rien ne démarre.
    expect(JSON.parse((await parLeClone(titulaire, ID, { ...ENTREE, colonne_3: "Pays" }, DEMANDE)).contenu)).toMatchObject({ status: "refused" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    // Une paire vide est laissée ; un accent combinant, des symboles monétaires et « ? » restent permis.
    const r = await lancer(titulaire, ID, { ...ENTREE, colonne_3: "", valeur_3: "", colonne_4: "Montant (€)", valeur_4: "12 000,50", colonne_5: "Payé ?", valeur_5: "Oui" });
    const [p] = await propositions(titulaire, r.id);
    expect((await entreeProposee(titulaire, p.id as number)).records).toEqual(ligne({ Nom: "Boulangerie Rive", Ville: "Genève", "Montant (€)": "12 000,50", "Payé ?": "Oui" }));
    expect(await executions()).toEqual([]);
  });

  it("un IBAN coupé entre deux cellules est refusé par le sas, « donnée sensible vers un outil tiers » ; rien n'est proposé", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-coupe@exemple.fr", "airtable");
    const r = await lancer(titulaire, ID, { ...ENTREE, valeur_1: "CH93 0076 2011", valeur_2: "6238 5295 7" });
    expect(r).toMatchObject({ etat: "echec" });
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "tiers_refus")).toBe(1);
    expect(await executions()).toEqual([]);
    // Le témoin : un téléphone et une date, chacun dans sa cellule, sont proposés.
    const t = await lancer(titulaire, ID, { ...ENTREE, valeur_1: "079 123 45 67", valeur_2: "2026-12-12" });
    expect(t).toMatchObject({ etat: "en_pause" });
    expect(await compteur(titulaire, "tiers_refus")).toBe(1);
  });

  it("une colonne au nom d'un index passe en tête de l'objet : le pont lit aussi les valeurs dans l'ordre des paires", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-index@exemple.fr", "airtable");
    // Dans l'ordre de l'objet (« 2026 » d'abord), le numéro ne se lit plus ; dans l'ordre des paires, si.
    const r = await lancer(titulaire, ID, { ...ENTREE, colonne_1: "Compte", valeur_1: "CH93 0076 2011", colonne_2: "2026", valeur_2: "6238 5295 7" });
    expect(r).toMatchObject({ etat: "echec" });
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_pont_sensible")).toBe(1);
    expect(await executions()).toEqual([]);
    // Le témoin : la même colonne avec une valeur ordinaire est proposée, l'index en tête de l'objet.
    const t = await lancer(titulaire, ID, { ...ENTREE, colonne_2: "2026", valeur_2: "12 000,50" });
    const [p] = await propositions(titulaire, t.id);
    expect((await entreeProposee(titulaire, p.id as number)).records).toEqual(ligne({ 2026: "12 000,50", Nom: "Boulangerie Rive" }));
  });

  it("les règles du sas, inchangées : une donnée sensible dans une valeur est refusée, un lien que le titulaire n'a pas donné est marqué", async () => {
    const { titulaire } = await titulaireAvec("w12-ligne-sas@exemple.fr", "airtable");
    const iban = await lancer(titulaire, ID, { ...ENTREE, colonne_3: "Compte", valeur_3: "CH93 0076 2011 6238 5295 7" });
    expect(iban).toMatchObject({ etat: "echec" });
    expect(await propositions(titulaire, iban.id)).toEqual([]);
    expect(await compteur(titulaire, "tiers_refus")).toBe(1);
    const lien = await lancer(titulaire, ID, { ...ENTREE, colonne_3: "Site", valeur_3: "https://boulangerie-rive.example/menu" });
    expect(lien).toMatchObject({ etat: "en_pause" });
    const [p] = await propositions(titulaire, lien.id);
    expect(p.outil).toBe(OUTIL);
    // Proposée, jamais validable en lot ; le lien relevé par le sas.
    expect(p.motif).not.toBe("reglage");
    expect(await compteur(titulaire, "liens_inconnus")).toBe(1);
    expect(await executions()).toEqual([]);
  });
});

describe("le workflow de W12 : relu au chargement", () => {
  it("après ceux de W11, recopié sous ses spécialistes, à son seul geste, sans lecture ; offert aux agents", () => {
    // Le rapport d'une table (W13) vient juste après, dans le fichier de sa famille (S4) ; d'autres peuvent suivre (S3).
    expect((PARTAGES_PAR_FAMILLE.tableurs_bases as Json[])[0].nom).toBe(NOM);
    expect(() => verifierOrdre((PARTAGES_PAR_FAMILLE.tableurs_bases as Json[]).map((y) => y.nom), [NOM, "rapport-table"], { suivis: true })).not.toThrow();
    const x = partage(NOM);
    expect(x.specialistes).toEqual(RETENUS);
    expect(x.workflow.metadata).toEqual({ version: 1, source: "MEGGA" });
    expect(Object.keys(x.workflow.inputSchema.properties)).toEqual(["base", "table", ...Array.from({ length: 8 }, (_, i) => [`colonne_${i + 1}`, `valeur_${i + 1}`]).flat()]);
    expect(x.workflow.inputSchema.required).toEqual(["base", "table", "colonne_1", "valeur_1"]);
    // Chaque spécialiste a Airtable parmi ses applications ; les sept de W12 n'avaient aucun autre workflow (W13 rattache à
    // certains d'entre eux le rapport d'une table, W14 les échéances d'une table et le calendrier éditorial).
    for (const s of RETENUS) {
      expect(applicationsDe(definition(), s), s).toContain("airtable");
      // S3 : d'autres workflows ont pu lui être rattachés depuis (W13, W14).
      expect((PARTAGES as Json[]).filter((y) => (y.specialistes as string[]).includes(s)).map((y) => y.nom), s).toContain(NOM);
    }
    for (const [i, s] of RETENUS.entries()) {
      const g = WORKFLOWS.get(`${s}.${NOM}`)!;
      expect(copieDuClone(g), g.id).toBe(i === 0);
      expect(toutesLesEtapes(g).map((e) => e.type), g.id).toEqual(["mapping", "tool"]);
      expect(toutesLesEtapes(g).flatMap((e) => (e.type === "tool" ? [e.toolId] : [])), g.id).toEqual(["geste_tableurs_bases__ajouter_ligne"]);
      expect(litUneApplication(g), g.id).toBe(false);
      // L'entrée remplit des identifiants : jamais lancé sans le titulaire (une routine, un mail).
      expect(reserveAuTitulaire(g), g.id).toBe(true);
    }
    // Un autre workflow livré peut ajouter une ligne (le calendrier éditorial, W14) : S3, chacun est réservé au titulaire et ne
    // lit aucune application (test/invariants.ts, ajouteUneLigneCommeW12).
    expect((PARTAGES as Json[]).filter((y) => JSON.stringify(y.workflow.graph).includes("geste_tableurs_bases__ajouter_ligne")).map((y) => y.nom)).toContain(NOM);
    expect(() => verifierChacun(WORKFLOWS.values(), "ajout d'une ligne comme W12", ajouteUneLigneCommeW12)).not.toThrow();
  });

  it("offert aux agents qui ont l'application et peuvent écrire ; jamais à une routine", async () => {
    const { titulaire } = await inscrire("w12-offres@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
      const droits = (applications: string[], lecture = false) => ({ outils: ["envoyer_mail"], applications, lecture });
      return {
        routine: enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        avec: enumDe(workflows.lanceur(v, "gis-analyst", droits(["airtable"]))),
        sans: enumDe(workflows.lanceur(v, "gis-analyst", droits([]))),
        lecture: enumDe(workflows.lanceur(v, "gis-analyst", droits(["airtable"], true))),
        titulaire: enumDe(workflows.lanceur(v)),
      };
    });
    expect(r.routine.filter((x) => x.endsWith(`.${NOM}`))).toEqual([]);
    expect(r.avec).toContain(`gis-analyst.${NOM}`);
    expect(r.sans).not.toContain(`gis-analyst.${NOM}`);
    expect(r.lecture).not.toContain(`gis-analyst.${NOM}`);
    expect(r.titulaire).toContain(ID);
    expect(r.titulaire.filter((x) => x.endsWith(`.${NOM}`))).toEqual([ID]);
  });
});
