import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { idAgent } from "@/lib/clone-agents";
import { retablissementDe } from "@/lib/clone-groupes";
import { titulaireDe } from "@/lib/clone-session";
import { corpsBorne, refus } from "../../../agents/reponses";
import { refusAvant, refusDeLaPorte, rendreGroupes } from "../../reponses";

// Annuler la dissociation d'un groupe (POST /groupes/:id/retablir), avec ce qu'elle avait rendu. La porte garde ses règles : un
// membre supprimé depuis est ignoré, un membre rangé ailleurs y reste.

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/groupes/[id]/retablir">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const r = retablissementDe(corps);
    if ("champ" in r) return refusAvant(r);
    try {
      return rendreGroupes(await auClone<unknown>(t.lien.titulaire, `/groupes/${id}/retablir`, r, process.env, 15_000));
    } catch (e) {
      return refusDeLaPorte(e);
    }
  });
}
