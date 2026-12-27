// Les groupes d'agents du titulaire (lot M2 de la barre). La porte les garde (/groupes) et rend la liste entière à chaque
// écriture ; la console relit chaque réponse et chaque envoi du navigateur, champ par champ. Des fonctions pures, sans React :
// les routes, l'écran et les essais les partagent.

import { AGENTS_MAX, estId, longueur, objet } from "./clone-agents";
import { prenomNormal } from "./clone-premiers-pas";

/** Les groupes d'un titulaire au plus (la porte, GROUPES_MAX). */
export const GROUPES_MAX = 100;
/** Le nom d'un groupe, en caractères, au plus (la porte, NOM_GROUPE_MAX). */
export const NOM_GROUPE_MAX = 80;

export type Membre = { agent: number };
/** Un groupe tel que l'écran le lit : ses membres dans l'ordre, archivés compris. */
export type GroupeVu = { id: number; nom: string; membres: Membre[] };
/** Un groupe tout juste dissocié : ce que l'écran renvoie, sans l'identifiant, pour annuler. */
export type Dissocie = GroupeVu & { rang: number };
/** Où ranger : en haut, en bas, avant ou après un agent. */
export type Place = "haut" | "bas" | { avant: Membre } | { apres: Membre };

// ---------- Champ par champ ; undefined : illisible ----------

/**
 * La règle d'un nom, la même des deux côtés (la porte, groupes.ts). Dans l'ordre : un émoji composé (une touche, un drapeau
 * de région, une suite jointe), gardé entier ; ce qui se lit comme un blanc, devenu une espace ; ce qui n'a aucune largeur,
 * retiré ; un autre signe de format, devenu une espace.
 */
const REGLE =
  /([#*0-9]\ufe0f\u20e3|\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}|\p{ExtPict}\p{EMod}?[\ufe0e\ufe0f]?(?:\u200d\p{ExtPict}\p{EMod}?[\ufe0e\ufe0f]?)*)|[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u200c\u2800\u3164\uffa0]|(\p{DI})|\p{Cf}/gu;
/** Les lettres se composent après : un signe retiré peut séparer une lettre de son accent. */
const nomPropre = (t: string) => prenomNormal(t.replace(REGLE, (_, emoji?: string, retire?: string) => emoji ?? (retire ? "" : " ")).replace(/\s+/g, " "));

function nomDe(v: unknown): string | undefined {
  // Trop long avant même de le nettoyer : un signe composé s'écrit décomposé en six unités au plus.
  const nom = typeof v === "string" && v.length <= 6 * NOM_GROUPE_MAX ? nomPropre(v) : "";
  return nom && longueur(nom) <= NOM_GROUPE_MAX ? nom : undefined;
}

function membreDe(v: unknown): Membre | undefined {
  const m = objet(v);
  return m && estId(m.agent) && Object.keys(m).length === 1 ? { agent: m.agent } : undefined;
}

/** Des membres lisibles, sans doublon. */
function membresDe(v: unknown): Membre[] | undefined {
  if (!Array.isArray(v) || v.length > AGENTS_MAX) return undefined;
  const l = v.map(membreDe).filter((m) => m !== undefined);
  return l.length === v.length && new Set(l.map((m) => m.agent)).size === l.length ? l : undefined;
}

const rangDe = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= GROUPES_MAX + AGENTS_MAX ? (v as number) : undefined);

function placeDe(v: unknown): Place | undefined {
  if (v === "haut" || v === "bas") return v;
  const p = objet(v);
  if (!p || Object.keys(p).length !== 1) return undefined;
  const avant = membreDe(p.avant);
  const apres = membreDe(p.apres);
  return avant ? { avant } : apres && { apres };
}

// ---------- Ce que la porte rend ----------

function groupeDe(v: unknown): GroupeVu | undefined {
  const g = objet(v);
  const nom = nomDe(g?.nom);
  const membres = membresDe(g?.membres);
  return g && estId(g.id) && nom && membres ? { id: g.id, nom, membres } : undefined;
}

/** La liste des groupes ({ groupes }), dans l'ordre ; null si elle n'est pas lisible en entier. */
export function groupesDe(v: unknown): GroupeVu[] | null {
  const l = objet(v)?.groupes;
  if (!Array.isArray(l) || l.length > GROUPES_MAX) return null;
  const groupes = l.map(groupeDe).filter((g) => g !== undefined);
  return groupes.length === l.length ? groupes : null;
}

/** Le groupe qu'une dissociation vient de rendre ({ dissocie }), ou null. */
export function dissocieDe(v: unknown): Dissocie | null {
  const d = objet(objet(v)?.dissocie);
  const g = groupeDe(d);
  const rang = rangDe(d?.rang);
  return g && rang !== undefined ? { ...g, rang } : null;
}

// ---------- Ce que le navigateur envoie, relu avant la porte ----------

type Champs = { nom: string; membres: Membre[]; groupe: number | null; place: Place; rang: number };
/** Le champ douteux ; « corps » : illisible, un champ de trop ou aucun. */
export type Refus = { champ: keyof Champs | "corps" };

const LECTEURS: { [C in keyof Champs]: (v: unknown) => Champs[C] | undefined } = {
  nom: nomDe,
  membres: membresDe,
  groupe: (v) => (v === null || estId(v) ? v : undefined),
  place: placeDe,
  rang: rangDe,
};

/** Un corps relu : ses champs exigés, ceux qu'il peut porter, rien d'autre. */
function relire<E extends keyof Champs, P extends keyof Champs>(v: unknown, exiges: readonly E[], permis: readonly P[]): (Pick<Champs, E> & Partial<Pick<Champs, P>>) | Refus {
  const c = objet(v);
  const connus: readonly (keyof Champs)[] = [...exiges, ...permis];
  if (!c || Object.keys(c).some((k) => !(connus as readonly string[]).includes(k))) return { champ: "corps" };
  const lu: Partial<Champs> = {};
  for (const k of connus) {
    if (c[k] === undefined && !(exiges as readonly string[]).includes(k)) continue;
    const x = LECTEURS[k](c[k]);
    if (x === undefined) return { champ: k };
    Object.assign(lu, { [k]: x });
  }
  return lu as Pick<Champs, E> & Partial<Pick<Champs, P>>;
}

/** Un groupe à créer (POST /groupes) : son nom, et ses membres s'il en a. */
export const creationDe = (v: unknown) => relire(v, ["nom"], ["membres"]);

/** Un groupe à renommer, à placer en haut ou en bas, ou les deux (PUT /groupes/:id). */
export function modificationDe(v: unknown) {
  const m = relire(v, [], ["nom", "place"]);
  if ("champ" in m) return m;
  if (typeof m.place === "object") return { champ: "place" as const };
  return Object.keys(m).length ? m : { champ: "corps" as const };
}

/** Un agent ou une sélection à ranger (PUT /groupes/membres) : dans un groupe, hors des groupes (null), ou à une autre place du sien. */
export function rangementDe(v: unknown) {
  const r = relire(v, ["membres"], ["groupe", "place"]);
  if ("champ" in r) return r;
  return r.groupe === undefined && r.place === undefined ? { champ: "place" as const } : r;
}

/** Une dissociation à annuler (POST /groupes/:id/retablir), avec ce qu'elle avait rendu. */
export const retablissementDe = (v: unknown) => relire(v, ["nom", "rang", "membres"], []);
