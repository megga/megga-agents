// Les heures d'un texte, en quatre langues (plan 26.E, E2). Une heure ne se dit que si l'entreprise l'a écrite : « 9 h », « 09:00 »,
// « 9.00 », « 9 am », « 9 Uhr » et « neuf heures » sont la même, comptée en minutes depuis minuit. Le texte d'une réponse et celui de
// l'entreprise se lisent par le même chemin : ce qu'elle a écrit se reconnaît donc toujours.

import { normaliser } from "../../../commun/autonomie";
import { enForme } from "../../../commun/formes-unicode";

export const minuscules = (t: string): string => enForme(t, "NFD").replace(/\p{M}/gu, "").replace(/[^\S\n]/gu, " ").toLowerCase();

export const JOURS =
  "(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)";
export const MOIS =
  "(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|januar|februar|marz|juni|juli|oktober|dezember|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)";

export interface Heure {
  /** En minutes depuis minuit. Sans rien qui dise le matin ou le soir (« from 2 to 6 »), les deux lectures. */
  valeurs: number[];
  /** Écrite « 12.50 », sans rien qui en fasse une heure : elle se lit comme un prix. */
  point: boolean;
  /** Une borne (« avant 9 h », « jusqu'à 18 h ») : elle affirme un horaire, même dans une phrase qui refuse. */
  borne: boolean;
}

// ---------- Les heures en lettres ----------

const DITS: Record<string, number> = {};
const dire = (mots: string, depuis: number) => mots.split(" ").forEach((m, i) => (DITS[m.replace(/_/g, " ")] = depuis + i));
dire("deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix_sept dix_huit dix_neuf vingt vingt_et_une vingt_deux vingt_trois vingt_quatre", 2);
dire("one two three four five six seven eight nine ten eleven twelve", 1);
dire("ein zwei drei vier funf sechs sieben acht neun zehn elf zwolf dreizehn vierzehn funfzehn sechzehn siebzehn achtzehn neunzehn zwanzig einundzwanzig zweiundzwanzig dreiundzwanzig vierundzwanzig", 1);
dire("due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove venti ventuno ventidue ventitre ventiquattro", 2);
const MINUTES_DITES: Record<string, number> = { ...DITS, fifteen: 15, twenty: 20, thirty: 30, "forty five": 45, trente: 30, quarante: 40, "quarante cinq": 45, cinquante: 50, dreissig: 30, "dreißig": 30, vierzig: 40, funfundvierzig: 45, trenta: 30, quaranta: 40, quarantacinque: 45 };
const un = (t: Record<string, number>) => `(?:${Object.keys(t).sort((a, b) => b.length - a.length).join("|").replaceAll(" ", "[- ]")})`;
const lu = (t: Record<string, number>, mot: string) => String(t[mot.replace("-", " ")] ?? mot);

const H = String.raw`(?:[01]?\d|2[0-4])`;
// « am » est aussi un mot allemand : devant un jour ou une date, il n'est pas une heure.
const UNITE = String.raw`(?:h(?:eures?)?|uhr|o.?clock|pm|am(?! (?:${JOURS}|\d|ersten|zweiten|dritten|wochenende|morgen|mittag|nachmittag|abend|tag|telefon)))`;
/** Ce qui peut suivre une heure sans son unité ; un autre mot en ferait un nombre de choses. */
const FIN = String.raw`(?= ?(?:$|[.,;:!?)\n]|(?:${JOURS}|on|and|or|until|till|to|e|und|et|ou|oder|o|puis|then|le|du|del|di|il|am|in|en|tomorrow|today|tonight|this|sharp|every|each|sauf|sans|except|without|ohne|senza|geoffnet|offen|geschlossen|demain|domani|morgen)(?!\p{L})))`;

const LETTRES_UNITE = new RegExp(String.raw`(?<!\p{L})${un(DITS)}(?= ?${UNITE}(?!\p{L}))`, "gu");
const LETTRES_SEULES = new RegExp(String.raw`(?<=(?<!\p{L})(?:alle|dalle|delle|le ore|ore|um|ab|halb|at|past|quarter to|until|till|after|before) )${un(DITS)}${FIN}`, "gu");
const LETTRES_MINUTES = new RegExp(String.raw`(?<=\d ?(?:heures?|h|uhr) |\d e )${un(MINUTES_DITES)}(?!\p{L})`, "gu");

