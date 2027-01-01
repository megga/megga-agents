// La migration 21 → 22 (lot F du multi-agents, src/titulaire/schema.ts) : la table des échanges reçoit, une seule fois pour
// les lots F, G et H, l'agent à qui appartient chaque échange, la tâche qui l'a produit et ses pièces jointes.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, MIGRATIONS, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, toutDechiffre, viderJournaux } from "./c3-outils";

const lignes = (titulaire: string, requete: string) => dans(titulaire, async (m) => m.sql(requete));
const colonnes = (titulaire: string) => lignes(titulaire, "SELECT name FROM pragma_table_info('echanges')").then((l) => l.map((c) => c.name));

/** Le schéma d'avant le lot F (version 21) : des échanges sans agent, sans tâche, sans pièces. */
const avant = (titulaire: string, ...garder: string[]) =>
  dans(titulaire, async (m) => {
    m.sql("DROP INDEX IF EXISTS echanges_tache");
    m.sql("DROP INDEX echanges_agent");
    for (const c of ["agent", "tache", "pieces"].filter((c) => !garder.includes(c))) m.sql(`ALTER TABLE echanges DROP COLUMN ${c}`);
    m.sql("UPDATE reglages SET valeur = '21' WHERE cle = 'schema'");
  });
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

describe("la migration 21 → 22", () => {
  it("un clone au schéma 21, migré, garde ses échanges : tous au clone, sans tâche ni pièces ; l'index est posé", async () => {
    const { jeton, titulaire } = await inscrire("migration-22@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    await appel("/messages", jeton, { texte: "Et demain ?" });
    await avant(titulaire);
    expect(await colonnes(titulaire)).not.toContain("agent");
    const echanges = await lignes(titulaire, "SELECT id, auteur, canal, texte_c, fil, le, cartes FROM echanges ORDER BY id");
    expect(echanges.length).toBeGreaterThanOrEqual(4);
    const donnees = await tout(titulaire);

    expect(MIGRATIONS[22]).toHaveLength(3);
    await reveiller(titulaire);
    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(45);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
    expect(await tout(titulaire)).toEqual(donnees);
    expect(await lignes(titulaire, "SELECT id, auteur, canal, texte_c, fil, le, cartes FROM echanges ORDER BY id")).toEqual(echanges);
    expect(await lignes(titulaire, "SELECT DISTINCT agent, tache, pieces FROM echanges")).toEqual([{ agent: 1, tache: null, pieces: null }]);
    expect(await lignes(titulaire, "SELECT name FROM pragma_index_info('echanges_agent') ORDER BY seqno")).toEqual([{ name: "agent" }, { name: "id" }]);
    // Une ligne écrite sans nommer l'agent (le code d'avant, s'il revenait) reste au clone.
    await lignes(titulaire, "INSERT INTO echanges (auteur, canal, texte_c, fil, le) VALUES ('clone', 'app', 'x', 0, 1)");
    expect(await lignes(titulaire, "SELECT agent FROM echanges ORDER BY id DESC LIMIT 1")).toEqual([{ agent: 1 }]);
  });

  it("reprise à moitié (une colonne déjà là), elle pose les autres sans casse", async () => {
    const { jeton, titulaire } = await inscrire("migration-22-moitie@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    await avant(titulaire, "agent");
    await reveiller(titulaire);
    expect(await colonnes(titulaire)).toEqual(expect.arrayContaining(["agent", "tache", "pieces"]));
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
    expect(await lignes(titulaire, "SELECT DISTINCT agent FROM echanges")).toEqual([{ agent: 1 }]);
  });

  it("un clone qui naît a les trois colonnes et l'index", async () => {
    const { jeton, titulaire } = await inscrire("migration-22-neuf@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    expect(await colonnes(titulaire)).toEqual(["id", "auteur", "canal", "texte_c", "fil", "le", "cartes", "agent", "tache", "pieces", "v_c", "cherche", "photos"]);
    expect(await lignes(titulaire, "SELECT name, \"notnull\", dflt_value FROM pragma_table_info('echanges') WHERE name IN ('agent', 'tache', 'pieces') ORDER BY cid")).toEqual([
      { name: "agent", notnull: 1, dflt_value: "1" },
      { name: "tache", notnull: 0, dflt_value: null },
      { name: "pieces", notnull: 0, dflt_value: null },
    ]);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'echanges_agent'")).toEqual([{ n: 1 }]);
  });

  it("une instance pas encore née, construite sous la version 21, reçoit les colonnes et l'index", async () => {
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v21"));
    await runInDurableObject(vierge, async (o, etat) => {
      etat.storage.sql.exec("DROP INDEX IF EXISTS echanges_tache");
      etat.storage.sql.exec("DROP INDEX echanges_agent");
      for (const c of ["agent", "tache", "pieces"]) etat.storage.sql.exec(`ALTER TABLE echanges DROP COLUMN ${c}`);
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
      const noms = etat.storage.sql.exec("SELECT name FROM pragma_table_info('echanges')").toArray().map((c) => c.name);
      expect(noms).toEqual(expect.arrayContaining(["agent", "tache", "pieces"]));
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'echanges_agent'").one().n).toBe(1);
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});
