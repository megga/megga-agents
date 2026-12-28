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
  conversations: number | null;
  montant: number | null;
};

export type ReglageDepassement = { marge: number | null; devise_couts: string; taux: Record<string, number>; devise_tarifs: string };

export const choixDepassement = (x: unknown): ChoixDepassement | null => (x === "usage" || x === "arret" ? x : null);
