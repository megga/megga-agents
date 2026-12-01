// La console du banc (phase 6, lot 7, essai 7 ; wrangler.banc.jsonc, jamais wrangler.jsonc) : le Worker de la console tel
// quel, plus deux routes propres au banc (jeton ADMIN_TOKEN de ce Worker) :
// - POST /admin/console/base/activer passe à l'option B une console neuve, sans base Neon, par la méthode de la porte pour
//   une cellule qui naît sur l'option B (AgentClient.activerOptionB, porte/src/agent.js) : une lignée neuve, vide, puis le
//   redémarrage ;
// - POST /admin/console/base/repartir-sur-neon la remet sur une branche Neon d'essai pour M6 (la migration et son retour,
//   décision 1 de Julien du 01.12.2026), sans copie : la fin d'un retour arrière.
//
// Elle n'existe pas dans le Worker de production, et ne doit jamais y entrer : avant D9, l'adresse Neon de la console de
// production est un secret du Worker (CONSOLE_BASE_URL), que activerOptionB ne voit pas (il ne lit que les secrets rangés
// dans l'objet) ; la console de production basculerait sur une base vide. La console passe à l'option B par sa migration.
// Ici aussi, la route refuse dès que CONSOLE_BASE_URL est posée.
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
   * La garde est ici, pas seulement dans la route : une console qui a une adresse Neon (le secret du Worker, que la méthode de
   * la porte ne voit pas) se migre ; sous le gel, rien ; une console déjà active ne redémarre pas pour rien.
   */
  async activerOptionB() {
    if (this.env.CONSOLE_BASE_URL) throw new Error("CONSOLE_BASE_URL posée : une console qui a une base Neon se migre, elle ne s'active pas");
    if (await this.gel()) throw new Error("console gelée : la dégeler d'abord");
    if (await this.recopie().active()) return { active: true, deja: true };
    return AgentEurope.prototype.activerOptionB.call(this);
  }

  /**
   * M6 (lot 7, décision 1 de Julien) : remettre sur Neon une console du banc déjà sur l'option B, pour y essayer la
   * migration depuis une branche Neon d'essai. Le retour arrière ne le peut pas : il exige les empreintes d'une copie.
   * La fin d'un retour arrière, sans sa copie (porte/src/recopie.js, terminerMigration) : la lignée de l'option B est
   * abandonnée, une lignée neuve attend la prochaine copie. Sous le gel d'une personne, le conteneur arrêté, l'adresse
   * Neon déjà rangée dans l'objet (PUT /admin/console/secrets {DATABASE_URL}) ; jamais pendant une restauration ou une
   * migration.
   */
  async repartirSurNeon() {
    if (this.env.CONSOLE_BASE_URL) throw new Error("CONSOLE_BASE_URL posée : jamais sur une console qui a une base Neon de production");
    if (!(await this.gelDUnePersonne())) throw new Error("geler d'abord la console (…/base/geler)");
    if (this.ctx.container?.running) throw new Error("le conteneur tourne encore : attendre l'arrêt doux");
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (!secrets.DATABASE_URL) throw new Error("aucune adresse Neon rangée (PUT /admin/console/secrets {DATABASE_URL})");
    const r = this.recopie();
    const e = await r.charger();
    if (!e.active) return { neon: true, deja: true };
    if (r.migrationEnCours() || r.migrationAFinir()) throw new Error("une migration est en cours");
    if (e.restauration && !["finie", "echec"].includes(e.restauration.etape)) throw new Error("une restauration est en cours");
    const abandonnee = e.lignee;
    e.active = false;
    r.abandonner(abandonnee);
    r.ligneeNeuveCourante();
    await r.enregistrer();
    await this.auditer("repartir sur Neon", `banc : lignée ${abandonnee} abandonnée, lignée ${e.lignee} neuve`);
    return { neon: true, abandonnee, lignee: e.lignee };
  }
}

const ROUTE = "/admin/console/base/activer";
const ROUTE_NEON = "/admin/console/base/repartir-sur-neon";
const json = (corps, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });

export default {
  async fetch(requete, env, ctx) {
    const url = new URL(requete.url);
    if (url.pathname !== ROUTE && url.pathname !== ROUTE_NEON) return worker.fetch(requete, env, ctx);
    const jeton = (requete.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!env.ADMIN_TOKEN || !egal(jeton, env.ADMIN_TOKEN)) return new Response("refusé", { status: 401 });
    if (requete.method !== "POST") return new Response("méthode", { status: 405 });
    if (env.CONSOLE_BASE_URL) return json({ erreur: "CONSOLE_BASE_URL posée : une console qui a une base Neon se migre, elle ne s'active pas" }, 409);
    try {
      const objet = env.CONSOLE.jurisdiction("eu").getByName("console");
      return json(url.pathname === ROUTE ? await objet.activerOptionB() : await objet.repartirSurNeon());
    } catch (e) {
      return json({ erreur: String(e?.message ?? e).slice(0, 200) }, 409);
    }
  },

  scheduled(controleur, env, ctx) {
    return worker.scheduled(controleur, env, ctx);
  },
};
