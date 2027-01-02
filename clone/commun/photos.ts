// Les photos d'une annonce : le contrat entre la console, la porte et l'instance.
//
// Chaque photo part seule, dès qu'elle est jointe : POST /agents/:id/photos, un corps multipart avec « photo » (le fichier) et
// « vignette » (une petite image JPEG faite par le navigateur). Le message n'en porte ensuite que les identifiants (« photos »).
// Aucun modèle ne les voit ni ne les décrit. Une photo refusée l'est avec les codes des pièces jointes (commun/pieces.ts).

/** Les bornes. Les tailles en octets, les côtés en points, les durées en millisecondes. */
export const BORNES_PHOTOS = {
  octets: 15_000_000,
  points: 100_000_000,
  cote: 20_000,
  vignette: 200 * 1024,
  coteVignette: 640,
  /** Les photos d'un message, et d'une proposition, au plus. */
  nombre: 20,
  /** Les photos gardées par compte au plus, petites images seules comprises. */
  compte: 5_000,
  /** Une photo qu'aucun message ne porte : effacée après. */
  sansMessage: 24 * 3600_000,
  /** L'original d'une photo d'un message, tant qu'aucune proposition ouverte ne la tient : effacé après. */
  original: 48 * 3600_000,
} as const;

/** L'identifiant d'une photo : des lettres seules, sans voyelle, tirées au hasard (il passe par le message donné au modèle). */
export const IDENTIFIANT_PHOTO = /^ph[bcdfghjklmnpqrstvwxz]{24}$/;

/** Une photo telle que l'app la montre : ses côtés sont ceux de la photo vue, son orientation appliquée. */
export interface VuePhoto {
  id: string;
  largeur: number;
  hauteur: number;
}

/** Une photo telle que la porte la passe à l'instance. */
export interface PhotoRecue {
  photo: Uint8Array;
  vignette: Uint8Array;
}

/** Pourquoi le service n'a pas voulu d'une photo. */
export type RaisonPhoto = "illisible" | "type" | "poids";

/** L'envoi des photos d'une proposition ; `faites` : celles que le service a reçues, `total` : celles à ajouter. */
export type EnvoiPhotos = { etat: "en_route" | "refusee" | "coupee" | "ajoutees"; faites: number; total: number; photo?: string; raison?: RaisonPhoto };

/** Ce qu'une carte « À valider » porte pour des photos. `liste` : dans l'ordre. `deja` : celles de l'annonce ; null, pas lu. */
export type PhotosAValider = { reference: string; liste: VuePhoto[]; deja: number | null; envoi: EnvoiPhotos | null };
