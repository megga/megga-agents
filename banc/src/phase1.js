// Le banc de la phase 1 (docs/base-cloudflare/phase-1.md) : le vrai code de la porte sur la vraie plateforme.
//
// Une cellule du banc est un objet de la classe CelluleB1, qui hérite d'AgentEurope (porte/src/agent.js) : la même
// recopie, le même bail, le même témoin, le même gel, le même arrêt doux, la même réserve (porte/src/reserve.js), et
// l'image de production (socle/Dockerfile : l'amorce, Litestream, le noyau). Seuls changent, pour un banc sans client :
// la configuration (un client fabriqué), le jeton interne (dérivé de BANC_JETON), l'absence d'annuaire et de veille,
// et un faux Claude servi par interception (http://faux-claude.banc). La recopie va dans le seau du banc
// (megga-agents-banc, juridiction UE), sous clients/<cellule>/<incarnation>/.
//
// Des crochets d'essai, ici seulement : la capture de la forme des requêtes (sans contenu ni secret), une écriture
// retenue (une écriture en cours pendant un changement de bail), une réserve muette.

import { WorkerEntrypoint } from "cloudflare:workers";
import { AgentEurope, Atelier, jetonInterne } from "../../porte/src/agent.js";
import { servirExports } from "../../porte/src/exports.js";
import { servirReserve } from "../../porte/src/reserve.js";
import CLIENT from "../conteneur/client-banc.json";
import MESURES from "../conteneur/mesures.py";
import TUEUR from "../conteneur/tuer_litestream.py";

const PORT = 8080;
const CAPTURE_MAX = 400;

/** L'espace des cellules, en juridiction UE ; en local (wrangler dev, BANC_LOCAL=1), workerd n'a pas les juridictions. */
export function espaceB1(env) {
  return env.BANC_LOCAL === "1" ? env.AGENTS_EUROPE : env.AGENTS_EUROPE.jurisdiction("eu");
}

const hexa = (o) => [...new Uint8Array(o)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(texte) {
  return hexa(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
}
async function hmac(cle, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hexa(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte)));
}

