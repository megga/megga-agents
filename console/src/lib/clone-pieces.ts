// Les pièces jointes d'un message (lot H, l'écran) : un PDF, un docx, un texte, du Markdown, un CSV ou une image (PNG, JPEG,
// WebP), joints à un message au clone ou à un agent (toile « Logiciel du clone », Main : .joindre, .pj-plateau, .doc-msg). La
// console les borne avant d'envoyer, sans les lire ni les garder ; le moteur reste juge (le contrat : clone/commun/pieces.ts) et
// les garde chiffrées, en documents de l'agent (GET /documents/:id). Des fonctions pures, sans React : les routes, l'écran et
// les essais les partagent.

import { ligneEnvoyee, tropLongAComposer, uneLigne } from "./texte-borne";
import { TC } from "./textes-clone";

/**
 * Les bornes de la console, celles du moteur (clone/commun/pieces.ts, BORNES_PIECES ; src/titulaire/documents.ts,
 * BORNES_DOCUMENTS) : plus larges, elles laisseraient partir ce qu'il refuse. Les tailles en octets.
 */
export const BORNES_PIECES = {
  /** Une pièce au plus : 10 Mo, comme la toile (« Plus de 10 Mo ») et un document du moteur. */
  piece: 10 * 1024 * 1024,
  /** Les pièces d'un message au plus. */
  nombre: 5,
  /** Les pièces d'un message, ensemble, au plus. */
  total: 25 * 1024 * 1024,
  /** Le nom d'une pièce, en caractères. */
  nom: 200,
  /** Le texte du message, en caractères. */
  texte: 4000,
  /** Les pièces lues sur un message de la conversation, au plus. */
  lues: 20,
} as const;

/**
 * Les refus propres aux pièces : un code par cas, que l'écran distingue (la route rend { erreur, code, piece }). Ce sont ceux du
 * moteur (clone/commun/pieces.ts, ERREURS_PIECES) : c'est la seule constante à ajuster, avec STATUTS. Un refus du moteur qui
 * porte l'un de ces codes passe tel quel ; son « corps_invalide » reste un refus simple.
 */
export const CODES_PIECES = {
  tropLourde: "piece_trop_grande",
  type: "type_refuse",
  illisible: "piece_illisible",
  sansTexte: "piece_sans_texte",
  imageIllisible: "image_illisible",
  vide: "piece_vide",
  nom: "nom_invalide",
  nombre: "trop_de_pieces",
  total: "pieces_trop_lourdes",
  documentsAgent: "trop_de_documents_agent",
  documentsCompte: "trop_de_documents_compte",
  plafond: "plafond_atteint",
  indisponible: "image_indisponible",
} as const;
export type CodePiece = (typeof CODES_PIECES)[keyof typeof CODES_PIECES];
export const estCodePiece = (v: unknown): v is CodePiece => typeof v === "string" && (Object.values(CODES_PIECES) as string[]).includes(v);

/** Le statut de chaque refus, celui du moteur (ERREURS_PIECES). */
const STATUTS: Readonly<Record<CodePiece, number>> = {
  piece_trop_grande: 413,
  type_refuse: 415,
  piece_illisible: 422,
  piece_sans_texte: 422,
  image_illisible: 422,
  piece_vide: 400,
  nom_invalide: 400,
  trop_de_pieces: 400,
  pieces_trop_lourdes: 413,
  trop_de_documents_agent: 413,
  trop_de_documents_compte: 413,
  plafond_atteint: 429,
  image_indisponible: 503,
};

/**
 * Les refus qui ne tiennent pas à une pièce (les documents pleins, le plafond du jour, le modèle de vision en panne) : aucune
 * n'en porte la marque, et toutes peuvent repartir une fois la place faite ou le lendemain.
 */
const DU_MESSAGE: readonly CodePiece[] = [CODES_PIECES.documentsAgent, CODES_PIECES.documentsCompte, CODES_PIECES.plafond, CODES_PIECES.indisponible];
export const tientAuMessage = (code: CodePiece) => DU_MESSAGE.includes(code);

