// La migration 31 → 32 (lot J2, le moteur du Journal, src/titulaire/schema.ts) : la cause d'un blocage ou d'un échec
// (episodes.raison_c, chiffrée), la clé de la fin d'une tâche qui n'a pas réussi (taches.raison), ce qui restait de la fenêtre
// d'un mail tenu (sorties.reste) ; les index episodes_raison et echanges_tache. Puis la purge des causes à 30 jours
// (src/titulaire/purges.ts), par l'index partiel : jamais toute la table des épisodes.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { GARDE, LOT_PURGE, purgerNuit } from "../src/titulaire/purges";
import { INDEX, MIGRATIONS, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, toutDechiffre, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const JOUR = 86_400_000;
const MAINTENANT = Date.now();
/** Les trois colonnes de la migration 32, et leur table. */
const NEUVES = [["episodes", "raison_c"], ["taches", "raison"], ["sorties", "reste"]] as const;
/** Les colonnes d'avant la migration, relues telles quelles après elle. */
const AVANT = {
  episodes: "SELECT id, tache, domaine, genre, resume_c, resultat, distance, le FROM episodes ORDER BY id",
  taches: "SELECT id, origine, gamme, etat, fil_c, route, credits, cree_le, cause_c, cout, mission, exterieur, masques, services, agent, parent, trace, arret_le FROM taches ORDER BY id",
  sorties: "SELECT id, episode, genre, entree_c, part_le, etat, externe, fil, lien, essais, cree_le, signature FROM sorties ORDER BY id",
};

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const colonnes = (titulaire: string, table: string) => lignes(titulaire, `SELECT name FROM pragma_table_info('${table}')`).then((l) => l.map((c) => c.name as string));
const schema = (titulaire: string) => lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'");
/** Les deux index du lot : leurs colonnes, et la condition qui les rend partiels. */
const index = (titulaire: string) =>
  dans(titulaire, async (m) =>
    ["episodes_raison", "echanges_tache"].map((nom) => ({
      nom,
      colonnes: m.sql(`SELECT name FROM pragma_index_info('${nom}') ORDER BY seqno`).map((c: Json) => c.name),
      sql: m.sql("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?", nom)[0]?.sql ?? null,
    })),
  );
const INDEX_ATTENDUS = [
  { nom: "episodes_raison", colonnes: ["id"], sql: expect.stringMatching(/ON episodes \(id\) WHERE raison_c IS NOT NULL$/) },
  { nom: "echanges_tache", colonnes: ["tache"], sql: expect.stringMatching(/ON echanges \(tache\) WHERE tache IS NOT NULL$/) },
];

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });
/** Le schéma d'avant le lot J2 (version 31) : ni les trois colonnes ni leurs index ; `garder`, les colonnes déjà là. */
const avant = (titulaire: string, version = 31, ...garder: string[]) =>
  dans(titulaire, async (m) => {
    m.sql("DROP INDEX episodes_raison");
    m.sql("DROP INDEX echanges_tache");
    for (const [table, colonne] of NEUVES) if (!garder.includes(colonne)) m.sql(`ALTER TABLE ${table} DROP COLUMN ${colonne}`);
    m.sql("UPDATE reglages SET valeur = ? WHERE cle = 'schema'", String(version));
  });
/** Tout ce que l'instance garde, déchiffré, sans la version du schéma. */
const tout = async (titulaire: string) => {
  const t = await toutDechiffre(titulaire);
  return { ...t, reglages: t.reglages.replace(/^(30|31|32|33|34|35|36|37|38|39|40|41|42|43|44|45)$/m, "") };
};
/** Un clone qui a travaillé : une demande (sa tâche, ses échanges), deux épisodes, deux sorties closes. */
async function peupler(jeton: string, titulaire: string): Promise<void> {
  expect((await appel("/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
  await dans(titulaire, async (m) => {
    const tache = (m.sql("SELECT id FROM taches ORDER BY cree_le LIMIT 1")[0]?.id as string | undefined) ?? null;
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', ?, 'fait', ?)", tache, await m.c("envoyer_mail {}", "episodes:resume"), MAINTENANT);
    const envoi = m.dernier();
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'archiver', ?, 'refuser', ?)", tache, await m.c("archiver_mail {}", "episodes:resume"), MAINTENANT);
    m.sql("INSERT INTO sorties (episode, genre, part_le, etat, externe, fil, cree_le, signature) VALUES (?, 'mail', ?, 'parti', 'g-1', 'f-1', ?, 'Camille')", envoi, MAINTENANT, MAINTENANT);
    m.sql("INSERT INTO sorties (episode, genre, part_le, etat, cree_le) VALUES (?, 'archive', ?, 'echec', ?)", envoi, MAINTENANT, MAINTENANT);
  });
}
const relire = async (titulaire: string) => ({
  episodes: await lignes(titulaire, AVANT.episodes),
  taches: await lignes(titulaire, AVANT.taches),
  sorties: await lignes(titulaire, AVANT.sorties),
});

const purger = (titulaire: string) => dans(titulaire, async (m) => purgerNuit(m as unknown as VraiMagasin, MAINTENANT));
/** Un épisode, avec sa cause chiffrée comme le moteur l'écrit (episodes:raison), ou sans. Rend son id. */
const episode = (titulaire: string, le: number, raison: Json | null, resultat = "refuser") =>
  dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c) VALUES (NULL, 'mails', 'envoyer', ?, ?, ?, ?)",
      await m.c("envoyer_mail {}", "episodes:resume"),
      resultat,
      le,
      raison ? await m.c(JSON.stringify(raison), "episodes:raison") : null,
    );
    return m.dernier();
  });

