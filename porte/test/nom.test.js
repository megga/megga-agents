// R46 (docs/base-cloudflare/phase-4.md, 5.13) : un objet joint par idFromString n'a pas de nom (ctx.id.name : documentation
// de Cloudflare, Durable Objects, api/id) ; sur le banc, l'instance est restée sans nom toute sa vie quand c'était son
// premier appel. La réserve et l'entrée des exports joignaient l'objet ainsi : après un redéploiement de la porte, le
// premier appel d'une cellule de l'option B pouvait venir de Litestream, et la cellule ne savait plus relancer son
// conteneur (vu sur le banc le 29.11.2026). L'objet garde désormais son nom dans son stockage dès un appel qui le porte, la
// réserve le joint par son nom, et ce qui a besoin du nom le demande d'abord (nomConnu). Chaque usage du nom, chaque
// garde et les deux points d'entrée (la réserve, les exports) ont ici leur essai (relectures de la PR 269).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentEurope, Atelier } from "../src/agent.js";
import { releverSiDu } from "../src/releves.js";
import { Reserve, objetDe } from "../src/reserve.js";
import { Exports } from "../src/exports.js";
import { clientParId, incarnationDe, inscrire, inscrireIncarnation } from "../src/annuaire.js";

const AUJOURDHUI = new Date().toISOString().slice(0, 10);
const INC = "0123456789abcdef0123456789abcdef";
const EXPORT = "quotidien/20261128T020000Z-0123456789abcdef.export";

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

/**
 * L'annuaire : seul le client « client-a » existe, actif, avec son incarnation. Chaque client lu, et chaque rangement de
 * relevé, sont notés.
 */
