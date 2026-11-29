// L'arrêt doux, le gel, le démarrage d'une cellule de l'option B et les routes de la base
// (docs/base-cloudflare/README.md, sections 5.2 à 5.6).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentEurope, Atelier, jetonInterne } from "../src/agent.js";
import { RefusAnnuaire, clientParId, inscrire, inscrireIncarnation } from "../src/annuaire.js";
import { arreterEnDouceur } from "../src/arret.js";
import { recevoir } from "../src/index.js";

// Un faux conteneur : il s'arrête de lui-même après SIGTERM (ou jamais, pour l'essai du dernier recours).
function conteneur({ running = true, sourd = false, refuseSignal = false } = {}) {
  const journal = [];
  const c = {
    running,
    start: (o) => {
      journal.push(["start", o]);
      c.running = true;
    },
    signal: async (n) => {
      if (refuseSignal) throw new Error("signal refusé");
      journal.push(["signal", n]);
      if (!sourd) c.running = false;
    },
    destroy: async () => {
      journal.push(["destroy"]);
      c.running = false;
    },
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u, o = {}) => {
        const url = typeof u === "string" ? u : u.url;
        journal.push(["conteneur", new URL(url).pathname]);
        if (new URL(url).pathname === "/interne/rappels") return Response.json({ prochain: null });
        return new Response("ok");
      },
    }),
  };
  return { c, journal };
}

