// Les workflows des spécialistes (plan 26, sous-lot W0) : de la donnée, jamais du code. Un fichier par spécialiste, à côté
// du catalogue (atelier/gabarits/catalogue/_workflows/<spécialiste>.json), qui contient la liste de ses workflows, et les
// workflows partagés entre plusieurs spécialistes (sous-lot W2, recopiés sous chacun), un fichier par famille d'applications
// (_workflows/_partages/<famille>.json, plan 29, S4). Écrits et relus par MEGGA, livrés avec le code : jamais le texte d'un
// fournisseur ni d'un modèle, jamais enregistrés à la volée.
//
// La forme est le format JSON de workflows dynamiques repris d'un framework libre, réduit à six entrées : « mapping » (une correspondance),
// « tool » (un outil du clone, ou un geste d'une famille d'applications, sous-lot W1 : commun/gestes.ts), « agent » (la rédaction, ou
// l'extraction vers un schéma déclaré, sous-lot W1, par la passerelle), « conditional » (un seul niveau), et depuis le
// sous-lot W4 « foreach » (une boucle d'un seul niveau sur une liste, BOUCLE_MAX éléments au plus) et « calcul » (une
// opération d'une liste fermée, OPERATIONS). Ni workflow imbriqué, ni attente datée ; ETAPES_MAX étapes au plus. Ce fichier
// ne fait que les lire et les vérifier : un graphe invalide est refusé, jamais réparé.
//
// La boucle (W4) : { "type": "foreach", "id", "max", "items", "steps" }. « items » est une liste de l'entrée (un champ
// « array » d'objets plats) ou le champ liste d'une extraction ; « max » (1 à BOUCLE_MAX) est déclaré, au moins aussi grand
// que le « maxItems » de la liste (sinon le graphe est refusé), et une liste plus longue fait échouer le workflow, jamais
// tronquée. Son corps : des correspondances, des outils, des agents et des calculs,
// jamais une condition ni une autre boucle ; un outil qui peut se mettre en pause n'en est que la dernière étape. Dans le
// corps, « ${element.x} » ou « { "element": true, "path": "x" } » lit l'élément courant : il est souillé si la liste l'est.
// Les étapes du corps ne se lisent pas hors de la boucle : la boucle rend « elements » (le résultat de la dernière étape du
// corps, pour chaque élément) et « nombre ». Ses agents comptent « max » fois dans les crédits demandés au lancement.
//
// Le calcul (W4) : { "type": "calcul", "id", "op", "args" }, qui rend « valeur ». Chaque argument est une constante
// (« const »), l'entrée, une étape d'avant, l'élément d'une boucle ou l'horloge (« horloge » : « aujourdhui », la date du
// jour dans le fuseau du titulaire, ou « maintenant »). La valeur est souillée si l'un de ses arguments l'est : une date
// tirée de l'horloge et de constantes ne l'est pas, et peut remplir « debut » ou « fin » ; un montant ou une date tirés
// d'un contenu lu le restent. Seule exception, l'agenda du chevauchement : il ne peut qu'arrêter le workflow, sa valeur
// n'en garde rien.
//
// Ce qu'un outil lit (un mail, l'agenda, la réponse d'un outil tiers) est écrit par d'autres : ce qui en vient est « souillé », jusqu'au bout du graphe. Il
// n'alimente que des clés de texte libre (TEXTE_LIBRE), jamais un identifiant ni une date, et ne décide jamais d'une condition.
// Seule exception (W1) : un champ déclaré « format: email » (de l'entrée ou d'une extraction) peut remplir une autre clé, et
// l'interprète vérifie à l'exécution que l'adresse est celle du titulaire ou d'une personne qu'il a confirmée. Une clé peut aussi
// recevoir l'adresse du titulaire lui-même (« { "titulaire": "courriel" } », W2), lue de son compte par l'interprète : jamais
// une adresse choisie par le modèle.
//
// Une seule porte vers les outils : une étape « tool » (outil du clone ou geste) suit toujours directement une correspondance,
// la seule étape qui contrôle à l'exécution ce qu'un contenu reçu remplit. Dans une branche, l'outil reçoit ce que la
// condition a reçu : l'étape d'avant la condition est alors une correspondance. Un outil en tête du graphe, après un agent
// (une extraction comprise) ou après une condition est refusé au chargement.
//
// La clé « pieces » (les pièces jointes d'un mail, W4 : des numéros de documents du titulaire, PIECES_MAX au plus) n'est
// permise que dans la correspondance juste avant « clone_envoyer_mail », et ne vient que de l'entrée ou d'une constante du
// graphe : jamais d'une étape, d'un gabarit ni d'un élément de boucle. L'interprète
// refuse aussi l'entrée d'un workflow que le titulaire n'a pas lancé, et propose toujours un mail qui en porte.
//
// Ils sont exécutés par un seul interprète, dans l'instance du titulaire (src/titulaire/workflows.ts).

import relanceFacture from "../../atelier/gabarits/catalogue/_workflows/finance-bookkeeper-controller.json";
import clone from "../../atelier/gabarits/catalogue/_workflows/_partages/clone.json";
import publicite from "../../atelier/gabarits/catalogue/_workflows/_partages/publicite.json";
import support_client from "../../atelier/gabarits/catalogue/_workflows/_partages/support_client.json";
import reseaux_sociaux from "../../atelier/gabarits/catalogue/_workflows/_partages/reseaux_sociaux.json";
import crm from "../../atelier/gabarits/catalogue/_workflows/_partages/crm.json";
import comptabilite from "../../atelier/gabarits/catalogue/_workflows/_partages/comptabilite.json";
import facturation_paiement from "../../atelier/gabarits/catalogue/_workflows/_partages/facturation_paiement.json";
import analytique from "../../atelier/gabarits/catalogue/_workflows/_partages/analytique.json";
import emailing from "../../atelier/gabarits/catalogue/_workflows/_partages/emailing.json";
import gestion_projet from "../../atelier/gabarits/catalogue/_workflows/_partages/gestion_projet.json";
import messagerie_equipe from "../../atelier/gabarits/catalogue/_workflows/_partages/messagerie_equipe.json";
import documents_notes from "../../atelier/gabarits/catalogue/_workflows/_partages/documents_notes.json";
import referencement from "../../atelier/gabarits/catalogue/_workflows/_partages/referencement.json";
import formulaires_enquetes from "../../atelier/gabarits/catalogue/_workflows/_partages/formulaires_enquetes.json";
import rh_recrutement from "../../atelier/gabarits/catalogue/_workflows/_partages/rh_recrutement.json";
import ecommerce from "../../atelier/gabarits/catalogue/_workflows/_partages/ecommerce.json";
import developpement from "../../atelier/gabarits/catalogue/_workflows/_partages/developpement.json";
import signature_contrats from "../../atelier/gabarits/catalogue/_workflows/_partages/signature_contrats.json";
import site_web from "../../atelier/gabarits/catalogue/_workflows/_partages/site_web.json";
import tableurs_bases from "../../atelier/gabarits/catalogue/_workflows/_partages/tableurs_bases.json";
import suivi_temps from "../../atelier/gabarits/catalogue/_workflows/_partages/suivi_temps.json";
import avis_clients from "../../atelier/gabarits/catalogue/_workflows/_partages/avis_clients.json";
import { champsControles } from "./ecritures";
import { CHAMP_APPLICATION, CHAMP_FICHE, gesteDe, estGeste, GESTES_DU_TITULAIRE, GESTES_FICHES, PREFIXE_GESTE, TEXTE_LIBRE } from "./gestes";
import { definition, specialiste } from "./specialistes";

/**
 * Les champs du geste que l'étape suivante appelle directement (jamais dans une branche) et qu'une valeur lue peut remplir
 * (« lus », W3) : un geste « engager », toujours proposé, la valeur montrée dans l'aperçu.
 */
export function lusDe(suivante: unknown): readonly string[] {
  if (!suivante || typeof suivante !== "object" || (suivante as { type?: unknown }).type !== "tool") return [];
  return gesteDe((suivante as { toolId?: unknown }).toolId)?.geste.lus ?? [];
}

/** Les outils du clone qu'un workflow peut appeler, par leur nom (« clone_<nom> » dans le graphe) ; chacun passe par le sas. */
export const OUTILS_WORKFLOW = ["chercher_mails", "lire_mail", "envoyer_mail", "archiver_mail", "creer_evenement", "voir_agenda"] as const;
/**
 * Les agents qu'un workflow peut appeler, par la passerelle, sans aucun outil : la rédaction, et l'extraction (W1), qui rend
 * un objet conforme au schéma que son étape déclare.
 */
export const AGENTS_WORKFLOW = ["redaction", "extraction"] as const;
/**
 * Les outils de la liste qui lisent un contenu écrit par d'autres : ce qu'ils rendent est souillé. Les mêmes que les lectures
 * externes du moteur (moteur.ts, LECTURES_EXTERNES) ; un essai vérifie qu'ils restent d'accord avec le genre des outils.
 */
export const LECTURES_WORKFLOW: readonly string[] = ["chercher_mails", "lire_mail", "voir_agenda"];
/** Une étape qui lit un contenu écrit par d'autres : un outil de lecture du clone, ou un geste que la table dit « lire » (W1). */
const lecture = (s: { type?: unknown; toolId?: unknown }): boolean =>
  s.type === "tool" && (LECTURES_WORKFLOW.some((o) => s.toolId === `clone_${o}`) || gesteDe(s.toolId)?.geste.genre === "lire");
/**
 * Une étape qui peut mettre le workflow en pause : tout outil qui n'est pas une lecture du clone (une action est proposée), et
 * tout geste, même pour lire (le sas décide de chaque outil tiers ; après un contenu reçu, il le propose). Les lectures du
 * clone partent toujours seules (moteur.ts, executerOutil) ; la rédaction et l'extraction ne s'arrêtent jamais en pause.
 */
const peutPause = (s: { type?: unknown; toolId?: unknown }): boolean =>
  s.type === "tool" && (estGeste(s.toolId) || !LECTURES_WORKFLOW.some((o) => s.toolId === `clone_${o}`));
/** Les clés de texte libre : les seules qu'un contenu lu peut remplir (définies avec les gestes, commun/gestes.ts). */
export { TEXTE_LIBRE };
export const ETAPES_MAX = 30;

