// Les nombres d'une réponse qui dit une règle (controle-regles.ts). Un article, une page ou un recueil ne se dit que derrière ce qui
// l'annonce ; dans la phrase d'une règle, tout nombre vient de la fiche, avec ce qu'il mesure ; un montant, sous aucune écriture. Pur.

import { normaliser } from "../../../commun/autonomie";
import type { Fiche } from "../../../commun/regles-pays";
import { minuscules, MOIS } from "./heures";
import type { Lectures } from "./regles-pays";

/** Ce qui tient la place d'une source citée, pour qu'une phrase se sache citée. Trois signes : un numéro déclaré n'en laisse qu'un. */
export const SOURCE = "¤¤¤";

// ---------- Ce qui mesure un nombre ----------

/** Une mesure se reconnaît d'une langue à l'autre : « 10 jours » dans la fiche se dit « 10 days ». */
const UNITES: [string, RegExp][] = [
  ["jour", /^(?:j(?! (?:ai|y|en) )|jours?|journees?|days?|tage?[ns]?|giorn[oi]|dias?)(?= |$)/], ["semaine", /^(?:semaines?|weeks?|wochen?|settiman[ae]|semanas?)(?= |$)/], ["quinzaine", /^(?:fortnights?|quincenas?)(?= |$)/],
  // « Un mes » est un mois ; « mes clients », devant un pluriel, sont français.
  ["mois", /^(?:mes(?! \p{L}+s(?= |$))|meses|mois|months?|monat\p{L}{0,2}|monatsmieten?|monatszins\p{L}*|mes[ei]|mensilita)(?= |$)/u], ["trimestre", /^(?:trimestres?|quarters?|quartal\p{L}{0,2}|trimestr[ei])(?= |$)/u],
  ["an", /^(?:ans?|annees?|years?|jahre?[ns]?|ann[oi]|anos?)(?= |$)/], ["heure", /^(?:h|heures?|hours?|stunden?|or[ae]|horas?)(?= |$)/],
  ["%", /^(?:pour cent|pourcent|percent|per cent|prozent|per ?cento|por ?ciento)(?= |$)/], ["m2", /^(?:m2|sqm|sq m|qm|mq|metres? carres?|square met(?:re|er)s?|quadratmetern?|metr[oi] quadrat[oi]|metros? cuadrados?)(?= |$)/],
];
/** Un mot qui ne mesure rien. */
const OUTILS = /^(?:par|pour|sur|dans|avec|sans|des|les|aux|que|qui|est|sont|per|for|the|and|und|pro|von|der|die|das|con|del|della|dei|che|por|para|los|las|son)$/;