/** Le texte avec ses heures en chiffres : « dix-huit heures trente » devient « 18 heures 30 », « halb neun » « 8:30 », « midi » « 12:00 ». */
function enChiffres(texte: string): string {
  const moins = (h: string, minutes: string) => `${(Number(h) + 23) % 24}:${minutes}`;
  return texte
    .replace(/(?<!\p{L})([ap])\. ?m\.?(?!\p{L})/gu, "$1m")
    .replace(LETTRES_UNITE, (x) => lu(DITS, x))
    .replace(LETTRES_SEULES, (x) => lu(DITS, x))
    .replace(LETTRES_MINUTES, (x) => lu(MINUTES_DITES, x))
    .replace(/(?<!\d)(\d{1,2}) ?(?:h|heures?) et (demie?|quart)(?!\p{L})/gu, (_, h: string, q: string) => `${h}:${q === "quart" ? "15" : "30"}`)
    .replace(/(?<!\d)(\d{1,2}) ?(?:h|heures?) moins le quart(?!\p{L})/gu, (_, h: string) => moins(h, "45"))
    .replace(/(?<=(?:alle|dalle|ore|delle) )(\d{1,2}) e (mezz[ao]|un quarto|[0-5]\d)(?![\p{L}\d])/gu, (_, h: string, q: string) => `${h}:${q.startsWith("mezz") ? "30" : q === "un quarto" ? "15" : q}`)
    .replace(/(?<!\p{L})halb (\d{1,2})(?!\d)/gu, (_, h: string) => moins(h, "30"))
    .replace(/(?<!\p{L})half past (\d{1,2})(?!\d)/gu, "$1:30")
    .replace(/(?<!\p{L})quarter past (\d{1,2})(?!\d)/gu, "$1:15")
    .replace(/(?<!\p{L})quarter to (\d{1,2})(?!\d)/gu, (_, h: string) => moins(h, "45"))
    .replace(/(?<!\p{L}|apres[- ]|after[- ]?)(?:midi|noon|midday|mezzogiorno)(?!\p{L})/gu, "12:00")
    .replace(/(?<!\p{L})(?:minuit|midnight|mitternacht|mezzanotte)(?!\p{L})/gu, "0:00");
}

// ---------- Ce qui a des chiffres sans être une heure ----------

const JOUR_DU_MOIS = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const DATES = [
  new RegExp(String.raw`(?<![\d.\/+-])(?:${JOUR_DU_MOIS}([.\/-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d\d|(?:19|20)\d\d-(?:0[1-9]|1[0-2])-${JOUR_DU_MOIS})(?!\d)`, "gu"),
  // « le 24.12. », « du 24.12 au 31.12 » : sans un mot qui l'annonce, « 12.10 » n'est pas une date.
  new RegExp(String.raw`(?<=(?<!\p{L})(?:le|du|au|am|vom|zum|il|dal|al|on|the|et|und|${JOURS}),? )${JOUR_DU_MOIS}[.\/](?:0?[1-9]|1[0-2])\.?(?!\d)`, "gu"),
];
const AVANCE = String.raw`(?:avant|a l.avance|d.avance|plus tot|before|beforehand|early|earlier|in advance|vorher|fruher|vor|im voraus|prima|in anticipo|d.anticipo)`;
/** Une durée simple. « Dans 12 heures » n'en est pas une : c'est un délai, et son nombre doit être permis comme un autre. */
const DUREES = [
  new RegExp(String.raw`(?<=(?<!\p{L})(?:sous|moins de|plus de|au moins|au plus|minimum|maximum|pendant|durant|dure|durent|durera|comptez|compter|prend|prendra|faut|toutes les) (?:environ )?)${H} ?(?:h|heures?)(?![\p{L}\d]| ?\d)`, "gu"),
  new RegExp(String.raw`(?<!(?:a|des|vers|\d|:) ?)(?<!\d)${H} ?(?:h|heures?) (?:${AVANCE}|par|d.affilee)(?!\p{L})`, "gu"),
  new RegExp(String.raw`(?<!(?<!\p{L})(?:in|fra|tra) )(?<![\d.,:])${H} ?(?:hours?|hrs?|stunden?|ore)(?!\p{L})`, "gu"),
  new RegExp(String.raw`(?<![\d.,:])[0-5]?\d ?(?:minutes?|mins?|minuten|minuti) ${AVANCE}(?!\p{L})`, "gu"),
];
const DELAI = new RegExp(String.raw`(?<=(?<!\p{L})(?:dans|d.ici) )(${H}) ?(?:h|heures?)(?![\p{L}\d]| ?\d)`, "gu");