/** Un identifiant de workflow (« <spécialiste>.<nom> ») ou d'étape : des minuscules et des chiffres, séparés par des traits d'union. */
const NOM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Une clé de correspondance ou d'entrée : un identifiant simple. */
const CLE = /^[a-z_][a-z0-9_]*$/;
/** Un chemin dans un résultat : des clés séparées par des points, jamais une clé du prototype. */
const CHEMIN = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
const nomSur = (v: unknown): v is string => typeof v === "string" && NOM.test(v) && !INTERDITS.has(v);
const cleSure = (v: unknown): v is string => typeof v === "string" && CLE.test(v) && !INTERDITS.has(v);
/** Une référence dans un gabarit : « ${initData.cle} » ou « ${stepResults.<étape>.<chemin>} ». */
const REFERENCE = /\$\{([^}]*)\}/g;
const TYPES_ENTREE = new Set(["string", "number", "integer", "boolean"]);
const GABARIT_MAX = 4000;
const CLES_MAX = 20;
/** Un champ texte d'une extraction, en signes au plus : son schéma le borne lui-même (maxLength), jamais au-delà. */
export const EXTRAIT_TEXTE_MAX = 2000;
/** Les éléments d'une boucle au plus (W4) : son « max » déclaré ne dépasse jamais ce nombre, une liste non plus. */
export const BOUCLE_MAX = 20;
/** Les champs d'un élément de liste au plus (une liste de l'entrée ou d'une extraction, W4). */
export const ELEMENT_CLES_MAX = 10;
/** Les pièces jointes d'un mail au plus (W4) : des numéros de documents du titulaire. */
export const PIECES_MAX = 3;
/** La clé des pièces jointes d'un mail : remplie seulement par l'entrée ou par une constante du graphe. */
export const CLE_PIECES = "pieces";
/** Les devises d'un montant (W4) : jamais converties, deux devises différentes font échouer le calcul. */
export const DEVISES = ["CHF", "EUR", "USD"] as const;
/**
 * Les opérations d'un calcul (W4), chacune avec ses arguments ; rien d'autre. Des nombres ; des montants (« { centimes,
 * devise } », en centimes entiers) ; des dates AAAA-MM-JJ ; des instants (ISO, avec leur fuseau) et des heures (HH:MM, dans
 * le fuseau du titulaire) ; le chevauchement d'un créneau et de l'agenda lu (voir_agenda), qui arrête le workflow si le
 * créneau est pris.
 */
export const OPERATIONS = {
  addition: ["a", "b"],
  soustraction: ["a", "b"],
  multiplication: ["a", "b"],
  superieur: ["a", "b"],
  montant_addition: ["a", "b"],
  montant_soustraction: ["a", "b"],
  montant_fois: ["montant", "facteur"],
  date_plus_jours: ["date", "jours"],
  jours_entre: ["du", "au"],
  instant: ["date", "heure"],
  instant_plus_minutes: ["instant", "minutes"],
  chevauchement: ["debut", "fin", "agenda"],
  fiche_lue: ["reponse", "courriel"],
} as const satisfies Record<string, readonly string[]>;
export type Operation = keyof typeof OPERATIONS;
/** Les arguments qui sont des montants : une source qui rend « { centimes, devise } », ou la paire de leurs sources. */
export const ARGS_MONTANT: Partial<Record<Operation, readonly string[]>> = { montant_addition: ["a", "b"], montant_soustraction: ["a", "b"], montant_fois: ["montant"] };
/** L'argument du chevauchement qui lit l'agenda : il ne peut qu'arrêter le workflow, la valeur du calcul n'en garde rien. */
export const ARG_AGENDA = "agenda";
/**
 * La fiche lue (W16) : l'argument qui relit la réponse coupée d'une recherche (« reponse ») ne souille pas l'identifiant que le
 * calcul en tire : il n'en garde qu'un identifiant à sa forme fermée, choisi par l'adresse exacte que le titulaire a tapée
 * (« courriel », de l'entrée seulement).
 */
export const ARG_REPONSE_FICHE = "reponse";

export type Valeur = string | number | boolean | null;
/**
 * Une source de correspondance : un gabarit, une valeur de l'entrée, une valeur rendue par une étape d'avant, ou l'adresse du
 * titulaire lui-même (W2), lue de son compte.
 */
export type Source =
  | { template: string }
  | { initData: true; path: string }
  | { step: string; path: string }
  | { titulaire: "courriel" }
  // W4 : l'élément courant d'une boucle (dans son corps seulement), et une constante du graphe.
  | { element: true; path: string }
  | { const: Valeur | Valeur[] };
/** Un argument d'un calcul (W4) : une constante, l'entrée, une étape d'avant, l'élément d'une boucle, ou l'horloge. */
export type Operande = { const: Valeur } | { initData: true; path: string } | { step: string; path: string } | { element: true; path: string } | { horloge: "aujourdhui" | "maintenant" };
/** Un argument montant : une source qui rend « { centimes, devise } », ou la paire de leurs sources. */
export type OperandeMontant = Operande | { centimes: Operande; devise: Operande };
export type Predicat =
  | { op: "in"; value: { path: string }; set: Valeur[] }
  | { op: "eq" | "ne"; value: { path: string }; equals: Valeur }
  | { op: "exists"; value: { path: string } };

export type Correspondance = { type: "mapping"; id: string; mapConfig: string };
/**
 * `corps` (lot du corps, choix de Julien du 14.12.2026) : la recherche de mails du clone, et elle seule, rend alors le corps du
 * premier mail trouvé (4 000 signes) ; un booléen, déclaré par MEGGA dans le graphe, jamais tiré de l'entrée.
 */
export type EtapeOutil = { type: "tool"; id: string; toolId: string; corps?: boolean };
/** Un champ plat d'une extraction : un texte borné, un nombre, oui/non, une date (AAAA-MM-JJ) ou une adresse. */
export type ChampPlat = { type: "string"; maxLength: number } | { type: "string"; format: "date" | "email" } | { type: "number" } | { type: "boolean" };
/** Un élément de liste (W4) : un objet plat, ELEMENT_CLES_MAX champs au plus. */
export interface SchemaElement {
  type: "object";
  properties: Record<string, ChampPlat>;
  required?: string[];
}
/** Une liste d'objets plats (W4), BOUCLE_MAX éléments au plus : un seul champ liste par extraction. */
export type ChampListe = { type: "array"; maxItems: number; items: SchemaElement };
export type ChampExtrait = ChampPlat | ChampListe;
/** Le schéma qu'une étape d'extraction déclare : un objet plat (une liste d'objets plats au plus, W4), CLES_MAX champs au plus. */
export interface SchemaExtraction {
  type: "object";
  properties: Record<string, ChampExtrait>;
  required?: string[];
}
/**
 * Les arrêts qu'une rédaction peut déclarer (W6) : ce texte en tête du message, ou d'une ligne hors du message, finit le workflow
 * là, sans rien proposer ni envoyer (src/titulaire/workflows.ts, arretEcrit). Une liste fermée, écrite dans le code : un arrêt ne
 * fait que retirer des étapes, il n'ouvre jamais un droit.
 */
export const ARRETS_REDACTION = { ne_pas_envoyer: "Ne pas envoyer :" } as const;
export type ArretRedaction = keyof typeof ARRETS_REDACTION;
/** `schema` : seulement pour l'agent « extraction », et alors obligatoire. `arret` : seulement pour la rédaction (W6). */
export type EtapeAgent = { type: "agent"; id: string; agentId: string; schema?: SchemaExtraction; arret?: ArretRedaction };
/** Un calcul (W4) : une opération de la liste fermée, ses arguments nommés ; il rend « valeur ». */
export type EtapeCalcul = { type: "calcul"; id: string; op: Operation; args: Record<string, OperandeMontant> };
export type Condition = { type: "conditional"; id: string; steps: (EtapeOutil | EtapeAgent)[]; predicates: Predicat[] };
/** Une étape du corps d'une boucle : ni condition, ni boucle. */
export type EtapeCorps = Correspondance | EtapeOutil | EtapeAgent | EtapeCalcul;
/** Une boucle (W4) : un niveau, sur une liste de l'entrée ou d'une extraction, `max` éléments au plus. */
export type Boucle = { type: "foreach"; id: string; max: number; items: { initData: true; path: string } | { step: string; path: string }; steps: EtapeCorps[] };
export type Entree = Correspondance | EtapeOutil | EtapeAgent | Condition | EtapeCalcul | Boucle;
/**
 * Un champ de l'entrée : un scalaire, une liste de numéros (des pièces jointes), ou une liste d'objets plats (W4). Un scalaire
 * peut porter une description (W11), en anglais, écrite par MEGGA pour le modèle qui le remplit.
 */
export type ChampEntree =
  | { type: string; format?: "email"; description?: string }
  | { type: "array"; maxItems: number; items: { type: "integer" } }
  | { type: "array"; maxItems: number; items: SchemaElement };

export interface Graphe {
  id: string;
  description?: string;
  /**
   * `parLeTitulaire` (W6) : offert au titulaire seul, jamais à un agent spécialisé ni à une routine, et lancé seulement par sa
   * propre demande (reserveAuTitulaire, lanceur et lancer).
   */
  metadata: { specialiste: string; version: number; source: "MEGGA"; parLeTitulaire?: true };
  inputSchema: { type: "object"; properties: Record<string, ChampEntree>; required?: string[] };
  outputSchema: { type: "object" };
  graph: Entree[];
}

export class WorkflowInvalide extends Error {}

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const scalaire = (v: unknown): v is Valeur => v === null || ["string", "number", "boolean"].includes(typeof v);
/** Exactement ces clés (les facultatives peuvent manquer) : un champ de plus est refusé, jamais ignoré. */
const clesExactes = (o: Record<string, unknown>, requises: string[], facultatives: string[] = []) =>
  requises.every((k) => k in o) && Object.keys(o).every((k) => requises.includes(k) || facultatives.includes(k));
const cheminSur = (p: unknown): p is string => typeof p === "string" && CHEMIN.test(p) && !p.split(".").some((k) => INTERDITS.has(k));

/** La correspondance lue de son texte : chaque clé avec sa source. Le texte est vérifié au chargement, relu tel quel ensuite. */
export function correspondance(e: Correspondance): Record<string, Source> {
  return Object.assign(Object.create(null), JSON.parse(e.mapConfig)) as Record<string, Source>;
}

/**
 * Toutes les étapes d'un graphe, à plat : celles du premier niveau, celles de chaque branche d'une condition et celles du corps
 * de chaque boucle (W4). Les contrôles faits au lancement (droits, adresses, titulaire) les parcourent toutes : rien ne leur
 * échappe dans une branche ou dans une boucle.
 */
export const toutesLesEtapes = (g: Graphe): (Entree | EtapeCorps)[] =>
  g.graph.flatMap((e): (Entree | EtapeCorps)[] => (e.type === "conditional" || e.type === "foreach" ? [e, ...e.steps] : [e]));

/**
 * L'application nommée au lancement (P1, 13.12.2026) : le graphe déclare « application » dans son entrée, et aucune
 * correspondance ne pose cette clé. Le titulaire y nomme l'application des gestes de sa famille, en tapant son nom ; sans nom,
 * le défaut de la famille sert (plan 29, lot S1). lancer (src/titulaire/workflows.ts) la contrôle, la garde dans l'état, et le pont la lit à chaque
 * geste. Une correspondance qui pose « application » garde le choix étape par étape de W1, par une constante seulement :
 * verifier refuse qu'elle la tire de l'entrée.
 */
export function choixAuLancement(g: Graphe): boolean {
  return (
    Object.hasOwn(g.inputSchema.properties, CHAMP_APPLICATION) &&
    !toutesLesEtapes(g).some((e) => e.type === "mapping" && Object.hasOwn(correspondance(e), CHAMP_APPLICATION))
  );
}

