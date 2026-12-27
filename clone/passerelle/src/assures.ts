// Les numéros d'assuré : le numéro AVS (Suisse), le numéro de sécurité sociale (France) et la carte européenne d'assurance maladie.
// Les règles de classe A (classes.ts) et le sas (pseudonymes.ts) les lisent ici tous les deux : le sas masque ce que les
// règles reconnaissent dans le texte tel qu'il est écrit. Elles lisent aussi sa lecture signe à signe (chiffres d'une autre écriture,
// signes invisibles) : ce qu'elles y trouvent garde le texte sur les modèles maison.
//
// Un numéro se lit en groupes de chiffres : d'un trait, dans ses groupes usuels, ou dans d'autres quand sa clé de contrôle tombe
// juste, séparés par un à trois blancs, points, tirets, barres, apostrophes ou « _ ». Sa longueur exacte, son début (756 ; 80 et le
// pays) et sa clé le distinguent d'un téléphone ou d'une liste de montants. Sans clé qui tranche (la carte, ou un numéro français
// écrit sans la sienne), il faut une forme connue, ou un mot de l'assurance juste à côté. D'un trait et sans sa clé, un numéro français
// a aussi la forme d'un horodatage en millisecondes : seule une phrase en fait un numéro, pas une donnée (enPhrase).

export type GenreAssure = "avs" | "secu-fr" | "carte-assure";

export interface NumeroAssure {
  genre: GenreAssure;
  debut: number;
  fin: number;
  /**
   * « forme » : il a ses groupes usuels et une clé fausse, mal recopié, ou deux téléphones qui se suivent. « possible » : un numéro
   * français sans sa clé, que rien n'annonce ; le sas le masque après les références et les adresses, le texte garde sa classe.
   */
  niveau: "sur" | "forme" | "possible";
}