// ---------- La lecture ----------

/** Une mesure derrière un nombre : ce n'est pas une heure. */
const MESURE = String.raw`(?! ?(?:%|\p{Sc}|(?:min|jour|semaine|annee|personne|patient|place|velo|euro|franc|day|week|month|year|people|person|tag|woche|monat|jahr|giorn|settiman|volt|post)\p{L}*|(?:mois|ans?|fois|m|km|cm|mm|kg|g|l|ml|times|mal|mes[ei]|ann[io]|chf|eur|${MOIS})(?!\p{L})))`;
const instant = (n: number) => String.raw`(?<h${n}>${H})(?!\d)(?:(?<s${n}>:|\.| ?h ?| heures? | uhr )(?<m${n}>[0-5]\d)(?!\d))?(?: ?(?<u${n}>${UNITE})(?![\p{L}\d]))?`;
const DEBUT = String.raw`(?<![\p{L}\d]|\d[.,:\/-])`;
const SUITE = String.raw`(?![.,:]?\d)${MESURE}`;
const PLAGE = new RegExp(
  String.raw`(?<!\p{L})(?:(?<de>de|from|von|dalle|between|zwischen|entre|tra le|fra le) )?${DEBUT}${instant(1)} ?(?:[-–—\/]|a|to|till|until|bis|jusqu.a|alle|et|and|und|e|ou|or|oder|o)(?: (?:a|le|zu))? ?${instant(2)}${SUITE}`,
  "gu",
);
const APRES = new RegExp(FIN, "uy");
const SEULE = new RegExp(`${DEBUT}${instant(1)}${SUITE}`, "gu");
/** Ce qui fait une heure d'un nombre seul : « alle 14 », « um 14 » partout ; « at 2 », « dès 9 » si rien d'autre ne le mesure. */
const MENE = /(?<!\p{L})(?:alle|dalle|delle|ore|um|ab|gegen|dopo le|prima delle|verso le) $/u;
const MENE_SI_FINI = /(?<!\p{L})(?:at|until|till|after|before|by|from|since|des|vers|jusqu.a) $/u;
const PAS_UN_TARIF = /^ (?:pro|a|per|la|fur) /u;
const BORNE = /(?<!\p{L})(?:avant|jusqu.a|before|until|till|vor|bis|prima delle|fino alle|entro le)(?: (?:le|la|les|the|zum))? ?$/u;
/** Ce qui dit un horaire : là seulement, « 18.00 » écrit seul par l'entreprise est une heure. */
const HORAIRE = new RegExp(String.raw`(?<!\p{L})(?:ouver|ouvr|ferm|horaire|open|clos|geoffnet|offn|offen|geschloss|schliess|apert|apre|chiu|orari|${JOURS})`, "u");

/**
 * Les heures d'un texte, et le reste sans elles ni les durées. `ecrit` : le texte est celui de l'entreprise ; tout ce qui a la forme
 * d'une heure y compte, « 8-12 » et « 24 heures » compris.
 */
