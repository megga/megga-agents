// Les services à part de l'amorce et les routes internes de la console (phase 6, lot 3 ; docs/base-cloudflare/phase-6-lot-3.md) :
// - interne.mjs : /interne/vider (les flux longs fermés, les autres requêtes attendues), /interne/exporter, le jeton interne, le
//   reste d'un corps dont la réponse est partie ;
// - console.mjs : à SIGTERM, une console à la Next sort à temps même avec un flux ouvert ou une requête qui ne finit pas ;
// - restauration.mjs : un refus rendu à l'objet, avec sa raison, le conteneur sortant en échec (la migration depuis Neon
//   est retirée avec Neon le 14.12.2026) ;
// - avec le vrai Litestream (MEGGA_LITESTREAM_ESSAI) et la vraie réserve de la porte : la restauration à un instant donné et
//   depuis un export chiffré (console/sauvegarde), de bout en bout, jusqu'à la bascule de l'objet.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { ECHEC_SERVICE, nomErreur } from "../amorce.mjs";
import { fluxLong, installer, jetonValide } from "../interne.mjs";
import { exporterLaBase } from "../exporter.mjs";
import { TABLES_DE_GARDE } from "../tables.mjs";
import { Banc, SECRET, attendreQue, dossierEssai, envDeBase, fausseReserve, litestreamPresent, pause, portLibre, script } from "./outils.mjs";

// Les clés d'essai du lot 5 : ses outils importent l'entrée des exports de la porte, qui importe « cloudflare:workers ».
await import("../../../porte/test/bouchons/enregistrer.js");
const { ouvrirEnveloppe, paire } = await import("../../sauvegarde/test/outils.mjs");

const ICI = new URL(".", import.meta.url).pathname;
const CONSOLE_MJS = join(ICI, "..", "console.mjs");
const RESTAURATION_MJS = join(ICI, "..", "restauration.mjs");
const JETON = "b".repeat(64);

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

/** Une connexion tenue à la main, pour y écrire plusieurs requêtes : les statuts reçus, et sa fermeture. */
function connexion(t, port) {
  const socket = connect(port, "127.0.0.1");
  const c = { recu: "", fermee: false, ecrire: (...m) => m.forEach((x) => socket.write(x)), statuts: () => c.recu.match(/(?<=HTTP\/1\.1 )\d+/g) ?? [] };
  socket.on("data", (m) => (c.recu += m));
  socket.on("error", () => {});
  socket.on("close", () => (c.fermee = true));
  t.after(() => socket.destroy());
  return c;
}

/** L'en-tête d'un POST ; `taille` : celle qu'il annonce, sinon le corps vient en flux. */
const entetePost = (chemin, taille) => `POST ${chemin} HTTP/1.1\r\nhost: console\r\n${taille === undefined ? "transfer-encoding: chunked" : `content-length: ${taille}`}\r\n\r\n`;
/** Un POST entier de `taille` octets, annoncés ou en flux (par morceaux de 16 Kio). */
function post(chemin, taille, annonce) {
  const morceaux = [];
  for (let reste = taille; reste > 0; reste -= 16_384) morceaux.push(Buffer.alloc(Math.min(reste, 16_384), 97));
  if (annonce) return [entetePost(chemin, taille), ...morceaux];
  return [entetePost(chemin), ...morceaux.flatMap((m) => [`${m.length.toString(16)}\r\n`, m, "\r\n"]), "0\r\n\r\n"];
}
const SUIVANTE = "GET /connexion HTTP/1.1\r\nhost: console\r\n\r\n";

