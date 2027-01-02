// Les purges de nuit (plan 29, lot S9, décision 10, choix de Julien du 14.12.2026 ; la conversation, les tâches et l'activité,
// choix du 22.12.2026), par la nuit des mesures (mesures.ts) : 500 lignes au plus par table et par nuit, sauf la conversation, les
// tâches et la cause d'un épisode, dont les lots sont relancés jusqu'au bout. Une tâche du Journal attend pourtant ses épisodes,
// qui partent à 500 par nuit.
// Les identifiants croissent avec le temps : chaque table est parcourue par son id, sous la première ligne trop récente (la
// borne), jamais par une colonne de date sans index. Une ligne encore référencée n'est jamais effacée : celle d'une tâche dont
// un workflow est ouvert (en cours, en pause, prêt), dont une reprise attend, est prête ou tourne, ou dont une proposition
// attend ; une proposition qu'un workflow attend ; un épisode dont une sortie reste ; une tâche dont un épisode, une proposition
// ou une tâche fille reste. Les questions ne portent que sur des personnes et des faits : aucune ne tient une de ces lignes.
// La cause d'un épisode (raison_c, lot J2) se vide à 30 jours, même pour une tâche encore tenue : l'épisode reste, rien d'autre
// n'y change, et rien ne la référence. Un lot à part, de 500 aussi : un épisode vidé n'est pas effacé.
// Chaque purge est à part : une panne de l'une, comptée, n'empêche pas les autres.

import { dureeConversations } from "./garde";
import type { Magasin } from "./magasin";
import { effacerEchanges } from "./photos";
import { abandonner } from "./rendus";

export const LOT_PURGE = 500;
const JOUR = 86_400_000;
/**
 * Les durées de la page Confidentialité (site/public/confidentialite, section 8), qui changent ici avec elle. Treize mois
 * (Julien, 22.12.2026) : le Journal (les sorties closes et leurs épisodes, les épisodes, les tâches), l'activité du compte et
 * ses connexions, les en-têtes des mails et des événements lus chez un fournisseur (entetes.ts), que le Journal montre, et les
 * mesures, des nombres sans contenu ; 390 jours, les treize mois les plus courts moins quelques nuits de purge. Les
 * propositions closes : 90 jours. La cause d'un épisode (raison_c) : 30 jours. La conversation : la durée choisie par le
 * titulaire (garde.ts). Le score d'apprentissage ne lit pas les épisodes plus vieux que cette garde (apprentissage.ts,
 * acquis) : leur purge ne le fait pas bouger.
 */
export const GARDE = {
  mesures: 390 * JOUR, sorties: 390 * JOUR, episodes: 390 * JOUR, taches: 390 * JOUR, activite: 390 * JOUR, entetes: 390 * JOUR,
  a_valider: 90 * JOUR, raisons: 30 * JOUR, pont_textes: 9 * JOUR,
} as const;

const SORTIES_CLOSES = "('parti', 'annule', 'echec', 'incertain')";

/** Quelque chose d'ouvert sur la tâche `x`, jugé sur l'état de sa ligne, jamais sur son âge. */
const ouvert = (x: string, propositions = true) => `(EXISTS (SELECT 1 FROM workflows w WHERE w.id = ${x} AND w.etat IN ('en_cours', 'en_pause', 'prete'))
  OR EXISTS (SELECT 1 FROM reprises r WHERE r.tache = ${x} AND r.etat IN ('attend', 'prete', 'en_cours'))${
    propositions ? `
  OR EXISTS (SELECT 1 FROM a_valider a WHERE a.tache = ${x} AND a.etat = 'en_attente')` : ""})`;

/**
 * La tâche `t` d'une ligne n'est tenue par rien d'ouvert, ni elle ni sa tâche de départ (taches.trace, arret.racineDe : la
 * demande qui a confié une tâche fille) : ni workflow, ni reprise, ni proposition qui attend.
 */
const tacheLibre = (t: string) => `(${t} IS NULL OR NOT EXISTS (
  SELECT 1 FROM (SELECT ${t} AS x UNION SELECT trace FROM taches WHERE id = ${t} AND trace IS NOT NULL) l WHERE ${ouvert("l.x")}))`;