/**
 * Le nombre d'étapes « agent » d'un graphe, conditions comprises : chacune (rédaction ou extraction) paie le poids d'un
 * brouillon. Celles du corps d'une boucle comptent « max » fois (W4) : les crédits sont demandés pour la liste la plus longue.
 */
export const redactionsDe = (g: Graphe): number =>
  g.graph.reduce(
    (n, e) =>
      n +
      (e.type === "agent" ? 1
      : e.type === "conditional" ? e.steps.filter((s) => s.type === "agent").length
      : e.type === "foreach" ? e.max * e.steps.filter((s) => s.type === "agent").length
      : 0),
    0,
  );

export type Reference = { initData: string } | { step: string; path: string } | { element: string } | { invalide: string };

/**
 * Une référence lue (le texte entre « ${ » et « } ») : l'entrée (une clé), une étape (son identifiant et le chemin dans son
 * résultat), ou un champ de l'élément courant d'une boucle (W4).
 */
export function lireReference(r: string): Reference {
  const init = /^initData\.([a-z_][a-z0-9_]*)$/.exec(r);
  if (init) return { initData: init[1] };
  const element = /^element\.([a-z_][a-z0-9_]*)$/.exec(r);
  if (element && !INTERDITS.has(element[1])) return { element: element[1] };
  const etape = /^stepResults\.([a-z0-9]+(?:-[a-z0-9]+)*)\.(.+)$/.exec(r);
  if (etape && cheminSur(etape[2])) return { step: etape[1], path: etape[2] };
  return { invalide: r };
}

/** Un gabarit rempli : chaque référence remplacée par le texte que `valeur` en donne. */
export const remplir = (gabarit: string, valeur: (r: Reference) => string): string => gabarit.replace(REFERENCE, (_, r: string) => valeur(lireReference(r)));

/** La référence à cette place du gabarit est seule dans un bloc balisé « <x>…</x> » (d'autres références peuvent l'y suivre). */
function dansUneBalise(gabarit: string, debut: number, longueur: number): boolean {
  const ouvre = /<([a-z_]+)>[^<>]*$/.exec(gabarit.slice(0, debut));
  return !!ouvre && new RegExp(`^[^<>]*</${ouvre[1]}>`).test(gabarit.slice(debut + longueur));
}

/** Un champ plat, vérifié : un texte borné, une date ou une adresse, un nombre, oui/non. */
const champPlat = (p: unknown): boolean =>
  objet(p) &&
  ((p.type === "string" && clesExactes(p, ["type", "maxLength"]) && Number.isInteger(p.maxLength) && (p.maxLength as number) >= 1 && (p.maxLength as number) <= EXTRAIT_TEXTE_MAX) ||
    (p.type === "string" && clesExactes(p, ["type", "format"]) && (p.format === "date" || p.format === "email")) ||
    ((p.type === "number" || p.type === "boolean") && clesExactes(p, ["type"])));

/** Un objet plat déclaré, vérifié : des champs nommés de l'un des types permis, `max` au plus, les requis en font partie. */
function objetPlatSur(s: unknown, max: number, champ: (p: unknown) => boolean = champPlat): boolean {
  if (!objet(s) || !clesExactes(s, ["type", "properties"], ["required"]) || s.type !== "object" || !objet(s.properties)) return false;
  const champs = Object.keys(s.properties);
  if (!champs.length || champs.length > max) return false;
  for (const k of champs) if (!cleSure(k) || !champ((s.properties as Record<string, unknown>)[k])) return false;
  return s.required === undefined || (Array.isArray(s.required) && s.required.every((k, i, l) => typeof k === "string" && champs.includes(k) && l.indexOf(k) === i));
}

/** Une liste d'objets plats (W4), vérifiée : BOUCLE_MAX éléments au plus, ELEMENT_CLES_MAX champs par élément. */
const listeSure = (p: unknown): boolean =>
  objet(p) &&
  p.type === "array" &&
  clesExactes(p, ["type", "maxItems", "items"]) &&
  Number.isInteger(p.maxItems) &&
  (p.maxItems as number) >= 1 &&
  (p.maxItems as number) <= BOUCLE_MAX &&
  objetPlatSur(p.items, ELEMENT_CLES_MAX);

/** Le schéma d'une extraction, vérifié : un objet plat, des champs nommés de l'un des types permis, chacun borné ; une liste au plus (W4). */
function schemaSur(s: unknown): boolean {
  if (!objetPlatSur(s, CLES_MAX, (p) => champPlat(p) || listeSure(p))) return false;
  return Object.values((s as { properties: Record<string, { type?: unknown }> }).properties).filter((p) => p.type === "array").length <= 1;
}

/** Le format déclaré d'un champ rendu par l'étape d'extraction `etape` de ce graphe (conditions et boucles comprises), s'il en a un. */
export function formatExtrait(g: Graphe, etape: string, champ: string): string | undefined {
  for (const s of toutesLesEtapes(g))
    if (s.id === etape) return s.type === "agent" && s.schema && Object.hasOwn(s.schema.properties, champ) ? (s.schema.properties[champ] as { format?: string }).format : undefined;
  return undefined;
}

/**
 * Le schéma d'un élément de la boucle `boucle` (W4) : celui de la liste de l'entrée, ou du champ liste de l'extraction, que
 * ses « items » nomment. Lu au chargement (verifier) et à l'exécution, pour le format d'un champ.
 */
export function schemaElements(g: Graphe, boucle: Boucle): SchemaElement | undefined {
  const it = boucle.items;
  if ("initData" in it) {
    const p = Object.hasOwn(g.inputSchema.properties, it.path) ? (g.inputSchema.properties[it.path] as { items?: { type?: string } }) : undefined;
    return p?.items?.type === "object" ? (p.items as SchemaElement) : undefined;
  }
  for (const s of toutesLesEtapes(g))
    if (s.id === it.step) {
      const p = s.type === "agent" && s.schema && Object.hasOwn(s.schema.properties, it.path) ? s.schema.properties[it.path] : undefined;
      return p?.type === "array" ? p.items : undefined;
    }
  return undefined;
}

/**
 * Les clés qui peuvent recevoir l'adresse du titulaire lui-même (« titulaire: courriel », W2), chacune avec l'outil du clone
 * qui doit suivre la correspondance : le destinataire d'un mail seulement (« avec », les invités d'un événement, attend une liste).
 */
const CLES_DU_TITULAIRE: Record<string, string> = { a: "clone_envoyer_mail" };

