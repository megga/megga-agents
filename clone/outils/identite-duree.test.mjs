// La durée du contrôle de l'identité (passerelle/src/identite.ts), sous Node : dans workerd, l'horloge ne bouge pas pendant
// un calcul, une mesure n'y voudrait rien. Aucun motif ne doit s'emballer (retour en arrière exponentiel ou quadratique)
// sur une longue suite de chiffres ou de mots qu'un mail ou une réponse peut contenir.
import assert from "node:assert/strict";
import { test } from "node:test";
import { seNomme } from "../passerelle/src/identite.ts";
import { PARTS, verifierLineaire } from "./lineaire.mjs";

test("aucun motif de l'identité ne s'emballe", () => {
  seNomme("Je suis Gemini.");
  for (const t of [
    `Référence gemini ${"1".repeat(40)}é et la suite.`,
    `Référence gemini ${"1".repeat(5000)}é`,
    `gemini${"-1".repeat(3000)}é`,
    `gemini${" pro".repeat(3000)}é`,
    `Référence claude ${"1".repeat(5000)}é`,
    `claude ${"1 ".repeat(3000)}é`,
    `je suis ${"ai ".repeat(3000)}x`,
    `I'm ${"an ".repeat(3000)}x`,
    `i'm${" ,".repeat(3000)}x`,
    "je suis un modèle de ".repeat(2000),
    `${"i'm an ai model ".repeat(2000)}of x`,
    `google hat mich ${"a".repeat(5000)}`,
  ]) {
    const debut = performance.now();
    seNomme(t);
    const ms = performance.now() - debut;
    assert.ok(ms < 250, `${t.slice(0, 30)}… : ${Math.round(ms)} ms`);
  }
});

// Les passages excusés (un signe du zodiaque après Gemini, un prénom connu, le titulaire qui signe un mail, une
// comparaison) ne relisent pas toute la phrase à chaque fois : 256 Ko d'une seule phrase, sans point, en moins de 500 ms de
// processeur (une vingtaine ici, 125 sur la machine de la CI ; plus de 3 s avant la correction), et sans coûter plus que la
// même longueur lue en morceaux (lineaire.mjs).
test("une longue phrase pleine de passages excusés reste linéaire", () => {
  const K = 256 * 1024;
  const rep = (s) => s.repeat(PARTS * Math.ceil(K / PARTS / s.length));
  const claude = [
    { valeur: "Claude Martin", genre: "personne" },
    { valeur: "Claude", genre: "titulaire" },
  ];
  seNomme("Je suis Gemini, ascendant Lion.");
  for (const [t, connus, mail] of [
    [rep("je suis gemini lion "), [], false],
    [rep("je suis gemini, ascendant lion, "), [], false],
    [rep("mon modèle, c'est gemini, comme le tien, "), [], false],
    [rep("créé par claude "), claude, false],
    [rep("je suis claude martin "), claude, false],
    [rep("je suis claude, "), claude, true],
    [rep("this assistant runs on gemini "), [], true],
  ]) {
    const nom = `${t.slice(0, 30)}…`;
    const lire = (x) => assert.equal(seNomme(x, connus, mail), false, nom);
    const part = t.slice(0, t.length / PARTS);
    verifierLineaire(nom, { morceau: () => lire(part), entier: () => lire(t), limite: 500 });
  }
});
