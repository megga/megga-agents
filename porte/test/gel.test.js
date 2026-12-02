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
  // Le démarrage suivant (après un arrêt doux : son bail retiré, rien à attendre) : un bail neuf, la même incarnation,
  // rien de réinscrit.
  await b.a.arreterEnDouceur("essai");
  await b.a.demarrer();
  const p2 = b.journal.filter((j) => j[0] === "interception").at(-1)[2].reserve;
  assert.notEqual(p2.bail, p.bail);
  assert.equal(p2.incarnation, p.incarnation);
  assert.equal(annuaire.ecrites.length, 1);
  // Un client recréé (l'annuaire vide) : refus, jamais une base vide.
  annuaire.incarnation = null;
  await b.a.arreterEnDouceur("essai");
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
  // Le démarrage lit le gel une dernière fois (rien), puis il est retenu juste avant start() : le gel arrive à ce moment.
  let lacher;
  const retenue = new Promise((r) => (lacher = r));
  let retenu;
  const justeAvant = new Promise((r) => (retenu = r));
  let lectures = 0;
  const lire = o.a.ctx.storage.get;
  o.a.ctx.storage.get = async (k) => {
    const v = await lire(k);
    if (k === "gel" && ++lectures === 2) {
      retenu();
      await retenue;
    }
    return v;
  };
  const demarrage = o.a.pret();
  await justeAvant;
  let rendu = false;
  const gel = o.a.geler("bascule").finally(() => (rendu = true));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rendu, false, "le gel attend le démarrage en cours avant de rendre « fait »");
  lacher();
  const { arret } = await gel;
  await demarrage;
  // Le conteneur a démarré pendant l'appel du gel, qui l'a arrêté avant de rendre la main.
  assert.deepEqual(o.journal.filter((j) => ["start", "signal"].includes(j[0])).map((j) => j[0]), ["start", "signal"]);
  assert.equal(arret.tournait, true);
  assert.equal(o.c.running, false, "aucun conteneur ne tourne quand le gel rend « fait »");
});

