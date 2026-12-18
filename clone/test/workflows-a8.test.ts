// Le lot A8 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, choix de Julien du 17.12.2026) : Google Sheets écrit, dans
// les workflows seulement, par la lettre des colonnes et le numéro de la ligne (commun/adresses-google.ts ; commun/gestes.ts,
// GRILLES) ; l'adresse du classeur gardée dans la proposition, sa paire rebâtie au « oui » d'une proposition d'un workflow
// (tiers.extraitsAuOui) ; les valeurs écrites en texte (« RAW ») ; Excel, Word, OneDrive, Dropbox et Box sans geste, pour leurs
// outils au plancher. Aucun compte réel : les applications sont les faux de test/faux-modeles.js.

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { celluleDeLOnglet, LETTRE_COLONNE_GOOGLE, LIGNE_GOOGLE, ongletEntier, rangDeLaLettre } from "../commun/adresses-google";
import { auPlancherDeclare } from "../commun/applications";
import { DONNEES_LIVREES, empreinteGesteDe } from "../commun/empreintes-gestes";
import { extractionsDe } from "../commun/ecritures";
import { GESTES, GestesInvalides, grilleDe, lireGestes, recoitDesCellules } from "../commun/gestes";
import { ApplicationsInvalides, APPLICATIONS, lireApplication } from "../commun/tables-applications";
import { PARTAGES } from "../commun/workflows";
import type { ServeurCatalogue } from "../commun/tiers";
import { instanceDe } from "../src/porte/instances";
import { signer } from "../src/porte/session";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { auPlancher, extraitsAuOui, genreTiers } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, reglerConnexions as regler, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const premier = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;

// Des identifiants de fichier de 44 signes : la recherche des secrets les prend pour des jetons.
const ID_C = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
const ID_D = "1Zq9Lp2Wm8Xn3Vb7Kc4Jd6Hf5Gs0Ta1Ry2Ue3Io4Pa5S";
const CLASSEUR = `https://docs.google.com/spreadsheets/d/${ID_C}/edit#gid=0`;
const DOCUMENT = `https://docs.google.com/document/d/${ID_D}/edit`;
const AJOUTER = "t_c-googlesheets__GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND";
const MODIFIER = "t_c-googlesheets__GOOGLESHEETS_UPDATE_VALUES_BATCH";
const AJOUT = premier("ajouter-ligne");
const MISE_A_JOUR = premier("mettre-a-jour-ligne");

const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const enAttente = async (titulaire: string, id: string) =>
  (await lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id)).filter((x) => x.etat === "en_attente");
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** L'entrée gardée d'une proposition, réécrite et chiffrée comme l'instance l'écrit. */
const reecrireEntree = (titulaire: string, item: number, f: (e: Json) => void) =>
  dans(titulaire, async (m) => {
    const e = JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json;
    f(e);
    m.sql("UPDATE a_valider SET entree_c = ? WHERE id = ?", await m.c(JSON.stringify(e), "a_valider:entree"), item);
  });
/** L'état gardé d'un workflow, réécrit et chiffré pour sa ligne (un déploiement simulé, workflows-s2d.test.ts). */
const reecrireEtat = (titulaire: string, id: string, f: (e: Json) => void) =>
  dans(titulaire, async (m) => {
    const e = JSON.parse(await m.d(m.sql("SELECT etat_c FROM workflows WHERE id = ?", id)[0].etat_c, `workflows:etat:${id}`)) as Json;
    f(e);
    m.sql("UPDATE workflows SET etat_c = ? WHERE id = ?", await m.c(JSON.stringify(e), `workflows:etat:${id}`), id);
  });
const lancer = (titulaire: string, id: string, entree: Json, o: Json = {}) =>
  dans(titulaire, async (m) => workflows.lancer(vrai(m), id, entree, { parLeTitulaire: true, tapes: Object.keys(entree), exacts: Object.keys(entree), ...o })) as Promise<Json>;
const executions = async () =>
  (await journal())
    .filter((x) => x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json, version: JSON.parse(x.corps).version as string | undefined }));

