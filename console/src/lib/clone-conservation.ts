// Combien de temps le clone garde les conversations (Réglages, Confidentialité, « Garder vos conversations ») : 30 jours, 1 an
// ou toujours. Gardé au compte, dans le clone (GET et PUT /reglages/conversations de la porte). Une valeur inconnue n'est
// jamais remplacée par une autre : l'écran se tait plutôt que d'en montrer une qui n'est pas la vraie.

export const CONSERVATIONS = ["30_jours", "1_an", "toujours"] as const;
export type Conservation = (typeof CONSERVATIONS)[number];

export const estConservation = (v: unknown): v is Conservation => typeof v === "string" && (CONSERVATIONS as readonly string[]).includes(v);
