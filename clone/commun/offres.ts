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
}

export const OFFRES: Record<Offre, DefOffre> = {
  free: { plafondJour: 0.5, credits: 25, mailsTries: 300, tachesSimultanees: 1, difficile: false },
  plus: { plafondJour: 3, credits: 400, mailsTries: 2000, tachesSimultanees: 1, difficile: false },
  pro: { plafondJour: 15, credits: 2000, mailsTries: 6000, tachesSimultanees: 3, difficile: true },
  ultra: { plafondJour: 30, credits: 4500, mailsTries: 10000, tachesSimultanees: 10, difficile: true },
  // Local : le renfort cloud, compté au coût réel ; ce que fait la machine ne compte pas.
  local: { plafondJour: 2, credits: 75, mailsTries: Number.MAX_SAFE_INTEGER, tachesSimultanees: 1, difficile: false },
};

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

/**
 * Le parrainage (docs/parrainage.md) : les crédits du parrain et du filleul au premier abonnement payé du filleul, et le
 * plafond de parrainages récompensés par parrain et par année civile. Les crédits offerts ne périment pas.
 */
export const PARRAINAGE = { creditsParrain: 100, creditsFilleul: 100, plafondAn: 10 } as const;

export function estOffre(v: unknown): v is Offre {
  return typeof v === "string" && v in OFFRES;
}
