import type { NomIconeClone } from "./icones";

// Les sections des Réglages (toile, Reglages), dans l'ordre du menu, lues par le serveur et par le navigateur. Point du jour et
// Forfait et crédits viendront avec leur moteur (Q10).

export const SECTIONS: { id: string; icone: NomIconeClone }[] = [
  { id: "general", icone: "reglages" },
  { id: "portrait", icone: "portrait" },
  { id: "autonomie", icone: "autonomie" },
  { id: "applications", icone: "applications" },
  { id: "confidentialite", icone: "confidentialite" },
  { id: "compte", icone: "compte" },
  { id: "utilisation", icone: "utilisation" },
  { id: "aide", icone: "aide" },
];

/** La section d'une adresse (/clone/reglages/<section>/…), si elle existe. */
export const sectionDe = (chemin: string[]) => (SECTIONS.some((s) => s.id === chemin[0]) ? chemin[0] : null);