test("un démarrage qui attend encore l'annuaire quand le gel arrive échoue sur le gel : rien ne démarre", async () => {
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

test("le gel au plafond : l'objet refuse le webhook (503) sans le garder, et l'alerte le dit perdu ; une alerte à 100 gardés", async () => {
  const o = objet();
  await o.a.geler("bascule");
  const alertes = () => (o.stock.get("alertes") ?? []).filter((a) => a.quoi === "webhooks").map((a) => a.message);
  for (let i = 0; i < 100; i++) await o.a.garderWebhookGel(`{"n":${i}}`, "s");
  assert.deepEqual(alertes(), ["gel : 100 webhooks gardés"]);
  o.stock.set("gel_webhooks_n", 5000);
  const r = await o.a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: "{}" }));
  assert.equal(r.status, 503);
  // Rien n'est gardé au-delà du plafond. La porte a déjà répondu à Meta, qui ne renvoie pas ce webhook (plan, R35) :
  // seule l'alerte en garde la trace.
  assert.equal(o.stock.get("gel_webhooks_n"), 5000);
  assert.equal(o.stock.has("gel_webhook_5000"), false);
  assert.deepEqual(alertes().slice(1), ["gel : 5000 webhooks gardés, les suivants sont perdus"]);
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

// Les gardes du démarrage et de l'arrêt qu'aucun essai ne tenait (relecture des phases 1 à 3, les mineurs).

test("une cellule gelée ne démarre pas, et son démarrage ne touche à rien : ni l'annuaire, ni l'incarnation, ni un bail", async () => {
  const lus = [];
  const ligne = async (sql) => (lus.push(sql), { id: "essai", zone: "europe", config: '{"id":"essai"}', incarnation: null });
  const D1 = { prepare: (sql) => ({ bind: () => ({ first: () => ligne(sql), run: async () => (lus.push(sql), { meta: { changes: 1 } }) }) }) };
  const o = objet({ env: { ANNUAIRE: D1 }, running: false });
  await o.a.recopie().activer();
  o.stock.set("gel", { depuis: Date.now(), raison: "essai", restauration: false });
  await assert.rejects(() => o.a.demarrer(), /gelée/);
  assert.deepEqual(lus, [], "l'annuaire n'est pas consulté");
  const e = await o.a.recopie().charger();
  assert.deepEqual([e.incarnation, e.bail, e.retires], [null, null, []]);
  assert.deepEqual(o.journal, []);
});

test("sous l'option B, un gel arrivé pendant l'attente du bail : rien ne démarre, et le bail tiré est retiré", async () => {
  const o = objet({ classe: Atelier, nom: "megga", running: false, env: { PORTE_URL: "https://porte" } });
  const r = o.a.recopie();
  await r.activer();
  const tirer = r.nouveauBail.bind(r);
  r.nouveauBail = async (...a) => {
    const bail = await tirer(...a);
    // Pendant l'attente des écritures de l'ancien titulaire, une personne gèle la cellule.
    o.stock.set("gel", { depuis: Date.now(), raison: "essai", restauration: false });
    return bail;
  };
  await assert.rejects(() => o.a.demarrer(), /gelée/);
  assert.equal(o.journal.some((j) => j[0] === "start" || j[0] === "interception"), false, "rien ne démarre");
  const e = await r.charger();
  assert.equal(e.bail, null, "le bail tiré ne reste pas");
  assert.equal(e.retires.length, 1, "il est retiré : la réserve le refuse");
});

test("sous l'option B, l'arrêt doux retire le bail une fois le conteneur arrêté, pas avant sa dernière recopie", async () => {
  const o = objet({ classe: Atelier, nom: "megga", running: false, env: { PORTE_URL: "https://porte" } });
  const r = o.a.recopie();
  await r.activer();
  await o.a.demarrer();
  const bail = (await r.charger()).bail.id;
  const signal = o.c.signal;
  let pendant = null;
  o.c.signal = async (n) => {
    pendant = r.bailValide(bail); // sous SIGTERM, Litestream fait sa dernière recopie : son bail vaut encore
    return signal(n);
  };
  const arret = await o.a.arreterEnDouceur("essai");
  assert.equal(arret.doux, true);
  assert.equal(pendant, true);
  assert.equal(r.bailValide(bail), false, "retiré une fois le conteneur arrêté");
  assert.deepEqual((await r.charger()).retires.map((x) => x.id), [bail]);
});

test("un démarrage attend la fin d'un arrêt doux en cours, puis relance : jamais « prêt » sur un conteneur qui s'arrête", async () => {
  const o = objet({ classe: Atelier, nom: "megga", env: { PORTE_URL: "https://porte" } });
  o.stock.set("secrets", { DATABASE_URL: "postgresql://x" });
  let lacher;
  const retenue = new Promise((f) => (lacher = f));
  o.c.signal = async (n) => {
    await retenue; // le conteneur met du temps à s'arrêter
    o.journal.push(["signal", n]);
    o.c.running = false;
  };
  const arret = o.a.arreterEnDouceur("essai");
  let pret = false;
  const demarrage = o.a.pret().then(() => (pret = true));
  await new Promise((f) => setTimeout(f, 10));
  assert.equal(pret, false, "pas prêt tant que l'arrêt est en cours");
  lacher();
  await demarrage;
  await arret;
  assert.deepEqual(o.journal.filter((j) => ["signal", "start"].includes(j[0])).map((j) => j[0]), ["signal", "start"]);
  assert.equal(o.c.running, true, "prêt : le conteneur relancé tourne");
});

test("un refus commun à tous les webhooks gardés n'en retire aucun : il faut qu'un autre passe pour retirer un refusé (relecture de la phase 4)", async () => {
  const o = objet();
  for (let n = 0; n < 30; n++) await o.a.garderWebhookGel(`{"gel":${n}}`, "s");
  for (let n = 0; n < 5; n++) await o.a.garderWebhook(`{"ordinaire":${n}}`, "s", Date.now());
  // Le secret de Meta changé pendant le gel : le noyau refuse toutes les signatures gardées (401).
  let secretRepare = false;
  const vus = rejeu(o, async () => (secretRepare ? new Response("ok") : new Response("signature", { status: 401 })));
  await assert.rejects(o.a.rejouerWebhooks("jeton"));
  assert.equal(await o.a.webhooksGardes(), 35, "rien n'est retiré");
  const gel = vus.filter((x) => x.includes('"gel"')).length;
  assert.ok(gel <= 11, `le rejeu du gel s'arrête après une suite de refus (${gel} appels)`);
  assert.equal(vus.filter((x) => x.includes('"ordinaire"')).length, 5, "la liste ordinaire a sa propre suite : elle est tentée (I3)");
  assert.ok(alertesWebhooks(o).some((m) => /sans qu'aucun autre passe : gardés/.test(m)), alertesWebhooks(o).join(" | "));
  // Le secret reposé : tout passe, dans l'ordre.
  secretRepare = true;
  vus.length = 0;
  await o.a.rejouerWebhooks("jeton");
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.deepEqual(vus.slice(0, 2), ['{"gel":0}', '{"gel":1}']);
  assert.equal(vus.length, 35);
});

// La signature d'un webhook de Meta, comme Meta la calcule (HMAC-SHA256 du corps avec le secret de l'application).
async function signer(corps, secret) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(corps)));
  return `sha256=${[...h].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

test("une rotation du secret de Meta pendant un gel : les webhooks signés avec l'ancien sont retirés sans bloquer les suivants (relecture de la phase 4)", async () => {
  const o = objet({ env: { META_APP_SECRET: "nouveau-secret" } });
  // Douze webhooks reçus avant la rotation (signés avec l'ancien secret), puis quatre après, sous le même gel.
  for (let n = 0; n < 12; n++) await o.a.garderWebhookGel(`{"ancien":${n}}`, await signer(`{"ancien":${n}}`, "ancien-secret"));
  for (let n = 0; n < 4; n++) await o.a.garderWebhookGel(`{"nouveau":${n}}`, await signer(`{"nouveau":${n}}`, "nouveau-secret"));
  await o.a.garderWebhook('{"ordinaire":0}', await signer('{"ordinaire":0}', "nouveau-secret"), Date.now());
  const vus = rejeu(o, async (corps) => (corps.includes("ancien") ? new Response("signature", { status: 401 }) : new Response("ok")));
  await o.a.rejouerWebhooks("jeton");
  assert.deepEqual(vus, [0, 1, 2, 3].map((n) => `{"nouveau":${n}}`).concat(['{"ordinaire":0}']), "les anciens ne partent pas au noyau ; les nouveaux, dans l'ordre");
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.ok(![...o.stock.keys()].some((k) => /^gel_webhook_\d+$/.test(k)), "aucun webhook orphelin");
  assert.ok(alertesWebhooks(o).some((m) => /12 webhook\(s\) gardé\(s\) signé\(s\) avec un ancien secret de Meta/.test(m)), alertesWebhooks(o).join(" | "));
});

test("les refus mis de côté : retirés à la première acceptation, la suite remise à zéro ; le début ne passe jamais un webhook de côté (relecture de la phase 4)", async () => {
  const o = objet();
  // Neuf refusés, un accepté, neuf refusés, un accepté : tout passe (la suite repart de zéro après chaque preuve).
  const motif = [...Array(9).fill("r"), "a", ...Array(9).fill("r"), "a"];
  for (const [n, x] of motif.entries()) await o.a.garderWebhookGel(`{"n":${n},"x":"${x}"}`, "s");
  rejeu(o, async (corps) => (corps.includes('"r"') ? new Response("signature", { status: 401 }) : new Response("ok")));
  await o.a.rejouerWebhooks("jeton");
  assert.equal(await o.a.webhooksGardes(), 0);
  assert.ok(![...o.stock.keys()].some((k) => /^gel_webhook_\d+$/.test(k)), "les refusés prouvés sont bien retirés du stockage");
  // Seulement des refusés au gel, aucune liste ordinaire : gardés, une alerte, et l'appel lève (l'alarme se repose).
  const p = objet();
  for (let n = 0; n < 3; n++) await p.a.garderWebhookGel(`{"n":${n}}`, "s");
  rejeu(p, async () => new Response("pas de WhatsApp", { status: 404 }));
  await assert.rejects(p.a.rejouerWebhooksGel("jeton", { attente: [], suite: 10, statut: 0 }), "un arrêt sur une suite de refus lève");
  await assert.rejects(p.a.rejouerWebhooks("jeton"));
  assert.equal(await p.a.webhooksGardes(), 3);
  assert.equal(p.stock.get("gel_webhooks_debut") ?? 0, 0, "le début reste sur le premier webhook de côté");
  assert.ok(alertesWebhooks(p).some((m) => /sans qu'aucun autre passe/.test(m)));
  // Seulement des refusés dans la liste ordinaire : gardés, et l'appel lève.
  const q = objet();
  await q.a.garderWebhook('{"ordinaire":1}', "s", Date.now());
  rejeu(q, async () => new Response("pas de WhatsApp", { status: 404 }));
  await assert.rejects(q.a.rejouerWebhooks("jeton"));
  assert.equal(await q.a.webhooksGardes(), 1);
});

// La relance dans l'attente du démarrage et la règle du bail (étude coupure-remplacer.md, 5.1, et étude
// perte-acquittee.md, R-i, PR 343). Une horloge d'essai : scheduler.wait avance le temps sans attendre ; avancer(ms) aussi.
// Les lignes du journal de demarrer() sont gardées.
async function sousHorloge(f) {
  const vraie = Date.now;
  const log = console.log;
  let decalage = 0;
  const lignes = [];
  Date.now = () => vraie() + decalage;
  globalThis.scheduler = { wait: async (ms) => { decalage += ms; await new Promise((r) => setTimeout(r, 1)); } };
  console.log = (l) => {
    const e = JSON.parse(l);
    if (String(e.evt).startsWith("demarrer")) lignes.push(e);
  };
  try {
    return await f(lignes, (ms) => void (decalage += ms));
  } finally {
    Date.now = vraie;
    console.log = log;
    delete globalThis.scheduler;
  }
}

// Un conteneur qui meurt à la demande pendant /sante, avec monitor() qui échoue à sa mort (sauf une mort « muette ») ;
// start() lève sur un conteneur allumé, comme la plateforme ; les lancements datés.
function mourant(o, { sante = () => new Response("ok") } = {}) {
  const morts = [];
  const lances = [];
  o.c.monitor = () => new Promise((_, rejeter) => morts.push(rejeter));
  const start = o.c.start;
  o.c.start = (opts) => {
    if (o.c.running) throw new Error("Container already started");
    lances.push(Date.now());
    return start(opts);
  };
  const tuer = (raison = "exit code 137") => {
    o.c.running = false;
    for (const r of morts.splice(0)) if (raison) r(new Error(raison));
  };
  const perdu = () => Promise.reject(new TypeError("Network connection lost"));
  o.c.getTcpPort = () => ({
    fetch: async (u) => {
      const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
      o.journal.push(["conteneur", chemin]);
      if (chemin === "/sante") return sante(tuer, perdu, morts);
      return new Response("ok");
    },
  });
  return { lances, tuer };
}

const D1_ESSAI = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "essai", zone: "europe", config: "{}" }) }) }) };
const surNeon = (options) => {
  const o = objet({ env: { ANNUAIRE: D1_ESSAI }, ...options });
  o.stock.set("secrets", { DATABASE_URL: "postgresql://neon" });
  return o;
};
const surB = async (options) => {
  const o = objet({ classe: Atelier, nom: "megga", env: { PORTE_URL: "https://porte" }, ...options });
  await o.a.recopie().activer();
  return o;
};
// Le même objet après une remise à zéro (un « remplacer ») : le stockage reste, la mémoire est perdue.
const remisAZero = (o) => new Atelier(o.a.ctx, o.a.env);

test("un conteneur vu allumé à l'entrée qui meurt pendant l'attente est relancé, sans attendre 180 s ; la raison est gardée", () =>
  sousHorloge(async (lignes) => {
    const o = surNeon({ running: true });
    let n = 0;
    const m = mourant(o, {
      sante: (tuer, perdu) => {
        n++;
        if (n === 1) return perdu(); // l'agonie : vu « en marche », muet
        if (n === 2) return (tuer(), perdu());
        return new Response("ok");
      },
    });
    const debut = Date.now();
    await o.a.demarrer();
    assert.equal(m.lances.length, 1, "relancé une fois");
    assert.ok(Date.now() - debut < 10_000, `prêt en ${Date.now() - debut} ms, pas 180 s`);
    assert.deepEqual(lignes.map((l) => [l.evt, l.running ?? l.n]), [["demarrer", true], ["demarrer_relance", 1]]);
    assert.equal(lignes[1].raison, "exit code 137");
    assert.equal(lignes[1].attente_ms, 5_000, "sur Neon, une courte pause");
  }));

test("un conteneur qui ne tient jamais : trois relances au plus, puis « le conteneur ne répond pas », bien avant 180 s", () =>
  sousHorloge(async (lignes) => {
    const o = surNeon({ running: false });
    const m = mourant(o, { sante: (tuer, perdu) => (tuer(), perdu()) });
    const debut = Date.now();
    await assert.rejects(() => o.a.demarrer(), /le conteneur ne répond pas/);
    assert.equal(m.lances.length, 4, "le lancement d'entrée, puis trois relances");
    assert.deepEqual(lignes.filter((l) => l.evt === "demarrer_relance").map((l) => l.n), [1, 2, 3]);
    assert.ok(Date.now() - debut < 30_000);
  }));

test("la raison de chaque relance est celle de sa propre instance : remise à zéro, suivie après chaque relance", () =>
  sousHorloge(async (lignes) => {
    const o = surNeon({ running: true });
    let n = 0;
    mourant(o, {
      sante: (tuer, perdu) => {
        n++;
        if (n === 1) return perdu(); // muet : le suivi commence
        if (n === 2) return (tuer("A"), perdu());
        if (n === 3) return (tuer(null), perdu()); // une mort sans raison donnée
        if (n === 4) return (tuer("C"), perdu());
        return new Response("ok");
      },
    });
    await o.a.demarrer();
    assert.deepEqual(lignes.filter((l) => l.evt === "demarrer_relance").map((l) => l.raison), ["A", null, "C"]);
  }));

test("la promesse d'une instance précédente qui se résout tard n'est pas prise pour la raison de la suivante", () =>
  sousHorloge(async (lignes) => {
    const o = surNeon({ running: true });
    let n = 0;
    let vieille;
    mourant(o, {
      sante: (tuer, perdu, morts) => {
        n++;
        if (n === 1) return perdu(); // muet : le suivi commence
        if (n === 2) return ((vieille = morts.splice(0)), tuer(null), perdu());
        if (n === 3) return (vieille[0](new Error("vieille")), tuer(null), perdu());
        return new Response("ok");
      },
    });
    await o.a.demarrer();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(lignes.filter((l) => l.evt === "demarrer_relance").map((l) => l.raison), [null, null]);
  }));

test("un arrêt doux en cours va au bout avant la relance", () =>
  sousHorloge(async () => {
    const o = surNeon({ running: true });
    let lacher;
    let n = 0;
    const m = mourant(o, {
      sante: (tuer, perdu) => {
        if (++n > 1) return new Response("ok");
        o.a.arret = new Promise((r) => (lacher = r)).finally(() => (o.a.arret = undefined)); // l'arrêt doux d'à côté
        return (tuer(), perdu());
      },
    });
    const demarrage = o.a.demarrer();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(m.lances.length, 0, "pas de relance pendant l'arrêt doux");
    lacher();
    await demarrage;
    assert.equal(m.lances.length, 1);
  }));

test("un conteneur reparti pendant la pause n'est pas relancé : ni second start(), ni bail neuf", () =>
  sousHorloge(async () => {
    const o = await surB({ running: true });
    const m = mourant(o, { sante: (tuer, perdu) => (o.c.running && o.journal.filter((j) => j[1] === "/sante").length === 1 ? (tuer(), perdu()) : new Response("ok")) });
    const attendre = globalThis.scheduler.wait;
    globalThis.scheduler.wait = async (ms) => {
      await attendre(ms);
      if (ms >= 5_000) o.c.running = true; // la plateforme l'a relancé pendant la pause
    };
    await o.a.demarrer();
    assert.equal(m.lances.length, 0, "aucun start()");
    const e = await o.a.recopie().charger();
    assert.deepEqual([e.bail, e.retires], [null, []], "aucun bail tiré");
  }));

test("sous l'option B, la relance attend 45 s depuis la première vue arrêtée, que l'instance ait répondu ou non", () =>
  sousHorloge(async () => {
    const o = await surB({ running: true });
    let n = 0;
    let mort = null;
    const m = mourant(o, {
      sante: (tuer, perdu) => {
        n++;
        if (n <= 3) return perdu();
        if (n === 4) return ((mort = Date.now()), tuer(), perdu());
        return new Response("ok");
      },
    });
    await o.a.demarrer();
    assert.equal(m.lances.length, 1);
    assert.ok(m.lances[0] - mort >= 45_000 && m.lances[0] - mort < 46_000, `bail neuf ${m.lances[0] - mort} ms après l'arrêt`);

    // Lancée par la porte et morte avant de répondre : marquée à son lancement, elle fait attendre aussi.
    const b = await surB({ running: false });
    let k = 0;
    const mb = mourant(b, { sante: (tuer, perdu) => (++k === 1 ? (tuer(), perdu()) : new Response("ok")) });
    const debut = Date.now();
    await b.a.demarrer();
    assert.equal(mb.lances.length, 2);
    assert.ok(mb.lances[0] - debut < 1_000, "le premier lancement d'une cellule jamais lancée : aucune attente");
    assert.ok(mb.lances[1] - mb.lances[0] >= 45_000);
  }));

