// La mesure elle-même (outils/lineaire.mjs) : elle laisse passer un coût linéaire, et arrête un coût quadratique ou trop haut.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTS, verifierLineaire } from "./lineaire.mjs";

let puits = 0;
const lineaire = (n) => {
  for (let i = 0; i < n * 2000; i++) puits = (puits + i) | 0;
};
const quadratique = (n) => {
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) puits = (puits + i * j) | 0;
};
const N = 8000;
const cas = (f, limite) => ({ morceau: () => f(N / PARTS), entier: () => f(N), limite });

test("un coût linéaire passe", () => {
  verifierLineaire("linéaire", cas(lineaire, 5000));
});

test("un coût quadratique est arrêté, même sous la limite", () => {
  assert.throws(() => verifierLineaire("quadratique", cas(quadratique, 5000)), /^AssertionError.*quadratique : .* le coût n'est pas linéaire$/);
});

test("un coût linéaire mais trop haut est arrêté", () => {
  assert.throws(() => verifierLineaire("trop haut", { morceau: () => {}, entier: () => lineaire(5 * N), limite: 1 }), /d'un seul tenant.* pour une limite de 1 ms$/);
});

test("des morceaux déjà démesurés : arrêté sans jouer le tout", () => {
  let joue = false;
  assert.throws(() => verifierLineaire("démesuré", { morceau: () => lineaire(N), entier: () => (joue = true), limite: 0.01 }), /avant la fin des 8 morceaux/);
  assert.equal(joue, false);
});
