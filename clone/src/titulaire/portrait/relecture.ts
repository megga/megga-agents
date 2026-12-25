// La relecture des réponses du modèle pour le Portrait (écran 7, lot O5b), sans confiance : rien de ce qu'il rend n'est
// montré ni gardé sans avoir passé ici. La lecture rend un JSON fermé (consignes.ts) : seuls ses champs connus sont lus,
// chaque valeur relue, le reste jeté. Le livrable est un texte simple, borné à 250 mots.
//
// Ce qui est retiré : un identifiant hors des candidats ou en double ; un texte vide, trop long, avec un lien, une adresse,
// un secret ou un jeton du sas que la passerelle n'a pas pu rendre ; une tâche qui en redit une autre (60 % de ses mots, à
// plat, sans les mots vides). Le tiret long et le point médian sont remplacés comme le noyau le fait pour tout ce qu'un agent
// écrit (noyau/typographie.py, sans_artefacts) ; un texte qui en garde un après coup est retiré.

import { enForme } from "../../../commun/formes-unicode";
import { DOMAINES, GENRES, type Domaine, type Genre } from "../autonomie";
import { porteJeton } from "../../../passerelle/src/pseudonymes";
import { contientSecret } from "../secrets";
import { BORNES } from "./consignes";

export type Lecture = { equipe: { specialiste: string; tache: string }[]; taches: { texte: string; domaine: Domaine; genre: Genre }[] };

export const TACHE_MAX = BORNES.tache;
export const PUCE_MAX = 60;
export const PUCES_MAX = 3;
export const EQUIPE_MAX = 3;
export const MOTS_MAX = 250;
/** La part des mots d'une tâche, à plat, au-delà de laquelle elle redit une autre. */
export const RECOUVREMENT = 0.6;
/**
 * Une valeur inconnue du modèle : de l'administratif, et un genre que l'autonomie ne laisse jamais faire seul. Le genre ne
 * sert qu'au niveau de la mission (onboarding.ts, niveauMission) : « engager » la garde toujours à « proposer ».
 */
export const PRUDENT = { domaine: "administratif" as Domaine, genre: "engager" as Genre };

/** Tiret long, tiret moyen, point médian (commun/specialistes.ts, INTERDITS). */
const INTERDITS = /[—–·]/;
const LIEN = /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[a-z]{2,}|\b[a-z0-9-]+\.(?:com|net|org|ch|fr|de|it|at|be|li|lu|io|ai|co|uk|eu|info|biz|app|dev)\b/i;
const CONTROLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

/** noyau/typographie.py, sans_artefacts, mot pour mot : deux tirets autour d'un aparté, des parenthèses ; entre deux
 * nombres, un trait d'union ; seul, ou un point médian, une virgule. */
export function sansArtefacts(texte: string): string {
  if (!/[—–·]/.test(texte)) return texte;
  let t = texte.replace(/(\d)\s?[—–]\s?(\d)/g, "$1-$2");
  t = t.replace(/\s?[—–]\s?([^—–.!?;\n]{1,220}?)\s?[—–](\s?)/g, (_m, a: string, b: string) => ` (${a.trim()})${b}`);
  t = t.replace(/ \)([,.])/g, ")$1");
  t = t.replace(/\)(?=[\p{L}\p{N}])/gu, ") ");
  t = t.replace(/^[—–][ \t]?/gm, "");
  t = t.replace(/[ \t]?[—–][ \t]?/g, ", ");
  t = t.replace(/[ \t]?·[ \t]?/g, ", ");
  return t.replace(/, ,|,,/g, ",");
}

const longueur = (t: string) => [...t].length;

/** Les mots vides du français, de l'anglais, de l'allemand et de l'italien, à plat. */
const VIDES = new Set(
  (
    "le la les l un une des du de d et ou a au aux en dans sur pour par avec sans ce cet cette ces mon ma mes ton ta tes son sa ses " +
    "notre nos votre vos leur leurs je tu il elle on nous vous ils elles qui que quoi dont ne pas plus est sont tous tout toute " +
    "the a an and or of to in on for with by from at as is are be my your our their his her its this that these those " +
    "der die das den dem des ein eine einen einem und oder zu im in am an auf fur mit von bei ist sind ich mein meine unsere ihre " +
    "il lo la i gli le un una uno e o di da del della dei delle a al alla in nel nella su per con tra fra che mio mia miei nostro"
  ).split(" "),
);

/** Les mots d'un texte, à plat (minuscules, sans accents), sans les mots vides. */
export function mots(t: string): Set<string> {
  const plat = t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return new Set(plat.split(/[^\p{L}\p{N}]+/u).filter((m) => m.length > 1 && !VIDES.has(m)));
}

/** Deux textes se recouvrent : 60 % des mots du plus court se trouvent dans l'autre. Un texte sans mot plein redit tout. */
export function recouvre(a: string, b: string): boolean {
  const x = mots(a);
  const y = mots(b);
  if (!x.size || !y.size) return true;
  let commun = 0;
  for (const m of x) if (y.has(m)) commun++;
  return commun / Math.min(x.size, y.size) >= RECOUVREMENT;
}

