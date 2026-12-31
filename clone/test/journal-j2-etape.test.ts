// La migration 32 → 33 (lot J2, src/titulaire/schema.ts) : l'étape de workflow qui a écrit une action, notée à la source sur
// l'épisode (episodes.etape) et sur la proposition (a_valider.etape), recopiée sur l'épisode qui tranche la proposition. Puis
// le Journal (src/titulaire/journal.ts) : il prend l'étape notée, garde sa déduction d'avant pour les lignes sans étape, et
// la clé de chaque étape tient après l'effacement de la ligne du workflow (30 jours après sa fin).

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { etapeDuJournal, PARTAGES } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { page, type Ligne } from "../src/titulaire/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { INDEX, MIGRATIONS, PREUVES, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import * as validation from "../src/titulaire/validation";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, toutDechiffre, viderJournaux, type Magasin } from "./c3-outils";

type Json = Record<string, any>;

/** Les deux colonnes de la migration 33, et leur table. */
const NEUVES = [["episodes", "etape"], ["a_valider", "etape"]] as const;
/** Les colonnes d'avant la migration, relues telles quelles après elle. */
const AVANT = {
  episodes: "SELECT id, tache, domaine, genre, resume_c, resultat, distance, le, raison_c FROM episodes ORDER BY id",
  a_valider: "SELECT id, tache, domaine, genre, outil, entree_c, raison, etat, cree_le, expire_le, motif, noms_c FROM a_valider ORDER BY id",
};

const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const colonnes = (titulaire: string, table: string) => lignes(titulaire, `SELECT name FROM pragma_table_info('${table}')`).then((l) => l.map((c) => c.name as string));
const schema = (titulaire: string) => lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'");
/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });
/** Le schéma d'avant (version 32) : sans les deux colonnes ; `garder`, les tables qui l'ont déjà. */
const avant = (titulaire: string, ...garder: string[]) =>
  dans(titulaire, async (m) => {
    for (const [table, colonne] of NEUVES) if (!garder.includes(table)) m.sql(`ALTER TABLE ${table} DROP COLUMN ${colonne}`);
    m.sql("UPDATE reglages SET valeur = '32' WHERE cle = 'schema'");
  });
/** Tout ce que l'instance garde, déchiffré, sans la version du schéma. */
const tout = async (titulaire: string) => {
  const t = await toutDechiffre(titulaire);
  return { ...t, reglages: t.reglages.replace(/^(32|33|34|35|36|37|38|39|40|41|42|43)$/m, "") };
};
const relire = async (titulaire: string) => ({ episodes: await lignes(titulaire, AVANT.episodes), a_valider: await lignes(titulaire, AVANT.a_valider) });

/** Un clone qui a travaillé : une demande, deux épisodes, une proposition qui attend. */
async function peupler(jeton: string, titulaire: string): Promise<void> {
  expect((await appel("/messages", jeton, { texte: "Bonjour." })).statut).toBe(200);
  await dans(titulaire, async (m) => {
    const tache = (m.sql("SELECT id FROM taches ORDER BY cree_le LIMIT 1")[0]?.id as string | undefined) ?? null;
    const le = Date.now();
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', ?, 'fait', ?)", tache, await m.c("envoyer_mail {}", "episodes:resume"), le);
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'agir', ?, 'refuser', ?)", tache, await m.c("archiver_mail {}", "episodes:resume"), le);
    m.sql(
      "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES (?, 'mails', 'envoyer', 'envoyer_mail', ?, 'r', ?, ?, 'premiere')",
      tache, await m.c(JSON.stringify({ a: "julie@exemple.fr" }), "a_valider:entree"), le, le + 86_400_000,
    );
  });
}

beforeEach(viderJournaux);