/**
 * Comme tacheLibre, sur toute la demande de la tâche `t` : sa tâche de départ (celle qui a lancé son workflow comprise,
 * taches.parent), et ce que cette demande a confié ou lancé (arret.ts, DE_LA_DEMANDE). `propositions` faux : seules une reprise
 * et un workflow la tiennent (le fil d'une tâche, reprise.ts). Quatre SELECT unis : l'instance en refuse plus de cinq. `t` porte
 * l'alias de sa ligne (« t.id »), jamais « taches.id », que la sous-requête lirait sur elle-même.
 */
export const demandeLibre = (t: string, propositions = true) => `(${t} IS NULL OR NOT EXISTS (
  WITH s AS (SELECT COALESCE((SELECT trace FROM taches WHERE id = ${t}), ${t}) AS r),
  d AS (SELECT COALESCE((SELECT COALESCE(p.trace, p.id) FROM taches w JOIN taches p ON p.id = w.parent WHERE w.id = s.r), s.r) AS r FROM s),
  c AS (SELECT r AS id FROM d UNION SELECT g.id FROM d JOIN taches g ON g.trace = d.r)
  SELECT 1 FROM (SELECT ${t} AS x UNION SELECT r FROM s UNION SELECT id FROM c UNION SELECT f.id FROM c JOIN taches f ON f.parent = c.id) l
  WHERE ${ouvert("l.x", propositions)}))`;

/**
 * La borne d'une table : l'id de sa première ligne d'après `avant`, parmi celles que garde `filtre` s'il est dit ; sans elle,
 * toutes les lignes sont plus anciennes. Le filtre d'un index partiel le fait lire seul, jamais toute la table.
 */
const borne = (m: Magasin, table: string, colonne: string, avant: number, filtre?: string): number =>
  m.sql<{ id: number }>(`SELECT id FROM ${table} WHERE ${filtre ? `${filtre} AND ` : ""}${colonne} >= ? ORDER BY id LIMIT 1`, avant)[0]?.id ??
  Number.MAX_SAFE_INTEGER;

/** Les épisodes effacés. Rend leur nombre. */
function effacerEpisodes(m: Magasin, ids: number[]): number {
  if (!ids.length) return 0;
  return m.sql("DELETE FROM episodes WHERE id IN (SELECT value FROM json_each(?)) RETURNING id", JSON.stringify(ids)).length;
}

type Nuit = (m: Magasin, maintenant: number, n: Record<string, number>) => void;

const mesures: Nuit = (m, maintenant, n) => {
  // Les mesures de plus de treize mois, déjà poussées vers l'annuaire (la marque) : la clé commence par le jour.
  const avant = Math.min(maintenant - GARDE.mesures, Number(m.reglage("mesures_poussees") ?? -1) + 1);
  n.mesures_workflows = m.sql(
    `DELETE FROM mesures_workflows WHERE (jour, workflow, specialiste, lanceur, issue, motif) IN
     (SELECT jour, workflow, specialiste, lanceur, issue, motif FROM mesures_workflows WHERE jour < ? ORDER BY jour LIMIT ?) RETURNING jour`,
    avant, LOT_PURGE,
  ).length;
  n.mesures_gestes = m.sql(
    `DELETE FROM mesures_gestes WHERE (jour, geste, application, version, issue, motif) IN
     (SELECT jour, geste, application, version, issue, motif FROM mesures_gestes WHERE jour < ? ORDER BY jour LIMIT ?) RETURNING jour`,
    avant, LOT_PURGE,
  ).length;
};

const propositions: Nuit = (m, maintenant, n) => {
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
  // L'envoi des photos d'une proposition qui n'est plus là (photos-envoi.ts).
  m.sql("DELETE FROM photos_envois WHERE proposition NOT IN (SELECT id FROM a_valider)");
};

const sortiesEtEpisodes: Nuit = (m, maintenant, n) => {
  // Les sorties closes (parties, annulées, en échec) de plus de treize mois dont la tâche n'est plus tenue ; leur épisode avec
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

  // Les épisodes de plus de treize mois sans sortie, d'une tâche qui n'est plus tenue.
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
};

