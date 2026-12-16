// Le journal central du moteur (06.12.2026) : les gestes sur la base de chaque cellule et les envois refusés par Meta, rangés
// dans l'annuaire, lus d'un coup par l'atelier (GET /admin/journal) pour l'onglet Moteur de la console.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { AgentEurope, Atelier } from "../src/agent.js";
import { recevoir } from "../src/index.js";
import { JOURS_GARDES_JOURNAL, issueDe, lireJournal, nettoyerDetail, nettoyerEnvois, noterGeste, quiValide, rangerEnvois } from "../src/journal.js";
import { nettoyer, ranger } from "../src/releves.js";

const JOUR = 86400 * 1000;
const MAINTENANT = Date.parse("2026-12-06T12:00:00Z");
const REF = (n) => n.toString(16).padStart(32, "0");

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_annuaire.sql", "0002_versions.sql", "0003_sans_whatsapp.sql", "0004_releves.sql", "0005_incarnation.sql", "0006_journal.sql"]) {
    db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
  }
  const requete = (sql, args = []) => ({
    bind: (...a) => requete(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { meta: { changes: Number(r.changes) } };
    },
  });
  return { prepare: (sql) => requete(sql), batch: async (l) => Promise.all(l.map((e) => e.run())), brut: db };
}

const lignes = (db) => db.brut.prepare("SELECT client, genre, action, resultat, raison, qui, detail, ref FROM journal ORDER BY quand, id").all();
const params = (o) => new URLSearchParams(o);

test("un geste noté : le détail en champs séparés, sans numéro ni clé inconnue ; qui, seulement un identifiant", async () => {
  const db = d1();
  assert.equal(await noterGeste(db, { client: "essai", genre: "base", action: "geler", qui: "u_Membre-1",
    detail: { raison: "appel du +41 79 000 00 00", lignes: 3, "Clé libre": "x", objet: { a: 1 }, recopie_confirmee: true } }, MAINTENANT), true);
  assert.equal(await noterGeste(db, { client: "essai", genre: "base", action: "geler", qui: "anne@exemple.ch" }, MAINTENANT), true);
  const [l, m] = lignes(db);
  assert.equal(l.qui, "u_Membre-1");
  assert.equal(m.qui, null, "une adresse n'est jamais notée comme auteur");
  assert.deepEqual(JSON.parse(l.detail), { raison: "appel du …", lignes: 3, recopie_confirmee: true });
  assert.ok(!JSON.stringify(lignes(db)).includes("4179"));
  // Un client mal formé, un genre ou un résultat inconnus : rien n'est écrit.
  assert.equal(await noterGeste(db, { client: "Pas Un Client", genre: "base", action: "x" }, MAINTENANT), false);
  assert.equal(await noterGeste(db, { client: "essai", genre: "autre", action: "x" }, MAINTENANT), false);
  assert.equal(await noterGeste(db, { client: "essai", genre: "base", action: "x", resultat: "peut-être" }, MAINTENANT), false);
  // Sans annuaire, ou sur une erreur de la base : faux, jamais une exception (le journal ne bloque aucune action).
  assert.equal(await noterGeste(undefined, { client: "essai", genre: "base", action: "x" }), false);
  assert.equal(await noterGeste({ prepare: () => { throw new Error("D1 en panne"); } }, { client: "essai", genre: "base", action: "x" }), false);
  assert.equal(quiValide("membre_1"), "membre_1");
  assert.equal(quiValide("+41790000000"), null);
  assert.equal(nettoyerDetail([1, 2]), null);
});

test("le résultat lu dans le texte de l'audit : refusé ou échec, avec sa raison", () => {
  assert.deepEqual(issueDe("dégelée"), { resultat: "ok", raison: null });
  assert.deepEqual(issueDe("refusé : une restauration est en cours"), { resultat: "refuse", raison: "une restauration est en cours" });
  assert.deepEqual(issueDe("quotidien, échec : export quotidien refusé (500)"), { resultat: "refuse", raison: "export quotidien refusé (500)" });
});

test("la garde : 90 jours, au moins 45 ; ce qui est plus ancien s'efface à l'écriture suivante", async () => {
  assert.ok(JOURS_GARDES_JOURNAL >= 45);
  const db = d1();
  await noterGeste(db, { client: "essai", genre: "base", action: "ancien", quand: MAINTENANT - (JOURS_GARDES_JOURNAL + 1) * JOUR }, MAINTENANT - (JOURS_GARDES_JOURNAL + 1) * JOUR);
  await noterGeste(db, { client: "essai", genre: "base", action: "garde", quand: MAINTENANT - 46 * JOUR }, MAINTENANT - 46 * JOUR);
  await noterGeste(db, { client: "essai", genre: "base", action: "neuf" }, MAINTENANT);
  assert.deepEqual(lignes(db).map((l) => l.action), ["garde", "neuf"]);
});

