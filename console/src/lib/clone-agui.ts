import "server-only";
import { AgentRunner, type AgentRunnerRunRequest } from "@copilotkit/runtime/v2";
import { EMPTY, type Observable } from "rxjs";
import type { BaseEvent } from "@ag-ui/client";

/**
 * Le coureur de CopilotKit pour l'accueil du clone (lot C2.3) : il relaie le flux AG-UI de la porte et ne garde rien. Le
 * coureur par défaut (InMemoryAgentRunner) garderait, dans la mémoire de la console, chaque fil et chaque message, et rangerait
 * les fils par identifiant pour tous les titulaires à la fois ; or la console ne garde rien des conversations, et c'est la
 * porte qui fait foi. Rien à rejoindre, rien à arrêter : chaque tour est un appel.
 */
export class RelaisSansMemoire extends AgentRunner {
  run(r: AgentRunnerRunRequest): Observable<BaseEvent> {
    return r.agent.run(r.input);
  }

  connect(): Observable<BaseEvent> {
    return EMPTY;
  }

  async isRunning(): Promise<boolean> {
    return false;
  }

  async stop(): Promise<boolean> {
    return false;
  }
}
