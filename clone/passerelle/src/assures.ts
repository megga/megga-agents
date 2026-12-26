// Les numéros d'assuré, dans toutes leurs écritures : le numéro AVS (Suisse), le numéro de sécurité sociale (France) et la
// carte européenne d'assurance maladie. Les règles de classe A (classes.ts) et le sas (pseudonymes.ts) lisent les mêmes ici :
// ce que l'une reconnaît, l'autre le masque en entier.
//
// Un numéro se lit en groupes de chiffres, quelle que soit leur taille. Ce qui le distingue d'un téléphone ou d'une liste de
// montants, c'est sa longueur exacte, son début (756 ; 80 et le pays) et, sauf pour la carte, sa clé de contrôle.

export type GenreAssure = "avs" | "secu-fr" | "carte-assure";

export interface NumeroAssure {
  genre: GenreAssure;
  debut: number;
  fin: number;
  /** Faux s'il n'en a que la forme, sans sa clé : mal recopié, ou deux téléphones qui se suivent. */
  sur: boolean;
}

/** Un blanc sur la même ligne et dans la même cellule. */
const BLANC = "[^\\S\\t\\n\\v\\f\\r\\u2028\\u2029]";
/** Entre deux groupes d'un même numéro. */
const JOINT = new RegExp(`^(?:${BLANC}|[./·_'’\\p{Pd}\\u2212]){1,3}$`, "u");
/** Une fin de ligne au milieu d'un numéro, dans un texte coupé à la largeur de la page. */
const COUPURE = new RegExp(`^(?:${BLANC}|[./·_\\p{Pd}\\u2212]){0,3}(?:\\r\\n|[\\n\\v\\f\\r\\u2028])${BLANC}{0,8}$`, "u");
/** Ce qui sépare les groupes usuels d'un numéro : là, sa forme suffit, même en colonnes. */
const USUEL = /^(?:\s+|[./·\p{Pd}\u2212])$/u;

/** Ce qui sépare un groupe du précédent, ou null : deux nombres sans rapport. */
interface Ecart {
  joint: boolean;
  coupure: boolean;
  usuel: boolean;
  point: boolean;
  virgule: boolean;
}
function lireEcart(e: string): Ecart | null {
  const l = { joint: JOINT.test(e), coupure: COUPURE.test(e), usuel: USUEL.test(e), point: e === ".", virgule: e === "," };
  return l.joint || l.coupure || l.usuel || l.virgule ? l : null;
}

interface Groupe {
  chiffres: string;
  debut: number;
  fin: number;
  /** Null au début d'une suite. */
  ecart: Ecart | null;
}

/** La clé d'un numéro AVS : celle d'un code-barres EAN-13. */
function cleAvs(d: string): boolean {
  let somme = 0;
  for (let i = 0; i < 13; i++) somme += Number(d[i]) * (i % 2 ? 3 : 1);
  return somme % 10 === 0;
}

/** Le mois de naissance et la clé d'un numéro de sécurité sociale : 97 moins le reste de ses treize premiers chiffres par 97. */
const cleSecu = (d: string): boolean => /^...(?:0[1-9]|1[0-2])/.test(d) && 97 - (Number(d.slice(0, 13)) % 97) === Number(d.slice(13));

/**
 * Le début d'une carte d'assuré : 80 (la santé, ISO/IEC 7812), puis le pays (ISO 3166-1) : l'Union, l'Islande, le Liechtenstein,
 * la Norvège, la Suisse et le Royaume-Uni. Tous n'y mettent pas de clé.
 */
const CARTE = /^80(?:040|056|100|191|196|203|208|233|246|250|276|300|348|352|372|380|428|438|440|442|470|528|578|616|620|642|703|705|724|752|756|826)/;

/** Où se coupent les groupes usuels de chaque numéro : 756.1234.5678.97, et 1 85 05 78 006 084 91. */
const COUPES_AVS = new Set([3, 7, 11]);
const COUPES_SECU = new Set([1, 3, 5, 7, 10, 13]);

/** Le numéro que peut faire une suite de chiffres : par sa longueur, puis son premier chiffre. */
const PAR_LONGUEUR: Record<number, { genre: GenreAssure; premier: string } | undefined> = {
  13: { genre: "avs", premier: "7" },
  15: { genre: "secu-fr", premier: "12" },
  20: { genre: "carte-assure", premier: "8" },
};
/** Le plus long de ces numéros. */
const CHIFFRES_MAX = 20;

