// Les plafonds d'une entreprise et les compteurs du jour (plan 26.E, E2). Ce qui se compte est un nombre sous une issue d'une
// liste fermée : jamais un texte ni une personne.
//
// Le plafond en argent protège les titulaires : le plafond du jour des modèles maison est commun à tout le déploiement. Il se
// compare à ce qui est dépensé, plus une réserve pour chaque tour ouvert et une pour celui qui demande : des tours lancés ensemble
// ne le dépassent pas d'un multiple. Un plafond plus petit que la réserve n'ouvre donc aucun tour.

import type { ConfigEntreprise } from "./config";
import type { Magasin } from "./magasin";

const JOUR = 86_400_000;
/** Le jour UTC d'une heure : celui des compteurs. */
export const jourDe = (t: number): number => t - (t % JOUR);

/**
 * Ce qu'un tour peut coûter au plus sur les modèles maison, arrondi au-dessus, en millionièmes de dollar : les consignes les plus
 * longues, l'historique entier et la réponse à sa borne. C'est aussi ce que compte un appel dont le coût ne revient pas.
 */
export const RESERVE_TOUR = 10_000;

/** Compter dans le jour, dans la transaction du fait compté. */
export function compter(m: Magasin, maintenant: number, issue: string, canal: string, n = 1): void {
  m.sql("INSERT INTO compteurs (jour, issue, canal, n) VALUES (?, ?, ?, ?) ON CONFLICT (jour, issue, canal) DO UPDATE SET n = n + excluded.n", jourDe(maintenant), issue, canal, n);
}

/** Ce qu'un appel a coûté, tours jetés compris. Sans canal : le plafond est celui de l'entreprise. */
export const depenser = (m: Magasin, maintenant: number, cout: number): void => {
  if (cout > 0) compter(m, maintenant, "argent", "", cout);
};

export type Plafond = "plafond_personne" | "plafond_tours" | "plafond_argent";

/** Le plafond atteint par cette personne ou par l'entreprise, ou null. À lire dans la transaction qui ouvre le tour. */
export function plafondAtteint(m: Magasin, p: ConfigEntreprise["plafonds"], personne: number, maintenant: number): Plafond | null {
  const jour = jourDe(maintenant);
  const n = m.sql<Record<"COUNT(*)", number>>("SELECT COUNT(*) FROM tours WHERE personne = ? AND ouvert_le > ?", personne, jour - 1)[0]["COUNT(*)"];
  // Un plafond absent n'ouvre rien : la configuration est jugée avant (config.ts, manques), et ce calcul échoue fermé.
  if (n >= (p.tours_personne_jour ?? 0)) return "plafond_personne";
  const compteurs = m.sql<{ issue: string; canal: string; n: number }>("SELECT issue, canal, n FROM compteurs WHERE jour = ?", jour);
  const total = (issue: string) => compteurs.filter((c) => c.issue === issue).reduce((s, c) => s + c.n, 0);
  if (total("tour") >= (p.tours_jour ?? 0)) return "plafond_tours";
  const ouverts = m.sql<Record<"COUNT(*)", number>>("SELECT COUNT(*) FROM tours WHERE clos_le IS NULL")[0]["COUNT(*)"];
  if (total("argent") + (ouverts + 1) * RESERVE_TOUR > (p.argent_jour ?? 0)) return "plafond_argent";
  return null;
}
