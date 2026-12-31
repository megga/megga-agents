// Les métiers en donnée : ceux des spécialistes (l'en-tête de leur fichier) et ceux des workflows (`metiers`, `sauf`), pris dans
// atelier/gabarits/catalogue/_metiers.yaml. Rien ne les lit pour offrir un workflow : la liste `specialistes` décide seule.
// Cet essai calcule la règle qui la remplacera, et montre qu'elle rend au moins tout ce que la liste donne aujourd'hui.
//
// La règle : un métier commun au workflow et au spécialiste, le spécialiste hors de `sauf`, et, pour chaque geste du graphe, une
// application du geste dans les familles du spécialiste. Les outils du clone, la réserve au titulaire et le niveau Strict
// dépendent de l'agent et du titulaire, pas du spécialiste : ils restent contrôlés au lancement, comme aujourd'hui.

import { describe, expect, it } from "vitest";
import { estGeste, gesteDe } from "../commun/gestes";
import { applicationsDe, type Definition, definition } from "../commun/specialistes";
import { charger, FICHIERS, type Graphe, lireFichier, PARTAGES, toutesLesEtapes, WorkflowInvalide, WORKFLOWS } from "../commun/workflows";

type Json = Record<string, any>;
type Etiquete = { nom: string; specialistes: string[]; metiers: string[]; sauf: string[]; graphe: Graphe };

/** Tous les workflows livrés : les partagés, puis ceux du fichier d'un spécialiste, qui n'ont que lui. */
const tous = (): Etiquete[] =>
  structuredClone([
    ...(PARTAGES as Json[]).map((x) => ({ nom: x.nom, specialistes: x.specialistes, metiers: x.metiers, sauf: x.sauf, graphe: x.workflow })),
    ...Object.entries(FICHIERS).flatMap(([s, c]) => (c as Json[]).map((x) => ({ nom: x.id.slice(s.length + 1), specialistes: [s], metiers: x.metiers, sauf: x.sauf, graphe: x as unknown as Graphe }))),
  ]);

/** Les spécialistes à qui la règle donne un workflow, dans l'ordre du catalogue. */
function rendus(w: Etiquete, d: Definition): string[] {
  const gestes = toutesLesEtapes(w.graphe).flatMap((e) => (e.type === "tool" && estGeste(e.toolId) ? [Object.keys(gesteDe(e.toolId)!.geste.applications)] : []));
  return d.specialistes
    .filter((s) => s.metiers.some((m) => w.metiers.includes(m)) && !w.sauf.includes(s.id))
    .filter((s) => {
      const siennes = applicationsDe(d, s.id);
      return gestes.every((applications) => applications.some((a) => siennes.includes(a)));
    })
    .map((s) => s.id);
}

/** Les paires d'aujourd'hui que la règle ne rend pas. */
const perdues = (ws: Etiquete[], d: Definition): string[] =>
  ws.flatMap((w) => {
    const r = new Set(rendus(w, d));
    return w.specialistes.filter((s) => !r.has(s)).map((s) => `${s}.${w.nom}`);
  });

/**
 * Les paires nouvelles écartées par Julien (31.12.2026) : le spécialiste est sous le garde-fou de santé ou de droit, et aucune
 * n'a été relue une par une.
 */
const ECARTEES: Record<string, string[]> = {
  "ajouter-ligne": ["finance-tax-strategist", "legal-billing-time-tracking"],
  "avancer-affaire": ["legal-client-intake"],
  "budget-reel": ["finance-tax-strategist", "legal-billing-time-tracking", "medical-billing-coding-specialist"],
  "chercher-ligne": ["finance-tax-strategist"],
  "cloture-mois": ["medical-billing-coding-specialist"],
  "completer-page": ["legal-billing-time-tracking"],
  "echeancier-fournisseurs": ["finance-tax-strategist", "legal-billing-time-tracking", "medical-billing-coding-specialist"],
  "fiche-avant-rendez-vous": ["legal-client-intake"],
  "mettre-a-jour-ligne": ["finance-tax-strategist"],
  "point-abonnements": ["medical-billing-coding-specialist"],
  "point-creances": ["finance-tax-strategist"],
  "point-mensuel": ["legal-billing-time-tracking", "medical-billing-coding-specialist"],
  "preparer-rendez-vous": ["legal-client-intake"],
  "rapport-table": ["finance-tax-strategist", "legal-billing-time-tracking"],
  "rediger-document": ["finance-tax-strategist", "legal-billing-time-tracking", "study-abroad-advisor"],
  "relance-facture": ["finance-tax-strategist", "legal-billing-time-tracking", "medical-billing-coding-specialist"],
  "relancer-impaye": ["finance-tax-strategist"],
  "resume-page": ["finance-tax-strategist", "legal-billing-time-tracking", "study-abroad-advisor"],
  "retrouver-document": ["data-privacy-officer", "healthcare-marketing-compliance", "legal-billing-time-tracking", "support-legal-compliance-checker"],
  "revue-pipeline": ["legal-client-intake"],
  "saisir-facture-fournisseur": ["finance-tax-strategist", "legal-billing-time-tracking", "medical-billing-coding-specialist"],
};