const causes: Nuit = (m, maintenant, n) => {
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
};

/** Les documents lus (documents_lus) de tâches effacées dont plus aucun échange ne reste : plus rien ne s'en sert. */
function oublierLus(m: Magasin, taches: string[]): void {
  if (taches.length)
    m.sql(
      `DELETE FROM documents_lus WHERE tache IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM taches t WHERE t.id = documents_lus.tache)
       AND NOT EXISTS (SELECT 1 FROM echanges e WHERE e.tache = documents_lus.tache)`,
      JSON.stringify(taches),
    );
}

const conversation: Nuit = (m, maintenant, n) => {
  // Les échanges de tous les agents plus vieux que la durée choisie, leur vecteur avec eux ; jamais ceux d'une demande encore
  // ouverte. Un échange de l'accueil effacé laisse sa marque : l'accueil a eu lieu, il ne se rouvre pas (instance.ouvrirAccueil).
  const duree = dureeConversations(m);
  if (duree === null) return;
  const avant = maintenant - duree;
  const fin = borne(m, "echanges", "le", avant);
  let depuis = 0;
  n.echanges = 0;
  for (;;) {
    const l = m.ctx.storage.transactionSync(() => {
      const effaces = m.sql<{ id: number; canal: string; tache: string | null }>(
        `DELETE FROM echanges WHERE id IN (
           SELECT e.id FROM echanges e WHERE e.id > ? AND e.id < ? AND e.le < ? AND ${demandeLibre("e.tache")} ORDER BY e.id LIMIT ?) RETURNING id, canal, tache`,
        depuis, fin, avant, LOT_PURGE,
      );
      if (effaces.some((e) => e.canal === "accueil")) m.poser("accueil_ouvert", 1);
      oublierLus(m, [...new Set(effaces.flatMap((e) => (e.tache ? [e.tache] : [])))]);
      effacerEchanges(m, effaces.map((e) => e.id));
      return effaces;
    });
    n.echanges += l.length;
    if (l.length < LOT_PURGE) break;
    for (const e of l) depuis = Math.max(depuis, e.id);
  }

  // Le texte de la demande recopié pour le Journal (taches.cause_c) : vidé en même temps qu'elle, sur ses tâches filles aussi.
  // Par l'index partiel taches_demande. La cause des autres origines suit la tâche (treize mois).
  n.demandes = 0;
  for (;;) {
    const k = m.sql(
      `UPDATE taches SET cause_c = NULL WHERE id IN (
         SELECT t.id FROM taches t WHERE t.cause_c IS NOT NULL AND t.origine = 'titulaire' AND t.cree_le < ? AND ${demandeLibre("t.id")}
         AND NOT EXISTS (SELECT 1 FROM echanges e WHERE e.tache IN (t.id, t.trace) AND e.auteur = 'titulaire')
         ORDER BY t.cree_le LIMIT ?) RETURNING id`,
      avant, LOT_PURGE,
    ).length;
    n.demandes += k;
    if (k < LOT_PURGE) break;
  }

  // Les routines proposées dans ces échanges : leur carte n'existe plus, et elles sont closes depuis longtemps (48 h).
  const finR = borne(m, "routines_proposees", "cree_le", avant);
  n.routines_proposees = 0;
  for (;;) {
    const k = m.sql(
      `DELETE FROM routines_proposees WHERE id IN (
         SELECT q.id FROM routines_proposees q WHERE q.id < ? AND q.cree_le < ? AND ${demandeLibre("q.tache")}
         AND NOT EXISTS (SELECT 1 FROM echanges e WHERE e.tache = q.tache) ORDER BY q.id LIMIT ?) RETURNING id`,
      finR, avant, LOT_PURGE,
    ).length;
    n.routines_proposees += k;
    if (k < LOT_PURGE) break;
  }
};

/** Des tâches additionnées : leur nombre, leurs crédits, leur coût et le plus grand (lectures.releve). */
export type Somme = { n: number; credits: number; cout: number; maxi: number };
/** Les sommes des tâches effacées : par origine, par mission, et celles qui ont coûté des crédits. */
export type TachesPurgees = { origines: Record<string, Somme>; missions: Record<string, Somme>; payees: Somme };

