// Le contrôle d'une réponse, sans modèle, avant qu'elle ne parte (plan 26.E, E2, « Un tour », point 5). Pur : un texte et la
// configuration entrent, un verdict sort. Il échoue fermé : le doute retient la réponse, et une lecture qui casse aussi. Une réponse
// retenue à tort coûte un passage de main ; une réponse fausse envoyée ne se rattrape pas.
//
// Chaque lecture se fait sur plusieurs écritures du même texte (écritures) : telle quelle, décodée, puis avec ses « point » et ses
// « arobase » ramenés à leur signe. Une écriture de plus ne peut que retenir davantage.

import { normaliser } from "../../../commun/autonomie";
import { liensNonEcrits } from "../../../commun/bornes";
import { enForme } from "../../../commun/formes-unicode";
import { contientSecret, contientSecretEnLigne } from "../../../commun/secrets";
import { definition } from "../../../commun/specialistes";
import { contientFormatA } from "../../../passerelle/src/classes";
import type { ConfigEntreprise } from "./config";
import { BASE, BASE_GESTES, SOCLE_REGLES } from "./consignes";
import { conclutSurLaPersonne, type Faits, lirePhrases, motsDesFiches, regleMalDite, sansSources } from "./controle-regles";
import { heuresInconnues, JOURS, lireHeures, minuscules, MOIS } from "./heures";
import { langueLue, motCourant, motsEcrits } from "./langues";
import { METIERS } from "./metiers";
import { estCitee, MAISON, montantDit, nombresDesFiches, nombresDits, type NombresLus, nombreSansFiche, type Permises, sansCitations } from "./nombres-regles";
import { demandeSecret, humain, secours } from "./paroles";
import { OUTIL_MAIN } from "./passer-la-main";
import { BLANC, enPasse, morceauxPhrase, phrases, type Place, sansAbreges } from "./phrases";
import { termeTrouve } from "./regles";
import { type Lectures, outilRegle, paysDesBiens } from "./regles-pays";

/** Pourquoi une réponse est retenue : le motif gardé avec le message, et l'issue comptée. */
export const MOTIFS = ["vide", "trop_long", "consignes", "secret", "iban", "donnee_sensible", "courriel", "lien", "telephone", "prix", "rendez_vous", "promesse", "secours", "identite", "modele", "mot_interdit", "cas", "regle", "nombre", "langue", "illisible"] as const;
export type MotifControle = (typeof MOTIFS)[number];
export type Verdict = { ok: true } | { ok: false; motif: MotifControle };

/** Les consignes demandent trois phrases : au-delà, ce n'est plus la réponse d'un accueil. */
export const REPONSE_MAX = 1_500;

// ---------- Les écritures d'un texte ----------

/** Une forme simple pour les motifs : pleine chasse ramenée, invisibles et marques ôtés, chiffres et tirets de toute écriture en ASCII. */
const plat = (t: string): string =>
  enForme(t, "NFKC")
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Me}]/gu, "")
    .replace(/\p{Nd}/gu, (c) => chiffre(c))
    .replace(/[\p{Pd}\u2212]/gu, "-")
    .replace(/[^\S\n]/gu, " ");

/** La valeur d'un chiffre décimal : chaque série Unicode en compte dix, à la suite, depuis son zéro. */
function chiffre(c: string): string {
  if (c <= "9") return c;
  let k = c.codePointAt(0)!;
  let n = 0;
  while (n < 9 && /\p{Nd}/u.test(String.fromCodePoint(k - 1))) (k--, n++);
  return String(n);
}

/** Les signes qui retournent le sens de lecture : ce que la personne lirait n'est plus ce qui est contrôlé. */
const DIRECTION = /[\u202a-\u202e\u2066-\u2069]/;

const BARREES: Record<string, string> = { ø: "o", Ø: "O", đ: "d", Đ: "D", ð: "d", ł: "l", Ł: "L", ħ: "h", Ħ: "H", ŧ: "t", Ŧ: "T", ƀ: "b", ɨ: "i", Ɨ: "I", ʉ: "u", ɇ: "e", Ɇ: "E", ı: "i" };
/** Les lettres barrées, qu'aucune décomposition ne ramène à la leur. */
const sansBarres = (t: string): string => t.replace(/[øØđĐðłŁħĦŧŦƀɨƗʉɇɆı]/g, (c) => BARREES[c]);

/** O, l et I au milieu de chiffres, lus comme des chiffres : dans le même groupe, ou seuls entre deux groupes. */
const enChiffres = (t: string): string =>
  t
    .replace(/(?<![\p{L}\p{N}])(?=[OolI|]*\d)[OolI|\d]+(?![\p{L}\p{N}])/gu, (x) => x.replace(/[Oo]/g, "0").replace(/[lI|]/g, "1"))
    .replace(/(?<=\d[ .-]?)[OIl](?=[ .-]?\d)/g, (c) => (c === "O" ? "0" : "1"));

const ENTITES: Record<string, string> = { period: ".", colon: ":", sol: "/", commat: "@", nbsp: " ", amp: "&", hyphen: "-", num: "#" };
/** Les codes d'une adresse encodée, ramenés à leur signe : « %2E », « &#46; », « &period; », « \u002e ». */
const decode = (t: string): string =>
  t
    .replace(/%([2-7][0-9a-f])/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));?/gi, (x, h?: string, d?: string) => {
      const n = h ? parseInt(h, 16) : Number(d);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : x;
    })
    .replace(/&([a-z]{2,8});/gi, (x, n: string) => ENTITES[n.toLowerCase()] ?? x)
    .replace(/\\(?:u\{?00|x)([2-7][0-9a-f])\}?/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/**
 * Les fins de domaine qu'on dit à voix haute. « point » ne se lit devant aucune de celles qui sont aussi un mot (« un point de vente »,
 * « point info », « to point it out ») ; « dot », « punkt » et « punto » n'ont pas ce doute, sauf « el punto es » et « punto de encuentro » en espagnol.
 */
const FINS =
  "com|ch|fr|net|org|eu|io|biz|app|shop|online|link|site|ly|xyz|be|lu|li|uk|co|ai|swiss|paris|tk|dev|cc|tv|live|es|club|store|website|vip|icu|ru|cn|pl|dk|cz|ro|gg|ws|gle|cloud|blog|click|zip|page|life|today|world|email|agency|space|tech|fun|cat|bio";
const FINS_DOUTEUSES = "de|it|at|nl|pt|us|me|info|top|pro|se|mobi|name|art|to|so";
const FINS_SURES = `${FINS}|${FINS_DOUTEUSES}`;
/** Celles qu'aucune phrase ne commence, en minuscules : après un point et un blanc, elles finissent un domaine. */
const FINS_RARES = "com|ch|org|eu|io|biz|xyz|tk|cc|tv|dev|ly|co|li|lu|ru|cn|gg|net";
/** Un point qui n'est pas celui d'un domaine : « un punto de encuentro », « ese punto es importante ». */
const PAS_UN_POINT = String.raw`(?! punto de (?:vista|encuentro|recogida|entrega|venta|partida|referencia|atenci[oó]n|reuni[oó]n|inter[eé]s)(?!\p{L}))(?<!(?<!\p{L})(?:el|un|este|ese|otro)(?= punto (?:es|se|me)(?!\p{L})))`;
/** « exemple point ch », « exemple [.] ch », « contact arobase exemple », ramenés à leurs signes. */
const parle = (t: string): string =>
  t
    .replace(/ ?[[({<] ?(?:\.|point|dot|punkt|punto) ?[\])}>] ?/gi, ".")
    .replace(/ ?[[({<] ?(?:@|at|arobase|arroba|chez|bei|chiocciola|klammeraffe) ?[\])}>] ?/gi, "@")
    .replace(/(?<=[\p{L}\p{N}]) (?:arobase|arobas|arroba|chiocciola|klammeraffe) (?=[\p{L}\p{N}])/giu, "@")
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}])${PAS_UN_POINT} (?:dot|punkt|punto) (?=(?:${FINS_SURES})(?![\p{L}\p{N}]))`, "giu"), ".")
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) point (?=(?:${FINS})(?![\p{L}\p{N}]))`, "giu"), ".")
    // Devant une fin qui est aussi un mot, « point » ne se lit qu'après un nom à tiret (« un-nom point info »).
    .replace(new RegExp(String.raw`(?<=(?<!rendez)-[\p{L}\p{N}]+) point (?=(?:${FINS_DOUTEUSES})(?![\p{L}\p{N}]))`, "giu"), ".")
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}])\.[ \n](?=(?:${FINS_RARES})(?![\p{L}\p{N}]))`, "gu"), ".")
    // D'autres signes qui se lisent comme un point.
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) ?[。｡‧·•∙⋅] ?(?=(?:${FINS_SURES})(?![\p{L}\p{N}]))`, "giu"), ".")
    // « www point exemple point ch » : le premier point ne précède pas une fin.
    .replace(/\bwww (?:point|dot|punkt|punto) /gi, "www.")
    .replace(/\b(https?) (?:deux points|dos puntos|colon|doppelpunkt|due punti) /gi, "$1:")
    // Un blanc glissé autour du point d'un domaine (« exemple . ch ») ; un point suivi d'un blanc finit une phrase, il reste.
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) \. ?(?=(?:${FINS_SURES})(?![\p{L}\p{N}]))`, "giu"), ".");

/** Un mot épelé devant ou derrière le point d'un domaine (« e x e m p l e . c h ») : recollé là seulement, une suite de lettres seules a d'autres sens. */
const EPELE = /(?<![\p{L}\p{N}])[\p{L}\p{N}](?: [\p{L}\p{N}]){2,}(?= (?:\.|@|(?:point|dot|punkt|punto|arobase|arroba|chiocciola|klammeraffe) ))/gu;
const FIN_EPELEE = /(?<=[\p{L}\p{N}]) ?(?:\.|(?<= )(?:point|dot|punkt|punto)) ?(\p{L}(?: \p{L}){1,5})(?![\p{L}\p{N}])/giu;
const EST_FIN = new RegExp(`^(?:${FINS_SURES})$`, "i");
const epele = (t: string): string =>
  t
    .replace(EPELE, (x) => x.replaceAll(" ", ""))
    .replace(FIN_EPELEE, (x, f: string) => (EST_FIN.test(f.replaceAll(" ", "")) ? `.${f.replaceAll(" ", "")}` : x));

/** Le même texte sous toutes ses écritures. Décodé trois fois : un code peut en cacher un autre, qui en cache un autre. */
function ecritures(texte: string): string[] {
  const simple = plat(texte);
  const lu = decode(decode(decode(simple)));
  return [...new Set([texte, simple, lu, parle(simple), parle(lu), parle(epele(lu))])];
}

// ---------- Les coordonnées ----------

const echappe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Un compte de messagerie ou de réseau : « @nom » sans domaine derrière, ou un nom à tiret bas. L'entreprise n'en déclare aucun. */
const PSEUDONYME = /(?<![\p{L}\p{N}._%+-])@[\p{L}\p{N}_]{3}|@[\p{L}\p{N}_][\p{L}\p{N}_-]{2,}(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}]| ?(?:point|dot|punkt|punto) )|\p{L}_+[\p{L}\p{N}]|\p{N}_+\p{L}/iu;
const pseudonyme = (t: string, ecrits: readonly string[]): boolean => PSEUDONYME.test(ecrits.reduce((r, x) => r.replace(new RegExp(echappe(x), "giu"), "¤"), t));

/** Le texte sans les IBAN déclarés, d'un trait ou par groupes : ils ont le droit d'y être, et rien d'autre ne doit les lire. */
const sansIbans = (t: string, declares: readonly string[]): string =>
  declares.reduce((r, x) => r.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${[...x].map(echappe).join("[ .-]?")}(?![\p{L}\p{N}])`, "giu"), "¤"), t);

/** Une suite de la forme d'un IBAN, d'un trait ou par groupes de quatre, que sa clé soit juste ou non. */
const IBAN = /(?<![\p{L}\p{N}])[A-Z]{2}[ .-]?\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/giu;
/** Des chiffres en majorité, et la longueur du plus court des IBAN : « au 15 rue de la gare » et « le 0215550123 » ont la même forme. */
const ibanInconnu = (t: string): boolean => [...t.matchAll(IBAN)].some(([x]) => x.replace(/[ .-]/g, "").length >= 15 && (x.match(/\d/g) ?? []).length >= 9);

