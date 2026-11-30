// Les sauvegardes chiffrées de la base de la console (phase 6, lot 5 ; plan docs/base-cloudflare, 5.4, 5.11, ADR-013).
//
// Une bibliothèque, sans câblage : la route interne que l'objet appelle, l'amorce qui lance une restauration et
// l'hébergement viennent au lot 3. Du JavaScript simple, node:crypto et node:sqlite, hors de Next.
//
//   sauvegarder({ base, genre, publique, effacements, tablesExigees })   l'export chiffré, envoyé à l'entrée des exports
//   restaurer({ cle, cleDonnees, destination, tablesAttendues })         l'export lu par l'entrée, rendu en base vérifiée

import { rmSync } from "node:fs";
import { ErreurSauvegarde } from "./chiffrement.mjs";
import { exporterBase, restaurerExport } from "./contenu.mjs";
import { GENRES, envoyer, telecharger } from "./envoi.mjs";

export { ALG, FORMAT, MORCEAU, Chiffrement, ErreurSauvegarde, chiffrer, dechiffrer, identifiant, lireCleDonnees, lireEntete, lirePublique } from "./chiffrement.mjs";
export { CONTENU, effacerRestes, exporterBase, reconstruire, restaurerExport, verifierBase } from "./contenu.mjs";
export { CLE_EXPORT, GENRES, PARTIE, SIMPLE_MAX, adresseExports, envoyer, telecharger } from "./envoi.mjs";

const duree = (debut) => Math.round((performance.now() - debut) / 10) / 100;

/**
 * Un export chiffré de la base, envoyé au seau des exports. Sans clé publique, aucun export (jamais en clair).
 * Rend { cle, octets, lignes, duree_s } : des chiffres, jamais un contenu (la forme que rend le noyau à l'objet).
 */
export async function sauvegarder({ base, genre, publique, effacements = {}, tablesExigees = [], ...options }) {
  const debut = performance.now();
  if (!GENRES.includes(genre)) throw new ErreurSauvegarde("genre d'export inconnu");
  const { fichier, lignes } = await exporterBase({ base, publique, effacements, tablesExigees });
  try {
    const envoye = await envoyer(fichier, genre, options);
    return { cle: envoye.cle, octets: envoye.octets, lignes, duree_s: duree(debut) };
  } finally {
    rmSync(fichier, { force: true });
  }
}

/**
 * La restauration depuis un export, au fil : lu par l'entrée des exports, déchiffré avec sa clé de données, écrit en
 * base SQLite à `destination` (absente avant). Ni l'export chiffré ni un contenu clair ne sont écrits à côté.
 * Rend { octets, lignes, tables, effacements, duree_s }. Ce n'est qu'une étape du service « restauration » (comme
 * noyau/amorce.py, service_restauration) : ensuite, le registre d'effacements rejoué sur la base, avant Litestream ; la
 * base recopiée dans la lignée neuve ; puis le compte rendu à la réserve, avec le TXID recopié (sans lui, l'objet note un
 * échec et ne bascule jamais).
 */
export async function restaurer({ cle, cleDonnees, destination, tablesAttendues = [], ...options }) {
  const debut = performance.now();
  const { flux } = await telecharger(cle, options);
  try {
    const r = await restaurerExport({ source: flux, cleDonnees, destination, tablesAttendues });
    return { ...r, duree_s: duree(debut) };
  } finally {
    await flux.cancel().catch(() => {});
  }
}
