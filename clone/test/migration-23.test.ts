// La migration 22 → 23 (lot G du multi-agents, src/titulaire/schema.ts) : chaque tâche peut garder l'heure où le titulaire a
// arrêté sa demande (taches.arret_le). Une instance au schéma 21 passe par 22 puis 23, d'un bloc.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, MIGRATIONS, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, toutDechiffre, viderJournaux } from "./c3-outils";

const lignes = (titulaire: string, requete: string) => dans(titulaire, async (m) => m.sql(requete));
const colonnes = (titulaire: string, table: string) => lignes(titulaire, `SELECT name FROM pragma_table_info('${table}')`).then((l) => l.map((c) => c.name as string));
const schema = (titulaire: string) => lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'");

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });
/** Tout ce que l'instance garde, déchiffré, sans la version du schéma. */
const tout = async (titulaire: string) => {
  const t = await toutDechiffre(titulaire);
  return { ...t, reglages: t.reglages.replace(/^(2[1-9]|3[0-9]|40|41|42|43|44|45)$/m, "") };
};

beforeEach(viderJournaux);

describe("la migration 22 → 23", () => {
  it("un clone au schéma 22, migré deux fois, garde ses données ; ses tâches n'ont pas d'arrêt", async () => {
    const { jeton, titulaire } = await inscrire("migration-23@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    await dans(titulaire, async (m) => {
      m.sql("ALTER TABLE taches DROP COLUMN arret_le");
      m.sql("UPDATE reglages SET valeur = '22' WHERE cle = 'schema'");
    });
    expect(await colonnes(titulaire, "taches")).not.toContain("arret_le");
    const donnees = await tout(titulaire);

    expect(MIGRATIONS[23]).toEqual(["ALTER TABLE taches ADD COLUMN arret_le INTEGER"]);
    await reveiller(titulaire);
    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(45);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    expect(await colonnes(titulaire, "taches")).toContain("arret_le");
    expect(await tout(titulaire)).toEqual(donnees);
    expect(await lignes(titulaire, "SELECT DISTINCT arret_le FROM taches")).toEqual([{ arret_le: null }]);
  });

  it("un clone au schéma 21 passe par 22 et 23 d'un bloc", async () => {
    const { jeton, titulaire } = await inscrire("migration-21-23@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    await dans(titulaire, async (m) => {
      m.sql("DROP INDEX IF EXISTS echanges_tache");
      m.sql("DROP INDEX echanges_agent");
      for (const c of ["agent", "tache", "pieces"]) m.sql(`ALTER TABLE echanges DROP COLUMN ${c}`);
      m.sql("ALTER TABLE taches DROP COLUMN arret_le");
      m.sql("UPDATE reglages SET valeur = '21' WHERE cle = 'schema'");
    });
    const donnees = await tout(titulaire);
    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    expect(await colonnes(titulaire, "echanges")).toEqual(expect.arrayContaining(["agent", "tache", "pieces"]));
    expect(await colonnes(titulaire, "taches")).toContain("arret_le");
    expect(await tout(titulaire)).toEqual(donnees);
    // Le clone travaille ensuite : une demande s'arrête et se lit comme une neuve.
    expect((await appel("/messages", jeton, { texte: "Et demain ?" })).statut).toBe(200);
  });

  it("une instance pas encore née, construite sous la version 22 : la colonne manquante dit sa version", async () => {
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v22"));
    await runInDurableObject(vierge, async (o, etat) => {
      etat.storage.sql.exec("ALTER TABLE taches DROP COLUMN arret_le");
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
      const noms = etat.storage.sql.exec("SELECT name FROM pragma_table_info('taches')").toArray().map((c) => c.name);
      expect(noms).toContain("arret_le");
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});
