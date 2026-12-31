// Les plafonds d'une entreprise et les compteurs du jour (plan 26.E, E2). Ce qui se compte est un nombre sous une issue d'une
// liste fermée : jamais un texte ni une personne.
//
// Le plafond en argent protège les titulaires : le plafond du jour des modèles maison est commun à tout le déploiement. Il se
// compare à ce qui est dépensé, plus une réserve pour chaque tour ouvert et une pour celui qui demande : des tours lancés ensemble
// ne le dépassent pas d'un multiple. Un plafond plus petit que la réserve n'ouvre donc aucun tour.

import { coutMaximal, type Prix } from "../../../passerelle/src/tresorerie";
import { type ConfigEntreprise, TAILLE_MAX } from "./config";
import { consignes } from "./consignes";
import type { Magasin } from "./magasin";

const JOUR = 86_400_000;
/** Le jour UTC d'une heure : celui des compteurs. */
export const jourDe = (t: number): number => t - (t % JOUR);

/** La sortie demandée au modèle, en jetons : trois phrases, et sa réflexion. */
export const SORTIE_MAX = 2_000;
/**
 * L'historique d'un tour, en signes. Ce qui attend un tour a la même borne (arrivee.ts) : le modèle lit tout ce qui a été admis.
 */
export const FIL_SIGNES = 12_000;
/** Ce qu'un message pèse dans la requête, tel que la passerelle le compte : en JSON, où un guillemet en vaut deux, avec son enveloppe. */
export const signesFil = (texte: string): number => JSON.stringify({ role: "titulaire", blocs: [{ type: "texte", texte }] }).length + 2;
/** Le prix du modèle d'un tour, tel que la passerelle le compte : un essai le compare à son réglage. */
export const PRIX_MODELE: Prix = [0.35, 0.75, 0];
/** Le dossier du tour et ce qui sépare les parties d'une requête. */
const ENVELOPPE_SIGNES = 1_000;
const ARRONDI = 1_000;
const reserveSur = (signes: number) => Math.ceil(coutMaximal(PRIX_MODELE, signes + FIL_SIGNES + ENVELOPPE_SIGNES, SORTIE_MAX) / ARRONDI) * ARRONDI;

/**
 * Ce qu'un appel peut coûter au plus avec cette configuration, en millionièmes de dollar : ses consignes, l'historique et la réponse à
 * leur borne, au prix et à la règle de la passerelle (un jeton pour deux signes), arrondi au-dessus. C'est aussi ce que compte un appel
 * dont le coût ne revient pas ; celui qui coûte plus compte ce qu'il a coûté.
 */
export function reserveTour(c: ConfigEntreprise): number {
  let signes: number;
  try {
    signes = JSON.stringify(consignes(c)).length;
  } catch {
    // Un métier sorti du catalogue : aucun appel ne partira (tour.ts, composer).
    signes = JSON.stringify(c).length;
  }
  return reserveSur(signes);
}

/** La réserve gardée à la dernière ouverture d'un tour ; sans elle, celle de la plus grande configuration. */
export const reserveDe = (m: Magasin): number => Number(m.reglage("reserve") ?? reserveSur(TAILLE_MAX));
export const garderReserve = (m: Magasin, reserve: number): void => m.poser("reserve", reserve);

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
export function plafondAtteint(m: Magasin, p: ConfigEntreprise["plafonds"], reserve: number, personne: number, maintenant: number): Plafond | null {
  const jour = jourDe(maintenant);
  const n = m.sql<Record<"COUNT(*)", number>>("SELECT COUNT(*) FROM tours WHERE personne = ? AND ouvert_le > ?", personne, jour - 1)[0]["COUNT(*)"];
  // Un plafond absent n'ouvre rien : la configuration est jugée avant (config.ts, manques), et ce calcul échoue fermé.
  if (n >= (p.tours_personne_jour ?? 0)) return "plafond_personne";
  const compteurs = m.sql<{ issue: string; canal: string; n: number }>("SELECT issue, canal, n FROM compteurs WHERE jour = ?", jour);
  const total = (issue: string) => compteurs.filter((c) => c.issue === issue).reduce((s, c) => s + c.n, 0);
  if (total("tour") >= (p.tours_jour ?? 0)) return "plafond_tours";
  const ouverts = m.sql<Record<"COUNT(*)", number>>("SELECT COUNT(*) FROM tours WHERE clos_le IS NULL")[0]["COUNT(*)"];
  if (total("argent") + (ouverts + 1) * reserve > (p.argent_jour ?? 0)) return "plafond_argent";
  return null;
}
