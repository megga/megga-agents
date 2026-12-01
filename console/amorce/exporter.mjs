// L'export chiffré de la base de la console (console/sauvegarde, lot 5), servi par /interne/exporter (interne.mjs) :
// console.mjs le remet aux routes internes, et les essais le prennent tel quel (relecture de la PR 301, point 15). La
// sauvegarde n'est chargée qu'à la première demande.
import { TABLES_DE_GARDE } from "./tables.mjs";

/**
 * La demande de l'objet ({ genre, publique, effacements }) sur la base de la console (CONSOLE_BASE) ; `options` passe à
 * la sauvegarde (les essais y nomment leur base et leur entrée des exports). Rend { cle, octets, lignes, duree_s }.
 */
export async function exporterLaBase({ genre, publique, effacements }, { base = process.env.CONSOLE_BASE, ...options } = {}) {
  const { sauvegarder } = await import("../sauvegarde/index.mjs");
  return sauvegarder({ base, genre, publique, effacements, tablesExigees: TABLES_DE_GARDE, ...options });
}
