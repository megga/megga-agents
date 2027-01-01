// Arrêter une demande (lot G du multi-agents) : le titulaire arrête la tâche qui tourne, sans attendre qu'elle finisse.
//
// L'arrêt est noté sur la tâche de départ (taches.arret_le), hors de la file des tâches (instance.ts, enSerie) : une écriture
// SQL, sans attente. La boucle le relit à chaque point de contrôle (moteur.ts) : avant chaque tour, au retour de la
// passerelle, avant chaque outil, juste avant qu'une action ne parte, et avant de confier à un agent (delegation.ts). Les
// tâches confiées ont la même tâche de départ : elles s'arrêtent au même point, puis celle du clone.
//
// Un appel de modèle déjà parti va jusqu'au bout (choix de Julien du 03.12.2026) : la passerelle règle elle-même sa
// réservation, le tour est payé et compté au plafond du jour ; aucun de ses outils ne part, aucun tour ne le suit. Le crédit
// de la tâche est rendu seulement si l'arrêt tombe avant son premier tour payé. Ce qui est fait reste fait (au journal), ce
// qui attend dans « À valider » y reste sans reprise ; un mail envoyé seul par la demande (ou un workflow qu'elle a lancé), encore dans sa fenêtre
// d'annulation et jamais tenté (mains.ts, annuler), est annulé, jamais un mail parti après un « Oui » du titulaire. La pause du titulaire arrête aussi la tâche
// en cours (instance.ts, regler), sauf une reprise dont l'état se lit encore et qu'elle tient (arreterParPause). La pause ou l'archive d'un agent (lot M1 de la barre) arrête ses tâches et annule de même
// tous ses mails envoyés seuls encore dans leur fenêtre (annulerEnvoisDe ; mains.ts, partirSeul, le relit au départ).

import { annuler, oublierTexte } from "./mains";
import type { Magasin } from "./magasin";
import type { ResultatTache } from "./moteur";

/** La tâche de départ d'une tâche (la sienne pour une demande ; celle qui a confié, pour un agent), ou null. */
export const racineDe = (m: Magasin, tache: string): string | null =>
  m.sql<{ r: string }>("SELECT COALESCE(trace, id) AS r FROM taches WHERE id = ?", tache)[0]?.r ?? null;

/**
 * La demande qui tourne (Magasin.enCours), de l'annonce de son identifiant à sa fin (la reprise figée ou non) : un arrêt
 * demandé à tout moment de ce temps est relu, par la boucle ou par reprise.figer, même avant que sa ligne de taches existe.
 * `relaie` : la tâche de l'agent dont celle-ci prend la suite (routines.ts, relayer) ; l'arrêter arrête celle-ci.
 */
export async function pendant<T>(m: Magasin, x: { tache: string; relaie?: string; agent: number; genre: "demande" | "reprise" | "routine"; quoi?: string; preparation?: { fin?: number } }, f: () => Promise<T>): Promise<T> {
  m.enCours = { ...x, debut: Date.now() };
  try {
    return await f();
  } finally {
    if (m.enCours?.tache === x.tache) m.enCours = undefined;
  }
}

/**
 * La demande de cette tâche est-elle arrêtée ? Une lecture, à chaque point de contrôle : l'arrêt noté sur la tâche de départ,
 * ou demandé pour la demande en cours avant que sa ligne n'existe. Une tâche confiée s'arrête aussi seule, son arrêt noté sur
 * sa propre ligne : son agent mis en pause ou archivé (lot M1 de la barre, instance.ts, etatAgent) ; la demande du clone
 * continue.
 */
export function arretee(m: Magasin, t: { id: string; trace?: string }): boolean {
  const racine = t.trace ?? t.id;
  if (m.enCours?.tache === racine && m.enCours.arret) return true;
  return m.sql("SELECT 1 FROM taches WHERE id IN (?, ?) AND arret_le IS NOT NULL", racine, t.id).length > 0;
}

/** Une tâche confiée arrêtée seule (son agent mis au repos), la demande qui l'a confiée ne l'étant pas. */
export const arreteeSeule = (m: Magasin, tache: string, racine: string): boolean =>
  tache !== racine && !arretee(m, { id: racine }) && m.sql("SELECT 1 FROM taches WHERE id = ? AND arret_le IS NOT NULL", tache).length > 0;

/** Noter l'arrêt sur la tâche de départ : la première heure reste. Sur la demande en cours aussi, que sa ligne existe ou non. */
export function noterArret(m: Magasin, racine: string): void {
  if (m.enCours?.tache === racine) m.enCours.arret = true;
  m.sql("UPDATE taches SET arret_le = COALESCE(arret_le, ?) WHERE id = ?", Date.now(), racine);
}

/**
 * Une demande dont la boucle a fini mais qui est arrêtée avant d'être close (sa reprise pas encore figée) : notée arrêtée,
 * son fil retiré, rien ne la reprendra. Vrai si elle l'est.
 */
export function arreteeApres(m: Magasin, racine: string): boolean {
  if (!arretee(m, { id: racine })) return false;
  m.sql("UPDATE taches SET etat = 'arretee', fil_c = NULL WHERE id = ?", racine);
  return true;
}

