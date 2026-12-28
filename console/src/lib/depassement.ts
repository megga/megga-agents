// Ce qui se passe quand les conversations du mois d'une entreprise sont épuisées (atelier/depassement.py).

/** usage : l'agent continue, le dépassement se paie ; arret : il ne répond plus aux visiteurs jusqu'au mois suivant. */
export type ChoixDepassement = "usage" | "arret";

/** Ce que l'entreprise en voit : jamais la marge ni le coût de MEGGA. montant : ce que le mois en cours coûte déjà ; null : rien à compter, ou un tarif manque. */
export type Depassement = {
  choix: ChoixDepassement | null;
  disponible: boolean;
  suspendu: boolean;
  /** Une facture d'usage refusée ou échue : le paiement à l'usage s'arrête jusqu'à son règlement. */
  impaye?: boolean;
  /** Le plus qu'un mois peut coûter en plus de l'abonnement, choisi par l'entreprise ; null : sans plafond. Absent avant le 28.12.2026. */
  plafond?: number | null;
  /** Le mois a atteint ce plafond : l'agent s'arrête jusqu'au suivant. */
  plafond_atteint?: boolean;
  conversations: number | null;
  montant: number | null;
};

export type ReglageDepassement = { marge: number | null; devise_couts: string; taux: Record<string, number>; devise_tarifs: string };

export const PLAFOND_MIN = 1;
export const PLAFOND_MAX = 1_000_000;

/** Un plafond écrit à la main (« 1 200,50 ») : son montant, null si le champ est vide, undefined s'il ne se lit pas. */
export function plafondSaisi(s: string): number | null | undefined {
  const t = s.replace(/[\s\u00a0\u202f'’]/g, "").replace(",", ".");
  if (!t) return null;
  const n = /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  return n >= PLAFOND_MIN && n <= PLAFOND_MAX ? n : undefined;
}

/** Le choix envoyé à l'atelier : le plafond seulement avec « usage », et seulement s'il est dit (absent, il ne change pas). Null : rien d'admis. */
export function choixRecu(x: unknown): { choix: ChoixDepassement; plafond?: number | null } | null {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const choix = choixDepassement(o.choix);
  if (!choix) return null;
  if (choix === "arret" || o.plafond === undefined) return { choix };
  if (o.plafond === null) return { choix, plafond: null };
  const p = o.plafond;
  return typeof p === "number" && p >= PLAFOND_MIN && p <= PLAFOND_MAX ? { choix, plafond: p } : null;
}

export const choixDepassement = (x: unknown): ChoixDepassement | null => (x === "usage" || x === "arret" ? x : null);
