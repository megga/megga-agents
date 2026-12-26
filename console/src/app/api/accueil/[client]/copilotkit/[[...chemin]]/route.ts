import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { Refus } from "@/lib/agents";
import { accesAccueil, entetesClient, urlAccueil } from "@/lib/accueil";
import { atelierBranche } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { requeteBornee, tourBorne } from "@/lib/corps-borne";
import { avecPlaceEnFlux, type Tenir } from "@/lib/corps-en-vol";
import { T } from "@/lib/textes";
import { AgentSuivi, executeur } from "@/lib/tours";

// CopilotKit pour l'accueil d'un client (lot E2) : un seul agent, « accueil », branché par AG-UI à l'agent d'accueil de
// l'atelier, au nom du client (accesAccueil d'abord, puis l'en-tête X-Megga-Client). Le navigateur ne parle qu'à cette route.

process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

type P = { client: string; chemin?: string[] };

/**
 * Les trois adresses ouvertes, celles que l'écran appelle ; null pour toute autre. Le chemin se compare en entier : la
 * bibliothèque, elle, reconnaît ses adresses par la fin.
 */
function adresse(requete: Request, base: string): "info" | "run" | "stop" | null {
  const { pathname } = new URL(requete.url);
  if (!pathname.startsWith(`${base}/`)) return null;
  const appel = `${requete.method} ${pathname.slice(base.length)}`;
  if (appel === "GET /info") return "info";
  if (appel === "POST /agent/accueil/run") return "run";
  return /^POST \/agent\/accueil\/stop\/[^/]+$/.test(appel) ? "stop" : null;
}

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
  const base = `/api/accueil/${encodeURIComponent(client)}/copilotkit`;
  const ouverte = adresse(requete, base);
  if (!ouverte) return Response.json({ erreur: TA.introuvable }, { status: 404 });
  const repondre = async (bornee: Request | "trop", tenir?: Tenir) => {
    if (bornee === "trop") return Response.json({ erreur: TA.corpsObjet }, { status: 413 });
    const runtime = new CopilotRuntime({
      agents: async () => ({ accueil: new AgentSuivi({ agentId: "accueil", url: urlAccueil(client), headers: entetesClient(client) }, tenir) }),
      identifyUser: async () => ({ id: utilisateur, name: utilisateur }),
      runner: executeur,
    });
    return createCopilotRuntimeHandler({ runtime, basePath: base })(bornee);
  };
  // Seul un tour tient une place : l'écran s'ouvre et un tour s'arrête même quand elles sont toutes prises.
  if (ouverte !== "run") return repondre(await requeteBornee(requete));
  // Sa place est celle du compte, jusqu'à la fin de la réponse et du travail de l'agent ; sans place, son corps n'est pas lu.
  const reponse = await avecPlaceEnFlux("tours", utilisateur, requete, async ({ max, delais, tenir }) => repondre(await tourBorne(requete, max, delais), tenir));
  return reponse ?? Response.json({ erreur: T.serviceIndisponible }, { status: 503 });
}

export { traiter as GET, traiter as POST, traiter as PUT, traiter as PATCH, traiter as DELETE };
