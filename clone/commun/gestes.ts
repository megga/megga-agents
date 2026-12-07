// Les gestes des workflows (plan 26, sous-lot W1, « le pont ») : une étape d'un workflow nomme un geste d'une famille
// d'applications (« geste_<famille>__<geste> »), jamais une application. La table des gestes, à côté du catalogue
// (atelier/gabarits/catalogue/_gestes.json), dit pour chaque geste les applications qui savent le faire : l'outil de leur
// serveur, et quels champs du geste lui passent. Écrite et relue par MEGGA, livrée avec le code ; un fichier invalide empêche
// le clone de démarrer, jamais en silence.
//
// La table oriente, elle n'autorise rien : le genre réel d'un outil reste celui du sas (genreTiers, executerOutil). Le genre
// qu'elle donne ne sert qu'au suivi de souillure des workflows au chargement (commun/workflows.ts), et seulement pour durcir :
// un geste « lire » y est une lecture, dont le résultat est souillé ; à l'exécution, toute réponse d'un outil tiers l'est,
// quel que soit ce genre.
//
// W1 ne livre qu'un geste, branché sur le serveur d'essai (« essai », au catalogue des essais seulement) : les vrais outils
// des applications (Stripe, Notion, …) ne sont pas encore relevés, aucun nom n'est inventé.

import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { definition } from "./specialistes";

export const VERSION_GESTES = 1;
/** Le préfixe d'une étape qui vise un geste : « geste_<famille>__<geste> ». */
export const PREFIXE_GESTE = "geste_";
/** Le champ d'entrée qui choisit l'application quand plusieurs savent faire le geste : il ne part jamais vers l'outil. */
export const CHAMP_APPLICATION = "application";
/**
 * Les clés de texte libre (un sujet, un corps, une consigne) : les seules qu'un contenu lu peut remplir (commun/workflows.ts,
 * qui la reprend). Ici, un champ du geste de texte libre ne passe qu'à un champ de l'outil de texte libre : un contenu lu
 * n'atteint jamais, par la table, un identifiant ou une adresse.
 */
export const TEXTE_LIBRE: readonly string[] = ["sujet", "corps", "prompt", "titre", "requete", "texte", "description"];
/**
 * Le nom d'un outil tiers tel que l'instance le garde (src/titulaire/tiers.ts, garder) : « t_<serveur>__<outil> », coupé à 64
 * signes, hors de [A-Za-z0-9_-] remplacé. Le serveur d'une application passée par le fournisseur de connexions ou par une clé
 * porte deux signes de plus que son nom court (« c-… », « k-… »).
 */
const NOM_TIERS_MAX = 64;
const nomTiersMax = (application: string, outil: string) => `t_c-${application}__${outil}`.length <= NOM_TIERS_MAX;

export type GenreGeste = "lire" | "engager";
export interface Correspondance {
  /** Le nom de l'outil chez le serveur de l'application. */
  outil: string;
  /** Champ du geste → champ de l'outil : seuls ceux-là passent. */
  champs: Record<string, string>;
}
export interface Geste {
  genre: GenreGeste;
  entree: { type: "object"; properties: Record<string, { type: string }>; required?: string[] };
  /** Par nom court d'application (commun/specialistes.ts, agents.servicePermis). */
  applications: Record<string, Correspondance>;
}

export class GestesInvalides extends Error {}

/** Une famille ou un geste : des minuscules et des chiffres, séparés par un tiret bas (jamais deux). */
const MOT = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
/** Le nom court d'une application : comme une famille, ou l'identifiant d'un serveur du catalogue (« essai-oauth »). */
const APPLICATION = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;
/** Un champ du geste. */
const CHAMP = /^[a-z_][a-z0-9_]*$/;
/** Le nom d'un outil chez son serveur (tel que l'instance le garde, rien n'y est remplacé), et d'un de ses champs. */
const OUTIL = /^[A-Za-z0-9_-]+$/;
const CHAMP_OUTIL = /^[A-Za-z0-9_]+$/;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
const TYPES = new Set(["string", "number", "integer", "boolean"]);
const BORNES = { gestes: 200, applications: 50, champs: 20, nom: 40, outil: 100 };

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const clesExactes = (o: Record<string, unknown>, requises: string[], facultatives: string[] = []) =>
  requises.every((k) => k in o) && Object.keys(o).every((k) => requises.includes(k) || facultatives.includes(k));
