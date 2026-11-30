// La console de MEGGA sur les outils des cellules (phase 6 de la base chez Cloudflare, lot 1 ;
// docs/base-cloudflare/phase-6-lot-1.md). Son objet vivra dans son propre Worker, megga-console : une classe qui hérite de
// Conteneur et emprunte les outils de la base, comme l'Atelier. Cet essai joue ce Worker : il n'importe que ce que la
// console importera (jamais src/index.js), ne pose aucune liaison de la porte (ni annuaire D1, ni Meta, ni les objets des
// clients), et la classe d'ici est factice : la vraie, ConsoleConteneur, s'écrit au lot 2 dans console/hebergement.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Atelier, Conteneur, OUTILS_DE_LA_BASE, emprunterOutilsDeLaBase, exporterDUneCellule, jetonInterne } from "../src/agent.js";
import { Exports } from "../src/exports.js";
import { Reserve, objetDe } from "../src/reserve.js";
import { R2Simule } from "./outils/r2.js";

const NEON = "postgresql://role:secret@ep-essai.eu-central-1.aws.neon.tech/console";
const CLE_PUBLIQUE = "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=";
const PORT_CONSOLE = 3000;
const SANTE_CONSOLE = "/api/sante";

/** La classe d'un autre Worker : ce que le lot 2 écrira, réduit à ce que Conteneur et les outils exigent d'elle. */
class ConsoleFactice extends Conteneur {
  static famille = "console";
  static juridiction = "eu";
  static port = PORT_CONSOLE;
  static cheminSante = SANTE_CONSOLE;

  exporter(genre = "quotidien", maintenant = Date.now()) {
    return exporterDUneCellule.call(this, genre, maintenant);
  }

  async environnement() {
    return { NODE_ENV: "production", INTERNE_TOKEN: await this.jeton() };
  }
}
emprunterOutilsDeLaBase(ConsoleFactice);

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

/** L'objet de la console, avec un faux conteneur qui note le port et le chemin de chaque appel. */
function consoleFactice({ secrets = null, env = {}, repondre = null } = {}) {
  const journal = [];
  const stock = stockageMemoire();
  if (secrets) stock.m.set("secrets", secrets);
  let alarme = null;
  const c = {
    running: false,
    start: (o) => (journal.push(["start", o]), (c.running = true)),
    signal: async (n) => (journal.push(["signal", n]), (c.running = false)),
    destroy: async () => (journal.push(["destroy"]), (c.running = false)),
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: (port) => ({
      fetch: async (u, o = {}) => {
        const url = new URL(typeof u === "string" ? u : u.url);
        const entetes = typeof u === "string" ? (o.headers ?? null) : Object.fromEntries(u.headers);
        journal.push(["conteneur", port, url.pathname, o.body ?? null, entetes, url.host]);
        const r = repondre ? await repondre(url.pathname, o) : null;
        if (r) return r;
        if (url.pathname === "/interne/exporter") {
          const { genre } = JSON.parse(o.body);
          return Response.json({ cle: `${genre}/20261130T020000Z-0123456789abcdef.export`, octets: 1234, lignes: 56, duree_s: 0.5 });
        }
        return Response.json({ ok: true });
      },
    }),
  };
  const ctx = {
    id: { name: "console", toString: () => "c".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => alarme, setAlarm: async (t) => void (alarme = t), deleteAlarm: async () => void (alarme = null) },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }) },
  };
  // Les liaisons du Worker de la console, et rien de la porte : ni ANNUAIRE, ni META_*, ni AGENTS_*, ni ATELIER.
  const a = new ConsoleFactice(ctx, { ADMIN_TOKEN: "admin-console", RECOPIES_EU: new R2Simule(), EXPORTS_EU: new R2Simule(), SAUVEGARDES_CLE_PUBLIQUE: CLE_PUBLIQUE, ...env });
  return { a, c, journal, stock, alarme: () => alarme, appels: () => journal.filter((j) => j[0] === "conteneur") };
}

const muet = async (f) => {
  const log = console.log;
  console.log = () => {};
  try {
    return await f();
  } finally {
    console.log = log;
  }
};

