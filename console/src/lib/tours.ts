import "server-only";
import { HttpAgent, type HttpAgentConfig } from "@ag-ui/client";
import { InMemoryAgentRunner } from "@copilotkit/runtime/v2";
import type { Tenir } from "./corps-en-vol";

// Les tours de conversation, pour les deux routes de CopilotKit : l'agent d'un tour, et l'exécuteur qui les mène.

/**
 * Un agent branché par AG-UI, qui tient la place du corps de son tour (lib/corps-en-vol.ts) tant qu'il y travaille : le client
 * parti, la bibliothèque laisse le tour finir. Sans place (`tenir` absent), un agent ordinaire.
 */
export class AgentSuivi extends HttpAgent {
  private tenir?: Tenir;

  constructor(config: HttpAgentConfig, tenir?: Tenir) {
    super(config);
    this.tenir = tenir;
  }

  async runAgent(...appel: Parameters<HttpAgent["runAgent"]>) {
    const rendre = this.tenir?.();
    try {
      return await super.runAgent(...appel);
    } finally {
      rendre?.();
    }
  }

  /** La bibliothèque copie l'agent à chaque requête, sans les champs ajoutés ici. */
  clone(): AgentSuivi {
    const copie = super.clone() as AgentSuivi;
    copie.tenir = this.tenir;
    return copie;
  }
}

/**
 * L'historique que la bibliothèque garde des tours finis, tous comptes ensemble : le dernier tour de chaque fil, et 20 Mo (la
 * longueur de son JSON) ; au-delà, les fils les plus anciens partent. Aucun écran ne le relit : chacun garde son fil et
 * l'envoie avec son tour.
 */
const HISTORIQUE = { maxBytes: 20_000_000, maxRunsPerThread: 1 };
const globale = globalThis as unknown as { executeurDesTours?: InMemoryAgentRunner };
/** Un seul pour les deux routes, sur globalThis comme les places. */
export const executeur = (globale.executeurDesTours ??= new InMemoryAgentRunner(HISTORIQUE));
