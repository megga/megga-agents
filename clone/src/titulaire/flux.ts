// Le flux de la conversation en AG-UI (lot C du multi-agents), sur le modèle de celui de l'accueil (instance.ts,
// accueilFlux) : la console voit qui travaille pendant une demande, le clone ou l'agent à qui il a confié.
//
// Ce qui part : une étape « agent:<id> » à chaque changement d'agent, puis chaque outil par son nom (un outil tiers : son
// service et son genre, trace.ts) et sa décision (agir, proposer, lu, refuser, observer). Seules les étapes de la demande
// ouverte y passent (instance.ts, faireMessage). Jamais ses arguments, ni ce qu'il rend, ni la réponse d'un agent au clone : seulement
// des identifiants de MEGGA, à la console du titulaire, et rien ne revient dans un modèle. La réponse du clone arrive d'un
// bloc à la fin (la passerelle ne rend pas de jetons au fil de l'eau), avec ses cartes, puis le résultat sans sa réponse.
// Au départ, l'identifiant de la tâche de départ (lot G, un événement « tache ») : la console arrête la bonne demande.

import type { Carte } from "./outils";
import type { EtapeSignalee } from "./trace";

type Fin = { reponse: string; cartes?: Carte[] };

/** Un code stable pour une erreur, jamais son détail : la console choisit son texte. */
const codeDe = (x: unknown) => ((x instanceof Error ? x.message : "").startsWith("trop de messages") ? "trop_vite" : "erreur");

/**
 * Le flux d'une demande : `lancer` reçoit qui signaler à chaque étape et rend le résultat de la tâche. Les événements
 * s'écrivent dans l'ordre, sans attendre le lecteur : une console partie n'arrête pas la tâche.
 */
export function fluxDemande<T extends Fin>(
  ids: { threadId: string; runId: string },
  lancer: (signaler: (e: EtapeSignalee) => void, annoncer: (tache: string) => void) => Promise<T>,
): ReadableStream<Uint8Array> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const w = writable.getWriter();
  const code = new TextEncoder();
  const ev = (e: Record<string, unknown>) => void w.write(code.encode(`data: ${JSON.stringify({ ...e, timestamp: Date.now() })}\n\n`)).catch(() => undefined);
  ev({ type: "RUN_STARTED", threadId: ids.threadId, runId: ids.runId });
  let agent: number | null = null;
  const fermer = () => {
    if (agent !== null) ev({ type: "STEP_FINISHED", stepName: `agent:${agent}` });
    agent = null;
  };
  const signaler = (e: EtapeSignalee) => {
    if (e.genre !== "outil" && e.genre !== "tour") return;
    if (e.agent !== agent) {
      fermer();
      agent = e.agent;
      ev({ type: "STEP_STARTED", stepName: `agent:${e.agent}` });
    }
    if (e.genre !== "outil" || !e.nom) return;
    const appel = crypto.randomUUID();
    ev({ type: "TOOL_CALL_START", toolCallId: appel, toolCallName: e.nom });
    ev({ type: "TOOL_CALL_END", toolCallId: appel });
    ev({ type: "CUSTOM", name: "decision", value: { toolCallId: appel, agent: e.agent, outil: e.nom, decision: e.decision } });
  };
  void (async () => {
    try {
      const r = await lancer(signaler, (tache) => ev({ type: "CUSTOM", name: "tache", value: { tache } }));
      fermer();
      // Les cartes, comme celles de l'accueil : un appel d'outil « carte_… » et son résultat.
      for (const c of r.cartes ?? []) {
        const appel = crypto.randomUUID();
        const corps = JSON.stringify(c);
        ev({ type: "TOOL_CALL_START", toolCallId: appel, toolCallName: `carte_${c.genre}` });
        ev({ type: "TOOL_CALL_ARGS", toolCallId: appel, delta: corps });
        ev({ type: "TOOL_CALL_END", toolCallId: appel });
        ev({ type: "TOOL_CALL_RESULT", messageId: crypto.randomUUID(), toolCallId: appel, content: corps, role: "tool" });
      }
      if (r.reponse.trim()) {
        const id = crypto.randomUUID();
        ev({ type: "TEXT_MESSAGE_START", messageId: id, role: "assistant" });
        ev({ type: "TEXT_MESSAGE_CONTENT", messageId: id, delta: r.reponse });
        ev({ type: "TEXT_MESSAGE_END", messageId: id });
      }
      // Le résultat, comme POST /messages le rend, sans la réponse déjà partie.
      const { reponse: _reponse, cartes: _cartes, ...reste } = r;
      ev({ type: "STATE_SNAPSHOT", snapshot: reste });
      ev({ type: "RUN_FINISHED", threadId: ids.threadId, runId: ids.runId });
    } catch (x) {
      fermer();
      ev({ type: "RUN_ERROR", code: codeDe(x), message: "message" });
    } finally {
      void w.close().catch(() => undefined);
    }
  })();
  return readable;
}
