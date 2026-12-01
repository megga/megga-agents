import "server-only";
import { randomUUID } from "node:crypto";
import type { Base } from "./donnees/base";
import { TC } from "./textes-clone";

// Pourquoi un titulaire supprime son compte (décision de Julien du 27.11.2026) : une raison choisie dans la liste, « Autre » en
// dernier, et des précisions facultatives, pour améliorer MEGGA. Gardées à part, sans lien avec le compte supprimé : ni
// identifiant, ni courriel, et la date au jour près. Rien n'est écrit si la suppression échoue.

export const PRECISIONS_MAX = 2000;

export type RaisonDepart = keyof typeof TC.raisonsDepart;

export const estRaisonDepart = (v: unknown): v is RaisonDepart => typeof v === "string" && Object.hasOwn(TC.raisonsDepart, v);

export async function creerTableDepart(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_depart (
    id TEXT PRIMARY KEY,
    raison TEXT NOT NULL,
    precisions TEXT,
    le TEXT NOT NULL
  )`);
}

/** Les précisions telles qu'on les garde : sans espaces en trop, bornées ; vides, rien. */
export function precisionsPropres(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim().slice(0, PRECISIONS_MAX);
  return t || null;
}

export async function noterDepart(b: Base, raison: RaisonDepart, precisions: string | null, maintenant = new Date()): Promise<void> {
  await b.ecrire("INSERT INTO clone_depart (id, raison, precisions, le) VALUES (?, ?, ?, ?)", randomUUID(), raison, precisions, maintenant.toISOString().slice(0, 10));
}
