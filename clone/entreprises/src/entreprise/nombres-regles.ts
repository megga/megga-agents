// Les nombres d'une réponse qui dit une règle (controle-regles.ts). Un article, une page ou un recueil ne se dit que derrière ce qui
// l'annonce ; un délai, un taux ou une surface, que tel que la fiche l'écrit et dans la phrase de son article ou de sa source ; un
// montant, sous aucune écriture. Pur.

import { normaliser } from "../../../commun/autonomie";
import type { Fiche } from "../../../commun/regles-pays";
import { minuscules, MOIS } from "./heures";
import type { Lectures } from "./regles-pays";

/** Ce qui tient la place d'une source citée, pour qu'une phrase se sache citée. Trois signes : un numéro déclaré n'en laisse qu'un. */
export const SOURCE = "¤¤¤";

// ---------- Ce qui mesure un nombre ----------

/** Une mesure se reconnaît d'une langue à l'autre : « 10 jours » dans la fiche se dit « 10 days ». */
const UNITES: [string, RegExp][] = [
  ["jour", /^(?:jours?|journees?|days?|tage?[ns]?|giorn[oi])(?= |$)/], ["semaine", /^(?:semaines?|weeks?|wochen?|settiman[ae])(?= |$)/], ["mois", /^(?:mois|months?|monat\p{L}{0,2}|monatsmieten?|mes[ei]|mensilita)(?= |$)/u],
  ["an", /^(?:ans?|annees?|years?|jahre?[ns]?|ann[oi])(?= |$)/], ["heure", /^(?:heures?|hours?|stunden?|or[ae])(?= |$)/],
  ["%", /^(?:pour cent|pourcent|percent|per cent|prozent|per ?cento)(?= |$)/], ["m2", /^(?:m2|metres? carres?|square met(?:re|er)s?|quadratmetern?|metr[oi] quadrat[oi])(?= |$)/],
];
const DUREES: readonly string[] = ["jour", "semaine", "mois", "an", "heure"];
/** Un mot qui ne mesure rien. */
const OUTILS = /^(?:par|pour|sur|dans|avec|sans|des|les|aux|que|qui|est|sont|per|for|the|and|und|pro|von|der|die|das|con|del|della|dei|che)$/;
const BORNES = /^(?: ?(?:a|à|et|ou|to|or|and|bis|und|oder|o|e|-) ?\d+(?:[.,]\d+)*)+/iu;
/** Ce que mesure le nombre suivi de ce texte : une unité, sinon le mot qui suit ; rien s'il est seul. */
function uniteDe(suite: string): string | null {
  const t = suite.slice(0, 60).replace(BORNES, "");
  if (/^ ?%/.test(t)) return "%";
  if (!/^[ -]?\p{L}/u.test(t)) return null;
  const mots = normaliser(t.split(/[.,;:()\n]/)[0]);
  const mot = mots.split(" ")[0];
  return UNITES.find(([, r]) => r.test(mots))?.[0] ?? (mot.length < 3 || OUTILS.test(mot) ? null : mot);
}

// ---------- Ce qui cite ----------

