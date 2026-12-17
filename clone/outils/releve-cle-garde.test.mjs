// Les essais des gardes du processus de la seconde voie du relevé (outils/releve-cle.mjs), sans réseau : un faux `connect` est
// posé sous la garde, qui ne laisse rien partir pour de vrai. Un fichier à part : la garde et la neutralisation des sorties se
// posent une fois par processus.

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import dgram from "node:dgram";
import https from "node:https";
import net from "node:net";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import workerThreads from "node:worker_threads";
import { adresseRefusee, gardeReseau, lookupSur, neutraliser, permettre } from "./releve-cle.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = join(ICI, "..", "..");
// Pris avant la neutralisation, pour les essais en sous-processus.
const lancer = childProcess.spawnSync;

// Le faux `connect`, sous la garde : il note la connexion et la ferme, rien ne part.
const vus = [];
net.Socket.prototype.connect = function fauxConnect(...args) {
  vus.push(Array.isArray(args[0]) ? args[0][0] : args[0]);
  process.nextTick(() => this.destroy(new Error("faux connect")));
  return this;
};
gardeReseau();

/** Une requête par `node:https`, comme Odoo : le message de l'erreur qui la termine. */
const parHttps = (o) =>
  new Promise((ok) => {
    const r = https.request({ method: "GET", path: "/xmlrpc/2/common", ...o });
    r.on("error", (e) => ok(e.message));
    r.end();
  });

test("node:https vers un hôte permis passe la garde, résolu par elle ; un autre hôte est refusé", async () => {
  permettre(["odoo.exemple.ch"]);
  vus.length = 0;
  assert.equal(await parHttps({ host: "odoo.exemple.ch", port: 443 }), "faux connect");
  assert.equal(vus.length, 1);
  assert.equal(typeof vus[0].lookup, "function");
  assert.equal(await parHttps({ host: "autre.exemple.ch", port: 443 }), "sortie refusée");
  assert.equal(await parHttps({ host: "odoo.exemple.ch", port: 8443 }), "sortie refusée");
  assert.equal(vus.length, 1);
  permettre([]);
  assert.equal(await parHttps({ host: "odoo.exemple.ch", port: 443 }), "sortie refusée");
});

test("une résolution donnée par l'appelant est refusée ; une adresse IP écrite est jugée", async () => {
  permettre(["odoo.exemple.ch", "127.0.0.1", "93.184.215.14"]);
  vus.length = 0;
  assert.equal(await parHttps({ host: "odoo.exemple.ch", port: 443, lookup: (h, o, cb) => cb(null, "127.0.0.1", 4) }), "sortie refusée");
  assert.equal(await parHttps({ host: "127.0.0.1", port: 443 }), "sortie refusée");
  assert.equal(await parHttps({ host: "93.184.215.14", port: 443 }), "faux connect");
  assert.equal(vus.length, 1);
  permettre([]);
});

test("une adresse privée, de bouclage, locale au lien ou non routable est refusée, en IPv4 et en IPv6", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fd00::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "pas une adresse"])
    assert.equal(adresseRefusee(ip), true, ip);
  for (const ip of ["93.184.215.14", "2606:4700::6810:84e5"]) assert.equal(adresseRefusee(ip), false, ip);
  const resoudre = (adresses) => (h, o, cb) => cb(null, adresses.map((address) => ({ address, family: net.isIP(address) })));
  const essayer = (adresses, o = {}) => new Promise((ok) => lookupSur(resoudre(adresses))("odoo.exemple.ch", o, (e, a, f) => ok(e ? e.message : o.all ? a : [a, f])));
  assert.equal(await essayer(["127.0.0.1"]), "sortie refusée");
  assert.equal(await essayer(["93.184.215.14", "10.0.0.1"], { all: true }), "sortie refusée");
  assert.equal(await essayer([]), "sortie refusée");
  assert.deepEqual(await essayer(["93.184.215.14"]), ["93.184.215.14", 4]);
  assert.deepEqual(await essayer(["93.184.215.14"], { all: true }), [{ address: "93.184.215.14", family: 4 }]);
});

test("une erreur non rattrapée ne fait pas sortir la clé qu'elle porte : un message fixe et la sortie 2", () => {
  const module = pathToFileURL(join(ICI, "releve-cle.mjs")).href;
  const cle = `Bearer essai_${"Zw4pQx8LmT2nRb6Y".repeat(2)}`;
  for (const lancement of [
    `Promise.reject(Object.assign(new Error("Request failed"), { config: { headers: { Authorization: process.env.RELEVE_CLE_FAUSSE } } }));`,
    `setTimeout(() => { throw Object.assign(new Error("Request failed"), { config: { headers: { Authorization: process.env.RELEVE_CLE_FAUSSE } } }); }, 0);`,
  ]) {
    // Le chemin du module passe par l'environnement, jamais dans le code construit.
    const code = `const { poserGardes } = await import(process.env.RELEVE_CLE_MODULE); poserGardes(); ${lancement}`;
    const r = lancer(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 60_000, env: { ...process.env, RELEVE_CLE_MODULE: module, RELEVE_CLE_FAUSSE: cle } });
    assert.equal(r.status, 2);
    assert.equal(r.stderr, "Relevé impossible : erreur inattendue.\n");
    assert.ok(!`${r.stdout}${r.stderr}`.includes("Zw4pQx8L"));
  }
});

test("le relevé à blanc se lance aussi depuis la racine du dépôt", () => {
  const r = lancer(process.execPath, [join(ICI, "releve-structures.mjs"), "--application", "odoo", "--a-blanc"], { cwd: RACINE, encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /odoo_find_invoices : appelé \(lecture\)/);
  assert.match(r.stdout, /Rien n'a été appelé\.\n$/);
});

test("pendant la voie à clé, ni processus, ni fil d'exécution, ni socket UDP", async () => {
  neutraliser();
  assert.throws(() => childProcess.spawnSync("true"), /refusé pendant le relevé/);
  assert.throws(() => childProcess.exec("true"), /refusé pendant le relevé/);
  const { execFileSync, fork } = await import("node:child_process");
  assert.throws(() => execFileSync("true"), /refusé pendant le relevé/);
  assert.throws(() => fork("x.js"), /refusé pendant le relevé/);
  assert.throws(() => new workerThreads.Worker("x.js"), /refusé pendant le relevé/);
  assert.throws(() => dgram.createSocket("udp4"), /refusé pendant le relevé/);
});
