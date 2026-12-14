// Les workflows partagés rangés par famille d'applications (plan 29, S4) : un fichier par famille dans
// _workflows/_partages/<famille>.json, celui de la famille du premier geste de chaque workflow, clone.json pour ceux qui ne
// passent que par le courrier et l'agenda du clone. Chaque partagé est vérifié une fois, sur la copie de son premier
// spécialiste ; les autres copies sont faites à la demande (commun/workflows.ts, Catalogue).

import { describe, expect, it } from "vitest";
import { charger, copieDuClone, deplier, FAMILLE_DU_CLONE, FICHIERS, lirePartages, PARTAGES, PARTAGES_PAR_FAMILLE, toutesLesEtapes, verifier, WORKFLOWS, workflowDe } from "../commun/workflows";
import type { Magasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { copiesAttendues, verifierCopies, verifierOrdre } from "./invariants";

type Json = Record<string, any>;
const entrees = PARTAGES as Json[];
const entree = (nom: string) => structuredClone(entrees.find((x) => x.nom === nom)!);
const idsDesFichiers = Object.values(FICHIERS).flatMap((c) => (c as Json[]).map((g) => g.id as string));

// En premier : rien d'autre dans ce fichier n'a encore demandé de copie.
describe("les copies d'un workflow partagé, faites à la demande", () => {
  it("le chargement ne fait que celle du premier spécialiste ; le lanceur ne fait que celles qu'il offre", () => {
    // Toutes les copies sauf celle du premier spécialiste de chaque entrée (S3 : comptées sur les fichiers).
    const autres = entrees.reduce((n, x) => n + (x.specialistes as string[]).length - 1, 0);
    expect(autres).toBe(copiesAttendues({}, entrees).length - entrees.length);
    expect(autres).toBeGreaterThan(0);
    expect(WORKFLOWS.aFaire).toBe(autres);
    const m = {} as Magasin;

    // Le clone : les fichiers des spécialistes et la copie du premier spécialiste de chaque partagé, sans rien copier.
    expect(workflows.lanceur(m)).toBeDefined();
    expect(WORKFLOWS.aFaire).toBe(autres);
    expect(WORKFLOWS.offerts().map((g) => g.id)).toEqual([...idsDesFichiers, ...entrees.map((x) => `${x.specialistes[0]}.${x.nom}`)]);

    // Un spécialiste : ses seules copies, faites une fois.
    const S = "customer-success-manager";
    const siennes = entrees.filter((x) => (x.specialistes as string[]).includes(S));
    const aCopier = siennes.filter((x) => x.specialistes[0] !== S).length;
    expect(aCopier).toBeGreaterThan(0);
    expect(workflows.lanceur(m, S)).toBeDefined();
    expect(WORKFLOWS.aFaire).toBe(autres - aCopier);
    expect(WORKFLOWS.offerts(S).map((g) => g.id)).toEqual(siennes.map((x) => `${S}.${x.nom}`));
    workflows.lanceur(m, S);
    expect(WORKFLOWS.aFaire).toBe(autres - aCopier);

    // workflowDe : une copie à la demande, la même ensuite.
    const x = entrees.find((y) => (y.specialistes as string[]).length > 1 && !(y.specialistes as string[]).includes(S))!;
    const id = `${x.specialistes[1]}.${x.nom}`;
    expect(WORKFLOWS.has(id)).toBe(true);
    expect(WORKFLOWS.aFaire).toBe(autres - aCopier);
    const g = workflowDe(id)!;
    expect(g.id).toBe(id);
    expect(workflowDe(id)).toBe(g);
    expect(WORKFLOWS.aFaire).toBe(autres - aCopier - 1);

    // Retirer puis remettre une copie pas encore faite : la table se comporte comme une Map.
    const y = entrees.find((z) => (z.specialistes as string[]).length > 2 && !(z.specialistes as string[]).includes(S) && z.nom !== x.nom)!;
    const autre = `${y.specialistes[2]}.${y.nom}`;
    expect(WORKFLOWS.delete(autre)).toBe(true);
    expect(WORKFLOWS.has(autre)).toBe(false);
    expect(WORKFLOWS.get(autre)).toBeUndefined();
    expect(WORKFLOWS.aFaire).toBe(autres - aCopier - 2);
    WORKFLOWS.set(autre, deplier([entree(y.nom)])[y.specialistes[2]][0]);
    expect(WORKFLOWS.get(autre)!.id).toBe(autre);
    expect(WORKFLOWS.size).toBe(copiesAttendues(FICHIERS, entrees).length);
  });
});

describe("un fichier par famille", () => {
  it("chaque fichier du dossier est importé par le code, et l'ancien fichier unique n'existe plus", () => {
    // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
    const dossier = import.meta.glob("../../atelier/gabarits/catalogue/_workflows/_partages/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
    const parFamille = Object.fromEntries(Object.entries(dossier).map(([c, v]) => [c.split("/").at(-1)!.replace(/\.json$/, ""), v]));
    expect(Object.keys(parFamille).sort()).toEqual(Object.keys(PARTAGES_PAR_FAMILLE).sort());
    for (const [f, contenu] of Object.entries(parFamille)) expect(PARTAGES_PAR_FAMILLE[f], f).toEqual(contenu);
    // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
    expect(Object.keys(import.meta.glob("../../atelier/gabarits/catalogue/_workflows/_partages.json"))).toEqual([]);
    // La liste à plat : les fichiers dans l'ordre de la table, chacun dans son ordre.
    expect(PARTAGES).toEqual(Object.values(PARTAGES_PAR_FAMILLE).flat());
    // S3 : chaque fichier a au moins une entrée, et la liste à plat les a toutes, une fois.
    for (const [f, contenu] of Object.entries(PARTAGES_PAR_FAMILLE)) expect((contenu as Json[]).length, f).toBeGreaterThan(0);
    expect(entrees).toHaveLength(Object.values(PARTAGES_PAR_FAMILLE).reduce((n: number, c) => n + (c as Json[]).length, 0));
    expect(new Set(entrees.map((x) => x.nom)).size).toBe(entrees.length);
  });

  it("chaque entrée est dans la famille de son premier geste, celles sans geste dans clone.json", () => {
    for (const [f, contenu] of Object.entries(PARTAGES_PAR_FAMILLE))
      for (const x of contenu as Json[]) {
        const g = WORKFLOWS.get(`${x.specialistes[0]}.${x.nom}`)!;
        const geste = toutesLesEtapes(g).find((e) => e.type === "tool" && e.toolId.startsWith("geste_")) as { toolId: string } | undefined;
        expect(geste ? geste.toolId.slice("geste_".length).split("__")[0] : FAMILLE_DU_CLONE, x.nom).toBe(f);
      }
    // Les quatre de clone.json au découpage (S4), en tête et dans leur ordre ; ceux qui viennent ensuite, à la suite (S3).
    expect(() => verifierOrdre((PARTAGES_PAR_FAMILLE.clone as Json[]).map((x) => x.nom), ["fixer-rendez-vous", "preparer-rendez-vous", "compte-rendu", "accueil-salarie"], { suivis: true })).not.toThrow();
    expect((PARTAGES_PAR_FAMILLE.clone as Json[])[0].nom).toBe("fixer-rendez-vous");
  });

  it("un geste dans clone.json, un workflow dans une autre famille, une famille inconnue, un fichier vide, un nom repris sont refusés", () => {
    expect(lirePartages({ clone: [entree("fixer-rendez-vous")], crm: [entree("repondre-prospect")] })).toHaveLength(2);
    expect(() => lirePartages({ clone: [entree("repondre-ticket")] })).toThrow(/repondre-ticket : rangé dans clone, sa famille est support_client/);
    expect(() => lirePartages({ crm: [entree("repondre-ticket")] })).toThrow(/rangé dans crm, sa famille est support_client/);
    expect(() => lirePartages({ support_client: [entree("fixer-rendez-vous")] })).toThrow(/rangé dans support_client, sa famille est clone/);
    expect(() => lirePartages({ inconnue: [entree("fixer-rendez-vous")] })).toThrow(/inconnue : famille inconnue/);
    expect(() => lirePartages({ crm: [] })).toThrow(/crm : une liste de workflows attendue/);
    expect(() => lirePartages({ clone: [entree("fixer-rendez-vous")], support_client: [{ ...entree("repondre-ticket"), nom: "fixer-rendez-vous" }] })).toThrow(/fixer-rendez-vous : nom repris/);
    // Le premier geste se lit dans l'ordre de toutesLesEtapes : le corps d'une boucle avant l'étape qui la suit.
    const croise = { nom: "croise", specialistes: ["sales-outreach"], workflow: { graph: [{ type: "mapping" }, { type: "foreach", steps: [{ type: "tool", toolId: "geste_crm__chercher" }] }, { type: "tool", toolId: "geste_emailing__lire" }] } };
    expect(() => lirePartages({ emailing: [croise] })).toThrow(/croise : rangé dans emailing, sa famille est crm/);
    expect(lirePartages({ crm: [croise] })).toHaveLength(1);
  });

  it("chaque spécialiste d'une entrée est contrôlé, pas seulement le premier ; un identifiant de spécialiste n'est jamais repris", () => {
    expect(() => charger({}, [{ ...entree("fixer-rendez-vous"), specialistes: ["sales-outreach", "specialiste-inconnu"] }])).toThrow(/specialiste-inconnu : spécialiste inconnu/);
    expect(() => charger({}, [{ ...entree("fixer-rendez-vous"), specialistes: ["sales-outreach", "sales-coach", "sales-outreach"] }])).toThrow(/spécialistes invalides/);
    expect(() => charger({}, [{ ...entree("fixer-rendez-vous"), specialistes: ["sales-outreach", "Sales Coach"] }])).toThrow(/spécialistes invalides/);
    const { workflow } = entree("fixer-rendez-vous");
    expect(() => charger(FICHIERS, [{ nom: "relance-facture", specialistes: ["sales-outreach", "finance-bookkeeper-controller"], workflow }])).toThrow(
      /finance-bookkeeper-controller\.relance-facture : identifiant repris/,
    );
    // Un graphe invalide est refusé par la vérification de la seule copie du premier spécialiste.
    const casse = entree("fixer-rendez-vous");
    casse.workflow.graph.unshift({ type: "tool", id: "tete", toolId: "clone_envoyer_mail" });
    expect(() => charger({}, [casse])).toThrow(/specialized-chief-of-staff\.fixer-rendez-vous/);
  });
});

describe("vérifier une copie suffit", () => {
  it("chaque copie est acceptée par verifier, et deux copies ne diffèrent que par l'identifiant et le spécialiste", () => {
    let copies = 0;
    for (const x of entrees) {
      const [premier, ...autres] = x.specialistes as string[];
      const ref = WORKFLOWS.get(`${premier}.${x.nom}`)!;
      expect(copieDuClone(ref), ref.id).toBe(true);
      const { id: _i, metadata: { specialiste: _s, ...meta }, ...reste } = ref;
      for (const s of autres) {
        const g = WORKFLOWS.get(`${s}.${x.nom}`)!;
        expect(() => verifier(structuredClone(g)), g.id).not.toThrow();
        expect(copieDuClone(g), g.id).toBe(false);
        const { id, metadata: { specialiste, ...metaCopie }, ...resteCopie } = g;
        expect([id, specialiste]).toEqual([`${s}.${x.nom}`, s]);
        expect({ meta: metaCopie, reste: resteCopie }, g.id).toEqual({ meta, reste });
        // Aucun objet partagé avec une autre copie.
        expect(g.graph).not.toBe(ref.graph);
        expect(g.inputSchema).not.toBe(ref.inputSchema);
      }
      copies += 1 + autres.length;
    }
    expect(copies).toBe(copiesAttendues({}, entrees).length);
    expect(() => verifierCopies(copiesAttendues(FICHIERS, entrees), [...WORKFLOWS.values()].map((g) => g.id))).not.toThrow();
    expect(WORKFLOWS.size).toBe(copiesAttendues(FICHIERS, entrees).length);
    expect(WORKFLOWS.aFaire).toBe(0);
  });
});
