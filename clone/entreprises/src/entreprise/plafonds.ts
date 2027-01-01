// Les plafonds d'une entreprise et les compteurs du jour (plan 26.E, E2). Ce qui se compte est un nombre sous une issue d'une
// liste fermée : jamais un texte ni une personne.
//
// Le plafond en argent protège les titulaires : le plafond du jour des modèles maison est commun à tout le déploiement. Il se
// compare à ce qui est dépensé, plus une réserve pour chaque tour ouvert et une pour celui qui demande : des tours lancés ensemble
// ne le dépassent pas d'un multiple. Un plafond plus petit que la réserve n'ouvre donc aucun tour.

import type { OutilDef } from "../../../commun/modele";
import { coutMaximal, type Prix } from "../../../passerelle/src/tresorerie";
import { type ConfigEntreprise, TAILLE_MAX } from "./config";
import { consignes } from "./consignes";
import type { Magasin } from "./magasin";
import { OUTIL_MAIN } from "./passer-la-main";
import { outilRegle } from "./regles-pays";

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
const coutAppel = (signes: number) => coutMaximal(PRIX_MODELE, signes + FIL_SIGNES + ENVELOPPE_SIGNES, SORTIE_MAX);
const arrondi = (cout: number) => Math.ceil(cout / ARRONDI) * ARRONDI;
const reserveSur = (signes: number) => arrondi(coutAppel(signes));

/** Les gestes qu'un tour peut appeler. Un appel du modèle de plus lit le dernier résultat : à revoir à la mesure. */
export const GESTES_MAX = 3;
/** Ce que le résultat d'un geste pèse au plus dans la requête, en JSON ; plus long, le geste échoue. */
export const RESULTAT_SIGNES = 8_000;
/** Les gestes demandés d'un coup, au plus : ceux qui passent GESTES_MAX reçoivent une erreur, qui se paie aussi. */
export const DEMANDES_MAX = 2 * GESTES_MAX;
/** Ce que chaque appel ajoute au suivant : ce que le modèle a écrit (quatre signes par jeton), et les erreurs à côté des résultats. */
const ECHANGE_SIGNES = SORTIE_MAX * 4 + DEMANDES_MAX * 300;

/** Les outils d'un appel : les gestes, la lecture d'une règle s'il y en a et si le métier en a, et « passer la main », toujours. */
export const outilsOfferts = (c: ConfigEntreprise, gestes: readonly OutilDef[]): OutilDef[] => [...gestes, ...(gestes.length ? outilRegle(c.metier) : []), OUTIL_MAIN];

/**
 * Ce qu'un appel peut coûter au plus avec cette configuration, en millionièmes de dollar : ses consignes, l'historique et la réponse à
 * leur borne, au prix et à la règle de la passerelle (un jeton pour deux signes), arrondi au-dessus. C'est aussi ce que compte un appel
 * dont le coût ne revient pas ; celui qui coûte plus compte ce qu'il a coûté.
 *
 * Avec des gestes, la réserve couvre tous les appels possibles du tour : chacun relit le précédent, et les résultats s'ajoutent. Ils
 * comptent tous comme arrivés dès le premier échange, le modèle pouvant tout demander d'un coup. Sans geste, le tour n'a qu'un appel.
 */
export function reserveTour(c: ConfigEntreprise, gestes: readonly OutilDef[] = []): number {
  let signes: number;
  try {
    signes = JSON.stringify(consignes(c, gestes.length > 0)).length;
  } catch {
    // Un métier sorti du catalogue : aucun appel ne partira (tour.ts, composer).
    signes = JSON.stringify(c).length;
  }
  const base = signes + JSON.stringify(outilsOfferts(c, gestes)).length;
  if (!gestes.length) return reserveSur(base);
  let cout = coutAppel(base);
  for (let n = 1; n <= GESTES_MAX; n++) cout += coutAppel(base + GESTES_MAX * RESULTAT_SIGNES + n * ECHANGE_SIGNES);
  return arrondi(cout);
}