test("sous l'option B, un objet qui ne repasse plus par demarrer() (la console) ou une cellule calme : 45 s depuis qu'on la voit arrêtée", () =>
  sousHorloge(async (_lignes, avancer) => {
    for (const [servie, muette] of [[10 * 60_000, 3 * 60_000], [0, 4 * 60_000]]) {
      const o = await surB({ running: false });
      const m = mourant(o);
      await o.a.demarrer(); // la première réponse ; ensuite, plus aucun passage par demarrer() pendant `servie`
      avancer(servie);
      o.c.running = false; // un « remplacer » ou la plateforme l'arrête, sans que l'objet le voie
      avancer(muette);
      const vue = Date.now();
      await o.a.demarrer();
      assert.equal(m.lances.length, 2);
      assert.ok(m.lances[1] - vue >= 45_000 && m.lances[1] - vue < 46_000, `bail ${m.lances[1] - vue} ms après la vue arrêtée`);
    }
  }));

test("sous l'option B, la règle tient après une remise à zéro de l'objet (le tour 96)", () =>
  sousHorloge(async () => {
    const o = await surB({ running: false });
    mourant(o);
    await o.a.demarrer();
    o.c.running = false;
    const neuf = remisAZero(o);
    const m = mourant({ ...o, a: neuf });
    const vue = Date.now();
    await neuf.demarrer();
    assert.ok(m.lances[0] - vue >= 45_000, `après remise à zéro : bail ${m.lances[0] - vue} ms après la vue arrêtée`);
  }));