test("un autre Worker importe Conteneur, les outils, la réserve et les exports sans rien de la porte, et pose les outils sur sa classe", () => {
  assert.equal(typeof Conteneur, "function");
  assert.equal(typeof Reserve, "function");
  assert.equal(typeof Exports, "function");
  assert.ok(ConsoleFactice.prototype instanceof Conteneur);
  // Le module de la porte (src/index.js : l'annuaire D1, Meta, les routes) n'est jamais chargé par ces imports.
  for (const f of ["agent.js", "reserve.js", "exports.js", "recopie.js", "arret.js", "effacements.js", "annuaire.js", "alertes.js", "meta.js", "releves.js"]) {
    const source = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.ok(!/from "\.\/(index|zones)\.js"/.test(source), f);
  }
  for (const nom of OUTILS_DE_LA_BASE) {
    assert.equal(typeof ConsoleFactice.prototype[nom], "function", nom);
    // Les mêmes fonctions que celles de l'Atelier, donc que celles des clients (porte/test/atelier-base.test.js).
    assert.equal(ConsoleFactice.prototype[nom], Atelier.prototype[nom], nom);
    assert.ok(Object.hasOwn(ConsoleFactice.prototype, nom), nom);
  }
  // Posés sur la classe demandée seulement : Conteneur lui-même ne les reçoit pas.
  for (const nom of OUTILS_DE_LA_BASE) assert.ok(!Object.hasOwn(Conteneur.prototype, nom), nom);
  // Une classe qui n'hérite pas de Conteneur est refusée.
  assert.throws(() => emprunterOutilsDeLaBase(class {}), /hérite de Conteneur/);
  assert.throws(() => emprunterOutilsDeLaBase(undefined), /hérite de Conteneur/);
});

test("ce que lisent Conteneur et les outils empruntés existe sur la classe de la console ; le port et la santé ne se lisent que sur la classe", () => {
  const source = readFileSync(new URL("../src/agent.js", import.meta.url), "utf8");
  const champs = new Set([...source.matchAll(/this\.([A-Za-z_$][\w$]*)\s*(\?\?=|=(?!=)|-=|\+=)/g)].map((x) => x[1]));
  const lus = (corps) => [...new Set([...corps.matchAll(/this\.([A-Za-z_$][\w$]*)/g)].map((x) => x[1]))];
  const connus = (x, Classe) => x in Classe.prototype || champs.has(x) || ["ctx", "env", "constructor"].includes(x);
  // Les outils empruntés, et l'export des clients que l'enveloppe appelle : ni super, ni champ privé, rien d'absent.
  const outils = [...OUTILS_DE_LA_BASE.map((nom) => [nom, String(ConsoleFactice.prototype[nom])]), ["exporter", String(exporterDUneCellule)]];
  for (const [nom, corps] of outils) {
    assert.ok(!/\bsuper\b/.test(corps) && !/this\.#/.test(corps), nom);
    assert.deepEqual(lus(corps).filter((x) => !connus(x, ConsoleFactice)), [], nom);
  }
  // Conteneur seul : la seule méthode qu'il appelle sans la porter est environnement(), que chaque classe écrit.
  const propres = Object.getOwnPropertyNames(Conteneur.prototype).filter((nom) => nom !== "constructor");
  const manquants = new Set();
  for (const nom of propres) for (const x of lus(String(Conteneur.prototype[nom]))) if (!connus(x, Conteneur)) manquants.add(x);
  assert.deepEqual([...manquants], ["environnement"]);
  // Le port : toujours celui de la classe, jamais un nombre écrit ; la santé : toujours santeDe, jamais un chemin écrit.
  for (const [nom, corps] of [...outils, ...propres.map((n) => [n, String(Conteneur.prototype[n])])]) {
    for (const [, argument] of corps.matchAll(/getTcpPort\(([^)]*)\)/g)) assert.equal(argument, "this.constructor.port", nom);
    assert.ok(!/container\/sante/.test(corps), nom);
  }
  assert.ok(!/\bPORT\b/.test(source.replace(/\/\/.*$/gm, "")), "plus de constante PORT dans agent.js");
  // Les valeurs par défaut sont celles du noyau, héritées telles quelles par les classes de la porte.
  assert.deepEqual([Conteneur.port, Conteneur.cheminSante], [8080, "/sante"]);
  assert.deepEqual([Atelier.port, Atelier.cheminSante], [8080, "/sante"]);
  assert.ok(!Object.hasOwn(Atelier, "port") && !Object.hasOwn(Atelier, "cheminSante"));
  // Les seules routes internes que les outils empruntés demandent au conteneur : la console s'y pliera (plan, 3.1).
  const internes = new Set(outils.flatMap(([, corps]) => [...corps.matchAll(/container(\/interne\/[a-z/]+)/g)].map((x) => x[1])));
  assert.deepEqual([...internes], ["/interne/exporter"]);
});

