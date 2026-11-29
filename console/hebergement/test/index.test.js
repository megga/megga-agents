// Le Worker megga-console, sans Cloudflare : un faux ctx.container, sur le modèle de porte/test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Worker, { aiguiller, ConsoleConteneur, envoyerCourriel, environnement, HOTE_COURRIEL, PAGE_ATTENTE } from "../src/index.js";

const SECRETS = { BETTER_AUTH_SECRET: "secret-auth", CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/console" };
const VARS = { BETTER_AUTH_URL: "https://console.megga.ai", ATELIER_URL: "https://megga-agents.api-963.workers.dev" };

/**
 * Un faux conteneur : il note son démarrage et les requêtes reçues. sante : ce que rend /api/sante (un statut, ou une
 * erreur levée) ; demarre : un échec de start().
 */
function conteneur({ sante = 200, demarre = null } = {}) {
  const journal = { starts: [], requetes: [], inactivite: [], interceptions: [] };
  const c = {
    running: false,
    async interceptOutboundHttp(hote, cible) {
      journal.interceptions.push([hote, cible]);
    },
    start(opts) {
      if (demarre) throw demarre;
      journal.starts.push(opts);
      c.running = true;
    },
    async setInactivityTimeout(ms) {
      journal.inactivite.push(ms);
    },
    getTcpPort(port) {
      return {
        async fetch(entree, init) {
          const r = new Request(entree, init);
          if (new URL(r.url).pathname === "/api/sante") {
            if (sante instanceof Error) throw sante;
            return new Response(JSON.stringify({ ok: sante === 200 }), { status: sante });
          }
          journal.requetes.push({ port, url: r.url, entetes: Object.fromEntries(r.headers), corps: await r.text() });
          return new Response("console", { status: 200 });
        },
      };
    },
  };
  return { c, journal };
}

function objet(env, options) {
  const { c, journal } = conteneur(options);
  const ctx = { container: c, blockConcurrencyWhile: (f) => f(), exports: { CourrielSortant: (o) => ({ courriel: o }) } };
  const o = new ConsoleConteneur(ctx, env);
  o.attenteMs = 300; // le démarrage abandonne vite dans les essais
  return { o, journal };
}

test("transmet à la console et écrase x-forwarded-for", async () => {
  const { o, journal } = objet({ ...VARS, ...SECRETS });
  const r = await o.fetch(new Request("https://console.megga.ai/admin?x=1", {
    method: "POST",
    body: "corps",
    headers: { "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "1.2.3.4", cookie: "s=1" },
  }));
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "console");
  const [req] = journal.requetes;
  assert.equal(req.port, 3000);
  assert.equal(req.url, "http://container/admin?x=1");
  assert.equal(req.entetes["x-forwarded-for"], "1.2.3.4");
  assert.equal(req.entetes["x-forwarded-host"], "console.megga.ai");
  assert.equal(req.entetes["x-forwarded-proto"], "https");
  assert.equal(req.entetes.cookie, "s=1");
  assert.equal(req.corps, "corps");
});

test("sans cf-connecting-ip, l'x-forwarded-for du client ne passe pas", async () => {
  const { o, journal } = objet({ ...VARS, ...SECRETS });
  await o.fetch(new Request("https://console.megga.ai/", { headers: { "x-forwarded-for": "6.6.6.6" } }));
  assert.equal(journal.requetes[0].entetes["x-forwarded-for"], undefined);
});

test("transmet la ville que Cloudflare a vue, jamais celle du client", async () => {
  const { o, journal } = objet({ ...VARS, ...SECRETS });
  const avecVille = Object.assign(new Request("https://console.megga.ai/", { headers: { "x-megga-ville": "Pirate" } }), { cf: { city: "Zürich" } });
  await o.fetch(avecVille);
  assert.equal(journal.requetes[0].entetes["x-megga-ville"], "Z%C3%BCrich");
  await o.fetch(new Request("https://console.megga.ai/", { headers: { "x-megga-ville": "Pirate" } }));
  assert.equal(journal.requetes[1].entetes["x-megga-ville"], undefined);
});

test("démarre le conteneur avec ses variables", async () => {
  const { o, journal } = objet({ ...VARS, ...SECRETS, VERSION: { tag: "abc1234" } });
  await o.fetch(new Request("https://console.megga.ai/connexion"));
  assert.equal(journal.starts.length, 1);
  assert.equal(journal.starts[0].enableInternet, true);
  assert.deepEqual(journal.starts[0].env, {
    CONSOLE_INSCRIPTION: "invitation",
    BETTER_AUTH_URL: "https://console.megga.ai",
    ATELIER_URL: "https://megga-agents.api-963.workers.dev",
    BETTER_AUTH_SECRET: "secret-auth",
    CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/console",
    CONSOLE_REVISION: "abc1234",
  });
  assert.ok(!("ATELIER_JETON" in journal.starts[0].env));
  assert.deepEqual(journal.inactivite, [15 * 60 * 1000]);
  // Déjà démarré : la requête suivante ne le relance pas.
  await o.fetch(new Request("https://console.megga.ai/admin"));
  assert.equal(journal.starts.length, 1);
});

test("remet les réglages de Google, Microsoft et Apple quand ils sont posés", () => {
  const e = environnement({ ...VARS, ...SECRETS, GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "gs", APPLE_PRIVATE_KEY: "cle" });
  assert.equal(e.GOOGLE_CLIENT_ID, "g");
  assert.equal(e.GOOGLE_CLIENT_SECRET, "gs");
  assert.equal(e.APPLE_PRIVATE_KEY, "cle");
  assert.ok(!("MICROSOFT_CLIENT_ID" in environnement({ ...VARS, ...SECRETS })));
});

test("remet ATELIER_JETON quand il est posé", () => {
  assert.equal(environnement({ ...VARS, ...SECRETS, ATELIER_JETON: "jeton" }).ATELIER_JETON, "jeton");
});

test("remet CONTACT_SECURITE quand elle est posée, rien sinon", () => {
  assert.equal(environnement({ ...VARS, ...SECRETS, CONTACT_SECURITE: "securite@megga.ai" }).CONTACT_SECURITE, "securite@megga.ai");
  assert.ok(!("CONTACT_SECURITE" in environnement({ ...VARS, ...SECRETS })));
});

test("ne démarre pas sans ses secrets requis, et ne nomme que ce qui manque", async () => {
  assert.throws(() => environnement({ ...VARS, BETTER_AUTH_SECRET: "x" }), /^Error: secrets manquants : CONSOLE_BASE_URL$/);
  const erreurs = [];
  const avant = console.error;
  console.error = (...a) => erreurs.push(a.join(" "));
  try {
    const { o, journal } = objet({ ...VARS, CONSOLE_BASE_URL: SECRETS.CONSOLE_BASE_URL });
    const r = await o.fetch(new Request("https://console.megga.ai/"));
    assert.equal(r.status, 503);
    assert.equal(journal.starts.length, 0);
  } finally {
    console.error = avant;
  }
  assert.equal(erreurs.length, 1);
  assert.match(erreurs[0], /BETTER_AUTH_SECRET/);
  assert.doesNotMatch(erreurs[0], /mdp|neon\.test/); // jamais une valeur de secret dans le journal
});

/** Une réponse est la page d'attente : 503, HTML, le texte français, rien de technique. */
async function estPageAttente(r) {
  assert.equal(r.status, 503);
  assert.match(r.headers.get("content-type"), /^text\/html/);
  assert.equal(r.headers.get("retry-after"), "10");
  const texte = await r.text();
  assert.equal(texte, PAGE_ATTENTE);
  assert.match(texte, /La console se réveille/);
  assert.match(texte, /lang="fr"/);
  assert.doesNotMatch(texte, /error|erreur|exception|stack|conteneur|container|503|\bat\s/i);
}

test("répond la page d'attente si le conteneur ne démarre pas", async () => {
  const avant = console.error;
  console.error = () => {};
  try {
    // start() échoue
    await estPageAttente(await objet({ ...VARS, ...SECRETS }, { demarre: new Error("no such image: boom") }).o.fetch(new Request("https://console.megga.ai/")));
    // il démarre, mais /api/sante ne répond jamais
    await estPageAttente(await objet({ ...VARS, ...SECRETS }, { sante: new Error("connection refused") }).o.fetch(new Request("https://console.megga.ai/")));
    // il démarre, mais /api/sante répond mal
    const { o, journal } = objet({ ...VARS, ...SECRETS }, { sante: 500 });
    await estPageAttente(await o.fetch(new Request("https://console.megga.ai/admin")));
    assert.equal(journal.requetes.length, 0); // rien n'a été transmis
  } finally {
    console.error = avant;
  }
});

test("le Worker remet tout à l'objet unique de la console, en UE ; injoignable, la page d'attente", async () => {
  const appels = [];
  const env = {
    CONSOLE: {
      jurisdiction: (j) => ({
        getByName: (nom) => ({
          fetch: async (r) => {
            appels.push({ j, nom, url: r.url });
            return new Response("ok");
          },
        }),
      }),
    },
  };
  const r = await Worker.fetch(new Request("https://console.megga.ai/api/sante"), env);
  assert.equal(await r.text(), "ok");
  assert.deepEqual(appels, [{ j: "eu", nom: "console", url: "https://console.megga.ai/api/sante" }]);

  const avant = console.error;
  console.error = () => {};
  try {
    const panne = { CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => { throw new Error("Durable Object reset"); } }) }) } };
    await estPageAttente(await Worker.fetch(new Request("https://console.megga.ai/"), panne));
  } finally {
    console.error = avant;
  }
});