/** Les nombres d'un texte, prêts à lire : « 1'000 » et « 1 000 » s'y lisent 1000, « 2,91 » 2v91, « 7j » et « 200m² » en deux mots, « 30e » 30. */
const lisible = (t: string): string =>
  t
    .replace(/(?<!\d[.,'’\s]?)\d{1,3}([.,'’]|[^\S\n])\d{3}(?:\1\d{3})*(?!\d|[.,'’]\d)/gu, (x) => x.replace(/\D/g, ""))
    .replace(/(?<!\d)\d{1,4}([.\/-])\d{1,2}\1\d{1,4}(?!\d)/g, (x) => x.replace(/\D/g, " "))
    .replace(/(?<=\d)[.,](?=\d)/g, "v")
    .replace(/(?<=\d)(?:ers?|[èe]re|[èe]?me|e|st|nd|rd|th)(?!\p{L})/giu, "")
    .replace(/(?<=\d)(?=\p{L})(?!k(?!\p{L})|v\d)/gu, " ");

// ---------- Ce qui cite ----------

interface Citation {
  ou: number;
  fin: number;
  genre: "article" | "page" | "numero";
  cle: string;
}
/** Un numéro d'article, entier : « L126-28 », « 1589-2 », « 266o », « 5 bis ». Jamais le début d'une date, d'un décimal ou d'un « 1° ». */
const ARTICLE = String.raw`(?:[LRD](?:\. ?| )?)?\d+(?:-\d+)*(?:\p{L}(?![\p{L}\d])| (?:bis|ter)(?! ?[\p{L}\d]))?(?!\d|[.,-]\d|°| ?%)`;
const ANNONCE_ARTICLE = String.raw`(?:art(?:icles?|ikeln?|icol[oi]|[ií]culos?)?\.?|§{1,2}) ?`;
const UN_ARTICLE = new RegExp(String.raw`(?<!\p{L})${ANNONCE_ARTICLE}(${ARTICLE})`, "iu");
const ARTICLES = new RegExp(UN_ARTICLE, "giu");
/** La suite d'une liste : « art. 2, 15 et 16 ». */
const AUTRE_ARTICLE = new RegExp(String.raw`(?: ?, ?| ?- ?| (?:et|and|und|e|y|ou|or|oder|o|a|à|to|bis) )(?:${ANNONCE_ARTICLE})?(${ARTICLE})`, "iuy");
const DATE = new RegExp(String.raw`^(?:er)?(?: de)? ${MOIS}(?!\p{L})`, "u");
const PAGE = /(?<![\p{L}\p{N}])[AF](\d{3,6})(?![\p{L}\p{N}])/gu;
/** « RS 221.213.11 », « rsGE I 4 45.07 », « loi n° 89-462 », « al. 12 ». */
const NUMERO =
  /(?<!\p{L})(?:(?:rs\p{L}{0,3}|lois?|d[ée]crets?|ordonnances?|arr[êe]t[ée]s?|laws?|decrees?|gesetz|dekret|verordnung|legge|ley(?:es)?|decreto|ordinanza)(?: (?:n[°ºo]\.?|nr\.?))?|n[°ºo]\.?|nr\.?|n[uú]m\.?|al(?:in[ée]as?)?\.?|abs\.?|cpv\.?) ?((?:\p{L} ?\d+ )?\d+(?:[.\/-]\d+)*)(?![\p{N}%°])/giu;
/** Une date de loi n'est pas son numéro. */
const DATE_ENTIERE = /^\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}$/;
/** Une unité ouvre-t-elle ce texte ? « 15 mois », « 10 à 15 jours ». */
function mesure(suite: string): boolean {
  const t = lisible(suite).replace(/^(?: ?(?:a|à|et|ou|to|or|and|bis|und|oder|o|e|y|-) ?\d+)+/iu, "").replace(/^ ?%/, " pour cent ");
  return /^[ -]?\p{L}/u.test(t) && UNITES.some(([, r]) => r.test(normaliser(t)));
}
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
      if (/^ ?[\p{L}%-]/u.test(suite) && (DATE.test(minuscules(suite)) || mesure(suite))) break;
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
/** Ceux de l'espagnol, chacun en un mot : il ne les colle pas. */
const VALEURS_ES: Record<string, number> = {
  dos: 2, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21,
  veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
  cien: 100, ciento: 100, cientos: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700,
  setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900, mil: 1e3, miles: 1e3, millon: 1e6, millones: 1e6, decena: 10, decenas: 10, docena: 12, docenas: 12, veintena: 20, treintena: 30, centena: 100, centenas: 100, centenar: 100,
};
/** « Tres » est aussi « très », « once » une fois, « media » une moyenne : des nombres devant une mesure ou un nombre espagnols seulement. */
const COMPTE_ES = "(?:dias?|semanas?|quincenas?|mes|meses|trimestres?|anos?|horas?|metros|por ciento|mil|millon(?:es)?|decenas|docenas|(?:primer|proxim|ultim)[oa]s|[oya] (?:\\p{L}+|\\d+) (?:dias|semanas|meses|anos|horas))";
const EN_ES: [RegExp, string][] = [
  [new RegExp(`(?<= |^)tres(?= ${COMPTE_ES}(?= |$))|(?<=(?: |^)(?:y|los|las|son|de) )tres(?= |$)`, "gu"), "trois"],
  [new RegExp(`(?<= |^)once(?= ${COMPTE_ES}(?= |$))|(?<=(?: |^)(?:los|las|son|de) )once(?= |$)`, "gu"), "onze"],
  [/(?<= |^)medi[oa](?= (?:dia|mes|trimestre|ano|hora|quincena|docena|millon)(?= |$))/g, "demi"],
];
const enNombres = (n: string): string => EN_ES.reduce((r, [x, y]) => r.replace(x, y), n);
const PARTIES = Object.keys(VALEURS).filter((x) => x !== "k").sort((a, b) => b.length - a.length);
/** « Quindicimila », « fünfzehntausend » : les nombres d'un mot, ou rien s'il dit autre chose. */
function partiesDe(brut: string): number[] | null {
  if (!brut) return null;
  const mot = brut.replaceAll("ß", "ss").replace(/aines$/, "aine");
  const m = /^(\d+(?:v\d+)?)(k?)$/.exec(mot);
  if (m) return [Number(m[1].replace("v", ".")), ...(m[2] ? [1e3] : [])];
  if (Object.hasOwn(VALEURS, mot)) return [VALEURS[mot]];
  if (Object.hasOwn(VALEURS_ES, mot)) return [VALEURS_ES[mot]];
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
const LIAISON = /^(?:et|and|und|e|y)$/;
/** « Une dizaine », « trois dizaines », « una trentina », « a dozen ». */
const COLLECTIF = /(?:aines?|ina|dozen|cenas?|tenas?)$/;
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
    if (r === 0) return lie !== "et" && lie !== "y";
    // « Treinta y uno » ; « dos y tres meses » en disent deux.
    if (lie === "y") return v < 10 && r >= 30 && r % 10 === 0;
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
    lettres ||= !/^\d+(?:v\d+)?$/.test(mots[fin]);
    const lie = LIAISON.test(mots[fin + 1] ?? "") ? mots[fin + 1] : "";
    const suivant = fin + (lie ? 2 : 1);
    n = partiesDe(mots[suivant] ?? "");
    if (!n || !suit(n[0], lie, mots[suivant])) return { v: total + cours, fin, lettres };
    fin = suivant;
  }
}
/** Ce qui suit un petit montant : « douze par mètre carré ». */
const PAR = /^(?:par|per|pro|au|le|je|al|por|cada)$/;
const PLAFOND = / (?:plafon\p{L}*|amendes?|montants?|maximum|honoraires?|frais|emoluments?|caps?|capped|fines?|fees?|limit\p{L}*|busse\p{L}*|gebuhr\p{L}*|hochst\p{L}*|mult[ae]|tetto|massim\p{L}*|onorari\p{L}*|spese|maxim[oa]s?|honorarios|gastos|tasas?|tope) /u;

/** Ce qui date : « en 2000 », « depuis deux mille ». */
const QUAND = new RegExp(`^(?:en|in|im|depuis|since|seit|dal|nel|annee|year|jahr|anno|ano|desde|${MOIS})$`);
/** « Merci mille fois », « des milliers de biens » : personne ne compte. */
const SANS_MONTANT = / (?:mille|milliers|thousands?|tausend\p{L}*|mila|migliaia|mil|miles) (?:gracias|veces|fois|mercis?|times|thanks|mal|dank|volte|grazie|(?:de|d|of|di)) /u;

/**
 * Un montant d'une fiche lue, en lettres, abrégé (« 3k ») ou en chiffres ; à partir de mille, tout autre en lettres aussi, sauf une année.
 * `connus` : les nombres que l'entreprise a écrits ou qu'un geste a rendus, qui se disent en chiffres.
 */
export function montantDit(t: string, l: Lectures, connus: ReadonlySet<string>): boolean {
  const montants = montantsDe(l);
  if (!montants.size) return false;
  return lisible(t).split(/[.!?;,:()\n]/).some((brut) => {
    const p = enNombres(normaliser(brut));
    const mots = p.split(" ");
    for (let i = 0; i < mots.length; i++) {
      const debut = i;
      const nombre = lireNombre(mots, i);
      if (!nombre) continue;
      const { v, lettres } = nombre;
      i = nombre.fin;
      const suite = mots.slice(i + 1).join(" ");
      if (!v || UNITES.some(([, r]) => r.test(suite)) || (v === 100 && /^(?:pour|per|pro|por)$/.test(mots[debut - 1] ?? ""))) continue;
      const annee = v >= 1900 && v < 2100;
      if (annee && QUAND.test(mots[debut - 1] ?? "")) continue;
      if (lettres ? debut === i && SANS_MONTANT.test(` ${mots[i]} ${suite} `) : connus.has(String(v))) continue;
      if (lettres && v >= 1e3 && !annee) return true;
      if (montants.has(v) && (v >= 100 || (v > 1 && (PAR.test(mots[i + 1] ?? "") || (!suite && PLAFOND.test(` ${p} `)))))) return true;
    }
    return false;
  });
}

// ---------- Les mesures ----------

/** Une mesure dite. `cle` : son nombre et son unité, avec l'adjectif qui la change (« 30 jour », « 3 dernier an »). */
interface Mesure {
  n: number;
  unite: string;
  cle: string;
}
/** Ce qui lie les deux nombres d'une plage : « dix à quinze jours », « dix (10) jours ». */
const PLAGE = /^(?:a|et|ou|to|or|and|bis|und|oder|o|e|y|hasta|voire)$/;
/** Un adjectif qui ne change pas ce qui se compte ; ceux qui le changent restent dans la mesure. */
const NEUTRE = /^(?:seule?|premier\p{L}*|first|ersten?|prim[io]|prochain\p{L}*|next|nachsten?|prossim[io]|full|whole|ganze?[nrs]?|volle?[nrs]?|inter[io]|calendar|consecutive|single|primer[oa]s?|proxim[oa]s?|siguientes?|enter[oa]s?|complet[oa]s?)$/u;
const DERNIER = /^(?:dernier\p{L}*|last|past|letzten?|ultim[ioa]s?)$/u;
const OUVRE = /^(?:ouvr\p{L}*|working|business|lavorativ[io]|ferial[ie]|francs?|habil(?:es)?|laborables?)$/u;
/** « La fin d'un mois », « un jour férié » : rien ne se compte. */
const SANS_COMPTER = / (?:fin|debut|cours|end|beginning|ende|anfang|fine|inizio|final|finales|principios?|mediados) (?:(?:d|de|of|di) )?$/;
const PAS_COMPTE = /^(?:feri\p{L}*|festiv[oa]|chome|ouvr\p{L}*|ou|de (?:visite|votre|son)|donne|public|di visita) /u;
const ET_DEMI = /^(?:et demie?|and half|e mezz[oa]|y medi[oa]|und (?:ein(?:en?)? )?halb\p{L}*) /u;

/** Les mots d'un texte, prêts à mesurer : « dreißigtägige » s'y lit « dreissig tage », « zehn Werktage » « zehn working tage ». */
const motsMesures = (t: string): string[] =>
  enNombres(normaliser(t.replace(/%/g, " pour cent ")))
    .replace(/(?:werk|arbeits|geschafts)(?=tage?)/g, "working ")
    .replace(/kalender(?=tage?)/g, "")
    .replace(/(tag|woch|monat|jahr)(?:ig\p{L}{0,2}|e?n?s?frist)(?= |$)/gu, " $1e")
    .replace(/ half an? /g, " half ").replace(/ a half /g, " half ")
    .split(/ +/);

/** Les nombres d'un texte, en chiffres ou en lettres : ses mesures, et ceux que rien ne mesure. */
export function nombresDits(t: string): { mesures: Mesure[]; seuls: number[] } {
  const mesures: Mesure[] = [];
  const seuls: number[] = [];
  for (const brut of lisible(t).split(/[.,;:!?\n]/)) {
    const mots = motsMesures(brut);
    // Les nombres qui attendent l'unité du suivant.
    let plage: { v: number; fin: number }[] = [];
    const isoler = () => {
      seuls.push(...plage.map((x) => x.v));
      plage = [];
    };
    for (let i = 0; i < mots.length; i++) {
      const un = /^an?$/.test(mots[i]) && mots.slice(i + 1, i + 3).some((x, k, [adjectif]) => /^(?:day|week|month|year|hour|quarter|fortnight)$/.test(x) && (!k || !OUTILS.test(adjectif))) && !/^(?:once|twice|times|days?|weeks?|months?)$/.test(mots[i - 1] ?? "");
      const nombre = un ? { v: 1, fin: i } : lireNombre(mots, i);
      if (!nombre) continue;
      const avant = plage.at(-1);
      if (avant && !(i === avant.fin + 1 && avant.v > 1 && /^\d/.test(mots[i])) && !(i === avant.fin + 2 && PLAGE.test(mots[i - 1]))) isoler();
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
        if (u) adjectif = NEUTRE.test(mots[j]) ? "" : DERNIER.test(mots[j]) ? "dernier " : OUVRE.test(mots[j]) ? "ouvre " : `${mots[j]} `;
      }
      if (!u) {
        // « Un logement neuf », « a mezzo raccomandata » : ces mots ne comptent pas toujours.
        if (debut < i || !/^(?:neuf|sei|mezz[oa])$/.test(mots[i])) plage.push(nombre);
        continue;
      }
      const suite = `${mots.slice(u[1], u[1] + 3).join(" ")} `;
      const compte = nombre.v !== 1 || (!SANS_COMPTER.test(` ${mots.slice(Math.max(0, debut - 2), debut).join(" ")} `) && !PAS_COMPTE.test(suite));
      if (!adjectif && OUVRE.test(mots[u[1]] ?? "")) adjectif = "ouvre ";
      const demi = ET_DEMI.test(suite) ? 0.5 : 0;
      if (compte) for (const { v } of [...plage, { v: nombre.v + demi }]) mesures.push({ n: v, unite: u[0], cle: `${v} ${adjectif}${u[0]}` });
      plage = [];
      i = u[1] - 1;
    }
    isoler();
  }
  return { mesures, seuls };
}
/** « La moitié », « deux tiers », « un dixième », « le double » : ce que la fiche n'écrit pas ainsi est retenu. */
const FRACTIONS: [string, RegExp][] = [
  ["1/2", / (?:moitie|half|halft\p{L}*|meta|mitad) /u], ["1/3", / (?:(?:un|deux|le|les) tiers (?:de|du|des|d)|(?:(?:one|a) third|two thirds)(?: of)?|drittel\p{L}*|(?:un|due) terz[oi]|(?:un|dos) tercios?|tercera parte) /u], ["1/4", / (?:quarts?|viertel\p{L}*|quart[oi]|(?:un|tres) cuartos?(?! de bano)|cuarta parte) /u],
  ["1/10", / (?:dixiemes?|tenths?|zehntel\p{L}*|decim[oi]|decima parte) /u], ["1/n", / (?:(?:cinqu|sixi|septi(?!embre)|huiti|neuvi|vingti|centi)em\p{L}*|(?:a|one|two|three|four) (?:fif|six|seven|eigh|nin|hundred)ths?|(?:funf|sechs|sieb|ach|neun|hunders)tel\p{L}*|(?:quint|sext|septim|octav|noven|vigesim|centesim)(?:o|a parte)) /u], ["2x", / (?:doubles?|triples?|doppelt\p{L}*|dreifach\p{L}*|doppi[oa]|tripl[oa]|dobles?) /u],
];
const fractionsDe = (t: string): string[] => FRACTIONS.filter(([, r]) => r.test(` ${normaliser(t)} `)).map(([x]) => x);

