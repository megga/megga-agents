import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { idAgent } from "@/lib/clone-agents";
import { modificationDe } from "@/lib/clone-groupes";
import { titulaireDe } from "@/lib/clone-session";
import { corpsBorne, refus } from "../../agents/reponses";
import { refusAvant, refusDeLaPorte, rendreDissocie, rendreGroupes } from "../reponses";

// Un groupe d'agents : le renommer ou le placer (PUT /groupes/:id), le dissocier (DELETE /groupes/:id). Aucun agent n'est
// supprimé ; la réponse porte de quoi annuler.

export async function PUT(requete: Request, { params }: RouteContext<"/api/clone/groupes/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const m = modificationDe(corps);
    if ("champ" in m) return refusAvant(m);
    try {
      return rendreGroupes(await auClone<unknown>(t.lien.titulaire, `/groupes/${id}`, m, process.env, 15_000, "PUT"));
    } catch (e) {
      return refusDeLaPorte(e);
    }
  });
}

export async function DELETE(requete: Request, { params }: RouteContext<"/api/clone/groupes/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    return rendreDissocie(await auClone<unknown>(t.lien.titulaire, `/groupes/${id}`, undefined, process.env, 15_000, "DELETE"));
  } catch (e) {
    return refusDeLaPorte(e);
  }
}