/**
 * Le résultat d'une demande relu juste avant d'être gardé : arrêtée depuis la fin de sa boucle, elle se dit arrêtée (sans la
 * réponse du modèle, qui peut annoncer un envoi que l'arrêt vient d'annuler ; sans question).
 */
export function relire<R extends ResultatTache>(m: Magasin, racine: string, r: R): R {
  if (r.arretee || !arretee(m, { id: racine })) return r;
  const { question: _q, echec: _e, coupure: _c, ...reste } = r;
  return { ...reste, reponse: "", arretee: true } as R;
}

/**
 * Les tâches d'une demande (sa tâche de départ en ?1) : la tâche de départ, celles qu'elle a confiées, et les workflows
 * qu'elles ont lancés (workflows.ts : leur propre tâche de départ, la tâche qui les lance pour mère).
 */
const DE_LA_DEMANDE = "SELECT id FROM taches WHERE trace = ?1 OR id = ?1 OR parent IN (SELECT id FROM taches WHERE trace = ?1 OR id = ?1)";

/**
 * Les mails que la demande a envoyés seuls (« fait » au journal, jamais « valide » : un « Oui » du titulaire) et qui attendent
 * encore dans leur fenêtre : annulés, leur texte retiré du journal. Rend leur nombre.
 */
export async function annulerEnvois(m: Magasin, racine: string): Promise<number> {
  const episodes = m.sql<{ id: number }>(
    `SELECT e.id FROM episodes e JOIN sorties s ON s.episode = e.id
     WHERE e.resultat = 'fait' AND s.genre = 'mail' AND s.etat = 'en_attente' AND e.tache IN (${DE_LA_DEMANDE})`,
    racine,
  );
  let n = 0;
  for (const { id } of episodes)
    if (annuler(m, id)) {
      n++;
      await oublierTexte(m, id);
    }
  if (n) {
    m.compter("arrets_envois_annules", n);
    // Pour la carte de la demande en cours : les seuls envois que cet arrêt a annulés.
    if (m.enCours?.tache === racine) m.enCours.annules = (m.enCours.annules ?? 0) + n;
  }
  return n;
}

/** Un mail de la demande a-t-il été annulé avant de partir (par son arrêt, ou par le titulaire) ? */
export const envoiAnnule = (m: Magasin, racine: string): boolean =>
  m.sql(`SELECT 1 FROM sorties s JOIN episodes e ON s.episode = e.id WHERE s.genre = 'mail' AND s.etat = 'annule' AND e.tache IN (${DE_LA_DEMANDE}) LIMIT 1`, racine).length > 0;

/**
 * Un agent mis en pause ou archivé (lot M1 de la barre, instance.ts, etatAgent) : les mails que ses tâches ont envoyés seuls
 * (ses demandes, celles qu'on lui a confiées, ses workflows et leurs étapes) et qui attendent encore dans leur fenêtre sont
 * annulés, leur texte retiré du journal, comme à l'arrêt ; jamais un mail parti après un « Oui » du titulaire. Rend leur nombre.
 */
export async function annulerEnvoisDe(m: Magasin, agent: number): Promise<number> {
  const episodes = m.sql<{ id: number }>(
    `SELECT e.id FROM episodes e JOIN sorties s ON s.episode = e.id
     WHERE e.resultat = 'fait' AND s.genre = 'mail' AND s.etat = 'en_attente' AND e.tache IN (SELECT id FROM taches WHERE agent = ?)`,
    agent,
  );
  let n = 0;
  for (const { id } of episodes)
    if (annuler(m, id)) {
      n++;
      await oublierTexte(m, id);
    }
  if (n) m.compter("arrets_envois_annules", n);
  return n;
}

/**
 * La carte d'une demande arrêtée : ce qui est fait, ce qui attend, ce qui est incertain, les envois que l'arrêt a annulés
 * (jamais ceux que le titulaire avait annulés lui-même) ; des nombres.
 */
export function bilanArret(m: Magasin, racine: string) {
  const faites = m.compte(`SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait' AND genre <> 'lire' AND tache IN (${DE_LA_DEMANDE})`, racine);
  // Un mail annulé n'est pas fait, quel que soit qui l'a annulé.
  const nonPartis = m.compte(
    `SELECT COUNT(*) AS n FROM sorties s JOIN episodes e ON s.episode = e.id WHERE s.etat = 'annule' AND e.resultat = 'fait' AND e.tache IN (${DE_LA_DEMANDE})`,
    racine,
  );
  const annules = m.enCours?.tache === racine ? (m.enCours.annules ?? 0) : 0;
  const attente = m.compte(`SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente' AND tache IN (${DE_LA_DEMANDE})`, racine);
  const incertaines = m.compte(`SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('incertain', 'echec') AND genre <> 'lire' AND tache IN (${DE_LA_DEMANDE})`, racine);
  return { genre: "arret" as const, tache: racine, faites: Math.max(0, faites - nonPartis), attente, incertaines, annules };
}