/** Les types acceptés, par extension : celui que reçoit le moteur d'abord, puis ceux que donnent aussi les navigateurs. */
const TYPES = {
  pdf: ["application/pdf", "application/x-pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  txt: ["text/plain"],
  md: ["text/markdown", "text/x-markdown", "text/plain"],
  csv: ["text/csv", "application/csv", "text/x-csv", "application/vnd.ms-excel", "text/plain"],
  // Les images de la liste de la toile (fichiersChoisis : OK).
  png: ["image/png"],
  jpg: ["image/jpeg", "image/pjpeg"],
  jpeg: ["image/jpeg", "image/pjpeg"],
  webp: ["image/webp"],
} as const;
type Extension = keyof typeof TYPES;
/** Un type que le navigateur ne connaît pas (souvent un .md) : l'extension décide. */
const SANS_TYPE = ["", "application/octet-stream"];
/** Les types qu'un message lu à la porte peut nommer ; un autre ne s'affiche pas. */
const TYPES_LUS: readonly string[] = [...new Set(Object.values(TYPES).map((l) => l[0]))];
/** Les images que le navigateur dessine, montrées telles quelles dans le plateau avant l'envoi (la toile : URL.createObjectURL). */
export const IMAGES_VUES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** Le filtre du choix de fichier : les extensions et leurs types. */
export const ACCEPTE = [...Object.keys(TYPES).map((e) => `.${e}`), ...new Set(Object.values(TYPES).map((l) => l[0]))].join(",");

/** L'extension d'un nom, en minuscules ; vide s'il n'en a pas. */
export function extensionDe(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i > 0 && i < nom.length - 1 ? nom.slice(i + 1).toLowerCase() : "";
}

/** Le nom sans son extension (la toile, sansExt). */
export const sansExtension = (nom: string) => nom.replace(/\.[^.]+$/, "");

/** D'un nom reçu, ce qui se lit au plus à chaque bout, en unités : bien plus qu'un vrai nom. */
const BOUT_LU = 32 * 1024;

/**
 * Le nom d'une pièce tel qu'il part au clone (ligneEnvoyee) : d'une ligne, sans caractère de contrôle, ses blancs resserrés ;
 * raccourci à BORNES_PIECES.nom caractères en gardant son extension. Vide s'il ne reste rien.
 */
export function nomEnvoye(v: string): string {
  const t = ligneEnvoyee(v.length > 2 * BOUT_LU ? v.slice(0, BOUT_LU) + v.slice(-BOUT_LU) : v);
  // Borné avant le nettoyage : d'un nom trop long, seuls comptent son début et sa fin (l'extension).
  const long = tropLongAComposer(t, BORNES_PIECES.nom);
  const bout = 8 * BORNES_PIECES.nom;
  const n = (long ? t.slice(0, bout) : t).normalize("NFC");
  const lettres = [...n];
  if (lettres.length <= BORNES_PIECES.nom) return n;
  const ext = extensionDe(long ? t.slice(-bout).normalize("NFC") : n);
  const suite = ext && ext.length < 10 ? `.${ext}` : "";
  return ligneEnvoyee(lettres.slice(0, BORNES_PIECES.nom - suite.length).join("")) + suite;
}

/** Le nom d'une pièce tel qu'il se lit : celui qui part, sans invisible. null s'il ne reste rien. */
export const nomPiece = (v: unknown): string | null => (typeof v === "string" && uneLigne(nomEnvoye(v))) || null;

/** Une pièce prête à partir : son nom propre, sa taille, et le type que reçoit le moteur. */
export type PieceLue = { nom: string; taille: number; type: string };

/**
 * Une pièce choisie, relue : prête à partir, ou le code de son refus. Comme la toile : la taille d'abord, puis le type ; un nom
 * vide, et un fichier vide, ont le leur.
 */
export function verifierPiece(p: { nom: unknown; taille: number; type: string }): { piece: PieceLue } | { code: CodePiece } {
  if (!Number.isSafeInteger(p.taille) || p.taille > BORNES_PIECES.piece) return { code: CODES_PIECES.tropLourde };
  const nom = nomPiece(p.nom);
  const ext = nom ? extensionDe(nom) : "";
  const type = p.type.split(";", 1)[0].trim().toLowerCase();
  const admis: readonly string[] | null = Object.hasOwn(TYPES, ext) ? TYPES[ext as Extension] : null;
  if (!nom) return { code: CODES_PIECES.nom };
  if (!admis || !(SANS_TYPE.includes(type) || admis.includes(type))) return { code: CODES_PIECES.type };
  if (p.taille <= 0) return { code: CODES_PIECES.vide };
  return { piece: { nom, taille: p.taille, type: admis[0] } };
}

/** Les pièces d'un message, dans l'ordre : toutes relues, ou le premier refus et le rang de la pièce en cause. */
export function verifierPieces(l: readonly { nom: unknown; taille: number; type: string }[]): { pieces: PieceLue[] } | { code: CodePiece; piece?: number } {
  if (l.length > BORNES_PIECES.nombre) return { code: CODES_PIECES.nombre };
  const pieces: PieceLue[] = [];
  let total = 0;
  for (const [i, p] of l.entries()) {
    const v = verifierPiece(p);
    if ("code" in v) return { code: v.code, piece: i };
    total += v.piece.taille;
    if (total > BORNES_PIECES.total) return { code: CODES_PIECES.total, piece: i };
    pieces.push(v.piece);
  }
  return { pieces };
}

/**
 * Les refus du plateau, pièce par pièce, dans l'ordre : le sien (taille, type, ou celui du moteur), sinon le nombre ou le total
 * que les pièces d'avant ont déjà pris. Recalculés à chaque changement : une pièce retirée fait de la place aux suivantes.
 */
export function codesDuPlateau(l: readonly { taille: number; code: CodePiece | null }[]): (CodePiece | null)[] {
  let n = 0;
  let total = 0;
  return l.map((p) => {
    if (p.code) return p.code;
    if (n >= BORNES_PIECES.nombre) return CODES_PIECES.nombre;
    if (total + p.taille > BORNES_PIECES.total) return CODES_PIECES.total;
    n++;
    total += p.taille;
    return null;
  });
}

/** Le texte d'un refus, celui de la toile quand elle en a un. */
export function texteDuRefus(code: CodePiece): string {
  switch (code) {
    case CODES_PIECES.tropLourde:
      return TC.pieces.tropLourde(BORNES_PIECES.piece / (1024 * 1024));
    case CODES_PIECES.type:
      return TC.pieces.typeRefuse;
    case CODES_PIECES.illisible:
    case CODES_PIECES.sansTexte:
    case CODES_PIECES.imageIllisible:
    case CODES_PIECES.vide:
      return TC.pieces.illisible;
    case CODES_PIECES.nom:
      return TC.pieces.nomInvalide;
    case CODES_PIECES.nombre:
      return TC.pieces.tropDePieces;
    case CODES_PIECES.total:
      return TC.pieces.tropLourdes;
    case CODES_PIECES.documentsAgent:
    case CODES_PIECES.documentsCompte:
      return TC.pieces.documentsPleins;
    case CODES_PIECES.plafond:
      return TC.limiteDuJour;
    case CODES_PIECES.indisponible:
      return TC.erreurGenerale;
  }
}

/** Le statut HTTP d'un refus, celui que le moteur lui donne. */
export const statutDuRefus = (code: CodePiece): number => STATUTS[code];

/**
 * Une pièce d'un message, dans le fil : son nom, sa taille, son type ; id, le document que le clone en garde (lu par
 * /api/clone/documents/[id]) ; src, l'image elle-même avant l'envoi (une adresse locale du navigateur).
 */
export type PieceVue = { id?: number; nom: string; taille: number; type: string; src?: string };

/** Les pièces d'un message lu à la porte, relues champ par champ ; une pièce illisible est laissée de côté. */
export function piecesDe(v: unknown): PieceVue[] {
  if (!Array.isArray(v)) return [];
  const l: PieceVue[] = [];
  for (const x of v.slice(0, BORNES_PIECES.lues)) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const nom = nomPiece(o.nom);
    const taille = typeof o.taille === "number" && Number.isSafeInteger(o.taille) && o.taille >= 0 && o.taille <= 1024 ** 3 ? o.taille : null;
    if (!nom || taille === null) continue;
    const id = idDocument(o.id);
    l.push({ ...(id === null ? {} : { id }), nom, taille, type: typeof o.type === "string" && TYPES_LUS.includes(o.type) ? o.type : "" });
  }
  return l;
}

