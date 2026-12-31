// Le Worker des entreprises (plan 26.E, docs/clone-agent/31-plan-entreprises.md) : la porte (porte/) et une instance par
// entreprise (entreprise/). Le moteur prend chaque export de ce fichier pour une entrée : rien d'autre n'en sort.

import type { Env } from "./env";
import { recevoir } from "./porte/entree";
import { planifie } from "./porte/passage";

export { Entreprise } from "./entreprise/instance";

export default {
  fetch: (requete, env, ctx) => recevoir(env, ctx, requete),
  scheduled: (passage, env) => planifie(env, passage.cron, passage.scheduledTime),
} satisfies ExportedHandler<Env>;
