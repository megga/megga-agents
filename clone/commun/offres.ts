// Les offres et les crédits (docs/clone-agent/10-tarifs.md, 11-offre-locale.md).
//
// Un crédit, c'est environ 2 centimes de coût pour MEGGA. Chaque genre de tâche a son poids (POIDS). Le tri des mails ne
// coûte pas de crédit mais a son propre plafond par offre. Une tâche qui monte d'un modèle à un autre (lot C4.4) garde
// son poids : la montée est l'affaire de MEGGA, pas du titulaire.

export type Offre = "free" | "plus" | "pro" | "ultra" | "local";

export interface DefOffre {
  credits: number;
  /** Le plafond de dépense en modèles par jour, en dollars : un garde-fou contre une boucle, pas un tarif. À recaler sur les coûts mesurés. */
  plafondJour: number;
  mailsTries: number;
  tachesSimultanees: number;
  /** La réflexion approfondie (gamme difficile) : Pro et Ultra seulement. Ailleurs, la tâche est faite en gamme standard. */
  difficile: boolean;
  /**
   * Le plafond de dépense en modèles du mois, en dollars (docs/clone-agent/22) : un titulaire ne coûte jamais plus que ce
   * qu'il paie. Au plus 85 % de la plus petite recette du mois de l'offre, et au moins ce que coûtent tous ses crédits,
   * son tri et son point du jour : le plafond ne coupe jamais ce qui est promis.
   */
  plafondMois: number;
  /**
   * La plus petite recette nette d'un mois, en dollars, par zone : le prix payé à l'année (deux mois offerts), moins la TVA
   * (20 % en Europe, cas défavorable) et les frais de Stripe (3 % plus 0,30 $). C'est elle que compte la trésorerie.
   */
  recetteMois: Record<"europe" | "etats-unis", number>;
  /** Le prix d'un mois d'abonnement : le plafond du dépassement que le titulaire trouve à l'activer (docs/clone-agent/10). */
  prixMois: number;
  /**
   * Le prix d'un crédit au-delà de ceux compris, quand le titulaire a choisi de continuer à l'usage (docs/clone-agent/10, grille
   * du 24.11.2026) ; null : pas de dépassement dans cette offre.
   */
  prixCreditDepassement: number | null;
}

export const OFFRES: Record<Offre, DefOffre> = {
  // Le gratuit n'a pas de recette : son plafond du mois est son coût d'acquisition (0,77 $ au plus, docs/clone-agent/10).
  free: { plafondJour: 0.5, plafondMois: 1, recetteMois: { europe: 0, "etats-unis": 0 }, prixMois: 0, prixCreditDepassement: null, credits: 25, mailsTries: 300, tachesSimultanees: 1, difficile: false },
  plus: { plafondJour: 3, plafondMois: 11, recetteMois: { europe: 13.36, "etats-unis": 16.14 }, prixMois: 20, prixCreditDepassement: 0.06, credits: 400, mailsTries: 2000, tachesSimultanees: 1, difficile: false },
  pro: { plafondJour: 15, plafondMois: 56, recetteMois: { europe: 66.92, "etats-unis": 80.81 }, prixMois: 100, prixCreditDepassement: 0.055, credits: 2000, mailsTries: 6000, tachesSimultanees: 3, difficile: true },
  ultra: { plafondJour: 30, plafondMois: 113, recetteMois: { europe: 133.86, "etats-unis": 161.64 }, prixMois: 200, prixCreditDepassement: 0.05, credits: 4500, mailsTries: 10000, tachesSimultanees: 10, difficile: true },
  // Local : le renfort cloud, compté au coût réel ; ce que fait la machine ne compte pas.
  local: { plafondJour: 2, plafondMois: 2.5, recetteMois: { europe: 3.19, "etats-unis": 3.86 }, prixMois: 5, prixCreditDepassement: null, credits: 75, mailsTries: Number.MAX_SAFE_INTEGER, tachesSimultanees: 1, difficile: false },
};