/** Ces groupes, de la longueur de ce genre, en sont-ils un numéro, sûr ou de forme ? `isole` : aucune lettre ni « _ » ne le touche. */
function juger(genre: GenreAssure, g: Groupe[], isole: boolean): "sur" | "forme" | null {
  const d = g.map((x) => x.chiffres).join("");
  if (genre === "avs" ? !d.startsWith("756") : genre === "carte-assure" && !CARTE.test(d)) return null;
  const cle = genre === "carte-assure" || (genre === "avs" ? cleAvs(d) : cleSecu(d));
  const ecarts = g.slice(1).map((x) => x.ecart!);
  const usuels = genre === "carte-assure" ? null : genre === "avs" ? COUPES_AVS : COUPES_SECU;
  let n = 0;
  const auxCoupes = !!usuels && g.slice(0, -1).every((x) => usuels.has((n += x.chiffres.length)));
  // Dans ses groupes usuels, sa forme suffit : une faute de frappe dans la clé n'en fait pas un autre numéro. Un nombre décimal
  // (« 1.85057800608491 ») a aussi la forme d'un numéro de sécurité sociale : avec des points, la clé décide.
  if (isole && auxCoupes && ecarts.every((e) => e.usuel && !(genre === "secu-fr" && e.point))) return cle ? "sur" : "forme";
  // Ailleurs : sur une ligne, coupé une fois au plus. Des virgules séparent des valeurs, sauf entre des milliers.
  const milliers = g.length > 2 && g.slice(1).every((x) => x.ecart!.virgule && x.chiffres.length === 3) && g[0].chiffres.length <= 3;
  if (!cle || (!milliers && (!ecarts.every((e) => e.joint || e.coupure) || ecarts.filter((e) => e.coupure).length > 1))) return null;
  // Un nombre décimal n'en est pas un, même quand sa clé tombe juste.
  return genre === "secu-fr" && g.length === 2 && ecarts[0].point ? null : "sur";
}

const COLLE = /[A-Za-z0-9_]/;

/** Chaque suite de groupes qui finit à chaque groupe est lue, de vingt chiffres au plus : le temps reste linéaire. */
function* chercher(t: string, genre?: GenreAssure): Generator<NumeroAssure> {
  const suite: Groupe[] = [];
  for (const m of t.matchAll(/[0-9]+/g)) {
    const [debut, fin] = [m.index, m.index + m[0].length];
    const ecart = suite.length ? lireEcart(t.slice(suite.at(-1)!.fin, debut)) : null;
    if (!ecart) suite.length = 0;
    suite.push({ chiffres: m[0], debut, fin, ecart });
    if (suite.length > CHIFFRES_MAX) suite.shift();
    let n = 0;
    for (let i = suite.length - 1; i >= 0 && (n += suite[i].chiffres.length) <= CHIFFRES_MAX; i--) {
      const c = PAR_LONGUEUR[n];
      if (!c || (genre && genre !== c.genre) || !c.premier.includes(suite[i].chiffres[0])) continue;
      const isole = !COLLE.test(t[suite[i].debut - 1] ?? "") && !COLLE.test(t[fin] ?? "");
      const juge = juger(c.genre, suite.slice(i), isole);
      if (juge) yield { genre: c.genre, debut: suite[i].debut, fin, sur: juge === "sur" };
    }
  }
}

/** Le département d'un numéro français de Corse : pour la clé, 2A se lit 19 et 2B se lit 18. */
const CORSE = /(?<=[0-9][^A-Za-z0-9]{0,3})2([AB])(?=[^A-Za-z0-9]{0,3}[0-9])/gi;

/**
 * Les numéros d'assuré d'un texte, un seul genre si `genre` est donné ; deux peuvent se chevaucher. Le texte est lu tel quel :
 * les signes invisibles et les chiffres d'autres écritures sont à la lecture des règles (classes.ts, lectureDesSignes).
 */
export function* numerosAssures(t: string, genre?: GenreAssure): Generator<NumeroAssure> {
  yield* chercher(t, genre);
  if (genre && genre !== "secu-fr") return;
  const corse = t.replace(CORSE, (_, x: string) => (x.toUpperCase() === "A" ? "19" : "18"));
  if (corse !== t) yield* chercher(corse, "secu-fr");
}