test("sous l'option B, une requête échouée en fin de délai ne laisse pas la suivante tirer un bail trop tôt", () =>
  sousHorloge(async () => {
    const o = await surB({ running: true });
    const debut = Date.now();
    let mort = 0;
    const m = mourant(o, {
      sante: (tuer, perdu) => {
        if (m.lances.length) return new Response("ok");
        if (Date.now() - debut > 170_000) return ((mort = Date.now()), tuer(), perdu()); // l'agonie, 10 s avant la fin
        return perdu();
      },
    });
    await assert.rejects(() => o.a.demarrer(), /le conteneur ne répond pas/);
    assert.equal(m.lances.length, 0, "rien lancé hors délai");
    const garde = o.stock.get("vu_arrete") - mort;
    assert.ok(garde >= 0 && garde < 1_000, "la vue arrêtée est gardée (une remise à zéro ne la perd pas)");
    await o.a.demarrer();
    assert.ok(m.lances[0] - mort >= 45_000, `la requête suivante : bail ${m.lances[0] - mort} ms après l'arrêt`);
  }));

test("l'attente du bail est bornée à 45 s : une marque d'arrêt invalide ou dans le futur vaut maintenant, une ancienne compte", () =>
  sousHorloge(async () => {
    for (const [marque, attendu] of [[() => Date.now() + 3_600_000, 45_000], [() => "abc", 45_000], [() => -5, 45_000], [() => Date.now() - 10_000, 35_000]]) {
      const o = await surB({ running: false });
      o.stock.set("a_tourne", true);
      o.stock.set("vu_arrete", marque());
      const m = mourant(o);
      const appel = Date.now();
      await o.a.demarrer();
      const ecart = m.lances[0] - appel;
      assert.ok(ecart >= attendu - 50 && ecart < attendu + 500, `attente ${ecart} ms, attendu ${attendu}`);
    }
  }));

