import type { D1Migration } from "cloudflare:test";
import type { Env as EnvClone } from "../src/env";

declare global {
  namespace Cloudflare {
    interface Env extends EnvClone {
      TEST_MIGRATIONS: D1Migration[];
      TEST_MIGRATIONS_ENTREPRISES: D1Migration[];
      /** Le Worker des entreprises, sa base de routage et ses instances (entreprises/, plan 26.E). */
      ENTREPRISES_ESSAI: Fetcher;
      ROUTAGE_ESSAI: D1Database;
      INSTANCES_ENTREPRISES_ESSAI: DurableObjectNamespace<import("./entreprises/worker-essai").Entreprise>;
      /** La fausse passerelle des entreprises (test/entreprises/fausse-passerelle.js). */
      PASSERELLE_ENTREPRISES: Fetcher;
      FAUX_RELAIS_ENTREPRISES: Fetcher;
      /** Les cas de l'évaluation, sous SIMULATION seulement (simulations/entreprises.sim.ts). */
      EVALUATION?: string;
      FAUX: Fetcher;
      GARDE: Fetcher;
      STRIPE_API?: Fetcher;
      TRESORERIE_ESSAI: DurableObjectNamespace<import("../passerelle/src/tresorerie").Tresorerie>;
    }
  }
}
