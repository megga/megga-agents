// Les tâches orphelines : ce qu'une instance arrêtée en plein travail (un déploiement, une panne de la plateforme) laisse
// derrière elle, et son rattrapage au réveil suivant.
//
// Une tâche vit dans la mémoire de l'instance (moteur.ts, la file d'instance.ts). L'instance arrêtée, sa ligne restait
// « en_cours » pour toujours, son crédit pris, et la demande du titulaire, écrite avec la réponse seulement, disparaissait de
// la conversation. Au réveil (le constructeur de l'instance, avant toute requête : rien ne tourne encore, aucune tâche vivante
// ne peut être close à tort), `rattraper` remet de l'ordre :
// - une action qui était en vol a pu se faire : sa marque (`enVol`) devient une ligne « incertain » du journal ;
// - chaque tâche « en_cours » est close « interrompue », son fil vidé, ses sous-tâches avec elle ; son crédit est rendu si le
//   journal et la file « À valider » montrent que rien n'est parti ;
// - une reprise qui tournait est abandonnée (une panne n'est jamais rejouée) ;
// - la demande du titulaire (`noterDemande`) rejoint la conversation, seule, hors du fil, comme celle d'une tâche en panne.
// Les propositions déjà déposées restent dans « À valider » : elles se décident une à une et expirent comme les autres ; rien
// ne reprend après elles (aucune reprise n'était figée). Un workflow ouvert garde sa tâche et ses étapes : il a son propre
// balayage (workflows.ts, balayerPerdus).

import { borner, planifierVecteurs } from "./conversations";
import { lier as lierEnvoi } from "./envois";
import type { Magasin } from "./magasin";
import { FIL_MAX } from "./reprise";
import { etape } from "./trace";

/**
 * La demande d'une tâche qui part, gardée à part jusqu'à ce que la conversation la reçoive (`demandeGardee`, dans le même
 * tronçon que l'écriture des échanges) : la conversation garde sa règle, la demande et la réponse écrites ensemble.
 */
export async function noterDemande(m: Magasin, d: { tache: string; agent: number; canal: string; texte: string; pieces: string | null }): Promise<void> {
  const c = await m.c(d.texte, "demandes_en_vol:texte");
  m.sql("INSERT OR REPLACE INTO demandes_en_vol (tache, agent, canal, texte_c, pieces, le) VALUES (?, ?, ?, ?, ?, ?)", d.tache, d.agent, d.canal, c, d.pieces, Date.now());
  // L'envoi rejouable qui la lance (envois.ts) : rattaché à sa tâche, une seule fois.
  if (m.envoi) {
    lierEnvoi(m, m.envoi, d.tache);
    m.envoi = undefined;
  }
}

/** La demande est dans la conversation, ou la tâche n'a rien lancé : plus rien à rattraper. */
export function demandeGardee(m: Magasin, tache: string | null): void {
  if (tache) m.sql("DELETE FROM demandes_en_vol WHERE tache = ?", tache);
}

/**
 * Une action qui part : sa marque est écrite avant l'appel et retirée après lui, quelle qu'en soit l'issue (le journal a
 * alors sa ligne). Restée là, l'instance s'est arrêtée pendant l'appel : l'action a pu se faire. `resume_c` : ce qui part,
 * chiffré pour cette table (`actions_en_vol:resume`), avant tout contrôle d'arrêt : rien n'attend entre la marque et l'appel.
 */
export async function enVol<T>(m: Magasin, a: { tache: string; domaine: string; genre: string; resume_c: string }, f: () => Promise<T>): Promise<T> {
  m.sql("INSERT INTO actions_en_vol (tache, domaine, genre, resume_c, le) VALUES (?, ?, ?, ?, ?)", a.tache, a.domaine, a.genre, a.resume_c, Date.now());
  const id = m.dernier();
  try {
    return await f();
  } finally {
    m.sql("DELETE FROM actions_en_vol WHERE id = ?", id);
  }
}

/** Les tâches d'un workflow ouvert : la sienne, ses étapes. */
const D_UN_WORKFLOW_OUVERT = "SELECT id FROM workflows WHERE etat IN ('en_cours', 'en_pause', 'prete')";
/** La tâche, celles qu'elle a lancées et celles de sa trace. */
const ARBRE = "SELECT id FROM taches WHERE id = ?1 OR parent = ?1 OR trace = ?1";

/**
 * Au réveil de l'instance, avant toute requête. Rejouable : chaque morceau ne touche que ce qui reste à faire. Une panne
 * d'un morceau (une clé illisible) n'empêche pas les autres ni le réveil : elle se compte, et le réveil suivant réessaie.
 */