function objet({ classe = AgentEurope, nom = "essai", env = {}, ...options } = {}) {
  const { c, journal } = conteneur(options);
  const stock = new Map();
  let alarme = null;
  const attentes = [];
  const ctx = {
    id: { name: nom, toString: () => "f".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: (p) => attentes.push(p),
    storage: {
      getAlarm: async () => alarme,
      setAlarm: async (t) => void (alarme = t),
      get: async (k) => structuredClone(stock.get(k)),
      put: async (k, v) => void stock.set(k, structuredClone(v)),
      delete: async (k) => stock.delete(k),
      // Comme le stockage d'un objet : lister par préfixe (le registre d'effacements, phase 3).
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }) },
  };
  // Le seau des recopies, vide : aucun dossier d'un propriétaire avant sa première incarnation.
  const seau = { cles: [], list: async ({ prefix }) => ({ objects: seau.cles.filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
  const a = new classe(ctx, { ADMIN_TOKEN: "admin", RECOPIES_EU: seau, ...env });
  return { a, c, journal, stock, alarme: () => alarme, attentes, seau };
}

const horloge = () => {
  const h = { t: 0 };
  return { maintenant: () => h.t, attendre: async (ms) => void (h.t += ms), h };
};

test("l'arrêt doux : vider, SIGTERM, l'attente ; jamais destroy() quand le conteneur s'arrête", async () => {
  const { c, journal } = conteneur();
  const vides = [];
  const r = await arreterEnDouceur(c, { vider: async () => vides.push(1), ...horloge() });
  assert.deepEqual(vides, [1]);
  assert.deepEqual(journal, [["signal", 15]]);
  assert.equal(r.doux, true);
  assert.deepEqual(await arreterEnDouceur(c, {}), { tournait: false });
});

test("l'arrêt doux : un conteneur qui ne s'arrête pas, ou qui refuse le signal, reçoit destroy() avec une alerte", async () => {
  for (const options of [{ sourd: true }, { refuseSignal: true }]) {
    const { c, journal } = conteneur(options);
    const alertes = [];
    const r = await arreterEnDouceur(c, { attenteMs: 2000, alerter: async (q, m) => alertes.push([q, m]), ...horloge() });
    assert.equal(r.doux, false);
    assert.equal(journal.at(-1)[0], "destroy");
    assert.equal(alertes.length, 1);
    assert.match(alertes[0][1], /destroy\(\) de dernier recours/);
  }
  // Un conteneur qui ne répond plus à /interne/vider reçoit SIGTERM quand même.
  const { c, journal } = conteneur();
  await arreterEnDouceur(c, { vider: async () => { throw new Error("injoignable"); }, ...horloge() });
  assert.deepEqual(journal, [["signal", 15]]);
});

test("le redémarrage d'un client à l'alarme : les tours vidés, SIGTERM, plus de destroy()", async () => {
  const o = objet();
  o.stock.set("secrets", { DATABASE_URL: "postgresql://x" });
  o.a.demarrer = async () => {};
  assert.equal(await o.a.redemarrer(), true);
  await o.a.alarm();
  const etapes = o.journal.map((j) => j[1] === undefined ? j[0] : `${j[0]} ${j[1]}`);
  assert.deepEqual(etapes.slice(0, 2), ["conteneur /interne/vider", "signal 15"]);
  assert.ok(!etapes.includes("destroy"));
});

test("le gel : webhooks gardés même conteneur allumé, autres routes en 503, alarme sans réveil, dégel rejoué", async () => {
  const o = objet();
  o.a.demarrer = async () => {
    throw new Error("ne doit pas démarrer");
  };
  const { gel, arret } = await o.a.geler("bascule");
  assert.equal(gel.raison, "bascule");
  assert.equal(arret.doux, true);
  assert.deepEqual(o.journal.slice(0, 2).map((j) => `${j[0]} ${j[1]}`), ["conteneur /interne/vider", "signal 15"]);
  // Un webhook pendant le gel, alors qu'un conteneur (de migration, par exemple) tourne : gardé, jamais transmis.
  o.c.running = true;
  const n = o.journal.length;
  const r = await o.a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: '{"x":1}', headers: { "x-hub-signature-256": "sha256=ab" } }));
  assert.equal(r.status, 202);
  assert.equal(o.journal.length, n, "rien n'est transmis au conteneur");
  assert.equal(await o.a.webhooksGardes(), 1);
  assert.equal(o.stock.get("gel_webhook_0").corps, '{"x":1}');
  // Les autres routes : 503 avec un délai.
  const api = await o.a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(api.status, 503);
  assert.equal(api.headers.get("retry-after"), "60");
  // L'alarme se repose sans réveiller.
  await o.a.alarm();
  assert.ok(o.alarme() > Date.now() + 200_000);
  assert.equal(o.journal.length, n);
  // Le dégel : le service repart à l'alarme, et le webhook gardé est rejoué.
  o.a.demarrer = async () => {};
  assert.deepEqual(await o.a.degeler(), { degele: true });
  assert.ok(o.alarme() <= Date.now());
  await o.a.alarm();
  assert.ok(o.journal.some((j) => j[0] === "conteneur" && j[1] === "/whatsapp"));
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.equal(o.stock.has("gel_webhook_0"), false);
});