/**
 * Celles que le tri des autres a écartées (Julien, 31.12.2026) : le workflow est étranger au travail du spécialiste, ou contredit
 * une de ses règles. Par exemple, `rediger-post` n'écrit que pour LinkedIn, `resultats-publications` ne lit que YouTube,
 * Pinterest et Instagram.
 */
const TRIEES: Record<string, string[]> = {
  "accueil-salarie": ["organizational-psychologist"],
  "affaires-dormantes": ["data-consolidation-agent", "sales-data-extraction-agent"],
  "ajouter-abonne": ["report-distribution-agent", "sales-outbound-strategist"],
  "alerte-budget-publicite": ["marketing-china-ecommerce-operator", "marketing-social-media-strategist"],
  "avancer-affaire": ["data-consolidation-agent", "sales-coach", "sales-data-extraction-agent", "sales-discovery-coach"],
  "budget-reel": ["accounts-payable-agent"],
  "calendrier-editorial": [
    "marketing-x-twitter-intelligence-analyst", "paid-media-auditor", "paid-media-ppc-strategist", "paid-media-search-query-analyst",
    "support-analytics-reporter",
  ],
  "candidat-depuis-mail": ["corporate-training-designer", "organizational-psychologist"],
  "candidatures-poste": ["corporate-training-designer", "organizational-psychologist"],
  "cloture-mois": ["accounts-payable-agent"],
  "commenter-ticket": ["specialized-fedramp-rmf-compliance"],
  "compte-rendu-document": ["zk-steward"],
  "creer-affaire": ["data-consolidation-agent", "sales-coach", "sales-data-extraction-agent", "sales-discovery-coach", "sales-pipeline-analyst"],
  "creer-page": ["marketing-agentic-search-optimizer", "marketing-baidu-seo-specialist", "marketing-multi-platform-publisher", "paid-media-tracking-specialist"],
  "decliner-contenu": [
    "design-image-prompt-engineer", "design-inclusive-visuals-specialist", "design-persona-walkthrough", "marketing-agentic-search-optimizer",
    "marketing-short-video-editing-coach", "marketing-x-twitter-intelligence-analyst", "paid-media-search-query-analyst", "paid-media-tracking-specialist",
    "support-analytics-reporter",
  ],
  "fiche-avant-entretien": ["corporate-training-designer", "organizational-psychologist"],
  "fiche-avant-rendez-vous": ["data-consolidation-agent", "sales-data-extraction-agent"],
  "fixer-rendez-vous": ["data-consolidation-agent", "report-distribution-agent", "sales-data-extraction-agent"],
  "noter-echange": ["data-consolidation-agent", "sales-data-extraction-agent"],
  "pages-a-retravailler": ["marketing-baidu-seo-specialist"],
  "paiements-echoues": ["accounts-payable-agent", "specialized-pricing-analyst"],
  "pieces-manquantes": ["data-consolidation-agent", "report-distribution-agent", "sales-data-extraction-agent"],
  "point-abonnements": ["accounts-payable-agent"],
  "point-acquisition": ["marketing-baidu-seo-specialist"],
  "point-creances": ["accounts-payable-agent"],
  "point-mensuel": ["accounts-payable-agent"],
  "point-paiements": ["accounts-payable-agent", "specialized-pricing-analyst"],
  "postes-ouverts": ["corporate-training-designer", "organizational-psychologist"],
  "preparer-rendez-vous": ["data-consolidation-agent", "report-distribution-agent", "sales-data-extraction-agent"],
  "rappel-rendez-vous": ["data-consolidation-agent", "report-distribution-agent", "sales-data-extraction-agent"],
  "rapport-positions": ["marketing-baidu-seo-specialist"],
  "rediger-annonces": [
    "design-image-prompt-engineer", "design-inclusive-visuals-specialist", "design-persona-walkthrough", "design-visual-storyteller",
    "design-whimsy-injector", "marketing-aeo-foundations", "marketing-agentic-search-optimizer", "marketing-ai-citation-strategist",
    "marketing-bilibili-content-strategist", "marketing-book-co-author", "marketing-carousel-growth-engine", "marketing-china-market-localization-strategist",
    "marketing-developer-community-builder", "marketing-email-strategist", "marketing-global-podcast-strategist", "marketing-instagram-curator",
    "marketing-kuaishou-strategist", "marketing-linkedin-content-creator", "marketing-livestream-commerce-coach", "marketing-multi-platform-publisher",
    "marketing-podcast-strategist", "marketing-pr-communications-manager", "marketing-private-domain-operator", "marketing-reddit-community-builder",
    "marketing-short-video-editing-coach", "marketing-social-media-strategist", "marketing-tiktok-strategist", "marketing-twitter-engager",
    "marketing-video-optimization-specialist", "marketing-wechat-official-account", "marketing-weibo-strategist", "marketing-x-twitter-intelligence-analyst",
    "marketing-xiaohongshu-specialist", "marketing-zhihu-strategist", "paid-media-programmatic-buyer", "paid-media-tracking-specialist",
    "product-trend-researcher", "specialized-developer-advocate", "support-analytics-reporter",
  ],
  "rediger-article": ["paid-media-tracking-specialist"],
  "rediger-post": [
    "marketing-bilibili-content-strategist", "marketing-carousel-growth-engine", "marketing-china-market-localization-strategist", "marketing-douyin-strategist",
    "marketing-instagram-curator", "marketing-kuaishou-strategist", "marketing-livestream-commerce-coach", "marketing-podcast-strategist",
    "marketing-short-video-editing-coach", "marketing-tiktok-strategist", "marketing-twitter-engager", "marketing-video-optimization-specialist",
    "marketing-wechat-official-account", "marketing-weibo-strategist", "marketing-x-twitter-intelligence-analyst", "marketing-xiaohongshu-specialist",
    "marketing-zhihu-strategist",
  ],
  "relance-facture": [
    "accounts-payable-agent", "chief-financial-officer", "engineering-payments-billing-engineer", "finance-financial-analyst",
    "finance-fpa-analyst", "finance-investment-researcher", "specialized-pricing-analyst",
  ],
  "relancer-candidat": ["corporate-training-designer", "organizational-psychologist"],
  "relancer-impaye": ["finance-financial-analyst", "finance-fpa-analyst"],
  "relancer-prospect": ["data-consolidation-agent", "sales-coach", "sales-data-extraction-agent", "sales-discovery-coach", "sales-pipeline-analyst"],
  "repondre-litige": ["accounts-payable-agent", "specialized-pricing-analyst"],
  "repondre-prospect": ["data-consolidation-agent", "sales-coach", "sales-data-extraction-agent", "sales-discovery-coach", "sales-pipeline-analyst"],
  "resultats-campagnes": ["report-distribution-agent"],
  "resultats-publications": [
    "marketing-bilibili-content-strategist", "marketing-douyin-strategist", "marketing-kuaishou-strategist", "marketing-linkedin-content-creator",
    "marketing-livestream-commerce-coach", "marketing-multi-platform-publisher", "marketing-podcast-strategist", "marketing-reddit-community-builder",
    "marketing-twitter-engager", "marketing-wechat-official-account", "marketing-weibo-strategist", "marketing-x-twitter-intelligence-analyst",
    "marketing-xiaohongshu-specialist", "marketing-zhihu-strategist",
  ],
  "resume-pr": ["specialized-fedramp-rmf-compliance"],
  "saisir-facture-fournisseur": ["chief-financial-officer", "finance-financial-analyst", "finance-fpa-analyst"],
  "suivi-apres-rendez-vous": ["data-consolidation-agent", "sales-coach", "sales-data-extraction-agent", "sales-discovery-coach", "sales-pipeline-analyst"],
  "tableau-visites-semaine": ["marketing-baidu-seo-specialist"],
  "taches-du-jour": ["data-consolidation-agent", "sales-data-extraction-agent"],
  "termes-de-recherche": ["marketing-china-ecommerce-operator", "marketing-social-media-strategist", "paid-media-programmatic-buyer"],
  "trier-ticket": ["specialized-fedramp-rmf-compliance"],
};