/** Un texte court du modèle, relu : sur une ligne, sans puce de tête, la typographie du produit ; null s'il ne passe pas. */
function court(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = sansArtefacts(enForme(v, "NFC").replace(CONTROLE, " ").replace(/\s+/g, " "))
    .replace(/^[\s\-•*]+/, "")
    .trim();
  if (!t || longueur(t) > max || INTERDITS.test(t) || LIEN.test(t) || contientSecret(t) || porteJeton(t)) return null;
  return t;
}

/** Le premier objet JSON d'une réponse (le modèle l'entoure parfois d'une clôture de code). */
function objetJson(texte: string): Record<string, unknown> | null {
  const debut = texte.indexOf("{");
  const fin = texte.lastIndexOf("}");
  if (debut < 0 || fin <= debut) return null;
  try {
    const x = JSON.parse(texte.slice(debut, fin + 1));
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const dans = <T extends string>(liste: readonly T[], v: unknown): v is T => typeof v === "string" && (liste as readonly string[]).includes(v);

/**
 * La lecture relue : de 0 à 3 spécialistes pris parmi les candidats, chacun avec sa tâche ; au plus 3 tâches que personne ne
 * porte, avec un domaine et un genre permis (sinon PRUDENT). null : réponse inutilisable (pas de JSON, ou pas la forme).
 */
export function relireLecture(texte: string, candidats: string[]): Lecture | null {
  if (typeof texte !== "string") return null;
  const x = objetJson(texte);
  if (!x) return null;
  const equipeBrute = x.equipe ?? [];
  const tachesBrutes = x.taches ?? [];
  if (!Array.isArray(equipeBrute) || !Array.isArray(tachesBrutes)) return null;
  const permis = new Set(candidats);
  const equipe: Lecture["equipe"] = [];
  for (const e of equipeBrute) {
    if (equipe.length >= EQUIPE_MAX) break;
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : o.specialiste;
    if (typeof id !== "string" || !permis.has(id) || equipe.some((y) => y.specialiste === id)) continue;
    const tache = court(o.tache, TACHE_MAX);
    if (!tache || equipe.some((y) => recouvre(tache, y.tache))) continue;
    equipe.push({ specialiste: id, tache });
  }
  const taches: Lecture["taches"] = [];
  for (const t of tachesBrutes) {
    if (taches.length >= PUCES_MAX) break;
    const o: Record<string, unknown> = t && typeof t === "object" ? (t as Record<string, unknown>) : { texte: t };
    const texteTache = court(o.texte, PUCE_MAX);
    if (!texteTache) continue;
    if (equipe.some((y) => recouvre(texteTache, y.tache)) || taches.some((y) => recouvre(texteTache, y.texte))) continue;
    const connu = dans(DOMAINES, o.domaine) && o.domaine !== "memoire" && dans(GENRES, o.genre);
    taches.push({ texte: texteTache, ...(connu ? { domaine: o.domaine as Domaine, genre: o.genre as Genre } : PRUDENT) });
  }
  return { equipe, taches };
}

/** Le livrable relu : texte simple, la typographie du produit, 250 mots au plus (coupé à une fin de phrase) ; null s'il ne
 * passe pas (vide, un secret, un lien, une adresse, ou un jeton du sas que la passerelle n'a pas pu rendre). */
export function relireLivrable(texte: string): string | null {
  if (typeof texte !== "string") return null;
  let t = enForme(texte, "NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/^```[^\n]*\n?|\n?```\s*$/g, "")
    .replace(CONTROLE, " ")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/\*\*(\S(?:[^*\n]*\S)?)\*\*/g, "$1")
    .replace(/__(\S(?:[^_\n]*\S)?)__/g, "$1")
    .replace(/^[ \t]*[•*][ \t]+/gm, "- ");
  t = sansArtefacts(t)
    .replace(/(?<![ \t])[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!t || INTERDITS.test(t) || LIEN.test(t) || contientSecret(t) || porteJeton(t)) return null;
  return couperMots(t, MOTS_MAX);
}

/** Un texte ramené à `max` mots : à la dernière fin de phrase s'il en reste les trois cinquièmes, sinon au mot, avec « … ». */
export function couperMots(t: string, max: number): string {
  const morceaux = t.split(/(\s+)/);
  let n = 0;
  let fin = morceaux.length;
  for (let i = 0; i < morceaux.length; i++) {
    if (!morceaux[i] || /^\s+$/.test(morceaux[i])) continue;
    if (++n > max) {
      fin = i;
      break;
    }
  }
  if (fin === morceaux.length) return t;
  const debut = morceaux.slice(0, fin).join("").trimEnd();
  const phrase = Math.max(...[".", "!", "?", "…"].map((p) => debut.lastIndexOf(p)));
  return phrase >= debut.length * 0.6 ? debut.slice(0, phrase + 1) : `${debut}…`;
}
