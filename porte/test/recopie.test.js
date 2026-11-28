// L'état de la recopie dans l'objet (src/recopie.js) : incarnation, bail, lignée, témoin, plafonds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ECRITURES_PAR_MINUTE, EtatRecopie, RefusRecopie, TICKET_MS, dossierDe, identifiantReserve } from "../src/recopie.js";

function horloge(depart = Date.UTC(2026, 10, 28, 12)) {
  const h = { t: depart };
  h.maintenant = () => h.t;
  h.attendre = async (ms) => void (h.t += ms);
  return h;
}

function etatEssai(h = horloge()) {
  const stockage = new Map();
  const alertes = [];
  const e = new EtatRecopie(
    { get: async (k) => structuredClone(stockage.get(k)), put: async (k, v) => void stockage.set(k, structuredClone(v)) },
    { maintenant: h.maintenant, attendre: h.attendre, alerter: async (quoi, m) => alertes.push({ quoi, m }) },
  );
  return { e, stockage, alertes, h };
}

test("le dossier d'un propriétaire : famille, identifiant et incarnation exigés", () => {
  assert.equal(dossierDe({ famille: "clients", identifiant: "megga-estates", incarnation: "a".repeat(32) }), `clients/megga-estates/${"a".repeat(32)}`);
  assert.throws(() => dossierDe({ famille: "autre", identifiant: "x1", incarnation: "a".repeat(32) }));
  assert.throws(() => dossierDe({ famille: "clients", identifiant: "", incarnation: "a".repeat(32) }));
  assert.throws(() => dossierDe({ famille: "clients", identifiant: "b/x", incarnation: "a".repeat(32) }), "« b/x » ne range rien dans le dossier de « b »");
  assert.throws(() => dossierDe({ famille: "clients", identifiant: "x1", incarnation: null }));
  for (const id of ["megga", "atelier", "console", "neon"]) assert.equal(identifiantReserve(id), true);
  assert.equal(identifiantReserve("megga-estates"), false);
});

test("l'incarnation : tirée au premier démarrage, inscrite dans l'annuaire, jamais une base vide par erreur", async () => {
  const { e } = etatEssai();
  const premiere = await e.incarnation(null);
  assert.match(premiere.incarnation, /^[0-9a-f]{32}$/);
  assert.equal(premiere.a_inscrire, true);
  // L'inscription a échoué (D1 indisponible) : au démarrage suivant, la même incarnation est réinscrite, jamais une neuve.
  assert.deepEqual(await e.incarnation(null), { incarnation: premiere.incarnation, a_inscrire: true });
  await e.incarnationInscrite(premiere.incarnation);
  assert.deepEqual(await e.incarnation(premiere.incarnation), { incarnation: premiere.incarnation, a_inscrire: false });
  // Inscrite, puis l'annuaire vide (client recréé, ou annuaire abîmé) : refus, rien n'est abandonné en silence.
  (await e.charger()).temoins[1] = 40;
  await assert.rejects(() => e.incarnation(null), RefusRecopie);
  assert.equal((await e.charger()).temoins[1], 40);
  // Une personne décide : une incarnation neuve, une lignée vierge.
  const r = await e.reinitialiser();
  assert.equal(r.ancienne, premiere.incarnation);
  assert.deepEqual(await e.incarnation(null), { incarnation: r.incarnation, a_inscrire: true });
  assert.deepEqual((await e.charger()).temoins, { 1: 0 });
  // Deux différentes : refus.
  await assert.rejects(() => e.incarnation("b".repeat(32)), RefusRecopie);
  // Le stockage de l'objet perdu (lignée et témoin avec) : refus.
  const { e: neuf } = etatEssai();
  await assert.rejects(() => neuf.incarnation("c".repeat(32)), RefusRecopie);
  // L'atelier n'est pas dans l'annuaire : l'objet seul.
  const { e: atelier } = etatEssai();
  const a = await atelier.incarnation(undefined);
  assert.equal(a.a_inscrire, false);
  assert.equal((await atelier.incarnation(undefined)).incarnation, a.incarnation);
});

test("le bail : neuf à chaque démarrage, le précédent retiré ; le secret remis une fois", async () => {
  const { e } = etatEssai();
  await e.incarnation(undefined);
  const a = await e.nouveauBail();
  const b = await e.nouveauBail();
  assert.notEqual(a.bail, b.bail);
  assert.equal(e.bailValide(a.bail), false);
  assert.equal(e.bailValide(b.bail), true);
  assert.equal((await e.debut({ bail: a.bail, operation: "put", niveau: 0, max: 1 })).code, "bail");
  const premier = await e.pourReserve({ bail: b.bail, remettre: true });
  assert.match(premier.secret, /^[0-9a-f]{32}$/);
  assert.equal((await e.pourReserve({ bail: b.bail, remettre: true })).secret, null);
  const props = await e.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "x" });
  assert.equal(props.bail, b.bail);
  assert.equal(props.secret, premier.secret);
  await assert.rejects(() => e.props({ famille: "clients", identifiant: "essai", juridiction: "ch", objet: "x" }));
});

