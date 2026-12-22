// Les lectures des épisodes et des validations d'une tâche passent par un index (schema.ts, INDEX) : sans lui, chaque fin
// de tâche relit tout le journal du titulaire, qui ne fait que grandir.

import { describe, expect, it } from "vitest";
import type { Magasin } from "../src/titulaire/magasin";
import * as mesures from "../src/titulaire/mesures";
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

// Les purges de la nuit (choix de Julien du 22.12.2026) passent chez tous, chaque nuit : elles ne lisent que ce qu'elles vident.
// Les requêtes sont celles qu'elles jouent, relevées pendant une nuit.
describe("les index des purges de nuit", () => {
  const nuit = async (titulaire: string) =>
    dans(titulaire, async (m) => {
      const vues = new Map<string, unknown[]>();
      const sql = m.sql.bind(m);
      (m as unknown as { sql: unknown }).sql = (q: string, ...p: never[]) => {
        if (/^\s*(UPDATE|DELETE|SELECT|WITH)/.test(q)) vues.set(q, p);
        return sql(q, ...p);
      };
      try {
        await mesures.nuit(m as unknown as Magasin);
      } finally {
        delete (m as unknown as { sql?: unknown }).sql;
      }
      return [...vues].map(([q, p]) => ({ q: q.replace(/\s+/g, " ").trim(), plan: sql(`EXPLAIN QUERY PLAN ${q}`, ...(p as never[])).map((l) => String(l.detail)).join(" | ") }));
    });

  it("les fils, le texte des demandes et les en-têtes par leur index partiel ; jamais une grande table entière", async () => {
    const { titulaire } = await inscrire("index-purges@exemple.fr");
    const vues = await nuit(titulaire);
    const avec = (index: string) => vues.filter((v) => v.plan.includes(index)).map((v) => v.q);
    expect(avec("taches_fil").some((q) => q.includes("fil_c"))).toBe(true);
    expect(avec("taches_demande").some((q) => q.includes("cause_c"))).toBe(true);
    expect(avec("mails_entetes").some((q) => q.includes("de_c"))).toBe(true);
    // La borne d'une purge (purges.ts, borne) lit par identifiant et s'arrête à la première ligne encore dans la durée.
    const entieres = vues.filter((v) => /SCAN (taches|echanges|episodes|mails|evenements|etapes)\b(?! USING)/.test(v.plan) && !/ORDER BY id LIMIT 1$/.test(v.q));
    expect(entieres).toEqual([]);
  });
});