test("le démarrage de la console sur l'option B : son port, sa santé, ses props, et les deux interceptions", async () => {
  const o = consoleFactice();
  await o.a.recopie().activer(true);
  await o.a.pret();
  // La sonde de santé : le port et le chemin de la classe, jamais ceux du noyau.
  assert.deepEqual(o.appels().map((j) => [j[1], j[2], j[5]]), [[PORT_CONSOLE, SANTE_CONSOLE, "container"]]);
  const [, depart] = o.journal.find((j) => j[0] === "start");
  assert.equal(depart.env.MEGGA_RECOPIE, "1");
  assert.equal(depart.env.DATABASE_URL, "sqlite:////data/base.db");
  assert.equal(depart.env.MEGGA_SAUVEGARDES_CLE, CLE_PUBLIQUE);
  assert.equal(depart.env.INTERNE_TOKEN, await jetonInterne("admin-console", "console"));
  assert.ok(!("DATABASE_URL_NEON" in depart.env));
  const interceptions = o.journal.filter((j) => j[0] === "interception");
  assert.deepEqual(interceptions.map((j) => j[1]), ["r2.megga.internal", "exports.megga.internal"]);
  const props = interceptions[0][2].reserve;
  assert.equal(props.famille, "console");
  assert.equal(props.identifiant, "console");
  assert.equal(props.juridiction, "eu");
  assert.equal(props.objet, "c".repeat(64));
  assert.match(props.dossier, /^console\/console\/[0-9a-f]{32}$/);
  assert.deepEqual(interceptions[1][2].exports, props);
  // Aucun annuaire : l'incarnation est tirée et gardée par l'objet seul (les crochets vides de Conteneur).
  assert.match((await o.a.recopie().charger()).incarnation, /^[0-9a-f]{32}$/);
});

test("une requête passe au conteneur de la console sur son port ; sous le gel, 503 sans rien démarrer", async () => {
  const o = consoleFactice();
  await o.a.recopie().activer(true);
  const r = await o.a.fetch(new Request("https://console.megga.ai/tableau?x=1", { headers: { host: "console.megga.ai" } }));
  assert.equal(r.status, 200);
  assert.deepEqual(o.appels().map((j) => [j[1], j[2]]), [[PORT_CONSOLE, SANTE_CONSOLE], [PORT_CONSOLE, "/tableau"]]);
  await o.a.geler("essai");
  assert.deepEqual(o.journal.filter((j) => j[0] === "signal"), [["signal", 15]]);
  const avant = o.journal.length;
  const gelee = await o.a.fetch(new Request("https://console.megga.ai/tableau"));
  assert.equal(gelee.status, 503);
  assert.equal(gelee.headers.get("retry-after"), "60");
  assert.equal(o.journal.length, avant, "rien n'est demandé au conteneur sous le gel");
});