beforeEach(viderJournaux);

describe("la migration 31 → 32", () => {
  it("un clone au schéma 31, migré, garde ses données et reçoit les trois colonnes, vides, et les deux index", async () => {
    const { jeton, titulaire } = await inscrire("j2-migration@exemple.fr");
    await peupler(jeton, titulaire);
    await avant(titulaire);
    for (const [table, colonne] of NEUVES) expect(await colonnes(titulaire, table)).not.toContain(colonne);
    const donnees = await tout(titulaire);
    const vues = await relire(titulaire);
    expect(vues.taches.length).toBeGreaterThanOrEqual(1);
    expect(vues.episodes).toHaveLength(2);
    expect(vues.sorties).toHaveLength(2);

    expect(MIGRATIONS[32]).toEqual(["ALTER TABLE episodes ADD COLUMN raison_c TEXT", "ALTER TABLE taches ADD COLUMN raison TEXT", "ALTER TABLE sorties ADD COLUMN reste INTEGER"]);
    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(45);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    for (const [table, colonne] of NEUVES) expect((await colonnes(titulaire, table)).at(-1)).toBe(colonne);
    expect(await lignes(titulaire, "SELECT DISTINCT raison_c FROM episodes")).toEqual([{ raison_c: null }]);
    expect(await lignes(titulaire, "SELECT DISTINCT raison FROM taches")).toEqual([{ raison: null }]);
    expect(await lignes(titulaire, "SELECT DISTINCT reste FROM sorties")).toEqual([{ reste: null }]);
    expect(await index(titulaire)).toEqual(INDEX_ATTENDUS);
    expect(await relire(titulaire)).toEqual(vues);
    expect(await tout(titulaire)).toEqual(donnees);

    // Un réveil de plus ne change rien : ni colonne en double, ni version, ni donnée.
    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    for (const [table, colonne] of NEUVES) expect((await colonnes(titulaire, table)).filter((c) => c === colonne)).toEqual([colonne]);
    expect(await index(titulaire)).toEqual(INDEX_ATTENDUS);
    expect(await relire(titulaire)).toEqual(vues);
    expect(await tout(titulaire)).toEqual(donnees);
    // Le clone travaille ensuite comme avant.
    expect((await appel("/messages", jeton, { texte: "Et demain ?" })).statut).toBe(200);
  });

  it("reprise à moitié (une colonne déjà là), elle pose les autres sans casse", async () => {
    const { jeton, titulaire } = await inscrire("j2-migration-moitie@exemple.fr");
    await peupler(jeton, titulaire);
    await avant(titulaire, 31, "raison");
    const vues = await relire(titulaire);
    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    for (const [table, colonne] of NEUVES) expect(await colonnes(titulaire, table)).toContain(colonne);
    expect(await index(titulaire)).toEqual(INDEX_ATTENDUS);
    expect(await relire(titulaire)).toEqual(vues);
  });

  it("un clone au schéma 30 passe par 31 et 32 d'un bloc", async () => {
    const { jeton, titulaire } = await inscrire("j2-migration-30@exemple.fr");
    await peupler(jeton, titulaire);
    await avant(titulaire, 30);
    await lignes(titulaire, "ALTER TABLE missions DROP COLUMN agent");
    const donnees = await tout(titulaire);
    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "45" }]);
    expect(await colonnes(titulaire, "missions")).toContain("agent");
    for (const [table, colonne] of NEUVES) expect(await colonnes(titulaire, table)).toContain(colonne);
    expect(await tout(titulaire)).toEqual(donnees);
  });

  it("un clone qui naît a les trois colonnes à leur place et les deux index", async () => {
    const { titulaire } = await inscrire("j2-migration-neuf@exemple.fr");
    expect(await schema(titulaire)).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
    // etape : la colonne de la migration 33 (test/journal-j2-etape.test.ts), après raison_c.
    expect(await colonnes(titulaire, "episodes")).toEqual(["id", "tache", "domaine", "genre", "resume_c", "resultat", "distance", "le", "raison_c", "etape"]);
    expect((await colonnes(titulaire, "taches")).slice(-2)).toEqual(["arret_le", "raison"]);
    expect((await colonnes(titulaire, "sorties")).slice(-2)).toEqual(["signature", "reste"]);
    expect(await lignes(titulaire, "SELECT name, type, \"notnull\", dflt_value FROM pragma_table_info('sorties') WHERE name = 'reste'")).toEqual([{ name: "reste", type: "INTEGER", notnull: 0, dflt_value: null }]);
    expect(await index(titulaire)).toEqual(INDEX_ATTENDUS);
  });

  it("une instance pas encore née, construite sous la version 31 : une colonne manquante dit sa version", async () => {
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v31"));
    await runInDurableObject(vierge, async (o, etat) => {
      etat.storage.sql.exec("DROP INDEX episodes_raison");
      etat.storage.sql.exec("DROP INDEX echanges_tache");
      for (const [table, colonne] of NEUVES) etat.storage.sql.exec(`ALTER TABLE ${table} DROP COLUMN ${colonne}`);
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
      for (const [table, colonne] of NEUVES)
        expect(etat.storage.sql.exec(`SELECT name FROM pragma_table_info('${table}')`).toArray().map((c) => c.name)).toContain(colonne);
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name IN ('episodes_raison', 'echanges_tache')").one().n).toBe(2);
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});

describe("la purge des causes", () => {
  it("vide la cause des épisodes de plus de 30 jours, garde celle des plus récents ; rien d'autre ne change dans les épisodes", async () => {
    const { titulaire } = await inscrire("j2-purge@exemple.fr");
    expect(GARDE.raisons).toBe(30 * JOUR);
    const regle = { cle: "regle", regle: { id: 4, texte: "Jamais de pièce jointe aux fournisseurs." } };
    const ids = {
      vieille: await episode(titulaire, MAINTENANT - 31 * JOUR, { cle: "regle", regle: { id: 3, texte: "Pas de réponse le dimanche." } }),
      justeAvant: await episode(titulaire, MAINTENANT - 30 * JOUR - 60_000, { cle: "pause" }, "observer"),
      justeApres: await episode(titulaire, MAINTENANT - 30 * JOUR + 60_000, regle),
      recente: await episode(titulaire, MAINTENANT - JOUR, { cle: "passerelle" }, "echec"),
      sansCause: await episode(titulaire, MAINTENANT - 60 * JOUR, null, "fait"),
    };
    const avantPurge = await lignes(titulaire, AVANT.episodes);

    const n = await purger(titulaire);
    expect(n.episodes_raisons).toBe(2);
    expect(n.episodes).toBe(0);
    const causes = await lignes(titulaire, "SELECT id, raison_c IS NOT NULL AS garde FROM episodes WHERE id IN (?, ?, ?, ?, ?) ORDER BY id", ...Object.values(ids));
    expect(Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, causes.find((c) => c.id === id)?.garde]))).toEqual({ vieille: 0, justeAvant: 0, justeApres: 1, recente: 1, sansCause: 0 });
    // La cause gardée se relit avec son contexte, comme l'export et les essais déchiffrent toute colonne « _c ».
    expect(await dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT raison_c FROM episodes WHERE id = ?", ids.justeApres)[0].raison_c, "episodes:raison")))).toEqual(regle);
    expect((await toutDechiffre(titulaire)).episodes).not.toContain("[illisible");
    // Rien d'autre ne change : les épisodes restent, leurs autres colonnes aussi.
    expect(await lignes(titulaire, AVANT.episodes)).toEqual(avantPurge);
    expect(await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = 'purges_episodes_raisons'")).toEqual([{ valeur: 2 }]);

    // La nuit suivante n'a plus rien à vider.
    expect((await purger(titulaire)).episodes_raisons).toBe(0);
    expect(await lignes(titulaire, AVANT.episodes)).toEqual(avantPurge);
  });

  it("une nuit vide toutes les causes échues, par lots de 500 relancés tant qu'il en reste", async () => {
    const { titulaire } = await inscrire("j2-purge-lot@exemple.fr");
    const premiers = await dans(titulaire, async (m) => {
      for (let i = 0; i < LOT_PURGE + 12; i++)
        m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, raison_c) VALUES (NULL, 'mails', 'archiver', 'x', 'observer', ?, 'x')", MAINTENANT - 90 * JOUR + i);
      return m.sql("SELECT id FROM episodes WHERE raison_c IS NOT NULL ORDER BY id LIMIT ?", LOT_PURGE + 1).map((e: Json) => e.id as number);
    });
    expect(premiers.length).toBe(LOT_PURGE + 1);
    expect((await purger(titulaire)).episodes_raisons).toBe(LOT_PURGE + 12);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE raison_c IS NOT NULL")).toEqual([{ n: 0 }]);
    expect((await purger(titulaire)).episodes_raisons).toBe(0);
    // Les épisodes restent tous : seule leur cause s'en va.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE resume_c = 'x'")).toEqual([{ n: LOT_PURGE + 12 }]);
  });

  it("ne lit que l'index partiel des causes : jamais toute la table des épisodes", async () => {
    const { titulaire } = await inscrire("j2-purge-plan@exemple.fr");
    await episode(titulaire, MAINTENANT - 31 * JOUR, { cle: "pause" });
    await episode(titulaire, MAINTENANT - JOUR, { cle: "pause" });
    const plans = await dans(titulaire, async (m: any) => {
      // Les requêtes que la purge lance vraiment, relues par un espion du magasin, puis expliquées.
      const vues: [string, unknown[]][] = [];
      const espion = new Proxy(m, {
        get: (cible, cle) => (cle === "sql" ? (q: string, ...p: unknown[]) => (vues.push([q, p]), cible.sql(q, ...p)) : typeof cible[cle] === "function" ? cible[cle].bind(cible) : cible[cle]),
      });
      purgerNuit(espion as VraiMagasin, MAINTENANT);
      return vues
        .filter(([q]) => q.includes("raison_c"))
        .map(([q, p]) => m.sql(`EXPLAIN QUERY PLAN ${q}`, ...p).map((l: Json) => String(l.detail)) as string[]);
    });
    // La borne, puis la remise à NULL.
    expect(plans).toHaveLength(2);
    for (const plan of plans) {
      expect(plan.join(" | ")).toContain("USING INDEX episodes_raison");
      // Chaque lecture des épisodes passe par l'index partiel, ou par l'id d'une ligne déjà trouvée.
      for (const etape of plan.filter((e) => /\bepisodes\b/.test(e))) expect(etape).toMatch(/USING INDEX episodes_raison|USING INTEGER PRIMARY KEY \(rowid=\?\)/);
    }
  });
});

