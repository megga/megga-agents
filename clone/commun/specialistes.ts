// La définition du spécialiste, lue comme le noyau Python la lit (noyau/specialistes.py).
//
// Les 283 spécialistes du catalogue (atelier/gabarits/catalogue) sont écrits une fois, dans leur fichier. Le noyau les
// exporte (specialistes.json, `python -m noyau.specialistes`) ; les mêmes règles la relisent ici, et les mêmes cas
// (specialistes.cas.json) sont vérifiés des deux côtés (test/specialistes.test.ts, tests/test_specialistes.py).
//
// familles : le lien entre spécialiste et application (sous-lot 26.3), une table de MEGGA écrite à côté du catalogue
// (atelier/gabarits/catalogue/_familles.yaml) : chaque famille avec les noms courts des applications qui en relèvent, et
// les familles de chaque spécialiste. Rien n'y entre qui vienne d'un fournisseur de connexions. Elle oriente, elle
// n'autorise rien.
//
// metiers : l'autre table de MEGGA (catalogue/_metiers.yaml), les métiers qui relient un spécialiste à un workflow ; ceux d'un
// spécialiste viennent de son en-tête (aucun : liste vide). Le métier de la configuration d'un agent est autre chose.

import exporte from "./specialistes.json";

/** Un métier : son genre (ce que fait l'entreprise, ou un travail que toute entreprise peut avoir), ses familles, ses garde-fous. */
export interface Metier {
  genre: string;
  familles: string[];
  garde_fous: string[];
}

export interface Specialiste {
  id: string;
  nom: string;
  metiers: string[];
  description: string;
  categorie: string;
  garde_fous: string[];
  familles_applications: string[];
  role: string;
}

export interface Definition {
  version: number;
  garde_fous: Record<string, string>;
  /** Les familles d'applications : chacune avec les noms courts des applications qui en relèvent. */
  familles: Record<string, string[]>;
  metiers: Record<string, Metier>;
  specialistes: Specialiste[];
}

export const VERSION = 3;
const GENRES = ["secteur", "fonction"];
const CHAMPS_METIER = ["genre", "familles", "garde_fous"];
const CHAMPS = ["id", "nom", "metiers", "description", "categorie", "garde_fous", "familles_applications", "role"];
/** Un identifiant de spécialiste ou de catégorie : des minuscules et des chiffres, séparés par des traits d'union. */
const IDENTIFIANT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/**
 * Un nom de garde-fou, un métier, une famille d'applications, le nom court d'une application : séparés par des tirets bas (la
 * forme que la carte « Connecter » accepte).
 */
const FAMILLE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
/**
 * Les longueurs, en caractères, au plus ; les nombres de familles (d'un spécialiste ou d'un métier, de la définition),
 * d'applications (d'une famille) et de métiers (de la définition), au plus.
 */
const BORNES = { id: 80, nom: 120, description: 1000, categorie: 40, role: 8000, garde_fou: 4000, famille: 40, familles: 20, vocabulaire: 40, application: 40, applications: 50, metiers: 40 };
/** Tiret long, tiret moyen, point médian. */
const INTERDITS = /[—–·]/;
/** Un texte dit quelque chose : autre chose que des espaces et des retours à la ligne. */
const PLEIN = /[^ \t\n\r]/;

export class DefinitionInvalide extends Error {}

const refus = (message: string): never => {
  throw new DefinitionInvalide(message);
};

/** La longueur comme Python la compte : en caractères (points de code), pas en unités UTF-16. */
const longueur = (v: string) => [...v].length;

function texte(nom: string, v: unknown, maximum: number): string {
  if (typeof v !== "string" || !PLEIN.test(v)) return refus(`${nom} : un texte`);
  if (longueur(v) > maximum) refus(`${nom} : trop long`);
  if (INTERDITS.test(v)) refus(`${nom} : pas de tiret long ni de point médian`);
  return v;
}

function identifiant(nom: string, v: unknown, forme: RegExp, maximum: number): string {
  if (typeof v !== "string" || longueur(v) > maximum || !forme.test(v)) return refus(`${nom} : identifiant non valable`);
  return v;
}

/** Une liste de textes, sans doublon. */
function liste(nom: string, v: unknown, maximum?: number): string[] {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string") || new Set(v).size !== v.length) return refus(`${nom} : une liste sans doublon`);
  if (maximum !== undefined && v.length > maximum) refus(`${nom} : trop long`);
  return v as string[];
}

/** Un objet ; avec `cles`, ces clés exactement (aucune de plus, aucune de moins). */
function objet(nom: string, v: unknown, cles?: string[]): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return refus(`${nom} : un objet`);
  const o = v as Record<string, unknown>;
  if (cles && (Object.keys(o).length !== cles.length || !cles.every((k) => Object.hasOwn(o, k)))) refus(`${nom} : ${cles.join(", ")}`);
  return o;
}

/**
 * Une définition validée, telle quelle ; DefinitionInvalide sinon. Les mêmes règles que `lire` (noyau/specialistes.py) :
 * aucune valeur n'est convertie, aucun champ inconnu n'est accepté.
 */
