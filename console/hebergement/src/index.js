// Le Worker megga-console : il porte la console MEGGA (console/Dockerfile) dans un seul conteneur, en juridiction UE,
// derrière console.megga.ai (l'admin de MEGGA) et app.megga.ai (la partie client, voir aiguiller). Il transmet tout au conteneur, et fait trois choses de plus :
//  - il attend que la console réponde sur /api/sante avant de transmettre (le premier visiteur après la veille attend) ;
//  - il écrit x-forwarded-for avec l'adresse que Cloudflare a vue (cf-connecting-ip), en écrasant ce que le client a
//    envoyé : Better Auth compte alors les connexions par visiteur, et personne ne choisit son adresse ;
//  - si le conteneur ne démarre pas, il répond une page d'attente en français (503), jamais une erreur brute ;
//  - il envoie les courriels de la console (CourrielSortant) : le conteneur écrit à http://courriel.interne, que le Worker
//    intercepte ; l'envoi passe par sa liaison COURRIEL (Email Service), sans jeton ni secret.
// Sur le modèle de Conteneur dans porte/src/agent.js, sans rien partager avec la porte.
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

const PORT = 3000;
const INACTIVITE_MS = 15 * 60 * 1000; // le conteneur s'endort après 15 minutes sans visite
const DEMARRAGE_MS = 60 * 1000; // le temps laissé à la console pour répondre sur /api/sante
const NOM = "console"; // un seul objet, donc un seul conteneur

// Les secrets du Worker remis au conteneur (secrets.sh). Sans les deux premiers, la console ne démarre pas : sans
// CONSOLE_BASE_URL, elle écrirait dans un fichier SQLite du conteneur, perdu à la veille.
const SECRETS_REQUIS = ["BETTER_AUTH_SECRET", "CONSOLE_BASE_URL"];
// Google, Microsoft et Apple (connexion des clients, PR 259) : chacun ne s'allume dans la console qu'avec ses réglages.
const FOURNISSEURS = [
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "MICROSOFT_TENANT_ID",
  "APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY", "APPLE_APP_ID",
];
const SECRETS_FACULTATIFS = ["ATELIER_JETON", "CLONE_JETON", "CLONE_ADMIN_JETON", ...FOURNISSEURS];
// CONTACT_SECURITE : l'adresse où écrire à MEGGA, donnée dans les courriels d'alerte de sécurité des clones (facultative).
const VARIABLES = ["BETTER_AUTH_URL", "APP_URL", "ATELIER_URL", "CLONE_URL", "CONTACT_SECURITE"];

/** L'adresse que le conteneur appelle pour envoyer un courriel : elle n'existe que pour lui (interceptOutboundHttp). */
export const HOTE_COURRIEL = "courriel.interne";

