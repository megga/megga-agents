// La garde hors réseau des correspondances des applications à clé (gestes-cle.mjs) : la fonction pure sur des paquets
// fabriqués, puis la table livrée contre les paquets installés.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applicationsDeFamille, chargerApplications, tableLivree, verifierGestesCle } from "./gestes-cle.mjs";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");

const appli = (props, offertes = ["lire_x"], v = { declaree: "1.2.3", installee: "1.2.3" }) => ({ ...v, offertes, props: { lire_x: props } });
const table = (applications) => ({ version: 1, gestes: { g: { genre: "lire", entree: { type: "object", properties: {} }, applications } } });
const CHAMPS = {
  statut: { type: "STATIC_DROPDOWN", required: false, options: [{ value: "envoye" }, { value: "brouillon" }] },
  types: { type: "STATIC_MULTI_SELECT_DROPDOWN", required: false, options: [{ value: "a" }] },
  limite: { type: "NUMBER", required: false, options: [] },
  compte: { type: "SHORT_TEXT", required: true, options: [] },
};

test("une correspondance juste : aucun problème, et l'application comptée", () => {
  const r = verifierGestesCle(table({ app: { outil: "lire_x", champs: { courriel: "compte" }, constantes: { statut: "envoye", "types.0": "a", limite: 5 } } }), { app: appli(CHAMPS) });
  assert.deepEqual(r.problemes, []);
  assert.deepEqual(r.lues, { app: 1 });
});

test("une action absente ou non offerte au modèle", () => {
  const r = verifierGestesCle(table({ app: { outil: "lire_y", champs: {} } }), { app: appli(CHAMPS) });
  assert.deepEqual(r.problemes, ["g, app : action lire_y absente ou non offerte au modèle"]);
});

test("un champ inconnu, par le premier nom de chaque chemin, et un champ requis que rien ne pose", () => {
  const r = verifierGestesCle(table({ app: { outil: "lire_x", champs: {}, constantes: { "absent.0": 1 }, dates: { echeance: "hier" } } }), { app: appli(CHAMPS) });
  assert.deepEqual(r.problemes, [
    "g, app : champ inconnu de l'action : absent (constantes)",
    "g, app : champ inconnu de l'action : echeance (dates)",
    "g, app : champ requis non posé : compte",
  ]);
});

test("une constante d'une liste à choix hors de ses options", () => {
  const r = verifierGestesCle(table({ app: { outil: "lire_x", champs: { c: "compte" }, constantes: { statut: "sent", "types.0": "b" } } }), { app: appli(CHAMPS) });
  assert.deepEqual(r.problemes, ['g, app : constante statut hors des options ("sent")', 'g, app : constante types.0 hors des options ("b")']);
});

test("la version installée égale la version exacte déclarée, sans « ^ » ni « ~ »", () => {
  const r = verifierGestesCle(table({}), {
    a: appli(CHAMPS, [], { declaree: "^1.2.3", installee: "1.2.3" }),
    b: appli(CHAMPS, [], { declaree: "~1.2.3", installee: "1.2.3" }),
    c: appli(CHAMPS, [], { declaree: "1.2.3", installee: "1.2.4" }),
    d: appli(CHAMPS, [], { installee: "1.2.3" }),
  });
  assert.deepEqual(r.problemes, [
    "a : version déclarée non épinglée (^1.2.3)",
    "b : version déclarée non épinglée (~1.2.3)",
    "c : version installée 1.2.4, déclarée 1.2.3",
    "d : version déclarée non épinglée (absente)",
  ]);
});

test("une correspondance qui porte sa version, ou d'une application sans paquet, est laissée", () => {
  const r = verifierGestesCle(table({ app: { outil: "AUTRE", version: "20261201_00", champs: {} }, sources: { outil: "rien", champs: {} } }), { app: appli(CHAMPS) });
  assert.deepEqual(r.problemes, []);
  assert.deepEqual(r.lues, {});
});

test("les familles : les applications faites par un paquet, sans celles de nos sources", () => {
  const texte = ["a", "b"].map((f) => readFileSync(join(ICI, "applications/familles", `${f}.ts`), "utf8")).join("\n");
  const l = applicationsDeFamille(texte);
  const noms = l.map((x) => x.application);
  // Chaque intégration chargée à la demande est lue, sauf celles importées de « ../sources/ ».
  const toutes = [...texte.matchAll(/\n {2}([a-z0-9_]+): async \(\) =>/g)].map((m) => m[1]);
  const sources = [...texte.matchAll(/\n {2}([a-z0-9_]+): async \(\) =>[^\n]*import\("\.\.\/sources\//g)].map((m) => m[1]);
  assert.ok(sources.length > 0);
  assert.deepEqual([...noms].sort(), toutes.filter((n) => !sources.includes(n)).sort());
  for (const x of l) assert.match(x.paquet, /^@activepieces\/piece-[a-z0-9-]+$/);
});

test("la table livrée contre les paquets installés : aucun problème, et chaque correspondance à clé faite par un paquet lue", async () => {
  const { table: t, cellules } = tableLivree();
  const applications = await chargerApplications();
  const r = verifierGestesCle(t, applications, cellules);
  assert.deepEqual(r.problemes, []);
  // Les correspondances sans version des applications chargées, comptées depuis la table : toutes lues.
  const attendues = {};
  for (const g of Object.values(t.gestes))
    for (const [app, c] of Object.entries(g.applications ?? {})) if (Object.hasOwn(applications, app) && c.version === undefined) attendues[app] = (attendues[app] ?? 0) + 1;
  assert.deepEqual(r.lues, Object.fromEntries(Object.entries(attendues).sort()));
  assert.ok(Object.keys(r.lues).length > 0);
});