test("une cellule sur Neon démarre comme avant ; passée à l'option B, avec sa base locale et la réserve", async () => {
  const annuaire = { incarnation: null, ecrites: [] };
  const D1 = {
    prepare: (sql) => ({
      bind: (...v) => ({
        first: async () => (sql.includes("SELECT incarnation") ? { incarnation: annuaire.incarnation } : { id: "essai", zone: "europe", config: '{"id":"essai"}' }),
        run: async () => {
          annuaire.ecrites.push(v);
          if (annuaire.incarnation === null || annuaire.incarnation === v[0]) {
            annuaire.incarnation = v[0];
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      }),
    }),
  };
  const neon = objet({ env: { ANNUAIRE: D1 }, running: false });
  neon.stock.set("secrets", { DATABASE_URL: "postgresql://neon" });
  await neon.a.demarrer();
  const [, o1] = neon.journal.find((j) => j[0] === "start");
  assert.equal(o1.env.DATABASE_URL, "postgresql://neon");
  assert.equal("MEGGA_RECOPIE" in o1.env, false);
  assert.equal(neon.journal.some((j) => j[0] === "interception"), false);

  const b = objet({ env: { ANNUAIRE: D1 }, running: false });
  b.stock.set("secrets", { DATABASE_URL_NEON: "postgresql://neon-garde" });
  await b.a.recopie().activer();
  await b.a.demarrer();
  const [, o2] = b.journal.find((j) => j[0] === "start");
  assert.equal(o2.env.MEGGA_RECOPIE, "1");
  assert.equal(o2.env.DATABASE_URL, "sqlite:////data/base.db");
  assert.equal("DATABASE_URL_NEON" in o2.env, false, "l'adresse Neon n'est jamais remise au service normal");
  const [, hote, cible] = b.journal.find((j) => j[0] === "interception");
  assert.equal(hote, "r2.megga.internal");
  const p = cible.reserve;
  assert.equal(p.famille, "clients");
  assert.equal(p.juridiction, "eu");
  assert.equal(p.identifiant, "essai");
  assert.equal(p.dossier, `clients/essai/${annuaire.incarnation}`);
  assert.match(p.bail, /^[0-9a-f]{32}$/);
  assert.match(p.secret, /^[0-9a-f]{32}$/);
  assert.equal(p.lignee, 1);
  // Le démarrage suivant : un bail neuf, la même incarnation, rien de réinscrit.
  b.c.running = false;
  await b.a.demarrer();
  const p2 = b.journal.filter((j) => j[0] === "interception").at(-1)[2].reserve;
  assert.notEqual(p2.bail, p.bail);
  assert.equal(p2.incarnation, p.incarnation);
  assert.equal(annuaire.ecrites.length, 1);
  // Un client recréé (l'annuaire vide) : refus, jamais une base vide.
  annuaire.incarnation = null;
  b.c.running = false;
  await assert.rejects(() => b.a.demarrer(), /incarnation absente/);
});

test("l'atelier : famille « atelier », sans annuaire", async () => {
  const o = objet({ classe: Atelier, nom: "megga", running: false, env: { PORTE_URL: "https://porte" } });
  await o.a.recopie().activer();
  await o.a.demarrer();
  const p = o.journal.find((j) => j[0] === "interception")[2].reserve;
  assert.equal(p.famille, "atelier");
  assert.equal(p.dossier.startsWith("atelier/megga/"), true);
});

test("les routes de la base : jeton, version de l'objet vérifiée avant le gel", async () => {
  const appels = [];
  const versionObjet = { porte: "v1" };
  const agent = {
    base: async () => ({ gel: null }),
    versions: async () => versionObjet,
    geler: async (raison) => (appels.push(["geler", raison]), { gel: { raison } }),
    degeler: async () => (appels.push(["degeler"]), { degele: true }),
  };
  const D1 = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "essai", zone: "europe", config: "{}" }) }) }) };
  const env = {
    ADMIN_TOKEN: "admin",
    ANNUAIRE: D1,
    VERSION_PORTE: { id: "v2" },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => agent }) },
  };
  const envoyer = (chemin, methode = "POST", jeton = "admin", corps) =>
    recevoir(new Request(`https://porte/admin/${chemin}`, { method: methode, headers: { authorization: `Bearer ${jeton}` }, body: corps }), env);
  assert.equal((await envoyer("clients/essai/base/geler", "POST", "faux")).status, 401);
  const r = await envoyer("clients/essai/base/geler", "POST", "admin", '{"raison":"essai"}');
  assert.equal(r.status, 409, "l'objet a encore l'ancien code");
  assert.deepEqual(appels, []);
  versionObjet.porte = "v2";
  assert.equal((await envoyer("clients/essai/base/geler", "POST", "admin", '{"raison":"essai"}')).status, 200);
  assert.equal((await envoyer("clients/essai/base/degeler")).status, 200);
  assert.deepEqual(appels, [["geler", "essai"], ["degeler"]]);
  assert.equal((await envoyer("clients/essai/base", "GET")).status, 200);
  assert.equal((await envoyer("clients/essai/base/geler", "GET")).status, 405);
});

