// Des fiches inventées, de pays inventés (XX, YY), pour les essais des règles par pays. « affichage-prix » parle d'avocat et de
// tribunal, comme une vraie : ces mots sont de classe A dans tout autre texte.

import type { Fiche } from "../commun/regles-pays";

export const FICHE: Fiche = {
  metier: "immobilier",
  pays: "XX",
  sujet: "affichage-prix",
  titre: "L'affichage du prix",
  region: null,
  lue: "2026-01-10",
  relire: "2026-07-10",
  sources: [{ titre: "Code du logement, article 3", adresse: "https://loi.exemple/code/3", version: "en vigueur" }],
  texte: "## La règle\n\nLe prix s'affiche en entier. L'acte est contresigné par un avocat ; le tribunal judiciaire peut l'annuler.",
};
export const FICHES: Fiche[] = [
  FICHE,
  { ...FICHE, sujet: "surface", titre: "La surface", region: "Province du Nord", texte: `${FICHE.texte} Le guichet est à 8001 Zürich.` },
  { ...FICHE, pays: "YY", titre: "L'affichage du prix, ailleurs" },
  // Refusée par noyau/regles.py : la passerelle ne la reconnaît pas non plus (passerelle-fiches.test.ts).
  { ...FICHE, metier: "sante", sujet: "jeton", texte: "Délivrée à [TITULAIRE], [ADRESSE_1]." },
  { ...FICHE, metier: "sante", sujet: "ordonnance", titre: "Hors du métier" },
];
