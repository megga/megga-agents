// Le temps du masque du sous-lot 26.1 (commun/fournisseur.ts), mesuré sous Node : dans workerd, l'horloge ne bouge pas
// pendant un calcul. Une expression en temps linéaire : un texte de 1 Mo, sans séparateur ou fait de débuts du nom répétés,
// passe en moins de 50 ms. Lancés par `npm test` (node --test outils/*.test.mjs).

import assert from "node:assert/strict";
import { test } from "node:test";
import { nommeFournisseur, sansFournisseur } from "../commun/fournisseur.ts";
import { PARTS, verifierLineaire } from "./lineaire.mjs";

const MO = 1 << 20;
const pieges = {
  "sans séparateur": "a".repeat(MO),
  "un début du nom, répété": "compo".repeat(MO / 5),
  "ses lettres espacées, répétées": "c o m p o s i ".repeat(MO / 14),
  "l'autre nom presque entier, répété": "activepiece".repeat(MO / 11),
  "des invisibles partout": "c­o".repeat(MO / 3),
};

// Un seuil fixe dépend de la machine (la CI est plusieurs fois plus lente qu'un poste) : on mesure la forme du coût, en temps
// de processeur (lineaire.mjs). Et 1 Mo reste sous une seconde, même sur une machine lente.
test("1 Mo masqué en temps linéaire, quel qu'il soit", () => {
  const masquer = (t) => {
    sansFournisseur(t);
    nommeFournisseur(t);
  };
  for (const [nom, t] of Object.entries(pieges)) {
    const part = t.slice(0, t.length / PARTS);
    verifierLineaire(nom, { morceau: () => masquer(part), entier: () => masquer(t), limite: 1000 });
  }
});

// Le texte court dépasse déjà la borne : 40 000 caractères ne doivent pas coûter plus que ses 1 000.
test("borné, il ne coûte que ce qu'il garde", () => {
  const borner = (t) => {
    for (let i = 0; i < 1000; i++) sansFournisseur(t, 100);
  };
  const court = "a".repeat(1000);
  const long = "a".repeat(40_000);
  verifierLineaire("borné", {
    morceau: () => borner(court),
    entier: () => {
      for (let k = 0; k < PARTS; k++) borner(long);
    },
    limite: 250,
  });
});

test("des invisibles devant le nom ne le coupent pas à la marge", () => {
  assert.equal(sansFournisseur(`${"\u200b".repeat(64)}composio`, 7), "app");
});