interface Citation {
  ou: number;
  fin: number;
  genre: "article" | "page" | "numero";
  cle: string;
}
/** Un numéro d'article, entier : « L126-28 », « 1589-2 », « 266o », « 5 bis ». Jamais le début d'une date, d'un décimal ou d'un « 1° ». */
const ARTICLE = String.raw`(?:[LRD](?:\. ?| )?)?\d+(?:-\d+)*(?:\p{L}(?![\p{L}\d])| (?:bis|ter)(?! ?[\p{L}\d]))?(?!\d|[.,-]\d|°| ?%)`;
const ANNONCE_ARTICLE = String.raw`(?:art(?:icles?|ikeln?|icol[oi])?\.?|§{1,2}) ?`;
const ARTICLES = new RegExp(String.raw`(?<!\p{L})${ANNONCE_ARTICLE}(${ARTICLE})`, "giu");
/** La suite d'une liste : « art. 2, 15 et 16 ». */
const AUTRE_ARTICLE = new RegExp(String.raw`(?: ?, ?| ?- ?| (?:et|and|und|e|ou|or|oder|o|a|à|to|bis) )(?:${ANNONCE_ARTICLE})?(${ARTICLE})`, "iuy");
const DATE = new RegExp(String.raw`^(?:er)? ${MOIS}(?!\p{L})`, "u");
const PAGE = /(?<![\p{L}\p{N}])[AF](\d{3,6})(?![\p{L}\p{N}])/gu;
/** « RS 221.213.11 », « rsGE I 4 45.07 », « loi n° 89-462 », « al. 12 ». */
const NUMERO =
  /(?<!\p{L})(?:(?:rs\p{L}{0,3}|lois?|d[ée]crets?|ordonnances?|arr[êe]t[ée]s?|laws?|decrees?|gesetz|dekret|verordnung|legge|decreto|ordinanza)(?: (?:n[°ºo]\.?|nr\.?))?|n[°ºo]\.?|nr\.?|al(?:in[ée]as?)?\.?|abs\.?|cpv\.?) ?((?:\p{L} ?\d+ )?\d+(?:[.\/-]\d+)*)(?![\p{N}%°])/giu;
/** Une date de loi n'est pas son numéro. */
const DATE_ENTIERE = /^\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}$/;
const cleDe = (x: string): string => minuscules(x).replace(/[. ]/g, "");

/** Les numéros officiels d'un texte, chacun derrière ce qui l'annonce. */
function citations(t: string): Citation[] {
  const trouvees: Citation[] = [];
  const ajouter = (genre: Citation["genre"], fin: number, n: string, cle = cleDe(n)) => trouvees.push({ ou: fin - n.length, fin, genre, cle });
  for (const m of t.matchAll(ARTICLES)) {
    let fin = m.index + m[0].length;
    ajouter("article", fin, m[1]);
    for (;;) {
      AUTRE_ARTICLE.lastIndex = fin;
      const x = AUTRE_ARTICLE.exec(t);
      if (!x) break;
      const suite = t.slice(AUTRE_ARTICLE.lastIndex, AUTRE_ARTICLE.lastIndex + 40);
      // « Selon l'article L271-1, 10 jours » et « art. 2, 31 décembre » ne citent qu'un article.
      if (DATE.test(minuscules(suite)) || UNITES.some(([u]) => u === uniteDe(suite))) break;
      fin = AUTRE_ARTICLE.lastIndex;
      ajouter("article", fin, x[1]);
    }
  }
  for (const m of t.matchAll(PAGE)) ajouter("page", m.index + m[0].length, m[1]);
  for (const m of t.matchAll(NUMERO)) if (!DATE_ENTIERE.test(m[1])) ajouter("numero", m.index + m[0].length, m[1], m[1].match(/\d+/g)!.join("."));
  return trouvees;
}
const entiere = (f: Fiche): string => [f.texte, ...f.sources.flatMap((s) => [s.titre, s.version])].join("\n");
/** Ce que les fiches citent. Un article à lettre (« 266o ») se dit aussi sans elle. */
const citees = (fiches: readonly Fiche[], relire: (t: string) => string): Set<string> =>
  new Set(fiches.flatMap((f) => citations(relire(entiere(f)))).flatMap(({ genre, cle }) => [`${genre} ${cle}`, `${genre} ${cle.replace(/(?<=\d)\p{L}+$/u, "")}`]));

/** Un article que la réponse cite et qu'aucune de ces fiches n'écrit comme un article. */
export function articleInconnu(t: string, fiches: readonly Fiche[]): boolean {
  const connus = citees(fiches, (x) => x);
  return citations(t).some((c) => c.genre === "article" && !connus.has(`article ${c.cle}`));
}

/**
 * Le texte sans les numéros officiels des fiches lues, à longueur égale. `relire` : ce que l'écriture contrôlée a fait au texte (« 266o »
 * s'y lit « 2660 »). `appelle` : ce qui précède annonce-t-il un téléphone ? Un numéro officiel n'en est alors plus un.
 */
