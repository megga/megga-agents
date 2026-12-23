// L'équipe proposée par le Portrait (écran 7 de l'onboarding K, lot O5b), en fonctions pures : le vecteur bge-m3 du métier
// dit par le titulaire, comparé aux vecteurs précalculés du catalogue (commun/specialistes-vecteurs.ts), retient une trentaine
// de candidats ; le modèle léger en garde ensuite de 0 à 3 (consignes.ts, relecture.ts). Sans modèle (passerelle en panne,
// budget du Portrait épuisé), `repli` garde les plus nets ; sans métier, `equipeParOutils` part des outils cochés.
//
// Ce qui n'est jamais proposé (réponse 2 de Julien, 20.12.2026), et reste dans « Ajouter » : les jeux vidéo
// (game-development, 21), l'informatique spatiale (spatial-computing, 6), et la part de l'ingénierie qui suppose une équipe
// de développement. Une PME ne les demande pas en décrivant son travail ; proposés, ils prendraient la place d'un spécialiste
// utile (un catalogue de 66 spécialistes en ingénierie tire le classement vers lui). Sur les 66 de engineering, 7 restent
// proposables, parce qu'ils servent une petite entreprise sans développeur :
//   engineering-cms-developer, engineering-wordpress-performance, engineering-wordpress-shopping-cart,
//   engineering-drupal-performance, engineering-drupal-shopping-cart (le site ou la boutique de l'entreprise),
//   engineering-it-service-manager (l'informatique d'une entreprise qui tourne),
//   engineering-electrical-engineer (un bureau d'études ou une entreprise d'électricité).
// Les 59 autres sont écartés, par famille de raison :
//   - construire du logiciel : architecture, serveur, écrans, applis mobiles ou d'ordinateur, prototypes, revue de code,
//     Git, langages et cadres précis (Rust, WebAssembly, Filament, OrgScript, ServiceNow, WeChat, Feishu, GaussDB), outils
//     de développeurs, documentation technique, compilation de documents, moteur PDF, multilingue logiciel ;
//   - faire tourner une plateforme : DevOps, SRE, plateforme, réseau (et en Chine), bases de données, coûts du cloud,
//     incidents techniques, identités et accès, vie privée dans le code, temps réel, vidéo en ligne, objets connectés,
//     logiciel embarqué, paiements en ligne à intégrer, tri de CV à valider ;
//   - bâtir de l'IA : ingénierie IA, affinage de modèles, recherche documentaire IA, consignes, graphes de connaissances,
//     données pour l'IA, agents multiples, voix, optimisation automatique, tri de mails à grande échelle, visualisation par
//     code, moteur de recherche interne, accessibilité ou normes de sites publics américains.
// Les seuils sont calibrés sur le jeu d'essai avec les vrais vecteurs (test/portrait-metiers.test.ts, 20.12.2026). Rappel
// moyen des attendus parmi les candidats, sur 38 métiers : 0,693 avec les valeurs de l'étude et les premiers vecteurs
// (français et description anglaise) ; 0,816 avec ces vecteurs et 20 candidats ; puis, avec les vecteurs du français et du
// seul nom anglais (outils/vecteurs-catalogue.mjs, recette 2), 0,829 à 20 candidats et 0,912 à 30 (allemand 0,833, italien
// 0,917, textes longs 0,667, mot seul 1,0), contre 0,855 pour les premiers vecteurs à 30 et 0,890 pour le meilleur des deux.
// Le levier est le nombre de candidats : le bon spécialiste d'une PME arrive souvent entre la 10e et la 30e place, et le
// modèle léger, qui lit la liste, fait le tri.

import { definition, type Definition } from "../../../commun/specialistes";
import { cosinus, normer, vecteursCatalogue } from "../../../commun/specialistes-vecteurs";

export type Candidat = { id: string; score: number };

/** Le cosinus au-dessous duquel un spécialiste n'est pas candidat (le seuil d'usage de bge-m3, sens.ts). */
export const SEUIL = 0.4;
/**
 * Le même pour un métier bref. L'étude le montait (0,45), le jeu dit l'inverse : un mot seul (« Comptable », « Avocate »)
 * reste sous 0,60 même avec le bon spécialiste, et un métier hors catalogue (« Fleuriste », « Malermeister ») sous 0,40 ; à
 * 0,45, le rappel d'un mot seul tombe de 1,0 à 0,5.
 */
export const SEUIL_BREF = 0.4;
/**
 * 30 candidats : rappel 0,759 à 12, 0,829 à 20, 0,912 à 30, 0,934 à 40. Au-delà de 30, le gain ne vaut plus une liste plus
 * longue à lire pour le modèle (un métier hors catalogue en a déjà 22 en moyenne).
 */