function annuaire(incarnationInitiale = null) {
  let incarnation = incarnationInitiale;
  const lus = [];
  const ranges = [];
  return {
    lus,
    ranges,
    prepare: (sql) => ({
      bind: (...args) => ({
        sql,
        args,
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
    batch: async (l) => {
      for (const e of l) if (/INSERT INTO (releves|etats)/.test(e.sql)) ranges.push(e.args[0]);
      return [];
    },
  };
}

/** Le seau des recopies : des fichiers sous certains préfixes ; chaque liste est notée. */
function seau(fichiers = []) {
  const listes = [];
  return {
    listes,
    list: async ({ prefix }) => (listes.push(prefix), { objects: fichiers.filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
    delete: async () => {},
  };
}

/**
 * Une cellule (conteneur simulé, réserve et exports interceptés), nommée ou non (jointe par idFromString), sur un
 * stockage donné : deux appels sur le même stockage sont deux instances du même objet.
 */
function cellule(nom, stock, db, { s = seau(), Classe = AgentEurope, env = {} } = {}) {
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
  return { a: new Classe(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: db, RECOPIES_EU: s, ...env }), c, journal };
}

/** Le nom gardé par une instance nommée, avant l'instance sans nom. */
async function nomGarde(stock, db) {
  cellule("client-a", stock, db);
  await new Promise((r) => setImmediate(r));
}

const propsReserve = (journal) => journal.find((j) => j[0] === "interception" && j[1] === "r2.megga.internal")?.[2]?.reserve;

test("R46 : un objet sans nom (joint par idFromString) retrouve celui gardé par un appel nommé : même jeton interne, même client", async () => {
  const stock = stockageMemoire();
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  const db = annuaire();
  const { a: nomme } = cellule("client-a", stock, db);
  const jeton = await nomme.jeton();
  await nomme.environnement();
  const { a: anonyme } = cellule(undefined, stock, db);
  assert.equal(await anonyme.jeton(), jeton, "le jeton interne d'un objet sans nom doit être celui de son nom gardé");
  const env = await anonyme.environnement();
  assert.equal(env.INTERNE_TOKEN, jeton);
  assert.deepEqual(db.lus, ["client-a", "client-a"], "l'annuaire est lu sous le nom gardé, jamais sous undefined");
});

test("la clé de MEGGA chez Telnyx (le solde de la console) n'entre jamais dans le conteneur d'un client", async () => {
  const stock = stockageMemoire();
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  const { a } = cellule("client-a", stock, annuaire(), { env: { META_TOKEN: "meta", ANTHROPIC_API_KEY: "anthropic", TELNYX_API_KEY: "telnyx" } });
  const env = await a.environnement();
  assert.equal(env.META_TOKEN, "meta", "les secrets de MEGGA pour un client y sont bien");
  assert.equal(env.ANTHROPIC_API_KEY, "anthropic");
  assert.equal(env.TELNYX_API_KEY, undefined, "celle de Telnyx n'est que pour l'atelier");
  assert.equal(Object.values(env).includes("telnyx"), false);
});

test("R46 : le nom est gardé dès la construction d'un objet nommé, avant tout autre appel", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  const { a: anonyme } = cellule(undefined, stock, db);
  assert.equal(await anonyme.jeton(), await cellule("client-a", stockageMemoire(), db).a.jeton());
});

test("R46 : une panne du stockage à la construction ne rejette rien, et le prochain nom() garde le nom", async () => {
  const stock = stockageMemoire();
  let panne = true;
  const rejets = [];
  const ecoute = (e) => rejets.push(e);
  process.on("unhandledRejection", ecoute);
  try {
    const casse = { ...stock, get: async (k) => (panne ? Promise.reject(new Error("stockage")) : stock.get(k)) };
    const { a } = cellule("client-a", casse, annuaire());
    await new Promise((r) => setImmediate(r));
    panne = false;
    assert.equal(await a.nom(), "client-a");
    assert.equal(stock.m.get("nom"), "client-a");
  } finally {
    await new Promise((r) => setImmediate(r));
    process.off("unhandledRejection", ecoute);
  }
  assert.deepEqual(rejets, []);
});

test("R46 : une panne du stockage à l'écriture du nom ne coûte rien à un appel nommé : le jeton et l'environnement restent", async () => {
  const stock = stockageMemoire();
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  const db = annuaire();
  const { a } = cellule("client-a", { ...stock, put: async () => Promise.reject(new Error("stockage")) }, db);
  const jeton = await a.jeton();
  assert.equal(jeton, await cellule("client-a", stockageMemoire(), db).a.jeton());
  assert.equal((await a.environnement()).INTERNE_TOKEN, jeton);
  assert.equal(stock.m.get("nom"), undefined, "le nom n'a pas pu être gardé");
});

test("R46 : le nom est gardé sous blockConcurrencyWhile à la construction, avant tout autre événement", async () => {
  const stock = stockageMemoire();
  const gardes = [];
  const ctx = {
    id: { name: "client-a", toString: () => "a".repeat(64) },
    blockConcurrencyWhile: (f) => (gardes.push(f), f()),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => null, setAlarm: async () => {} },
    container: { running: false },
    exports: {},
  };
  new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: annuaire() });
  await new Promise((r) => setImmediate(r));
  assert.equal(gardes.length, 1, "la garde du nom passe par blockConcurrencyWhile");
  assert.equal(stock.m.get("nom"), "client-a");
});

test("R46 : sans nom connu, l'environnement du conteneur est refusé", async () => {
  const stock = stockageMemoire();
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  const db = annuaire();
  const { a } = cellule(undefined, stock, db);
  await assert.rejects(() => a.environnement(), /nom de l'objet inconnu/);
  assert.deepEqual(db.lus, []);
});

test("R46 : un objet qui n'a jamais connu son nom refuse son jeton interne, au lieu d'en tirer un du nom vide", async () => {
  const { a: anonyme } = cellule(undefined, stockageMemoire(), annuaire());
  await assert.rejects(() => anonyme.jeton(), /nom de l'objet inconnu/);
});

const RELEVE = { forme: 1, image: { version: "0.3.0", revision: "dede0e8" }, rappels_en_attente: 0, derniere_activite: null, jours: { [AUJOURDHUI]: {} } };

test("R46 : le relevé d'un objet sans nom est rangé sous le nom gardé", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  const { a: anonyme } = cellule(undefined, stock, db);
  anonyme.etat = async () => ({ demarre: true, alertes: [] });
  await releverSiDu(anonyme, { fetch: async () => new Response(JSON.stringify(RELEVE)) }, "jeton", Date.now());
  assert.ok(db.ranges.length > 0, "le relevé doit être rangé");
  assert.deepEqual([...new Set(db.ranges)], ["client-a"]);
});

test("R46 : un objet qui n'a jamais connu son nom ne range aucun relevé, ne marque pas l'essai et ne demande rien au conteneur", async () => {
  const db = annuaire();
  const stock = stockageMemoire();
  const { a: anonyme } = cellule(undefined, stock, db);
  anonyme.etat = async () => ({ demarre: true, alertes: [] });
  const demandes = [];
  const port = { fetch: async (u) => (demandes.push(u), new Response(JSON.stringify(RELEVE))) };
  assert.equal(await releverSiDu(anonyme, port, "jeton", Date.now()), false);
  assert.deepEqual(db.ranges, []);
  assert.equal(stock.m.get("releve_le"), undefined, "l'essai n'est pas marqué : le passage suivant réessaie");
  assert.deepEqual(demandes, [], "rien n'est demandé au conteneur");
});

test("R46 : le relevé ne lève jamais, même quand le stockage tombe en relisant le nom", async () => {
  const stock = stockageMemoire();
  const casse = { ...stock, get: async (k) => (k === "nom" ? Promise.reject(new Error("stockage")) : stock.get(k)) };
  const { a: anonyme } = cellule(undefined, casse, annuaire());
  const port = { fetch: async () => Promise.reject(new Error("le conteneur n'est jamais appelé")) };
  assert.equal(await releverSiDu(anonyme, port, "jeton", Date.now()), false);
  assert.equal(stock.m.get("releve_le"), undefined);
});

test("R46 : le journal d'administration d'un objet sans nom porte le nom gardé", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  const { a } = cellule(undefined, stock, db);
  const lignes = [];
  const log = console.log;
  console.log = (l) => lignes.push(l);
  try {
    await a.auditer("essai", "ok");
  } finally {
    console.log = log;
  }
  assert.equal(JSON.parse(lignes[0]).proprietaire, "client-a");
});

test("R46 : la réserve et l'entrée des exports joignent l'objet par son nom, vérifié contre props.objet", () => {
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
  // Un nom qui ne redonne pas props.objet, ou aucun nom : refusé (jamais un autre objet).
  assert.throws(() => objetDe(env, { famille: "clients", juridiction: "eu", identifiant: "client-b", objet: "id-client-a" }), /objet introuvable/);
  assert.throws(() => objetDe(env, { famille: "clients", juridiction: "eu", objet: "id-client-a" }), /objet introuvable/);
});

/** Les deux points d'entrée de la porte (la réserve, les exports), sur des props données : leur statut, et chaque appel à l'espace des objets. */
async function pointsEntree(identifiant) {
  const props = { v: 3, famille: "clients", juridiction: "eu", identifiant, objet: "id-client-a", dossier: `clients/${identifiant}/${"0".repeat(32)}`, bail: "b", secret: "s".repeat(32), lignee: 1 };
  const sorties = [];
  for (const [Classe, hote] of [[Reserve, "r2.megga.internal"], [Exports, "exports.megga.internal"]]) {
    const appels = [];
    const espace = {
      idFromName: (n) => (appels.push(["nom", n]), { name: n, toString: () => `id-${n}` }),
      idFromString: (s) => (appels.push(["chaine", s]), { name: undefined, toString: () => s }),
      get: (id) => (appels.push(["get", id.name ?? null]), { id }),
    };
    const vide = { get: async () => null, head: async () => null, list: async () => ({ objects: [] }), put: async () => null, delete: async () => {} };
    const r = await new Classe({ props }, { AGENTS_EUROPE: { jurisdiction: () => espace }, RECOPIES_EU: vide, EXPORTS_EU: vide }).fetch(new Request(`http://${hote}/recopie?list-type=2`));
    await r.body?.cancel();
    sorties.push({ nom: Classe.name, statut: r.status, appels });
  }
  return sorties;
}

test("R46 : les points d'entrée eux-mêmes (Reserve.fetch, Exports.fetch) joignent l'objet par son nom, jamais par idFromString", async () => {
  for (const { nom, appels } of await pointsEntree("client-a")) {
    assert.ok(!appels.some(([k]) => k === "chaine"), `${nom} : jamais idFromString`);
    assert.ok(appels.some(([k, n]) => k === "get" && n === "client-a"), `${nom} : l'objet joint porte son nom`);
  }
});

test("R46 : des props dont le nom ne redonne pas l'objet : la réserve et les exports refusent (503), sans joindre aucun objet", async () => {
  for (const { nom, statut, appels } of await pointsEntree("client-b")) {
    assert.equal(statut, 503, `${nom} : refus`);
    assert.deepEqual(appels.filter(([k]) => k !== "nom"), [], `${nom} : ni idFromString, ni aucun objet joint`);
  }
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

test("R46, le chemin du symptôme : l'alarme d'une instance sans nom relance la cellule de l'option B sous le nom gardé", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  // L'instance nommée : la cellule passe à l'option B et démarre (son incarnation tirée et inscrite).
  const nomme = cellule("client-a", stock, db);
  await nomme.a.recopie().activer(true);
  await nomme.a.pret();
  // Après un redéploiement : le conteneur arrêté, l'instance suivante sans nom (jointe par idFromString).
  const anonyme = cellule(undefined, stock, db);
  await anonyme.a.alarm();
  const alertes = (stock.m.get("alertes") ?? []).filter((x) => !x.resolue).map((x) => `${x.quoi} : ${x.message}`);
  assert.deepEqual(alertes, [], "aucune alerte (sur le banc : « identifiant manquant ou invalide »)");
  const props = propsReserve(anonyme.journal);
  assert.ok(props, "la réserve est interceptée");
  assert.equal(props.identifiant, "client-a");
  assert.equal(props.objet, "a".repeat(64));
  assert.match(props.dossier, /^clients\/client-a\/[0-9a-f]{32}$/);
  // La réserve joint ensuite l'objet par ce nom, vérifié contre props.objet : le même objet.
  const espace = { idFromName: (n) => ({ name: n, toString: () => (n === "client-a" ? "a".repeat(64) : "b".repeat(64)) }), get: (id) => ({ id }) };
  assert.equal(objetDe({ AGENTS_EUROPE: { jurisdiction: () => espace } }, props).id.name, "client-a");
  assert.ok(!db.lus.includes(undefined), "l'annuaire n'est jamais lu sous undefined");
});

test("R46 : le premier démarrage d'une instance sans nom (nom gardé) inscrit l'incarnation au nom du client", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  await stock.put("recopie", { active: true });
  const { a } = cellule(undefined, stock, db);
  const incarnation = await a.assurerIncarnation();
  assert.equal(await a.incarnationAnnuaire(), incarnation, "l'annuaire a reçu l'incarnation sous le nom du client");
});

test("R46 : constat 4 sur une instance sans nom (nom gardé) : une recopie du client déjà là, aucune incarnation neuve", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  const { a } = cellule(undefined, stock, db, { s: seau([`clients/client-a/${INC}/1/0000/x.ltx`]) });
  await assert.rejects(() => a.assurerIncarnation(), /une recopie existe déjà/);
  assert.equal((await a.recopie().charger()).incarnation, null);
});