test("les identifiants réservés et l'incarnation dans l'annuaire", async () => {
  const D1 = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "megga", zone: "europe", config: "{}" }), run: async () => ({ meta: { changes: 0 } }) }) }) };
  for (const id of ["megga", "atelier", "console", "neon"]) {
    assert.equal(await clientParId(D1, id), null);
    await assert.rejects(() => inscrire(D1, id, { version: 1, config: { id, zone: "europe", whatsapp: null } }), RefusAnnuaire);
  }
  await assert.rejects(() => inscrireIncarnation(D1, "essai", "a".repeat(32)), /une autre/);
  await assert.rejects(() => inscrireIncarnation(D1, "essai", "pas-hexa"), /incarnation/);
});

test("le jeton interne de l'arrêt doux est celui du client", async () => {
  const o = objet();
  const vus = [];
  o.c.getTcpPort = () => ({ fetch: async (_u, opt) => (vus.push(opt.headers["x-megga-interne"]), new Response("ok")) });
  await o.a.vider();
  assert.deepEqual(vus, [await jetonInterne("admin", "essai")]);
});

test("un refus de l'amorce : alerté, le conteneur arrêté en douceur, un bail neuf au démarrage suivant", async () => {
  const o = objet({ classe: Atelier, nom: "megga", running: false, env: { PORTE_URL: "https://porte" } });
  await o.a.recopie().activer();
  let sante = { status: 503, corps: { ok: false, etat: "refus", raison: "réserve muette (aucune réponse)" } };
  o.c.getTcpPort = () => ({
    fetch: async (u) => {
      const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
      o.journal.push(["conteneur", chemin]);
      if (chemin === "/sante") return Response.json(sante.corps, { status: sante.status });
      return new Response("ok");
    },
  });
  await assert.rejects(() => o.a.demarrer(), /refus de l'amorce : réserve muette/);
  assert.equal(o.c.running, false, "aucune base ouverte : le conteneur est arrêté");
  // Le prochain essai attend (une minute après le premier refus) : pas de restauration à chaque requête.
  await assert.rejects(() => o.a.demarrer(), /nouvel essai après/);
  o.stock.set("refus", { ...o.stock.get("refus"), jusqua: 0 });
  assert.ok(o.journal.some((j) => j[0] === "signal"));
  const alertes = o.stock.get("alertes");
  assert.equal(alertes.at(-1).quoi, "refus");
  const premier = o.journal.filter((j) => j[0] === "interception").at(-1)[2].reserve.bail;
  sante = { status: 200, corps: { ok: true } };
  await o.a.demarrer();
  const second = o.journal.filter((j) => j[0] === "interception").at(-1)[2].reserve.bail;
  assert.notEqual(second, premier, "un bail neuf, donc un secret neuf");
});

test("le gel ne rend jamais « fait » avec un conteneur qui démarre (revue, constat 2)", async () => {
  const o = objet({ running: false, env: { ANNUAIRE: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "essai", zone: "europe", config: "{}" }) }) }) } } });
  o.stock.set("secrets", { DATABASE_URL: "postgresql://neon" });
  let lacher;
  const retenue = new Promise((r) => (lacher = r));
  const environnement = o.a.environnement.bind(o.a);
  o.a.environnement = async () => {
    await retenue; // le démarrage attend l'annuaire quand le gel arrive
    return environnement();
  };
  const demarrage = o.a.pret().catch((e) => e);
  await new Promise((r) => setTimeout(r, 0));
  const gel = o.a.geler("bascule");
  lacher();
  const { arret } = await gel;
  const issue = await demarrage;
  assert.match(String(issue?.message ?? issue), /gelée/);
  assert.equal(o.c.running, false, "rien n'a démarré");
  assert.equal(arret.tournait, false);
});

