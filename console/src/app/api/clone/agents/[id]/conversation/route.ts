import { lireConversation } from "@/app/api/clone/conversation/lecture";
import { idAgent, PREMIER } from "@/lib/clone-agents";

// La conversation du titulaire avec l'un de ses agents (lot F du multi-agents ; GET /agents/:id/conversation de la porte) :
// la sienne seulement, relue comme celle du clone (conversation/lecture.ts). Celle du clone, le premier agent, se lit à son
// adresse (/api/clone/conversation) : le premier rang n'est pas servi ici, une seule adresse par conversation.

export async function GET(requete: Request, { params }: RouteContext<"/api/clone/agents/[id]/conversation">): Promise<Response> {
  const id = idAgent((await params).id);
  if (!id || id === PREMIER) return Response.json({ erreur: "introuvable" }, { status: 404, headers: { "cache-control": "no-store" } });
  return lireConversation(requete, `/agents/${id}/conversation`);
}
