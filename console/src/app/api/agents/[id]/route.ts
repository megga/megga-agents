import { T } from "@/lib/textes";
import { epingler, Refus } from "@/lib/agents";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { estClone } from "@/lib/clone";
import { nonBranches, serveurAgents } from "@/lib/serveur-agents";

export async function PATCH(requete: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!serveurAgents()) return nonBranches();
  const s = await sessionDe(requete);
  if (!s || (await estClone(await pret(), s.user.id))) return Response.json({ erreur: T.connectezVous }, { status: 401 });
  const { id } = await params;
  const corps = (await requete.json().catch(() => ({}))) as { epingle?: unknown };
  try {
    return Response.json({ agent: await epingler(await pret(), s.user.id, id, corps.epingle === true) });
  } catch (e) {
    if (e instanceof Refus) return Response.json({ erreur: e.message }, { status: e.statut });
    throw e;
  }
}