test("le gel au plafond : 503, et Meta renvoie ; une alerte à 100 gardés", async () => {
  const o = objet();
  await o.a.geler("bascule");
  for (let i = 0; i < 100; i++) await o.a.garderWebhookGel(`{"n":${i}}`, "s");
  assert.equal((o.stock.get("alertes") ?? []).filter((a) => a.quoi === "webhooks").length, 1);
  o.stock.set("gel_webhooks_n", 5000);
  const r = await o.a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: "{}" }));
  assert.equal(r.status, 503);
});

test("une recopie existe déjà alors que l'objet n'a pas d'incarnation : refus, jamais une base vide (revue, constat 4)", async () => {
  const o = objet({ classe: Atelier, nom: "megga", running: false, env: { PORTE_URL: "https://porte" } });
  o.seau.cles.push(`atelier/megga/${"a".repeat(32)}/1/0000/${"0".repeat(15)}1-${"0".repeat(15)}1.ltx`);
  await o.a.recopie().activer();
  await assert.rejects(() => o.a.demarrer(), /intervention requise/);
  assert.equal(o.c.running, false);
  assert.equal(o.stock.get("alertes").at(-1).quoi, "recopie_incarnation");
});

test("les alertes de la base ne se résolvent pas seules : une personne les acquitte (revue, constat 8)", async () => {
  const o = objet({ classe: Atelier, nom: "megga", env: { PORTE_URL: "https://porte" } });
  await o.a.noterAlerte("arret", "destroy() de dernier recours");
  await o.a.noterAlerte("transmission", "passagère");
  await o.a.resoudreAlertes();
  const [arret, transmission] = o.stock.get("alertes");
  assert.equal(arret.resolue, null);
  assert.ok(transmission.resolue);
  assert.deepEqual(await o.a.acquitter(), { acquittees: 1 });
  assert.ok(o.stock.get("alertes")[0].acquittee);
});

// Le rejeu des webhooks gardés (relecture des phases 1 à 3, I2 et I3). `repondre(corps)` : la réponse du noyau.
function rejeu(o, repondre) {
  const vus = [];
  o.c.running = true;
  o.c.getTcpPort = () => ({
    fetch: async (u, opts = {}) => {
      vus.push(opts.body);
      return repondre(opts.body, vus.length);
    },
  });
  return vus;
}
const alertesWebhooks = (o) => (o.stock.get("alertes") ?? []).filter((a) => a.quoi === "webhooks" && !a.resolue).map((a) => a.message);

test("un gel revenu pendant le rejeu : le rejeu s'arrête, et le webhook gardé pendant lui n'est ni perdu ni écrasé (relecture, I2)", async () => {
  const o = objet();
  for (const n of [0, 1, 2]) await o.a.garderWebhookGel(`{"n":${n}}`, "s");
  const vus = rejeu(o, async (corps, appels) => {
    if (appels === 1) {
      // Pendant le rejeu du premier : la cellule est gelée de nouveau, et Meta envoie un webhook.
      o.stock.set("gel", { depuis: Date.now(), raison: "essai", restauration: false });
      const r = await o.a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: '{"n":3}', headers: { "x-hub-signature-256": "s" } }));
      assert.equal(r.status, 202);
    }
    return new Response("ok");
  });
  await o.a.rejouerWebhooks("jeton");
  assert.equal(await o.a.webhooksGardes(), 3, "le webhook gardé pendant le rejeu compte encore, avec les deux pas encore rejoués");
  assert.deepEqual(vus, ['{"n":0}'], "sous le gel revenu, plus rien ne part au conteneur");
  // Un autre webhook sous ce gel : il ne prend la place d'aucun.
  await o.a.garderWebhookGel('{"n":4}', "s");
  // Au dégel, tout est rejoué, dans l'ordre.
  o.stock.delete("gel");
  await o.a.rejouerWebhooks("jeton");
  assert.deepEqual(vus, [0, 1, 2, 3, 4].map((n) => `{"n":${n}}`));
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.ok(![...o.stock.keys()].some((k) => /^gel_webhook_\d+$/.test(k)), "aucun webhook orphelin");
});

