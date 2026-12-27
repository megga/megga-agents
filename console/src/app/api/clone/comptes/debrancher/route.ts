import { retirerAccord } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { FOURNISSEURS, type Fournisseur } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { lireJson } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";

// Débrancher la boîte (Google au lot C2.4, Microsoft au lot C4.5 du clone) : chez Google, la porte retire l'autorisation par
// le relais, puis efface les jetons, et la réponse dit si Google l'a confirmé ; chez Microsoft, les jetons sont effacés. Le
// titulaire confirme le geste à l'écran avant cet appel. L'accord exprès donné à la connexion de la boîte est retiré avec elle
// (lib/accords.ts), seulement quand la porte a déconnecté la boîte : son refus 400 peut venir d'une boîte connectée chez
// l'autre fournisseur, dont l'accord tient toujours. Un retrait mal noté ne défait pas la déconnexion.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const lu = await lireJson(requete);
  if (lu === "trop") return refus(400);
  // Sans fournisseur dit : Google (l'écran d'avant le lot C4.5).
  const c = (lu?.corps ?? null) as { fournisseur?: unknown } | null;
  const f = c?.fournisseur ?? "google";
  if (!FOURNISSEURS.includes(f as Fournisseur)) return refus(400);
  try {
    const r = await auClone<{ revoque?: boolean }>(t.lien.titulaire, `/comptes/${f}`, undefined, process.env, 20_000, "DELETE");
    await pret()
      .then((b) => retirerAccord(b, t.utilisateur, "boite"))
      .catch(() => console.error("retrait de l'accord de la boîte non noté"));
    return Response.json({ revoque: r.revoque === true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refus(e instanceof RefusPorte && e.statut === 400 ? 400 : 503);
  }
}
