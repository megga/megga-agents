// Les crédits rendus au titulaire. À part, et sans dépendre d'aucun autre module : la purge de nuit (purges.ts) s'en sert, et
// presque tout dépend d'elle. Par pont.ts, l'ordre de chargement changeait, et des constantes se lisaient avant d'exister.

import type { Magasin } from "./magasin";

/** Rendre les crédits d'une délégation (ou d'une routine, routines.ts) qui n'a rien fait. */
export function rendre(m: Magasin, tache: string, credits: number): void {
  m.poser("credits_utilises", Math.max(0, Number(m.reglage("credits_utilises")) - credits));
  m.sql("UPDATE taches SET credits = MAX(0, credits - ?) WHERE id = ?", credits, tache);
}

/**
 * Les crédits d'une rédaction dont aucune carte n'est sortie reviennent au titulaire (comme une routine sans effet). Ce que la
 * tâche a encore compté fait foi : appelée deux fois, elle ne rend qu'une fois.
 */
export function rendreSansCarte(m: Magasin, id: number): void {
  const t = m.sql<{ id: string; credits: number }>(
    `SELECT t.id, t.credits FROM pont_questions q JOIN taches t ON t.id = q.tache
     WHERE q.id = ? AND t.credits > 0 AND NOT EXISTS (SELECT 1 FROM a_valider v WHERE v.tache = t.id AND v.etat = 'en_attente')`,
    id,
  )[0];
  if (t) rendre(m, t.id, t.credits);
}

/** Une panne pendant la préparation : la question est « indisponible », rien n'est retenté, et ses crédits sont rendus. */
export function abandonner(m: Magasin, id: number): void {
  m.sql("UPDATE pont_questions SET etat = 'indisponible' WHERE id = ? AND etat = 'recue'", id);
  // Fermée pendant la rédaction : rendus aussi.
  if (m.compte("SELECT COUNT(*) AS n FROM pont_questions WHERE id = ? AND etat IN ('indisponible', 'fermee')", id)) rendreSansCarte(m, id);
}
