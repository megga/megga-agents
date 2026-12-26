// La migration 37 → 38 (src/titulaire/schema.ts) : les personnes et les faits gardent leurs lignes et leurs numéros, et un
// numéro effacé ne ressert plus ; le lien dit à l'accueil est reconnu comme celui du titulaire.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { dans, inscrire, viderJournaux } from "./c3-outils";

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });

/** Les deux tables comme au schéma 37, avec des trous dans leurs numéros. */
const AVANT = [
  "DROP TABLE personnes",
  "DROP TABLE faits",
  `CREATE TABLE faits (
    id INTEGER PRIMARY KEY, attribut_c TEXT NOT NULL, valeur_c TEXT NOT NULL, source TEXT NOT NULL,
    certitude REAL NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, sensible INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
    ref INTEGER, vu INTEGER NOT NULL DEFAULT 1, expire_le INTEGER)`,
  `CREATE TABLE personnes (
    id INTEGER PRIMARY KEY, nom_c TEXT NOT NULL, courriel_c TEXT, lien_c TEXT, tutoiement INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
    vu INTEGER NOT NULL DEFAULT 1, certitude REAL NOT NULL DEFAULT 0.3)`,
  "INSERT INTO personnes VALUES (2, 'n2', 'c2', 'l2', 1, 'accueil', 1, 10, 4, 1), (5, 'n5', NULL, NULL, 0, 'accueil', 1, 11, 1, 1), (9, 'n9', 'c9', 'l9', 0, 'gmail_envoyes', 0, 12, 3, 0.66)",
  "INSERT INTO faits VALUES (3, 'a3', 'v3', 'seance', 1, 1, 1, 20, NULL, 1, 99), (7, 'a7', 'v7', 'gmail_envoyes', 0.3, 0, 0, 21, 42, 2, NULL)",
  "UPDATE reglages SET valeur = '37' WHERE cle = 'schema'",
];

const lignes = (m: any) => ({
  personnes: m.sql("SELECT id, nom_c, courriel_c, lien_c, lien_dit, tutoiement, source, confirme, cree_le, vu, certitude FROM personnes ORDER BY id").map((x: object) => Object.values(x)),
  faits: m.sql("SELECT id, attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu, expire_le, personne FROM faits ORDER BY id").map((x: object) => Object.values(x)),
});
const ATTENDU = {
  personnes: [
    [2, "n2", "c2", "l2", 1, 1, "accueil", 1, 10, 4, 1],
    [5, "n5", null, null, 0, 0, "accueil", 1, 11, 1, 1],
    [9, "n9", "c9", "l9", 0, 0, "gmail_envoyes", 0, 12, 3, 0.66],
  ],
  faits: [
    [3, "a3", "v3", "seance", 1, 1, 1, 20, null, 1, 99, null],
    [7, "a7", "v7", "gmail_envoyes", 0.3, 0, 0, 21, 42, 2, null, null],
  ],
};

beforeEach(viderJournaux);

describe("la migration 37 → 38", () => {
  it("garde chaque ligne sous son numéro, une fois ou rejouée ; le dernier numéro effacé ne ressert pas", async () => {
    const { titulaire } = await inscrire("migration-38@exemple.fr");
    await dans(titulaire, async (m: any) => AVANT.forEach((q) => m.sql(q)));
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => ({ schema: m.reglage("schema"), ...lignes(m) }))).toEqual({ schema: String(VERSION_SCHEMA), ...ATTENDU });
    // Une version mal lue la rejoue : rien ne change.
    await dans(titulaire, async (m: any) => m.poser("schema", 37));
    await reveiller(titulaire);
    const apres = await dans(titulaire, async (m: any) => {
      const l = lignes(m);
      m.sql("DELETE FROM personnes WHERE id = 9");
      m.sql("DELETE FROM faits WHERE id = 7");
      m.sql("INSERT INTO personnes (nom_c, source, cree_le) VALUES ('n', 'accueil', 0)");
      m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, cree_le) VALUES ('a', 'v', 'accueil', 1, 0)");
      return { ...l, neufs: [m.sql("SELECT MAX(id) AS id FROM personnes")[0].id, m.sql("SELECT MAX(id) AS id FROM faits")[0].id], tables: m.sql("SELECT name FROM sqlite_master WHERE name LIKE '%\\_38' ESCAPE '\\'") };
    });
    expect(apres).toEqual({ ...ATTENDU, neufs: [10, 8], tables: [] });
  });

  it("une instance neuve et une instance migrée ont les mêmes colonnes", async () => {
    const [neuve, migree] = [(await inscrire("migration-38-neuve@exemple.fr")).titulaire, (await inscrire("migration-38-migree@exemple.fr")).titulaire];
    await dans(migree, async (m: any) => AVANT.forEach((q) => m.sql(q)));
    await reveiller(migree);
    const colonnes = (titulaire: string) =>
      dans(titulaire, async (m: any) =>
        ["personnes", "faits"].map((t) => [m.sql(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${t}') ORDER BY name`), /AUTOINCREMENT/.test(m.sql("SELECT sql FROM sqlite_master WHERE name = ?", t)[0].sql)]),
      );
    expect(await colonnes(migree)).toEqual(await colonnes(neuve));
    expect((await colonnes(neuve)).map((x) => x[1])).toEqual([true, true]);
  });

  it("une instance pas encore née, construite sous le schéma 37, prend les nouvelles colonnes", async () => {
    const { titulaire } = await inscrire("migration-38-naissance@exemple.fr");
    await dans(titulaire, async (m: any) => {
      AVANT.forEach((q) => m.sql(q));
      m.sql("DELETE FROM reglages WHERE cle = 'schema'");
    });
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => ({ schema: m.reglage("schema") ?? null, ...lignes(m) }))).toEqual({ schema: null, ...ATTENDU });
  });
});