const forme = (v: unknown, re: RegExp, max: number): v is string => typeof v === "string" && v.length <= max && re.test(v) && !INTERDITS.has(v);
/** Un dictionnaire sans prototype. */
const vide = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** Un geste de la table, vérifié ; `nom` est « <famille>__<geste> », la famille connue de _familles.yaml. */
export function lireGeste(nom: string, x: unknown, familles: Record<string, string[]> = definition().familles): Geste {
  const refus = (m: string): never => {
    throw new GestesInvalides(`${nom} : ${m}`);
  };
  const [famille, geste, ...reste] = nom.split("__");
  if (reste.length || !forme(famille, MOT, BORNES.nom) || !forme(geste, MOT, BORNES.nom)) refus("nom invalide");
  if (!Object.hasOwn(familles, famille)) refus(`famille « ${famille} » inconnue`);
  if (!objet(x) || !clesExactes(x, ["genre", "entree", "applications"])) return refus("champs invalides");
  if (x.genre !== "lire" && x.genre !== "engager") refus("genre invalide");

  const ent = x.entree;
  if (!objet(ent) || !clesExactes(ent, ["type", "properties"], ["required"]) || ent.type !== "object" || !objet(ent.properties)) return refus("entrée invalide");
  const champs = Object.keys(ent.properties);
  if (champs.length > BORNES.champs) refus("entrée invalide");
  const properties = vide<{ type: string }>();
  for (const k of champs) {
    const p = (ent.properties as Record<string, unknown>)[k];
    // « application » choisit l'application : jamais un champ du geste.
    if (!forme(k, CHAMP, BORNES.nom) || k === CHAMP_APPLICATION) refus(`champ « ${k} » invalide`);
    if (!objet(p) || !clesExactes(p, ["type"]) || !TYPES.has(String(p.type))) refus(`champ « ${k} » invalide`);
    properties[k] = { type: String((p as { type: string }).type) };
  }
  const requis = ent.required;
  if (requis !== undefined && (!Array.isArray(requis) || requis.some((k) => typeof k !== "string" || !champs.includes(k)) || new Set(requis).size !== requis.length)) refus("entrée invalide");

  const apps = x.applications;
  if (!objet(apps) || !Object.keys(apps).length || Object.keys(apps).length > BORNES.applications) return refus("applications invalides");
  const applications = vide<Correspondance>();
  for (const [app, c] of Object.entries(apps)) {
    if (!forme(app, APPLICATION, BORNES.nom)) refus(`application « ${app} » invalide`);
    if (!objet(c) || !clesExactes(c, ["outil", "champs"]) || !forme(c.outil, OUTIL, BORNES.outil) || !objet(c.champs)) return refus(`${app} : correspondance invalide`);
    // Un nom que l'instance couperait : l'outil serait introuvable, refusé ici plutôt qu'à la première étape.
    if (!nomTiersMax(app, c.outil as string)) refus(`${app} : nom d'outil trop long`);
    const vers = vide<string>();
    const pris = new Set<string>();
    for (const [de, a] of Object.entries(c.champs)) {
      // Un champ du geste vers un seul champ de l'outil, jamais deux champs du geste vers le même.
      if (!champs.includes(de) || !forme(a, CHAMP_OUTIL, BORNES.outil) || pris.has(a)) refus(`${app} : champ « ${de} » invalide`);
      // Un champ de texte libre (qu'un contenu lu peut remplir) ne passe qu'à un champ de texte libre.
      if (TEXTE_LIBRE.includes(de) && !TEXTE_LIBRE.includes(a as string)) refus(`${app} : texte libre « ${de} » vers « ${String(a)} »`);
      pris.add(a as string);
      vers[de] = a as string;
    }
    // Un champ requis du geste part toujours : chaque application le reçoit.
    for (const k of (requis as string[] | undefined) ?? []) if (!Object.hasOwn(vers, k)) refus(`${app} : champ requis « ${k} » sans correspondance`);
    applications[app] = { outil: c.outil as string, champs: vers };
  }
  return {
    genre: x.genre as GenreGeste,
    entree: { type: "object", properties, ...(requis ? { required: [...(requis as string[])] } : {}) },
    applications,
  };
}

/** La table entière, vérifiée : un geste invalide la refuse toute. */
export function lireGestes(x: unknown, familles?: Record<string, string[]>): Map<string, Geste> {
  if (!objet(x) || !clesExactes(x, ["version", "gestes"]) || x.version !== VERSION_GESTES || !objet(x.gestes)) throw new GestesInvalides("gestes : table invalide");
  const noms = Object.keys(x.gestes);
  if (!noms.length || noms.length > BORNES.gestes) throw new GestesInvalides("gestes : table invalide");
  return new Map(noms.map((n) => [n, lireGeste(n, (x.gestes as Record<string, unknown>)[n], familles)]));
}

/** Les gestes livrés, vérifiés au chargement : un fichier invalide empêche le clone de démarrer. */
export const GESTES = lireGestes(table);

/** Le geste d'une étape « geste_<famille>__<geste> », ou null. */
export function gesteDe(toolId: unknown): { nom: string; geste: Geste } | null {
  if (typeof toolId !== "string" || !toolId.startsWith(PREFIXE_GESTE)) return null;
  const nom = toolId.slice(PREFIXE_GESTE.length);
  const geste = GESTES.get(nom);
  return geste ? { nom, geste } : null;
}

export const estGeste = (toolId: unknown): boolean => typeof toolId === "string" && toolId.startsWith(PREFIXE_GESTE);