/** Un « oui » donné avec une preuve d'identité récente, puis l'alarme de l'instance. */
async function oui(titulaire: string, item: number) {
  const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
  const r = await appel(`/a-valider/${item}`, fort, { decision: "oui" });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  return r;
}
/** Le « oui » tranché dans l'instance elle-même, preuve d'identité donnée : le message exact d'un refus, que la porte masque. */
const trancher = async (titulaire: string, item: number) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) =>
    (o as unknown as { trancherUn(id: number, d: "oui", c?: string, l?: boolean, p?: boolean): Promise<unknown> }).trancherUn(item, "oui", undefined, false, true).then(() => "", (e: Error) => e.message),
  );
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
  const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  await lignes(t.titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('credits_offerts', '100') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur");
  for (const a of applications) await brancher(t.jeton, a);
  await viderJournaux();
  return t;
}

const AJOUT_ENTREE = { base: CLASSEUR, table: "Feuille 1", colonne_1: "C", valeur_1: "Atelier Rive", colonne_2: "A", valeur_2: "2026-12-20" };
const MAJ_ENTREE = { base: CLASSEUR, table: "Suivi 2026", ligne: "12", colonne_1: "B", valeur_1: "Payé", colonne_2: "D", valeur_2: "1200" };

/** Un workflow d'ajout en pause, sa seule proposition : l'écriture dans le classeur. */
async function ajoutPropose(courriel: string, entree: Json = AJOUT_ENTREE) {
  const t = await titulaireAvec(courriel, "googlesheets");
  const r = await lancer(t.titulaire, AJOUT, entree);
  expect(r).toMatchObject({ etat: "en_pause" });
  const [p] = await enAttente(t.titulaire, r.id);
  expect(p.outil).toBe(AJOUTER);
  return { ...t, id: r.id as string, item: p.id as number };
}

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("les formes de la lettre d'une colonne et du numéro d'une ligne", () => {
  it("la lettre : A à ZZ, en majuscules ; son rang", () => {
    for (const v of ["A", "Z", "AA", "AZ", "ZZ"]) expect(LETTRE_COLONNE_GOOGLE.test(v), v).toBe(true);
    for (const v of ["AAA", "a", "Aa", "", "A1", "1", "Ä", "A ", " A", "A\n", "Ａ", "__proto__"]) expect(LETTRE_COLONNE_GOOGLE.test(v), JSON.stringify(v)).toBe(false);
    expect(["A", "B", "Z", "AA", "AB", "BA", "ZZ"].map(rangDeLaLettre)).toEqual([1, 2, 26, 27, 28, 53, 702]);
  });

  it("le numéro : des chiffres, 1 à 7, sans zéro de tête", () => {
    for (const v of ["1", "9", "12", "1000", "9999999"]) expect(LIGNE_GOOGLE.test(v), v).toBe(true);
    for (const v of ["0", "01", "007", "10000000", "-1", "1.0", "1e3", " 1", "1 ", "", "١٢", "12\n"]) expect(LIGNE_GOOGLE.test(v), JSON.stringify(v)).toBe(false);
  });

  it("la plage d'un ajout : l'onglet entier entre apostrophes ; la cellule d'une modification : l'onglet, la lettre, le numéro", () => {
    expect(ongletEntier("Feuille 1")).toBe("'Feuille 1'");
    expect(celluleDeLOnglet("Suivi 2026", "AB", "12")).toBe("'Suivi 2026'!AB12");
  });
});

