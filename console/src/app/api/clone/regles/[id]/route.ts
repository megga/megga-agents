import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { decisionDe } from "@/lib/clone-regles";
import { idProposition } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { oui, refus, refusDeLaPorte } from "../reponses";

// La réponse du titulaire sur les mots d'une règle : les confirmer, en donner d'autres, ou ne rien bloquer. Au clic, comme les
// autres choix du Portrait.

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/regles/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idProposition((await params).id);
  if (!id) return refus(404, TC.regles.introuvable);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = decisionDe(await jsonBorne(requete));
  if (!c) return refus(400, TC.erreurChamps);
  try {
    await auClone<unknown>(t.lien.titulaire, `/regles/${id}`, c);
    return oui();
  } catch (e) {
    console.error("règle confirmée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
