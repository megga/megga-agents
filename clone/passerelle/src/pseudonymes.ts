// Le sas de pseudonymisation (docs/clone-agent/12-confidentialite.md, « Le sas »).
//
// Avant un modèle extérieur, chaque donnée qui identifie devient un jeton typé, stable pour la tâche seulement :
// [TITULAIRE] (et [PRENOM_TITULAIRE] pour son prénom seul), [PERSONNE_1] (et [PRENOM_1] pour son prénom seul), [COURRIEL_1], [TELEPHONE_1], [ADRESSE_1],
// [ORGANISATION_1], [NUMERO_1] (un numéro de client, de dossier, de contrat), [LIEN_1] (une adresse web), [VALEUR_1] (une
// valeur entière d'une liste fermée d'outil tiers, listes.ts).
// La table des jetons voyage dans le fil de la tâche, que l'instance garde chiffré ; elle ne sort jamais vers un
// fournisseur. Au retour, chaque jeton reprend sa vraie valeur.
//
// Les valeurs connues de l'instance, celles du détecteur d'entités maison (detecteur.ts, lot C3.3), des formats (courriels,
// téléphones, adresses, codes postaux, liens, numéros) et des règles sur les noms propres et les entreprises.

import type { Connu } from "../../commun/modele";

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
 * d'un contact.
 */
const A_COMPOSER = /\P{M}\p{M}+|[\u1100-\u11ff]+/gu;
export const composer = (s: string): string => s.replace(A_COMPOSER, (x) => x.normalize("NFC"));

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