/** Le réglage qui les reporte : le relevé additionne les tâches depuis la naissance, une purge ne le fait pas baisser. */
const REPORT = "taches_purgees";
const zero = (): Somme => ({ n: 0, credits: 0, cout: 0, maxi: 0 });
export const ajouter = (s: Somme | undefined, x: Somme): Somme => {
  const a = s ?? zero();
  return { n: a.n + x.n, credits: a.credits + x.credits, cout: a.cout + x.cout, maxi: Math.max(a.maxi, x.maxi) };
};
export function tachesPurgees(m: Magasin): TachesPurgees {
  const v = m.reglage(REPORT);
  return v ? (JSON.parse(v) as TachesPurgees) : { origines: {}, missions: {}, payees: zero() };
}

const taches: Nuit = (m, maintenant, n) => {
  // Les tâches de plus de treize mois, celles du Journal : jamais une demande encore ouverte, ni une tâche dont un épisode, une
  // proposition ou une tâche fille reste (les filles partent d'abord, leur demande au lot suivant), ni l'accueil en cours.
  const avant = maintenant - GARDE.taches;
  const accueil = m.reglage("accueil_termine") === "1" ? null : (m.reglage("tache_accueil") ?? null);
  n.taches = 0;
  for (;;) {
    const k = m.ctx.storage.transactionSync(() => {
      const l = m.sql<{ id: string; origine: string; mission: number | null; credits: number; cout: number }>(
        `SELECT t.id, t.origine, t.mission, t.credits, t.cout FROM taches t WHERE t.cree_le < ? AND t.id IS NOT ? AND ${demandeLibre("t.id")}
         AND NOT EXISTS (SELECT 1 FROM taches f WHERE f.parent = t.id AND f.id <> t.id) AND NOT EXISTS (SELECT 1 FROM taches f WHERE f.trace = t.id AND f.id <> t.id)
         AND NOT EXISTS (SELECT 1 FROM episodes e WHERE e.tache = t.id) AND NOT EXISTS (SELECT 1 FROM a_valider v WHERE v.tache = t.id)
         ORDER BY t.cree_le LIMIT ?`,
        avant, accueil, LOT_PURGE,
      );
      if (l.length) effacerTaches(m, l, avant);
      return l.length;
    });
    n.taches += k;
    if (!k) break;
  }
};

/** Un lot de tâches effacées, avec les lignes qui n'existent que par elles ; leurs sommes restent (tachesPurgees). */
function effacerTaches(m: Magasin, l: { id: string; origine: string; mission: number | null; credits: number; cout: number }[], avant: number): void {
  const r = tachesPurgees(m);
  for (const t of l) {
    const x: Somme = { n: 1, credits: t.credits, cout: t.cout, maxi: t.cout };
    r.origines[t.origine] = ajouter(r.origines[t.origine], x);
    if (t.mission !== null) r.missions[t.mission] = ajouter(r.missions[t.mission], x);
    if (t.credits > 0) r.payees = ajouter(r.payees, x);
  }
  m.poser(REPORT, JSON.stringify(r));
  const ids = JSON.stringify(l.map((t) => t.id));
  const LOT = "(SELECT value FROM json_each(?))";
  // Une conversation gardée plus longtemps que ses tâches : ce que les tâches confiées avaient lu, et les agents qui les ont
  // menées, notés sur la demande (l'agent en négatif, un numéro qu'aucun document ne porte), pour que la suppression du document
  // ou de l'agent retire encore ces échanges de la recherche (conversations.oublierLecteurs).
  const confiee = `t.id IN ${LOT} AND t.trace <> t.id AND EXISTS (SELECT 1 FROM echanges e WHERE e.tache = t.trace)`;
  m.sql(`INSERT OR IGNORE INTO documents_lus (tache, document, agent) SELECT t.trace, d.document, d.agent FROM taches t JOIN documents_lus d ON d.tache = t.id WHERE ${confiee}`, ids);
  m.sql(`INSERT OR IGNORE INTO documents_lus (tache, document, agent) SELECT t.trace, -t.agent, t.agent FROM taches t JOIN agents a ON a.id = t.agent WHERE ${confiee} AND t.agent <> 1`, ids);
  m.sql(`DELETE FROM etapes WHERE trace IN ${LOT}`, ids);
  m.sql(`DELETE FROM reprises WHERE tache IN ${LOT}`, ids);
  m.sql(`DELETE FROM workflows WHERE id IN ${LOT}`, ids);
  // routines_taches n'a pas d'index sur sa tâche : ses lignes, écrites dans l'ordre, sous la première d'une tâche plus récente.
  const fin = m.sql<{ r: number }>("SELECT r.rowid AS r FROM routines_taches r JOIN taches t ON t.id = r.tache WHERE t.cree_le >= ? ORDER BY r.rowid LIMIT 1", avant)[0]?.r ?? Number.MAX_SAFE_INTEGER;
  m.sql(`DELETE FROM routines_taches WHERE rowid < ? AND tache IN ${LOT}`, fin, ids);
  m.sql(`DELETE FROM taches WHERE id IN ${LOT}`, ids);
  oublierLus(m, l.map((t) => t.id));
}