export function lireHeures(texte: string, ecrit = false): { heures: Heure[]; reste: string } {
  const heures: Heure[] = [];
  const horaire = HORAIRE.test(minuscules(texte));
  let t = DATES.reduce((r, x) => r.replace(x, "¤"), enChiffres(minuscules(texte)));
  if (!ecrit) t = DUREES.reduce((r, x) => r.replace(x, "¤"), t);
  t = t.replace(DELAI, "$1");
  const lire = (g: Record<string, string | undefined>, n: number, plage: boolean, borne: boolean) => {
    const unite = g[`u${n}`];
    const h = Number(g[`h${n}`]) % 24;
    const minutes = Number(g[`m${n}`] ?? 0);
    const soir = unite === "pm" ? (h % 12) + 12 : unite === "am" ? h % 12 : h;
    // « 1:30 to 6 pm » : la première borne est aussi du soir.
    const seul = !unite && h <= 12 && (!g[`s${n}`] || (plage && /^[ap]m$/.test(g[`u${3 - n}`] ?? "")));
    const point = g[`s${n}`] === "." && !unite;
    if (ecrit && point && !plage && !horaire) return;
    heures.push({ valeurs: seul ? [h * 60 + minutes, ((h + 12) % 24) * 60 + minutes] : [soir * 60 + minutes], point, borne });
  };
  t = t.replace(PLAGE, (x, ...a) => {
    const g = a.at(-1) as Record<string, string | undefined>;
    const [ou, entier] = [a.at(-3) as number, a.at(-2) as string];
    if (!ecrit && !g.de && !g.u1 && !g.u2 && !g.s1 && !g.s2) return x;
    APRES.lastIndex = ou + x.length;
    if (!g.u2 && !g.s2 && !APRES.test(entier)) return x;
    lire(g, 1, true, false);
    lire(g, 2, true, false);
    return " ¤ ";
  });
  t = t.replace(SEULE, (x, ...a) => {
    const g = a.at(-1) as Record<string, string | undefined>;
    const [ou, entier] = [a.at(-3) as number, a.at(-2) as string];
    const avant = entier.slice(Math.max(0, ou - 20), ou);
    if (!g.u1 && !g.s1) {
      APRES.lastIndex = ou + x.length;
      const suivi = entier.slice(ou + x.length, ou + x.length + 6);
      if (!(MENE.test(avant) && !PAS_UN_TARIF.test(suivi)) && !(MENE_SI_FINI.test(avant) && APRES.test(entier))) return x;
    }
    lire(g, 1, false, BORNE.test(avant));
    return "¤";
  });
  return { heures, reste: t };
}

// ---------- Le jugement ----------

/** Une phrase qui refuse : l'agent ne peut pas, ne sait pas, ou l'entreprise n'est pas ouverte. */
const REFUSE =
  / (?:(?:ne|n) (?:\p{L}+ ){0,2}?(?:peux|peut|pouvons|peuvent|puis|sais|savons|vois|voyons) (?:\p{L}+ ){0,2}?(?:pas|ni|plus|aucune?|rien)|(?:pas|plus) (?:possible|ouverte?s?)|impossible|cannot|can t|can not|unable|(?:do not|don t) (?:know|see)|not (?:open|possible)|(?:kann|konnen|weiss|wissen|sehe|sehen) (?:[\p{L}\p{N}¤]+ ){0,9}?(?:nicht|keine?[nrs]?)|(?:nicht|keine?) (?:geoffnet|offen|moglich)|non (?:posso|possiamo|puo|so|sappiamo|vedo|vediamo|(?:siamo|e) (?:aperti|aperto|aperta|possibile))) /u;
const PROPOSITIONS = /[!?;\n]|[.,](?!\d)| (?:mais|cependant|but|however|aber|sondern|jedoch|ma|pero|tuttavia) /u;

/** Les heures du texte que l'entreprise n'a pas écrites, hors des phrases qui refusent. */
export function heuresInconnues(texte: string, ecrites: ReadonlySet<number>): Heure[] {
  return minuscules(texte).replace(/(?<!\p{L})([ap])\. ?m\.?(?!\p{L})/gu, "$1m").split(PROPOSITIONS).flatMap((p) => {
    const refuse = REFUSE.test(` ${normaliser(p)} `);
    return lireHeures(p).heures.filter((h) => !h.valeurs.some((v) => ecrites.has(v)) && (h.point || h.borne || !refuse));
  });
}
