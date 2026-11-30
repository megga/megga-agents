// L'atelier sur l'option B (phase 5 de la base chez Cloudflare ; docs/base-cloudflare/README.md, 6.4) : les mêmes outils
// que les cellules des clients. Le gel (503 à Stripe et aux pilotes), la migration et le retour arrière menés par
// l'alarme, la demande d'export et la surveillance, la restauration, les routes d'administration.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AgentEurope, Atelier, OUTILS_DE_LA_BASE, jetonInterne } from "../src/agent.js";
import { recevoir } from "../src/index.js";
import { R2Simule } from "./outils/r2.js";

const NEON = "postgresql://role:secret@ep-essai.eu-central-1.aws.neon.tech/megga_atelier";
const EMP = { megga_abonnements: { lignes: 2, sha256: "a".repeat(64) } };
const CLE_PUBLIQUE = "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=";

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

/** L'objet de l'atelier, avec un faux conteneur qui note ce qu'il reçoit. */
function atelier({ secrets = { DATABASE_URL: NEON, STRIPE_CLE: "sk_essai", STRIPE_SIGNATURE: "whsec_essai" }, env = {}, repondre = null } = {}) {
  const journal = [];
  const stock = stockageMemoire();
  if (secrets) stock.m.set("secrets", secrets);
  let alarme = null;
  // Le service que fait tourner le conteneur, lu dans son environnement : le service normal de l'atelier a MEGGA_SERVICE,
  // le service « migration » l'adresse Neon, le service « restauration » ni l'un ni l'autre.
  const genre = (e = {}) => (e.MEGGA_SERVICE ? "normal" : e.DATABASE_URL_NEON ? "migration" : "restauration");
  const c = {
    running: false,
    service: null,
    start: (o) => (journal.push(["start", o]), (c.service = genre(o.env)), (c.running = true)),
    signal: async (n) => (journal.push(["signal", n]), (c.running = false)),
    destroy: async () => (journal.push(["destroy"]), (c.running = false)),
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u, o = {}) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        journal.push(["conteneur", chemin, o.body ?? null, o.headers ?? null]);
        if (repondre) {
          const r = await repondre(chemin, o);
          if (r) return r;
        }
        if (chemin === "/sante" && c.sante) return c.sante();
        if (chemin === "/interne/exporter") {
          const { genre } = JSON.parse(o.body);
          return Response.json({ cle: `${genre}/20261128T020000Z-0123456789abcdef.export`, octets: 1234, lignes: 56, duree_s: 0.5 });
        }
        return Response.json({ ok: true });
      },
    }),
  };
  const attentes = [];
  const ctx = {
    id: { name: "megga", toString: () => "e".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: (p) => attentes.push(p),
    storage: { ...stock, getAlarm: async () => alarme, setAlarm: async (t) => void (alarme = t), deleteAlarm: async () => void (alarme = null) },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }) },
  };
  const a = new Atelier(ctx, { ADMIN_TOKEN: "admin", PORTE_URL: "https://porte", RECOPIES_EU: new R2Simule(), EXPORTS_EU: new R2Simule(), SAUVEGARDES_CLE_PUBLIQUE: CLE_PUBLIQUE, ...env });
  // Le démarrage, sans la sonde de santé : l'environnement qu'il remettrait au conteneur (le vrai, celui de l'atelier).
  a.demarrer = async () => {
    if (await a.gel()) throw new Error("cellule gelée");
    if (!c.running) {
      const e = await a.environnement();
      if (await a.recopie().active()) await a.demarrerRecopie(c, e);
      else c.start({ env: e });
    }
  };
  return {
    a, c, journal, stock, attentes,
    alarme: () => alarme,
    perdreAlarme: () => void (alarme = null),
    signaux: () => journal.filter((j) => j[0] === "signal"),
  };
}

const tic = () => new Promise((r) => setImmediate(r));

/**
 * Des tours de boucle jusqu'à ce que `condition` tienne (5 s au plus) : jamais un nombre fixe de tours quand ce qu'on
 * attend passe par la crypto (le jeton interne) ou une autre tâche hors de la boucle, plus lente sur la machine de la CI.
 */
