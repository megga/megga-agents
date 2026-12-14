// Les essais du filtre de l'audit npm (audit-npm.mjs), joués par le job « filtre de l'audit » de securite.yml :
//   node --test .github/securite/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { avisGraves, exceptionsDe, FICHIER_EXCEPTIONS, juger } from "./audit-npm.mjs";

const avis = (id, paquet, gravite = "high") => ({ source: 1, name: paquet, url: `https://github.com/advisories/${id}`, severity: gravite, title: `titre de ${id}`, range: "<9" });
const rapport = (...liste) => {
  const vulnerabilities = {};
  for (const a of liste) (vulnerabilities[a.name] ??= { name: a.name, severity: a.severity, via: [] }).via.push(a);
  // Un parent qui transmet la faille : `via` n'y porte qu'un nom de paquet.
  vulnerabilities.parent = { name: "parent", severity: "high", via: liste.map((a) => a.name) };
  return { vulnerabilities, metadata: { vulnerabilities: {} } };
};
const exception = (id, paquet, echeance = "2027-01-14") => ({ avis: id, paquet, raison: "une raison", pose: "2026-12-14", echeance });

const A = "GHSA-2222-3333-4444";
const B = "GHSA-5555-6666-7777";
const JOUR = "2026-12-14";

test("sans faille haute ni exception, le paquet passe", () => {
  assert.deepEqual(juger(rapport(avis(A, "petit", "moderate"), avis(B, "petit", "low")), [], JOUR).problemes, []);
});

test("un avis haut qui n'est pas dans la liste fait échouer", () => {
  const { problemes } = juger(rapport(avis(A, "undici")), [], JOUR);
  assert.equal(problemes.length, 1);
  assert.match(problemes[0], /faille haute hors liste : GHSA-2222-3333-4444 undici/);
});

test("un avis critique hors liste fait échouer", () => {
  assert.match(juger(rapport(avis(A, "undici", "critical")), [], JOUR).problemes[0], /faille critique hors liste/);
});

test("l'exception porte sur l'avis : un nouvel avis sur le même paquet fait échouer", () => {
  const { problemes, valables } = juger(rapport(avis(A, "undici"), avis(B, "undici")), [exception(A, "undici")], JOUR);
  assert.equal(valables, 1);
  assert.equal(problemes.length, 1);
  assert.match(problemes[0], /hors liste : GHSA-5555-6666-7777 undici/);
});

test("l'exception porte sur le paquet de l'avis : le même avis sur un autre paquet fait échouer", () => {
  const { problemes } = juger(rapport(avis(A, "undici")), [exception(A, "zod")], JOUR);
  assert.ok(problemes.some((p) => /hors liste : GHSA-2222-3333-4444 undici/.test(p)));
  assert.ok(problemes.some((p) => /exception inutile/.test(p)));
});

test("une exception vaut jusqu'à son échéance comprise, et fait échouer le lendemain", () => {
  const r = rapport(avis(A, "undici"));
  assert.deepEqual(juger(r, [exception(A, "undici")], "2027-01-14").problemes, []);
  const { problemes } = juger(r, [exception(A, "undici")], "2027-01-15");
  assert.equal(problemes.length, 1);
  assert.match(problemes[0], /exception échue le 2027-01-14 : GHSA-2222-3333-4444 undici/);
});

test("une exception dont l'avis n'apparaît plus fait échouer", () => {
  const { problemes } = juger(rapport(), [exception(A, "undici")], JOUR);
  assert.equal(problemes.length, 1);
  assert.match(problemes[0], /exception inutile, à retirer : GHSA-2222-3333-4444 undici/);
});

test("une exception dont l'avis n'est plus que modéré fait échouer", () => {
  assert.match(juger(rapport(avis(A, "undici", "moderate")), [exception(A, "undici")], JOUR).problemes[0], /exception inutile/);
});

test("une exception mal écrite ou en double fait échouer", () => {
  const r = rapport(avis(A, "undici"));
  for (const mauvaise of [
    { ...exception(A, "undici"), raison: " " },
    { ...exception(A, "undici"), echeance: "14.01.2027" },
    { ...exception(A, "undici"), echeance: "2026-12-01" },
    { ...exception(A, "undici"), pose: undefined },
    { ...exception(A, "undici"), avis: "undici" },
    { ...exception(A, "undici"), paquet: "" },
    null,
  ]) {
    assert.ok(juger(r, [mauvaise], JOUR).problemes.some((p) => /exception mal écrite/.test(p)), JSON.stringify(mauvaise));
  }
  assert.ok(juger(r, [exception(A, "undici"), exception(A, "undici")], JOUR).problemes.some((p) => /exception en double/.test(p)));
});

test("un avis vu par plusieurs paquets parents n'est compté qu'une fois", () => {
  const r = rapport(avis(A, "undici"));
  r.vulnerabilities.autre = { name: "autre", severity: "high", via: [avis(A, "undici")] };
  assert.equal(avisGraves(r).length, 1);
});

// Le cas du 14.12.2026 : les avis hauts de la console ce jour-là, tels que `npm audit --json` les rend, et la liste posée
// ce jour-là. Figé ici : la liste du dépôt, elle, change (essai suivant).
test("le cas du 14.12.2026 passe : huit avis hauts de la console, huit exceptions", () => {
  const du14 = [
    ["GHSA-mrhx-c7xc-m3w5", "zod"],
    ["GHSA-vrm6-8vpv-qv8q", "undici"],
    ["GHSA-v9p9-hfj2-hcw8", "undici"],
    ["GHSA-2m5v-pch6-74hx", "undici"],
    ["GHSA-qrxm-fqhp-jwvm", "undici"],
    ["GHSA-vxpw-j846-p89q", "undici"],
    ["GHSA-x8mw-p69m-v3mx", "@fastify/busboy"],
    ["GHSA-x8rm-f576-gq67", "graphql-scalars"],
  ];
  const r = rapport(...du14.map(([id, paquet]) => avis(id, paquet)), avis("GHSA-g9mf-h72j-4rw9", "undici", "moderate"));
  const { problemes, graves, valables } = juger(r, du14.map(([id, paquet]) => exception(id, paquet)), JOUR);
  assert.deepEqual(problemes, []);
  assert.equal(graves.length, 8);
  assert.equal(valables, 8);
});

// La liste du dépôt, contre un rapport qui porte exactement ses avis, le jour de leur pose : bien écrite, sans double.
test("la liste du dépôt est bien écrite, et un paquet sans entrée n'a aucune exception", () => {
  const tout = JSON.parse(readFileSync(FICHIER_EXCEPTIONS, "utf8"));
  for (const [paquet, liste] of Object.entries(tout)) {
    assert.ok(Array.isArray(liste) && liste.length, `${paquet} : une liste vide se retire`);
    for (const e of liste) {
      assert.deepEqual(juger(rapport(avis(e.avis, e.paquet)), [e], e.pose).problemes, [], JSON.stringify(e));
    }
    assert.ok(!juger(rapport(...liste.map((e) => avis(e.avis, e.paquet))), liste, liste[0].pose).problemes.some((p) => /en double/.test(p)), paquet);
  }
  assert.deepEqual(exceptionsDe("un-paquet-sans-entree"), []);
});
