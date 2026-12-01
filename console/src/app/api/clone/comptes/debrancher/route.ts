import { retirerAccord } from "@/lib/accords";
import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { auClone, RefusPorte } from "@/lib/clone";
import { FOURNISSEURS, type Fournisseur } from "@/lib/clone-accueil";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// Débrancher la boîte (Google au lot C2.4, Microsoft au lot C4.5 du clone) : chez Google, la porte retire l'autorisation par
// le relais, puis efface les jetons, et la réponse dit si Google l'a confirmé ; chez Microsoft, les jetons sont effacés. Le
// titulaire confirme le geste à l'écran avant cet appel. L'accord exprès donné à la connexion de la boîte est retiré avec elle
// (lib/accords.ts), et aussi quand la porte ne trouve plus de boîte à ce fournisseur (refus 400 : une seule boîte à la fois) ;
// un retrait mal noté ne défait pas la déconnexion.

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  // Sans fournisseur dit : Google (l'écran d'avant le lot C4.5).
  const c = (await requete.json().catch(() => null)) as { fournisseur?: unknown } | null;
  const f = c?.fournisseur ?? "google";
  if (!FOURNISSEURS.includes(f as Fournisseur)) return refus(400);
  const retirer = () =>
    pret()
      .then((b) => retirerAccord(b, t.utilisateur, "boite"))
      .catch(() => console.error("retrait de l'accord de la boîte non noté"));
  try {
    const r = await auClone<{ revoque?: boolean }>(t.lien.titulaire, `/comptes/${f}`, undefined, process.env, 20_000, "DELETE");
    await retirer();
    return Response.json({ revoque: r.revoque === true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (!(e instanceof RefusPorte && e.statut === 400)) return refus(503);
    await retirer();
    return refus(400);
  }
}