test("le témoin : un TXID de niveau 0 qui ne dépasse pas le dernier accepté est refusé ; il suit R2 même sans ticket", async () => {
  const { e } = etatEssai();
  await e.incarnation(undefined);
  const { bail } = await e.nouveauBail();
  const d = await e.debut({ bail, operation: "put", niveau: 0, max: 1 });
  assert.equal(d.ok, true);
  await e.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: 1, lignee: d.lignee });
  assert.equal((await e.debut({ bail, operation: "put", niveau: 0, max: 1 })).code, "temoin");
  // Les compactages (niveaux 1 et plus) et les suppressions ne touchent pas au témoin.
  const c = await e.debut({ bail, operation: "put", niveau: 1, max: 1 });
  assert.equal(c.ok, true);
  await e.fin({ ticket: c.ticket, succes: true, operation: "put", niveau: 1, max: 1, lignee: c.lignee });
  // Un échec n'avance rien.
  const f = await e.debut({ bail, operation: "put", niveau: 0, max: 2 });
  await e.fin({ ticket: f.ticket, succes: false, operation: "put", niveau: 0, max: 2, lignee: f.lignee });
  assert.equal((await e.charger()).temoins[1], 1);
  // Un ticket oublié (objet redémarré) : le témoin suit quand même ce que R2 contient.
  await e.fin({ ticket: "inconnu", succes: true, operation: "put", niveau: 0, max: 3, lignee: 1 });
  assert.equal((await e.charger()).temoins[1], 3);
});

test("un nouveau bail attend la fin des écritures en cours de l'ancien titulaire", async () => {
  const { e, h } = etatEssai();
  await e.incarnation(undefined);
  const { bail } = await e.nouveauBail();
  const d = await e.debut({ bail, operation: "put", niveau: 0, max: 1 });
  // L'écriture finit pendant l'attente du successeur.
  const attendre = h.attendre;
  let tours = 0;
  e.attendre = async (ms) => {
    await attendre(ms);
    if (++tours === 5) await e.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: 1, lignee: d.lignee });
  };
  const suivant = await e.nouveauBail();
  assert.equal(suivant.lignee_neuve, false);
  assert.equal(suivant.lignee, 1);
  assert.equal(suivant.attente_ms, 500);
  assert.equal((await e.charger()).temoins[1], 1);
});

test("au-delà du délai, une lignée neuve en préparation, alertée ; elle est complète au premier fichier de niveau 0", async () => {
  const { e, alertes } = etatEssai();
  await e.incarnation(undefined);
  const { bail } = await e.nouveauBail();
  const d0 = await e.debut({ bail, operation: "put", niveau: 0, max: 7 });
  await e.fin({ ticket: d0.ticket, succes: true, operation: "put", niveau: 0, max: 7, lignee: 1 });
  const bloquee = await e.debut({ bail, operation: "put", niveau: 0, max: 8 });
  assert.equal(bloquee.ok, true);
  const suivant = await e.nouveauBail("normal", { attenteMs: 2000 });
  assert.equal(suivant.lignee_neuve, true);
  assert.equal(suivant.lignee, 2);
  assert.equal(suivant.source, 1);
  assert.equal(alertes.length, 1);
  const pour = await e.pourReserve({ bail: suivant.bail });
  assert.deepEqual([pour.lignee, pour.temoin, pour.source, pour.temoin_source], [2, 0, 1, 7]);
  // L'écriture tardive de l'ancien finit : elle compte dans la lignée 1, jamais dans la 2.
  await e.fin({ ticket: bloquee.ticket, succes: true, operation: "put", niveau: 0, max: 8, lignee: 1 });
  assert.deepEqual((await e.charger()).temoins, { 1: 8, 2: 0 });
  // Le successeur recopie son premier fichier (un instantané entier, TXID 1) : la lignée 2 est complète.
  const d = await e.debut({ bail: suivant.bail, operation: "put", niveau: 0, max: 1 });
  await e.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: 1, lignee: d.lignee });
  assert.equal((await e.charger()).source, null);
});

test("une écriture déclarée il y a plus de TICKET_MS ne retient pas le successeur et ne change pas la lignée", async () => {
  const { e, h } = etatEssai();
  await e.incarnation(undefined);
  const { bail } = await e.nouveauBail();
  await e.debut({ bail, operation: "put", niveau: 0, max: 1 });
  h.t += TICKET_MS + 1;
  const suivant = await e.nouveauBail();
  assert.equal(suivant.lignee_neuve, false);
  assert.equal(suivant.attente_ms, 0);
});

test("les plafonds d'écriture par propriétaire", async () => {
  const { e, h } = etatEssai();
  await e.incarnation(undefined);
  const { bail } = await e.nouveauBail();
  for (let i = 0; i < ECRITURES_PAR_MINUTE; i++) assert.equal((await e.debut({ bail, operation: "put", niveau: 1, max: 1 })).ok, true);
  assert.equal((await e.debut({ bail, operation: "put", niveau: 1, max: 1 })).code, "debit");
  h.t += 60_000;
  assert.equal((await e.debut({ bail, operation: "put", niveau: 1, max: 1 })).ok, true);
  assert.equal((await e.debut({ bail, operation: "put", niveau: 1, max: 1, octets: 30 * 1024 ** 3 })).code, "debit");
});

test("rien ne démarre sans incarnation ; un service inconnu est refusé", async () => {
  const { e } = etatEssai();
  await assert.rejects(() => e.nouveauBail(), RefusRecopie);
  await e.incarnation(undefined);
  await assert.rejects(() => e.nouveauBail("autre"));
});