test("la configuration : deux origines (l'admin et la partie client), en UE, un seul conteneur", () => {
  const texte = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(texte.replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(config.name, "megga-console");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, [
    { pattern: "console.megga.ai", custom_domain: true },
    { pattern: "app.megga.ai", custom_domain: true },
  ]);
  assert.equal(config.vars.BETTER_AUTH_URL, "https://console.megga.ai");
  assert.equal(config.vars.APP_URL, "https://app.megga.ai");
  assert.deepEqual(config.containers, [{ class_name: "ConsoleConteneur", image: "../Dockerfile", image_build_context: "..",
    instance_type: "basic", max_instances: 1, constraints: { jurisdiction: "eu" } }]);
  assert.doesNotMatch(texte, /BETTER_AUTH_SECRET"\s*:|CONSOLE_BASE_URL"\s*:|postgres:\/\//); // aucun secret dans le fichier
});

test("la console n'est vérifiée qu'au réveil, puis revérifiée après une panne", async () => {
  let santes = 0;
  const { c } = conteneur();
  const fetchPort = c.getTcpPort;
  c.getTcpPort = (port) => {
    const p = fetchPort(port);
    return {
      async fetch(entree, init) {
        if (new URL(new Request(entree, init).url).pathname === "/api/sante") santes++;
        return p.fetch(entree, init);
      },
    };
  };
  const o = new ConsoleConteneur({ container: c, blockConcurrencyWhile: (f) => f() }, { ...VARS, ...SECRETS });
  for (let i = 0; i < 3; i++) assert.equal(await (await o.fetch(new Request("https://console.megga.ai/admin"))).text(), "console");
  assert.equal(santes, 1);

  c.getTcpPort = () => ({ fetch: async () => { throw new Error("connexion refusée"); } });
  const avant = console.error;
  console.error = () => {};
  try {
    await estPageAttente(await o.fetch(new Request("https://console.megga.ai/admin")));
  } finally {
    console.error = avant;
  }
  assert.equal(o.repond, false);
});

test("les fichiers de construction se servent depuis le cache de Cloudflare", async () => {
  const garde = new Map();
  globalThis.caches = { default: { match: async (r) => garde.get(r.url)?.clone(), put: async (r, rep) => void garde.set(r.url, rep) } };
  let appels = 0;
  const env = { CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => {
    appels++;
    return new Response("js", { headers: { "cache-control": "public, max-age=31536000, immutable" } });
  } }) }) } };
  const attente = [];
  const ctx = { waitUntil: (p) => attente.push(p) };
  try {
    const url = "https://console.megga.ai/_next/static/chunks/a.js";
    assert.equal(await (await Worker.fetch(new Request(url), env, ctx)).text(), "js");
    await Promise.all(attente);
    assert.equal(await (await Worker.fetch(new Request(url), env, ctx)).text(), "js");
    assert.equal(appels, 1);
    await Worker.fetch(new Request("https://console.megga.ai/admin"), env, ctx);
    await Worker.fetch(new Request("https://console.megga.ai/admin"), env, ctx);
    assert.equal(appels, 3); // les pages ne passent jamais par le cache
  } finally {
    delete globalThis.caches;
  }
});