/** La forme d'une requête de Litestream (comme porte/test/outils/serveur-reserve.js) : jamais un contenu ni un secret. */
function forme(requete, statut) {
  const url = new URL(requete.url);
  const chemin = url.pathname
    .replace(/\/[0-9]+\/000[0-9]\/[0-9a-f]{16}-[0-9a-f]{16}\.ltx$/, "/<lignee>/<niveau>/<min>-<max>.ltx")
    .replace(/^\/recopie\/?$/, "/<seau>")
    .replace(/^\/recopie\//, "/<seau>/");
  const parametres = [...url.searchParams.keys()].sort().map((k) => (["x-id", "list-type", "delimiter"].includes(k) ? `${k}=${url.searchParams.get(k)}` : k));
  const entetes = [...requete.headers.keys()].filter((k) => k !== "authorization").sort();
  const somme = requete.headers.get("x-amz-content-sha256");
  return { cle: `${requete.method} ${chemin} ?${parametres.join("&")} [${entetes.join(",")}] ${statut}`, somme: somme ? (/^[0-9a-f]{64}$/.test(somme) ? "sha256" : somme) : null, encodage: requete.headers.get("content-encoding"), transfert: requete.headers.get("transfer-encoding") };
}

/**
 * La cellule d'une interception, retrouvée par son nom, vérifié contre son identifiant : jamais par idFromString, qui
 * laisserait l'objet sans nom (ctx.id.name) pour toute la vie de l'instance si c'était son premier appel (R46, comme
 * objetDe de la porte). Une cellule dont le conteneur tournait avant ce code garde ses anciennes props, sans nom : le faux
 * Claude et le signal la refusent jusqu'à son redémarrage. Repartir de cellules neuves.
 */
function celluleDe(env, props) {
  // L'atelier du banc (phase 5) a son propre espace, comme celui de la porte (liaison ATELIER).
  const espace = props?.famille === "atelier" ? espaceAtelier(env) : espaceB1(env);
  const nom = props?.identifiant ?? props?.nom;
  const id = typeof nom === "string" && nom ? espace.idFromName(nom) : null;
  if (!id || id.toString() !== props?.objet) throw new Error("cellule introuvable");
  return espace.get(id);
}

/** La réserve du banc : la vraie (servirReserve), plus la capture et les crochets d'essai. */
export class Reserve extends WorkerEntrypoint {
  async fetch(requete) {
    const props = this.ctx.props ?? {};
    const objet = celluleDe(this.env, props);
    const options = await objet.optionsBanc();
    const url = new URL(requete.url);
    if (options.muette && url.pathname === "/_etat") return new Response(null, { status: 503 });
    // Phase 3 : un compte rendu de restauration perdu (la bascule interrompue) ; la réserve répond, l'objet n'apprend rien.
    if (options.perdre_rapport && url.pathname === "/_restauration") {
      await this.ctx.waitUntil?.(objet.regler({ rapports_perdus: (options.rapports_perdus ?? 0) + 1 }));
      return Response.json({ ok: true });
    }
    const retenue = options.retenir_ms
      ? {
          reserveEtat: (a) => objet.reserveEtat(a),
          reserveBail: (a) => objet.reserveBail(a),
          reserveEffacements: (a) => objet.reserveEffacements(a),
          reserveRestauration: (a) => objet.reserveRestauration(a),
          reserveMigration: (a) => objet.reserveMigration(a),
          reserveFin: (a) => objet.reserveFin(a),
          reserveDebut: async (a) => {
            const d = await objet.reserveDebut(a);
            if (d.ok) await scheduler.wait(options.retenir_ms);
            return d;
          },
        }
      : objet;
    let octets = 0;
    const reponse = await servirReserve(requete, { props, r2: this.env.RECOPIES_EU, objet: retenue, journal: (e) => (octets = e.octets ?? 0) });
    // La forme se lit sur la méthode, l'adresse et les en-têtes : jamais sur le corps, déjà lu.
    this.ctx.waitUntil(objet.capter({ ...forme(requete, reponse.status), octets }).catch(() => {}));
    return reponse;
  }
}

/** L'entrée des exports du banc (phase 3) : la vraie (servirExports), l'objet retrouvé comme la réserve du banc. */
export class Exports extends WorkerEntrypoint {
  async fetch(requete) {
    const props = this.ctx.props ?? {};
    const objet = celluleDe(this.env, props);
    return servirExports(requete, { props, r2: this.env.EXPORTS_EU, objet, journal: (e) => console.log(JSON.stringify(e)) });
  }
}

/** Un faux Claude : la réponse compte les messages reçus ; l'attente vient de l'objet (un tour long). */
export class FauxClaude extends WorkerEntrypoint {
  async fetch(requete) {
    const objet = celluleDe(this.env, this.ctx.props);
    const { attente_claude_ms = 0 } = await objet.optionsBanc();
    const d = await requete.json();
    const tours = (d.messages ?? []).filter((m) => m.role === "user");
    if (attente_claude_ms) await scheduler.wait(attente_claude_ms);
    return Response.json({ id: "msg", type: "message", role: "assistant", model: d.model, content: [{ type: "text", text: `Reçu ${tours.length} message(s) de vous.` }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
  }
}

/** Relecture des phases 1 à 3, G1 : le processus qui tue Litestream (banc/conteneur/tuer_litestream.py) dit l'heure du coup. */
export class Signal extends WorkerEntrypoint {
  async fetch() {
    const objet = celluleDe(this.env, this.ctx.props);
    await objet.regler({ litestream_tue_ms: Date.now() });
    return new Response("ok");
  }
}

/** L'interception de mesure : compte les octets d'un corps reçu (la taille maximale d'une requête interceptée). */
export class Mesure extends WorkerEntrypoint {
  async fetch(requete) {
    let octets = 0;
    if (requete.body) for await (const m of requete.body) octets += m.byteLength;
    return Response.json({ octets });
  }
}

/**
 * L'essai du « remplacer » (docs/base-cloudflare/banc-remplacer.md) : le corps et la signature d'un webhook du banc, pour un
 * autre numéro que celui de la cellule (le noyau l'ignore, sans appeler Meta), comme webhooks() ci-dessous.
 */
export async function webhookDuBanc() {
  const corps = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "199999999999999" }, messages: [] } }] }] });
  return { corps, signature: `sha256=${await hmac("essai", corps)}` };
}