test("les envois refusés d'un relevé : code et message séparés, une seule fois chacun, rien de privé", async () => {
  const brut = [
    { ref: REF(1), quand: MAINTENANT / 1000 - 60, code: "131026", message: "Message undeliverable" },
    { ref: REF(2), quand: MAINTENANT / 1000 - 30, code: "?", message: "Re-engagement message to +41790000000" },
    { ref: "pas-une-cle", quand: MAINTENANT / 1000, code: "1", message: "x" },
    { ref: REF(3), quand: MAINTENANT / 1000 - 40 * 86400, code: "1", message: "trop ancien" },
  ];
  const envois = nettoyerEnvois(brut, MAINTENANT);
  assert.deepEqual(envois, [
    { ref: REF(1), quand: MAINTENANT - 60000, code: "131026", message: "Message undeliverable" },
    { ref: REF(2), quand: MAINTENANT - 30000, code: null, message: "Re-engagement message to …" },
  ]);
  const db = d1();
  assert.equal(await rangerEnvois(db, "essai", envois, MAINTENANT), 2);
  assert.equal(await rangerEnvois(db, "essai", envois, MAINTENANT), 0, "un relevé relu ne double rien");
  const l = lignes(db);
  assert.deepEqual(l.map((x) => [x.genre, x.action, x.resultat, x.raison]), [
    ["envois", "envoi_refuse", "refuse", "Message undeliverable"], ["envois", "envoi_refuse", "refuse", "Re-engagement message to …"]]);
  assert.deepEqual(JSON.parse(l[0].detail), { code: "131026", message: "Message undeliverable" });
  // Le relevé rangé : les envois vont au journal central, pas dans le relevé chiffré de l'annuaire.
  const jour = new Date().toISOString().slice(0, 10);
  const releve = nettoyer({ forme: 1, image: {}, jours: { [jour]: { tours: 1 } }, envois_refuses: [{ ...brut[0], ref: REF(9), quand: Date.now() / 1000 }] });
  assert.equal(releve.envois_refuses.length, 1);
  assert.equal(nettoyer({ forme: 1, image: {}, jours: { [jour]: { tours: 1 } } }).envois_refuses, undefined, "un relevé d'avant reste le même");
  await ranger(db, "essai", releve, { demarre: true });
  assert.equal(db.brut.prepare("SELECT COUNT(*) AS n FROM journal WHERE ref = ?").get(REF(9)).n, 1);
  assert.ok(!db.brut.prepare("SELECT chiffres FROM releves").get().chiffres.includes("undeliverable"));
});

test("la lecture : filtres, périmètre d'un membre, pages, nombres par tranche", async () => {
  const db = d1();
  const geste = (client, action, minutes, plus = {}) =>
    noterGeste(db, { client, genre: "base", action, quand: MAINTENANT - minutes * 60000, ...plus }, MAINTENANT);
  await geste("alpha", "geler", 10, { qui: "m1" });
  await geste("beta", "dégeler", 20, { qui: "m2" });
  await geste("beta", "exporter", 30, { resultat: "refuse", raison: "seau absent" });
  await geste("gamma", "restaurer", 60 * 26, { qui: "m1" });
  await rangerEnvois(db, "alpha", [{ ref: REF(5), quand: MAINTENANT - 5 * 60000, code: "131049", message: "Healthy ecosystem" }], MAINTENANT);

  const tout = await lireJournal(db, params({ limite: "2" }));
  assert.equal(tout.total, 5);
  assert.deepEqual(tout.lignes.map((l) => l.action), ["envoi_refuse", "geler"], "le plus récent d'abord, limite tenue");
  assert.deepEqual(tout.lignes[0].detail, { code: "131049", message: "Healthy ecosystem" });

  assert.equal((await lireJournal(db, params({ resultats: "refuse" }))).total, 2);
  assert.equal((await lireJournal(db, params({ genres: "envois" }))).total, 1);
  assert.equal((await lireJournal(db, params({ clients: "beta,gamma" }))).total, 3);
  assert.equal((await lireJournal(db, params({ clients: "" }))).total, 0, "une sélection vide ne laisse rien passer");
  // Un membre limité à beta : les gestes de beta, et les siens ailleurs (comme le journal de l'équipe).
  const limite = await lireJournal(db, params({ perimetre: "beta", membre: "m1" }));
  assert.deepEqual(limite.lignes.map((l) => l.client).sort(), ["alpha", "beta", "beta", "gamma"]);
  assert.equal((await lireJournal(db, params({ perimetre: "" }))).total, 0);
  // Une période, et les tranches : aujourd'hui (depuis minuit UTC ici) et la veille.
  const minuit = Date.parse("2026-12-06T00:00:00Z");
  const r = await lireJournal(db, params({ depuis: String(minuit - JOUR), limite: "0", bornes: [minuit - JOUR, minuit, minuit + JOUR].join(",") }));
  assert.equal(r.total, 5);
  assert.deepEqual(r.tranches, [1, 4]);
  assert.deepEqual(r.lignes, []);
  for (const mal of [{ clients: "Pas'Un" }, { limite: "99999" }, { bornes: "3,2" }, { resultats: "peut-etre" }, { membre: "a@b" }, { depuis: "hier" }]) {
    await assert.rejects(lireJournal(db, params(mal)), RangeError, JSON.stringify(mal));
  }
});

