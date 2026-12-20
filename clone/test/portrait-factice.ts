// Des vecteurs factices et déterministes pour les essais du Portrait (lot O5b) : la CI n'appelle jamais bge-m3. Le vecteur
// d'une clé est tiré d'un générateur amorcé par son empreinte FNV-1a ; deux clés différentes donnent des vecteurs presque
// orthogonaux (cosinus de l'ordre de 0,03 en 1 024 dimensions), et un métier fait de la moyenne de ses spécialistes
// attendus leur est proche. Cela essaie la mécanique (seuils, bonus, exclusions, repli), jamais la qualité du sens.

import { definition } from "../commun/specialistes";
import { normer } from "../commun/specialistes-vecteurs";

const DIMENSIONS = 1024;

function graine(cle: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < cle.length; i++) {
    h ^= cle.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Le vecteur factice d'une clé, normé. */
export function vecteurFactice(cle: string): Float32Array {
  let a = graine(cle);
  const v = new Float32Array(DIMENSIONS);
  for (let i = 0; i < DIMENSIONS; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    v[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }
  return normer(v);
}

/** Le catalogue en vecteurs factices, un par spécialiste. */
export function catalogueFactice(): Map<string, Float32Array> {
  return new Map(definition().specialistes.map((s) => [s.id, vecteurFactice(s.id)]));
}

/** Le vecteur d'un métier proche de ces spécialistes (leur moyenne, un peu de bruit) ; sans spécialiste, un vecteur au hasard. */
export function metierFactice(cle: string, proches: string[]): Float32Array {
  if (!proches.length) return vecteurFactice(`metier:${cle}`);
  const v = new Float32Array(DIMENSIONS);
  const bruit = vecteurFactice(`bruit:${cle}`);
  for (const id of proches) {
    const p = vecteurFactice(id);
    for (let i = 0; i < DIMENSIONS; i++) v[i] += p[i];
  }
  const n = normer(v);
  for (let i = 0; i < DIMENSIONS; i++) n[i] += 0.1 * bruit[i];
  return normer(n);
}
