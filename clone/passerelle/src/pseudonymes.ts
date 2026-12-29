// Le sas de pseudonymisation (docs/clone-agent/12-confidentialite.md, « Le sas »).
//
// Avant un modèle extérieur, chaque donnée qui identifie devient un jeton typé, stable pour la tâche seulement :
// [TITULAIRE] (et [PRENOM_TITULAIRE] pour son prénom seul), [PERSONNE_1] (et [PRENOM_1] pour son prénom seul), [COURRIEL_1], [TELEPHONE_1], [ADRESSE_1],
// [ORGANISATION_1], [NUMERO_1] (un numéro de client, de dossier, de contrat, d'assuré), [LIEN_1] (une adresse web), [VALEUR_1] (une
// valeur entière d'une liste fermée d'outil tiers, listes.ts).
// La table des jetons voyage dans le fil de la tâche, que l'instance garde chiffré ; elle ne sort jamais vers un
// fournisseur. Au retour, chaque jeton reprend sa vraie valeur.
//
// Les valeurs connues de l'instance, celles du détecteur d'entités maison (detecteur.ts, lot C3.3), des formats (courriels,
// téléphones, adresses, codes postaux, liens, numéros) et des règles sur les noms propres et les entreprises.

import { enForme } from "../../commun/formes-unicode";
import type { Connu } from "../../commun/modele";
import { type NumeroAssure, numerosAssures } from "./assures";
import { formeUuid } from "./classes";

export interface Table {
  jetons: Record<string, string>;
  compteurs: Record<string, number>;
}

export const nouvelleTable = (): Table => ({ jetons: {}, compteurs: {} });

