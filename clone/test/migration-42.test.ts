// La migration 41 → 42 (src/titulaire/schema.ts) : les brouillons gardent leurs lignes et leurs numéros, et un numéro effacé ne
// ressert plus ; la suite part du plus grand que la base connaît encore.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, MIGRATIONS, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { dans, inscrire, viderJournaux } from "./c3-outils";

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });

/** La table comme au schéma 41, vide. */
const AVANT = [
  "DROP TABLE brouillons",
  `CREATE TABLE brouillons (
    id INTEGER PRIMARY KEY, mail INTEGER NOT NULL UNIQUE, texte_c TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'propose',
    cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL)`,
  "UPDATE reglages SET valeur = '41' WHERE cle = 'schema'",
];
/** La même, avec trois brouillons et des trous dans leurs numéros. */
const PLEINE = [...AVANT, "INSERT INTO brouillons VALUES (2, 31, 't2', 'garde', 10, 15), (5, 12, 't5', 'propose', 11, 11), (9, 20, 't9', 'ecarte', 12, 18)"];
const ATTENDU = [
  [2, 31, "t2", "garde", 10, 15],
  [5, 12, "t5", "propose", 11, 11],
  [9, 20, "t9", "ecarte", 12, 18],
];

const lignes = (m: any) => m.sql("SELECT id, mail, texte_c, etat, cree_le, maj_le FROM brouillons ORDER BY id").map((x: object) => Object.values(x));
/** Le plus grand numéro donné, tel que SQLite le garde. */
const suite = (m: any) => m.sql("SELECT name, seq FROM sqlite_sequence WHERE name LIKE 'brouillons%'");
/** Le numéro que prend un brouillon de plus. */
const suivant = (m: any): number => {
  m.sql("INSERT INTO brouillons (mail, texte_c, cree_le, maj_le) SELECT IFNULL(MAX(mail), 0) + 1, 't', 0, 0 FROM brouillons");
  return m.dernier();
};

beforeEach(viderJournaux);

describe("la migration 41 → 42", () => {
  it("garde chaque ligne sous son numéro ; rejouée, elle ne change rien, la suite ne recule pas et il ne reste rien d'elle", async () => {
    const { titulaire } = await inscrire("migration-42@exemple.fr");
    await dans(titulaire, async (m: any) => PLEINE.forEach((q) => m.sql(q)));
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => ({ schema: m.reglage("schema"), lignes: lignes(m) }))).toEqual({ schema: String(VERSION_SCHEMA), lignes: ATTENDU });
    // Le brouillon suivant s'efface : seule la suite se souvient de lui. Une version mal lue rejoue la migration.
    await dans(titulaire, async (m: any) => {
      expect(suivant(m)).toBe(10);
      m.sql("DELETE FROM brouillons WHERE id = 10");
      m.poser("schema", 41);
    });
    await reveiller(titulaire);
    expect(
      await dans(titulaire, async (m: any) => ({
        lignes: lignes(m),
        suite: suite(m),
        tables: m.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%brouillons%'"),
        suivant: suivant(m),
      })),
    ).toEqual({ lignes: ATTENDU, suite: [{ name: "brouillons", seq: 10 }], tables: [{ name: "brouillons" }], suivant: 11 });
  });

  it.each([
    ["aucun", 0, 0, 0, 0],
    ["celui d'une ligne", 9, 3, 4, 9],
    ["celui d'un exemple, sa ligne effacée", 4, 9, 3, 9],
    ["le compteur des brouillons préparés", 3, 4, 9, 9],
  ])("la suite part du plus grand numéro que la base connaît : %s", async (_, ligne, exemple, compteur, connu) => {
    const { titulaire } = await inscrire(`migration-42-suite-${ligne}-${exemple}-${compteur}@exemple.fr`);
    await dans(titulaire, async (m: any) => {
      AVANT.forEach((q) => m.sql(q));
      if (ligne) m.sql("INSERT INTO brouillons VALUES (?, 1, 't', 'garde', 0, 0)", ligne);
      if (exemple) m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, ref) VALUES ('mail:pro', 't', 'retouche', 0, ?)", -exemple);
      if (compteur) m.sql("INSERT INTO compteurs (nom, valeur) VALUES ('brouillons_prepares', ?)", compteur);
      // Le numéro d'un mail, un exemple sans numéro et un autre compteur n'y comptent pas.
      m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, ref) VALUES ('mail:pro', 't', 'gmail_envoyes', 0, 50), ('mail', 't', 'retouche', 0, NULL)");
      m.sql("INSERT INTO compteurs (nom, valeur) VALUES ('brouillons_gardes', 50)");
    });
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => [lignes(m).length, suite(m), suivant(m)])).toEqual([ligne ? 1 : 0, [{ name: "brouillons", seq: connu }], connu + 1]);
  });

  it("une instance au schéma 6, le premier à avoir des brouillons, passe toutes les migrations", async () => {
    const { titulaire } = await inscrire("migration-42-ancienne@exemple.fr");
    await dans(titulaire, async (m: any) => {
      PLEINE.forEach((q) => m.sql(q));
      // Sans les colonnes ajoutées depuis, ni les index, qui les lisent.
      for (const x of m.sql("SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")) m.sql(`DROP INDEX ${x.name}`);
      for (const [version, requetes] of Object.entries(MIGRATIONS))
        for (const q of Number(version) > 6 ? requetes : []) {
          const ajout = q.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/);
          if (ajout) m.sql(`ALTER TABLE ${ajout[1]} DROP COLUMN ${ajout[2]}`);
        }
      m.poser("schema", 6);
    });
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => ({ schema: m.reglage("schema"), lignes: lignes(m), suite: suite(m) }))).toEqual({
      schema: String(VERSION_SCHEMA),
      lignes: ATTENDU,
      suite: [{ name: "brouillons", seq: 9 }],
    });
  });

  it("une instance pas encore née, construite sous le schéma 41, a la table refaite", async () => {
    const { titulaire } = await inscrire("migration-42-naissance@exemple.fr");
    await dans(titulaire, async (m: any) => {
      PLEINE.forEach((q) => m.sql(q));
      m.sql("DELETE FROM reglages WHERE cle = 'schema'");
    });
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m: any) => ({ schema: m.reglage("schema") ?? null, lignes: lignes(m), suite: suite(m) }))).toEqual({
      schema: null,
      lignes: ATTENDU,
      suite: [{ name: "brouillons", seq: 9 }],
    });
  });

  it("une instance neuve et une instance migrée ont la même table ; la neuve ne passe par aucune migration", async () => {
    const [neuve, migree] = [(await inscrire("migration-42-neuve@exemple.fr")).titulaire, (await inscrire("migration-42-migree@exemple.fr")).titulaire];
    await dans(migree, async (m: any) => PLEINE.forEach((q) => m.sql(q)));
    await reveiller(migree);
    const table = (titulaire: string) =>
      dans(titulaire, async (m: any) => ({
        colonnes: m.sql(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('brouillons')`),
        uniques: m.sql(`SELECT c.name FROM pragma_index_list('brouillons') i, pragma_index_info(i.name) c WHERE i."unique" = 1`),
        auto: /AUTOINCREMENT/.test(m.sql("SELECT sql FROM sqlite_master WHERE name = 'brouillons'")[0].sql),
      }));
    expect(await table(migree)).toEqual(await table(neuve));
    expect(await table(neuve)).toMatchObject({ uniques: [{ name: "mail" }], auto: true });
    // La migration aurait posé la suite, même à zéro.
    expect(await dans(neuve, async (m) => suite(m))).toEqual([]);
  });
});
