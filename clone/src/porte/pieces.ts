// Les pièces jointes d'un message (lot H, commun/pieces.ts), lues par la porte : le corps multipart/form-data, déjà lu et
// borné par la porte (index.ts, lireOctets), découpé en son texte et ses pièces. Rien n'y est extrait ni gardé : les octets
// partent tels quels à l'instance, qui seule en tire le texte et les dépose en documents.

import { BORNES_PHOTOS, type PhotoRecue } from "../../commun/photos";
import { BORNES_PIECES, type PieceRecue, type RefusPiece, refusPiece } from "../../commun/pieces";
import { BORNES_DOCUMENTS, NOM_LU } from "../titulaire/documents";

/**
 * Ce qu'un corps multipart porte en plus des pièces, au plus : le texte (4 000 caractères, 16 000 octets en UTF-8), les
 * en-têtes de chaque partie et les délimiteurs.
 */
export const MARGE_MULTIPART = 64 * 1024;

/** Le texte d'un message au plus, celui que la porte admet (index.ts, texte). */
const TEXTE_MAX = 4000;

/** Le début d'un type déclaré, sans ses paramètres, au plus : bien plus qu'un type accepté. */
const TYPE_LU = 200;

/** Le corps s'annonce multipart/form-data. */
export const estMultipart = (r: Request) => /^multipart\/form-data\s*;/i.test(r.headers.get("content-type") ?? "");

/** La frontière déclarée dans l'en-tête (RFC 2046 : 70 caractères au plus), ou null. */
function frontiere(type: string): string | null {
  const m = type.match(/;\s*boundary=(?:"([^"\r\n]{1,70})"|([^\s;"]{1,70}))/i);
  return m ? (m[1] ?? m[2]) : null;
}

/**
 * Les parties du corps, comptées à leurs délimiteurs sans rien découper : un corps fait de milliers de petites parties est
 * refusé avant que le moteur ne les lise. Un délimiteur suit une fin de ligne, CRLF ou LF seul (le moteur des Workers prend
 * les deux), sauf en tête du corps ; ses caractères n'en contiennent aucune, la recherche reste linéaire.
 */
export function compterParties(o: Uint8Array, b: string): number {
  const d = new TextEncoder().encode(`--${b}`);
  const ici = (i: number) => {
    let j = 0;
    while (j < d.length && o[i + j] === d[j]) j++;
    return j === d.length;
  };
  let n = ici(0) ? 1 : 0;
  for (let i = 0; i < o.length - d.length; i++) if (o[i] === 0x0a && ici(i + 1)) n++;
  // Le dernier délimiteur ferme le corps.
  return Math.max(0, n - 1);
}

/**
 * Les octets des corps avec pièces que cet isolat de la porte (partagé entre titulaires) lit en même temps, au plus : un corps
 * coûte jusqu'à deux fois sa taille le temps d'être découpé (le corps, puis ses fichiers). Au-delà, refusé (429), comme
 * au-delà des envois simultanés d'un titulaire.
 */
export const PIECES_EN_VOL = 50 * 1024 * 1024;
let enVol = 0;

/** Réserver `octets` dans le budget de l'isolat : de quoi les rendre (une fois), ou null s'il n'y a pas la place. */
export function reserverEnVol(octets: number): (() => void) | null {
  if (enVol + octets > PIECES_EN_VOL) return null;
  enVol += octets;
  let rendu = false;
  return () => {
    if (rendu) return;
    rendu = true;
    enVol -= octets;
  };
}

/** Le corps découpé, ou null : mal formé, ou plus de `max` parties (`trop`), refusé alors avant la lecture. */
async function decouper(corps: { octets: Uint8Array | null }, type: string, max: number): Promise<FormData | "trop" | null> {
  const b = frontiere(type);
  if (!b || !corps.octets) return null;
  if (compterParties(corps.octets, b) > max) return "trop";
  try {
    return await new Response(corps.octets, { headers: { "content-type": type } }).formData();
  } catch {
    return null;
  } finally {
    // Le corps lu ne sert plus : seules ses parties restent (le corps est passé dans une boîte que l'appelant ne garde pas).
    corps.octets = null;
  }
}

