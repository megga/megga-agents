// Le bloc RF du plan 29, le rattachement final (docs/clone-agent/29-plan-80-workflows.md, annexe F) : les 283 spécialistes
// repris contre les workflows partagés livrés (_workflows/_partages/<famille>.json), sans nouveau workflow ni changement d'un
// graphe. Julien a retenu 31 ajouts et 23 retraits. Chaque ajout vient en fin de liste, après les spécialistes d'avant, et a,
// pour chaque geste du workflow, une application du geste parmi celles de ses familles (_familles.yaml) ; un retrait ôte aussi
// la copie du workflow sous le spécialiste. Un seul retrait change la copie que le clone lance (celle du premier spécialiste) :
// celui d'engineering-cms-developer, en tête de creer-page, où marketing-content-creator passe premier.

import { describe, expect, it } from "vitest";
import { gesteDe } from "../commun/gestes";
import { applicationsDe, definition, specialiste } from "../commun/specialistes";
import { copieDuClone, PARTAGES, toutesLesEtapes, WORKFLOWS } from "../commun/workflows";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { verifierCouverture, verifierOrdre } from "./invariants";
import { dans, inscrire } from "./c3-outils";

type Json = Record<string, any>;

const partage = (nom: string) => (PARTAGES as Json[]).find((x) => x.nom === nom)!;

/** Les spécialistes ajoutés, par workflow, dans l'ordre du fichier. */
const AJOUTS: Record<string, string[]> = {
  "ajouter-ligne": ["accounts-payable-agent", "finance-bookkeeper-controller"],
  "compte-rendu": ["engineering-incident-response-commander"],
  "compte-rendu-document": ["project-management-project-shepherd"],
  "creer-tache": ["product-manager", "testing-evidence-collector"],
  "decliner-contenu": ["marketing-social-media-strategist"],
  "echeances-table": ["finance-bookkeeper-controller"],
  "fixer-rendez-vous": ["healthcare-aging-parent-care-companion"],
  "pieces-manquantes": ["hr-onboarding"],
  "point-avancement": ["ma-integration-manager"],
  "point-mensuel": ["finance-fpa-analyst", "support-finance-tracker"],
  "rappel-rendez-vous": ["recruitment-specialist"],
  "rapport-table": ["chief-financial-officer"],
  "rediger-document": ["design-ux-researcher", "marketing-pr-communications-manager", "product-feedback-synthesizer", "specialized-developer-advocate"],
  "rediger-post": ["marketing-global-podcast-strategist", "marketing-reddit-community-builder"],
  "repondre-litige": ["engineering-payments-billing-engineer"],
  "repondre-prospect": ["hospitality-guest-services"],
  "resultats-publications": ["marketing-global-podcast-strategist"],
  "resume-canaux": ["engineering-incident-response-commander"],
  "revue-pipeline": ["data-consolidation-agent", "loan-officer-assistant"],
  "tableau-publicite-semaine": ["paid-media-creative-strategist", "paid-media-paid-social-strategist"],
  "taches-compte-rendu": ["engineering-incident-response-commander", "project-management-project-shepherd"],
};

/** Les spécialistes retirés, par workflow. */
const RETRAITS: Record<string, string[]> = {
  "candidat-depuis-mail": ["hr-onboarding"],
  "candidatures-poste": ["hr-onboarding"],
  "creer-page": ["engineering-cms-developer"],
  "envoyer-a-signer": ["legal-document-review"],
  "fiche-avant-entretien": ["hr-onboarding"],
  "pages-a-retravailler": ["marketing-aeo-foundations", "marketing-agentic-search-optimizer"],
  "postes-ouverts": ["hr-onboarding"],
  "preparer-signature": ["legal-document-review"],
  "rapport-positions": ["marketing-agentic-search-optimizer"],
  "rediger-annonces": ["paid-media-paid-social-strategist"],
  "rediger-article": ["marketing-multi-platform-publisher", "marketing-aeo-foundations", "marketing-agentic-search-optimizer", "engineering-cms-developer"],
  "rediger-post": ["marketing-multi-platform-publisher"],
  "relancer-impaye": ["accounts-payable-agent", "chief-financial-officer"],
  "relancer-signature": ["legal-document-review"],
  "repondre-litige": ["chief-financial-officer"],
  "repondre-prospect": ["sales-account-strategist"],
  "tache-depuis-mail": ["project-management-meeting-notes-specialist"],
  "taches-compte-rendu": ["specialized-workflow-architect"],
};

/** Les workflows touchés qui n'appellent aucune application : les seuls outils du clone (clone.json). */
const DU_CLONE = ["compte-rendu", "decliner-contenu", "fixer-rendez-vous", "pieces-manquantes", "rappel-rendez-vous"];

/** Le plancher de la couverture, le compte final du bloc RF (annexe F) : 217 et 104, contre 217 et 102 avant lui. */
const PLANCHER = { tous: 217, agents: 104 };

