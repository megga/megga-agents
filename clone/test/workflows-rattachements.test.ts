// Les rattachements du 13.12.2026 : des spécialistes du catalogue ajoutés aux workflows partagés déjà livrés
// (_workflows/_partages/<famille>.json), sans nouveau workflow ni changement d'un graphe. Chaque ajout est en fin de liste : la copie
// que le clone lance (celle du premier spécialiste) ne change pas, et aucun spécialiste n'est retiré (commun/workflows.ts,
// entreesPartagees). Chaque spécialiste rattaché a, pour chaque geste du workflow, une application du geste parmi celles de ses
// familles (_familles.yaml) : sans elle, son agent ne se verrait jamais offrir le workflow (workflows.ts, dansLesDroits).
// Onze de ces liens seulement changent ce qu'un agent se voit offrir (rediger-document, repondre-prospect,
// saisir-facture-fournisseur) : les 77 autres portent sur des workflows que le titulaire seul lance (parLeTitulaire), dont la
// copie sous le spécialiste ajouté n'est offerte à personne (workflows.ts, lanceur). Ils rangent le workflow sous le métier.

import { describe, expect, it } from "vitest";
import { gesteDe } from "../commun/gestes";
import { applicationsDe, definition, specialiste } from "../commun/specialistes";
import { copieDuClone, FICHIERS, PARTAGES, toutesLesEtapes, WORKFLOWS } from "../commun/workflows";
import { copiesAttendues, verifierCopies, verifierCouverture, verifierOrdre } from "./invariants";

type Json = Record<string, any>;

const partage = (nom: string) => (PARTAGES as Json[]).find((x) => x.nom === nom)!;

/** Les douze métiers du développement rattachés aux trois workflows de l'outil de développement. */
const DEVELOPPEMENT = [
  "terminal-integration-specialist", "agentic-identity-trust", "lsp-index-engineer", "specialized-codebase-archaeologist", "specialized-mcp-builder", "support-infrastructure-maintainer",
  "agents-orchestrator", "product-dx-engineer", "specialized-salesforce-architect", "marketing-developer-community-builder", "project-management-jira-workflow-steward",
  "specialized-developer-advocate",
];
/** Les huit métiers qui lisent et écrivent des documents. */
const DOCUMENTS = [
  "product-manager", "project-manager-senior", "engineering-technical-writer", "marketing-content-creator", "corporate-training-designer", "specialized-chief-of-staff", "resume-tailor",
  "testing-workflow-optimizer",
];
/** Les quatre métiers qui traitent des demandes dans un outil de support. */
const SUPPORT = ["healthcare-customer-service", "hospitality-guest-services", "retail-customer-returns", "engineering-it-service-manager"];
const FACTURATION = ["legal-billing-time-tracking", "medical-billing-coding-specialist"];

/** Les spécialistes rattachés, par workflow, dans l'ordre du fichier. */
const AJOUTS: Record<string, string[]> = {
  "tableau-publicite-semaine": ["paid-media-programmatic-buyer", "paid-media-search-query-analyst", "paid-media-tracking-specialist"],
  "repondre-ticket": SUPPORT,
  // Sans l'accueil juridique : la rédaction d'un workflow ne porte pas les garde-fous du spécialiste, et celle-ci répond aux questions du prospect.
  "repondre-prospect": ["sales-outreach"],
  "relancer-prospect": ["sales-outreach", "legal-client-intake", "loan-officer-assistant"],
  "saisir-facture-fournisseur": ["finance-bookkeeper-controller"],
  "point-paiements": FACTURATION,
  "revue-pipeline": ["sales-coach", "sales-outreach"],
  "synthese-demandes": [...SUPPORT, "support-support-responder"],
  "resultats-campagnes": ["sales-outreach"],
  "point-avancement": ["product-manager", "product-sprint-prioritizer", "project-management-studio-producer", "specialized-chief-of-staff"],
  "relancer-impaye": FACTURATION,
  "relancer-ticket": SUPPORT,
  "fiche-avant-rendez-vous": ["sales-deal-strategist"],
  "synthese-enquete": ["legal-client-intake"],
  "alerte-budget-publicite": ["paid-media-programmatic-buyer"],
  "trier-ticket": DEVELOPPEMENT,
  "commenter-ticket": DEVELOPPEMENT,
  "resume-pr": DEVELOPPEMENT,
  "resume-page": DOCUMENTS,
  "rediger-document": [...DOCUMENTS, "sales-proposal-strategist"],
};

/** Le plancher de la couverture, celle du 13.12.2026 après W14 (S3). */
const PLANCHER = { tous: 214, agents: 94 };

describe("les rattachements : des spécialistes ajoutés aux workflows partagés livrés", () => {
  it("chaque ajout après les spécialistes d'avant, dans son ordre, sans doublon, recopié sous son spécialiste ; la copie du clone reste celle du premier", () => {
    for (const [nom, ajouts] of Object.entries(AJOUTS)) {
      const specs = partage(nom).specialistes as string[];
      // Ajoutés en fin de liste le 13.12.2026 : un rattachement plus tardif peut venir après eux (S3), jamais en tête.
      expect(() => verifierOrdre(specs, ajouts, { pasEnTete: true }), nom).not.toThrow();
      expect(new Set(specs).size, nom).toBe(specs.length);
      for (const s of ajouts) {
        expect(specialiste(definition(), s), s).toBeTruthy();
        const g = WORKFLOWS.get(`${s}.${nom}`);
        expect(g, `${s}.${nom}`).toBeDefined();
        expect(g!.metadata.specialiste).toBe(s);
        expect(copieDuClone(g!), g!.id).toBe(false);
        // Le même graphe que la copie du clone.
        expect(g!.graph).toEqual(WORKFLOWS.get(`${specs[0]}.${nom}`)!.graph);
      }
    }
    expect(Object.values(AJOUTS).flat()).toHaveLength(88);
    expect(new Set(Object.values(AJOUTS).flat()).size).toBe(39);
  });

  it("chaque spécialiste rattaché a, pour chaque geste du workflow, une application du geste dans ses familles", () => {
    let gestes = 0;
    for (const [nom, ajouts] of Object.entries(AJOUTS))
      for (const s of ajouts) {
        const siennes = applicationsDe(definition(), s);
        for (const e of toutesLesEtapes(WORKFLOWS.get(`${s}.${nom}`)!)) {
          const x = e.type === "tool" ? gesteDe(e.toolId) : null;
          if (!x) continue;
          gestes++;
          expect(Object.keys(x.geste.applications).some((a) => siennes.includes(a)), `${s}.${nom} : ${x.nom}`).toBe(true);
        }
      }
    // Les vingt workflows touchés appellent tous une application.
    expect(gestes).toBeGreaterThanOrEqual(88);
  });

  it("au moins 214 spécialistes sur 283 ont un workflow livré, au moins 94 en ont un que leur agent peut se voir offrir", () => {
    expect(definition().specialistes).toHaveLength(283);
    // Un plancher (S3) : un workflow ou un rattachement de plus ne la baisse pas.
    expect(() => verifierCouverture(WORKFLOWS.values(), PLANCHER)).not.toThrow();
    // Les copies : une par spécialiste de chaque workflow partagé, et les workflows des fichiers de spécialistes (le comptable).
    expect(() => verifierCopies(copiesAttendues(FICHIERS, PARTAGES as Json[]), WORKFLOWS.keys())).not.toThrow();
  });
});
