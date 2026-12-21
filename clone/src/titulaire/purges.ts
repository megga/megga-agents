// Les purges de nuit des lignes closes (plan 29, lot S9, décision 10 ; choix de Julien du 14.12.2026), par la nuit des mesures
// (mesures.ts) : 500 lignes au plus par table et par nuit. Les identifiants croissent avec le temps : chaque table est parcourue
// par son id, sous la première ligne trop récente (la borne), jamais par une colonne de date sans index. Une ligne encore
// référencée n'est jamais effacée : celle d'une tâche dont un workflow est ouvert (en cours, en pause, prêt), dont une reprise
// attend, est prête ou tourne, ou dont une proposition attend ; une proposition qu'un workflow attend ; un épisode dont une
// sortie reste. Les questions ne portent que sur des personnes et des faits : aucune ne tient une de ces lignes.
// La cause d'un épisode (raison_c, lot J2) se vide à 30 jours, même pour une tâche encore tenue : l'épisode reste, rien d'autre
// n'y change, et rien ne la référence. Un lot à part, de 500 aussi : un épisode vidé n'est pas effacé.

import type { Magasin } from "./magasin";

export const LOT_PURGE = 500;
const JOUR = 86_400_000;
/**
 * Les mesures, les sorties closes et leurs épisodes, les épisodes : 400 jours. Les propositions closes : 90 jours. La cause d'un
 * épisode (raison_c) : 30 jours.
 */
export const GARDE = { mesures: 400 * JOUR, sorties: 400 * JOUR, episodes: 400 * JOUR, a_valider: 90 * JOUR, raisons: 30 * JOUR } as const;
/** Les comptes du score d'apprentissage des épisodes effacés (apprentissage.ts, acquis), pour que le score ne bouge pas. */
export const SCORE_PURGE = { validations: "apprentissage_validations_purgees", sansRetouche: "apprentissage_sans_retouche_purgees" } as const;

const SORTIES_CLOSES = "('parti', 'annule', 'echec', 'incertain')";

/**
 * La tâche `t` d'une ligne n'est tenue par rien d'ouvert, ni elle ni sa tâche de départ (taches.trace, arret.racineDe : la
 * demande qui a confié une tâche fille) : ni workflow, ni reprise, ni proposition qui attend.
 */
const tacheLibre = (t: string) => `(${t} IS NULL OR NOT EXISTS (
  SELECT 1 FROM (SELECT ${t} AS x UNION SELECT trace FROM taches WHERE id = ${t} AND trace IS NOT NULL) l
  WHERE EXISTS (SELECT 1 FROM workflows w WHERE w.id = l.x AND w.etat IN ('en_cours', 'en_pause', 'prete'))
  OR EXISTS (SELECT 1 FROM reprises r WHERE r.tache = l.x AND r.etat IN ('attend', 'prete', 'en_cours'))
  OR EXISTS (SELECT 1 FROM a_valider a WHERE a.tache = l.x AND a.etat = 'en_attente')))`;

/**
 * La borne d'une table : l'id de sa première ligne d'après `avant`, parmi celles que garde `filtre` s'il est dit ; sans elle,
 * toutes les lignes sont plus anciennes. Le filtre d'un index partiel le fait lire seul, jamais toute la table.
 */
const borne = (m: Magasin, table: string, colonne: string, avant: number, filtre?: string): number =>
  m.sql<{ id: number }>(`SELECT id FROM ${table} WHERE ${filtre ? `${filtre} AND ` : ""}${colonne} >= ? ORDER BY id LIMIT 1`, avant)[0]?.id ??
  Number.MAX_SAFE_INTEGER;

/**
 * Les épisodes effacés : leurs comptes du score d'abord reportés dans les réglages (SCORE_PURGE), dans la même écriture, puis
 * effacés. Rend leur nombre.
 */
function effacerEpisodes(m: Magasin, ids: number[]): number {
  if (!ids.length) return 0;
  const liste = JSON.stringify(ids);
  const c = m.sql<{ v: number | null; s: number | null }>(
    `SELECT SUM(resultat IN ('valide', 'valide_lot', 'retouche')) AS v, SUM(resultat IN ('valide', 'valide_lot')) AS s FROM episodes WHERE id IN (SELECT value FROM json_each(?))`,
    liste,
  )[0];
  if (c?.v) m.poser(SCORE_PURGE.validations, Number(m.reglage(SCORE_PURGE.validations) ?? 0) + c.v);
  if (c?.s) m.poser(SCORE_PURGE.sansRetouche, Number(m.reglage(SCORE_PURGE.sansRetouche) ?? 0) + c.s);
  return m.sql("DELETE FROM episodes WHERE id IN (SELECT value FROM json_each(?)) RETURNING id", liste).length;
}

/**
 * Une nuit de purges. Synchrone de bout en bout : rien ne s'écrit entre la lecture d'une ligne et son effacement, et le report
 * du score se fait dans la même écriture que l'effacement des épisodes. Rend les lignes effacées, par table.
 */
