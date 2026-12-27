import { origineAdmise } from "@/lib/admin/garde";
import { auClone, RefusPorte } from "@/lib/clone";
import { ecritureRoutineDe, idProposition } from "@/lib/clone-routines";
import { titulaireDe } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import { TC } from "@/lib/textes-clone";
import { refus, refusDeLaPorte, rendreRoutine } from "../reponses";

// Une routine du titulaire (le Journal, « Prévu ») : la modifier (l'agent, la consigne, la fréquence, la mettre en pause ou la
// reprendre), au clic, ou la supprimer, après la confirmation de l'écran. Sans preuve récente, comme la porte.

export async function PUT(requete: Request, { params }: RouteContext<"/api/clone/routines/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idProposition((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const c = ecritureRoutineDe(await jsonBorne(requete), false);
  if (!c) return refus(400, TC.erreurChamps);
  try {
    return rendreRoutine(await auClone<unknown>(t.lien.titulaire, `/routines/${id}`, c, undefined, undefined, "PUT"));
  } catch (e) {
    console.error("routine modifiée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}

export async function DELETE(requete: Request, { params }: RouteContext<"/api/clone/routines/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idProposition((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    await auClone(t.lien.titulaire, `/routines/${id}`, undefined, undefined, undefined, "DELETE");
    return Response.json({ supprime: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("routine supprimée :", e instanceof RefusPorte ? e.statut : "panne");
    return refusDeLaPorte(e);
  }
}
