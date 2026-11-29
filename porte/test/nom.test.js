// R46 (docs/base-cloudflare/phase-4.md, 5.13) : un objet joint par idFromString n'a pas de nom (ctx.id.name : documentation
// de Cloudflare, Durable Objects, api/id) ; sur le banc, l'instance est restée sans nom toute sa vie quand c'était son premier
// appel. La réserve et
// l'entrée des exports joignaient l'objet ainsi : après un redéploiement de la porte, le premier appel d'une cellule de
// l'option B pouvait venir de Litestream, et la cellule ne savait plus relancer son conteneur (vu sur le banc le
// 29.11.2026). L'objet garde désormais son nom dans son stockage dès un appel qui le porte, et la réserve le joint par
// son nom.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";
import { releverSiDu } from "../src/releves.js";
import { objetDe } from "../src/reserve.js";
import { clientParId, incarnationDe } from "../src/annuaire.js";

const AUJOURDHUI = new Date().toISOString().slice(0, 10);

function stockageMemoire() {
  const m = new Map();
  return {
    m,
    get: async (k) => structuredClone(m.get(k)),
    put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async (k) => m.delete(k),
    list: async ({ prefix = "" } = {}) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
  };
}

/** L'annuaire : seul le client « client-a » existe ; chaque client lu, et chaque rangement de relevé, sont notés. */
function annuaire() {
  const lus = [];
  const ranges = [];
  return {
    lus,
    ranges,
    prepare: (sql) => ({
      bind: (...args) => {
        if (/^SELECT/.test(sql)) lus.push(args[0]);
        return {
          sql,
          args,
          first: async () => (args[0] === "client-a" ? { id: "client-a", zone: "europe", config: '{"id":"client-a"}' } : null),
          run: async () => ({ meta: { changes: 1 } }),
        };
      },
    }),
    batch: async (l) => {
      for (const e of l) if (/INSERT INTO (releves|etats)/.test(e.sql)) ranges.push(e.args[0]);
      return [];
    },
  };
}

/** Un objet de cellule, nommé ou non (joint par idFromString), sur un stockage donné : le même objet, deux instances. */
function objet(nom, stock, db) {
  const ctx = {
    id: { name: nom, toString: () => "a".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => null, setAlarm: async () => {} },
    container: { running: false },
    exports: {},
  };
  return new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: db });
}

test("R46 : un objet sans nom (joint par la réserve) retrouve celui gardé par un appel nommé : même jeton interne, même client", async () => {
  const stock = stockageMemoire();
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  const db = annuaire();
  const nomme = objet("client-a", stock, db);
  const jeton = await nomme.jeton();
  await nomme.environnement();
  const anonyme = objet(undefined, stock, db);
  assert.equal(await anonyme.jeton(), jeton, "le jeton interne d'un objet sans nom doit être celui de son nom gardé");
  const env = await anonyme.environnement();
  assert.equal(env.INTERNE_TOKEN, jeton);
  assert.deepEqual(db.lus, ["client-a", "client-a"], "l'annuaire est lu sous le nom gardé, jamais sous undefined");
});

test("R46 : le nom est gardé dès la construction d'un objet nommé, avant tout autre appel", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  objet("client-a", stock, db);
  await new Promise((r) => setImmediate(r));
  const anonyme = objet(undefined, stock, db);
  assert.equal(await anonyme.jeton(), await objet("client-a", stockageMemoire(), db).jeton());
});

test("R46 : un objet qui n'a jamais connu son nom refuse son jeton interne, au lieu d'en tirer un du nom vide", async () => {
  const anonyme = objet(undefined, stockageMemoire(), annuaire());
  await assert.rejects(() => anonyme.jeton(), /nom de l'objet inconnu/);
});

test("R46 : le relevé d'un objet sans nom est rangé sous le nom gardé", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  objet("client-a", stock, db);
  await new Promise((r) => setImmediate(r));
  const anonyme = objet(undefined, stock, db);
  anonyme.etat = async () => ({ demarre: true, alertes: [] });
  const releve = { forme: 1, image: { version: "0.3.0", revision: "dede0e8" }, rappels_en_attente: 0, derniere_activite: null, jours: { [AUJOURDHUI]: {} } };
  const port = { fetch: async () => new Response(JSON.stringify(releve)) };
  await releverSiDu(anonyme, port, "jeton", Date.now());
  assert.ok(db.ranges.length > 0, "le relevé doit être rangé");
  assert.deepEqual([...new Set(db.ranges)], ["client-a"]);
});

