// L'entrée des exports (src/exports.js) avec un R2 simulé et l'état de recopie de l'objet en mémoire.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { PARTIE_MAX, servirExports } from "../src/exports.js";
import { EXPORTS_PAR_JOUR, EtatRecopie } from "../src/recopie.js";
import { servirReserve } from "../src/reserve.js";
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
  const requete = (chemin, { methode = "GET", corps, somme, entetes = {} } = {}) => {
    const h = new Headers(entetes);
    if (corps !== undefined) {
      if (!h.has("content-length")) h.set("content-length", String(Buffer.byteLength(corps)));
      if (somme !== null) h.set("x-megga-sha256", somme ?? sha(corps));
    }
    return new Request(`http://exports.megga.internal${chemin}`, { method: methode, headers: h, body: corps, duplex: "half" });
  };
  const servir = (r) => servirExports(r, { props, r2, objet, journal: (e) => journal.push(e) });
  const envoyer = (chemin, options) => servir(requete(chemin, options));
  return { etat, props, r2, objet, requete, servir, envoyer, journal };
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

test("le bail et les plafonds passent avant le corps : un export refusé n'est jamais lu (relecture, I6)", async () => {
  const c = await cellule();
  for (let i = 0; i < EXPORTS_PAR_JOUR; i++) assert.equal((await c.envoyer("/mensuel", { methode: "PUT", corps: `e${i}` })).status, 201);
  // Le plafond du jour est atteint : le refus part sans que le corps soit lu ni haché.
  const export_ = c.requete("/mensuel", { methode: "PUT", corps: "un de trop" });
  assert.equal((await c.servir(export_)).status, 429);
  assert.equal(export_.bodyUsed, false, "le corps de l'export n'a pas été lu");
  // De même pour une partie, et pour un bail retiré.
  const { envoi } = await (await c.envoyer("/quotidien/envois", { methode: "POST" })).json();
  const debut = c.objet.reserveDebut;
  c.objet.reserveDebut = async (a) => (a.operation === "partie_export" ? { ok: false, code: "debit" } : debut(a));
  const partie = c.requete(`/envois/${envoi}/1`, { methode: "PUT", corps: "une partie" });
  assert.equal((await c.servir(partie)).status, 429);
  assert.equal(partie.bodyUsed, false, "le corps de la partie n'a pas été lu");
  await c.etat.retirerBail();
  const retire = c.requete("/quotidien", { methode: "PUT", corps: "x" });
  assert.equal((await c.servir(retire)).status, 403);
  assert.equal(retire.bodyUsed, false);
});

test("les corps des exports comptent dans la mémoire de l'isolat, avec ceux de la réserve : au-delà, 503 sans lire (relecture, I6)", async () => {
  const c = await cellule();
  // Un export de 32 Mio annoncés, dont le corps tarde : sa mémoire est prise dès que l'objet a dit oui.
  let fermer;
  const flux = new ReadableStream({ start: (controleur) => void (fermer = () => controleur.close()) });
  let declare;
  const pris = new Promise((r) => (declare = r));
  const debut = c.objet.reserveDebut;
  c.objet.reserveDebut = (a) => (declare(), debut(a));
  const lent = c.servir(c.requete("/quotidien", { methode: "PUT", corps: flux, somme: sha(""), entetes: { "content-length": String(PARTIE_MAX) } }));
  const attendu = await Promise.race([pris.then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]);
  assert.ok(attendu, "l'objet est consulté avant que le corps soit lu");
  // Pendant ce temps, un second corps de 32 Mio dépasserait le budget (48 Mio) : refusé avant toute lecture, sans rien compter.
  const exportsAvant = (await c.etat.charger()).compteur_exports.exports;
  const second = c.requete("/quotidien", { methode: "PUT", corps: "x", entetes: { "content-length": String(PARTIE_MAX) } });
  const r = await c.servir(second);
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("retry-after"), "1");
  assert.equal(second.bodyUsed, false);
  assert.equal((await c.etat.charger()).compteur_exports.exports, exportsAvant);
  // Le budget est celui de la réserve : une partie de Litestream de 32 Mio attend aussi.
  const partie = new Request(`http://r2.megga.internal/recopie/1/0001/${"0".repeat(15)}1-${"0".repeat(15)}2.ltx?partNumber=1&uploadId=envoi~${"a".repeat(32)}&x-id=UploadPart`, {
    method: "PUT",
    body: "x",
    headers: { authorization: `AWS4-HMAC-SHA256 Credential=${c.props.secret}/20261128/auto/s3/aws4_request`, "x-amz-content-sha256": sha("x"), "content-length": String(PARTIE_MAX) },
  });
  const reserve = await servirReserve(partie, { props: c.props, r2: c.r2, objet: c.objet });
  assert.equal(reserve.status, 503);
  assert.match(await reserve.text(), /SlowDown/);
  // Un petit export passe toujours.
  assert.equal((await c.envoyer("/quotidien", { methode: "PUT", corps: "petit" })).status, 201);
  // Le premier finit (ici, plus court qu'annoncé : refusé) : sa mémoire est rendue, un corps de 32 Mio est lu de nouveau.
  fermer();
  assert.equal((await lent).status, 400);
  const apres = await c.envoyer("/quotidien", { methode: "PUT", corps: "x", entetes: { "content-length": String(PARTIE_MAX) } });
  assert.equal(apres.status, 400, "lu, puis refusé pour sa longueur fausse : plus de 503");
});
