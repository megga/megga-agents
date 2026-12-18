// Le prénom seul du titulaire, vu avant son nom entier dans la tâche (une description d'outil, un premier message) :
// [TITULAIRE] vaut toujours le nom entier, et le prénom seul a son propre jeton, qui rend le prénom (suite des relectures
// de la #629 et de la #633).

import { describe, expect, it } from "vitest";
import type { Connu } from "../commun/modele";
import { jetonsDeValeurs, neutraliserJetons, nouvelleTable, pseudonymiser, reidentifier } from "../passerelle/src/pseudonymes";

const connus: Connu[] = [{ valeur: "Camille Rousseau", genre: "titulaire" }];

describe("le prénom seul du titulaire", () => {
  it("vu en premier, il ne fixe pas [TITULAIRE] : la signature suivante revient entière, le prénom revient prénom", () => {
    const table = nouvelleTable();
    const d = pseudonymiser("Lists the files shared with Camille.", table, connus, false, undefined, false).texte;
    expect(d).toBe("Lists the files shared with [PRENOM_TITULAIRE].");
    expect(table.jetons["[TITULAIRE]"]).toBeUndefined();
    const t = pseudonymiser("Rédige un mail signé Camille Rousseau.", table, connus).texte;
    expect(t).toBe("Rédige un mail signé [TITULAIRE].");
    expect(reidentifier(`${t} Merci [PRENOM_TITULAIRE] !`, table)).toBe("Rédige un mail signé Camille Rousseau. Merci Camille !");
  });

  it("vu après le nom entier, il garde son jeton, et [TITULAIRE] le nom entier", () => {
    const table = nouvelleTable();
    pseudonymiser("Écris pour Camille Rousseau.", table, connus);
    expect(pseudonymiser("Bonjour Camille.", table, connus).texte).toBe("Bonjour [PRENOM_TITULAIRE].");
    expect(table.jetons["[TITULAIRE]"]).toBe("Camille Rousseau");
    expect(reidentifier("Bonjour [PRENOM_TITULAIRE].", table)).toBe("Bonjour Camille.");
  });

  it("un homonyme ne reçoit jamais le nom de famille du titulaire au retour", () => {
    const table = nouvelleTable();
    pseudonymiser("Écris pour Camille Rousseau.", table, connus);
    const t = pseudonymiser("Note sur Camille Martin.", table, connus).texte;
    expect(reidentifier(t, table)).toBe("Note sur Camille Martin.");
  });

  it("une liste fermée qui porte le prénom seul reprend son jeton, et revient exacte", () => {
    const table = nouvelleTable();
    pseudonymiser("Assigne la tâche à Camille.", table, connus);
    expect(jetonsDeValeurs(table, ["Camille"], 200).jetons.get("Camille")).toBe("[PRENOM_TITULAIRE]");
  });

  it("écrit par un tiers, il est neutralisé comme tout jeton", () => {
    expect(neutraliserJetons("Owner: [PRENOM_TITULAIRE]")).toBe("Owner: (PRENOM_TITULAIRE)");
  });
});