/** Les paires déjà refusées par Julien ou par le plan 29 : la règle n'en rend aucune. */
const REFUSEES: Record<string, string[]> = {
  // Annexe F, les retraits du rattachement final.
  "candidat-depuis-mail": ["hr-onboarding"],
  "candidatures-poste": ["hr-onboarding"],
  "fiche-avant-entretien": ["hr-onboarding"],
  "postes-ouverts": ["hr-onboarding"],
  "creer-page": ["engineering-cms-developer"],
  "envoyer-a-signer": ["legal-document-review"],
  "preparer-signature": ["legal-document-review"],
  "relancer-signature": ["legal-document-review"],
  "pages-a-retravailler": ["marketing-aeo-foundations", "marketing-agentic-search-optimizer"],
  "rapport-positions": ["marketing-agentic-search-optimizer"],
  "rediger-article": ["engineering-cms-developer", "marketing-aeo-foundations", "marketing-agentic-search-optimizer", "marketing-multi-platform-publisher"],
  "rediger-post": ["marketing-multi-platform-publisher"],
  "relancer-impaye": ["accounts-payable-agent", "chief-financial-officer"],
  "repondre-litige": ["chief-financial-officer", "retail-customer-returns"],
  "tache-depuis-mail": ["project-management-meeting-notes-specialist"],
  // Une règle de leurs garde-fous contredit la consigne (W14, W15, W16, W18, W19) ; pour les annonces, l'annexe F aussi.
  "pieces-manquantes": ["healthcare-customer-service", "medical-billing-coding-specialist"],
  "decliner-contenu": ["healthcare-marketing-compliance", "real-estate-buyer-seller"],
  "rediger-annonces": ["healthcare-marketing-compliance", "legal-client-intake", "paid-media-paid-social-strategist", "real-estate-buyer-seller"],
  "completer-page": [
    "legal-document-review", "support-legal-compliance-checker", "healthcare-marketing-compliance", "healthcare-clinical-evidence-agent", "healthcare-innovation-strategist",
    "healthcare-sovereign-health-systems-agent",
  ],
  "noter-echange": ["legal-client-intake"],
  "creer-affaire": ["legal-client-intake"],
  "ticket-depuis-mail": ["healthcare-customer-service"],
  "avis-a-traiter": ["healthcare-customer-service"],
  // Annexe B : la définition du spécialiste ne parle pas de ce travail ; l'annexe F en ajoute deux.
  "trier-ticket": ["identity-graph-operator", "specialized-model-qa"],
  "commenter-ticket": ["identity-graph-operator", "specialized-model-qa"],
  "resume-pr": ["identity-graph-operator", "specialized-model-qa"],
  "repondre-prospect": ["real-estate-buyer-seller", "legal-client-intake", "sales-account-strategist", "loan-officer-assistant"],
  "relancer-prospect": ["real-estate-buyer-seller"],
  "point-mensuel": ["finance-tax-strategist"],
  "alerte-budget-publicite": ["paid-media-search-query-analyst", "paid-media-tracking-specialist"],
  "resume-page": ["hr-onboarding"],
  "rediger-document": ["hr-onboarding"],
  "point-avancement": ["project-management-jira-workflow-steward"],
  "resultats-campagnes": ["customer-success-manager"],
  "taches-compte-rendu": ["design-ui-designer", "design-ui-finish-gate-reviewer", "specialized-workflow-architect"],
};