async function jusqua(condition, quoi = "la condition") {
  const fin = Date.now() + 5_000;
  while (!condition()) {
    if (Date.now() > fin) throw new Error(`${quoi} n'arrive pas`);
    await tic();
  }
}

async function ecrire(etat, txid) {
  const e = await etat.charger();
  const d = await etat.debut({ bail: e.bail.id, operation: "put", niveau: 0, max: txid });
  assert.equal(d.ok, true, JSON.stringify(d));
  await etat.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: txid });
}

/** Le service lancé par la dernière alarme : ses props et son environnement. */
function dernierService(o) {
  const [, depart] = o.journal.filter((j) => j[0] === "start").at(-1);
  const props = o.journal.filter((j) => j[0] === "interception" && j[1] === "r2.megga.internal").at(-1)[2].reserve;
  return { env: depart.env, props };
}

async function servirEtape(o, compte_rendu, { txid = null } = {}) {
  const { props } = dernierService(o);
  const r = o.a.recopie();
  await r.pourReserve({ bail: props.bail, remettre: true, protocoles: [1, 2, 3] });
  if (txid) for (let t = 1; t <= txid; t++) await ecrire(r, t);
  assert.deepEqual(await o.a.reserveMigration({ bail: props.bail, secret: props.secret, compte_rendu }), { ok: true });
  o.c.running = false;
}

const copieReussie = (txid) => ({ ok: true, etape: "copie", txid, lignes: 4, tables: 1, neon: EMP, attendu: EMP, touchees: [], effacees: 0, ecarts: [], comparees: 2, duree_s: 1.5 });
const verificationReussie = () => ({ ok: true, etape: "verification", lignes: 2, tables: 1, ecarts: [], comparees: 2, duree_s: 1.1 });

