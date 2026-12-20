// La garde des gestes (outils/garde-gestes.mjs) : la comparaison de la table des gestes aux listes d'outils, sur des listes
// écrites ici ; aucun appel au réseau. Et la garde tenue à jour de commun/gestes.ts, les clés d'une correspondance lues dans
// son texte, et des fichiers des applications (atelier/gabarits/catalogue/_applications), leurs cellules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CLES_CONNUES, comparer, deprecie, extraireCellules, lireApplications, nomsDesFormes, rendre, URL_API } from "./garde-gestes.mjs";

const V = "20261211_00";
/** Un outil tel que la liste le rend. */
const outil = (slug, proprietes, requis = [], plus = {}) => ({
  slug,
  name: slug,
  version: V,
  is_deprecated: false,
  deprecated: { is_deprecated: false },
  tags: [],
  input_parameters: { type: "object", properties: Object.fromEntries(proprietes.map((p) => [p, { type: "string" }])), required: requis },
  ...plus,
});
const geste = (applications, required = []) => ({
  genre: "engager",
  entree: { type: "object", properties: { a: { type: "string" }, b: { type: "string" } }, required },
  applications,
});
const table = (gestes) => ({ version: 1, gestes });
const seul = (res) => {
  assert.equal(res.correspondances.length, 1);
  return res.correspondances[0];
};

test("une correspondance juste : bonne, sans remarque ; la sortie dit 0", () => {
  const res = comparer(table({ g: geste({ app: { outil: "APP_X", version: V, champs: { a: "x", b: "y.z" }, constantes: { k: 1 } } }, ["a"]) }), {
    app: [outil("APP_X", ["x", "y", "k"], ["x", "k"])],
  });
  assert.deepEqual(seul(res), { geste: "g", application: "app", outil: "APP_X", problemes: [], infos: [] });
  assert.equal(res.bloquants, 0);
  assert.match(rendre(res), /^g · app · APP_X : bon\nBilan : 1 correspondance sur 1 application, 0 problème bloquant, 0 information\.$/);
});

test("un outil absent de la liste", () => {
  const r = seul(comparer(table({ g: geste({ app: { outil: "APP_X", version: V, champs: {} } }) }), { app: [outil("APP_Y", [])] }));
  assert.deepEqual(r.problemes, ["outil absent de la liste"]);
});

test("un outil déprécié, par son booléen, son bloc, son étiquette ou son nom ; la version vivante du même nom l'emporte", () => {
  const c = { outil: "APP_X", version: V, champs: {} };
  for (const plus of [{ is_deprecated: true }, { deprecated: { is_deprecated: true } }, { tags: ["Deprecated"] }, { name: "Create a record (Deprecated)" }]) {
    assert.equal(deprecie(outil("APP_X", [], [], plus)), true);
    const res = comparer(table({ g: geste({ app: c }) }), { app: [outil("APP_X", [], [], plus), outil("APP_Y", [])] });
    assert.deepEqual(seul(res).problemes, ["outil déprécié : le relais l'écarte"]);
    assert.equal(res.bloquants, 1);
  }
  const res = comparer(table({ g: geste({ app: c }) }), { app: [outil("APP_X", [], [], { is_deprecated: true }), outil("APP_X", [])] });
  assert.deepEqual(seul(res).problemes, []);
});

test("un champ inconnu de l'outil, par le premier nom de chaque chemin, quelle que soit la liste qui le porte", () => {
  const c = {
    outil: "APP_X",
    version: V,
    champs: { a: "Ligne.0.Montant", b: "connu" },
    constantes: { "absent.sous": "v" },
    dates: { "date_absente": "hier" },
    prefixes: { connu: "p/" },
    identite: { auteur: "linkedin_personne" },
    libres: ["Ligne.0.Note"],
    entiers: ["connu"],
    uuids: ["equipe"],
    tables_airtable: ["tableIdOrName"],
  };
  const r = seul(comparer(table({ g: geste({ app: c }) }), { app: [outil("APP_X", ["connu", "tableIdOrName"])] }));
  assert.deepEqual(r.problemes, [
    "champ inconnu de l'outil : Ligne (champs, libres)",
    "champ inconnu de l'outil : equipe (uuids)",
    "champ inconnu de l'outil : absent (constantes)",
    "champ inconnu de l'outil : date_absente (dates)",
    "champ inconnu de l'outil : auteur (identite)",
  ]);
});