describe("la table : deux écritures de Sheets, par la lettre des colonnes", () => {
  const GRILLE = { onglet: "table" };
  it("ajouter_ligne et modifier_ligne vont vers Sheets, l'adresse du classeur extraite, les constantes du fichier", () => {
    const paires = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`colonne_${i + 1}`, `valeur_${i + 1}`]));
    expect(GESTES.get("tableurs_bases__ajouter_ligne")!.applications.googlesheets).toEqual({
      outil: "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", version: "20261215_00", champs: { base: "spreadsheetId" }, classeurs_google: ["spreadsheetId"], grille: GRILLE,
      constantes: { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", majorDimension: "ROWS" }, cellules: paires,
    });
    expect(GESTES.get("tableurs_bases__modifier_ligne")!.applications.googlesheets).toMatchObject({
      outil: "GOOGLESHEETS_UPDATE_VALUES_BATCH", champs: { base: "spreadsheet_id" }, grille: { onglet: "table", ligne: "ligne" }, constantes: { valueInputOption: "RAW" },
    });
    expect(grilleDe("googlesheets", "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND")).toMatchObject({ genre: "ajout", plage: "range", valeurs: "values" });
    expect(grilleDe("googlesheets", "GOOGLESHEETS_UPDATE_VALUES_BATCH")).toMatchObject({ genre: "modification", donnees: "data" });
    expect(grilleDe("googlesheets", "GOOGLESHEETS_VALUES_GET")).toBeUndefined();
    expect(extractionsDe("googlesheets", "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND")).toEqual({ spreadsheetId: "classeur_google" });
    expect(extractionsDe("googlesheets", "GOOGLESHEETS_UPDATE_VALUES_BATCH")).toEqual({ spreadsheet_id: "classeur_google" });
    // Le sas relit les valeurs des deux écritures (cellulesJointes) ; Sheets n'est pas une application fermée de CELLULES.
    expect([recoitDesCellules("googlesheets", "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND"), recoitDesCellules("googlesheets", "GOOGLESHEETS_UPDATE_VALUES_BATCH")]).toEqual([true, true]);
    expect(recoitDesCellules("googlesheets", "GOOGLESHEETS_VALUES_GET")).toBe(false);
    // Docs reste en lecture.
    for (const [n, g] of GESTES) if (g.applications.googledocs) expect(g.genre, n).toBe("lire");
  });

  it("au chargement : une grille hors de sa forme, ailleurs, sans ses constantes, ou une adresse de document dans une écriture, refusées", () => {
    const casse = (geste: string, f: (c: Json, g: Json) => void) => () => {
      const x = structuredClone(table) as Json;
      f(x.gestes[geste].applications.googlesheets, x.gestes[geste]);
      return lireGestes(x);
    };
    const A = "tableurs_bases__ajouter_ligne";
    const M = "tableurs_bases__modifier_ligne";
    expect(casse(A, () => {})).not.toThrow();
    for (const [quoi, f] of [
      ["sans grille", casse(A, (c) => delete c.grille)],
      ["sans la ligne pour une modification", casse(M, (c) => (c.grille = { onglet: "table" }))],
      ["une ligne pour un ajout", casse(A, (c) => (c.grille = { onglet: "table", ligne: "colonne_1" }))],
      ["l'onglet repris par une cellule", casse(A, (c) => (c.grille = { onglet: "colonne_1" }))],
      ["l'onglet inconnu du geste", casse(A, (c) => (c.grille = { onglet: "onglet" }))],
      ["une clé en trop", casse(A, (c) => (c.grille = { onglet: "table", plage: "x" }))],
      ["des valeurs converties", casse(A, (c) => (c.constantes = { ...c.constantes, valueInputOption: "USER_ENTERED" }))],
      ["une constante en moins", casse(A, (c) => delete c.constantes.insertDataOption)],
      ["sans cellules", casse(A, (c) => delete c.cellules)],
      ["une lecture", casse(A, (_c, g) => (g.genre = "lire"))],
      ["une grille sur la lecture", casse("tableurs_bases__lire_table", (c) => (c.grille = { onglet: "table" }))],
      ["un champ libre", casse(A, (c) => (c.champs = { ...c.champs, table: "range" }))],
      ["une adresse de document", casse(A, (c) => {
        delete c.classeurs_google;
        c.documents_google = ["spreadsheetId"];
      })],
    ] as const)
      expect(f, quoi).toThrow(GestesInvalides);
    // L'adresse d'un classeur dans un geste qui engage, vers un outil de Sheets sans grille (la lecture) : refusée au chargement.
    const lecture = structuredClone(table) as Json;
    lecture.gestes[A].applications.googlesheets = structuredClone(lecture.gestes.tableurs_bases__lire_table.applications.googlesheets);
    expect(lecture.gestes[A].applications.googlesheets.outil).toBe("GOOGLESHEETS_VALUES_GET");
    expect(grilleDe("googlesheets", "GOOGLESHEETS_VALUES_GET")).toBeUndefined();
    expect(() => lireGestes(lecture)).toThrow(/googlesheets : classeurs_google hors d'une lecture/);
    // Une adresse de document dans un geste qui engage : jamais, même sur un outil qui la ferme.
    const docs = structuredClone(table) as Json;
    docs.gestes.documents_notes__completer_page.applications.googledocs = { outil: "GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT", version: "20261214_00", champs: { page: "document_id" }, documents_google: ["document_id"], coupe: "docs_texte" };
    expect(() => lireGestes(docs)).toThrow(GestesInvalides);
  });

  it("le fichier de Sheets : des grilles pour ses seuls outils, ajout ou modification, jamais à moitié", () => {
    const fichier = APPLICATIONS.find((f) => f.application === "googlesheets")!;
    const lire = (f: (x: Json) => void) => () => {
      const x = structuredClone({ version: 1, ...fichier }) as Json;
      f(x);
      return lireApplication("googlesheets", x);
    };
    expect(lire(() => {})).not.toThrow();
    expect(lire((x) => (x.grilles = { GOOGLEDOCS_X: { donnees: "data", constantes: { a: 1 } } }))).toThrow(new ApplicationsInvalides("googlesheets.json, grilles, GOOGLEDOCS_X : outil hors de l'application"));
    expect(lire((x) => (x.grilles.GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND = { plage: "range", constantes: { a: 1 } }))).toThrow(ApplicationsInvalides);
    expect(lire((x) => (x.grilles.GOOGLESHEETS_UPDATE_VALUES_BATCH = { donnees: "data", plage: "range", valeurs: "values", constantes: { a: 1 } }))).toThrow(ApplicationsInvalides);
    expect(lire((x) => (x.grilles.GOOGLESHEETS_UPDATE_VALUES_BATCH = { donnees: "data" }))).toThrow(ApplicationsInvalides);
  });
});

