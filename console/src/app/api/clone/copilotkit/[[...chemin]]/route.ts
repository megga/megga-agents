import { HttpAgent } from "@ag-ui/client";
import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { origineAdmise } from "@/lib/admin/garde";
import { cloneBranche, sessionDuClone } from "@/lib/clone";
import { RelaisSansMemoire } from "@/lib/clone-agui";
import { titulaireDe } from "@/lib/clone-session";
import { TC } from "@/lib/textes-clone";

// CopilotKit pour l'accueil du clone (lot C2.3) : un seul agent, « accueil », branché par AG-UI à la porte du clone
// (POST /accueil/agui), avec la session de la porte du titulaire, qui reste ici, côté serveur. Le navigateur ne parle qu'à
// cette route ; la console ne garde rien de la conversation (clone-agui.ts : un coureur sans mémoire, donc sans fil à
// partager entre titulaires ; la session de la porte dit seule de qui il s'agit).

process.env.COPILOTKIT_TELEMETRY_DISABLED ??= "true";

const refus = (statut: number) => Response.json({ erreur: TC.erreurGenerale }, { status: statut, headers: { "cache-control": "no-store" } });

async function traiter(requete: Request) {
  if (!cloneBranche()) return refus(503);
  if (requete.method !== "GET" && !origineAdmise(requete)) return refus(403);
  const t = await titulaireDe(requete);
  if (!t) return refus(401);
  let jeton: string;
  try {
    jeton = await sessionDuClone(t.lien.titulaire);
  } catch {
    return refus(503);
  }
  const url = `${process.env.CLONE_URL!.replace(/\/+$/, "")}/accueil/agui`;
  const runtime = new CopilotRuntime({
    agents: async () => ({ accueil: new HttpAgent({ agentId: "accueil", url, headers: { authorization: `Bearer ${jeton}` } }) }),
    runner: new RelaisSansMemoire(),
  });
  return createCopilotRuntimeHandler({ runtime, basePath: "/api/clone/copilotkit" })(requete);
}

export { traiter as GET, traiter as POST, traiter as PUT, traiter as PATCH, traiter as DELETE };
