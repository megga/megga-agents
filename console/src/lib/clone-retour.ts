import { auClone, RefusPorte } from "@/lib/clone";
import { RETOUR_TEMOIN, type Fournisseur } from "@/lib/clone-accueil";
import { carteDuRetour, temoinOutils } from "@/lib/clone-outils";
import { titulaireDe } from "@/lib/clone-session";
import { origines } from "@/lib/hotes";

// Le retour de l'écran de consentement d'un fournisseur (Google au lot C2.3, Microsoft au lot C4.5 du clone) : l'adresse
// déclarée chez lui (docs/clone-agent/15). Le code et l'état vont à la porte, au nom du titulaire de la session : l'état n'y
// vaut que pour lui, une fois, 10 minutes. Puis retour à l'espace du clone, qui dit seulement si c'est branché.

/** L'adresse de l'espace client (app.megga.ai), jamais celle de l'admin (console.megga.ai). */
const espace = (requete: Request) => origines().app ?? new URL(requete.url).origin;

/** Le chemin du retour de ce fournisseur : le témoin n'est lu que là. */
export const cheminRetour = (f: Fournisseur) => `/api/clone/${f}`;

/** Le témoin de retour, posé pour 10 minutes ou effacé, sur le chemin du retour de ce fournisseur. */
export const temoinRetour = (f: Fournisseur, depuisComptes: boolean) =>
  `${RETOUR_TEMOIN}=${depuisComptes ? "comptes" : ""}; Path=${cheminRetour(f)}; Max-Age=${depuisComptes ? 600 : 0}; HttpOnly; Secure; SameSite=Lax`;

export async function retourCompte(requete: Request, f: Fournisseur): Promise<Response> {
  const effacer = temoinRetour(f, false);
  /** Retour à l'espace, ou à Mes comptes si l'on en est parti (le témoin posé par le lien), qui s'efface. */
  const vers = (resultat: "branche" | "refuse" | "erreur") => {
    const depuisComptes = (requete.headers.get("cookie") ?? "").split(/;\s*/).includes(`${RETOUR_TEMOIN}=comptes`);
    const u = new URL(depuisComptes ? "/clone/comptes" : "/clone", espace(requete));
    u.searchParams.set("compte", resultat);
    return new Response(null, { status: 303, headers: { location: u.toString(), "set-cookie": effacer } });
  };
  const t = await titulaireDe(requete);
  // Sans session : la connexion, et le témoin de retour s'efface aussi.
  if (!t) return new Response(null, { status: 303, headers: { location: new URL("/connexion", espace(requete)).toString(), "set-cookie": effacer } });
  const q = new URL(requete.url).searchParams;
  const code = q.get("code") ?? "";
  const etat = q.get("state") ?? "";
  if (q.get("error") || !code || !etat) return vers("refuse");
  if (code.length > 4000 || etat.length > 200) return vers("erreur");
  try {
    await auClone(t.lien.titulaire, "/comptes/retour", { code, etat }, process.env, 30_000);
    return vers("branche");
  } catch (e) {
    console.error(`retour de ${f} :`, e instanceof RefusPorte ? e.statut : "panne");
    return vers(e instanceof RefusPorte && e.statut === 400 ? "refuse" : "erreur");
  }
}

/** L'état d'un essai de connexion par Composio, tel que le clone le tire (32 à 128 caractères), et un compte de Composio. */
const ETAT_COMPOSIO = /^[A-Za-z0-9_-]{32,128}$/;
const COMPTE_COMPOSIO = /^ca_[A-Za-z0-9_-]{1,100}$/;

/**
 * Le retour de l'écran de connexion d'un éditeur du catalogue (lot C4.6b du clone) : le code et l'état vont à la porte, au
 * nom du titulaire de la session ; puis retour à Mes comptes, qui dit seulement si c'est branché, ou à la conversation si
 * la connexion est partie de sa carte (le témoin posé par le geste, qui s'efface).
 *
 * Composio (lot C4.6c) revient à la même adresse, autrement : l'état du clone dans « composio » (posé par le relais dans
 * l'adresse de retour, que Composio garde), puis ce que Composio ajoute, « status » (success ou failed) et
 * « connected_account_id ». Ni code ni « state » : tout va à la porte, qui ne croit pas l'adresse et relit le compte chez
 * Composio. Un échec y va aussi : l'essai y est clos, et le compte ouvert par ce lien retiré chez Composio.
 */
export async function retourOutils(requete: Request): Promise<Response> {
  const effacer = temoinOutils(null);
  const vers = (resultat: "branche" | "refuse" | "erreur") => {
    // Parti de la carte d'une application : le retour s'affiche sur elle, dans la conversation.
    const carte = carteDuRetour(requete.headers.get("cookie"));
    const u = new URL(carte ? "/clone" : "/clone/comptes", espace(requete));
    u.searchParams.set("outils", resultat);
    if (carte) u.searchParams.set("service", carte);
    return new Response(null, { status: 303, headers: { location: u.toString(), "set-cookie": effacer } });
  };
  const t = await titulaireDe(requete);
  if (!t) return new Response(null, { status: 303, headers: { location: new URL("/connexion", espace(requete)).toString(), "set-cookie": effacer } });
  const q = new URL(requete.url).searchParams;
  if (q.has("composio")) {
    const etat = q.get("composio") ?? "";
    // Un état qui n'en est pas un : aucun essai à clore à la porte.
    if (!ETAT_COMPOSIO.test(etat)) return vers("refuse");
    const compte = q.get("connected_account_id") ?? "";
    try {
      // Seul « success » est une réussite ; tout autre retour (failed, rien) clôt l'essai comme un échec.
      await auClone(
        t.lien.titulaire,
        "/applications/retour",
        { etat, compte: COMPTE_COMPOSIO.test(compte) ? compte : "", statut: q.get("status") === "success" ? "success" : "failed" },
        process.env,
        30_000,
      );
      return vers("branche");
    } catch (e) {
      console.error("retour de Composio :", e instanceof RefusPorte ? e.statut : "panne");
      return vers(e instanceof RefusPorte && e.statut === 400 ? "refuse" : "erreur");
    }
  }
  const code = q.get("code") ?? "";
  const etat = q.get("state") ?? "";
  if (q.get("error") || !code || !etat) return vers("refuse");
  if (code.length > 4000 || etat.length > 200) return vers("erreur");
  try {
    await auClone(t.lien.titulaire, "/outils/retour", { code, etat }, process.env, 30_000);
    return vers("branche");
  } catch (e) {
    console.error("retour d'un serveur d'outils :", e instanceof RefusPorte ? e.statut : "panne");
    return vers(e instanceof RefusPorte && e.statut === 400 ? "refuse" : "erreur");
  }
}