test("le refus de l'amorce de la console se lit sur sa santé : le démarrage s'arrête, alerté, sans rien servir", async () => {
  const o = consoleFactice({ repondre: (chemin) => (chemin === SANTE_CONSOLE ? Response.json({ etat: "refus", raison: "restauration refusée par le témoin" }, { status: 503 }) : null) });
  await o.a.recopie().activer(true);
  await assert.rejects(o.a.pret(), /refus de l'amorce : restauration refusée par le témoin/);
  assert.deepEqual(o.appels().map((j) => [j[1], j[2]]), [[PORT_CONSOLE, SANTE_CONSOLE]]);
  assert.equal(o.c.running, false, "le conteneur est arrêté en douceur");
  assert.equal((await o.a.recopie().charger()).bail, null, "le bail est retiré");
  assert.equal((await o.a.etat()).alertes.at(-1).quoi, "refus");
});

test("l'export de la console : demandé sur son port, à /interne/exporter, avec le jeton interne tiré de son nom", async () => {
  const o = consoleFactice();
  await o.a.recopie().activer(true);
  const dernier = await o.a.exporter("quotidien", Date.UTC(2026, 10, 30, 2));
  assert.equal(dernier.cle, "quotidien/20261130T020000Z-0123456789abcdef.export");
  const [, port, chemin, corps, entetes] = o.appels().at(-1);
  assert.deepEqual([port, chemin], [PORT_CONSOLE, "/interne/exporter"]);
  assert.equal(entetes["x-megga-interne"], await jetonInterne("admin-console", "console"));
  assert.equal(JSON.parse(corps).genre, "quotidien");
  // exporterSiDu, emprunté, passe par l'enveloppe de la classe (this.exporter) : le quotidien du jour est déjà fait.
  assert.equal(await o.a.exporterSiDu(Date.UTC(2026, 10, 30, 3)), null);
  // Sans ADMIN_TOKEN dans le Worker de la console, pas de jeton interne : refusé, rien ne part.
  const sans = consoleFactice({ env: { ADMIN_TOKEN: undefined } });
  await assert.rejects(sans.a.jeton(), /ADMIN_TOKEN manquant/);
});

test("la migration de la console depuis Neon : gel, service « migration » avec l'adresse rangée dans l'objet, refus lu sur sa santé", async () => {
  await muet(async () => {
    const o = consoleFactice({ secrets: { DATABASE_URL: NEON } });
    await assert.rejects(o.a.migrer(), /geler d'abord/);
    await o.a.geler("migration de la console");
    const ouverte = await o.a.migrer();
    assert.equal(ouverte.etape, "copie");
    assert.equal(await o.a.avancerMigration(), true);
    const [, depart] = o.journal.findLast((j) => j[0] === "start");
    // Le service « migration » : l'adresse Neon, la base locale, et rien du service normal de la console.
    assert.deepEqual(depart.env, { MEGGA_RECOPIE: "1", DATABASE_URL: "sqlite:////data/base.db", DATABASE_URL_NEON: NEON });
    const interceptions = o.journal.filter((j) => j[0] === "interception");
    assert.deepEqual(interceptions.map((j) => j[1]), ["r2.megga.internal"], "jamais l'entrée des exports pour une migration");
    assert.equal(interceptions[0][2].reserve.famille, "console");
    assert.equal(interceptions[0][2].reserve.service, "migration");
    // Le suivi lit la santé du service sur le port et le chemin de la console ; il travaille : pas de refus.
    assert.equal(await o.a.refusDuService(o.c), null);
    assert.deepEqual(o.appels().at(-1).slice(1, 3), [PORT_CONSOLE, SANTE_CONSOLE]);
    // Une amorce qui refuse : la raison remonte.
    const refuse = consoleFactice({ repondre: (chemin) => (chemin === SANTE_CONSOLE ? Response.json({ etat: "refus", raison: "le secret a déjà été remis" }, { status: 503 }) : null) });
    assert.match(await refuse.a.refusDuService(refuse.c), /^le secret a déjà été remis \(le plus souvent/);
    // Sans adresse rangée dans l'objet (le secret du Worker ne compte pas) : pas de migration.
    const sans = consoleFactice({ env: { CONSOLE_BASE_URL: NEON } });
    await sans.a.geler("essai");
    await assert.rejects(sans.a.migrer(), /aucune base Neon pour cette cellule/);
  });
});

test("un chemin de santé écrit sans barre au début reste un chemin du conteneur", async () => {
  class SansBarre extends ConsoleFactice {
    static cheminSante = "api/sante";
  }
  const o = consoleFactice();
  Object.setPrototypeOf(o.a, SansBarre.prototype);
  await o.a.recopie().activer(true);
  await o.a.pret();
  assert.deepEqual(o.appels().map((j) => [j[2], j[5]]), [["/api/sante", "container"]]);
});

test("objetDe : la famille console dans le Worker de la console seulement ; la porte, sans la liaison CONSOLE, la refuse toujours", () => {
  const ns = (prefixe) => ({ jurisdiction: (j) => ({ idFromName: (n) => ({ name: n, toString: () => `${prefixe}-${j}-${n}` }), get: (id) => ({ id }) }) });
  const porte = { AGENTS_EUROPE: ns("eu"), AGENTS_ETATS_UNIS: ns("us"), ATELIER: ns("at") };
  const worker = { CONSOLE: ns("co") };
  const props = { famille: "console", juridiction: "eu", identifiant: "console", objet: "co-eu-console" };
  assert.equal(objetDe(worker, props).id.name, "console");
  // La porte : la table connaît la famille, mais la liaison manque ; ses propres familles marchent comme avant.
  assert.throws(() => objetDe(porte, props), /objet introuvable/);
  assert.equal(objetDe(porte, { famille: "atelier", juridiction: "eu", identifiant: "megga", objet: "at-eu-megga" }).id.name, "megga");
  // Le Worker de la console ne joint ni un client ni l'atelier ; la console n'existe qu'en Europe.
  assert.throws(() => objetDe(worker, { famille: "clients", juridiction: "eu", identifiant: "client-a", objet: "co-eu-client-a" }), /objet introuvable/);
  assert.throws(() => objetDe(worker, { famille: "atelier", juridiction: "eu", identifiant: "megga", objet: "co-eu-megga" }), /objet introuvable/);
  assert.throws(() => objetDe(worker, { ...props, juridiction: "us", objet: "co-us-console" }), /objet introuvable/);
  // Le nom des props doit redonner l'objet : jamais un autre objet de la console.
  assert.throws(() => objetDe(worker, { ...props, identifiant: "autre" }), /objet introuvable/);
  // Une liaison CONSOLE d'un autre genre (un service, pas un espace d'objets) : refus, pas un objet.
  assert.throws(() => objetDe({ CONSOLE: { fetch: () => null } }, props));
});

test("les points d'entrée dans le Worker de la console : la réserve et les exports joignent son objet par son nom ; sans la liaison, 503", async () => {
  const props = { v: 3, famille: "console", juridiction: "eu", identifiant: "console", objet: "id-console", dossier: `console/console/${"0".repeat(32)}`, bail: "b", secret: "s".repeat(32), lignee: 1 };
  const vide = { get: async () => null, head: async () => null, list: async () => ({ objects: [] }), put: async () => null, delete: async () => {} };
  for (const [Classe, hote] of [[Reserve, "r2.megga.internal"], [Exports, "exports.megga.internal"]]) {
    const appels = [];
    const espace = { idFromName: (n) => ({ name: n, toString: () => `id-${n}` }), get: (id) => (appels.push(id.name), { id }) };
    const avec = await new Classe({ props }, { CONSOLE: { jurisdiction: () => espace }, RECOPIES_EU: vide, EXPORTS_EU: vide }).fetch(new Request(`http://${hote}/recopie?list-type=2`));
    await avec.body?.cancel();
    assert.deepEqual(appels, ["console"], `${Classe.name} : l'objet de la console, joint par son nom`);
    // Le Worker de la porte, avec les mêmes props : mal configuré, rien n'est joint.
    const sans = await new Classe({ props }, { AGENTS_EUROPE: { jurisdiction: () => espace }, ATELIER: { jurisdiction: () => espace }, RECOPIES_EU: vide, EXPORTS_EU: vide }).fetch(new Request(`http://${hote}/recopie?list-type=2`));
    await sans.body?.cancel();
    assert.equal(sans.status, 503, Classe.name);
    assert.deepEqual(appels, ["console"], `${Classe.name} : la porte ne joint aucun objet pour la famille console`);
  }
});