test("R46 : l'atelier sans aucun nom ne tire jamais d'incarnation neuve (il n'a pas d'annuaire pour le retenir)", async () => {
  const stock = stockageMemoire();
  await stock.put("recopie", { active: true });
  const { a } = cellule(undefined, stock, annuaire(), { s: seau([`atelier/megga/${INC}/1/0000/x.ltx`]), Classe: Atelier, env: { PORTE_URL: "https://porte.essai" } });
  await assert.rejects(() => a.assurerIncarnation(), /nom de l'objet inconnu/);
  assert.equal((await a.recopie().charger()).incarnation, null);
});

test("R46 : restaurer depuis une instance sans nom (nom gardé) ouvre la restauration au nom du client, et son service a ce nom", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  const nomme = cellule("client-a", stock, db);
  await nomme.a.recopie().activer(true);
  await nomme.a.assurerIncarnation();
  const { a, journal } = cellule(undefined, stock, db);
  await a.restaurer({ export: EXPORT, cle_donnees: "c".repeat(64) });
  assert.equal((await a.recopie().charger()).restauration.proprietaire, "client-a");
  await a.alarm();
  assert.equal(propsReserve(journal)?.identifiant, "client-a", "le service « restauration » a les props du client");
});

test("R46 : migrer depuis une instance sans nom (nom gardé) ouvre la migration au nom du client, et son service a ce nom", async () => {
  const stock = stockageMemoire();
  const db = annuaire();
  await nomGarde(stock, db);
  await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
  await stock.put("gel", { depuis: 1, raison: "essai" });
  const { a, journal } = cellule(undefined, stock, db);
  await a.migrer();
  assert.equal((await a.recopie().charger()).migration.proprietaire, "client-a", "l'amorce refuse une migration sans propriétaire");
  await a.alarm();
  assert.equal(propsReserve(journal)?.identifiant, "client-a", "le service « migration » a les props du client");
});

