// L'entrée des exports (src/exports.js) avec un R2 simulé et l'état de recopie de l'objet en mémoire.
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { EXPORT_MAX, PARTIE_MAX, servirExports } from "../src/exports.js";
import { EXPORTS_PAR_JOUR, EtatRecopie } from "../src/recopie.js";
import { servirReserve } from "../src/reserve.js";
import { R2Simule } from "./outils/r2.js";

const sha = (d) => createHash("sha256").update(d).digest("hex");
// Le sceau de l'entrée (src/exports.js, sceau) : seul le détenteur du secret du bail le refait.
const sceau = (secret, texte) => createHmac("sha256", `exports:${secret}`).update(texte).digest("base64url").slice(0, 32);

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

test("le plafond de taille d'un export tient : chaque partie rend un reçu scellé avec sa taille ; au-delà, la fin est refusée et l'envoi abandonné (relecture)", async () => {
  const c = await cellule();
  const ouvrir = async () => (await (await c.envoyer("/quotidien/envois", { methode: "POST" })).json()).envoi;
  const partie = async (envoi, n, corps) => (await (await c.envoyer(`/envois/${envoi}/${n}`, { methode: "PUT", corps })).json()).etag;
  const finir = (envoi, parties) => c.envoyer(`/envois/${envoi}/fin`, { methode: "POST", corps: JSON.stringify({ parties }) });
  const envoi = await ouvrir();
  // Le reçu d'une partie : l'ETag de R2, la taille lue par l'entrée, un sceau.
  const recu = await partie(envoi, 1, "abc");
  const [etag, octets, signe] = recu.split(":");
  assert.equal(etag, createHash("md5").update("abc").digest("hex"));
  assert.equal(octets, "3");
  assert.match(signe, /^[A-Za-z0-9_-]{32}$/);
  // Un reçu retouché, l'ETag seul, le reçu d'un autre numéro ou d'un autre envoi : la fin est refusée, rien n'est écrit.
  const autre = await ouvrir();
  const ailleurs = await partie(autre, 1, "abc");
  for (const faux of [`${etag}:1:${signe}`, etag, ailleurs]) assert.equal((await finir(envoi, [{ n: 1, etag: faux }])).status, 400, faux);
  assert.equal((await finir(envoi, [{ n: 2, etag: recu }])).status, 400);
  assert.equal(c.r2.objets.size, 0);
  // Des parties dont les tailles scellées dépassent le plafond (ici scellées par l'essai, qui a le secret du bail, pour ne
  // pas envoyer 4 Gio) : la fin est refusée avant d'écrire, et l'envoi abandonné.
  const [, uploadId] = JSON.parse(Buffer.from(envoi.split(".")[0], "base64url").toString());
  const sceller = (n, taille) => `${etag}:${taille}:${sceau(c.props.secret, `partie\n${uploadId}\n${n}\n${etag}\n${taille}`)}`;
  assert.equal(sceller(1, 3), recu, "le sceau de l'essai est celui de l'entrée");
  const trop = await finir(envoi, [{ n: 1, etag: sceller(1, EXPORT_MAX - 2) }, { n: 2, etag: sceller(2, 3) }]);
  assert.equal(trop.status, 413);
  assert.equal(c.r2.objets.size, 0);
  assert.equal(c.r2.envois.has(uploadId), false, "l'envoi trop gros est abandonné");
  // Au plafond juste, la fin passe (la partie, ici, ne pèse que trois octets).
  const juste = await ouvrir();
  const [, autreId] = JSON.parse(Buffer.from(juste.split(".")[0], "base64url").toString());
  await partie(juste, 1, "abc");
  const plein = `${etag}:${EXPORT_MAX}:${sceau(c.props.secret, `partie\n${autreId}\n1\n${etag}\n${EXPORT_MAX}`)}`;
  assert.equal((await finir(juste, [{ n: 1, etag: plein }])).status, 201);
});

test("le jeton d'un envoi ne vaut que dans le dossier du propriétaire, même scellé avec le secret de son bail", async () => {
  const c = await cellule();
  const jeton = (cle, uploadId) => {
    const corps = Buffer.from(JSON.stringify([cle, uploadId])).toString("base64url");
    return `${corps}.${sceau(c.props.secret, corps)}`;
  };
  // Un jeton refait par l'essai pour le dossier du propriétaire : accepté, le sceau est le bon.
  const chezSoi = `quotidien/${c.props.dossier}/20261129T010000Z-0123456789abcdef.export`;
  const sien = await c.r2.createMultipartUpload(chezSoi);
  assert.equal((await c.envoyer(`/envois/${jeton(chezSoi, sien.uploadId)}/1`, { methode: "PUT", corps: "abc" })).status, 200);
  // Le même sceau sur une clé du dossier d'un autre : ni partie, ni fin, ni abandon.
  const chezAutre = `quotidien/clients/autre/${"b".repeat(32)}/20261129T010000Z-0123456789abcdef.export`;
  const autre = await c.r2.createMultipartUpload(chezAutre);
  const intrus = jeton(chezAutre, autre.uploadId);
  assert.equal((await c.envoyer(`/envois/${intrus}/1`, { methode: "PUT", corps: "abc" })).status, 403);
  assert.equal((await c.envoyer(`/envois/${intrus}/fin`, { methode: "POST", corps: JSON.stringify({ parties: [{ n: 1, etag: "x" }] }) })).status, 403);
  assert.equal((await c.envoyer(`/envois/${intrus}`, { methode: "DELETE" })).status, 403);
  assert.equal(c.r2.envois.get(autre.uploadId).parties.size, 0, "rien n'est écrit dans l'envoi d'un autre");
  assert.equal(c.r2.envois.has(autre.uploadId), true, "et il n'est pas abandonné");
});