export const CANDIDATS_MAX = 30;
/**
 * Le bonus d'une famille d'applications du spécialiste qui contient un outil coché, et son plafond : de quoi départager deux
 * voisins, pas plus. À 0,05, Instagram coché faisait monter tous les spécialistes des réseaux et chassait de la liste le
 * comptable et le service client d'une boulangerie (rappel 0,33 au lieu de 1). Avec les vecteurs actuels : 0,811 à 0,05 contre
 * 0,829 à 0,02 pour 20 candidats ; à 30, le bonus ne change plus le rappel et gagne deux cas couverts au repli.
 */
export const BONUS_FAMILLE = 0.02;
export const BONUS_MAX = 0.04;
/** Les trois lignes de l'écran ; jamais complétées pour remplir. */
export const EQUIPE_MAX = 3;
/**
 * Sans modèle : un candidat retenu doit être net (seuil) et proche du premier (écart). Sur le jeu, 0,60 et 0,02 gardent un
 * attendu dans 86 % des cas, pour 20 métiers couverts sur 38, et proposent quelqu'un à 2 métiers hors catalogue sur 8 ;
 * l'étude (0,45 et 0,08) en gardait 37 % et proposait quelqu'un à quatre métiers hors catalogue. Plus haut, la justesse monte
 * peu et les cas couverts fondent (0,65 : 88 % sur 7 métiers). Mieux vaut une équipe vide qu'un spécialiste au hasard.
 */
export const REPLI_SEUIL = 0.6;
export const REPLI_ECART = 0.02;
/** Un métier bref : moins de 20 caractères, ou moins de 3 mots. */
const BREF_CARACTERES = 20;
const BREF_MOTS = 3;

export const CATEGORIES_EXCLUES: readonly string[] = ["game-development", "spatial-computing"];

/** Les spécialistes d'ingénierie jamais proposés (la liste justifiée en tête du fichier). */
export const INGENIERIE_EXCLUE: readonly string[] = [
  "engineering-ai-data-remediation-engineer",
  "engineering-ai-engineer",
  "engineering-api-platform-engineer",
  "engineering-ats-validator-architect",
  "engineering-autonomous-optimization-architect",
  "engineering-backend-architect",
  "engineering-china-network-engineer",
  "engineering-code-reviewer",
  "engineering-codebase-onboarding-engineer",
  "engineering-data-engineer",
  "engineering-data-visualization-engineer",
  "engineering-database-optimizer",
  "engineering-database-reliability-engineer",
  "engineering-desktop-app-engineer",
  "engineering-developer-tooling-engineer",
  "engineering-devops-automator",
  "engineering-email-intelligence-engineer",
  "engineering-embedded-firmware-engineer",
  "engineering-feishu-integration-developer",
  "engineering-filament-optimization-specialist",
  "engineering-finops-engineer",
  "engineering-frontend-developer",
  "engineering-gaussdb-expert",
  "engineering-git-workflow-master",
  "engineering-i18n-engineer",
  "engineering-identity-access-engineer",
  "engineering-incident-response-commander",
  "engineering-iot-fleet-engineer",
  "engineering-knowledge-graph-engineer",
  "engineering-llm-post-training-engineer",
  "engineering-minimal-change-engineer",
  "engineering-mobile-app-builder",
  "engineering-mobile-release-engineer",
  "engineering-multi-agent-systems-architect",
  "engineering-network-engineer",
  "engineering-orgscript-engineer",
  "engineering-payments-billing-engineer",
  "engineering-pdf-engine-architect",
  "engineering-platform-engineer",
  "engineering-privacy-engineer",
  "engineering-prompt-engineer",
  "engineering-rag-pipeline-engineer",
  "engineering-rapid-prototyper",
  "engineering-realtime-collaboration-engineer",
  "engineering-rust-refactoring-specialist",
  "engineering-search-relevance-engineer",
  "engineering-section-508-specialist",
  "engineering-senior-developer",
  "engineering-servicenow-developer-mentor",
  "engineering-software-architect",
  "engineering-solidity-smart-contract-engineer",
  "engineering-sre",
  "engineering-technical-writer",
  "engineering-universal-document-compiler",
  "engineering-uswds-developer",
  "engineering-video-streaming-engineer",
  "engineering-voice-ai-integration-engineer",
  "engineering-webassembly-engineer",
  "engineering-wechat-mini-program-developer",
];
const EXCLUS = new Set(INGENIERIE_EXCLUE);

/** Un spécialiste que le Portrait peut proposer (les autres restent dans « Ajouter »). */
export function proposable(d: Definition, id: string): boolean {
  const s = d.specialistes.find((x) => x.id === id);
  return !!s && !CATEGORIES_EXCLUES.includes(s.categorie) && !EXCLUS.has(id);
}

