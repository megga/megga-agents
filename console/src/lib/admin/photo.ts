import { randomBytes } from "node:crypto";
import { Refus } from "@/lib/agents";
import type { Base } from "@/lib/donnees/base";
import { adressePhoto } from "@/lib/photo-adresse";
import { TA } from "./textes";

// La photo de profil d'un compte, rangée dans la base de la console (compte_photo) et servie par
// /api/compte/photo/<utilisateur> à qui est connecté. Le navigateur la recadre et la réduit ; ici, seules des images WebP,
// JPEG ou PNG passent, d'après leurs premiers octets (jamais d'après le seul type annoncé), et 200 Ko au plus.

export const PHOTO_MAX_OCTETS = 200 * 1024;
export type TypePhoto = "image/webp" | "image/jpeg" | "image/png";

const octetsDe = (s: string) => [...s].map((c) => c.charCodeAt(0));
const commencePar = (o: Uint8Array, signature: number[], depuis = 0) => signature.every((x, i) => o[depuis + i] === x);

/** La signature de chaque type admis : ce que ses premiers octets doivent être. */
const SIGNATURES: Record<TypePhoto, (o: Uint8Array) => boolean> = {
  "image/webp": (o) => commencePar(o, octetsDe("RIFF")) && commencePar(o, octetsDe("WEBP"), 8),
  "image/jpeg": (o) => commencePar(o, [0xff, 0xd8, 0xff]),
  "image/png": (o) => commencePar(o, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};

const estType = (t: string): t is TypePhoto => Object.hasOwn(SIGNATURES, t);

/** Un type admis, et des octets qui commencent comme lui (la photo d'un compte, le logo d'une entreprise : lib/admin/fiche.ts). */
export const imageReconnue = (octets: Uint8Array, typeAnnonce: string): typeAnnonce is TypePhoto =>
  estType(typeAnnonce) && SIGNATURES[typeAnnonce](octets);

/** Le type de l'image : 413 au-delà de la limite, 400 si le type n'est pas admis ou si les octets ne sont pas ceux qu'il annonce. */
export function verifierImage(octets: Uint8Array, typeAnnonce: string): TypePhoto {
  if (octets.length > PHOTO_MAX_OCTETS) throw new Refus(413, TA.photoTropLourde);
  if (!imageReconnue(octets, typeAnnonce)) throw new Refus(400, TA.photoInvalide);
  return typeAnnonce;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Le base64 strict (Buffer.from l'accepte trop largement), d'au plus `max` octets : plus long que la limite ne le permet, 413
 * (trop) sans le décoder ; mal formé, 400 (invalide).
 */
export function decoderBase64(donnees: unknown, max: number, trop: string, invalide: string): Uint8Array {
  if (typeof donnees !== "string" || !donnees) throw new Refus(400, invalide);
  if (donnees.length > Math.ceil(max / 3) * 4) throw new Refus(413, trop);
  if (donnees.length % 4 !== 0 || !BASE64.test(donnees)) throw new Refus(400, invalide);
  return new Uint8Array(Buffer.from(donnees, "base64"));
}

const decoder = (donnees: unknown) => decoderBase64(donnees, PHOTO_MAX_OCTETS, TA.photoTropLourde, TA.photoInvalide);

/** Décode, vérifie, range (remplace la précédente) ; rend l'adresse de la photo. */
export async function poserPhoto(b: Base, utilisateur: string, donneesBase64: string, typeAnnonce: string, maintenant = new Date()): Promise<string> {
  const octets = decoder(donneesBase64);
  const type = verifierImage(octets, typeAnnonce);
  const version = randomBytes(6).toString("hex");
  await b.ecrire(
    `INSERT INTO compte_photo (utilisateur, type, donnees, version, modifiee_le) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (utilisateur) DO UPDATE SET type = excluded.type, donnees = excluded.donnees, version = excluded.version,
     modifiee_le = excluded.modifiee_le`,
    utilisateur, type, Buffer.from(octets).toString("base64"), version, maintenant.toISOString(),
  );
  return adressePhoto(utilisateur, version);
}

export async function retirerPhoto(b: Base, utilisateur: string): Promise<void> {
  await b.ecrire("DELETE FROM compte_photo WHERE utilisateur = ?", utilisateur);
}

/** Le champ image du compte (Better Auth) : l'adresse de sa photo, ou null. */
export async function imageDe(b: Base, utilisateur: string): Promise<string | null> {
  return (await b.un<{ image: string | null }>('SELECT image FROM "user" WHERE id = ?', utilisateur))?.image ?? null;
}

export async function lirePhoto(b: Base, utilisateur: string): Promise<{ type: TypePhoto; octets: Uint8Array } | undefined> {
  const l = await b.un<{ type: string; donnees: string }>("SELECT type, donnees FROM compte_photo WHERE utilisateur = ?", utilisateur);
  if (!l || !estType(l.type)) return undefined;
  return { type: l.type, octets: new Uint8Array(Buffer.from(l.donnees, "base64")) };
}
