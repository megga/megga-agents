// Le Worker megga-console, sans Cloudflare : un faux ctx.container, sur le modèle de porte/test. Ici : ce que la console
// faisait avant la phase 6 et garde (la transmission, la page d'attente, l'aiguillage, le cache, les e-mails). La base,
// la veille, le gel, l'arrêt doux et l'administration : base.test.js.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { jetonInterne } from "../../../porte/src/agent.js";
import Worker, { aiguiller, avecPolitiqueSvg, borneDuCorps, CORPS_MAX, CORPS_MAX_FIL, CORPS_MAX_PIECES, ConsoleConteneur, POLITIQUE_SVG, TYPE_SVG_XML, envoyerCourriel, environnementConsole, HOTE_COURRIEL } from "../src/index.js";
import { ADMIN, NEON, SECRETS, VARS, estPageAttente, horlogeEssai, muet, objet } from "./outils.js";

test("transmet à la console et écrase x-forwarded-for ; le jeton interne d'un visiteur ne passe jamais", async () => {
  const { o, journal } = objet();
  const r = await o.fetch(new Request("https://console.megga.ai/admin?x=1", {
    method: "POST",
    body: "corps",
    headers: { "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "1.2.3.4", cookie: "s=1", "x-megga-interne": "devine" },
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
  assert.equal(req.entetes["x-megga-interne"], undefined);
  assert.equal(req.corps, "corps");
});

test("sans cf-connecting-ip, l'x-forwarded-for du client ne passe pas", async () => {
  const { o, journal } = objet();
  await o.fetch(new Request("https://console.megga.ai/", { headers: { "x-forwarded-for": "6.6.6.6" } }));
  assert.equal(journal.requetes[0].entetes["x-forwarded-for"], undefined);
});

test("transmet la ville que Cloudflare a vue, jamais celle du client", async () => {
  const { o, journal } = objet();
  const avecVille = Object.assign(new Request("https://console.megga.ai/", { headers: { "x-megga-ville": "Pirate" } }), { cf: { city: "Zürich" } });
  await o.fetch(avecVille);
  assert.equal(journal.requetes[0].entetes["x-megga-ville"], "Z%C3%BCrich");
  await o.fetch(new Request("https://console.megga.ai/", { headers: { "x-megga-ville": "Pirate" } }));
  assert.equal(journal.requetes[1].entetes["x-megga-ville"], undefined);
});

test("démarre le conteneur sur l'option B avec ses variables, sa base locale et le jeton interne", async () => {
  const { o, journal } = objet({ env: { VERSION_PORTE: { id: "v1", tag: "abc1234" } } });
  await o.fetch(new Request("https://console.megga.ai/connexion"));
  assert.equal(journal.starts.length, 1);
  assert.equal(journal.starts[0].enableInternet, true);
  const { MEGGA_SAUVEGARDES_CLE, ...env } = journal.starts[0].env;
  assert.ok(MEGGA_SAUVEGARDES_CLE);
  assert.deepEqual(env, {
    CONSOLE_INSCRIPTION: "invitation",
    BETTER_AUTH_URL: "https://console.megga.ai",
    ATELIER_URL: "https://megga-agents.api-963.workers.dev",
    BETTER_AUTH_SECRET: "secret-auth",
    INTERNE_TOKEN: await jetonInterne(ADMIN, "console"),
    CONSOLE_REVISION: "abc1234",
    MEGGA_REVISION: "abc1234",
    MEGGA_RECOPIE: "1",
    DATABASE_URL: "sqlite:////data/base.db",
  });
  assert.ok(!("ATELIER_JETON" in journal.starts[0].env));
  assert.equal(journal.inactivite.at(-1), 15 * 60 * 1000);
  // Déjà démarré : la requête suivante ne le relance pas.
  await o.fetch(new Request("https://console.megga.ai/admin"));
  assert.equal(journal.starts.length, 1);
});

test("Neon retiré : une console hors de l'option B ne démarre pas, même avec une adresse Neon dans le Worker ou l'objet", async () => {
  const { r, lignes } = await muet(async () => {
    const { o, journal } = objet({ optionB: false, secrets: { DATABASE_URL: NEON }, env: { CONSOLE_BASE_URL: NEON } });
    const r = await o.fetch(new Request("https://console.megga.ai/"));
    return { statut: r.status, starts: journal.starts.length };
  });
  assert.deepEqual(r, { statut: 503, starts: 0 });
  assert.match(lignes.join("\n"), /pas sur l'option B/);
  assert.doesNotMatch(lignes.join("\n"), /secret@|neon\.tech/); // jamais une valeur de secret dans le journal
});

test("remet les réglages de Google, Microsoft et Apple quand ils sont posés", () => {
  const e = environnementConsole({ ...VARS, ...SECRETS, GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "gs", APPLE_PRIVATE_KEY: "cle" });
  assert.equal(e.GOOGLE_CLIENT_ID, "g");
  assert.equal(e.GOOGLE_CLIENT_SECRET, "gs");
  assert.equal(e.APPLE_PRIVATE_KEY, "cle");
  assert.ok(!("MICROSOFT_CLIENT_ID" in environnementConsole({ ...VARS, ...SECRETS })));
});

test("remet ATELIER_JETON et CONTACT_SECURITE quand ils sont posés ; jamais CONSOLE_BASE_URL", () => {
  assert.equal(environnementConsole({ ...VARS, ...SECRETS, ATELIER_JETON: "jeton" }).ATELIER_JETON, "jeton");
  assert.equal(environnementConsole({ ...VARS, ...SECRETS, CONTACT_SECURITE: "securite@megga.ai" }).CONTACT_SECURITE, "securite@megga.ai");
  assert.ok(!("CONTACT_SECURITE" in environnementConsole({ ...VARS, ...SECRETS })));
  // Un secret CONSOLE_BASE_URL resté sur le Worker n'est jamais remis au conteneur (Neon est retiré).
  assert.ok(!("CONSOLE_BASE_URL" in environnementConsole({ ...VARS, ...SECRETS, CONSOLE_BASE_URL: NEON })));
});

test("remet l'espace du support en ligne et sa clé quand ils sont posés", () => {
  const e = environnementConsole({ ...VARS, ...SECRETS, INTERCOM_ESPACE: "essai123", INTERCOM_CLE_IDENTITE: "cle" });
  assert.equal(e.INTERCOM_ESPACE, "essai123");
  assert.equal(e.INTERCOM_CLE_IDENTITE, "cle");
  const sans = environnementConsole({ ...VARS, ...SECRETS });
  assert.ok(!("INTERCOM_ESPACE" in sans) && !("INTERCOM_CLE_IDENTITE" in sans));
});

test("ne démarre pas sans ses secrets requis, et ne nomme que ce qui manque", async () => {
  assert.throws(() => environnementConsole({ ...VARS, CONSOLE_BASE_URL: NEON }), /^Error: secrets manquants : BETTER_AUTH_SECRET$/);
  // Sans BETTER_AUTH_SECRET : rien ne démarre, la page d'attente, et le journal ne nomme que le secret manquant.
  const sans = await muet(async () => {
    const { o, journal } = objet({ env: { BETTER_AUTH_SECRET: undefined } });
    const r = await o.fetch(new Request("https://console.megga.ai/"));
    return { statut: r.status, starts: journal.starts.length };
  });
  assert.deepEqual(sans.r, { statut: 503, starts: 0 });
  assert.match(sans.lignes.join("\n"), /BETTER_AUTH_SECRET/);
  assert.doesNotMatch(sans.lignes.join("\n"), /secret-auth/); // jamais une valeur de secret dans le journal
});

test("répond la page d'attente si le conteneur ne démarre pas, sans rien transmettre", async () => {
  const horloge = horlogeEssai();
  try {
    await muet(async () => {
      // start() échoue
      await estPageAttente(await objet({ options: { demarre: new Error("no such image: boom") } }).o.fetch(new Request("https://console.megga.ai/")));
      // il démarre, mais /api/sante ne répond jamais : la visite n'attend pas les 3 minutes du démarrage
      const muette = objet({ options: { sante: new Error("connection refused") } });
      await estPageAttente(await muette.o.fetch(new Request("https://console.megga.ai/")));
      assert.equal(muette.attentes.length, 1, "le démarrage continue sans la visite");
      // il démarre, mais /api/sante répond mal
      const { o, journal, attentes } = objet({ options: { sante: 500 } });
      await estPageAttente(await o.fetch(new Request("https://console.megga.ai/admin")));
      assert.equal(journal.requetes.length, 0); // rien n'a été transmis
      // Les démarrages abandonnés par les visites finissent seuls, en échec (180 s de l'horloge d'essai).
      const fins = await Promise.allSettled([...muette.attentes, ...attentes]);
      assert.equal(fins.length, 2);
    });
  } finally {
    horloge.remettre();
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
  await muet(async () => {
    const panne = { CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => { throw new Error("Durable Object reset"); } }) }) } };
    await estPageAttente(await Worker.fetch(new Request("https://console.megga.ai/"), panne));
  });
});

test("la configuration : deux origines, en UE, un seul conteneur, les seaux de la recopie, la version et la veille", () => {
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
  // Deux places pour un seul objet : la seconde laisse démarrer le conteneur d'une nouvelle image (comme l'atelier).
  assert.deepEqual(config.containers, [{ class_name: "ConsoleConteneur", image: "../Dockerfile", image_build_context: "..",
    instance_type: "basic", max_instances: 2, constraints: { jurisdiction: "eu" } }]);
  // Le nom que la réserve et l'entrée des exports attendent (porte/src/reserve.js, objetDe) ; la version que lit
  // Conteneur.versions ; les seaux de la juridiction UE (porte/src/recopie.js, LIAISONS) ; la veille.
  assert.deepEqual(config.durable_objects.bindings, [{ name: "CONSOLE", class_name: "ConsoleConteneur" }]);
  assert.deepEqual(config.version_metadata, { binding: "VERSION_PORTE" });
  assert.deepEqual(config.r2_buckets, [
    { binding: "RECOPIES_EU", bucket_name: "megga-recopies-eu", jurisdiction: "eu" },
    { binding: "EXPORTS_EU", bucket_name: "megga-exports-eu", jurisdiction: "eu" },
  ]);
  assert.deepEqual(config.triggers, { crons: ["*/5 * * * *"] });
  // La clé publique des exports : la même que la porte, jamais la privée.
  const porte = JSON.parse(readFileSync(new URL("../../../porte/wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(config.vars.SAUVEGARDES_CLE_PUBLIQUE, porte.vars.SAUVEGARDES_CLE_PUBLIQUE);
  assert.doesNotMatch(texte, /BETTER_AUTH_SECRET"\s*:|CONSOLE_BASE_URL"\s*:|ADMIN_TOKEN"\s*:|postgres:\/\//); // aucun secret dans le fichier
});

test("la console n'est vérifiée qu'au démarrage, puis revérifiée après une panne", async () => {
  const { o, c, journal } = objet();
  for (let i = 0; i < 3; i++) assert.equal(await (await o.fetch(new Request("https://console.megga.ai/admin"))).text(), "console");
  assert.equal(journal.santes, 1);
  c.getTcpPort = () => ({ fetch: async () => { throw new Error("connexion refusée"); } });
  await muet(async () => estPageAttente(await o.fetch(new Request("https://console.megga.ai/admin"))));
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

test("l'aiguillage : une adresse encodée se trie comme sa forme décodée, sans boucle ni autre origine", () => {
  const env = { BETTER_AUTH_URL: "https://console.megga.ai", APP_URL: "https://app.megga.ai" };
  const vers = (url) => aiguiller(new Request(url), env)?.headers.get("location") ?? null;
  const cas = [
    ["https://console.megga.ai", "https://app.megga.ai", ["/clone%2Finscription", "/%63lone/inscription?x=1", "/%63lone/premiers-pas/metier", "/api%2Fclone/inscription", "/%61ccueil/four-seasons", "/api/%61ccueil/four-seasons"]],
    ["https://app.megga.ai", "https://console.megga.ai", ["/%61dmin/clients", "/admin%2Fclients", "/api/%61dmin/comptes", "/admin/invitation%2F..%2Fclients"]],
  ];
  for (const [depart, arrivee, chemins] of cas)
    for (const chemin of chemins) {
      assert.equal(vers(depart + chemin), arrivee + chemin, depart + chemin); // l'écriture reçue est gardée
      assert.equal(vers(arrivee + chemin), null, `${arrivee + chemin} : une seule redirection`);
    }
  // Une barre encodée en tête ne mène jamais hors des deux adresses.
  for (const chemin of ["/%2Fautre.example/clone", "/%5Cautre.example/admin", "//autre.example/clone"])
    for (const depart of ["https://console.megga.ai", "https://app.megga.ai"]) assert.equal(vers(depart + chemin), null, depart + chemin);
  // Un encodage invalide : la forme brute seule.
  assert.equal(vers("https://console.megga.ai/clone/%zz"), "https://app.megga.ai/clone/%zz");
  assert.equal(vers("https://console.megga.ai/%zz/clone"), null);
  // Ce qui reste ouvert le reste, un caractère encodé dans la suite du chemin compris.
  assert.equal(vers("https://app.megga.ai/admin/invitation/a%2Fb"), null);
  assert.equal(vers("https://app.megga.ai/%61dministration"), null);
});

test("la redirection passe avant le cache et avant le conteneur", async () => {
  let appels = 0;
  const env = {
    BETTER_AUTH_URL: "https://console.megga.ai",
    APP_URL: "https://app.megga.ai",
    CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => (appels++, new Response("console")) }) }) },
  };
  const r = await Worker.fetch(new Request("https://app.megga.ai/admin/clients"), env, {});
  assert.equal(r.status, 308);
  assert.equal(r.headers.get("location"), "https://console.megga.ai/admin/clients");
  assert.equal(appels, 0);
  assert.equal(await (await Worker.fetch(new Request("https://app.megga.ai/accueil/x"), env, {})).text(), "console");
  assert.equal(appels, 1);
});

// Sous-lot 26.1 : la règle de next.config.ts compare le chemin encodé, Next sert le fichier d'après le chemin décodé.
// Ce Worker pose la politique stricte sur toute image SVG (ou tout XML), quel que soit le chemin demandé.
test("une image SVG ou un XML, par n'importe quel chemin : ni script ni cadre ; le reste inchangé", async () => {
  const types = { "/logos%2Fgmail.svg": "image/svg+xml", "/%6cogos/gmail.svg": "image/svg+xml; charset=utf-8", "/x.xml": "application/xml", "/page": "text/html; charset=utf-8" };
  const env = {
    CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async (q) => new Response("<svg/>", { status: 200, headers: { "content-type": types[new URL(q.url).pathname], "content-security-policy": "default-src 'self'", "cache-control": "public" } }) }) }) },
  };
  for (const chemin of ["/logos%2Fgmail.svg", "/%6cogos/gmail.svg", "/x.xml"]) {
    const r = await Worker.fetch(new Request(`https://app.megga.ai${chemin}`), env, {});
    assert.equal(r.headers.get("content-security-policy"), POLITIQUE_SVG, chemin);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("cache-control"), "public");
    assert.equal(await r.text(), "<svg/>");
  }
  const page = await Worker.fetch(new Request("https://app.megga.ai/page"), env, {});
  assert.equal(page.headers.get("content-security-policy"), "default-src 'self'");
  // Sans type, rien ne change : la réponse est rendue telle quelle.
  const sans = new Response("x");
  sans.headers.delete("content-type");
  assert.equal(avecPolitiqueSvg(sans), sans);
});

