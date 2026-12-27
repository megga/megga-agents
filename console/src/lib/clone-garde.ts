import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe, prenomAPart, type Lien } from "./clone";
import { type Manque, manqueAuClone } from "./clone-facteur";
import type { Base } from "./donnees/base";

/**
 * Où en est le compte de la requête, pour les pages du clone : sans session, la connexion ; sans clone, l'inscription. La double
 * authentification est proposée juste après l'inscription mais pas obligatoire (décision de Julien du 22.11.2026) :
 * `deuxFacteurs` dit seulement si elle est posée. Un clone ouvert depuis le compte d'une entreprise l'exige, elle ou une clé
 * d'accès : « a-proteger », tant qu'il manque quelque chose (lib/clone-facteur.ts). Chaque page dit l'étape qu'elle sert et renvoie ailleurs sinon.
 */
export async function etapeClone(): Promise<
  | { etape: "sans-session" }
  | { etape: "sans-clone"; utilisateur: string }
  | { etape: "a-proteger"; utilisateur: string; manque: Manque }
  | { etape: "pret"; utilisateur: string; prenom: string; lien: Lien; deuxFacteurs: boolean }
> {
  await connection();
  const s = await session();
  if (!s) return { etape: "sans-session" };
  const b = await pret();
  const lien = await cloneDe(b, s.user.id);
  if (!lien) return { etape: "sans-clone", utilisateur: s.user.id };
  const manque = await manqueAuClone(b, s);
  if (manque) return { etape: "a-proteger", utilisateur: s.user.id, manque };
  const deuxFacteurs = (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled === true;
  return { etape: "pret", utilisateur: s.user.id, prenom: (await prenomAPart(b, s.user.id)) ?? s.user.name, lien, deuxFacteurs };
}

/** Le courriel du compte, tel que Better Auth le garde : celui de la connexion (Sécurité, Changer de courriel). */
export async function courrielDe(b: Base, utilisateur: string): Promise<string> {
  return (await b.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', utilisateur))?.email ?? "";
}

/** L'étape de sécurité : proposée après l'inscription, obligatoire pour un clone ouvert depuis le compte d'une entreprise. */
export const PAGE_SECURITE = "/clone/securite/premiere";

/** L'espace du clone : un compte connecté, avec son clone, et la protection que ce clone exige. */
export async function gardeClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  if (e.etape === "a-proteger") redirect(PAGE_SECURITE);
  return e;
}

/** La requête d'une adresse d'avant, gardée telle quelle pour l'adresse où elle mène (?compte=…, ?lie=…). */
export function requete(r: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(r)) if (typeof v === "string") q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}
