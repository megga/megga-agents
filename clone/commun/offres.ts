// Les offres et les crédits (docs/clone-agent/10-tarifs.md, 11-offre-locale.md).
//
// Un crédit, c'est environ 2 centimes de coût pour MEGGA. Chaque genre de tâche a son poids (POIDS). Le tri des mails ne
// coûte pas de crédit mais a son propre plafond par offre. Une tâche qui monte d'un modèle à un autre (lot C4.4) garde
// son poids : la montée est l'affaire de MEGGA, pas du titulaire.

// « aucune » : un titulaire né sans abonnement (lot 3 de l'audit), qui n'a encore ni essai ni offre ; son clone attend.
// « free » et « local » restent pour les instances nées avant : elles passent par « Votre essai » quand le paiement est ouvert.
export type Offre = "aucune" | "free" | "plus" | "pro" | "ultra" | "local";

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
  aucune: { plafondJour: 0, credits: 0, mailsTries: 0, tachesSimultanees: 1, difficile: false },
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
  /**
   * Une réponse ou un message écrit dans le style du titulaire, ou envoyé en son nom : 2 crédits au lancement (condition de
   * la grille, Q2 de l'audit, docs/clone-agent/10-tarifs.md sur la branche de la #191), tant que le palier léger ne tient pas
   * son style.
   */
  style: 2,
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

// ---------- L'abonnement (lot 3 de l'audit, Q2 tranchée par Thomas le 29.11.2026) ----------

/** Les offres qu'on paie : la grille de Thomas, sans offre gratuite. */
export type Payante = "plus" | "pro" | "ultra";
export const PAYANTES: readonly Payante[] = ["plus", "pro", "ultra"];
export const estPayante = (v: unknown): v is Payante => typeof v === "string" && (PAYANTES as readonly string[]).includes(v);

export type Rythme = "mois" | "an";
export const estRythme = (v: unknown): v is Rythme => v === "mois" || v === "an";

/**
 * Les devises (Julien, 01.12.2026) : le franc en Suisse et au Liechtenstein, l'euro dans le reste de l'Europe, le dollar
 * partout ailleurs.
 */
export type Devise = "chf" | "eur" | "usd";
export const DEVISES: readonly Devise[] = ["chf", "eur", "usd"];
export const estDevise = (v: unknown): v is Devise => typeof v === "string" && (DEVISES as readonly string[]).includes(v);
/** L'Europe de l'euro : l'UE et l'EEE, et les autres pays d'Europe (hors Suisse et Liechtenstein, au franc). */
const EUROPE = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS NO GB MC AD SM VA AL BA ME MK RS XK MD UA GI FO GG JE IM AX".split(" "),
);
export function deviseDuPays(pays: string): Devise {
  const p = pays.toUpperCase();
  return p === "CH" || p === "LI" ? "chf" : EUROPE.has(p) ? "eur" : "usd";
}

/**
 * Les prix payés, en centimes, les mêmes en francs, en euros et en dollars (taxes comprises, décision E du lot 3) : 20, 100 et 200 par
 * mois ; à l'année, deux mois offerts, 199, 990 et 1 990. Le script du catalogue (outils/catalogue-stripe.mjs) crée chez Stripe
 * les mêmes prix, sous la clé de recherche de cleDePrix : c'est la seule grille.
 */
export const PRIX: Record<Payante, Record<Rythme, number>> = {
  plus: { mois: 2_000, an: 19_900 },
  pro: { mois: 10_000, an: 99_000 },
  ultra: { mois: 20_000, an: 199_000 },
};

/** La clé de recherche d'un prix chez Stripe (lookup_key) : « clone_plus_mois_chf ». */
export const cleDePrix = (offre: Payante, rythme: Rythme, devise: Devise) => `clone_${offre}_${rythme}_${devise}`;

/** Une clé de prix lue chez Stripe : l'offre, le rythme et la devise, ou null si ce n'est pas un prix du clone. */
export function lirePrix(cle: unknown): { offre: Payante; rythme: Rythme; devise: Devise } | null {
  const x = typeof cle === "string" ? /^clone_(plus|pro|ultra)_(mois|an)_(chf|eur|usd)$/.exec(cle) : null;
  return x ? { offre: x[1] as Payante, rythme: x[2] as Rythme, devise: x[3] as Devise } : null;
}

/**
 * L'essai : 14 jours, 50 crédits, une fois par personne (l'empreinte de l'adresse et celle de la carte). Ses fonctions sont
 * celles de l'offre choisie (« Essayer Pro » donne la réflexion approfondie) ; les 50 crédits, une dépense en modèles de 1 $
 * par jour au plus et 1 000 mails triés en bornent le coût.
 */
export const ESSAI = { jours: 14, credits: 50, plafondJour: 1, mailsTries: 1000 } as const;

/** Un paiement refusé : le clone continue 14 jours, puis se met en pause jusqu'au paiement. */
export const IMPAYE_JOURS = 14;

// ---------- Les crédits en plus (lot 3 de l'audit, Q3 tranchée par Thomas : attendre, acheter, à l'usage) ----------

/**
 * Le prix d'un crédit au-delà de l'offre, en dixièmes de centime : 6, 5,5 et 5 centimes (docs/clone-agent/10-tarifs.md, grille
 * de Thomas). Il vaut pour les paquets achetés et pour l'usage.
 */
export const PRIX_CREDIT_MILLIEMES: Record<Payante, number> = { plus: 60, pro: 55, ultra: 50 };

/** Le prix de `credits` crédits pour une offre, en centimes (arrondi au centime supérieur). */
export const prixDesCredits = (offre: Payante, credits: number) => Math.ceil((credits * PRIX_CREDIT_MILLIEMES[offre]) / 10);

/** Les paquets qu'on achète, avec la carte enregistrée ; ils ne périment pas. */
export const PAQUETS = [100, 500, 1000] as const;
export const estPaquet = (v: unknown): v is (typeof PAQUETS)[number] => typeof v === "number" && (PAQUETS as readonly number[]).includes(v);

/** L'usage se prélève d'avance, par tranches de 10 crédits (décision de Thomas). */
export const TRANCHE = 10;

/**
 * Les plafonds du mois de l'usage, dans la devise du titulaire (null : aucun). Par défaut, le prix de l'abonnement au mois
 * (toile, Réglages › Forfait et crédits).
 */
export const PLAFONDS_USAGE: Record<Payante, readonly (number | null)[]> = { plus: [20, 50, 100, null], pro: [100, 200, 500, null], ultra: [200, 500, 1000, null] };

/** La part de la jauge restante en deçà de laquelle le titulaire est prévenu, une fois par période (toile : « 20 % »). */
export const SEUIL_RESTE = 0.2;
