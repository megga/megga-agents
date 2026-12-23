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
/** Les lectures d'un texte qui peut porter du JSON, entier ou coupé : tel qu'il est écrit, puis un niveau d'échappement ôté à la fois. */
function niveaux(brut: string, oter: (l: Lecture, avant?: Lecture) => Lecture = (l) => relire(l, ECHAPPEMENT, signe)): Lecture[] {
  const lus: Lecture[] = [{ brut, texte: brut }];
  while (lus.length <= NIVEAUX_JSON && lus.at(-1)!.texte.includes("\\")) lus.push(oter(lus.at(-1)!, lus.at(-2)));
  return lus;
}

/** Un texte tel qu'il se lit, sans les échappements du JSON qu'il porte. */
export const lisible = (texte: string): string => niveaux(texte).at(-1)!.texte;

/** Du JSON ouvert, entier ou coupé (« {"a": », « [1, »). */
const PORTE_JSON = /[[{]\s*(?:["'[{]|-?\d[\d.]*\s*,)/;
/** Le même, dans une chaîne d'un JSON (« {\\"a\\": »). */
const PORTE_JSON_DEDANS = /[[{,]\s*\\+"/;
/** Les lectures d'un texte, de la plus échappée à la moins ; celle d'un JSON tel qu'il est écrit, où une barre en vaut deux, à part. */
export function lectures(texte: string): [string[], string[]] {
  const l = [...new Set(niveaux(texte).map((x) => composer(x.texte)))];
  return l.length > 1 && PORTE_JSON.test(texte) ? [l.slice(1), l.slice(0, 1)] : [l, []];
}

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
 * lettre du mot. Les places de ces barres dans `texte` : devant une valeur connue, dans une valeur qui en porte, devant une adresse
 * e-mail quand le texte ne porte pas de JSON (`json`). Jamais dans `certain`, du JSON valide, où l'échappement ne fait pas de doute.
 */
function vraiesBarres(texte: string, json: boolean, certain: [number, number] | null, reperes: () => Reperes): Set<number> {
  const ici: number[] = [];
  for (const m of texte.matchAll(ECHAPPEMENT)) if (/^\\(?:[\\bfnrt]$|u[a-f])/i.test(m[0]) && !(certain && m.index >= certain[0] && m.index < certain[1])) ici.push(m.index);
  if (!ici.length) return new Set();
  const { entieres, debuts, courriels } = reperes();
  const dans = entieres.flatMap((motif) => [...texte.matchAll(motif)].map((m) => [m.index, m.index + m[0].length]));
  const la = (motif: RegExp, i: number) => {
    motif.lastIndex = i;
    return motif.exec(texte);
  };
  const adresse = /[bfnrt]([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,})/uy;
  return new Set(
    ici.filter((i) => {
      if (dans.some(([a, b]) => i >= a && i < b)) return true;
      if (texte[i + 1] === "\\") return false;
      if (debuts.get(texte.slice(i + 1, i + 3).toLowerCase())?.some((motif) => la(motif, i + 1))) return true;
      const m = json ? null : la(adresse, i + 1);
      return !!m && !courriels.has(sansCasse(m[1]));
    }),
  );
}

const compose = (l: Lecture) => relire(l, A_COMPOSER, (m) => m[0].normalize("NFC"));

/** Une longue suite de blancs se lit courte : un motif qui la relit en arrière, depuis chacun de ses signes, ne finirait pas. */
const serrer = (l: Lecture) =>
  relire(l, /\s{9,}/g, ([x]) => {
    const sauts = x.match(/[\n\r\u2028\u2029]/g);
    return sauts ? (sauts.some((c) => c > "\u2027") ? "\u2028" : "\n") + x.slice(Math.max(...["\n", "\r", "\u2028", "\u2029"].map((c) => x.lastIndexOf(c))) + 1).slice(0, 7) : x.slice(0, 8);
  });

/** Le texte que le sas lit. `valeurs` : celles qu'il connaît. `finDeLigne` : le signe d'une fin de ligne échappée. */
function lireTexte(brut: string, valeurs: () => string[], finDeLigne?: string): Lecture {
  let r: Reperes | undefined;
  const l = niveaux(brut, (x, avant) => {
    const json = avant ? PORTE_JSON_DEDANS.test(avant.texte) : PORTE_JSON.test(brut);
    const barres = vraiesBarres(x.texte, json, avant ? null : jsonValide(brut), () => (r ??= reperer(valeurs())));
    return relire(x, ECHAPPEMENT, (m) => {
      if (barres.has(m.index!)) return null;
      const lu = signe(m);
      return finDeLigne && (lu === "\n" || lu === "\r") ? finDeLigne : lu;
    });
  }).at(-1)!;
  return serrer(compose(l));
}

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

/** Le motif d'une valeur entière, quelle que soit sa casse ou sa coupure de ligne ; une valeur de blancs n'est nulle part. `avant` : ce qui la précède. */
export const motifDe = (valeur: string, avant = `(?<![${LETTRE}])`) => new RegExp(`${avant}${echapper(composer(valeur).trim()).replace(/\s+/g, "\\s+") || "(?!)"}(?![${LETTRE}])`, "giu");

/**
 * L'étape 4 du sas, seule : chaque valeur de `entrees` devient son jeton, hors des jetons déjà posés, quelle que soit sa casse ou
 * sa coupure de ligne. Les plus longues d'abord ; à longueur égale, un [VALEUR_n] après les autres jetons.
 */
function masquerValeurs(l: Morceau[], entrees: [string, string][], compter: (j: string) => string): Morceau[] {
  const ordre = [...entrees].sort((a, b) => b[1].length - a[1].length || Number(estJetonValeur(a[0])) - Number(estJetonValeur(b[0])));
  for (const [j, v] of ordre) if (v && v.length >= 3) l = remplacer(l, motifDe(v), () => compter(j));
  return l;
}

/** Là où un texte porte du JSON valide, entre son premier crochet et son dernier : ses échappements y sont certains. Un jeton posé vaut un nombre. */
function jsonValide(ecrit: string): [number, number] | null {
  const texte = ecrit.replace(JETON, (j) => "1".repeat(j.length));
  const debut = texte.search(/[[{]/);
  const fin = Math.max(texte.lastIndexOf("]"), texte.lastIndexOf("}")) + 1;
  if (debut < 0 || fin <= debut) return null;
  try {
    JSON.parse(texte.slice(debut, fin));
    return [debut, fin];
  } catch {
    return null;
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
const MOT_PROPRE = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}?[\\p{Ll}'’]+)*";
// Un titre qui annonce un nom : suivi d'un mot à majuscule (« Dr Martin », « Me Dupont ») ; abrégé avec un point, il
// annonce un nom même écrit sans majuscule (« dr. martin dupont »). Sans point, « M » ou « Me » sont trop courants.
// « M. » ne précède qu'un mot à majuscule : en fin de phrase (« Taille M. Ensuite… »), il n'annonce rien d'autre.
const TITRE = "(?:[Dd]r|[Dd]octeur|[Pp]rof|[Mm]onsieur|[Mm]adame|[Mm]ademoiselle|M\\.|Mme|Mlle|Me|Mr|Mrs|Ms|Herr|Frau)";
const TITRE_POINT = "(?:[Dd]r|[Pp]rof|Mme|Mlle|Me|Mr|Mrs|Ms|Sr|Sra)\\.";
// Une date (jj-mm-aaaa, jj.mm.aaaa) n'est jamais le début d'un téléphone.
const DATE = /^\d{1,2}[-./]\d{1,2}[-./]\d{4}(?!\d)/;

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
  const lire = (valeurs: string[]) => lireTexte(brut, () => valeurs, message ? FIN_DE_LIGNE_GARDEE : undefined);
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

/** Une fin de ligne qu'un nom trouvé par sa forme ne passe pas : le séparateur de ligne d'Unicode, un blanc comme un autre sinon. */
const FIN_DE_LIGNE_GARDEE = "\u2028";
const BLANC = "[^\\S\\u2028\\u2029]";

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

  // 1. Les liens d'abord : leur chemin dit souvent qui (un profil, un dossier partagé), et une adresse e-mail ou un téléphone
  // qu'il porte ne doit pas le couper. « www. » au milieu d'un mot ou d'une adresse e-mail n'en ouvre pas un. Une adresse Google
  // aussi sans protocole, quel que soit son sous-domaine (« docs.google.com/… », « sheets.google.com/… »,
  // « script.google.com/… », bloc G du plan 29), cherchée seulement au début d'un mot pointé : une longue suite « a.a.a… »
  // reste lue en un passage. Sa ponctuation finale reste dehors, comme l'italique qui l'entoure (« _https://…_ »). Il s'arrête à
  // un chevron écrit « &gt; », à l'adresse e-mail d'un champ voisin (« …/u,julie@… »), et à un échappement resté dans le texte, pas
  // à une autre barre (« …/julie\\_martin »). Une barre droite le ferme quand un chevron ou une autre l'a ouvert
  // (« <https://…|Julie> », une case de tableau) ; elle est à lui sinon (« ?noms=dupont|durand »). Son jeton garde ses accents
  // comme ils sont écrits.
  const DEBUT_LIEN = "(?:https?://|www\\.(?<![a-z\\d]www\\.)(?<![\\p{L}\\p{N}._%+-]@[\\p{L}\\p{N}.-]{0,64}www\\.)|(?<![\\w-]|[\\w-]\\.|[\\w.%+-]@)(?:[\\w-]+\\.)*google\\.com/)";
  const SUITE_LIEN = "[^\\s<>\"')\\]\\\\|,;&]|\\\\+(?![\\\\\"/bfnrtu])|[,;](?![\\p{L}\\p{N}._%+-]{1,64}@)|&(?!(?:[lg]t|quot);)";
  for (const motif of [`(?<=[<|]|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN})+`, `(?<![<|]|&lt;)${DEBUT_LIEN}(?:${SUITE_LIEN}|\\|)+`])
    t = remplacer(t, new RegExp(motif, "giu"), (m, ou, dans, la) => {
      const fin = m.length - (m.match(dans[ou - 1] === "_" ? /[.,;:!?_|]+$/ : /[.,;:!?|]+$/)?.[0].length ?? 0);
      return [[compter(jetonDe(table, lire(lecture.brut.slice(place(lecture, la), place(lecture, la + fin))), "LIEN")), 0, fin]];
    });
  //    Puis les courriels et les téléphones, connus ou non : un prénom ne doit pas être remplacé au milieu d'une adresse
  //    (« julie.martin@… »).
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "").trim();
    if ((c.genre !== "courriel" && c.genre !== "telephone") || valeur.length < 3) continue;
    const genre = GENRE_CONNU[c.genre];
    // Le début d'une adresse plus longue (« …@exemple.co » dans « …@exemple.co.uk ») en est une autre, laissée au motif général.
    // Une majuscule (« …@exemple.fr.Julie ») ou une seconde adresse collée ouvrent autre chose : l'adresse connue s'arrête là.
    const suite = c.genre === "courriel" ? `|(?-i:[.-][\\p{Ll}\\p{N}])(?![${LETTRE}._%+-]*@)` : "";
    const motif = new RegExp(`(?<![${LETTRE}._%+-])${echapper(valeur)}(?![${LETTRE}]${suite})`, "giu");
    t = remplacer(t, motif, (m) => (memeValeur(m, valeur, genre) ? compter(jetonDe(table, valeur, genre)) : null));
  }
  // Sans « @ », aucune adresse : le motif n'est pas lancé (il relit chaque mot depuis chacune de ses lettres). Des mots à
  // majuscule collés après une adresse en minuscules (« …@exemple.fr.Merci ») sont ceux de la phrase suivante ; un mot tout en
  // capitales est la fin de l'adresse (« …@exemple.com.BR »).
  if (lecture.texte.includes("@"))
    t = remplacer(t, /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, (m) => {
      const a = m.match(/^[^@]+@[\p{Ll}\p{N}.-]+\.\p{Ll}{2,}(?=(?:\.\p{Lu}(?:\p{Ll}[\p{L}\p{N}-]*)?)+$)/u)?.[0] ?? m;
      return [[compter(jetonDe(table, a, "COURRIEL")), 0, a.length]];
    });
  // Les téléphones, séparés par des espaces, des points ou des tirets ; « (415) 555-0134 » aussi.
  // Un morceau qui commence par une date garde la date, et la suite est cherchée à nouveau (« le 05-11-2026 06 12 34 56 78 »).
  t = remplacer(t, /[\s\S]+/g, (x) => {
    const tel = /(?<![\w+])(?:(?:\+\d{1,3}|0)[\s.-]?\d(?:[\s.-]?\d){7,11}|\(\d{2,4}\)[\s.-]?\d(?:[\s.-]?\d){6,9})(?![\w])/g;
    const poses: Pose[] = [];
    for (let m = tel.exec(x); m; m = tel.exec(x)) {
      const d = m[0].match(DATE);
      // La date reste ; la recherche reprend juste après elle.
      if (d) tel.lastIndex = m.index + d[0].length;
      else poses.push([compter(jetonDe(table, m[0].replaceAll(FIN_DE_LIGNE_GARDEE, "\n"), "TELEPHONE")), m.index, m.index + m[0].length]);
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
    /\b\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.|boulevard|bd|chemin|ch\.|route|impasse|place|all[ée]e|quai)\s+(?:[^\n\u2028,.;"]|"(?!\s{0,8}(?:[,:}\]]|$))){2,60}/giu,
    (m) => compter(jetonDe(table, m, "ADRESSE")),
  );

  // Un code postal et sa ville (« à 69003 Lyon », « CH-1003 Lausanne », en début de ligne ou après une virgule), sur une
  // même ligne ; jamais une année (« 2026 Paris »), ni un nombre au milieu d'une phrase (« 1500 Kunden », « 12500 Euros »).
  t = remplacer(
    t,
    new RegExp(
      `(?:(?<=(?:^|[\\n\\u2028,])[ \\t]{0,8})|(?<=(?:^|[^${LETTRE}])(?:à|a|au|en|in|nach|zu|de|from|to)[ \\t]{1,8})|(?<![${LETTRE}])(?=(?:CH|F|D|B|L)-))(?:(?:CH|F|D|B|L)-)?(?!(?:19|20)\\d\\d\\b)\\d{4,5}[ \\t]+${MOT_PROPRE}(?:[ \\t-]+${MOT_PROPRE})*`,
      "gu",
    ),
    (m) => compter(jetonDe(table, m, "ADRESSE")),
  );
  // Les numéros annoncés (« n° client 4829173 », « dossier FR-2026-00123 », « réf. AB12345 ») : cinq chiffres au moins, ni
  // un montant (« facture 1250.00 € »), ni une quantité (« commande 150 pièces »). Puis toute suite d'au moins sept chiffres
  // qui n'est ni un téléphone (déjà masqué), ni une date, ni un horodatage. Les blancs qu'un motif relit en arrière sont bornés :
  // depuis chaque signe d'une longue suite de lignes vides, il la relirait toute.
  const UNITE = "(?:€|eur(?:os?)?|chf|francs?|franken|\\$|usd|%|pi[èe]ces?|unit[ée]s?|st[üu]ck|kg|g|m|km|h|min|jours?|mois)";
  t = remplacer(
    t,
    new RegExp(
      `(?<=(?:\\bn[°º]|\\bno\\.?|\\bnum[ée]ro|\\br[ée]f(?:[ée]rence)?\\.?|\\bdossier|\\bcontrat|\\bclient|\\bfacture|\\bcommande|\\bticket|\\bcompte|\\bpolice|#)\\s{0,8}(?:client|dossier|contrat|de\\s{1,8}\\w{1,40})?\\s{0,8}:?\\s{0,8})(?=(?:[A-Z./-]*\\d){5})(?![\\d\\s]+[.,]\\d{1,2}(?!\\d))[A-Z0-9][A-Z0-9./-]*\\d(?![\\d.,]*\\s*${UNITE}(?![${LETTRE}]))`,
      "giu",
    ),
    (m) => compter(jetonDe(table, m, "NUMERO")),
  );
  t = remplacer(t, /(?<![\p{L}\p{N}./-])\d{7,}(?![\p{L}\p{N}])/gu, (m) => (/^1[5-9]\d{8}(?:\d{3})?$/.test(m) ? null : compter(jetonDe(table, m, "NUMERO"))));
  // Les entreprises à forme juridique (« Atelier Martin SARL », « ACME AG »). Un trait d'union entre deux mots à majuscule est dans
  // le mot : lu aussi comme une séparation, il doublerait les lectures à chacun d'eux.
  t = remplacer(
    t,
    new RegExp(`(?:${MOT_PROPRE}|\\p{Lu}{2,})(?:(?:-*(?:${BLANC}|&)(?:${BLANC}|[&-])*|-+(?=\\p{Lu}{2})|(?<=\\p{Lu}{2})-+(?!\\p{Lu}{2}))(?:${MOT_PROPRE}|\\p{Lu}{2,}))*${BLANC}+(?:SA|SARL|SAS|SASU|EURL|SNC|S[àa]rl|GmbH|AG|Ltd|Inc|LLC|SpA|Srl|BV|NV)\\b`, "gu"),
    (m) => compter(jetonDe(table, m, "ORGANISATION")),
  );

  if (noms) {
    // 3. Les noms propres : deux mots à majuscule ou plus (« Julie Martin »), puis un prénom seul après un mot qui
    //    l'annonce (« à Julie », « Bonjour Paul »). Masquer trop vaut mieux que masquer trop peu.
    t = remplacer(
      t,
      new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE_POINT}\\s{0,8})[\\p{L}'’-]{2,}(?:${BLANC}+(?!(?:et|and|und|y|e|ou|or|de|du|des|le|la|les|est|a)\\b)[\\p{L}'’-]{2,})?`, "gu"),
      (m) => compter(jetonDe(table, m, "PERSONNE")),
    );
    // Un mot courant en tête de phrase (« Taille M. Ensuite… ») n'est pas un nom.
    t = remplacer(t, new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE}\\s{1,8})${MOT_PROPRE}(?:${BLANC}+${MOT_PROPRE})?`, "gu"), (m) =>
      PAS_DES_NOMS.has(m.split(/\s+/)[0]) ? null : compter(jetonDe(table, m, "PERSONNE")),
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