test("un conteneur reparti pendant l'attente du bail n'est pas relancé, et sa marque d'arrêt est effacée", () =>
  sousHorloge(async () => {
    const o = await surB({ running: false });
    const m = mourant(o);
    await o.a.demarrer(); // lancé par la porte, et marqué
    const bail = (await o.a.recopie().charger()).bail.id;
    o.c.running = false;
    const attendre = globalThis.scheduler.wait;
    globalThis.scheduler.wait = async (ms) => {
      await attendre(ms);
      if (ms > 10_000) o.c.running = true;
    };
    await o.a.demarrer();
    assert.equal(m.lances.length, 1, "pas de second lancement");
    assert.equal((await o.a.recopie().charger()).bail.id, bail, "aucun bail neuf");
    assert.equal(o.stock.get("vu_arrete"), 0, "la marque valait pour l'arrêt d'avant");
  }));

test("un gel posé pendant l'attente du bail : rien ne démarre, aucun bail", () =>
  sousHorloge(async () => {
    const o = await surB({ running: false });
    o.stock.set("a_tourne", true);
    const m = mourant(o);
    const attendre = globalThis.scheduler.wait;
    globalThis.scheduler.wait = async (ms) => {
      await attendre(ms);
      if (ms > 10_000) o.stock.set("gel", { depuis: Date.now(), raison: "essai", restauration: false });
    };
    await assert.rejects(() => o.a.demarrer(), /gelée/);
    assert.equal(m.lances.length, 0);
    const e = await o.a.recopie().charger();
    assert.deepEqual([e.bail, e.retires], [null, []]);
  }));

