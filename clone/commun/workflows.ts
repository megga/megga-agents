// Les workflows des spécialistes (plan 26, sous-lot W0) : de la donnée, jamais du code. Un fichier par spécialiste, à côté
// du catalogue (atelier/gabarits/catalogue/_workflows/<spécialiste>.json), qui contient la liste de ses workflows, et un fichier des
// workflows partagés entre plusieurs spécialistes (_workflows/_partages.json, sous-lot W2, recopiés sous chacun). Écrits et
// relus par MEGGA, livrés avec le code : jamais le texte d'un fournisseur ni d'un modèle, jamais enregistrés à la volée.
//
// La forme est le format JSON de workflows dynamiques repris d'un framework libre, réduit à quatre entrées : « mapping » (une correspondance),
// « tool » (un outil du clone, ou un geste d'une famille d'applications, sous-lot W1 : commun/gestes.ts), « agent » (la rédaction, ou
// l'extraction vers un schéma déclaré, sous-lot W1, par la passerelle) et « conditional » (un seul niveau). Ni boucle,
// ni workflow imbriqué, ni attente datée ; ETAPES_MAX étapes au plus. Ce fichier ne fait que les lire et les vérifier :
// un graphe invalide est refusé, jamais réparé.
//
// Ce qu'un outil lit (un mail, l'agenda, la réponse d'un outil tiers) est écrit par d'autres : ce qui en vient est « souillé », jusqu'au bout du graphe. Il
// n'alimente que des clés de texte libre (TEXTE_LIBRE), jamais un identifiant ni une date, et ne décide jamais d'une condition.
// Seule exception (W1) : un champ déclaré « format: email » (de l'entrée ou d'une extraction) peut remplir une autre clé, et
// l'interprète vérifie à l'exécution que l'adresse est celle du titulaire ou d'une personne qu'il a confirmée. Une clé peut aussi
// recevoir l'adresse du titulaire lui-même (« { "titulaire": "courriel" } », W2), lue de son compte par l'interprète : jamais
// une adresse choisie par le modèle. Ils sont exécutés par un seul interprète, dans l'instance du titulaire
// (src/titulaire/workflows.ts).

import relanceFacture from "../../atelier/gabarits/catalogue/_workflows/finance-bookkeeper-controller.json";
import partages from "../../atelier/gabarits/catalogue/_workflows/_partages.json";
import { CHAMP_APPLICATION, gesteDe, estGeste, TEXTE_LIBRE } from "./gestes";
import { definition, specialiste } from "./specialistes";
import { OUTILS_CLONE } from "../src/titulaire/outils";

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

export type Valeur = string | number | boolean | null;
/**
 * Une source de correspondance : un gabarit, une valeur de l'entrée, une valeur rendue par une étape d'avant, ou l'adresse du
 * titulaire lui-même (W2), lue de son compte.
 */
export type Source = { template: string } | { initData: true; path: string } | { step: string; path: string } | { titulaire: "courriel" };
export type Predicat =
  | { op: "in"; value: { path: string }; set: Valeur[] }
  | { op: "eq" | "ne"; value: { path: string }; equals: Valeur }
  | { op: "exists"; value: { path: string } };

export type Correspondance = { type: "mapping"; id: string; mapConfig: string };
export type EtapeOutil = { type: "tool"; id: string; toolId: string };
/** Un champ d'une extraction : un texte borné, un nombre, oui/non, une date (AAAA-MM-JJ) ou une adresse. */
export type ChampExtrait = { type: "string"; maxLength: number } | { type: "string"; format: "date" | "email" } | { type: "number" } | { type: "boolean" };
/** Le schéma qu'une étape d'extraction déclare : un objet plat, CLES_MAX champs au plus. */
export interface SchemaExtraction {
  type: "object";
  properties: Record<string, ChampExtrait>;
  required?: string[];
}
/** `schema` : seulement pour l'agent « extraction », et alors obligatoire. */
export type EtapeAgent = { type: "agent"; id: string; agentId: string; schema?: SchemaExtraction };
export type Condition = { type: "conditional"; id: string; steps: (EtapeOutil | EtapeAgent)[]; predicates: Predicat[] };
export type Entree = Correspondance | EtapeOutil | EtapeAgent | Condition;

