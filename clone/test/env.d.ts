import type { D1Migration } from "cloudflare:test";
import type { Env as EnvClone } from "../src/env";

declare global {
  namespace Cloudflare {
    interface Env extends EnvClone {
      TEST_MIGRATIONS: D1Migration[];
      FAUX: Fetcher;
      GARDE: Fetcher;
      STRIPE_API?: Fetcher;
      TRESORERIE_ESSAI: DurableObjectNamespace<import("../passerelle/src/tresorerie").Tresorerie>;
    }
  }
}