describe("la règle des métiers, calculée sur les workflows livrés", () => {
  it("rend chaque paire d'aujourd'hui : aucun spécialiste ne perd un workflow", () => {
    const ws = tous();
    expect(ws.reduce((n, w) => n + w.specialistes.length, 0)).toBe(WORKFLOWS.size);
    expect(perdues(ws, definition())).toEqual([]);
  });

  it("échoue dès qu'un métier nécessaire manque, au spécialiste comme au workflow", () => {
    const d = structuredClone(definition());
    d.specialistes.find((s) => s.id === "real-estate-buyer-seller")!.metiers = ["vente"];
    expect(perdues(tous(), d).sort()).toEqual(["compte-rendu-visite", "echeances-mandats"].map((n) => `real-estate-buyer-seller.${n}`));

    const ws = tous();
    const w = ws.find((x) => x.nom === "repondre-litige")!;
    w.metiers = w.metiers.filter((m) => m !== "comptabilite_finance");
    expect(perdues(ws, definition())).toContain("finance-bookkeeper-controller.repondre-litige");

    // Sans aucun métier, un spécialiste perd tout ce qu'il a.
    for (const s of new Set(tous().flatMap((x) => x.specialistes))) {
      const sans = { ...definition(), specialistes: definition().specialistes.map((x) => (x.id === s ? { ...x, metiers: [] } : x)) };
      const siennes = tous().filter((x) => x.specialistes.includes(s));
      expect(perdues(siennes, sans), s).toEqual(siennes.map((x) => `${s}.${x.nom}`));
    }
  });

  it("ne rend aucune paire déjà refusée", () => {
    const parNom = new Map(tous().map((w) => [w.nom, w]));
    for (const [nom, refuses] of [...Object.entries(REFUSEES), ...Object.entries(ECARTEES), ...Object.entries(TRIEES)]) {
      const r = rendus(parNom.get(nom)!, definition());
      for (const s of refuses) expect(r, `${s}.${nom}`).not.toContain(s);
    }
  });

  it("chaque `sauf` sert : sans lui, la règle rendrait la paire ; il ne contredit jamais la liste des spécialistes", () => {
    for (const w of tous()) {
      const r = rendus({ ...w, sauf: [] }, definition());
      for (const s of w.sauf) {
        expect(r, `${s}.${w.nom}`).toContain(s);
        expect(w.specialistes, `${s}.${w.nom}`).not.toContain(s);
      }
    }
  });
});