// La plus longue requête tenue (banc-remplacer.md) : sous le délai que le scénario donne à la commande tenir (60 s).
const TENIR_MAX_MS = 25_000;

export class CelluleB1 extends AgentEurope {
  /**
   * L'essai du « remplacer » : /banc/tenir garde la requête ouverte en lisant le stockage toutes les 50 ms. Une
   * réinitialisation de l'objet pendant ce temps l'arrête à coup sûr (selon la documentation, une requête qui accède au
   * stockage) : l'appelant voit alors l'erreur de la plateforme, telle quelle. Le reste va au vrai fetch de la porte.
   */
  async fetch(requete) {
    const url = new URL(requete.url);
    if (url.pathname !== "/banc/tenir") return super.fetch(requete);
    const ms = Math.min(Math.max(Number(url.searchParams.get("ms")) || 0, 0), TENIR_MAX_MS);
    const debut = Date.now();
    let lectures = 0;
    while (Date.now() - debut < ms) {
      await this.ctx.storage.get("banc");
      lectures += 1;
      await scheduler.wait(50);
    }
    return Response.json({ tenu_ms: Date.now() - debut, lectures, porte: this.env.VERSION_PORTE?.tag ?? null, version: this.env.VERSION_PORTE?.id ?? null });
  }

  // Un banc sans client : la configuration fabriquée, sans annuaire ni secret de MEGGA.
  async environnement() {
    const env = { CLIENT_CONFIG: JSON.stringify({ ...CLIENT, id: await this.nom() }), ANTHROPIC_API_KEY: "essai", ANTHROPIC_BASE_URL: "http://faux-claude.banc", AGNO_TELEMETRY: "false", INTERNE_TOKEN: await this.jeton(), META_APP_SECRET: "essai" };
    // La phase 4 : une cellule du banc sur « Neon » (une branche Neon d'essai, jamais une base de production), avant sa
    // migration ou après son retour arrière ; sur l'option B, demarrerRecopie remplace l'adresse par la base locale.
    const secrets = (await this.ctx.storage.get("secrets")) ?? {};
    if (secrets.DATABASE_URL && !(await this.recopie().active())) env.DATABASE_URL = secrets.DATABASE_URL;
    // Le banc local seulement (phase 3) : sous l'émulation amd64 d'un Mac, la préemption asynchrone de Go fait planter
    // Litestream (« fatal error: fault ») ; la couper départage l'émulation d'un défaut du code.
    const { godebug } = await this.optionsBanc();
    if (godebug) env.GODEBUG = godebug;
    return env;
  }

  /** Le service « restauration » de la porte, avec la même option du banc local (GODEBUG). */
  async demarrerRestauration(c) {
    const { godebug } = await this.optionsBanc();
    if (!godebug) return super.demarrerRestauration(c);
    const depart = c.start.bind(c);
    c.start = (o) => depart({ ...o, env: { ...o.env, GODEBUG: godebug } });
    try {
      return await super.demarrerRestauration(c);
    } finally {
      c.start = depart;
    }
  }

  async jeton() {
    const nom = await this.nom();
    if (!nom) throw new Error("nom de l'objet inconnu : pas de jeton interne");
    return jetonInterne(this.env.BANC_JETON, nom);
  }

  incarnationAnnuaire() {
    return undefined;
  }

  async inscrireIncarnation() {}

  // Pas de veille sur le banc : le conteneur s'endort après 15 minutes sans requête.
  async veiller() {}

  async verifierBientot() {}

  async demarrerRecopie(c, env) {
    // Relecture des phases 1 à 3, G1 : avec l'option tuer_litestream_s, l'image de production démarre par un petit programme
    // qui lance un tueur de Litestream, puis devient l'amorce (os.execv) : elle reste le premier processus du conteneur.
    const { tuer_litestream_s } = await this.optionsBanc();
    const depart = c.start.bind(c);
    if (tuer_litestream_s) {
      c.start = (o) => depart({ ...o, entrypoint: ["python", "-u", "-c", "import os;exec(compile(os.environ['BANC_TUEUR'],'tuer_litestream.py','exec'))"],
        env: { ...o.env, BANC_TUEUR: TUEUR, BANC_TUER_APRES_S: String(tuer_litestream_s) } });
    }
    try {
      await super.demarrerRecopie(c, env);
    } finally {
      c.start = depart;
    }
    const nom = await this.nom();
    await c.interceptOutboundHttp("faux-claude.banc", this.ctx.exports.FauxClaude({ props: { objet: this.ctx.id.toString(), nom } }));
    if (tuer_litestream_s) await c.interceptOutboundHttp("signal.banc", this.ctx.exports.Signal({ props: { objet: this.ctx.id.toString(), nom } }));
  }