export function lireDefinition(x: unknown): Definition {
  const d = objet("définition", x, ["version", "garde_fous", "familles", "metiers", "specialistes"]);
  if (d.version !== VERSION) refus(`version : ${VERSION}`);
  const gardeFous: Record<string, string> = {};
  for (const [nom, t] of Object.entries(objet("garde_fous", d.garde_fous))) {
    identifiant("garde_fous", nom, FAMILLE, BORNES.famille);
    gardeFous[nom] = texte(`garde_fous.${nom}`, t, BORNES.garde_fou);
  }
  const vocabulaire: Record<string, string[]> = {};
  const familles = Object.entries(objet("familles", d.familles));
  if (familles.length > BORNES.vocabulaire) refus("familles : trop long");
  for (const [nom, applications] of familles) {
    identifiant("familles", nom, FAMILLE, BORNES.famille);
    if (!liste(`familles.${nom}`, applications, BORNES.applications).length) refus(`familles.${nom} : une liste non vide`);
    for (const a of applications as string[]) identifiant(`familles.${nom}`, a, FAMILLE, BORNES.application);
    vocabulaire[nom] = [...(applications as string[])];
  }
  const metiers: Record<string, Metier> = {};
  const lus = Object.entries(objet("metiers", d.metiers));
  if (lus.length > BORNES.metiers) refus("metiers : trop long");
  for (const [nom, brut] of lus) {
    identifiant("metiers", nom, FAMILLE, BORNES.famille);
    const m = objet(`metiers.${nom}`, brut, CHAMPS_METIER);
    if (typeof m.genre !== "string" || !GENRES.includes(m.genre)) refus(`metiers.${nom}.genre : ${GENRES.join(" ou ")}`);
    const siennes = liste(`metiers.${nom}.familles`, m.familles, BORNES.familles);
    if (siennes.some((f) => !Object.hasOwn(vocabulaire, f))) refus(`metiers.${nom}.familles : famille inconnue`);
    const garde = liste(`metiers.${nom}.garde_fous`, m.garde_fous);
    if (garde.some((g) => !Object.hasOwn(gardeFous, g))) refus(`metiers.${nom}.garde_fous : garde-fou inconnu`);
    metiers[nom] = { genre: m.genre as string, familles: [...siennes], garde_fous: [...garde] };
  }
  if (!Array.isArray(d.specialistes) || !d.specialistes.length) refus("specialistes : une liste non vide");
  const vus = new Set<string>();
  const specialistes = (d.specialistes as unknown[]).map((brut, i): Specialiste => {
    const s = objet(`specialistes.${i}`, brut, CHAMPS);
    const id = identifiant("id", s.id, IDENTIFIANT, BORNES.id);
    if (vus.has(id)) refus(`${id} : identifiant déjà pris`);
    vus.add(id);
    const siens = liste(`${id}.metiers`, s.metiers);
    if (siens.some((m) => !Object.hasOwn(metiers, m))) refus(`${id}.metiers : métier inconnu`);
    const garde = liste(`${id}.garde_fous`, s.garde_fous);
    if (garde.some((g) => !Object.hasOwn(gardeFous, g))) refus(`${id}.garde_fous : garde-fou inconnu`);
    const siennes = liste(`${id}.familles_applications`, s.familles_applications, BORNES.familles);
    if (siennes.some((f) => !Object.hasOwn(vocabulaire, f))) refus(`${id}.familles_applications : famille inconnue`);
    return {
      id,
      nom: texte(`${id}.nom`, s.nom, BORNES.nom),
      metiers: [...siens],
      description: texte(`${id}.description`, s.description, BORNES.description),
      categorie: identifiant(`${id}.categorie`, s.categorie, IDENTIFIANT, BORNES.categorie),
      garde_fous: [...garde],
      familles_applications: [...siennes],
      role: texte(`${id}.role`, s.role, BORNES.role),
    };
  });
  return { version: VERSION, garde_fous: gardeFous, familles: vocabulaire, metiers, specialistes };
}

/** Le spécialiste de cet identifiant, ou null. */
export function specialiste(d: Definition, id: unknown): Specialiste | null {
  return typeof id === "string" ? (d.specialistes.find((s) => s.id === id) ?? null) : null;
}

/** Les textes des garde-fous d'un spécialiste, dans l'ordre de son en-tête ; aucun s'il n'en a pas. null s'il est inconnu. */
export function gardeFousDe(d: Definition, id: unknown): string[] | null {
  const s = specialiste(d, id);
  return s ? s.garde_fous.map((g) => d.garde_fous[g]) : null;
}

/** Le gabarit d'un spécialiste : ses garde-fous, dans l'ordre de son en-tête, puis son rôle. null s'il est inconnu. */
export function gabarit(d: Definition, id: unknown): string | null {
  const s = specialiste(d, id);
  return s ? [...(gardeFousDe(d, id) as string[]), s.role].join("\n\n") : null;
}

/** Les noms courts des applications des familles d'un spécialiste, sans doublon ; aucune s'il est inconnu. */
export function applicationsDe(d: Definition, id: unknown): string[] {
  return [...new Set((specialiste(d, id)?.familles_applications ?? []).flatMap((f) => d.familles[f]))];
}

let lue: Definition | null = null;

/** La définition exportée, relue et validée une fois par isolat, à son premier usage. */
export function definition(): Definition {
  lue ??= lireDefinition(exporte);
  return lue;
}