describe("les routes internes de la console (interne.mjs)", () => {
  /** Une réponse sans lire tout le corps : `lus` morceaux par l'itérateur, qui détruit la requête en s'arrêtant (0 : aucun), puis `attente` ms. */
  async function refuser(req, res, lus, attente) {
    if (lus) {
      const morceaux = req[Symbol.asyncIterator]();
      for (let i = 0; i < lus; i++) await morceaux.next();
      await morceaux.return();
    }
    if (attente) await pause(attente);
    res.writeHead(413).end("trop");
  }
  async function lireTout(req) {
    let n = 0;
    for await (const m of req) n += m.length;
    return n;
  }

  /** Un serveur à la Next dans ce processus, les routes internes posées avant lui ; tout est retiré à la fin. */
  async function serveur(t, options = {}) {
    const pose = installer({ jeton: JETON, surSigterm: false, attenteMs: 400, ...options });
    const lents = new Set();
    const s = createServer((req, res) => {
      const url = new URL(req.url, "http://console");
      if (url.pathname === "/api/accueil/four-seasons/copilotkit/flux" || url.pathname === "/flux") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("data: un\n\n");
        return; // un flux long : il ne finit jamais seul
      }
      if (url.pathname === "/lent") return void setTimeout(() => res.end("fini"), 150);
      if (url.pathname === "/bloque") return void lents.add(res); // une requête qui ne finit jamais
      if (url.pathname === "/refus") return void refuser(req, res, Number(url.searchParams.get("lus")), Number(url.searchParams.get("attente")));
      if (url.pathname === "/lu") return void lireTout(req).then((n) => res.end(`${n} octets`));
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
    const flux = requeteOuverte(port, "/api/accueil/four-seasons/copilotkit/flux");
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
    assert.equal(fluxLong({ url: "/api/accueil/four-seasons/copilotkit" }, res(undefined)), true);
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

  it("une réponse partie avant la fin du corps arrive, et la requête suivante de la connexion répond", async (t) => {
    const { port } = await serveur(t);
    for (const lus of [2, 0])
      for (const attente of [0, 20])
        for (const taille of [200_000, 1_200_000])
          for (const annonce of [true, false]) {
            const c = connexion(t, port);
            c.ecrire(...post(`/refus?lus=${lus}&attente=${attente}`, taille, annonce), SUIVANTE);
            await attendreQue(() => c.statuts().length === 2, 2000, 5);
            assert.deepEqual([c.statuts(), c.fermee], [["413", "200"], false], JSON.stringify({ lus, attente, taille, annonce }));
            // Le reste jeté, la connexion reste ouverte : elle sert encore après le passage de la minuterie.
            await pause(30);
            c.ecrire(SUIVANTE);
            await attendreQue(() => c.statuts().length === 3, 2000, 5);
            assert.deepEqual([c.statuts(), c.fermee], [["413", "200", "200"], false], JSON.stringify({ lus, attente, taille, annonce }));
          }
  });

  it("le reste d'un corps est lu dans une limite, en octets et en durée ; au-delà, la connexion est fermée", async (t) => {
    for (const lus of [2, 0]) {
      const refusee = async (options) => {
        const s = await serveur(t, options);
        const c = connexion(t, s.port);
        c.ecrire(entetePost(`/refus?lus=${lus}`, 50_000_000), Buffer.alloc(200_000));
        await attendreQue(() => c.statuts().length === 1, 2000, 5);
        assert.deepEqual(c.statuts(), ["413"]);
        return { c, ...s };
      };
      // En octets : ouverte sous la limite, fermée au-delà.
      const octets = await refusee({ resteMax: 1_000_000, resteMs: 60_000 });
      octets.c.ecrire(Buffer.alloc(300_000));
      await pause(100);
      assert.equal(octets.c.fermee, false);
      octets.c.ecrire(Buffer.alloc(1_500_000));
      assert.ok(await attendreQue(() => octets.c.fermee, 2000), "la connexion reste ouverte au-delà de la limite");
      octets.pose.retirer();
      // En durée : plus rien ne vient.
      const t0 = Date.now();
      const duree = await refusee({ resteMs: 200 });
      assert.ok(await attendreQue(() => duree.c.fermee, 2000, 5), "la connexion reste ouverte après le délai");
      assert.ok(Date.now() - t0 >= 200);
      duree.pose.retirer();
      // Retiré en route : plus rien ne ferme la connexion.
      const retire = await refusee({ resteMs: 500 });
      retire.pose.retirer();
      await pause(700);
      assert.equal(retire.c.fermee, false);
    }
  });

  it("un corps entièrement lu ne change rien : la connexion sert encore", async (t) => {
    const { port } = await serveur(t, { resteMax: 0, resteMs: 0 });
    for (const annonce of [true, false]) {
      const c = connexion(t, port);
      c.ecrire(...post("/lu", 1_200_000, annonce));
      assert.ok(await attendreQue(() => c.recu.includes("1200000 octets"), 2000), c.recu);
      await pause(100);
      c.ecrire(SUIVANTE);
      assert.ok(await attendreQue(() => c.statuts().length === 2, 2000));
      assert.deepEqual([c.statuts(), c.fermee], [["200", "200"], false]);
    }
  });

  it("le nom d'une erreur : un code de texte, celui de la cause d'abord ; jamais le code numérique d'un délai dépassé", () => {
    assert.equal(nomErreur(new DOMException("délai", "TimeoutError")), "TimeoutError");
    assert.equal(nomErreur(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } })), "ECONNREFUSED");
    assert.equal(nomErreur(Object.assign(new Error("x"), { code: "ENOTFOUND" })), "ENOTFOUND");
    assert.equal(nomErreur(Object.assign(new Error("postgres://u:secret@hote/base"), { code: 42 })), "Error");
    assert.equal(nomErreur(null), "Erreur");
  });

  it("les tables de garde de l'amorce : celles de Better Auth et admin_semis", () => {
    assert.deepEqual([...TABLES_DE_GARDE], ["user", "session", "account", "verification", "twoFactor", "passkey", "admin_semis"]);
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
// Les façons de sortir en 143 : process.exit(143) (Next 16.5.3), le code posé puis process.exit(), une fin naturelle.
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

  it("le reste d'un corps en train d'être jeté ne retient ni /interne/vider, ni la sortie", async (t) => {
    const { p, port } = await lancer(t, 1);
    const c = connexion(t, port);
    c.ecrire(entetePost("/connexion", 50_000_000), Buffer.alloc(200_000));
    assert.ok(await attendreQue(() => c.statuts().length === 1, 2000), "la réponse n'arrive pas");
    const vide = JSON.parse((await interne(port, "/interne/vider")).corps);
    assert.deepEqual({ en_cours: vide.en_cours, restants: vide.restants }, { en_cours: 0, restants: 0 });
    assert.equal(c.fermee, false);
    const t0 = Date.now();
    p.kill("SIGTERM");
    assert.deepEqual(await p.fini, { code: 0, signal: null });
    const tSortie = Date.now() - t0;
    assert.ok(tSortie < 1000, `sortie en ${tSortie} ms`);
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

  /** Comme service(), l'état passé sur l'entrée standard (lancerAmorce n'en a pas). */
  async function serviceAvecEntree(t, commande, etat, env = {}) {
    const d = dossierEssai(t);
    const donnees = join(d, "data");
    mkdirSync(donnees);
    const reserve = await fausseReserve(t, { "/_effacements": { corps: { cle: null, entrees: [] } }, "/_restauration": { corps: { ok: true } } });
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