export function purgerNuit(m: Magasin, maintenant = Date.now()): Record<string, number> {
  const n: Record<string, number> = {};
  // Les mesures de plus de 400 jours, déjà poussées vers l'annuaire (la marque) : la clé commence par le jour.
  const mesures = Math.min(maintenant - GARDE.mesures, Number(m.reglage("mesures_poussees") ?? -1) + 1);
  n.mesures_workflows = m.sql(
    `DELETE FROM mesures_workflows WHERE (jour, workflow, specialiste, lanceur, issue, motif) IN
     (SELECT jour, workflow, specialiste, lanceur, issue, motif FROM mesures_workflows WHERE jour < ? ORDER BY jour LIMIT ?) RETURNING jour`,
    mesures, LOT_PURGE,
  ).length;
  n.mesures_gestes = m.sql(
    `DELETE FROM mesures_gestes WHERE (jour, geste, application, version, issue, motif) IN
     (SELECT jour, geste, application, version, issue, motif FROM mesures_gestes WHERE jour < ? ORDER BY jour LIMIT ?) RETURNING jour`,
    mesures, LOT_PURGE,
  ).length;

  // Les propositions closes, 90 jours après la plus tardive de leur création et de leur échéance ; jamais une qu'un workflow
  // attend (workflows.attend), ni une d'une tâche encore tenue.
  const avantV = maintenant - GARDE.a_valider;
  n.a_valider = m.sql(
    `DELETE FROM a_valider WHERE id IN (
       SELECT v.id FROM a_valider v WHERE v.id < ? AND v.etat <> 'en_attente' AND MAX(v.cree_le, v.expire_le) < ?
       AND v.id NOT IN (SELECT attend FROM workflows WHERE attend IS NOT NULL) AND ${tacheLibre("v.tache")}
       ORDER BY v.id LIMIT ?) RETURNING id`,
    borne(m, "a_valider", "cree_le", avantV), avantV, LOT_PURGE,
  ).length;

  // Les sorties closes (parties, annulées, en échec) de plus de 400 jours dont la tâche n'est plus tenue ; leur épisode avec
  // elles, quand plus aucune sortie (une en attente, par exemple) ne le porte.
  const avantS = maintenant - GARDE.sorties;
  const sorties = m.sql<{ id: number; episode: number | null }>(
    `SELECT s.id, s.episode FROM sorties s LEFT JOIN episodes e ON e.id = s.episode
     WHERE s.id < ? AND s.etat IN ${SORTIES_CLOSES} AND s.cree_le < ? AND ${tacheLibre("e.tache")}
     ORDER BY s.id LIMIT ?`,
    borne(m, "sorties", "cree_le", avantS), avantS, LOT_PURGE,
  );
  n.sorties = m.sql("DELETE FROM sorties WHERE id IN (SELECT value FROM json_each(?)) RETURNING id", JSON.stringify(sorties.map((s) => s.id))).length;
  // Leur épisode, si plus aucune sortie ne le porte.
  const deleurs = [...new Set(sorties.flatMap((s) => (s.episode === null ? [] : [s.episode])))].filter((e) => !m.sql("SELECT 1 FROM sorties WHERE episode = ? LIMIT 1", e).length);
  n.episodes_des_sorties = effacerEpisodes(m, deleurs);

  // Les épisodes de plus de 400 jours sans sortie, d'une tâche qui n'est plus tenue.
  // Le lot de la table compte aussi les épisodes des sorties.
  const avantE = maintenant - GARDE.episodes;
  const reste = LOT_PURGE - n.episodes_des_sorties;
  const episodes = (reste <= 0 ? [] : m
    .sql<{ id: number }>(
      `SELECT e.id FROM episodes e WHERE e.id < ? AND e.le < ? AND NOT EXISTS (SELECT 1 FROM sorties s WHERE s.episode = e.id) AND ${tacheLibre("e.tache")}
       ORDER BY e.id LIMIT ?`,
      borne(m, "episodes", "le", avantE), avantE, reste,
    ))
    .map((x) => x.id);
  n.episodes = effacerEpisodes(m, episodes);

  // Les causes des épisodes de plus de 30 jours (lot J2), remises à NULL ; l'épisode reste tel quel. Par l'index partiel
  // episodes_raison (schema.ts) : la borne et le parcours ne lisent que les épisodes qui gardent une cause.
  const avantR = maintenant - GARDE.raisons;
  // Les lots sont relancés tant qu'il en reste (Julien, 21.12.2026) : la garde des 30 jours tient même pour un gros tri en
  // observation. La lecture ignore aussi toute cause plus ancienne (journal.ts, lectures.ts).
  const borneR = borne(m, "episodes", "le", avantR, "raison_c IS NOT NULL");
  n.episodes_raisons = 0;
  for (;;) {
    const k = m.sql(
      `UPDATE episodes SET raison_c = NULL WHERE id IN (
         SELECT id FROM episodes WHERE raison_c IS NOT NULL AND id < ? AND le < ? ORDER BY id LIMIT ?) RETURNING id`,
      borneR, avantR, LOT_PURGE,
    ).length;
    n.episodes_raisons += k;
    if (k < LOT_PURGE) break;
  }
  for (const [table, k] of Object.entries(n)) if (k) m.compter(`purges_${table}`, k);
  return n;
}