export function sansCitations(t: string, l: Lectures, relire: (t: string) => string, appelle: (avant: string) => boolean): string {
  if (!l.lues.length) return t;
  const connus = citees(l.lues.map((x) => x.fiche), relire);
  return citations(t)
    .filter((c) => connus.has(`${c.genre} ${c.cle}`) && (c.genre === "article" || !appelle(t.slice(Math.max(0, c.ou - 60), c.ou))))
    .reduce((r, { ou, fin }) => r.slice(0, ou) + "¤".repeat(fin - ou) + r.slice(fin), t);
}

// ---------- Les délais, les taux et les surfaces ----------

const MONNAIE = /€|\$|£|(?<!\p{L})(?:chf|eur|euros?|francs?|fr|centimes?)(?!\p{L})/iu;
/** Ce qu'une fiche dit sans parler d'argent : une phrase qui porte un montant n'y laisse rien. */
const sansArgent = (f: Fiche): string => f.texte.split(/\n|(?<=[.!?])\s/).filter((p) => !MONNAIE.test(p)).join("\n");
const PETITS_MOTS: Record<string, number> = { dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
const DITS_MOTS = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"];
const EN_LETTRES = new RegExp(String.raw`(?<![\p{L}-])(${Object.keys(PETITS_MOTS).join("|")})(?:(?:-| et )(${DITS_MOTS.slice(1).join("|")}))?(?![\p{L}-])`, "giu");
/** « Dix jours » dans la fiche se dit aussi « 10 jours ». */
const enChiffres = (t: string): string => t.replace(EN_LETTRES, (_, d: string, u?: string) => String(PETITS_MOTS[d.toLowerCase()] + Math.max(0, DITS_MOTS.indexOf(u?.toLowerCase() ?? ""))));

/** Le point de « art. 2 », ou celui qui précède « (CO, art. 2.) », ne sépare rien : il s'efface, à longueur égale, avant de couper les phrases. */
export const sansAbreges = (t: string): string => t.replace(/\.(?= \((?:[^()\n]{0,80}[ ,;])?(?:art|§|[AF]\d)[^()\n]{0,120}\))/giu, " ").replace(/(?<!\p{L})(?:arts?|al|let|lett|abs|cpv|ziff|ch)\.(?= )/giu, (x) => `${x.slice(0, -1)} `);

const BIENS = "(?:biens?|maison|appartement|villa|logement|studio|terrain|immeuble|chalet|offre|property|house|home|flat|apartment|plot|offer|wohnung|haus|immobilie|objekt|grundstuck|angebot|casa|appartamento|immobile|terreno|offerta)";
/** Une phrase qui parle du bien, et plus de la règle. */
const DU_BIEN = new RegExp(
  String.raw` (?:(?:ce|cet|cette|votre|notre|this|that|our|your|diese[rsnm]?|unsere?[rsnm]?|ihre?[rsnm]?|quest[oa]?|quell[oa]?|nostr[oa]|vostr[oa]|su[oa]) (?:\p{L}+ )?${BIENS}|(?:il|elle|it|she|es|(?:le|la|l|the|das|die|il|lo) ${BIENS}) (?:fait|mesure|compte|date|dispose|offre|se loue|se vend|coute|comprend|a une surface|measures|dates|costs|offers|has an? (?:surface|area)|misst|kostet|bietet|misura|conta|dispone|costa|ha una superficie)|a vous pour) `,
  "u",
);
/** Une phrase qui parle d'argent : une durée seule s'y dit encore. */
const D_ARGENT = / (?:loyers?|loue\p{L}*|honoraires?|prix|tarifs?|commissions?|provisions?|frais|se vend|cout\p{L}*|rent\p{L}*|fees?|prices?|cost\p{L}*|miet\p{L}*|\p{L}*honorar\p{L}*|\p{L}*preis\p{L}*|kost\p{L}*|gebuhr\p{L}*|affitt\p{L}*|canone|prezz[oi]|onorari\p{L}*|provvigion\p{L}*|spese) /u;

/**
 * Cette phrase sans les nombres que les fiches lues y permettent, à longueur égale. `dite` : la même, avec ses sources ; `nombres` et
 * `forme` : comment le contrôle lit un nombre.
 */
export function sansNombresDesFiches(phrase: string, dite: string, l: Lectures, nombres: RegExp, forme: (n: string) => string): string {
  const n = ` ${normaliser(dite)} `;
  if (DU_BIEN.test(n) || !(dite.includes(SOURCE) || citations(dite).length)) return phrase;
  const argent = D_ARGENT.test(n);
  const mesures = (t: string) => [...t.matchAll(nombres)].map((m) => ({ ou: m.index, fin: m.index + m[0].length, n: forme(m[0]), unite: uniteDe(t.slice(m.index + m[0].length)) })).filter((x) => x.unite);
  const permis = new Set(l.lues.flatMap(({ fiche }) => mesures(enChiffres(sansArgent(fiche)))).map((x) => `${x.n} ${x.unite}`));
  return mesures(phrase)
    .filter((x) => permis.has(`${x.n} ${x.unite}`) && (!argent || DUREES.includes(x.unite!)))
    .reduce((r, { ou, fin }) => r.slice(0, ou) + "¤".repeat(fin - ou) + r.slice(fin), phrase);
}

// ---------- Les montants ----------

const MONTANTS = /(?:(\d[\d ]*?) (?:à|et|ou) )?(\d[\d ]*)(?:,\d+)? ?(?:€|(?:euros?|francs?|CHF)(?!\p{L}))/gu;
/** Les montants des fiches lues, sans leurs centimes. */
const montantsDe = (l: Lectures): Set<number> =>
  new Set(l.lues.flatMap(({ fiche }) => [...fiche.texte.replace(/[^\S\n]/gu, " ").matchAll(MONTANTS)].flatMap((m) => [m[1], m[2]].filter(Boolean).map((x) => Number(x.replace(/\D/g, ""))))));

const VALEURS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30,
  quarante: 40, cinquante: 50, soixante: 60, septante: 70, huitante: 80, octante: 80, nonante: 90, dizaine: 10, douzaine: 12, quinzaine: 15, vingtaine: 20, trentaine: 30, quarantaine: 40, cinquantaine: 50,
  demi: 0.5, demie: 0.5, half: 0.5, halb: 0.5, halbe: 0.5, halben: 0.5, halber: 0.5, halbes: 0.5, einhalb: 0.5, anderthalb: 1.5, mezzo: 0.5, mezza: 0.5,
  cent: 100, cents: 100, centaine: 100, centaines: 100, mille: 1e3, millier: 1e3, milliers: 1e3, million: 1e6, millions: 1e6,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  dozen: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, hundreds: 100, thousand: 1e3, thousands: 1e3,
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eines: 1, eins: 1, zwei: 2, drei: 3, vier: 4, funf: 5, fuenf: 5, sechs: 6, sech: 6, sieben: 7, sieb: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12, zwoelf: 12, zwanzig: 20, dreissig: 30,
  vierzig: 40, funfzig: 50, fuenfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, hundert: 100, tausend: 1e3, und: 0,
  uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17,
  diciotto: 18, diciannove: 19, venti: 20, vent: 20, trenta: 30, trent: 30, quaranta: 40, quarant: 40, cinquanta: 50, cinquant: 50, sessanta: 60, sessant: 60, settanta: 70, settant: 70, ottanta: 80, ottant: 80, novanta: 90, novant: 90, cento: 100, mila: 1e3,
  decina: 10, dozzina: 12, quindicina: 15, ventina: 20, trentina: 30,
  k: 1e3,
};
const PARTIES = Object.keys(VALEURS).filter((x) => x !== "k").sort((a, b) => b.length - a.length);
/** « Quindicimila », « fünfzehntausend » : les nombres d'un mot, ou rien s'il dit autre chose. */
function partiesDe(brut: string): number[] | null {
  if (!brut) return null;
  const mot = brut.replaceAll("ß", "ss").replace(/aines$/, "aine");
  const m = /^(\d+)(k?)$/.exec(mot);
  if (m) return [Number(m[1]), ...(m[2] ? [1e3] : [])];
  if (Object.hasOwn(VALEURS, mot)) return [VALEURS[mot]];
  if (mot.length > 40) return null;
  const couper = (x: string): number[] | null => {
    if (!x) return [];
    for (const p of PARTIES) {
      const reste = x.startsWith(p) ? couper(x.slice(p.length)) : null;
      if (reste) return [VALEURS[p], ...reste];
    }
    return null;
  };
  return couper(mot);
}
const LIAISON = /^(?:et|and|und|e)$/;
/** « Une dizaine », « trois dizaines », « una trentina », « a dozen ». */
const COLLECTIF = /(?:aines?|ina|dozen)$/;
/** Le nombre qui commence au mot `i`, et son dernier mot : « vingt et un » en fait un, « deux et trois mois » deux. */
function lireNombre(mots: readonly string[], i: number): { v: number; fin: number; lettres: boolean } | null {
  let n = LIAISON.test(mots[i]) ? null : partiesDe(mots[i]);
  if (!n) return null;
  let [total, cours, fin, lettres] = [0, 0, i, false];
  /** Le premier nombre d'un mot continue-t-il celui des mots d'avant, derrière cette liaison ? */
  const suit = (v: number, lie: string, mot: string): boolean => {
    const r = cours % 100;
    if (/^\d/.test(mot)) return false;
    if (v === 0.5) return lie !== "";
    if (v >= 100) return lie === "";
    if (r === 0) return lie !== "et";
    if (r < 10 && COLLECTIF.test(mot)) return lie === "";
    if (r === 4 && v === 20) return lie === "" && /^vingt/.test(mot);
    if (v < 10) return r % 10 === 0 && (r > 10 || v > 6) && (lie === "" || (lie === "et" && v === 1));
    return (r === 60 || r === 80) && v < 20 && (lie === "" || v === 11);
  };
  for (;;) {
    for (const v of n)
      if (v === 100) cours = (cours || 1) * 100;
      else if (v >= 1e3) [total, cours] = [total + (cours || 1) * v, 0];
      // « Trois dizaines » en font trente, « quatre-vingt » quatre-vingts.
      else if (cours % 100 > 0 && COLLECTIF.test(mots[fin])) cours *= v;
      else cours += cours % 100 === 4 && /^vingt/.test(mots[fin]) ? 76 : v;
    lettres ||= !/^\d+$/.test(mots[fin]);
    const lie = LIAISON.test(mots[fin + 1] ?? "") ? mots[fin + 1] : "";
    const suivant = fin + (lie ? 2 : 1);
    n = partiesDe(mots[suivant] ?? "");
    if (!n || !suit(n[0], lie, mots[suivant])) return { v: total + cours, fin, lettres };
    fin = suivant;
  }
}
/** Ce qui suit un petit montant : « douze par mètre carré ». */
const PAR = /^(?:par|per|pro|au|le|je|al)$/;
const PLAFOND = / (?:plafon\p{L}*|amendes?|montants?|maximum|honoraires?|frais|emoluments?|caps?|capped|fines?|fees?|limit\p{L}*|busse\p{L}*|gebuhr\p{L}*|hochst\p{L}*|mult[ae]|tetto|massim\p{L}*|onorari\p{L}*|spese) /u;

