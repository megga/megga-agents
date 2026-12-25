import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { etatDe, idAgent, PREMIER } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";
import { corpsBorne, refus, refusAvant, refusDeLaPorte, rendreAgent } from "../../reponses";

// L'état d'un agent (lot M1 de la barre) : en pause, archivé (PUT /agents/:id/etat). La pause du clone (le premier agent)
// passe aussi par ici, sans preuve d'identité ni confirmation (choix de Julien du 29.11.2026) ; depuis le 25.12.2026, l'écran
// des Réglages demande une confirmation avant de la poser, à relire par Julien. Il ne s'archive pas : la porte le refuse aussi.

export async function PUT(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/etat">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const e = etatDe(corps);
    if ("champ" in e) return refusAvant(e);
    if (id === PREMIER && e.archive !== undefined) return refus(409);
    try {
      return rendreAgent(await auClone<unknown>(t.lien.titulaire, `/agents/${id}/etat`, e, process.env, 15_000, "PUT"));
    } catch (x) {
      // La coupure par MEGGA : le titulaire ne la lève pas, et le lit.
      if (id === PREMIER && x instanceof RefusPorte && x.statut === 409 && x.message.startsWith("clone coupé par MEGGA")) return refus(409, TC.cloneCoupe, "pause");
      return refusDeLaPorte(x);
    }
  });
}