/** Les outils cochés, relus : des identifiants du catalogue des intégrations, sans doublon. */
const outilsLus = (outils: readonly string[]) => new Set(outils.filter((o) => typeof o === "string" && /^[a-z0-9_]{1,60}$/.test(o)));

/** Le bonus d'un spécialiste : BONUS_FAMILLE par famille qui contient un outil coché, BONUS_MAX au plus. */
export function bonus(d: Definition, familles: readonly string[], outils: ReadonlySet<string>): number {
  if (!outils.size) return 0;
  const n = familles.filter((f) => (d.familles[f] ?? []).some((a) => outils.has(a))).length;
  return Math.min(BONUS_MAX, n * BONUS_FAMILLE);
}

/** Un métier bref (« plombier ») : moins de 20 caractères ou moins de 3 mots. */
export function estBref(travail: string): boolean {
  const t = (travail ?? "").trim();
  return [...t].length < BREF_CARACTERES || t.split(/\s+/u).filter(Boolean).length < BREF_MOTS;
}

/**
 * Les candidats d'un métier : au plus CANDIDATS_MAX, score = cosinus + bonus des outils, au-dessus du seuil (SEUIL, ou SEUIL_BREF si bref), les
 * catégories et spécialistes exclus retirés, du meilleur au moins bon (à score égal, l'ordre des identifiants). Aucun tant
 * que les vecteurs du catalogue ne sont pas calculés. `o.vecteurs` remplace ceux du catalogue (essais).
 */
export function candidats(
  vecteurMetier: Float32Array | number[],
  outils: string[],
  o: { bref?: boolean; vecteurs?: ReadonlyMap<string, ArrayLike<number>> } = {},
): Candidat[] {
  const catalogue = o.vecteurs ?? vecteursCatalogue();
  if (!catalogue || !vecteurMetier?.length) return [];
  const d = definition();
  const q = normer(vecteurMetier);
  const coches = outilsLus(outils);
  const seuil = o.bref ? SEUIL_BREF : SEUIL;
  const liste: Candidat[] = [];
  for (const s of d.specialistes) {
    const v = catalogue.get(s.id);
    if (!v || !proposable(d, s.id)) continue;
    const score = cosinus(q, v) + bonus(d, s.familles_applications, coches);
    if (Number.isFinite(score) && score >= seuil) liste.push({ id: s.id, score });
  }
  return liste.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, CANDIDATS_MAX);
}

/**
 * Métier vide, outils cochés : au plus 3 spécialistes dont les familles couvrent le plus d'outils, choisis l'un après l'autre
 * sur les outils pas encore couverts (deux spécialistes qui couvrent les mêmes outils ne disent rien de plus). À couverture
 * égale, celui qui a le moins de familles (le plus précis), puis l'ordre du catalogue.
 */
export function equipeParOutils(outils: string[]): string[] {
  const d = definition();
  const coches = outilsLus(outils);
  if (!coches.size) return [];
  const couverts = (familles: readonly string[]) => new Set(familles.flatMap((f) => (d.familles[f] ?? []).filter((a) => coches.has(a))));
  const pool = d.specialistes.filter((s) => proposable(d, s.id)).map((s, rang) => ({ id: s.id, rang, nf: s.familles_applications.length, outils: couverts(s.familles_applications) }));
  const restants = new Set(coches);
  const equipe: string[] = [];
  while (equipe.length < EQUIPE_MAX) {
    let meilleur: (typeof pool)[number] | null = null;
    let gain = 0;
    for (const p of pool) {
      if (equipe.includes(p.id)) continue;
      const g = [...p.outils].filter((a) => restants.has(a)).length;
      if (g > gain || (g === gain && g > 0 && meilleur && (p.nf < meilleur.nf || (p.nf === meilleur.nf && p.rang < meilleur.rang)))) {
        meilleur = p;
        gain = g;
      }
    }
    if (!meilleur || !gain) break;
    equipe.push(meilleur.id);
    for (const a of meilleur.outils) restants.delete(a);
  }
  return equipe;
}

/** Sans modèle : au plus 3 candidats, chacun d'au moins REPLI_SEUIL et à moins de REPLI_ECART du premier. */
export function repli(liste: Candidat[]): string[] {
  const tries = [...liste].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  if (!tries.length) return [];
  const premier = tries[0].score;
  return tries
    .filter((c) => c.score >= REPLI_SEUIL && premier - c.score < REPLI_ECART)
    .slice(0, EQUIPE_MAX)
    .map((c) => c.id);
}
