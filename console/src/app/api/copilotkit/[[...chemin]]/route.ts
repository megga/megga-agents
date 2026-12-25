import { T } from "@/lib/textes";
import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { after } from "next/server";
import { agentDuTour, compterSansBloquer } from "@/lib/admin/usage";
import { lister } from "@/lib/agents";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { estClone } from "@/lib/clone";
import { requeteBornee } from "@/lib/corps-borne";
import { avecPlaceEnFlux, type Tenir } from "@/lib/corps-en-vol";
import { enteteAgents, nonBranches, serveurAgents, urlAgui } from "@/lib/serveur-agents";
import { AgentSuivi, executeur } from "@/lib/tours";

// CopilotKit côté serveur : chaque requête ne voit que les agents du compte connecté,
// chacun branché par AG-UI au serveur d'agents. Le navigateur ne parle qu'à cette route.

process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

const utilisateurs = new WeakMap<Request, string>();
/** De quoi tenir la place d'une requête, pour l'agent de son tour. */
const places = new WeakMap<Request, Tenir>();

async function utilisateur(requete: Request): Promise<string | null> {
  const connu = utilisateurs.get(requete);
  if (connu) return connu;
  const s = await sessionDe(requete);
  // Un compte de clone n'a pas d'agents d'entreprise : refusé comme sans session.
  if (!s || (await estClone(await pret(), s.user.id))) return null;
  utilisateurs.set(requete, s.user.id);
  return s.user.id;
}

async function agentsDu(id: string, tenir?: Tenir) {
  const agents: Record<string, AgentSuivi> = {};
  for (const a of await lister(await pret(), id)) {
    agents[a.id] = new AgentSuivi({ agentId: a.id, url: urlAgui(a.id), headers: enteteAgents() }, tenir);
  }
  return agents;
}

const runtime = new CopilotRuntime({
  agents: async ({ request }) => {
    const id = await utilisateur(request);
    const agents = id ? await agentsDu(id, places.get(request)) : {};
    if (!Object.keys(agents).length) throw new Error("aucun agent pour ce compte");
    return agents as Record<string, AgentSuivi> & { [k: string]: AgentSuivi };
  },
  runner: executeur,
  identifyUser: async (request: Request) => {
    const id = await utilisateur(request);
    if (!id) throw new Error("non connecté");
    return { id, name: id };
  },
});

const gerer = createCopilotRuntimeHandler({ runtime, basePath: "/api/copilotkit" });

async function traiter(requete: Request) {
  if (!serveurAgents()) return nonBranches();
  const id = await utilisateur(requete);
  if (!id) return Response.json({ erreur: T.connectezVous }, { status: 401 });
  const agents = await lister(await pret(), id);
  if (!agents.length) return Response.json({ erreur: "Aucun agent." }, { status: 404 });
  // Un tour accepté (réponse réussie : seuls ses en-têtes sont attendus, le flux part tel quel) à un agent du compte se
  // compte une fois la réponse finie (after) : jamais attendu, jamais un texte. Un tour refusé ne compte rien.
  const tour = agentDuTour(requete.method, new URL(requete.url).pathname);
  // Un gros corps tient une place du compte jusqu'à la fin de la réponse et du tour de l'agent ; sans place, il n'est pas lu.
  const reponse = await avecPlaceEnFlux("tours", id, requete, async ({ max, silence, tenir }) => {
    const bornee = await requeteBornee(requete, max, silence);
    if (bornee === "trop") return Response.json({ erreur: T.erreurGenerale }, { status: 413 });
    utilisateurs.set(bornee, id); // le compte déjà vérifié : la session n'est pas relue pour la requête bornée
    if (tenir) places.set(bornee, tenir);
    const r = await gerer(bornee);
    if (r.ok && tour && agents.some((a) => a.id === tour)) after(() => compterSansBloquer(pret, tour));
    return r;
  });
  return reponse ?? Response.json({ erreur: T.erreurGenerale }, { status: 503 });
}

export { traiter as GET, traiter as POST, traiter as PUT, traiter as PATCH, traiter as DELETE };
