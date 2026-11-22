import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { session } from "./auth";
import { pret } from "./base";
import { cloneDe, type Lien } from "./clone";

/**
 * Où en est le compte de la requête, pour les pages du clone : sans session, la connexion ; sans clone, l'inscription ; sans
 * double authentification, sa mise en place. Chaque page dit l'étape qu'elle sert et renvoie ailleurs sinon.
 */
export async function etapeClone(): Promise<
  { etape: "sans-session" } | { etape: "sans-clone"; utilisateur: string } | { etape: "sans-2fa" | "pret"; utilisateur: string; prenom: string; lien: Lien }
> {
  await connection();
  const s = await session();
  if (!s) return { etape: "sans-session" };
  const lien = await cloneDe(await pret(), s.user.id);
  if (!lien) return { etape: "sans-clone", utilisateur: s.user.id };
  const deuxFacteurs = (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled === true;
  return { etape: deuxFacteurs ? "pret" : "sans-2fa", utilisateur: s.user.id, prenom: s.user.name, lien };
}

/** L'espace du clone : un compte connecté, avec son clone et sa double authentification. */
export async function gardeClone() {
  const e = await etapeClone();
  if (e.etape === "sans-session") redirect("/connexion");
  if (e.etape === "sans-clone") redirect("/clone/inscription");
  if (e.etape === "sans-2fa") redirect("/clone/securite");
  return e;
}
