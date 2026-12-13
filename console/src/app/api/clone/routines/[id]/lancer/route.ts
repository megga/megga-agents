import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { idProposition } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { refus, refusDeLaPorte } from "../../reponses";

// « Lancer maintenant » une routine (le Journal, « Prévu ») : une occurrence de plus, tout de suite, menée par le clone avec les
// gardes de l'horaire (la pause, les crédits, le plafond du jour) ; l'horaire ne bouge pas. Sans corps, sans preuve récente,
// comme la porte : tout ce que la routine ferait d'autre qu'une lecture attend l'accord du titulaire dans À valider.

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/routines/[id]/lancer">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idProposition((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    await auClone<unknown>(t.lien.titulaire, `/routines/${id}/lancer`, {});
    return Response.json({ lancee: true }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch (e) {
    // Déjà lancée (un autre onglet, une page rechargée) : c'est ce que le titulaire demandait, rien de plus ne part.
    if (e instanceof RefusPorte && e.statut === 409 && e.champ === "id") return Response.json({ lancee: true }, { status: 202, headers: { "cache-control": "no-store" } });
    console.error("routine lancée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
