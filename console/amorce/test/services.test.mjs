// Les services à part de l'amorce et les routes internes de la console (phase 6, lot 3 ; docs/base-cloudflare/phase-6-lot-3.md) :
// - interne.mjs : /interne/vider (les flux longs fermés, les autres requêtes attendues), /interne/exporter, le jeton interne ;
// - console.mjs : à SIGTERM, une console à la Next sort à temps même avec un flux ouvert ou une requête qui ne finit pas ;
// - migration.mjs : l'outil du lot 6 lancé dans son processus, sa raison seule remontée, jamais l'adresse Neon ;
// - restauration.mjs et migration.mjs : un refus rendu à l'objet, avec sa raison, le conteneur sortant en échec ;
// - avec le vrai Litestream (MEGGA_LITESTREAM_ESSAI) et la vraie réserve de la porte : la restauration à un instant donné et
//   depuis un export chiffré (console/sauvegarde), de bout en bout, jusqu'à la bascule de l'objet.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { TABLES_DE_GARDE as GARDE_DE_LA_LISTE } from "../../migration/liste.ts";
import { Arret, ECHEC_SERVICE, Evenement, Refus, nomErreur } from "../amorce.mjs";
import { fluxLong, installer, jetonValide } from "../interne.mjs";
import { exporterLaBase } from "../exporter.mjs";
import { empreintesPourLObjet, migrer, servirMigration } from "../migration.mjs";
import { TABLES_DE_GARDE } from "../tables.mjs";
import { AMORCE, Banc, SECRET, attendreQue, dossierEssai, envDeBase, fausseReserve, litestreamPresent, pause, portLibre, script } from "./outils.mjs";

// Les clés d'essai du lot 5 : ses outils importent l'entrée des exports de la porte, qui importe « cloudflare:workers ».
await import("../../../porte/test/bouchons/enregistrer.js");
const { ouvrirEnveloppe, paire } = await import("../../sauvegarde/test/outils.mjs");

const ICI = new URL(".", import.meta.url).pathname;
const CONSOLE_MJS = join(ICI, "..", "console.mjs");
const RESTAURATION_MJS = join(ICI, "..", "restauration.mjs");
const MIGRATION_MJS = join(ICI, "..", "migration.mjs");
const CONSOLE = join(ICI, "..", "..");
const JETON = "b".repeat(64);
const NEON = "postgresql://role:mot-de-passe-secret@ep-essai.example.invalid/neondb";

/** Une requête HTTP qui reste ouverte : rend la requête et une promesse de sa fin ({ statut, corps, coupee }). */
function requeteOuverte(port, chemin, { methode = "GET", entetes = {}, corps = undefined } = {}) {
  let req;
  const fin = new Promise((ok) => {
    req = request({ host: "127.0.0.1", port, path: chemin, method: methode, headers: entetes }, (res) => {
      const morceaux = [];
      res.on("data", (m) => morceaux.push(m));
      res.on("end", () => ok({ statut: res.statusCode, corps: Buffer.concat(morceaux).toString("utf8"), coupee: false }));
      res.on("error", () => ok({ statut: res.statusCode, corps: Buffer.concat(morceaux).toString("utf8"), coupee: true }));
      res.on("aborted", () => ok({ statut: res.statusCode, corps: Buffer.concat(morceaux).toString("utf8"), coupee: true }));
    });
    req.on("error", () => ok({ statut: 0, corps: "", coupee: true }));
    req.end(corps);
  });
  return { req, fin };
}

const interne = (port, chemin, { jeton = JETON, methode = "POST", corps } = {}) =>
  requeteOuverte(port, chemin, { methode, entetes: { ...(jeton ? { "x-megga-interne": jeton } : {}), "content-type": "application/json" }, corps: corps === undefined ? undefined : JSON.stringify(corps) }).fin;

