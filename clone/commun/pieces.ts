// Les pièces jointes d'un message (lot H) : le contrat entre la console, la porte et l'instance.
//
// La console envoie un corps multipart/form-data à POST /messages ou POST /agents/:id/messages : le champ « texte » (une fois
// au plus, vide permis s'il y a une pièce) et un champ « pieces » par fichier. Le JSON { texte } d'avant reste accepté tel quel.
// Un champ « transmis », une fois au plus, porte les textes transmis d'un agent (commun/transmis.ts).
// Chaque pièce acceptée devient un document de l'agent à qui le message est adressé (le clone pour POST /messages), comme un
// dépôt de sa fiche (src/titulaire/documents.ts) : mêmes types, même borne d'un fichier (BORNES_DOCUMENTS.fichier, 10 Mio) et
// d'un nom (BORNES_DOCUMENTS.nom, 200 caractères), mêmes quotas. Toutes les pièces d'un message sont déposées, ou aucune.
// Une image (PNG, JPEG, WebP) est décrite par le modèle de vision maison ; sa description est son texte.

/** Les bornes propres aux pièces jointes. Les tailles en octets, les longueurs en caractères. */
export const BORNES_PIECES = {
  /**
   * Les pièces d'un message au plus, ensemble : sous la borne d'un appel RPC vers l'instance (32 Mio, doc de Cloudflare,
   * vérifiée le 06.12.2026), avec la marge de sa sérialisation.
   */
  total: 25 * 1024 * 1024,
  /** Les pièces d'un message au plus. */
  nombre: 5,
  /** Le texte d'une pièce donné au modèle au plus ; au-delà, il est coupé sur un blanc (le document garde tout). */
  extrait: 20_000,
  /** Le texte de toutes les pièces d'un message au plus, partagé entre elles. */
  extraits: 30_000,
} as const;

/**
 * Les refus des pièces, et leur statut. La porte répond { erreur: <code>, champ: "pieces", rang?: <la place de la pièce dans
 * le corps, à partir de 0> } ; la console a ses textes pour chaque code. Après un refus, rien n'est gardé.
 */
export const ERREURS_PIECES = {
  /** Le corps multipart mal formé, un champ inconnu, un texte répété ou une pièce qui n'est pas un fichier. */
  corps_invalide: 400,
  /** Plus de BORNES_PIECES.nombre pièces. */
  trop_de_pieces: 400,
  /** Une pièce sans nom, ou d'un nom trop long. */
  nom_invalide: 400,
  /** Une pièce vide. */
  piece_vide: 400,
  /** Une pièce au-delà de la borne d'un document. */
  piece_trop_grande: 413,
  /** Les pièces ensemble au-delà de BORNES_PIECES.total (le corps refusé avant d'être lu en entier). */
  pieces_trop_lourdes: 413,
  /** Les documents de l'agent pleins, en nombre, en place ou en morceaux de texte : le refus « trop de documents pour cet agent » du lot D. */
  trop_de_documents_agent: 413,
  /** La place de tous les documents du compte pleine : le refus « trop de documents pour ce compte » du lot D. */
  trop_de_documents_compte: 413,
  /** Un type qu'un document ne prend pas, déclaré ou lu dans les octets (un exécutable renommé en .pdf, un GIF, un SVG, un HEIC). */
  type_refuse: 415,
  /** Une pièce de son type qui ne se lit pas (un PDF abîmé ou chiffré, une archive piégée, un texte mal encodé). */
  piece_illisible: 422,
  /** Une pièce lue sans un caractère de texte (un PDF scanné). */
  piece_sans_texte: 422,
  /** Une image dont le modèle de vision n'a rien tiré. */
  image_illisible: 422,
  /** Le plafond du jour atteint, celui du titulaire ou celui des modèles maison : une image ne peut pas être décrite. */
  plafond_atteint: 429,
  /** Le modèle de vision en panne, ou une passerelle qui ne décrit pas encore les images. */
  image_indisponible: 503,
} as const;
export type ErreurPiece = keyof typeof ERREURS_PIECES;

/** Ce que la conversation montre d'une pièce, sur le message du titulaire : le document qu'elle est devenue, jamais son contenu. */
export interface VuePiece {
  /** Le document : GET /documents/:id le télécharge, DELETE /documents/:id le supprime. */
  id: number;
  nom: string;
  /** En octets. */
  taille: number;
  type: string;
}

/** Une pièce telle que la porte la passe à l'instance : son nom, le type déclaré, ses octets. */
export interface PieceRecue {
  nom: string;
  type: string;
  octets: Uint8Array;
}

/** Un refus d'une pièce, tel que la porte le rend. */
export interface RefusPiece {
  statut: (typeof ERREURS_PIECES)[ErreurPiece];
  erreur: ErreurPiece;
  champ: "pieces";
  rang?: number;
}

export const refusPiece = (erreur: ErreurPiece, rang?: number): RefusPiece => ({ statut: ERREURS_PIECES[erreur], erreur, champ: "pieces", ...(rang === undefined ? {} : { rang }) });
