// Les essais des gardes de la seconde voie du relevé, sans réseau. La garde de l'enfant (outils/releve-cle-garde.mjs) est posée
// ici sur un faux `connect`, qui ne laisse rien partir pour de vrai : un fichier à part, puisqu'elle se pose une fois par
// processus. L'enfant lui-même (outils/releve-cle-enfant.mjs) est lancé tel que le relevé le lance, sous le modèle de
// permissions, et essaie de l'intérieur ce qui lui est fermé. Les gardes du parent (poserGardes) ne se posent qu'en sous-processus.

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns";
import dnsPromesses from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { adresseRefusee, bornerReponses, fermerResolution, fermerUdp, gardeReseau, lookupSur, permettre } from "./releve-cle-garde.mjs";
import { construire, lancerEnfant } from "./releve-cle.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = join(ICI, "..", "..");
// Pris avant la neutralisation, pour les essais en sous-processus.
const lancer = childProcess.spawnSync;
// Résolution du système, prise avant la garde : un faux, qui rend une adresse publique de documentation sans réseau.
const fausseResolution = (h, o, cb) => cb(null, [{ address: "93.184.215.14", family: 4 }]);

// Le faux `connect`, sous la garde : il note la connexion et la ferme, rien ne part.
const vus = [];
net.Socket.prototype.connect = function fauxConnect(...args) {
  vus.push(Array.isArray(args[0]) ? args[0][0] : args[0]);
  process.nextTick(() => this.destroy(new Error("faux connect")));
  return this;
};
gardeReseau(fausseResolution);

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

test("fetch (undici) vers un hôte permis passe la garde, résolu par elle ; un autre hôte est refusé", async () => {
  permettre(["api.exemple.ch"]);
  vus.length = 0;
  const cause = async (url) => {
    try {
      await fetch(url);
      return "réponse";
    } catch (e) {
      return e?.cause?.message ?? e.message;
    }
  };
  assert.equal(await cause("https://api.exemple.ch/v3/contacts"), "faux connect");
  assert.equal(vus.length, 1);
  assert.equal(vus[0].host, "api.exemple.ch");
  assert.equal(typeof vus[0].lookup, "function");
  assert.equal(await cause("https://autre.exemple.ch/"), "sortie refusée");
  assert.equal(await cause("https://api.exemple.ch:8443/"), "sortie refusée");
  assert.equal(vus.length, 1);
  permettre([]);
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
  permettre(["odoo.exemple.ch"]);
  const essayer = (adresses, o = {}) => new Promise((ok) => lookupSur(resoudre(adresses))("odoo.exemple.ch", o, (e, a, f) => ok(e ? e.message : o.all ? a : [a, f])));
  assert.equal(await essayer(["127.0.0.1"]), "sortie refusée");
  assert.equal(await essayer(["93.184.215.14", "10.0.0.1"], { all: true }), "sortie refusée");
  assert.equal(await essayer([]), "sortie refusée");
  assert.deepEqual(await essayer(["93.184.215.14"]), ["93.184.215.14", 4]);
  assert.deepEqual(await essayer(["93.184.215.14"], { all: true }), [{ address: "93.184.215.14", family: 4 }]);
  permettre([]);
  assert.equal(await essayer(["93.184.215.14"]), "sortie refusée");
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

test("l'enfant, sous le modèle de permissions : ni process.binding, ni sous-processus, ni fil, ni fichier, ni UDP, ni résolution libre", async () => {
  const c = await construire();
  const enfant = lancerEnfant(c.fichier, { delai: 60_000 });
  try {
    // Le fichier de l'opérateur pour la première voie : l'enfant essaie de le lire, le modèle de permissions refuse. Rien n'est lu ici.
    const r = await enfant.sonde({ fichier: join(homedir(), ".config", "megga", "fournisseur-essai.env") });
    const { environnement, ...fermes } = r;
    assert.deepEqual(fermes, { binding: "ERR_ACCESS_DENIED", spawn: "ERR_ACCESS_DENIED", worker: "ERR_ACCESS_DENIED", lecture: "ERR_ACCESS_DENIED", udp: "refus", resolution: "refus" });
    // Un environnement vide : seul macOS ajoute au lancement le codage du texte de l'utilisateur.
    assert.deepEqual(environnement.filter((k) => k !== "__CF_USER_TEXT_ENCODING"), []);
    // Une demande inconnue, et une ligne qui n'est pas du JSON : une réponse fixe, l'enfant tient.
    assert.deepEqual(await enfant.appel({ action: "x", arguments: {} }), { erreur: "demande invalide" });
    const debut = await enfant.debut({ application: "brevo", cle: null });
    assert.ok(debut.outils.some((o) => o.nom === "list_contacts" && o.lue === true && o.genreClone === "lire"));
  } finally {
    await enfant.fermer();
    c.effacer();
  }
});

test("une réponse lue par node:http ou node:https est coupée au-delà de la borne", async () => {
  bornerReponses(10);
  const reponse = () => new http.IncomingMessage(new net.Socket());
  const petite = reponse();
  assert.equal(petite.push(Buffer.from("0123456789")), true);
  const grande = reponse();
  const erreur = new Promise((ok) => grande.on("error", (e) => ok(e.message)));
  grande.push(Buffer.from("012345"));
  assert.equal(grande.push(Buffer.from("6789ab")), false);
  assert.equal(await erreur, "réponse trop grande");
  assert.equal(grande.destroyed, true);
});

test("la résolution fermée et l'UDP fermé, dans ce processus après tous les autres essais", async () => {
  const systeme = dns.lookup;
  assert.equal(fermerResolution(), systeme);
  fermerUdp();
  permettre([]);
  assert.throws(() => dns.resolve4("exemple.ch", () => {}), /sortie refusée/);
  assert.throws(() => new dns.Resolver(), /sortie refusée/);
  await assert.rejects(dnsPromesses.resolve4("exemple.ch"), /sortie refusée/);
  await assert.rejects(dnsPromesses.lookup("exemple.ch"), /sortie refusée/);
  assert.equal(await new Promise((ok) => dns.lookup("exemple.ch", (e) => ok(e?.message))), "sortie refusée");
  assert.throws(() => dgram.createSocket("udp4"), /sortie refusée/);
  assert.throws(() => new dgram.Socket("udp4"), /sortie refusée/);
});
