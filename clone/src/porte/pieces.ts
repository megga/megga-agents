// Les pièces jointes d'un message (lot H, commun/pieces.ts), lues par la porte : le corps multipart/form-data, déjà lu et
// borné par la porte (index.ts, lireOctets), découpé en son texte et ses pièces. Rien n'y est extrait ni gardé : les octets
// partent tels quels à l'instance, qui seule en tire le texte et les dépose en documents.

import { BORNES_PIECES, type PieceRecue, type RefusPiece, refusPiece } from "../../commun/pieces";
import { BORNES_DOCUMENTS } from "../titulaire/documents";

/**
 * Ce qu'un corps multipart porte en plus des pièces, au plus : le texte (4 000 caractères, 16 000 octets en UTF-8), les
 * en-têtes de chaque partie et les délimiteurs.
 */
export const MARGE_MULTIPART = 64 * 1024;

/** Le corps s'annonce multipart/form-data. */
export const estMultipart = (r: Request) => /^multipart\/form-data\s*;/i.test(r.headers.get("content-type") ?? "");

/** La frontière déclarée dans l'en-tête (RFC 2046 : 70 caractères au plus), ou null. */
function frontiere(type: string): string | null {
  const m = type.match(/;\s*boundary=(?:"([^"\r\n]{1,70})"|([^\s;"]{1,70}))/i);
  return m ? (m[1] ?? m[2]) : null;
}

/**
 * Les parties du corps, comptées à leurs délimiteurs sans rien découper : un corps fait de milliers de petites parties est
 * refusé avant que le moteur ne les lise. Un délimiteur suit un retour à la ligne (CRLF), sauf en tête du corps ; ses
 * caractères n'en contiennent aucun, la recherche reste linéaire.
 */
function compterParties(o: Uint8Array, b: string): number {
  const d = new TextEncoder().encode(`\r\n--${b}`);
  const tete = d.subarray(2);
  let n = tete.every((x, i) => o[i] === x) ? 1 : 0;
  for (let i = o.indexOf(0x0d); i >= 0 && i <= o.length - d.length; i = o.indexOf(0x0d, i + 1)) {
    let j = 1;
    while (j < d.length && o[i + j] === d[j]) j++;
    if (j === d.length) n++;
  }
  // Le dernier délimiteur ferme le corps.
  return Math.max(0, n - 1);
}

/**
 * Le texte et les pièces d'un corps multipart : « texte » une fois au plus (une chaîne), « pieces » une fois par fichier. Le
 * texte est rendu tel quel, la porte le borne comme celui du JSON. Les pièces sont bornées en nombre, en taille, une à une et
 * ensemble ; leur nom est celui que le navigateur envoie, l'instance le nettoie et le borne.
 */
export async function lireMultipart(octets: Uint8Array, type: string): Promise<{ texte: unknown; pieces: PieceRecue[] } | RefusPiece> {
  const b = frontiere(type);
  if (!b) return refusPiece("corps_invalide");
  // Le texte, et une partie de plus pour un champ en trop : au-delà, refusé avant la lecture.
  if (compterParties(octets, b) > BORNES_PIECES.nombre + 1) return refusPiece("trop_de_pieces");
  let donnees: FormData;
  try {
    donnees = await new Response(octets, { headers: { "content-type": type } }).formData();
  } catch {
    return refusPiece("corps_invalide");
  }
  let texte: unknown;
  let vu = false;
  const fichiers: File[] = [];
  for (const [nom, v] of donnees.entries()) {
    if (nom === "texte" && typeof v === "string" && !vu) {
      texte = v;
      vu = true;
    } else if (nom === "pieces" && typeof v !== "string") fichiers.push(v);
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
  for (const f of fichiers) pieces.push({ nom: f.name, type: f.type, octets: new Uint8Array(await f.arrayBuffer()) });
  return { texte, pieces };
}
