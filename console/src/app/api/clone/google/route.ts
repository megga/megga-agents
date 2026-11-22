import { auClone, RefusPorte } from "@/lib/clone";
import { titulaireDe } from "@/lib/clone-session";
import { origines } from "@/lib/hotes";

// Le retour de l'écran de consentement de Google (lot C2.3) : l'adresse déclarée dans le client OAuth de MEGGA
// (docs/clone-agent/15). Le code et l'état vont à la porte, au nom du titulaire de la session : l'état n'y vaut que pour
// lui, une fois, 10 minutes. Puis retour à l'espace du clone, qui dit seulement si c'est branché.

/** L'adresse de l'espace client (app.megga.ai), jamais celle de l'admin (console.megga.ai). */
const espace = (requete: Request) => origines().app ?? new URL(requete.url).origin;

const vers = (requete: Request, resultat: "branche" | "refuse" | "erreur") => {
  const u = new URL("/clone", espace(requete));
  u.searchParams.set("compte", resultat);
  return Response.redirect(u.toString(), 303);
};

export async function GET(requete: Request): Promise<Response> {
  const t = await titulaireDe(requete);
  if (!t) return Response.redirect(new URL("/connexion", espace(requete)).toString(), 303);
  const q = new URL(requete.url).searchParams;
  const code = q.get("code") ?? "";
  const etat = q.get("state") ?? "";
  if (q.get("error") || !code || !etat) return vers(requete, "refuse");
  if (code.length > 2000 || etat.length > 200) return vers(requete, "erreur");
  try {
    await auClone(t.lien.titulaire, "/comptes/retour", { code, etat }, process.env, 30_000);
    return vers(requete, "branche");
  } catch (e) {
    console.error("retour de Google :", e instanceof RefusPorte ? e.statut : "panne");
    return vers(requete, e instanceof RefusPorte && e.statut === 400 ? "refuse" : "erreur");
  }
}
