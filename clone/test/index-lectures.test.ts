// Les lectures des épisodes et des validations d'une tâche passent par un index (schema.ts, INDEX) : sans lui, chaque fin
// de tâche relit tout le journal du titulaire, qui ne fait que grandir.

import { describe, expect, it } from "vitest";
import { dans, inscrire } from "./c3-outils";

const plan = async (titulaire: string, requete: string, ...params: unknown[]) =>
  dans(titulaire, async (m) =>
    m
      .sql(`EXPLAIN QUERY PLAN ${requete}`, ...params)
      .map((l) => String(l.detail))
      .join(" | "),
  );

describe("les index des tâches", () => {
  it("les épisodes d'une tâche", async () => {
    const { titulaire } = await inscrire("index-episodes@exemple.fr");
    expect(
      await plan(
        titulaire,
        "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND resultat IN ('incertain', 'echec')",
        "t",
      ),
    ).toContain("USING INDEX episodes_tache");
  });

  it("les validations d'une tâche, puis celles en attente", async () => {
    const { titulaire } = await inscrire("index-a-valider@exemple.fr");
    expect(
      await plan(
        titulaire,
        "SELECT id, outil FROM a_valider WHERE tache = ? ORDER BY id",
        "t",
      ),
    ).toContain("a_valider_tache");
    expect(
      await plan(
        titulaire,
        "SELECT COUNT(*) AS n FROM a_valider WHERE tache = ? AND etat = 'en_attente'",
        "t",
      ),
    ).toContain("a_valider_tache");
    expect(
      await plan(
        titulaire,
        "SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente' AND expire_le > ?",
        0,
      ),
    ).toContain("a_valider_attente");
  });
});
