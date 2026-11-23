import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { SERVICES, type Service } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { RETOUR_TEMOIN } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// Le lien de consentement de Google pour brancher un compte (lot C2.3, la porte et le relais du lot C2.2) : le titulaire
// branche lui-même, sans MEGGA. Seule une adresse de l'écran de consentement de Google repart vers le navigateur.

const origineDe = (u: string): string | null => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};

const refus = (statut: number, erreur: string = TC.erreurGenerale) => Response.json({ erreur }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = (await requete.json().catch(() => null)) as { service?: unknown; depuis?: unknown; ecriture?: unknown } | null;
  if (!SERVICES.includes(c?.service as Service)) return refus(400, TC.erreurChamps);
  try {
    // ecriture (lot C4.2) : l'autorisation d'agir, en plus de la lecture, demandée par le titulaire lui-même.
    const { url } = await auClone<{ url?: string }>(t.lien.titulaire, "/comptes/lien", { service: c!.service, ...(c!.ecriture === true ? { ecriture: true } : {}) });
    // L'écran de consentement de Google, et rien d'autre : la même origine exacte (dans le parcours de bout en bout, le faux
    // Google, GOOGLE_COMPTES_URL). Une comparaison de début de texte laisserait passer « accounts.google.com.ailleurs.fr ».
    if (typeof url !== "string" || origineDe(url) !== origineDe(process.env.GOOGLE_COMPTES_URL || "https://accounts.google.com")) return refus(503);
    // Parti de l'écran Mes comptes : le retour de Google y ramène (un témoin de 10 minutes, lu par la route du retour seule).
    const temoin = c!.depuis === "comptes" ? `${RETOUR_TEMOIN}=comptes; Path=/api/clone/google; Max-Age=600; HttpOnly; Secure; SameSite=Lax` : `${RETOUR_TEMOIN}=; Path=/api/clone/google; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
    return Response.json({ url }, { headers: { "cache-control": "no-store", "set-cookie": temoin } });
  } catch (e) {
    const statut = e instanceof RefusPorte ? e.statut : 503;
    return statut === 400 ? refus(400, TC.erreurBranchement) : refus(503);
  }
}