describe("les routes internes de la console (interne.mjs)", () => {
  /** Un serveur à la Next dans ce processus, les routes internes posées avant lui ; tout est retiré à la fin. */
  async function serveur(t, options = {}) {
    const pose = installer({ jeton: JETON, surSigterm: false, attenteMs: 400, ...options });
    const lents = new Set();
    const s = createServer((req, res) => {
      const url = new URL(req.url, "http://console");
      if (url.pathname === "/api/copilotkit/flux" || url.pathname === "/flux") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("data: un\n\n");
        return; // un flux long : il ne finit jamais seul
      }
      if (url.pathname === "/lent") return void setTimeout(() => res.end("fini"), 150);
      if (url.pathname === "/bloque") return void lents.add(res); // une requête qui ne finit jamais
      res.end("console");
    });
    await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
    t.after(() => {
      for (const r of lents) r.destroy();
      pose.retirer();
      s.closeAllConnections();
      s.close();
    });
    return { port: s.address().port, pose };
  }

  it("sans le jeton interne, une route interne n'existe pas ; avec lui, POST seulement ; le reste passe à la console", async (t) => {
    const { port } = await serveur(t);
    assert.equal((await interne(port, "/interne/vider", { jeton: null })).statut, 404);
    assert.equal((await interne(port, "/interne/vider", { jeton: "a".repeat(64) })).statut, 404);
    assert.equal((await interne(port, "/interne/exporter", { jeton: "court" })).statut, 404);
    assert.equal((await interne(port, "/interne/vider", { methode: "GET" })).statut, 405);
    assert.equal((await requeteOuverte(port, "/connexion").fin).corps, "console");
    // Une autre route sous /interne (l'invitation) est celle de Next : elle passe.
    assert.equal((await requeteOuverte(port, "/interne/inviter").fin).corps, "console");
    assert.equal(jetonValide(JETON, JETON), true);
    assert.equal(jetonValide(JETON, ""), false);
    assert.equal(jetonValide(undefined, JETON), false);
    assert.equal(jetonValide(`${JETON}x`, JETON), false);
  });

  it("/interne/vider ferme les flux longs, attend les requêtes en cours, et dit ce qui reste", async (t) => {
    const { port } = await serveur(t);
    const flux = requeteOuverte(port, "/api/copilotkit/flux");
    const flux2 = requeteOuverte(port, "/flux");
    await pause(50);
    const lent = requeteOuverte(port, "/lent");
    await pause(20);
    const t0 = Date.now();
    const r = JSON.parse((await interne(port, "/interne/vider")).corps);
    assert.deepEqual({ en_cours: r.en_cours, fermes: r.fermes, restants: r.restants }, { en_cours: 3, fermes: 2, restants: 0 });
    assert.ok(Date.now() - t0 < 400, "la requête lente a fini avant le délai");
    assert.equal((await flux.fin).coupee, true);
    assert.equal((await flux2.fin).coupee, true);
    assert.deepEqual(await lent.fin, { statut: 200, corps: "fini", coupee: false });
    // Une requête qui ne finit jamais : le vidage rend la main au bout du délai, et la dit restante.
    const bloquee = requeteOuverte(port, "/bloque");
    await pause(20);
    const r2 = JSON.parse((await interne(port, "/interne/vider")).corps);
    assert.deepEqual({ fermes: r2.fermes, restants: r2.restants }, { fermes: 0, restants: 1 });
    assert.ok(r2.ms >= 400);
    bloquee.req.destroy();
  });

  it("un flux long se reconnaît à son type, ou à sa route, avant même ses en-têtes", () => {
    const res = (type, header = null) => ({ getHeader: () => type, _header: header });
    assert.equal(fluxLong({ url: "/x" }, res("text/event-stream; charset=utf-8")), true);
    assert.equal(fluxLong({ url: "/x" }, res(undefined, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n")), true);
    assert.equal(fluxLong({ url: "/api/accueil/four-seasons/copilotkit/agent/run" }, res(undefined)), true);
    assert.equal(fluxLong({ url: "/api/copilotkit" }, res(undefined)), true);
    assert.equal(fluxLong({ url: "/api/agents" }, res("application/json")), false);
  });

  it("/interne/exporter : la demande de l'objet passée à l'export, la clé publique de la demande d'abord ; un échec, sa raison seule", async (t) => {
    const vus = [];
    let echec = null;
    const exporter = async (o) => {
      vus.push(o);
      if (echec) throw echec;
      return { cle: "quotidien/20261130T020000Z-0123456789abcdef.export", octets: 10, lignes: 2, duree_s: 0.1, autre: "jamais rendu" };
    };
    const avant = process.env.MEGGA_SAUVEGARDES_CLE;
    process.env.MEGGA_SAUVEGARDES_CLE = "cle-de-l-environnement";
    t.after(() => (avant === undefined ? delete process.env.MEGGA_SAUVEGARDES_CLE : (process.env.MEGGA_SAUVEGARDES_CLE = avant)));
    const { port } = await serveur(t, { exporter });
    const r = await interne(port, "/interne/exporter", { corps: { genre: "quotidien", cle_publique: "cle-de-la-demande", effacements: { cle: "x", entrees: [] } } });
    assert.equal(r.statut, 200);
    assert.deepEqual(JSON.parse(r.corps), { cle: "quotidien/20261130T020000Z-0123456789abcdef.export", octets: 10, lignes: 2, duree_s: 0.1 });
    await interne(port, "/interne/exporter", { corps: { genre: "mensuel" } });
    assert.deepEqual(vus, [
      { genre: "quotidien", publique: "cle-de-la-demande", effacements: { cle: "x", entrees: [] } },
      { genre: "mensuel", publique: "cle-de-l-environnement", effacements: {} },
    ]);
    echec = Object.assign(new Error("base sans les tables exigées : admin_semis"), { name: "ErreurSauvegarde" });
    const e1 = await interne(port, "/interne/exporter", { corps: { genre: "quotidien" } });
    assert.deepEqual([e1.statut, JSON.parse(e1.corps)], [503, { erreur: "base sans les tables exigées : admin_semis" }]);
    echec = new TypeError("postgres://u:secret@hote/base ne devrait jamais sortir");
    const e2 = await interne(port, "/interne/exporter", { corps: { genre: "quotidien" } });
    assert.deepEqual([e2.statut, JSON.parse(e2.corps)], [503, { erreur: "TypeError" }]);
    assert.equal((await interne(port, "/interne/exporter", { corps: undefined })).statut, 400);
  });

  it("le nom d'une erreur : un code de texte, celui de la cause d'abord ; jamais le code numérique d'un délai dépassé", () => {
    assert.equal(nomErreur(new DOMException("délai", "TimeoutError")), "TimeoutError");
    assert.equal(nomErreur(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } })), "ECONNREFUSED");
    assert.equal(nomErreur(Object.assign(new Error("x"), { code: "ENOTFOUND" })), "ENOTFOUND");
    assert.equal(nomErreur(Object.assign(new Error("postgres://u:secret@hote/base"), { code: 42 })), "Error");
    assert.equal(nomErreur(null), "Erreur");
  });

  it("les tables de garde de l'amorce sont celles de la liste du lot 6", () => {
    assert.deepEqual([...TABLES_DE_GARDE], [...GARDE_DE_LA_LISTE]);
  });
});