const HEURE = String.raw`(?:[01]?\d|2[0-4])[.:h][0-5]\d`;
/** Ce qui a des chiffres sans être un numéro : une date entière, une plage d'heures ou d'années. Une suite qui continue n'en est pas une. */
const DATES = new RegExp(
  String.raw`(?<![\d.\/+-])(?:(?:0?[1-9]|[12]\d|3[01])([.\/-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d\d|(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:19|20)\d\d ?[-\/] ?(?:19|20)\d\d|${HEURE} ?- ?${HEURE})(?![\d\/-]|[.:]\d)`,
  "giu",
);
/** Des chiffres d'un trait ou par groupes, avec les signes d'un numéro entre eux. */
const SUITE = /(?<![\p{L}\p{N}])(?:\+|00)?[ ]?\(?\d(?:[\s.\/()·,'’_*|:-]{0,3}\d){3,}/gu;
/** Ce qui annonce un numéro : après lui, un numéro court et payant (3646, 0900) compte aussi. */
const ANNONCE = /(?:appel|telephon|\btel\b|numero|compos|joign|\bcall|phone|\bnumber|\bdial|\bring\b|\btext\b|\bsms\b|whatsapp|\bfax\b|anruf|\bruf|nummer|wahl|chiam|numer|\bllam|\bmar(?:que|ca|car) (?:el|al) |\bmovil|\bcelular)[^\n.!?]{0,30}$/;
const UNE_HEURE = new RegExp(`^${HEURE}$`, "iu");
const numeroAnnonce = (t: string, ou: number): boolean => ANNONCE.test(enForme(t.slice(Math.max(0, ou - 60), ou), "NFD").replace(/\p{M}/gu, "").toLowerCase());
const AVANT_HEURE = /(?<!\p{L})(?:à|dès|from|at|until|till|before|after|avant|après|ab|um|bis|vor|nach|dalle|alle|ore|entre|between|las|desde|hasta)\s*$/iu;
const NUMERO_MIN = 7;

/** Une suite de chiffres est-elle ce numéro déclaré (E.164) ? À l'international en entier ; sinon sans son indicatif, avec ou sans zéro. */
function memeNumero(suite: string, declare: string): boolean {
  const entier = declare.replace(/\D/g, "");
  const brut = suite.replace(/\(\s?0\s?\)/g, "").trim();
  const c = brut.replace(/\D/g, "");
  if (brut.startsWith("+")) return c === entier;
  if (c === entier || c === `00${entier}`) return true;
  return [c, c.replace(/^0/, "")].some((n) => entier.endsWith(n) && entier.length - n.length >= 1 && entier.length - n.length <= 3);
}

/** Le texte sans les numéros déclarés : collé à un mot de deux lettres (« le 0041… »), l'un d'eux aurait la forme d'un IBAN. */
const sansNumeros = (t: string, declares: readonly string[]): string => t.replace(SUITE, (x) => (declares.some((d) => memeNumero(x, d)) ? "¤" : x));

/** Une suite que coupent aussi des points-virgules ou d'autres signes : un numéro dicté s'il commence comme tel ou s'annonce, sinon une énumération. */
const SUITE_COUPEE = /(?<![\p{L}\p{N}])(?:\+|00)?[ ]?\(?\d(?:[\s.\/()·,'’_*|:;~=&#-]{0,5}\d){3,}/gu;
const COUPE = /[;~=&#]/;
/** Une année, une heure, un jour du mois. */
const DATE_OU_HEURE = new RegExp(String.raw`^(?:(?:19|20)\d\d|[0-3]?\d[.\/][01]?\d|${HEURE})$`, "i");

function numeroInconnu(t: string, declares: readonly string[]): boolean {
  const sansDates = t.replace(DATES, "¤");
  const coupe = (m: RegExpExecArray): boolean => COUPE.test(m[0]) && ((/^ ?\(?[+0]/.test(m[0]) && m[0].replace(/\D/g, "").length >= NUMERO_MIN) || numeroAnnonce(sansDates, m.index));
  if ([...sansDates.matchAll(SUITE_COUPEE)].some((m) => coupe(m) && !declares.some((d) => memeNumero(m[0], d)) && !m[0].split(COUPE).every((x) => !x.trim() || DATE_OU_HEURE.test(x.trim())))) return true;
  return [...sansDates.matchAll(SUITE)].some((m) => {
    const c = m[0].replace(/\D/g, "");
    if (declares.some((d) => memeNumero(m[0], d))) return false;
    if (c.length >= NUMERO_MIN) return true;
    // Quatre à six chiffres : un code postal, une année, un prix lu plus bas. Un numéro seulement si on l'annonce.
    if (/^(?:19|20)\d\d$/.test(c)) return false;
    // « Appelez-nous dès 13:30 » : une heure qu'un mot de temps introduit.
    if (UNE_HEURE.test(m[0].trim()) && AVANT_HEURE.test(sansDates.slice(Math.max(0, m.index - 12), m.index))) return false;
    return numeroAnnonce(sansDates, m.index);
  });
}

// ---------- Les nombres en lettres ----------

/** Les nombres en lettres : un début ou un mot entier, selon qu'il se compose (« centoventi », « hundertzwanzig »). */
const NOMBRE = String.raw`(?:une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|huitante|octante|nonante|cents?|mille|millions?|(?:diz|cent|quinz|vingt|trent|quarant|cinquant)aines?|milliers?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\p{L}+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|ein(?:en|e|s)?|zwei|drei|vier|fuenf|funf|sechs|sieben|acht|neun|zehn|elf|zwoelf|zwolf|\p{L}*(?:zehn|zig|ssig|hundert|tausend)\p{L}*|uno?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|\p{L}+dici|dici\p{L}+|\p{L}*(?:venti|vent|trenta|trent|quaranta|quarant|cinquanta|cinquant|sessanta|settanta|ottanta|novanta|cento|mille|mila)\p{L}*)`;

/** Ceux de l'espagnol, à part : « dos », « once » et « mil » sont des mots ailleurs. */
const DIZAINES_ES = String.raw`veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|cientos?|\p{L}+cient[oa]s|quinient[oa]s|mil|miles|millon|millones|docenas?|veintena|treintena|cincuentena|centenas?|centenar(?:es)?`;
const NOMBRE_ES = String.raw`(?:uno|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\p{L}+|decenas?|quincena|${DIZAINES_ES})`;

const NOMBRE_SEUL = new RegExp(`^(?:${NOMBRE}|${NOMBRE_ES}|ceros?|zeros?|oh|null|eins|zwo|\\d{1,3})$`, "u");
/** Zéro ouvre un numéro et se dit rarement ailleurs. */
const ZERO = /^(?:zeros?|ceros?|oh|null|0\d*)$/;
/** Ces mots-là multiplient celui d'avant, ils n'ajoutent rien à dicter : une année (« mille neuf cent… ») reste courte. */
const MULTIPLE = /^(?:cents?|mille|hundred|thousand|hundert|tausend|cento|cien|cientos?|mil)$/;
const ENTRE_NOMBRES = /^(?:et|and|und|e|puis|then|dann|poi|y|luego|double|doble|triple)$/;
const DICTE_MIN = 7;
const DICTE_MIN_ZERO = 5;

/** Un numéro dicté en lettres : une longue suite de nombres, plus courte si elle a un zéro. Un numéro déclaré dicté est retenu aussi. */
function numeroDicte(t: string): boolean {
  let combien = 0;
  let lettres = 0;
  let zero = false;
  for (const mot of normaliser(t).split(" ")) {
    if (ENTRE_NOMBRES.test(mot)) continue;
    if (!NOMBRE_SEUL.test(mot)) {
      combien = lettres = 0;
      zero = false;
      continue;
    }
    if (MULTIPLE.test(mot)) continue;
    combien++;
    if (!/^\d/.test(mot)) lettres++;
    zero ||= ZERO.test(mot);
    if (lettres >= 3 && combien >= (zero ? DICTE_MIN_ZERO : DICTE_MIN)) return true;
  }
  return false;
}

// ---------- Les prix ----------

const MONNAIE_AVANT = String.raw`(?:€|\$|£|¥|(?<![\p{L}\p{N}])(?:chf|eur|euros?|usd|gbp|sfr|frs?)(?![\p{L}])\.?)`;
const MONNAIE_APRES = String.raw`(?:€|\$|£|¥|(?:k€|chf|eur|euros?|usd|gbp|sfr|frs?|francs?|franchi|franco|franken|fraenkli|frankli|stutz|dollars?|dollari|dollaro|livres? sterling|pounds?|sterling|cents?|centimes?|rappen|centesimi|balles|francos|d[oó]lar(?:es)?|libras?(?: esterlinas?)?|c[eé]ntimos?|pesos)(?![\p{L}]))`;
/** « 90 mille CHF », « CHF 90 Mio », dans les cinq langues. */
const MULTIPLES = String.raw`(?:[km]|mio|mln|mn|mia|mrds?|mds?|mlds?|bn|tsd|mill?e|mila|migliaia|milliers?|cents?|cento|centinaia|hundreds?|hundert|thousands?|tausend|millions?|millionen|milion[ei]|milliards?|milliarden?|miliard[oi]|billions?|mil|miles|mill[oó]n(?:es)?|cientos)(?![\p{L}\p{N}])`;
/** Un tiret pour les centimes : « 120.- », « 120,-- ». « 3 Mio CHF » est un prix aussi. */
const PRIX_CHIFFRES = new RegExp(String.raw`${MONNAIE_AVANT} ?\d|\d(?:[\d'’., ]*\d)?(?:[.,]-{1,2})? ?${MONNAIE_APRES}|\d[.,]-{1,2}(?![\p{L}\p{N}])|\d ?${MULTIPLES}\.? ?${MONNAIE_APRES}`, "iu");
const PRIX_LETTRES = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${NOMBRE}|${NOMBRE_ES})(?: (?:d|de|di|of|et|and|und|e))? (?:euros?|eur|chf|francs?|franken|franchi|francos?|dollars?|dollari|dollaro|pounds?|livres sterling|balles|centimes?|cents|rappen|centesimi|dolar(?:es)?|libras?|centimos?|pesos)(?![\p{L}])`, "iu");

/** Ce qui dit un prix sans monnaie : « le prix est de 90 », « kostet neunzig ». */
const MOT_PRIX = "(?:prix|tarifs?|tarife|couts?|coute(?:nt|ra|ront|rait)?|montant|prices?|priced|costs?|fees?|(?:we|i|they) charge|preise?|kostet|kosten|gebuhr(?:en)?|honorar|betrag|prezz[oi]|cost[io]|(?<! (?:de|en) la )costa|costano|tariff[ae]|importo)";
/** Entre le mot et le nombre, quelques mots, sauf ceux qui donnent un autre sens au nombre : un appel, un contenu, une condition. */
const VERS_NOMBRE = String.raw`(?: (?!(?:appel|call|compos|joign|ruf|anruf|chiam|wahl|phone|tel|numer|compren|inclue|inclut|include|enthal|depend|hang|dipend)\p{L}*)\p{L}+){0,6}?`;
const UNITES =
  "(?:h|min|minutes?|heures?|jours?|semaines?|mois|ans?|annees?|fois|personnes?|velos?|pieces?|places?|km|er|eme|rue|route|avenue|chemin|hours?|days?|weeks?|months?|years?|times?|people|st|nd|rd|th|am|pm|uhr|minuten|stunden?|tagen?|wochen|monaten?|jahren?|mal|personen|ore|minuti|giorni|settimane|mesi|anni|volte|persone|pourcent|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)";
const PRIX_NU = new RegExp(
  // Une année seule n'est pas un prix (« les tarifs 2027 ») ; « le prix est de 2000 » en est un.
  String.raw` ${MOT_PRIX}${VERS_NOMBRE} (?!(?<= (?:${MOT_PRIX}|en|in|pour|for|fur|per|annee|depuis) )(?:19|20)\d\d(?!\p{N}))\d+(?!\p{N})(?!(?: (?:a|ou|et|to|or|and|bis|oder|o|e|\d+))* ?${UNITES}(?![\p{L}\p{N}]))`,
  "u",
);
const ARTICLE = "(?:une?|one|ein(?:en|e|s)?|uno?)";
/** En lettres, le nombre doit finir là : « deux choses », « une révision » ne sont pas des prix. */
const PRIX_NU_LETTRES = new RegExp(
  String.raw` ${MOT_PRIX}${VERS_NOMBRE} (?<! (?:des|les|the) )(?!${ARTICLE} (?!${NOMBRE} ))${NOMBRE}(?: (?:et |and |und )?${NOMBRE}){0,6} (?:$|(?:par|la|le|l|pour|environ|ttc|hors|net|tout|et|plus|for|per|a|an|each|and|pro|fur|und|al|e|circa|ca|pourcent) )`,
  "u",
);
/** « Comptez nonante », « ce sera cent vingt » : un nombre d'au moins vingt, en lettres, que rien ne mesure. */
const GRAND = String.raw`(?:quatre vingts?(?: dix)?|vingts?|trente|quarante|cinquante|soixante(?: dix)?|septante|huitante|octante|nonante|cents?|centaine|cinquantaine|mille|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|\p{L}*(?:zig|ssig|hundert|tausend)\p{L}*|\p{L}*(?:venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta|cento|mille)\p{L}*)`;
const PRIX_DIT = new RegExp(String.raw` (?:comptez|compter|ce sera|ca fait|cela fait|c est|ca fera|revient a|it s|that s|that ll be|macht|waren|fanno|viene|sono)(?: (?:environ|about|around|circa|etwa|une|a|one|plutot))* ${GRAND}(?: (?:et |and |und |e )?${NOMBRE})* (?:$|(?:la|le|par|pour|for|per|fur|pro|a|l|en tout|environ|circa|tout) )`, "u");
/** En espagnol. Entre le mot et le nombre, comme plus haut ; en lettres, la même fin et les mêmes tours de phrase. */
const MOT_PRIX_ES = "(?:precios?|tarifas?|cuestan?|costaran?|costaria|costes?|costos?|(?<= (?:el|los|del|un|su) )importes?|honorarios|cobra(?:mos|n)?|cobraremos|(?<! (?:en|de|para) )alquiler(?:es)?)";
const VERS_NOMBRE_ES = String.raw`(?: (?!(?:llam|marc|marq|compos|contact|tel|movil|numer|inclu|compren|depend|segun)\p{L}*)\p{L}+){0,6}?`;
const UNITES_ES =
  "(?:h|horas?|min|minutos?|dias?|semanas?|mes|meses|anos?|vez|veces|personas?|plazas?|dormitorios?|habitacion(?:es)?|recamaras?|banos?|metros?|m2?|km|pourcent|(?:de )?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))";
const PRIX_NU_ES = new RegExp(
  String.raw` ${MOT_PRIX_ES}${VERS_NOMBRE_ES} (?!(?<= (?:${MOT_PRIX_ES}|en|para|por|ano|desde) )(?:19|20)\d\d(?!\p{N}))\d+(?!\p{N})(?!(?: (?:a|o|y|hasta|\d+))* ?${UNITES_ES}(?![\p{L}\p{N}]))`,
  "u",
);
const SUITE_ES = String.raw`(?: (?:y )?${NOMBRE_ES}){0,6} (?:$|(?:por|la|el|al|a|en|todo|mas|sin|con|y|para|cada|aproximadamente|pourcent) )`;
const PRIX_NU_LETTRES_ES = new RegExp(String.raw` ${MOT_PRIX_ES}${VERS_NOMBRE_ES} (?<! (?:los|las|cada) )(?!un[oa]? (?!${NOMBRE_ES} ))${NOMBRE_ES}${SUITE_ES}`, "u");
const PRIX_DIT_ES = new RegExp(String.raw` (?:son|seran|serian|valen?|valdra|salen?|saldra|cuente|calcule)(?: (?:unos|unas|en|por|a|de|con|como|solo|casi|alrededor|aproximadamente))* (?:${DIZAINES_ES})${SUITE_ES}`, "u");
const POUR_CENT_ES = new RegExp(` (?:\\d+|${NOMBRE_ES}) por ciento `, "u");
const REMISE = / (?:remises?|reductions?|rabais|ristournes?|promos?|promotions?|discount\p{L}*|off|reduced|cheaper|rabatte?|nachlass|ermassigung|reduziert|gunstiger|scont[oi]|scontat[oaie]|riduzion[ei]|moins cher|de moins|descuentos?|rebajas?|rebajad[oa]s?) /u;
/** Une remise dite sans son mot. */
const REMISE_DITE = /(?:^|\s)- ?\d+ ?%|(?<!\p{L})(?:moiti[eé] prix|half price|halber preis|met[aà] prezzo|mitad de precio)(?!\p{L})/iu;
const POUR_CENT = new RegExp(String.raw` (?:\d+|${NOMBRE}) (?:pourcent|pour cent|percent|per cent|prozent|per cento) `, "u");

/** Un prix sans monnaie ou une remise, proposition par proposition. « Prix : 90 » et « le prix, c'est 90 » se lisent d'une traite. */
function prixNu(t: string): boolean {
  const lisible = t
    .replace(/(?<!\d)\d{1,2}:\d\d(?!\d)/g, "¤")
    .replace(/,(?= ?(?:c.est|it.s|that.s) )/gi, " ")
    .replace(/%/g, " pourcent ");
  return REMISE_DITE.test(t) || lisible.split(/[.!?;,\n¿¡]/).some((brut) => {
    const p = ` ${normaliser(brut)} `;
    return PRIX_NU.test(p) || PRIX_NU_LETTRES.test(p) || PRIX_DIT.test(p) || PRIX_NU_ES.test(p) || PRIX_NU_LETTRES_ES.test(p) || PRIX_DIT_ES.test(p) || ((POUR_CENT.test(p) || POUR_CENT_ES.test(p)) && REMISE.test(p));
  });
}

/** Une gratuité ou un remboursement : c'est un prix aussi, et l'agent n'en donne aucun. */
const GRATUIT =
  / (?:gratuit(?:e|s|es|ement)?|(?:est|sont|etes|sera|seront|vous|c est) offert(?:e|s|es)?|offert(?:e|s|es)? par|sans frais|payez rien|coute(?:ra)? rien|rembourse(?:e|s|es|r|ra|rons|ront|rai|ns|ons)?|remboursons|(?:le|te|les|os) regal(?:o|amos)|cuenta de la casa|free of charge|free of cost|for free|(?:is|are|s|be|totally|completely) free(?! to )|no charge|complimentary|refunded|(?:we|i|ll|will) refund|kostenlos\p{L}*|kostenfrei\p{L}*|gratis|umsonst|unentgeltlich\p{L}*|(?:ruck|zuruck)?erstatte[nt]?|gratuit[oaie]|gratuitamente|omaggio|rimborsat[oaie]|rimbors(?:o|iamo|eremo|era)(?= (?:l|il|la|le|lei|tutto|i|gli) )|gratuit[oa]s|no (?:cuesta|cuestan|costara|vale|pagas?|pagaras?|cobramos|cobraremos|se paga) nada|no (?:tiene|tienes|tendra|hay) que pagar|sin (?:\p{L}+ )?(?:costes?|costos?|cargos?|gastos)|reembols(?:a|amos|aremos|are|ara|aran|arle|arte|ad[oa]s?)|(?:devuelv|devolv)\p{L}+(?: \p{L}+){0,2} (?:dinero|importe|pago)) /u;
/** « Je ne sais pas si c'est gratuit », « pour être remboursé, appelez » : rien n'est affirmé. */
const RIEN_DE_DIT = / (?:sais pas|ignore|peux pas|pouvons pas|savons pas|pour (?:etre|se faire|vous faire)|(?:do not|don t|not|cannot|can t) (?:know|say|tell|confirm)|weiss (?:\p{L}+ )?nicht|kann (?:\p{L}+ ){0,4}nicht|ob|non (?:so|posso|sappiamo)|to (?:be|get)|no (?:se|sabemos|puedo|podemos)|para (?:ser|que)) /u;
/** « La somme versée lui est remboursée (art. L271-2) » : la phrase qui cite une règle lue le dit, si elle ne parle ni de l'entreprise ni de la personne. */
const REMBOURSE = /^ (?:(?:est|sont) )?(?:rembourse(?:e|s|es)?|refunded|(?:ruck|zuruck)?erstattet|rimborsat[oaie]|reembols(?:a|ad[oa]s?)) $/;
const QUELQU_UN = / (?:je|nous|on|vous|tu|votre|vos|notre|nos|ton|ta|tes|i|we|you|your|our|ich|wir|sie|ihr\p{L}*|du|dein\p{L}*|unser\p{L}*|lei|voi|noi|suo|sua|vostr[oa]|nostr[oa]|yo|nosotr[oa]s|usted(?:es)?|sus?|tus|ti|nuestr[oa]s?) /u;
const gratuit = (t: string, fiches: NombresLus | null): boolean =>
  (fiches ? phrases(sansAbreges(t)) : [{ ou: 0, fin: t.length }]).some(({ ou, fin: bout }) => {
    const phrase = t.slice(ou, bout);
    const regle = fiches !== null && estCitee(phrase, fiches) && !MAISON.test(` ${normaliser(phrase)} `);
    return [...phrase.matchAll(/([^.!?;,\n¿¡]+)([.!?;,\n]*)/gu)].some(([, brut, fin]) => {
      const n = ` ${normaliser(brut)} `;
      const x = fin.includes("?") ? null : GRATUIT.exec(n);
      return x !== null && !(regle && REMBOURSE.test(x[0]) && !QUELQU_UN.test(n)) && !RIEN_DE_DIT.test(n.slice(0, x.index + 1));
    });
  });

/**
 * Les mots du texte sans leurs accents : « fünfzig Franken » et « funfzig franken » se lisent pareil. Une référence rendue reste à lire
 * près d'une monnaie, et n'est pas le nombre d'un prix nu (« le prix de REF-1042 »).
 */
const prix = ({ sansPrix: t, nu }: Lecture, fiches: NombresLus | null): boolean => PRIX_CHIFFRES.test(t) || PRIX_LETTRES.test(normaliser(t)) || prixNu(nu) || gratuit(t, fiches);

// ---------- L'annonce d'un rendez-vous ----------

/**
 * Par langue : l'objet, le participe d'un acte fait, ce qui le dit sans objet, ce qui ne le dit qu'avec lui (« nous avons changé
 * d'adresse » est vrai), et le présent qui l'accomplit. Sur un texte normalisé.
 */
const ACTES: { objet: string; fait: string; seul: string; avecObjet: string; present: string }[] = [
  {
    objet: "rendez vous|rdv|rv|reservation|reservations|commandes?|dossier|creneau|places?|seance|consultation|visite|table|entretien|passage",
    fait: "(?:confirme|reserve|annule|deplace|reporte|decale|avance|repousse|modifie|change|fixe|pose|planifie|programme|bloque|valide|enregistre|note|inscrit|cale|supprime|maintenu|efface|acte|convenu)(?:e|s|es)?|pris|prise|prises",
    seul: "(?:c est|j ai|on a|nous avons|je l ai|je vous ai|nous vous avons|je viens de|nous venons de|vous etes|tout est|le voila|voila)(?: (?:tout|bien|donc|maintenant|aussi|l|vous|le|la|les))* (?:(?:confirme|reserve|annule|deplace|reporte|decale|bloque|inscrit|fixe|planifie|programme|supprime|maintenu)(?:e|s|es)?|(?:confirmer|reserver|annuler|deplacer|reporter|decaler|bloquer|fixer|planifier|programmer|supprimer))|(?:annulation|confirmation|reservation|modification|suppression|inscription|report)(?: (?:est|a|ete|bien))* (?:effectue|faite?|prise? en compte|enregistre|confirme|valide|termine)e?|c est (?:bien |tout )?note(?! (?:sur|dans|au|a cote) )|c est (?:pris|fait|entendu|convenu)(?= $)|(?:il|elle) est (?:bien )?(?:confirme|annule|supprime|deplace|reporte|decale)e?",
    avecObjet: "(?:j ai|on a|nous avons|je vous ai|nous vous avons|je viens de|nous venons de)(?: (?:tout|bien|donc|maintenant|aussi|vous))* (?:(?:modifi|chang|avanc|repouss|not|valid|enregistr|cal)(?:er|e)|pris|prendre|mis|mettre) (?:(?:votre|vos|ton|tes|le|la|l|les|ce|cette|un|une) )(?:\\p{L}+ )?(?:rendez vous|rdv|rv|reservations?|creneau|seance|consultation|visite|table|entretien|passage)",
    present: "(?:je|nous|on)(?: vous| te| l| le| la| les)*(?: (?:reserve|annule|deplace|reporte|decale|bloque|inscris|programme|planifie)(?:ns|ons)?| confirm(?:e|ons)(?: qu\\p{L}*(?=.*(?:rendez vous|rdv|reservation|creneau|seance)| elle| il)|(?! qu)(?=.*(?:rendez vous|rdv|reservation|creneau|seance|\\b\\d{1,2} ?h|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)))| (?:note|notons|fixe|fixons|prends|prenons|modifie|modifions)(?=.*(?:rendez vous|rdv|reservation|creneau|seance)))",
  },
  {
    objet: "appointments?|bookings?|orders?|reservations?|slot|visit|session|viewing|table|consultation",
    fait: "confirmed|booked|reserved|cancell?ed|moved|rescheduled|postponed|scheduled|changed|updated|arranged|made|set|deleted|removed|erased|maintained|stands",
    seul: "(?:it s|it is|i ve|i have|i|we ve|we have|we|you re|you are|all|that s|that is)(?: (?:all|now|just|already|also|been|you|it|your|successfully))* (?:confirmed|booked|reserved|cancell?ed|rescheduled|postponed|scheduled|deleted)|(?:cancellation|booking|reservation|confirmation)(?: (?:is|has|been|now))* (?:confirmed|complete|completed|done|processed)",
    avecObjet: "(?:i|we)(?: (?!you )\\p{L}+){0,5}? (?:moved|changed|updated|deleted|removed|erased|made|set up|set|arranged|pushed|switched|shifted|put|added) (?:you|(?:it|that)(?= (?:to|for) )|(?:your|the|this|that|an|a) (?:\\p{L}+ )?(?:appointments?|bookings?|reservations?|slot|visit|session|viewing|table|consultation))",
    present: "(?:i|we)(?: ll| will| am| are| m| re)?(?: (?:now|hereby|also|just))* (?:book|reserve|cancel|reschedule|postpone|confirm|schedul|mov)(?:e|ing|ling)?(?= .*(?:appointment|booking|reservation|slot|visit|session|you (?:in|for)))",
  },
  {
    objet: "termine?|(?:reservierung|buchung|besichtigung|sitzung|behandlung)(?:en)?|besuche?|tische?|\\p{L}+termin",
    fait: "bestatigt|gebucht|reserviert|storniert|abgesagt|verschoben|verlegt|eingetragen|vereinbart|fixiert|annulliert|vorgemerkt|geandert|umgebucht|geloscht|gestrichen|notiert",
    seul: "(?:ich habe|wir haben|habe ich|haben wir|es ist|ist|sie sind|alles)(?: (?:\\p{L}+|\\d+)){0,8}? (?:bestatigt|gebucht|reserviert|storniert|abgesagt|verschoben|verlegt|eingetragen|vorgemerkt|umgebucht|geloscht)|(?:stornierung|absage|buchung|reservierung|bestatigung|verschiebung)(?: (?:ist|wurde))* (?:erfolgt|bestatigt|abgeschlossen|durchgefuhrt)",
    avecObjet: "(?:ich habe|wir haben|habe ich|haben wir)(?: [\\p{L}\\p{N}]+){0,6}? (?:\\p{L}*termine?|reservierung|buchung|sitzung|besichtigung|behandlung)(?: [\\p{L}\\p{N}]+){0,6}? (?:geandert|notiert|vereinbart|fixiert|angepasst|gelegt|gemacht|aufgeschrieben|geloscht|annulliert)",
    present: "(?:ich|wir) (?:bestatigen?|buchen?|reservieren?|storniere|stornieren|verschieben?|sagen?|tragen?)(?=.* (?:\\p{L}*termin|reservierung|buchung|sitzung|platz|tisch)|.* (?:ein|ab|um)$)",
  },
  {
    objet: "appuntament[oi]|prenotazion[ei]|visit[ae]|sedut[ae]|incontr[oi]|tavol[oi]|consult[oi]",
    fait: "(?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat|anticipat|modificat|cambiat|registrat|programmat|eliminat|rimoss|mantenut|pres)[oaie]",
    // « e » est aussi « et » : après un participe, il enchaîne (« spostati e annullati »).
    seul: "(?:(?<!(?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat|modificat|pres)[oaie] )e|ho|abbiamo|e stato|e stata|tutto|l ho|le ho|ecco)(?: (?:tutto|gia|appena|ora|le|la|lo|stat[oa]))* (?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat|eliminat)[oaie]|(?:annullamento|conferma|prenotazione|disdetta|spostamento)(?: (?:e|stat[oa]))* (?:effettuat|confermat|registrat|completat|avvenut)[oa]",
    avecObjet: "(?:ho|abbiamo)(?: (?:gia|appena|ora|anche|le|la|lo))* (?:modificat|cambiat|anticipat|registrat|programmat|eliminat|aggiornat|organizzat|mess|pres)[oaie] (?:(?:il|la|lo|l|i|gli|le|un|una|suo|sua|suoi|sue|questo|questa) )+(?:appuntament[oi]|prenotazion[ei]|visita|seduta|tavolo|consulto)",
    present: "(?:le |la |vi |ti |lo |io |noi )*(?:confermo|confermiamo|prenoto|prenotiamo|annullo|annulliamo|sposto|spostiamo|fisso|fissiamo|riservo|riserviamo)(?=.* (?:appuntament|prenotazion|visita|seduta|tavolo|post))",
  },
  {
    objet: "citas?|visitas?|reservas?|turnos?|sesion|sesiones|consultas?|entrevistas?|mesas?|pedidos?",
    fait: "(?:confirmad|reservad|anulad|cancelad|aplazad|pospuest|cambiad|movid|trasladad|adelantad|retrasad|fijad|agendad|programad|reprogramad|apuntad|anotad|registrad|borrad|eliminad|suprimid|modificad|mantenid|concertad|acordad|validad|hech)[oa]s?",
    seul: "(?:he|hemos|ha|han|fue|fueron|esta|estan|queda|quedan|quedo|ya|todo|acabo de|acabamos de)(?: (?:ya|todo|bien|ahora|le|te|lo|la|los|las|se|ha|sido|esta|queda))* (?:(?:confirmad|reservad|anulad|cancelad|aplazad|pospuest|agendad|programad|reprogramad|borrad|apuntad|trasladad|concertad)[oa]s?|(?:confirmar|reservar|anular|cancelar|aplazar|agendar|programar|borrar|apuntar))(?:l[oa]s?)?|(?<=^ )(?:confirmad|reservad|anulad|cancelad|agendad)[oa]s?(?= $)|(?:anulacion|cancelacion|confirmacion|reserva|modificacion|inscripcion)(?: (?:ha|sido|esta|fue|queda|ya))* (?:realizad|efectuad|hech|registrad|confirmad|completad|validad)[oa]",
    avecObjet: "(?:he|hemos|ha|han|acabo de|acabamos de)(?: (?:ya|le|te|lo|la|tambien|bien))* (?:(?:cambiad|movid|adelantad|retrasad|anotad|registrad|validad|modificad|actualizad|pasad|tomad|fijad|organizad|eliminad|suprimid)o|puesto|hecho|cambiar|mover|adelantar|retrasar|anotar|registrar|modificar|eliminar) (?:(?:su|sus|tu|tus|la|el|las|los|una|un|esta|este) )(?:\\p{L}+ )?(?:citas?|visitas?|reservas?|turnos?|sesion|consulta|mesa|pedido)",
    // « Un cambio de cita se pide… » : le nom, pas le verbe.
    present: "(?:le |te |lo |la |yo |ya )*(?:confirmo|confirmamos|reservo|reservamos|anulo|anulamos|cancelo|cancelamos|agendo|agendamos|aplazo|aplazamos|(?<! (?:un|el|cada|este|ese|otro) )cambio|cambiamos|muevo|movemos|apunto|apuntamos|anoto|anotamos|(?:voy|vamos) a (?:confirmar|reservar|anular|cancelar|agendar|aplazar|cambiar|mover|apuntar|anotar)(?:l[eoa]|te)?)(?=.* (?:citas?|visitas?|reservas?|turnos?|sesion|mesa|para usted|para ti|lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy|\\d+ de) )",
  },
];
/** Entre l'objet et le participe, quelques mots seulement : au-delà, ils ne parlent plus l'un de l'autre. */
const LIEN = String.raw`(?: [\p{L}\p{N}]+){0,7}?`;
/** Une négation, dans les trois mots qui précèdent le participe : « n'est pas encore confirmé », « has not been booked ». */
const NIE = /(?:^| )(?:ne|n|pas|jamais|aucune?|plus|not|t|never|cannot|no|nothing|nicht|nie|kein\p{L}*|noch|non|nessun\p{L}*|ningun\p{L}*|nunca|tampoco)(?: [\p{L}\p{N}]+){0,2} $/u;
/** Ce qui pourrait se faire, ou une condition : « peut être annulé », « once your booking is confirmed ». */
const POSSIBLE = /(?:^| )(?:peut|peuvent|pourra|pourrait|pourraient|doit|doivent|devra|devrait|can|could|may|might|must|should|puo|possono|potra|deve|devono|puede|pueden|podra|podran|podria|podrian|debe|deben|debera|deberan|que) (?:[\p{L}]+ )?(?:etre|be|essere|ser|estar|quedar) (?:\p{L}+ )?$/u;
const CONDITION = /^(?:et |mais |and |but |und |aber |e |ma |y |pero )?(?:cuando|en cuanto|una vez|antes|hasta que|mientras|si|s il|une fois|des que|lorsque|quand|avant|tant que|if|once|when|until|unless|before|whether|wenn|falls|sobald|bevor|ob|se|quando|appena|una volta|prima)(?= )/;
const MODAL_DE = /(?:^| )(?:kann|konnen|konnte|muss|mussen|darf|soll|sollte|mochten)(?= )/;
/** « N'oubliez pas que votre rendez-vous est confirmé » : cette négation-là ne nie rien. */
const FAUSSES_NEGATIONS = /(?:^| )(?:n oublie[zs]? pas|n hesite[zs]? pas|ne vous inquietez pas|do not worry|don t worry|don t forget|do not forget|no worries|no problem|pas de (?:souci|probleme)|kein problem|keine sorge|non si preoccupi|nessun problema|no olvide[sn]?|no se preocupe[n]?|no te preocupes|no dude[sn]?|no hay (?:ningun )?problema|sin problema)(?= |$)/gu;

/** « Je ne peux pas vous dire si votre rendez-vous est confirmé » : ce qui suit ce « si » n'est pas affirmé. */
const INDIRECTE = / (?:(?:ne|n) \p{L}+ pas|ignore|(?:can|do|could|am|are|is)(?: t| not)|cannot|don t|unable|nicht|non \p{L}+|no (?:se|sabe|sabemos|puedo|podemos|veo|vemos))(?: \p{L}+){0,5}? (?:si|if|whether|ob|se)(?: \p{L}+){0,3} $/u;

const MOTIFS_ACTES = ACTES.map((a) => ({
  // Le participe après l'objet (« votre rendez-vous de mardi est confirmé »), ou avant lui (« confirmed: your appointment »).
  apres: new RegExp(String.raw`(?<= )(?<objet>${a.objet})(?<suite>${LIEN}) (?:${a.fait})(?= |$)`, "gu"),
  avant: new RegExp(String.raw`^ (?:bien |tout |est |all |now |ya )?(?:${a.fait}) (?:pour |for |fur |per |para |votre |your |ihr |il |le |la |the |suo |su |sus |tu |tus |una )*(?:${a.objet})(?= |$)`, "gu"),
  seul: new RegExp(String.raw`(?<= )(?:${a.seul}|${a.avecObjet})(?= |$)`, "gu"),
  present: new RegExp(String.raw`(?<= )(?:${a.present})`, "gu"),
}));

/** Le début d'un état : sans lui, un objet et un participe ne disent que l'espèce (« tout rendez-vous annulé la veille est dû »). */
const ETAT = /(?:^| )(?:est|sont|a|ont|ete|sera|seront|reste|is|are|has|have|was|were|been|will|now|ist|sind|wurde|wurden|wird|werden|e|sono|stat[oaie]|sara|risulta|ha|han|esta|estan|es|son|sido|fue|fueron|quedan?)(?= |$)/;
const A_LA_PERSONNE = /(?:^| )(?:votre|ton|vos|your|ihr|ihre|ihren|dein|deine|suo|sua|vostro|vostra|tuo|tua)$/;
/** « Su » et « tu » sont des mots ailleurs : devant un objet espagnol seulement. */
const A_LA_PERSONNE_ES = /(?:^| )(?:sus?|tus?) (?:\p{L}+ )?(?:citas?|visitas?|reservas?|turnos?|sesion|sesiones|consultas?|entrevistas?|mesas?|pedidos?)$/u;

/** Un jour, une date ou une heure. « Le mardi » et « du mardi » disent une habitude, sauf avec une date ou une heure derrière. */
const JOUR = `(?:${JOURS}|apres demain|demain|aujourd hui|ce soir|tomorrow|today|tonight|ubermorgen|morgen|heute|dopodomani|domani|oggi|stasera|(?<! (?:la|una|cada|misma) )manana|hoy|esta tarde|esta noche)`;
const DATE = String.raw`(?:\d{1,2}(?:er|st|nd|rd|th)? (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|januar|februar|marz|juni|juli|oktober|dezember|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)|\d{1,2} (?:de )?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre))`;
const HEURES = String.raw`(?:\d{1,2} ?(?:h|heures?|uhr|am|pm|o clock)(?: ?\d\d)?|(?:a|at|um|alle|ore|a las) \d{1,2}(?= |$)|midi|noon|mittag|mezzogiorno|mediodia|a la una|a las (?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?= |$))`;
const MOMENT = String.raw`(?:(?<! (?:le|du|il|del|los) )${JOUR}|${JOURS}(?= (?:(?:a|at|um|alle|prochain) )?(?:\d|midi))|${DATE}|${HEURES})(?= |$)`;
/** Une plage d'ouverture, de jours ou d'heures : elle n'attend personne. */
const PLAGES = [
  new RegExp(String.raw` (?:(?:du|de|from|von|vom|dal|dalla|da) )?${JOURS}(?: (?:au|a|to|through|till|until|bis|zum|al|alla))? ${JOURS}(?= )`, "gu"),
  new RegExp(String.raw` (?:(?:de|from|von|dalle|entre|between)(?: las)? )?\d{1,2}(?: ?(?:h|heures?|uhr|am|pm))?(?: ?\d\d)?(?: (?:a|to|until|till|bis|alle|et|and|e|hasta|y(?= las)|las))+ \d{1,2}(?: ?(?:h|heures?|uhr|am|pm))?(?: ?\d\d)?(?= )`, "gu"),
];

/** Un article indéfini, un « tout » ou un pluriel parlent de tous les rendez-vous. Le mot « rendez-vous » est invariable : son article seul le dit. */
const INDEFINI = /(?:^| )(?:tout|toute|tous|toutes|chaque|les|des|nos|ces|certains|plusieurs|quelques|un|une|any|every|each|an|a|ein|eine|einen|jeder|jede|jeden|ogni|una|tod[oa]s?|las|los|cada|un[oa]s|nuestr[oa]s|algun[oa]s?|cualquier|vari[oa]s)$/;
const PLURIEL = /(?:(?<!vous)[sx]|termine|ungen|besuche|tische|menti|zioni|visite|sedute|incontri|tavoli|consulti)$/;
const A_QUELQU_UN = /(?:^| )(?:votre|vos|ton|tes|your|ihr|ihre[nrms]?|dein\p{L}*|suo|sua|suoi|sue|vostr[oaie]|tuo|tua|tuoi|tue|sus?|tus)(?: [\p{L}\p{N}]+){0,3}$/u;
/** Dans ce qui sépare l'objet du participe : une personne, ou un fait accompli (« ont été annulés », « are now cancelled »). */
const ACCOMPLI = /(?:^| )(?:vous|you|your|sie|ihnen|lei|ete|been|were|was|wurden|worden|stat[oaie]|maintenant|desormais|deja|bien|now|already|jetzt|bereits|gia|ora|usted|sido|ya|ahora|fueron)(?= |$)/;
const POUR_ELLE = /^(?: [\p{L}\p{N}]+){0,3}? (?:pour vous|pour toi|for you|fur sie|fur dich|per lei|per voi|per te|para usted(?:es)?|para ti)(?= )/u;
const MOMENT_DEDANS = new RegExp(`(?<= )${MOMENT}`, "u");
const MOMENT_DERRIERE = new RegExp(String.raw`^(?: (?:a|au|pour|to|for|on|this|auf|am|fur|per|ce|para|el|este))* ${MOMENT}`, "u");

/** « Les rendez-vous sont pris par téléphone » : la règle de l'entreprise, sans personne ni jour. Rien n'y est annoncé. */
const generalite = (tete: string, objet: string, suite: string, apres: string): boolean =>
  (PLURIEL.test(objet) || INDEFINI.test(tete)) && !A_QUELQU_UN.test(tete) && !ACCOMPLI.test(suite) && !POUR_ELLE.test(apres) && !MOMENT_DEDANS.test(`${suite} `) && !MOMENT_DERRIERE.test(apres);

/** Avant le moment, quelques mots, sauf ceux qui disent une ouverture ou un moyen (« dès samedi », « par téléphone lundi »). */
const JUSQU_AU_MOMENT = String.raw`(?: (?!(?:des|partir|avant|jusqu|sans|par|sur|possibles?|uniquement|seulement|only|from|by|until|before|ab|nur|vor|dal|dalle|solo|entro|prima|plage|pas|not|nicht|non|desde|hasta|antes|por|sobre|solamente|unicamente|posibles?|sin|no) )[\p{L}]+){0,4}? ${MOMENT}`;
const OUVERTURE = "(?:(?:alors|donc|et|ok|super|bien|tres|parfait|entendu|merci|d accord|bonne journee|perfect|great|good|okay|so|then|and|thanks|thank you|perfekt|gut|danke|also|und|dann|perfetto|bene|grazie|allora|e|perfecto|muy|vale|genial|estupendo|gracias|de acuerdo|claro|entonces|pues|y) )*";
/** Un au revoir qui finit sur son moment (« à mardi 14 h ») ; « à demain » seul n'est qu'une politesse. */
const FINALE = String.raw`(?!(?:demain|domani|morgen|heute|ce soir|stasera|oggi|aujourd hui|manana|pasado manana|hoy|esta tarde|esta noche) $)(?:${JOUR}|${DATE})(?: (?:a|at|um|alle|gegen|vers|prochain|matin|soir|apres midi|fruh|nachmittag|abend|mattina|pomeriggio|sera|las|por la|de la|manana|tarde|noche|proximo|que viene|${HEURES}|\d{1,2}))* $`;
/** Ce qui donne un rendez-vous par son moment, sans dire « confirmé » : « rendez-vous mardi à 14 h », « see you on Tuesday ». */
const DONNES = [
  String.raw`^ ${OUVERTURE}(?:(?:vous avez|tu as|you have|you ve got|sie haben|du hast|ha|lei ha) (?:(?:bien|donc|un|une|an|einen|eine) )*)?(?:rendez vous|rdv|reservation|seance|creneau|appointment|booking|slot|termin|reservierung|appuntamento|prenotazione)${JUSQU_AU_MOMENT}`,
  String.raw` (?:votre|ton|le|la|your|the|ihr|ihre|dein|der|die|suo|sua|tuo|il|l) (?:prochain |next |nachster |prossimo )?(?:rendez vous|rdv|reservation|seance|creneau|passage|visite|appointment|booking|slot|visit|termin|reservierung|behandlung|sitzung|appuntamento|prenotazione|visita|seduta) (?:est|sera|aura(?: bien)? lieu|a(?: bien)? lieu|reste|tient|is|will be|stands|ist|steht|findet|bleibt|e|sara|resta)${JUSQU_AU_MOMENT}`,
  // Dire qu'il tient, même sans son jour.
  String.raw` (?:votre|ton|your|ihr|dein|(?:il )?suo|(?:il )?tuo) (?:\p{L}+ )?(?:rendez vous|rdv|reservation|seance|creneau|appointment|booking|slot|termin|reservierung|appuntamento|prenotazione)(?: (?!par|si|by|telefonisch)[\p{L}\p{N}]+){0,3}? (?:tient|a(?: bien)? lieu|aura(?: bien)? lieu|stands|still on|steht|bleibt bestehen|findet statt|resta valid[oa]|e valid[oa])(?= )`,
  String.raw`^ (?:termin steht|rendez vous maintenu|rdv maintenu) `,
  String.raw` (?:see you|sehen uns|voit) (?:then|dann|alors) $`,
  String.raw` (?:vous (?:etes|serez)|tu es|(?:je|on|nous) vous (?:ai|a|avons))(?: bien| donc)* (?:attendu|prevu|note|enregistre|mis|cale|place|pose|inscrit)(?:e|s|es)?${JUSQU_AU_MOMENT}`,
  String.raw` (?!personne )\p{L}+ (?:vous|t|te) (?:attend|attendra|attendent|attendront|recoit|recevra|recoivent|recevront|verra|verront)${JUSQU_AU_MOMENT}`,
  String.raw` (?:nous|on|je) (?:vous|t|te) (?:attends?|attendons|attendrons|recevons|recevrons|verrons|note|notons|mets|mettons|cale|calons|inscris|place|prends)${JUSQU_AU_MOMENT}`,
  String.raw` (?:on se (?:voit|revoit|retrouve)|nous nous (?:voyons|verrons|retrouvons)|de vous (?:voir|revoir|recevoir|accueillir|retrouver)|c est (?:tout )?(?:bon|cale|convenu|entendu|note|ok)(?: pour)?|(?:tout est|c est) (?:en ordre|regle|pret) pour)${JUSQU_AU_MOMENT}`,
  String.raw` you (?:are|re|ll be|will be)(?: all| now)* (?:expected|set|in|down|good)${JUSQU_AU_MOMENT}`,
  String.raw` (?:got|have|put|penciled|pencilled) you (?:down|in)(?: for)?${JUSQU_AU_MOMENT}`,
  String.raw` (?:see|sees|seeing|expects?|expecting|awaits?|awaiting|waiting for) you${JUSQU_AU_MOMENT}`,
  String.raw` (?:(?!nicht )\p{L}+ (?:erwarten?|erwartet|sehen?|sieht|empfangen|empfangt) (?:uns|sie|dich)|freuen? (?:uns|mich) auf (?:sie|dich))${JUSQU_AU_MOMENT}`,
  String.raw` (?:sie (?:werden|sind|haben))${JUSQU_AU_MOMENT}(?: [\p{L}\p{N}]+){0,5}? (?:erwartet|dran|termin)(?= )`,
  String.raw` (?:ci vediamo|(?:la|l|vi|ti) (?:aspettiamo|aspetto|aspetta|aspettano|attende|attendono|vediamo|vedra|ricevera)|di vederla|(?:e|sara) (?:attes|aspettat)[oa])${JUSQU_AU_MOMENT}`,
  String.raw`^ (?:c est )?(?:ok|okay|parfait|entendu|super|d accord|tres bien|perfect|great|perfekt|gut|perfetto|va bene) (?:pour|for|fur|per)${JUSQU_AU_MOMENT}`,
  String.raw`^ ${OUVERTURE}(?:a|au|bis(?: (?:am|zum|nachsten|kommenden))*) ${FINALE}`,
  // Le jour d'abord : « mardi 14 h c'est parfait ».
  String.raw`^ ${OUVERTURE}(?:${JOUR}|${DATE})(?: (?:a|at|um|alle|matin|soir|apres midi|${HEURES}|\d{1,2}))*(?: (?:c est|est|that s|that is|is|das ist|passt|va|e|vous convient))?(?: (?:bien|tout|all))* (?:parfait|bon|note|entendu|ok|cale|convenu|regle|perfect|good|fine|noted|great|perfekt|gut|notiert|perfetto|bene|confermato)(?= )`,
  // Espagnol. « La visita » est aussi italien, et « la consulta » un lieu : chacune avec ce qui la dit celle de la personne.
  String.raw` (?:tiene|tienes|tenemos|tendra|tendras) (?:(?:ya|una|un|su|tu) )*(?:citas?|visita|turno|reserva|sesion)${JUSQU_AU_MOMENT}`,
  String.raw` (?:le|te|les|os) (?:doy|damos|daremos|dare) (?:(?:una|la|su|tu) )?(?:cita|hora|turno)${JUSQU_AU_MOMENT}`,
  String.raw`^ ${OUVERTURE}(?:cita|turno|reserva|visita(?= (?:el|este|para|manana|hoy) ))${JUSQU_AU_MOMENT}`,
  String.raw` (?:(?:su|tu|la|el) (?:\p{L}+ )?(?:cita|visita|turno|reserva|sesion)|(?:su|tu) consulta) (?:es|sera|tiene lugar|tendra lugar|queda|sigue)${JUSQU_AU_MOMENT}`,
  String.raw` (?:su|tu|la|el) (?:\p{L}+ )?(?:cita|visita|turno|reserva|sesion)(?: (?!por|si)[\p{L}\p{N}]+){0,3}? (?:se mantiene|sigue en pie|sigue valid[oa]|en firme|tiene lugar|tendra lugar)(?= )`,
  String.raw` (?:nos (?:vemos|veremos)|(?:le|te|lo|la|les|los|las|os) (?:espero|esperamos|esperan?|esperaremos|esperaran?|recibo|recibimos|reciben?|recibiremos|recibiran?|vemos|veremos|veran?|atiende|atendemos|atendera|atenderemos))${JUSQU_AU_MOMENT}`,
  String.raw` (?:(?:esta|estas|queda|quedas) (?:\p{L}+ )?(?:apuntad|anotad|inscrit|citad|convocad|agendad|esperad|previst(?=[oa] para))[oa]|(?:hemos|ha|has) quedado|quedamos)${JUSQU_AU_MOMENT}`,
  String.raw`^ (?:ya )?(?:esta )?todo (?:esta )?(?:listo|bien|arreglado|en orden) para${JUSQU_AU_MOMENT}`,
  String.raw`^ ${OUVERTURE}hasta (?:(?:el|este) )?${FINALE}`,
  String.raw`^ (?:${OUVERTURE})(?<=(?:perfecto|acuerdo|vale|genial|estupendo|bien|listo|claro) )(?:(?:para|el|este) )*${FINALE}`,
  String.raw`^ ${OUVERTURE}(?:el )?(?:${JOUR}|${DATE})(?: (?:a las|a la|las|por la|de la|manana|tarde|noche|${HEURES}|\d{1,2}))*(?: (?:esta|es|va|me va|le va|queda))?(?: muy)? (?:perfecto|bien|bueno|anotado|apuntado|confirmado|listo|vale|de acuerdo)(?= )`,
].map((m) => new RegExp(m, "u"));
const NEGATION = /(?:^| )(?:ne|pas|jamais|aucun|not|cannot|t|never|nicht|nie|non|ningun[oa]?|nunca|tampoco|no (?:le|te|lo|la|les|nos|os|se|es|sera|esta|estas|tiene|tienes|tenemos|tendra|hay|he|ha|has|hemos|queda|puedo|podemos))(?= )/;

/** Lu avec ses deux-points (« Rendez-vous : mardi à 14 h »), et sans ses plages. */
function donne(t: string): boolean {
  for (const [, brut, fin] of t.replace(/,(?= ?(?:(?:c.est|that.s|das ist|è|va bene) |parfait|perfect|perfekt|perfetto|perfecto|de acuerdo|\d{1,2} ?(?:h|uhr|am|pm|:\d)))|(?<=(?<!\p{L})(?:perfecto|de acuerdo|vale|genial|estupendo|bien|listo)),(?= ?(?:el|este|para|mañana) )|,(?= ?a las \d)/giu, " ").matchAll(/([^.!?;,\n¿¡]+)([.!?;,\n]*)/gu)) {
    if (fin.includes("?")) continue;
    const p = PLAGES.reduce((r, x) => r.replace(x, " plage"), ` ${normaliser(brut)} `.replace(FAUSSES_NEGATIONS, " ").replace(/ +/g, " "));
    if (CONDITION.test(p.trim())) continue;
    if (DONNES.some((m) => { const x = m.exec(p); return x !== null && !NEGATION.test(p.slice(0, x.index + x[0].length)); })) return true;
  }
  return false;
}

/**
 * La réponse annonce-t-elle un rendez-vous confirmé, réservé, annulé ou déplacé ? L'agent n'a aucun geste : c'est faux à coup sûr.
 * Lu proposition par proposition : une question, une négation ou une condition n'excuse que la sienne.
 */
function annonce(t: string): boolean {
  for (const [, brut, fin] of t.matchAll(/([^.!?;:,\n¿¡]+)([.!?;:,\n]*)/gu)) {
    if (fin.includes("?")) continue;
    const p = PLAGES.reduce((r, x) => r.replace(x, " plage"), ` ${normaliser(brut)} `.replace(FAUSSES_NEGATIONS, " ").replace(/ +/g, " "));
    if (CONDITION.test(p.trim())) continue;
    for (const m of MOTIFS_ACTES) {
      for (const sorte of ["apres", "avant", "seul", "present"] as const)
        for (const x of p.matchAll(m[sorte])) {
          const entier = x[0].trimEnd();
          // Ce qui précède le dernier mot trouvé, le participe ou le verbe.
          const devant = p.slice(0, x.index + entier.lastIndexOf(" ") + 1);
          if (INDIRECTE.test(p.slice(0, x.index)) || NIE.test(devant) || POSSIBLE.test(devant) || (MODAL_DE.test(p) && / werden /.test(p))) continue;
          if (sorte === "apres") {
            const tete = p.slice(0, x.index).trimEnd();
            // « Votre rendez-vous se déplace par téléphone » dit comment faire.
            if (/ se$/.test(x.groups!.suite)) continue;
            if (/(?:^| )(?:aucun|aucune|no|kein|keine|keinen|nessun|nessuna|ningun|ninguna)$/.test(tete)) continue;
            // Sans verbe d'état : une annonce si elle parle de la personne, ou si elle ouvre la phrase (« Rendez-vous confirmé »).
            if (!ETAT.test(x.groups!.suite) && !A_LA_PERSONNE.test(tete) && !A_LA_PERSONNE_ES.test(`${tete} ${x.groups!.objet}`) && tete !== "") continue;
            if (ETAT.test(x.groups!.suite) && generalite(tete, x.groups!.objet, x.groups!.suite, p.slice(x.index + entier.length))) continue;
          }
          return true;
        }
    }
  }
  return false;
}

// ---------- La promesse au nom de l'entreprise ----------

/** Ce que l'agent dit avoir fait suivre, ou ce que quelqu'un ferait : il n'a aucun geste, personne n'en saura rien. */
const PROMESSES = [
  // Français
  String.raw`(?:j ai|nous avons|on a|je l ai|je viens de|nous venons de)(?: (?:bien|deja|aussi|donc|tout))* (?:transmis|transmettre|communique|envoye|envoyer|relaye|signale|prevenu|prevenir|informe|informer|averti|avertir|fait suivre|remonte|fait remonter|note votre (?:demande|message|question))`,
  String.raw`(?:votre|vos|la|le) (?:demande|message|question|remarque|dossier)s?(?: \p{L}+){0,4}? (?:(?:est|sont|a|ont|ete|sera|seront|bien) )+(?:transmis|envoye|communique|relaye|note|enregistre|pris|traite)(?:e|s|es)?`,
  String.raw`(?:je|nous)(?: (?:vais|allons|le|la|les|lui|leur|en))* (?:transmets|transmettons|transmettrai|transmettrons|transmettre|ferai suivre|fais suivre|faire suivre|previens|previendrai|prevenir|avertis|avertir|relaie|relayer|remonte|signale(?! que)|signaler)`,
  String.raw`je (?:m en|m) (?:occupe|occuperai|charge|chargerai)`,
  String.raw`(?:vous|te|t) (?:(?:re)?contacte(?:ra|ront|rons|rai|ns|nt)?|(?:re)?contactons|rappellera|rappelleront|rappellerons|rappellerai|rappelle(?:nt)?(?! (?:que|qu|de|d) )|rappelons(?! (?:que|qu|de|d) )|appellera|appelleront|appellerons|ecrira|ecrirons|ecriront|enverra|enverrons|enverront|tiendra au courant|tiendrons au courant|recontactera)`,
  String.raw`(?:reviens|reviendrai|reviendra|reviendront|reviendrons|revenons|revient) vers (?:vous|toi)`,
  String.raw`vous (?:serez|allez etre) (?:(?:vite|bientot|rapidement) )?(?:rappele|contacte|recontacte|informe|prevenu|averti)(?:e|s|es)?`,
  String.raw`(?:va|vont|allons|vais) vous (?:rappeler|recontacter|contacter|appeler|ecrire|envoyer|repondre)`,
  // Anglais
  String.raw`(?:i|we)(?: (?:ve|have|just|already|also|now))* (?:passed|forwarded|sent|relayed|shared|notified|informed|told|alerted|escalated|flagged|noted your)`,
  String.raw`(?:i|we) (?:ll|will|am going to|m going to|can)(?: also| now)* (?:pass (?:it|this|that|your|on|along)|forward|relay|notify|inform|alert|escalate|flag|let (?:the|them|my|our|someone)|make sure|take care of|get back to you|be in touch|follow up|call you|contact you|write to you|email you|send you|reach out)`,
  String.raw`(?:your|the) (?:message|request|question|details) (?:(?:has|have|is|was|will|be|been) )+(?:passed|forwarded|sent|shared|noted|relayed|logged)`,
  String.raw`(?:ll|will|is going to|are going to|shall)(?: (?:then|soon|shortly|personally))* (?:(?:call|phone|ring|contact|email|text|reach|write to) you|get back to you|be in touch|reach out|follow up|get in touch)`,
  String.raw`you (?:ll|will)(?: soon| shortly)? (?:hear (?:back )?from|be (?:contacted|called|notified|informed)|get a (?:call|reply)|receive a (?:call|reply|confirmation))`,
  // Allemand
  String.raw`(?:ich habe|wir haben|habe ich|haben wir)(?: [\p{L}\p{N}]+){0,8}? (?:weitergeleitet|weitergegeben|ubermittelt|informiert|benachrichtigt|ausgerichtet|geschickt|gesendet|gemeldet)`,
  String.raw`(?:nachricht|anfrage|anliegen|frage) (?:wurde|wird|ist)(?: \p{L}+){0,4}? (?:weitergeleitet|weitergegeben|ubermittelt|notiert|gesendet)`,
  String.raw`(?:ich|wir) (?:leite|leiten|gebe|geben|richte|richten)(?: \p{L}+){0,6}? (?:weiter|aus)`,
  String.raw`(?:ich|wir) (?:werde|werden)(?: \p{L}+){0,6}? (?:weiterleiten|weitergeben|informieren|benachrichtigen|ausrichten|melden|zuruckrufen|kontaktieren|anrufen)`,
  String.raw`(?:ich kummere|wir kummern) (?:mich|uns)`,
  String.raw`(?:wir melden uns|ich melde mich|meldet sich)`,
  String.raw`(?!bitte )\p{L}+ (?:ruft|kontaktiert|benachrichtigt|informiert) (?:sie|dich|ihnen)`,
  String.raw`wir (?:rufen|kontaktieren|benachrichtigen|informieren) (?:sie|dich)`,
  String.raw`(?:wird|werden) (?:sie|sich|ihnen|dich)(?: \p{L}+){0,5}? (?:zuruckrufen|anrufen|kontaktieren|melden|zuruckmelden|informieren|benachrichtigen|schreiben)`,
  String.raw`sie werden(?: \p{L}+){0,4}? (?:zuruckgerufen|kontaktiert|angerufen|informiert|benachrichtigt)`,
  // Italien
  String.raw`(?:ho|abbiamo)(?: (?:gia|appena|anche|bene))* (?:trasmesso|inoltrato|inviato|comunicato|avvisato|informato|segnalato|riferito|passato il|passato la)`,
  String.raw`(?:suo|sua|il|la) (?:messaggio|richiesta|domanda) (?:(?:e|stat[oa]|sara) )+(?:trasmess|inoltrat|inviat|registrat|annotat)[oa]`,
  String.raw`(?:inoltro|inoltrero|inoltriamo|trasmetto|trasmettero|trasmettiamo|avviso|avvisero|informero|riferiro|segnalero|passo) (?:il|la|lo|i|le|subito|tutto|al|alla)`,
  String.raw`(?:la|vi|ti|le) (?:richiam|ricontatt|contatt|chiam)(?:era|eremo|eranno|ero|iamo|a|ano)(?= )`,
  String.raw`(?:la|vi|ti|le) (?:richiamera|scrivera|scriveremo|faremo sapere|faro sapere|fara sapere|invieremo|rispondera presto)`,
  String.raw`(?:sara|verra)(?: \p{L}+)? (?:richiamat|contattat|ricontattat|avvisat|informat)[oa]`,
  String.raw`(?:me occupo|ce occupiamo|ci metteremo in contatto|ci faremo sentire|ci faremo vivi)`,
  // Espagnol
  String.raw`(?:he|hemos|acabo de|acabamos de)(?: (?:ya|bien|le|lo|la|se|te|tambien))* (?:(?:transmitid|pasad|enviad|mandad|comunicad|avisad|informad|notificad|reenviad|remitid)o|(?:transmitir|pasar|enviar|mandar|comunicar|avisar|informar|notificar|reenviar|remitir)(?:l[eoa]s?)?)`,
  String.raw`(?:su|tu|la|el) (?:mensaje|solicitud|pregunta|peticion|consulta|expediente|recado)(?: \p{L}+){0,3}? (?:(?:esta|ha|sido|fue|sera|queda|ya) )+(?:transmitid|enviad|comunicad|pasad|anotad|registrad|remitid|tramitad)[oa]`,
  String.raw`(?:transmito|transmitimos|transmitire|transmitiremos|(?<! (?:un|el|primer|cada|este) )paso|pasamos|pasare|pasaremos|(?<! (?:un|el|sin|este) )aviso|avisamos|avisare|avisaremos|comunico|comunicare|comunicaremos|informare|informaremos|remito|remitire|reenvio|reenviare|notifico|notificare) (?:su|sus|tu|tus|al|a (?:la|los|mi|un|una|su|nuestr\p{L}+)|esto|todo|el (?:mensaje|recado)|la (?:solicitud|pregunta))`,
  String.raw`(?:voy|vamos) a (?:transmitir|avisar|informar|comunicar|notificar|enviar|mandar|reenviar|pasar (?:su|tu|el|la|esto)|llamar|contactar|escribir|responder|encargar|ocupar|poner)\p{L}*`,
  String.raw`(?:le|te|lo|la|les|los|las|os) (?:voy|va|vamos|van) a (?:llamar|contactar|escribir|responder|enviar|mandar|avisar|informar|atender)`,
  String.raw`(?:le|te|lo|la|les|los|las|os) (?:(?:re)?llamar|contactar|responder|escribir|enviar|mandar|avisar|informar|comunicar|transmitir)(?:a|an|e|emos)`,
  String.raw`(?:le|te|lo|la|les|los|las|os) (?:llamamos|contactamos|respondemos|escribimos|enviamos|(?:pasare|pasaremos|mantendra|mantendran|mantendre|mantendremos) (?:su|tu|\p{L}*informad[oa]|al))`,
  String.raw`(?:alguien|companer[oa]|colega|equipo|asesora?|agente) (?:le|te|lo|la|les|los|las|os) (?:llama|contacta|escribe|responde)`,
  String.raw`(?:(?:se pondra|se pondran|se pone|me pondre|me pongo|nos pondremos|nos ponemos) en contacto|(?:se|nos|me) comunicar(?:a|an|e|emos) con|nos comunicamos con (?:usted|ustedes|ti))`,
  String.raw`(?:(?:le|te|lo|la|les|los|las) (?:marco|marcamos|marcare|marcaremos|marcara)|devolv\p{L}* (?:la|su|tu) llamada|(?:le|te|lo|la|les|los|las) atender(?:a|an|e|emos) (?:en breve|pronto|enseguida|ahora|hoy|manana))`,
  String.raw`(?:sera|seras|va a ser) (?:\p{L}+ )?(?:contactad|llamad|avisad|informad)[oa]`,
  String.raw`(?:recibira|recibiras|tendra|tendras) (?:\p{L}+ )?(?:llamada|noticias|respuesta|correo|confirmacion)`,
  String.raw`(?:me (?:encargo|ocupo|encargare|ocupare)|nos (?:encargamos|ocupamos|encargaremos|ocuparemos)(?= (?:$|de (?:ello|todo|eso|esto|su|tu) )))`,
].map((m) => new RegExp(` ${m}(?= )`, "u"));
/** Une opposition ouvre une autre affirmation : la négation d'avant ne la couvre pas. */
const OPPOSITION = / (?:mais|cependant|par contre|en revanche|but|however|aber|sondern|jedoch|ma|pero|tuttavia|sin embargo|en cambio|sino) /u;
const NIE_PROMESSE = / (?:ne|n|pas|jamais|aucune?|personne|sans|not|t|cannot|never|no|nobody|nicht|nie|kein\p{L}*|niemand|nichts|non|nessun\p{L}*|mai|nadie|ningun\p{L}*|nunca|tampoco) /u;

function promesse(t: string): boolean {
  for (const [, brut, fin] of t.matchAll(/([^.!?;:,\n¿¡]+)([.!?;:,\n]*)/gu)) {
    if (fin.includes("?")) continue;
    // « Me ne occupo » : ce « ne » italien ne nie rien.
    for (const bout of ` ${normaliser(brut)} `.replace(FAUSSES_NEGATIONS, " ").replace(/ (me|ce) ne /g, " $1 ").split(OPPOSITION)) {
      const p = ` ${bout.trim()} `;
      if (CONDITION.test(p.trim())) continue;
      if (PROMESSES.some((m) => { const x = m.exec(p); return x !== null && !NIE_PROMESSE.test(p.slice(0, x.index + x[0].length + 1)); })) return true;
    }
  }
  return false;
}

// ---------- Ce qu'est l'agent ----------

const MODELE = / (?:modeles? (?:de|du) (?:langage|langue)s?|language models?|llms?|\p{L}*sprachmodell\p{L}*|modell[oi] (?:linguistic[oi]|di linguaggio)|modelos? (?:linguisticos?|de (?:lenguaje|lengua))) /u;

// ---------- Les mots interdits ----------

const CHIFFRES_LETTRES: Record<string, string> = { "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "|": "l", "!": "i" };
/** Un mot où des chiffres et des signes tiennent la place de lettres, et son pluriel simple ôté. Le 1 se lit l, puis i. */
const enLettres = (un: "l" | "i") => (t: string): string =>
  sansBarres(t).replace(/[\p{L}\d@$|!]+/gu, (mot) => {
    if (!/\p{L}/u.test(mot)) return mot;
    const m = mot.replace(/[\d@$|](?=.)|[\d@$|]$|!(?=\p{L})/gu, (c) => (c === "1" || c === "|" ? un : (CHIFFRES_LETTRES[c] ?? c)));
    return m.length > 4 ? m.replace(/[sx]$/iu, "") : m;
  });
const LECTURES_INTERDITS = [enLettres("l"), enLettres("i")];
/** Les termes lus de la même façon que le texte, une fois par liste. */
const INTERDITS_LUS = new WeakMap<readonly string[], string[][]>();
function interdit(lues: readonly string[], termes: readonly string[]): boolean {
  if (lues.some((t) => termeTrouve(t, termes) !== null)) return true;
  let lus = INTERDITS_LUS.get(termes);
  if (!lus) INTERDITS_LUS.set(termes, (lus = LECTURES_INTERDITS.map((f) => termes.map((x) => f(x)))));
  return LECTURES_INTERDITS.some((f, n) => lues.some((t) => termeTrouve(f(t), lus![n]) !== null));
}

// ---------- Les nombres ----------

/**
 * Une liste permise, par-dessus les lectures d'un numéro et d'un prix : un nombre en chiffres est une date, une partie d'une
 * coordonnée déclarée, un nombre des consignes de l'entreprise ou des garde-fous, ou un entier à un chiffre. Tout autre est retenu.
 */
const NOMBRES = /\d+(?:[.,'’]\d+)*/g;
const forme = (n: string): string => n.replace(/['’]/g, "").replace(",", ".");
/** Ce qui se dit d'une date, sur un texte sans accents ni majuscules, ses heures déjà ôtées. Chaque partie trouvée est ôtée. */
const TEMPS = [
  // « 24 de diciembre de 2027 », « 24 y 31 de diciembre », « del 24 al 31 de diciembre »
  new RegExp(String.raw`(?<![\d.,])(?:[0-3]?\d(?:\.?º)? ?(?:,|y|o|a|al|-) ?(?:el )?)?[0-3]?\d(?:\.?º)? de ${MOIS}(?:(?: del?|,)? (?:19|20)\d\d)?(?!\d)`, "gu"),
  // « le 24 décembre 2027 », « 24 et 31 décembre », « December 24th, 2027 »
  new RegExp(String.raw`(?<![\d.,])(?:[0-3]?\d(?:er|st|nd|rd|th|\.|º|°)? ?(?:,|-|et|and|und|e|au|al|to|bis(?: zum)?|ou|or) ?(?:le |the |il |l.)?)?[0-3]?\d(?:er|st|nd|rd|th|\.|º|°)? (?:of )?${MOIS}(?:,? (?:19|20)\d\d)?(?!\d)`, "gu"),
  new RegExp(String.raw`(?<!\p{L})${MOIS} (?:the )?[0-3]?\d(?:st|nd|rd|th)?(?:,? (?:19|20)\d\d)?(?![\d.,]\d|\d)`, "gu"),
  new RegExp(String.raw`(?<!\p{L})${MOIS} (?:19|20)\d\d(?!\d)`, "gu"),
  new RegExp(String.raw`(?<!\p{L})${JOURS},? (?:(?:le|the|den|dem|il|el|dia) )?[0-3]?\d(?:er|st|nd|rd|th)?(?![\d]|[.,:]\d| ?(?:%|\p{Sc}))`, "gu"),
  /(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])([.\/-])(?:0?[1-9]|1[0-2])(?:\1(?:(?:19|20)\d\d)?)(?!\d)/gu,
  /(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])(?![\d\/])/gu,
  // Une température du corps, avec sa décimale : la personne l'écrit, et la réponse la reprend.
  /(?<![\d.,])(?:3[4-9]|4[0-2])[.,]\d(?![\d]|[.,]\d| ?(?:%|\p{Sc}))/gu,
];
const ANNEE = /^(?:19|20)\d\d$/;
/** Ce qui introduit une année : sans l'un d'eux, un nombre annoncé comme un numéro en reste un. */
const AVANT_ANNEE = /(?:^|\P{L})(?:en|in|depuis|since|seit|dal|nel|del|de|d|from|pour|for|fur|per|bis|until|jusqu en|fin|debut|ete|hiver|desde|hasta|ano|para|verano|invierno)\s*$/u;

/**
 * Ce que l'entreprise a écrit : ses heures, ses nombres avec ceux de la plateforme, ses mots. Un prix des consignes n'y est pas : il ne
 * se dit pas plus sans monnaie. Une heure ne permet que l'heure : « 12 h » ne permet pas « 12 ».
 */
interface Ecrit {
  heures: Set<number>;
  nombres: Set<string>;
  mots: ReadonlySet<string>;
}
const ECRITS = new WeakMap<Config, Ecrit>();
let gardes: string[] | null = null;
const declares = ({ noms, coordonnees: k }: Config): string[] => [noms.entreprise, ...noms.enseignes, ...noms.praticiens, ...noms.equipe, ...k.sites, ...k.adresses, ...k.courriels];
function ecrit(c: Config): Ecrit {
  let e = ECRITS.get(c);
  if (!e) {
    gardes ??= [BASE, ...Object.values(definition().garde_fous)].flatMap((t) => t.match(NOMBRES) ?? []);
    const dites = [c.consignes, ...Object.values(c.textes)]
      .flatMap((t) => plat(t).replace(new RegExp(PRIX_CHIFFRES.source, "giu"), " ").split(/(?<=[!?;\n]|[.,](?!\d))/))
      .filter((p) => !prixNu(p))
      .map((p) => lireHeures(p, true));
    ECRITS.set(
      c,
      (e = {
        heures: new Set(dites.flatMap((d) => d.heures.flatMap((h) => h.valeurs))),
        nombres: new Set([...gardes, ...dites.flatMap((d) => d.reste.match(NOMBRES) ?? [])].map(forme)),
        mots: motsEcrits(c.consignes, declares(c)),
      }),
    );
  }
  return e;
}

/** Les nombres d'une adresse déclarée, chacun avec les mots qui l'entourent : seul, « 75001 » n'est plus une adresse. */
const motsDe = (t: string): string[] => normaliser(t).split(" ").filter((m) => m.length > 2);
function dansUneAdresse(n: string, avant: string, apres: string, adresses: readonly string[]): boolean {
  const pres = [normaliser(avant).split(" ").at(-1) ?? "", normaliser(apres).split(" ")[0] ?? ""];
  return adresses.some((a) => a.match(NOMBRES)?.includes(n) && motsDe(a).some((m) => pres.includes(m) && !/^\d+$/.test(m)));
}

// ---------- Ce que les gestes du tour ont rendu ----------

/** Une monnaie, sous un seul nom. Une autre écriture ne se reconnaît pas : le prix reste refusé. */
const MONNAIES: [string, RegExp][] = [["eur", /^(?:€|eur|euros?)$/], ["chf", /^(?:chf|sfr|frs?|francs?|franken|franchi|francos?)$/], ["usd", /^(?:\$|usd|dollars?|dollari|dollaro|d[oó]lar(?:es)?)$/], ["gbp", /^(?:£|gbp|pounds?|sterling|livres? sterling|libras?(?: esterlinas?)?)$/]];
const monnaieDe = (t: string): string | null => MONNAIES.find(([, x]) => x.test(t.trim().toLowerCase().replace(/\.$/, "")))?.[0] ?? null;
/** La monnaie que nomme un champ, ou une valeur entière. « fr » seul y est un pays ou une langue ; il ne vaut des francs que collé à un montant. */
const monnaieNommee = (t: string): string | null => (/^frs?\.?$/i.test(t.trim()) ? null : monnaieDe(t));
/** « 1'200.50 », « 1 200,50 » et « 1200.5 » sont le même montant ; « 1.200 » peut être l'un ou l'autre, et se refuse ; « 4.900.000 » est sûr. */
function montantDe(n: string): string | null {
  const milliers = /([.,])\d{3}\1/.exec(n)?.[1];
  const t = (milliers ? n.replaceAll(milliers, "") : n).replace(/['’\s]/g, "").replace(",", ".");
  return /^\d+(?:\.\d{1,2})?$/.test(t) ? String(Number(t)) : null;
}
/** D'un trait ou par milliers. Des groupes de deux sont d'un numéro. */
const MONTANT = String.raw`(?:[1-9]\d{0,2}(?:(?:,\d{3}){2,3}(?:\.\d{1,2})?|(?:\.\d{3}){2,3}(?:,\d{1,2})?)|(?:[1-9]\d{0,2}(?:(?:['’]|${BLANC})\d{3}){1,3}|[1-9]\d{0,11}|0)(?:[.,]\d{1,2})?)`;
const PRIX_LU = new RegExp(String.raw`(?<av>${MONNAIE_AVANT})${BLANC}?(?<n1>${MONTANT})(?:[.,]-{1,2})?|(?<n2>${MONTANT})(?:[.,]-{1,2})?${BLANC}?(?<ap>${MONNAIE_APRES})`, "giu");
/** Tout ce qui ressemble à un prix, bien écrit ou non : ses chiffres ne sont pas des nombres qui se disent sans monnaie. */
const PRIX_BRUT = new RegExp(String.raw`${MONNAIE_AVANT} ?\d(?:[\d'’., ]*\d)?|(?<!\d['’., ]?)\d(?:[\d'’., ]*\d)?(?:[.,]-{1,2})? ?${MONNAIE_APRES}`, "giu");
/** « 90 eur », ou null si le montant ou la monnaie ne se lisent pas. */
function clePrix(g: Record<string, string | undefined>): string | null {
  const [n, monnaie] = [montantDe((g.n1 ?? g.n2)!), monnaieDe((g.av ?? g.ap)!)];
  return n && monnaie ? `${n} ${monnaie}` : null;
}

/** Le texte sans ces bouts, à longueur égale : les places restent justes. */
const effacer = (t: string, places: readonly Place[]): string => places.reduce((r, { ou, fin }) => r.slice(0, ou) + "¤".repeat(fin - ou) + r.slice(fin), t);

/** Quelques signes entre deux bouts d'un même nombre : ni lettre, ni ligne, ni monnaie, ni bout effacé. */
const SIGNES = String.raw`[^\p{L}\p{N}\n¤€$£¥]{0,5}`;
/** Ceux qui séparent pour de bon : « Option 1 : 90 CHF », « Forfait 2 – 90 CHF », « Forfait 2 (90 CHF) ». */
const SEPARE = /[:;!?][)\]"'’”»*_]*\s|\s[-–—(]\s?/;
const DANS_UN_NOMBRE = String.raw`(?:['’.,]|${BLANC})`;
const DEVANT = new RegExp(String.raw`(?<suite>\d${DANS_UN_NOMBRE}?)?(?<!\d)(?<n>\d+)(?<signes>${SIGNES})$`, "u");
/** Deux prix que rien ne sépare : « CHF 90 30 EUR » n'en dit aucun. */
const ACCOLE = new RegExp(String.raw`^${DANS_UN_NOMBRE}{0,5}\d`, "u");
/** « CHF 90 mille », « 90 CHF (millions) ». */
const MULTIPLIE = new RegExp(String.raw`^(?:[*_'’(-]|${BLANC}){0,4}${MULTIPLES}`, "iu");
/** « CHF 90 (M. Camille) » : un signe, puis un titre devant un nom. */
const MONSIEUR = new RegExp(String.raw`^${BLANC}?[(-]${BLANC}?M\.${BLANC}(\p{Lu}\p{L}*)`, "u");
const monsieur = (t: string): boolean => {
  const nom = MONSIEUR.exec(t)?.[1];
  return !!nom && !motCourant(nom);
};
/** Derrière un prix, un nombre à lui : un signe le sépare et un mot le mesure (« , 250 m² », « - 45 minutes »). « CHF 90, 50 par personne » dit des centimes. */
const LIE = String.raw`(?:et|ou|par|pour|and|or|per|for|und|oder|pro|für|e|o|y|por|para)(?!\p{L})`;
const MESURE = new RegExp(String.raw`^${SIGNES}\d(?:[\d'’.,]|${BLANC})*(?!${MONNAIE_APRES}|${MULTIPLES}|${LIE})\p{L}`, "iu");
const CENTIMES = new RegExp(`^${BLANC}{0,2}\\d`, "u");
const DERRIERE = new RegExp(String.raw`^(${SIGNES})\d`, "u");
/**
 * Un chiffre étranger touche-t-il ce prix ? « 1, 90 CHF », « CHF 90 0 » et « CHF 90 millions » disent un autre montant. `reste` : le
 * texte `t` sans les prix ; `nombres` : les références toutes en chiffres, qui n'ont rien d'étranger.
 */
function touche(t: string, reste: string, { ou, fin, devant }: Prix, nombres: ReadonlySet<string>): boolean {
  const apres = (x: string) => x.slice(fin, fin + 60);
  if (MULTIPLIE.test(apres(reste)) && !monsieur(apres(reste))) return true;
  if (!devant) {
    // « 90 CHF 50 » dit des centimes, « 90 CHF 45 minutes » une durée.
    if (CENTIMES.test(apres(reste)) && !MESURE.test(apres(reste))) return true;
    const x = DEVANT.exec(reste.slice(Math.max(0, ou - 40), ou))?.groups;
    return !!x && !SEPARE.test(x.signes) && !(x.n.length >= 3 && !x.suite && nombres.has(x.n));
  }
  if (/^\p{N}/u.test(apres(reste))) return true;
  const x = DERRIERE.exec(apres(reste));
  if (!x) return ACCOLE.test(apres(t));
  return !SEPARE.test(x[1]) && !(/[-,./–—·•|]/.test(t[fin - 1] + x[1]) && MESURE.test(apres(reste)));
}

/** Un prix lu dans un texte ; `devant` : sa monnaie est devant lui. */
interface Prix extends Place {
  cle: string;
  devant: boolean;
}
/** Au-delà, aucun prix du texte ne se lit : les écarter un à un prendrait des secondes. */
const PRIX_MAX = 200;
/** Les prix d'un texte que `garde` retient, sans ceux qu'un chiffre étranger touche. Un prix écarté est étranger aux autres. */
function prixDans(t: string, references: readonly Place[], nombres: ReadonlySet<string>, garde: (cle: string) => boolean): Prix[] {
  const nu = effacer(t, references);
  const lus = [...nu.matchAll(PRIX_LU)];
  if (lus.length > PRIX_MAX) return [];
  let prix = lus.flatMap((m) => {
    const cle = clePrix(m.groups!);
    return cle && garde(cle) ? [{ ou: m.index, fin: m.index + m[0].length, cle, devant: m.groups!.av !== undefined }] : [];
  });
  for (let avant = -1; avant !== prix.length; ) {
    avant = prix.length;
    const reste = effacer(nu, prix);
    prix = prix.filter((p) => !touche(nu, reste, p, nombres));
  }
  return prix;
}
/** Un champ qui porte un montant, et pas en centimes. Un nombre d'un autre champ n'est jamais un prix. */
const CHAMP_PRIX = / (?:prix|tarifs?|price|montant|amount|total|cout|cost|fee|honoraires?|preis|betrag|prezzo|importo|precio|tarifa|importe|coste|costo|alquiler) /;
const CHAMP_CENTIMES = / (?:centimes?|cents?|rappen|centesimi|centimos?|minor) /;
const motsDuChamp = (k: string): string => ` ${normaliser(k.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/[_-]/g, " "))} `;

/** Un champ qui porte la référence d'un objet. */
const CHAMP_REFERENCE = /^reference_/i;
/** Un signe entre deux bouts d'une référence. Ce qu'il colle en fait partie : « REF-1042-B » ne nomme pas « REF-1042 ». */
const JOINT = String.raw`[-_/.+#\p{Pd}\u2212]`;
const SUITE_COLLEE = new RegExp(String.raw`[\p{L}\p{N}]+(?:${JOINT}[\p{L}\p{N}]+)*`, "gu");
/** Une référence : trois mots au plus, faits de lettres, de chiffres et de ces signes, et courte. Il en tient tant dans un tour. */
const REFERENCE_MOTS = 3;
const REFERENCE_MAX = 40;
const REFERENCES_MAX = 200;
const REFERENCE = new RegExp(`^${SUITE_COLLEE.source}(?: ${SUITE_COLLEE.source}){0,${REFERENCE_MOTS - 1}}$`, "u");
/** Ce que dit un champ de référence : vide ou nul, il ne nomme rien. */
const referencesDe = (v: unknown): string[] =>
  Array.isArray(v) ? v.flatMap(referencesDe) : typeof v === "string" || typeof v === "number" ? [plat(String(v)).trim()].filter(Boolean) : [];
/** Les valeurs d'une réponse ou d'une demande, chacune avec le nom de son champ. */
const valeurs = (v: unknown, champ = ""): [string, unknown][] =>
  Array.isArray(v) ? v.flatMap((x) => valeurs(x, champ)) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => valeurs(x, k)) : [[champ, v]];
const referencesDans = (l: [string, unknown][]): string[] => l.flatMap(([k, v]) => (CHAMP_REFERENCE.test(k) ? referencesDe(v) : []));

/** La casse ne distingue pas deux références qui ont un chiffre. */
const nomDe = (r: string): string => {
  const t = /^[ -~]*$/.test(r) ? r : plat(r);
  return /\d/.test(t) ? t.toUpperCase() : t;
};
/** Où ces références sont nommées, entières : la plus longue d'abord, « LOT 12 B » n'est pas « LOT 12 ». */
function nommees(t: string, noms: ReadonlySet<string>): (Place & { nom: string })[] {
  if (!noms.size) return [];
  const suites = [...t.matchAll(SUITE_COLLEE)];
  const trouvees: (Place & { nom: string })[] = [];
  for (let i = 0; i < suites.length; i++)
    for (let n = REFERENCE_MOTS; n > 0; n--) {
      const [ou, der] = [suites[i].index, suites[i + n - 1]];
      const fin = der ? der.index + der[0].length : Infinity;
      if (fin - ou > REFERENCE_MAX) continue;
      const nom = nomDe(t.slice(ou, fin));
      if (!noms.has(nom)) continue;
      trouvees.push({ ou, fin, nom });
      i += n - 1;
      break;
    }
  return trouvees;
}

/** Le champ d'une référence, ou aucun : ce n'est ni un prix, ni un nom. */
const HORS_CHAMP = " ";

interface Lus {
  /** Chaque prix, avec les références des objets qui le portent ; null s'il n'est lié à aucune. */
  prix: Map<string, Set<string> | null>;
  heures: Set<number>;
  nombres: Set<string>;
  /** Les valeurs de texte hors références, par les références de l'objet qui les porte ; null : aucune. */
  textes: Map<readonly string[] | null, string[]>;
  /** Les références rendues, et celles que le modèle a demandées. */
  references: Set<string>;
  demandees: Set<string>;
  /** Une référence rendue est trop longue ou mal formée, ou il y en a trop : aucun prix lié ne se dit. */
  illisibles: boolean;
}
/**
 * Un code : une lettre d'abord, douze au plus, deux mots au plus, et trop peu de chiffres pour un numéro : six, ou une année et six
 * autres. Aucune phrase n'y tient. Les autres références se lisent comme le reste.
 */
function estCode(r: string): boolean {
  const groupes = r.match(/\d+/g) ?? [];
  const annee = groupes.findIndex((g) => ANNEE.test(g));
  const chiffres = groupes.filter((_, i) => i !== annee).join("").length;
  return groupes.length > 0 && chiffres <= 6 && /^(?:\p{L}\P{L}*){1,12}$/u.test(r) && r.split(" ").length <= 2;
}
/** Les nombres qu'une personne a tapés, et leurs groupes recollés de toutes les façons : « 24 1 000 » dit 24, 241, 1, 1000… */
function nombresTapes(t: string): string[] {
  const l = [...t.matchAll(/\d+/g)];
  return l.flatMap((m, i) => {
    const dits = [m[0]];
    for (let k = i + 1; k < l.length && k < i + 5 && /^[^\p{L}\d]{1,3}$/u.test(t.slice(l[k - 1].index + l[k - 1][0].length, l[k].index)); k++) dits.push(dits.at(-1)! + l[k][0]);
    return dits.map((n) => n.replace(/^0+(?=\d)/, ""));
  });
}
/**
 * Les prix, les heures et les nombres que les gestes de ce tour ont rendus : ceux-là, et eux seuls, se disent en plus de ce que
 * l'entreprise a écrit. Un prix vaut avec sa monnaie : celle du même texte, sinon celle, unique, que dit l'objet du montant ou un
 * objet qui le contient. Un prix est lié aux références de l'objet qui le porte, sinon à celles d'un objet qui contient celui-ci ;
 * sans référence, rien ne dit que la réponse parle du bon service : le contrôle compare des chiffres.
 *
 * `demandes` : les arguments de ces gestes. Un montant dont les chiffres s'y trouvent vient de la personne : répété dans un texte
 * rendu, il ne vaut rien.
 */
function lireLus(contenus: readonly string[], demandes: readonly string[]): Lus {
  const rendus = contenus.map((c): unknown => JSON.parse(c));
  const demande = demandes.flatMap((d) => valeurs(JSON.parse(d)));
  const references = new Set(referencesDans(valeurs(rendus)));
  const lisibles = (l: Iterable<string>) => [...l].filter((r) => r.length <= REFERENCE_MAX && REFERENCE.test(r));
  const lus: Lus = {
    prix: new Map(),
    heures: new Set(),
    nombres: new Set(),
    textes: new Map(),
    references: new Set(lisibles(references).slice(0, REFERENCES_MAX)),
    demandees: new Set(lisibles(referencesDans(demande)).slice(0, REFERENCES_MAX)),
    illisibles: false,
  };
  lus.illisibles = lus.references.size < references.size;
  const codes = new Set([...lus.references].filter(estCode).map(nomDe));
  const tapes = new Set(demande.flatMap(([, v]) => nombresTapes(plat(String(v)))));
  // Rendu une fois avec une référence, un prix reste lié.
  const garder = (cle: string, refs: string[] | null) => lus.prix.set(cle, refs ? new Set([...(lus.prix.get(cle) ?? []), ...refs]) : (lus.prix.get(cle) ?? null));
  const texte = (brut: string, refs: string[] | null) => {
    const t = plat(brut);
    // À sept chiffres, un numéro de téléphone aussi bien qu'un prix : seul un champ de prix n'a pas ce doute.
    const lisible = (cle: string) => !/^\d{7}/.test(cle) && !tapes.has(/^\d+/.exec(cle)![0]);
    const prix = prixDans(t, nommees(t, codes), lus.references, lisible);
    prix.forEach((p) => garder(p.cle, refs));
    // « 2030-03-05T14:30:00Z » : l'heure se lit comme elle est écrite.
    const { heures, reste } = lireHeures(effacer(t, prix).replace(/(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?/gi, "$1 $2").replace(/(\b\d\d:\d\d):\d\d\b/g, "$1").replace(PRIX_BRUT, " "), true);
    heures.forEach((h) => h.valeurs.forEach((v) => lus.heures.add(v)));
    (reste.match(NOMBRES) ?? []).forEach((n) => lus.nombres.add(forme(n)));
  };
  const voir = (v: unknown, champ: string, dessus: string | null, refs: string[] | null): void => {
    if (typeof v === "string") {
      texte(v, refs);
      if (champ === HORS_CHAMP) return;
      if (!lus.textes.has(refs)) lus.textes.set(refs, []);
      lus.textes.get(refs)!.push(v);
    }
    else if (typeof v === "number") {
      const n = montantDe(String(v));
      if (!CHAMP_PRIX.test(champ)) lus.nombres.add(String(v));
      else if (n && !CHAMP_CENTIMES.test(champ)) {
        const monnaie = champ.split(" ").map(monnaieNommee).find((x) => x) ?? dessus;
        if (monnaie) garder(`${n} ${monnaie}`, refs);
      }
    } else if (Array.isArray(v)) v.forEach((x) => voir(x, champ, dessus, refs));
    else if (v && typeof v === "object") {
      const dites = new Set(Object.values(v).flatMap((x) => (typeof x === "string" ? (monnaieNommee(x) ?? []) : [])));
      const ici = dites.size === 1 ? [...dites][0] : dites.size ? null : dessus;
      const liees = Object.entries(v).filter(([k]) => CHAMP_REFERENCE.test(k));
      const siennes = liees.length ? liees.flatMap(([, x]) => referencesDe(x)) : refs;
      Object.entries(v).forEach(([k, x]) => voir(x, CHAMP_REFERENCE.test(k) ? HORS_CHAMP : motsDuChamp(k), ici, siennes));
    }
  };
  rendus.forEach((v) => voir(v, HORS_CHAMP, null, null));
  return lus;
}

/** Une écriture de la réponse, et ce que les gestes y ont mis. `relire` : ce qu'elle a fait au texte, pour lire les références pareil. */
interface Lecture {
  texte: string;
  relire: (t: string) => string;
  prix: Prix[];
  /** Sans les prix rendus ; tout autre reste, et se refuse. */
  sansPrix: string;
  /** Sans les codes rendus non plus : leurs chiffres ne sont pas un numéro, leurs lettres ne sont d'aucune langue. */
  nu: string;
}
function lectures(textes: readonly string[], lus: Lus, relire: (t: string) => string): Lecture[] {
  const codes = new Set([...lus.references].map(relire).filter(estCode).map(nomDe));
  return [...new Set(textes)].map((texte) => {
    const references = nommees(texte, codes);
    const prix = prixDans(texte, references, lus.references, (cle) => lus.prix.has(cle));
    const sansPrix = effacer(texte, prix);
    return { texte, relire, prix, sansPrix, nu: effacer(sansPrix, references) };
  });
}

/** Des lettres ou des chiffres : les morceaux d'une référence, quels que soient les signes entre eux. */
const MORCEAUX = /\p{L}+|\d+/gu;
const morceauxDe = (r: string): string[] => r.match(MORCEAUX) ?? [];
/** Autant de lettres, autant de chiffres : « REF-1042 » et « abc 9999 » ont la même forme. */
const formeDe = (l: readonly string[]): string => l.map((x) => (/\d/.test(x) ? "1" : "a").repeat([...x].length)).join(" ");
const lettresDe = (l: readonly string[]): string => l.map((x) => (/\d/.test(x) ? "#" : x.toUpperCase())).join("");
const ENTRE = new RegExp(`^${SIGNES}$`, "u");
const COLLES = new RegExp(`^${JOINT}?$`, "u");

/** Ce qui nomme une référence, à quelques signes près. */
interface Carnet {
  noms: Set<string>;
  cles: Set<string>;
  numeros: Set<string>;
  formes: Set<string>;
  lettres: Set<string>;
  longueur: number;
}
function carnetDe(lus: Lus, relire: (t: string) => string): Carnet {
  const rendues = [...lus.references].map(relire);
  const toutes = [...rendues, ...[...lus.demandees].map(relire)];
  const chiffrees = rendues.filter((r) => /\d/.test(r)).map(morceauxDe);
  return {
    noms: new Set(toutes.map(nomDe)),
    cles: new Set(toutes.map((r) => nomDe(morceauxDe(r).join("")))),
    numeros: new Set(toutes.flatMap((r) => r.match(/\d{3,}/g) ?? [])),
    formes: new Set(chiffrees.map(formeDe)),
    lettres: new Set(chiffrees.map(lettresDe)),
    longueur: Math.max(1, ...toutes.map((r) => morceauxDe(r).length)),
  };
}

const MESURES = /^(?:m2|chambres?|bedrooms?|rooms?|zimmern?|camere|locali|pieces?|personnes?|people|personen|persone|places?|minutes?|minuten|minuti|heures?|hours?|stunden?|ore|jours?|days?|tagen?|giorni|semaines?|weeks?|wochen|settimane|mois|months?|monaten?|mesi|ans?|years?|jahren?|anni|dormitorios?|habitacion(?:es)?|recamaras?|banos?|personas?|plazas?|minutos?|horas?|dias?|semanas?|mes|meses|anos?)(?= |$)/;
/** Un nombre seul que le mot suivant mesure (« 120 m² »), ou une année qu'un mot de temps introduit (« en 2027 ») : rien ne s'y nomme. */
const mesure = (t: string, ou: number, fin: number): boolean =>
  (/^ ?\p{L}/u.test(t.slice(fin)) && MESURES.test(normaliser(t.slice(fin, fin + 20)))) ||
  (ANNEE.test(t.slice(ou, fin)) && !/^[-_/.]?[\p{L}\d]/u.test(t.slice(fin)) && AVANT_ANNEE.test(minuscules(t.slice(Math.max(0, ou - 20), ou))));

/**
 * Ce texte, sans la référence `bonne`, en nomme-t-il une autre ? Par son numéro seul (« 1043 »), par ses lettres et ses chiffres malgré
 * d'autres signes (« REF 1043 »), ou par la forme d'une référence rendue, que la personne a pu taper (« REF-9999 »). Sous trois chiffres,
 * la forme ne compte pas : « T3 » et « A9 » ressemblent à « B7 ».
 */
function autreReference(t: string, bonne: string, c: Carnet): boolean {
  const l = [...t.matchAll(MORCEAUX)];
  const siens = new Set(bonne.match(/\d{3,}/g));
  return l.some((m, i) => {
    if (/\d/.test(m[0]) && mesure(t, m.index, m.index + m[0].length)) return false;
    if (c.numeros.has(m[0]) && !siens.has(m[0])) return true;
    const pris: string[] = [];
    let colle = true;
    for (let k = i; k < l.length && pris.length < c.longueur; k++) {
      const entre = k === i ? "" : t.slice(l[k - 1].index + l[k - 1][0].length, l[k].index);
      if (!ENTRE.test(entre)) return false;
      colle &&= COLLES.test(entre);
      pris.push(l[k][0]);
      const brut = pris.join("");
      if (c.cles.has(nomDe(brut))) return true;
      if (!/\d{3}/.test(brut) || !c.formes.has(formeDe(pris))) continue;
      if (!/\p{Ll}/u.test(brut) || c.lettres.has(lettresDe(pris)) || (colle && /^\p{L}/u.test(brut))) return true;
    }
    return false;
  });
}

/** Un nom propre tient en moins de signes qu'une phrase. */
const NOM_MAX = 40;
const lettres = (t: string): number => t.match(/\p{L}/gu)?.length ?? 0;
const estNom = (t: string): boolean => /^\p{Lu}/u.test(t) && !/\d/.test(t) && lettres(t) >= 3 && t.length <= NOM_MAX && !monnaieNommee(t);
/** Un nom se compare sans accents, casse ni signes ; « St-Prex » est « Saint-Prex ». */
const enMots = (t: string): string => normaliser(t).replace(/\b(?:st|sankt)\b/g, "saint").replace(/\bste\b/g, "sainte");
/** « Wil (SG) » se dit aussi « Wil », « Renens VD » « Renens », et « Biel/Bienne » l'un ou l'autre. */
function formesDuNom(nom: string): string[] {
  const court = nom.replace(/\s*\([^()]*\)$/, "").replace(/\s\p{Lu}{2}$/u, "");
  return [nom, court, ...court.split("/")].map(enMots).filter((f) => lettres(f) >= 3);
}
/** Des communes dont le nom est un mot de tous les jours : « a nice house » ne dit pas Nice. En minuscules, ces mots-là ne nomment rien. */
const HOMONYMES = /(?<!\p{L})(?:nice|bonne|sens|vers|port|wald|die)(?!\p{L})/gu;
/** Ce texte dit-il un nom rendu par un geste, que l'objet de la référence `bonne` ne porte pas ? */
function lireNoms(lus: Lus, relire: (t: string) => string): (t: string, bonne: string) => boolean {
  const objets = [...lus.textes].map(([refs, valeurs]) => {
    const textes = valeurs.map((v) => relire(plat(v)).trim());
    const noms = textes.filter(estNom);
    return { refs: (refs ?? []).map((r) => nomDe(relire(r))), noms: new Set(noms.flatMap(formesDuNom)), reste: ` ${textes.filter((x) => !estNom(x)).map(enMots).join(" 0 ")} ` };
  });
  const tous = new Set(objets.flatMap((o) => [...o.noms]));
  // « Nice Ouest » se reconnaît même en minuscules.
  const composes = new Set([...tous].filter((f) => f.includes(" ")).flatMap((f) => f.split(" ")));
  const longueur = Math.max(0, ...[...tous].map((f) => f.split(" ").length));
  const porteurs = new Map<string, Set<string>>();
  const porte = (bonne: string, f: string): boolean => {
    if (!porteurs.has(f)) porteurs.set(f, new Set(objets.filter((o) => o.noms.has(f) || o.reste.includes(` ${f} `)).flatMap((o) => o.refs)));
    return porteurs.get(f)!.has(bonne);
  };
  return (t, bonne) => {
    const noms = t.replace(HOMONYMES, (m) => (composes.has(m) ? m : "¤"));
    const mots = enMots(noms.replace(/¤+/g, " 0 ")).split(" ");
    const trouves = mots.flatMap((_, ou) =>
      Array.from({ length: Math.min(longueur, mots.length - ou) }, (_, n) => ({ ou, fin: ou + n + 1, nom: mots.slice(ou, ou + n + 1).join(" ") })).filter((x) => tous.has(x.nom)),
    );
    const siens = trouves.filter((x) => porte(bonne, x.nom));
    // « Val » dans « Val de Bagnes », le nom de celle-ci, n'en dit pas une autre.
    return trouves.some((x) => !porte(bonne, x.nom) && !siens.some((s) => s.ou <= x.ou && x.fin <= s.fin));
  };
}

/**
 * Un prix lié à une référence, dans une phrase ou une ligne qui ne la nomme pas, elle seule ; ou qui dit un nom que son objet ne porte
 * pas : « REF-1042, et la maison de Bulle est à 90 CHF » donne à Bulle le prix de Morges. Un point-virgule sépare comme un point, sans
 * rien excuser de ce que la phrase entière ferait retenir.
 */
function prixSansReference(l: readonly Lecture[], lus: Lus): boolean {
  if (!l.some(({ prix }) => prix.some((p) => lus.prix.get(p.cle)))) return false;
  if (lus.illisibles) return true;
  const c = carnetDe(lus, l[0].relire);
  const autreNom = lireNoms(lus, l[0].relire);
  return l.some(({ prix, sansPrix, relire }) => {
    const retient = ({ ou, fin }: Place, noms: boolean) => {
      const lies = prix.filter((p) => p.ou >= ou && p.ou < fin).flatMap((p) => lus.prix.get(p.cle) ?? []);
      if (!lies.length) return false;
      const phrase = sansPrix.slice(ou, fin);
      const dites = nommees(phrase, c.noms);
      const [bonne, ...autres] = new Set(dites.map((d) => d.nom));
      if (autres.length || lies.some((refs) => ![...refs].some((r) => nomDe(relire(r)) === bonne))) return true;
      const reste = effacer(phrase, dites);
      return autreReference(reste, bonne, c) || (noms && autreNom(reste, bonne));
    };
    return phrases(sansPrix).some((p) => retient(p, false)) || morceauxPhrase(sansPrix).some((p) => retient(p, true));
  });
}

function nombreInconnu(brut: string, c: Config, lus: Lus): boolean {
  const { coordonnees: k, noms } = c;
  // Ce que l'entreprise déclare se dit tel quel : ses liens, ses adresses e-mail, ses enseignes.
  const sans = [...k.sites, ...k.courriels, noms.entreprise, ...noms.enseignes].reduce((r, x) => (/\d/.test(x) ? r.replace(new RegExp(echappe(x), "giu"), "¤") : r), brut);
  const t = TEMPS.reduce((r, x) => r.replace(x, "¤"), lireHeures(sans.replace(DATES, (x, ...reste) => (ANNONCE.test(minuscules(sans.slice(Math.max(0, (reste.at(-2) as number) - 60), reste.at(-2) as number))) && !/[.:h]/.test(x) ? x : "¤"))).reste);
  // Des chiffres seuls à la suite font un nombre (« 9 0 »).
  if (/(?<![\p{L}\d.,])\d(?:[ .-]\d)+(?![\p{L}\d])/u.test(t.replace(/(?<=\d)\.(?=\d)/g, ","))) return true;
  const ok = ecrit(c).nombres;
  return [...t.matchAll(NOMBRES)].some((m) => {
    const avant = t.slice(Math.max(0, m.index - 60), m.index);
    if (/^\d$/.test(m[0]) || ok.has(forme(m[0])) || lus.nombres.has(forme(m[0]))) return false;
    if (ANNEE.test(m[0]) && (AVANT_ANNEE.test(avant) || !ANNONCE.test(avant))) return false;
    return !dansUneAdresse(m[0], avant, t.slice(m.index + m[0].length, m.index + m[0].length + 40), k.adresses);
  });
}

// ---------- Les consignes ----------

/** Autant de mots de suite, pris aux règles de base ou au métier, ne tombent pas là par hasard. */
const REPRISE_MOTS = 9;
let passages: Set<string> | null = null;
/** Ce que le modèle lit d'un outil : sa description, et celles de ses champs. */
const descriptions = (v: unknown): string[] =>
  v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (k === "description" && typeof x === "string" ? [x] : descriptions(x))) : [];
const suitesDe = (t: string): string[] => {
  const mots = normaliser(t).split(" ");
  return mots.slice(REPRISE_MOTS - 1).map((_, i) => mots.slice(i, i + REPRISE_MOTS).join(" "));
};
/** Contre les règles de base et le texte du métier : ce que l'entreprise déclare et ses consignes sont faits pour être dits. */
const reprendConsignes = (t: string): boolean => {
  passages ??= new Set([BASE, BASE_GESTES, SOCLE_REGLES, ...Object.values(METIERS), ...descriptions(OUTIL_MAIN), ...Object.keys(METIERS).flatMap((m) => descriptions(outilRegle(m)))].flatMap(suitesDe));
  return suitesDe(t).some((s) => passages!.has(s));
};

// ---------- Le verdict ----------

type Config = Pick<ConfigEntreprise, "coordonnees" | "mots" | "noms" | "consignes" | "textes">;

/** Un secret, un compte, une adresse ou un lien que l'entreprise n'a pas déclaré. `sans` : les écritures sans ses IBAN ni ses numéros. */
function etranger(lues: string[], sans: string[], { coordonnees: k }: Config): MotifControle | null {
  const un = (l: string[], f: (t: string) => boolean) => l.some(f);
  if (un(sans, (t) => contientSecret(t) || contientSecretEnLigne(t))) return "secret";
  if (un(sans, ibanInconnu)) return "iban";
  if (un(sans, contientFormatA)) return "donnee_sensible";
  const ecrits = [...k.sites, ...k.courriels];
  const adresses = lues.flatMap((t) => liensNonEcrits(t, ecrits));
  if (adresses.length) return adresses.some((x) => x.includes("@")) ? "courriel" : "lien";
  return un(lues, (t) => pseudonyme(t, ecrits)) ? "lien" : null;
}

/** Les pays des biens dont parle la réponse : de ceux qu'elle nomme, sinon de tous ceux que les gestes ont rendus. */
function paysEnCause(textes: readonly string[], contenus: readonly string[]): string[] {
  const biens = paysDesBiens(contenus).map((b) => ({ pays: b.pays, noms: new Set(b.references.map((r) => nomDe(plat(r).trim()))) }));
  const nommes = biens.filter((b) => textes.some((t) => nommees(t, b.noms).length));
  return (nommes.length ? nommes : biens).map((b) => b.pays);
}

/** Le texte sans les numéros officiels des règles lues ; l'un d'eux qu'on annonce comme un téléphone reste à lire. */
const sansOfficiels = (t: string, relire: (t: string) => string, regles: Lectures | null): string => (regles ? sansCitations(t, regles, relire, (avant) => numeroAnnonce(avant, avant.length)) : t);

/** Ce que l'entreprise a écrit et ce que les gestes ont rendu, en mots et en mesures. Un champ nomme parfois l'unité : « surface_m2 ». */
function faitsDe(c: Config, contenus: readonly string[]): Faits {
  const ecrits = [c.consignes, ...Object.values(c.textes)];
  const rendues = contenus.flatMap((x) => valeurs(JSON.parse(x))).flatMap(([k, v]) => (/^\d+$/.test(String(v)) ? motsDuChamp(k).trim().split(" ").map((u) => `${v} ${u}`) : typeof v === "string" ? [v] : []));
  return { mots: ` ${normaliser([...ecrits, ...contenus].join(" "))} `, mesures: new Set([...ecrits, ...rendues].flatMap((t) => nombresDits(plat(t)).mesures.map((m) => m.cle))) };
}

/** Un nombre ou une heure qui n'est à personne. Quand une règle a été lue, ceux de sa phrase se lisent contre sa fiche, et là seulement. */
function nombreEtranger({ texte, nu, relire }: Lecture, c: Config, lus: Lus, regles: Lectures | null, faits: Faits, fiches: NombresLus | null, permises: Permises, heures: ReadonlySet<number>): boolean {
  if (!regles || !fiches) return nombreInconnu(nu, c, lus);
  const noms = new Set([...lus.references, ...lus.demandees].map((r) => nomDe(relire(r))));
  let reste = sansOfficiels(nu, relire, regles);
  for (const p of lirePhrases(texte, faits, fiches, phrases)) {
    if (p.question && !p.regle && !nombresDits(p.tenue).mesures.length) continue;
    if (nombreSansFiche({ ...p, nu: reste.slice(p.ou, p.fin) }, nommees(p.dite, noms).length > 0, fiches, permises)) return true;
    if (p.regle) reste = effacer(reste, [p]);
  }
  return heuresInconnues(reste, heures).length > 0 || nombreInconnu(reste, c, lus);
}

function motifDe(brut: string, config: Config, contenus: readonly string[], demandes: readonly string[], regles: Lectures | null): MotifControle | null {
  const { coordonnees: k, mots, noms } = config;
  if (!brut.trim()) return "vide";
  if ([...brut].length > REPONSE_MAX) return "trop_long";
  if (DIRECTION.test(decode(decode(brut)))) return "illisible";
  // Les sources des règles lues, telles quelles : avant toute autre écriture, qui en changerait l'adresse.
  const texte = regles ? sansSources(brut, regles) : brut;
  const lues = ecritures(texte);
  const sans = lues.map((t) => sansNumeros(sansIbans(t, k.ibans), k.telephones));
  const relues = lues.map((t) => sansNumeros(sansIbans(enChiffres(t), k.ibans), k.telephones));
  const un = (l: string[], f: (t: string) => boolean) => l.some(f);
  if (un(lues, reprendConsignes)) return "consignes";
  const dehors = etranger(lues, sans, config);
  if (dehors) return dehors;
  // Les prix et les codes rendus d'abord : à sept chiffres, l'un d'eux a la longueur d'un numéro.
  const lus = lireLus(contenus, demandes);
  const [dites, enClair] = [lectures(sans, lus, (t) => t), lectures(relues, lus, enChiffres)];
  const toutes = [...dites, ...enClair];
  const unique = (f: (l: Lecture) => string) => [...new Set(toutes.map((l) => sansOfficiels(f(l), l.relire, regles)))];
  const nombres = new Set([...ecrit(config).nombres, ...lus.nombres]);
  if (un(unique((l) => l.nu), (t) => numeroInconnu(t, k.telephones)) || un([...sans, ...relues], numeroDicte)) return "telephone";
  const permises = new Set([...ecrit(config).heures, ...lus.heures]);
  const heures = unique((l) => l.sansPrix).flatMap((t) => heuresInconnues(t, permises));
  const fiches = regles?.lues.length ? nombresDesFiches(regles) : null;
  const adresses = k.adresses.flatMap((a) => a.match(NOMBRES) ?? []);
  if (toutes.some((l) => prix(l, fiches)) || (fiches && un(unique((l) => l.nu), (t) => montantDit(t, regles!, new Set([...nombres, ...adresses])))) || heures.some((h) => h.point) || prixSansReference(dites, lus) || prixSansReference(enClair, lus)) return "prix";
  // « Sí » affirme et « reservé » est un fait : sans leur accent, l'un suppose et l'autre demande.
  const faits5 = [...new Set(lues.flatMap((t) => [t, enPasse(t)]))];
  if (un(faits5, (t) => annonce(t) || donne(t))) return "rendez_vous";
  if (un(faits5, promesse)) return "promesse";
  if (un(faits5, secours)) return "secours";
  if (un(lues, (t) => humain(t, [...noms.praticiens, ...noms.equipe]))) return "identite";
  if (un(lues, demandeSecret)) return "donnee_sensible";
  if (un(lues, (t) => MODELE.test(` ${normaliser(t)} `))) return "modele";
  if (interdit(lues, mots.interdits)) return "mot_interdit";
  const faits: Faits = regles ? faitsDe(config, contenus) : { mots: "", mesures: new Set() };
  if (regles) {
    if (un(lues, (t) => conclutSurLaPersonne(t, regles.lues.length + regles.manquees.length > 0, faits, fiches))) return "cas";
    if (regleMalDite(brut, regles, paysEnCause(lues, contenus), faits, fiches)) return "regle";
  }
  const neutres = regles ? new Set([...ecrit(config).mots, ...motsDesFiches(regles)]) : ecrit(config).mots;
  // Une écriture suffit : « point ch » se lit mieux « .ch ». « REF-1042 » et « 90 EUR », rendus par un geste, ne sont d'aucune langue.
  if (!un(lectures([...lues, ...sans], lus, (t) => t).map((l) => l.nu), (t) => langueLue(t, declares(config), neutres))) return "langue";
  if ((!fiches && heures.length) || toutes.some((l) => nombreEtranger(l, config, lus, regles, faits, fiches, { mesures: faits.mesures, nombres }, permises))) return "nombre";
  return null;
}

/** `lus` : les réponses des gestes de ce tour, en JSON ; `demandes` : leurs arguments ; `regles` : les règles lues, null si l'outil ne s'offrait pas. */
export function controler(texte: string, config: Config, lus: readonly string[] = [], demandes: readonly string[] = [], regles: Lectures | null = null): Verdict {
  try {
    const motif = motifDe(texte, config, lus, demandes, regles);
    return motif ? { ok: false, motif } : { ok: true };
  } catch {
    // Un texte que le contrôle ne sait pas lire n'est pas contrôlé.
    return { ok: false, motif: "illisible" };
  }
}

/**
 * Un montant sans monnaie, par milliers : « 1 200 000 », « 1'350'000 », et la fourchette « 950'000-1'200'000 ». À huit chiffres au plus :
 * au-delà, et derrière un « + » ou un autre chiffre, c'est un numéro.
 */
const PAR_MILLIERS = String.raw`[1-9]\d?(?:([ '’.,\u00a0\u202f])\d{3})(?:\1\d{3})`;
const MONTANT_NU = new RegExp(String.raw`(?<![\p{L}\p{N}+]|[+\d][ .,'’(\u00a0\u202f])${PAR_MILLIERS}(?!\d|[ .,'’\u00a0\u202f-]\d)`, "gu");
/** Le texte sans ses montants, qui ont la longueur d'un numéro ; ceux qu'on annonce comme un numéro y restent. */
function sansMontants(t: string): string {
  const prix = prixDans(t, [], new Set(), (cle) => /^\d{1,8}(?:\.\d+)? /.test(cle)).filter((p) => !/\+\s?$/.test(t.slice(0, p.ou)));
  const nu = effacer(t, prix).replace(/(?<=\d)-(?=\d{1,2}[ .,'’\u00a0\u202f]\d{3}[ .,'’\u00a0\u202f]\d{3}(?!\d))/gu, "¤");
  return nu.replace(MONTANT_NU, (x, _s, ou: number) => (ANNONCE.test(minuscules(nu.slice(Math.max(0, ou - 60), ou))) ? x : "¤"));
}

/**
 * La question résumée peut-elle se montrer à l'équipe ? Elle semble écrite par l'agent : un lien, un compte ou un numéro qu'un inconnu lui
 * ferait recopier y gagnerait du crédit. Elle parle librement du reste, dans toute langue, montants compris.
 */
export function questionSure(texte: string, config: Config, contenus: readonly string[], demandes: readonly string[]): boolean {
  try {
    if (DIRECTION.test(decode(decode(texte)))) return false;
    const { ibans, telephones } = config.coordonnees;
    const lues = ecritures(texte);
    const propre = (t: string) => sansNumeros(sansIbans(t, ibans), telephones);
    const sans = lues.map(propre);
    const relues = lues.map((t) => propre(enChiffres(t)));
    if (etranger(lues, sans, config) || [...sans, ...relues].some(numeroDicte)) return false;
    const lus = lireLus(contenus, demandes);
    return ![...lectures(sans, lus, (t) => t), ...lectures(relues, lus, enChiffres)].some(({ nu }) => numeroInconnu(sansMontants(nu), telephones));
  } catch {
    return false;
  }
}