describe("le bloc RF : les ajouts", () => {
  it("chaque ajout à la suite des autres, jamais en tête, dans son ordre, sans doublon ; recopié avec le graphe de la copie du clone", () => {
    for (const [nom, ajouts] of Object.entries(AJOUTS)) {
      const specs = partage(nom).specialistes as string[];
      // Ajoutés ensemble en fin de liste par le bloc RF : un rattachement plus tardif peut venir après eux (S3), jamais en tête.
      expect(() => verifierOrdre(specs, ajouts, { suivis: true, pasEnTete: true }), nom).not.toThrow();
      expect(specs.length, nom).toBeGreaterThan(ajouts.length);
      expect(new Set(specs).size, nom).toBe(specs.length);
      const clone = WORKFLOWS.get(`${specs[0]}.${nom}`)!;
      expect(copieDuClone(clone), clone.id).toBe(true);
      for (const s of ajouts) {
        expect(specialiste(definition(), s), s).toBeTruthy();
        const g = WORKFLOWS.get(`${s}.${nom}`);
        expect(g, `${s}.${nom}`).toBeDefined();
        expect(g!.metadata.specialiste).toBe(s);
        expect(copieDuClone(g!), g!.id).toBe(false);
        expect(g!.graph, g!.id).toEqual(clone.graph);
      }
    }
    expect(Object.keys(AJOUTS)).toHaveLength(21);
    expect(Object.values(AJOUTS).flat()).toHaveLength(31);
    expect(new Set(Object.values(AJOUTS).flat()).size).toBe(26);
  });

  it("chaque spécialiste ajouté a, pour chaque geste du workflow, une application du geste dans ses familles ; seuls les cinq du clone n'en appellent aucun", () => {
    for (const [nom, ajouts] of Object.entries(AJOUTS)) {
      let gestes = 0;
      for (const s of ajouts) {
        const siennes = applicationsDe(definition(), s);
        for (const e of toutesLesEtapes(WORKFLOWS.get(`${s}.${nom}`)!)) {
          const x = e.type === "tool" ? gesteDe(e.toolId) : null;
          if (!x) continue;
          gestes++;
          expect(Object.keys(x.geste.applications).some((a) => siennes.includes(a)), `${s}.${nom} : ${x.nom}`).toBe(true);
        }
      }
      expect(gestes === 0, nom).toBe(DU_CLONE.includes(nom));
    }
  });
});

describe("le bloc RF : les retraits", () => {
  it("le spécialiste retiré n'est plus dans la liste et n'a plus de copie ; le workflow garde ses autres spécialistes", () => {
    for (const [nom, retires] of Object.entries(RETRAITS)) {
      const specs = partage(nom).specialistes as string[];
      expect(specs.length, nom).toBeGreaterThan(0);
      for (const s of retires) {
        expect(specs, `${s}.${nom}`).not.toContain(s);
        expect(WORKFLOWS.get(`${s}.${nom}`), `${s}.${nom}`).toBeUndefined();
      }
      for (const s of specs) expect(WORKFLOWS.get(`${s}.${nom}`), `${s}.${nom}`).toBeDefined();
    }
    expect(Object.keys(RETRAITS)).toHaveLength(18);
    expect(Object.values(RETRAITS).flat()).toHaveLength(23);
    expect(new Set(Object.values(RETRAITS).flat()).size).toBe(12);
  });

  it("creer-page : marketing-content-creator passe en tête et porte la copie du clone, avec le même graphe ; c'est elle que le titulaire lance", async () => {
    const specs = partage("creer-page").specialistes as string[];
    expect(specs[0]).toBe("marketing-content-creator");
    const clone = WORKFLOWS.get("marketing-content-creator.creer-page")!;
    expect(copieDuClone(clone)).toBe(true);
    for (const s of specs.slice(1)) {
      const g = WORKFLOWS.get(`${s}.creer-page`)!;
      expect(copieDuClone(g), g.id).toBe(false);
      expect(g.graph, g.id).toEqual(clone.graph);
    }
    expect([...WORKFLOWS.values()].filter((g) => g.id.endsWith(".creer-page") && copieDuClone(g)).map((g) => g.id)).toEqual(["marketing-content-creator.creer-page"]);
    const { titulaire } = await inscrire("rf-creer-page@exemple.fr");
    const offerts = await dans(titulaire, async (m) => {
      const d = workflows.lanceur(m as unknown as VraiMagasin);
      return d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : [];
    });
    expect(offerts.filter((x) => x.endsWith(".creer-page"))).toEqual(["marketing-content-creator.creer-page"]);
  });
});

describe("le bloc RF : le compte final", () => {
  it("au moins 217 spécialistes sur 283 ont un workflow livré, au moins 104 en ont un que leur agent peut se voir offrir", () => {
    expect(definition().specialistes).toHaveLength(283);
    // Un plancher (S3) : un workflow ou un rattachement de plus ne la baisse pas.
    expect(() => verifierCouverture(WORKFLOWS.values(), PLANCHER)).not.toThrow();
  });
});
