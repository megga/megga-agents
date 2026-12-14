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

/** Le meilleur de cinq passages (le moins troublé par la machine), en millisecondes. */
function temps(t) {
  let mieux = Infinity;
  for (let i = 0; i < 5; i++) {
    const debut = performance.now();
    sansFournisseur(t);
    nommeFournisseur(t);
    mieux = Math.min(mieux, performance.now() - debut);
  }
  return mieux;
}

// Un seuil fixe dépend de la machine (la CI est plusieurs fois plus lente qu'un poste) : on mesure la forme du coût. Un
// texte quatre fois plus long coûte environ quatre fois plus en temps linéaire, seize fois en temps quadratique ; et 1 Mo
// reste sous une seconde, même sur une machine lente. Le seuil de 12 laisse passer le bruit d'une mesure de quelques
// millisecondes (un rapport de 9 vu en CI le 07.12.2026) et arrête toujours le temps quadratique.
test("1 Mo masqué en temps linéaire, quel qu'il soit", () => {
  for (const [nom, t] of Object.entries(pieges)) {
    sansFournisseur(t.slice(0, 1000)); // l'expression compilée une fois
    const quart = temps(t.slice(0, t.length / 4));
    const entier = temps(t);
    assert.ok(entier < 1000, `${nom} : ${entier.toFixed(1)} ms`);
    assert.ok(entier < 12 * Math.max(quart, 1), `${nom} : ${quart.toFixed(1)} ms pour un quart, ${entier.toFixed(1)} ms pour le tout`);
  }
});

test("borné, il ne coûte que ce qu'il garde", () => {
  const t = "a".repeat(40_000);
  const debut = performance.now();
  for (let i = 0; i < 1000; i++) sansFournisseur(t, 100);
  assert.ok(performance.now() - debut < 250);
});

test("des invisibles devant le nom ne le coupent pas à la marge", () => {
  assert.equal(sansFournisseur(`${"\u200b".repeat(64)}composio`, 7), "app");
});