export const PAGE_ATTENTE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="10">
<title>MEGGA</title>
<style>
  /* Les couleurs de la console (console/src/app/globals.css : --side, --bg, --ink, --muted ; sombre : « Nuit douce »). */
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f7f7fc; color: #1b1b2f;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 360px; padding: 32px 28px; margin: 16px; border-radius: 28px; background: #ffffff; text-align: center; }
  h1 { margin: 0 0 8px; font-size: 22px; }
  p { margin: 0; color: #6a6a85; }
  @media (prefers-color-scheme: dark) {
    body { background: #15171c; color: #f2f3f5; }
    main { background: #0f1014; }
    p { color: #9aa0ab; }
  }
</style>
</head>
<body>
<main>
<h1>La console se réveille</h1>
<p>Elle sera prête dans un instant. Cette page se recharge toute seule.</p>
</main>
</body>
</html>
`;

/** La page d'attente : 503, en français, rien de technique ; le navigateur réessaie dans 10 secondes. */
export function pageAttente() {
  return new Response(PAGE_ATTENTE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "retry-after": "10", "cache-control": "no-store" },
  });
}

/**
 * Ce que le conteneur reçoit : les variables du wrangler.jsonc, le mode invitation, la révision, les secrets posés ; et
 * l'adresse des courriels, seulement si le Worker sait les intercepter (courriel : la liaison et l'entrée CourrielSortant).
 */
export function environnement(env, courriel = false) {
  const manquants = SECRETS_REQUIS.filter((k) => !env[k]);
  if (manquants.length) throw new Error(`secrets manquants : ${manquants.join(", ")}`); // les noms seulement
  const e = { CONSOLE_INSCRIPTION: "invitation" };
  for (const k of [...VARIABLES, ...SECRETS_REQUIS, ...SECRETS_FACULTATIFS]) if (env[k]) e[k] = env[k];
  if (courriel && env.COURRIEL_EXPEDITEUR) e.COURRIEL_URL = `http://${HOTE_COURRIEL}/envoyer`;
  // Le commit déployé (wrangler deploy --tag) : l'image construite par Cloudflare ne le connaît pas.
  if (env.VERSION?.tag) e.CONSOLE_REVISION = env.VERSION.tag;
  return e;
}

/** La requête telle que la console la reçoit : vers le conteneur, x-forwarded-for écrit par Cloudflare seulement. */
export function versConsole(requete) {
  const origine = new URL(requete.url);
  const url = new URL(requete.url);
  url.protocol = "http:";
  url.host = "container";
  const transmise = new Request(url, requete);
  transmise.headers.delete("host");
  const ip = requete.headers.get("cf-connecting-ip");
  if (ip) transmise.headers.set("x-forwarded-for", ip);
  else transmise.headers.delete("x-forwarded-for"); // jamais celle du client
  // La ville que Cloudflare a déduite de l'adresse (docs/clone-agent/24) : la console la montre avec l'appareil connecté et la
  // garde avec la session, jamais l'adresse elle-même. Encodée (une ville a des accents), écrite par Cloudflare seulement.
  const ville = requete.cf?.city;
  if (typeof ville === "string" && ville) transmise.headers.set("x-megga-ville", encodeURIComponent(ville.slice(0, 80)));
  else transmise.headers.delete("x-megga-ville");
  transmise.headers.set("x-forwarded-host", origine.host);
  transmise.headers.set("x-forwarded-proto", origine.protocol.replace(/:$/, ""));
  return transmise;
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/** L'objet qui fait tourner le conteneur de la console et lui transmet les requêtes. */
export class ConsoleConteneur extends DurableObject {
  /** Le temps laissé à la console pour répondre au démarrage (les essais le raccourcissent). */
  attenteMs = DEMARRAGE_MS;

  constructor(ctx, env) {
    super(ctx, env);
    const c = ctx.container;
    if (c?.running) void ctx.blockConcurrencyWhile(() => c.setInactivityTimeout(INACTIVITE_MS));
  }

  async fetch(requete) {
    try {
      await this.pret();
    } catch (e) {
      console.error("la console ne démarre pas :", String(e?.message ?? e).slice(0, 200));
      return pageAttente();
    }
    try {
      return await this.ctx.container.getTcpPort(PORT).fetch(versConsole(requete));
    } catch (e) {
      this.repond = false; // la prochaine requête revérifie la console avant de lui transmettre
      console.error("la console ne répond pas :", String(e?.message ?? e).slice(0, 200));
      return pageAttente();
    }
  }

  /**
   * La console est vérifiée (/api/sante) au réveil seulement : tant que le conteneur tourne et qu'il a répondu une fois,
   * les requêtes lui vont directement, sans un aller-retour de plus chacune.
   */
  pret() {
    // Le délai d'inactivité est rafraîchi à chaque requête, comme avant : c'est un appel local, sans aller-retour au conteneur.
    if (this.repond && this.ctx.container?.running) return this.ctx.container.setInactivityTimeout(INACTIVITE_MS);
    this.demarrage ??= this.demarrer()
      .then(() => {
        this.repond = true;
      })
      .finally(() => (this.demarrage = undefined));
    return this.demarrage;
  }

  async demarrer() {
    const c = this.ctx.container;
    if (!c.running) {
      const sortant = this.env.COURRIEL ? this.ctx.exports?.CourrielSortant : undefined;
      if (this.env.COURRIEL && !sortant) console.error("courriels : l'entrée CourrielSortant manque");
      // L'adresse des courriels vit autant que ce conteneur : posée avant son démarrage, jamais deux fois, et remise à la
      // console seulement si elle est posée. Un échec ne coupe pas la console, seulement ses courriels.
      const courriel = sortant
        ? await c.interceptOutboundHttp(HOTE_COURRIEL, sortant({ props: {} })).then(
            () => true,
            (e) => (console.error("courriels : interception impossible :", String(e?.name ?? "erreur")), false),
          )
        : false;
      c.start({ enableInternet: true, env: environnement(this.env, courriel) });
    }
    await c.setInactivityTimeout(INACTIVITE_MS);
    const port = c.getTcpPort(PORT);
    let derniere;
    for (const fin = Date.now() + this.attenteMs; Date.now() < fin; ) {
      try {
        const r = await port.fetch("http://container/api/sante", { signal: AbortSignal.timeout(1000) });
        await r.body?.cancel();
        if (r.ok) return;
        derniere = new Error(`santé ${r.status}`);
      } catch (e) {
        derniere = e;
      }
      await attendre(200);
    }
    throw new Error("le conteneur ne répond pas", { cause: derniere });
  }
}

const texte = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const statut = (s) => new Response(null, { status: s });

/**
 * Un courriel de la console : POST /envoyer { a, sujet, texte, html? }, envoyé par la liaison COURRIEL, de l'adresse
 * COURRIEL_EXPEDITEUR (la seule que la liaison permet), au nom de MEGGA. 204 envoyé ; 400 mal formé ; 502 refusé. Le
 * journal ne garde jamais l'adresse ni le contenu.
 */
export async function envoyerCourriel(requete, env) {
  if (requete.method !== "POST" || new URL(requete.url).pathname !== "/envoyer") return statut(404);
  if (!env.COURRIEL || !env.COURRIEL_EXPEDITEUR) return statut(503);
  const m = await requete.json().catch(() => null);
  if (!texte(m?.a, 254) || !/^[^\s@,;:<>()"[\]\\]+@[^\s@,;:<>()"[\]\\]+\.[^\s@,;:<>()"[\]\\]+$/.test(m.a) || !texte(m.sujet, 200) || !texte(m.texte, 10_000)) return statut(400);
  if (m.html !== undefined && !texte(m.html, 50_000)) return statut(400);
  try {
    await env.COURRIEL.send({
      to: m.a,
      from: { email: env.COURRIEL_EXPEDITEUR, name: "MEGGA" },
      subject: m.sujet,
      text: m.texte,
      ...(m.html ? { html: m.html } : {}),
    });
  } catch (e) {
    console.error("courriel refusé :", String(e?.code ?? e?.name ?? "erreur").slice(0, 60)); // jamais le message : il peut citer l'adresse
    return statut(502);
  }
  return statut(204);
}

/** Ce que le conteneur appelle à http://courriel.interne (et lui seul : l'adresse n'existe que pour lui). */
export class CourrielSortant extends WorkerEntrypoint {
  fetch(requete) {
    return envoyerCourriel(requete, this.env);
  }
}

/**
 * Les fichiers de construction de Next (/_next/static/…) : leur nom change à chaque construction et la console les sert
 * « immutable ». Gardés au bord de Cloudflare, ils ne traversent le conteneur qu'une fois par construction.
 */
export function estStatique(requete) {
  return requete.method === "GET" && new URL(requete.url).pathname.startsWith("/_next/static/");
}

/**
 * Les deux adresses de la console (décision de Julien du 22.11.2026) : console.megga.ai (BETTER_AUTH_URL) est réservée à
 * MEGGA, app.megga.ai (APP_URL) porte toute la partie client. Le même conteneur sert les deux ; ce tri en amont envoie
 * chacun à la bonne adresse :
 *  - sur l'admin, l'espace client (/accueil, /clone et leur API) part sur app.megga.ai ;
 *  - sur l'espace client, l'admin (/admin et son API) part sur console.megga.ai, sauf la page d'une invitation, qu'un
 *    client ouvre depuis son lien sur l'une ou l'autre adresse, et les routes de Mon compte (/api/admin/compte).
 * Une redirection (308, la méthode gardée), ou null pour transmettre. Sans APP_URL, rien ne change.
 */
export function aiguiller(requete, env) {
  let app, admin;
  try {
    app = new URL(env.APP_URL);
    admin = new URL(env.BETTER_AUTH_URL);
  } catch {
    return null;
  }
  const url = new URL(requete.url);
  const chemin = url.pathname;
  const sous = (racine) => chemin === racine || chemin.startsWith(`${racine}/`);
  const vers = (cible) => Response.redirect(`${cible.origin}${chemin}${url.search}`, 308);
  if (url.host === admin.host && (sous("/accueil") || sous("/api/accueil") || sous("/clone") || sous("/api/clone"))) return vers(app);
  // Restent ouverts sur app : la page d'une invitation, et les routes de Mon compte (nom, photo, mot de passe, appareils),
  // que l'espace client appelle depuis sa page Compte.
  const ouvert = sous("/admin/invitation") || sous("/api/admin/invitation") || sous("/api/admin/compte");
  if (url.host === app.host && !ouvert && (sous("/admin") || sous("/api/admin"))) return vers(admin);
  return null;
}

async function versObjet(requete, env) {
  try {
    return await env.CONSOLE.jurisdiction("eu").getByName(NOM).fetch(requete);
  } catch (e) {
    console.error("objet de la console injoignable :", String(e?.message ?? e).slice(0, 200));
    return pageAttente();
  }
}

const worker = {
  /** Tout part au conteneur unique de la console, en juridiction UE ; les fichiers de construction, depuis le cache. */
  async fetch(requete, env, ctx) {
    const redirection = aiguiller(requete, env);
    if (redirection) return redirection;
    const cache = globalThis.caches?.default;
    if (!cache || !estStatique(requete)) return versObjet(requete, env);
    const garde = await cache.match(requete);
    if (garde) return garde;
    const r = await versObjet(requete, env);
    if (r.status === 200 && /immutable/.test(r.headers.get("cache-control") ?? "")) ctx?.waitUntil(cache.put(requete, r.clone()));
    return r;
  },
};

export default worker;