test("l'aiguillage : l'espace client sur app.megga.ai, l'admin sur console.megga.ai, l'invitation sur les deux", () => {
  const env = { BETTER_AUTH_URL: "https://console.megga.ai", APP_URL: "https://app.megga.ai" };
  const vers = (url, methode = "GET") => {
    const r = aiguiller(new Request(url, { method: methode }), env);
    return r ? [r.status, r.headers.get("location")] : null;
  };
  assert.deepEqual(vers("https://console.megga.ai/accueil/four-seasons/compte?x=1"), [308, "https://app.megga.ai/accueil/four-seasons/compte?x=1"]);
  assert.deepEqual(vers("https://console.megga.ai/api/accueil/four-seasons", "POST"), [308, "https://app.megga.ai/api/accueil/four-seasons"]);
  assert.deepEqual(vers("https://console.megga.ai/clone/inscription"), [308, "https://app.megga.ai/clone/inscription"]);
  assert.deepEqual(vers("https://console.megga.ai/api/clone/inscription", "POST"), [308, "https://app.megga.ai/api/clone/inscription"]);
  assert.deepEqual(vers("https://app.megga.ai/admin/clients"), [308, "https://console.megga.ai/admin/clients"]);
  assert.deepEqual(vers("https://app.megga.ai/api/admin/comptes"), [308, "https://console.megga.ai/api/admin/comptes"]);
  // Ce qui reste où il est : l'admin sur l'admin, l'espace sur l'espace, l'invitation et la connexion partout.
  for (const url of [
    "https://console.megga.ai/admin",
    "https://console.megga.ai/connexion",
    "https://app.megga.ai/accueil/four-seasons",
    "https://app.megga.ai/",
    "https://app.megga.ai/connexion",
    "https://app.megga.ai/admin/invitation/abc",
    "https://app.megga.ai/api/admin/invitation",
    "https://app.megga.ai/api/admin/compte",
    "https://app.megga.ai/api/admin/compte/mot-de-passe",
    "https://app.megga.ai/api/admin/compte/sessions",
    "https://app.megga.ai/api/auth/sign-in/email",
    "https://app.megga.ai/administration", // un autre chemin qui commence pareil
  ])
    assert.equal(vers(url), null, url);
  // Sans APP_URL : une seule adresse, rien ne bouge.
  assert.equal(aiguiller(new Request("https://console.megga.ai/accueil/x"), { BETTER_AUTH_URL: "https://console.megga.ai" }), null);
});