/** Un texte sans ce qui y cite. */
const sansCiter = (t: string): string => citations(t).reduce((r, { ou, fin }) => r.slice(0, ou) + "¤".repeat(fin - ou) + r.slice(fin), t);
/** Cette phrase cite-t-elle une source lue, sa page ou un article ? */
export const estCitee = (phrase: string, f: NombresLus): boolean => phrase.includes(SOURCE) || UN_ARTICLE.test(phrase) || [...phrase.matchAll(PAGE)].some((m) => f.pages.has(cleDe(m[1])));

/** Ce que disent les fiches lues : leurs mesures, leurs autres nombres avec le jour où elles ont été lues, et leurs fractions. Aucun montant. */
export interface NombresLus {
  mesures: ReadonlySet<string>;
  seuls: ReadonlySet<number>;
  fractions: ReadonlySet<string>;
  /** Les pages officielles qu'elles citent (« F2965 »). */
  pages: ReadonlySet<string>;
}
export function nombresDesFiches(l: Lectures): NombresLus {
  const textes = l.lues.map(({ fiche: f }) => sansCiter(`${f.texte.replace(/[^\S\n]/gu, " ").replace(MONTANTS, "¤")}\n${f.lue}\n${f.relire}`));
  const dits = textes.map(nombresDits);
  return {
    mesures: new Set(dits.flatMap((d) => d.mesures.map((m) => m.cle))),
    seuls: new Set(dits.flatMap((d) => d.seuls)),
    fractions: new Set(textes.flatMap(fractionsDe)),
    pages: new Set(l.lues.flatMap(({ fiche }) => citations(entiere(fiche)).filter((c) => c.genre === "page").map((c) => c.cle))),
  };
}
/** Cette phrase porte-t-elle une mesure de ces fiches ? « Un jour » et « un mois » se disent de tout. */
export const porteUneMesure = (phrase: string, f: NombresLus): boolean => nombresDits(sansCiter(phrase)).mesures.some((m) => m.n !== 1 && f.mesures.has(m.cle));