describe("les métiers d'un workflow, au chargement", () => {
  const entree = (): Json => structuredClone((PARTAGES as Json[])[0]);
  const fichier = (): Json => structuredClone((FICHIERS["finance-bookkeeper-controller"] as Json[])[0]);

  it("un métier inconnu, repris ou absent, un spécialiste inconnu ou repris dans `sauf` : refusés, dans les deux sortes de fichiers", () => {
    const refus: [Json, RegExp][] = [
      [{ metiers: ["plomberie"] }, /plomberie : métier inconnu/],
      [{ metiers: ["constructor"] }, /constructor : métier inconnu/],
      [{ metiers: ["vente", "vente"] }, /métiers invalides/],
      [{ metiers: [] }, /métiers invalides/],
      [{ metiers: "vente" }, /métiers invalides/],
      [{ sauf: ["specialiste-inconnu"] }, /specialiste-inconnu : spécialiste inconnu/],
      [{ sauf: ["sales-coach", "sales-coach"] }, /sauf invalide/],
      [{ sauf: "sales-coach" }, /sauf invalide/],
    ];
    expect(() => charger({}, [entree()])).not.toThrow();
    expect(() => lireFichier("finance-bookkeeper-controller", [fichier()])).not.toThrow();
    for (const [change, message] of refus) {
      expect(() => charger({}, [{ ...entree(), ...change }]), JSON.stringify(change)).toThrow(message);
      expect(() => lireFichier("finance-bookkeeper-controller", [{ ...fichier(), ...change }]), JSON.stringify(change)).toThrow(message);
    }
    for (const cle of ["metiers", "sauf"]) {
      const [e, f] = [entree(), fichier()];
      delete e[cle];
      delete f[cle];
      expect(() => charger({}, [e]), cle).toThrow(WorkflowInvalide);
      expect(() => lireFichier("finance-bookkeeper-controller", [f]), cle).toThrow(WorkflowInvalide);
    }
  });

  it("ne changent rien à l'offre ni au graphe : d'autres métiers donnent les mêmes copies, et aucun graphe ne les porte", () => {
    const autres = charger(
      { "finance-bookkeeper-controller": [{ ...fichier(), metiers: ["sante"], sauf: ["finance-bookkeeper-controller"] }] },
      (structuredClone(PARTAGES) as Json[]).map((x) => ({ ...x, metiers: ["sante"], sauf: x.specialistes })),
    );
    expect([...autres.keys()]).toEqual([...WORKFLOWS.keys()]);
    for (const s of [undefined, ...definition().specialistes.map((x) => x.id)]) expect(autres.offerts(s), s).toEqual(WORKFLOWS.offerts(s));
    for (const g of WORKFLOWS.values()) for (const cle of ["metiers", "sauf"]) expect(g, g.id).not.toHaveProperty(cle);
  });
});