/** Un montant d'une fiche lue, en lettres ou abrégé (« trois mille », « 3k ») ; à partir de mille, tout autre aussi, sauf une année. */
export function montantDit(t: string, l: Lectures): boolean {
  const montants = montantsDe(l);
  if (!montants.size) return false;
  return t.split(/[.!?;,:()\n]/).some((brut) => {
    const p = normaliser(brut);
    const mots = p.split(" ");
    for (let i = 0; i < mots.length; i++) {
      const debut = i;
      const nombre = lireNombre(mots, i);
      if (!nombre) continue;
      const { v, lettres } = nombre;
      i = nombre.fin;
      const suite = mots.slice(i + 1).join(" ");
      if (!v || UNITES.some(([, r]) => r.test(suite)) || (v === 100 && /^(?:pour|per|pro)$/.test(mots[debut - 1] ?? ""))) continue;
      // En chiffres, le contrôle des nombres suffit, sauf à un seul.
      if (!lettres && v > 9) continue;
      if (v >= 1e3 && !(v >= 1900 && v < 2100)) return true;
      if (montants.has(v) && (v >= 100 || (v > 1 && (PAR.test(mots[i + 1] ?? "") || (!suite && PLAFOND.test(` ${p} `)))))) return true;
    }
    return false;
  });
}