/** L'identifiant d'un document du clone : un entier positif, écrit sans zéro devant ; null sinon. */
export function idDocument(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? v : null;
  return typeof v === "string" && /^[1-9]\d{0,14}$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : null;
}

/** Le type d'un document relayé : l'un de ceux que le clone lit, sinon un flux d'octets (jamais deviné, jamais montré). */
export const typeLu = (type: string) => (TYPES_LUS.includes(type) ? type : "application/octet-stream");

/** L'adresse où la console relaie un document du clone, au seul titulaire. */
export const adresseDocument = (id: number) => `/api/clone/documents/${id}`;

/** Une photo, d'après son extension (la toile, typeDoc : JPG ou PNG) : elle remplit sa vignette et son aperçu. */
export const estPhoto = (nom: string) => ["JPG", "PNG"].includes(genreDe(nom));

/** Le genre affiché d'une pièce, tiré de son extension (la toile, typeDoc) : PDF, DOC, XLS, PNG, JPG, ou l'extension en capitales. */
export function genreDe(nom: string): string {
  const e = extensionDe(nom);
  return TC.pieces.genres[e] ?? (e || nom.split(".").pop() || "").slice(0, 3).toUpperCase();
}

/**
 * Une pièce qu'un mail emporterait (À valider, le journal), en une ligne : son nom entier, avec son extension, son genre et sa
 * taille. Rien n'est laissé de côté : un nom illisible se dit, au lieu d'une pièce tue. Le genre vient du type que garde le
 * moteur, pas du nom, écrit par qui a fait le fichier ; sans type connu, de l'extension. C'est le vrai format (CSV, DOCX), pas la
 * famille des tuiles de la toile (genreDe : XLS, DOC) : on valide sur cette ligne.
 */
export function ligneDePiece(p: unknown): string {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const nom = nomPiece(o.nom);
  const ext = (Object.keys(TYPES) as Extension[]).find((e) => TYPES[e][0] === o.type);
  const genre = ext ? ext.toUpperCase() : nom ? extensionDe(nom).toUpperCase() || genreDe(nom) : "";
  const taille = typeof o.taille === "number" && Number.isSafeInteger(o.taille) && o.taille >= 0 ? TC.pieces.taille(o.taille) : TC.pieces.tailleInconnue;
  return TC.pieces.ligne(nom ?? TC.pieces.sansNom, genre ? TC.pieces.meta(genre, taille) : taille);
}

/** La ligne sous le nom d'une pièce (la toile, docMeta) : son genre et sa taille. */
export const metaDe = (p: { nom: string; taille: number }) => TC.pieces.meta(genreDe(p.nom), TC.pieces.taille(p.taille));