test("l'atelier reçoit tels quels les outils de la base des cellules des clients, et a tout ce qu'ils lisent", () => {
  assert.equal(OUTILS_DE_LA_BASE.length, 14);
  for (const nom of OUTILS_DE_LA_BASE) {
    assert.equal(typeof Atelier.prototype[nom], "function", nom);
    assert.equal(Atelier.prototype[nom], AgentEurope.prototype[nom], nom);
  }
  // L'export : l'enveloppe de l'Atelier (il compte comme une requête en cours) autour de celui des clients.
  assert.notEqual(Atelier.prototype.exporter, AgentEurope.prototype.exporter);
  // Ce que lisent les méthodes empruntées (et l'export des clients, que l'enveloppe appelle) existe sur l'Atelier : une
  // méthode de sa chaîne, ou un champ posé quelque part dans le fichier ; ni super, ni champ privé (relecture de la phase 5).
  const AgentClient = Object.getPrototypeOf(AgentEurope);
  const source = readFileSync(new URL("../src/agent.js", import.meta.url), "utf8");
  const champs = new Set([...source.matchAll(/this\.([A-Za-z_$][\w$]*)\s*(\?\?=|=(?!=)|-=|\+=)/g)].map((x) => x[1]));
  for (const nom of [...OUTILS_DE_LA_BASE, "exporter"]) {
    const corps = String(AgentClient.prototype[nom]);
    assert.ok(!/\bsuper\b/.test(corps) && !/this\.#/.test(corps), nom);
    const lus = [...new Set([...corps.matchAll(/this\.([A-Za-z_$][\w$]*)/g)].map((x) => x[1]))];
    const absents = lus.filter((x) => !(x in Atelier.prototype) && !champs.has(x) && !["ctx", "env", "constructor"].includes(x));
    assert.deepEqual(absents, [], nom);
  }
});

test("le gel de l'atelier : Stripe et les pilotes reçoivent 503 avec un délai, rien ne démarre", async () => {
  const o = atelier();
  await o.a.geler("migration de l'atelier");
  o.a.demarrer = async () => {
    throw new Error("ne doit pas démarrer");
  };
  for (const chemin of ["/stripe", "/pilotage/releve", "/atelier/clients"]) {
    const r = await o.a.fetch(new Request(`http://atelier${chemin}`, { method: "POST", body: "{}" }));
    assert.equal(r.status, 503, chemin);
    assert.equal(r.headers.get("retry-after"), "60", chemin);
  }
  assert.ok(!o.journal.some((j) => j[0] === "start"));
});

test("l'atelier migre comme une cellule : gel, copie, vérification, bascule ; son adresse Neon gardée à part, jamais remise", async () => {
  const o = atelier();
  await o.a.pret();
  assert.equal(o.journal.at(-1)[1].env.DATABASE_URL, NEON, "l'atelier tourne sur Neon");
  await assert.rejects(o.a.migrer(), /geler d'abord/);
  await o.a.geler("migration de l'atelier");
  const m = await o.a.migrer();
  assert.deepEqual([m.lignee, m.etape], [1, "copie"]);
  await o.a.alarm();
  const s = dernierService(o);
  assert.deepEqual(s.env, { MEGGA_RECOPIE: "1", DATABASE_URL: "sqlite:////data/base.db", DATABASE_URL_NEON: NEON }, "ni Stripe, ni la clé de pilotage, ni le jeton");
  assert.deepEqual([s.props.famille, s.props.identifiant, s.props.service, s.props.lignee, s.props.lecture], ["atelier", "megga", "migration", 1, false]);
  await servirEtape(o, copieReussie(1), { txid: 1 });
  await o.a.alarm();
  assert.equal((await o.a.recopie().charger()).migration.etape, "verification");
  await o.a.alarm();
  assert.equal(dernierService(o).props.lecture, true);
  await servirEtape(o, verificationReussie());
  await o.a.alarm();
  const base = await o.a.base();
  assert.deepEqual([base.recopie.active, base.recopie.migration.etape], [true, "basculee"]);
  assert.deepEqual(o.stock.m.get("secrets"), { STRIPE_CLE: "sk_essai", STRIPE_SIGNATURE: "whsec_essai", DATABASE_URL_NEON: NEON });
  assert.ok(base.gel, "gelé jusqu'à ce qu'une personne lise le compte rendu");
  assert.ok(o.stock.m.get("exports").depuis, "l'âge des exports se compte depuis la bascule");
  // Le dégel : l'atelier sur sa base locale, sans l'adresse Neon, avec Stripe et son jeton interne ; les exports de la
  // surveillance (le mensuel du mois, puis le quotidien), demandés avec ce jeton.
  await o.a.degeler();
  await o.a.alarm();
  const normal = o.journal.filter((j) => j[0] === "start").at(-1)[1].env;
  assert.equal(normal.DATABASE_URL, "sqlite:////data/base.db");
  assert.equal(normal.DATABASE_URL_NEON, undefined);
  assert.deepEqual([normal.MEGGA_SERVICE, normal.MEGGA_RECOPIE, normal.STRIPE_CLE], ["atelier", "1", "sk_essai"]);
  assert.equal(normal.INTERNE_TOKEN, await jetonInterne("admin", "megga"));
  assert.equal(normal.MEGGA_SAUVEGARDES_CLE, CLE_PUBLIQUE);
  const exports = o.journal.filter((j) => j[0] === "conteneur" && j[1] === "/interne/exporter");
  assert.deepEqual(exports.map((j) => JSON.parse(j[2]).genre), ["mensuel", "quotidien"]);
  assert.equal(exports[0][3]["x-megga-interne"], normal.INTERNE_TOKEN);
  assert.equal(o.stock.m.get("exports").dernier.genre, "quotidien");
  assert.ok(o.alarme() > Date.now(), "l'alarme reste posée : l'export du jour, la purge des lignées");
});

test("le retour arrière de l'atelier : le service lit la lignée, l'atelier repart sur Neon, son adresse remise", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON, STRIPE_CLE: "sk_essai" } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await assert.rejects(o.a.revenir(), /geler d'abord/);
  await o.a.geler("incident pendant la surveillance");
  assert.equal((await o.a.revenir()).etape, "retour");
  await o.a.alarm();
  const s = dernierService(o);
  assert.deepEqual([s.props.famille, s.props.service, s.props.lecture, s.env.DATABASE_URL_NEON], ["atelier", "migration", true, NEON]);
  await servirEtape(o, { ok: true, etape: "retour", lignes: 9, tables: 1, ecarts: [], comparees: 9 });
  await o.a.alarm();
  const base = await o.a.base();
  assert.deepEqual([base.recopie.active, base.recopie.migration.etape], [false, "revenue"]);
  assert.deepEqual(o.stock.m.get("secrets"), { STRIPE_CLE: "sk_essai", DATABASE_URL: NEON });
  await o.a.degeler();
  await o.a.pret();
  assert.equal(o.journal.filter((j) => j[0] === "start").at(-1)[1].env.DATABASE_URL, NEON, "de nouveau sur Neon");
  // Sur Neon, l'alarme suit seulement la lignée abandonnée (sa suppression, 192 heures après) : elle ne réveille rien.
  const avant = o.journal.length;
  o.c.running = false;
  await o.a.alarm();
  assert.equal(o.journal.length, avant, "aucun démarrage");
  assert.ok(o.alarme() > Date.now());
});

test("pendant la migration de l'atelier, un redémarrage (après un déploiement, de nouveaux secrets) n'arrête pas le service", async () => {
  const o = atelier();
  await o.a.pret();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  assert.equal(o.c.running, true, "le service « migration » tourne");
  const signaux = o.journal.filter((j) => j[0] === "signal").length;
  assert.equal(await o.a.redemarrer(), false);
  await o.a.poserSecrets({ STRIPE_CLE: "sk_neuve" });
  assert.equal(o.journal.filter((j) => j[0] === "signal").length, signaux, "aucun arrêt");
  assert.equal(o.c.running, true);
});

test("l'atelier se restaure à un instant donné, comme une cellule", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  // Un instant avant l'ouverture de la lignée : refusé, avant tout gel.
  await assert.rejects(o.a.restaurer({ quand: Date.now() - 3_600_000 }), /aucune lignée/);
  assert.equal(await o.a.gel(), null);
  const rest = await o.a.restaurer({ quand: Date.now() });
  assert.equal(rest.etape, "service");
  await o.a.alarm();
  const s = dernierService(o);
  assert.deepEqual([s.props.famille, s.props.service, s.env.DATABASE_URL_NEON], ["atelier", "restauration", undefined], "jamais l'adresse Neon");
  // Le service écrit la lignée neuve, rend compte, s'arrête : l'atelier bascule, et le gel de la restauration tombe.
  await ecrire(r, 1);
  assert.deepEqual(await o.a.reserveRestauration({ bail: s.props.bail, secret: s.props.secret, compte_rendu: { ok: true, txid: 1, duree_s: 2 } }), { ok: true });
  o.c.running = false;
  await o.a.alarm();
  assert.equal((await r.charger()).lignee, 2);
  assert.equal(await o.a.gel(), null);
  assert.equal((await o.a.base()).restaurations.at(-1).ok, true);
  // Une seconde restauration dont le service refuse (son /sante le dit) : elle échoue tout de suite, l'atelier reste gelé
  // sur sa lignée, avec l'alerte à acquitter.
  await o.a.pret();
  await o.a.restaurer({ quand: Date.now() });
  await o.a.alarm();
  o.c.sante = () => Response.json({ ok: false, etat: "refus", raison: "restauration refusée par l'amorce" }, { status: 503 });
  await o.a.alarm();
  const echec = (await o.a.base()).restaurations.at(-1);
  assert.deepEqual([echec.ok, (await r.charger()).lignee], [false, 2]);
  assert.match(echec.raison, /refus de l'amorce/);
  assert.ok(await o.a.gel());
  assert.ok(o.stock.m.get("alertes").some((x) => x.quoi === "recopie_restauration" && !x.resolue));
});

test("les routes de la base de l'atelier : migrer, revenir, restaurer, exporter et ses exports ; ni activer, ni effacer, ni l'exercice", async () => {
  const o = atelier();
  const appels = [];
  const agent = new Proxy(o.a, {
    get: (cible, nom) => (["migrer", "revenir", "restaurer", "exporter"].includes(nom) ? async (...x) => (appels.push([nom, ...x]), { ok: true }) : typeof cible[nom] === "function" ? cible[nom].bind(cible) : cible[nom]),
  });
  const exportsEu = new R2Simule();
  const env = { ADMIN_TOKEN: "admin", ATELIER: { jurisdiction: () => ({ getByName: () => agent }) }, EXPORTS_EU: exportsEu, CLIENT_EXERCICES: "megga" };
  const appel = (chemin, corps = {}, methode = "POST") =>
    recevoir(new Request(`https://porte${chemin}`, { method: methode, headers: { authorization: "Bearer admin" }, ...(methode === "POST" ? { body: JSON.stringify(corps) } : {}) }), env);
  for (const action of ["migrer", "revenir"]) assert.equal((await appel(`/admin/atelier/base/${action}`)).status, 200, action);
  assert.equal((await appel("/admin/atelier/base/restaurer", { quand: "2026-11-28T10:00:00Z" })).status, 200);
  assert.equal((await appel("/admin/atelier/base/exporter", { genre: "mensuel" })).status, 200);
  assert.deepEqual(appels.map((a) => a[0]), ["migrer", "revenir", "restaurer", "exporter"]);
  assert.equal(appels[3][1], "mensuel");
  for (const action of ["activer", "effacer", "exercice"]) {
    const r = await appel(`/admin/atelier/base/${action}`, { personne: "+41790000001", action: "panne" });
    assert.equal(r.status, 404, action);
    assert.match(await r.text(), /pas pour l'atelier/);
  }
  // Les exports de l'atelier, lus dans le seau de sa juridiction (atelier/megga/<incarnation>) : sans incarnation, aucun.
  assert.deepEqual(await (await appel("/admin/atelier/base/exports", {}, "GET")).json(), { exports: [] });
  await o.a.assurerIncarnation();
  const incarnation = (await o.a.recopie().charger()).incarnation;
  await exportsEu.put(`quotidien/atelier/megga/${incarnation}/20261128T020000Z-0123456789abcdef.export`, "megga-export 1\n{}\ncontenu chiffré");
  await exportsEu.put(`quotidien/clients/autre/${incarnation}/20261128T020000Z-0123456789abcdef.export`, "x");
  const liste = await (await appel("/admin/atelier/base/exports", {}, "GET")).json();
  assert.deepEqual(liste.exports.map((e) => e.cle), ["quotidien/20261128T020000Z-0123456789abcdef.export"]);
  const entete = await appel("/admin/atelier/base/exports/quotidien/20261128T020000Z-0123456789abcdef.export", {}, "GET");
  assert.equal(await entete.text(), "megga-export 1\n{}\n");
});

test("relecture : un redémarrage différé (posé pendant une requête) n'arrête pas un service lancé entre-temps", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.arreterEnDouceur("veille");
  // Une requête démarre l'atelier à froid ; la sonde de /sante attend.
  let lacher;
  const sonde = new Promise((ok, ko) => (lacher = { ok, ko }));
  const normal = o.a.demarrer;
  o.a.demarrer = async () => {
    await normal();
    await sonde;
  };
  const requete = o.a.fetch(new Request("http://atelier/atelier/alertes/evaluer", { method: "POST" }));
  await jusqua(() => o.c.running, "le démarrage du conteneur par la requête");
  // /admin/redemarrer après un déploiement : une requête en cours, le redémarrage est différé. Puis une restauration.
  assert.equal(await o.a.redemarrer(), true);
  await o.a.restaurer({ quand: Date.now() });
  await o.a.alarm();
  assert.deepEqual(Object.keys(o.journal.filter((j) => j[0] === "start").at(-1)[1].env).sort(), ["DATABASE_URL", "MEGGA_RECOPIE"], "le service « restauration » tourne");
  const signaux = o.journal.filter((j) => j[0] === "signal").length;
  lacher.ko(new Error("le conteneur ne répond pas"));
  await requete.catch(() => {});
  await Promise.all(o.attentes);
  assert.equal(o.journal.filter((j) => j[0] === "signal").length, signaux, "aucun SIGTERM au service");
  assert.equal(o.c.running, true);
});

test("relecture : un export de l'atelier compte comme une requête en cours ; un redémarrage attend sa fin", async () => {
  let lacherExport;
  const exportEnCours = new Promise((ok) => (lacherExport = ok));
  const o = atelier({
    secrets: { DATABASE_URL_NEON: NEON },
    repondre: async (chemin) => {
      if (chemin !== "/interne/exporter") return null;
      await exportEnCours;
      if (!o.c.running) throw new TypeError("Network connection lost");
      return null;
    },
  });
  await o.a.recopie().activer(true);
  await o.a.pret();
  const ex = o.a.exporter("quotidien");
  await jusqua(() => o.journal.some((j) => j[0] === "conteneur" && j[1] === "/interne/exporter"), "la demande d'export au conteneur");
  assert.equal(await o.a.redemarrer(), true, "différé");
  assert.equal(o.c.running, true, "l'export continue");
  lacherExport();
  assert.equal((await ex).genre, "quotidien");
  await Promise.all(o.attentes);
  assert.equal(o.c.running, false, "puis le redémarrage, en douceur");
});

test("relecture : l'adresse Neon gardée de l'atelier se pose, comme celle d'un client (un mot de passe changé avant un retour)", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON, STRIPE_CLE: "sk_essai" } });
  await o.a.recopie().activer(true);
  assert.deepEqual(await o.a.poserSecrets({ DATABASE_URL_NEON: "postgresql://role:neuf@ep-essai.eu-central-1.aws.neon.tech/megga_atelier" }), ["DATABASE_URL_NEON"]);
  assert.match(o.stock.m.get("secrets").DATABASE_URL_NEON, /neuf/);
  await o.a.pret();
  assert.equal(o.journal.filter((j) => j[0] === "start").at(-1)[1].env.DATABASE_URL_NEON, undefined, "jamais au service normal");
});