  /** La phase 4 : le démarrage d'une cellule sur « Neon » a aussi le faux Claude (l'option B l'a par demarrerRecopie). */
  async demarrer() {
    const c = this.ctx.container;
    if (c.running || (await this.recopie().active())) return super.demarrer();
    const depart = c.start.bind(c);
    const nom = await this.nom();
    let interception = null;
    c.start = (o) => {
      depart(o);
      interception = c.interceptOutboundHttp("faux-claude.banc", this.ctx.exports.FauxClaude({ props: { objet: this.ctx.id.toString(), nom } }));
    };
    try {
      return await super.demarrer();
    } finally {
      c.start = depart;
      await interception;
    }
  }

  async optionsBanc() {
    return (await this.ctx.storage.get("banc")) ?? {};
  }

  async regler(options) {
    const o = { ...(await this.optionsBanc()), ...options };
    await this.ctx.storage.put("banc", o);
    return o;
  }

  async capter(f) {
    const c = (await this.ctx.storage.get("capture")) ?? {};
    const e = (c[f.cle] ??= { n: 0, octets_max: 0, somme: f.somme, encodage: f.encodage, transfert: f.transfert });
    e.n += 1;
    e.octets_max = Math.max(e.octets_max, f.octets ?? 0);
    if (Object.keys(c).length <= CAPTURE_MAX) await this.ctx.storage.put("capture", c);
  }

  async capture() {
    return (await this.ctx.storage.get("capture")) ?? {};
  }

  async sante() {
    if (!this.ctx.container?.running) return { statut: 0 };
    try {
      const r = await this.ctx.container.getTcpPort(PORT).fetch("http://container/sante", { signal: AbortSignal.timeout(5000) });
      return { statut: r.status, corps: await r.json().catch(() => null) };
    } catch (e) {
      return { statut: 0, erreur: String(e?.message ?? e).slice(0, 200) };
    }
  }

  /** Démarre la cellule sur l'option B (la recopie activée), avec le vrai démarrage de la porte ; etat() le suit. */
  async lancer() {
    await this.recopie().activer();
    await this.ctx.storage.delete("refus"); // un lancement décidé par une personne n'attend pas le délai d'après un refus
    const debut = Date.now();
    await this.regler({ lance: debut, demarre_ms: null });
    this.ctx.waitUntil(
      this.pret()
        .then(() => this.regler({ demarre_ms: Date.now() - debut }))
        .catch((e) => this.regler({ demarre_ms: -1, erreur: String(e?.message ?? e).slice(0, 200) })),
    );
    return { lance: true };
  }

  async etatB1() {
    return { base: await this.base(), sante: await this.sante(), options: await this.optionsBanc(), alertes: (await this.ctx.storage.get("alertes")) ?? [], webhooks_gardes: await this.webhooksGardes(), sommeil: await this.sommeilB1() };
  }

  async cle() {
    let cle = await this.ctx.storage.get("banc_cle");
    if (!cle) {
      const ident = hexa(crypto.getRandomValues(new Uint8Array(6)));
      const valeur = "mga_" + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      cle = { ident, valeur };
      await this.ctx.storage.put("banc_cle", cle);
    }
    // La clé est (re)posée dans la base à chaque fois : une base neuve ne l'a pas.
    await this.cles("POST", "", { id: cle.ident, logiciel: "banc", empreinte: await sha256(cle.valeur), par_minute: 60 });
    return cle.valeur;
  }

