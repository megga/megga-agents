import { envoyerAuClone, messageDe, refus } from "@/app/api/clone/messages/envoi";
import { origineAdmise } from "@/lib/admin/garde";
import { idAgent } from "@/lib/clone-agents";
import { titulaireDe } from "@/lib/clone-session";

// Un message du titulaire à l'un de ses agents (lot F du multi-agents ; POST /agents/:id/messages de la porte), avec ses
// pièces jointes (lot H) : comme un message au clone (api/clone/messages, envoi.ts), au nom du titulaire seul ; l'agent du
// premier rang est le clone. Un agent inconnu de la porte : 404. La console n'en garde rien.

export async function POST(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/messages">): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403);
  const id = idAgent((await params).id);
  if (!id) return refus(404);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  const m = await messageDe(requete);
  if (m instanceof Response) return m;
  return envoyerAuClone(t.lien.titulaire, `/agents/${id}/messages`, m, { agent: true });
}