test("le type d'un SVG ou d'un XML, jamais celui d'un document Word ; une politique de la route en bac à sable reste", () => {
  for (const t of ["image/svg+xml; charset=utf-8", "text/xml", "application/xml"]) assert.equal(TYPE_SVG_XML.test(t), true, t);
  assert.equal(TYPE_SVG_XML.test("application/vnd.openxmlformats-officedocument.wordprocessingml.document"), false);
  const word = new Response("x", { headers: { "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "content-security-policy": "default-src 'none'" } });
  assert.equal(avecPolitiqueSvg(word), word);
  const propre = "default-src 'none'; sandbox allow-downloads";
  const svg = avecPolitiqueSvg(new Response("<svg/>", { headers: { "content-type": "image/svg+xml", "content-security-policy": propre } }));
  assert.equal(svg.headers.get("content-security-policy"), propre);
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
});

test("les e-mails : l'adresse interne remise au conteneur et interceptée à chaque démarrage, seulement avec la liaison", async () => {
  const COURRIEL = { send: async () => {} };
  assert.equal(environnementConsole({ ...VARS, ...SECRETS }).COURRIEL_URL, undefined);
  assert.equal(environnementConsole({ ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" }).COURRIEL_URL, undefined);
  assert.equal(environnementConsole({ ...VARS, ...SECRETS, COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" }, { courriel: true }).COURRIEL_URL, "http://courriel.interne/envoyer");
  // Les interceptions des e-mails seulement : celles de la base (la réserve, les exports, le registre) ont leurs essais.
  const courriels = (j) => j.interceptions.filter(([hote]) => hote === HOTE_COURRIEL);
  const sans = objet();
  await sans.o.fetch(new Request("https://console.megga.ai/"));
  assert.deepEqual(courriels(sans.journal), []);
  const avec = objet({ env: { COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" } });
  await avec.o.fetch(new Request("https://console.megga.ai/"));
  assert.deepEqual(courriels(avec.journal), [[HOTE_COURRIEL, { courriel: { props: {} } }]]);
  assert.equal(avec.journal.starts[0].env.COURRIEL_URL, "http://courriel.interne/envoyer");
});

test("les e-mails ne coupent jamais la console : interception refusée, entrée absente, objet recréé sur un conteneur en marche", async () => {
  const COURRIEL = { send: async () => {} };
  const env = { COURRIEL, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" };
  const { lignes } = await muet(async () => {
    // L'interception échoue : la console répond quand même.
    const refusee = objet({ env });
    const intercepter = refusee.c.interceptOutboundHttp;
    refusee.c.interceptOutboundHttp = async (hote, cible) => {
      if (hote === HOTE_COURRIEL) throw new TypeError("refus");
      return intercepter(hote, cible);
    };
    assert.equal((await refusee.o.fetch(new Request("https://console.megga.ai/"))).status, 200);
    assert.equal(refusee.journal.requetes.length, 1);
    assert.equal(refusee.journal.starts[0].env.COURRIEL_URL, undefined); // pas d'adresse sans interception
    // Sans l'entrée CourrielSortant : pas d'adresse remise au conteneur, et une trace.
    const sansEntree = objet({ env });
    delete sansEntree.ctx.exports.CourrielSortant;
    await sansEntree.o.fetch(new Request("https://console.megga.ai/"));
    assert.equal(sansEntree.journal.starts[0].env.COURRIEL_URL, undefined);
    // Un objet recréé sur le conteneur déjà en marche : pas de seconde interception.
    const enMarche = objet({ env });
    enMarche.c.running = true;
    await enMarche.o.fetch(new Request("https://console.megga.ai/"));
    assert.deepEqual(enMarche.journal.interceptions.filter(([hote]) => hote === HOTE_COURRIEL), []);
  });
  // Les lignes du démarrage (porte/src/agent.js, demarrer) ne sont pas celles des e-mails.
  assert.deepEqual(lignes.filter((l) => !l.startsWith('{"evt":"demarrer')), ["courriels : interception impossible : TypeError", "courriels : l'entrée CourrielSortant manque"]);
});

test("un e-mail envoyé par la liaison, de l'adresse de MEGGA ; refusé s'il est mal formé, sans rien dire de son contenu", async () => {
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
  const { lignes } = await muet(async () => {
    assert.equal((await poster(bon, "/envoyer", refus)).status, 502);
    assert.equal((await poster(bon, "/envoyer", mal)).status, 502);
  });
  assert.deepEqual(lignes, ["courriel refusé : E_SENDER_NOT_VERIFIED", "courriel refusé : TypeError"]);
});

test("l'administration de la console ne prend aucun chemin de Next : aucune page ni route sous /admin/console", () => {
  const app = fileURLToPath(new URL("../../src/app", import.meta.url));
  // Les segments sous app/admin et app/api/admin, sans les groupes « (x) » (ils ne comptent pas dans l'adresse).
  const premiers = (dossier) => {
    const vus = new Set();
    const parcourir = (d) => {
      for (const n of readdirSync(d)) {
        if (!statSync(join(d, n)).isDirectory()) continue;
        if (/^\(.*\)$/.test(n)) parcourir(join(d, n));
        else vus.add(n);
      }
    };
    parcourir(dossier);
    return vus;
  };
  assert.ok(!premiers(join(app, "admin")).has("console"), "app/admin/console prendrait /admin/console");
  // Les routes internes que la console sert elle-même ne sont pas sous /admin : /interne/… (refusées depuis Internet).
  assert.ok(ConsoleConteneur.port === 3000);
});

test("un corps au-delà de la borne n'atteint jamais la console : 413 sur le poids annoncé, ou coupé pendant qu'il passe", async () => {
  assert.equal(borneDuCorps("/api/clone/inscription"), CORPS_MAX);
  assert.equal(borneDuCorps("/api/clone/messages"), CORPS_MAX_PIECES);
  assert.equal(borneDuCorps("/api/clone/agents/12/messages"), CORPS_MAX_PIECES);
  assert.equal(borneDuCorps("/api/clone/agents/12/messages/x"), CORPS_MAX);
  assert.equal(borneDuCorps("/api/clone/Messages"), CORPS_MAX);
  assert.equal(borneDuCorps("/api/clone%2Fmessages"), CORPS_MAX);
  assert.equal(borneDuCorps("/api/accueil/garage-essai/copilotkit"), CORPS_MAX_FIL);
  assert.equal(borneDuCorps("/api/accueil/garage-essai/copilotkit/agent/x/run"), CORPS_MAX_FIL);
  assert.equal(borneDuCorps("/api/copilotkit"), CORPS_MAX_FIL);
  assert.equal(borneDuCorps("/api/accueil/garage-essai/copilotkitx"), CORPS_MAX);
  const { o, journal } = objet();
  const poster = (chemin, init) => o.fetch(new Request(`https://app.megga.ai${chemin}`, { method: "POST", ...init }));
  // Le poids annoncé : refusé sans rien lire, y compris un poids illisible.
  for (const annonce of [String(CORPS_MAX + 1), "-1", "1e9", "beaucoup"]) {
    const r = await poster("/api/clone/apple", { body: "{}", headers: { "content-length": annonce } });
    assert.equal(r.status, 413);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.equal(journal.requetes.length, 0);
  // Juste sous la borne, annoncé ou non : transmis tel quel.
  const juste = "x".repeat(CORPS_MAX);
  assert.equal((await poster("/api/clone/apple", { body: juste, headers: { "content-length": String(CORPS_MAX) } })).status, 200);
  assert.equal((await poster("/api/clone/apple", { body: juste })).status, 200);
  assert.deepEqual(journal.requetes.map((q) => q.corps.length), [CORPS_MAX, CORPS_MAX]);
  // Sans poids annoncé et au-delà : coupé à la borne, 413, et la console n'est pas tenue pour en panne.
  const trop = await poster("/api/clone/apple", { body: `${juste}x` });
  assert.equal(trop.status, 413);
  assert.equal(journal.requetes.length, 2);
  assert.equal((await o.fetch(new Request("https://app.megga.ai/clone"))).status, 200);
  // Un message du clone et ses pièces ont leur propre borne.
  assert.equal((await poster("/api/clone/messages", { body: `${juste}x` })).status, 200);
  assert.equal((await poster("/api/clone/messages", { body: "{}", headers: { "content-length": String(CORPS_MAX_PIECES + 1) } })).status, 413);
});
