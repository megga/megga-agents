// La durée du contrôle de l'identité (passerelle/src/identite.ts), sous Node : dans workerd, l'horloge ne bouge pas pendant
// un calcul, une mesure n'y voudrait rien. Aucun motif ne doit s'emballer (retour en arrière exponentiel ou quadratique)
// sur une longue suite de chiffres ou de mots qu'un mail ou une réponse peut contenir.
import assert from "node:assert/strict";
import { test } from "node:test";
import { seNomme } from "../passerelle/src/identite.ts";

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
    assert.ok(ms < 50, `${t.slice(0, 30)}… : ${Math.round(ms)} ms`);
  }
});