/** `l`, où ce que prend `motif` se lit `par` (null : tel quel). */
function relire(l: Lecture, motif: RegExp, par: (m: RegExpMatchArray) => string | null): Lecture {
  if (l.texte.search(motif) < 0) return l;
  const ou: number[] = [];
  let texte = "";
  let i = 0;
  const garder = (fin: number) => {
    texte += l.texte.slice(i, fin);
    for (; i < fin; i++) ou.push(place(l, i));
  };
  for (const m of l.texte.matchAll(motif)) {
    const lu = par(m);
    if (lu === null) continue;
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
const compose = (l: Lecture) => relire(l, A_COMPOSER, (m) => m[0].normalize("NFC"));
/** Les lectures d'un texte qui peut porter du JSON, entier ou coupé : tel qu'il est écrit, puis un niveau d'échappement ôté à la fois. */
function niveaux(ecrit: Lecture, oter: (l: Lecture, avant?: Lecture) => Lecture = (l) => relire(l, ECHAPPEMENT, signe)): Lecture[] {
  const lus = [ecrit];
  while (lus.length <= NIVEAUX_JSON && lus.at(-1)!.texte.includes("\\")) lus.push(oter(lus.at(-1)!, lus.at(-2)));
  return lus;
}

/** Un texte tel qu'il se lit, sans les échappements du JSON qu'il porte. */
export const lisible = (texte: string): string => niveaux({ brut: texte, texte }).at(-1)!.texte;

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

/** Un échappement qui peut être une vraie barre suivie d'une lettre, ou deux vraies barres. */
const EN_DOUTE = /^\\(?:[\\bfnrt]$|u[a-f])/i;

/**
 * Les lectures d'un texte que le détecteur a lu : ses échappements ôtés là où il porte du JSON seulement (« {"a":"CORP\\\\nathan"} »
 * dit « CORP\\nathan », comme la même phrase hors d'un JSON), puis partout.
 */
export function lectures(texte: string): string[] {
  const sure = niveaux(compose({ brut: texte, texte }), (x, avant) => {
    const json = parmi([...(avant ? [] : jsonValide(texte)), ...chaines(avant ?? x, !!avant)]);
    return relire(x, ECHAPPEMENT, (m) => (EN_DOUTE.test(m[0]) && !json(place(x, m.index!)) ? null : signe(m)));
  });
  return [...new Set([composer(sure.at(-1)!.texte), composer(lisible(texte))])];
}
/** Une valeur dite par le modèle, telle quelle puis sans les échappements qu'il a pu recopier. */
export const formes = (valeur: string): string[] => [...new Set(niveaux({ brut: valeur, texte: valeur }).map((l) => composer(l.texte)))];

/** Ce qui fait d'une barre une vraie barre : les valeurs qui en portent une, celles qu'une barre peut entamer, les adresses e-mail. */
interface Reperes {
  entieres: RegExp[];
  debuts: Map<string, RegExp[]>;
  courriels: Set<string>;
}
function reperer(valeurs: string[]): Reperes {
  const r: Reperes = { entieres: [], debuts: new Map(), courriels: new Set() };
  for (const x of new Set(valeurs)) {
    const v = composer(x).trim();
    if (v.length < 3) continue;
    if (v.includes("@")) r.courriels.add(sansCasse(v));
    if (v.includes("\\")) r.entieres.push(motifDe(v));
    const cle = v.slice(0, 2).toLowerCase();
    if (/^[bfnrtu]/.test(cle)) r.debuts.set(cle, [...(r.debuts.get(cle) ?? []), new RegExp(motifDe(v, "").source, "iuy")]);
  }
  return r;
}

/**
 * Une barre peut n'échapper rien (« CORP\\nathan », « C:\\Users\\nathan ») : lue comme un échappement, elle prendrait la première
 * lettre du mot. Les places de ces barres dans `x` : devant une valeur connue, dans une valeur qui en porte, et entre un mot et une
 * adresse e-mail (« AzureAD\\thomas@… ») hors d'une chaîne d'un JSON ; après une virgule (« Bonjour,\\nthomas@… »), c'est une fin de
 * ligne. Jamais dans du JSON valide, où l'échappement ne fait pas de doute.
 */
function vraiesBarres(x: Lecture, avant: Lecture | undefined, reperes: () => Reperes): Set<number> {
  const { texte } = x;
  const certain = parmi(avant ? [] : jsonValide(x.brut));
  const ici: number[] = [];
  for (const m of texte.matchAll(ECHAPPEMENT)) if (EN_DOUTE.test(m[0]) && !certain(place(x, m.index))) ici.push(m.index);
  if (!ici.length) return new Set();
  const { entieres, debuts, courriels } = reperes();
  const dans = parmi(entieres.flatMap((motif) => [...texte.matchAll(motif)].map((m): Plage => [m.index, m.index + m[0].length])));
  const chaine = parmi(chaines(avant ?? x, !!avant));
  const la = (motif: RegExp, i: number) => {
    motif.lastIndex = i;
    return motif.exec(texte);
  };
  const adresse = /(?:[bf]|(?<=(?:[\p{L}\p{N}_-]|(?<!\p{L})\p{Lu}:)\\)[nrt])([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,})/uy;
  return new Set(
    ici.filter((i) => {
      if (texte[i + 1] === "\\") return dans(i) && !chaine(place(x, i));
      if (dans(i) || debuts.get(texte.slice(i + 1, i + 3).toLowerCase())?.some((motif) => la(motif, i + 1))) return true;
      const m = la(adresse, i + 1);
      return !!m && !courriels.has(sansCasse(m[1])) && !chaine(place(x, i));
    }),
  );
}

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
const GARDES: Record<string, string> = { "\n": "\u2028", "\r": "\u2028", "\t": "\u2029" };
const BLANC = "[^\\S\\u2028\\u2029]";

/** Le texte que le sas lit. `valeurs` : celles qu'il connaît. `message` : ses fins de ligne et tabulations échappées sont gardées. */
function lireTexte(brut: string, valeurs: () => string[], message = false): Lecture {
  let r: Reperes | undefined;
  const l = niveaux(compose({ brut, texte: brut }), (x, avant) => {
    const barres = vraiesBarres(x, avant, () => (r ??= reperer(valeurs())));
    return relire(x, ECHAPPEMENT, (m) => {
      if (barres.has(m.index!)) return null;
      const lu = signe(m);
      return message ? (GARDES[lu] ?? lu) : lu;
    });
  }).at(-1)!;
  return serrer(compose(l));
}

/** neutraliserJetons sur un texte qui peut porter du JSON : un jeton écrit par ses codes (« \\u005bCOURRIEL_2] ») n'en est pas un non plus. */
function neutraliserLu(texte: string): string {
  const brut = neutraliserJetons(texte);
  const l = niveaux({ brut, texte: brut }).at(-1)!;
  let t = "";
  let i = 0;
  for (const m of l.texte.matchAll(JETON)) {
    const fin = m.index + m[0].length;
    t += `${brut.slice(i, place(l, m.index))}(${brut.slice(place(l, m.index + 1), place(l, fin - 1))})`;
    i = place(l, fin);
  }
  return t + brut.slice(i);
}

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Le comparateur, créé une fois : localeCompare avec une langue et des options en crée un à chaque appel (vingt fois plus
// lent), pour le même verdict.
const COLLATEUR = new Intl.Collator("fr", { sensitivity: "base" });
const pareil = (a: string, b: string) => COLLATEUR.compare(a, b) === 0;
/** Sans la casse de A à Z, et elle seule : `toLowerCase` et le drapeau « i » rapprochent aussi des lettres d'autres écritures. */
const sansCasse = (s: string) => s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
/** Un lien écrit sans protocole (« exemple.fr/dossier »), quel que soit le genre que le détecteur lui donne. */
const LIEN_NU = /(?<![^\s/])(?=[^\s/]*\/)[^\s/]*?[\p{L}\p{N}]{2}\.[\p{L}\p{N}]/u;
/** Un domaine, une adresse ou un pseudo (« exemple.fr », « julie92 ») : une référence, jamais un nom. */
const REFERENCE = /@|[\p{L}\p{N}]{2}\.[\p{L}\p{N}]|^(?=\S*\d)\S+$/u;
/**
 * Deux valeurs d'un genre sont-elles la même, donc un seul jeton, qui rend la première au retour ? Un nom se reconnaît sans sa
 * casse ni ses accents, comme une organisation, une adresse postale ou un téléphone. Une adresse e-mail, un numéro ou une autre
 * référence, sans sa casse : le titulaire tape « ab12345 » et le mail dit « AB12345 », le modèle doit y voir la même ; à un
 * accent près, c'en est une autre. Le chemin d'un lien distingue aussi la casse.
 */
const memeValeur = (a: string, b: string, genre: string): boolean =>
  genre === "COURRIEL"
    ? sansCasse(a) === sansCasse(b)
    : genre === "LIEN" || LIEN_NU.test(a) || LIEN_NU.test(b)
      ? a === b
      : genre === "NUMERO" || REFERENCE.test(a) || REFERENCE.test(b)
        ? sansCasse(a) === sansCasse(b)
        : pareil(a, b);

/** Un jeton d'une valeur de liste fermée (listes.ts) : lié à sa valeur au signe près, jamais repris par un autre texte. */
const estJetonValeur = (j: string) => j.startsWith("[VALEUR_");

/**
 * Le jeton d'une valeur : celui qu'elle a déjà dans la table, ou un nouveau. Jamais un jeton [VALEUR_n] : « Camille » d'un
 * message reste le titulaire, même si une liste porte « Camille ».
 */
function jetonDe(table: Table, valeur: string, genre: string): string {
  for (const [j, v] of Object.entries(table.jetons)) if (!estJetonValeur(j) && (genre === "TITULAIRE" || j.startsWith(`[${genre}`)) && memeValeur(v, valeur, genre)) return j;
  if (genre === "TITULAIRE") {
    table.jetons["[TITULAIRE]"] ??= valeur;
    return "[TITULAIRE]";
  }
  // [PERSONNE_n] et [PRENOM_n] vont ensemble (le prénom seul d'une personne connue porte son numéro) : aucun des deux ne prend
  // un numéro que l'autre a déjà, sinon un prénom en remplacerait un autre dans la table.
  const autre = genre === "PERSONNE" ? "PRENOM" : genre === "PRENOM" ? "PERSONNE" : null;
  let n = (table.compteurs[genre] ?? 0) + 1;
  while (table.jetons[`[${genre}_${n}]`] !== undefined || (autre && table.jetons[`[${autre}_${n}]`] !== undefined)) n++;
  table.compteurs[genre] = n;
  const j = `[${genre}_${n}]`;
  table.jetons[j] = valeur;
  return j;
}

/** Le texte porte-t-il la forme d'un jeton neutralisé (« (COURRIEL_1) ») ? Un modèle qui lui remettrait ses crochets écrirait un vrai jeton. */
export const porteJetonNeutre = (s: string): boolean => JETON_NEUTRE.test(s);

/**
 * Les jetons des valeurs entières d'une liste fermée d'outil tiers (listes.ts), liés chacun à une seule valeur, au signe près
 * (jamais `pareil`) : le retour rend exactement la valeur de la liste. Une valeur que la table porte déjà telle quelle reprend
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
 * (rien n'est masqué). `dans` : le morceau, `ou` : la place dans le morceau, `place` : celle dans la lecture.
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
/** Les morceaux d'une lecture, écrits : ses jetons, et le texte qui reste signe pour signe. */
const ecrire = (l: Lecture, m: Morceau[]) => m.map((x) => (x.jeton ? x.texte : l.brut.slice(place(l, x.ou), place(l, x.ou + x.texte.length)))).join("");

/** Au-delà, une valeur (une liste de mille noms, une ligne chacun) ne tient pas dans un motif : elle se reconnaît à son début. */
const VALEUR_LONGUE = 4000;
/** Le motif d'une valeur entière, quelle que soit sa casse ou sa coupure de ligne ; une valeur de blancs n'est nulle part. `avant` : ce qui la précède. */
export const motifDe = (valeur: string, avant = `(?<![${LETTRE}])`) => {
  const v = composer(valeur).trim();
  const longue = v.length > VALEUR_LONGUE;
  return new RegExp(`${avant}${echapper(longue ? [...v.slice(0, VALEUR_LONGUE)].slice(0, -1).join("") : v).replace(/\s+/g, "\\s+") || "(?!)"}${longue ? "" : `(?![${LETTRE}])`}`, "giu");
};

/**
 * L'étape 4 du sas, seule : chaque valeur de `entrees` devient son jeton, hors des jetons déjà posés, quelle que soit sa casse ou
 * sa coupure de ligne. Les plus longues d'abord ; à longueur égale, un [VALEUR_n] après les autres jetons. Une valeur très longue
 * n'est masquée que là où sa forme la montre ; ailleurs, le contrôle de sortie la voit.
 */
function masquerValeurs(l: Morceau[], entrees: [string, string][], compter: (j: string) => string): Morceau[] {
  const ordre = [...entrees].sort((a, b) => b[1].length - a[1].length || Number(estJetonValeur(a[0])) - Number(estJetonValeur(b[0])));
  for (const [j, v] of ordre) if (v && v.length >= 3 && v.length <= VALEUR_LONGUE) l = remplacer(l, motifDe(v), () => compter(j));
  return l;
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

/**
 * Chaque valeur de `entrees` devient son jeton dans un texte déjà passé par le sas, qui peut porter du JSON. Pour des jetons
 * posés après coup (les listes, jugées après les messages) : le contrôle de sortie les cherche ensuite partout.
 */
export function masquerValeursLues(texte: string, entrees: [string, string][]): Resultat {
  let masques = 0;
  const compter = (j: string) => {
    masques++;
    return j;
  };
  const l = lireTexte(texte, () => entrees.map(([, v]) => v));
  return { texte: ecrire(l, masquerValeurs(morceaux(l), entrees, compter)), masques };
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
    if ((c.genre === "personne" || c.genre === "titulaire") && mots.length > 1 && mots[0].length > 2) {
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
    return pareil((table.jetons[j] ??= v.valeur), v.valeur) ? j : jetonDe(table, v.valeur, "PRENOM");
  }
  // Le prénom seul du titulaire a son propre jeton, qui rend le prénom : [TITULAIRE] reste son nom entier. Vu avant lui
  // (une description d'outil, un message qui ne porte que le prénom), il fixerait sinon [TITULAIRE] au prénom pour toute
  // la tâche ; et un homonyme (« Pierre Martin ») ne reçoit jamais le nom de famille du titulaire au retour.
  if (v.genre === "TITULAIRE" && v.prenomDe) {
    table.jetons["[PRENOM_TITULAIRE]"] = v.valeur;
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

// Un mot à majuscule, dans tout alphabet (« Γιώργος »), composé compris (« Anne-Sophie »).
const MOT_PROPRE = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}?[\\p{Ll}'’]+){0,8}";
// Un titre qui annonce un nom : suivi d'un mot à majuscule (« Dr Martin », « Me Dupont ») ; abrégé avec un point, il
// annonce un nom même écrit sans majuscule (« dr. martin dupont »). Sans point, « M » ou « Me » sont trop courants.
// « M. » ne précède qu'un mot à majuscule : en fin de phrase (« Taille M. Ensuite… »), il n'annonce rien d'autre.
const TITRE = "(?:[Dd]r|[Dd]octeur|[Pp]rof|[Mm]onsieur|[Mm]adame|[Mm]ademoiselle|M\\.|Mme|Mlle|Me|Mr|Mrs|Ms|Herr|Frau)";
const TITRE_POINT = "(?:[Dd]r|[Pp]rof|Mme|Mlle|Me|Mr|Mrs|Ms|Sr|Sra)\\.";
// Une date (jj-mm-aaaa, jj.mm.aaaa) n'est jamais le début d'un téléphone.
const DATE = /^\d{1,2}[-./]\d{1,2}[-./]\d{4}(?!\d)/;

/** Un téléphone, séparé par des espaces, des points ou des tirets ; « (415) 555-0134 » aussi. */
const TELEPHONE = "(?:(?:\\+\\d{1,3}|0)[\\s.-]?\\d(?:[\\s.-]?\\d){7,11}|\\(\\d{2,4}\\)[\\s.-]?\\d(?:[\\s.-]?\\d){6,9})(?![^\\W_])";
/** Un numéro et sa voie (« 12 bis, rue »). */
const VOIE = "\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+(?:rue|avenue|av\\.|boulevard|bd|chemin|ch\\.|route|impasse|place|all[ée]e|quai)\\s+";
/** Ce qui annonce un numéro (« dossier », « réf. »). */
const ANNONCE = "(?:\\bn[°º]|\\bno\\.?|\\bnum[ée]ro|\\br[ée]f(?:[ée]rence)?\\.?|\\bdossier|\\bcontrat|\\bclient|\\bfacture|\\bcommande|\\bticket|\\bcompte|\\bpolice|#)";
const FORME_JURIDIQUE = "(?:SA|SARL|SAS|SASU|EURL|SNC|S[àa]rl|GmbH|AG|Ltd|Inc|LLC|SpA|Srl|BV|NV)(?![\\p{L}\\p{N}])";
/**
 * Le champ qui suit un lien collé à lui (« https://…,+41 79… », une ligne d'un tableau exporté) : ce qu'une autre règle masque, et que
 * le lien couperait à son premier blanc. « 0. » n'ouvre pas un téléphone : une carte en ligne a de telles coordonnées.
 */
const CHAMP = new RegExp(
  `[\\p{L}\\p{N}._%+-]{1,64}@|(?!0\\.)${TELEPHONE}|${VOIE}|(?:(?:CH|F|D|B|L)-)?\\d{4,5}[ \\t]+\\p{Lu}\\p{Ll}|(?:${ANNONCE.replaceAll("\\b", "")})\\s` +
    `|${MOT_PROPRE}\\s+\\p{Lu}|(?:M\\.|${TITRE_POINT})\\s+\\p{L}|\\p{Lu}{2,40}\\s+${FORME_JURIDIQUE}`,
  "uy",
);
/** La fin d'un domaine écrite avec une majuscule (« …@exemple.co.Uk ») ; « .Il » ou « .Merci » ouvrent la phrase suivante. */
const FIN_DE_DOMAINE = "\\.(?:(?!(?:Je|Tu|Il|On|Le|La|Un|Ce|Se|Me|Te|Ne|De|Du|Au|En|Et|Ou|Si|Ma|Ta|Sa|Re|Hi)(?![\\p{L}\\p{N}]))\\p{Lu}\\p{Ll}|Com|Net|Org|Edu|Gov|Info)(?![\\p{L}\\p{N}-])";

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

/** Une valeur ramenée à sa forme de comparaison avec `fixes` : espaces ramassés, bords ôtés. */
const ramasser = (s: string) => s.replace(/\s+/g, " ").trim();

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
  return masquer(serrer(compose({ brut, texte: brut })), (s) => s, table, connus, consignes, fixes, noms);
}

/**
 * pseudonymiser sur un texte qui peut porter du JSON sans en être (un résultat tiers dans son enveloppe, une réponse coupée, un
 * message qui en cite) : il se lit sans ses échappements. Lu échappé, le « n » d'un « \\n » se collerait au mot qui le suit : un
 * lien, un nom, un téléphone en début de ligne ne se verraient pas. `message` : un texte que le modèle peut avoir à recopier tel
 * quel (« {"titre":"Contrat\\nAlpha"} ») : un nom trouvé par sa forme n'y passe pas une fin de ligne échappée, que le retour ne
 * rendrait pas.
 */
export function pseudonymiserLu(texte: string, table: Table, connus: Connu[], consignes = false, fixes?: ReadonlySet<string>, message = false): Resultat {
  const brut = neutraliserLu(texte);
  const [jetons, compteurs] = [{ ...table.jetons }, { ...table.compteurs }];
  const deja = [...connus.map((c) => c.valeur ?? ""), ...valeursConnues(connus).map((v) => v.valeur), ...Object.values(jetons)];
  const lire = (valeurs: string[]) => lireTexte(brut, () => valeurs, message);
  const lecture = lire(deja);
  const r = masquer(lecture, lisible, table, connus, consignes, fixes, true);
  // Une valeur trouvée ici peut aussi y suivre une barre : le texte se relit alors en la connaissant, avec la table du départ.
  const neuves = Object.entries(table.jetons).flatMap(([j, v]) => (j in jetons ? [] : [v]));
  if (!neuves.some((v) => /^[bfnrtu]|\\/i.test(v))) return r;
  const seconde = lire([...deja, ...neuves]);
  if (seconde.texte === lecture.texte) return r;
  Object.assign(table, { jetons, compteurs });
  return masquer(seconde, lisible, table, connus, consignes, fixes, true);
}

/** Le sas sur une lecture. `lire` : ce que dit un morceau du texte tel qu'il est écrit (ses échappements ôtés, ou lui-même). */
function masquer(lecture: Lecture, lire: (s: string) => string, table: Table, connus: Connu[], consignes: boolean, fixes: ReadonlySet<string> | undefined, noms: boolean): Resultat {
  let masques = 0;
  const compter = (j: string) => {
    masques++;
    return j;
  };
  // Ce que la règle des mots à majuscule prendrait : une valeur fixe entière, ou des valeurs fixes une par ligne. Jamais un
  // jeton : une valeur fixe n'entre pas dans la table, l'étape 4 et le contrôle de sortie (fuite) ne la cherchent pas.
  const fixe = (m: string) => !!fixes?.size && m.split("\n").every((l) => fixes.has(l) && ramasser(l) === l);
  let t: Morceau[] = morceaux(lecture);
  // Une valeur prise dans le texte garde ses blancs : la lecture les a raccourcis, ou remplacés par ses propres séparateurs.
  const ecrite = (la: number, fin: number) => lire(lecture.brut.slice(place(lecture, la), place(lecture, fin)));
  const telle = (m: string, la: number) => (/\s{8}|[\u2028\u2029]/.test(m) ? ecrite(la, la + m.length) : m);

  // 1. Les liens d'abord : leur chemin dit souvent qui (un profil, un dossier partagé), et une adresse e-mail ou un téléphone
  // qu'il porte ne doit pas le couper. « www. » au milieu d'un mot ou d'une adresse e-mail n'en ouvre pas un. Une adresse Google
  // aussi sans protocole, quel que soit son sous-domaine (« docs.google.com/… », « sheets.google.com/… »,
  // « script.google.com/… », bloc G du plan 29), cherchée seulement au début d'un mot pointé : une longue suite « a.a.a… »
  // reste lue en un passage. Sa ponctuation finale reste dehors, comme l'italique qui l'entoure (« _https://…_ »). Il s'arrête à
  // une entité HTML (« &gt; », « &nbsp; »), au champ voisin que masque une autre règle (« …/u,julie@… »), et à un échappement resté
  // dans le texte, pas à une autre barre (« …/julie\\_martin »). Une barre droite le ferme quand un chevron ou une autre l'a ouvert
  // (« <https://…|Julie> », une case de tableau) ; elle est à lui sinon (« ?noms=dupont|durand »). Son jeton garde ses accents
  // comme ils sont écrits.
  let suites: Map<string, string[]> | undefined;
  /**
   * Un autre champ commence-t-il là ? Une valeur connue de plusieurs mots en est un : le lien, qui finit à un blanc, n'en a pris que
   * le premier (`mot`).
   */
  const champ = (texte: string, i: number, mot: string): boolean => {
    CHAMP.lastIndex = i;
    if (CHAMP.test(texte)) return true;
    if (!suites) {
      suites = new Map();
      for (const x of new Set([...connus.map((c) => c.valeur ?? ""), ...Object.values(table.jetons)])) {
        const [cle, suite] = composer(x).trim().toLowerCase().split(/\s+/, 2);
        if (suite) suites.set(cle, [...(suites.get(cle) ?? []), x]);
      }
    }
    return !!suites.get(mot.toLowerCase())?.some((v) => new RegExp(motifDe(v).source, "iuy").test(texte.slice(i, i + 2 * v.length + 1)));
  };
  const DEBUT_LIEN = "(?:https?://|www\\.(?<![a-z\\d]www\\.)(?<![\\p{L}\\p{N}._%+-]@[\\p{L}\\p{N}.-]{0,64}www\\.)|(?<![\\w-]|[\\w-]\\.|[\\w.%+-]@)(?:[\\w-]+\\.)*google\\.com/)";
  const SUITE_LIEN = "[^\\s<>\"')\\]\\\\|&]|\\\\+(?![\\\\\"/bfnrtu])|&(?!(?:[lg]t|quot|apos|nbsp|#\\w{2,6});)";
  for (const motif of [`(?<=[<|][ \\t]{0,8}|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN})+`, `(?<![<|][ \\t]{0,8}|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN}|\\|)+`]) {
    const lien = new RegExp(motif, "giu");
    t = remplacer(t, lien, (m, ou, dans, la) => {
      let l = m;
      for (const x of m.matchAll(/[,;|·•]/g)) {
        if (!champ(dans, ou + x.index + 1, m.slice(x.index + 1, x.index + 80))) continue;
        l = m.slice(0, x.index);
        lien.lastIndex = ou + x.index;
        break;
      }
      const fin = l.length - (l.match(dans[ou - 1] === "_" ? /[.,;:!?_|·•]+$/ : /[.,;:!?|·•]+$/)?.[0].length ?? 0);
      return [[compter(jetonDe(table, ecrite(la, la + fin), "LIEN")), 0, fin]];
    });
  }
  //    Puis les courriels et les téléphones, connus ou non : un prénom ne doit pas être remplacé au milieu d'une adresse
  //    (« julie.martin@… »).
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "").trim();
    if ((c.genre !== "courriel" && c.genre !== "telephone") || valeur.length < 3) continue;
    const genre = GENRE_CONNU[c.genre];
    // Le début d'une adresse plus longue (« …@exemple.co » dans « …@exemple.co.uk ») en est une autre, laissée au motif général.
    // Une majuscule (« …@exemple.fr.Julie ») ou une seconde adresse collée ouvrent autre chose : l'adresse connue s'arrête là.
    const suite = c.genre === "courriel" ? `|(?-i:[.-][\\p{Ll}\\p{N}]|${FIN_DE_DOMAINE})(?![${LETTRE}._%+-]*@)` : "";
    const motif = new RegExp(`(?<![${LETTRE}._%+-])${echapper(valeur)}(?![${LETTRE}]${suite})`, "giu");
    t = remplacer(t, motif, (m) => (memeValeur(m, valeur, genre) ? compter(jetonDe(table, valeur, genre)) : null));
  }
  // Sans « @ », aucune adresse : le motif n'est pas lancé (il relit chaque mot depuis chacune de ses lettres). Le tiret ou le point qui
  // la précède (« -paul@… ») est au texte. Des mots à majuscule collés après une adresse en minuscules (« …@exemple.fr.Merci ») sont
  // ceux de la phrase suivante ; un mot tout en capitales est la fin de l'adresse (« …@exemple.com.BR »). Une seconde adresse collée
  // à la première (« …@exemple.fr.julie@… ») commence après son dernier point.
  if (lecture.texte.includes("@")) {
    const adresse = /[\p{L}\p{N}_][\p{L}\p{N}._%+-]*@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
    const seule = new RegExp(`^[^@]+@[\\p{Ll}\\p{N}.-]+\\.\\p{Ll}{2,}(?:${FIN_DE_DOMAINE})?(?=(?:\\.\\p{Lu}(?:\\p{Ll}[\\p{L}\\p{N}-]*)?)*$)`, "u");
    t = remplacer(t, adresse, (m, ou, dans) => {
      const collee = dans[ou + m.length] === "@" ? m.match(/^[^@]+@.+\.\p{L}{2,}(?=\.\p{L}+$)/u) : null;
      const a = (collee ?? m.match(seule))?.[0] ?? m;
      if (a.length < m.length) adresse.lastIndex = ou + a.length + 1;
      return [[compter(jetonDe(table, a, "COURRIEL")), 0, a.length]];
    });
  }
  // Les téléphones. Un morceau qui commence par une date garde la date, et la suite est cherchée à nouveau (« le 05-11-2026 06 12 34 56 78 »).
  t = remplacer(t, /[\s\S]+/g, (x, _, _dans, la) => {
    const tel = new RegExp(`(?<![^\\W_]|\\+)${TELEPHONE}`, "g");
    const poses: Pose[] = [];
    for (let m = tel.exec(x); m; m = tel.exec(x)) {
      const d = m[0].match(DATE);
      // La date reste ; la recherche reprend juste après elle.
      if (d) tel.lastIndex = m.index + d[0].length;
      else poses.push([compter(jetonDe(table, telle(m[0], la + m.index), "TELEPHONE")), m.index, m.index + m[0].length]);
    }
    return poses;
  });

  // 2. Les autres valeurs connues de l'instance, les plus longues d'abord ; et le prénom seul d'une personne connue.
  for (const v of valeursConnues(connus)) {
    // Une valeur connue est trouvée même coupée par une ligne (« Claire\nBernard ») : sinon son prénom seul serait masqué.
    t = remplacer(t, motifDe(v.valeur), (m) => compter(jetonConnu(table, v, m)));
  }

  // Les adresses postales, sans le guillemet qui ferme une chaîne JSON.
  t = remplacer(
    t,
    new RegExp(`(?<![${LETTRE}])${VOIE}(?:[^\\n\\u2028\\u2029,.;"]|"(?!\\s{0,8}(?:[,:}\\]]|$))){2,60}`, "giu"),
    (m, _, _dans, la) => compter(jetonDe(table, telle(m, la), "ADRESSE")),
  );

  // Un code postal et sa ville (« à 69003 Lyon », « CH-1003 Lausanne », en début de ligne ou de champ), sur une
  // même ligne ; jamais une année (« 2026 Paris »), ni un nombre au milieu d'une phrase (« 1500 Kunden », « 12500 Euros »).
  t = remplacer(
    t,
    new RegExp(
      `(?:(?<=(?:^|[\\n\\u2028,;|])[ \\t\\u2029]{0,8})|(?<=(?:^|[^${LETTRE}])(?:à|a|au|en|in|nach|zu|de|from|to)[ \\t\\u2029]{1,8})|(?<![${LETTRE}])(?=(?:CH|F|D|B|L)-))(?:(?:CH|F|D|B|L)-)?(?!(?:19|20)\\d\\d\\b)\\d{4,5}[ \\t]+${MOT_PROPRE}(?:[ \\t-]+${MOT_PROPRE})*`,
      "gu",
    ),
    (m, _, _dans, la) => compter(jetonDe(table, telle(m, la), "ADRESSE")),
  );
  // Les numéros annoncés (« n° client 4829173 », « dossier FR-2026-00123 », « réf. AB12345 ») : cinq chiffres au moins, ni
  // un montant (« facture 1250.00 € »), ni une quantité (« commande 150 pièces »). Puis toute suite d'au moins sept chiffres
  // qui n'est ni un téléphone (déjà masqué), ni une date, ni un horodatage. Les blancs qu'un motif relit en arrière sont bornés :
  // depuis chaque signe d'une longue suite de lignes vides, il la relirait toute.
  const UNITE = "(?:€|eur(?:os?)?|chf|francs?|franken|\\$|usd|%|pi[èe]ces?|unit[ée]s?|st[üu]ck|kg|g|m|km|h|min|jours?|mois)";
  t = remplacer(
    t,
    new RegExp(
      `(?<=${ANNONCE}\\s{0,8}(?:client|dossier|contrat|de\\s{1,8}\\w{1,40})?\\s{0,8}:?\\s{0,8})(?=(?:[A-Z./-]*\\d){5})(?![\\d\\s]+[.,]\\d{1,2}(?!\\d))[A-Z0-9][A-Z0-9./-]*\\d(?![\\d.,]*\\s*${UNITE}(?![${LETTRE}]))`,
      "giu",
    ),
    (m) => compter(jetonDe(table, m, "NUMERO")),
  );
  t = remplacer(t, /(?<![\p{L}\p{N}./-])\d{7,}(?![\p{L}\p{N}])/gu, (m) => (/^1[5-9]\d{8}(?:\d{3})?$/.test(m) ? null : compter(jetonDe(table, m, "NUMERO"))));
  // Les entreprises à forme juridique (« Atelier Martin SARL », « ACME AG »). Un trait d'union entre deux mots à majuscule est dans
  // le mot : lu aussi comme une séparation, il doublerait les lectures à chacun d'eux. Dix mots au plus : depuis chacun d'une longue
  // suite, le motif la relirait toute.
  t = remplacer(
    t,
    new RegExp(`(?:${MOT_PROPRE}|\\p{Lu}{2,40})(?:(?:-*(?:${BLANC}|&)(?:${BLANC}|[&-])*|-+(?=\\p{Lu}{2})|(?<=\\p{Lu}{2})-+(?!\\p{Lu}{2}))(?:${MOT_PROPRE}|\\p{Lu}{2,40})){0,9}${BLANC}+${FORME_JURIDIQUE}`, "gu"),
    (m, _, _dans, la) => compter(jetonDe(table, telle(m, la), "ORGANISATION")),
  );

  if (noms) {
    // 3. Les noms propres : deux mots à majuscule ou plus (« Julie Martin »), puis un prénom seul après un mot qui
    //    l'annonce (« à Julie », « Bonjour Paul »). Masquer trop vaut mieux que masquer trop peu.
    t = remplacer(
      t,
      new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE_POINT}\\s{0,8})[\\p{L}'’-]{2,}(?:${BLANC}+(?!(?:et|and|und|y|e|ou|or|de|du|des|le|la|les|est|a)\\b)[\\p{L}'’-]{2,})?`, "gu"),
      (m, _, _dans, la) => compter(jetonDe(table, telle(m, la), "PERSONNE")),
    );
    // Un mot courant en tête de phrase (« Taille M. Ensuite… ») n'est pas un nom.
    t = remplacer(t, new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE}\\s{1,8})${MOT_PROPRE}(?:${BLANC}+${MOT_PROPRE})?`, "gu"), (m, _, _dans, la) =>
      PAS_DES_NOMS.has(m.split(/\s+/)[0]) ? null : compter(jetonDe(table, telle(m, la), "PERSONNE")),
    );
    // Dans les consignes, un nom tient sur une ligne (voir plus haut). Le jeton prend le texte tel qu'il est écrit, espaces et
    // retours à la ligne compris, pour que la table ne garde que ce qui est vraiment masqué.
    const ENTRE = consignes ? "[^\\S\\r\\n\\u2028\\u2029]+" : `${BLANC}+`;
    t = remplacer(t, new RegExp(`(?<![${LETTRE}])${MOT_PROPRE}(?:${ENTRE}${MOT_PROPRE})+`, "gu"), (m) => {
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
      new RegExp(`(?<=(?:^|[^${LETTRE}])(?:à|a|de|avec|pour|chez|Bonjour|Salut|Merci|Cher|Chère|Dear|Hi|Hello)\\s{1,8})${MOT_PROPRE}(?![${LETTRE}])`, "gu"),
      (m) => (PAS_DES_NOMS.has(m) ? null : compter(jetonDe(table, m, "PRENOM"))),
    );
  }

  // 4. Une valeur masquée une fois l'est partout, quelle que soit sa casse ou sa coupure de ligne (« Process Automation »
  //    dans un titre, « process automation » plus bas) : le contrôle de sortie (fuite) cherche les mêmes valeurs de la même façon.
  return { texte: ecrire(lecture, masquerValeurs(t, Object.entries(table.jetons), compter)), masques };
}

