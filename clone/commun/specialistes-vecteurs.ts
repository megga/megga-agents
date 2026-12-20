// Les vecteurs des 283 spécialistes (Portrait de l'écran 7, lot O5b) : un vecteur bge-m3 par spécialiste, calculé une fois
// par MEGGA sur des textes publics du catalogue (son nom et sa phrase en français, sa description en anglais), jamais sur
// une donnée d'un titulaire. Le fichier se refait après chaque export du catalogue (outils/vecteurs-catalogue.mjs) ; un
// essai vérifie qu'il couvre exactement les spécialistes et la VERSION du catalogue (test/portrait-vecteurs.test.ts).
//
// Chaque vecteur est rangé en octets signés, à l'échelle de sa plus grande valeur, en base64. Décodé et normé une fois par
// isolat, à son premier usage. Tant que le fichier n'est pas calculé (statut « a_calculer »), il n'y a aucun vecteur : le
// Portrait n'a alors aucun candidat par le sens.

import brut from "./specialistes-vecteurs.json";

export interface FichierVecteurs {
  statut: "a_calculer" | "calcule";
  /** Le modèle d'embedding, tel que la passerelle l'appelle (passerelle/wrangler.jsonc, MAISON_MODELE_VECTEURS). */
  modele: string;
  /** La version du modèle relevée au calcul, quand le fournisseur la donne. */
  version_modele: string | null;
  /** La VERSION du catalogue (commun/specialistes.ts) sur laquelle le fichier a été calculé. */
  catalogue: number;
  /** La façon de composer le texte vectorisé (outils/vecteurs-catalogue.mjs, texteSpecialiste). */
  recette: number;
  dimensions: number;
  /** L'empreinte SHA-256 de tous les textes vectorisés, dans l'ordre des identifiants : un texte changé se voit. */
  textes: string | null;
  calcule_le: string | null;
  specialistes: Record<string, string>;
  /** Des phrases témoins et leur vecteur au calcul : outils/vecteurs-catalogue.mjs --verifier y détecte une dérive du modèle. */
  temoins: { texte: string; vecteur: string }[];
}

export const FICHIER = brut as unknown as FichierVecteurs;

/** Un vecteur normé (longueur 1) ; le vecteur nul reste nul. */
export function normer(v: ArrayLike<number>): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v as ArrayLike<number>, (x) => x / n);
}

/** Un vecteur rangé (octets signés en base64), décodé et normé. */
export function decoderVecteur(b64: string): Float32Array {
  const octets = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return normer(new Int8Array(octets.buffer));
}

/** Le cosinus de deux vecteurs normés. */
export function cosinus(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

let decodes: Map<string, Float32Array> | null | undefined;

/** Les vecteurs des spécialistes, par identifiant, décodés une fois par isolat ; null tant que le fichier n'est pas calculé. */
export function vecteursCatalogue(): Map<string, Float32Array> | null {
  if (decodes !== undefined) return decodes;
  decodes = FICHIER.statut === "calcule" ? new Map(Object.entries(FICHIER.specialistes).map(([id, v]) => [id, decoderVecteur(v)])) : null;
  return decodes;
}