export interface Graphe {
  id: string;
  description?: string;
  metadata: { specialiste: string; version: number; source: "MEGGA" };
  inputSchema: { type: "object"; properties: Record<string, { type: string; format?: "email" }>; required?: string[] };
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

/** Le nombre d'étapes « agent » d'un graphe, conditions comprises : chacune (rédaction ou extraction) paie le poids d'un brouillon. */
export const redactionsDe = (g: Graphe): number =>
  g.graph.reduce((n, e) => n + (e.type === "agent" ? 1 : e.type === "conditional" ? e.steps.filter((s) => s.type === "agent").length : 0), 0);

export type Reference = { initData: string } | { step: string; path: string } | { invalide: string };

/** Une référence lue (le texte entre « ${ » et « } ») : l'entrée (une clé) ou une étape (son identifiant et le chemin dans son résultat). */
export function lireReference(r: string): Reference {
  const init = /^initData\.([a-z_][a-z0-9_]*)$/.exec(r);
  if (init) return { initData: init[1] };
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

/** Le schéma d'une extraction, vérifié : un objet plat, des champs nommés de l'un des types permis, chacun borné. */
function schemaSur(s: unknown): boolean {
  if (!objet(s) || !clesExactes(s, ["type", "properties"], ["required"]) || s.type !== "object" || !objet(s.properties)) return false;
  const champs = Object.keys(s.properties);
  if (!champs.length || champs.length > CLES_MAX) return false;
  for (const k of champs) {
    const p = (s.properties as Record<string, unknown>)[k];
    if (!cleSure(k) || !objet(p)) return false;
    const ok =
      (p.type === "string" && clesExactes(p, ["type", "maxLength"]) && Number.isInteger(p.maxLength) && (p.maxLength as number) >= 1 && (p.maxLength as number) <= EXTRAIT_TEXTE_MAX) ||
      (p.type === "string" && clesExactes(p, ["type", "format"]) && (p.format === "date" || p.format === "email")) ||
      ((p.type === "number" || p.type === "boolean") && clesExactes(p, ["type"]));
    if (!ok) return false;
  }
  return s.required === undefined || (Array.isArray(s.required) && s.required.every((k, i, l) => typeof k === "string" && champs.includes(k) && l.indexOf(k) === i));
}

/** Le format déclaré d'un champ rendu par l'étape d'extraction `etape` de ce graphe (conditions comprises), s'il en a un. */
export function formatExtrait(g: Graphe, etape: string, champ: string): string | undefined {
  for (const e of g.graph)
    for (const s of e.type === "conditional" ? e.steps : [e])
      if (s.id === etape) return s.type === "agent" && s.schema && Object.hasOwn(s.schema.properties, champ) ? (s.schema.properties[champ] as { format?: string }).format : undefined;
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
  if (!objet(meta) || !clesExactes(meta, ["specialiste", "version", "source"]) || meta.source !== "MEGGA" || typeof meta.specialiste !== "string" || !Number.isInteger(meta.version) || (meta.version as number) < 1)
    refus(`${id} : métadonnées invalides`);
  const spec = (meta as { specialiste: string }).specialiste;
  // L'identifiant porte son spécialiste : « <spécialiste>.<nom> ».
  if (!id.startsWith(`${spec}.`) || !nomSur(spec) || !nomSur(id.slice(spec.length + 1))) refus(`${id} : identifiant invalide`);
  if (g.description !== undefined && (typeof g.description !== "string" || g.description.length > 500)) refus(`${id} : description invalide`);

  // L'entrée : des champs simples, nommés ; ceux qui sont requis en font partie.
  const ent = g.inputSchema;
  if (!objet(ent) || !clesExactes(ent, ["type", "properties"], ["required"]) || ent.type !== "object" || !objet(ent.properties)) return refus(`${id} : entrée invalide`);
  const champs = Object.keys(ent.properties);
  if (champs.length > CLES_MAX || champs.some((k) => !cleSure(k) || !objet((ent.properties as Record<string, unknown>)[k])))
    refus(`${id} : entrée invalide`);
  for (const k of champs) {
    const p = (ent.properties as Record<string, Record<string, unknown>>)[k];
    // Un champ d'adresse le dit (« format: email ») : vérifié au lancement, avant toute rédaction payée.
    const ok = clesExactes(p, ["type"], ["format"]) && TYPES_ENTREE.has(String(p.type)) && (p.format === undefined || (p.format === "email" && p.type === "string"));
    if (!ok) refus(`${id} : entrée « ${k} » invalide`);
  }
  if (ent.required !== undefined && (!Array.isArray(ent.required) || ent.required.some((k) => typeof k !== "string" || !champs.includes(k)))) refus(`${id} : entrée invalide`);
  if (!objet(g.outputSchema) || g.outputSchema.type !== "object") refus(`${id} : sortie invalide`);

  if (!Array.isArray(g.graph) || !g.graph.length) return refus(`${id} : aucune étape`);
  // Toutes les étapes comptent, celles d'une condition comprises.
  const total = g.graph.reduce((n: number, e: unknown) => n + 1 + (objet(e) && Array.isArray(e.steps) ? e.steps.length : 0), 0);
  if (total > ETAPES_MAX) refus(`${id} : ${ETAPES_MAX} étapes au plus`);

  // Les identifiants pris (chacun une seule fois dans le graphe), et les étapes finies avant celle qu'on lit : une référence
  // ne vise qu'une étape d'avant.
  const pris = new Set<string>();
  const vus = new Set<string>();
  const nouvelle = (e: Record<string, unknown>) => {
    if (!nomSur(e.id) || pris.has(e.id)) refus(`${id} : identifiant d'étape invalide ou repris`);
    pris.add(e.id as string);
  };
  // Les étapes souillées (un contenu lu, ou ce qui en vient), et l'étape d'avant, dont la suivante reçoit le résultat.
  const souillees = new Set<string>();
  /** Les champs déclarés « format: email » de chaque étape d'extraction (W1) : les seuls d'une étape souillée à pouvoir remplir une adresse. */
  const adressesExtraites = new Map<string, string[]>();
  /** Les clés que l'adresse du titulaire remplit, par correspondance (W2) : aucune référence ne les lit. */
  const duTitulaire = new Map<string, string[]>();
  const versLeTitulaire = (step: unknown, path: unknown) => typeof path === "string" && !!duTitulaire.get(step as string)?.includes(path.split(".")[0]);
  let precedente: string | null = null;
  // Un geste est une lecture si la table le dit « lire » (W1, lecture) : ce genre ne sert qu'ici, à durcir (le sas garde le sien).
  /** Une étape simple est souillée si elle lit, ou si l'agent rédige à partir d'une entrée souillée. */
  const souillee = (s: Record<string, unknown>) => lecture(s) || (s.type === "agent" && precedente !== null && souillees.has(precedente));
  const avant = (etape: unknown) => typeof etape === "string" && vus.has(etape);
  const simple = (e: Record<string, unknown>, dedans: boolean) => {
    if (e.type === "tool") {
      if (!clesExactes(e, ["type", "id", "toolId"])) refus(`${id} : étape outil invalide`);
      // Un outil du clone de la liste, ou un geste de la table des gestes (W1) : rien d'autre.
      if (!OUTILS_WORKFLOW.some((o) => e.toolId === `clone_${o}`) && !gesteDe(e.toolId)) refus(`${id} : outil « ${String(e.toolId)} » non permis`);
    } else if (e.type === "agent") {
      // Un schéma, seulement pour l'extraction (W1), et alors obligatoire.
      if (!clesExactes(e, e.agentId === "extraction" ? ["type", "id", "agentId", "schema"] : ["type", "id", "agentId"])) refus(`${id} : étape agent invalide`);
      if (!(AGENTS_WORKFLOW as readonly string[]).includes(String(e.agentId))) refus(`${id} : agent « ${String(e.agentId)} » non permis`);
      if (e.agentId === "extraction") {
        if (!schemaSur(e.schema)) refus(`${id} : schéma d'extraction invalide`);
        const p = (e.schema as SchemaExtraction).properties;
        adressesExtraites.set(e.id as string, Object.keys(p).filter((k) => (p[k] as { format?: string }).format === "email"));
      }
    } else refus(`${id} : entrée « ${String(e.type)} » non permise${dedans ? " dans une condition" : ""}`);
  };
  for (const brute of g.graph as unknown[]) {
    if (!objet(brute)) return refus(`${id} : étape invalide`);
    const e = brute;
    nouvelle(e);
    if (e.type === "mapping") {
      if (!clesExactes(e, ["type", "id", "mapConfig"]) || typeof e.mapConfig !== "string") refus(`${id} : correspondance invalide`);
      let cfg: unknown;
      try {
        cfg = JSON.parse(e.mapConfig as string);
      } catch {
        refus(`${id} : correspondance illisible`);
      }
      if (!objet(cfg) || !Object.keys(cfg).length || Object.keys(cfg).length > CLES_MAX) return refus(`${id} : correspondance invalide`);
      for (const [cle, s] of Object.entries(cfg)) {
        if (!cleSure(cle) || !objet(s)) refus(`${id} : correspondance invalide`);
        const src = s as Record<string, unknown>;
        // Les étapes d'où la clé tire sa valeur.
        const sources: unknown[] = [];
        if (clesExactes(src, ["template"])) {
          if (typeof src.template !== "string" || src.template.length > GABARIT_MAX) refus(`${id} : gabarit invalide`);
          const gabarit = src.template as string;
          for (const x of gabarit.matchAll(REFERENCE)) {
            const r = lireReference(x[1]);
            if ("invalide" in r) refus(`${id} : référence « ${r.invalide} » invalide`);
            else if ("initData" in r && !champs.includes(r.initData)) refus(`${id} : entrée « ${r.initData} » inconnue`);
            else if ("step" in r && !avant(r.step)) refus(`${id} : étape « ${r.step} » inconnue`);
            else if ("step" in r && versLeTitulaire(r.step, r.path)) refus(`${id} : l'adresse du titulaire n'est pas reprise`);
            else if ("step" in r) {
              sources.push(r.step);
              // La consigne de la rédaction : un contenu lu n'y entre que dans un bloc balisé (« <x>…</x> »), où il arrive échappé.
              if (cle === "prompt" && souillees.has(r.step) && !dansUneBalise(gabarit, x.index, x[0].length)) refus(`${id} : un contenu lu hors balise dans « prompt »`);
            }
          }
        } else if (clesExactes(src, ["initData", "path"])) {
          if (src.initData !== true || typeof src.path !== "string" || !champs.includes(src.path)) refus(`${id} : entrée « ${String(src.path)} » inconnue`);
        } else if (clesExactes(src, ["step", "path"])) {
          if (!avant(src.step)) refus(`${id} : étape « ${String(src.step)} » inconnue`);
          if (!cheminSur(src.path)) refus(`${id} : chemin invalide`);
          if (versLeTitulaire(src.step, src.path)) refus(`${id} : l'adresse du titulaire n'est pas reprise`);
          sources.push(src.step);
        } else if (clesExactes(src, ["titulaire"])) {
          // L'adresse du titulaire lui-même (W2) : rien d'autre ne se lit de son compte, et elle ne remplit qu'une clé d'adresse
          // de l'outil du clone qui suit.
          if (src.titulaire !== "courriel") refus(`${id} : correspondance invalide`);
          const suivante = (g.graph as unknown[])[(g.graph as unknown[]).indexOf(brute) + 1];
          if (!Object.hasOwn(CLES_DU_TITULAIRE, cle) || !objet(suivante) || suivante.type !== "tool" || suivante.toolId !== CLES_DU_TITULAIRE[cle])
            refus(`${id} : l'adresse du titulaire ne remplit pas « ${cle} »`);
          duTitulaire.set(e.id as string, [...(duTitulaire.get(e.id as string) ?? []), cle]);
        } else refus(`${id} : correspondance invalide`);
        if (sources.some((x) => souillees.has(x as string))) {
          // Une adresse déclarée d'une extraction, reprise telle quelle (jamais par un gabarit) : contrôlée à l'exécution (W1).
          const adresse = clesExactes(src, ["step", "path"]) && !!adressesExtraites.get(src.step as string)?.includes(src.path as string);
          if (!TEXTE_LIBRE.includes(cle) && !adresse) refus(`${id} : un contenu lu ne remplit pas « ${cle} »`);
          if (cle === "prompt" && !("template" in src)) refus(`${id} : un contenu lu hors balise dans « prompt »`);
          souillees.add(e.id as string);
        }
      }
    } else if (e.type === "conditional") {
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
        simple(s, true);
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
    } else {
      simple(e, false);
      if (souillee(e)) souillees.add(e.id as string);
    }
    vus.add(e.id as string);
    precedente = e.id as string;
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
  const graphes = contenu.map(verifier);
  for (const g of graphes) if (g.metadata.specialiste !== nom) throw new WorkflowInvalide(`${g.id} : rangé chez un autre spécialiste`);
  return graphes;
}

/** Les fichiers livrés, par spécialiste : un import par fichier, rien n'est lu d'ailleurs. */
export const FICHIERS: Record<string, unknown> = {
  "finance-bookkeeper-controller": relanceFacture,
};

/** Le graphe écrit-il au titulaire lui-même : une correspondance qui prend son adresse de son compte (« titulaire: courriel ») ? */
export const utiliseLeTitulaire = (g: Graphe): boolean => g.graph.some((e) => e.type === "mapping" && Object.values(correspondance(e)).some((s) => "titulaire" in s));

/**
 * Les champs « format: email » de l'entrée que l'interprète contrôle sans le titulaire (src/titulaire/workflows.ts,
 * correspondre) : ceux qu'une correspondance reprend tels quels (« initData ») vers une clé hors TEXTE_LIBRE. Une adresse en
 * texte libre passe sans contrôle ; reprise par un gabarit, ou après une pause, besoinDuTitulaire l'a déjà refusée.
 */
export function adressesControlees(g: Graphe): string[] {
  const props = g.inputSchema.properties;
  const champs = new Set<string>();
  for (const e of g.graph)
    if (e.type === "mapping")
      for (const [cle, s] of Object.entries(correspondance(e)))
        if ("initData" in s && props[s.path]?.format === "email" && !TEXTE_LIBRE.includes(cle)) champs.add(s.path);
  for (const k of recuesParLaPremiere(g)) if (props[k].format === "email") champs.add(k);
  return [...champs];
}

/**
 * Les champs de l'entrée qu'un outil ou un geste en première étape reçoit tels quels (src/titulaire/workflows.ts, outilDuClone
 * et pont) : les clés de son schéma, hors TEXTE_LIBRE. Sans le titulaire, comme une correspondance « initData ».
 */
function recuesParLaPremiere(g: Graphe): string[] {
  const e = g.graph[0];
  if (e.type !== "tool") return [];
  const schema = gesteDe(e.toolId)?.geste.entree ?? (OUTILS_CLONE.find((o) => `clone_${o.nom}` === e.toolId)?.schema as { properties?: Record<string, unknown> } | undefined);
  const cles = Object.keys(schema?.properties ?? {});
  return Object.keys(g.inputSchema.properties).filter((k) => cles.includes(k) && !TEXTE_LIBRE.includes(k));
}

/**
 * Le graphe a-t-il besoin du titulaire ? Vrai si, lancé sans lui (une routine, une demande où quelque chose a déjà été lu), il
 * peut échouer en cours de route, après avoir lu et compté son lancement. La règle est prudente : elle compte comme un échec
 * ce qui n'échoue que dans certains cas. Sans vraie boîte branchée, la pause n'efface pas l'entrée (pourBase). Une
 * « application » déclarée dans l'entrée mais laissée vide (absente) n'est pas un choix : le pont choisit seul. Sans lui, l'entrée est un contenu reçu
 * (src/titulaire/workflows.ts, correspondre) : elle ne remplit pas une clé hors TEXTE_LIBRE (par « initData », hors d'un champ
 * « format: email », ou par un gabarit « ${initData.x} »), ce qui en vient ne décide pas d'une condition et ne choisit pas
 * l'application d'un geste (pont : la correspondance juste avant le geste, souillée, qui porte « application » ; ou l'entrée
 * elle-même, pour un geste en première étape, si elle déclare « application »). Et avec une vraie boîte branchée, la pause
 * efface de l'état l'entrée et tout ce qui porte l'entrée ou un contenu lu (pourBase) : après une étape qui peut se mettre en
 * pause (peutPause), une référence à l'entrée ou à l'une de ces étapes d'avant la pause échoue. Le même suivi que l'interprète :
 * une correspondance qui reprend l'entrée ou un contenu lu le porte, la rédaction et l'extraction le gardent, une lecture le
 * rend, un autre outil ne le rend pas.
 */
export function besoinDuTitulaire(g: Graphe): boolean {
  const props = g.inputSchema.properties;
  /** Les étapes qui portent l'entrée ou un contenu lu ; la première étape reçoit l'entrée elle-même. */
  const portent = new Set<string>();
  /** Après une pause : l'entrée effacée, et les étapes qui la portaient, ou portaient un contenu lu, à ce moment-là. */
  let entreeEffacee = false;
  let effacees = new Set<string>();
  const pause = () => {
    entreeEffacee = true;
    effacees = new Set(portent);
  };
  /** L'étape suivante appelle un geste, seule ou dans une branche : elle reçoit cette correspondance (pont). */
  const versUnGeste = (s: Entree | undefined) => !!s && (s.type === "conditional" ? s.steps.some((b) => b.type === "tool" && estGeste(b.toolId)) : s.type === "tool" && estGeste(s.toolId));
  let precedente: string | null = null;
  const recoit = () => precedente === null || portent.has(precedente);
  for (const [i, e] of g.graph.entries()) {
    if (e.type === "mapping") {
      const cfg = correspondance(e);
      let porte = false;
      for (const [cle, s] of Object.entries(cfg)) {
        let vient = false;
        let adresse = false;
        if ("template" in s) {
          for (const x of s.template.matchAll(REFERENCE)) {
            const r = lireReference(x[1]);
            if ("initData" in r) {
              if (entreeEffacee) return true;
              vient = true;
            } else if ("step" in r && portent.has(r.step)) {
              if (effacees.has(r.step)) return true;
              vient = true;
            }
          }
        } else if ("initData" in s) {
          if (entreeEffacee) return true;
          vient = true;
          adresse = props[s.path]?.format === "email";
        } else if ("step" in s && portent.has(s.step)) {
          if (effacees.has(s.step)) return true;
          vient = true;
          adresse = formatExtrait(g, s.step, s.path) === "email";
        }
        if (!vient) continue;
        if (!TEXTE_LIBRE.includes(cle) && !adresse) return true;
        porte = true;
      }
      if (porte) {
        portent.add(e.id);
        // L'application d'un geste n'est jamais choisie par un contenu reçu : le pont refuse toute correspondance souillée qui
        // porte « application », juste avant le geste.
        if (Object.hasOwn(cfg, CHAMP_APPLICATION) && versUnGeste(g.graph[i + 1])) return true;
      }
    } else if (e.type === "conditional") {
      if (recoit()) return true;
      for (const s of e.steps)
        if (lecture(s)) {
          portent.add(s.id);
          portent.add(e.id);
        }
      if (e.steps.some(peutPause)) pause();
    } else if (e.type === "agent") {
      if (recoit()) portent.add(e.id);
    } else {
      // Un geste en première étape reçoit l'entrée elle-même : son « application » viendrait d'un contenu reçu.
      if (precedente === null && estGeste(e.toolId) && Object.hasOwn(props, CHAMP_APPLICATION)) return true;
      // Un outil ou un geste en première étape reçoit l'entrée elle-même : hors d'un champ « format: email », elle ne remplit
      // pas une clé hors TEXTE_LIBRE.
      if (precedente === null && recuesParLaPremiere(g).some((k) => props[k].format !== "email")) return true;
      if (lecture(e)) portent.add(e.id);
      if (peutPause(e)) pause();
    }
    precedente = e.id;
  }
  return false;
}

/**
 * Les workflows partagés (W2) : un workflow écrit une fois (_workflows/_partages.json), rattaché à plusieurs spécialistes.
 * Chaque entrée : son nom, la liste de ses spécialistes, et le workflow sans identifiant ni spécialiste. Il est recopié
 * sous chacun (« <spécialiste>.<nom> », ses métadonnées le nomment), puis chaque copie est vérifiée comme un workflow d'un
 * fichier de spécialiste : l'identifiant reste unique, le lancement et les droits ne changent pas.
 *
 * Un workflow en pause se reprend par son identifiant (reprendre, workflowDe), quelle que soit la copie : retirer un
 * spécialiste d'une entrée de _partages.json fait échouer les workflows en pause lancés sous sa copie (par ses agents, ou par
 * le clone si c'était le premier). Le clone ne lance que la copie du premier spécialiste (copieDuClone) : le déplacer ne change
 * que la copie de ses nouveaux lancements. Le JSON n'admet pas de commentaire, la règle est ici ; un essai fixe la copie retenue
 * de chaque workflow partagé.
 */
export function deplier(contenu: unknown): Record<string, Graphe[]> {
  if (!Array.isArray(contenu)) throw new WorkflowInvalide("partagés : une liste attendue");
  const parSpecialiste: Record<string, Graphe[]> = Object.create(null);
  const noms = new Set<string>();
  for (const x of contenu) {
    if (!objet(x) || !clesExactes(x, ["nom", "specialistes", "workflow"]) || !nomSur(x.nom) || noms.has(x.nom)) throw new WorkflowInvalide("partagés : entrée invalide");
    noms.add(x.nom);
    const specs = x.specialistes;
    if (!Array.isArray(specs) || !specs.length || specs.some((s, i) => !nomSur(s) || specs.indexOf(s) !== i)) throw new WorkflowInvalide(`${x.nom} : spécialistes invalides`);
    const w = x.workflow;
    if (!objet(w) || !clesExactes(w, ["metadata", "inputSchema", "outputSchema", "graph"], ["description"])) throw new WorkflowInvalide(`${x.nom} : workflow invalide`);
    if (!objet(w.metadata) || !clesExactes(w.metadata, ["version", "source"])) throw new WorkflowInvalide(`${x.nom} : métadonnées invalides`);
    for (const s of specs as string[]) {
      // Une copie par spécialiste : aucune ne partage d'objet avec une autre.
      const copie = structuredClone({ ...w, id: `${s}.${x.nom}`, metadata: { specialiste: s, ...w.metadata } });
      (parSpecialiste[s] ??= []).push(copie as unknown as Graphe);
    }
  }
  return parSpecialiste;
}

/**
 * Tous les workflows livrés, vérifiés au chargement : un fichier invalide empêche le clone de démarrer, jamais en silence. Les
 * partagés passent par le même contrôle que les fichiers des spécialistes (lireFichier) ; un identifiant repris est refusé.
 */
export function charger(fichiers: Record<string, unknown>, partages: unknown = []): Map<string, Graphe> {
  const tous = new Map<string, Graphe>();
  const sources = [...Object.entries(fichiers), ...Object.entries(deplier(partages))];
  for (const [nom, contenu] of sources)
    for (const g of lireFichier(nom, contenu)) {
      if (tous.has(g.id)) throw new WorkflowInvalide(`${g.id} : identifiant repris`);
      tous.set(g.id, g);
    }
  return tous;
}

/** Les workflows partagés livrés, tels quels. */
export const PARTAGES: unknown = partages;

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
