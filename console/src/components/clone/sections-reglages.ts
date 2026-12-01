import type { NomIconeClone } from "./icones";

// Les sections des Réglages (toile, Reglages), dans l'ordre du menu, lues par le serveur et par le navigateur. Point du jour
// viendra avec son moteur (Q10). Forfait et crédits (lot 3 de l'audit) ne se montre que paiement ouvert : paiement coupé,
// le clone n'a rien à payer (reglages/contenu.tsx).

export const SECTIONS: { id: string; icone: NomIconeClone }[] = [
  { id: "general", icone: "reglages" },
  { id: "portrait", icone: "portrait" },
  { id: "autonomie", icone: "autonomie" },
  { id: "applications", icone: "applications" },
  { id: "confidentialite", icone: "confidentialite" },
  { id: "compte", icone: "compte" },
  { id: "utilisation", icone: "utilisation" },
  { id: "forfait", icone: "forfait" },
  { id: "aide", icone: "aide" },
];

/** La section d'une adresse (/clone/reglages/<section>/…), si elle existe. */
export const sectionDe = (chemin: string[]) => (SECTIONS.some((s) => s.id === chemin[0]) ? chemin[0] : null);
