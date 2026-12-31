// Les workflows partagés rangés par famille d'applications (plan 29, S4) : un fichier par famille dans
// _workflows/_partages/<famille>.json, celui de la famille du premier geste de chaque workflow, clone.json pour ceux qui ne
// passent que par le courrier et l'agenda du clone. Chaque fichier dit son format (commun/workflows.ts, FORMAT) et chaque
// workflow n'est vérifié et gardé qu'une fois, sous son seul nom.

import { describe, expect, it } from "vitest";
import { charger, FAMILLE_DU_CLONE, FORMAT, offerts, PARTAGES_PAR_FAMILLE, toutesLesEtapes, WorkflowInvalide, WORKFLOWS } from "../commun/workflows";
import { deFamille, ENTREES, entreeDe } from "./catalogue-workflows";
import { verifierOrdre } from "./invariants";

type Json = Record<string, any>;
const entree = (nom: string): Json => structuredClone(entreeDe(nom));
/** Des fichiers au format d'aujourd'hui, chacun avec ses entrées. */
const lire = (parFamille: Record<string, Json[]>) => () => charger(Object.fromEntries(Object.entries(parFamille).map(([f, workflows]) => [f, { format: FORMAT, workflows }])));

describe("un fichier par famille", () => {
  it("chaque fichier du dossier est importé par le code, et aucun autre fichier de workflows n'existe", () => {
    // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
    const dossier = import.meta.glob("../../atelier/gabarits/catalogue/_workflows/**/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
    expect(Object.keys(dossier).filter((c) => !/\/_workflows\/_partages\/[a-z_]+\.json$/.test(c))).toEqual([]);
    const parFamille = Object.fromEntries(Object.entries(dossier).map(([c, v]) => [c.split("/").at(-1)!.replace(/\.json$/, ""), v]));
    expect(Object.keys(parFamille).sort()).toEqual(Object.keys(PARTAGES_PAR_FAMILLE).sort());
    for (const [f, contenu] of Object.entries(parFamille)) expect(PARTAGES_PAR_FAMILLE[f], f).toEqual(contenu);
    // S3 : chaque fichier a au moins une entrée ; les workflows suivent l'ordre de la table, chacun une fois, à son nom.
    for (const f of Object.keys(PARTAGES_PAR_FAMILLE)) expect(deFamille(f).length, f).toBeGreaterThan(0);
    expect([...WORKFLOWS.keys()]).toEqual(ENTREES.map((x) => x.nom));
    for (const [nom, g] of WORKFLOWS) expect(g.id).toBe(nom);
  });

  it("chaque entrée est dans la famille de son premier geste, celles sans geste dans clone.json", () => {
    for (const f of Object.keys(PARTAGES_PAR_FAMILLE))
      for (const x of deFamille(f)) {
        const geste = toutesLesEtapes(WORKFLOWS.get(x.nom)!).find((e) => e.type === "tool" && e.toolId.startsWith("geste_")) as { toolId: string } | undefined;
        expect(geste ? geste.toolId.slice("geste_".length).split("__")[0] : FAMILLE_DU_CLONE, x.nom).toBe(f);
      }
    // La relance d'une facture, l'ancien fichier du comptable, en tête de clone.json ; puis les quatre du découpage (S4).
    expect(() => verifierOrdre(deFamille("clone").map((x) => x.nom), ["relance-facture", "fixer-rendez-vous", "preparer-rendez-vous", "compte-rendu", "accueil-salarie"], { suivis: true })).not.toThrow();
    expect(deFamille("clone")[0].nom).toBe("relance-facture");
  });

  it("un geste dans clone.json, un workflow dans une autre famille, une famille inconnue, un fichier vide, un nom repris sont refusés", () => {
    expect(lire({ clone: [entree("fixer-rendez-vous")], crm: [entree("repondre-prospect")] })().size).toBe(2);
    expect(lire({ clone: [entree("repondre-ticket")] })).toThrow(/repondre-ticket : rangé dans clone, sa famille est support_client/);
    expect(lire({ crm: [entree("repondre-ticket")] })).toThrow(/rangé dans crm, sa famille est support_client/);
    expect(lire({ support_client: [entree("fixer-rendez-vous")] })).toThrow(/rangé dans support_client, sa famille est clone/);
    expect(lire({ inconnue: [entree("fixer-rendez-vous")] })).toThrow(/inconnue : famille inconnue/);
    expect(lire({ crm: [] })).toThrow(/crm : une liste de workflows attendue/);
    expect(lire({ clone: [entree("fixer-rendez-vous")], support_client: [{ ...entree("repondre-ticket"), nom: "fixer-rendez-vous" }] })).toThrow(/fixer-rendez-vous : nom repris/);
    // Le premier geste se lit dans l'ordre de toutesLesEtapes : le corps d'une boucle avant l'étape qui la suit.
    const croise = entree("taches-compte-rendu");
    croise.workflow.graph.push(
      { type: "mapping", id: "page-prepare", mapConfig: JSON.stringify({ titre: { template: "Compte rendu" }, corps: { template: "Les tâches sont créées." } }) },
      { type: "tool", id: "page", toolId: "geste_documents_notes__creer_page" },
    );
    expect(lire({ documents_notes: [croise] })).toThrow(/taches-compte-rendu : rangé dans documents_notes, sa famille est gestion_projet/);
    expect(lire({ gestion_projet: [croise] })().size).toBe(1);
  });

  it("un format absent, ancien ou à venir est refusé, avec le format attendu ; une clé de plus aussi", () => {
    const workflows = [entree("fixer-rendez-vous")];
    // L'ancien format : une simple liste d'entrées.
    for (const contenu of [workflows, { workflows }, { format: 1, workflows }, { format: 3, workflows }, { format: "2", workflows }, null])
      expect(() => charger({ clone: contenu }), JSON.stringify(contenu)?.slice(0, 40)).toThrow(/clone : format 2 attendu/);
    expect(() => charger({ clone: { format: FORMAT, workflows, autre: 1 } })).toThrow(/clone : une liste de workflows attendue/);
    expect(() => charger({ clone: { format: FORMAT, workflows: { ...workflows } } })).toThrow(/clone : une liste de workflows attendue/);
    expect(() => charger({ clone: { format: FORMAT, workflows } })).not.toThrow();
  });

  it("un nom hors forme, ou une entrée qui garde l'ancienne liste de spécialistes, est refusé", () => {
    for (const nom of ["Fixer", "fixer rendez-vous", "sales-coach.fixer-rendez-vous", "", 3]) expect(lire({ clone: [{ ...entree("fixer-rendez-vous"), nom }] }), String(nom)).toThrow(/identifiant invalide/);
    expect(lire({ clone: [{ ...entree("fixer-rendez-vous"), specialistes: ["sales-outreach"] }] })).toThrow(/clone : entrée invalide/);
    const casse = entree("fixer-rendez-vous");
    casse.workflow.graph.unshift({ type: "tool", id: "tete", toolId: "clone_envoyer_mail" });
    expect(lire({ clone: [casse] })).toThrow(WorkflowInvalide);
  });

  it("`retire` : seulement `true` ; le workflow reste dans la table, sans être offert", () => {
    expect(lire({ clone: [{ ...entree("fixer-rendez-vous"), retire: true }] })().get("fixer-rendez-vous")!.metadata.retire).toBe(true);
    for (const retire of [false, "oui", 1, null]) expect(lire({ clone: [{ ...entree("fixer-rendez-vous"), retire }] }), String(retire)).toThrow(/métadonnées invalides/);
    // Aucun workflow livré n'est retiré aujourd'hui, ou il n'est offert à personne.
    expect(offerts().some((g) => g.metadata.retire)).toBe(false);
  });
});