export async function rattraper(m: Magasin): Promise<void> {
  const essayer = async (f: () => void | Promise<void>) => {
    try {
      await f();
    } catch {
      m.compter("rattrapage_echecs");
    }
  };
  await essayer(() => actionsEnVol(m));
  // Après les actions en vol (devenues « incertain », elles changent la signature), avant que les tâches ne soient closes.
  await essayer(() => pointsDeReprise(m));
  await essayer(() => taches(m));
  await essayer(() => reprises(m));
  await essayer(() => demandes(m));
}

/** Les actions en vol à l'arrêt : « incertain » au journal pour une tâche qui va être close ; un workflow ouvert garde les siennes. */
async function actionsEnVol(m: Magasin): Promise<void> {
  const marques = m.sql<{ id: number; tache: string; domaine: string; genre: string; resume_c: string; le: number }>("SELECT * FROM actions_en_vol ORDER BY id");
  for (const a of marques) {
    const ouverte = m.sql(`SELECT 1 FROM taches WHERE id = ? AND (id IN (${D_UN_WORKFLOW_OUVERT}) OR parent IN (${D_UN_WORKFLOW_OUVERT}))`, a.tache).length > 0;
    const resume = ouverte ? null : await m.c(await m.d(a.resume_c, "actions_en_vol:resume"), "episodes:resume");
    // La ligne du journal et le retrait de la marque, sans attente entre les deux : jamais deux lignes pour une marque.
    if (resume) {
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, ?, ?, ?, 'incertain', ?)", a.tache, a.domaine, a.genre, resume, a.le);
      m.compter("actions_incertaines_interruption");
    }
    m.sql("DELETE FROM actions_en_vol WHERE id = ?", a.id);
  }
}

/** Les tâches restées « en_cours » : closes, leur crédit rendu si rien n'est parti. Sans attente : tout ou rien. */
function taches(m: Magasin): void {
  const orphelines = m.sql<{ id: string; credits: number; cree_le: number; agent: number | null; trace: string | null }>(
    `SELECT id, credits, cree_le, agent, trace FROM taches WHERE etat = 'en_cours' AND id NOT IN (${D_UN_WORKFLOW_OUVERT}) AND (parent IS NULL OR parent NOT IN (${D_UN_WORKFLOW_OUVERT}))`,
  );
  if (!orphelines.length) return;
  // Les crédits d'une période close ne se rendent pas dans la suivante.
  const periode = Number(m.reglage("periode_debut") ?? 0);
  let rendus = 0;
  for (const t of orphelines) {
    // Rien n'est parti : ni action au journal (une lecture n'en est pas une), ni proposition déposée, pour elle comme pour
    // les tâches qu'elle a lancées. Comme le remboursement d'une tâche qui échoue (moteur.ts, rembourser).
    const partie =
      m.compte(`SELECT COUNT(*) AS n FROM episodes WHERE genre <> 'lire' AND tache IN (${ARBRE})`, t.id) > 0 || m.compte(`SELECT COUNT(*) AS n FROM a_valider WHERE tache IN (${ARBRE})`, t.id) > 0;
    if (t.credits > 0 && !partie && t.cree_le >= periode) {
      // Comme delegation.rendre.
      m.poser("credits_utilises", Math.max(0, Number(m.reglage("credits_utilises") ?? 0) - t.credits));
      m.sql("UPDATE taches SET credits = 0 WHERE id = ?", t.id);
      rendus += t.credits;
    }
    m.sql("UPDATE taches SET etat = 'interrompue', fil_c = NULL WHERE id = ?", t.id);
    etape(m, { trace: t.trace ?? t.id, tache: t.id, agent: t.agent ?? 1, genre: "fin", decision: "interrompue" });
  }
  m.compter("taches_interrompues", orphelines.length);
  if (rendus) m.compter("credits_rendus_interruption", rendus);
}

/** Une reprise qui tournait à l'arrêt : abandonnée ; celles qui attendent ou sont prêtes restent. */
function reprises(m: Magasin): void {
  const n = m.sql("UPDATE reprises SET etat = 'abandonnee' WHERE etat = 'en_cours' RETURNING tache").length;
  if (n) m.compter("reprises_abandonnees_interruption", n);
}