/**
 * La part de ce que le titulaire paie en plus de son abonnement (recharges, tranches de dépassement) qui s'ajoute à son plafond
 * de dépense du mois. 60 % : une recharge de 5 nette fait 3,72 $ en Europe, une tranche de 10, 7,73 $ ; 60 % restent sous 85 %
 * de chacune (docs/clone-agent/22).
 */
export const PART_PLAFOND_PAYE = 0.6;

/** Le prix d'une recharge de 100 crédits. */
export const PRIX_RECHARGE = 5;

/** Ce qu'une recharge achetée ajoute au plafond du mois, en dollars. */
export const PLAFOND_PAR_RECHARGE = PART_PLAFOND_PAYE * PRIX_RECHARGE;

/**
 * Le dépassement (docs/clone-agent/10 et 22) : quand ses crédits s'épuisent, le clone continue à l'usage si le titulaire l'a
 * choisi. Il se paie d'avance, par tranches de 10 : le clone demande la tranche suivante quand il ne reste plus qu'un
 * cinquième d'une tranche, la console la prélève chez Stripe, et ses crédits n'arrivent qu'une fois payée. Le titulaire choisit
 * son plafond du mois, ou aucun (décision de Thomas du 26.11.2026 : s'il le souhaite, il consomme sans limite).
 */
export const TRANCHE = 10;
/** Le prix d'un crédit pour une tranche payée quand l'offre n'a plus de dépassement (l'usage seul) : rien de payé ne se perd. */
export const PRIX_CREDIT_USAGE = 0.08;

/** Le rang des offres : une descente s'applique tout de suite, une montée attend son paiement (docs/clone-agent/22). */
export const RANG_OFFRE: Record<Offre, number> = { free: 0, local: 1, plus: 2, pro: 3, ultra: 4 };

/**
 * Ce qu'un événement de Stripe fait à l'offre d'un titulaire (src/porte/facturation.ts lit l'événement, l'instance
 * l'applique) :
 *  - « recharge » : 100 crédits de plus, ce mois-ci ;
 *  - « tranche » : une tranche de dépassement payée (son montant) ; « tranche_refusee » : son prélèvement n'est pas passé ;
 *  - « payee » : l'offre est payée, l'impayé levé ;
 *  - « changee » : l'abonnement a changé chez Stripe ; une descente s'applique tout de suite, une montée attend son paiement ;
 *  - « impaye » : un paiement refusé ; le clone passe aux limites du gratuit jusqu'au paiement, sans rien perdre ;
 *  - « fin » : l'abonnement est terminé ; le gratuit.
 */
export type Facturation =
  | { genre: "recharge" }
  | { genre: "tranche"; montant: number }
  | { genre: "tranche_refusee" }
  | { genre: "payee"; offre: Offre }
  | { genre: "changee"; offre: Offre }
  | { genre: "impaye" }
  | { genre: "fin" };

/**
 * Le poids de chaque genre de tâche, en crédits (docs/clone-agent/10-tarifs.md). Les minutes se comptent à la minute
 * entamée. Le tri, le point du jour, la consolidation et la mémoire ne coûtent rien au titulaire : leur coût réel compte
 * quand même au relevé chiffré.
 */
export const POIDS = {
  tache: 1,
  difficile: 5,
  navigateur: 6,
  minuteVocale: 4,
  minuteAppel: 6,
  minuteVideo: 50,
  tri: 0,
  pointDuJour: 0,
  consolidation: 0,
  memoire: 0,
} as const;

/** La part de la jauge du mois au-delà de laquelle le titulaire est prévenu, une fois par mois. */
export const SEUIL_ALERTE = 0.8;

/** Une recharge achetée : 100 crédits. */
export const RECHARGE = 100;

export function estOffre(v: unknown): v is Offre {
  return typeof v === "string" && v in OFFRES;
}