test("un schéma d'entrée dont une clé nomme le fournisseur, à tout niveau : bloquant ; le même nom dans une valeur ne compte pas", () => {
  // Le nom pris dans l'adresse de l'API, sans être écrit ici.
  const nom = new URL(URL_API).hostname.split(".").at(-2);
  const c = { outil: "APP_X", version: V, champs: { a: "x" } };
  const nommee = outil("APP_X", ["x"], [], { input_parameters: { type: "object", properties: { x: { type: "string" }, options: { type: "object", properties: { [`${nom}_message`]: { type: "string" } } } } } });
  const res = comparer(table({ g: geste({ app: c }) }), { app: [nommee] });
  assert.deepEqual(seul(res).problemes, ["schéma d'entrée avec une clé qui nomme le fournisseur : l'instance n'offre pas l'outil"]);
  assert.equal(res.bloquants, 1);
  assert.doesNotMatch(rendre(res), new RegExp(nom, "i"));
  const saine = outil("APP_X", ["x"], [], { input_parameters: { type: "object", properties: { x: { type: "string", description: `Sent by ${nom}.` } } } });
  assert.deepEqual(seul(comparer(table({ g: geste({ app: c }) }), { app: [saine] })).problemes, []);
});

test("un champ requis par l'outil que rien ne pose ; posé par un champ facultatif du geste : une information", () => {
  const c = { outil: "APP_X", version: V, champs: { a: "x", b: "y" } };
  const r = seul(comparer(table({ g: geste({ app: c }, ["a"]) }), { app: [outil("APP_X", ["x", "y", "z"], ["x", "y", "z"])] }));
  assert.deepEqual(r.problemes, ["champ requis par l'outil, jamais posé : z"]);
  assert.deepEqual(r.infos, ["champ requis par l'outil, posé seulement si le geste reçoit b : y"]);
});

test("une identité, une constante ou les cellules posent un requis ; les cellules suivent le fichier de l'application", () => {
  const linkedin = { outil: "LI_POST", version: V, champs: { a: "commentary" }, identite: { author: "linkedin_personne" } };
  const r1 = seul(comparer(table({ g: geste({ linkedin }, ["a"]) }), { linkedin: [outil("LI_POST", ["commentary", "author"], ["commentary", "author"])] }));
  assert.deepEqual([r1.problemes, r1.infos], [[], []]);
  const airtable = { outil: "AT_CREATE", version: V, champs: { a: "baseId" }, bases_airtable: ["baseId"], cellules: { a: "b" } };
  const liste = { airtable: [outil("AT_CREATE", ["baseId", "records"], ["baseId", "records"])] };
  const r2 = seul(comparer(table({ g: geste({ airtable }, ["a"]) }), liste, { airtable: { outil: "AT_CREATE", chemin: "records.0.fields" } }));
  assert.deepEqual(r2.problemes, []);
  const r3 = seul(comparer(table({ g: geste({ airtable }, ["a"]) }), liste, {}));
  assert.deepEqual(r3.problemes, ["cellules sans chemin trouvé dans le fichier de l'application (_applications, « cellules »)", "champ requis par l'outil, jamais posé : records"]);
  const r4 = seul(comparer(table({ g: geste({ airtable }, ["a"]) }), liste, { airtable: { outil: "AT_AUTRE", chemin: "records.0.fields" } }));
  // Écrites pour un autre outil, les cellules ne posent rien sur celui-ci (W15) : son requis manque aussi.
  assert.deepEqual(r4.problemes, ["cellules écrites pour AT_AUTRE, pas pour cet outil", "champ requis par l'outil, jamais posé : records"]);
  // W15 : la modification d'une ligne pose ses cellules sur son propre outil, à son chemin.
  const r5 = seul(comparer(table({ g: geste({ airtable }, ["a"]) }), liste, { airtable: { outil: "AT_AUTRE", chemin: "x", autres: { AT_CREATE: "records.0.fields" } } }));
  assert.deepEqual(r5.problemes, []);
});

test("des versions mêlées dans une liste vivante : bloquant ; un déprécié d'une autre version n'y compte pas", () => {
  const c = { outil: "APP_X", version: V, champs: {} };
  const mele = comparer(table({ g: geste({ app: c }) }), { app: [outil("APP_X", []), outil("APP_Y", [], [], { version: "20261212_00" }), outil("APP_Z", [], [], { version: undefined })] });
  assert.deepEqual(mele.applications, [{ application: "app", problemes: ["versions mêlées dans la liste : 20261211_00, 20261212_00, sans version ; le relais la refuse"], infos: [] }]);
  assert.equal(mele.bloquants, 1);
  assert.match(rendre(mele), /liste de app :\n {2}bloquant : versions mêlées/);
  const ancien = comparer(table({ g: geste({ app: c }) }), { app: [outil("APP_X", []), outil("APP_Y", [], [], { version: "20250101_00", is_deprecated: true })] });
  assert.deepEqual(ancien.applications, []);
});

test("l'écart de version : une information par application, jamais un problème", () => {
  const vieux = "20261116_01";
  const res = comparer(
    table({ g1: geste({ app: { outil: "APP_X", version: vieux, champs: {} } }), g2: geste({ app: { outil: "APP_Y", version: vieux, champs: {} } }) }),
    { app: [outil("APP_X", []), outil("APP_Y", [])] },
  );
  assert.equal(res.bloquants, 0);
  assert.deepEqual(res.applications, [{ application: "app", problemes: [], infos: [`version ${vieux} dans la table, ${V} dans la liste ; l'appel prend celle de la liste`] }]);
});