test("relecture : une requête repose l'alarme perdue de l'atelier sur l'option B (Cloudflare abandonne une alarme après six échecs)", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON } });
  await o.a.recopie().activer(true);
  assert.equal(o.alarme(), null);
  await o.a.geler("essai");
  await o.a.fetch(new Request("http://atelier/atelier/alertes/evaluer", { method: "POST" }));
  assert.ok(o.alarme() > Date.now() && o.alarme() <= Date.now() + 5 * 60_000, "reposée, même sous le gel");
  // Sur Neon, sans lignée à supprimer : aucune alarme, comme avant.
  const neon = atelier();
  await neon.a.fetch(new Request("http://atelier/atelier/clients"));
  assert.equal(neon.alarme(), null);
});

test("relecture : sur l'option B, gelé ou sans export dû, l'alarme de l'atelier ne démarre rien et se repose ; sur Neon, après une copie ratée, une passe par heure", async () => {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  o.stock.m.set("exports", { depuis: Date.now(), quotidien: Date.now(), mois: new Date().toISOString().slice(0, 7), dernier: { quand: Date.now(), genre: "quotidien" } });
  await o.a.arreterEnDouceur("veille");
  const avant = o.journal.filter((j) => j[0] === "start").length;
  await o.a.alarm();
  assert.equal(o.journal.filter((j) => j[0] === "start").length, avant);
  await o.a.geler("essai");
  await o.a.alarm();
  assert.equal(o.journal.filter((j) => j[0] === "start").length, avant);
  assert.ok(o.alarme() > Date.now());
  // Une copie ratée : l'atelier repart sur Neon, sa lignée abandonnée attend sa suppression (192 heures).
  const n = atelier();
  await n.a.pret();
  await n.a.geler("migration");
  await n.a.migrer();
  await n.a.alarm();
  n.c.running = false;
  await n.a.avancerMigration((await n.a.recopie().charger()).migration.lance + 60_000);
  assert.equal((await n.a.recopie().charger()).abandonnees.length, 1);
  await n.a.degeler();
  await n.a.alarm();
  assert.ok(n.alarme() - Date.now() > 50 * 60_000, "une passe par heure, pas toutes les 4 minutes");
});