/** Un graphe accepté, ou une erreur qui dit pourquoi. Rien n'est jamais réparé. */
export function verifier(g: unknown): Graphe {
  const refus = (m: string): never => {
    throw new WorkflowInvalide(m);
  };
  if (!objet(g)) return refus("workflow : un objet attendu");
  const id = typeof g.id === "string" ? g.id : "?";
  if (!clesExactes(g, ["id", "metadata", "inputSchema", "outputSchema", "graph"], ["description"])) refus(`${id} : champs invalides`);
  const meta = g.metadata;
  if (
    !objet(meta) || !clesExactes(meta, ["specialiste", "version", "source"], ["parLeTitulaire"]) || meta.source !== "MEGGA" || typeof meta.specialiste !== "string" ||
    !Number.isInteger(meta.version) || (meta.version as number) < 1 || (meta.parLeTitulaire !== undefined && meta.parLeTitulaire !== true)
  )
    refus(`${id} : métadonnées invalides`);
  const spec = (meta as { specialiste: string }).specialiste;
  // L'identifiant porte son spécialiste : « <spécialiste>.<nom> ».
  if (!id.startsWith(`${spec}.`) || !nomSur(spec) || !nomSur(id.slice(spec.length + 1))) refus(`${id} : identifiant invalide`);
  if (g.description !== undefined && (typeof g.description !== "string" || g.description.length > 500)) refus(`${id} : description invalide`);

  // L'entrée : des champs simples, nommés ; ceux qui sont requis en font partie. Depuis W4, une liste aussi : de numéros (des
  // pièces jointes) ou d'objets plats (ce qu'une boucle parcourt).
  const ent = g.inputSchema;
  if (!objet(ent) || !clesExactes(ent, ["type", "properties"], ["required"]) || ent.type !== "object" || !objet(ent.properties)) return refus(`${id} : entrée invalide`);
  const champs = Object.keys(ent.properties);
  if (champs.length > CLES_MAX || champs.some((k) => !cleSure(k) || !objet((ent.properties as Record<string, unknown>)[k])))
    refus(`${id} : entrée invalide`);
  const props = ent.properties as Record<string, Record<string, unknown>>;
  for (const k of champs) {
    const p = props[k];
    // Un champ d'adresse le dit (« format: email ») : vérifié au lancement, avant toute rédaction payée. Une description (W11) :
    // un texte de MEGGA, 300 signes au plus, que le lanceur montre au modèle.
    const ok =
      (clesExactes(p, ["type"], ["format", "description"]) &&
        TYPES_ENTREE.has(String(p.type)) &&
        (p.format === undefined || (p.format === "email" && p.type === "string")) &&
        (p.description === undefined || (typeof p.description === "string" && p.description.trim() !== "" && p.description.length <= 300))) ||
      (p.type === "array" && clesExactes(p, ["type", "maxItems", "items"]) && Number.isInteger(p.maxItems) && (p.maxItems as number) >= 1 && (p.maxItems as number) <= BOUCLE_MAX && objet(p.items) && clesExactes(p.items, ["type"]) && p.items.type === "integer") ||
      listeSure(p);
    if (!ok) refus(`${id} : entrée « ${k} » invalide`);
  }
  /** Un champ liste de l'entrée (W4) : il ne se reprend pas comme une valeur, seulement par une boucle, ou vers « pieces ». */
  const liste = (k: string) => props[k]?.type === "array";
  const numeros = (k: string) => liste(k) && (props[k].items as { type?: unknown }).type === "integer";
  if (ent.required !== undefined && (!Array.isArray(ent.required) || ent.required.some((k) => typeof k !== "string" || !champs.includes(k)))) refus(`${id} : entrée invalide`);
  if (!objet(g.outputSchema) || g.outputSchema.type !== "object") refus(`${id} : sortie invalide`);

  if (!Array.isArray(g.graph) || !g.graph.length) return refus(`${id} : aucune étape`);
  // Toutes les étapes comptent, celles d'une condition ou d'une boucle comprises.
  const total = g.graph.reduce((n: number, e: unknown) => n + 1 + (objet(e) && Array.isArray(e.steps) ? e.steps.length : 0), 0);
  if (total > ETAPES_MAX) refus(`${id} : ${ETAPES_MAX} étapes au plus`);

  // Les identifiants pris (chacun une seule fois dans le graphe), et les étapes finies avant celle qu'on lit : une référence
  // ne vise qu'une étape d'avant.
  const pris = new Set<string>();
  const vus = new Set<string>();
  /** Les étapes vues, par identifiant : la liste qu'une boucle parcourt, l'agenda d'un chevauchement. */
  const parId = new Map<string, Record<string, unknown>>();
  const nouvelle = (e: Record<string, unknown>) => {
    if (!nomSur(e.id) || pris.has(e.id)) refus(`${id} : identifiant d'étape invalide ou repris`);
    pris.add(e.id as string);
    parId.set(e.id as string, e);
  };
  // Les étapes souillées (un contenu lu, ou ce qui en vient), et l'étape d'avant, dont la suivante reçoit le résultat.
  const souillees = new Set<string>();
  /** Les champs déclarés « format: email » de chaque étape d'extraction (W1) : les seuls d'une étape souillée à pouvoir remplir une adresse. */
  const adressesExtraites = new Map<string, string[]>();
  /** Les clés que l'adresse du titulaire remplit, par correspondance (W2) : aucune référence ne les lit. */
  const duTitulaire = new Map<string, string[]>();
  const versLeTitulaire = (step: unknown, path: unknown) => typeof path === "string" && !!duTitulaire.get(step as string)?.includes(path.split(".")[0]);
  /**
   * L'élément courant, dans le corps d'une boucle (W4) : son schéma, et ELEMENT, l'étape fictive que la première étape du
   * corps reçoit, souillée si la liste l'est.
   */
  let element: SchemaElement | null = null;
  const ELEMENT = "@element";
  const champElement = (k: unknown) => element !== null && typeof k === "string" && Object.hasOwn(element.properties, k);
  let precedente: string | null = null;
  /** Le type de l'étape d'avant (null en tête) : un outil ne suit qu'une correspondance. */
  let typePrecedent: unknown = null;
  // Un geste est une lecture si la table le dit « lire » (W1, lecture) : ce genre ne sert qu'ici, à durcir (le sas garde le sien).
  /** Une étape simple est souillée si elle lit, ou si l'agent rédige à partir d'une entrée souillée. */
  const souillee = (s: Record<string, unknown>) => lecture(s) || (s.type === "agent" && precedente !== null && souillees.has(precedente));
  const avant = (etape: unknown) => typeof etape === "string" && vus.has(etape);
  const simple = (e: Record<string, unknown>, dedans: string) => {
    if (e.type === "tool") {
      if (!clesExactes(e, ["type", "id", "toolId"], ["corps"])) refus(`${id} : étape outil invalide`);
      // Le corps du premier mail trouvé (lot du corps) : un booléen, sur la recherche de mails du clone seulement.
      if (e.corps !== undefined && (typeof e.corps !== "boolean" || e.toolId !== "clone_chercher_mails")) refus(`${id} : « corps » ne se déclare que sur clone_chercher_mails, en booléen`);
      // Un outil du clone de la liste, ou un geste de la table des gestes (W1) : rien d'autre.
      if (!OUTILS_WORKFLOW.some((o) => e.toolId === `clone_${o}`) && !gesteDe(e.toolId)) refus(`${id} : outil « ${String(e.toolId)} » non permis`);
      // Une seule porte : un outil reçoit toujours une correspondance (correspondre contrôle chaque clé), jamais l'entrée brute
      // ni le résultat d'un agent. Dans une branche, l'outil reçoit ce que la condition a reçu (l'étape d'avant la condition).
      if (typePrecedent !== "mapping") refus(`${id} : l'outil « ${String(e.id)} » ne suit pas une correspondance`);
    } else if (e.type === "agent") {
      // Un schéma, seulement pour l'extraction (W1), et alors obligatoire. Un arrêt, seulement pour la rédaction (W6), de la
      // liste fermée.
      if (!clesExactes(e, e.agentId === "extraction" ? ["type", "id", "agentId", "schema"] : ["type", "id", "agentId"], e.agentId === "redaction" ? ["arret"] : []))
        refus(`${id} : étape agent invalide`);
      if (e.arret !== undefined && (typeof e.arret !== "string" || !Object.hasOwn(ARRETS_REDACTION, e.arret))) refus(`${id} : arrêt « ${String(e.arret)} » non permis`);
      if (!(AGENTS_WORKFLOW as readonly string[]).includes(String(e.agentId))) refus(`${id} : agent « ${String(e.agentId)} » non permis`);
      if (e.agentId === "extraction") {
        if (!schemaSur(e.schema)) refus(`${id} : schéma d'extraction invalide`);
        const p = (e.schema as SchemaExtraction).properties;
        adressesExtraites.set(e.id as string, Object.keys(p).filter((k) => (p[k] as { format?: string }).format === "email"));
      }
    } else refus(`${id} : entrée « ${String(e.type)} » non permise${dedans}`);
  };

  /** Une correspondance ; `suivante`, l'étape qui la suit (dans le corps d'une boucle, la suivante du corps). */
  const mapping = (e: Record<string, unknown>, suivante: unknown) => {
    if (!clesExactes(e, ["type", "id", "mapConfig"]) || typeof e.mapConfig !== "string") refus(`${id} : correspondance invalide`);
    let cfg: unknown;
    try {
      cfg = JSON.parse(e.mapConfig as string);
    } catch {
      refus(`${id} : correspondance illisible`);
    }
    // Une correspondance vide (plan 29, lot S1) : seulement devant un geste qui n'a aucune entrée. L'application des gestes ne se
    // nomme plus dans le graphe (elle se retient au lancement, par famille) : rien d'autre n'y reste à poser, et un outil suit
    // toujours une correspondance (« une seule porte », plus bas).
    const sansEntree = (() => {
      const x = objet(suivante) && suivante.type === "tool" ? gesteDe(suivante.toolId) : null;
      return !!x && !Object.keys(x.geste.entree.properties).length;
    })();
    if (!objet(cfg) || (!Object.keys(cfg).length && !sansEntree) || Object.keys(cfg).length > CLES_MAX) return refus(`${id} : correspondance invalide`);
    for (const [cle, s] of Object.entries(cfg)) {
      if (!cleSure(cle) || !objet(s)) refus(`${id} : correspondance invalide`);
      const src = s as Record<string, unknown>;
      // Les pièces jointes d'un mail (W4) : une liste de numéros de l'entrée, ou une constante du graphe ; rien d'autre.
      if (cle === CLE_PIECES) {
        // Seulement devant l'envoi d'un mail : un autre outil ne les déclare pas, et rien ne part à moitié.
        if (!objet(suivante) || suivante.type !== "tool" || suivante.toolId !== "clone_envoyer_mail") refus(`${id} : « ${CLE_PIECES} » ne précède que l'envoi d'un mail`);
        const deLEntree = clesExactes(src, ["initData", "path"]) && src.initData === true && typeof src.path === "string" && numeros(src.path) && (props[src.path].maxItems as number) <= PIECES_MAX;
        const constante =
          clesExactes(src, ["const"]) &&
          Array.isArray(src.const) &&
          src.const.length <= PIECES_MAX &&
          src.const.every((x, i, l) => Number.isSafeInteger(x) && (x as number) > 0 && l.indexOf(x) === i);
        if (!deLEntree && !constante) refus(`${id} : « ${CLE_PIECES} » ne vient que de l'entrée ou du graphe`);
        continue;
      }
      // L'identifiant d'une fiche (W16) : seulement le résultat d'un calcul « fiche_lue » d'avant, repris tel quel ; jamais
      // l'entrée, un contenu lu, un modèle ni une constante.
      if (cle === CHAMP_FICHE) {
        const de = clesExactes(src, ["step", "path"]) && typeof src.step === "string" && avant(src.step) ? parId.get(src.step) : undefined;
        if (!de || de.type !== "calcul" || de.op !== "fiche_lue" || src.path !== "valeur") refus(`${id} : « ${CHAMP_FICHE} » ne vient que d'une fiche lue`);
      }
      // L'application d'un geste (P1, point 7 de la note du 13.12.2026, troisième relecture) : une constante du graphe, un nom
      // seulement. Jamais l'entrée ni un élément de boucle, une étape d'avant ni un gabarit, même sans référence. Le choix de
      // l'entrée passe par lancer (choixAuLancement), qui contrôle que le titulaire l'a tapé ; une correspondance qui la
      // reprendrait le contournerait.
      if (cle === CHAMP_APPLICATION) {
        const deLEntree =
          clesExactes(src, ["initData", "path"]) ||
          clesExactes(src, ["element", "path"]) ||
          (clesExactes(src, ["template"]) &&
            typeof src.template === "string" &&
            [...src.template.matchAll(REFERENCE)].some((x) => {
              const r = lireReference(x[1]);
              return "initData" in r || "element" in r;
            }));
        if (deLEntree) refus(`${id} : « ${CHAMP_APPLICATION} » ne vient jamais de l'entrée`);
        if (!clesExactes(src, ["const"]) || typeof src.const !== "string" || !src.const) refus(`${id} : « ${CHAMP_APPLICATION} » ne vient que d'une constante`);
      }
      // Les étapes d'où la clé tire sa valeur (ELEMENT pour l'élément courant d'une boucle).
      const sources: unknown[] = [];
      if (clesExactes(src, ["template"])) {
        if (typeof src.template !== "string" || src.template.length > GABARIT_MAX) refus(`${id} : gabarit invalide`);
        const gabarit = src.template as string;
        for (const x of gabarit.matchAll(REFERENCE)) {
          const r = lireReference(x[1]);
          if ("invalide" in r) refus(`${id} : référence « ${r.invalide} » invalide`);
          else if ("initData" in r && (!champs.includes(r.initData) || liste(r.initData))) refus(`${id} : entrée « ${r.initData} » inconnue`);
          else if ("element" in r && !champElement(r.element)) refus(`${id} : élément « ${r.element} » hors d'une boucle ou inconnu`);
          else if ("step" in r && !avant(r.step)) refus(`${id} : étape « ${r.step} » inconnue`);
          else if ("step" in r && versLeTitulaire(r.step, r.path)) refus(`${id} : l'adresse du titulaire n'est pas reprise`);
          else if ("step" in r || "element" in r) {
            const de = "step" in r ? r.step : ELEMENT;
            sources.push(de);
            // La consigne de la rédaction : un contenu lu n'y entre que dans un bloc balisé (« <x>…</x> »), où il arrive échappé.
            if (cle === "prompt" && souillees.has(de) && !dansUneBalise(gabarit, x.index, x[0].length)) refus(`${id} : un contenu lu hors balise dans « prompt »`);
          }
        }
      } else if (clesExactes(src, ["initData", "path"])) {
        if (src.initData !== true || typeof src.path !== "string" || !champs.includes(src.path) || liste(src.path)) refus(`${id} : entrée « ${String(src.path)} » inconnue`);
      } else if (clesExactes(src, ["step", "path"])) {
        if (!avant(src.step)) refus(`${id} : étape « ${String(src.step)} » inconnue`);
        if (!cheminSur(src.path)) refus(`${id} : chemin invalide`);
        if (versLeTitulaire(src.step, src.path)) refus(`${id} : l'adresse du titulaire n'est pas reprise`);
        sources.push(src.step);
      } else if (clesExactes(src, ["element", "path"])) {
        // L'élément courant d'une boucle (W4) : un de ses champs déclarés, dans le corps seulement.
        if (src.element !== true || !champElement(src.path)) refus(`${id} : élément « ${String(src.path)} » hors d'une boucle ou inconnu`);
        sources.push(ELEMENT);
      } else if (clesExactes(src, ["const"])) {
        // Une constante du graphe (W4) : un scalaire, ou une liste courte de scalaires ; jamais souillée.
        if (!scalaire(src.const) && !(Array.isArray(src.const) && src.const.length <= BOUCLE_MAX && src.const.every(scalaire))) refus(`${id} : constante invalide`);
      } else if (clesExactes(src, ["titulaire"])) {
        // L'adresse du titulaire lui-même (W2) : rien d'autre ne se lit de son compte, et elle ne remplit qu'une clé d'adresse
        // de l'outil du clone qui suit.
        if (src.titulaire !== "courriel") refus(`${id} : correspondance invalide`);
        if (!Object.hasOwn(CLES_DU_TITULAIRE, cle) || !objet(suivante) || suivante.type !== "tool" || suivante.toolId !== CLES_DU_TITULAIRE[cle])
          refus(`${id} : l'adresse du titulaire ne remplit pas « ${cle} »`);
        duTitulaire.set(e.id as string, [...(duTitulaire.get(e.id as string) ?? []), cle]);
      } else refus(`${id} : correspondance invalide`);
      if (sources.some((x) => souillees.has(x as string))) {
        // Une adresse déclarée d'une extraction ou d'un élément, reprise telle quelle (jamais par un gabarit) : contrôlée à
        // l'exécution (W1).
        const adresse =
          (clesExactes(src, ["step", "path"]) && !!adressesExtraites.get(src.step as string)?.includes(src.path as string)) ||
          (clesExactes(src, ["element", "path"]) && (element!.properties[src.path as string] as { format?: string }).format === "email");
        if (!TEXTE_LIBRE.includes(cle) && !adresse && !lusDe(suivante).includes(cle)) refus(`${id} : un contenu lu ne remplit pas « ${cle} »`);
        if (cle === "prompt" && !("template" in src)) refus(`${id} : un contenu lu hors balise dans « prompt »`);
        souillees.add(e.id as string);
      }
    }
  };

  /**
   * Un calcul (W4) : une opération de la liste fermée, chacun de ses arguments vérifié. Vrai s'il est souillé : l'un de ses
   * arguments l'est, sauf l'agenda du chevauchement, qui ne peut qu'arrêter le workflow.
   */
  const calcul = (e: Record<string, unknown>): boolean => {
    if (!clesExactes(e, ["type", "id", "op", "args"]) || typeof e.op !== "string" || !Object.hasOwn(OPERATIONS, e.op) || !objet(e.args)) return refus(`${id} : calcul invalide`);
    const op = e.op as Operation;
    const noms: readonly string[] = OPERATIONS[op];
    if (!clesExactes(e.args, [...noms])) refus(`${id} : arguments du calcul invalides`);
    let souille = false;
    const operande = (o: unknown, nom: string) => {
      if (!objet(o)) return refus(`${id} : argument « ${nom} » invalide`);
      if (clesExactes(o, ["const"])) {
        if (!scalaire(o.const)) refus(`${id} : argument « ${nom} » invalide`);
      } else if (clesExactes(o, ["horloge"])) {
        if (o.horloge !== "aujourdhui" && o.horloge !== "maintenant") refus(`${id} : argument « ${nom} » invalide`);
      } else if (clesExactes(o, ["initData", "path"])) {
        if (o.initData !== true || typeof o.path !== "string" || !champs.includes(o.path) || liste(o.path)) refus(`${id} : entrée « ${String(o.path)} » inconnue`);
      } else if (clesExactes(o, ["step", "path"])) {
        if (!avant(o.step)) refus(`${id} : étape « ${String(o.step)} » inconnue`);
        if (!cheminSur(o.path) || versLeTitulaire(o.step, o.path)) refus(`${id} : chemin invalide`);
        if (souillees.has(o.step as string) && nom !== ARG_AGENDA && !(op === "fiche_lue" && nom === ARG_REPONSE_FICHE)) souille = true;
      } else if (clesExactes(o, ["element", "path"])) {
        if (o.element !== true || !champElement(o.path)) refus(`${id} : élément « ${String(o.path)} » hors d'une boucle ou inconnu`);
        if (souillees.has(ELEMENT)) souille = true;
      } else refus(`${id} : argument « ${nom} » invalide`);
    };
    for (const nom of noms) {
      const a = (e.args as Record<string, unknown>)[nom];
      if (ARGS_MONTANT[op]?.includes(nom) && objet(a) && clesExactes(a, ["centimes", "devise"])) {
        operande(a.centimes, nom);
        operande(a.devise, nom);
      } else operande(a, nom);
    }
    // L'agenda d'un chevauchement : ce qu'une étape voir_agenda d'avant a lu, jamais une constante ni l'entrée.
    if (op === "chevauchement") {
      const a = (e.args as Record<string, Record<string, unknown>>)[ARG_AGENDA];
      const lu = typeof a.step === "string" ? parId.get(a.step) : undefined;
      if (!lu || lu.type !== "tool" || lu.toolId !== "clone_voir_agenda" || a.path !== "contenu") refus(`${id} : l'agenda du chevauchement n'est pas une lecture de l'agenda`);
    }
    // La fiche lue (W16) : la réponse d'une recherche qui a une fiche lue, relue entière (« contenu ») ; l'adresse, un champ
    // « format: email » de l'entrée, jamais une constante, un contenu lu ni l'élément d'une boucle.
    if (op === "fiche_lue") {
      const r = (e.args as Record<string, Record<string, unknown>>)[ARG_REPONSE_FICHE];
      const lu = typeof r.step === "string" ? parId.get(r.step) : undefined;
      const recherche = lu?.type === "tool" ? gesteDe(lu.toolId) : null;
      if (!recherche || !GESTES_FICHES.has(recherche.nom) || r.path !== "contenu") refus(`${id} : la fiche lue ne relit pas une recherche de fiches`);
      const c = (e.args as Record<string, Record<string, unknown>>).courriel;
      const p = clesExactes(c, ["initData", "path"]) && typeof c.path === "string" && Object.hasOwn(props, c.path) ? props[c.path] : undefined;
      if (p?.format !== "email")
        refus(`${id} : l'adresse de la fiche lue ne vient pas de l'entrée`);
    }
    return souille;
  };

  /** Une étape simple, une correspondance ou un calcul, à sa place : en tête du graphe, ou dans le corps d'une boucle. */
  const traiter = (e: Record<string, unknown>, suivante: unknown, dedans: string) => {
    if (e.type === "mapping") mapping(e, suivante);
    else if (e.type === "calcul") {
      if (calcul(e)) souillees.add(e.id as string);
    } else {
      simple(e, dedans);
      if (souillee(e)) souillees.add(e.id as string);
    }
  };

  for (const [i, brute] of (g.graph as unknown[]).entries()) {
    if (!objet(brute)) return refus(`${id} : étape invalide`);
    const e = brute;
    nouvelle(e);
    if (e.type === "conditional") {
      if (!clesExactes(e, ["type", "id", "steps", "predicates"]) || !Array.isArray(e.steps) || !Array.isArray(e.predicates) || !e.steps.length || e.steps.length !== e.predicates.length)
        refus(`${id} : condition invalide`);
      for (const p of e.predicates as unknown[]) {
        const ok =
          objet(p) &&
          objet(p.value) &&
          clesExactes(p.value, ["path"]) &&
          cheminSur(p.value.path) &&
          String(p.value.path).startsWith("inputData.") &&
          ((p.op === "in" && clesExactes(p, ["op", "value", "set"]) && Array.isArray(p.set) && p.set.length > 0 && p.set.every(scalaire)) ||
            ((p.op === "eq" || p.op === "ne") && clesExactes(p, ["op", "value", "equals"]) && scalaire(p.equals)) ||
            (p.op === "exists" && clesExactes(p, ["op", "value"])));
        if (!ok) refus(`${id} : prédicat invalide`);
      }
      // Un contenu lu ne décide jamais d'une condition.
      if (precedente !== null && souillees.has(precedente)) refus(`${id} : une condition ne lit pas un contenu reçu`);
      // Un seul niveau : dans une condition, un outil ou l'agent seulement.
      for (const s of e.steps as unknown[]) {
        if (!objet(s)) return refus(`${id} : condition invalide`);
        nouvelle(s);
        simple(s, " dans une condition");
      }
      // Plusieurs branches dont une peut se mettre en pause (un outil qui n'est pas une lecture) : la reprise ne saurait laquelle.
      // Un geste peut toujours se mettre en pause, même pour lire (une lecture tierce est proposée après un contenu reçu).
      if ((e.steps as unknown[]).length > 1 && (e.steps as Record<string, unknown>[]).some(peutPause))
        refus(`${id} : une condition à plusieurs branches n'écrit pas`);
      for (const s of e.steps as Record<string, unknown>[]) {
        if (souillee(s)) {
          souillees.add(s.id as string);
          souillees.add(e.id as string);
        }
        vus.add(s.id as string);
      }
    } else if (e.type === "foreach") {
      // Une boucle (W4) : un seul niveau, « max » déclaré (BOUCLE_MAX au plus), sur une liste d'objets plats de l'entrée ou
      // d'une extraction d'avant.
      if (!clesExactes(e, ["type", "id", "max", "items", "steps"]) || !Number.isInteger(e.max) || (e.max as number) < 1 || !objet(e.items) || !Array.isArray(e.steps) || !e.steps.length)
        refus(`${id} : boucle invalide`);
      if ((e.max as number) > BOUCLE_MAX) refus(`${id} : une boucle a ${BOUCLE_MAX} éléments au plus`);
      const it = e.items as Record<string, unknown>;
      let schema: unknown;
      let maxItems: unknown;
      let listeSouillee = false;
      if (clesExactes(it, ["initData", "path"]) && it.initData === true && typeof it.path === "string" && champs.includes(it.path)) {
        schema = props[it.path].items;
        maxItems = props[it.path].maxItems;
      } else if (clesExactes(it, ["step", "path"]) && avant(it.step) && typeof it.path === "string") {
        const x = parId.get(it.step as string) as { type?: unknown; schema?: { properties?: Record<string, { type?: unknown; items?: unknown; maxItems?: unknown }> } };
        const p = x.type === "agent" && x.schema?.properties && Object.hasOwn(x.schema.properties, it.path) ? x.schema.properties[it.path] : undefined;
        schema = p?.type === "array" ? p.items : undefined;
        maxItems = p?.maxItems;
        listeSouillee = souillees.has(it.step as string);
      }
      if (!objet(schema) || schema.type !== "object") return refus(`${id} : la boucle ne parcourt pas une liste déclarée`);
      // Une liste déclarée plus longue que la boucle : refusée ici, plutôt qu'un échec en route, après des étapes déjà faites.
      if ((maxItems as number) > (e.max as number)) refus(`${id} : la liste parcourue peut dépasser les ${String(e.max)} éléments de la boucle`);
      element = schema as unknown as SchemaElement;
      if (listeSouillee) souillees.add(ELEMENT);
      precedente = ELEMENT;
      typePrecedent = null;
      const corps = e.steps as unknown[];
      for (const [j, s] of corps.entries()) {
        if (!objet(s)) return refus(`${id} : boucle invalide`);
        if (s.type === "foreach") refus(`${id} : une boucle dans une boucle est refusée`);
        if (s.type === "conditional") refus(`${id} : une condition dans une boucle est refusée`);
        nouvelle(s);
        traiter(s, corps[j + 1], " dans une boucle");
        // Une décision attendue (une action proposée) ferme le corps : rien ne la suit dans l'élément, la boucle les attend toutes.
        if (peutPause(s) && j !== corps.length - 1) refus(`${id} : dans une boucle, une action est la dernière étape`);
        vus.add(s.id as string);
        precedente = s.id as string;
        typePrecedent = s.type;
      }
      const ids = (corps as Record<string, unknown>[]).map((s) => s.id as string);
      if (listeSouillee || ids.some((x) => souillees.has(x))) souillees.add(e.id as string);
      // Les étapes du corps ne se lisent pas hors de la boucle : seulement son résultat.
      for (const x of ids) vus.delete(x);
      souillees.delete(ELEMENT);
      element = null;
    } else traiter(e, (g.graph as unknown[])[i + 1], "");
    vus.add(e.id as string);
    precedente = e.id as string;
    typePrecedent = e.type;
  }
  // Le résultat d'une fiche lue (W16) ne se lit qu'au champ « fiche » d'une correspondance : aucune autre référence, ni une
  // opérande, ni un gabarit, ni la liste d'une boucle, ni une autre clé. Il ne suit jamais une étape qui reprend son résultat.
  const fiches = [...parId.values()].filter((e) => e.type === "calcul" && e.op === "fiche_lue").map((e) => e.id as string);
  if (fiches.length) {
    for (const e of parId.values()) {
      const cfg = e.type === "mapping" ? (JSON.parse(e.mapConfig as string) as Record<string, unknown>) : undefined;
      if (cfg) delete cfg[CHAMP_FICHE];
      const texte = JSON.stringify({ ...e, ...(cfg ? { mapConfig: cfg } : {}), ...(Array.isArray(e.steps) ? { steps: [] } : {}) });
      if (fiches.some((f) => texte.includes(`"step":"${f}"`) || texte.includes(`stepResults.${f}.`))) refus(`${id} : le résultat d'une fiche lue ne va qu'au champ « ${CHAMP_FICHE} »`);
    }
  }
  // Les listes d'étapes où une correspondance et l'étape qui la suit se lisent ensemble : le graphe, le corps de chaque boucle
  // et de chaque condition.
  const listes = [g.graph as Record<string, unknown>[], ...(g.graph as Record<string, unknown>[]).flatMap((e) => (Array.isArray(e.steps) ? [e.steps as Record<string, unknown>[]] : []))];
  const voisines = (sid: string): { avant?: Record<string, unknown>; apres?: Record<string, unknown> } => {
    for (const l of listes) {
      const i = l.findIndex((x) => x.id === sid);
      if (i >= 0) return { avant: l[i - 1], apres: l[i + 1] };
    }
    return {};
  };
  const cfgDe = (e: Record<string, unknown> | undefined) => (e?.type === "mapping" ? (JSON.parse(e.mapConfig as string) as Record<string, unknown>) : undefined);
  for (const f of fiches) {
    // L'étape qui suit une fiche lue reçoit son résultat : une correspondance, toujours, qui n'en reprend que le champ « fiche ».
    if (voisines(f).apres?.type !== "mapping") refus(`${id} : une fiche lue n'est suivie que d'une correspondance`);
    // La recherche relue : juste après une correspondance qui ne nomme pas d'application, pour que le calcul relise celle que
    // le pont a prise (celle du lancement).
    const calcul = parId.get(f)!;
    const r = (calcul.args as Record<string, unknown>)[ARG_REPONSE_FICHE] as { step: string };
    const prep = cfgDe(voisines(r.step).avant);
    if (!prep) return refus(`${id} : la recherche d'une fiche lue suit directement sa correspondance, hors d'une condition`);
    if (Object.hasOwn(prep, CHAMP_APPLICATION)) refus(`${id} : la recherche d'une fiche lue ne nomme pas d'application`);
  }
  // Une correspondance qui remplit « fiche » : suivie, dans la même liste, de l'outil du geste qui la reçoit.
  for (const e of parId.values()) {
    const cfg = cfgDe(e);
    if (!cfg || !Object.hasOwn(cfg, CHAMP_FICHE)) continue;
    const apres = voisines(e.id as string).apres;
    if (apres?.type !== "tool" || !estGeste(apres.toolId)) refus(`${id} : « ${CHAMP_FICHE} » va à l'outil qui suit sa correspondance`);
  }
  return g as unknown as Graphe;
}

