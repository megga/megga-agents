"use client";

import dynamic from "next/dynamic";

// « Nouvelle entreprise » ne s'ouvre que sur ?nouveau=1 (page.tsx) : son code vient avec elle, pas avec la liste.
export const NouvelleEntreprise = dynamic(() => import("./nouvelle").then((m) => m.NouvelleEntreprise));

/**
 * Rien à l'écran : page.tsx le rend avant la garde, pour que le préchargement de la barre fasse venir ce petit module (la fenêtre
 * elle-même reste à la demande). Ni propriété ni donnée.
 */
export function PrechargeNouvelle() {
  return null;
}