describe("la migration 32 → 33", () => {
  it("un clone au schéma 32, migré, garde ses données et reçoit les deux colonnes, vides, en dernier ; un réveil de plus ne change rien", async () => {
    const { jeton, titulaire } = await inscrire("j2-etape-migration@exemple.fr");
    await peupler(jeton, titulaire);
    await avant(titulaire);
    for (const [table, colonne] of NEUVES) expect(await colonnes(titulaire, table)).not.toContain(colonne);
    const donnees = await tout(titulaire);
    const vues = await relire(titulaire);
    expect(vues.episodes).toHaveLength(2);
    expect(vues.a_valider).toHaveLength(1);

    expect(MIGRATIONS[33]).toEqual(["ALTER TABLE episodes ADD COLUMN etape TEXT", "ALTER TABLE a_valider ADD COLUMN etape TEXT"]);
    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(43);
    expect(await schema(titulaire)).toEqual([{ valeur: "43" }]);
    for (const [table, colonne] of NEUVES) {
      expect((await colonnes(titulaire, table)).at(-1)).toBe(colonne);
      expect(await lignes(titulaire, `SELECT DISTINCT ${colonne} FROM ${table}`)).toEqual([{ [colonne]: null }]);
    }
    expect(await relire(titulaire)).toEqual(vues);
    expect(await tout(titulaire)).toEqual(donnees);
    // Aucun index : l'étape se lit avec sa ligne.
    expect(await lignes(titulaire, "SELECT name FROM sqlite_master WHERE type = 'index' AND sql LIKE '%etape%' AND tbl_name IN ('episodes', 'a_valider')")).toEqual([]);

    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "43" }]);
    for (const [table, colonne] of NEUVES) expect((await colonnes(titulaire, table)).filter((c) => c === colonne)).toEqual([colonne]);
    expect(await relire(titulaire)).toEqual(vues);
    expect(await tout(titulaire)).toEqual(donnees);
    // Le clone travaille ensuite comme avant.
    expect((await appel("/messages", jeton, { texte: "Et demain ?" })).statut).toBe(200);
  });

  it("reprise à moitié (une colonne déjà là), elle pose l'autre sans casse", async () => {
    const { jeton, titulaire } = await inscrire("j2-etape-moitie@exemple.fr");
    await peupler(jeton, titulaire);
    await avant(titulaire, "a_valider");
    const vues = await relire(titulaire);
    await reveiller(titulaire);
    expect(await schema(titulaire)).toEqual([{ valeur: "43" }]);
    for (const [table, colonne] of NEUVES) expect((await colonnes(titulaire, table)).filter((c) => c === colonne)).toEqual([colonne]);
    expect(await relire(titulaire)).toEqual(vues);
  });

  it("un clone qui naît a les deux colonnes à leur place ; une instance pas encore née, construite sous la version 32, est reconnue", async () => {
    const { titulaire } = await inscrire("j2-etape-neuf@exemple.fr");
    expect(await schema(titulaire)).toEqual([{ valeur: "43" }]);
    expect((await colonnes(titulaire, "episodes")).slice(-2)).toEqual(["raison_c", "etape"]);
    expect((await colonnes(titulaire, "a_valider")).slice(-3)).toEqual(["noms_c", "etape", "signaux"]);
    expect(PREUVES.filter(([v]) => v === 32)).toEqual([[32, "episodes", "etape"], [32, "a_valider", "etape"]]);

    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v32"));
    await runInDurableObject(vierge, async (o, etat) => {
      for (const [table, colonne] of NEUVES) etat.storage.sql.exec(`ALTER TABLE ${table} DROP COLUMN ${colonne}`);
      etat.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      etat.storage.sql.exec(INDEX);
      for (const [table, colonne] of NEUVES)
        expect(etat.storage.sql.exec(`SELECT name FROM pragma_table_info('${table}')`).toArray().map((c) => c.name)).toContain(colonne);
      expect(etat.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});

// Un vrai workflow du catalogue : l'arrivée d'un salarié, deux étapes du même outil (clone_envoyer_mail) : « envoi », le mail
// de bienvenue, puis « taches-envoi », la liste des tâches au titulaire. Chacune est proposée.
const NOM = "accueil-salarie";
const ID = `${((PARTAGES as Json[]).find((y) => y.nom === NOM)!.specialistes as string[])[0]}.${NOM}`;
const ENTREE = { courriel: "noe@exemple.ch", prenom: "Noé", poste: "Boulanger", arrivee: "2027-01-04", sujet: "Bienvenue", sujet_taches: "Arrivée de Noé" };

/** La demande du titulaire qui lance le workflow : la racine de sa ligne du Journal. */
async function demande(m: Magasin): Promise<string> {
  const id = crypto.randomUUID();
  m.sql(
    "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, cause_c, trace) VALUES (?, 'titulaire', 'standard', 'finie', 0, ?, ?, ?)",
    id, Date.now() - 60_000, await m.c(JSON.stringify({ genre: "demande", texte: "Accueille Noé" }), "taches:cause"), id,
  );
  return id;
}
const lancer = (titulaire: string, parent: string) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(ENTREE);
    return workflows.lancer(vrai(m), ID, ENTREE, { parLeTitulaire: true, parent, tapes: cles, exacts: cles });
  }) as Promise<Json>;
const enAttente = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etape FROM a_valider WHERE tache = ? AND etat = 'en_attente' ORDER BY id", id);
const episodes = (titulaire: string, id: string) => lignes(titulaire, "SELECT resultat, etape FROM episodes WHERE tache = ? ORDER BY id", id);
async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Les étapes de la ligne d'une racine, dans le Journal. */
const etapesDe = async (titulaire: string, racine: string) => {
  const p = await dans(titulaire, async (m) => page(vrai(m), {}));
  const l = [...p.jours.flatMap((j) => j.lignes), ...((p.en_cours ?? []) as Ligne[])].find((x) => x.id === racine);
  return l?.etapes.map((e) => [e.cle, e.issue, e.n]);
};
/** Un épisode écrit comme le moteur l'écrit, avec ou sans son étape. */
async function episode(m: Magasin, tache: string, outil: string, le: number, etape: string | null): Promise<void> {
  m.sql(
    "INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le, etape) VALUES (?, 'mails', 'envoyer', ?, 'valide', ?, ?)",
    tache, await m.c(`${outil} {"a":"noe@exemple.ch","sujet":"Bienvenue"}`, "episodes:resume"), le, etape,
  );
}

describe("l'étape notée par un vrai workflow", () => {
  it("chaque proposition porte son étape, recopiée sur l'épisode de son « oui » ; le Journal les distingue, et les garde après l'effacement du workflow", async () => {
    expect(etapeDuJournal(ID, "envoi")).toBe(`${NOM}:envoi`);
    expect(etapeDuJournal(ID, "taches-envoi")).toBe(`${NOM}:taches-envoi`);
    expect(etapeDuJournal(ID, "inconnue")).toBeNull();
    expect(etapeDuJournal("inconnu.workflow", "envoi")).toBeNull();

    const { jeton, titulaire } = await inscrire("j2-etape-workflow@exemple.fr");
    const racine = await dans(titulaire, demande);
    const r = await lancer(titulaire, racine);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [bienvenue] = await enAttente(titulaire, r.id);
    expect(bienvenue).toMatchObject({ outil: "envoyer_mail", etape: `${NOM}:envoi` });
    await decider(jeton, titulaire, bienvenue.id, "oui");
    const [liste] = await enAttente(titulaire, r.id);
    expect(liste).toMatchObject({ outil: "envoyer_mail", etape: `${NOM}:taches-envoi` });
    await decider(jeton, titulaire, liste.id, "oui");
    expect((await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", r.id))[0].etat).toBe("finie");
    expect(await episodes(titulaire, r.id)).toEqual([
      { resultat: "valide", etape: `${NOM}:envoi` },
      { resultat: "valide", etape: `${NOM}:taches-envoi` },
    ]);
    // La demande elle-même n'a aucune étape.
    expect(await lignes(titulaire, "SELECT etape FROM episodes WHERE tache = ?", racine)).toEqual([]);

    const attendues = [
      [`workflow:${NOM}`, "fait", 1],
      [`workflow:${NOM}:envoi`, "valide", 1],
      [`workflow:${NOM}:taches-envoi`, "valide", 1],
    ];
    expect(await etapesDe(titulaire, racine)).toEqual(attendues);
    // La ligne du workflow effacée (30 jours après sa fin) : chaque action garde la clé de son étape.
    await dans(titulaire, async (m) => {
      m.sql("DELETE FROM workflows WHERE id = ?", r.id);
    });
    expect(await etapesDe(titulaire, racine)).toEqual(attendues.slice(1));
  });

  it("le « non » et l'échéance recopient l'étape de la proposition", async () => {
    const { jeton, titulaire } = await inscrire("j2-etape-non@exemple.fr");
    const racine = await dans(titulaire, demande);
    const r = await lancer(titulaire, racine);
    const [bienvenue] = await enAttente(titulaire, r.id);
    await decider(jeton, titulaire, bienvenue.id, "non");
    expect(await episodes(titulaire, r.id)).toEqual([{ resultat: "refuse", etape: `${NOM}:envoi` }]);

    const r2 = await lancer(titulaire, racine);
    const [autre] = await enAttente(titulaire, r2.id);
    expect(await dans(titulaire, async (m) => validation.expirer(vrai(m), autre.id))).toBe(true);
    expect(await episodes(titulaire, r2.id)).toEqual([{ resultat: "expire", etape: `${NOM}:envoi` }]);
  });

  it("deux tours de la même étape, puis l'autre étape du même outil : notées, chacune la sienne ; devinées (avant le schéma 33), dans l'ordre", async () => {
    const { titulaire } = await inscrire("j2-etape-boucle@exemple.fr");
    const t0 = Date.now() - 50_000;
    const { racine, note, devine } = await dans(titulaire, async (m) => {
      const racine = await demande(m);
      const ids: string[] = [];
      for (const [i, etapes] of [[`${NOM}:envoi`, `${NOM}:envoi`, `${NOM}:taches-envoi`], [null, null, null]].entries()) {
        const id = crypto.randomUUID();
        const le = t0 + i * 10_000;
        m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, parent, trace) VALUES (?, 'mission', 'standard', 'finie', 0, ?, ?, ?)", id, le, racine, racine);
        m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, ?, 8, 'finie', 'x', ?, ?)", id, ID, le, le + 5_000);
        for (const [k, e] of etapes.entries()) await episode(m, id, "envoyer_mail", le + 1_000 * (k + 1), e);
        ids.push(id);
      }
      // Une action sans étape dans un workflow mené depuis le schéma 33 (une identité du compte lue) : la clé de son outil.
      await episode(m, ids[0], "envoyer_mail", t0 + 4_000, null);
      return { racine, note: ids[0], devine: ids[1] };
    });
    expect(note).not.toBe(devine);
    expect(await etapesDe(titulaire, racine)).toEqual([
      [`workflow:${NOM}`, "fait", 1],
      [`workflow:${NOM}:envoi`, "valide", 2],
      [`workflow:${NOM}:taches-envoi`, "valide", 1],
      ["envoyer_mail", "valide", 1],
      [`workflow:${NOM}`, "fait", 1],
      [`workflow:${NOM}:envoi`, "valide", 1],
      [`workflow:${NOM}:taches-envoi`, "valide", 2],
    ]);
  });

  it("à cheval sur le schéma 33 : l'action d'avant la première notée est devinée, celle d'après porte son étape", async () => {
    const { titulaire } = await inscrire("j2-etape-cheval@exemple.fr");
    const t0 = Date.now() - 50_000;
    const racine = await dans(titulaire, async (m) => {
      const racine = await demande(m);
      const id = crypto.randomUUID();
      m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, parent, trace) VALUES (?, 'mission', 'standard', 'finie', 0, ?, ?, ?)", id, t0, racine, racine);
      m.sql("INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, ?, 8, 'finie', 'x', ?, ?)", id, ID, t0, t0 + 5_000);
      // La première étape menée avant le déploiement (NULL), la seconde après.
      await episode(m, id, "envoyer_mail", t0 + 1_000, null);
      await episode(m, id, "envoyer_mail", t0 + 2_000, `${NOM}:taches-envoi`);
      return racine;
    });
    expect(await etapesDe(titulaire, racine)).toEqual([
      [`workflow:${NOM}`, "fait", 1],
      [`workflow:${NOM}:envoi`, "valide", 1],
      [`workflow:${NOM}:taches-envoi`, "valide", 1],
    ]);
  });

  it("hors workflow, rien n'est noté : la proposition d'une demande et l'épisode de son « oui »", async () => {
    const { jeton, titulaire } = await inscrire("j2-etape-demande@exemple.fr");
    const corps = (await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie." })}` })).corps as Json;
    const a = corps.actions[0];
    expect(a).toMatchObject({ outil: "envoyer_mail", decision: "proposer" });
    expect(await lignes(titulaire, "SELECT etape FROM a_valider WHERE id = ?", a.aValider)).toEqual([{ etape: null }]);
    await decider(jeton, titulaire, a.aValider, "oui");
    expect(await lignes(titulaire, "SELECT resultat, etape FROM episodes")).toEqual([{ resultat: "valide", etape: null }]);
  });
});
