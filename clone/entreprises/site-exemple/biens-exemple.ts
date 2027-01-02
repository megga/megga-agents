// Les biens inventés du site d'exemple. Un vrai site lit les siens dans sa propre base.

import type { Bien } from "./biens";

export const BIENS_EXEMPLE: readonly Bien[] = [
  { ref: "VT-301", etat: "publie", titre: "Appartement de trois pièces", description: "62 m², au deuxième étage, 12 rue de l'Essai." },
  { ref: "VT-302", etat: "publie", titre: "Maison de ville", description: "110 m², avec un jardin, 4 rue de l'Exemple." },
  { ref: "VT-303", etat: "retire", titre: "Studio", description: "Vendu." },
  { ref: "VT-304", etat: "prive", titre: "Villa", description: "Vendue sans annonce, à la demande du propriétaire." },
];
