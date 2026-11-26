import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";
import type { Base } from "./donnees/base";

/**
 * Où en est le compte de la requête, pour les pages du clone : sans session, la connexion ; sans clone, l'inscription. La double
 * authentification est proposée juste après l'inscription mais pas obligatoire (décision de Julien du 22.11.2026) :
 * `deuxFacteurs` dit seulement si elle est posée. Chaque page dit l'étape qu'elle sert et renvoie ailleurs sinon.
 */
export async function etapeClone(): Promise<
  { etape: "sans-session" } | { etape: "sans-clone"; utilisateur: string } | { etape: "pret"; utilisateur: string; prenom: string; lien: Lien; deuxFacteurs: boolean }
> {
  await connection();
  const s = await session();
  if (!s) return { etape: "sans-session" };
  const lien = await cloneDe(await pret(), s.user.id);
  if (!lien) return { etape: "sans-clone", utilisateur: s.user.id };
  const deuxFacteurs = (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled === true;
  return { etape: "pret", utilisateur: s.user.id, prenom: s.user.name, lien, deuxFacteurs };
}

/** Le courriel du compte, tel que Better Auth le garde : celui de la connexion (Sécurité, Changer de courriel). */
export async function courrielDe(b: Base, utilisateur: string): Promise<string> {
  return (await b.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', utilisateur))?.email ?? "";
}

/** L'espace du clone : un compte connecté, avec son clone. */
export async function gardeClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  return e;
}
