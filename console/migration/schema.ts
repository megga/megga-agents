// Le schéma lu sur chaque moteur, comparé à la liste explicite (liste.ts) : une table ou une colonne présente d'un côté et
// absente de l'autre, un type, une clé primaire, l'identité ou l'ordre des clés étrangères qui diffèrent font refuser
// l'étape, en les nommant (phase 6, lot 6). Les index, les défauts et les NOT NULL ne sont pas des données : non comparés.

import { TABLES, TABLES_DE_GARDE, TYPES_POSTGRES, TYPES_SQLITE } from "./liste";
import { Refus } from "./refus";

/** Ce que les catalogues d'un moteur disent de la base. */
export type SchemaLu = {
  /** Les tables (schéma public sous Postgres) : leurs colonnes (type déclaré, identité) et leur clé primaire, dans l'ordre. */
  tables: Map<string, { colonnes: Map<string, { type: string; identite: boolean }>; cle: string[] }>;
  /** Les clés étrangères : [table qui référence, table référencée]. */
  etrangeres: [string, string][];
  /** Les tables hors du schéma public (schéma.table), hors des catalogues et des extensions : toujours de trop. */
  ailleurs: string[];
};

/** Les différences entre un schéma lu et la liste ; vide si le schéma est exactement celui de la liste. */
export function ecartsDeSchema(lu: SchemaLu, moteur: "postgres" | "sqlite"): string[] {
  const ecarts: string[] = [];
  const types = moteur === "postgres" ? TYPES_POSTGRES : TYPES_SQLITE;
  const rang = new Map(TABLES.map((t, i) => [t.nom, i]));
  for (const nom of lu.ailleurs) ecarts.push(`table en trop : ${nom}`);
  for (const nom of lu.tables.keys()) if (!rang.has(nom)) ecarts.push(`table en trop : ${nom}`);
  for (const t of TABLES) {
    const l = lu.tables.get(t.nom);
    if (!l) {
      ecarts.push(`table absente : ${t.nom}`);
      continue;
    }
    for (const c of l.colonnes.keys()) if (!t.colonnes.some(([n]) => n === c)) ecarts.push(`colonne en trop : ${t.nom}.${c}`);
    for (const [c, g] of t.colonnes) {
      const x = l.colonnes.get(c);
      if (!x) ecarts.push(`colonne absente : ${t.nom}.${c}`);
      else if (x.type.toLowerCase() !== types[g].toLowerCase()) ecarts.push(`type de ${t.nom}.${c} : ${x.type || "aucun"} au lieu de ${types[g]}`);
      else if (x.identite !== (g === "identite")) ecarts.push(`identité de ${t.nom}.${c} : ${x.identite ? "en trop" : "absente"}`);
    }
    if (l.cle.join(",") !== t.cle.join(",")) ecarts.push(`clé primaire de ${t.nom} : (${l.cle.join(", ")}) au lieu de (${t.cle.join(", ")})`);
  }
  // Une table vient après celles qu'elle référence : la copie et le retour remplissent dans l'ordre de la liste, et vident
  // dans l'ordre inverse, sans désactiver aucune clé étrangère.
  for (const [de, vers] of lu.etrangeres) {
    const a = rang.get(de);
    const b = rang.get(vers);
    if (a !== undefined && b !== undefined && !(b < a)) ecarts.push(`clé étrangère de ${de} vers ${vers} : ${vers} doit venir avant ${de}`);
  }
  return ecarts;
}

/** Refuse un schéma qui n'est pas exactement celui de la liste, en nommant les différences (les cinq premières). */
export function exigerListe(lu: SchemaLu, moteur: "postgres" | "sqlite", ou: string): void {
  const ecarts = ecartsDeSchema(lu, moteur);
  if (!ecarts.length) return;
  const suite = ecarts.length > 5 ? ` (et ${ecarts.length - 5} autre(s))` : "";
  throw new Refus(`le schéma de ${ou} diffère de la liste : ${ecarts.slice(0, 5).join(" ; ")}${suite}`);
}

/**
 * La garde propre de la console : la base porte les tables de Better Auth et admin_semis, qu'aucune base de client ni de
 * l'atelier n'a. Une faute de frappe dans l'adresse ne fait jamais copier, vider ni remplir la base d'un autre.
 */
export function exigerConsole(lu: SchemaLu): void {
  const manquent = TABLES_DE_GARDE.filter((n) => !lu.tables.has(n));
  if (manquent.length) throw new Refus(`la base n'est pas celle de la console : il lui manque ${manquent.join(", ")} ; rien n'est fait`);
}
