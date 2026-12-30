import { origineAdmise } from "@/lib/admin/garde";
import { auClone } from "@/lib/clone";
import { idAgent, modificationDe, PREMIER } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";
import { corpsBorne, refus, refusAvant, refusDeLaPorte, rendreAgent } from "../reponses";

// Un agent du titulaire, depuis sa fiche : son prénom, son image, sa couleur ou sa voix, réglés au clic (PUT /agents/:id) ; le
// supprimer, après la confirmation de l'écran (DELETE /agents/:id). Du clone (le premier agent), seules la couleur et la voix
// se changent, et il ne se supprime pas : la porte le refuse aussi.

export async function PUT(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  return corpsBorne(requete, t.lien.titulaire, async (corps) => {
    const m = modificationDe(corps);
    if ("champ" in m) return refusAvant(m);
    if (id === PREMIER && (m.prenom !== undefined || m.image !== undefined)) return refus(409);
    try {
      return rendreAgent(await auClone<unknown>(t.lien.titulaire, `/agents/${id}`, m, process.env, 15_000, "PUT"));
    } catch (e) {
      return refusDeLaPorte(e);
    }
  });
}

export async function DELETE(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  if (id === PREMIER) return refus(409);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  try {
    await auClone<unknown>(t.lien.titulaire, `/agents/${id}`, undefined, process.env, 15_000, "DELETE");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return refusDeLaPorte(e);
  }
}