test("GET /admin/journal : jeton exigé, paramètre mal formé refusé, aucun conteneur réveillé", async () => {
  const db = d1();
  await noterGeste(db, { client: "essai", genre: "base", action: "geler" });
  const reveils = [];
  const env = { ADMIN_TOKEN: "admin", ANNUAIRE: db, AGENTS_EUROPE: { jurisdiction: () => ({ getByName: (n) => reveils.push(n) }) } };
  const lire = (q, jeton = "admin") => recevoir(new Request(`https://porte/admin/journal${q}`, { headers: { authorization: `Bearer ${jeton}` } }), env);
  assert.equal((await lire("", "faux")).status, 401);
  assert.equal((await lire("?limite=abc")).status, 400);
  const r = await lire("?limite=10");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).lignes[0].action, "geler");
  assert.deepEqual(reveils, []);
});

// Un objet de client ou l'atelier, avec un annuaire réel (SQLite) : ce qu'auditer écrit au journal central.
function objet(classe, nom, db) {
  const stock = new Map();
  const ctx = {
    id: { name: nom, toString: () => "f".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: {
      getAlarm: async () => null,
      setAlarm: async () => {},
      get: async (k) => structuredClone(stock.get(k)),
      put: async (k, v) => void stock.set(k, structuredClone(v)),
      delete: async (k) => stock.delete(k),
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
  };
  return { a: new classe(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: db }), stock };
}

test("auditer : l'audit de l'objet reste, le journal central reçoit qui, le résultat et le détail", async () => {
  const db = d1();
  const { a, stock } = objet(AgentEurope, "essai", db);
  await a.auditer("geler", "maintenance", { qui: "m1", detail: { raison: "maintenance" } });
  await a.auditer("dégeler", "refusé : une restauration est en cours", { qui: "m1" });
  await a.auditer("restauration finie", "basculée sur la lignée 2", { detail: { lignee: 2, debut: 1, fin: 2 } });
  assert.equal(stock.get("audit").length, 3);
  assert.deepEqual(lignes(db).map((l) => [l.client, l.action, l.resultat, l.raison, l.qui]), [
    ["essai", "geler", "ok", null, "m1"],
    ["essai", "dégeler", "refuse", "une restauration est en cours", "m1"],
    ["essai", "restauration finie", "ok", null, null],
  ]);
  // L'atelier sous « :atelier », qu'aucun client ne peut prendre.
  const at = objet(Atelier, "megga", db).a;
  await at.auditer("geler", "maintenance");
  assert.equal(lignes(db).at(-1).client, ":atelier");
});

test("un export automatique entre au journal (il n'y entrait pas), réussi ou en échec", async () => {
  const db = d1();
  const { a } = objet(AgentEurope, "essai", db);
  let echoue = false;
  a.exporter = async (genre) => {
    if (echoue) throw new Error("export quotidien refusé (500) : seau");
    return { quand: MAINTENANT, genre, cle: "k", octets: 2_500_000, lignes: 42, duree_s: 1.5 };
  };
  await a.exporterAuto("quotidien", MAINTENANT);
  echoue = true;
  await assert.rejects(a.exporterAuto("mensuel", MAINTENANT));
  const [ok, ko] = lignes(db);
  assert.equal(ok.action, "exporter");
  assert.equal(ok.qui, null, "le moteur l'a fait");
  assert.deepEqual(JSON.parse(ok.detail), { genre: "quotidien", mode: "automatique", octets: 2500000, lignes: 42, duree_s: 1.5 });
  assert.equal(ko.resultat, "refuse");
  assert.equal(JSON.parse(ko.detail).mode, "automatique");
});

test("les routes de la base passent l'auteur (X-Megga-Qui) ; un en-tête mal formé est ignoré", async () => {
  const db = d1();
  const notes = [];
  const agent = {
    versions: async () => ({ porte: null }),
    geler: async (raison) => ({ gel: { raison } }),
    degeler: async () => ({ degele: true }),
    webhooksGardesAuGel: async () => 3,
    auditer: async (action, resultat, plus) => notes.push([action, plus]),
  };
  const D1 = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "essai", zone: "europe", config: "{}" }) }) }) };
  const env = { ADMIN_TOKEN: "admin", ANNUAIRE: D1, AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => agent }) } };
  const envoyer = (chemin, qui, corps) => recevoir(new Request(`https://porte/admin/clients/essai/base/${chemin}`, {
    method: "POST", headers: { authorization: "Bearer admin", ...(qui ? { "x-megga-qui": qui } : {}) }, body: corps }), env);
  assert.equal((await envoyer("geler", "u_42", '{"raison":"maintenance"}')).status, 200);
  assert.equal((await envoyer("degeler", "anne@exemple.ch")).status, 200);
  assert.deepEqual(notes, [
    ["geler", { qui: "u_42", detail: { raison: "maintenance" } }],
    ["dégeler", { qui: null, detail: { webhooks_a_rejouer: 3 } }],
  ]);
  assert.ok(db);
});