/**
 * Le fichier d'un spécialiste : la liste de ses workflows, chacun vérifié, chacun à lui (son identifiant et ses métadonnées
 * le nomment), le spécialiste connu du catalogue.
 */
export function lireFichier(nom: string, contenu: unknown): Graphe[] {
  if (!nomSur(nom) || !specialiste(definition(), nom)) throw new WorkflowInvalide(`${nom} : spécialiste inconnu`);
  if (!Array.isArray(contenu) || !contenu.length) throw new WorkflowInvalide(`${nom} : une liste de workflows attendue`);
  // Ses métiers sont écrits à côté du graphe, qui ne les porte pas : les mêmes que ceux d'une entrée partagée.
  return contenu.map((x) => {
    const { metiers, sauf, ...graphe } = objet(x) ? x : {};
    const g = verifier(graphe);
    if (g.metadata.specialiste !== nom) throw new WorkflowInvalide(`${g.id} : rangé chez un autre spécialiste`);
    verifierMetiers(g.id, metiers, sauf);
    return g;
  });
}

/**
 * Les métiers d'un workflow, un au moins, pris dans _metiers.yaml, et `sauf`, les spécialistes de ces métiers à qui il ne va
 * pas. De la donnée seulement : `specialistes` décide seule à qui un workflow est offert (offerts, copieDuClone).
 */