test("R46 : revenir depuis une instance sans nom (nom gardé) ouvre le retour au nom du client", async () => {
  const stock = stockageMemoire();
  const db = annuaire(INC);
  await nomGarde(stock, db);
  await stock.put("recopie", { active: true, incarnation: INC, inscrite: true, lignee: 1, source: null, temoins: { 1: 5 }, lignees: { 1: { ouverte: 1, fermee: null } } });
  await stock.put("secrets", { DATABASE_URL_NEON: "postgresql://essai" });
  await stock.put("gel", { depuis: 1, raison: "essai" });
  const { a } = cellule(undefined, stock, db);
  await a.revenir();
  assert.equal((await a.recopie().charger()).migration.proprietaire, "client-a");
});

test("R46 : la purge d'une instance sans nom (nom gardé) parcourt le dossier du client", async () => {
  const stock = stockageMemoire();
  const db = annuaire(INC);
  await nomGarde(stock, db);
  await stock.put("recopie", { active: true, incarnation: INC, inscrite: true, lignee: 8, source: null, temoins: { 8: 3 }, abandonnees: [{ lignee: 7, fermee: 1 }], lignees: { 7: { ouverte: 0, fermee: 1 }, 8: { ouverte: 1, fermee: null } } });
  const s = seau();
  const { a } = cellule(undefined, stock, db, { s });
  assert.deepEqual(await a.purgerLignees(Date.now()), { fichiers: 0, supprimees: [7] });
  assert.deepEqual(s.listes, [`clients/client-a/${INC}/7/`]);
});