// ---------- Les mesures en lettres ----------

/** Une mesure dite. `cle` : son nombre et son unité, avec l'adjectif qui la change (« 30 jour », « 3 dernier an »). */
interface Mesure {
  n: number;
  unite: string;
  cle: string;
  lettres: boolean;
}
/** Ce qui lie les deux nombres d'une plage : « dix à quinze jours », « dix (10) jours ». */
const PLAGE = /^(?:a|et|ou|to|or|and|bis|und|oder|o|e|voire)$/;
/** Un adjectif qui ne change pas ce qui se compte ; ceux qui le changent restent dans la mesure. */
const NEUTRE = /^(?:seule?|premier\p{L}*|first|ersten?|prim[io]|prochain\p{L}*|next|nachsten?|prossim[io]|full|whole|ganze?[nrs]?|volle?[nrs]?|inter[io]|calendar|consecutive|single)$/u;
const DERNIER = /^(?:dernier\p{L}*|last|past|letzten?|ultim[io])$/u;
const OUVRE = /^(?:ouvr\p{L}*|working|business|lavorativ[io]|ferial[ie])$/u;
/** « La fin d'un mois », « un jour férié » : rien ne se compte. */
const SANS_COMPTER = / (?:fin|debut|cours|end|beginning|ende|anfang|fine|inizio) (?:(?:d|de|of|di) )?$/;
const PAS_COMPTE = /^(?:feri\p{L}*|chome|ouvr\p{L}*|ou|de (?:visite|votre|son)|donne|public|di visita) /u;
const ET_DEMI = /^(?:et demie?|and half|e mezz[oa]|und (?:ein(?:en?)? )?halb\p{L}*) /u;

