// Les noms vus (sous-lot 26.6 du plan 26, choix de Julien du 08.12.2026) : la file « À valider » montre des noms, jamais
// des codes. Un appel tiers proposé garde ses arguments exacts (c'est ce qui partira) ; à côté, pour un argument dont la
// valeur est un identifiant que la même tâche a lu dans le même service, le nom lu avec lui.
//
// Un programme relève les paires, jamais un modèle : dans le JSON rendu par une lecture tierce faite dans la tâche, un objet
// qui porte une clé d'identifiant et une clé de nom en donne une. Les paires restent dans la tâche (sa boucle, et l'état figé
// d'une reprise, chiffré avec lui) ; seules celles qu'une proposition nomme sont gardées avec elle, chiffrées, jusqu'à ce
// qu'elle soit close. Elles ne vont jamais au modèle ni dans les consignes, et ne décident rien : ni le sas, ni le genre, ni
// le plancher ne les lisent.

import { texteDuResultat, texteVu } from "./tiers";

/** Par service, chaque identifiant lu avec son nom ; null : lu avec deux noms différents, il n'en a aucun. */
export type NomsVus = Map<string, Map<string, string | null>>;

/** Les mêmes, tels qu'une reprise les fige (EtatBoucle.vus) : par service, les paires. */
export type NomsFiges = [string, [string, string | null][]][];

/** Les noms d'un aperçu, par argument : un nom, ou pour un tableau, un nom par élément (null : aucun). */
export type Noms = Record<string, string | (string | null)[]>;

export const BORNES_NOMS = {
  /** Signes d'un nom, au plus. */
  nom: 60,
  /** Signes d'un identifiant, au plus. */
  id: 100,
  /** Paires par service et par tâche. */
  parService: 200,
  /** Services par tâche. */
  services: 20,
  /** Profondeur parcourue dans un résultat. */
  profondeur: 8,
  /** Objets parcourus dans un résultat. */
  objets: 2000,
  /** Éléments d'un tableau d'arguments. */
  elements: 200,
};

/** Une clé d'identifiant : « id », « ids », ou finie par « _id », « Id » (« pipeline_id », « pipelineId »), ou « idList ». */
const cleId = (k: string) => /^ids?$|_ids?$|[a-z0-9]Ids?$|^id[A-Z]/.test(k);

/** Les clés de nom, dans l'ordre où elles comptent. */
const CLES_NOM = ["name", "title", "label", "display_name", "displayName", "full_name", "fullName", "subject", "nom", "titre"];

/** Une valeur d'identifiant : un texte court, ou un nombre fini, en texte ; null pour tout le reste. */
function valeurId(v: unknown): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t.length <= BORNES_NOMS.id ? t : null;
}

/** La paire d'un objet : son identifiant (« id », sinon sa seule clé d'identifiant) et son nom, nettoyé et borné. */
function paire(o: Record<string, unknown>): [string, string] | null {
  const ids = "id" in o ? [valeurId(o.id)] : Object.keys(o).filter((k) => cleId(k) && !/s$/.test(k)).map((k) => valeurId(o[k]));
  const id = ids.length === 1 ? ids[0] : null;
  if (!id) return null;
  const cle = CLES_NOM.find((k) => typeof o[k] === "string" && (o[k] as string).trim());
  // Le nom tel qu'il sort vers l'écran : sans caractère de contrôle ni invisible, sans le nom du fournisseur, borné.
  const nom = cle ? texteVu(o[cle] as string, BORNES_NOMS.nom) : "";
  return nom ? [id, nom] : null;
}

/** Le JSON d'un texte rendu : entier, sinon ligne à ligne ; ce qui ne se lit pas ne donne rien. */
function json(texte: string): unknown[] {
  try {
    return [JSON.parse(texte)];
  } catch {
    const l: unknown[] = [];
    for (const ligne of texte.split("\n")) {
      const t = ligne.trim();
      if (!t.startsWith("{") && !t.startsWith("[")) continue;
      try {
        l.push(JSON.parse(t));
      } catch {
        // Une ligne illisible : rien.
      }
    }
    return l;
  }
}