/** Rend les vraies valeurs. */
export function reidentifier(texte: string, table: Table): string {
  return texte.replace(JETON, (j) => table.jetons[j] ?? j);
}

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
 * Le dernier contrôle avant la sortie : aucune valeur de la table ni aucune valeur connue ne doit apparaître en clair
 * dans ce qui part. Rend la première fuite trouvée (son genre, jamais sa valeur), ou null. `textes` : les textes qui partent, un
 * par un, relus comme le sas les a lus (une barre peut n'échapper rien).
 */
export function fuite(sortantBrut: string, table: Table, connus: Connu[], textes: string[] = []): string | null {
  const valeurs = [...Object.entries(table.jetons).map(([j, v]) => ({ v, g: j })), ...connus.map((c) => ({ v: c.valeur, g: c.genre }))];
  // Le prénom seul d'une personne connue compte aussi.
  for (const c of connus) if (c.genre === "personne" || c.genre === "titulaire") valeurs.push({ v: c.valeur.trim().split(/\s+/)[0], g: c.genre });
  // Les échappements JSON (« \\n », « \\" », « \\u00e9 », imbriqués) ne doivent pas cacher un nom collé à eux ou écrit avec eux.
  // Un jeton posé par le sas n'est jamais une fuite : « [LIEN_1] » ne trahit pas « Lien Nguyen ».
  const lu = sortantBrut.replace(/(?<!\\)\\+u([\da-fA-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))).replace(/(?<!\\)\\+[nrt"/]/g, " ");
  const lus = textes.filter((t) => t.includes("\\")).map((t) => lireTexte(t, () => valeurs.map(({ v }) => v)).texte);
  const sortant = [composer(lu), ...lus].join("\n").replace(JETON, " ");
  for (const { v, g } of valeurs) {
    if (!v || v.length < 3) continue;
    if (motifDe(v).test(sortant)) return g;
  }
  return null;
}
