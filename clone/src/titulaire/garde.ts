// Combien de temps le titulaire garde ses conversations, avec son clone et avec chacun de ses agents : 30 jours, 1 an ou
// toujours (Réglages, Confidentialité ; Julien, 22.12.2026). Gardé dans les réglages de l'instance (clé « conversations_garde »),
// posé par la console (PUT /reglages/conversations). Rien ne s'efface au moment du choix : la nuit suivante s'en charge
// (purges.ts, conversation).

import type { Magasin } from "./magasin";

export const GARDES = ["30_jours", "1_an", "toujours"] as const;
export type Garde = (typeof GARDES)[number];

export const estGarde = (v: unknown): v is Garde => typeof v === "string" && (GARDES as readonly string[]).includes(v);

/** La durée choisie : un an tant que rien n'est posé, pour un titulaire déjà né comme pour un nouveau. */
export function gardeConversations(m: Magasin): Garde {
  const v = m.brut("conversations_garde");
  return estGarde(v) ? v : "1_an";
}

/** Poser la durée choisie ; toute autre valeur est refusée. Rejouable. */
export function poserGardeConversations(m: Magasin, g: unknown): Garde {
  if (!estGarde(g)) throw new Error("garde : 30_jours, 1_an ou toujours");
  m.poser("conversations_garde", g);
  return g;
}

const JOUR = 86_400_000;
const DUREES: Record<Garde, number | null> = { "30_jours": 30 * JOUR, "1_an": 365 * JOUR, toujours: null };

/** L'âge au-delà duquel un échange s'efface, en ms ; null : jamais. */
export const dureeConversations = (m: Magasin): number | null => DUREES[gardeConversations(m)];
