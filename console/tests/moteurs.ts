// Le moteur des essais : SQLite en mémoire. Postgres, le moteur de Neon, est retiré avec Neon le 14.12.2026 : la console
// n'a plus qu'un moteur. Les bases ouvertes pendant un essai se ferment après lui (tests/apres.ts).
import type { Base } from "@/lib/donnees/base";
import { baseSqlite } from "@/lib/donnees/sqlite";

export type Moteur = "sqlite";

/** Les moteurs sur lesquels jouer un essai : SQLite seul. */
export function moteursEssai(): Moteur[] {
  return ["sqlite"];
}

/** Le moteur des essais qui n'en jouent qu'un : SQLite ; un autre nommé (CONSOLE_ESSAI_MOTEUR) est refusé. */
export function moteurParDefaut(): Moteur {
  const m = process.env.CONSOLE_ESSAI_MOTEUR ?? "sqlite";
  if (m !== "sqlite") throw new Error(`CONSOLE_ESSAI_MOTEUR inconnu : ${m} (Postgres est retiré avec Neon)`);
  return m;
}

const ouvertes = new Set<{ fermer(): Promise<void> }>();

/** Ferme ce que les essais ont ouvert et pas encore fermé. */
export async function fermerBasesOuvertes(): Promise<void> {
  const liste = [...ouvertes];
  ouvertes.clear();
  await Promise.all(liste.map((b) => b.fermer().catch((e: unknown) => console.error("fermeture d'une base d'essai :", e))));
}

/** Une base vide : SQLite en mémoire. */
export async function baseVide(moteur: Moteur): Promise<Base> {
  void moteur;
  const b = baseSqlite(":memory:");
  ouvertes.add(b);
  return b;
}
