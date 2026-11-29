// L'entrée des exports (src/exports.js) avec un R2 simulé et l'état de recopie de l'objet en mémoire.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { servirExports } from "../src/exports.js";
import { EXPORTS_PAR_JOUR, EtatRecopie } from "../src/recopie.js";
import { R2Simule } from "./outils/r2.js";

const sha = (d) => createHash("sha256").update(d).digest("hex");

async function cellule(service = "normal") {
  const stockage = new Map();
  const etat = new EtatRecopie(
    { get: async (k) => structuredClone(stockage.get(k)), put: async (k, v) => void stockage.set(k, structuredClone(v)) },
    { attendre: async () => {}, alerter: async () => {} },
  );
  await etat.incarnation(undefined);
  // Le service restauration ne reçoit un bail que pour une restauration ouverte (phase 3).
  if (service === "restauration") await etat.ouvrirRestauration({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "ab".repeat(32) });
  await etat.nouveauBail(service);
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  const r2 = new R2Simule();
  const objet = { reserveBail: (a) => etat.bail(a), reserveDebut: (a) => etat.debut(a), reserveFin: (a) => etat.fin(a) };
  const journal = [];
  const envoyer = (chemin, { methode = "GET", corps, somme, entetes = {} } = {}) => {
    const h = new Headers(entetes);
    if (corps !== undefined) {
      if (!h.has("content-length")) h.set("content-length", String(Buffer.byteLength(corps)));
      if (somme !== null) h.set("x-megga-sha256", somme ?? sha(corps));
    }
    return servirExports(new Request(`http://exports.megga.internal${chemin}`, { method: methode, headers: h, body: corps }), { props, r2, objet, journal: (e) => journal.push(e) });
  };
  return { etat, props, r2, envoyer, journal };
}

test("un export s'écrit, la clé choisie par l'entrée, sous le dossier du propriétaire ; jamais relu par le service normal", async () => {
  const c = await cellule();
  const r = await c.envoyer("/quotidien", { methode: "PUT", corps: "chiffré" });
  assert.equal(r.status, 201);
  const { cle } = await r.json();
  assert.match(cle, /^quotidien\/\d{8}T\d{6}Z-[0-9a-f]{16}\.export$/);
  assert.deepEqual([...c.r2.objets.keys()], [`quotidien/${c.props.dossier}/${cle.split("/")[1]}`]);
  assert.equal((await c.envoyer("/")).status, 403, "la lecture est réservée au service restauration");
  assert.equal((await c.envoyer(`/${cle}`)).status, 403);
  // Ni clé choisie par le conteneur, ni effacement, ni écrasement.
  assert.equal((await c.envoyer("/quotidien/mon-nom.export", { methode: "PUT", corps: "x" })).status, 405);
  assert.equal((await c.envoyer(`/${cle}`, { methode: "DELETE" })).status, 405);
  assert.equal((await c.envoyer("/autre", { methode: "PUT", corps: "x" })).status, 405);
});

test("un export abîmé en route, sans somme ou sans longueur : refusé, rien d'écrit", async () => {
  const c = await cellule();
  assert.equal((await c.envoyer("/quotidien", { methode: "PUT", corps: "abc", somme: sha("abd") })).status, 400);
  assert.equal((await c.envoyer("/quotidien", { methode: "PUT", corps: "abc", somme: null })).status, 400);
  assert.equal((await c.envoyer("/quotidien", { methode: "PUT", corps: "abc", entetes: { "content-length": "2" } })).status, 400);
  assert.equal(c.r2.objets.size, 0);
});

test("un bail retiré n'écrit plus d'export", async () => {
  const c = await cellule();
  await c.etat.retirerBail();
  assert.equal((await c.envoyer("/quotidien", { methode: "PUT", corps: "x" })).status, 403);
  assert.equal(c.r2.objets.size, 0);
});