// La relecture de la ronde (d2ca255a) : la veille reposée sur Neon, et deux propriétés que la suite ne voyait pas (un
// mutant de chacune la laissait verte).

const tics = async (n = 20) => {
  for (let i = 0; i < n; i++) await tic();
};

/** Une réponse du conteneur qu'on libère à la main. */
function porteManuelle() {
  let ouvrir;
  const p = new Promise((ok) => (ouvrir = ok));
  return { p, ouvrir: () => ouvrir() };
}

/** Un atelier sur l'option B, une lignée écrite, le conteneur normal arrêté (prêt pour une restauration). */
async function atelierOptionB(options = {}) {
  const o = atelier({ secrets: { DATABASE_URL_NEON: NEON }, ...options });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.arreterEnDouceur("veille");
  return o;
}

test("relecture de la ronde : sur Neon avec une lignée abandonnée, une requête repose l'alarme perdue à la passe d'une heure, pas à 4 minutes", async () => {
  const n = atelier();
  await n.a.pret();
  await n.a.geler("migration");
  await n.a.migrer();
  await n.a.alarm();
  n.c.running = false;
  await n.a.avancerMigration((await n.a.recopie().charger()).migration.lance + 60_000);
  assert.equal((await n.a.recopie().charger()).abandonnees.length, 1);
  await n.a.degeler();
  await n.a.alarm();
  assert.ok(n.alarme() - Date.now() > 50 * 60_000, "la passe d'une heure, posée par l'alarme");
  n.perdreAlarme(); // six échecs : Cloudflare l'abandonne
  await n.a.fetch(new Request("http://atelier/atelier/clients"));
  assert.ok(n.alarme() - Date.now() > 50 * 60_000, `reposée dans ${Math.round((n.alarme() - Date.now()) / 60_000)} minute(s)`);
});