test("un webhook du gel que le noyau refuse ne retient ni les suivants ni la liste ordinaire ; il part avec une alerte à acquitter (relecture, I3)", async () => {
  const o = objet();
  for (const nom of ["avant", "refusé", "après"]) await o.a.garderWebhookGel(`{"gel":"${nom}"}`, "s");
  await o.a.garderWebhook('{"ordinaire":1}', "s", Date.now());
  const vus = rejeu(o, async (corps) => (corps.includes("refusé") ? new Response("signature", { status: 401 }) : new Response("ok")));
  await o.a.rejouerWebhooks("jeton");
  assert.deepEqual(vus, ['{"gel":"avant"}', '{"gel":"refusé"}', '{"gel":"après"}', '{"ordinaire":1}']);
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.equal(alertesWebhooks(o).length, 1);
  assert.match(alertesWebhooks(o)[0], /1 webhook\(s\) gardé\(s\) refusé\(s\) par le noyau \(statut 401\)/);
  await o.a.resoudreAlertes();
  assert.equal(alertesWebhooks(o).length, 1, "l'alerte reste jusqu'à son acquittement");
  // De même dans la liste ordinaire.
  await o.a.garderWebhook('{"ordinaire":"refusé"}', "s", Date.now());
  await o.a.garderWebhook('{"ordinaire":2}', "s", Date.now());
  await o.a.rejouerWebhooks("jeton");
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.equal(alertesWebhooks(o).length, 2);
});

test("un webhook du gel en erreur passagère : réessayé en tête, la liste ordinaire passe ; retiré avec une alerte après cinq essais ; jamais si le conteneur est muet (relecture, I3)", async () => {
  const o = objet();
  for (const nom of ["poison", "après"]) await o.a.garderWebhookGel(`{"gel":"${nom}"}`, "s");
  await o.a.garderWebhook('{"ordinaire":1}', "s", Date.now());
  const vus = rejeu(o, async (corps) => (corps.includes("poison") ? new Response("exception", { status: 500 }) : new Response("ok")));
  // Quatre alarmes : le webhook reste en tête, celui d'après l'attend (l'ordre) ; la liste ordinaire est passée dès la première.
  for (let i = 0; i < 4; i++) await assert.rejects(o.a.rejouerWebhooks("jeton"), /2 webhook\(s\) du gel pas encore rejoué/);
  assert.deepEqual(vus, ['{"gel":"poison"}', '{"ordinaire":1}', '{"gel":"poison"}', '{"gel":"poison"}', '{"gel":"poison"}']);
  assert.equal(await o.a.webhooksGardes(), 2);
  assert.deepEqual(alertesWebhooks(o), []);
  // La cinquième : retiré, avec une alerte ; le suivant part.
  await o.a.rejouerWebhooks("jeton");
  assert.deepEqual(vus.slice(-2), ['{"gel":"poison"}', '{"gel":"après"}']);
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.match(alertesWebhooks(o)[0], /refusé\(s\) par le noyau \(statut 500\)/);
  // Un conteneur qui ne répond pas n'use aucun essai : rien n'est retiré, et la liste ordinaire attend aussi.
  const muet = objet();
  await muet.a.garderWebhookGel('{"gel":1}', "s");
  await muet.a.garderWebhook('{"ordinaire":1}', "s", Date.now());
  const essais = rejeu(muet, async () => {
    throw new Error("le conteneur ne répond pas");
  });
  for (let i = 0; i < 8; i++) await assert.rejects(muet.a.rejouerWebhooks("jeton"), /1 webhook\(s\) du gel pas encore rejoué/);
  assert.equal(essais.length, 8);
  assert.equal(await muet.a.webhooksGardes(), 2);
  assert.deepEqual(alertesWebhooks(muet), []);
});