  /** Un tour par l'entrée par API, le vrai chemin de la porte vers le noyau. */
  async message(texte, personne = "patient-banc") {
    const cle = await this.cle();
    const debut = Date.now();
    const r = await this.fetch(new Request("http://agent/api/messages", { method: "POST", headers: { authorization: `Bearer ${cle}`, "content-type": "application/json" }, body: JSON.stringify({ personne, texte }) }));
    return { statut: r.status, corps: await r.json().catch(() => null), ms: Date.now() - debut };
  }

  /** L'arrêt doux pendant un tour long : le tour part, l'arrêt arrive au milieu ; rien ne doit se perdre. */
  async tourLong({ attente_ms = 8000, arret_apres_ms = 2000 } = {}) {
    await this.cle();
    await this.regler({ attente_claude_ms: attente_ms });
    const tour = this.message("Comment je m'appelle ?");
    await scheduler.wait(arret_apres_ms);
    const arret = await this.arreterEnDouceur("banc : tour long");
    const reponse = await tour;
    await this.regler({ attente_claude_ms: 0 });
    return { reponse, arret, temoins: (await this.recopie().resume()).temoins };
  }

  /** Des webhooks (pour un autre numéro : le noyau les ignore, sans appeler Meta). Pendant le gel, ils sont gardés. */
  async webhooks(n = 1) {
    const sortie = [];
    for (let i = 0; i < n; i++) {
      const corps = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "199999999999999" }, messages: [] } }] }] });
      const r = await this.fetch(new Request("http://agent/whatsapp", { method: "POST", body: corps, headers: { "x-hub-signature-256": `sha256=${await hmac("essai", corps)}`, "content-type": "application/json" } }));
      sortie.push(r.status);
    }
    return { statuts: sortie, gardes: await this.webhooksGardes() };
  }

  /**
   * Un successeur prend le bail alors que le conteneur tourne : le conteneur, périmé, doit s'arrêter de lui-même.
   * Rend tout de suite ; etat() montre l'arrêt (conteneur: false) et sa date (options.perime_arrete_ms).
   */
  async successeur({ attendre_ms = 90_000 } = {}) {
    const avant = (await this.sante()).corps?.base?.txid ?? null;
    const debut = Date.now();
    const bail = await this.recopie().nouveauBail("normal");
    const pris = Date.now() - debut;
    this.ctx.waitUntil(
      (async () => {
        while (this.ctx.container?.running && Date.now() - debut < attendre_ms) await scheduler.wait(250);
        await this.regler({ perime_arrete_ms: this.ctx.container?.running ? null : Date.now() - debut });
      })(),
    );
    return { bail_pris_ms: pris, attente_ecritures_ms: bail.attente_ms, lignee_neuve: bail.lignee_neuve, lignee: bail.lignee, txid_avant: avant };
  }

  /** Une écriture en cours pendant un changement de bail : la réserve retient ses écritures, un tour en provoque. */
  async bailPendantEcriture({ retenir_ms = 6000, attente_ms } = {}) {
    await this.regler({ retenir_ms });
    const tour = this.message("Une écriture pendant le changement de bail.");
    const debut = Date.now();
    let enCours = 0;
    while (Date.now() - debut < 20_000) {
      enCours = Object.keys((await this.recopie().charger()).tickets).length;
      if (enCours) break;
      await scheduler.wait(100);
    }
    const t = Date.now();
    const bail = await this.recopie().nouveauBail("normal", attente_ms ? { attenteMs: attente_ms } : undefined);
    const resultat = { ecritures_en_cours: enCours, attente_ms: bail.attente_ms, mesuree_ms: Date.now() - t, lignee_neuve: bail.lignee_neuve, lignee: bail.lignee, source: bail.source };
    await this.regler({ retenir_ms: 0 });
    resultat.tour = await tour;
    resultat.recopie = await this.recopie().resume();
    this.ctx.waitUntil(
      (async () => {
        while (this.ctx.container?.running && Date.now() - t < 90_000) await scheduler.wait(250);
        await this.regler({ perime_arrete_ms: this.ctx.container?.running ? null : Date.now() - t });
      })(),
    );
    return resultat;
  }

  /** Force l'état pour les essais de refus : témoin au-dessus de la recopie, lignée vide au témoin non nul. */
  async forcer({ temoin, lignee_vide, retablir } = {}) {
    const e = await this.recopie().charger();
    if (retablir) {
      Object.assign(e, retablir);
    } else {
      const avant = { lignee: e.lignee, source: e.source, temoins: { ...e.temoins } };
      if (temoin !== undefined) e.temoins[e.lignee] = temoin;
      if (lignee_vide) {
        e.lignee += 1;
        e.source = null;
        e.temoins[e.lignee] = 5;
      }
      await this.recopie().enregistrer();
      return { avant, apres: { lignee: e.lignee, source: e.source, temoins: e.temoins } };
    }
    await this.recopie().enregistrer();
    return { lignee: e.lignee, source: e.source, temoins: e.temoins };
  }

  /**
   * Démarre et attend l'issue, sans lever : un refus de l'amorce (l'objet l'alerte et arrête le conteneur, porte/src/agent.js)
   * ou un service. 80 s au plus.
   */
  async demarrerRefus({ attendre_ms = 80_000 } = {}) {
    await this.recopie().activer();
    await this.ctx.storage.delete("refus");
    const debut = Date.now();
    let issue = null;
    this.ctx.waitUntil(
      this.pret()
        .then(() => (issue = { refus: false }))
        .catch((e) => (issue = { refus: true, erreur: String(e?.message ?? e).slice(0, 300) })),
    );
    while (!issue && Date.now() - debut < attendre_ms) await scheduler.wait(500);
    const alertes = ((await this.ctx.storage.get("alertes")) ?? []).filter((a) => a.quand >= debut && a.quoi === "refus");
    return { ...(issue ?? { refus: null }), raison: alertes.at(-1)?.message ?? null, conteneur: Boolean(this.ctx.container?.running), ms: Date.now() - debut };
  }

  /** La cellule « mesures » : l'image de production avec le programme de mesure à la place de l'amorce ; relue ensuite. */
  async mesures() {
    const c = this.ctx.container;
    if (!c.running) {
      const identifiant = await this.nomConnu(); // R46 : le nom avant tout effet
      await this.recopie().activer();
      const r = this.recopie();
      await r.incarnation(undefined);
      await r.nouveauBail("normal");
      const props = await r.props({ famille: "clients", identifiant, juridiction: "eu", objet: this.ctx.id.toString() });
      c.start({ entrypoint: ["python", "-u", "-c", "import os;exec(compile(os.environ['BANC_MESURES'],'mesures.py','exec'))"], env: { BANC_MESURES: MESURES, PORT: String(PORT) }, enableInternet: true });
      await c.interceptOutboundHttp("r2.megga.internal", this.ctx.exports.Reserve({ props }));
      await c.interceptOutboundHttp("mesure.banc", this.ctx.exports.Mesure({ props: {} }));
      await c.setInactivityTimeout(15 * 60 * 1000);
      return { lance: true };
    }
    try {
      return await (await c.getTcpPort(PORT).fetch("http://container/resultat", { signal: AbortSignal.timeout(5000) })).json();
    } catch (e) {
      return { etat: "démarrage", erreur: String(e?.message ?? e).slice(0, 120) };
    }
  }

  async eteindre() {
    return this.arreterEnDouceur("banc");
  }

  /**
   * Le dernier arrêt doux d'un conteneur qui tournait (sa raison, doux ou destroy(), ses durées), gardé pour etatB1 : le
   * sommeil n'en dit rien ailleurs. Seulement par cette méthode (les arrêts de la restauration, de la migration ou d'un
   * lancement raté appellent la fonction du module, sans trace ici).
   */
  arreterEnDouceur(raison) {
    return super.arreterEnDouceur(raison).then(async (r) => {
      if (r?.tournait) await this.ctx.storage.put("banc_dernier_arret", { raison, ...r, quand: Date.now() }).catch(() => {});
      return r;
    });
  }

  /**
   * Le sommeil de la porte (agent.js, endormir), sans attendre 15 minutes : reculer_ms recule la dernière conversation
   * (activite_le), puis l'alarme passe dans la seconde. Sans reculer_ms, l'alarme seule : un passage de plus, pendant le
   * sommeil, qui ne doit pas réveiller le conteneur.
   */
  async alarmeBanc({ reculer_ms = 0 } = {}) {
    if (Number(reculer_ms) > 0) await this.ctx.storage.put("activite_le", Date.now() - Number(reculer_ms));
    await this.ctx.storage.setAlarm(Date.now() + 1000);
    return this.sommeilB1();
  }

  async sommeilB1() {
    const lire = (k) => this.ctx.storage.get(k);
    return { activite_le: (await lire("activite_le")) ?? null, alarme: await this.ctx.storage.getAlarm(), dernier_arret: (await lire("banc_dernier_arret")) ?? null };
  }

  /** Phase 3 : la panne brutale, l'équivalent d'une machine qui s'éteint (destroy(), sans SIGTERM ni dernière recopie). */
  async panne() {
    const t = Date.now();
    await this.ctx.container.destroy();
    await this.recopie().retirerBail();
    return { tue: t };
  }

  /**
   * Phase 3 : les messages reçus d'une personne dans la base (le fil, par la route de suivi du noyau). Leurs textes servent
   * au compte tour par tour de R45 (scenario_r45.py) : des personnes du banc seulement (api:banc:…), jamais un client.
   */
  async compter(personne = "patient-banc") {
    this.cacheSuivi?.clear(); // la base vient peut-être d'être restaurée : pas de lecture gardée d'avant
    const { statut, donnees } = await this.suivre(`/conversations/api:banc:${personne}`, "?limite=200");
    const messages = Array.isArray(donnees?.messages) ? donnees.messages : Array.isArray(donnees) ? donnees : [];
    const recus = messages.filter((m) => m.sens === "recu");
    return { statut, recus: recus.length, total: messages.length, textes: recus.map((m) => String(m.texte ?? "").slice(0, 80)) };
  }
}