/** Un blanc sur la même ligne et dans la même cellule. */
const BLANC = "[^\\S\\t\\n\\v\\f\\r\\u2028\\u2029]";
/** Entre deux groupes d'un même numéro. */
const JOINT = new RegExp(`^(?:${BLANC}|[./·_'’\\p{Pd}\\u2212]){1,3}$`, "u");
/** Une fin de ligne au milieu d'un numéro, dans un texte coupé à la largeur de la page. */
const COUPURE = new RegExp(`^(?:${BLANC}|[./·_\\p{Pd}\\u2212]){0,3}(?:\\r\\n|[\\n\\v\\f\\r\\u2028])${BLANC}{0,8}$`, "u");
/** Ce qui sépare les groupes usuels d'un numéro : là, sa forme suffit, même en colonnes. */
const USUEL = /^(?:\s+|[./·\p{Pd}\u2212])$/u;
/** Un signe qui n'est jamais entre deux groupes, une lettre le plus souvent : l'écart n'est pas lu plus loin. */
const AUTRE = /[^\s./·_'’,\p{Pd}\u2212]/u;
/** Des blancs, si larges soient-ils, sur la même ligne et dans la même cellule. */
const LARGE = new RegExp(`^${BLANC}+$`, "u");

/** Ce qui sépare un groupe du précédent, ou null : deux nombres sans rapport. */
interface Ecart {
  /** Sans ses blancs. */
  signe: string;
  joint: boolean;
  coupure: boolean;
  usuel: boolean;
  large: boolean;
  point: boolean;
  virgule: boolean;
}
function lireEcart(e: string): Ecart | null {
  if (AUTRE.test(e)) return null;
  const l = { signe: e.replace(/\s+/g, ""), joint: JOINT.test(e), coupure: COUPURE.test(e), usuel: USUEL.test(e), large: LARGE.test(e), point: e === ".", virgule: e === "," };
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

/** La clé d'un numéro de sécurité sociale : 97 moins le reste de ses treize premiers chiffres par 97. */
const cleSecu = (d: string): boolean => 97 - (Number(d.slice(0, 13)) % 97) === Number(d.slice(13));
/** Son mois de naissance. Un numéro attribué sans date connue en porte un autre : il faut alors un mot qui l'annonce. */
const MOIS = /^...(?:0[1-9]|1[0-2])/;
/** Le même sans sa clé : le sexe, l'année et le mois, puis un département, une commune et un ordre plausibles. */
const SANS_CLE = /^[12][0-9]{4}(?!00)[0-9]{2}(?!000)[0-9]{3}(?!000)[0-9]{3}$/;
/** Sa clé écrite à part (« clé 49 », « clef : 49 », « clé de contrôle 49 »), ou seule entre parenthèses (« (49) »). */
const CLE_A_PART = /^[^\p{L}\p{N}]{0,5}cl(?:é|ef|e\u0301?)(?:\s{1,3}de\s{1,3}contr(?:ô|o\u0302?)le)?[^\p{L}\p{N}]{0,5}[0-9]{2}(?![0-9])/iu;
const CLE_SEULE = /^\s{0,3}\(\s?([0-9]{2})\s?\)/;

/**
 * Le début d'une carte d'assuré : 80 (la santé, ISO/IEC 7812), puis le pays (ISO 3166-1) : l'Union, l'Islande, le Liechtenstein,
 * la Norvège, la Suisse et le Royaume-Uni. Tous n'y mettent pas de clé.
 */
const CARTE = /^80(?:040|056|100|191|196|203|208|233|246|250|276|300|348|352|372|380|428|438|440|442|470|528|578|616|620|642|703|705|724|752|756|826)/;

/** Où se coupent les groupes usuels de chaque numéro : 756.1234.5678.97, et 1 85 05 78 990 094 49. */
const COUPES_AVS = new Set([3, 7, 11]);
const COUPES_SECU = new Set([1, 3, 5, 7, 10, 13]);
/** Ceux d'une carte : 80, le pays, l'organisme en cinq chiffres, puis le reste d'un trait ou par cinq. */
const COUPES_CARTE = new Set([2, 5, 10, 15]);

/** Le numéro que peut faire une suite de chiffres : par sa longueur, puis son premier chiffre. */
const PAR_LONGUEUR: Record<number, { genre: GenreAssure; premier: string }[] | undefined> = {
  13: [
    { genre: "avs", premier: "7" },
    { genre: "secu-fr", premier: "12" },
  ],
  15: [{ genre: "secu-fr", premier: "12" }],
  20: [{ genre: "carte-assure", premier: "8" }],
};
/** Le plus long de ces numéros. */
const CHIFFRES_MAX = 20;

/** Un jeton que le sas a déjà posé : le nom ou l'adresse qu'il remplace. */
const JETON = "\\[(?:TITULAIRE|[A-Z]+_[0-9]+)\\]";
/** Entre deux mots : un blanc, un tiret, une fin de ligne, ou rien dans le nom d'une clé (« numeroSecu »). */
const E = "[\\s_-]{0,3}";
/** Les mots de l'assurance, en français, en anglais, en allemand et en italien. « SS » seul est trop court : « n° SS ». */
const MOT = `(?:${[
  `(?<![a-z])(?:(?:num(?:éro)?|no)${E})?(?:nir|sécu|ssn|ceam|ehic|assurée?s?)(?![a-z])`,
  `(?<![a-z])n(?:[°º]|o|um(?:éro)?)\\.?${E}(?:de\\s{1,3})?ss(?![a-z])`,
  "(?<![a-z])(?:ahv|cpam)",
  "insee",
  `sécurité${E}sociale`,
  `(?:assurance|caisse)${E}maladie`,
  `carte${E}vitale`,
  `social${E}security`,
  `health${E}insurance`,
  `insurance${E}(?:card|number)`,
  "versicherten",
  `versicherungs${E}(?:nummer|nr|karte)`,
  "krankenkass",
  "krankenversicher",
  "assicurat",
  `assicurazione${E}malattia`,
  `cassa${E}malati`,
  `sicurezza${E}sociale`,
  `tessera${E}sanitaria`,
].join("|")})`.replaceAll("é", "(?:é|e\\u0301?)");
/**
 * Un mot de l'assurance annonce un numéro à trente signes au plus, devant ou derrière. Entre les deux, un nombre d'un ou deux chiffres
 * (« NIR (13 chiffres) : »), jamais un plus long, un autre objet, ni la clé d'une autre valeur (« "assure":"Paul","le":1800… »).
 */
const PRES = 30;
const ENTRE = `(?:(?!,\\s?"[^"]{0,40}"\\s?:)[^0-9{}[\\]]|(?<![0-9])[0-9]{1,2}(?![0-9])|${JETON}){0,${PRES}}`;
const ANNONCE_AVANT = new RegExp(`${MOT}${ENTRE}$`, "i");
const ANNONCE_APRES = new RegExp(`^${ENTRE}${MOT}`, "i");
/** La fenêtre lue de chaque côté : la distance, et le plus long de ces mots. */
const FENETRE = PRES + 25;
const annonce = (t: string, debut: number, fin: number) => ANNONCE_AVANT.test(t.slice(Math.max(debut - FENETRE, 0), debut)) || ANNONCE_APRES.test(t.slice(fin, fin + FENETRE));

/** Deux mots, ou un mot et « : » détaché de lui, juste devant un nombre : « mon numéro est », « Voici : ». Collé, « : » suit le nom d'une donnée. */
const PHRASE = /(?<![\p{L}\p{M}])\p{L}[\p{L}\p{M}]*[^\p{L}\p{N}]{1,3}\p{L}[\p{L}\p{M}]*(?:\s+|\s?[(«“]\s?)$|\p{L}\p{M}*\s:\s*$/u;
/** Les signes d'une donnée ou d'un journal. */
const DONNEE = /[{}[\]=_]|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}:[0-9]{2}:[0-9]{2}/;
/** Un nombre est-il dans une phrase ? Lu sur les soixante signes devant lui, depuis le début de la ligne, de la cellule, de la chaîne ou après la balise. */
function enPhrase(t: string, debut: number): boolean {
  const avant = t.slice(Math.max(debut - 60, 0), debut).split(/[\t\n\v\f\r\u2028\u2029">]/).at(-1)!.replace(new RegExp(JETON, "g"), "Nom");
  return PHRASE.test(avant) && !DONNEE.test(avant);
}

/** Des milliers séparés : trois chiffres dans chaque groupe, un à trois dans le premier. */
const enMilliers = (g: Groupe[]) => g[0].chiffres.length <= 3 && g.slice(1).every((x) => x.chiffres.length === 3);
/** Un groupe à zéro en tête (« 057 ») n'est pas la valeur d'une liste : ces groupes sont les morceaux d'un numéro. */
const zeroEnTete = (g: Groupe[]) => g.some((x) => x.chiffres.startsWith("0"));
/** Des valeurs de même longueur qui vont en croissant (« 80100 80200 80300 80400 ») : une liste. */
const croissants = (g: Groupe[]) => g.length > 2 && g.slice(1).every((x, i) => x.chiffres.length === g[i].chiffres.length && x.chiffres >= g[i].chiffres);
/** Un seul signe entre tous les groupes ; une fin de ligne n'y change rien. */
const memeSigne = (ecarts: Ecart[]) => new Set(ecarts.filter((e) => !e.coupure).map((e) => e.signe)).size <= 1;

/**
 * La forme d'une carte, dont rien ne contrôle les chiffres : d'un trait, dans ses groupes usuels, ou dans des groupes égaux séparés par
 * un même signe, le premier et le dernier plus courts au besoin. Pas une liste de valeurs : des nombres de trois chiffres
 * (« 80 100 125 160… »), ou qui vont en croissant.
 */
function formeDeCarte(g: Groupe[], coupes: number[], ecarts: Ecart[]): boolean {
  const taille = g[1]?.chiffres.length ?? 0;
  const egaux = g.length > 2 && memeSigne(ecarts) && g.slice(1, -1).every((x) => x.chiffres.length === taille) && g[0].chiffres.length <= taille && g.at(-1)!.chiffres.length <= taille;
  return (egaux || coupes.every((c) => COUPES_CARTE.has(c))) && !croissants(g) && (zeroEnTete(g) || !enMilliers(g));
}

/** L'indicatif suisse d'un téléphone, juste avant ses sept derniers chiffres (« 022 756 12 34 », « +41 22 756 12 34 »). */
const INDICATIF = /(?:(?<![0-9])0[0-9]{2}|(?:\+|00)41[\s./-]{0,3}(?:\(0\)\s?)?[0-9]{2})\)?[\s./-]{1,3}$/;
/** Deux téléphones qui se suivent (« 022 756 12 34 / 079 123 46 67 »), dont le milieu a la longueur et la clé d'un numéro. */
function deuxTelephones(t: string, g: Groupe[], coupes: number[]): boolean {
  const k = coupes.indexOf(7);
  if (k < 0 || !INDICATIF.test(t.slice(Math.max(g[0].debut - 16, 0), g[0].debut))) return false;
  const second = g[k + 1];
  return second.chiffres.startsWith("0") && (second.chiffres.length > 2 || second.ecart!.signe !== g[k].ecart?.signe);
}

const COLLE = /[A-Za-z0-9_]/;

/** Où se coupe une suite de groupes. */
function coupesDe(g: Groupe[]): number[] {
  let n = 0;
  return g.slice(0, -1).map((x) => (n += x.chiffres.length));
}

/**
 * Ces treize chiffres, que rien n'annonce, peuvent-ils être un numéro français sans sa clé ? Dans ses groupes usuels et sous un même
 * signe, ou d'un trait dans une phrase. Ni la suite d'une référence ou d'un nombre décimal, ni un nombre devant un téléphone d'un
 * trait (« 125 0612345678 »).
 */
function possible(t: string, g: Groupe[]): boolean {
  const d = g.map((x) => x.chiffres).join("");
  if (!SANS_CLE.test(d) || !MOIS.test(d) || /[\p{L}\p{N}_./-]$/u.test(t.slice(Math.max(g[0].debut - 2, 0), g[0].debut))) return false;
  if (g.length === 1) return enPhrase(t, g[0].debut);
  const coupes = coupesDe(g);
  return memeSigne(g.slice(1).map((x) => x.ecart!)) && coupes.every((c) => COUPES_SECU.has(c)) && coupes.at(-1)! > 3 && !(g.length === 2 && g[1].ecart!.point);
}

/** Ces groupes, de la longueur de ce genre, en font-ils un numéro ? */
function juger(t: string, genre: GenreAssure, g: Groupe[]): NumeroAssure["niveau"] | null {
  const d = g.map((x) => x.chiffres).join("");
  const [debut, fin] = [g[0].debut, g.at(-1)!.fin];
  // Aucune lettre ni « _ » ne le touche.
  const isole = !COLLE.test(t[debut - 1] ?? "") && !COLLE.test(t[fin] ?? "");
  const ecarts = g.slice(1).map((x) => x.ecart!);
  const coupes = coupesDe(g);
  // Sur une ligne, coupé une fois au plus.
  const uneSuite = ecarts.every((e) => e.joint || e.coupure) && ecarts.filter((e) => e.coupure).length <= 1;
  // Des virgules séparent des valeurs, sauf entre des milliers qu'aucun autre nombre ne touche par une virgule.
  const virgules = ecarts.length > 0 && ecarts.every((e) => e.virgule);
  if (virgules && (!enMilliers(g) || /[0-9],$/.test(t.slice(Math.max(debut - 2, 0), debut)) || /^,[0-9]/.test(t.slice(fin, fin + 2)))) return null;

  if (genre === "carte-assure") {
    if (!CARTE.test(d) || !(virgules || uneSuite)) return null;
    return formeDeCarte(g, coupes, ecarts) || annonce(t, debut, fin) ? "sur" : null;
  }

  if (genre === "secu-fr" && d.length === 13) {
    if (!SANS_CLE.test(d) || !(uneSuite || ecarts.every((e) => e.large))) return null;
    const apres = t.slice(fin, fin + 40);
    const seule = CLE_SEULE.exec(apres)?.[1];
    if (CLE_A_PART.test(apres) || (seule && MOIS.test(d) && cleSecu(d + seule)) || annonce(t, debut, fin)) return "sur";
    return isole && possible(t, g) ? "possible" : null;
  }

  if (genre === "avs" && !d.startsWith("756")) return null;
  const cle = genre === "avs" ? cleAvs(d) : cleSecu(d) && (MOIS.test(d) || annonce(t, debut, fin));
  const usuels = genre === "avs" ? COUPES_AVS : COUPES_SECU;
  // Dans ses groupes usuels, sa forme suffit : une faute de frappe dans la clé n'en fait pas un autre numéro. Un nombre décimal
  // (« 1.85057899009449 ») a aussi la forme d'un numéro de sécurité sociale : avec des points, la clé décide.
  const auxCoupes = isole && coupes.every((c) => usuels.has(c)) && ecarts.every((e) => e.usuel);
  if (auxCoupes && !(genre === "secu-fr" && ecarts.some((e) => e.point))) return cle ? "sur" : "forme";
  // Le sas masque aussi une clé fausse derrière un point, avec le numéro sans clé qui la précède. Derrière un blanc, ces deux chiffres
  // peuvent être le début d'une adresse.
  if (!cle) return auxCoupes && ecarts.at(-1)!.point && possible(t, g.slice(0, -1)) ? "possible" : null;
  // Cinq valeurs de trois chiffres ont parfois la clé d'un numéro français : un zéro en tête ou un mot de l'assurance les départage.
  if (virgules) return genre === "avs" || zeroEnTete(g) || annonce(t, debut, fin) ? "sur" : null;
  // Un nombre décimal n'en est pas un, même quand sa clé tombe juste.
  if (!uneSuite || (genre === "secu-fr" && g.length === 2 && ecarts[0].point)) return null;
  return deuxTelephones(t, g, coupes) || (croissants(g) && !annonce(t, debut, fin)) ? null : "sur";
}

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
      const c = PAR_LONGUEUR[n]?.find((x) => x.premier.includes(suite[i].chiffres[0]));
      if (!c || (genre && genre !== c.genre)) continue;
      const niveau = juger(t, c.genre, suite.slice(i));
      if (niveau) yield { genre: c.genre, debut: suite[i].debut, fin, niveau };
    }
  }
}

/**
 * Le département d'un numéro français de Corse, un chiffre de chaque côté : pour la clé, 2A se lit 19 et 2B se lit 18. Le « 2 » vient en
 * tête du motif : les blancs ne sont relus en arrière que devant lui.
 */
const CORSE = /2([AB])(?<=[0-9](?:[^A-Za-z0-9]{0,3}|\s+)2[AB])(?=(?:[^A-Za-z0-9]{0,3}|\s+)[0-9])/gi;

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