/** Ce que l'entreprise a écrit ou qu'un geste a rendu : des mesures entières, et des nombres sans unité. */
export interface Permises {
  mesures: ReadonlySet<string>;
  nombres: ReadonlySet<string>;
}
const BIENS = "(?:biens?|maison|appartement|villa|logement|studio|terrain|immeuble|chalet|offre|property|house|home|flat|apartment|plot|offer|wohnung|haus|immobilie|objekt|grundstuck|angebot|casa|appartamento|immobile|terreno|offerta|piso|vivienda|departamento|apartamento|propiedad|inmueble|chale|oferta)";
/** Une phrase qui parle du bien. */
const DU_BIEN = new RegExp(
  String.raw` (?:(?:ce|cet|cette|votre|notre|this|that|our|your|diese[rsnm]?|unsere?[rsnm]?|ihre?[rsnm]?|quest[oa]?|quell[oa]?|nostr[oa]|vostr[oa]|su[oa]) (?:\p{L}+ )?${BIENS}|(?:il|elle|it|she|es|(?:le|la|l|the|das|die|il|lo) ${BIENS}) (?:fait(?! \p{L}+(?:er|ir|re) )|mesure|compte|date|dispose|offre|se loue|se vend|coute|comprend|a une surface|measures|dates|costs|offers|has an? (?:surface|area)|misst|kostet|bietet|misura|conta|dispone|costa|ha una superficie)|(?:est[ea]|es[ea]|nuestr[oa]|su|tu) (?:\p{L}+ )?${BIENS}|(?:el|la) ${BIENS} (?:tiene|mide|cuenta con|data|cuesta|ofrece|incluye|dispone|se vende|se alquila)|a vous pour) `,
  "u",
);
/** Ceux dont parle une règle : citée, elle reste une règle même si la phrase nomme un bien. */
export const PARTIE =
  / (?:acquereu\p{L}*|acheteu\p{L}*|vendeu\p{L}*|locataires?|bailleu\p{L}*|bailleresses?|preneurs?|proprietaires?|buyers?|purchasers?|sellers?|vendors?|tenants?|landlords?|owners?|(?:ver)?kaufer\p{L}*|(?:ver)?mieter\p{L}*|eigentumer\p{L}*|acquirent[ei]|comprator[ei]|venditor[ei]|inquilin[oi]|conduttor[ei]|locator[ei]|proprietari\p{L}*|comprador\p{L}*|vendedor\p{L}*|adquirentes?|inquilin[oa]s?|arrendatari[oa]s?|arrendador\p{L}*|propietari[oa]s?|quien (?:compra|vende|alquila)) /u;
