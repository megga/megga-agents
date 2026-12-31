import { redirect } from "next/navigation";
import { connection } from "next/server";
import { arriveeDuClient } from "@/lib/accueil";
import { adresseDeLEquipe } from "@/lib/admin/entree";
import { accesDe, adresseAProuver } from "@/lib/admin/membres";
import { codeMailAttendu, PAGE_CODE_MAIL, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { cloneDe } from "@/lib/clone";
import { attenteDe } from "@/lib/fournisseurs";
import { entetes, versApp, versConsole } from "@/lib/hotes";

// La racine n'a pas d'écran : elle envoie chaque compte chez lui, et tous les autres à l'admin.
export default async function Racine() {
  await connection(); // à la requête seulement : l'accès à l'admin se compare à l'heure du moment
  const h = await entetes();
  // Sur l'adresse de l'équipe (console.megga.ai) : l'admin, sans lire ni la session ni la base.
  if (adresseDeLEquipe(h)) redirect("/admin");
  const s = await session();
  if (!s) redirect("/connexion");
  // Un membre entré par son mot de passe seul : le code reçu par e-mail d'abord (sur l'adresse de l'admin).
  if (codeMailAttendu(s)) redirect(versConsole(PAGE_CODE_MAIL, h));
  const b = await pret();
  // Un membre invité qui n'a pas encore prouvé son adresse : le même code d'abord, d'une session à l'autre.
  if (await adresseAProuver(b, s.user.id)) redirect(versConsole(PAGE_CODE_MAIL, h));
  // Le titulaire d'un clone : son clone, sur l'espace client.
  if (await cloneDe(b, s.user.id)) redirect(versApp("/clone", h));
  // Un compte né de Google, Microsoft ou Apple, pas encore fini : « Presque fini ».
  if (await attenteDe(b, s.user.id)) redirect(versApp("/clone/inscription", h));
  const acces = await accesDe(b, s.user);
  // Un client (externe) : l'espace de son entreprise, ou le choix s'il en a plusieurs, sur app.megga.ai, comme depuis /admin.
  const espace = acces ? arriveeDuClient(acces) : null;
  if (espace) redirect(versApp(espace, h));
  redirect(versConsole("/admin", h));
}

// Page propre à chaque compte : rendue à la demande, après la vérification de la session.
export const instant = false;
