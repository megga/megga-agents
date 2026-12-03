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
// qui attend dans « À valider » y reste sans reprise ; un mail envoyé seul par la demande et encore dans sa fenêtre
// d'annulation est annulé, jamais un mail parti après un « Oui » du titulaire. La pause du titulaire arrête aussi la tâche
// en cours (instance.ts, regler).

import { annuler, oublierTexte } from "./mains";
import type { Magasin } from "./magasin";

/** La tâche de départ d'une tâche (la sienne pour une demande ; celle qui a confié, pour un agent), ou null. */
export const racineDe = (m: Magasin, tache: string): string | null =>
  m.sql<{ r: string }>("SELECT COALESCE(trace, id) AS r FROM taches WHERE id = ?", tache)[0]?.r ?? null;

/** La demande de cette tâche est-elle arrêtée ? Une lecture, à chaque point de contrôle. */
export function arretee(m: Magasin, t: { id: string; trace?: string }): boolean {
  return (m.sql<{ a: number | null }>("SELECT arret_le AS a FROM taches WHERE id = ?", t.trace ?? t.id)[0]?.a ?? null) !== null;
}

/** Noter l'arrêt sur la tâche de départ : la première heure reste. */
export function noterArret(m: Magasin, racine: string): void {
  m.sql("UPDATE taches SET arret_le = COALESCE(arret_le, ?) WHERE id = ?", Date.now(), racine);
}

/** Les tâches d'une demande : la tâche de départ et celles qu'elle a confiées. */
const DE_LA_DEMANDE = "SELECT id FROM taches WHERE trace = ? OR id = ?";

/**
 * Les mails que la demande a envoyés seuls (« fait » au journal, jamais « valide » : un « Oui » du titulaire) et qui attendent
 * encore dans leur fenêtre : annulés, leur texte retiré du journal. Rend leur nombre.
 */
export async function annulerEnvois(m: Magasin, racine: string): Promise<number> {
  const episodes = m.sql<{ id: number }>(
    `SELECT e.id FROM episodes e JOIN sorties s ON s.episode = e.id
     WHERE e.resultat = 'fait' AND s.genre = 'mail' AND s.etat = 'en_attente' AND e.tache IN (${DE_LA_DEMANDE})`,
    racine, racine,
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

/** La carte d'une demande arrêtée : ce qui est fait, ce qui attend, ce qui est incertain, les envois annulés ; des nombres. */
export function bilanArret(m: Magasin, racine: string) {
  const faites = m.compte(`SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait' AND genre <> 'lire' AND tache IN (${DE_LA_DEMANDE})`, racine, racine);
  const annules = m.compte(
    `SELECT COUNT(*) AS n FROM sorties s JOIN episodes e ON s.episode = e.id WHERE s.etat = 'annule' AND e.resultat = 'fait' AND e.tache IN (${DE_LA_DEMANDE})`,
    racine, racine,
  );
  const attente = m.compte(`SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente' AND tache IN (${DE_LA_DEMANDE})`, racine, racine);
  const incertaines = m.compte(`SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('incertain', 'echec') AND genre <> 'lire' AND tache IN (${DE_LA_DEMANDE})`, racine, racine);
  return { genre: "arret" as const, tache: racine, faites: Math.max(0, faites - annules), attente, incertaines, annules };
}