test("relecture de la ronde : le compte des requêtes en cours ne fuit jamais (un export refusé, en échec ou coupé, une requête coupée) ; un redémarrage différé est servi", async () => {
  // Un genre refusé, un atelier sur Neon, un atelier gelé : l'export lève avant le conteneur.
  const o1 = atelier({ secrets: { DATABASE_URL_NEON: NEON } });
  await o1.a.recopie().activer(true);
  await assert.rejects(o1.a.exporter("hebdomadaire"), /genre/);
  assert.equal(o1.a.enCours, 0);
  const o2 = atelier();
  await assert.rejects(o2.a.exporter("quotidien"), /pas sur l'option B/);
  assert.equal(o2.a.enCours, 0);
  await o1.a.geler("essai");
  await assert.rejects(o1.a.exporter("quotidien"), /gelée/);
  assert.equal(o1.a.enCours, 0);
  // Le conteneur répond 500, ou la connexion se coupe : un redémarrage demandé pendant l'export est servi à sa fin.
  for (const issue of ["500", "coupure"]) {
    const porte = porteManuelle();
    const o = atelier({
      secrets: { DATABASE_URL_NEON: NEON },
      repondre: async (chemin) => {
        if (chemin !== "/interne/exporter") return null;
        await porte.p;
        if (issue === "500") return Response.json({ erreur: "disque plein" }, { status: 500 });
        throw new TypeError("Network connection lost");
      },
    });
    await o.a.recopie().activer(true);
    await o.a.pret();
    const ex = o.a.exporter("quotidien").catch((e) => e);
    await tics();
    assert.equal(await o.a.redemarrer(), true, issue);
    porte.ouvrir();
    assert.ok((await ex) instanceof Error, issue);
    await Promise.all(o.attentes);
    assert.deepEqual([o.a.enCours, o.signaux().length], [0, 1], issue);
  }
  // Une requête dont le conteneur ne répond pas.
  const o3 = atelier({ repondre: async (chemin) => (chemin === "/atelier/x" ? Promise.reject(new TypeError("Network connection lost")) : null) });
  await o3.a.pret();
  await assert.rejects(o3.a.fetch(new Request("http://atelier/atelier/x", { method: "POST" })));
  assert.equal(o3.a.enCours, 0);
});

test("relecture de la ronde : une requête ne remplace jamais l'alarme d'une restauration ou d'une migration ; pendant leur gestionnaire, la sienne cède", async () => {
  // La restauration : l'alarme immédiate de restaurer(), puis celle de son suivi (5 s).
  const o = await atelierOptionB();
  await o.a.restaurer({ quand: Date.now() });
  const immediate = o.alarme();
  await o.a.fetch(new Request("http://atelier/stripe", { method: "POST", body: "{}" }));
  assert.equal(o.alarme(), immediate, "l'alarme immédiate de la restauration reste");
  await o.a.alarm();
  const suivi = o.alarme();
  assert.ok(suivi - Date.now() <= 5_000);
  await o.a.fetch(new Request("http://atelier/stripe", { method: "POST", body: "{}" }));
  assert.equal(o.alarme(), suivi, "le suivi de 5 s reste");
  // La migration de l'atelier sur Neon : de même.
  const n = atelier();
  await n.a.pret();
  await n.a.geler("migration");
  await n.a.migrer();
  const lancer = n.alarme();
  await n.a.fetch(new Request("http://atelier/pilotage/releve", { method: "POST", body: "{}" }));
  assert.equal(n.alarme(), lancer);
  await n.a.alarm();
  const suiviMigration = n.alarme();
  await n.a.fetch(new Request("http://atelier/pilotage/releve", { method: "POST", body: "{}" }));
  assert.equal(n.alarme(), suiviMigration);
  // Pendant le gestionnaire (la plateforme y rend getAlarm() nul) : la requête repose sa veille, que le gestionnaire
  // remplace ensuite par son suivi de 5 s.
  const p = await atelierOptionB();
  await p.a.pret();
  await p.a.restaurer({ quand: Date.now() });
  const lent = porteManuelle();
  const signal = p.c.signal;
  p.c.signal = async (x) => {
    await lent.p;
    return signal(x);
  };
  p.perdreAlarme();
  const gestionnaire = p.a.alarm();
  await tics();
  await p.a.fetch(new Request("http://atelier/stripe", { method: "POST", body: "{}" }));
  assert.ok(p.alarme() - Date.now() > 3 * 60_000, "la requête a reposé la veille pendant le gestionnaire");
  lent.ouvrir();
  await gestionnaire;
  assert.ok(p.alarme() - Date.now() <= 5_000, "puis le suivi de la restauration");
  assert.equal(p.c.service, "restauration");
});

test("relecture de la seconde ronde : une migration en cours dont l'alarme s'est perdue est reprise à la veille de 4 minutes, avec ou sans lignée abandonnée", async () => {
  for (const abandonnee of [true, false]) {
    const n = atelier();
    await n.a.pret();
    if (abandonnee) {
      // Une première migration ratée : sa lignée est abandonnée (192 heures).
      await n.a.geler("migration");
      await n.a.migrer();
      await n.a.alarm();
      n.c.running = false;
      await n.a.avancerMigration((await n.a.recopie().charger()).migration.lance + 60_000);
      assert.equal((await n.a.recopie().charger()).abandonnees.length, 1);
    } else {
      await n.a.geler("migration");
    }
    // La suivante, lancée par l'alarme, sous le gel (Stripe reçoit 503).
    await n.a.migrer();
    await n.a.alarm();
    assert.equal(await n.a.migrationEnCours(), true);
    n.perdreAlarme(); // six échecs : Cloudflare l'abandonne
    await n.a.fetch(new Request("http://atelier/atelier/alertes/evaluer", { method: "POST" })); // le déclencheur, toutes les 5 minutes
    assert.ok(n.alarme() !== null && n.alarme() - Date.now() <= 4 * 60_000, `abandonnée : ${abandonnee} ; alarme : ${n.alarme()}`);
  }
});