test("le nombre d'exports par jour est plafonné", async () => {
  const c = await cellule();
  for (let i = 0; i < EXPORTS_PAR_JOUR; i++) assert.equal((await c.envoyer("/mensuel", { methode: "PUT", corps: `e${i}` })).status, 201);
  assert.equal((await c.envoyer("/mensuel", { methode: "PUT", corps: "un de trop" })).status, 429);
});

test("un gros export part en plusieurs parties, par un envoi scellé ; la restauration le relit", async () => {
  const c = await cellule();
  const ouvert = await c.envoyer("/quotidien/envois", { methode: "POST" });
  assert.equal(ouvert.status, 201);
  const { envoi } = await ouvert.json();
  const p1 = Buffer.alloc(5 * 1024 * 1024, 7);
  const p2 = Buffer.from("fin");
  const e1 = (await (await c.envoyer(`/envois/${envoi}/1`, { methode: "PUT", corps: p1 })).json()).etag;
  const e2 = (await (await c.envoyer(`/envois/${envoi}/2`, { methode: "PUT", corps: p2 })).json()).etag;
  // Un jeton falsifié : refusé.
  const faux = envoi.replace(/^./, (x) => (x === "A" ? "B" : "A"));
  assert.equal((await c.envoyer(`/envois/${faux}/3`, { methode: "PUT", corps: "x" })).status, 403);
  const corpsFin = JSON.stringify({ parties: [{ n: 1, etag: e1 }, { n: 2, etag: e2 }] });
  const fin = await servirExports(
    new Request(`http://exports.megga.internal/envois/${envoi}/fin`, { method: "POST", body: corpsFin, headers: { "content-length": String(Buffer.byteLength(corpsFin)) } }),
    { props: c.props, r2: c.r2, objet: { reserveBail: (a) => c.etat.bail(a), reserveDebut: (a) => c.etat.debut(a), reserveFin: (a) => c.etat.fin(a) } },
  );
  assert.equal(fin.status, 201);
  const { cle, octets } = await fin.json();
  assert.equal(octets, p1.length + 3);
  // Le service restauration de la même cellule relit la liste et l'export.
  const r = await cellule("restauration");
  r.props.dossier = c.props.dossier;
  r.r2.objets = c.r2.objets;
  const liste = await (await r.envoyer("/")).json();
  assert.deepEqual(liste.exports.map((x) => x.cle), [cle]);
  const lu = await r.envoyer(`/${cle}`);
  assert.equal(lu.status, 200);
  assert.equal((await lu.arrayBuffer()).byteLength, p1.length + 3);
  assert.equal((await r.envoyer("/quotidien/../autre")).status, 404);
});

test("les journaux de l'entrée : jamais un contenu", async () => {
  const c = await cellule();
  await c.envoyer("/quotidien", { methode: "PUT", corps: "contenu privé" });
  assert.ok(!JSON.stringify(c.journal).includes("contenu privé"));
  assert.ok(!JSON.stringify(c.journal).includes(c.props.secret));
});

test("les budgets des exports sont à part : un abus d'exports ne bloque jamais la recopie (revue, constat 1)", async () => {
  const c = await cellule();
  for (let i = 0; i < 64; i++) assert.equal((await c.envoyer("/quotidien/envois", { methode: "POST" })).status, 201);
  assert.equal((await c.envoyer("/quotidien/envois", { methode: "POST" })).status, 429, "les envois ouverts sont comptés");
  const d = await c.etat.debut({ bail: c.props.bail, operation: "put", niveau: 0, max: 1 });
  assert.equal(d.ok, true, "la recopie écrit toujours");
  // Les écritures d'exports en cours ne retiennent pas un successeur.
  await c.etat.debut({ bail: c.props.bail, operation: "export", octets: 1 });
  const suivant = await c.etat.nouveauBail();
  assert.equal(suivant.lignee_neuve, true, "le put de la recopie, lui, est encore en cours");
  const e = await c.etat.charger();
  assert.ok(Object.values(e.tickets).every((t) => t.operation === "export"), "le ticket d'export reste, sans retenir");
});