test("la redirection passe avant le cache et avant le conteneur", async () => {
  let objet = 0;
  const env = {
    BETTER_AUTH_URL: "https://console.megga.ai",
    APP_URL: "https://app.megga.ai",
    CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => (objet++, new Response("console")) }) }) },
  };
  const r = await Worker.fetch(new Request("https://app.megga.ai/admin/clients"), env, {});
  assert.equal(r.status, 308);
  assert.equal(r.headers.get("location"), "https://console.megga.ai/admin/clients");
  assert.equal(objet, 0);
  assert.equal(await (await Worker.fetch(new Request("https://app.megga.ai/accueil/x"), env, {})).text(), "console");
  assert.equal(objet, 1);
});

test("les courriels : l'adresse interne remise au conteneur et interceptée à chaque démarrage, seulement avec la liaison", async () => {
  const COURRIEL = { send: async () => {} };
  assert.equal(environnement({ ...VARS, ...SECRETS }).COURRIEL_URL, undefined);
  assert.equal(environnement({ ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" }).COURRIEL_URL, undefined);
  assert.equal(environnement({ ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" }, true).COURRIEL_URL, "http://courriel.interne/envoyer");
  const sans = objet({ ...VARS, ...SECRETS });
  await sans.o.fetch(new Request("https://console.megga.ai/"));
  assert.deepEqual(sans.journal.interceptions, []);
  const avec = objet({ ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" });
  await avec.o.fetch(new Request("https://console.megga.ai/"));
  assert.deepEqual(avec.journal.interceptions, [[HOTE_COURRIEL, { courriel: { props: {} } }]]);
  assert.equal(avec.journal.starts[0].env.COURRIEL_URL, "http://courriel.interne/envoyer");
});

test("les courriels ne coupent jamais la console : interception refusée, entrée absente, objet recréé sur un conteneur en marche", async () => {
  const COURRIEL = { send: async () => {} };
  const env = { ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" };
  const erreurs = [];
  const avant = console.error;
  console.error = (...a) => erreurs.push(a.join(" "));
  try {
    // L'interception échoue : la console répond quand même.
    const { c, journal } = conteneur();
    c.interceptOutboundHttp = async () => {
      throw new TypeError("refus");
    };
    const o = new ConsoleConteneur({ container: c, blockConcurrencyWhile: (f) => f(), exports: { CourrielSortant: (x) => x } }, env);
    o.attenteMs = 300;
    assert.equal((await o.fetch(new Request("https://console.megga.ai/"))).status, 200);
    assert.equal(journal.requetes.length, 1);
    assert.equal(journal.starts[0].env.COURRIEL_URL, undefined); // pas d'adresse sans interception
    // Sans l'entrée CourrielSortant : pas d'adresse remise au conteneur, et une trace.
    const sans = conteneur();
    const o2 = new ConsoleConteneur({ container: sans.c, blockConcurrencyWhile: (f) => f() }, env);
    o2.attenteMs = 300;
    await o2.fetch(new Request("https://console.megga.ai/"));
    assert.equal(sans.journal.starts[0].env.COURRIEL_URL, undefined);
    // Un objet recréé sur le conteneur déjà en marche : pas de seconde interception.
    const enMarche = conteneur();
    enMarche.c.running = true;
    const o3 = new ConsoleConteneur({ container: enMarche.c, blockConcurrencyWhile: (f) => f(), exports: { CourrielSortant: (x) => x } }, env);
    o3.attenteMs = 300;
    await o3.fetch(new Request("https://console.megga.ai/"));
    assert.deepEqual(enMarche.journal.interceptions, []);
  } finally {
    console.error = avant;
  }
  assert.deepEqual(erreurs, ["courriels : interception impossible : TypeError", "courriels : l'entrée CourrielSortant manque"]);
});

test("un courriel envoyé par la liaison, de l'adresse de MEGGA ; refusé s'il est mal formé, sans rien dire de son contenu", async () => {
  const envois = [];
  const env = { COURRIEL_EXPEDITEUR: "code@notifications.megga.ai", COURRIEL: { send: async (m) => void envois.push(m) } };
  const poster = (corps, chemin = "/envoyer", e = env) =>
    envoyerCourriel(new Request(`http://${HOTE_COURRIEL}${chemin}`, { method: "POST", body: JSON.stringify(corps) }), e);
  const bon = { a: "ondine@exemple.fr", sujet: "Votre code MEGGA", texte: "Votre code : 123456", html: "<p>123456</p>" };
  assert.equal((await poster(bon)).status, 204);
  assert.deepEqual(envois, [{ to: "ondine@exemple.fr", from: { email: "code@notifications.megga.ai", name: "MEGGA" }, subject: "Votre code MEGGA", text: "Votre code : 123456", html: "<p>123456</p>" }]);
  assert.equal((await poster({ ...bon, a: "pas-une-adresse" })).status, 400);
  assert.equal((await poster({ ...bon, a: "a,b@c.fr" })).status, 400);
  assert.equal((await poster({ ...bon, sujet: "" })).status, 400);
  assert.equal((await poster(bon, "/autre")).status, 404);
  assert.equal((await poster(bon, "/envoyer", { COURRIEL_EXPEDITEUR: "x@y.z" })).status, 503);
  const refus = { ...env, COURRIEL: { send: async () => { throw Object.assign(new Error("ondine@exemple.fr"), { code: "E_SENDER_NOT_VERIFIED" }); } } };
  const mal = { ...env, COURRIEL: { send: async () => { throw new TypeError("ondine@exemple.fr mal formée"); } } };
  const erreurs = [];
  const avant = console.error;
  console.error = (...a) => erreurs.push(a.join(" "));
  try {
    assert.equal((await poster(bon, "/envoyer", refus)).status, 502);
    assert.equal((await poster(bon, "/envoyer", mal)).status, 502);
  } finally {
    console.error = avant;
  }
  assert.deepEqual(erreurs, ["courriel refusé : E_SENDER_NOT_VERIFIED", "courriel refusé : TypeError"]);
});
