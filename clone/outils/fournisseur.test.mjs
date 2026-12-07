// Le temps du masque du sous-lot 26.1 (commun/fournisseur.ts), mesuré sous Node : dans workerd, l'horloge ne bouge pas
// pendant un calcul. Une expression en temps linéaire : un texte de 1 Mo, sans séparateur ou fait de débuts du nom répétés,
// passe en moins de 50 ms. Lancés par `npm test` (node --test outils/*.test.mjs).

import assert from "node:assert/strict";
import { test } from "node:test";
import { nommeFournisseur, sansFournisseur } from "../commun/fournisseur.ts";

const MO = 1 << 20;
const pieges = {
  "sans séparateur": "a".repeat(MO),
  "un début du nom, répété": "compo".repeat(MO / 5),
  "ses lettres espacées, répétées": "c o m p o s i ".repeat(MO / 14),
  "l'autre nom presque entier, répété": "activepiece".repeat(MO / 11),
  "des invisibles partout": "c­o".repeat(MO / 3),
};

test("1 Mo masqué en moins de 50 ms, quel qu'il soit", () => {
  for (const [nom, t] of Object.entries(pieges)) {
    sansFournisseur(t.slice(0, 1000)); // l'expression compilée une fois
    const debut = performance.now();
    sansFournisseur(t);
    nommeFournisseur(t);
    const ms = performance.now() - debut;
    assert.ok(ms < 50, `${nom} : ${ms.toFixed(1)} ms`);
  }
});

test("borné, il ne coûte que ce qu'il garde", () => {
  const t = "a".repeat(40_000);
  const debut = performance.now();
  for (let i = 0; i < 1000; i++) sansFournisseur(t, 100);
  assert.ok(performance.now() - debut < 50);
});

test("des invisibles devant le nom ne le coupent pas à la marge", () => {
  assert.equal(sansFournisseur(`${"\u200b".repeat(64)}composio`, 7), "app");
});