describe("ajouter-ligne et mettre-a-jour-ligne par Google Sheets", () => {
  it("ajouter : proposée avec l'adresse, une ligne aux rangs des lettres, null ailleurs ; au « oui », l'identifiant seul part", async () => {
    const { titulaire, id, item } = await ajoutPropose("a8-ajout@exemple.fr");
    expect(await executions()).toEqual([]);
    const proposee = await entreeProposee(titulaire, item);
    expect(proposee).toEqual({
      spreadsheetId: CLASSEUR, range: "'Feuille 1'", values: [["2026-12-20", null, "Atelier Rive"]], valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", majorDimension: "ROWS",
    });
    expect((await oui(titulaire, item)).statut).toBe(200);
    expect(await executions()).toEqual([
      { outil: "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", version: "20261215_00", args: { ...proposee, spreadsheetId: ID_C } },
    ]);
    expect(await etat(titulaire, id)).toBe("finie");
  });

  it("modifier : une cellule par paire, « '<onglet>'!<lettre><ligne> » ; au « oui », l'identifiant seul part", async () => {
    const { titulaire } = await titulaireAvec("a8-maj@exemple.fr", "googlesheets");
    const r = await lancer(titulaire, MISE_A_JOUR, MAJ_ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [p] = await enAttente(titulaire, r.id);
    expect(p.outil).toBe(MODIFIER);
    const proposee = await entreeProposee(titulaire, p.id as number);
    expect(proposee).toEqual({
      spreadsheet_id: CLASSEUR,
      data: [{ range: "'Suivi 2026'!B12", values: [["Payé"]] }, { range: "'Suivi 2026'!D12", values: [["1200"]] }],
      valueInputOption: "RAW",
    });
    expect(await executions()).toEqual([]);
    expect((await oui(titulaire, p.id as number)).statut).toBe(200);
    expect(await executions()).toEqual([{ outil: "GOOGLESHEETS_UPDATE_VALUES_BATCH", version: "20261215_00", args: { ...proposee, spreadsheet_id: ID_C } }]);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("calendrier-editorial : une ligne proposée par publication, ses quatre cellules aux lettres tapées ; chaque « oui » l'écrit", async () => {
    const posts = [
      { date: "2027-01-05", canal: "LinkedIn", titre: "L'ouverture", texte: "Nous ouvrons le 3 mars." },
      { date: "2027-01-12", canal: "Instagram", titre: "L'atelier du samedi", texte: "Un atelier de pain au levain." },
    ];
    const { titulaire } = await titulaireAvec("a8-calendrier@exemple.fr", "googlesheets");
    const r = await lancer(titulaire, premier("calendrier-editorial"), {
      texte: `Le plan de janvier. EXTRAIT:${JSON.stringify({ publications: posts })}`, base: CLASSEUR, table: "Calendrier", colonne_date: "A", colonne_canal: "B", colonne_titre: "C", colonne_texte: "E",
    });
    expect(r).toMatchObject({ etat: "en_pause" });
    const props = await enAttente(titulaire, r.id);
    expect(props.map((p) => p.outil)).toEqual([AJOUTER, AJOUTER]);
    expect(await entreeProposee(titulaire, props[0].id as number)).toMatchObject({ spreadsheetId: CLASSEUR, range: "'Calendrier'", values: [["2027-01-05", "LinkedIn", "L'ouverture", null, "Nous ouvrons le 3 mars."]] });
    for (const p of props) expect((await oui(titulaire, p.id as number)).statut).toBe(200);
    expect((await executions()).map((x) => [x.args.spreadsheetId, x.args.values[0][2]])).toEqual([[ID_C, "L'ouverture"], [ID_C, "L'atelier du samedi"]]);
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("refusés au lancement : une lettre hors de sa forme ou reprise, un numéro hors du sien, un onglet ou un numéro non tapés exactement ; rien ne part", async () => {
    const { titulaire } = await titulaireAvec("a8-formes@exemple.fr", "googlesheets");
    for (const colonne of ["AAA", "a", "Nom", "A1", ""])
      expect(await lancer(titulaire, AJOUT, { ...AJOUT_ENTREE, colonne_1: colonne }), colonne).toMatchObject({ refus: expect.any(String) });
    expect(await lancer(titulaire, AJOUT, { ...AJOUT_ENTREE, colonne_2: "C" })).toMatchObject({ refus: expect.any(String) });
    for (const ligne of ["0", "01", "10000000", "-1", "12a"]) expect(await lancer(titulaire, MISE_A_JOUR, { ...MAJ_ENTREE, ligne }), ligne).toEqual({ refus: "identifiant" });
    expect(await lancer(titulaire, MISE_A_JOUR, { ...MAJ_ENTREE, colonne_2: "B" })).toMatchObject({ refus: expect.any(String) });
    for (const t of ["Feuille'1", "A!B"]) expect(await lancer(titulaire, AJOUT, { ...AJOUT_ENTREE, table: t }), t).toEqual({ refus: "identifiant" });
    const sauf = (k: string) => Object.keys(MAJ_ENTREE).filter((x) => x !== k);
    expect(await lancer(titulaire, MISE_A_JOUR, MAJ_ENTREE, { exacts: sauf("ligne") })).toEqual({ refus: "identifiant" });
    expect(await lancer(titulaire, MISE_A_JOUR, MAJ_ENTREE, { exacts: sauf("table") })).toEqual({ refus: "identifiant" });
    expect(await lancer(titulaire, MISE_A_JOUR, MAJ_ENTREE, { exacts: sauf("base") })).toEqual({ refus: "identifiant" });
    expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    expect(await executions()).toEqual([]);
  });

  it("piégé : une valeur qui commence par « = » part telle quelle, en texte (RAW) ; une adresse de classeur en valeur n'est jamais extraite", async () => {
    const formule = '=IMPORTRANGE("x";"A1")';
    const { titulaire, item } = await ajoutPropose("a8-piege@exemple.fr", { ...AJOUT_ENTREE, colonne_1: "A", valeur_1: formule, colonne_2: "B", valeur_2: "+41 (0)22" });
    expect((await oui(titulaire, item)).statut).toBe(200);
    const [x] = await executions();
    expect(x.args.values).toEqual([[formule, "+41 (0)22"]]);
    expect(x.args.valueInputOption).toBe("RAW");
    // L'adresse d'un autre classeur en valeur : jamais remplacée par son identifiant ; le sas la lit comme toute valeur.
    await viderJournaux();
    const autre = `https://docs.google.com/spreadsheets/d/${ID_D}/edit`;
    const t = await titulaireAvec("a8-piege-adresse@exemple.fr", "googlesheets");
    const r = await lancer(t.titulaire, AJOUT, { ...AJOUT_ENTREE, colonne_1: "A", valeur_1: autre, colonne_2: "B", valeur_2: "x" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [p] = await enAttente(t.titulaire, r.id);
    expect((await entreeProposee(t.titulaire, p.id as number)).values).toEqual([[autre, "x"]]);
    expect((await oui(t.titulaire, p.id as number)).statut).toBe(200);
    const [e] = await executions();
    expect(e.args.spreadsheetId).toBe(ID_C);
    expect(e.args.values).toEqual([[autre, "x"]]);
    expect(JSON.stringify(await executions())).not.toContain(`"${ID_D}"`);
  });
});

describe("le pont juge les valeurs jointes, dans l'ordre des paires et dans celui des colonnes", () => {
  it("un numéro de carte coupé entre deux colonnes, dans leur ordre ou non : refusé, rien n'est proposé, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("a8-sas@exemple.fr", "googlesheets");
    for (const [l1, l2] of [["A", "B"], ["B", "A"]]) {
      const r = await lancer(titulaire, AJOUT, { ...AJOUT_ENTREE, colonne_1: l1, valeur_1: "4111 1111", colonne_2: l2, valeur_2: "1111 1111" });
      expect(await etat(titulaire, r.id), `${l1}${l2}`).toBe("echec");
      expect(await enAttente(titulaire, r.id)).toEqual([]);
    }
    expect(await executions()).toEqual([]);
    // Chaque moitié seule passe : c'est bien la jonction qui est refusée.
    const r = await lancer(titulaire, AJOUT, { ...AJOUT_ENTREE, colonne_1: "A", valeur_1: "4111 1111", colonne_2: "C", valeur_2: "x" });
    expect(r).toMatchObject({ etat: "en_pause" });
  });

  it("modifier : une carte ou un IBAN coupés entre deux colonnes, dans l'ordre des paires ou des colonnes, refusés ; rien n'est proposé, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("a8-sas-maj@exemple.fr", "googlesheets");
    // Les deux ordres d'accord ; dans l'ordre des paires seulement (D puis B) ; dans l'ordre des colonnes seulement (la fin
    // donnée d'abord, en D).
    for (const [debut, fin] of [["4111 1111", "1111 1111"], ["BE68 5390", "0754 7034"]])
      for (const [l1, v1, l2, v2] of [["B", debut, "D", fin], ["D", debut, "B", fin], ["D", fin, "B", debut]]) {
        const r = await lancer(titulaire, MISE_A_JOUR, { ...MAJ_ENTREE, colonne_1: l1, valeur_1: v1, colonne_2: l2, valeur_2: v2 });
        expect(await etat(titulaire, r.id), `${l1} ${v1} | ${l2} ${v2}`).toBe("echec");
        expect(await enAttente(titulaire, r.id)).toEqual([]);
      }
    expect(await executions()).toEqual([]);
    // Chaque moitié seule passe : c'est bien la jonction qui est refusée.
    for (const v of ["4111 1111", "BE68 5390"]) {
      const r = await lancer(titulaire, MISE_A_JOUR, { ...MAJ_ENTREE, colonne_1: "B", valeur_1: v, colonne_2: "D", valeur_2: "x" });
      expect(r, v).toMatchObject({ etat: "en_pause" });
    }
  });
});

describe("le « oui » : la paire rebâtie pour un workflow seulement", () => {
  it("une proposition hors d'un workflow (un agent en conversation) : l'adresse est refusée, rien ne part", async () => {
    const { titulaire, item } = await ajoutPropose("a8-conversation@exemple.fr");
    // La même proposition, rattachée à une tâche qui n'est pas un workflow : aucun geste, aucune paire.
    await lignes(titulaire, "UPDATE a_valider SET tache = 'conversation-a8' WHERE id = ?", item);
    expect(await dans(titulaire, async (m) => workflows.gesteDeLaProposition(vrai(m), "conversation-a8", AJOUTER))).toBeUndefined();
    expect(await trancher(titulaire, item)).toBe("adresse Google : extraction hors d'un workflow");
    expect((await oui(titulaire, item)).statut).not.toBe(200);
    expect(await executions()).toEqual([]);
    // La proposition reste : rien n'est dit fait.
    expect((await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", item))[0].etat).toBe("en_attente");
  });

  it("une adresse qui ne donne pas d'identifiant (une clé collée) : refusée au « oui », rien ne part", async () => {
    const { titulaire, item } = await ajoutPropose("a8-cle@exemple.fr");
    const cle = `https://docs.google.com/spreadsheets/d/AIza${"B".repeat(35)}/edit`;
    await reecrireEntree(titulaire, item, (e) => (e.spreadsheetId = cle));
    expect(await dans(titulaire, async (m) => {
      try {
        return extraitsAuOui(vrai(m), AJOUTER, { spreadsheetId: cle });
      } catch (x) {
        return (x as Error).message;
      }
    })).toBe("adresse Google : identifiant introuvable");
    expect(await trancher(titulaire, item)).toBe("adresse Google : identifiant introuvable");
    expect((await oui(titulaire, item)).statut).not.toBe(200);
    expect(await executions()).toEqual([]);
  });

  it("la paire rebâtie : l'identifiant de l'adresse gardée ; un identifiant nu, rien à rebâtir ; une lecture ou un autre outil, rien", async () => {
    const { titulaire } = await titulaireAvec("a8-paires@exemple.fr", "googlesheets");
    const paires = (outil: string, e: Json) => dans(titulaire, async (m) => extraitsAuOui(vrai(m), outil, e));
    expect(await paires(AJOUTER, { spreadsheetId: CLASSEUR })).toEqual([{ chemin: "spreadsheetId", adresse: CLASSEUR, identifiant: ID_C }]);
    expect(await paires(MODIFIER, { spreadsheet_id: CLASSEUR })).toEqual([{ chemin: "spreadsheet_id", adresse: CLASSEUR, identifiant: ID_C }]);
    expect(await paires(AJOUTER, { spreadsheetId: ID_C })).toEqual([]);
    expect(await paires(AJOUTER, { spreadsheetId: DOCUMENT })).toEqual([]);
    expect(await paires("envoyer_mail", { a: CLASSEUR })).toEqual([]);
    // La lecture du classeur, sans grille : aucune paire rebâtie, même avec l'adresse à sa forme.
    expect(await paires("t_c-googlesheets__GOOGLESHEETS_VALUES_GET", { spreadsheet_id: CLASSEUR, range: "Feuille 1" })).toEqual([]);
  });

  it("le fichier de Sheets changé entre la proposition et le « oui » : rien ne part, le workflow en échec gestes_changes", async () => {
    const { titulaire, id, item } = await ajoutPropose("a8-changes@exemple.fr");
    await reecrireEtat(titulaire, id, (e) => {
      expect(e.empreintes.tableurs_bases__ajouter_ligne).toMatch(/^[0-9a-f]{64}$/);
      e.empreintes.tableurs_bases__ajouter_ligne = "0".repeat(64);
    });
    const r = await oui(titulaire, item);
    expect(r.statut).not.toBe(200);
    expect(await executions()).toEqual([]);
    expect(await etat(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
  });
});

describe("le plancher d'Excel, de Word, de OneDrive, de Dropbox et de Box", () => {
  const A8 = ["excel", "microsoft_word", "one_drive", "dropbox", "box"];
  const lecture = (nom: string) => ({ nom, description: "Gets the values.", schema: {}, annotations: { readOnlyHint: true } });
  const ecriture = (nom: string) => ({ nom, description: "Adds a row.", schema: {}, annotations: {} });
  const serveur = (a: string) => ({ id: `c-${a}`, nom: a, url: "", composio: true }) as unknown as ServeurCatalogue;

  it("cinq fichiers, sans geste, leurs seuls outils au plancher ; aucun pour SharePoint", () => {
    for (const a of A8) {
      const f = APPLICATIONS.find((x) => x.application === a)!;
      expect(Object.keys(f).sort(), a).toEqual(["application", "au_plancher"]);
      expect(f.au_plancher!.length, a).toBeGreaterThan(0);
      for (const [, g] of GESTES) expect(g.applications[a], a).toBeUndefined();
    }
    expect(APPLICATIONS.some((x) => x.application === "share_point")).toBe(false);
    expect(auPlancherDeclare("share_point", "SHARE_POINT_UPLOAD_FILE")).toBe(false);
    expect(APPLICATIONS.find((x) => x.application === "microsoft_word")!.au_plancher).toContain("MICROSOFT_WORD_CREATE_DOCX");
  });

  it("chaque outil listé est au plancher, « engager » même marqué lecture ; un outil non listé reste « engager », sans plancher", () => {
    for (const a of A8) {
      for (const o of APPLICATIONS.find((x) => x.application === a)!.au_plancher!) {
        expect(auPlancherDeclare(a, o), o).toBe(true);
        expect(genreTiers(lecture(o) as never, serveur(a)), o).toBe("engager");
      }
    }
    for (const [a, o] of [
      ["excel", "EXCEL_ADD_TABLE_ROW"], ["microsoft_word", "MICROSOFT_WORD_APPEND_CONTENT"], ["one_drive", "ONE_DRIVE_CREATE_FOLDER"], ["dropbox", "DROPBOX_CREATE_FOLDER"], ["box", "BOX_CREATE_FOLDER"],
    ]) {
      expect(auPlancherDeclare(a, o), o).toBe(false);
      expect(auPlancher(ecriture(o)), o).toBe(false);
      expect(genreTiers(ecriture(o) as never, serveur(a)), o).toBe("engager");
    }
    // Un outil marqué lecture dont le nom commence par GET : « lire » hors du plancher, « engager » une fois au plancher.
    expect(genreTiers(lecture("DROPBOX_GET_METADATA") as never, serveur("dropbox"))).toBe("lire");
    expect(auPlancherDeclare("dropbox", "DROPBOX_GET_COPY_REFERENCE")).toBe(true);
    expect(genreTiers(lecture("DROPBOX_GET_COPY_REFERENCE") as never, serveur("dropbox"))).toBe("engager");
    // Les deux écritures de Sheets : « engager », proposées, jamais au plancher.
    for (const o of ["GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", "GOOGLESHEETS_UPDATE_VALUES_BATCH"]) {
      expect(auPlancherDeclare("googlesheets", o), o).toBe(false);
      expect(genreTiers(ecriture(o) as never, serveur("googlesheets")), o).toBe("engager");
    }
  });
});

describe("au déploiement", () => {
  it("les pauses des écritures sans application connue et celles qui lisent Sheets changent ; Airtable et Coda, non", async () => {
    // Les données d'avant A8, rebâties : sans les deux correspondances de Sheets, son fichier sans grilles ni les deux champs
    // fermés, sans les cinq fichiers du plancher.
    const gestes = structuredClone(DONNEES_LIVREES.gestes) as Json;
    delete gestes.tableurs_bases__ajouter_ligne.applications.googlesheets;
    delete gestes.tableurs_bases__modifier_ligne.applications.googlesheets;
    const sheets = structuredClone(DONNEES_LIVREES.fichiers.get("googlesheets")) as Json;
    delete sheets.grilles;
    delete sheets.champs_fermes.GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND;
    delete sheets.champs_fermes.GOOGLESHEETS_UPDATE_VALUES_BATCH;
    const A8 = ["excel", "microsoft_word", "one_drive", "dropbox", "box"];
    const fichiers = new Map([...DONNEES_LIVREES.fichiers].filter(([a]) => !A8.includes(a)).map(([a, x]) => [a, a === "googlesheets" ? sheets : x] as const));
    const avant = { gestes, fichiers };
    const change = async (geste: string, a?: string) => (await empreinteGesteDe(avant, geste, a ? [a] : undefined)) !== (await empreinteGesteDe(DONNEES_LIVREES, geste, a ? [a] : undefined));
    for (const [geste, a] of [
      ["tableurs_bases__ajouter_ligne", "airtable"],
      ["tableurs_bases__modifier_ligne", "airtable"],
      ["tableurs_bases__modifier_ligne", "coda"],
      ["tableurs_bases__chercher_ligne", "airtable"],
    ] as const)
      expect(await change(geste, a), `${geste} ${a}`).toBe(false);
    // La lecture de Sheets : son fichier a changé (grilles, champs fermés), donc son empreinte aussi.
    expect(await change("tableurs_bases__lire_table", "googlesheets")).toBe(true);
    expect(await change("tableurs_bases__lire_table", "airtable")).toBe(false);
    for (const geste of ["tableurs_bases__ajouter_ligne", "tableurs_bases__modifier_ligne", "tableurs_bases__lire_table"]) expect(await change(geste), geste).toBe(true);
    for (const geste of ["tableurs_bases__chercher_ligne", "documents_notes__lire_page"]) expect(await change(geste), geste).toBe(false);
  });
});