/** Le vrai R2 du banc, à travers la vraie réserve : la pagination au-delà de 1 000 fichiers et la création seule. */
export async function essaisR2(env) {
  const r2 = env.RECOPIES_EU;
  const props = { dossier: `clients/essai-pagination/${"0".repeat(31)}1`, bail: "b", secret: "s".repeat(32), lignee: 1, famille: "clients", identifiant: "essai-pagination" };
  const objet = { reserveEtat: async () => ({ ok: true, temoin: 0 }), reserveBail: async () => ({ valide: true }), reserveDebut: async () => ({ ok: true, ticket: "t", lignee: 1 }), reserveFin: async () => ({ ok: true }) };
  const resultat = {};
  // 1. Création seule sur le vrai R2 : If-None-Match: *.
  const cle = `essais-phase-1/creation-seule-${Date.now()}`;
  const premier = await r2.put(cle, "un", { onlyIf: new Headers({ "if-none-match": "*" }) });
  const second = await r2.put(cle, "deux", { onlyIf: new Headers({ "if-none-match": "*" }) });
  const lu = await (await r2.get(cle))?.text();
  resultat.creation_seule = { premier: Boolean(premier), second_null: second === null, contenu_garde: lu === "un" };
  // La somme SHA-256 refusée par R2.
  try {
    await r2.put(`essais-phase-1/somme-${Date.now()}`, "abc", { sha256: "0".repeat(64) });
    resultat.sha256_faux = "accepté";
  } catch (e) {
    resultat.sha256_faux = `refusé : ${String(e?.message ?? e).slice(0, 120)}`;
  }
  // 2. La pagination : 1 205 fichiers d'un niveau, listés à travers la réserve, curseurs scellés.
  const deja = await r2.list({ prefix: `${props.dossier}/1/0001/`, limit: 1 });
  if (!deja.objects.length) {
    for (let i = 0; i < 1205; i += 50) {
      await Promise.all(Array.from({ length: Math.min(50, 1205 - i) }, (_, k) => r2.put(`${props.dossier}/1/0001/${(i + k + 1).toString(16).padStart(16, "0")}-${(i + k + 1).toString(16).padStart(16, "0")}.ltx`, "x")));
    }
  }
  const vues = new Set();
  let jeton = null;
  let pages = 0;
  do {
    const u = new URL("http://r2.megga.internal/recopie");
    u.searchParams.set("list-type", "2");
    u.searchParams.set("prefix", "1/0001/");
    if (jeton) u.searchParams.set("continuation-token", jeton);
    const r = await servirReserve(new Request(u, { headers: { authorization: `AWS4-HMAC-SHA256 Credential=${props.secret}/x/auto/s3/aws4_request` } }), { props, r2, objet });
    const xml = await r.text();
    pages += 1;
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) vues.add(m[1]);
    jeton = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null;
    if (jeton) jeton = jeton.replace(/&amp;/g, "&");
  } while (jeton && pages < 10);
  resultat.pagination = { pages, cles_distinctes: vues.size, attendu: 1205 };
  return resultat;
}