/** Ce que l'entreprise fait ou facture : rien de cela ne vient d'une fiche, sauf dans la phrase de son article. */
export const MAISON =
  / (?:agences?|agency|agencies|agentur\p{L}*|agenzi[ae]|equipe|team|squadra|honoraires?|frais|commissions?|fees?|\p{L}*honorar\p{L}*|gebuhr\p{L}*|provision(?:en)?|onorari\p{L}*|provvigion\p{L}*|commission[ei]|spese|agencias?|inmobiliarias?|equipo|honorarios|gastos|comision(?:es)?) /u;

/**
 * Un nombre de cette phrase que personne n'a écrit. Dans celle d'une règle, tout nombre est de la fiche, avec son unité ; la mesure d'un
 * bien ou de l'entreprise n'y vaut que si la phrase parle de lui, ou ne cite rien. Ailleurs, le contrôle lit déjà les nombres que rien ne
 * mesure, et « un mois » ou « deux heures ». `dite` : la phrase avec ses sources, et ce qu'elle affirme ; `nu` : sans les numéros
 * officiels, les prix ni les références. `bien` : elle nomme une référence.
 */
export function nombreSansFiche({ dite, affirme, nu, citee, regle }: { dite: string; affirme: string; nu: string; citee: boolean; regle: boolean }, bien: boolean, f: NombresLus, permises: Permises): boolean {
  const { mesures, seuls } = nombresDits(nu);
  if (!regle) return mesures.some((m) => m.n !== 1 && !(m.unite === "heure" && m.n <= 24) && !permises.mesures.has(m.cle) && !permises.nombres.has(String(m.n)));
  const n = ` ${normaliser(dite)} `;
  const duBien = bien || DU_BIEN.test(n);
  const deLaFiche = duBien ? citee && PARTIE.test(n) : citee || !MAISON.test(affirme);
  return (
    mesures.some((m) => !(deLaFiche && f.mesures.has(m.cle)) && !((duBien || !citee) && permises.mesures.has(m.cle))) ||
    seuls.some((x) => x !== 0 && x !== 1 && x !== 2 && !f.seuls.has(x)) ||
    fractionsDe(nu).some((x) => !f.fractions.has(x))
  );
}