const activite: Nuit = (m, maintenant, n) => {
  // L'activité du compte et ses connexions : 1 000 lignes au plus chacune (instance.ts), lues en entier.
  n.activite = m.sql("DELETE FROM activite WHERE le < ? RETURNING id", maintenant - GARDE.activite).length;
  n.connexions = m.sql("DELETE FROM connexions WHERE le < ? RETURNING id", maintenant - GARDE.activite).length;
};

const pont: Nuit = (m, maintenant, n) => {
  // Les textes d'une question que l'entreprise n'a pas relevée : partis après neuf jours, avant que sa ligne quitte l'index
  // de l'annuaire (porte/pont.ts, dix jours) et que l'effacement d'un visiteur ne sache plus la retrouver.
  // Close du même coup (remis_le) : hors de l'index, l'entreprise ne pourrait plus en accuser réception, et le relevé la
  // rendrait à chaque passage, devant les questions nouvelles. Jamais préparée (l'instance arrêtée au milieu), elle rend
  // d'abord ses crédits : plus aucun relevé ne le ferait.
  for (const { id } of m.sql<{ id: number }>("SELECT id FROM pont_questions WHERE etat = 'recue' AND recu_le < ?", maintenant - GARDE.pont_textes)) abandonner(m, id);
  n.pont_textes = m.sql("UPDATE pont_questions SET question_c = '', nom_c = NULL, sujet_c = NULL, reponse_c = NULL, remis_le = COALESCE(remis_le, ?) WHERE question_c <> '' AND recu_le < ? RETURNING id", maintenant, maintenant - GARDE.pont_textes).length;
  // Les questions d'une entreprise (pont.ts) de plus de 90 jours, comme les propositions closes : aucune n'attend plus (une
  // proposition échoit à 48 heures), et l'entreprise a relevé leur état depuis longtemps.
  n.pont_questions = m.sql("DELETE FROM pont_questions WHERE id IN (SELECT id FROM pont_questions WHERE recu_le < ? ORDER BY id LIMIT ?) RETURNING id", maintenant - GARDE.a_valider, LOT_PURGE).length;
};

/** Dans l'ordre : les tâches après ce qui les tient (les propositions, les épisodes). */
const PURGES: Record<string, Nuit> = { mesures, propositions, sorties: sortiesEtEpisodes, causes, conversation, taches, activite, pont };

/**
 * Une nuit de purges. Synchrone de bout en bout : rien ne s'écrit entre la lecture d'une ligne et son effacement. Rend les
 * lignes effacées (ou vidées), par table.
 */
export function purgerNuit(m: Magasin, maintenant = Date.now()): Record<string, number> {
  const n: Record<string, number> = {};
  for (const [nom, purge] of Object.entries(PURGES))
    try {
      purge(m, maintenant, n);
    } catch {
      m.compter("purges_en_panne");
      console.log(JSON.stringify({ instance: "purge-en-panne", purge: nom }));
    }
  for (const [table, k] of Object.entries(n)) if (k) m.compter(`purges_${table}`, k);
  return n;
}