test("R46 : sans nom connu, la purge ne marque pas son passage : l'alarme suivante la refait", async () => {
  const stock = stockageMemoire();
  await stock.put("recopie", { active: true, incarnation: INC, inscrite: true, lignee: 8, source: null, temoins: { 8: 3 }, abandonnees: [{ lignee: 7, fermee: 1 }], lignees: { 7: { ouverte: 0, fermee: 1 }, 8: { ouverte: 1, fermee: null } } });
  const s = seau();
  const { a } = cellule(undefined, stock, annuaire(INC), { s });
  await assert.rejects(() => a.purgerLignees(Date.now()), /nom de l'objet inconnu/);
  assert.equal(stock.m.get("purge_le"), undefined, "le passage n'est pas marqué");
  assert.deepEqual(s.listes, [], "aucun dossier parcouru");
});

test("R46 : sans nom connu, restaurer, migrer et revenir refusent d'eux-mêmes, avant d'ouvrir une lignée, un bail ou un gel", async () => {
  // Chaque état permettrait l'action à un objet nommé : le refus vient bien de la garde, pas d'un autre contrôle.
  const ligne = { lignee: 1, source: null, lignees: { 1: { ouverte: 1, fermee: null } } };
  const cas = {
    restaurer: [{ active: true, incarnation: INC, inscrite: true }, {}, (a) => a.restaurer({ export: EXPORT, cle_donnees: "c".repeat(64) })],
    migrer: [{ active: false, incarnation: INC, inscrite: true, temoins: { 1: 0 }, ...ligne }, { DATABASE_URL: "postgresql://essai" }, (a) => a.migrer()],
    revenir: [{ active: true, incarnation: INC, inscrite: true, temoins: { 1: 5 }, ...ligne }, { DATABASE_URL_NEON: "postgresql://essai" }, (a) => a.revenir()],
  };
  for (const [action, [recopie, secrets, appel]] of Object.entries(cas)) {
    const stock = stockageMemoire();
    await stock.put("recopie", recopie);
    await stock.put("secrets", secrets);
    await stock.put("gel", { depuis: 1, raison: "essai" });
    const db = annuaire(INC);
    const { a } = cellule(undefined, stock, db);
    const avant = JSON.stringify([...stock.m]);
    await assert.rejects(appel(a), /nom de l'objet inconnu/, `${action} doit refuser sans nom`);
    assert.equal(JSON.stringify([...stock.m]), avant, `${action} ne doit rien changer`);
    assert.deepEqual(db.lus, [], `${action} ne doit pas lire l'annuaire`);
  }
});

test("R46 : sans nom connu, les trois démarrages refusent avant de tirer un bail", async () => {
  const migration = { id: "m", genre: "aller", etape: "copie", lignee: 1, proprietaire: "client-a" };
  const cas = {
    "atelier, service normal": [Atelier, { active: true, incarnation: INC, inscrite: true }, (a, c) => a.demarrerRecopie(c, {})],
    restauration: [AgentEurope, { active: true, incarnation: INC, inscrite: true }, (a, c) => a.demarrerRestauration(c)],
    migration: [AgentEurope, { active: false, incarnation: INC, inscrite: true, migration }, (a, c) => a.demarrerMigration(c)],
  };
  for (const [service, [Classe, recopie, demarrer]] of Object.entries(cas)) {
    const stock = stockageMemoire();
    await stock.put("recopie", recopie);
    await stock.put("secrets", { DATABASE_URL: "postgresql://essai" });
    const { a, c } = cellule(undefined, stock, annuaire(INC), { Classe, env: { PORTE_URL: "https://porte.essai" } });
    const baux = [];
    a.recopie().nouveauBail = async (s) => {
      baux.push(s);
      throw new Error("bail tiré");
    };
    await assert.rejects(demarrer(a, c), /nom de l'objet inconnu/, `${service} doit refuser sans nom`);
    assert.deepEqual(baux, [], `${service} : aucun bail tiré`);
  }
});

test("R46 : l'annuaire ne prend jamais un nom absent pour le mot « undefined »", async () => {
  const appels = [];
  const db = {
    prepare: () => ({
      bind: (...x) => (appels.push(x), { first: async () => ({ id: "undefined", zone: "europe", config: "{}", incarnation: null }), run: async () => ({ meta: { changes: 1 } }) }),
    }),
  };
  assert.equal(await clientParId(db, undefined), null);
  await assert.rejects(() => incarnationDe(db, undefined), /identifiant/);
  await assert.rejects(() => inscrireIncarnation(db, undefined, INC), /incarnation/);
  // Un nom absent écrit en toutes lettres n'est jamais un client : ni lu, ni inscrit.
  for (const id of ["undefined", "null"]) {
    assert.equal(await clientParId(db, id), null, `« ${id} » n'est jamais un client`);
    await assert.rejects(() => inscrire(db, id, { version: 1, config: { id } }), /réservé/);
  }
  assert.deepEqual(appels, [], "ni lecture ni écriture de l'annuaire sous un nom absent");
});