function verifierMetiers(nom: string, metiers: unknown, sauf: unknown): void {
  const liste = (v: unknown): v is string[] => Array.isArray(v) && v.every((s, i) => typeof s === "string" && v.indexOf(s) === i);
  if (!liste(metiers) || !metiers.length) throw new WorkflowInvalide(`${nom} : métiers invalides`);
  for (const m of metiers) if (!Object.hasOwn(definition().metiers, m)) throw new WorkflowInvalide(`${nom} : ${m} : métier inconnu`);
  if (!liste(sauf)) throw new WorkflowInvalide(`${nom} : sauf invalide`);
  for (const s of sauf) if (!specialiste(definition(), s)) throw new WorkflowInvalide(`${nom} : sauf : ${s} : spécialiste inconnu`);
}

/** Les fichiers livrés, par spécialiste : un import par fichier, rien n'est lu d'ailleurs. */
export const FICHIERS: Record<string, unknown> = {
  "finance-bookkeeper-controller": relanceFacture,
};

/** Le graphe écrit-il au titulaire lui-même : une correspondance qui prend son adresse de son compte (« titulaire: courriel ») ? */
export const utiliseLeTitulaire = (g: Graphe): boolean => toutesLesEtapes(g).some((e) => e.type === "mapping" && Object.values(correspondance(e)).some((s) => "titulaire" in s));

/**
 * Les champs « format: email » de l'entrée qu'une correspondance reprend tels quels (« initData ») vers une clé hors
 * TEXTE_LIBRE : sans le titulaire, correspondre (src/titulaire/workflows.ts) ne les laisse passer que si l'adresse est sûre, et
 * un champ absent la fait échouer. Seulement ceux-là : une adresse tirée d'une extraction n'est contrôlée qu'à l'exécution ;
 * reprise vers une clé de texte libre, elle passe comme du texte ; reprise par un gabarit vers une autre clé, ou après une
 * pause, besoinDuTitulaire refuse le graphe.
 */
export function adressesControlees(g: Graphe): string[] {
  const props = g.inputSchema.properties;
  const champs = new Set<string>();
  for (const e of toutesLesEtapes(g))
    if (e.type === "mapping")
      for (const [cle, s] of Object.entries(correspondance(e)))
        if ("initData" in s && (props[s.path] as { format?: string } | undefined)?.format === "email" && !TEXTE_LIBRE.includes(cle)) champs.add(s.path);
  return [...champs];
}

/**
 * Le workflow ne part que lancé par le titulaire lui-même : il le déclare (metadata.parLeTitulaire, W6), il en a besoin pour
 * aller au bout (besoinDuTitulaire), ou il appelle un geste réservé au titulaire (GESTES_DU_TITULAIRE, W3 : publier). Une routine ne se le voit jamais offrir (lanceur), et un
 * lancement sans le titulaire est refusé avant tout tour. Depuis W11 : il écrit un texte libre dans une écriture contrôlée
 * (ecritUnTexteControle).
 */
export function reserveAuTitulaire(g: Graphe): boolean {
  return g.metadata.parLeTitulaire === true || besoinDuTitulaire(g) || publieAuNomDuTitulaire(g) || ecritUnTexteControle(g);
}

/**
 * Le workflow écrit-il un texte libre, ou une valeur lue (P1), dans une écriture contrôlée (W11, commun/ecritures.ts) ? Un lien n'y passe que si le
 * titulaire l'a écrit tel quel dans l'entrée (Etat.exacts) : lancé sans lui, un texte rédigé qui en porte un fait échouer le
 * workflow après sa rédaction, comme ce que besoinDuTitulaire compte. Il lui est donc réservé.
 */
export function ecritUnTexteControle(g: Graphe): boolean {
  return toutesLesEtapes(g).some((e) => {
    const geste = e.type === "tool" ? gesteDe(e.toolId)?.geste : undefined;
    return !!geste && Object.entries(geste.applications).some(([app, c]) => {
      const champs = champsControles(app, c.outil);
      // Un texte libre, ou une valeur lue (« lus » : le prénom et le nom d'un prospect), vers un texte contrôlé.
      const lus = (geste.lus ?? []).flatMap((de) => (Object.hasOwn(c.champs, de) ? [c.champs[de]] : []));
      return !!champs && [...(c.libres ?? []), ...lus].some((l) => Object.hasOwn(champs, l));
    });
  });
}

/**
 * Un calcul fait seulement de l'horloge et de constantes (W7, choix de Julien du 11.12.2026) : sa valeur vient de MEGGA. Pour
 * une lecture d'application sans demande (src/titulaire/workflows.ts, correspondre et simple), un champ qu'il remplit compte
 * comme un champ de l'entrée tapé par le titulaire. Un calcul qui prend autre chose (l'entrée, une étape, l'élément d'une
 * boucle) ne compte pas.
 */
export function calculDeMegga(g: Graphe, id: string): boolean {
  const e = toutesLesEtapes(g).find((x) => x.id === id);
  if (!e || e.type !== "calcul") return false;
  const deMegga = (o: object) => Object.keys(o).length === 1 && ("const" in o || "horloge" in o);
  return Object.values(e.args).every((a) => ("centimes" in a ? deMegga(a.centimes) && deMegga(a.devise) : deMegga(a)));
}