const GENRES_JETON = "TITULAIRE|PRENOM_TITULAIRE|PERSONNE_\\d+|PRENOM_\\d+|ORGANISATION_\\d+|COURRIEL_\\d+|TELEPHONE_\\d+|ADRESSE_\\d+|NUMERO_\\d+|LIEN_\\d+|VALEUR_\\d+";
const JETON = new RegExp(`\\[(?:${GENRES_JETON})\\]`, "g");
/** La forme d'un jeton neutralisé (« (TITULAIRE) ») : celle qu'un jeton écrit par un tiers prend dans le sas. */
const JETON_NEUTRE = new RegExp(`\\((?:${GENRES_JETON})\\)`);
const LETTRE = "\\p{L}\\p{N}";
// Un mot à majuscule, dans tout alphabet (« Γιώργος »), composé compris (« Anne-Sophie »).
const MOT_PROPRE = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}?[\\p{Ll}'’]+){0,8}";

/** Un texte entrant qui a la forme d'un jeton n'en est pas un : ses crochets deviennent des parenthèses (« (COURRIEL_2) »). */
export const neutraliserJetons = (s: string): string => s.replace(JETON, (j) => `(${j.slice(1, -1)})`);

/** Un échappement JSON. « \\u0000 » reste tel quel : un texte n'a pas ce signe. */
const ECHAPPEMENT = /\\(?:(["\\/bfnrt])|u(?!0000)([\da-fA-F]{4}))/g;
const SIGNES: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
/** Du JSON dans du JSON : au-delà, le texte reste échappé, et sa lecture bornée. */
const NIVEAUX_JSON = 4;
/**
 * Les accents écrits à part (« e » suivi de son accent), à réunir à leur lettre, comme les syllabes du coréen. Jamais toute la
 * forme NFC, qui remplace aussi une lettre par sa voisine (le signe kelvin par un « K ») : une autre adresse deviendrait celle
 * d'un contact. Trente accents au plus sur une lettre (la borne d'Unicode) : les ranger prend un temps qui croît comme leur carré.
 */
const A_COMPOSER = /\P{M}\p{M}{1,30}|[\u1100-\u11ff]+/gu;
export const composer = (s: string): string => s.replace(A_COMPOSER, (x) => enForme(x, "NFC"));

/**
 * Un texte tel qu'il se lit, et sa place dans le texte tel qu'il est écrit : `ou[i]`, là où commence le signe `i` de `texte` dans
 * `brut` (sans `ou` : les mêmes). Le sas cherche dans `texte` et remplace dans `brut` : ce qu'il ne masque pas ne change pas d'un
 * signe.
 */
interface Lecture {
  brut: string;
  texte: string;
  ou?: number[];
}
const place = (l: Lecture, i: number) => (l.ou ? l.ou[i] : i);
/** Le premier signe de la lecture écrit à la place `p` ou après elle. */
function rang(l: Lecture, p: number): number {
  if (!l.ou) return p;
  let [a, b] = [0, l.ou.length - 1];
  while (a < b) {
    const m = (a + b) >> 1;
    if (l.ou[m] < p) a = m + 1;
    else b = m;
  }
  return a;
}

/** `l`, où ce que prend `motif`, global et jamais vide, se lit `par` (null : tel quel ; false : tel quel aussi, et la lecture reprend au signe suivant). */
function relire(l: Lecture, motif: RegExp, par: (m: RegExpMatchArray) => string | null | false): Lecture {
  if (l.texte.search(motif) < 0) return l;
  const ou: number[] = [];
  let texte = "";
  let i = 0;
  const garder = (fin: number) => {
    texte += l.texte.slice(i, fin);
    for (; i < fin; i++) ou.push(place(l, i));
  };
  for (let de = 0; ; ) {
    motif.lastIndex = de;
    const m = motif.exec(l.texte);
    if (!m) break;
    const lu = par(m);
    de = m.index + (lu === false ? 1 : m[0].length);
    if (typeof lu !== "string") continue;
    garder(m.index);
    texte += lu;
    for (let k = 0; k < lu.length; k++) ou.push(place(l, i + Math.min(k, m[0].length - 1)));
    i += m[0].length;
  }
  garder(l.texte.length);
  ou.push(l.brut.length);
  return { brut: l.brut, texte, ou };
}

const signe = (m: RegExpMatchArray) => (m[2] ? String.fromCharCode(parseInt(m[2], 16)) : (SIGNES[m[1]] ?? m[1]));
const compose = (l: Lecture) => relire(l, A_COMPOSER, (m) => enForme(m[0], "NFC"));
/** Les lectures d'un texte qui peut porter du JSON, entier ou coupé : tel qu'il est écrit, puis un niveau d'échappement ôté à la fois. */
function niveaux(brut: string, oter: (l: Lecture, avant?: Lecture) => Lecture = (l) => relire(l, ECHAPPEMENT, signe)): Lecture[] {
  const lus: Lecture[] = [{ brut, texte: brut }];
  while (lus.length <= NIVEAUX_JSON && lus.at(-1)!.texte.includes("\\") && lus.at(-1)!.texte !== lus.at(-2)?.texte) lus.push(oter(lus.at(-1)!, lus.at(-2)));
  return lus;
}

/** Un texte tel qu'il se lit, sans les échappements du JSON qu'il porte. */
export const lisible = (texte: string): string => niveaux(texte).at(-1)!.texte;

type Plage = [debut: number, fin: number];
/** Une place est-elle dans l'une des plages ? */
function parmi(plages: Plage[]): (i: number) => boolean {
  const l: Plage[] = [];
  for (const [a, b] of plages.sort((x, y) => x[0] - y[0])) {
    const d = l.at(-1);
    if (d && a <= d[1]) d[1] = Math.max(d[1], b);
    else l.push([a, b]);
  }
  return (i) => {
    let [a, b] = [0, l.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (l[m][1] <= i) a = m + 1;
      else b = m;
    }
    return a < l.length && l[a][0] <= i;
  };
}

/**
 * Là où un texte est dans une chaîne d'un JSON, entier ou coupé, à ses places dans le texte écrit. Une chaîne s'ouvre après un
 * crochet, ou après une clé ou une valeur d'un JSON déjà ouvert : les guillemets d'une phrase (« Bonjour, "urgent" ») n'en ouvrent pas.
 * `dedans` : le JSON que porte lui-même une chaîne (« {\\"a\\":\\"b\\"} »), qui finit avec elle.
 */
function chaines(l: Lecture, dedans: boolean): Plage[] {
  const { texte } = l;
  const avantBlancs = (p: number): number => {
    for (;;) {
      if (p > 0 && /\s/.test(texte[p - 1])) p--;
      else if (dedans && p > 1 && texte[p - 2] === "\\" && /[nrt]/.test(texte[p - 1])) p -= 2;
      else return p;
    }
  };
  const plages: Plage[] = [];
  let ouverte = -1;
  let json = false;
  for (let q = texte.indexOf('"'); q >= 0; q = texte.indexOf('"', q + 1)) {
    let barres = 0;
    while (texte[q - 1 - barres] === "\\") barres++;
    const limite = dedans && barres % 2 === 0;
    // Le guillemet d'un niveau plus profond est un signe de la chaîne.
    if (!limite && barres % (dedans ? 4 : 2) !== (dedans ? 1 : 0)) continue;
    const debut = dedans && !limite ? q - 1 : q;
    if (ouverte >= 0) {
      plages.push([place(l, ouverte), place(l, debut)]);
      ouverte = -1;
    } else if (!limite) {
      const p = avantBlancs(debut);
      const crochet = /[[{]/.test(texte[p - 1] ?? "");
      const avant = texte.slice(0, avantBlancs(Math.max(p - 1, 0))).slice(-5);
      if (crochet || (json && ((texte[p - 1] === ":" && avant.endsWith('"')) || (texte[p - 1] === "," && /(?:["}\]\d]|true|false|null)$/.test(avant))))) ouverte = q + 1;
      json ||= crochet;
    }
    if (limite) json = false;
  }
  if (ouverte >= 0) plages.push([place(l, ouverte), l.brut.length]);
  return plages;
}

/**
 * Un échappement qui peut être une vraie barre suivie d'une lettre (« CORP\\nathan », « C:\\Clients\\facture »), deux vraies barres, ou
 * une barre droite d'une expression régulière (« /https:\\/\\/exemple/ »).
 */
const EN_DOUTE = /^\\(?:[\\/bfnrt]$|u[a-f])/i;
const DOUTE = /\\(?:[\\/bfnrt]|u[a-fA-F][\da-fA-F]{3})/;
/** Une chaîne d'un JSON qui n'est qu'un chemin ou un compte, écrite à la main sans doubler ses barres (« "CORP\\nathan" », « "D:\\nathan" »). */
const CHEMIN = /(?<=")(?:(?:\p{L}:|\\\\\p{L}[^"\\\s]+)(?:\\(?!\\)[^"\\\n]*)+|(?=[\p{N}_-]*\p{Lu})[\p{Lu}\p{N}_-]{2,40}\\(?!\\|[bfnrt]\p{Lu})[\p{L}\p{N}._-]+(?: [\p{L}\p{N}._-]+)?|AzureAD\\(?!\\)[\p{L}\p{N}._@-]+)(?=")/gu;
/**
 * Hors d'un JSON, une fin de ligne échappée devant une adresse e-mail (« Bonjour,\\nthomas@… »), sauf derrière un mot ou un
 * jeton (« AzureAD\\nathan@… ») et dans un chemin (« D:\\Clients (2026)\\nathan@… », « ..\\nathan@… ») ; devant un lien de Google, toujours.
 */
const DEVANT_ADRESSE = new RegExp(
  `(?<!(?<!\\\\)[${LETTRE}_-]|\\[(?:${GENRES_JETON})\\]|(?:(?<!\\p{L})\\p{Lu}:|\\\\\\\\\\p{L}|(?<![${LETTRE}.])(?:\\.{1,2}|~))[^:*?"<>|,;\\n]{0,250})\\\\[nrt][${LETTRE}\\p{M}._%+-]+@[${LETTRE}.-]+\\.\\p{L}{2}` +
    `|\\\\[nrt](?:[\\w-]+\\.)*google\\.com\\\\?/`,
  "uy",
);

/**
 * Un texte qui peut porter du JSON, tel qu'il se lit. Dans une chaîne d'un JSON, un échappement en est un. Ailleurs, le doute reste :
 * une barre peut n'échapper rien, et la lire comme un échappement prendrait la première lettre du mot. « sure » garde ces barres-là,
 * « echappements » les lit toutes comme des échappements, et « barres » garde aussi celles d'un JSON qui n'est pas valide.
 * Le sas cherche dans les deux premières ; les valeurs connues, dans les trois (pseudonymiserLu).
 */
type Sens = "sure" | "echappements" | "barres";
function lire(brut: string, sens: Sens): Lecture {
  if (sens === "echappements") return niveaux(brut).at(-1)!;
  return niveaux(brut, (x, avant) => {
    let l: Record<"valide" | "chaine" | "chemin", (i: number) => boolean> | undefined;
    const sur = (i: number): boolean => {
      l ??= {
        valide: parmi(avant ? jsonValideDedans(avant) : [...jsonValide(brut), ...jsonValideDedans(x)]),
        chaine: parmi(chaines(avant ?? x, !!avant)),
        chemin: parmi([...x.texte.matchAll(CHEMIN)].map((m): Plage => [m.index, m.index + m[0].length])),
      };
      if (l.chemin(i)) return false;
      const p = place(x, i);
      if (l.valide(p) || (sens === "sure" && l.chaine(p))) return true;
      DEVANT_ADRESSE.lastIndex = i;
      return DEVANT_ADRESSE.test(x.texte);
    };
    return relire(x, ECHAPPEMENT, (m) => (EN_DOUTE.test(m[0]) && !sur(m.index!) ? null : signe(m)));
  }).at(-1)!;
}

/** Les lectures d'un texte que le détecteur a lu : la sûre d'abord. */
export const lectures = (texte: string): string[] => [...new Set((["sure", "echappements"] as const).map((sens) => composer(lire(texte, sens).texte)))];
/** Une valeur dite par le modèle, telle quelle puis sans les échappements qu'il a pu recopier. */
export const formes = (valeur: string): string[] => [...new Set(niveaux(valeur).map((l) => composer(l.texte)))];

/** Une longue suite de blancs se lit courte : un motif qui la relit en arrière, depuis chacun de ses signes, ne finirait pas. */
const serrer = (l: Lecture) =>
  relire(l, /\s{9,}/g, ([x]) => {
    const sauts = x.match(/[\n\r\u2028\u2029]/g);
    return sauts ? (sauts.some((c) => c > "\u2027") ? "\u2028" : "\n") + x.slice(Math.max(...["\n", "\r", "\u2028", "\u2029"].map((c) => x.lastIndexOf(c))) + 1).slice(0, 7) : x.slice(0, 8);
  });

/**
 * Une fin de ligne et une tabulation échappées, dans un message : les séparateurs de ligne et de paragraphe d'Unicode, des blancs comme
 * les autres, qu'un nom trouvé par sa forme ne passe pas.
 */
const GARDES: Record<string, string> = { "\n": "\u2028", "\r": "\u2028", "\t": "\u2029", "\u2028": "\u2028", "\u2029": "\u2029" };
const BLANC = "[^\\S\\u2028\\u2029]";
/** Dans les consignes, un nom tient sur une ligne. */
const BLANC_DES_CONSIGNES = "[^\\S\\r\\n\\u2028\\u2029]";
/** Un blanc sur la même ligne et dans la même cellule. */
const SUR_LA_LIGNE = "[^\\S\\t\\n\\r\\u2028\\u2029]";

/**
 * Ce que le sas cherche : une lecture, ses accents réunis et ses longs blancs serrés. `message` : ses fins de ligne et tabulations
 * échappées sont gardées. Un séparateur d'Unicode que le texte porte lui-même est une fin de ligne comme une autre.
 */
const aChercher = (l: Lecture, message = false): Lecture =>
  serrer(compose(relire(l, message ? /[\n\r\t\u2028\u2029]/g : /[\u2028\u2029]/g, (m) => (message && l.brut[place(l, m.index!)] === "\\" ? GARDES[m[0]] : m[0] > "\u2027" ? "\n" : null))));

/** neutraliserJetons sur un texte qui peut porter du JSON : un jeton écrit par ses codes (« \\u005bCOURRIEL_2] ») n'en est pas un non plus. */
function neutraliserLu(texte: string): string {
  const brut = neutraliserJetons(texte);
  const l = niveaux(brut).at(-1)!;
  let t = "";
  let i = 0;
  for (const m of l.texte.matchAll(JETON)) {
    const fin = m.index + m[0].length;
    t += `${brut.slice(i, place(l, m.index))}(${brut.slice(place(l, m.index + 1), place(l, fin - 1))})`;
    i = place(l, fin);
  }
  return t + brut.slice(i);
}

/** Une valeur ramenée à sa forme de comparaison : espaces ramassés, bords ôtés. */
const ramasser = (s: string) => s.replace(/\s+/g, " ").trim();
const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Sans la casse de A à Z, et elle seule : `toLowerCase` et le drapeau « i » rapprochent aussi des lettres d'autres écritures. */
const sansCasse = (s: string) => s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
/** Un lien écrit sans protocole (« exemple.fr/dossier »), quel que soit le genre que le détecteur lui donne. */
const LIEN_NU = /(?<![^\s/])(?=[^\s/]*\/)[^\s/]*?[\p{L}\p{N}]{2}\.[\p{L}\p{N}]/u;
/** Un domaine, une adresse ou un pseudo (« exemple.fr », « julie92 ») : une référence, jamais un nom. */
const REFERENCE = /@|[\p{L}\p{N}]{2}\.[\p{L}\p{N}]|^(?=\S*\d)\S+$/u;
/**
 * Deux valeurs d'un genre sont-elles la même, donc un seul jeton, qui rend la première au retour ? Un nom se reconnaît sans sa
 * casse, comme une organisation, une adresse postale ou un téléphone ; à un accent près, c'en est un autre (« Aimé » et « aime »),
 * même celui du titulaire. Une adresse e-mail, un numéro ou une autre référence, sans sa casse de A à Z : le titulaire tape « ab12345 » et le mail dit « AB12345 », le modèle doit y voir la même ; à un
 * accent près, c'en est une autre. Le chemin d'un lien distingue aussi la casse. `formeCherchee` : ce qu'une valeur cherche ; `formesOffertes` : ce
 * qu'une valeur de la table offre à cette recherche.
 */
const formeCherchee = (v: string, genre: string): string =>
  genre === "LIEN" || (genre !== "COURRIEL" && LIEN_NU.test(v)) ? `=${v}` : genre === "COURRIEL" || genre === "NUMERO" || REFERENCE.test(v) ? `a${sansCasse(v)}` : `n${composer(v).toLowerCase()}`;
const formesOffertes = (v: string): string[] => [`=${v}`, `a${sansCasse(v)}`, ...(REFERENCE.test(v) ? [] : [`n${composer(v).toLowerCase()}`])];
const memeValeur = (a: string, b: string, genre: string): boolean => formesOffertes(b).includes(formeCherchee(a, genre));

/** Un jeton d'une valeur de liste fermée (listes.ts) : lié à sa valeur au signe près, jamais repris par un autre texte. */
const estJetonValeur = (j: string) => j.startsWith("[VALEUR_");

/**
 * Le premier jeton de chaque valeur d'une table, par genre et par forme : la relire entière pour chaque valeur ferait croître le temps comme
 * le carré de leur nombre. Relu au début de chaque texte (masquer), que rien d'autre que `poser` ne change en route.
 */
const REPERES = new WeakMap<Table, Map<string, string>>();
function reperer(reperes: Map<string, string>, j: string, valeur: string): void {
  if (estJetonValeur(j)) return;
  // Le titulaire se cherche parmi tous les jetons.
  for (const genre of ["TITULAIRE", j.slice(1).split(/[_\]]/)[0]]) for (const f of formesOffertes(valeur)) if (!reperes.has(genre + f)) reperes.set(genre + f, j);
}
function reperesDe(table: Table): Map<string, string> {
  let reperes = REPERES.get(table);
  if (!reperes) {
    reperes = new Map();
    for (const j in table.jetons) reperer(reperes, j, table.jetons[j]);
    REPERES.set(table, reperes);
  }
  return reperes;
}
function poser(table: Table, j: string, valeur: string): string {
  reperer(reperesDe(table), j, valeur);
  return (table.jetons[j] = valeur);
}

/**
 * Le jeton d'une valeur : celui qu'elle a déjà dans la table, ou un nouveau. Jamais un jeton [VALEUR_n] : « Camille » d'un
 * message reste le titulaire, même si une liste porte « Camille ».
 */
function jetonDe(table: Table, valeur: string, genre: string): string {
  const deja = reperesDe(table).get(genre + formeCherchee(valeur, genre));
  if (deja) return deja;
  if (genre === "TITULAIRE") {
    if (table.jetons["[TITULAIRE]"] === undefined) poser(table, "[TITULAIRE]", valeur);
    return "[TITULAIRE]";
  }
  // [PERSONNE_n] et [PRENOM_n] vont ensemble (le prénom seul d'une personne connue porte son numéro) : aucun des deux ne prend
  // un numéro que l'autre a déjà, sinon un prénom en remplacerait un autre dans la table.
  const autre = genre === "PERSONNE" ? "PRENOM" : genre === "PRENOM" ? "PERSONNE" : null;
  let n = (table.compteurs[genre] ?? 0) + 1;
  while (table.jetons[`[${genre}_${n}]`] !== undefined || (autre && table.jetons[`[${autre}_${n}]`] !== undefined)) n++;
  table.compteurs[genre] = n;
  const j = `[${genre}_${n}]`;
  poser(table, j, valeur);
  return j;
}

/** Le texte porte-t-il la forme d'un jeton neutralisé (« (COURRIEL_1) ») ? Un modèle qui lui remettrait ses crochets écrirait un vrai jeton. */
export const porteJetonNeutre = (s: string): boolean => JETON_NEUTRE.test(s);

const GENRES_SOUPLES = GENRES_JETON.replaceAll("_", "[ _-]?");
/**
 * Un jeton, entier ou abîmé par le modèle : son nom et son numéro, avec ou sans signes autour (« PERSONNE_1 », « [PERSONNE_1) ») ;
 * écrit sans son tiret bas, ou « TITULAIRE », qui est aussi un mot, seulement entre deux signes dont un crochet (« [PERSONNE 1] »),
 * ou sous la forme neutralisée.
 */
const JETON_LISIBLE = new RegExp(
  `(?<![${LETTRE}]_?)(?:${GENRES_JETON.replace("TITULAIRE|", "")})(?!_?[${LETTRE}])|\\[\\s*(?:${GENRES_SOUPLES})\\s*[\\])]|\\(\\s*(?:${GENRES_SOUPLES})\\s*\\]|\\(TITULAIRE\\)`,
  "u",
);
/** Un texte à montrer au titulaire garde-t-il un jeton que la passerelle n'a pas pu rendre ? */
export const porteJeton = (s: string): boolean => JETON_LISIBLE.test(s);

/**
 * Les jetons des valeurs entières d'une liste fermée d'outil tiers (listes.ts), liés chacun à une seule valeur, au signe près
 * (jamais à la casse ou à l'accent près) : le retour rend exactement la valeur de la liste. Une valeur que la table porte déjà telle quelle reprend
 * son jeton, quel qu'il soit (« Atelier Lumen », [ORGANISATION_1] dans un message, l'est aussi dans la liste) ; une autre en
 * prend un neuf, [VALEUR_n], gardé d'un tour à l'autre. Au plus `max` jetons [VALEUR_n] dans la table de la tâche : chacun
 * allonge la table, que chaque texte de la tâche relit ensuite (l'étape 4). Une valeur au-delà n'a pas de jeton : l'appelant
 * la retire de sa liste. `nouveaux` : les jetons posés ici.
 */
export function jetonsDeValeurs(table: Table, valeurs: Iterable<string>, max: number): { jetons: Map<string, string>; nouveaux: [string, string][] } {
  const deja = new Map<string, string>();
  let compte = 0;
  for (const [j, v] of Object.entries(table.jetons)) {
    if (estJetonValeur(j)) compte++;
    // Un jeton d'un autre genre passe devant un [VALEUR_n] de la même valeur.
    if (!deja.has(v) || (estJetonValeur(deja.get(v)!) && !estJetonValeur(j))) deja.set(v, j);
  }
  const jetons = new Map<string, string>();
  const nouveaux: [string, string][] = [];
  for (const v of new Set(valeurs)) {
    const j = deja.get(v);
    if (j) jetons.set(v, j);
    else if (compte < max) {
      const n = (table.compteurs.VALEUR ?? 0) + 1;
      table.compteurs.VALEUR = n;
      const nouveau = `[VALEUR_${n}]`;
      table.jetons[nouveau] = v;
      deja.set(v, nouveau);
      jetons.set(v, nouveau);
      nouveaux.push([nouveau, v]);
      compte++;
    }
  }
  return { jetons, nouveaux };
}

/** Un morceau d'une lecture : un jeton posé, ou le texte qui reste, et sa place dans la lecture. */
interface Morceau {
  texte: string;
  ou: number;
  jeton?: true;
}
/** Un jeton, et la part de ce qu'un motif a pris qu'il remplace. */
type Pose = [jeton: string, debut: number, fin: number];

/**
 * Remplace dans les morceaux, hors des jetons déjà posés, ce que prend `motif` : `par` rend son jeton, ceux de ses parts, ou null
 * (rien n'est masqué). `dans` : le morceau, `ou` : la place dans le morceau, `place` : celle dans la lecture. Un jeton peut déborder ce
 * que le motif a pris, sans sortir du morceau : `par` avance alors `motif` jusqu'à sa fin.
 */
function remplacer(l: Morceau[], motif: RegExp, par: (m: string, ou: number, dans: string, place: number) => string | Pose[] | null): Morceau[] {
  let sortie: Morceau[] | undefined;
  l.forEach((x, n) => {
    let garde = 0;
    if (!x.jeton) {
      motif.lastIndex = 0;
      for (let m = motif.exec(x.texte); m; m = motif.exec(x.texte)) {
        const pose = par(m[0], m.index, x.texte, x.ou + m.index);
        if (!pose) continue;
        for (const [jeton, debut, fin] of typeof pose === "string" ? [[pose, 0, m[0].length] as Pose] : pose) {
          sortie ??= l.slice(0, n);
          const la = m.index + debut;
          if (la > garde) sortie.push({ texte: x.texte.slice(garde, la), ou: x.ou + garde });
          sortie.push({ texte: jeton, ou: x.ou + la, jeton: true });
          garde = m.index + fin;
        }
      }
    }
    if (garde < x.texte.length) sortie?.push(garde ? { texte: x.texte.slice(garde), ou: x.ou + garde } : x);
  });
  return sortie ?? l;
}

/** Les morceaux d'une lecture : seule la forme exacte d'un jeton du sas en est un (« [ACME] » ne l'est pas). */
function morceaux(l: Lecture): Morceau[] {
  const m = remplacer([{ texte: l.texte, ou: 0 }], new RegExp(JETON.source, "g"), (j) => j);
  return l.texte ? m : [];
}
/** Ce que dit `dite` à ces places de la lecture `l` : une valeur telle que le texte l'écrit. */
const ecrite = (dite: Lecture, l: Lecture, debut: number, fin: number) => dite.texte.slice(rang(dite, place(l, debut)), rang(dite, place(l, fin)));
/**
 * Une valeur lue à travers une tabulation ou une fin de ligne échappées, avec une espace à leur place : telles quelles, elles casseraient
 * le JSON qui la porte. Un texte qui en a une vraie à cet endroit n'est pas du JSON : la valeur y garde les siennes.
 */
const surUneLigne = (l: Lecture, debut: number, fin: number, v: string): string => {
  if (!/[\t\n\r]/.test(v)) return v;
  const ecrit = l.brut.slice(place(l, debut), place(l, fin));
  return /\\(?:[tnr]|u000[9ad])/i.test(ecrit) && !/[\t\n\r]/.test(ecrit) ? v.replace(/[\t\n\r]+/g, " ") : v;
};
/** Les morceaux d'une lecture, écrits : ses jetons, et le texte qui reste signe pour signe. */
const ecrire = (l: Lecture, m: Morceau[]) => m.map((x) => (x.jeton ? x.texte : l.brut.slice(place(l, x.ou), place(l, x.ou + x.texte.length)))).join("");

/** Ce qui a la forme d'un UUID (classes.ts), avec ou sans ses tirets. */
const UN_UUID = new RegExp(formeUuid("[-\\u2010\\u2011]?"), "gu");
/** Le même dans un texte tel qu'il s'écrit : la lettre d'un échappement (« \\f », « \\b ») n'en est pas le premier signe. */
const UN_UUID_ECRIT = new RegExp(`${UN_UUID.source}|${formeUuid("[-\\u2010\\u2011]?", "(?<=\\\\[bf])")}`, "gu");
const lesUuid = (texte: string): Plage[] => [...texte.matchAll(UN_UUID)].map((m) => [m.index, m.index + m[0].length]);
/** Un UUID, ou l'un de ses groupes du bout : entre deux signes qui ne sont pas d'un mot, il ne déborde pas d'un autre. */
const SANS_DEBORD = new RegExp(`^(?:${UN_UUID.source}|[\\da-f]{8}|[\\da-f]{12})$`, "iu");
/**
 * Celles de ces valeurs qui peuvent être à cheval sur un bord de ces UUID, ou en porter un et davantage : elles portent les huit premiers
 * signes de l'un, ou ses douze derniers.
 */
function debordantes(uuids: string[], valeurs: string[]): string[] {
  if (!uuids.length) return [];
  const debuts = new Set(uuids.map((u) => sansCasse(u.slice(0, 8))));
  const fins = new Set(uuids.map((u) => sansCasse(u.slice(-12))));
  return [...new Set(valeurs)].filter((valeur) => {
    const v = sansCasse(valeur);
    if (SANS_DEBORD.test(v)) return false;
    for (let i = 0; i + 8 <= v.length; i++) if (debuts.has(v.slice(i, i + 8)) || fins.has(v.slice(i, i + 12))) return true;
    return false;
  });
}
/** Les places de ces valeurs à cheval sur un bord de ces UUID, ou qui en portent un et davantage. */
function aCheval(texte: string, uuids: Plage[], valeurs: string[]): Plage[] {
  const mots = valeurs.length ? motsDe([texte]) : new Set<string>();
  return valeurs.flatMap((v) => {
    if (absente(v, mots)) return [];
    let n = 0;
    return [...texte.matchAll(motifDe(v))]
      .map((m): Plage => [m.index, m.index + m[0].length])
      .filter(([a, b]) => {
        while (n < uuids.length && uuids[n][1] <= a) n++;
        return n < uuids.length && uuids[n][0] < b && (a < uuids[n][0] || b > uuids[n][1]);
      });
  });
}
/** Ces UUID, chacun avec les valeurs de la table à cheval sur lui. */
function avecLeursValeurs(texte: string, uuids: Plage[], table: Table): Plage[] {
  const plages = aCheval(texte, uuids, debordantes(uuids.map(([a, b]) => texte.slice(a, b)), Object.values(table.jetons)));
  if (!plages.length) return uuids;
  const larges: Plage[] = [];
  for (const [a, b] of [...uuids, ...plages].sort((x, y) => x[0] - y[0])) {
    const d = larges.at(-1);
    if (d && a < d[1]) d[1] = Math.max(d[1], b);
    else larges.push([a, b]);
  }
  return larges;
}
/**
 * Un UUID ne sort jamais coupé : l'outil qui l'a rendu ne le reconnaîtrait plus. Celui dont une règle n'a pris qu'une part (une valeur
 * connue, la fin d'une adresse postale, un numéro douteux) a un seul jeton, avec ce que la règle a pris autour de lui, et avec toute
 * valeur à cheval sur lui que la table tient déjà. Il compte pour un masque, à la place de ceux qu'il remplace.
 */
function uuidEntiers(l: Lecture, dite: Lecture, t: Morceau[], table: Table, compter: (j: string, n: number) => string, lus = lesUuid(l.texte)): Morceau[] {
  const uuids = avecLeursValeurs(l.texte, lus, table);
  const bout = (n: number) => t[n + 1]?.ou ?? l.texte.length;
  const plages: { debut: number; fin: number; genre: string; jetons: number }[] = [];
  let i = 0;
  for (const [a, b] of uuids) {
    while (i < t.length && bout(i) <= a) i++;
    // Un seul morceau : l'UUID est tout entier dans le texte qui reste, ou dans un jeton.
    if (i >= t.length || bout(i) >= b) continue;
    const x = { debut: a, fin: b, genre: "NUMERO", jetons: 0 };
    for (let n = i; n < t.length && t[n].ou < b; n++) {
      if (!t[n].jeton) continue;
      x.jetons++;
      x.genre = /^\[(ADRESSE|TELEPHONE)_/.exec(t[n].texte)?.[1] ?? x.genre;
      x.debut = Math.min(x.debut, t[n].ou);
      x.fin = Math.max(x.fin, bout(n));
    }
    // Un même jeton peut finir un UUID et commencer le suivant.
    const d = plages.at(-1);
    if (d && x.debut < d.fin) {
      d.fin = x.fin;
      d.jetons += x.jetons - 1;
    } else plages.push(x);
  }
  if (!plages.length) return t;
  const sortie: Morceau[] = [];
  let p = 0;
  t.forEach((x, n) => {
    let debut = x.ou;
    const reste = (fin: number) => {
      if (fin > debut) sortie.push(x.jeton ? x : { texte: x.texte.slice(debut - x.ou, fin - x.ou), ou: debut });
    };
    for (; p < plages.length && plages[p].debut < bout(n); p++) {
      const y = plages[p];
      if (y.debut >= debut) {
        reste(y.debut);
        const v = ecrite(dite, l, y.debut, y.fin);
        sortie.push({ texte: compter(jetonDe(table, y.genre === "ADRESSE" ? surUneLigne(l, y.debut, y.fin, v) : v, y.genre), 1 - y.jetons), ou: y.debut, jeton: true });
      }
      debut = Math.min(y.fin, bout(n));
      if (y.fin > bout(n)) break;
    }
    reste(bout(n));
  });
  return sortie;
}

/** Au-delà, une valeur (une liste de mille noms, une ligne chacun) ne tient pas dans un motif : elle se reconnaît à son début. */
const VALEUR_LONGUE = 4000;
/** Une écriture qui ne sépare pas ses mots, ou qui colle au nom sa particule (« 日向さん », « 김민준에게 »). */
export const SANS_ESPACES = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;
/** Un signe d'un mot séparé des autres : ceux d'une écriture sans espaces bornent un nom latin comme un blanc (« 请联系Kevin的公司 »). */
const SIGNE_DE_MOT = `(?!${SANS_ESPACES.source})[${LETTRE}]`;
/** Les mots d'un texte, bornés comme motifDe borne une valeur. */
export const MOTS = new RegExp(`(?:${SIGNE_DE_MOT})+`, "gu");
/** Un nom chinois ou japonais, écrit d'une traite : un autre texte peut séparer le nom du prénom. */
const NOM_D_UNE_TRAITE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]{2,120}$/u;
const BLANC_FACULTATIF = new RegExp(`(?<=${SANS_ESPACES.source})\\s+(?=${SANS_ESPACES.source})`, "gu");
/**
 * Une valeur assez longue pour être cherchée partout : trois signes, ou deux lettres d'une autre écriture que la latine, où c'est souvent
 * un nom entier (« 日向 »). « id » ou « le » seraient masqués partout.
 */
export const assezLongue = (v: string) => v.length > 2 || /^(?:(?!\p{Script=Latin})\p{L}){2}$/u.test(v);
/**
 * Le motif d'une valeur entière, quelle que soit sa casse ou sa coupure de ligne ; une valeur de blancs n'est nulle part. Dans une
 * écriture sans espaces, elle se trouve aussi collée à ses voisins. `souple` : avec ou sans blanc entre le nom et le prénom, sur une
 * ligne ; pour repérer une autre écriture (detecteur.ts), jamais pour masquer : elle reviendrait sous celle de la fiche.
 */
export const motifDe = (valeur: string, souple = false) => {
  const v = composer(valeur).trim();
  const longue = v.length > VALEUR_LONGUE;
  const signes = [...v];
  const avant = SANS_ESPACES.test(signes[0] ?? "") ? "" : `(?<!${SIGNE_DE_MOT})`;
  const apres = longue || SANS_ESPACES.test(signes.at(-1) ?? "") ? "" : `(?!${SIGNE_DE_MOT})`;
  const blanc = "[^\\S\\n\\r\\t\\u2028\\u2029]{0,3}";
  let cherche = echapper(longue ? [...v.slice(0, VALEUR_LONGUE)].slice(0, -1).join("") : v);
  if (souple) cherche = NOM_D_UNE_TRAITE.test(v) ? signes.join(blanc) : cherche.replace(BLANC_FACULTATIF, blanc);
  cherche = cherche.replace(/\s+/g, "\\s+");
  return new RegExp(`${avant}${cherche || "(?!)"}${apres}`, "giu");
};

/** Un texte sans sa casse, comme un motif « iu » la rapproche (« ſ » et « s », « ẞ » et « ß », U+0345 et un iota). */
const casseRapprochee = (x: string) => x.replace(/ẞ/g, "ß").toUpperCase().toLowerCase();
const motsDe = (textes: string[]) => new Set(textes.flatMap((x) => casseRapprochee(x).match(MOTS) ?? []));
/** Un mot qui se compare sans le motif : des lettres latines et des chiffres, rien d'autre. */
const MOT_LATIN = /^[\p{Script=Latin}\d]+$/u;
const motsDesMorceaux = (l: Morceau[]) => motsDe(l.flatMap((x) => (x.jeton ? [] : [x.texte])));
/**
 * Une valeur dont un mot n'est pas parmi ceux d'un texte n'y est nulle part (motifDe prend chacun entre deux signes qui ne sont ni
 * lettre ni chiffre) : une longue table ne relit pas le texte à chacune de ses valeurs. Seulement un mot de lettres latines, accents
 * compris, et de chiffres : le premier, et ceux qu'un blanc ou une barre borne des deux côtés (ni point, ni tiret, ni apostrophe). Pour les autres,
 * le motif seul juge, comme pour une lettre dont la minuscule porte un signe à part (« İ »).
 */
function absente(valeur: string, mots: Set<string>): boolean {
  if (valeur.length > VALEUR_LONGUE) return false;
  const v = casseRapprochee(composer(valeur));
  return [v.match(MOTS)?.[0] ?? "", ...v.split(/[\s\\]+/)].some((mot) => MOT_LATIN.test(mot) && !mots.has(mot));
}

/** Une valeur trouvée à cette place d'une lecture, longue de tant de signes, est-elle à prendre ? */
type Ici = (la: number, longueur: number, jeton?: string, valeur?: string) => boolean;
/** Elle passe un tel signe (« Claire\\nBernard »), ou en suit un. */
const autour = (signes: RegExp) => (l: Lecture): Ici => (la, longueur) => {
  for (let i = Math.max(la - 1, 0); i < la + longueur; i++) if (signes.test(l.texte[i]) && l.brut[place(l, i)] === "\\") return true;
  return false;
};
const autourDUnEchappement = autour(/[\b\f\n\r\t\u2028\u2029]/);
const autourDUneBarre = autour(/\\/);
/** Ce qui fait d'une référence, d'une adresse postale ou d'un nom le début d'un plus long, que les règles du sas prennent entier. */
const SUITE_REFERENCE = /[^\s<>"')\]\\]{0,200}[\p{L}\p{N}]/uy;
const SUITE_ADRESSE_POSTALE = /[^\n\r\u2028\u2029,.;"]{0,8}[\p{L}\p{N}]/uy;
const SUITE_NOM = new RegExp(`(?:${BLANC}+|-)${MOT_PROPRE}`, "uy");
const AVANT_NOM = new RegExp(`${MOT_PROPRE}(?:${BLANC}+|-)$`, "u");
/** Ce qui se lit à cette place est-il la valeur du jeton `j`, entière ? */
function entiere(texte: string, la: number, longueur: number, j: string, v: string): boolean {
  const ecrit = texte.slice(la, la + longueur);
  const genre = j.slice(1).replace(/_?\d*\]$/, "");
  const reference = ["COURRIEL", "LIEN", "NUMERO", "TELEPHONE"].includes(genre) || REFERENCE.test(v);
  // Une adresse sans chiffre est souvent un nom (« Paul Durand » à la place de la ville) : elle en a aussi la suite.
  const suites = reference ? [SUITE_REFERENCE] : genre !== "ADRESSE" ? [SUITE_NOM] : /\d/.test(v) ? [SUITE_ADRESSE_POSTALE] : [SUITE_ADRESSE_POSTALE, SUITE_NOM];
  return memeValeur(ramasser(ecrit), ramasser(v), genre) && !suites.some((suite) => suit(suite, texte, la + longueur)) && (reference || !AVANT_NOM.test(texte.slice(Math.max(la - 100, 0), la)));
}
/** La suite d'une adresse e-mail, derrière son début. */
const SUITE_ADRESSE = new RegExp(`[${LETTRE}._%+-]{0,1000}@[${LETTRE}]`, "uy");

/**
 * L'étape 4 du sas, seule : chaque valeur de `entrees` devient son jeton, hors des jetons déjà posés, quelle que soit sa casse ou
 * sa coupure de ligne. Les plus longues d'abord ; à longueur égale, un [VALEUR_n] après les autres jetons. Une valeur très longue
 * n'est masquée que là où sa forme la montre ; ailleurs, le contrôle de sortie la voit.
 */
function masquerValeurs(l: Morceau[], entrees: [string, string][], compter: (j: string) => string, ici: Ici = () => true): Morceau[] {
  const ordre = [...entrees].sort((a, b) => b[1].length - a[1].length || Number(estJetonValeur(a[0])) - Number(estJetonValeur(b[0])));
  const mots = motsDesMorceaux(l);
  for (const [j, v] of ordre) if (v && assezLongue(v) && v.length <= VALEUR_LONGUE && !absente(v, mots)) l = remplacer(l, motifDe(v), (m, _ou, _dans, la) => (ici(la, m.length, j, v) ? compter(j) : null));
  return l;
}

/**
 * Les valeurs connues que la lecture sûre couperait ou ne verrait pas, avant elle. Celles qui portent une barre (« CORP\\nathan.b ») se
 * cherchent telles quelles à chaque niveau d'échappement. Dans le doute, les autres se cherchent autour d'un échappement (« Claire\\nBernard »),
 * puis derrière une barre (« {"a":"CORP\\nathan », coupé). `masquer` : dans ces morceaux, à ces places, les valeurs à prendre ; `seule` :
 * les places où la valeur n'ouvre pas une adresse e-mail (« \\nclaire@… ») ; `dit` : le texte de la lecture.
 */
function dansLeDoute(texte: string, valeurs: string[], table: Table, compter: (j: string, n?: number) => string, masquer: (m: Morceau[], prise: (v: string) => boolean, seule: Ici, ici: Ici, dit: string) => Morceau[], message = false): string {
  const passer = (lue: Lecture, ici: (l: Lecture) => Ici, prise: (v: string) => boolean) => {
    const l = aChercher(lue, message);
    const la = ici(l);
    const seule: Ici = (debut, longueur) => {
      SUITE_ADRESSE.lastIndex = debut + longueur;
      return la(debut, longueur) && !SUITE_ADRESSE.test(l.texte);
    };
    texte = ecrire(l, uuidEntiers(l, lue, masquer(morceaux(l), prise, seule, la, l.texte), table, compter));
  };
  const barre = (v: string) => v.includes("\\");
  if (valeurs.some(barre)) for (let n = 0, l = niveaux(texte)[0]; l?.texte.includes("\\"); l = niveaux(texte)[++n]) passer(l, () => () => true, barre);
  if (!DOUTE.test(lire(texte, "barres").texte)) return texte;
  passer(lire(texte, "echappements"), autourDUnEchappement, () => true);
  passer(lire(texte, "barres"), autourDUneBarre, () => true);
  return texte;
}

/** Là où un texte porte du JSON valide, entre son premier crochet et son dernier : ses échappements y sont certains. Un jeton posé vaut un nombre. */
function jsonValide(ecrit: string): Plage[] {
  const texte = ecrit.replace(JETON, (j) => "1".repeat(j.length));
  const debut = texte.search(/[[{]/);
  const fin = Math.max(texte.lastIndexOf("]"), texte.lastIndexOf("}")) + 1;
  if (debut < 0 || fin <= debut) return [];
  try {
    JSON.parse(texte.slice(debut, fin));
    return [[debut, fin]];
  } catch {
    return [];
  }
}

/** Les chaînes d'un JSON qui sont elles-mêmes du JSON valide, à leurs places dans le texte écrit. */
function jsonValideDedans(l: Lecture): Plage[] {
  const plages: Plage[] = [];
  // Une chaîne que rien ne ferme va jusqu'au bout : sans cela, chacun de ses guillemets relirait la suite.
  for (const m of l.texte.matchAll(/"(?:[^"\\]|\\[^])*(?:"|\\?$)/g)) {
    if (!m[0].includes('\\"')) continue;
    try {
      const dite = JSON.parse(m[0]).trim();
      if (jsonValide(dite).some(([a, b]) => a === 0 && b === dite.length)) plages.push([place(l, m.index), place(l, m.index + m[0].length)]);
    } catch {
      // Pas une chaîne d'un JSON.
    }
  }
  return plages;
}

/**
 * Chaque valeur de `entrees` devient son jeton dans un texte déjà passé par le sas, qui peut porter du JSON. Pour des jetons
 * posés après coup (les listes, jugées après les messages) : le contrôle de sortie les cherche ensuite partout. `table` : celle de la
 * tâche, pour un UUID dont une valeur est un groupe.
 */
export function masquerValeursLues(texte: string, entrees: [string, string][], table: Table): Resultat {
  let masques = 0;
  const compter = (j: string, n = 1) => {
    masques += n;
    return j;
  };
  texte = dansLeDoute(texte, entrees.map(([, v]) => v), table, compter, (m, prise, seule) => masquerValeurs(m, entrees.filter(([, v]) => prise(v)), compter, seule));
  const lue = lire(texte, "sure");
  const l = aChercher(lue);
  return { texte: ecrire(l, uuidEntiers(l, lue, masquerValeurs(morceaux(l), entrees, compter), table, compter)), masques };
}

/**
 * Pose le jeton d'un UUID partout où un texte déjà passé par le sas le montre encore : un texte du tour l'annonce (« ticket … »), un
 * autre le donne seul. Le modèle doit y voir le même, et le contrôle de sortie y verrait une fuite. De même quand une valeur masquée
 * plus loin est l'un de ses groupes (« {"id":"42292677-…","code":"42292677"} »), ou quand un numéro masqué finit dans l'UUID : il en
 * porte les derniers chiffres. Un UUID ne porte pas d'échappement : le texte peut être du JSON. Les valeurs des listes ont leur propre
 * passage (masquerValeursLues).
 */
export function poserUuid(table: Table): (texte: string) => Resultat {
  const valeurs = new Map(Object.entries(table.jetons).flatMap(([j, v]) => (estJetonValeur(j) || v.length > 36 ? [] : [[sansCasse(v), j]])));
  const finsDeNumero = new Set(Object.entries(table.jetons).flatMap(([j, v]) => (/^\[(?:TELEPHONE|NUMERO)_/.test(j) && v.length > 36 ? (v.match(UN_UUID) ?? []).map(sansCasse) : [])));
  /** Porte-t-il la fin d'un numéro masqué ? Ou une valeur masquée est-elle un de ses groupes, ou plusieurs à la suite ? */
  const touche = (u: string) => {
    if (finsDeNumero.has(sansCasse(u))) return true;
    const signes = [...u.matchAll(/[^\da-z]/gi)].map((m) => m.index);
    return [-1, ...signes].some((a) => [...signes, u.length].some((b) => b > a && valeurs.has(sansCasse(u.slice(a + 1, b)))));
  };
  return (texte) => {
    let masques = 0;
    const pose = texte.replace(UN_UUID_ECRIT, (u) => {
      const j = valeurs.get(sansCasse(u)) ?? (touche(u) ? jetonDe(table, u, "NUMERO") : undefined);
      if (j) masques++;
      return j ?? u;
    });
    return { texte: pose, masques };
  };
}

const GENRE_CONNU: Record<Connu["genre"], string> = {
  titulaire: "TITULAIRE",
  personne: "PERSONNE",
  organisation: "ORGANISATION",
  courriel: "COURRIEL",
  telephone: "TELEPHONE",
  adresse: "ADRESSE",
  identifiant: "NUMERO",
};

interface ValeurConnue {
  valeur: string;
  genre: string;
  /** La personne dont `valeur` est le prénom seul. */
  prenomDe?: string;
}

/** Les valeurs connues hors courriels et téléphones, les plus longues d'abord, avec le prénom seul d'une personne connue. */
function valeursConnues(connus: Connu[]): ValeurConnue[] {
  const valeurs: ValeurConnue[] = [];
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "").trim();
    if (valeur.length < 2 || c.genre === "courriel" || c.genre === "telephone") continue;
    valeurs.push({ valeur, genre: GENRE_CONNU[c.genre] });
    const mots = valeur.split(/\s+/);
    if ((c.genre === "personne" || c.genre === "titulaire") && mots.length > 1 && assezLongue(mots[0])) {
      valeurs.push({ valeur: mots[0], genre: c.genre === "titulaire" ? "TITULAIRE" : "PRENOM", prenomDe: valeur });
    }
  }
  return valeurs.sort((a, b) => b.valeur.length - a.valeur.length);
}

/** Le jeton d'une valeur connue, trouvée dans le texte sous la forme `m`. */
function jetonConnu(table: Table, v: ValeurConnue, m: string): string {
  if (v.genre === "PRENOM" && v.prenomDe) {
    // Le prénom porte le même numéro que la personne : le modèle voit le lien, pas le nom. Une table d'une version d'avant a
    // pu donner ce numéro à un autre prénom : celui-ci en prend alors un neuf.
    const j = jetonDe(table, v.prenomDe, "PERSONNE").replace("PERSONNE", "PRENOM");
    return memeValeur(table.jetons[j] ?? poser(table, j, v.valeur), v.valeur, "PRENOM") ? j : jetonDe(table, v.valeur, "PRENOM");
  }
  // Le prénom seul du titulaire a son propre jeton, qui rend le prénom : [TITULAIRE] reste son nom entier. Vu avant lui
  // (une description d'outil, un message qui ne porte que le prénom), il fixerait sinon [TITULAIRE] au prénom pour toute
  // la tâche ; et un homonyme (« Pierre Martin ») ne reçoit jamais le nom de famille du titulaire au retour.
  if (v.genre === "TITULAIRE" && v.prenomDe) {
    poser(table, "[PRENOM_TITULAIRE]", v.valeur);
    return "[PRENOM_TITULAIRE]";
  }
  // Une référence garde l'écriture du texte : c'est elle qui repart vers un outil. Un nom, celle que l'instance connaît.
  const reference = v.genre === "NUMERO" || LIEN_NU.test(v.valeur) || REFERENCE.test(v.valeur);
  return jetonDe(table, reference ? m.replace(/\s+/g, " ") : v.valeur, v.genre);
}

// Des mots qui prennent une majuscule sans être des noms de personnes.
const PAS_DES_NOMS = new Set(
  (
    "Bonjour Bonsoir Salut Merci Cordialement Bien Belle Bonne Cher Chère Chers Je Tu Il Elle On Nous Vous Ils Elles Le La Les " +
    "Un Une Des Ce Cette Mon Ma Mes Ton Ta Ses Notre Votre Re Objet Oui Non Lundi Mardi Mercredi Jeudi Vendredi Samedi Dimanche " +
    "Janvier Février Mars Avril Mai Juin Juillet Août Septembre Octobre Novembre Décembre MEGGA Hello Hi Dear Thanks Regards " +
    "Envoie Réponds Rappelle Retiens Préviens Dis Écris Trie Range Peux Pourrais Voici Voilà Mais Et Ou Donc Car Si Quand " +
    "Ensuite Puis Alors Après Avant Aussi Enfin Sinon Pour Dans Sur Avec Sans Then Also"
  ).split(" "),
);

// Un titre qui annonce un nom : suivi d'un mot à majuscule (« Dr Martin », « Me Dupont ») ; abrégé avec un point, il
// annonce un nom même écrit sans majuscule (« dr. martin dupont »). Sans point, « M » ou « Me » sont trop courants.
// « M. » ne précède qu'un mot à majuscule : en fin de phrase (« Taille M. Ensuite… »), il n'annonce rien d'autre.
const TITRE = "(?:[Dd]r|[Dd]octeur|[Pp]rof|[Mm]onsieur|[Mm]adame|[Mm]ademoiselle|M\\.|Mme|Mlle|Me|Mr|Mrs|Ms|Herr|Frau)";
const TITRE_POINT = "(?:[Dd]r|[Pp]rof|Mme|Mlle|Me|Mr|Mrs|Ms|Sr|Sra)\\.";
/** Rien ne suit un titre dans le même mot (« Dr-Weber » n'en est pas un). */
const FIN_DE_TITRE = `(?![${LETTRE}'’-])`;
/** Un autre titre ouvre la personne suivante (« Monsieur Durand », puis « Madame Martin » à la ligne). */
const PAS_UN_TITRE = "(?!(?:Dr|Docteur|Prof|Monsieur|Madame|Mademoiselle|Mme|Mlle|Me|Mr|Mrs|Ms|Sr|Sra|Herr|Frau)(?![\\p{L}'’-]))";
/** Un nom écrit en capitales (« Madame Claire BERNARD », « BERNARD-Petit »). */
const EN_CAPITALES = "\\p{Lu}['’]?\\p{Lu}[\\p{Lu}'’]*(?:-[\\p{L}'’]+){0,8}(?![\\p{L}\\p{N}])";
/** Les autres mots du nom qui suit un titre ; en capitales, sur la même ligne seulement. */
const SUITE_DU_NOM = `(?:${SUR_LA_LIGNE}+${PAS_UN_TITRE}${EN_CAPITALES}|${BLANC}+${PAS_UN_TITRE}${MOT_PROPRE})`;
/**
 * « Monsieur Paul Durand », puis d'autres noms à la ligne : cinq mots au plus, et un sixième s'il devait rester seul derrière eux. Entier
 * (« Jean-Pierre »), et jamais le prénom d'un autre nom (« Zoé DURAND »).
 */
const LE_DERNIER = `(?:(?=(?<dernier>${SUITE_DU_NOM}))\\k<dernier>(?!-?[${LETTRE}]|${SUITE_DU_NOM}))?`;
/** La suite d'un nom, depuis un mot en capitales (« Martin CEO Suisse »). Une particule seule n'est pas un nom (« Von ARX »). */
const CAPITALES = new RegExp(`(?<=(?:^|\\s)(?!(?:V[ao]n|De[lnrs]?|Della|Dos|Zu[mr]?|Te[nr])\\s)${MOT_PROPRE})\\s+${EN_CAPITALES}[^]*$`, "u");
/** Le titre en tête d'une cellule (« Mme Claire BERNARD »). */
const SON_TITRE = new RegExp(`^(?:${TITRE_POINT}|${TITRE})\\s+`, "u");
/** Le nom de famille en capitales qui ferme une cellule (« Mme Claire BERNARD »). Il se lit depuis sa première capitale, une seule fois. */
const FERME_EN_CAPITALES = new RegExp(`(?<![\\p{Lu}'’])${EN_CAPITALES}\\s*$`, "u");
/** Juste derrière un titre, sur la même ligne (« Dr. Weber », « Mme⇥Claire Martin »). */
const DERRIERE_UN_TITRE = new RegExp(`(?<=(?:^|[^${LETTRE}])(?:${TITRE_POINT}|${TITRE})[^\\S\\n\\r\\u2028]{0,8})`, "uy");
/** Entre une ville et le nom qui la touche (« 3000 Berne - Paul Durand », « 1204 Genève Mme Martin »). */
const CONTRE_LA_VILLE = new RegExp(`^[ \\t-]{1,8}(?:(?:${TITRE_POINT}|${TITRE})[ \\t]{1,8})?$`, "u");
/** Entre une cellule et l'adresse qui la suit, sur sa ligne (« Paul Durand⇥Rue du Lac 3 », « Paul Durand, 12 rue du Lac »). */
const PUIS_LA_SUITE = /[^\p{L}\p{N}\n\r\u2028]{1,8}/uy;
/** Une ligne, puis une seule cellule sur la suivante. */
const PUIS_UNE_CELLULE = /^[^\n\r]*[\n\r]\s*\S[^\t\n\r]*$/u;
// Une date (jj-mm-aaaa, jj.mm.aaaa) n'est jamais le début d'un téléphone.
const DATE = /^\d{1,2}[-./]\d{1,2}[-./]\d{4}(?!\d)/;

/** Un numéro et sa voie (« 12 bis, rue »). */
const MOTS_DE_VOIE = "rue|avenue|av\\.|boulevard|bd|chemin|ch\\.|route|impasse|place|all[ée]e|quai";
const VOIE = `\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+(?:${MOTS_DE_VOIE})\\s+`;
/** Un jour et un mois possibles : « 45.67.89 » n'est pas une date. */
const JOUR_ET_MOIS = "(?:0?[1-9]|[12]\\d|3[01])\\.(?:0?[1-9]|1[0-2])\\.";
const UN_JOUR = `${JOUR_ET_MOIS}(?:19|20)?\\d{2}`;
/** Une date qui commence là. */
const UNE_DATE = "(?:\\d{4}-\\d\\d-|\\d{1,2}[-./]\\d{1,2}[-./]\\d{4})";
/** Le même jour sans son année (« 24.12 », « 24/12 »). */
const UN_JOUR_SEUL = "(?:0?[1-9]|[12]\\d|3[01])[-./](?:0?[1-9]|1[0-2])";
/** Un jour et son mois, sans l'année, qui se lisent comme un préfixe (« 06.12 »). */
const JOUR_EN_ZERO = "0[1-9]\\.(?:0[1-9]|1[0-2])";
/** Une date possible, l'année en deux ou quatre chiffres (« 24.12.26 », « 24/12/2026 »). */
const DATE_ENTIERE = `${JOUR_ET_MOIS.replaceAll("\\.", "[-./]")}(?:\\d{4}|\\d{2})(?!\\d)`;
/** La même, qui finit par une année (« 24.12.2026 »). */
const DATE_ET_ANNEE = `${JOUR_ET_MOIS.replaceAll("\\.", "[-./]")}(?:19|20)\\d\\d(?!\\d)`;
/** Un montant qui commence là (« 1250.00 »). */
const MONTANT = "\\d+[.,]\\d{1,2}(?![\\d.])";
/** `n` chiffres sur une ligne, en groupes ou non. */
const CHIFFRES = (n: string) => `(?:(?:${SUR_LA_LIGNE}|[.-])?\\d){${n}}`;
/** La fin d'une cellule ou d'une ligne. */
const COUPURE = "[\\t\\n\\r\\u2028\\u2029]";
/** « 0958 », puis dans la cellule ou à la ligne suivante une date, un montant ou un code postal : la fin d'un numéro coupé, pas le début d'un autre. Lettres simples : ce motif revient partout. */
const UNE_FIN = (coupure: string) => `0${CHIFFRES("0,7")}${coupure}(?:${UNE_DATE}|${UN_JOUR}(?!\\d)|${MONTANT}|\\d{4,5}[ \\t]+[A-Za-zÀ-ÿ])`;
/** Le dernier groupe n'ouvre pas une heure, une date ou un montant (« 14h30 », « 24/12/2026 »). */
const PAS_UNE_HEURE = "(?![.,:h]\\d|/\\d\\d?/)";
/**
 * Un téléphone entier qui commence là : en « 0 », dix chiffres sur sa ligne, ou neuf et onze (« 02 555 01 23 », « 020 7946 0958 ») quand le
 * dernier groupe en a deux, quatre ou plus de cinq ; coupé par une cellule ou une ligne, dix, ou neuf et onze si son préfixe est seul (« 02 »,
 * puis « 555 01 23 »). « 0032 » seul dans sa cellule est un indicatif ou le numéro d'une ligne, pas une fin.
 */
const AUTRE_TELEPHONE =
  `(?:\\+\\d|0(?:${CHIFFRES("9")}|(?:${CHIFFRES("8")}|${CHIFFRES("10")})(?<=(?<!\\d)(?:\\d\\d|\\d{4}|\\d{6,11})))(?!\\d)${PAS_UNE_HEURE}` +
  `|(?!${UNE_FIN(COUPURE)})0(?:(?:[\\s.-]?\\d){9}|(?:\\d|\\d{3})${COUPURE}\\d${CHIFFRES("6")}|\\d\\d${COUPURE}\\d${CHIFFRES("7")})(?!${CHIFFRES("1")})${PAS_UNE_HEURE}|(?!${UNE_FIN("[\\n\\r\\u2028]")})00[1-9](?!\\d{0,2}[\\t\\u2029]${UNE_DATE})(?:[\\s.-]?\\d){8})`;
/** Entre deux chiffres d'un téléphone : une espace, un point, un tiret ou une fin de ligne, sauf « \\r » (ECRITURES). Jamais une tabulation, qui sépare deux champs. */
const ENTRE = `(?:${SUR_LA_LIGNE}|[.-]|[\\n\\u2028])?`;
/** « 07 », puis une cellule, une ligne, une date ou un montant : la fin d'un numéro, pas le début d'un autre. */
const PAS_SA_FIN = `(?!0(?!0[1-9])\\d{0,3}(?:[\\t\\n\\r\\u2028\\u2029]|${SUR_LA_LIGNE}+(?:${UNE_DATE}|\\d{1,2}\\.\\d{1,2}\\.\\d{2}(?!\\d)|\\d+[.,]\\d{1,2}(?![\\d.])|\\d{4,7}(?![ .-]?\\d))))`;
/** Une date, une heure ou un montant, déjà lu : un signe qu'Unicode ne donne à aucun texte. */
const DEJA_LU = "\uFDD1";
/** Ce qui suit un téléphone sans en être : un autre, une adresse postale, une date, une valeur déjà lue. */
const APRES = `[\\s,.-]{1,9}(?:${DEJA_LU}|${PAS_SA_FIN}${AUTRE_TELEPHONE}|(?i:${VOIE})|\\d{1,2}[-./]\\d{1,2}[-./]\\d{4}(?!\\d))`;
/**
 * Un téléphone dont l'indicatif est seul dans sa cellule (« +41 », une tabulation, « 79 555 01 23 »), ou le début (« 022 ») : là, devant
 * des groupes de chiffres qui ne sont ni une date, ni un autre téléphone.
 */
const INDICATIF = `(?:\\+\\d{1,3}|(?<!-)00[1-9]\\d{0,2})[\\t\\u2029](?!${AUTRE_TELEPHONE}|${UNE_DATE})`;
/** « 0041 79 », « 0033 6 » : l'indicatif d'un pays et un groupe court, ce que la seconde cellule d'un numéro national n'a pas (« 079 », puis « 004 17 95 »). */
const PAR_LE_PAYS = `00[1-9]\\d{1,2}${SUR_LA_LIGNE}\\d{1,3}(?!\\d)`;
/** L'indicatif d'un pays, seul dans sa cellule : « +41 », « 0041 », « +423 ». « 002 » est le numéro d'une ligne. */
const PAYS = (chiffres: 2 | 3) => `(?<=(?:\\+|00)[2-9]\\d{${chiffres - 1}}[\\t\\u2029])`;
/** Six chiffres au moins, d'une cellule à l'autre. */
const SIX_CHIFFRES = `(?=\\d(?:(?:${ENTRE}|[\\t\\u2029])\\d){5})`;
/** La cellule suivante, qui n'est ni un autre téléphone, ni une date, ni un montant. */
const CELLULE = `[\\t\\u2029](?!${AUTRE_TELEPHONE}|${UNE_DATE}|${MONTANT})`;
/** Un montant de `n` chiffres au plus, puis un téléphone (« 125000 06 51 17 87 85 ») : le montant n'ouvre pas un numéro. */
const MONTANT_PUIS_TELEPHONE = (n: number) => `(?!(?:\\d{4,${n}}|\\d{1,3}(?:${SUR_LA_LIGNE}\\d{3}){1,2}(?=${SUR_LA_LIGNE}${AUTRE_TELEPHONE}(?![ .-]?\\d)))${SUR_LA_LIGNE}${PAS_SA_FIN}${AUTRE_TELEPHONE})`;
/**
 * Ses autres chiffres, ou deux cellules encore (« 79 », puis « 555 01 23 ») ; `q` : « ? » pour s'arrêter au plus tôt. Après
 * l'indicatif d'un pays, un numéro a au moins sept chiffres, six si l'indicatif en a trois (« +352 26 12 34 »), et « 12.12.12 » en est
 * la fin ; après le numéro d'une ligne, c'est une date.
 */
const APRES_INDICATIF = (q = "") =>
  `(?:${PAYS(3)}(?!${MONTANT})\\d(?:${ENTRE}\\d){5,11}${q}|${PAYS(2)}(?!${MONTANT})\\d(?:${ENTRE}\\d){6,11}${q}|${MONTANT_PUIS_TELEPHONE(7)}\\d(?:${ENTRE}\\d){7,11}${q}` +
  `|${PAYS(3)}${SIX_CHIFFRES}\\d{1,4}${CELLULE}\\d(?:${ENTRE}\\d){2,8}${q}|${PAYS(2)}\\d{1,4}${CELLULE}\\d(?:${ENTRE}\\d){5,8}${q}` +
  `|\\d{1,3}${CELLULE}${MONTANT_PUIS_TELEPHONE(6)}(?!\\d{1,2}[-./]\\d{1,2}[-./]\\d{2}(?![-./]?\\d))\\d(?:${ENTRE}\\d){6,8}${q})`;
/**
 * Un numéro en deux cellules : « 079 », « (079) » ou « +41 79 », puis « 555 01 23 » ; « 0475 » ou « (0475) », puis « 12 34 56 ». `g` nomme son
 * séparateur, `q` : « ? » pour s'arrêter au plus tôt.
 */
const EN_DEUX_CELLULES = (g: string, q = "") =>
  `(?:(?:(?<!-)0[1-9]\\d{0,2}|\\(\\d{2,4}\\)|(?:\\+|00)[1-9]\\d{0,2}${SUR_LA_LIGNE}\\d{1,4})[\\t\\u2029](?!${UNE_DATE})[1-9]\\d{1,3}(?<${g}>[ .-])\\d{2,4}(?:\\k<${g}>\\d{2,4})*${q}(?!\\d|[.-]\\d)(?<=[\\t\\u2029](?:[ .-]?\\d){7,9})` +
  `|\\((?:04\\d\\d\\)[\\t\\u2029]|0[1-9]\\d\\d\\)[\\t\\u2029](?!${DATE_ENTIERE}))(?!${UNE_DATE}|${JOUR_ET_MOIS}|${MONTANT})\\d(?:[ .-]?\\d){5}(?![ .,-]?\\d)` +
  `|(?<!-)0[1-9]\\d\\d[\\t\\u2029](?!0\\d(?:[ .-]\\d\\d){4}(?!\\d)|${UNE_DATE}|${JOUR_ET_MOIS})\\d\\d(?<${g}4>[ .-])\\d\\d\\k<${g}4>\\d\\d)`;
/** Pas un groupe de plus (« 78 ») : rien, un autre téléphone, ou le début d'une date, d'une heure, d'un montant. */
const PAS_UN_DE_PLUS = `(?![.-]\\d\\d| (?!${AUTRE_TELEPHONE})\\d\\d(?![.,:h/-]?\\d))`;
/** Un numéro national en trois cellules (« 079 », « 555 », « 01 23 ») : la dernière va par deux chiffres, ce qu'un montant ne fait pas. */
const EN_TROIS_CELLULES =
  `(?<!-)0(?:[1-9]\\d[ \\t\\u2029]\\d{3}|[1-9]\\d\\d[ \\t\\u2029]\\d\\d|[1-9][ \\t\\u2029]\\d{3,4}|[1-9][ \\t\\u2029]\\d\\d(?=[\\t\\u2029]\\d\\d[ .-]\\d\\d[ .-]\\d\\d))[\\t\\u2029]` +
  `(?!${UNE_DATE}|${JOUR_ET_MOIS}|[1-9]${MONTANT})(?:\\d\\d(?<pas>[ .-])\\d\\d(?:\\k<pas>\\d\\d(?![./-]\\d))?|0\\d{3})(?!\\d)${PAS_UN_DE_PLUS}`;
/**
 * Ce qui suit n'est pas un « 0 » de la seconde cellule d'un numéro entier (« 06 », puis « 08 51 34 57 ») : il n'ouvre pas un autre
 * numéro, qui prendrait les chiffres de la ligne suivante. Neuf chiffres dans cette cellule en font bien un (« 01 », puis « 06 12 34 56 78 »).
 */
const PAS_SECONDE_CELLULE =
  `(?!0(?<=(?<![^\\W_]|-|\\d${SUR_LA_LIGNE}|\\d[.,:/-])(?:(?:0[1-9]|\\(\\d{2,4}\\))[\\t\\u2029](?=${CHIFFRES("7,8")}(?!${CHIFFRES("1")}))|(?:0[1-9]\\d(?:\\d|(?![\\t\\u2029](?:\\d{3}${SUR_LA_LIGNE}?\\d{3}|\\d\\d[.-]\\d\\d[.-]\\d\\d)(?!\\d)))|(?:\\+|00)[1-9]\\d{0,2}${SUR_LA_LIGNE}\\d{1,4})[\\t\\u2029](?=${CHIFFRES("6,8")}(?!${CHIFFRES("1")})))(?!${PAR_LE_PAYS})${CHIFFRES("0,7")}(?:${SUR_LA_LIGNE}|[.-])?0))`;
/**
 * Un téléphone (« (415) 555-0134 » aussi). Quand ses chiffres suffisent, il s'arrête devant ce qui le suit : dix pour un numéro en « 0 »,
 * en fin de ligne ; sinon, une ligne qui commence par un nombre et un mot (« 1003 Lausanne »).
 */
const TELEPHONE =
  `(?:${PAS_SECONDE_CELLULE}0(?!0[1-9])(?:(?:${ENTRE}\\d){9}(?=[\\n\\r\\u2028])|(?:${ENTRE}\\d){8,10}?(?=${APRES}))|(?:${PAS_SECONDE_CELLULE}(?:\\+|00(?=[1-9]))\\d(?:${ENTRE}\\d){9,13}?|${INDICATIF}${APRES_INDICATIF("?")}|${EN_DEUX_CELLULES("court", "?")}|\\(\\d{2,4}\\)(?:${ENTRE}\\d){7,10}?)(?=[\\n\\r\\u2028]\\s{0,8}\\d{1,5},?\\s+\\p{L}|${APRES})` +
  `|${EN_DEUX_CELLULES("entre")}|${EN_TROIS_CELLULES}|${INDICATIF}${APRES_INDICATIF()}|${PAS_SECONDE_CELLULE}(?:\\+\\d{1,3}|00[1-9]\\d{0,2}|0)${ENTRE}\\d(?:${ENTRE}\\d){7,11}|\\(\\d{2,4}\\)${ENTRE}\\d(?:${ENTRE}\\d){6,9})(?![^\\W_])`;
/** Entre deux groupes : une ou deux espaces, un point, une barre ou un tiret, aérés ou non. */
const JOINT = `(?:${SUR_LA_LIGNE}{0,2}[/-]${SUR_LA_LIGNE}{0,2}|${SUR_LA_LIGNE}{1,2}|\\.)`;
/** Des groupes séparés du même signe : une espace, un point ou un tiret (« _ »). */
const EN_GROUPES = (...formes: string[]) => `(?:${formes.flatMap((g) => [SUR_LA_LIGNE, "\\.", "-"].map((j) => g.replaceAll("_", j))).join("|")})`;
/** Un téléphone entier derrière une barre (« 03 / 020 7946 0958 »), un groupe de plus ou deux (« 05/12 06 12 34 56 78 ») : ce qui est devant lui est autre chose. */
const DEVANT_UN_ENTIER =
  `(?!${JOINT}0(?:(?:${SUR_LA_LIGNE}|[.-])?\\d){8,10}(?!(?:${SUR_LA_LIGNE}|[.-])?\\d)` +
  `|${JOINT}\\d{2,3}(?:${SUR_LA_LIGNE}\\d\\d)?${SUR_LA_LIGNE}{1,2}0(?:\\d(?:${SUR_LA_LIGNE}\\d\\d){4}|\\d\\d${SUR_LA_LIGNE}\\d{3}(?:${SUR_LA_LIGNE}\\d\\d){2}|\\d{3}(?:${SUR_LA_LIGNE}\\d\\d){3}|\\d{9})(?!\\d|${SUR_LA_LIGNE}\\d\\d(?![\\d.:h/-])))`;
/** L'indicatif d'un pays, sans son « + ». */
const CODE = "[1-9]\\d{0,2}";
/**
 * Un téléphone commencé derrière l'indicatif d'un pays, à qui il manque des chiffres : sept au plus (« +31 6 », « +32 2 276 85 »), ou cinq
 * et six là où un numéro entier en a six et sept (« +352 26 12 », « +423 235 01 »). « +48.70 » est un montant.
 */
const COMMENCE =
  `(?:\\+|(?<!\\d)00)(?!\\d{1,3}\\.\\d\\d${SUR_LA_LIGNE})(?:352(?:${SUR_LA_LIGNE}|[.-])\\d${CHIFFRES("0,4")}|(?:354|372|423)(?:${SUR_LA_LIGNE}|[.-])\\d${CHIFFRES("0,5")}|(?!352|354|372|423)${CODE}(?:${SUR_LA_LIGNE}|[.-])\\d${CHIFFRES("0,6")})`;
/** Un téléphone à la barre collée qui commence là (« 079/555 01 23 », « 0041 79/555 01 23 »). */
const A_BARRE = `(?:00${CODE}${SUR_LA_LIGNE}{0,2}0?|0)[1-9]\\d{0,3}/\\d`;
/** Les derniers groupes d'un numéro déjà ouvert, devant une barre (« 01 23/ » dans « 044 555 01 23/24 », « 0958/ » dans « 020 7946 0958/100 »). */
const FIN_D_UN_ENTIER = `(?<=(?:(?<!\\d)0\\d{1,3}|(?:\\+|(?<!\\d)00)${CODE}(?:${SUR_LA_LIGNE}\\d{1,3})?)${SUR_LA_LIGNE}\\d{3,4}${SUR_LA_LIGNE})0\\d(?:${SUR_LA_LIGNE}\\d\\d|\\d\\d)/\\d`;
/** Le début d'un numéro belge à trois groupes de deux (« 0475/ », « +32 475/ », « +32 81/ »). */
const BELGE = `(?:(?<!\\d)\\(?04\\d\\d\\)?|(?:\\+|00)32${JOINT}?0?[1-9]\\d{1,2})`;
/**
 * Un téléphone par groupes, après son préfixe : par deux (« 555 01 23 », « 12 34 56 », « 12 34 56 78 »), ou en deux (« 123 4567 », « 1234 5678 »,
 * « 900 123 ») ; ou un seul bloc derrière une barre ou un tiret. Les milliers d'un montant n'en ouvrent pas un (« 105 030.42 », « 1 005 250 »).
 */
const PAR_GROUPES = new RegExp(
  `(?<![^\\W_]|\\+|\\d[./:'’-]|\\d,(?![(+0]))(?!${FIN_D_UN_ENTIER})(?!(?<=\\d\\s)0\\d\\d\\.\\d\\d(?![\\d.]))(?:(?:\\+|(?<!\\d${SUR_LA_LIGNE}(?!00[1-9]\\d{1,2}${SUR_LA_LIGNE}{1,2}[1-9]))00)${CODE}${DEVANT_UN_ENTIER}${JOINT}?0?[1-9]\\d{0,3}|0[1-9]\\d{0,3}(?!${SUR_LA_LIGNE}{1,2}(?:[/-]${SUR_LA_LIGNE}{1,2})?${A_BARRE})|\\(0[1-9]\\d{0,3}\\))${DEVANT_UN_ENTIER}` +
    `(?:${JOINT}(?!${EN_GROUPES("0\\d\\d(?:_\\d\\d){3}")}(?!\\d))(?:(?<=(?<!\\d)0?\\d\\)?${JOINT})\\d\\d(?:${SUR_LA_LIGNE}{1,2}\\d\\d){3}|\\d{3}(?<joint>${JOINT})\\d\\d\\k<joint>(?!${AUTRE_TELEPHONE}|${UNE_DATE})\\d\\d|\\d\\d(?<par>${JOINT})\\d\\d\\k<par>(?!${AUTRE_TELEPHONE}|${UNE_DATE})\\d\\d(?:(?<!${BELGE}(?:${JOINT}\\d\\d){3})\\k<par>(?!${AUTRE_TELEPHONE}|${UNE_DATE}|(?i:${VOIE}))\\d\\d)?|\\d{2,3}(?:${SUR_LA_LIGNE}{1,2}(?!${UNE_DATE})\\d\\d){2}|\\d{3}${JOINT}(?!${AUTRE_TELEPHONE}|${A_BARRE})\\d{3,4}(?!/\\d)|\\d{4}${JOINT}(?!${AUTRE_TELEPHONE}|${A_BARRE})\\d{4}(?!/\\d))` +
    `|${SUR_LA_LIGNE}{0,2}(?:/${SUR_LA_LIGNE}{0,2}\\d{6}|[/-]${SUR_LA_LIGNE}{0,2}\\d{7,8}))(?:-\\d{1,3})?(?![^\\W_]|[.:]\\d|/\\d\\d/)`,
  "gu",
);
/** Un seul signe entre deux groupes : TELEPHONE le lit lui-même. */
const LU_PAR_TELEPHONE = /^\+?\d+(?:[^\S\n\r]\d+|[.-]\d+)*$/;
/** Ce qui en a les groupes sans en être un. */
const PAS_PAR_GROUPES = [
  // Moins de neuf chiffres, sans compter le dernier d'une référence (« 03/123.456-7 »).
  /^(?:\D*\d){1,8}(?:-\d)?\D*$/,
  // Un mois ou un numéro et son année (« 05/2026 1250 », « 012/345/2026 »).
  /^0\d{1,2}\D+(?:19|20)\d\d(?!\d)|\/(?:19|20)\d\d$/,
  // Un numéro et une date (« 012/24.12.26 », « (0123) 24.12.26 »), sauf derrière « 0475/ ».
  /(?:^\(?0(?!4\d\d\s?\/)\d{2,3}\D{1,5}|[^/]\s)(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\1\d\d$/,
  // Un numéro et un montant (« 012/125 250 », « (0123) 125 250 »).
  /^(?:0\d{1,2}\D+|\(0\d{3}\)\s*|0\d{3}\s+)\d{3}\D+\d{3}$/,
  // Des mois ou des semaines (« 01/03/05/07/09 »), un numéro de TVA (« 0123/456.789 »).
  /^(?:0\d\/){4}0\d$|^0(?!4)\d{3}\/\d{3}\.\d{3}$/,
  // Des heures (« 0800 - 1200 1300 »).
  /^(?:\D*(?:[01]\d|2[0-4])[0-5]\d){3}$/,
];
/** Deux espaces devant le dernier groupe, et deux encore devant un autre nombre : une ligne en colonnes (« 012  34  56  78  90  12 »). */
const enColonnes = ({ 0: x, index = 0, input = "" }: RegExpMatchArray) => /\s{2}\d+$/.test(x) && /^[^\S\n\r]{2}\d/.test(input.slice(index + x.length, index + x.length + 3));
/** Un numéro à tirets ou à points (« 415-555-0134 »), qu'une espace sépare déjà d'un autre nombre. */
const A_TIRETS = "(?:1[.-])?\\d{3}[.-]\\d{3}[.-]\\d{4}";
/**
 * Un numéro sans zéro ni « + », seul sur sa ligne ou dans sa cellule : devant lui, ni un nombre court, ni l'indicatif d'un pays ; derrière, ni une
 * monnaie, ni un nombre qui ne soit une date, une heure, un montant, une adresse ou un autre téléphone. À tirets, il se passe de l'espace qui l'isole.
 */
const SEUL = (x: string) =>
  `(?<![^\\W_]|\\+|\\d[.'’/:-]|\\p{L}-|(?:\\+|(?<!\\d)00)[1-9]\\d{0,2}\\s{1,2}|(?<![\\p{L}\\d.,/:-])\\d{1,3}${SUR_LA_LIGNE}(?!${A_TIRETS}))(?:${x})(?![^\\W_]|${SUR_LA_LIGNE}?(?:€|\\$|CHF|EUR))` +
  `(?:(?![.:/-]?\\d)(?:(?<=${A_TIRETS})|(?!${SUR_LA_LIGNE}\\d))|(?=${APRES}|${SUR_LA_LIGNE}(?:${UN_JOUR}(?!\\d)|${MONTANT}|\\d\\d?[h:]\\d\\d(?!\\d)|\\d{4,5}${SUR_LA_LIGNE}\\p{L})))`;
/**
 * Un téléphone sans zéro ni « + », reconnu à ses groupes, qu'aucun montant n'a : derrière l'indicatif d'un pays (« 41 79 555 01 23 »,
 * « 33 6 12 34 56 78 », « 32 475 12 34 56 », « 49 171 123 4567 ») ; en Amérique (« 415-555-0134 »), en Italie (« 333 123 4567 ») ou en Espagne (« 612 34 56 78 »).
 */
const GROUPES_SANS_ZERO = (...joints: string[]) =>
  joints
    .map((j) => {
      const quatre = `(?!${SUR_LA_LIGNE}(?:19|20)\\d\\d)${j}\\d{4}`;
      return (
        `(?:3[0-469]|4[013-9])${j}(?:(?:[1-9]${j}\\d\\d${j}\\d\\d|[1-9]\\d{0,2}${j}\\d{3}|[1-9]\\d\\d${j}\\d\\d)(?:${j}\\d\\d){2}|[1-9]\\d{1,2}${j}\\d{3,4}${quatre}|[1-9]\\d{3}${j}\\d{3}${j}\\d{3})` +
        `|(?:1(?:${SUR_LA_LIGNE}|[.-]))?[2-9]\\d\\d${j}[2-9]\\d\\d${quatre}|3\\d\\d${j}(?!000)\\d{3}${quatre}|3\\d\\d(?:${j}\\d\\d){2}${j}\\d{3}|[6-9]\\d\\d(?:${j}\\d\\d){3}|9\\d${j}\\d{3}(?:${j}\\d\\d){2}`
      );
    })
    .join("|");
const UNE_REFERENCE = `(?<!(?<!\\p{L})(?:pi[èe]ce|r[ée]f(?:[ée]rence)?|lot|dossier|commande|facture|article|s[ée]rie|n[°o])[ .:]{1,3})`;
/** À l'espace, seul l'indicatif d'un pays et ses groupes par deux se passent d'un mot devant : « 850 920 1100 » est aussi une ligne de tableau. */
const DERRIERE_SON_PAYS = EN_GROUPES("4[013-9]_[1-9]\\d_\\d{3}_\\d\\d_\\d\\d", "3[0-469]_[1-9](?:_\\d\\d){4}", "3[0-469]_[1-9]\\d\\d(?:_\\d\\d){3}");
const SANS_ZERO = UNE_REFERENCE + SEUL(GROUPES_SANS_ZERO("\\.", "-") + `|${DERRIERE_SON_PAYS}` + "|3\\d\\d[./-]\\d{7}|[5-9]\\d\\d-\\d{3}-\\d{3}");
/** Ce qui annonce un téléphone, à vingt signes au plus (« Tél. bureau : », « Natel », « "phone":" »). */
const ANNONCE_TELEPHONE = `(?<=(?:(?<!\\p{L})(?:t[ée]l|mobile?|portable|gsm|cell|fax|sms|natel|handy|r?appele[rz]|joindre|joignable)(?!\\p{L})|phone|telefon|whats\\s?app)[^\\d\\n\\r\\u2028]{0,20})`;
/** Là, d'autres groupes en sont un (« 621 123 456 », « 26 12 34 56 », « 79 555 01 23 », « 171 1234567 »), de huit à onze chiffres ; ni un montant, ni une date. */
const ANNONCE_PUIS = `(?=[(\\d])${ANNONCE_TELEPHONE}${SEUL(
  [SUR_LA_LIGNE, "\\.", "-"]
    .map((j) => `(?!0|\\d{1,2}(?:${j}\\d{3}){2}(?!${j}?\\d)|(?:\\d{3}${j}){2}000|\\d{1,2}${j}\\d{1,2}${j}\\d{4}|(?:19|20)\\d\\d${j}|192\\.168\\.|\\d{1,4}${j}${AUTRE_TELEPHONE})(?=\\d{1,4}(?:${j}\\d{2,4}){2}(?!\\d))\\d(?:${j}?\\d){7,10}`)
    .join("|") + `|${GROUPES_SANS_ZERO(SUR_LA_LIGNE)}|\\d{2,3}${SUR_LA_LIGNE}\\d{7,8}|\\(0[1-9]\\d\\d\\)${SUR_LA_LIGNE}?\\d{3}${SUR_LA_LIGNE}?\\d{3}`,
)}`;
/** Un préfixe seul dans sa cellule (« 079 », « (079) », « +41 79 ») ; `reste` : ses chiffres après le premier. */
const PREFIXE = (reste: string) => `(?:(?:0|(?:\\+|00)[1-9]\\d{0,2}${SUR_LA_LIGNE})[1-9]\\d{${reste}}|\\(0[1-9]\\d{${reste}}\\))[\\t\\u2029]`;
/** Des groupes séparés d'une espace, sauf deux, que sépare une fin de ligne. */
const A_LA_LIGNE = (...groupes: string[]) =>
  `(?:${groupes.slice(1).map((_, k) => groupes.reduce((avant, g, i) => avant + (i === k + 1 ? `(?:${SUR_LA_LIGNE}?\\r\\n?|[\\n\\u2028])` : SUR_LA_LIGNE) + g)).join("|")})`;
/** Un numéro en deux cellules dont la seconde passe à la ligne (« 079 », « 555 01 », puis « 23 »), avec le compte exact de ses groupes. */
const CELLULE_A_LA_LIGNE =
  `(?<![^\\W_]|\\+|\\d[.,:/-]|\\d${SUR_LA_LIGNE})(?:${PREFIXE("0,1")}${A_LA_LIGNE("\\d{3}", "\\d\\d", "\\d\\d")}|${PREFIXE("0")}${A_LA_LIGNE("\\d\\d", "\\d\\d", "\\d\\d", "\\d\\d")}` +
  `|${PREFIXE("2")}${A_LA_LIGNE("\\d\\d", "\\d\\d", "\\d\\d")})(?![^\\W_]|[,:/]\\d)${PAS_UN_DE_PLUS}`;
/** Un téléphone déjà reconnu à ses groupes : un signe qu'Unicode ne donne à aucun texte. */
const RECONNU = "\uFDD0";
/**
 * Les groupes d'un numéro national, dix chiffres ou onze (« 079 555 01 23 », « 06 12 34 56 78 », « 0478 513 928 », « 0475 12 34 56 »,
 * « 030 123 4567 », « 0171 123 4567 », « 020 7946 0958 », « 07700 900 123 »), puis neuf, et onze par deux (« 02 555 01 23 », « 081 12 34 56 », « 030 12 34 56 78 »).
 */
const DIX = ["0[1-9]\\d_\\d{3}_\\d\\d_\\d\\d", "0[1-9](?:_\\d\\d){4}", "0[1-9]\\d\\d_\\d{3}_\\d{3}", "07\\d{3}_\\d{3}_\\d{3}", "0[1-9]\\d\\d(?:_\\d\\d){3}", "0[1-9]\\d{1,2}_\\d{3}_\\d{4}", "0[1-9]\\d_\\d{4}_\\d{4}"];
const NEUF = [`0[1-9]\\d(?:_\\d\\d){3}_(?!${AUTRE_TELEPHONE}|${DATE_ENTIERE})\\d\\d`, "0[1-9]_\\d{3}_\\d\\d_\\d\\d", "0[1-9]\\d(?:_\\d\\d){3}"];
/** Ceux d'un numéro derrière son pays (« +41 79 555 01 23 », « +33 6 12 34 56 78 », « +32 475 12 34 56 », « +44 20 7946 0958 », « +1 415 555 0134 »). */
const PAR_PAYS = ["41_\\d\\d_\\d{3}_\\d\\d_\\d\\d", "33_\\d(?:_\\d\\d){4}", "32_4\\d\\d(?:(?:_\\d\\d){3}|(?:_\\d{3}){2})", "44_[1-9]\\d_\\d{4}_\\d{4}", "1_\\d{3}_\\d{3}_\\d{4}"].map((g) => `(?:\\+|00)${g}`);
/** Et derrière une parenthèse (« (079) 555 01 23 », « (0475) 12 34 56 », « (415) 555-0134 »). */
const ENTRE_PARENTHESES = ["\\(0[1-9]\\d\\)_\\d{3}_\\d\\d_\\d\\d", "\\(0[1-9]\\d\\d\\)(?:_\\d\\d){3}", "\\([2-9]\\d\\d\\)_\\d{3}_\\d{4}"];
/**
 * Un numéro entier, à ses groupes exacts ou d'un seul bloc : ce qui le suit n'en est pas, une date, un code postal, un montant ou un autre
 * numéro. Il ne commence ni dans un numéro déjà ouvert (« 079 », une cellule, « 555 01 23 »), ni aux décimales d'un montant.
 */
const ENTIER =
  `(?<![^\\W_]|\\+|\\d[.:/-]|(?:\\+|(?<!\\d)00)${CODE}\\)?[\\s/().-]{1,3}|${COMMENCE}${SUR_LA_LIGNE}|(?:(?<!\\d)0[1-9]\\d{0,2}|(?:\\+|(?<!\\d)00)${CODE}(?:${SUR_LA_LIGNE}\\d{1,4})?|\\))[\\t\\u2029](?:\\d{1,4}[\\t\\u2029 ]){0,2})(?!(?<=\\d,)\\d\\d${SUR_LA_LIGNE}${EN_GROUPES(...DIX)})` +
  `(?:(?:${EN_GROUPES(...DIX, ...PAR_PAYS)}|\\(\\d{3}\\)${SUR_LA_LIGNE}?\\d{3}(?:${SUR_LA_LIGNE}|[.-])\\d{4}|0[1-9]\\d{8}|(?:\\+|00)(?:(?:41|33)${SUR_LA_LIGNE}?[1-9]|32${SUR_LA_LIGNE}?4)\\d{8})(?![.-]?\\d)|${EN_GROUPES(...NEUF)}(?!\\d)${PAS_UN_DE_PLUS})(?![^\\W_]|[/:]\\d)`;
/** Une fin de ligne en deux signes, ou « \\r » seul. */
const RETOUR = `${SUR_LA_LIGNE}?\\r\\n?`;
/** La ligne d'après commence une adresse : « 1000 Bruxelles », « 12, rue du Lac ». */
const UNE_ADRESSE = "\\d{1,5},?\\s+\\p{L}";
/** Ou une liste, ou un montant : « 1. Devis », « 1'250.00 ». */
const AUTRE_LIGNE = `${UNE_ADRESSE}|\\d{1,2}[.)]\\s|\\d{1,3}['’]\\d{3}`;
/**
 * Les mêmes groupes, dont une fin de ligne en deux signes sépare deux, sauf une date et un jour (« 05.01.27 », « 12.01 »). Derrière
 * l'indicatif d'un autre pays, douze chiffres au plus : une première ligne de neuf chiffres est peut-être entière, et ne prend pas une
 * adresse. Derrière un tiret ou un autre nombre, « 00 » n'ouvre qu'un indicatif entier (« 12 0041 79… », pas « 2026-00123 »).
 */
const SUR_DEUX_LIGNES =
  `(?:(?<![^\\W_]|\\+|\\d(?:${SUR_LA_LIGNE}|[.,:/'’-]))(?!${DATE_ENTIERE}${RETOUR}(?:${UN_JOUR_SEUL}|(?:[01]\\d|2[0-3])\\.[0-5]\\d)(?!\\.?\\d)|${UN_JOUR_SEUL}${RETOUR}${DATE_ENTIERE})(?:${[...DIX, ...NEUF, ...PAR_PAYS, ...ENTRE_PARENTHESES].flatMap((g) => [SUR_LA_LIGNE, "\\.", "-"].map((j) => g.replaceAll("_", `(?:${j}|${RETOUR})`))).join("|")})` +
  `|(?<![^\\W_]|\\+|\\d['’])(?:\\+|(?<![^\\W_]-|\\d${SUR_LA_LIGNE}(?!00[1-9](?:\\d{1,2}${SUR_LA_LIGNE}|\\d{6}))|${COMMENCE}${SUR_LA_LIGNE})00(?!\\d\\d${RETOUR}))[1-9](?=(?:(?:${SUR_LA_LIGNE}|[.-]|${RETOUR})?\\d){8,11}(?!(?:${SUR_LA_LIGNE}|[.-]|${RETOUR})?\\d))` +
  `(?:${CHIFFRES("1,7")}${RETOUR}|${CHIFFRES("8,10")}${RETOUR}(?!${AUTRE_LIGNE}))\\d${CHIFFRES("0,9")}(?:${RETOUR}(?!${AUTRE_LIGNE})\\d${CHIFFRES("0,8")})?)(?!(?:${SUR_LA_LIGNE}|[.,:/-])?\\d|[^\\W_])`;
/** Un montant au-dessous de cent millions, ses milliers séparés d'une espace (« 12 345 678.90 »). */
const MILLIERS = (tete = "\\d{1,3}") => `(?:${tete}(?:${SUR_LA_LIGNE}\\d{3}){1,2}|\\d{3}(?:${SUR_LA_LIGNE}\\d{3}){1,2}[.,]\\d{1,2})(?:[.,]\\d{1,2})?(?!(?:${JOINT}|,)?\\d)`;
/** Devant le nombre qui commence une ligne d'une liste : ni un autre groupe du même numéro, ni l'indicatif d'un pays. */
const DEBUT_DE_LIGNE = `(?<![^\\W_]|\\+|\\d[.-]|(?:\\+|00)${CODE}${SUR_LA_LIGNE})`;
/** Trois lignes au moins de la même forme courte (« 02.50 », « 03.20 », « 04.10 », ou « 4.0 », « 5.1 », « 3.9 ») : la fin de ligne entre deux d'entre elles. */
const EN_COLONNE = ["\\.\\d\\d", "-\\d\\d", "\\.\\d"]
  .map((fin) => {
    const ligne = `(?!0\\d\\d)\\d{1,3}${fin}`;
    return `(?<=${DEBUT_DE_LIGNE}${ligne})[\\n\\u2028](?=${ligne}[\\n\\u2028]${ligne}(?!\\.(?:19|20)\\d\\d))|(?<=${DEBUT_DE_LIGNE}${ligne}[\\n\\u2028]${ligne})[\\n\\u2028](?=${ligne})`;
  })
  .join("|");
/** Deux dates entières l'une sous l'autre (« 05.01.27 », « 12.01.27 »), douze chiffres par deux, ce qu'aucun numéro en « 0 » n'a. */
const DATE_SOUS_DATE = `(?<=${DEBUT_DE_LIGNE}${DATE_ENTIERE})[\\n\\u2028](?=${DATE_ENTIERE}(?![./-]\\d))`;
/** Devant une date, la fin d'un montant dont une apostrophe ou une espace sépare les milliers (« 2'017.08 », « 2'017 », « 2 017.08 »). */
const FIN_DE_MONTANT =
  `(?:(?<=\\d['’])\\d{3}(?:[.,]\\d\\d)?|(?<=(?<![^\\W_]|[+.,:/'’-]|[\\d)]${SUR_LA_LIGNE})[1-9]\\d{0,2}${SUR_LA_LIGNE})\\d{3}\\.\\d\\d)(?=[^\\S\\t\\u2029]{1,2}${DATE_ENTIERE})`;
/** Un montant ajouté (« +48.70 », « + 12.50 », « +1 250.00 »), devant une fin de ligne, une date, une référence ou un téléphone. */
const MONTANT_AJOUTE =
  `\\+${SUR_LA_LIGNE}?(?:\\d{1,3}(?:${SUR_LA_LIGNE}\\d{3}){1,2}|\\d{1,6})[.,]\\d\\d` +
  `(?=${RETOUR}(?!\\n?(?!0|${DATE_ENTIERE}|${UNE_DATE}|${MONTANT}|${UNE_ADRESSE})${CHIFFRES("5,10")}(?!\\d))|(?:${SUR_LA_LIGNE}{1,2}|${SUR_LA_LIGNE}?-${SUR_LA_LIGNE}?|[\\t\\u2029])(?:${DATE_ENTIERE}|(?:19|20)\\d\\d-\\d+(?!\\d|${SUR_LA_LIGNE}{1,2}\\d)|0(?:[\\s.-]?\\d){8})|[\\n\\u2028]0(?:[\\s.-]?\\d){8})`;
/** Les autres écritures d'un téléphone, une règle pour chacune : ce que TELEPHONE lit à la place. */
const ECRITURES: [motif: RegExp, lu: (m: RegExpMatchArray) => string | null | false][] = [
  // Les deux signes réservés, dans un texte reçu, ne sont que des signes.
  [new RegExp(`[${RECONNU}${DEJA_LU}]`, "gu"), () => "\uFFFD"],
  // « 079&nbsp;555&nbsp;01&nbsp;23 ».
  [/&(?:nbsp|#160|#xa0);/giu, () => " "],
  // « 2'017.08 », « 2 017.08 », devant une date : la fin d'un montant n'ouvre pas un téléphone.
  [new RegExp(FIN_DE_MONTANT, "gu"), () => DEJA_LU],
  // « +48.70 », « + 12.50 » : un montant n'est pas l'indicatif d'un pays.
  [new RegExp(MONTANT_AJOUTE, "gu"), () => DEJA_LU],
  // « + 41 79 555 01 23 », sauf dans une somme (« 100 + 41 », « + 12 345 678.90 »).
  [new RegExp(`(?<![^\\W_]|[+)%]|[\\d)%]${SUR_LA_LIGNE})\\+${SUR_LA_LIGNE}(?=\\d)(?!${MILLIERS()})`, "gu"), () => "+"],
  // « 00 41 79 555 01 23 », trois groupes au moins après l'indicatif.
  [new RegExp(`(?<![^\\W_]|\\+|\\d[.,:/-])00(${SUR_LA_LIGNE}|[.-])(?=${CODE}(?:(?:\\1\\d{1,4}){3,6}(?!\\d)|${SUR_LA_LIGNE}?\\(0\\)))`, "gu"), () => "00"],
  // « (+41) 79 555 01 23 », « (0041) 79 555 01 23 », devant sept chiffres au moins qui ne sont ni une date, ni un montant.
  [new RegExp(`\\(((?:\\+|00)${CODE})\\)${SUR_LA_LIGNE}{0,2}(?=\\(|(?!${MILLIERS("\\d{1,2}")}|${UN_JOUR}(?!\\.?\\d)|${UNE_DATE})\\d(?:(?:${JOINT}|\\r\\n?|[\\n\\u2028])?\\d){6})`, "gu"), (m) => `${m[1]} `],
  // « +41 (0)79 555 01 23 ».
  [new RegExp(`(?<=(?:\\+|(?<!\\d)00)${CODE}${SUR_LA_LIGNE}{0,2})\\(0\\)${SUR_LA_LIGNE}{0,2}(?=\\(?\\d)`, "gu"), () => ""],
  // « +41 (79) 555 01 23 ».
  [new RegExp(`(?<=(?:\\+|(?<![\\d-]|\\d\\s)00)${CODE}${SUR_LA_LIGNE}{0,2})\\((0?[1-9]\\d{0,3})\\)${SUR_LA_LIGNE}{0,2}(?=\\d)(?!${UNE_DATE})`, "gu"), (m) => `${m[1]} `],
  // « (0)79 555 01 23 ».
  [/(?<![^\W_])\(0\)(?=[1-9])/gu, () => "0"],
  // « +41 », deux espaces, puis « 795550123 ».
  [new RegExp(`(?<=(?:\\+|(?<!\\d)00)${CODE})${SUR_LA_LIGNE}{2}(?=\\d{8})`, "gu"), () => " "],
  // « 079/555 01 23 », « 079 / 555.01.23 », « 06/12/34/56/78 », « 030/12345678 », « 079  555  01  23 ».
  [PAR_GROUPES, (m) => (LU_PAR_TELEPHONE.test(m[0]) ? null : !PAS_PAR_GROUPES.some((motif) => motif.test(m[0])) && !enColonnes(m) && RECONNU)],
  // Un numéro entier garde ses bords : TELEPHONE ne lit que ce qui reste.
  [new RegExp(ENTIER, "gu"), () => RECONNU],
  // « 079 555 01 », puis « 23 » : une fin de ligne en deux signes, ou « \r » seul ; pas une colonne d'un nombre par ligne.
  [new RegExp(SUR_DEUX_LIGNES, "gu"), ({ 0: x }) => (x.match(/\r/g)?.length ?? 0) <= (x.match(/[\d)](?:[^\S\n\r]|[.-])\d/g)?.length ?? 0) && RECONNU],
  // « 41 79 555 01 23 », « 333 123 4567 », « 415-555-0134 » ; « Tél. 621 123 456 ».
  [new RegExp(SANS_ZERO, "giu"), () => RECONNU],
  [new RegExp(ANNONCE_PUIS, "giu"), () => RECONNU],
  // « 079 », une cellule, « 555 01 », une fin de ligne, « 23 ».
  [new RegExp(CELLULE_A_LA_LIGNE, "gu"), () => RECONNU],
  // « 06.12.26 », « 06.12 », « 2026-06-24 », « 14:05 » ou « 1250.05 », une espace, puis un téléphone ; pas la fin d'un autre (« 0475 12.11.10 »).
  [
    new RegExp(
      `(?<![^\\W_]|\\+|\\d[.,:/-]|(?:${COMMENCE}|(?<!\\d)(?:04\\d\\d|0[1-9]\\d?${SUR_LA_LIGNE}\\d{4}(?=${SUR_LA_LIGNE}\\d{4}[.,])))${SUR_LA_LIGNE})(?:${DATE_ENTIERE}|${JOUR_EN_ZERO}|\\d{4}-\\d\\d-\\d\\d(?:T\\d\\d:\\d\\d(?::\\d\\d)?)?|\\d\\d?[:h]\\d\\d(?::\\d\\d)?|(?:0|[1-9]\\d*)[.,]\\d\\d)` +
        `(?=${SUR_LA_LIGNE}{1,2}(?:(?:${DATE_ENTIERE}|\\d\\d?[:h]\\d\\d|\\d+[.,]\\d\\d)${SUR_LA_LIGNE}{1,2})?(?:[${RECONNU}${DEJA_LU}]|\\+\\d|0(?:[\\s.-]?\\d){8}))`,
      "gu",
    ),
    () => DEJA_LU,
  ],
  // Une fin de ligne devant un téléphone entier ou une date, ou dans une liste de dates ou de prix, se lit « \r » : un numéro coupé ne la passe pas.
  [new RegExp(`[\\n\\u2028](?=${AUTRE_TELEPHONE}|${DATE_ET_ANNEE})|${DATE_SOUS_DATE}|${EN_COLONNE}`, "gu"), () => "\r"],
];
const lireTelephones = (brut: string): Lecture => ECRITURES.reduce<Lecture>((l, [motif, lu]) => relire(l, motif, lu), { brut, texte: brut });
/**
 * Un téléphone, quelle que soit son écriture, dans un texte lu par lireTelephones. Les décimales d'un montant ou les minutes d'une heure,
 * au bout d'une cellule, n'en ouvrent pas un. Construit une seule fois : le motif est long.
 */
const LES_TELEPHONES = new RegExp(`(?<![^\\W_]|\\+)(?!(?<=\\d[.,:])\\d\\d${COUPURE})(?:${RECONNU}|${TELEPHONE})`, "gu");
/** Les téléphones d'un texte, à leurs places. Un morceau qui commence par une date garde la date, et la suite est cherchée à nouveau (« le 05-11-2026 06 12 34 56 78 »). */
function telephonesDe(x: string): Plage[] {
  const l = lireTelephones(x);
  const telephones: Plage[] = [];
  LES_TELEPHONES.lastIndex = 0;
  for (let m = LES_TELEPHONES.exec(l.texte); m; m = LES_TELEPHONES.exec(l.texte)) {
    const d = m[0].match(DATE);
    // La date reste ; la recherche reprend juste après elle.
    if (d) LES_TELEPHONES.lastIndex = m.index + d[0].length;
    else telephones.push([place(l, m.index), place(l, m.index + m[0].length)]);
  }
  return telephones;
}
/** Où finit le téléphone qui commence en `i` ? -1 si rien n'en commence un ; « 0. » n'en ouvre pas un (une carte en ligne a de telles coordonnées), une date non plus. */
function finDuTelephone(texte: string, i: number): number {
  const l = lireTelephones(texte.slice(i, i + 48));
  LES_TELEPHONES.lastIndex = 0;
  const m = /^0\./.test(l.texte) || DATE.test(l.texte) ? null : LES_TELEPHONES.exec(l.texte);
  return m?.index === 0 ? i + place(l, m[0].length) : -1;
}
/**
 * Un téléphone réparti dans des cellules que les règles d'avant ne connaissent pas (« +41 79 », puis « 555 01 23 ») : tout ce qui en a les
 * chiffres, sauf une ligne de tableau. Celle-ci ouvre par un numéro court, « 0.50 » ou un mois, et ses cellules sont des nombres, des montants ou des dates.
 */
const ENTRE_CELLULES = "(?:[^\\S\\n\\r\\u2028]|[.-])?";
/**
 * Derrière un nombre, un téléphone coupé a, après son « 0 », le compte exact de ses chiffres (« Lot 12 06 12 34 », puis « 56 78 »). Le dernier groupe
 * d'une référence n'en ouvre pas un avec un montant (« 5678 9012 0345 », puis « 12500 », « 125 000 » ou « 7 »).
 */
const COMPTE =
  `(?!\\d{3,4}[\\t\\u2029](?:\\d{4,5}|\\d{3}${SUR_LA_LIGNE}\\d{3})(?!${ENTRE_CELLULES}\\d))` +
  `(?:${ENTRE_CELLULES}0(?:${ENTRE_CELLULES}\\d){9,12}|(?:${ENTRE_CELLULES}\\d){8,10})(?<![\\t\\u2029]\\d)(?![.,:'’/h-]?\\d|${SUR_LA_LIGNE}\\d{3}(?!\\d))`;
/**
 * Devant lui, pas de décimales, ni les milliers d'un montant (« 12 050 »). Derrière un nombre, ni deux chiffres ou une année entre parenthèses
 * (« Lot 2 (68) »), ni un « 0 » seul dans sa cellule, ni ce qui n'a pas ce compte.
 */
const DEVANT_CELLULES = `(?<![^\\W_]|\\+|\\d[.:/-]|\\d,(?=\\d\\d[\\t\\u2029])|\\d['’](?=\\d{3}[.,]\\d\\d[\\t\\u2029]${DATE_ENTIERE})|(?<![\\d.,:])\\d{1,3}${SUR_LA_LIGNE}(?=0\\d\\d(?!\\d|${SUR_LA_LIGNE}\\d{4}))|\\d${SUR_LA_LIGNE}(?=\\((?:19|20)?\\d\\d\\)|0(?:[\\t\\u2029]|(?!${COMPTE}))|${UNE_FIN("[\\t\\u2029]")}))`;
const EN_CELLULES = `${DEVANT_CELLULES}(?!${MONTANT_AJOUTE}|${DATE_ENTIERE}|${JOUR_EN_ZERO}${SUR_LA_LIGNE}0|0\\d{1,3}[\\t\\u2029]${PAR_LE_PAYS}[\\t\\u2029])(?:(?:\\+\\d{1,3}|0)${ENTRE_CELLULES}\\d(?:${ENTRE_CELLULES}\\d){7,11}|\\(\\d{2,4}\\)${ENTRE_CELLULES}\\d(?:${ENTRE_CELLULES}\\d){6,9})(?![^\\W_])`;
const LIGNE_DE_TABLEAU = new RegExp(
  `^(?:\\+?\\d{1,3}|00\\d{2,3}|0\\.\\d{1,2}|0[1-9]\\.(?:19|20)\\d\\d)(?:[\\t\\u2029](?:\\d{1,7}|\\d{1,3}(?:${SUR_LA_LIGNE}\\d{3})*(?:[.,]\\d{1,2})?|\\d+[.,]\\d{1,2}|\\d{1,2}-\\d{1,2}|(?:\\d{1,2}[-./]\\d{1,2}[-./](?:\\d{4}|\\d{2})|\\d{4}-\\d\\d(?:-\\d\\d)?)(?:${SUR_LA_LIGNE}.*)?))+$`,
  "u",
);
/** Les téléphones d'un morceau, chacun avec les premières cellules qui portent assez de chiffres. */
function enCellules(x: string): [debut: number, fin: number][] {
  const motif = new RegExp(EN_CELLULES, "gu");
  const trouves: [number, number][] = [];
  for (let m = motif.exec(x); m; m = motif.exec(x)) {
    const cellules = m[0].split(/([\t\u2029])/u);
    let k = 3;
    while (k < cellules.length && cellules.slice(0, k).join("").replace(/\D/g, "").replace(/^00/, "").length < 9) k += 2;
    const tel = cellules.slice(0, k).join("");
    const lisible = cellules.length === 1 || LIGNE_DE_TABLEAU.test(tel);
    if (!lisible) trouves.push([m.index, m.index + tel.length]);
    // Une ligne de tableau reste ; la recherche reprend à sa cellule suivante.
    motif.lastIndex = m.index + (lisible ? cellules[0] : tel).length;
  }
  return trouves;
}
/** Un UUID tel que l'écrit la norme (RFC 9562). */
const DE_LA_NORME = /^(?=.*[a-f]).{8}-.{4}-[1-8].{3}-[89ab]/i;
/** Le seul où se lit un téléphone : son premier groupe est en chiffres, ou douze chiffres s'y suivent, d'un « 0 ». */
const A_CHIFFRES = /^\d{8}-|-0\d{3}-\d{4}-\d{4}-|-0\d{11}$/;
/** Devant un UUID, ce qui n'ouvre pas un téléphone : un « 0 » seul, ou la fin d'une heure, d'un montant ou d'une date (« 05:54:03 », « 135.07 »). */
const PAS_UN_PREFIXE = /0(?:(?<=(?:\d[:.,]|\d\d[./-]\d\d[./-])0)\d)?[\s.-]+/y;
/** Ce texte, un signe qu'Unicode ne donne à aucun texte à la place de ces plages. Le reste garde sa place. */
const VOILE = "\uFDD2";
function voiler(texte: string, plages: Plage[]): string {
  let t = "";
  let i = 0;
  for (const [a, b] of plages) {
    t += texte.slice(i, a) + VOILE.repeat(b - a);
    i = b;
  }
  return t + texte.slice(i);
}
/** Un téléphone est-il écrit dans cet UUID, ou à cheval dessus ? Lu comme partout ailleurs avec ce qui le précède, puis seul : ce qui le précède peut le cacher. */
function porteTelephone(texte: string, debut: number, fin: number): boolean {
  const de = Math.max(debut - 48, 0);
  const vu = texte.slice(de, fin);
  // Le texte se lit tel quel, puis avec des tirets simples.
  const porte = (x: string) => {
    const dedans = ([a, b]: Plage) => {
      PAS_UN_PREFIXE.lastIndex = a;
      return b > debut - de && !(PAS_UN_PREFIXE.test(x) && PAS_UN_PREFIXE.lastIndex === debut - de);
    };
    const telephones = telephonesDe(x);
    if (telephones.some(dedans)) return true;
    // Comme dans la vraie lecture : ce que les téléphones et les numéros d'assuré ont pris ne cache pas l'indicatif qui les suit.
    const pris = avecAssures(telephones, [...numerosAssures(x)]).map(([a, b]): Plage => [a, b]);
    return enCellules(voiler(x, pris)).some(dedans);
  };
  return [...new Set([vu, vu.replace(/[\u2010\u2011]/g, "-")])].some(porte) || (debut > de && porteTelephone(texte.slice(debut, fin), 0, fin - debut));
}
/**
 * Le texte où se cherchent les numéros : huit chiffres au début d'un identifiant tiré au hasard ne sont pas un numéro, et
 * n'en prolongent pas un.
 */
const sansUuid = (texte: string, uuids: Plage[]): string =>
  voiler(
    texte,
    uuids.filter(([a, b]) => {
      const u = texte.slice(a, b).replace(/[\u2010\u2011]/g, "-");
      return DE_LA_NORME.test(u) && !(A_CHIFFRES.test(u) && porteTelephone(texte, a, b));
    }),
  );
/**
 * Les téléphones d'un morceau et ses numéros d'assuré, dans l'ordre, ceux qui se chevauchent réunis. Un numéro dont la clé est
 * fausse ou absente laisse la place au téléphone qui le déborde : deux téléphones qui se suivent ont parfois cette forme. Un numéro
 * seulement possible, qu'aucun téléphone ne touche, attend les références et les adresses, sauf `tous` : elles prennent plus que lui.
 */
function avecAssures(telephones: Plage[], assures: NumeroAssure[], tous = false): [debut: number, fin: number, genre: "TELEPHONE" | "NUMERO"][] {
  const pris = parmi(telephones);
  const deborde = (i: number) => pris(i - 1) && pris(i);
  const l: { debut: number; fin: number; genre: "TELEPHONE" | "NUMERO"; attend: boolean }[] = [];
  for (const x of [
    ...telephones.map(([debut, fin]) => ({ debut, fin, genre: "TELEPHONE" as const, attend: false })),
    ...assures.filter((n) => n.niveau === "sur" || !(deborde(n.debut) || deborde(n.fin))).map((n) => ({ debut: n.debut, fin: n.fin, genre: "NUMERO" as const, attend: !tous && n.niveau === "possible" })),
  ].sort((a, b) => a.debut - b.debut)) {
    const d = l.at(-1);
    // Deux téléphones ne se chevauchent jamais : l'un des deux est un numéro d'assuré.
    if (d && x.debut < d.fin) l[l.length - 1] = { debut: d.debut, fin: Math.max(d.fin, x.fin), genre: "NUMERO", attend: d.attend && x.attend };
    else l.push(x);
  }
  return l.filter((x) => !x.attend).map((x) => [x.debut, x.fin, x.genre]);
}

/** Ce qui annonce un numéro (« dossier », « réf. »). */
const MOTS_D_ANNONCE = "num[ée]ro|dossier|contrat|client|facture|commande|ticket|compte|police";
const ANNONCE = `(?:\\b(?:n[°º]|no\\.?|r[ée]f(?:[ée]rence)?\\.?|${MOTS_D_ANNONCE})|#)`;
/** L'unité d'une quantité (« 150 pièces »). */
const UNITE = "(?:€|eur(?:os?)?|chf|francs?|franken|\\$|usd|%|pi[èe]ces?|unit[ée]s?|st[üu]ck|kg|km|(?-i:[gmh])|min|jours?|mois)";
const FORME_JURIDIQUE = "(?:SA|SARL|SAS|SASU|EURL|SNC|S[àa]rl|GmbH|AG|Ltd|Inc|LLC|SpA|Srl|BV|NV)(?![\\p{L}\\p{N}])";
const UNE_ENTREPRISE = new RegExp(`\\s${FORME_JURIDIQUE}`, "u");
// La rue et son numéro (« rue du Marché 3 », « Bahnhofstrasse 12 », « Via Nassa 7 ») : l'ordre courant en Suisse, en Allemagne, en
// Autriche et en Italie. Un motif trouve une rue possible, lireRue juge les mots de son nom et ce qui suit le numéro : « place de la
// version 2 », « Place de la Fête 12 décembre » et « via Stripe 12 paiements » n'en sont pas. Chaque répétition est bornée : le temps
// de lecture croît comme la longueur du texte.

/**
 * Le motif, chaque lettre dans ses deux casses (« [rR][uU][eE] »). Un groupe « (?i:…) » dirait la même chose, mais Node 26 en rate des
 * majuscules selon le texte où il compile le motif ; le drapeau « i » vaudrait pour tout le motif, qui lit aussi des majuscules.
 */
const deuxCasses = (motif: string): string => {
  const deux = (l: string) => (l.toUpperCase().length === l.length ? l.toLowerCase() + l.toUpperCase() : l);
  const ecrit = motif.replace(/\(\?-i:[^)]*\)|\\[pP]\{[^}]*\}|\\u[\da-fA-F]{4}|\\.|\[(?:\\.|[^\]\\])*\]|\p{L}/gu, (x) =>
    x.startsWith("(?-i:") ? `(?:${x.slice(5)}` : /^\[[\p{L}-]+\]$/u.test(x) ? `[${x.slice(1, -1).toLowerCase()}${x.slice(1, -1).toUpperCase()}]` : /^\p{L}$/u.test(x) ? `[${deux(x)}]` : x,
  );
  return `(?:${ecrit})`;
};
/** Le mois d'une date (« 12 décembre »), qui nomme aussi une rue (« Rue du 31-Décembre »). */
const MOIS =
  "janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre|januar|februar|m[äa]rz|april|juni|juli|august|oktober|dezember|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|dicembre";
/** Derrière une rue, aussi les mois allemands et anglais qui manquent à cette liste, et les abréviations des quatre langues. */
const MOIS_DE_DATE = `${MOIS}|september|november|j[äa]nner|feber|january|february|july|october|december|janv|jän|f[ée]vr?|feb|mär|mrz|avr|apr|juil|aug|sept?|o[ck]t|nov|d[ée]c|dez|dic`;
/** Ceux qui s'écrivent comme un nom ou un titre : pas devant un mot à majuscule (« Jan Müller »), ni, en italien, avec la leur (« Mag. Huber »), sauf devant l'année. */
const MOIS_OU_NOM = `(?:(?:jan|mar|may|march|june?|jul|(?-i:gen|mag|giu|lug|ago|sett?|ott))(?!\\.?${SUR_LA_LIGNE}{1,2}\\p{Lu}\\p{Ll})|(?:gen|mag|giu|lug|ago|sett?|ott)\\.?(?=${SUR_LA_LIGNE}{1,2}\\d))`;
/** Un mot du nom d'une rue : « Marché », « l'Hôtel-de-Ville », « Dr. », « 31-Décembre », « 1er Août ». */
const MOT_DE_RUE = `(?:\\d{1,2}(?:er)?[ -]${deuxCasses(MOIS)}(?![${LETTRE}])|\\p{L}[\\p{L}\\p{M}'’-]{0,30}\\.?)`;
/** Les voies qui n'ouvrent pas aussi le nom d'une ville (« Riva San Vitale », « Cours-la-Ville »), puis toutes. */
const VOIES_SURES = `${MOTS_DE_VOIE}|bd\\.|rte\\.?|pl\\.|ruelle|sentier|esplanade|promenade|passage|venelle|faubourg|square|mont[ée]e|rond-point|via|viale|piazza|piazzale|piazzetta|vicolo|contrada`;
const VOIES = `${VOIES_SURES}|cours|corso|largo|strada|salita|riva`;
const GENRE = "Stra(?:ss|ß)e|Str\\.|Gasse|Weg|Platz|Allee|Graben|Ring|Quai|Promenade";
const LIEU = "(?:Am|Im|Zum|Zur|Beim|An de[rn]|Auf de[rm]|In de[rn]|Unter den|Hinter de[rmn]|Vor dem|Bei der|Ob der)";
/** Un mot d'une entreprise, puis les autres et sa forme juridique, dans sa cellule. Un tiret les relie parfois entre deux espaces ; un trait d'union entre deux mots à majuscule est dans le mot. */
const MOT_D_ENTREPRISE = `(?:${MOT_PROPRE}|\\p{Lu}{2,40})`;
const finDEntreprise = (blanc: string) => `(?:(?:-{0,3}(?:${blanc}|&)(?:${blanc}|[&-]){0,7}|-(?=\\p{Lu}{2})|(?<=\\p{Lu}{2})-(?!\\p{Lu}{2}))${MOT_D_ENTREPRISE}){0,9}${blanc}{1,8}${FORME_JURIDIQUE}`;
const FIN_D_ENTREPRISE = finDEntreprise(SUR_LA_LIGNE);
/** Une ville s'arrête devant un mot qui annonce une référence (« 1204 Genève - Facture 48291 »). */
const UNE_ANNONCE = `(?:${deuxCasses(`no|r[ée]f(?:[ée]rence)?|${MOTS_D_ANNONCE}`)}(?![${LETTRE}])|[nN][°º])`;
const MOT_DE_VILLE = `(?:\\p{Lu}['’])?\\p{Lu}(?:\\p{Ll}|['’](?!${UNE_ANNONCE}))+`;
/**
 * Et devant un nom ou une entreprise que détache un tiret (« Genève - Paul Durand »). Un mot seul est encore d'elle (« Carouge - Genève »),
 * et un nom suivi d'un autre tiret aussi : la règle des noms laisserait le dernier (« Genève - Paul Durand - Keller »).
 */
const PUIS_UN_TIRET = `${MOT_PROPRE}(?: {1,8}${MOT_PROPRE}){0,4} {1,8}- {0,8}\\p{Lu}`;
const unNomEntier = (blanc: string) => `(?<=[ \\t]-{1,7}[ \\t]{0,7}|-[ \\t]{1,7})(?!${PUIS_UN_TIRET})${MOT_PROPRE}${blanc}{1,8}(?:${MOT_PROPRE}|${FORME_JURIDIQUE})`;
const UN_NOM_ENTIER = unNomEntier(BLANC);
/** Ce qui suit un code postal ou une ville sans en être : un titre, une annonce, ou la rue d'après (« 1204 Genève Rue du Lac 5 »). */
const pasUneVille = (voies: string) => `(?!${UNE_ANNONCE}|${TITRE}${FIN_DE_TITRE}|(?:${deuxCasses(voies)}|\\p{L}[\\p{L}-]{1,40}(?:stra(?:ss|ß)e|str\\.|gasse|platz|weg|allee))(?![${LETTRE}]))`;
/** Derrière le premier mot d'une ville, aussi « Ruelle », « Grand-Rue », « Zürcher Strasse » et « Am Bach 4 ». */
const LA_RUE_D_APRES = `${pasUneVille(`${VOIES}|grande?[ -]rue|grand['’]rue`)}(?!(?:St\\.${SUR_LA_LIGNE}{0,2})?\\p{Lu}[\\p{L}\\p{M}-]{2,30}${SUR_LA_LIGNE}{1,3}(?:${GENRE})(?!\\p{L})|${LIEU}${SUR_LA_LIGNE}{1,3}\\p{Lu}[\\p{L}\\p{M}-]{1,30}${SUR_LA_LIGNE}{1,3}\\d)`;
/** La fin d'un champ, d'une ligne ou d'une phrase. */
const FIN_DE_CHAMP = `(?:\\s{0,8}$|\\s{0,8}[,;)\\]}|"“”«»<>\\u00b7•\\\\]|${SUR_LA_LIGNE}{0,8}[\\n\\r\\t\\u2028\\u2029]|[.:!?](?!\\d))`;
/**
 * Le nom d'une ville (« Villars-sur-Glâne », « Villeneuve-d'Ascq »), dans sa cellule, sans le titre, la rue ni le mot qui la suit
 * (« Lausanne Dr. Weber », « Genève-dossier 48291 ») : il finit par un mot à majuscule, qu'un quartier peut précéder (« Genève-cornavin Durand »),
 * ou par ce quartier (« Genève-cornavin Paul Durand »).
 */
const VILLE = `${pasUneVille(VOIES_SURES)}${MOT_DE_VILLE}(?:(?:[ -]{1,8}${LA_RUE_D_APRES}(?!${UN_NOM_ENTIER})|(?:-\\p{Ll}{1,12}){1,4}-(?!${UNE_ANNONCE}|${TITRE}${FIN_DE_TITRE})|-\\p{Ll}['’]|(?:-(?!${UNE_ANNONCE}|(?:à|a|de|avec|pour|chez) )\\p{Ll}{1,30}){1,4} {1,8}${LA_RUE_D_APRES}(?!${MOT_PROPRE}${BLANC}{1,8}${MOT_PROPRE}))${MOT_DE_VILLE})*(?:(?:-(?!${UNE_ANNONCE}|(?:à|a|de|avec|pour|chez) )\\p{Ll}{1,30}){1,4}(?![${LETTRE}-]))?`;
/** Un code postal et sa ville. `an` : ce qui se lit aussi comme une année (« 2000 Neuchâtel », « 1950 Sion »). */
const CODE_ET_VILLE = (an = "(?!(?:19|20)\\d\\d\\b)") => `(?:(?:CH|F|D|B|L)-)?${an}\\d{4,5}[ \\t]+${VILLE}`;
/** Un numéro et sa lettre (« 18 », « 18b », « 18 bis », « 18 B » au bout du champ). « 14h » est une heure, « 12m » une longueur, « 12 bis 14. Mai » deux jours. */
const UN_NUMERO = `[1-9]\\d{0,3}(?!\\d)(?:${SUR_LA_LIGNE}?${deuxCasses("ter|quater")}|${deuxCasses("bis")}|${SUR_LA_LIGNE}${deuxCasses("bis")}(?!${SUR_LA_LIGNE}\\d{1,2}(?:\\.${SUR_LA_LIGNE}|[./]\\d{1,2}(?!\\d)))|${deuxCasses("[a-gi-ln-z]")}|${SUR_LA_LIGNE}${deuxCasses("[a-gi-ln-z]")}(?!\\.[mM]\\.)(?=${FIN_DE_CHAMP}))?(?![${LETTRE}])`;
const PAS_UNE_ANNEE = "(?!(?:19|20)\\d\\d(?!\\d))";
/** Derrière une rue sans numéro, ce qui fait du nombre une durée ou une heure, des gens, un logement, une mesure ou un prix, dans les quatre langues. */
const QUANTITE = [
  "heures?|uhr|stunden?|std|minut(?:es?|en?|i)|mins|hours|nuits?|nuit[ée]es?|nächten?|notti|nights|tagen?|giorni|days|semaines?|wochen|settimane|weeks|monaten?|months|ans|années|jahren?|years|fois|mal|volte|times|[ap]\\.m\\.|pm|o['’]clock",
  "personnes?|personen|pers|persone|people|invités|gästen?|guests|ospiti|participants|teilnehmer",
  "chambres|camere|locali|(?:bed)?rooms|appartements|logements|wohnungen|étages|etagen|piani|places|plätzen?|posti|seats|lits|betten|letti|beds",
  "m[²³23]|qm|mq|cm|m[èe]tres?|metern?|metri|kilom[èe]tres?|kilometern?|litres?",
  `sfr|£|rappen|centimes|franchi|(?:/|par|pro|al|per)${SUR_LA_LIGNE}?(?:mois|monat|mese|month)`,
  // Ce qui suit aussi une adresse entière, quand un nombre ou un nom vient après : « Zimmer 12 », « ore 14 », « Anni Keller », « Fr. Keller », « am Montag ».
  `(?:zimmer|zi\\.|(?-i:ore|anni|mesi))(?!${SUR_LA_LIGNE}{1,2}\\d)|fr(?!\\.?${SUR_LA_LIGNE}{1,2}[\\p{Lu}\\d])|(?-i:AM)(?!${SUR_LA_LIGNE}{1,2}\\p{Lu})|am(?=\\s{0,8}$|[,;.)!?])`,
].join("|");
/** Une monnaie devant son montant (« Rue du Lac 9 CHF 1450 ») : le nombre d'avant est celui de la rue. */
const MONNAIE_DEVANT = `${deuxCasses("chf|sfr|eur|usd|€|£|\\$")}${SUR_LA_LIGNE}{0,2}\\d`;
/** Celles qui suivent un nombre de quatre chiffres (« 1450 Franken », « 1200 Personen ») : il n'est pas un code postal. « 3991 Betten » en est un. */
const QUANTITE_LONGUE = `${UNITE}|personen|gäste|teilnehmer|plätze|meter`;
/** Une lettre et un nombre collés au numéro (« /App3 ») ne sont pas le pays d'un code postal (« -CH-8001 Zürich », « /Suisse-CH-3000 Bern »). */
const PAS_UN_PAYS = "(?!(?:\\p{L}{1,10}-)?(?:CH|F|D|B|L)-\\d{4})";
/** Un jour du mois, ou un nombre trop long pour un numéro de rue devant un mois : « Bahnhofstrasse 45 September » est une adresse, puis un mois. */
const UN_JOUR_DU_MOIS = "(?<=(?<!\\d)(?:[12]?\\d|3[01]|\\d{4}))";
/** « 1er étage », « 2e étage », « 3ème étage ». */
const UN_ETAGE = `\\d{1,2}(?:er?|è|[èe]me)${SUR_LA_LIGNE}{1,2}[ée]tage`;
/** Ce qui annonce un numéro de rue : « n° », « no », « n. », « Nr. », « numéro ». */
const ANNONCE_DE_NUMERO = `${deuxCasses("n[°ºo.]|nr\\.?|num[ée]ro")}\\.?`;
/** Un nombre que rien n'annonce comme un numéro (« n° 12 », « Nr. 12-14 »). */
const SANS_ANNONCE = `(?<!(?<![${LETTRE}])${ANNONCE_DE_NUMERO}${SUR_LA_LIGNE}{0,2}\\d{1,4}(?:[/\\u2013-]\\d{1,4})?)`;
/**
 * Derrière un tiret entre deux blancs, une quantité, un prix, un étage ou une date à part (« Rue du Lac 12 - 4.5 pièces », « 12 - 1450.- ») :
 * ce qui précède reste un numéro. Pas une heure, « 12 - 14 Uhr » est un horaire ; « 5 - 12 mai » est jugé avec les dates.
 */
const SUITE_A_PART =
  `${SUR_LA_LIGNE}{0,2}[/\\u2013-]${SUR_LA_LIGNE}{0,2}${UN_ETAGE}|${SUR_LA_LIGNE}{1,2}[/\\u2013-]${SUR_LA_LIGNE}{1,2}(?:\\d{1,4}(?:['’.,]\\d{1,3})?(?:[.,][\\u2013\\u2014-]|${SUR_LA_LIGNE}{0,2}(?!${deuxCasses("h|heures?|uhr")}(?![${LETTRE}]))${deuxCasses(`${UNITE}|${QUANTITE}`)}(?![${LETTRE}]))` +
  `|\\d{1,2}(?:\\.?${SUR_LA_LIGNE}{1,2}|\\.)${deuxCasses(`${MOIS_DE_DATE}|${MOIS_OU_NOM}`)}(?![${LETTRE}]))`;
/** Ce qui fait du numéro le début d'une date, d'une heure, d'un montant, d'une quantité ou d'un plus long nombre. */
const PAS_UN_NUMERO =
  `(?!['’:.]\\d|,\\d{1,2}(?!\\d)|(?!${SUITE_A_PART})${SUR_LA_LIGNE}?[/\\u2013-]${SUR_LA_LIGNE}?(?!${CODE_ET_VILLE("")})\\d|${SUR_LA_LIGNE}{1,2}(?:\\d{3}(?!\\d)|\\d{4}${SUR_LA_LIGNE}\\d)` +
  // Un prix rond (« 1450.- »), une demi-pièce (« 3 ½ », « 3 1/2 »).
  `|${SANS_ANNONCE}[.,][\\u2013\\u2014-](?!\\p{L}|${CODE_ET_VILLE("")})|${SUR_LA_LIGNE}?[¼½¾]|${SUR_LA_LIGNE}{1,2}[1-3]/[2-4](?!\\d)` +
  // Une référence plus longue qu'une porte (« 12-AB48291-7 »).
  `|[/-]${PAS_UN_PAYS}\\p{L}[\\p{L}-]{0,10}\\d` +
  // « 2e étage ».
  `|(?<=\\d(?:e|er|è|[èe]me))${SUR_LA_LIGNE}{1,2}[ée]tage` +
  // Une quantité ; « 5a Zimmer » a la lettre d'une maison. « n° 12 » annonce un numéro, ici comme devant un mois.
  `|(?<=\\d)${SANS_ANNONCE}(?:${SUR_LA_LIGNE}{0,2}(?!${MONNAIE_DEVANT})${deuxCasses(`${UNITE}|${QUANTITE}`)}|-${deuxCasses("pi[èe]ces?|zimmer")})(?![${LETTRE}])` +
  // « 12 mai », « 12. Mai », « 12-mai », et les deux jours de « 12 au 14 mai », « 12.-14. Mai », « 5./6. Mai ».
  `|${UN_JOUR_DU_MOIS}${SANS_ANNONCE}${SUR_LA_LIGNE}(?:au|al|bis|to)${SUR_LA_LIGNE}\\d{1,2}[./]\\d{1,2}(?!\\d)` +
  `|${UN_JOUR_DU_MOIS}${SANS_ANNONCE}(?:(?:,${SUR_LA_LIGNE}?\\d{1,2}(?!\\d)){1,4}(?=${SUR_LA_LIGNE}${deuxCasses("et|und|e|and")}${SUR_LA_LIGNE}))?(?:\\.?(?:${SUR_LA_LIGNE}?[/\\u2013-]${SUR_LA_LIGNE}?|${SUR_LA_LIGNE}${deuxCasses("au|et|bis|und|al|e|to|and")}${SUR_LA_LIGNE})\\d{1,2})?(?:\\.?${SUR_LA_LIGNE}{1,2}|[./-])${deuxCasses(`${MOIS_DE_DATE}|${MOIS_OU_NOM}`)}(?![${LETTRE}]))`;
/** « 3 », « n° 3 », « 12-14 », « 12a/14b », « 12/3/4 » en Autriche (la maison, l'escalier et la porte), et « 12/App3 ». */
const NUMERO_DE_RUE = `(?:${ANNONCE_DE_NUMERO}${SUR_LA_LIGNE}{0,2})?(?<numero>${PAS_UNE_ANNEE}${UN_NUMERO}(?:${SUR_LA_LIGNE}?[/\\u2013-]${SUR_LA_LIGNE}?(?!${CODE_ET_VILLE("")})${PAS_UNE_ANNEE}${UN_NUMERO}(?:/(?!${CODE_ET_VILLE("")})${PAS_UNE_ANNEE}${UN_NUMERO})?)?)(?:[/-]${PAS_UN_PAYS}(?!${deuxCasses(`${MOIS_DE_DATE}|${MOIS_OU_NOM}`)}-)\\p{L}[\\p{L}-]{0,10}\\d{1,12}(?![\\d${LETTRE}]))?${PAS_UN_NUMERO}`;
const VOIE_SEULE = new RegExp(`^(?:${VOIES})$`, "iu");
const DEBUT_DE_RUE =
  `(?:(?:(?<voie>${deuxCasses(VOIES)})` +
  `(?:${SUR_LA_LIGNE}{1,8}|(?<=\\.))(?<nom>${MOT_DE_RUE}(?:${SUR_LA_LIGNE}{1,8}${MOT_DE_RUE}){0,6}?)` +
  // « Grand-Rue », « Bahnhofstrasse », « Zürcher Strasse », « Am Bach ».
  `|(?<grande>${deuxCasses("grand(?:e?[ -]|['’])rue")})(?!\\p{L})` +
  `|(?!${FORME_JURIDIQUE})(?<compose>\\p{L}[\\p{L}\\p{M}-]{1,40}?${deuxCasses("stra(?:ss|ß)e|str\\.?|gasse|g[äa]ssli|weg|platz|allee|graben|damm|halde|quai|promenade|steig")})(?!\\p{L})` +
  `|(?!${FORME_JURIDIQUE})(?<adjectif>(?:St\\.${SUR_LA_LIGNE}{0,2})?\\p{Lu}[\\p{L}\\p{M}-]{2,30})${SUR_LA_LIGNE}{1,3}(?<genre>${GENRE})(?!\\p{L})` +
  `|(?<lieu>${LIEU}${SUR_LA_LIGNE}{1,3}\\p{Lu}[\\p{L}\\p{M}-]{1,30}))` +
  `(?:(?!${SUR_LA_LIGNE}{1,8}\\d{4}${SUR_LA_LIGNE}{1,8}${deuxCasses(QUANTITE_LONGUE)}(?![${LETTRE}]))(?=(?:${SUR_LA_LIGNE}{1,8}|${SUR_LA_LIGNE}{0,8}(?:,\\s{0,8}|[\\n\\r]{1,2}))${CODE_ET_VILLE()})|(?:${SUR_LA_LIGNE}{0,2}(?<virgule>,)${SUR_LA_LIGNE}{0,8}|${SUR_LA_LIGNE}{1,8}|(?<=\\.))${NUMERO_DE_RUE})` +
  // Une case postale.
  `|(?<case>${deuxCasses(`case${SUR_LA_LIGNE}postale|bo[îi]te${SUR_LA_LIGNE}postale|casella${SUR_LA_LIGNE}postale|postfach|[cb]\\.?p\\.?|p\\.?${SUR_LA_LIGNE}?o\\.?${SUR_LA_LIGNE}?box`)}${SUR_LA_LIGNE}{1,8}(?:n[°o]\\.?${SUR_LA_LIGNE}{0,2})?[1-9]\\d{0,5}(?![${LETTRE}]|${SUR_LA_LIGNE}{1,2}(?:\\d{3}(?!\\d)|\\d{4}${SUR_LA_LIGNE}\\d))))`;
const RUE_ICI = new RegExp(DEBUT_DE_RUE, "uy");
/** Le numéro devant la rue, ou derrière elle. Bâtie une fois : elle est trop longue pour l'être à chaque texte. */
const LES_ADRESSES = new RegExp(`(?<![${LETTRE}])(?:${deuxCasses(VOIE)}(?:[^\\n\\r\\u2028\\u2029,.;"_]|_(?=[${LETTRE}])|"(?!\\s{0,8}(?:[,:}\\]]|$))){2,60}|${DEBUT_DE_RUE})`, "gu");
/**
 * Dans un tableau, un loyer ou une année, puis l'état ou le genre du logement, une unité ou un mois (« 1450⇥Loué », « 2019⇥Verkauft »). Rien d'autre
 * ne les distingue d'une ville (« 1204⇥Genève ») : un mot hors de cette liste est lu comme elle, une ville lisible coûte plus qu'un
 * loyer masqué. Quatre chiffres seulement : « 72540 Loué » est une ville.
 */
const PAS_UN_CODE = `\\d{4}[ \\t]{1,8}${deuxCasses(
  "lou[ée]e?s?|libres?|vendue?s?|vacante?s?|occupée?s?|disponibles?|réservée?s?|payée?s?|oui|non|appartement|studio|bureau|garage|vermietet|verkauft|frei|leer|besetzt|bezahlt|offen|reserviert|ja|nein|wohnung|büro" +
    `|affittat[oa]|vendut[oa]|liber[oa]|occupat[oa]|pagat[oa]|rented|sold|free|occupied|available|paid|yes|${QUANTITE_LONGUE}|${MOIS_DE_DATE}`,
)}(?![${LETTRE}])`;
const COMMENCE_PAR_UN_ETAT = new RegExp(`^${PAS_UN_CODE}`, "u");
/** Un nombre et un nom d'au moins deux mots (« 48291⇥Paul Durand ») : derrière une rue et sa ville, un loyer ou un numéro, pas un code postal. */
const NOMBRE_ET_NOM = new RegExp(`^\\d{4,5}(?:[ \\t]+${MOT_PROPRE}){2,}$`, "u");
/** Un code postal et sa ville, par le premier (« CH-1204 Genève »). */
const COMMENCE_PAR_UN_CODE = /^(?:(?:CH|F|D|B|L)-)?\d{4,5}\s/;
/** Un code postal, ou un loyer, et un seul mot : une ville, ou le début d'un nom. */
const UN_CODE_ET_UN_MOT = /^\d{4,5}\s+\S+$/;
/**
 * La suite d'un nom que la ville ne lit pas : un blanc autre que l'espace et la tabulation sépare ses mots (« 1450⇥Paul », puis « Durand »
 * derrière une espace insécable ou à la ligne). `blanc` : ceux que la règle des noms passe. `seul` : un seul mot, que la règle des noms ne
 * lirait pas sans ce qui le précède.
 */
const suiteDuNom = (blanc: string) =>
  new RegExp(`${blanc}+(?!${UNE_ANNONCE})${PAS_UN_TITRE}${MOT_PROPRE}(?:(?<seul>(?!${blanc}+${MOT_PROPRE}))|(?:${SUR_LA_LIGNE}+${PAS_UN_TITRE}${MOT_PROPRE})*)`, "uy");
const [SUITE_SUR_SA_LIGNE, SUITE_PARTOUT] = [BLANC_DES_CONSIGNES, BLANC].map(suiteDuNom);
/** Une fin de ligne ou une tabulation écrite par son code (« 1450 Paul\\nDurand »). */
const PUIS_UN_CODE = new RegExp(`${BLANC}{0,8}\\\\{1,4}[nrtf]`, "uy");
/** Sa forme juridique dans la cellule d'après, ou à la ligne (« 2350⇥Durand⇥SA »). Avec son pays, c'est un code postal (« CH-3000 Bern⇥Keller AG »). */
const PUIS_UNE_FORME = new RegExp(`${BLANC}{1,8}${FORME_JURIDIQUE}`, "uy");
/** Le mot qu'une adresse a pris derrière un loyer ou un numéro, et l'entreprise qui finit à la ligne (« 48291⇥Keller », puis « Immobilier SA »). */
const MOT_PRIS = new RegExp(`(?<=\\d[ \\t]{1,8})${MOT_PROPRE}$`, "u");
const ENTREPRISE_A_LA_LIGNE = new RegExp(`(?=[^\\S\\n\\r]*[\\n\\r])${BLANC}{1,8}(?:${MOT_D_ENTREPRISE}${SUR_LA_LIGNE}{1,8}){0,4}${FORME_JURIDIQUE}`, "uy");
/** Entre un nom et la rue qui le suit : rien, ou sa forme juridique (« 10422 Atelier Durand SARL Rue du Lac 14 »). */
const RIEN_OU_UNE_FORME = new RegExp(`^(?:[^\\S\\n\\r\\u2028\\u2029]{1,8}${FORME_JURIDIQUE})?[^\\S\\n\\u2028]*$`, "u");
/**
 * Quatre ou cinq chiffres et une entreprise dont la ville prendrait un morceau (« 1450 Durand SA », « 1450 Weber & Fils Sàrl ») : la règle des
 * organisations la garde. Une entreprise que la ville laisse dehors ne change rien (« 1204 Genève ACME SA »).
 */
const CODE_ET_ENTREPRISE = `\\d{4,5}[ \\t]+(?:${VILLE}|${MOT_PROPRE})(?:(?:${SUR_LA_LIGNE}{0,8}&${SUR_LA_LIGNE}{0,8}|-(?=\\p{Lu}{2}))${MOT_D_ENTREPRISE}${FIN_D_ENTREPRISE}|${SUR_LA_LIGNE}{1,8}${FORME_JURIDIQUE})`;
const ENTREPRISE_ICI = new RegExp(CODE_ET_ENTREPRISE, "uy");
/** Le code postal et la ville que la règle du code postal ne prendrait pas derrière une rue : derrière un blanc, un tiret ou une barre, sans pays, ou en forme d'année. */
const VILLE_ICI = new RegExp(`(?:[^\\S\\n\\r\\u2028]{1,8}(?:${PAS_UN_CODE}[ \\t]{1,8})?|${SUR_LA_LIGNE}{0,8}[/\\u2013-]${SUR_LA_LIGNE}{0,8}|\\s{0,8},?\\s{0,8}(?=(?:19|20)\\d\\d[ \\t]+${VILLE}${FIN_DE_CHAMP}))(?!(?:CH|F|D|B|L)-(?!(?:19|20)\\d\\d\\b)|${PAS_UN_CODE}|(?:(?:CH|F|D|B|L)-)?${CODE_ET_ENTREPRISE})(?<ville>${CODE_ET_VILLE("")})`, "uy");
/** Derrière le numéro d'une rue dite sans majuscule : la fin du champ, « à » ou un code postal. */
const FIN_NETTE = new RegExp(`${FIN_DE_CHAMP}|${SUR_LA_LIGNE}{1,8}(?:[(-]|${deuxCasses("à|a|in|au|en|bei|près|et|ou|und|e")}(?![${LETTRE}])|${CODE_ET_VILLE("")})`, "uy");
const FIN_ICI = new RegExp(FIN_DE_CHAMP, "uy");
const SUITE_ICI = new RegExp(SUITE_A_PART, "uy");
const VILLE_PLUS_LOIN = new RegExp(`(?:${SUR_LA_LIGNE}{1,8}|${SUR_LA_LIGNE}{0,8}[,\\n\\r\\u2028]\\s{0,8})${CODE_ET_VILLE("")}`, "uy");
/** Combien de nombres de cette liste ordonnée ne dépassent pas `x`. */
const combien = (liste: number[], x: number): number => {
  let [a, b] = [0, liste.length];
  while (a < b) {
    const m = (a + b) >> 1;
    if (liste[m] <= x) a = m + 1;
    else b = m;
  }
  return a;
};
/** Le plus grand d'entre eux, ou -1 ; et le premier à partir de `x`. */
const dernier = (liste: number[], x: number): number => liste[combien(liste, x) - 1] ?? -1;
const premier = (liste: number[], x: number): number | undefined => liste[combien(liste, x - 1)];
const suit = (motif: RegExp, texte: string, i: number): boolean => {
  motif.lastIndex = i;
  return motif.test(texte);
};
/** Les petits mots du nom d'une rue (« rue de la Gare », « Via della Posta »). */
const PETITS_MOTS = new Set("de du des la le les l au aux en et sous sur ès lès di del della dei delle dello degli da dal al alla e il lo i gli san santa".split(" "));
/**
 * Un mot qu'un nombre suit sans être le numéro d'une rue (« phase 3 », « Woche 12 »). À part, ceux qui en nomment aussi une, avec leur
 * majuscule (« rue du Lot 3 »). Les mots allemands ne comptent qu'en allemand (« Rue du Stand 12 »).
 */
const COMPTES_FRANCAIS = new Set(
  ("version étape etape phase semaine article chapitre numéro numero annexe figure tome volume équipe equipe étage sprint module option solution office accès chf eur usd " +
    // « Via Nassa December 12 » : l'anglais met le mois devant le jour.
    "january february july september october november december").split(" "),
);
const COMPTES = new Set(
  ("version phase kapitel abschnitt punkt artikel seite zimmer raum woche tag schritt quartal tisch gate halle stand team gruppe klasse teil band stock rang platz jahr monat frage rechnung sitzung tabelle liste abbildung anlage " +
    "regel durchschnitt schnitt mittel moment ende anfang fall montag dienstag mittwoch donnerstag freitag samstag sonntag januar februar märz april mai juni juli august september oktober november dezember").split(" "),
);
const COMPTES_SANS_MAJUSCULE = new Set("point page lot niveau partie ligne groupe tableau classement jour jours mois an projet dossier plan".split(" "));
const FINIT_PAR_UNE_ANNONCE = new RegExp(`^${UNE_ANNONCE}\\.?$`, "u");
/** Un mot d'une phrase, pas du nom d'une rue (« la route du clone a répondu 401 »). */
const MOTS_DE_PHRASE = new Set("a ai ont est sont était étaient sera fait font compte dure coûte passe reste que qui avec pour par sans dans plus".split(" "));
/** Une voie dont le nom n'est pas celui d'une rue. */
const PAS_UNE_RUE = /^(?:corso\s+di\s+(?:formazione|aggiornamento|lingua|laurea|studi)|chemin\s+de\s+(?:fer|migration)|(?:mont[ée]e|passage)\s+en\s+\p{L}+|place\s+de\s+(?:par[ck]\p{L}*|concert|cinéma|spectacle|théâtre|crèche|travail)|quai\s+de\s+(?:dé)?chargement)$/iu;
/** « la mise en place du sprint 12 », « en cours de », « au cours du » : la voie n'en est pas une, sauf avec sa majuscule (« au Cours de Rive 2 »). */
const MISE_EN = /mise?s?\s{1,8}en\s{1,8}place$/iu;
const PAS_UNE_VOIE = /(?:^|[^\p{L}])(?:en\s{1,8}(?:place|route|passage|chemin|cours)|aux?\s{1,8}cours)$/iu;
/** « Parkplatz 3 », « Heimweg 3 », et les abréviations en « str. ». */
const PAS_UNE_STRASSE = /^(?:(?:(?:au(?:ss|ß)en|besucher|kunden)?park|fenster|gang|arbeits|sitz|steh|stell|start|tabellen|\p{L}*listen|podest|spiel|lager|speicher|camping|schluss|vor|liege|golf|garagen|\p{L}*bildungs|studien|praktikums)platz|(?:heim|rück|hin|um|aus|rad|arbeits|lösungs|rechts|zahlungs|vertriebs|\p{L}*bildungs)weg|(?:bahn|bus|flug)steig|(?:regi|admini|mini|illu|magi|con|in|di|indu|orche|trime|seme)str\.?)$/iu;
/** « la route GET 200 », « la route de l'API 404 », « la route Webhook 2 » : le chemin d'un programme. */
const UNE_ROUTE_TECHNIQUE = /^(?:(?:route|place|passage)\s+(?:de\s+l['’])?\p{Lu}{2,6}|route\s+(?:Webhook|Api|Admin|Login|Auth|Proxy|Callback)|Via\s+(?:(?:le|la|les)\s+\p{Ll}+|SMS|API|SSH|VPN|MCP|USB|PDF|CSV|HTTPS?|URL|RSS))$/u;
/** Derrière « passage de Windows 10 » : « à Windows 11 », « à 11 », pas une heure (« Passage du Marché 3 à 14 h »). */
const VERS_UN_AUTRE = /\s{1,8}(?:à|au|vers)\s{1,8}(?:\p{L}{1,30}\s{1,8})?\d{1,6}(?![\d:]|\s?h|er?\b|[èe]me)/iuy;
/** Devant « Platz 3 », un mot qui n'est pas d'un nom de rue (« Erster Platz 3 », « Der Weg 2 »). */
const PAS_UN_ADJECTIF = /^(?:der|die|das|den|dem|ein(?:e[rmn]?)?|dies(?:e[rmns]?)|jede[rmns]?|unsere?r?|ihre?r?|auf|erster|zweiter|dritter|letzter|nächster|guter|bester|freier|immer|oder|aber|über|unter|hinter|weiter)$/iu;

/** Une référence annoncée (« n° client 4829173 », voir masquer). */
const REFERENCE_ANNONCEE =
  `(?<=${ANNONCE}\\s{0,8}(?:client|dossier|contrat|de\\s{1,8}\\w{1,40})?\\s{0,8}:?\\s{0,8})(?=(?:[A-Z./-]*\\d){5})(?!\\d+[.,]\\d{1,2}(?!\\.?\\d)|${UN_JOUR}(?![./-]*(?!${UN_JOUR}(?![./-]*[A-Z0-9]))[A-Z0-9]))[A-Z0-9][A-Z0-9./-]*\\d(?![\\d.,]*${SUR_LA_LIGNE}*${UNITE}(?![${LETTRE}]))`;
const REFERENCE_ICI = new RegExp(REFERENCE_ANNONCEE, "iuy");
const PUIS_SA_VILLE = new RegExp(`[./-](?:\\p{L}{1,10}-(?=(?:CH|F|D|B|L)-))?${CODE_ET_VILLE("")}`, "uy");

interface Rue {
  /** Où finit la rue, numéro compris. */
  fin: number;
  /** Où commence son dernier nombre ; sa fin, sans numéro. */
  numero: number;
  /** Son code postal et sa ville, quand la règle du code postal ne les prendrait pas. */
  ville?: Plage;
}
/** Le code postal et la ville juste derrière une rue qui finit à `fin`. */
function villeDerriere(texte: string, fin: number): Plage | undefined {
  VILLE_ICI.lastIndex = fin;
  const ville = VILLE_ICI.exec(texte)?.groups!.ville;
  return ville === undefined ? undefined : [VILLE_ICI.lastIndex - ville.length, VILLE_ICI.lastIndex];
}
/** L'adresse dont la rue commence en `i`, ou null. */
function lireRue(texte: string, i: number): Rue | null {
  RUE_ICI.lastIndex = i;
  const m = RUE_ICI.exec(texte);
  if (!m) return null;
  const g = m.groups!;
  const fin = i + m[0].length;
  const seule = () => suit(FIN_NETTE, texte, fin);
  if (g.voie) {
    const sure = nomDeRue(g.voie, g.nom, texte.slice(Math.max(i - 12, 0), i), () => suit(VILLE_PLUS_LOIN, texte, fin));
    // « Cours de Français 2 suit » : il lui faut sa ville, ou d'être seul dans son champ.
    const cours = /^cours$/i.test(g.voie);
    if (sure === null || ((!sure || g.virgule || cours) && !seule()) || (cours && !sure && !suit(VILLE_PLUS_LOIN, texte, fin))) return null;
    if (g.numero?.split("/").length > 2 || (/^(?:passage|mont[ée]e)$/i.test(g.voie) && suit(VERS_UN_AUTRE, texte, fin))) return null;
  } else if (g.grande) {
    if ((g.virgule || !/^\p{Lu}/u.test(g.grande)) && !seule()) return null;
  } else if (g.compose) {
    const majuscule = /^\p{Lu}/u.test(g.compose);
    if (PAS_UNE_STRASSE.test(g.compose) || /\p{Ll}Str$/u.test(g.compose) || (/str\.?$/i.test(g.compose) && !(majuscule && g.compose.length > 6))) return null;
    if ((g.virgule || (!majuscule && !/(?:stra(?:ss|ß)e|gasse)$/i.test(g.compose))) && !seule()) return null;
  } else if (g.adjectif) {
    if (PAS_UN_ADJECTIF.test(g.adjectif) || COMPTES.has(g.adjectif.toLowerCase()) || (/^(?:Weg|Platz|Ring)$/.test(g.genre) && !/er$/.test(g.adjectif)) || (g.virgule && !seule())) return null;
  } else if (g.lieu) {
    // « Am Montag 12 » : une adresse seulement au milieu d'une phrase (« Ich wohne Am Bach 4a »), seule dans son champ, ou devant sa ville.
    if (!g.numero || COMPTES.has(g.lieu.split(/\s+/).at(-1)!.toLowerCase())) return null;
    const avant = texte.slice(Math.max(i - 9, 0), i);
    if (!/\p{Ll}[^\S\n\r\t\u2028\u2029]{1,8}$/u.test(avant) && !(/(?:^|[\n\r\t\u2028\u2029,;:|"“«(>\u00b7•])\s{0,8}$/.test(avant) && (suit(FIN_ICI, texte, fin) || suit(SUITE_ICI, texte, fin))) && !suit(VILLE_PLUS_LOIN, texte, fin)) return null;
  } else if ((/^postfach/i.test(g.case) && !seule()) || (/^[cb]\.?p/i.test(g.case) && !suit(VILLE_PLUS_LOIN, texte, fin))) return null;
  // « Route de Berne n° 45.AB.482913 », « Case postale n° 1234-56789 » : une référence plus longue que le numéro, ou que tout numéro de
  // maison (« n° 4693/3517 », pas « n° 101-103 »).
  const nombre = fin - (m[0].match(/\d[^\s]*$/)?.[0].length ?? 0);
  if (suit(REFERENCE_ICI, texte, nombre) && (REFERENCE_ICI.lastIndex > fin || (g.numero ?? "").replace(/\D/g, "").length > 6) && !suit(PUIS_SA_VILLE, texte, fin)) return null;
  const v = villeDerriere(texte, fin);
  const ville = v && !(g.numero === undefined && !g.case && /^(?:19|20)\d\d\s/.test(texte.slice(...v))) ? v : undefined;
  return { fin, numero: fin - (m[0].match(/\d{1,4}(?:\s?(?:bis|ter))?$/i)?.[0].length ?? 0), ville };
}
/**
 * Le nom d'une rue l'est-il à coup sûr (une majuscule : « rue de la Gare »), seulement peut-être (« rue de la gare »), ou pas (null) ?
 * Sans majuscule, un mot suit toujours un petit mot : « la rue compte 3 commerces » n'en nomme aucune. Un mot italien en minuscules est
 * aussi français (« via Stripe ») : il lui faut « in », « di » ou un code postal.
 */
function nomDeRue(voie: string, nom: string, avant: string, ville: () => boolean): boolean | null {
  if (MISE_EN.test(avant + voie) || (!/^\p{Lu}\p{Ll}/u.test(voie) && PAS_UNE_VOIE.test(avant + voie)) || PAS_UNE_RUE.test(`${voie} ${nom}`) || UNE_ROUTE_TECHNIQUE.test(`${voie} ${nom}`)) return null;
  const mots = nom.split(/\s+/);
  // « Riva San Vitale Dossier 5892/8274 » : le nombre est une référence ; « Rue de la Police 5 » garde le sien.
  if (FINIT_PAR_UNE_ANNONCE.test(mots.at(-1)!) && !PETITS_MOTS.has(mots.at(-2)?.toLowerCase() ?? "")) return null;
  let majuscule = false;
  let apresPetit = false;
  for (const [k, mot] of mots.entries()) {
    const nu = mot.replace(/^(?:[ld]|dell|all|nell)['’]/i, "").toLowerCase();
    const dernier = k === mots.length - 1;
    if (PETITS_MOTS.has(nu) && !dernier) apresPetit = true;
    else if (/^\d/.test(mot)) majuscule ||= /-|\p{Lu}/u.test(`${mot} ${mots[k + 1] ?? ""}`);
    else if (PETITS_MOTS.has(nu) || MOTS_DE_PHRASE.has(mot) || (dernier && (COMPTES_SANS_MAJUSCULE.has(mot) || COMPTES_FRANCAIS.has(nu)) && !ville()) || (mot.endsWith(".") && (dernier || mot.length > 6))) return null;
    else if (/^(?:\p{L}+['’])?\p{Lu}/u.test(mot)) {
      majuscule = true;
      apresPetit = false;
    } else if (!apresPetit && nu.length === mot.length) return null;
    else apresPetit = true;
  }
  if (/^(?:via|corso|largo|strada|salita|riva)$/.test(voie) && !/(?:^|[^\p{L}])(?:in|di|da|alla|sita|abito)\s{1,8}$/iu.test(avant) && !ville()) return null;
  // Tout en capitales, une majuscule ne dit rien.
  return majuscule && !/^\p{Lu}{2}/u.test(voie);
}

/** Un prénom seul, après un mot qui l'annonce (« à Julie », « Bonjour Paul »). */
const PRENOM_ANNONCE = `(?<=(?:^|[^${LETTRE}])(?:à|a|de|avec|pour|chez|Bonjour|Salut|Merci|Cher|Chère|Dear|Hi|Hello)\\s{1,8})${MOT_PROPRE}(?![${LETTRE}])`;
/** Ce que les règles des noms liraient dans une rue : « Via Nassa », « Berne » dans « Route de Berne », « Roux » dans « Rue du Dr. Roux ». */
const NOM_D_UNE_RUE = new RegExp(
  `(?<![${LETTRE}])${MOT_PROPRE}(?:${BLANC}+${MOT_PROPRE})+|${PRENOM_ANNONCE}`,
  "gu",
);
const NOM_SOUS_TITRE = new RegExp(`(?<=(?:^|[^${LETTRE}])(?:${TITRE_POINT}\\s{0,8}|${TITRE}\\s{1,8}))[\\p{L}'’-]{2,}(?:${BLANC}+${MOT_PROPRE}){0,4}`, "gu");
/** Une voie au nom courant (« Place Centrale », « Route Cantonale ») : redite en minuscules, elle ne dit plus laquelle. */
const VOIE_COURANTE = new RegExp(`^(?:${VOIES}) (?:centr|princip|canton|commun|comun|nation|nazion|région|municip)ale?$`, "iu");
/**
 * Ces noms, pour une rue à ces places de `texte` : ils se masquent ailleurs comme une adresse. Un mot courant en tête n'en est pas
 * (« Merci Seeallee 9 »), ni la voie seule (« Bonjour, Rue du Lac 3 ») : elle masquerait chaque « rue ».
 */
function nomsDeLaRue(texte: string, debut: number, fin: number, voie = false): string[] {
  const avant = Math.max(debut - 40, 0);
  const noms: string[] = [];
  const rue = texte.slice(avant, fin);
  const saLigne = Math.max(...["\n", "\t"].map((x) => rue.lastIndexOf(x, debut - avant))) + 1;
  // Lus aussi depuis la rue : ce qui la précède se lit parfois avec eux (« Genève\nRue Voltaire 7 », « Keller SA Via Pretorio 5 »). Une
  // voie au nom courant ne se retient que là où rien ne se lit avec elle (« Bureau\nPlace Centrale 3 » ne masque pas « la place centrale »).
  const lire = (depuis: number) =>
    [NOM_D_UNE_RUE, NOM_SOUS_TITRE].flatMap((motif) => {
      motif.lastIndex = depuis;
      return [...rue.matchAll(motif)];
    });
  for (const m of [...lire(0), ...lire(debut - avant).filter((x) => !VOIE_COURANTE.test(x[0]))]) {
    const mots = [...m[0].matchAll(/\S+/g)];
    while (mots.length && PAS_DES_NOMS.has(mots[0][0])) mots.shift();
    const dedans = mots.filter((x) => avant + m.index + x.index >= debut);
    if (!dedans.some((x) => !PETITS_MOTS.has(x[0].toLowerCase())) || (dedans.length === 1 && VOIE_SEULE.test(dedans[0][0]))) continue;
    // Un nom de famille se lit parfois comme une rue (« Claire Hohlweg 980 ») : le nom entier de sa ligne ou de sa cellule se retient.
    const entier = voie && dedans.length === 1 ? mots.filter((x) => m.index + x.index >= saLigne) : [];
    if (entier.length > 1) noms.push(entier.map((x) => x[0]).join(" "));
    else if (dedans.length === mots.length) noms.push(mots.map((x) => x[0]).join(" "));
  }
  return noms;
}

/** Un code postal et sa ville, masqués, à leurs places dans la lecture. */
interface VillePosee {
  debut: number;
  fin: number;
  /** Ils sont juste derrière une rue, ou une rue les suit (« 48291⇥Paul Durand⇥Rue du Lac 3 »). */
  rue: boolean;
  /** Le code postal se lit sans elle : en début de ligne ou de champ, après « à », ou avec son pays. */
  seul: boolean;
}
/**
 * Ceux que porte la ville : derrière une rue, il y a parfois un nom à sa place (« Rue du Lac 3⇥1450⇥Paul Durand ») ; et partout, un nom
 * derrière elle, après un tiret ou un titre (« 1204 Genève Mme Martin - Keller »). Sans rue, quatre chiffres et deux mots peuvent être un
 * compte (« 1500 Neue Kunden »), comme derrière la ville (« Rue du Lac 3, 1204 Genève, 1500 Nouveaux Clients »). Derrière un code postal
 * qui se lit seul, un mot seul est celui d'une ville (« 1345 Le Lieu »). Ni l'un ni l'autre ne se masque ailleurs. Là où il ne se lit pas
 * seul, le nom va jusqu'au bout de ses mots, comme les règles des noms et des organisations le liraient (« 1450⇥Paul⇥Durand », « 1450⇥Atelier
 * ACME SA », « 1450⇥Durand⇥SA ») ; il se retient aussi tel que sa cellule l'écrit.
 */
const APRES_LA_VILLE = new RegExp(`[ \\t]-|-[ \\t]|(?<![${LETTRE}])${TITRE}${FIN_DE_TITRE}`, "u");
const ENTREPRISE_ENTIERE = new RegExp(`(?:(?:CH|F|D|B|L)-)?\\d{4,5}[ \\t]+(${MOT_D_ENTREPRISE}${finDEntreprise("[^\\S\\n\\r\\u2028\\u2029]")})`, "uy");
/** Dans sa cellule, sur sa ligne, et plus loin : la ligne d'après commence souvent par un autre mot à majuscule (« 1450⇥Paul⇥Durand Rochat », puis « Rue »). */
const RESTES_DU_NOM = [SUR_LA_LIGNE, BLANC_DES_CONSIGNES, BLANC].map((blanc) => new RegExp(`(?:-[\\p{Ll}'’]+){0,8}(?:${blanc}+${PAS_UN_TITRE}${MOT_PROPRE})*`, "yu"));
function nomsDeLaVille(texte: string, { debut, fin, rue, seul }: VillePosee): string[] {
  const i = texte.slice(debut, fin).search(APRES_LA_VILLE);
  const apres = i < 0 ? fin : debut + i;
  const noms = [...(rue ? nomsDeLaRue(texte, debut, apres).filter((nom) => !seul || /\s/.test(nom)) : []), ...nomsDeLaRue(texte, apres, fin)];
  if (seul && !rue) return noms;
  if (!seul) for (const reste of RESTES_DU_NOM) if (suit(reste, texte, fin) && reste.lastIndex > fin) noms.push(...nomsDeLaRue(texte, debut, reste.lastIndex));
  ENTREPRISE_ENTIERE.lastIndex = debut;
  const entreprise = ENTREPRISE_ENTIERE.exec(texte);
  return entreprise ? [...noms, entreprise[1].replace(/\s+/g, " ")] : noms;
}

/** Dans « 3, rue du Lac », là où la voie commence. */
const LA_VOIE = new RegExp(`(?<=[\\s,])(?:${MOTS_DE_VOIE})\\s`, "iu");
const COMMENCE_PROPRE = new RegExp(`^${MOT_PROPRE}`, "u");
/** Une rue masquée, à ses places dans la lecture ; `ville` : où commence celle qui la suit, posée avec elle. */
interface RuePosee {
  debut: number;
  fin: number;
  /** Elle commence par un mot à majuscule. */
  propre: boolean;
  ville?: number;
}
/**
 * Un mot à majuscule resté seul juste avant une rue qui commence par une majuscule, ou juste après la ville posée avec elle : la règle
 * des noms l'aurait pris avec ce mot-là (« Durand Rue », « Durand-rue Neuve »). Il entre dans l'adresse : seul, il serait masqué partout
 * ailleurs. Le code postal qui le précède le suit (« 69003 Lyon-chemin du Lac 17 »). Un mot qui annonce une référence reste dehors.
 * `dAvant` : où commencent les villes des rues masquées à la lecture d'avant. `jeton` : celui de cette part de la lecture.
 */
function contreUneRue(t: Morceau[], rues: RuePosee[], dAvant: Set<number>, entre: string, jeton: (debut: number, fin: number) => string): Morceau[] {
  if (!rues.length && !dAvant.size) return t;
  const debuts = new Map(rues.map((r) => [r.debut, r]));
  const villes = new Set([...rues.map((r) => r.ville), ...dAvant]);
  const avant = new RegExp(`(?<![${LETTRE}])(?:(?!(?:19|20)\\d\\d\\b)\\d{4,5}[ \\t]{1,8})?(?!${UNE_ANNONCE})(${MOT_PROPRE})(?=(?:${entre}|-|(?<=\\p{L}{3}['’]))$)`, "u");
  const apres = new RegExp(`^(?:['’-](?!${UNE_ANNONCE})\\p{Ll}{1,30}){0,4}${entre}(?!${TITRE}${FIN_DE_TITRE}|${UNE_ANNONCE})(${FORME_JURIDIQUE}|${MOT_PROPRE})`, "u");
  const sortie: Morceau[] = [];
  for (const x of t) {
    const d = sortie.at(-1);
    const rue = x.jeton ? debuts.get(x.ou) : undefined;
    if (rue && d && !d.jeton && (rue.propre || /[-'’]$/.test(d.texte))) {
      const m = d.texte.match(avant);
      // La rue commence là où finit le morceau d'avant.
      if (m && !PAS_DES_NOMS.has(m[1])) {
        sortie.pop();
        if (m.index) sortie.push({ texte: d.texte.slice(0, m.index), ou: d.ou });
        const ou = d.ou + m.index!;
        sortie.push({ texte: jeton(ou, rue.fin), ou, jeton: true });
        continue;
      }
    }
    if (!x.jeton && d?.jeton && villes.has(d.ou)) {
      const m = x.texte.match(apres);
      if (m && !PAS_DES_NOMS.has(m[1])) {
        sortie[sortie.length - 1] = { ...d, texte: jeton(d.ou, x.ou + m[0].length) };
        if (m[0].length < x.texte.length) sortie.push({ texte: x.texte.slice(m[0].length), ou: x.ou + m[0].length });
        continue;
      }
    }
    sortie.push(x);
  }
  return sortie;
}

/**
 * Le champ qui suit un lien collé à lui (« https://…,12 rue… », une ligne d'un tableau exporté) : ce qu'une autre règle masque, et que
 * le lien couperait à son premier blanc. Un téléphone : finDuTelephone ; une rue et son numéro : lireRue.
 */
const CHAMP = new RegExp(
  `[\\p{L}\\p{N}._%+-]{1,64}@[\\p{L}\\p{N}.-]{1,250}\\.\\p{L}{2,}|(?i:${VOIE})|(?:(?:CH|F|D|B|L)-)?\\d{4,5}[ \\t]+\\p{Lu}\\p{Ll}|(?i:${ANNONCE.replaceAll("\\b", "")})\\s` +
    `|${MOT_PROPRE}\\s+\\p{Lu}[\\p{Ll}'’]|(?:M\\.|${TITRE_POINT})\\s+\\p{L}|\\p{Lu}{2,40}\\s+${FORME_JURIDIQUE}`,
  "uy",
);
/**
 * La fin d'un domaine écrite avec une majuscule (« …@exemple.co.Uk »). « .It » ou « .Merci » ouvrent la phrase suivante, et après un pays
 * (« …@exemple.fr ») rien ne continue.
 */
const DEBUT_DE_PHRASE = "Je|Tu|Il|On|Le|La|Un|Ce|Se|Me|Te|Ne|De|Du|Au|En|Et|Ou|Où|Si|Ma|Ta|Sa|Ça|Re|Hi|We|It|He|Es|Er|Im|In|Am|An|Ab|As|At|Be|By|Do|Da|Go|If|Is|Ja|My|No|Of|Oh|Ok|Or|So|To|Um|Up|Us|Wo|Zu|Mi|Ci|Di|Lo|El|Al|Mr|Ms|Dr|Pr";
const FIN_DE_DOMAINE = `(?<!\\.(?!(?:ac|co|go|ne|or)\\.)\\p{Ll}{2})\\.(?:(?!(?:${DEBUT_DE_PHRASE})(?![\\p{L}\\p{N}]))\\p{Lu}\\p{Ll}|Com|Net|Org|Edu|Gov|Info)(?![\\p{L}\\p{N}-])`;

export interface Resultat {
  texte: string;
  masques: number;
}

/**
 * Des valeurs fixes d'une liste déclarée, que les règles des noms propres prennent pour des personnes : les groupes de canaux
 * par défaut de Google Analytics (« Organic Search »), dont le nom est écrit par Google, jamais par un client. Seulement
 * celles de plusieurs mots à majuscule (un mot seul n'est pas masqué). Hors des consignes, et pour la seule règle des mots
 * à majuscule (pseudonymiser, `fixes`) : une valeur connue, un format, un nom collé à elle restent masqués (G1).
 */
export const VALEURS_FIXES: ReadonlySet<string> = new Set([
  "Organic Search", "Paid Search", "Organic Social", "Paid Social", "Organic Video", "Paid Video", "Organic Shopping",
  "Paid Shopping", "Paid Other", "Mobile Push Notifications",
]);

/**
 * Pseudonymise un texte. La table est complétée en place. `consignes` : les consignes du système, où la fin d'une ligne et
 * le début de la suivante (« …Assistant\nWhen you write ») ne font pas un nom ; partout ailleurs (messages, résultats
 * d'outils, dossier du tour), un nom coupé par une ligne (« Julie\nMartin », un e-mail coupé à 72 colonnes) est masqué.
 * `fixes` (G1) : des valeurs d'une liste déclarée (« Last Month »), que la seule règle des mots à majuscule à la suite
 * (l'étape 3) laisse passer quand ce qu'elle prendrait en est une, entière, ou plusieurs une par ligne (une liste
 * d'arguments) ; jamais collée à d'autres mots à majuscule (« Organic Search Martin »). Une liste sans aucun nom : la
 * passerelle n'y met que VALEURS_FIXES, le filtre des outils tiers une seule valeur jugée seule (tiers.ts, choixDe).
 * Jamais pour une valeur connue, un format, une entreprise à forme juridique, un nom après un titre (« Mr. ») ou un mot
 * qui l'annonce (« à »), ni une valeur déjà masquée ailleurs (l'étape 4).
 * `noms` à faux (V1, les descriptions d'outils) : sans les règles sur les noms propres (l'étape 3). Les valeurs connues, celles
 * du détecteur, les formats et les valeurs déjà masquées dans la tâche le restent ; un nom de produit (« Invoice Ninja »,
 * « Google Drive ») n'y est pas pris pour une personne.
 */
export function pseudonymiser(texte: string, table: Table, connus: Connu[], consignes = false, fixes?: ReadonlySet<string>, noms = true): Resultat {
  // Un texte entrant qui a la forme d'un jeton (« [COURRIEL_2] » écrit par un tiers) n'en est pas un : ses crochets deviennent
  // des parenthèses. Tout jeton du texte sortant est donc posé ici, et le retour ne ré-identifie que ceux-là.
  const brut = neutraliserJetons(texte);
  return masquer({ brut, texte: brut }, { brut, texte: brut }, table, connus, consignes, fixes, noms);
}

/**
 * pseudonymiser sur un texte qui peut porter du JSON sans en être (un résultat tiers dans son enveloppe, une réponse coupée, un
 * message qui en cite) : il se lit sans ses échappements. Lu échappé, le « n » d'un « \\n » se collerait au mot qui le suit : un
 * lien, un nom, un téléphone en début de ligne ne se verraient pas. `message` : un texte que le modèle peut avoir à recopier tel
 * quel (« {"titre":"Contrat\\nAlpha"} ») : un nom trouvé par sa forme n'y passe pas une fin de ligne échappée, que le retour ne
 * rendrait pas.
 */
export function pseudonymiserLu(texte: string, table: Table, connus: Connu[], consignes = false, fixes?: ReadonlySet<string>, message = false): Resultat {
  let masques = 0;
  const compter = (j: string, n = 1) => {
    masques += n;
    return j;
  };
  const valeurs = [...connus.map((c) => c.valeur ?? ""), ...Object.values(table.jetons)];
  let t = dansLeDoute(
    neutraliserLu(texte),
    valeurs,
    table,
    compter,
    (m, prise, seule, ici, dit) => {
      const pris = connus.filter((c) => prise(c.valeur ?? ""));
      const poses = Object.entries(table.jetons).filter(([, v]) => prise(v));
      const mots = new Set([...valeursConnues(pris).map((v) => v.valeur), ...poses.map(([, v]) => composer(v))].map((v) => v.toLowerCase()));
      m = masquerCourriels(referencesConnues(m, pris, table, compter, ici), table, compter, (a, la) => ici(la, 0) && nommee(a, mots));
      // Une valeur déjà posée ne prend que ce qui est elle, entière : le lien ou le nom dont elle est le début est aux règles qui suivent.
      return masquerValeurs(autresConnues(m, pris, table, compter, seule), poses, compter, (la, longueur, j = "", v = "") => seule(la, longueur) && entiere(dit, la, longueur, j, v));
    },
    message,
  );
  const sas = (sens: Sens, relu = false) => {
    const sure = lire(t, "sure");
    const r = masquer(sens === "sure" ? sure : lire(t, sens), sure, table, connus, consignes, fixes, true, message, relu);
    masques += r.masques;
    t = r.texte;
  };
  // Tout ce que dit la lecture sûre (« \\facture 48291 »). Si une barre avait un sens douteux avant elle, ce que disent les échappements dans
  // ce qui n'est pas masqué (« \\nPaul Durand ») ; et une valeur trouvée ici peut aussi suivre une barre ailleurs.
  const avant = Object.keys(table.jetons).length;
  const doute = DOUTE.test(lire(t, "barres").texte);
  if (!doute) {
    sas("sure");
    return { texte: t, masques };
  }
  sas("sure", true);
  sas("echappements");
  if (Object.keys(table.jetons).length === avant) return { texte: t, masques };
  const r = masquerValeursLues(t, Object.entries(table.jetons), table);
  return { texte: r.texte, masques: masques + r.masques };
}

/** Les adresses e-mail et les téléphones connus. */
function referencesConnues(t: Morceau[], connus: Connu[], table: Table, compter: (j: string) => string, ici: Ici = () => true): Morceau[] {
  const mots = motsDesMorceaux(t);
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "").trim();
    if ((c.genre !== "courriel" && c.genre !== "telephone") || valeur.length < 3 || absente(valeur, mots)) continue;
    const genre = GENRE_CONNU[c.genre];
    // Le début d'une adresse plus longue (« …@exemple.co » dans « …@exemple.co.uk ») en est une autre, laissée au motif général.
    // Une majuscule (« …@exemple.fr.Julie ») ou une seconde adresse collée ouvrent autre chose : l'adresse connue s'arrête là.
    const suite = c.genre === "courriel" ? `|(?-i:[.-][\\p{Ll}\\p{N}]|${FIN_DE_DOMAINE})(?![${LETTRE}._%+-]*@)` : "";
    const motif = new RegExp(`(?<![${LETTRE}._%+-])${echapper(valeur)}(?![${LETTRE}]${suite})`, "giu");
    t = remplacer(t, motif, (m, _ou, _dans, la) => (ici(la, m.length) && memeValeur(m, valeur, genre) ? compter(jetonDe(table, valeur, genre)) : null));
  }
  return t;
}
/**
 * Les adresses e-mail, connues ou non. Sans « @ », aucune : le motif n'est pas lancé (il relit chaque mot depuis chacune de ses lettres,
 * sur mille signes au plus). Le tiret ou le point qui la précède (« -paul@… ») est au texte. Des mots à majuscule collés après une
 * adresse en minuscules (« …@exemple.fr.Merci ») sont ceux de la phrase suivante ; un mot tout en capitales est la fin de l'adresse
 * (« …@exemple.com.BR »). Une seconde adresse collée à la première (« …@exemple.fr.julie@… ») commence après son dernier point.
 */
function masquerCourriels(t: Morceau[], table: Table, compter: (j: string) => string, prise: (adresse: string, la: number) => boolean = () => true): Morceau[] {
  if (!t.some((x) => !x.jeton && x.texte.includes("@"))) return t;
  const adresse = /[\p{L}\p{N}_][\p{L}\p{N}._%+-]{0,1000}@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
  const seule = new RegExp(`^[^@]+@[\\p{Ll}\\p{N}.-]+\\.\\p{Ll}{2,}(?:${FIN_DE_DOMAINE})?(?=(?:\\.\\p{Lu}(?:\\p{Ll}[\\p{L}\\p{N}-]*)?)*$)`, "u");
  return remplacer(t, adresse, (m, ou, dans, la) => {
    if (!prise(m, la)) return null;
    const collee = dans[ou + m.length] === "@" ? m.match(/^[^@]+@.+\.\p{L}{2,}(?=\.\p{L}+$)/u) : null;
    const a = (collee ?? m.match(seule))?.[0] ?? m;
    if (a.length < m.length) adresse.lastIndex = ou + a.length + 1;
    return [[compter(jetonDe(table, a, "COURRIEL")), 0, a.length]];
  });
}

/** Une adresse e-mail commence-t-elle par un mot de `mots` (« claire.bernard@… », « claire@… ») ? */
function nommee(adresse: string, mots: Set<string>): boolean {
  const nom = adresse.slice(0, adresse.indexOf("@")).toLowerCase();
  for (const x of nom.matchAll(/[^\p{L}\p{N}]|$/gu)) if (mots.has(nom.slice(0, x.index))) return true;
  return false;
}

/** Les autres valeurs connues, les plus longues d'abord ; et le prénom seul d'une personne connue. */
function autresConnues(t: Morceau[], connus: Connu[], table: Table, compter: (j: string) => string, ici: Ici = () => true): Morceau[] {
  const mots = motsDesMorceaux(t);
  for (const v of valeursConnues(connus)) {
    if (absente(v.valeur, mots)) continue;
    // Une valeur connue est trouvée même coupée par une ligne (« Claire\nBernard ») : sinon son prénom seul serait masqué.
    t = remplacer(t, motifDe(v.valeur), (m, _ou, _dans, la) => (ici(la, m.length) ? compter(jetonConnu(table, v, m)) : null));
  }
  return t;
}

/** Le sas sur une lecture. `dite` : celle qui dit une valeur prise dans le texte. `relu` : une autre lecture la suit, sans ses échappements. */
function masquer(lue: Lecture, dite: Lecture, table: Table, connus: Connu[], consignes: boolean, fixes: ReadonlySet<string> | undefined, noms: boolean, message = false, relu = false): Resultat {
  REPERES.delete(table);
  const lecture = aChercher(lue, message);
  let masques = 0;
  const compter = (j: string, n = 1) => {
    masques += n;
    return j;
  };
  // Ce que la règle des mots à majuscule prendrait : une valeur fixe entière, ou des valeurs fixes une par ligne. Jamais un
  // jeton : une valeur fixe n'entre pas dans la table, l'étape 4 et le contrôle de sortie (fuite) ne la cherchent pas.
  const fixe = (m: string) => !!fixes?.size && m.split("\n").every((l) => fixes.has(l) && ramasser(l) === l);
  let t: Morceau[] = morceaux(lecture);
  // Une valeur prise dans le texte garde ses blancs, que la recherche a serrés ou remplacés, et ses barres (« 12 rue des Lilas\\travaux »).
  const telle = (m: string, la: number) => (/\s{8}|[^\S ]|[\b]/.test(m) ? ecrite(dite, lecture, la, la + m.length) : m);
  // Une adresse, ou un nom derrière un titre, lus à travers une tabulation ou une fin de ligne échappées reviennent sur une ligne.
  const surSaLigne = (m: string, la: number) => surUneLigne(lecture, la, la + m.length, telle(m, la));
  const uuids = lesUuid(lecture.texte);
  const chiffres = sansUuid(lecture.texte, uuids);
  /** `remplacer`, où le motif lit chaque morceau dans `chiffres`. */
  const surVoile: typeof remplacer = (l, motif, par) => {
    const lire = (x: Morceau, texte: string) => (x.jeton ? x : { ...x, texte: texte.slice(x.ou, x.ou + x.texte.length) });
    return remplacer(l.map((x) => lire(x, chiffres)), motif, par).map((x) => lire(x, lecture.texte));
  };
  /** Les jetons de ces plages, prises en `ou` dans un morceau, en `la` dans la lecture. Un UUID que l'une coupe est pris entier avec elle, et `motif` reprend après lui. */
  const prendre = (dans: string, ou: number, la: number, plages: [debut: number, fin: number, genre: string][], motif?: RegExp): Pose[] => {
    const l: { debut: number; fin: number; genre: string }[] = [];
    for (const [d, f, g] of plages) {
      let [debut, fin, genre] = [la + d, la + f, g];
      let [a, b] = [0, uuids.length];
      while (a < b) {
        const m = (a + b) >> 1;
        if (uuids[m][1] <= debut) a = m + 1;
        else b = m;
      }
      if (uuids[a]?.[0] <= debut && uuids[a][1] >= fin) genre = "NUMERO";
      for (; uuids[a]?.[0] < fin; a++) [debut, fin] = [Math.min(debut, uuids[a][0]), Math.max(fin, uuids[a][1])];
      [debut, fin] = [Math.max(debut - la, -ou), Math.min(fin - la, dans.length - ou)];
      const avant = l.at(-1);
      if (avant && debut < avant.fin) avant.fin = Math.max(avant.fin, fin);
      else l.push({ debut, fin, genre });
    }
    if (motif && l.length) motif.lastIndex = Math.max(motif.lastIndex, ou + l.at(-1)!.fin);
    return l.map(({ debut, fin, genre }) => [compter(jetonDe(table, telle(dans.slice(ou + debut, ou + fin), la + debut), genre)), debut, fin]);
  };

  // 1. Les liens d'abord : leur chemin dit souvent qui (un profil, un dossier partagé), et une adresse e-mail ou un téléphone qu'il
  // porte ne doit pas le couper. « www. » au milieu d'un mot ou d'une adresse e-mail n'en ouvre pas un. Une adresse Google aussi
  // sans protocole, quel que soit son sous-domaine (« docs.google.com/… », « sheets.google.com/… », « script.google.com/… », bloc G
  // du plan 29), cherchée seulement au début d'un mot pointé : une longue suite « a.a.a… » reste lue en un passage. Sa ponctuation
  // finale reste dehors, comme l'italique qui l'entoure (« _https://…_ »). Il s'arrête à une entité HTML (« &gt; », « &nbsp; »), aux
  // champs voisins que masquent d'autres règles (« …/u,julie@… »), et à un échappement resté dans le texte, pas à une autre barre
  // (« …/julie\\_martin »). Une barre droite le ferme quand un chevron ou une autre l'a ouvert (« <https://…|Julie> », une case de
  // tableau) ; elle est à lui sinon (« ?noms=dupont|durand », « ?a=https://…|https://…|durand »). Son jeton garde ses accents comme
  // ils sont écrits.
  let suites: Map<string, string[]> | undefined;
  /**
   * Ce qui suit un lien entre deux séparateurs (`i`, `fin`) est-il un autre champ : ce qu'une autre règle masque en entier, ou ce qui
   * passe le blanc où le lien finit (`bout`) ? D'une valeur connue de plusieurs mots, le lien n'a pris que le premier.
   */
  const champ = (texte: string, i: number, fin: number, bout: number): boolean => {
    const seul = (f: number) => f > bout || /^[.:!?_]*$/.test(texte.slice(f, fin));
    CHAMP.lastIndex = i;
    if (CHAMP.test(texte) && seul(CHAMP.lastIndex)) return true;
    const tel = /[\d+(]/.test(texte[i]) ? finDuTelephone(texte, i) : -1;
    if (tel >= 0 && seul(tel)) return true;
    const rue = lireRue(texte, i);
    if (rue && seul(rue.fin)) return true;
    if (fin < bout) return false;
    if (!suites) {
      suites = new Map();
      for (const x of new Set([...connus.map((c) => c.valeur ?? ""), ...Object.values(table.jetons)])) {
        const [cle, suite] = composer(x).trim().toLowerCase().split(/\s+/, 2);
        if (suite) suites.set(cle, [...(suites.get(cle) ?? []), x]);
      }
    }
    return !!suites.get(texte.slice(i, bout).toLowerCase())?.some((v) => new RegExp(motifDe(v).source, "iuy").test(texte.slice(i, i + 2 * v.length + 1)));
  };
  const DEBUT_LIEN = "(?:https?:(?://|\\\\/\\\\/)|www\\.(?<![a-z\\d]www\\.)(?<![\\p{L}\\p{N}._%+-]@[\\p{L}\\p{N}.-]{0,64}www\\.)|(?<![\\w-]|[\\w-]\\.|[\\w.%+-]@)(?:[\\w-]+\\.)*google\\.com\\\\?/|(?<=@[\\p{L}\\p{N}.-]{1,64}\\.\\p{L}{2,24}[.-])(?:www\\.[\\w.-]+|(?:[\\w-]+\\.)*google\\.com)\\\\?/)";
  const SUITE_LIEN = "[^\\s<>\"')\\]\\\\|&]|\\\\+(?![\\\\\"/bfnrtu])|\\\\(?=/)|&(?!(?:[lg]t|quot|apos|nbsp|#0{0,4}(?:9|10|13|32|34|39|60|62|160)|#x0{0,4}(?:9|a|d|20|22|27|3c|3e|a0));)";
  const AUTRE_LIEN = new RegExp(DEBUT_LIEN, "iuy");
  /** Une barre droite juste avant `ou` est-elle dans un lien que rien n'a ouvert ? */
  const dansUnLien = (texte: string, ou: number): boolean => {
    const avant = texte.slice(Math.max(ou - 2_000, 0), ou);
    const debut = avant.length - avant.split(/[\s<]/).at(-1)!.length;
    const premier = debut + avant.slice(debut).search(new RegExp(DEBUT_LIEN, "iu"));
    return premier >= debut && !/(?:[<|][ \t]{0,8}|&lt;)$/.test(avant.slice(0, premier));
  };
  for (const motif of [`(?<=[<|][ \\t]{0,8}|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN})+`, `(?<![<|][ \\t]{0,8}|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN}|\\|)+`]) {
    t = remplacer(t, new RegExp(motif, "giu"), (m, ou, dans, la) => {
      if (dans[ou - 1] === "|" && dansUnLien(dans, ou)) return null;
      const bout = ou + m.length;
      const debuts = [ou, ...[...m.matchAll(/[,;|·•]/g)].map((x) => ou + x.index + 1)];
      const liens: [debut: number, fin: number][] = [];
      // De la fin vers le début : un lien s'arrête (`arret`) devant un autre, ou là où tout ce qui le suit est fait d'autres champs. Un
      // champ au milieu de lui (« ?a=julie@…,paul@…&objet=… ») est à lui : coupé là, son reste partirait en clair.
      let arret = bout;
      let champs = true;
      for (let k = debuts.length - 1; k >= 0; k--) {
        const i = debuts[k];
        AUTRE_LIEN.lastIndex = i;
        if (!k || AUTRE_LIEN.test(dans)) {
          liens.push([i - ou, arret - ou]);
          champs = true;
        } else champs &&= champ(dans, i, (debuts[k + 1] ?? bout + 1) - 1, bout);
        if (champs) arret = i - 1;
      }
      return liens.reverse().map(([debut, arret]): Pose => {
        const fin = arret - (m.slice(debut, arret).match(dans[ou - 1] === "_" ? /[.,;:!?_|·•]+$/ : /[.,;:!?|·•]+$/)?.[0].length ?? 0);
        return [compter(jetonDe(table, ecrite(dite, lecture, la + debut, la + fin), "LIEN")), debut, fin];
      });
    });
  }
  //    Puis les courriels et les téléphones, connus ou non : un prénom ne doit pas être remplacé au milieu d'une adresse
  //    (« julie.martin@… »).
  t = referencesConnues(t, connus, table, compter);
  t = masquerCourriels(t, table, compter);
  // Les téléphones, et avec eux les numéros d'assuré (assures.ts) : l'un peut n'être qu'une part de l'autre, et ce qui se chevauche n'a
  // qu'un jeton, sans rien laisser au bord. Ceux-ci sont lus dans tout le texte : ce qui les annonce peut être derrière un jeton. Ils sont
  // lus aussi avec ses UUID : la phrase en a besoin, et une clé juste fait reconnaître un numéro jusque dans l'un d'eux.
  const assures = [...numerosAssures(chiffres), ...(chiffres === lecture.texte ? [] : [...numerosAssures(lecture.texte)].filter((n) => n.niveau === "sur" || !chiffres.slice(n.debut, n.fin).includes(VOILE)))].sort((a, b) => a.debut - b.debut);
  /** Le premier qui commence en `la` ou après. */
  const rangAssure = (la: number): number => {
    let [a, b] = [0, assures.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (assures[m].debut < la) a = m + 1;
      else b = m;
    }
    return a;
  };
  /** L'un d'eux a-t-il un chiffre entre ces deux places ? */
  const assureEntre = (debut: number, fin: number) => (assures[rangAssure(fin) - 1]?.fin ?? 0) > debut;
  const assuresDe = (la: number, longueur: number): NumeroAssure[] => {
    let a = rangAssure(la);
    const l: NumeroAssure[] = [];
    for (; a < assures.length && assures[a].debut < la + longueur; a++) if (assures[a].fin <= la + longueur) l.push({ ...assures[a], debut: assures[a].debut - la, fin: assures[a].fin - la });
    return l;
  };
  t = remplacer(t, /[\s\S]+/g, (x, ou, _dans, la) => prendre(x, ou, la, avecAssures(telephonesDe(chiffres.slice(la, la + x.length)), assuresDe(la, x.length))));

  // 2. Les autres valeurs connues de l'instance.
  t = autresConnues(t, connus, table, compter);

  // Les adresses postales, sans le guillemet qui ferme une chaîne JSON ni l'italique qui les entoure (« _12 rue des Lilas_ ») : le
  // numéro devant la rue, ou derrière elle (lireRue). Dans une liste (« rue du Marché 3, rue du Lac 5 »), un numéro que la rue d'avant a
  // déjà n'est pas aussi celui de la suivante.
  const rues: RuePosee[] = [];
  const villes: VillePosee[] = [];
  /** Où commence chaque adresse masquée, le numéro devant la rue ou derrière elle ; et où elle finit, comme la ville posée avec elle. */
  const adresses = new Set<number>();
  // Un texte se lit parfois deux fois (pseudonymiserLu) : une adresse masquée à la première lecture finit là où finit son jeton.
  const masquees = t.filter((x) => x.jeton && x.texte.startsWith("[ADRESSE_"));
  const fins = new Set<number>(masquees.map((x) => x.ou + x.texte.length));
  /**
   * Ce code postal et son mot attendent la lecture d'après, s'il y en a une : derrière un échappement, un nom peut continuer, et elle le
   * lit entier. À plusieurs mots, la règle des noms les prendrait dès cette lecture, sans leur code postal.
   */
  const attend = (dans: string, [debut, fin]: Plage) => relu && UN_CODE_ET_UN_MOT.test(dans.slice(debut, fin)) && suit(PUIS_UN_CODE, dans, fin);
  /** La ville d'une rue, lue avec elle ou derrière son jeton. */
  const poserSaVille = (debut: number, fin: number) => {
    fins.add(fin);
    villes.push({ debut, fin, rue: true, seul: false });
  };
  let prise = 0;
  const caches = uuids.flatMap(([a]) => (chiffres[a] === VOILE ? [a] : []));
  t = surVoile(t, LES_ADRESSES, (m, ou, dans, la) => {
    const lire = (debut: number): Rue | null => {
      // Un UUID ferme ce qui le précède.
      const uuid = premier(caches, la - ou + debut);
      const rue = lireRue(uuid === undefined ? dans : dans.slice(0, uuid - la + ou), debut);
      return rue && !assureEntre(la + rue.numero - ou, la + (rue.ville?.[1] ?? rue.fin) - ou) ? rue : null;
    };
    const devant = /^\d/.test(m);
    const pris = la < (rues.at(-1)?.fin ?? 0);
    const debut = devant && pris ? ou + m.search(LA_VOIE) : ou;
    // Un numéro devant dit déjà la rue ; pris par celle d'avant, il laisse lire la suivante.
    const rue = devant === pris ? lire(debut) : null;
    let fin = rue?.fin ?? 0;
    // Le numéro devant emporte aussi la suite de sa ligne (« 3, rue du Lac 5 code 4471B »), sauf si une autre rue la couvre. Il ne le
    // fait pas à l'intérieur de ce qu'il a déjà emporté.
    if (devant && la >= prise) {
      const bout = ou + m.length;
      prise = la + m.length;
      if (!rue || (bout > fin && (lire(fin + dans.slice(fin, bout).search(/\S|$/))?.fin ?? 0) < bout)) fin = bout;
    }
    if (!fin) {
      LES_ADRESSES.lastIndex = ou + 1;
      return null;
    }
    const ville = rue?.ville && rue.ville[0] >= fin && !attend(dans, rue.ville) ? rue.ville : undefined;
    if (rue?.fin === fin) {
      rues.push({ debut: la + debut - ou, fin: la + fin - ou, propre: COMMENCE_PROPRE.test(dans.slice(debut, fin)), ville: ville && la + ville[0] - ou });
      LES_ADRESSES.lastIndex = ville ? ville[1] : rue.numero;
    }
    adresses.add(la + debut - ou);
    fins.add(la + fin - ou);
    if (ville) poserSaVille(la + ville[0] - ou, la + ville[1] - ou);
    return [[debut, fin] as Plage, ...(ville ? [ville] : [])].map(([a, b]): Pose => [compter(jetonDe(table, surSaLigne(lecture.texte.slice(la + a - ou, la + b - ou), la + a - ou), "ADRESSE")), a - ou, b - ou]);
  });

  // La ville d'une rue masquée à la première lecture se lit derrière elle, comme si la rue venait d'être lue.
  const dAvant = new Set<number>();
  const sansVille = new Set(masquees.filter((x) => !COMMENCE_PAR_UN_CODE.test(table.jetons[x.texte])).map((x) => x.ou + x.texte.length));
  t = remplacer(t, /^[^]+/g, (m, _ou, _dans, la) => {
    const ville = sansVille.has(la) ? villeDerriere(m, 0) : undefined;
    if (!ville) return null;
    dAvant.add(la + ville[0]);
    poserSaVille(la + ville[0], la + ville[1]);
    return [[compter(jetonDe(table, surSaLigne(m.slice(...ville), la + ville[0]), "ADRESSE")), ...ville]];
  });

  // Un code postal et sa ville (« à 69003 Lyon », « CH-1003 Lausanne », en début de ligne ou de champ), sur une
  // même ligne ; jamais une année (« 2026 Paris »), ni un nombre au milieu d'une phrase (« 1500 Kunden », « 12500 Euros »). Le mot qui
  // le suit peut être une rue déjà masquée (« 69003 Rue du Lac 3 ») ; un titre reste à la règle des noms (« 8001 Dr. Weber »), quand
  // elle tourne.
  const pasUnTitre = `(?!${UNE_ANNONCE}${noms ? `|${TITRE}${FIN_DE_TITRE}(?!\\s{1,8}${PUIS_UN_TIRET})|${consignes ? unNomEntier("[ \\t]") : UN_NOM_ENTIER}` : ""})`;
  const devantUnTitre = `|${UNE_ANNONCE}${noms ? `|${TITRE}${FIN_DE_TITRE}` : ""}`;
  const mot = `\\p{Lu}(?:\\p{Ll}|['’](?!${UNE_ANNONCE}))+(?:-(?!${UNE_ANNONCE})\\p{Lu}?[\\p{Ll}'’]+){0,8}`;
  const propres = new Set(rues.filter((r) => r.propre).map((r) => r.debut));
  /** Les noms qu'un loyer ou un numéro précède, laissés à la règle des noms. */
  const nommes: Plage[] = [];
  // Le morceau en cours, et sa première fin de ligne : cherchée une fois, pas depuis chaque ville d'une longue ligne.
  let [morceau, saut] = [-1, 0];
  const finsDeRue = new Set(rues.map((r) => r.fin));
  t = remplacer(
    t,
    new RegExp(
      `(?:(?<=(?:^|[\\n\\u2028,;|\\u00b7•])[ \\t\\u2029]{0,8})|(?<=(?:^|[^${LETTRE}])(?:à|a|au|en|in|nach|zu|de|from|to)[ \\t\\u2029]{1,8})|(?<![${LETTRE}])(?=(?:CH|F|D|B|L)-))(?:(?:CH|F|D|B|L)-)?(?!(?:19|20)\\d\\d\\b)\\d{4,5}(?:[ \\t]+${pasUnTitre}${mot}(?:[ \\t-]+${pasUnTitre}${mot})*|(?=[ \\t]{1,8}(?:$${devantUnTitre})))`,
      "gu",
    ),
    (m, ou, dans, la) => {
      if (/\d$/.test(m) && /^\s*$/.test(dans.slice(ou + m.length)) && !propres.has(la + dans.length - ou)) return null;
      // Le début de ce morceau n'est pas celui d'une ligne : une rue masquée finit là (« Rue du Lac 3⇥1450⇥Loué », « Rue du Lac 3⇥1450⇥Durand SA »),
      // ou la ville posée avec elle, où un nom suit un loyer ou un numéro (« Rue du Lac 3⇥1204 Genève⇥48291⇥Paul Durand »).
      const entre = fins.has(la - ou) ? dans.slice(0, ou) : null;
      if (morceau !== la - ou) [morceau, saut] = [la - ou, dans.search(/[\n\u2028]/)];
      const surLaLigne = entre !== null && (saut < 0 || saut >= ou);
      const colle = surLaLigne && /^\s*$/.test(entre);
      if (colle) {
        if (COMMENCE_PAR_UN_ETAT.test(m) || suit(ENTREPRISE_ICI, dans, ou)) return null;
        if (noms && (NOMBRE_ET_NOM.test(m) || (/^\d/.test(m) && suit(PUIS_UNE_FORME, dans, ou + m.length)))) {
          nommes.push([la, la + m.length]);
          return null;
        }
        // Le reste de son nom est derrière un autre blanc. Sur sa ligne, ou en un mot, la règle des noms les prend ensemble. À la ligne, elle
        // lit plusieurs mots sans celui-ci (« 1450⇥Genève », puis « Paul Durand ») : la ville se masque, et le nom se retient aussi entier.
        const suite = consignes ? SUITE_SUR_SA_LIGNE : SUITE_PARTOUT;
        suite.lastIndex = ou + m.length;
        if (attend(dans, [ou, ou + m.length])) return null;
        const reste = noms && /^\d/.test(m) ? suite.exec(dans) : null;
        if (reste) {
          nommes.push([la, la + suite.lastIndex - ou]);
          if (reste.groups?.seul !== undefined || !/[\n\r]/.test(reste[0])) return null;
        }
      }
      // Une rue juste derrière, sur la ligne : « 7731 Paul Durand Avenue de la Gare 53 », « 7731 Paul Durand 29, rue du Lac ».
      const puisUneRue = adresses.has(la + dans.length - ou) && RIEN_OU_UNE_FORME.test(dans.slice(ou + m.length));
      // Derrière la rue, c'est la place du code postal et de la ville. Derrière la ville, une virgule ou une fin de ligne ouvre autre chose :
      // « 1500 Nouveaux Clients » n'y est pas un nom à retenir.
      const rue = puisUneRue || colle || (finsDeRue.has(la - ou) && !/[\p{L}\p{N}]/u.test(dans.slice(0, ou)));
      villes.push({ debut: la, fin: la + m.length, rue, seul: true });
      return compter(jetonDe(table, surSaLigne(m, la), "ADRESSE"));
    },
  );

  // Le reste des téléphones répartis dans des cellules, quand l'adresse qui les suit a son jeton.
  t = remplacer(t, /[\s\S]+/g, (x, ou, _dans, la) => prendre(x, ou, la, enCellules(chiffres.slice(la, la + x.length)).map(([debut, fin]) => [debut, fin, "TELEPHONE"])));
  // Les numéros d'assuré seulement possibles (assures.ts) : ceux qui portent un blanc, dont la règle suivante ne prendrait que le premier
  // groupe, puis, après elle, ce qu'elle laisse (« dossier 1850578990094/2026 » est une référence).
  const possibles = (t: Morceau[], choix: (n: string) => boolean = () => true) =>
    remplacer(t, /[\s\S]+/g, (x, ou, _dans, la) => prendre(x, ou, la, avecAssures([], assuresDe(la, x.length).filter((n) => choix(x.slice(n.debut, n.fin))), true)));
  t = possibles(t, (n) => /\s/.test(n));
  // Les numéros annoncés (« n° client 4829173 », « dossier FR-2026-00123 », « réf. AB12345 ») : cinq chiffres au moins, ni
  // un montant (« facture 1250.00 € »), ni une date (« facture 24.12.2026 »), ni une quantité (« commande 150 pièces »). L'unité est
  // sur la même ligne, en minuscule si elle n'a qu'une lettre : « M. Durand » à la suite n'est pas des mètres. Puis toute suite d'au
  // moins sept chiffres qui n'est ni un téléphone (déjà masqué), ni une date, ni un horodatage, ni le début d'un UUID que rien n'annonce.
  // Les blancs qu'un motif relit en arrière sont bornés : depuis chaque signe d'une longue suite de lignes vides, il la relirait toute.
  const annonces = new RegExp(REFERENCE_ANNONCEE, "giu");
  t = remplacer(t, annonces, (m, ou, dans, la) => prendre(dans, ou, la, [[0, m.length, "NUMERO"]], annonces));
  // Puis dans `chiffres` : un mot qui touche un UUID annonce peut-être un numéro.
  if (uuids.length) t = surVoile(t, annonces, (m, ou, dans, la) => prendre(dans, ou, la, [[0, m.length, "NUMERO"]], annonces));
  t = possibles(t);
  const seuls = /(?<![\p{L}\p{N}./-])\d{7,}(?![\p{L}\p{N}])/gu;
  t = remplacer(t, seuls, (m, ou, dans, la) => (chiffres[la] === VOILE || /^1[5-9]\d{8}(?:\d{3})?$/.test(m) ? null : prendre(dans, ou, la, [[0, m.length, "NUMERO"]], seuls)));
  /** Où finit chaque adresse masquée, et chaque ligne, dans l'ordre : la dernière avant une place se trouve sans relire le texte. */
  const villesSeules = new Set(villes.filter((v) => v.seul).map((v) => v.fin));
  const bouts = [...fins, ...villesSeules].sort((a, b) => a - b);
  const sauts = [...lecture.texte.matchAll(/[\n\r\u2028]/g)].map((m) => m.index);
  const derriereUneAdresse = (la: number) => dernier(bouts, la) > dernier(sauts, la);
  /**
   * Une valeur lue à travers une fin de ligne ou une tabulation (« Mme Martin\nBianchini SA ») : ce que porte chaque ligne ou chaque cellule
   * se retient aussi seul, pour la suite de la tâche.
   *
   * Se retiennent : une entreprise, à sa forme juridique ; deux mots à majuscule dans la première cellule derrière une adresse, sur sa
   * ligne (« Rue du Lac 3⇥1204 Genève⇥Paul Durand ») ; un nom avec son titre, ou juste derrière lui ; et, derrière une adresse, le nom qui
   * ouvre la ligne d'après, quand il a la sienne (« …⇥1204 Genève⇥Mme Martin\nPaul Durand⇥Rue du Port 5 ») ou que le premier touche une
   * ville lue seule (« …, 3000 Berne - Paul Durand\nMarc Weber »), et celui qui suit un nom à titre fini en capitales
   * (« …⇥1204 Genève⇥Mme Claire BERNARD⇥Paul Durand »).
   *
   * Un de ces signes est demandé parce qu'un titre de colonne, une fonction ou un objet de courrier s'écrit aussi comme un nom (« Montant
   * TTC », « Responsable RH », « Demande de Devis ») : retenu, il se masquerait dans chaque question. C'est ce qui arrive à un libellé de
   * deux mots à majuscule dans la première cellule, que rien ne distingue d'un nom.
   *
   * Ils entrent dans la table à la fin, derrière ce que le texte montre.
   */
  const parCellule: [string, string][] = [];
  const retenir = (m: string, la: number) => {
    const cellules = [...m.matchAll(/[^\t\n\r]+/g)];
    const derriere = derriereUneAdresse(la);
    // Une adresse prend parfois le début du premier mot (« 1450\tPostFinance Noël Marchand ») : le nom qui le suit se retient sans lui.
    const entame = /\p{L}/u.test(lecture.texte[la - 1]);
    if (cellules.length < 2 && !entame) return;
    const bout = dernier(bouts, la);
    // Seul dans sa cellule (« 1450\tPostFinance\tNoël Marchand »), ce mot n'est pas un nom : la première est alors la suivante.
    const premiere = derriere ? cellules[entame && cellules.length > 1 && !/\S\s+\S/.test(cellules[0][0]) ? 1 : 0].index : -1;
    const sonAdresse = () => suit(PUIS_LA_SUITE, lecture.texte, la + m.length) && adresses.has(PUIS_LA_SUITE.lastIndex);
    const contreLaVille = () => villesSeules.has(bout) && CONTRE_LA_VILLE.test(lecture.texte.slice(Math.max(bout, la - 32), la));
    const suivante = derriere && PUIS_UNE_CELLULE.test(m) && (sonAdresse() || contreLaVille()) ? cellules.at(-1)!.index : -1;
    // « Mme Claire BERNARD » est entier dans sa cellule : la suivante porte un autre nom.
    const titre = SON_TITRE.test(cellules[0][0]) || suit(DERRIERE_UN_TITRE, lecture.texte, la);
    const seconde = derriere && titre && FERME_EN_CAPITALES.test(cellules[0][0]) ? cellules[1]?.index : -1;
    for (const { 0: x, index } of cellules) {
      const nom = x.replace(/^[\s&-]+/, "").trimEnd();
      const debut = la + index;
      if (UNE_ENTREPRISE.test(nom)) parCellule.push([nom, "ORGANISATION"]);
      else if (
        noms &&
        (index === premiere || index === suivante || index === seconde || SON_TITRE.test(nom) || suit(DERRIERE_UN_TITRE, lecture.texte, debut)) &&
        // « Fiduciaire O' », devant « Brianne SA » : la moitié d'un mot, que le contrôle de sortie prendrait pour un nom en clair.
        !/['’]$/.test(nom) &&
        !fixe(x)
      ) {
        const lus = nomsDeLaRue(lecture.texte, debut, debut + x.length);
        // « Claire BERNARD » se retient entier : « Claire » seul masquerait « claire ».
        for (const n of CAPITALES.test(nom) ? [nom.replace(SON_TITRE, "")] : lus) parCellule.push([n, "PERSONNE"]);
      }
    }
  };
  // L'adresse a pris le premier mot d'une entreprise qui finit à la ligne : elle se retient entière.
  for (const fin of bouts) {
    if (!suit(ENTREPRISE_A_LA_LIGNE, lecture.texte, fin)) continue;
    const mot = lecture.texte.slice(Math.max(fin - 80, 0), fin).match(MOT_PRIS)?.[0];
    if (mot) parCellule.push([`${mot}${lecture.texte.slice(fin, ENTREPRISE_A_LA_LIGNE.lastIndex)}`.replace(/\s+/g, " "), "ORGANISATION"]);
  }
  // Les entreprises à forme juridique (« Atelier Martin SARL », « ACME AG »). Un trait d'union entre deux mots à majuscule est dans
  // le mot : lu aussi comme une séparation, il doublerait les lectures à chacun d'eux. Dix mots au plus : depuis chacun d'une longue
  // suite, le motif la relirait toute.
  t = remplacer(
    t,
    new RegExp(`(?:${MOT_PROPRE}|\\p{Lu}{2,40})(?:(?:-*(?:${BLANC}|&)(?:${BLANC}|[&-])*|-+(?=\\p{Lu}{2})|(?<=\\p{Lu}{2})-+(?!\\p{Lu}{2}))(?:${MOT_PROPRE}|\\p{Lu}{2,40})){0,9}${BLANC}+${FORME_JURIDIQUE}`, "gu"),
    (m, _, _dans, la) => {
      retenir(m, la);
      return compter(jetonDe(table, telle(m, la), "ORGANISATION"));
    },
  );

  if (noms) {
    // Après un titre, devant un mot en capitales (« M. Martin CEO », « Claire BERNARD »), le nom ou le prénom a aussi son jeton, pour la
    // suite du texte ; sauf si le texte écrit aussi ce mot en minuscules (« claire »), hors de son adresse e-mail.
    const personne = (m: string, la: number): string => {
      retenir(m, la);
      const nom = surSaLigne(m, la);
      const jeton = jetonDe(table, nom, "PERSONNE");
      const seul = nom.replace(CAPITALES, "");
      const courant = new RegExp(`(?<![${LETTRE}])${echapper(seul.toLowerCase())}(?![${LETTRE}])`, "u");
      if (seul !== nom && !PAS_DES_NOMS.has(seul) && !t.some((x) => !x.jeton && courant.test(x.texte))) jetonDe(table, seul, "PERSONNE");
      return jeton;
    };
    // 3. Les noms propres : deux mots à majuscule ou plus (« Julie Martin »), puis un prénom seul après un mot qui
    //    l'annonce (« à Julie », « Bonjour Paul »). Masquer trop vaut mieux que masquer trop peu.
    t = remplacer(
      t,
      new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE_POINT}\\s{0,8})[\\p{L}'’-]{2,}(?:${SUITE_DU_NOM}{1,4}${LE_DERNIER}|${BLANC}+(?!(?:et|and|und|y|e|ou|or|de|du|des|le|la|les|est|a|chez|avec|pour)\\b)${PAS_UN_TITRE}[\\p{L}'’-]{2,})?`, "gu"),
      (m, _, _dans, la) => compter(personne(m, la)),
    );
    // Un mot courant en tête de phrase (« Taille M. Ensuite… ») n'est pas un nom.
    t = remplacer(t, new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE}\\s{1,8})(?:${EN_CAPITALES}|${MOT_PROPRE})${SUITE_DU_NOM}{0,4}${LE_DERNIER}`, "gu"), (m, _, _dans, la) =>
      PAS_DES_NOMS.has(m.split(/\s+/)[0]) ? null : compter(personne(m, la)),
    );
    // Dans les consignes, un nom tient sur une ligne (voir plus haut). Le jeton prend le texte tel qu'il est écrit, espaces et
    // retours à la ligne compris, pour que la table ne garde que ce qui est vraiment masqué.
    const ENTRE = `${consignes ? BLANC_DES_CONSIGNES : BLANC}+`;
    t = remplacer(t, new RegExp(`(?<![${LETTRE}])${MOT_PROPRE}(?:${ENTRE}${MOT_PROPRE})+`, "gu"), (m, _, _dans, la) => {
      // Derrière une adresse, la règle lit parfois plus loin que la ligne ou la cellule (« … - Paul Durand\nMarc Weber »).
      if (derriereUneAdresse(la)) retenir(m, la);
      const mots = [...m.matchAll(/\S+/g)];
      let i = 0;
      while (i < mots.length && PAS_DES_NOMS.has(mots[i][0])) i++;
      const reste = mots.length - i;
      if (reste === 0 || (reste === 1 && i === 0)) return null;
      const debut = mots[i].index ?? 0;
      if (fixe(m.slice(debut))) return null;
      return [[compter(jetonDe(table, m.slice(debut).replace(/\s+/g, " "), reste >= 2 ? "PERSONNE" : "PRENOM")), debut, m.length]];
    });
    t = remplacer(
      t,
      new RegExp(PRENOM_ANNONCE, "gu"),
      // « chez Paul'Hauptstrasse 7 » : l'apostrophe contre une rue masquée n'est pas du prénom.
      (m) => {
        const nu = m.replace(/['’]+$/, "");
        return PAS_DES_NOMS.has(nu) ? null : [[compter(jetonDe(table, nu, "PRENOM")), 0, nu.length]];
      },
    );
    // Un mot à majuscule seul contre une rue (« Livraison Rue du Marché 3 ») ou une ville qu'elle annonce est à l'adresse, faute d'un nom
    // de deux mots. Et ce qui se lirait comme un nom dans une rue (« Berne » dans « Route de Berne 34 ») se masque ailleurs comme une adresse.
    const etendues: { debut: number; fin: number }[] = [];
    t = contreUneRue(t, rues, dAvant, ENTRE, (debut, fin) => {
      etendues.push({ debut, fin });
      return jetonDe(table, surSaLigne(lecture.texte.slice(debut, fin), debut), "ADRESSE");
    });
    for (const { debut, fin } of [...rues, ...etendues]) for (const nom of nomsDeLaRue(lecture.texte, debut, fin, true)) jetonDe(table, nom, "ADRESSE");
    for (const ville of villes) for (const nom of nomsDeLaVille(lecture.texte, ville)) if (!fixe(nom)) jetonDe(table, nom, "ADRESSE");
    // La règle des noms lit parfois plus loin que la cellule (« Zoé Müller\nVu ») : le nom se retient aussi sans cette suite.
    for (const [debut, fin] of nommes) for (const nom of nomsDeLaRue(lecture.texte, debut, fin)) if (!fixe(nom)) jetonDe(table, nom, "PERSONNE");
  }
  for (const [nom, genre] of parCellule) jetonDe(table, nom, genre);

  // 4. Une valeur masquée une fois l'est partout, quelle que soit sa casse ou sa coupure de ligne (« Process Automation »
  //    dans un titre, « process automation » plus bas) : le contrôle de sortie (fuite) cherche les mêmes valeurs de la même façon.
  //    Quand une autre lecture suit, c'est elle qui le fait : un bout de nom masqué ici partout lui cacherait le nom entier. Un UUID
  //    entamé, lui, se prend entier dès celle-ci : la suivante n'en verrait plus que le reste.
  t = uuidEntiers(lecture, dite, relu ? t : masquerValeurs(t, Object.entries(table.jetons), compter), table, compter, uuids);
  return { texte: ecrire(lecture, t), masques };
}

/** Rend les vraies valeurs. `rendus` reçoit chacune de celles qui sont remises. */
export function reidentifier(texte: string, table: Table, rendus?: Set<string>): string {
  return texte.replace(JETON, (j) => {
    const v = table.jetons[j];
    if (v !== undefined) rendus?.add(v);
    return v ?? j;
  });
}
/** Dans une clé d'objet, les UUID seuls : tout autre jeton, qu'un JSON cité dans un message peut aussi y avoir, reste tel quel. */
export const reidentifierCle = (cle: string, table: Table, rendus?: Set<string>): string =>
  cle.replace(JETON, (j) => {
    const v = table.jetons[j];
    return v !== undefined && v.length <= 36 && v.replace(UN_UUID, "") === "" ? reidentifier(j, table, rendus) : j;
  });

/**
 * Pseudonymise, ou ré-identifie, toutes les chaînes d'un objet (les entrées d'un outil). `cle` traite ses clés : pour un
 * résultat d'outil, neutraliserJetons (une clé choisie par un tiers, « [COURRIEL_2] », ne passe pas pour un jeton) ; sans elle,
 * les clés restent telles quelles.
 */
export function transformer(v: unknown, f: (s: string) => string, cle?: (k: string) => string): unknown {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => transformer(x, f, cle));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [cle ? cle(k) : k, transformer(x, f, cle)]));
  return v;
}

/**
 * Une valeur de la table, ou connue, est-elle à cheval sur un UUID masqué de ces textes qui partent ? Rend son genre, ou null. Elle s'y lit
 * une fois l'UUID remis : la table a pu la retenir après lui.
 */
export function aChevalSurUuid(textes: string[], table: Table, connus: Connu[]): string | null {
  const uuids = new Map(Object.entries(table.jetons).filter(([, v]) => v.replace(UN_UUID, "") === ""));
  const genres = new Map([...connus.map((c): [string, string] => [composer(c.valeur ?? ""), c.genre]), ...Object.entries(table.jetons).map(([j, v]): [string, string] => [v, j])]);
  const valeurs = debordantes([...uuids.values()], [...genres.keys()]);
  if (!valeurs.length) return null;
  for (const t of new Set(textes)) {
    const remis = t.replace(JETON, (j) => uuids.get(j) ?? j);
    if (remis === t) continue;
    for (const sens of ["sure", "echappements", "barres"] as const) {
      if (sens !== "sure" && !t.includes("\\")) continue;
      const lu = aChercher(lire(remis, sens)).texte;
      const places = lesUuid(lu);
      if (aCheval(lu, places, valeurs).length) return genres.get(valeurs.find((v) => aCheval(lu, places, [v]).length) ?? "") ?? null;
    }
  }
  return null;
}

/**
 * Le dernier contrôle avant la sortie : aucune valeur de la table ni aucune valeur connue ne doit apparaître en clair
 * dans ce qui part. Rend la première fuite trouvée (son genre, jamais sa valeur), ou null. `textes` : les textes qui partent, un
 * par un, relus des deux façons (une barre peut n'échapper rien).
 */
export function fuite(sortantBrut: string, table: Table, connus: Connu[], textes: string[] = []): string | null {
  const valeurs = [...Object.entries(table.jetons).map(([j, v]) => ({ v, g: j })), ...connus.map((c) => ({ v: composer(c.valeur), g: c.genre }))];
  // Le prénom seul d'une personne connue compte aussi.
  for (const c of connus) if (c.genre === "personne" || c.genre === "titulaire") valeurs.push({ v: composer(c.valeur).trim().split(/\s+/)[0], g: c.genre });
  // Les échappements JSON (« \\n », « \\" », « \\u00e9 », imbriqués) ne doivent pas cacher un nom collé à eux ou écrit avec eux.
  // Un jeton posé par le sas n'est jamais une fuite : « [LIEN_1] » ne trahit pas « Lien Nguyen ».
  const lu = sortantBrut.replace(/(?<!\\)\\+u([\da-fA-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))).replace(/(?<!\\)\\+[nrt"/]/g, " ");
  const lus = textes.filter((t) => t.includes("\\")).flatMap((t) => (["echappements", "barres"] as const).map((sens) => aChercher(lire(t, sens)).texte));
  // Entre deux textes, un signe qui n'est ni un blanc ni une lettre : la fin de l'un et le début de l'autre ne font pas une valeur.
  const joindre = (l: string[]) => l.join("\u0000").replace(JETON, " ");
  const sortant = joindre([composer(lu), ...lus]);
  // Une valeur qui porte une barre se cherche aussi telle quelle, à chaque niveau d'échappement.
  const barres = valeurs.some(({ v }) => v?.includes("\\")) ? joindre(textes.flatMap((t) => niveaux(t).map((l) => composer(l.texte)))) : "";
  const mots = motsDe([sortant, barres]);
  for (const { v, g } of valeurs) {
    if (!v || !assezLongue(v) || absente(v, mots)) continue;
    if (motifDe(v).test(sortant) || (v.includes("\\") && motifDe(v).test(barres))) return g;
  }
  return null;
}