test("R46 : la réserve et l'entrée des exports joignent l'objet par son nom, vérifié contre son identifiant", () => {
  const appels = [];
  const espace = {
    idFromName: (n) => (appels.push(["nom", n]), { name: n, toString: () => `id-${n}` }),
    idFromString: (s) => (appels.push(["chaine", s]), { name: undefined, toString: () => s }),
    get: (id) => ({ id }),
  };
  const env = { AGENTS_EUROPE: { jurisdiction: (j) => (j === "eu" ? espace : null) } };
  const o = objetDe(env, { famille: "clients", juridiction: "eu", identifiant: "client-a", objet: "id-client-a" });
  assert.equal(o.id.name, "client-a", "l'objet joint par la réserve doit connaître son nom");
  assert.ok(!appels.some(([k]) => k === "chaine"), "jamais idFromString");
  // Un nom qui ne donne pas l'identifiant des props, ou aucun nom : refusé (jamais un autre objet).
  assert.throws(() => objetDe(env, { famille: "clients", juridiction: "eu", identifiant: "client-b", objet: "id-client-a" }), /objet introuvable/);
  assert.throws(() => objetDe(env, { famille: "clients", juridiction: "eu", objet: "id-client-a" }), /objet introuvable/);
});

/** Pour le chemin du symptôme : une cellule complète (conteneur simulé, réserve interceptée), nommée ou non. */
function cellule(nom, stock, db) {
  const journal = [];
  const c = {
    running: false,
    start: (o) => {
      journal.push(["start", o]);
      c.running = true;
    },
    signal: async () => void (c.running = false),
    destroy: async () => void (c.running = false),
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        journal.push(["conteneur", chemin]);
        if (chemin === "/sante") return Response.json({ ok: true });
        if (chemin === "/interne/rappels") return Response.json({ prochain: null });
        return new Response("non", { status: 500 });
      },
    }),
  };
  const ctx = {
    id: { name: nom, toString: () => "a".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => null, setAlarm: async () => {} },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }) },
  };
  const seau = { list: async () => ({ objects: [] }), delete: async () => {} };
  return { a: new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: db, RECOPIES_EU: seau }), c, journal };
}

/** L'annuaire du chemin : le client « client-a », actif, et son incarnation. */
function annuaireIncarnation() {
  let incarnation = null;
  const lus = [];
  return {
    lus,
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => {
          lus.push(args[0]);
          if (args[0] !== "client-a") return null;
          return /incarnation FROM/.test(sql) ? { incarnation } : { id: "client-a", zone: "europe", config: '{"id":"client-a"}' };
        },
        run: async () => {
          if (/UPDATE clients SET incarnation/.test(sql) && args[1] === "client-a") {
            incarnation = args[0];
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      }),
    }),
    batch: async () => [],
  };
}

