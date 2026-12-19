// L'échéance d'un appel de modèle, la même sur toutes les voies de la passerelle : le temps d'un essai, et celui de tout
// l'appel, reprises comprises. Un modèle qui ne répond pas rend une erreur, jamais une attente sans fin : l'instance du
// titulaire, qui sert ses demandes une à une, resterait bloquée derrière.

export interface Delais {
  essai: number;
  total: number;
}

export const DELAIS: Delais = { essai: 120_000, total: 180_000 };