/**
 * Le workflow lit-il une application tierce (un geste qui lit, W6) ? Ce qu'il propose ensuite a pu en être tiré : « Tout
 * valider pour ce workflow » ne le laisse jamais partir en groupe (instance.ts, workflowEnGroupe).
 */
export function litUneApplication(g: Graphe): boolean {
  return toutesLesEtapes(g).some((e) => e.type === "tool" && gesteDe(e.toolId)?.geste.genre === "lire");
}

/** Le workflow appelle-t-il un geste réservé au titulaire (GESTES_DU_TITULAIRE, W3 : publier) ? */
export function publieAuNomDuTitulaire(g: Graphe): boolean {
  return toutesLesEtapes(g).some((e) => e.type === "tool" && GESTES_DU_TITULAIRE.some((n) => e.toolId === `${PREFIXE_GESTE}${n}`));
}

/**
 * Le graphe a-t-il besoin du titulaire ? Vrai si, lancé sans lui (une routine, une demande où quelque chose a déjà été lu), il
 * peut échouer en cours de route, après avoir lu et compté son lancement. La règle est prudente : elle compte comme un échec
 * ce qui n'échoue que dans certains cas. Sans vraie boîte branchée, la pause n'efface pas l'entrée (pourBase). Une
 * « application » déclarée dans l'entrée mais laissée vide (absente) n'est pas un choix : le pont choisit seul. Sans lui, l'entrée est un contenu reçu
 * (src/titulaire/workflows.ts, correspondre) : elle ne remplit pas une clé hors TEXTE_LIBRE (par « initData », hors d'un champ
 * « format: email », ou par un gabarit « ${initData.x} »), ce qui en vient ne décide pas d'une condition et ne choisit pas
 * l'application d'un geste (pont : la correspondance juste avant le geste, souillée, qui porte « application »). Et avec une vraie boîte branchée, la pause
 * efface de l'état l'entrée et tout ce qui porte l'entrée ou un contenu lu (pourBase) : après une étape qui peut se mettre en
 * pause (peutPause), une référence à l'entrée ou à l'une de ces étapes d'avant la pause échoue. Le même suivi que l'interprète :
 * une correspondance qui reprend l'entrée ou un contenu lu le porte, la rédaction et l'extraction le gardent, une lecture le
 * rend, un autre outil ne le rend pas. Depuis W4 : un calcul porte ce que portent ses arguments (l'agenda d'un chevauchement
 * excepté), l'élément d'une boucle ce que porte sa liste, et les actions d'une boucle mettent en pause après son dernier
 * élément. Une liste plus longue que « max » et un créneau déjà pris font échouer le workflow, sans rien devoir au titulaire :
 * ils ne comptent pas ici.
 */
export function besoinDuTitulaire(g: Graphe): boolean {
  const formatEntree = (k: string) => (Object.hasOwn(g.inputSchema.properties, k) ? (g.inputSchema.properties[k] as { format?: string }).format : undefined);
  /** Les étapes qui portent l'entrée ou un contenu lu ; la première étape reçoit l'entrée elle-même. */
  const portent = new Set<string>();
  /** Après une pause : l'entrée effacée, et les étapes qui la portaient, ou portaient un contenu lu, à ce moment-là. */
  let entreeEffacee = false;
  let effacees = new Set<string>();
  const pause = () => {
    entreeEffacee = true;
    effacees = new Set(portent);
  };
  /** Le graphe a besoin du titulaire : la lecture s'arrête là. */
  const BESOIN = Symbol("besoin");
  const besoin = (): never => {
    throw BESOIN;
  };
  /** L'étape suivante appelle un geste, seule ou dans une branche : elle reçoit cette correspondance (pont). */
  const versUnGeste = (s: Entree | EtapeCorps | undefined) =>
    !!s && (s.type === "conditional" ? s.steps.some((b) => b.type === "tool" && estGeste(b.toolId)) : s.type === "tool" && estGeste(s.toolId));
  /** Dans le corps d'une boucle (W4) : l'élément porte ce que porte sa liste ; ELEMENT, l'étape fictive que reçoit la première étape du corps. */
  const ELEMENT = "@element";
  let element: { porte: boolean; schema?: SchemaElement } | null = null;
  let precedente: string | null = null;
  const recoit = () => precedente === null || portent.has(precedente);
  /** Une source porte-t-elle l'entrée ou un contenu lu ? Reprise après la pause qui l'a effacée : le graphe a besoin du titulaire. */
  const vient = (s: object): boolean => {
    if ("initData" in s) {
      if (entreeEffacee) besoin();
      return true;
    }
    if ("step" in s && typeof s.step === "string") {
      if (!portent.has(s.step)) return false;
      if (effacees.has(s.step)) besoin();
      return true;
    }
    if ("element" in s) return !!element?.porte;
    // Une constante, l'horloge, l'adresse du titulaire : rien de reçu.
    return false;
  };

  const mapping = (e: Correspondance, suivante: Entree | EtapeCorps | undefined) => {
    const cfg = correspondance(e);
    let porte = false;
    for (const [cle, s] of Object.entries(cfg)) {
      let recu = false;
      let adresse = false;
      if ("template" in s) {
        for (const x of s.template.matchAll(REFERENCE)) {
          const r = lireReference(x[1]);
          if (("initData" in r && vient({ initData: true })) || ("step" in r && vient(r)) || ("element" in r && vient(r))) recu = true;
        }
      } else if ("initData" in s) {
        recu = vient(s);
        adresse = formatEntree(s.path) === "email";
      } else if ("step" in s) {
        recu = vient(s);
        adresse = formatExtrait(g, s.step, s.path) === "email";
      } else if ("element" in s) {
        recu = vient(s);
        adresse = (element?.schema?.properties[s.path] as { format?: string } | undefined)?.format === "email";
      }
      if (!recu) continue;
      if (!TEXTE_LIBRE.includes(cle) && !adresse && !lusDe(suivante).includes(cle)) besoin();
      porte = true;
    }
    if (porte) {
      portent.add(e.id);
      // L'application d'un geste n'est jamais choisie par un contenu reçu : le pont refuse toute correspondance souillée qui
      // porte « application », juste avant le geste.
      if (Object.hasOwn(cfg, CHAMP_APPLICATION) && versUnGeste(suivante)) besoin();
    }
  };
  /** Un calcul (W4) porte ce que portent ses arguments, sauf l'agenda du chevauchement, qui ne peut qu'arrêter le workflow. */
  const calcul = (e: EtapeCalcul) => {
    let porte = false;
    for (const [nom, a] of Object.entries(e.args)) {
      if (nom === ARG_AGENDA && e.op === "chevauchement") continue;
      for (const o of "centimes" in a ? [a.centimes, a.devise] : [a]) if (vient(o)) porte = true;
    }
    if (porte) portent.add(e.id);
  };
  /** Une étape simple, une correspondance ou un calcul ; `pauseIci`, une action en pause efface tout de suite (hors d'une boucle). */
  const traiter = (e: EtapeCorps, suivante: Entree | EtapeCorps | undefined, pauseIci: boolean) => {
    if (e.type === "mapping") mapping(e, suivante);
    else if (e.type === "calcul") calcul(e);
    else if (e.type === "agent") {
      if (recoit()) portent.add(e.id);
    } else {
      // Un outil suit toujours une correspondance (verifier) : ce qu'il reçoit a déjà été suivi plus haut.
      if (lecture(e)) portent.add(e.id);
      if (pauseIci && peutPause(e)) pause();
    }
  };

  try {
    for (const [i, e] of g.graph.entries()) {
      if (e.type === "conditional") {
        if (recoit()) return true;
        for (const s of e.steps)
          if (lecture(s)) {
            portent.add(s.id);
            portent.add(e.id);
          }
        if (e.steps.some(peutPause)) pause();
      } else if (e.type === "foreach") {
        // La boucle (W4) : chaque élément porte ce que porte la liste. Ses actions sont attendues ensemble, après le dernier
        // élément : la pause n'efface rien avant la fin du corps.
        element = { porte: vient(e.items), schema: schemaElements(g, e) };
        precedente = ELEMENT;
        if (element.porte) portent.add(ELEMENT);
        for (const [j, s] of e.steps.entries()) {
          traiter(s, e.steps[j + 1], false);
          precedente = s.id;
        }
        if (portent.has(ELEMENT) || e.steps.some((s) => portent.has(s.id))) portent.add(e.id);
        portent.delete(ELEMENT);
        element = null;
        if (e.steps.some(peutPause)) pause();
      } else traiter(e, g.graph[i + 1], true);
      precedente = e.id;
    }
  } catch (x) {
    if (x === BESOIN) return true;
    throw x;
  }
  return false;
}

/**
 * Les workflows partagés (W2) : un workflow écrit une fois, rattaché à plusieurs spécialistes, rangé dans le fichier de sa
 * famille d'applications (_workflows/_partages/<famille>.json, S4). Chaque entrée : son nom, la liste de ses spécialistes, ses
 * métiers et leurs exceptions (verifierMetiers), et le workflow sans identifiant ni spécialiste. Il est recopié sous chacun (« <spécialiste>.<nom> », ses métadonnées le nomment) :
 * l'identifiant reste unique, le lancement et les droits ne changent pas.
 *
 * Un workflow en pause se reprend par son identifiant (reprendre, workflowDe), quelle que soit la copie : retirer un
 * spécialiste d'une entrée fait échouer les workflows en pause lancés sous sa copie (par ses agents, ou par le clone si
 * c'était le premier). Le clone ne lance que la copie du premier spécialiste (copieDuClone) : le déplacer ne change que la
 * copie de ses nouveaux lancements. Ranger une entrée dans un autre fichier ne change ni son nom, ni ses copies, ni leur
 * version. Le JSON n'admet pas de commentaire, la règle est ici ; un essai fixe la copie retenue de chaque workflow partagé.
 */
function entreesPartagees(contenu: unknown): { nom: string; specialistes: string[]; metiers: unknown; sauf: unknown; workflow: Record<string, unknown> }[] {
  if (!Array.isArray(contenu)) throw new WorkflowInvalide("partagés : une liste attendue");
  const noms = new Set<string>();
  return contenu.map((x) => {
    if (!objet(x) || !clesExactes(x, ["nom", "specialistes", "metiers", "sauf", "workflow"]) || !nomSur(x.nom) || noms.has(x.nom)) throw new WorkflowInvalide("partagés : entrée invalide");
    noms.add(x.nom);
    const specs = x.specialistes;
    if (!Array.isArray(specs) || !specs.length || specs.some((s, i) => !nomSur(s) || specs.indexOf(s) !== i)) throw new WorkflowInvalide(`${x.nom} : spécialistes invalides`);
    const w = x.workflow;
    if (!objet(w) || !clesExactes(w, ["metadata", "inputSchema", "outputSchema", "graph"], ["description"])) throw new WorkflowInvalide(`${x.nom} : workflow invalide`);
    if (!objet(w.metadata) || !clesExactes(w.metadata, ["version", "source"], ["parLeTitulaire"])) throw new WorkflowInvalide(`${x.nom} : métadonnées invalides`);
    return { nom: x.nom, specialistes: specs as string[], metiers: x.metiers, sauf: x.sauf, workflow: w };
  });
}