/** Les mots d'un texte, prêts à mesurer : « dreißigtägige » s'y lit « dreissig tage », « zehn Werktage » « zehn working tage ». */
const motsMesures = (t: string): string[] =>
  normaliser(t.replace(/%/g, " pour cent "))
    .replace(/(?:werk|arbeits|geschafts)(?=tage?)/g, "working ")
    .replace(/kalender(?=tage?)/g, "")
    .replace(/(tag|woch|monat|jahr)(?:ig\p{L}{0,2}|e?n?s?frist)(?= |$)/gu, " $1e")
    .replace(/ half an? /g, " half ").replace(/ a half /g, " half ")
    .split(/ +/);

/** Les mesures d'un texte, en chiffres ou en lettres. Un nombre décimal ou groupé se lit ailleurs. */
export function mesuresDites(t: string): Mesure[] {
  const trouvees: Mesure[] = [];
  for (const brut of t.replace(/\d+(?:[.,'’]\d+)+|(?<!\d)\d{1,3}(?: \d{3})+(?!\d)/g, "0").split(/[.,;:!?\n]/)) {
    const mots = motsMesures(brut);
    // Les nombres qui attendent l'unité du suivant.
    let plage: { v: number; lettres: boolean; fin: number }[] = [];
    for (let i = 0; i < mots.length; i++) {
      const un = /^an?$/.test(mots[i]) && /^(?:day|week|month|year|hour)$/.test(mots[i + 1] ?? "") && !/^(?:once|twice|times|days?|weeks?|months?)$/.test(mots[i - 1] ?? "");
      const nombre = un ? { v: 1, fin: i, lettres: true } : lireNombre(mots, i);
      if (!nombre) continue;
      const avant = plage.at(-1);
      if (avant && !(i === avant.fin + 1 && avant.v > 1 && /^\d/.test(mots[i])) && !(i === avant.fin + 2 && PLAGE.test(mots[i - 1]))) plage = [];
      const debut = i;
      i = nombre.fin;
      let j = i + 1;
      if (COLLECTIF.test(mots[i]) && /^(?:d|de|di|of)$/.test(mots[j] ?? "")) j++;
      const uniteEn = (k: number): [string, number] | null => {
        // « Eine an den Käufer » : « an » seul n'est une année que derrière « un ».
        if (mots[k] === "an" && !/^(?:un|\d+)$/.test(mots[k - 1])) return null;
        const suite = mots.slice(k, k + 3).join(" ");
        for (const [u, r] of UNITES) {
          const m = r.exec(suite);
          if (m) return [u, k + m[0].split(" ").length];
        }
        return null;
      };
      let adjectif = "";
      let u = uniteEn(j);
      if (!u && (mots[j] ?? "").length > 2 && !OUTILS.test(mots[j]) && !partiesDe(mots[j])) {
        u = uniteEn(j + 1);
        // « Un nouveau mois » ne compte rien.
        if (u && nombre.v === 1 && !NEUTRE.test(mots[j])) u = null;
        if (u) adjectif = NEUTRE.test(mots[j]) ? "" : DERNIER.test(mots[j]) ? "dernier " : OUVRE.test(mots[j]) ? "ouvre " : `${mots[j]} `;
      }
      if (!u) {
        plage.push(nombre);
        continue;
      }
      const suite = `${mots.slice(u[1], u[1] + 3).join(" ")} `;
      const compte = nombre.v !== 1 || (!SANS_COMPTER.test(` ${mots.slice(Math.max(0, debut - 2), debut).join(" ")} `) && !PAS_COMPTE.test(suite));
      if (!adjectif && OUVRE.test(mots[u[1]] ?? "")) adjectif = "ouvre ";
      const demi = ET_DEMI.test(suite) ? 0.5 : 0;
      if (compte) for (const { v, lettres } of [...plage, { ...nombre, v: nombre.v + demi }]) if (v) trouvees.push({ n: v, unite: u[0], cle: `${v} ${adjectif}${u[0]}`, lettres });
      plage = [];
      i = u[1] - 1;
    }
  }
  return trouvees;
}

/** Ce que les fiches lues mesurent, en chiffres ou en lettres. */
export const mesuresDesFiches = (l: Lectures): Set<string> => new Set(l.lues.flatMap(({ fiche }) => mesuresDites(fiche.texte).map((m) => m.cle)));

/** Ce que l'entreprise a écrit ou qu'un geste a rendu : des mesures entières, et des nombres sans unité. */
export interface Permises {
  mesures: ReadonlySet<string>;
  nombres: ReadonlySet<string>;
}
/**
 * Une mesure de cette phrase, en lettres ou d'un seul chiffre, que personne n'a écrite : ni une fiche lue, avec cette unité, ni
 * l'entreprise, ni un geste. `dite` : la phrase avec ses sources. `bien` : elle nomme une référence, et la fiche n'y vaut rien. Dans la
 * phrase d'une règle (`droit`, ou un article cité), un nombre sans unité ne vaut pas une mesure, et « un mois » en est une. Le contrôle
 * des heures lit déjà les autres « deux heures ».
 */
export function mesureInconnue(dite: string, fiches: ReadonlySet<string>, permises: Permises, bien: boolean, droit: (phrase: string) => boolean): boolean {
  const l = mesuresDites(dite).filter((m) => m.lettres || m.n < 10 || m.unite === "heure");
  if (!l.length) return false;
  const n = ` ${normaliser(dite)} `;
  const citee = dite.includes(SOURCE) || citations(dite).length > 0;
  const regle = citee || droit(dite);
  const [duBien, argent] = [bien || DU_BIEN.test(n), D_ARGENT.test(n)];
  return l.some((m) => {
    if (!regle && (m.n === 1 || (m.unite === "heure" && m.n <= 24))) return false;
    if (permises.mesures.has(m.cle) || (!regle && permises.nombres.has(String(m.n)))) return false;
    return duBien || !fiches.has(m.cle) || (argent && !citee && m.lettres && !DUREES.includes(m.unite));
  });
}