/** Les demandes restées à part : dans la conversation de leur agent, seules, hors du fil, à leur heure. */
async function demandes(m: Magasin): Promise<void> {
  const restees = m.sql<{ tache: string; agent: number; canal: string; texte_c: string; pieces: string | null; le: number }>("SELECT * FROM demandes_en_vol ORDER BY le");
  const touches = new Set<number>();
  for (const d of restees) {
    // L'agent supprimé depuis : sa conversation n'existe plus.
    const garde = m.sql("SELECT 1 FROM agents WHERE id = ?", d.agent).length > 0;
    const texte = garde ? await m.c(await m.d(d.texte_c, "demandes_en_vol:texte"), "echanges:texte") : null;
    // L'échange et le retrait de la demande, sans attente entre les deux : jamais deux fois dans la conversation.
    if (texte) {
      m.sql("INSERT INTO echanges (auteur, canal, texte_c, fil, le, cartes, agent, tache, pieces) VALUES ('titulaire', ?, ?, 0, ?, NULL, ?, ?, ?)", d.canal, texte, d.le, d.agent, d.tache, d.pieces);
      touches.add(d.agent);
      m.compter("demandes_rattrapees");
    }
    m.sql("DELETE FROM demandes_en_vol WHERE tache = ?", d.tache);
  }
  for (const agent of touches) borner(m, agent);
  if (touches.size) await planifierVecteurs(m);
}

// ---------- Le point de reprise par étape (lot 2 de solidité) ----------
//
// Après chaque tour d'une tâche du clone (profondeur 0), l'état de sa boucle est gardé : son fil, chiffré comme taches.fil_c,
// et ce qu'il faut pour continuer (les tours, la dépense, ce qui a été lu, les services ouverts, les actions menées, le message
// du tour suivant), chiffré à part. Écrit d'un bloc, sans attente : la ligne, puis son pointeur (`publie`), puis le retrait de
// la précédente. Jamais pour un fil qui ne serait pas gardé (un mail de Gmail lu, la règle de garderFil) ni trop long
// (reprise.FIL_MAX) : le point d'avant est alors retiré, jamais laissé en retard sur la tâche.
//
// La reprise automatique attend : au réveil, une tâche orpheline dont le point est publié et rien n'a bougé depuis (ni action,
// ni proposition, ni tâche lancée, ni routine proposée : la signature) est seulement comptée (« orphelines_reprenables »),
// puis close comme les autres. Ce compte dira combien de demandes une reprise sauverait, avant de l'écrire.

/** Ce que la tâche et celles qu'elle a lancées ont laissé : un changement dit qu'une étape a eu lieu depuis le point. */
function signature(m: Magasin, tache: string): string {
  const compte = (table: string) => {
    const r = m.sql<{ n: number; d: number }>(`SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS d FROM ${table} WHERE tache IN (${ARBRE})`, tache)[0];
    return `${r.n}.${r.d}`;
  };
  return [compte("episodes"), compte("a_valider"), compte("routines_proposees"), String(m.compte(`SELECT COUNT(*) AS n FROM taches WHERE id IN (${ARBRE})`, tache))].join(":");
}

/** Le point d'une tâche après son tour `rang` ; `garder` faux (le fil ne sera pas gardé) : le point d'avant est retiré. */
export async function noterPoint(m: Magasin, p: { tache: string; rang: number; fil: string | undefined; garder: boolean; etat: Record<string, unknown> }): Promise<void> {
  if (!p.garder || !p.fil || p.fil.length > FIL_MAX) {
    effacerPoints(m, p.tache);
    return;
  }
  // La signature avant le chiffrement : une étape écrite pendant l'attente la change, et le point ne vaut plus (prudent).
  const sig = signature(m, p.tache);
  const fil = await m.c(p.fil, `taches:${p.tache}`);
  const etat = await m.c(JSON.stringify(p.etat), `points_reprise:${p.tache}:${p.rang}`);
  const le = Date.now();
  m.sql("INSERT OR REPLACE INTO points_reprise (tache, rang, fil_c, etat_c, signature, publie, le) VALUES (?, ?, ?, ?, ?, 0, ?)", p.tache, p.rang, fil, etat, sig, le);
  m.sql("UPDATE points_reprise SET publie = 1 WHERE tache = ? AND rang = ?", p.tache, p.rang);
  m.sql("DELETE FROM points_reprise WHERE tache = ? AND rang <> ?", p.tache, p.rang);
}

/** La tâche finie, arrêtée ou close : son point s'en va. */
export function effacerPoints(m: Magasin, tache: string): void {
  m.sql("DELETE FROM points_reprise WHERE tache = ?", tache);
}

/** Au réveil : les orphelines qu'un point aurait permis de reprendre, comptées ; puis tous les points retirés. */
function pointsDeReprise(m: Magasin): void {
  const points = m.sql<{ tache: string; signature: string }>(
    `SELECT p.tache, p.signature FROM points_reprise p JOIN taches t ON t.id = p.tache WHERE p.publie = 1 AND t.etat = 'en_cours' AND t.id NOT IN (${D_UN_WORKFLOW_OUVERT})`,
  );
  const n = points.filter((p) => signature(m, p.tache) === p.signature).length;
  if (n) m.compter("orphelines_reprenables", n);
  if (points.length > n) m.compter("orphelines_point_depasse", points.length - n);
  m.sql("DELETE FROM points_reprise");
}