/** L'espace de l'atelier du banc (phase 5), en juridiction UE comme celui de la porte ; en local, sans juridiction. */
export function espaceAtelier(env) {
  return env.BANC_LOCAL === "1" ? env.ATELIER : env.ATELIER.jurisdiction("eu");
}

/** Le jeton d'administration de l'atelier du banc : dérivé du jeton du banc, jamais celui de la production. */
const jetonAtelier = (env) => hmac(env.BANC_JETON, "atelier du banc");

/**
 * L'atelier du banc (phase 5 de la base ; docs/base-cloudflare/phase-5.md) : la classe Atelier de la porte, avec les
 * outils de la base qu'elle emprunte aux cellules, et l'image de production (le service « atelier »). Son objet
 * s'appelle « megga », comme en production : le service de l'atelier exige ce propriétaire, et la copie le compare au
 * nom de l'objet. Seuls changent, pour un banc sans client : l'environnement (ni annuaire, ni clé de Stripe, ni clé de
 * pilotage ; le jeton d'administration dérivé du jeton du banc ; une porte injoignable, sous un nom qui ne se résout jamais), le jeton interne et les crochets
 * de la réserve du banc. Sa base « Neon » est une base fabriquée sur une branche Neon d'essai, jamais une base de
 * production (banc/scenario_phase5.py).
 */
