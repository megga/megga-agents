// Le Worker des entreprises (plan 26.E, docs/clone-agent/31-plan-entreprises.md) : la porte (porte/) et une instance par
// entreprise (entreprise/). Le moteur prend chaque export de ce fichier pour une entrée : rien d'autre n'en sort.

import type { Env } from "./env";
import { recevoir } from "./porte/entree";

export { Entreprise } from "./entreprise/instance";

export default {
  fetch: (requete, env, ctx) => recevoir(env, ctx, requete),
} satisfies ExportedHandler<Env>;
