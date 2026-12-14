// La console du banc (phase 6, lot 7, essai 7 ; wrangler.banc.jsonc, jamais wrangler.jsonc) : le Worker de la console tel
// quel, plus une route propre au banc (jeton ADMIN_TOKEN de ce Worker) :
// - POST /admin/console/base/activer passe à l'option B une console neuve, sans base Neon, par la méthode de la porte pour
//   une cellule qui naît sur l'option B (AgentClient.activerOptionB, porte/src/agent.js) : une lignée neuve, vide, puis le
//   redémarrage.
//
// Elle n'existe pas dans le Worker de production, et ne doit jamais y entrer : la console de production est sur l'option B
// depuis le 02.12.2026. Neon est retiré depuis le 14.12.2026 (docs/base-cloudflare/README.md, 6.6) : la route du banc qui
// remettait une console sur une branche Neon d'essai (repartir-sur-neon) est retirée avec lui. La route refuse toujours
// dès que CONSOLE_BASE_URL est posée : une console qui a encore l'adresse d'une base Neon ne s'active pas sur une base vide.
import { AgentEurope } from "../../../porte/src/agent.js";
import { egal } from "../../../porte/src/meta.js";
import worker, { ConsoleConteneur as ConsoleDeProduction } from "./index.js";

export * from "./index.js";

/**
 * La classe de la console du banc : celle de la production, plus activerOptionB, empruntée telle quelle à la porte (elle vit
 * dans AgentClient, la classe des clients, que la console n'hérite pas). Le même nom, pour la même liaison (CONSOLE).
 */
export class ConsoleConteneur extends ConsoleDeProduction {
  /**
   * La garde est ici, pas seulement dans la route : une console qui a encore une adresse Neon (le secret du Worker, que la
   * méthode de la porte ne voit pas) ne s'active pas sur une base vide ; sous le gel, rien ; une console déjà active ne
   * redémarre pas pour rien.
   */
  async activerOptionB() {
    if (this.env.CONSOLE_BASE_URL) throw new Error("CONSOLE_BASE_URL posée : une console qui a une base Neon ne s'active pas sur une base vide");
    if (await this.gel()) throw new Error("console gelée : la dégeler d'abord");
    if (await this.recopie().active()) return { active: true, deja: true };
    return AgentEurope.prototype.activerOptionB.call(this);
  }
}

const ROUTE = "/admin/console/base/activer";
const json = (corps, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

export default {
  async fetch(requete, env, ctx) {
    const url = new URL(requete.url);
    if (url.pathname !== ROUTE) return worker.fetch(requete, env, ctx);
    const jeton = (requete.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!env.ADMIN_TOKEN || !egal(jeton, env.ADMIN_TOKEN)) return new Response("refusé", { status: 401 });
    if (requete.method !== "POST") return new Response("méthode", { status: 405 });
    if (env.CONSOLE_BASE_URL) return json({ erreur: "CONSOLE_BASE_URL posée : une console qui a une base Neon ne s'active pas sur une base vide" }, 409);
    try {
      return json(await env.CONSOLE.jurisdiction("eu").getByName("console").activerOptionB());
    } catch (e) {
      return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
    }
  },

  scheduled(controleur, env, ctx) {
    return worker.scheduled(controleur, env, ctx);
  },
};
