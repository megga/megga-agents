// Le prénom seul du titulaire, vu avant son nom entier dans la tâche (une description d'outil, une liste, un premier
// message) : [TITULAIRE] vaut toujours le nom entier, jamais le prénom (suite des relectures de la #629).

import { describe, expect, it } from "vitest";
import type { Connu } from "../commun/modele";
import { nouvelleTable, pseudonymiser, reidentifier } from "../passerelle/src/pseudonymes";

const connus: Connu[] = [{ valeur: "Camille Rousseau", genre: "titulaire" }];

describe("le prénom seul du titulaire", () => {
  it("vu en premier, il ne fixe pas [TITULAIRE] : la signature suivante revient entière", () => {
    const table = nouvelleTable();
    expect(pseudonymiser("Lists the files shared with Camille.", table, connus).texte).toBe("Lists the files shared with [TITULAIRE].");
    expect(table.jetons["[TITULAIRE]"]).toBe("Camille Rousseau");
    const t = pseudonymiser("Rédige un mail signé Camille Rousseau.", table, connus).texte;
    expect(t).toBe("Rédige un mail signé [TITULAIRE].");
    expect(reidentifier(t, table)).toBe("Rédige un mail signé Camille Rousseau.");
  });

  it("vu après le nom entier, il garde le même jeton", () => {
    const table = nouvelleTable();
    pseudonymiser("Écris pour Camille Rousseau.", table, connus);
    expect(pseudonymiser("Bonjour Camille.", table, connus).texte).toBe("Bonjour [TITULAIRE].");
    expect(table.jetons["[TITULAIRE]"]).toBe("Camille Rousseau");
  });
});