/** Une paire de plus pour un service : la même gardée, deux noms pour un identifiant n'en font aucun, bornée. */
function noter(vus: NomsVus, service: string, id: string, nom: string | null): void {
  let t = vus.get(service);
  if (!t) {
    if (vus.size >= BORNES_NOMS.services) return;
    t = new Map();
    vus.set(service, t);
  }
  if (t.has(id)) {
    if (t.get(id) !== nom) t.set(id, null);
  } else if (t.size < BORNES_NOMS.parService) t.set(id, nom);
}

/** Relever les paires d'un résultat de lecture tierce rendu au modèle (moteur.ts, la lecture faite dans la tâche). */
export function relever(vus: NomsVus, service: string, contenu: string): void {
  const texte = texteDuResultat(contenu);
  if (!texte) return;
  // En largeur, dans l'ordre du texte : la file ne garde que des objets, et s'arrête à la borne.
  const file: [unknown, number][] = json(texte).map((v) => [v, 0]);
  for (let i = 0; i < file.length && i < BORNES_NOMS.objets; i++) {
    const [v, p] = file[i];
    if (!v || typeof v !== "object" || p > BORNES_NOMS.profondeur) continue;
    if (!Array.isArray(v)) {
      const x = paire(v as Record<string, unknown>);
      if (x) noter(vus, service, x[0], x[1]);
    }
    for (const e of Array.isArray(v) ? v : Object.values(v)) if (e && typeof e === "object" && file.length < BORNES_NOMS.objets) file.push([e, p + 1]);
  }
}

/** Le nom d'une valeur d'argument : un texte, quelle que soit sa clé ; un nombre, seulement sous une clé d'identifiant. */
function nomDe(t: Map<string, string | null>, cle: string, v: unknown): string | null {
  const id = typeof v === "string" || (typeof v === "number" && cleId(cle)) ? valeurId(v) : null;
  return id ? (t.get(id) ?? null) : null;
}

/** Les noms d'arguments à partir de paires : à plat, ou dans un tableau de premier niveau ; rien si aucun n'est nommé. */
export function nommer(paires: Map<string, string | null>, args: Record<string, unknown>): Noms | undefined {
  const noms: Noms = {};
  for (const [k, v] of Object.entries(args)) {
    if (Array.isArray(v)) {
      if (v.length > BORNES_NOMS.elements) continue;
      const l = v.map((x) => nomDe(paires, k, x));
      if (l.some((x) => x !== null)) noms[k] = l;
    } else {
      const n = nomDe(paires, k, v);
      if (n) noms[k] = n;
    }
  }
  return Object.keys(noms).length ? noms : undefined;
}

/**
 * Les paires du service qu'une proposition nomme vraiment, à garder avec elle : seulement celles de ses arguments, jamais
 * une ambiguë.
 */
export function pairesPour(vus: NomsVus, service: string, args: Record<string, unknown>): [string, string][] {
  const t = vus.get(service);
  if (!t) return [];
  const noms = nommer(t, args);
  if (!noms) return [];
  const gardees = new Map<string, string>();
  for (const [k, v] of Object.entries(args))
    for (const x of Array.isArray(v) ? v : [v]) {
      const n = noms[k] && nomDe(t, k, x);
      if (n) gardees.set(valeurId(x)!, n);
    }
  return [...gardees];
}

/** Les paires figées par une reprise, relues : seulement ce qui a leur forme, dans leurs bornes. */
export function depuisEtat(x: unknown): NomsVus {
  const vus: NomsVus = new Map();
  if (!Array.isArray(x)) return vus;
  for (const s of x) {
    if (!Array.isArray(s) || typeof s[0] !== "string" || !Array.isArray(s[1])) continue;
    for (const p of s[1] as unknown[])
      if (Array.isArray(p) && valeurId(p[0]) === p[0] && (p[1] === null || (typeof p[1] === "string" && p[1].length <= BORNES_NOMS.nom)))
        noter(vus, s[0], p[0] as string, p[1] as string | null);
  }
  return vus;
}

/** Les paires d'une tâche, telles qu'une reprise les fige. */
export const versEtat = (vus: NomsVus): NomsFiges => [...vus].map(([s, t]) => [s, [...t]]);