/** Les réserves des tours ouverts, par tour : celles des rôles sans geste et des autres n'ont pas la même taille. */
const reserves = (m: Magasin): Record<string, number> => JSON.parse(m.reglage("reserves") ?? "{}") as Record<string, number>;
/** La réserve prise à l'ouverture de ce tour ; sans elle, celle de la plus grande configuration. */
export const reserveDe = (m: Magasin, tour: number): number => reserves(m)[tour] ?? reserveSur(TAILLE_MAX);
export const garderReserve = (m: Magasin, tour: number, reserve: number): void => m.poser("reserves", JSON.stringify({ ...reserves(m), [tour]: reserve }));
/** Le tour est clos : sa réserve est rendue. */
export function rendreReserve(m: Magasin, tour: number): void {
  const { [tour]: _, ...reste } = reserves(m);
  m.poser("reserves", JSON.stringify(reste));
}

/** Compter dans le jour, dans la transaction du fait compté. */
export function compter(m: Magasin, maintenant: number, issue: string, canal: string, n = 1): void {
  m.sql("INSERT INTO compteurs (jour, issue, canal, n) VALUES (?, ?, ?, ?) ON CONFLICT (jour, issue, canal) DO UPDATE SET n = n + excluded.n", jourDe(maintenant), issue, canal, n);
}

/** Ce que le jour a compté sous une issue, sur ce canal, ou tous ensemble. */
export const totalDuJour = (m: Magasin, maintenant: number, issue: string, canal?: string): number =>
  m.sql<{ issue: string; canal: string; n: number }>("SELECT issue, canal, n FROM compteurs WHERE jour = ?", jourDe(maintenant)).filter((c) => c.issue === issue && (canal === undefined || c.canal === canal)).reduce((s, c) => s + c.n, 0);

const HEURE = 3_600_000;
/** Les réponses de l'équipe dans l'heure pleine en cours ; `alerte` : le journal a déjà dit que le plafond est atteint. */
interface Reponses {
  heure: number;
  n: number;
  alerte: boolean;
}
/** Une réponse de l'équipe de plus, dans la transaction qui l'écrit. Le premier refus d'une heure est à dire au journal. */
export function admettreReponse(m: Magasin, plafond: number, maintenant: number): "admise" | "premier_refus" | "refusee" {
  const heure = Math.floor(maintenant / HEURE);
  const garde = JSON.parse(m.reglage("reponses_heure") ?? "null") as Reponses | null;
  const c = garde?.heure === heure ? garde : { heure, n: 0, alerte: false };
  const admise = c.n < plafond;
  if (!admise && c.alerte) return "refusee";
  m.poser("reponses_heure", JSON.stringify(admise ? { ...c, n: c.n + 1 } : { ...c, alerte: true }));
  return admise ? "admise" : "premier_refus";
}

/**
 * Le premier message du site refusé au plafond du jour, ou passé au-delà, est à dire au journal ; celui qui atteint le plafond des mots
 * d'alerte, de même. Gardé en base : une instance qui tombe s'en souvient.
 */
export function premierRefusSite(m: Magasin, maintenant: number, plafond: "plafond_messages" | "plafond_alertes" = "plafond_messages"): boolean {
  const jour = String(jourDe(maintenant));
  if (m.reglage(plafond) === jour) return false;
  m.poser(plafond, jour);
  return true;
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
  // Chaque tour ouvert compte sa propre réserve ; un tour qui n'en a pas gardé compte celle de celui qui demande.
  const prises = Object.values(reserves(m));
  const enCours = prises.reduce((s, r) => s + r, 0) + Math.max(0, ouverts - prises.length) * reserve;
  if (total("argent") + enCours + reserve > (p.argent_jour ?? 0)) return "plafond_argent";
  return null;
}