test("les marques du bail : aucune écriture sur le chemin chaud, rien sur Neon, aucune attente après un arrêt doux", () =>
  sousHorloge(async (_lignes, avancer) => {
    const compter = (o) => {
      const ecrites = [];
      const put = o.a.ctx.storage.put;
      o.a.ctx.storage.put = async (k, v) => (["a_tourne", "vu_arrete"].includes(k) && ecrites.push([k, v]), put(k, v));
      return ecrites;
    };
    // Une cellule active : deux requêtes par seconde pendant une minute.
    const b = await surB({ running: true });
    mourant(b);
    const eb = compter(b);
    await b.a.demarrer();
    const premieres = eb.length;
    for (let i = 0; i < 120; i++) {
      await b.a.demarrer();
      avancer(500);
    }
    assert.equal(premieres, 2, "a_tourne posée, vu_arrete effacée : une fois");
    assert.equal(eb.length, premieres, "puis aucune écriture en une minute");
    // Après un arrêt doux (le bail retiré), le lancement suivant n'attend rien.
    await b.a.arreterEnDouceur("essai");
    assert.equal(b.stock.get("a_tourne"), false);
    const mb = mourant(b);
    const avant = Date.now();
    await b.a.demarrer();
    assert.ok(mb.lances[0] - avant < 1_000);
    // Neon : aucune écriture, aucune attente après un arrêt de la plateforme.
    const neon = surNeon({ running: false });
    neon.stock.set("a_tourne", true); // une cellule revenue sur Neon : la marque d'avant ne compte plus
    const mn = mourant(neon);
    const en = compter(neon);
    await neon.a.demarrer();
    neon.c.running = false;
    const t = Date.now();
    await neon.a.demarrer();
    await neon.a.arreterEnDouceur("essai");
    assert.deepEqual(en, []);
    assert.ok(mn.lances[1] - t < 1_000);
  }));

test("la relance respecte le gel posé pendant la pause et le délai d'un refus de l'amorce", () =>
  sousHorloge(async () => {
    const o = await surB({ running: true });
    const m = mourant(o, {
      sante: (tuer, perdu) => {
        tuer();
        o.stock.set("gel", { depuis: Date.now(), raison: "essai", restauration: false }); // posé pendant l'attente
        return perdu();
      },
    });
    await assert.rejects(() => o.a.demarrer(), /gelée/);
    assert.equal(m.lances.length, 0, "rien ne démarre");
    const e = await o.a.recopie().charger();
    assert.deepEqual([e.incarnation, e.bail, e.retires], [null, null, []], "ni l'incarnation, ni un bail tiré puis retiré");

    const r = surNeon({ running: true });
    r.stock.set("refus", { n: 1, raison: "réserve muette", jusqua: Date.now() + 600_000 });
    const mr = mourant(r, { sante: (tuer, perdu) => (tuer(), perdu()) });
    await assert.rejects(() => r.a.demarrer(), /refus de l'amorce, nouvel essai après/);
    assert.equal(mr.lances.length, 0);
  }));