describe("console.mjs à SIGTERM : la console sort à temps, la dernière recopie peut se faire", () => {
  // Une console à la Next 16 (next/dist/server/lib/start-server.js) : sous SIGTERM, plus de nouvelle connexion, les
  // requêtes en cours finissent (server.close), puis la sortie en 143.
  const NEXT = `
import { createServer } from "node:http";
const s = createServer((req, res) => {
  if (req.url === "/api/sante") return res.end("ok");
  if (req.url === "/flux") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write("data: un\\n\\n"); return; }
  if (req.url === "/bloque") return;
  res.end("console");
});
// Les façons de sortir en 143 : process.exit(143) (Next 16.4.6), le code posé puis process.exit(), une fin naturelle.
const sortie = process.env.ESSAI_SORTIE ?? "exit";
// Next pose son écouteur de SIGTERM à « listening », pas avant (ESSAI_DEMARRAGE_MS : un démarrage qui prend du temps).
const ecouter = () => {
  process.on("SIGTERM", () => s.close(() => {
    if (sortie === "exit") process.exit(143);
    else if (sortie === "code-puis-exit") { process.exitCode = 143; process.exit(); }
    else if (sortie === "code-naturel") process.exitCode = 143;
    else process.exit(1);
  }));
  console.log("pret");
};
console.log("demarrage");
setTimeout(() => s.listen(Number(process.env.PORT), "127.0.0.1", ecouter), Number(process.env.ESSAI_DEMARRAGE_MS ?? 0));
`;

  async function lancer(t, attenteS, sortie = "exit", { demarrageMs = 0, attendre = "pret" } = {}) {
    const d = dossierEssai(t);
    const next = script(join(d, "server.js"), NEXT);
    const port = await portLibre();
    const p = spawn(process.execPath, [CONSOLE_MJS, next], {
      env: { ...envDeBase(), PORT: String(port), INTERNE_TOKEN: JETON, MEGGA_ATTENTE_REQUETES_S: String(attenteS), ESSAI_SORTIE: sortie, ESSAI_DEMARRAGE_MS: String(demarrageMs) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const journal = [];
    p.stdout.on("data", (m) => journal.push(String(m)));
    p.fini = new Promise((ok) => p.on("exit", (code, signal) => ok({ code, signal })));
    t.after(() => p.exitCode === null && p.kill("SIGKILL"));
    assert.ok(await attendreQue(() => journal.join("").includes(attendre), 10_000), "la console ne démarre pas");
    return { p, port, journal };
  }

  it("un SIGTERM pendant le démarrage, avant que Next écoute : la sortie tout de suite, en 0", async (t) => {
    const { p, journal } = await lancer(t, 20, "exit", { demarrageMs: 30_000, attendre: "demarrage" });
    const t0 = Date.now();
    p.kill("SIGTERM");
    assert.deepEqual(await p.fini, { code: 0, signal: null });
    const tSortie = Date.now() - t0;
    assert.ok(tSortie < 1000, `sortie en ${tSortie} ms, sans attendre l'écoute ni le délai des requêtes`);
    assert.match(journal.join(""), /"evt":"console_sigterm","en_cours":0,"fermes":0,"avant_ecoute":true/);
    assert.doesNotMatch(journal.join(""), /pret/);
  });

  it("un flux ouvert est fermé tout de suite, une requête qui ne finit pas est coupée après le délai, et la sortie est 0", async (t) => {
    const { p, port, journal } = await lancer(t, 1);
    const flux = requeteOuverte(port, "/flux");
    const bloquee = requeteOuverte(port, "/bloque");
    await pause(100);
    const t0 = Date.now();
    p.kill("SIGTERM");
    assert.equal((await flux.fin).coupee, true);
    const tFlux = Date.now() - t0;
    const fin = await p.fini;
    const tSortie = Date.now() - t0;
    assert.deepEqual(fin, { code: 0, signal: null }, "143 devient 0 : Litestream fera sa dernière recopie");
    assert.equal((await bloquee.fin).coupee, true);
    assert.ok(tFlux < 500, `flux fermé en ${tFlux} ms`);
    assert.ok(tSortie >= 1000 && tSortie < 3000, `sortie en ${tSortie} ms`);
    assert.match(journal.join(""), /"evt":"console_sigterm","en_cours":2,"fermes":1/);
    console.log(JSON.stringify({ mesure: "console.mjs, SIGTERM", flux_ferme_ms: tFlux, sortie_ms: tSortie, attente_s: 1 }));
  });

  it("143 devient 0 d'où qu'il vienne (process.exit, process.exitCode, une fin naturelle) ; un autre code reste", async (t) => {
    for (const [sortie, attendu] of [["exit", 0], ["code-puis-exit", 0], ["code-naturel", 0], ["autre", 1]]) {
      const { p } = await lancer(t, 1, sortie);
      p.kill("SIGTERM");
      assert.deepEqual(await p.fini, { code: attendu, signal: null }, sortie);
    }
  });

  it("l'arrêt doux de la porte : /interne/vider d'abord, puis SIGTERM ; la sortie suit aussitôt", async (t) => {
    const { p, port } = await lancer(t, 1);
    const flux = requeteOuverte(port, "/flux");
    await pause(100);
    const t0 = Date.now();
    const vide = JSON.parse((await interne(port, "/interne/vider")).corps);
    const tVider = Date.now() - t0;
    assert.deepEqual({ en_cours: vide.en_cours, fermes: vide.fermes, restants: vide.restants }, { en_cours: 1, fermes: 1, restants: 0 });
    assert.equal((await flux.fin).coupee, true);
    const t1 = Date.now();
    p.kill("SIGTERM");
    assert.deepEqual(await p.fini, { code: 0, signal: null });
    const tSortie = Date.now() - t1;
    assert.ok(tVider < 500 && tSortie < 1000, `vider ${tVider} ms, sortie ${tSortie} ms`);
    console.log(JSON.stringify({ mesure: "console.mjs, vider puis SIGTERM", vider_ms: tVider, sortie_ms: tSortie }));
  });
});

describe("migration.mjs : l'outil du lot 6 dans son processus", () => {
  // Un faux outil : il note ce qu'il a reçu, puis rend ce qu'on lui demande.
  const OUTIL = (sortie) => `
import { readFileSync, writeFileSync } from "node:fs";
const entree = JSON.parse(readFileSync(0, "utf8"));
writeFileSync(${JSON.stringify(sortie)}, JSON.stringify({ args: process.argv.slice(2), entree, neon: process.env.DATABASE_URL_NEON ?? null,
  recopie: process.env.MEGGA_RECOPIE ?? null, console_base_url: process.env.CONSOLE_BASE_URL ?? null }));
const mode = process.env.ESSAI_OUTIL;
if (mode === "lent") setTimeout(() => {}, 60_000);
else if (mode === "refus") {
  process.stderr.write("Error: connect ECONNREFUSED " + process.env.DATABASE_URL_NEON + "\\n    at TCPConnectWrap\\n");
  process.stderr.write(JSON.stringify({ evt: "migration_refus", raison: "connexion : ECONNREFUSED" }) + "\\n");
  process.exit(1);
} else {
  console.log("une ligne de bruit");
  console.log(JSON.stringify({ evt: "migration_copier", ok: true, lignes: 30, tables: 25, ecarts: [], neon: { user: { lignes: 4, sha256: "a".repeat(64) } } }));
}
`;

  it("l'adresse Neon par l'environnement, seule à passer ; l'entrée en JSON ; la dernière ligne pour résumé", async (t) => {
    const d = dossierEssai(t);
    const vu = join(d, "vu.json");
    const outil = script(join(d, "outil.mjs"), OUTIL(vu));
    const avant = { ...process.env };
    Object.assign(process.env, { DATABASE_URL_NEON: NEON, MEGGA_RECOPIE: "1", CONSOLE_BASE_URL: "postgres://autre" });
    t.after(() => {
      for (const k of ["DATABASE_URL_NEON", "MEGGA_RECOPIE", "CONSOLE_BASE_URL", "ESSAI_OUTIL"]) if (avant[k] === undefined) delete process.env[k];
    });
    const r = await migrer("copier", "/data/base.db", { registre: { cle: null, entrees: [] } }, { outil });
    assert.deepEqual(r, { evt: "migration_copier", ok: true, lignes: 30, tables: 25, ecarts: [], neon: { user: { lignes: 4, sha256: "a".repeat(64) } } });
    assert.deepEqual(JSON.parse(readFileSync(vu, "utf8")), { args: ["copier", "/data/base.db"], entree: { registre: { cle: null, entrees: [] } }, neon: NEON, recopie: null, console_base_url: null });
    // Un refus : la raison de l'outil seule, jamais sa sortie d'erreur (elle cite l'adresse).
    process.env.ESSAI_OUTIL = "refus";
    await assert.rejects(migrer("verifier", "/data/base.db", {}, { outil }), (e) => e instanceof Refus && e.message === "migration (verifier) : connexion : ECONNREFUSED" && !e.message.includes("secret"));
    process.env.ESSAI_OUTIL = "lent";
    await assert.rejects(migrer("revenir", "/data/base.db", {}, { outil, delai: 300 }), /migration \(revenir\) trop longue/);
    await assert.rejects(migrer("copier", "/data/base.db", {}, { outil: join(d, "absent.mjs") }), /l'outil de la migration manque dans cette image/);
  });

  it("sous SIGTERM, l'outil n'est jamais lancé : ni la copie, ni le retour vers Neon", async (t) => {
    const d = dossierEssai(t);
    const vu = join(d, "vu.json");
    const outil = script(join(d, "outil.mjs"), OUTIL(vu));
    const avant = process.env.MEGGA_OUTIL_MIGRATION;
    process.env.MEGGA_OUTIL_MIGRATION = outil;
    t.after(() => (avant === undefined ? delete process.env.MEGGA_OUTIL_MIGRATION : (process.env.MEGGA_OUTIL_MIGRATION = avant)));
    const arret = new Evenement();
    arret.poser();
    for (const etape of ["copie", "retour"]) {
      await assert.rejects(servirMigration(join(d, "base.db"), { secret: SECRET, lignee: 2, temoin: 3, migration: { id: "0123456789abcdef", etape } }, arret), Arret, etape);
    }
    assert.equal(existsSync(vu), false, "l'outil n'a pas été lancé");
  });

  it("les empreintes rendues à l'objet : à la copie, Neon et l'attendu ; au retour, Neon après l'écriture s'il y en a ; rien à la vérification", () => {
    const neon = { user: { lignes: 4, sha256: "a".repeat(64) } };
    const attendu = { user: { lignes: 4, sha256: "b".repeat(64) } };
    assert.deepEqual(empreintesPourLObjet("copie", { neon, attendu, lignes: 30, ecarts: [] }), { neon, attendu });
    assert.deepEqual(empreintesPourLObjet("retour", { neon, lignes: 30, ecarts: ["user"] }), { neon });
    assert.deepEqual(empreintesPourLObjet("retour", { lignes: 30, ecarts: [] }), {}, "un outil qui n'a rien écrit ne rend rien");
    assert.deepEqual(empreintesPourLObjet("verification", { neon, attendu }), {});
  });
});

describe("les services à part refusent en le disant à l'objet", () => {
  const BON = { ok: true, v: 2, lignee: 2, temoin: 0, source: 1, temoin_source: 5, secret: SECRET };

  it("restauration.mjs : une restauration à un instant que Litestream refuse ; le refus et sa raison à /_restauration, sortie 3", async (t) => {
    const d = dossierEssai(t);
    const faux = script(join(d, "litestream.mjs"), `process.stderr.write("no matching backup files available\\n"); process.exit(1);`);
    const etat = { ...BON, service: "restauration", restauration: { quand: "2026-11-28T10:00:00Z", export: null, proprietaire: "console" } };
    const c = await serviceAvecEntree(t, RESTAURATION_MJS, etat, { MEGGA_LITESTREAM: faux });
    assert.equal((await c.p.fini).code, ECHEC_SERVICE, c.p.journal());
    const rapport = c.reserve.vus.find((v) => v.chemin === "/_restauration");
    assert.equal(rapport.entetes["x-megga-secret"], SECRET);
    assert.deepEqual(JSON.parse(rapport.corps), { ok: false, raison: "aucun état de la recopie à cet instant (hors de la fenêtre de restauration)" });
  });

  it("migration.mjs : une copie que l'outil refuse ; le refus, son étape et sa raison à /_migration, sortie 3, jamais l'adresse", async (t) => {
    const d = dossierEssai(t);
    const outil = script(join(d, "outil.mjs"), `process.stderr.write("trace : " + process.env.DATABASE_URL_NEON + "\\n" + JSON.stringify({ evt: "migration_refus", raison: "base Neon accessible en écriture : retirer le droit d'abord" }) + "\\n"); process.exit(1);`);
    const etat = { ...BON, service: "migration", source: null, temoin_source: null, migration: { id: "0123456789abcdef", etape: "copie", proprietaire: "console" } };
    const c = await serviceAvecEntree(t, MIGRATION_MJS, etat, { MEGGA_OUTIL_MIGRATION: outil, DATABASE_URL_NEON: NEON });
    assert.equal((await c.p.fini).code, ECHEC_SERVICE, c.p.journal());
    const rapport = c.reserve.vus.find((v) => v.chemin === "/_migration");
    assert.deepEqual(JSON.parse(rapport.corps), { ok: false, etape: "copie", raison: "migration (copier) : base Neon accessible en écriture : retirer le droit d'abord" });
    assert.ok(!c.p.journal().includes("mot-de-passe-secret"), "l'adresse Neon n'est jamais journalisée");
    // Le registre a été demandé une fois (le secret du bail), avant l'outil.
    assert.equal(c.reserve.vus.filter((v) => v.chemin === "/_effacements").length, 1);
  });

  /** Comme service(), l'état passé sur l'entrée standard (lancerAmorce n'en a pas). */
  async function serviceAvecEntree(t, commande, etat, env = {}) {
    const d = dossierEssai(t);
    const donnees = join(d, "data");
    mkdirSync(donnees);
    const reserve = await fausseReserve(t, { "/_effacements": { corps: { cle: null, entrees: [] } }, "/_restauration": { corps: { ok: true } }, "/_migration": { corps: { ok: true } } });
    const journal = [];
    const p = spawn(process.execPath, [commande, join(donnees, "base.db")], {
      env: envDeBase({ MEGGA_RESERVE_URL: reserve.url, MEGGA_DOSSIER_BASE: donnees, MEGGA_RECOPIE: "1", ...env }),
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdout.on("data", (m) => journal.push(String(m)));
    p.stderr.on("data", (m) => journal.push(String(m)));
    p.journal = () => journal.join("");
    p.fini = new Promise((ok) => p.on("exit", (code, signal) => ok({ code, signal })));
    t.after(() => p.exitCode === null && p.kill("SIGKILL"));
    p.stdin.end(`${JSON.stringify(etat)}\n`);
    return { p, reserve, donnees };
  }
});

describe("avec Litestream : les services de bout en bout, la vraie réserve de la porte", { skip: !litestreamPresent() && "Litestream absent (MEGGA_LITESTREAM_ESSAI)" }, () => {
  /** Une base de la console fabriquée : les tables de garde, et des lignes. */
  function baseConsole(chemin, n = 3) {
    const db = new DatabaseSync(chemin);
    db.exec("PRAGMA journal_mode = WAL");
    for (const table of TABLES_DE_GARDE) db.exec(`CREATE TABLE "${table}" (id TEXT PRIMARY KEY, valeur TEXT)`);
    for (let i = 0; i < n; i++) db.prepare('INSERT INTO "user" VALUES (?, ?)').run(`u${i}`, `compte ${i}`);
    db.close();
  }

  /** Les lignes de la table user d'une base, ou de la table de la fausse console. */
  const lignes = (chemin, table) => {
    const db = new DatabaseSync(chemin, { readOnly: true });
    try {
      return db.prepare(`SELECT * FROM "${table}" ORDER BY 1`).all().map((l) => ({ ...l }));
    } finally {
      db.close();
    }
  };

  it("la restauration à un instant donné : une lignée neuve écrite par le service, l'objet bascule, la console y retrouve tout", async (t) => {
    const b = await Banc.ouvrir(t);
    const p = await b.demarrer();
    for (const texte of ["un", "deux"]) await b.ecrire(texte);
    // Tout est recopié avant l'instant : la recopie attendue (sous l'émulation, elle dépasse parfois une seconde).
    const recopie = await attendreQue(async () => {
      const e = await (await fetch(`http://127.0.0.1:${b.port}/ecart`)).json();
      return e.txid >= 1 && e.txid_recopie >= e.txid;
    }, 30_000, 200);
    assert.ok(recopie, "la recopie ne rattrape pas l'écriture");
    await pause(1100);
    const instant = Date.now();
    await pause(1100);
    // Une écriture après l'instant, recopiée elle aussi : la restauration à l'instant ne doit pas la rendre.
    await b.ecrire("trois");
    await pause(1500);
    assert.equal((await b.harnais("etat", "GET")).temoins[1] > 0, true);
    p.kill("SIGTERM");
    assert.equal((await p.fini).code, 0, p.journal());
    await b.harnais("retirer");
    const o = await b.harnais(`restaurer?quand=${instant}`);
    assert.equal(o.cible, 2, JSON.stringify(o));
    const t0 = Date.now();
    const s = await b.demarrer({ service: "restauration", attendreSante: false });
    const fin = await s.fini;
    assert.equal(fin.code, 0, s.journal());
    const duree = Date.now() - t0;
    assert.match(s.journal(), /"evt":"amorce_restauration_service","genre":"instant"/);
    assert.match(s.journal(), /"evt":"amorce_restauration_finie","ok":true,"txid":\d+/);
    await b.harnais("terminer");
    const etat = await b.harnais("etat", "GET");
    assert.equal(etat.lignee, o.cible, JSON.stringify(etat));
    // La console repart sur la lignée restaurée : tout ce qui était là avant l'instant, rien d'après.
    const p2 = await b.demarrer();
    assert.deepEqual(await b.lignes(), ["un", "deux"]);
    p2.kill("SIGTERM");
    await p2.fini;
    console.log(JSON.stringify({ mesure: "service restauration, instant, vrai Litestream", duree_ms: duree }));
  });

  it("la restauration depuis un export chiffré : lu par l'entrée des exports, déchiffré par la clé de données, vérifié, recopié", async (t) => {
    const b = await Banc.ouvrir(t);
    const cles = paire();
    // Un export d'une base de la console, par la vraie entrée des exports de ce démarrage (le service normal l'écrit).
    const d = await b.harnais("demarrer?service=normal");
    const source = join(b.dossier, "source.db");
    baseConsole(source, 4);
    // Par la route interne et le vrai exporteur de la console (exporter.mjs, celui de console.mjs) : la vraie sauvegarde,
    // la vraie entrée des exports de ce démarrage.
    const pose = installer({ jeton: JETON, surSigterm: false, exporter: (demande) => exporterLaBase(demande, { base: source, url: `http://127.0.0.1:${d.port_exports}` }) });
    const s0 = createServer((req, res) => res.end("console"));
    await new Promise((ok) => s0.listen(0, "127.0.0.1", ok));
    let e;
    try {
      const r = await interne(s0.address().port, "/interne/exporter", { corps: { genre: "quotidien", cle_publique: cles.publiqueB64, effacements: {} } });
      assert.equal(r.statut, 200, r.corps);
      e = JSON.parse(r.corps);
    } finally {
      pose.retirer();
      s0.close();
    }
    assert.deepEqual(Object.keys(e).sort(), ["cle", "duree_s", "lignes", "octets"]);
    assert.match(e.cle, /^quotidien\/\d{8}T\d{6}Z-[0-9a-f]{16}\.export$/);
    await b.harnais("retirer");
    // La clé de données, ouverte sur le poste de la clé privée (ici, l'essai) ; puis la restauration demandée à l'objet.
    const { entete } = await b.harnais(`entete?cle=${encodeURIComponent(e.cle)}`);
    const lignesEntete = Buffer.from(entete, "base64").toString("utf8").split("\n");
    const cleDonnees = ouvrirEnveloppe(JSON.parse(lignesEntete[1]), cles.privee).toString("hex");
    const o = await b.harnais(`restaurer?export=${encodeURIComponent(e.cle)}&cle_donnees=${cleDonnees}`);
    assert.ok(o.cible, JSON.stringify(o));
    const s = await b.demarrer({ service: "restauration", attendreSante: false });
    const fin = await s.fini;
    assert.equal(fin.code, 0, s.journal());
    assert.match(s.journal(), /"evt":"amorce_restauration_service","genre":"export","lignes":4/);
    assert.ok(!s.journal().includes(cleDonnees), "la clé de données n'est jamais journalisée");
    await b.harnais("terminer");
    assert.equal((await b.harnais("etat", "GET")).lignee, o.cible);
    // La base de la lignée restaurée : celle de l'export, ligne pour ligne.
    const p = await b.demarrer();
    p.kill("SIGTERM");
    await p.fini;
    assert.deepEqual(lignes(join(b.donnees, "base.db"), "user"), lignes(source, "user"));
  });
});

// L'outil de la migration construit en un fichier (migration/construire.mjs) : celui de l'image, ou MEGGA_OUTIL_MIGRATION.
const OUTIL_MIGRATION = process.env.MEGGA_OUTIL_MIGRATION || join(ICI, "..", "outils", "migration.mjs");
const sansMigration = !litestreamPresent()
  ? "Litestream absent (MEGGA_LITESTREAM_ESSAI)"
  : !process.env.CONSOLE_BASE_ESSAI_URL
    ? "CONSOLE_BASE_ESSAI_URL absente : un Postgres local ou celui de l'intégration continue, jamais Neon"
    : !existsSync(OUTIL_MIGRATION)
      ? "outil de la migration non construit (node migration/construire.mjs, MEGGA_OUTIL_MIGRATION)"
      : !existsSync(join(CONSOLE, "node_modules", "better-auth"))
        ? "dépendances de la console absentes (npm ci)"
        : false;
// MEGGA_MIGRATION_EXIGEE=1 (le flux) : la migration de bout en bout ne se saute jamais en silence.
it("la migration de bout en bout est exigée par le flux", { skip: process.env.MEGGA_MIGRATION_EXIGEE !== "1" && "seulement sous MEGGA_MIGRATION_EXIGEE" }, () => {
  assert.equal(sansMigration, false, `MEGGA_MIGRATION_EXIGEE : ${sansMigration}`);
});

describe("avec Litestream et Postgres : la migration de la console, de bout en bout, et son retour arrière", { skip: sansMigration }, () => {
  /** La base « Neon » d'essai (neon-essai.ts, sous le chargeur) : creer, retirer, rendre, compter, fermer. */
  const neon = (action, n = null) => {
    const p = spawnSync(process.execPath, ["--conditions=react-server", "--disable-warning=ExperimentalWarning", "--import", "./scripts/chargeur.mjs", "amorce/test/neon-essai.ts", action, ...(n ? [JSON.stringify(n)] : [])], {
      cwd: CONSOLE, encoding: "utf8", env: process.env, timeout: 120_000,
    });
    if (p.status !== 0) throw new Error(`neon-essai ${action} : ${p.stderr.slice(-400)}`);
    const sortie = p.stdout.trim();
    return sortie ? JSON.parse(sortie.split("\n").at(-1)) : null;
  };
  it("la copie, la vérification après une vraie restauration, la bascule ; puis le retour, sans écart, sans que l'adresse sorte", async (t) => {
    const n = neon("creer");
    t.after(() => neon("fermer", n));
    const motDePasse = new URL(n.url).password;
    neon("retirer", n); // le droit d'écriture retiré, comme au gel d'une vraie bascule (ADR-018)
    const b = await Banc.ouvrir(t);
    const env = { DATABASE_URL_NEON: n.url, MEGGA_OUTIL_MIGRATION: OUTIL_MIGRATION };
    const journaux = [];
    const etape = async (attendu) => {
      const t0 = Date.now();
      const s = await b.demarrer({ service: "migration", attendreSante: false, env });
      const fin = await s.fini;
      journaux.push(s.journal());
      assert.equal(fin.code, 0, s.journal());
      const r = await b.harnais("terminer_migration");
      for (const [k, v] of Object.entries(attendu)) assert.equal(r[k], v, JSON.stringify(r));
      return Date.now() - t0;
    };
    await b.harnais("migrer?genre=aller");
    const copie = await etape({ suite: "verification" });
    // 28 tables : les 25 du 30.11.2026, plus compte_accord (lot 1 de l'audit), clone_inscription_defaite (relecture de la PR 329)
    // et admin_clone_remboursement (lot 3 de l'audit, 3.6).
    assert.match(journaux[0], /"evt":"amorce_migration_copie","lignes":\d+,"tables":28/);
    const verification = await etape({ bascule: true });
    assert.match(journaux[1], /"evt":"amorce_migration_verification".*"ecarts":\[\]/);
    const apres = await b.harnais("etat", "GET");
    assert.equal(apres.active, true, "la console est passée à l'option B");
    // Sous l'option B, entre la bascule et le retour, la console écrit : une ligne au journal, par le vrai code de la base
    // (src/lib/donnees/sqlite.ts). Le retour doit la ramener chez Neon.
    const ecrivain = script(join(b.dossier, "ecrivain.mjs"), `
import { createServer } from "node:http";
import { baseSqlite } from ${JSON.stringify(join(CONSOLE, "src", "lib", "donnees", "sqlite.ts"))};
const base = baseSqlite(process.env.CONSOLE_BASE);
await base.ecrire("INSERT INTO admin_journal (quand, qui, courriel, action, cible, resultat, detail) VALUES (?, NULL, NULL, ?, ?, ?, NULL)", "2026-12-01T00:00:00.000Z", "essai.option-b", "console", "ok");
createServer((req, res) => res.end(JSON.stringify({ ok: true }))).listen(Number(process.env.PORT), "127.0.0.1");
`);
    const sousB = await b.demarrer({ env: { MEGGA_SERVEUR: ecrivain } });
    sousB.kill("SIGTERM");
    assert.equal((await sousB.fini).code, 0, sousB.journal());
    await b.harnais("retirer");
    // Le retour arrière : le droit rendu, la base de l'option B ramenée dans Neon.
    neon("rendre", n);
    await b.harnais("migrer?genre=retour");
    const retour = await etape({ retour: true });
    assert.match(journaux[2], /"evt":"amorce_migration_retour".*"ecarts":\[\]/);
    assert.deepEqual(neon("compter", n), { agents: 3, journal: 2 }, "l'écriture faite sous l'option B est revenue chez Neon");
    for (const j of journaux) assert.ok(!j.includes(motDePasse) && !j.includes(n.url), "l'adresse Neon n'est jamais journalisée");
    console.log(JSON.stringify({ mesure: "service migration, vrai Litestream, Postgres local", copie_ms: copie, verification_ms: verification, retour_ms: retour }));
  });
});

// Le chemin de l'amorce, pour qu'un essai qui la lance (lancerAmorce) trouve les vrais services à côté d'elle.
assert.ok(existsSync(AMORCE));