test("R46, le chemin du symptôme : l'alarme d'une instance sans nom relance la cellule de l'option B sous le nom gardé", async () => {
  const stock = stockageMemoire();
  const db = annuaireIncarnation();
  // L'instance nommée : la cellule passe à l'option B et démarre (son incarnation tirée et inscrite).
  const nomme = cellule("client-a", stock, db);
  await nomme.a.recopie().activer(true);
  await nomme.a.pret();
  // Après un redéploiement : le conteneur arrêté, l'instance suivante sans nom (jointe par idFromString).
  const anonyme = cellule(undefined, stock, db);
  await anonyme.a.alarm();
  const alertes = (stock.m.get("alertes") ?? []).filter((x) => !x.resolue).map((x) => `${x.quoi} : ${x.message}`);
  assert.deepEqual(alertes, [], "aucune alerte (sur le banc : « identifiant manquant ou invalide »)");
  const props = anonyme.journal.find((j) => j[0] === "interception" && j[1] === "r2.megga.internal")?.[2]?.reserve;
  assert.ok(props, "la réserve est interceptée");
  assert.equal(props.identifiant, "client-a");
  assert.equal(props.objet, "a".repeat(64));
  assert.match(props.dossier, /^clients\/client-a\/[0-9a-f]{32}$/);
  // La réserve joint ensuite l'objet par ce nom, vérifié contre l'identifiant : le même objet.
  const espace = { idFromName: (n) => ({ name: n, toString: () => (n === "client-a" ? "a".repeat(64) : "b".repeat(64)) }), get: (id) => ({ id }) };
  assert.equal(objetDe({ AGENTS_EUROPE: { jurisdiction: () => espace } }, props).id.name, "client-a");
  assert.ok(!db.lus.includes(undefined), "l'annuaire n'est jamais lu sous undefined");
});

test("R46 : l'atelier et la zone États-Unis passent le contrôle de objetDe ; une famille inconnue et une juridiction croisée sont refusées", () => {
  const ns = (prefixe) => ({ jurisdiction: (j) => ({ idFromName: (n) => ({ name: n, toString: () => `${prefixe}-${j}-${n}` }), get: (id) => ({ id }) }) });
  const env = { AGENTS_EUROPE: ns("eu"), AGENTS_ETATS_UNIS: ns("us"), ATELIER: ns("at") };
  assert.equal(objetDe(env, { famille: "atelier", juridiction: "eu", identifiant: "megga", objet: "at-eu-megga" }).id.name, "megga");
  assert.equal(objetDe(env, { famille: "clients", juridiction: "us", identifiant: "c", objet: "us-us-c" }).id.name, "c");
  assert.throws(() => objetDe(env, { famille: "clients", juridiction: "us", identifiant: "c", objet: "eu-eu-c" }), /objet introuvable/);
  assert.throws(() => objetDe(env, { famille: "console", juridiction: "eu", identifiant: "c", objet: "x" }), /objet introuvable/);
  assert.throws(() => objetDe(env, { famille: "atelier", juridiction: "us", identifiant: "megga", objet: "at-us-megga" }), /objet introuvable/);
});

test("R46 : sans nom connu, restaurer, migrer et revenir refusent avant d'ouvrir une lignée, un bail ou un gel", async () => {
  for (const [action, avant] of [["restaurer", true], ["migrer", false], ["revenir", true]]) {
    const stock = stockageMemoire();
    await stock.put("secrets", { DATABASE_URL: "postgresql://essai", DATABASE_URL_NEON: "postgresql://essai" });
    await stock.put("gel", { depuis: 1, raison: "essai" });
    const { a } = cellule(undefined, stock, annuaireIncarnation());
    if (avant) {
      await a.recopie().activer(true);
      await a.recopie().incarnation(undefined);
    }
    const etat = JSON.stringify([...stock.m].filter(([k]) => k !== "nom"));
    const appel = action === "restaurer" ? () => a.restaurer({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "c".repeat(64) }) : () => a[action]();
    await assert.rejects(appel, /nom de l'objet inconnu/, `${action} doit refuser sans nom`);
    assert.equal(JSON.stringify([...stock.m].filter(([k]) => k !== "nom")), etat, `${action} ne doit rien changer`);
  }
});

test("R46 : l'annuaire ne prend jamais un nom absent pour le mot « undefined »", async () => {
  const lus = [];
  const db = { prepare: () => ({ bind: (...a) => (lus.push(a), { first: async () => ({ id: "undefined", zone: "europe", config: "{}", incarnation: null }) }) }) };
  assert.equal(await clientParId(db, undefined), null);
  await assert.rejects(() => incarnationDe(db, undefined), /identifiant/);
  assert.deepEqual(lus, [], "aucune lecture de l'annuaire sous un nom absent");
});