export class CelluleAtelier extends Atelier {
  async environnement() {
    const env = { MEGGA_SERVICE: "atelier", ADMIN_TOKEN: await jetonAtelier(this.env), PORTE_URL: "https://porte.banc.invalid", INTERNE_TOKEN: await this.jeton(), AGNO_TELEMETRY: "false" };
    // Sous l'option B, demarrerRecopie pose la base locale ; sur « Neon », l'adresse de la branche d'essai.
    if (!(await this.recopie().active())) {
      const secrets = (await this.ctx.storage.get("secrets")) ?? {};
      if (!secrets.DATABASE_URL) throw new Error("secret de l'atelier du banc manquant : DATABASE_URL");
      env.DATABASE_URL = secrets.DATABASE_URL;
    }
    return env;
  }

  async jeton() {
    const nom = await this.nom();
    if (!nom) throw new Error("nom de l'objet inconnu : pas de jeton interne");
    return jetonInterne(this.env.BANC_JETON, nom);
  }

  incarnationAnnuaire() {
    return undefined;
  }

  async inscrireIncarnation() {}

  // La réserve du banc lit ses options et capte la forme des requêtes : rien à capter pour l'atelier.
  async optionsBanc() {
    return (await this.ctx.storage.get("banc")) ?? {};
  }

  async regler(options) {
    const o = { ...(await this.optionsBanc()), ...options };
    await this.ctx.storage.put("banc", o);
    return o;
  }

  async capter() {}

  /** Une requête de MEGGA à l'atelier, par sa vraie route (Atelier.fetch : le gel, le démarrage, une requête en cours). */
  async requete(chemin = "/sante", methode = "GET", corps = null) {
    if (!/^\/(sante|atelier\/[a-z0-9/_-]{1,80})$/.test(chemin) || !["GET", "PUT", "POST"].includes(methode)) throw new Error("requête du banc");
    const debut = Date.now();
    const entetes = { authorization: `Bearer ${await jetonAtelier(this.env)}`, ...(corps ? { "content-type": "application/json" } : {}) };
    const r = await this.fetch(new Request(`https://atelier${chemin}`, { method: methode, headers: entetes, ...(corps ? { body: JSON.stringify(corps) } : {}) }));
    const texte = await r.text();
    let lu = null;
    try {
      lu = JSON.parse(texte);
    } catch {
      lu = texte.slice(0, 200);
    }
    return { statut: r.status, corps: lu, ms: Date.now() - debut };
  }
}
