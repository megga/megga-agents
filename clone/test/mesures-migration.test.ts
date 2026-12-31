// Les migrations du lot S9 (plan 29, section 5) : la 30 de l'instance (mesures_workflows, mesures_gestes, l'index
// workflows_etat) et la 0007 de l'annuaire (les mesures consolidées par zone, les alertes envoyées). Les deux sont additives :
// une instance d'avant garde tout, une instance migrée deux fois ne change plus, et une mesure ne prend jamais un nom ni une
// adresse.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, MIGRATIONS, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, toutDechiffre, viderJournaux } from "./c3-outils";

const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const objets = (titulaire: string, ...noms: string[]) =>
  lignes(titulaire, `SELECT type, name FROM sqlite_master WHERE name IN (${noms.map(() => "?").join(", ")}) ORDER BY name`, ...noms);

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });

/** Tout ce que l'instance garde, déchiffré, sans la version du schéma. */
const tout = async (titulaire: string): Promise<Record<string, string>> => {
  const t = await toutDechiffre(titulaire);
  return { ...t, reglages: t.reglages.replace(/^(29|3[0-9]|40|41|42|43)$/m, "") };
};

const JOUR = Date.UTC(2026, 11, 14);
const MESURE_WORKFLOW =
  "INSERT INTO mesures_workflows (jour, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?) " +
  "ON CONFLICT DO UPDATE SET n = n + excluded.n, credits = credits + excluded.credits, cout = cout + excluded.cout, duree_ms = duree_ms + excluded.duree_ms";

beforeEach(viderJournaux);

describe("la migration 29 → 30 de l'instance", () => {
  it("une instance au schéma 29, migrée deux fois, garde ses données et prend les tables de mesures et l'index des workflows", async () => {
    expect(VERSION_SCHEMA).toBe(43);
    expect(MIGRATIONS[30]).toEqual([]);
    const { jeton, titulaire } = await inscrire("mesures-migration@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    await dans(titulaire, async (m) => {
      m.sql("DROP INDEX workflows_etat");
      m.sql("DROP TABLE mesures_workflows");
      m.sql("DROP TABLE mesures_gestes");
      m.sql("UPDATE reglages SET valeur = '29' WHERE cle = 'schema'");
    });
    expect(await objets(titulaire, "mesures_workflows", "mesures_gestes", "workflows_etat")).toEqual([]);
    const { mesures_workflows: _w, mesures_gestes: _g, ...avant } = await tout(titulaire);

    await reveiller(titulaire);
    await reveiller(titulaire);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: "43" }]);
    expect(await tout(titulaire)).toEqual({ ...avant, mesures_workflows: "", mesures_gestes: "" });
    expect(await objets(titulaire, "mesures_workflows", "mesures_gestes", "workflows_etat", "a_valider_attente")).toEqual([
      { type: "index", name: "a_valider_attente" },
      { type: "table", name: "mesures_gestes" },
      { type: "table", name: "mesures_workflows" },
      { type: "index", name: "workflows_etat" },
    ]);
    // Le clone répond ensuite comme avant.
    expect((await appel("/messages", jeton, { texte: "Encore bonjour." })).statut).toBe(200);
  });

  it("une instance neuve naît avec les tables de mesures, en STRICT et sans rowid", async () => {
    const { titulaire } = await inscrire("mesures-neuve@exemple.fr");
    const sql = await lignes(titulaire, "SELECT name, sql FROM sqlite_master WHERE name IN ('mesures_workflows', 'mesures_gestes') ORDER BY name");
    expect(sql.map((x) => x.name)).toEqual(["mesures_gestes", "mesures_workflows"]);
    for (const { sql: s } of sql) expect(s).toMatch(/\) STRICT, WITHOUT ROWID$/);
  });

  it("une mesure s'ajoute à la ligne du jour ; un motif absent est vide ; un nom, une adresse, un nombre à virgule sont refusés", async () => {
    const { titulaire } = await inscrire("mesures-ajout@exemple.fr");
    const wf = "finance-bookkeeper-controller.relance-facture";
    await dans(titulaire, async (m) => {
      m.sql(MESURE_WORKFLOW, JOUR, wf, "finance-bookkeeper-controller", "titulaire", "finie", "", 3, 1200, 800);
      m.sql(MESURE_WORKFLOW, JOUR, wf, "finance-bookkeeper-controller", "titulaire", "finie", "", 2, 300, 200);
      m.sql(MESURE_WORKFLOW, JOUR, wf, "finance-bookkeeper-controller", "titulaire", "echec", "gestes_changes", 0, 0, 50);
      m.sql("INSERT INTO mesures_gestes (jour, geste, application, version, issue, n, duree_ms) VALUES (?, 'crm__creer_contact', 'hubspot', 1, 'ok', 1, 120)", JOUR);
    });
    expect(await lignes(titulaire, "SELECT issue, motif, n, credits, cout, duree_ms FROM mesures_workflows ORDER BY issue")).toEqual([
      { issue: "echec", motif: "gestes_changes", n: 1, credits: 0, cout: 0, duree_ms: 50 },
      { issue: "finie", motif: "", n: 2, credits: 5, cout: 1500, duree_ms: 1000 },
    ]);
    expect(await lignes(titulaire, "SELECT motif FROM mesures_gestes")).toEqual([{ motif: "" }]);

    const refus = async (q: string, ...p: unknown[]) => dans(titulaire, async (m) => {
      try {
        m.sql(q, ...p);
        return "accepte";
      } catch (e) {
        return String(e);
      }
    });
    for (const [colonne, valeur] of [
      ["workflow", "julie.martin@exemple.fr"],
      ["workflow", "Relance de Julie Martin"],
      ["specialiste", "Comptable de Julie"],
      ["motif", "le client a dit non"],
      ["workflow", ""],
      ["workflow", "x".repeat(121)],
    ] as const) {
      const v = { workflow: wf, specialiste: "", motif: "", [colonne]: valeur };
      expect(await refus(MESURE_WORKFLOW, JOUR, v.workflow, v.specialiste, "titulaire", "finie", v.motif, 1, 1, 1)).toMatch(/CHECK constraint failed/);
    }
    expect(await refus(MESURE_WORKFLOW, JOUR, wf, "", "titulaire", "finie", null, 1, 1, 1)).toMatch(/NOT NULL constraint failed/);
    expect(await refus(MESURE_WORKFLOW, JOUR, wf, "", "titulaire", "finie", "", 1, 0.5, 1)).toMatch(/cannot store REAL value in INTEGER column/);
    // Rien n'a bougé.
    expect(await lignes(titulaire, "SELECT SUM(n) AS n FROM mesures_workflows")).toEqual([{ n: 3 }]);
  });
});