/** La copie d'un workflow partagé sous un spécialiste : elle ne partage d'objet ni avec le fichier, ni avec une autre copie. */
const copieSous = (nom: string, w: Record<string, unknown>, s: string): Graphe =>
  structuredClone({ ...w, id: `${s}.${nom}`, metadata: { specialiste: s, ...(w.metadata as object) } }) as unknown as Graphe;

/** Les workflows partagés recopiés sous chacun de leurs spécialistes, sans les vérifier : pour les essais, charger ne s'en sert pas. */
export function deplier(contenu: unknown): Record<string, Graphe[]> {
  const parSpecialiste: Record<string, Graphe[]> = Object.create(null);
  for (const x of entreesPartagees(contenu)) for (const s of x.specialistes) (parSpecialiste[s] ??= []).push(copieSous(x.nom, x.workflow, s));
  return parSpecialiste;
}

/** Le fichier des workflows partagés qui n'appellent aucun geste (seulement le courrier et l'agenda du clone). */
export const FAMILLE_DU_CLONE = "clone";

/**
 * La famille d'un workflow partagé : celle de son premier geste, dans l'ordre de toutesLesEtapes (branches et corps de boucle
 * compris), ou FAMILLE_DU_CLONE s'il n'en appelle aucun. Lue avant toute vérification du graphe : une forme inattendue ne
 * compte pas comme un geste, et verifier la refuse ensuite.
 */
function familleDe(w: unknown): string {
  const graphe = objet(w) && Array.isArray(w.graph) ? (w.graph as unknown[]) : [];
  const etapes = graphe.flatMap((e) => (objet(e) && (e.type === "conditional" || e.type === "foreach") && Array.isArray(e.steps) ? [e, ...e.steps] : [e]));
  const geste = etapes.find((e) => objet(e) && e.type === "tool" && estGeste(e.toolId)) as { toolId: string } | undefined;
  return geste ? geste.toolId.slice(PREFIXE_GESTE.length).split("__")[0] : FAMILLE_DU_CLONE;
}

/**
 * Les fichiers des workflows partagés, par famille, réunis en une seule liste dans l'ordre de la table puis de chaque fichier.
 * Une famille inconnue de _familles.yaml (hors FAMILLE_DU_CLONE), un fichier vide, un workflow rangé ailleurs que dans la famille
 * de son premier geste (un geste dans clone.json compris) ou un même nom dans deux fichiers sont refusés.
 */
export function lirePartages(parFamille: Record<string, unknown>): unknown[] {
  const tous: unknown[] = [];
  const noms = new Set<string>();
  for (const [famille, contenu] of Object.entries(parFamille)) {
    if (famille !== FAMILLE_DU_CLONE && !Object.hasOwn(definition().familles, famille)) throw new WorkflowInvalide(`${famille} : famille inconnue`);
    if (!Array.isArray(contenu) || !contenu.length) throw new WorkflowInvalide(`${famille} : une liste de workflows attendue`);
    for (const x of contenu) {
      const nom = objet(x) && typeof x.nom === "string" ? x.nom : "?";
      const sienne = familleDe(objet(x) ? x.workflow : undefined);
      if (sienne !== famille) throw new WorkflowInvalide(`${nom} : rangé dans ${famille}, sa famille est ${sienne}`);
      if (noms.has(nom)) throw new WorkflowInvalide(`${nom} : nom repris`);
      noms.add(nom);
      tous.push(x);
    }
  }
  return tous;
}

/** Une copie pas encore faite d'un workflow partagé : jamais celle du premier spécialiste, faite et vérifiée au chargement. */
class CopieAFaire {
  constructor(
    readonly nom: string,
    readonly workflow: Record<string, unknown>,
    readonly specialiste: string,
  ) {}
}

/**
 * Tous les workflows livrés, par identifiant. Un workflow partagé n'est vérifié qu'une fois, sur la copie de son premier
 * spécialiste : le verdict de verifier ne dépend du spécialiste que par l'identifiant (« <spécialiste>.<nom> », des noms sûrs),
 * et chaque spécialiste est contrôlé au chargement. Les autres copies sont faites à la demande (get, workflowDe), puis
 * gardées ; parcourir la table entière (values, entries) les fait toutes. offerts ne fait que celles qu'il rend.
 */
export class Catalogue extends Map<string, Graphe> {
  #aFaire = 0;

  /** Toujours vide au départ : le constructeur de Map appellerait set avant que #aFaire existe. */
  constructor() {
    super();
  }

  /** Les copies pas encore faites. */
  get aFaire(): number {
    return this.#aFaire;
  }

  /** Une copie à faire à la demande : elle prend sa place dans la table, comme une copie faite. */
  attendre(id: string, c: CopieAFaire): void {
    Map.prototype.set.call(this, id, c as unknown as Graphe);
    this.#aFaire++;
  }

  #brut(id: string): Graphe | CopieAFaire | undefined {
    return super.get(id) as Graphe | CopieAFaire | undefined;
  }

  override get(id: string): Graphe | undefined {
    const v = this.#brut(id);
    if (!(v instanceof CopieAFaire)) return v;
    const g = copieSous(v.nom, v.workflow, v.specialiste);
    super.set(id, g);
    this.#aFaire--;
    return g;
  }

  override set(id: string, g: Graphe): this {
    if (this.#brut(id) instanceof CopieAFaire) this.#aFaire--;
    return super.set(id, g);
  }

  override delete(id: string): boolean {
    if (this.#brut(id) instanceof CopieAFaire) this.#aFaire--;
    return super.delete(id);
  }

  override clear(): void {
    this.#aFaire = 0;
    super.clear();
  }

  override *values(): MapIterator<Graphe> {
    for (const id of super.keys()) yield this.get(id) as Graphe;
  }

  override *entries(): MapIterator<[string, Graphe]> {
    for (const id of super.keys()) yield [id, this.get(id) as Graphe];
  }

  override [Symbol.iterator](): MapIterator<[string, Graphe]> {
    return this.entries();
  }

  override forEach(f: (g: Graphe, id: string, m: Map<string, Graphe>) => void, ceci?: unknown): void {
    for (const [id, g] of this.entries()) f.call(ceci, g, id, this);
  }

  /**
   * Les workflows qu'un lanceur peut offrir, dans l'ordre de la table, sans faire d'autre copie : `specialiste` absent, ceux
   * que le clone voit (copieDuClone) ; sinon, ceux de ce spécialiste.
   */
  offerts(specialiste?: string): Graphe[] {
    const rendus: Graphe[] = [];
    for (const [id, v] of super.entries()) {
      const a = v as Graphe | CopieAFaire;
      const garde = a instanceof CopieAFaire ? specialiste !== undefined && a.specialiste === specialiste : specialiste === undefined ? copieDuClone(a) : a.metadata.specialiste === specialiste;
      if (garde) rendus.push(this.get(id) as Graphe);
    }
    return rendus;
  }
}

/**
 * Tous les workflows livrés, vérifiés au chargement : un fichier invalide empêche le clone de démarrer, jamais en silence. Les
 * fichiers des spécialistes passent par lireFichier ; de chaque partagé, la copie du premier spécialiste passe par verifier, et
 * chacun de ses spécialistes doit être connu du catalogue. Un identifiant repris est refusé.
 */
export function charger(fichiers: Record<string, unknown>, partages: unknown = []): Catalogue {
  const tous = new Catalogue();
  const libre = (id: string) => {
    if (tous.has(id)) throw new WorkflowInvalide(`${id} : identifiant repris`);
  };
  for (const [nom, contenu] of Object.entries(fichiers))
    for (const g of lireFichier(nom, contenu)) {
      libre(g.id);
      tous.set(g.id, g);
    }
  for (const x of entreesPartagees(partages)) {
    for (const s of x.specialistes) if (!specialiste(definition(), s)) throw new WorkflowInvalide(`${s} : spécialiste inconnu`);
    verifierMetiers(x.nom, x.metiers, x.sauf);
    const [premier, ...autres] = x.specialistes;
    // Le modèle des copies, cloné une fois : une entrée importée modifiée plus tard ne change aucune copie à faire.
    const modele = structuredClone(x.workflow);
    const g = verifier(copieSous(x.nom, modele, premier));
    libre(g.id);
    tous.set(g.id, g);
    for (const s of autres) {
      const id = `${s}.${x.nom}`;
      libre(id);
      tous.attendre(id, new CopieAFaire(x.nom, modele, s));
    }
  }
  return tous;
}

/** Les fichiers des workflows partagés livrés, par famille : un import par fichier, rien n'est lu d'ailleurs. */
export const PARTAGES_PAR_FAMILLE: Record<string, unknown> = {
  clone,
  publicite,
  support_client,
  reseaux_sociaux,
  crm,
  comptabilite,
  facturation_paiement,
  analytique,
  emailing,
  gestion_projet,
  messagerie_equipe,
  documents_notes,
  referencement,
  formulaires_enquetes,
  rh_recrutement,
  ecommerce,
  developpement,
  signature_contrats,
  site_web,
  tableurs_bases,
  suivi_temps,
  avis_clients,
};

/** Les workflows partagés livrés, tels quels, en une seule liste (lirePartages). */
export const PARTAGES: unknown = lirePartages(PARTAGES_PAR_FAMILLE);

export const WORKFLOWS = charger(FICHIERS, PARTAGES);

/** La copie que le clone voit et lance : tout workflow d'un fichier de spécialiste, et d'un partagé celle de son premier spécialiste. */
export const copieDuClone = (g: Graphe): boolean => {
  const nom = g.id.slice(g.metadata.specialiste.length + 1);
  const x = Array.isArray(PARTAGES) ? PARTAGES.find((y) => objet(y) && y.nom === nom && Array.isArray(y.specialistes) && y.specialistes.includes(g.metadata.specialiste)) : undefined;
  return !x || (x as { specialistes: string[] }).specialistes[0] === g.metadata.specialiste;
};

export function workflowDe(id: string): Graphe | null {
  return WORKFLOWS.get(id) ?? null;
}

/** Le nom d'un workflow sans le spécialiste qui en a une copie (« relance-facture ») : un seul nom pour un workflow partagé. */
export const nomDuWorkflow = (g: Graphe): string => {
  const prefixe = `${g.metadata.specialiste}.`;
  return g.id.startsWith(prefixe) ? g.id.slice(prefixe.length) : g.id;
};

/**
 * L'étape d'un workflow notée sur ce qu'elle écrit au journal (lot J2, episodes.etape et a_valider.etape) : « <nom du
 * workflow>:<étape> », deux identifiants du catalogue, rien d'autre ; null pour un workflow ou une étape qu'il ne connaît pas.
 */
export function etapeDuJournal(workflow: string, etape: string): string | null {
  const g = workflowDe(workflow);
  if (!g || !toutesLesEtapes(g).some((e) => e.id === etape)) return null;
  const nom = nomDuWorkflow(g);
  return nomSur(nom) && nomSur(etape) ? `${nom}:${etape}` : null;
}