describe("les index et les réponses", () => {
  it("l'échange d'une tâche se lit par son index", async () => {
    const { titulaire } = await inscrire("j2-index-echanges@exemple.fr");
    const plan = (q: string, ...p: unknown[]) => lignes(titulaire, `EXPLAIN QUERY PLAN ${q}`, ...p).then((l) => l.map((e) => String(e.detail)).join(" | "));
    // Le message qui a lancé une tâche, puis ceux de plusieurs tâches d'un coup (une page du Journal).
    expect(await plan("SELECT agent, id FROM echanges WHERE tache = ? AND auteur = 'titulaire' ORDER BY id LIMIT 1", "t")).toContain("USING INDEX echanges_tache");
    expect(await plan("SELECT tache, agent, MIN(id) AS id FROM echanges WHERE tache IN (SELECT value FROM json_each(?)) GROUP BY tache", '["a","b"]')).toContain("USING INDEX echanges_tache");
  });

  it("la cause chiffrée ne sort ni par le journal ni par l'export", async () => {
    const { jeton, titulaire } = await inscrire("j2-reponses@exemple.fr");
    const id = await episode(titulaire, MAINTENANT, { cle: "regle", regle: { id: 9, texte: "Jamais avant 8 heures." } });
    const chiffre = (await lignes(titulaire, "SELECT raison_c FROM episodes WHERE id = ?", id))[0].raison_c as string;
    for (const chemin of ["/journal", "/export"]) {
      const r = await appel(chemin, jeton);
      expect(r.statut).toBe(200);
      const texte = JSON.stringify(r.corps);
      expect(texte).not.toContain(chiffre);
      expect(texte).not.toContain("raison_c");
    }
  });

  it("l'export rend la cause déchiffrée, la règle citée même supprimée, et la clé de fin d'une tâche", async () => {
    const { jeton, titulaire } = await inscrire("j2-export@exemple.fr");
    const id = await episode(titulaire, MAINTENANT, { cle: "regle", regle: { id: 9, texte: "Jamais avant 8 heures." } });
    await episode(titulaire, MAINTENANT, null);
    await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, cree_le, raison) VALUES ('t-j2-export', 'titulaire', 'standard', 'echec', ?, 'passerelle')", MAINTENANT);
    const r = await appel("/export", jeton);
    expect(r.statut).toBe(200);
    const corps = r.corps as { causes: Json[]; taches: Json[] };
    expect(corps.causes).toEqual([{ episode: id, cle: "regle", regle: { id: 9, texte: "Jamais avant 8 heures." } }]);
    expect(corps.taches.find((t) => t.id === "t-j2-export")).toMatchObject({ etat: "echec", raison: "passerelle" });
  });
});