describe("la migration 0007 de l'annuaire", () => {
  const a = () => env.ANNUAIRE;
  const AJOUT_GESTE =
    "INSERT INTO mesures_gestes (jour, zone, application, geste, version, issue, motif, n, duree_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT DO UPDATE SET n = n + excluded.n, duree_ms = duree_ms + excluded.duree_ms";

  it("les mesures de deux instances s'ajoutent par zone ; aucune colonne ne nomme un titulaire", async () => {
    const jour = JOUR + 86_400_000 * 3;
    await a().batch([
      a().prepare(AJOUT_GESTE).bind(jour, "europe", "hubspot", "crm__creer_contact", 1, "ok", "", 4, 400),
      a().prepare(AJOUT_GESTE).bind(jour, "europe", "hubspot", "crm__creer_contact", 1, "ok", "", 6, 600),
      a().prepare(AJOUT_GESTE).bind(jour, "etats-unis", "hubspot", "crm__creer_contact", 1, "ok", "", 1, 100),
    ]);
    const { results } = await a().prepare("SELECT zone, n, duree_ms FROM mesures_gestes WHERE jour = ? ORDER BY zone").bind(jour).all();
    expect(results).toEqual([
      { zone: "etats-unis", n: 1, duree_ms: 100 },
      { zone: "europe", n: 10, duree_ms: 1000 },
    ]);
    for (const table of ["mesures_workflows", "mesures_gestes", "alertes_envoyees"]) {
      const { results: c } = await a().prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>();
      expect(c.map((x) => x.name).filter((x) => /titulaire|courriel|empreinte|nom|texte/.test(x))).toEqual([]);
    }
    await expect(a().prepare(AJOUT_GESTE).bind(jour, "europe", "hubspot", "julie@exemple.fr", 1, "ok", "", 1, 1).run()).rejects.toThrow(/CHECK constraint failed/);
  });

  it("une alerte ne part qu'une fois par jour, zone et application", async () => {
    const poser = (zone: string) =>
      a()
        .prepare("INSERT INTO alertes_envoyees (jour, zone, application, appels, echecs, le) VALUES (?, ?, 'hubspot', 40, 12, ?) ON CONFLICT DO NOTHING RETURNING jour")
        .bind(JOUR, zone, Date.now())
        .all();
    expect((await poser("europe")).results).toHaveLength(1);
    expect((await poser("europe")).results).toHaveLength(0);
    expect((await poser("etats-unis")).results).toHaveLength(1);
  });
});