/**
 * Le texte et les pièces d'un corps multipart : « texte » une fois au plus (une chaîne), « pieces » une fois par fichier,
 * « transmis » une fois au plus (les textes transmis d'un agent, une liste en JSON : commun/transmis.ts), et « photos » une fois
 * au plus (les identifiants de photos déjà déposées, une liste en JSON : commun/photos.ts). Les fins de
 * ligne du texte, en CRLF dans un formulaire, sont ramenées à LF : la porte le borne comme celui du JSON. « transmis » et
 * « photos » sont rendus tels quels. Les pièces sont bornées en nombre, en taille, une à une et ensemble ; leur nom est celui que le navigateur
 * envoie, l'instance le nettoie et le borne ; au-delà de NOM_LU, il part vide, et l'instance le refuse de même. Au-delà de
 * TYPE_LU, le type part en « ? », qu'elle refuse comme un type inconnu (vide, il serait lu d'après l'extension).
 */
export async function lireMultipart(corps: { octets: Uint8Array | null }, type: string): Promise<{ texte: unknown; pieces: PieceRecue[]; transmis?: string; photos?: string } | RefusPiece> {
  // Le texte, les textes transmis et les photos, en plus des pièces : au-delà, refusé avant la lecture.
  const donnees = await decouper(corps, type, BORNES_PIECES.nombre + 3);
  if (donnees === "trop") return refusPiece("trop_de_pieces");
  if (!donnees) return refusPiece("corps_invalide");
  let texte: unknown;
  let vu = false;
  let transmis: string | undefined;
  let photos: string | undefined;
  const fichiers: File[] = [];
  for (const [nom, v] of donnees.entries()) {
    if (nom === "texte" && typeof v === "string" && !vu) {
      // Trop long même ses fins de ligne ramenées à une unité : rendu tel quel, la porte le refuse.
      texte = v.length > 2 * TEXTE_MAX ? v : v.replace(/\r\n?/g, "\n");
      vu = true;
    } else if (nom === "transmis" && typeof v === "string" && transmis === undefined) transmis = v;
    else if (nom === "photos" && typeof v === "string" && photos === undefined) photos = v;
    else if (nom === "pieces" && typeof v !== "string") fichiers.push(v);
    else return refusPiece("corps_invalide");
  }
  if (fichiers.length > BORNES_PIECES.nombre) return refusPiece("trop_de_pieces");
  let total = 0;
  for (const [rang, f] of fichiers.entries()) {
    if (!f.size) return refusPiece("piece_vide", rang);
    if (f.size > BORNES_DOCUMENTS.fichier) return refusPiece("piece_trop_grande", rang);
    total += f.size;
  }
  if (total > BORNES_PIECES.total) return refusPiece("pieces_trop_lourdes");
  const pieces: PieceRecue[] = [];
  for (const f of fichiers) {
    const type = f.type.split(";", 1)[0].trim();
    pieces.push({ nom: f.name.length > NOM_LU ? "" : f.name, type: type.length > TYPE_LU ? "?" : type, octets: new Uint8Array(await f.arrayBuffer()) });
  }
  return { texte, pieces, ...(transmis === undefined ? {} : { transmis }), ...(photos === undefined ? {} : { photos }) };
}

/** Le corps d'un dépôt de photo au plus : elle, sa petite image et ce qu'un formulaire ajoute. */
export const CORPS_PHOTO = BORNES_PHOTOS.octets + BORNES_PHOTOS.vignette + 4 * 1024;

/**
 * Une photo et sa petite image (commun/photos.ts) : « photo » et « vignette », deux fichiers, une fois chacun, rien d'autre. Leur
 * nom et leur type déclaré ne servent à rien : l'instance lit leurs octets.
 */
export async function lirePhoto(corps: { octets: Uint8Array | null }, type: string): Promise<PhotoRecue | RefusPiece> {
  const donnees = await decouper(corps, type, 2);
  if (!donnees || donnees === "trop") return refusPiece("corps_invalide");
  const fichiers: Partial<Record<"photo" | "vignette", File>> = {};
  for (const [nom, v] of donnees.entries()) {
    if ((nom !== "photo" && nom !== "vignette") || typeof v === "string" || fichiers[nom]) return refusPiece("corps_invalide");
    fichiers[nom] = v;
  }
  const { photo, vignette } = fichiers;
  if (!photo || !vignette) return refusPiece("corps_invalide");
  if (!photo.size) return refusPiece("piece_vide");
  if (photo.size > BORNES_PHOTOS.octets) return refusPiece("piece_trop_grande");
  if (!vignette.size || vignette.size > BORNES_PHOTOS.vignette) return refusPiece("corps_invalide");
  return { photo: new Uint8Array(await photo.arrayBuffer()), vignette: new Uint8Array(await vignette.arrayBuffer()) };
}