test("au-delà de ce que garde le relais : l'outil doit être parmi ceux qu'il lit", () => {
  const items = Array.from({ length: 1001 }, (_, i) => outil(`APP_${String(i).padStart(4, "0")}`, []));
  const t = table({ g: geste({ app: { outil: "APP_1000", version: V, champs: {} } }) });
  const hors = comparer(t, { app: items }, {}, { app: items.slice(0, 1000).map((x) => x.slug) });
  assert.deepEqual(seul(hors).problemes, ["outil hors des 1000 que lit le relais"]);
  assert.deepEqual(hors.applications[0].infos, ["1001 outils vivants : le relais en lit 1000 au plus"]);
  const dans = comparer(t, { app: items }, {}, { app: items.slice(1).map((x) => x.slug) });
  assert.deepEqual(seul(dans).problemes, []);
});

test("une application sans version (à clé, d'essai) est laissée et dite, jamais comparée", () => {
  const res = comparer(
    table({
      g: geste({ woocommerce: { outil: "list_orders", champs: { a: "search" } }, app: { outil: "APP_X", version: V, champs: {} } }),
      h: geste({ woocommerce: { outil: "get_order", champs: {} }, pandadoc: { outil: "send", champs: {} } }),
    }),
    { app: [outil("APP_X", [])] },
  );
  assert.deepEqual(res.laissees, { woocommerce: 2, pandadoc: 1 });
  assert.deepEqual(
    res.correspondances.map((r) => r.application),
    ["app"],
  );
  assert.match(rendre(res), /Sans version, non comparées \(applications à clé ou d'essai\) : pandadoc \(1\), woocommerce \(2\)\./);
});

test("une clé de correspondance que la garde ne lit pas est bloquante", () => {
  const r = seul(comparer(table({ g: geste({ app: { outil: "APP_X", version: V, champs: {}, nouvelle: ["x"] } }) }), { app: [outil("APP_X", ["x"])] }));
  assert.deepEqual(r.problemes, ["clé de correspondance que la garde ne lit pas : nouvelle"]);
});

test("la garde suit commun/gestes.ts et les fichiers des applications : les mêmes clés de correspondance, les mêmes cellules", () => {
  // Les clés fixes d'une correspondance sont écrites dans commun/identifiants.ts, que lireGeste (commun/gestes.ts) reprend avec
  // les noms des formes ; ces noms, dans les fichiers des applications (S2b, « identifiants »).
  const ts = readFileSync(new URL("../commun/gestes.ts", import.meta.url), "utf8");
  assert.ok(ts.includes("clesExactes(c, CLES_REQUISES, [...CLES_FACULTATIVES, ...NOMS_FORMES])"));
  const ids = readFileSync(new URL("../commun/identifiants.ts", import.meta.url), "utf8");
  const liste = (nom) => {
    const m = ids.match(new RegExp(`export const ${nom} = Object\\.freeze\\(\\[([^\\]]+)\\]\\);`));
    assert.ok(m, nom);
    return m[1].split(",").map((s) => JSON.parse(s.trim()));
  };
  const nomsFormes = nomsDesFormes(lireApplications());
  assert.ok(nomsFormes.length >= 12);
  const cles = [...liste("CLES_REQUISES"), ...liste("CLES_FACULTATIVES"), ...nomsFormes];
  assert.deepEqual([...cles].sort(), [...CLES_CONNUES].sort());
  assert.deepEqual(nomsDesFormes({ a: { identifiants: { x: {}, y: {} } }, b: {}, c: { identifiants: { y: {}, z: {} } } }), ["x", "y", "z"]);
  assert.deepEqual(extraireCellules(lireApplications()), {
    airtable: { outil: "AIRTABLE_CREATE_RECORDS", chemin: "records.0.fields", autres: { AIRTABLE_LIST_RECORDS: "filterByFormula", AIRTABLE_UPDATE_RECORD: "fields" } },
    coda: { outil: "update_row_by_id", chemin: "cells" },
    // Lot A8 : les grilles de Google Sheets, la plage de l'ajout posée aussi par le pont.
    googlesheets: {
      outil: "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", chemin: "values", autres: { GOOGLESHEETS_UPDATE_VALUES_BATCH: "data" }, plages: { GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND: "range" },
    },
  });
  assert.deepEqual(extraireCellules({ a: { application: "a" }, b: { cellules: { outil: "B_X", chemin: "rows.0" } } }), { b: { outil: "B_X", chemin: "rows.0" } });
});

test("la table livrée : toutes ses correspondances lues sans clé inconnue, et ses cellules trouvées", () => {
  const t = JSON.parse(readFileSync(new URL("../../atelier/gabarits/catalogue/_gestes.json", import.meta.url), "utf8"));
  const cellules = extraireCellules(lireApplications());
  const res = comparer(t, {}, cellules);
  assert.ok(res.correspondances.length > 0);
  for (const r of res.correspondances) assert.deepEqual(r.problemes, ["outil absent de la liste"], `${r.geste} · ${r.application}`);
});
