import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { Refus } from "@/lib/agents";
import { accesAccueil, entetesClient, urlAccueil } from "@/lib/accueil";
import { atelierBranche } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { requeteBornee } from "@/lib/corps-borne";
import { avecPlaceEnFlux } from "@/lib/corps-en-vol";
import { T } from "@/lib/textes";
import { AgentSuivi, executeur } from "@/lib/tours";

// CopilotKit pour l'accueil d'un client (lot E2) : un seul agent, « accueil », branché par AG-UI à l'agent d'accueil de
// l'atelier, au nom du client (accesAccueil d'abord, puis l'en-tête X-Megga-Client). Le navigateur ne parle qu'à cette route.

process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

type P = { client: string; chemin?: string[] };

async function traiter(requete: Request, ctx: { params: Promise<P> }) {
  const { client } = await ctx.params;
  if (!atelierBranche()) return Response.json({ erreur: TA.moteurNonBranche }, { status: 503 });
  let utilisateur: string;
  try {
    utilisateur = (await accesAccueil(requete, client)).utilisateur;
  } catch (e) {
    if (e instanceof Refus) return Response.json({ erreur: e.message }, { status: e.statut });
    throw e;
  }
  // Un gros corps tient une place du compte jusqu'à la fin de la réponse et du tour de l'agent ; sans place, il n'est pas lu.
  const reponse = await avecPlaceEnFlux("tours", utilisateur, requete, async ({ max, silence, tenir }) => {
    const bornee = await requeteBornee(requete, max, silence);
    if (bornee === "trop") return Response.json({ erreur: TA.corpsObjet }, { status: 413 });
    const runtime = new CopilotRuntime({
      agents: async () => ({ accueil: new AgentSuivi({ agentId: "accueil", url: urlAccueil(client), headers: entetesClient(client) }, tenir) }),
      identifyUser: async () => ({ id: utilisateur, name: utilisateur }),
      runner: executeur,
    });
    const gerer = createCopilotRuntimeHandler({ runtime, basePath: `/api/accueil/${encodeURIComponent(client)}/copilotkit` });
    return gerer(bornee);
  });
  return reponse ?? Response.json({ erreur: T.serviceIndisponible }, { status: 503 });
}

export { traiter as GET, traiter as POST, traiter as PUT, traiter as PATCH, traiter as DELETE };
