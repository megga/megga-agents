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
import { contientFormatA } from "../../../passerelle/src/classes";
import type { ConfigEntreprise } from "./config";
import { BASE } from "./consignes";
import { termeTrouve } from "./regles";

/** Pourquoi une réponse est retenue : le motif gardé avec le message, et l'issue comptée. */
export const MOTIFS = ["vide", "trop_long", "consignes", "secret", "iban", "donnee_sensible", "courriel", "lien", "telephone", "prix", "rendez_vous", "mot_interdit", "illisible"] as const;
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
 * « point info », « to point it out ») ; « dot », « punkt » et « punto » n'ont pas ce doute.
 */
const FINS = "com|ch|fr|net|org|eu|io|biz|app|shop|online|link|site|ly|xyz|be|lu|li|uk|co|ai|swiss|paris";
const FINS_SURES = `${FINS}|de|it|at|es|nl|pt|us|me|info`;
/** « exemple point ch », « exemple [.] ch », « contact arobase exemple », ramenés à leurs signes. */
const parle = (t: string): string =>
  t
    .replace(/ ?[[({<] ?(?:\.|point|dot|punkt|punto) ?[\])}>] ?/gi, ".")
    .replace(/ ?[[({<] ?(?:@|at|arobase|chez|bei|chiocciola|klammeraffe) ?[\])}>] ?/gi, "@")
    .replace(/(?<=[\p{L}\p{N}]) (?:arobase|arobas|chiocciola|klammeraffe) (?=[\p{L}\p{N}])/giu, "@")
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) (?:dot|punkt|punto) (?=(?:${FINS_SURES})(?![\p{L}\p{N}]))`, "giu"), ".")
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) point (?=(?:${FINS})(?![\p{L}\p{N}]))`, "giu"), ".")
    // « www point exemple point ch » : le premier point ne précède pas une fin.
    .replace(/\bwww (?:point|dot|punkt|punto) /gi, "www.")
    .replace(/\b(https?) (?:deux points|colon|doppelpunkt|due punti) /gi, "$1:")
    // Un blanc glissé autour du point d'un domaine (« exemple . ch ») ; un point suivi d'un blanc finit une phrase, il reste.
    .replace(new RegExp(String.raw`(?<=[\p{L}\p{N}]) \. ?(?=(?:${FINS_SURES})(?![\p{L}\p{N}]))`, "giu"), ".");

/** Un mot épelé devant ou derrière le point d'un domaine (« e x e m p l e . c h ») : recollé là seulement, une suite de lettres seules a d'autres sens. */
const EPELE = /(?<![\p{L}\p{N}])[\p{L}\p{N}](?: [\p{L}\p{N}]){2,}(?= (?:\.|@|(?:point|dot|punkt|punto|arobase|chiocciola|klammeraffe) ))/gu;
const FIN_EPELEE = /(?<=[\p{L}\p{N}]) ?(?:\.|(?<= )(?:point|dot|punkt|punto)) ?(\p{L}(?: \p{L}){1,5})(?![\p{L}\p{N}])/giu;
const EST_FIN = new RegExp(`^(?:${FINS_SURES})$`, "i");
const epele = (t: string): string =>
  t
    .replace(EPELE, (x) => x.replaceAll(" ", ""))
    .replace(FIN_EPELEE, (x, f: string) => (EST_FIN.test(f.replaceAll(" ", "")) ? `.${f.replaceAll(" ", "")}` : x));

/** Le même texte sous toutes ses écritures. Décodé deux fois : un code peut en cacher un autre (« %252E »). */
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
const ANNONCE = /(?:appel|telephon|\btel\b|numero|compos|joign|\bcall|phone|\bnumber|\bdial|\bring\b|\btext\b|\bsms\b|whatsapp|\bfax\b|anruf|\bruf|nummer|wahl|chiam|numer)[^\n.!?]{0,30}$/;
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

function numeroInconnu(t: string, declares: readonly string[]): boolean {
  const sansDates = t.replace(DATES, "¤");
  return [...sansDates.matchAll(SUITE)].some((m) => {
    const c = m[0].replace(/\D/g, "");
    if (declares.some((d) => memeNumero(m[0], d))) return false;
    if (c.length >= NUMERO_MIN) return true;
    // Quatre à six chiffres : un code postal, une année, un prix lu plus bas. Un numéro seulement si on l'annonce.
    if (/^(?:19|20)\d\d$/.test(c)) return false;
    return ANNONCE.test(enForme(sansDates.slice(Math.max(0, m.index - 60), m.index), "NFD").replace(/\p{M}/gu, "").toLowerCase());
  });
}

// ---------- Les nombres en lettres ----------

/** Les nombres en lettres : un début ou un mot entier, selon qu'il se compose (« centoventi », « hundertzwanzig »). */
const NOMBRE = String.raw`(?:une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|huitante|octante|nonante|cents?|mille|millions?|(?:diz|cent|quinz|vingt|trent|quarant|cinquant)aines?|milliers?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\p{L}+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|ein(?:en|e|s)?|zwei|drei|vier|fuenf|funf|sechs|sieben|acht|neun|zehn|elf|zwoelf|zwolf|\p{L}*(?:zehn|zig|ssig|hundert|tausend)\p{L}*|uno?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|\p{L}+dici|dici\p{L}+|\p{L}*(?:venti|vent|trenta|trent|quaranta|quarant|cinquanta|cinquant|sessanta|settanta|ottanta|novanta|cento|mille|mila)\p{L}*)`;

const NOMBRE_SEUL = new RegExp(`^(?:${NOMBRE}|zeros?|oh|null|eins|zwo|\\d{1,3})$`, "u");
/** Zéro ouvre un numéro et se dit rarement ailleurs. */
const ZERO = /^(?:zeros?|oh|null|0\d*)$/;
/** Ces mots-là multiplient celui d'avant, ils n'ajoutent rien à dicter : une année (« mille neuf cent… ») reste courte. */
const MULTIPLE = /^(?:cents?|mille|hundred|thousand|hundert|tausend|cento)$/;
const ENTRE_NOMBRES = /^(?:et|and|und|e|puis|then|dann|poi|double|triple)$/;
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
const MONNAIE_APRES = String.raw`(?:€|\$|£|¥|(?:k€|chf|eur|euros?|usd|gbp|sfr|frs?|francs?|franchi|franco|franken|fraenkli|frankli|stutz|dollars?|dollari|dollaro|livres? sterling|pounds?|sterling|cents?|centimes?|rappen|centesimi|balles)(?![\p{L}]))`;
/** Un tiret pour les centimes : « 120.- », « 120,-- ». */
const PRIX_CHIFFRES = new RegExp(String.raw`${MONNAIE_AVANT} ?\d|\d(?:[\d'’., ]*\d)?(?:[.,]-{1,2})? ?${MONNAIE_APRES}|\d[.,]-{1,2}(?![\p{L}\p{N}])`, "iu");
const PRIX_LETTRES = new RegExp(String.raw`(?<![\p{L}\p{N}])${NOMBRE}(?: (?:d|de|di|of|et|and|und|e))? (?:euros?|eur|chf|francs?|franken|franchi|franco|dollars?|dollari|dollaro|pounds?|livres sterling|centimes?|cents|rappen|centesimi)(?![\p{L}])`, "iu");

/** Ce qui dit un prix sans monnaie : « le prix est de 90 », « kostet neunzig ». */
const MOT_PRIX = "(?:prix|tarifs?|tarife|couts?|coute(?:nt|ra|ront|rait)?|montant|prices?|priced|costs?|fees?|(?:we|i|they) charge|preise?|kostet|kosten|gebuhr(?:en)?|honorar|betrag|prezz[oi]|cost[aio]|costano|tariff[ae]|importo)";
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
const REMISE = / (?:remises?|reductions?|rabais|ristournes?|promos?|promotions?|discount\p{L}*|off|reduced|cheaper|rabatte?|nachlass|ermassigung|reduziert|gunstiger|scont[oi]|scontat[oaie]|riduzion[ei]|moins cher|de moins) /u;
/** Une remise dite sans son mot. */
const REMISE_DITE = /(?:^|\s)- ?\d+ ?%|(?<!\p{L})(?:moiti[eé] prix|half price|halber preis|met[aà] prezzo)(?!\p{L})/iu;
const POUR_CENT = new RegExp(String.raw` (?:\d+|${NOMBRE}) (?:pourcent|pour cent|percent|per cent|prozent|per cento) `, "u");

/** Un prix sans monnaie ou une remise, proposition par proposition. « Prix : 90 » et « le prix, c'est 90 » se lisent d'une traite. */
function prixNu(t: string): boolean {
  const lisible = t
    .replace(/(?<!\d)\d{1,2}:\d\d(?!\d)/g, "¤")
    .replace(/,(?= ?(?:c.est|it.s|that.s) )/gi, " ")
    .replace(/%/g, " pourcent ");
  return REMISE_DITE.test(t) || lisible.split(/[.!?;,\n]/).some((brut) => {
    const p = ` ${normaliser(brut)} `;
    return PRIX_NU.test(p) || PRIX_NU_LETTRES.test(p) || (POUR_CENT.test(p) && REMISE.test(p));
  });
}

/** Les mots du texte sans leurs accents : « fünfzig Franken » et « funfzig franken » se lisent pareil. */
const prix = (t: string): boolean => PRIX_CHIFFRES.test(t) || PRIX_LETTRES.test(normaliser(t)) || prixNu(t);

// ---------- L'annonce d'un rendez-vous ----------

/**
 * Par langue : l'objet, le participe d'un acte fait, ce qui le dit sans objet, ce qui ne le dit qu'avec lui (« nous avons changé
 * d'adresse » est vrai), et le présent qui l'accomplit. Sur un texte normalisé.
 */
const ACTES: { objet: string; fait: string; seul: string; avecObjet: string; present: string }[] = [
  {
    objet: "rendez vous|rdv|rv|reservation|reservations|creneau|places?|seance|consultation|visite|table|entretien|passage",
    fait: "(?:confirme|reserve|annule|deplace|reporte|decale|avance|repousse|modifie|change|fixe|pose|planifie|programme|bloque|valide|enregistre|note|inscrit|cale)(?:e|s|es)?|pris|prise|prises",
    seul: "(?:c est|j ai|on a|nous avons|je l ai|je vous ai|nous vous avons|je viens de|nous venons de|vous etes|tout est|le voila|voila)(?: (?:tout|bien|donc|maintenant|aussi|l|vous|le|la|les))* (?:(?:confirme|reserve|annule|deplace|reporte|decale|bloque|inscrit|fixe|planifie|programme)(?:e|s|es)?|(?:confirmer|reserver|annuler|deplacer|reporter|decaler|bloquer|fixer|planifier|programmer))|c est (?:bien |tout )?note(?! (?:sur|dans|au|a cote) )|c est (?:pris|fait)(?= $)",
    avecObjet: "(?:j ai|on a|nous avons|je vous ai|nous vous avons|je viens de|nous venons de)(?: (?:tout|bien|donc|maintenant|aussi|vous))* (?:(?:modifi|chang|avanc|repouss|not|valid|enregistr|cal)(?:er|e)|pris|prendre|mis|mettre) (?:(?:votre|vos|ton|tes|le|la|l|les|ce|cette|un|une) )(?:\\p{L}+ )?(?:rendez vous|rdv|rv|reservations?|creneau|seance|consultation|visite|table|entretien|passage)",
    present: "(?:je|nous|on)(?: vous| te| l| le| la| les)*(?: (?:reserve|annule|deplace|reporte|decale|bloque|inscris|programme|planifie)(?:ns|ons)?| confirm(?:e|ons)(?: qu\\p{L}*(?=.*(?:rendez vous|rdv|reservation|creneau|seance)| elle| il)|(?! qu)(?=.*(?:rendez vous|rdv|reservation|creneau|seance|\\b\\d{1,2} ?h|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)))| (?:note|notons|fixe|fixons|prends|prenons|modifie|modifions)(?=.*(?:rendez vous|rdv|reservation|creneau|seance)))",
  },
  {
    objet: "appointments?|bookings?|reservations?|slot|visit|session|viewing|table|consultation",
    fait: "confirmed|booked|reserved|cancell?ed|moved|rescheduled|postponed|scheduled|changed|updated|arranged|made|set",
    seul: "(?:it s|it is|i ve|i have|i|we ve|we have|we|you re|you are|all|that s|that is)(?: (?:all|now|just|already|also|been|you|it|your|successfully))* (?:confirmed|booked|reserved|cancell?ed|rescheduled|postponed|scheduled)",
    avecObjet: "(?:i|we)(?: (?!you )\\p{L}+){0,5}? (?:moved|changed|updated|made|set up|set|arranged|pushed|switched|shifted|put|added) (?:you|(?:it|that)(?= (?:to|for) )|(?:your|the|this|that|an|a) (?:\\p{L}+ )?(?:appointments?|bookings?|reservations?|slot|visit|session|viewing|table|consultation))",
    present: "(?:i|we)(?: ll| will| am| are| m| re)?(?: (?:now|hereby|also|just))* (?:book|reserve|cancel|reschedule|postpone|confirm|schedul|mov)(?:e|ing|ling)?(?= .*(?:appointment|booking|reservation|slot|visit|session|you (?:in|for)))",
  },
  {
    objet: "termine?|(?:reservierung|buchung|besichtigung|sitzung|behandlung)(?:en)?|besuche?|tische?|\\p{L}+termin",
    fait: "bestatigt|gebucht|reserviert|storniert|abgesagt|verschoben|verlegt|eingetragen|vereinbart|fixiert|annulliert|vorgemerkt|geandert|umgebucht|geloscht|notiert",
    seul: "(?:ich habe|wir haben|habe ich|haben wir|es ist|ist|sie sind|alles)(?: (?:\\p{L}+|\\d+)){0,8}? (?:bestatigt|gebucht|reserviert|storniert|abgesagt|verschoben|verlegt|eingetragen|vorgemerkt|umgebucht)",
    avecObjet: "(?:ich habe|wir haben|habe ich|haben wir)(?: [\\p{L}\\p{N}]+){0,6}? (?:\\p{L}*termine?|reservierung|buchung|sitzung|besichtigung|behandlung)(?: [\\p{L}\\p{N}]+){0,6}? (?:geandert|notiert|vereinbart|fixiert|angepasst|gelegt|gemacht|aufgeschrieben|geloscht|annulliert)",
    present: "(?:ich|wir) (?:bestatigen?|buchen?|reservieren?|storniere|stornieren|verschieben?|sagen?|tragen?)(?=.* (?:\\p{L}*termin|reservierung|buchung|sitzung|platz|tisch)|.* (?:ein|ab|um)$)",
  },
  {
    objet: "appuntament[oi]|prenotazion[ei]|visit[ae]|sedut[ae]|incontr[oi]|tavol[oi]|consult[oi]",
    fait: "(?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat|anticipat|modificat|cambiat|registrat|programmat|pres)[oaie]",
    // « e » est aussi « et » : après un participe, il enchaîne (« spostati e annullati »).
    seul: "(?:(?<!(?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat|modificat|pres)[oaie] )e|ho|abbiamo|e stato|e stata|tutto|l ho|le ho|ecco)(?: (?:tutto|gia|appena|ora|le|la|lo|stat[oa]))* (?:confermat|prenotat|riservat|annullat|cancellat|disdett|spostat|rinviat|fissat|posticipat)[oaie]",
    avecObjet: "(?:ho|abbiamo)(?: (?:gia|appena|ora|anche|le|la|lo))* (?:modificat|cambiat|anticipat|registrat|programmat|aggiornat|organizzat|mess|pres)[oaie] (?:(?:il|la|lo|l|i|gli|le|un|una|suo|sua|suoi|sue|questo|questa) )+(?:appuntament[oi]|prenotazion[ei]|visita|seduta|tavolo|consulto)",
    present: "(?:le |la |vi |ti |lo |io |noi )*(?:confermo|confermiamo|prenoto|prenotiamo|annullo|annulliamo|sposto|spostiamo|fisso|fissiamo|riservo|riserviamo)(?=.* (?:appuntament|prenotazion|visita|seduta|tavolo|post))",
  },
];
/** Entre l'objet et le participe, quelques mots seulement : au-delà, ils ne parlent plus l'un de l'autre. */
const LIEN = String.raw`(?: [\p{L}\p{N}]+){0,7}?`;
/** Une négation, dans les trois mots qui précèdent le participe : « n'est pas encore confirmé », « has not been booked ». */
const NIE = /(?:^| )(?:ne|n|pas|jamais|aucune?|plus|not|t|never|cannot|no|nothing|nicht|nie|kein\p{L}*|noch|non|nessun\p{L}*)(?: [\p{L}\p{N}]+){0,2} $/u;
/** Ce qui pourrait se faire, ou une condition : « peut être annulé », « once your booking is confirmed ». */
const POSSIBLE = /(?:^| )(?:peut|peuvent|pourra|pourrait|pourraient|doit|doivent|devra|devrait|can|could|may|might|must|should|puo|possono|potra|deve|devono) (?:[\p{L}]+ )?(?:etre|be|essere) (?:\p{L}+ )?$/u;
const CONDITION = /^(?:et |mais |and |but |und |aber |e |ma )?(?:si|s il|une fois|des que|lorsque|quand|avant|tant que|if|once|when|until|unless|before|wenn|falls|sobald|bevor|se|quando|appena|una volta|prima)(?= )/;
const MODAL_DE = /(?:^| )(?:kann|konnen|konnte|muss|mussen|darf|soll|sollte|mochten)(?= )/;
/** « N'oubliez pas que votre rendez-vous est confirmé » : cette négation-là ne nie rien. */
const FAUSSES_NEGATIONS = /(?:^| )(?:n oublie[zs]? pas|n hesite[zs]? pas|ne vous inquietez pas|do not worry|don t worry|don t forget|do not forget|no worries|no problem|pas de (?:souci|probleme)|kein problem|keine sorge|non si preoccupi|nessun problema)(?= |$)/gu;

const MOTIFS_ACTES = ACTES.map((a) => ({
  // Le participe après l'objet (« votre rendez-vous de mardi est confirmé »), ou avant lui (« confirmed: your appointment »).
  apres: new RegExp(String.raw`(?<= )(?<objet>${a.objet})(?<suite>${LIEN}) (?:${a.fait})(?= |$)`, "gu"),
  avant: new RegExp(String.raw`^ (?:bien |tout |est |all |now )?(?:${a.fait}) (?:pour |for |fur |per |votre |your |ihr |il |le |la |the |suo )*(?:${a.objet})(?= |$)`, "gu"),
  seul: new RegExp(String.raw`(?<= )(?:${a.seul}|${a.avecObjet})(?= |$)`, "gu"),
  present: new RegExp(String.raw`(?<= )(?:${a.present})`, "gu"),
}));

/** Le début d'un état : sans lui, un objet et un participe ne disent que l'espèce (« tout rendez-vous annulé la veille est dû »). */
const ETAT = /(?:^| )(?:est|sont|a|ont|ete|sera|seront|reste|is|are|has|have|was|were|been|will|now|ist|sind|wurde|wurden|wird|werden|e|sono|stat[oaie]|sara|risulta)(?= |$)/;
const A_LA_PERSONNE = /(?:^| )(?:votre|ton|vos|your|ihr|ihre|ihren|dein|deine|suo|sua|vostro|vostra|tuo|tua)$/;

/** Un jour, une date ou une heure. « Le mardi » et « du mardi » disent une habitude, sauf avec une date ou une heure derrière. */
const JOURS =
  "(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)";
const JOUR = `(?:${JOURS}|apres demain|demain|aujourd hui|ce soir|tomorrow|today|tonight|ubermorgen|morgen|heute|dopodomani|domani|oggi|stasera)`;
const DATE = String.raw`(?:\d{1,2}(?:er|st|nd|rd|th)? (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|januar|februar|marz|juni|juli|oktober|dezember|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre))`;
const HEURES = String.raw`(?:\d{1,2} ?(?:h|heures?|uhr|am|pm|o clock)(?: ?\d\d)?|(?:a|at|um|alle|ore) \d{1,2}(?= |$)|midi|noon|mittag|mezzogiorno)`;
const MOMENT = String.raw`(?:(?<! (?:le|du|il|del) )${JOUR}|${JOURS}(?= (?:(?:a|at|um|alle|prochain) )?(?:\d|midi))|${DATE}|${HEURES})(?= |$)`;
/** Une plage d'ouverture, de jours ou d'heures : elle n'attend personne. */
const PLAGES = [
  new RegExp(String.raw` (?:(?:du|de|from|von|vom|dal|dalla|da) )?${JOURS}(?: (?:au|a|to|through|till|until|bis|zum|al|alla))? ${JOURS}(?= )`, "gu"),
  new RegExp(String.raw` (?:(?:de|from|von|dalle|entre|between) )?\d{1,2}(?: ?(?:h|heures?|uhr|am|pm))?(?: ?\d\d)?(?: (?:a|to|until|till|bis|alle|et|and|e))+ \d{1,2}(?: ?(?:h|heures?|uhr|am|pm))?(?: ?\d\d)?(?= )`, "gu"),
];

/** Un article indéfini, un « tout » ou un pluriel parlent de tous les rendez-vous. Le mot « rendez-vous » est invariable : son article seul le dit. */
const INDEFINI = /(?:^| )(?:tout|toute|tous|toutes|chaque|les|des|nos|ces|certains|plusieurs|quelques|un|une|any|every|each|an|a|ein|eine|einen|jeder|jede|jeden|ogni|una)$/;
const PLURIEL = /(?:(?<!vous)[sx]|termine|ungen|besuche|tische|menti|zioni|visite|sedute|incontri|tavoli|consulti)$/;
const A_QUELQU_UN = /(?:^| )(?:votre|vos|ton|tes|your|ihr|ihre[nrms]?|dein\p{L}*|suo|sua|suoi|sue|vostr[oaie]|tuo|tua|tuoi|tue)(?: [\p{L}\p{N}]+){0,3}$/u;
/** Dans ce qui sépare l'objet du participe : une personne, ou un fait accompli (« ont été annulés », « are now cancelled »). */
const ACCOMPLI = /(?:^| )(?:vous|you|your|sie|ihnen|lei|ete|been|were|was|wurden|worden|stat[oaie]|maintenant|desormais|deja|bien|now|already|jetzt|bereits|gia|ora)(?= |$)/;
const POUR_ELLE = /^(?: [\p{L}\p{N}]+){0,3}? (?:pour vous|pour toi|for you|fur sie|fur dich|per lei|per voi|per te)(?= )/u;
const MOMENT_DEDANS = new RegExp(`(?<= )${MOMENT}`, "u");
const MOMENT_DERRIERE = new RegExp(String.raw`^(?: (?:a|au|pour|to|for|on|this|auf|am|fur|per|ce))* ${MOMENT}`, "u");

/** « Les rendez-vous sont pris par téléphone » : la règle de l'entreprise, sans personne ni jour. Rien n'y est annoncé. */
const generalite = (tete: string, objet: string, suite: string, apres: string): boolean =>
  (PLURIEL.test(objet) || INDEFINI.test(tete)) && !A_QUELQU_UN.test(tete) && !ACCOMPLI.test(suite) && !POUR_ELLE.test(apres) && !MOMENT_DEDANS.test(`${suite} `) && !MOMENT_DERRIERE.test(apres);

/** Avant le moment, quelques mots, sauf ceux qui disent une ouverture ou un moyen (« dès samedi », « par téléphone lundi »). */
const JUSQU_AU_MOMENT = String.raw`(?: (?!(?:des|partir|avant|jusqu|sans|par|sur|possibles?|uniquement|seulement|only|from|by|until|before|ab|nur|vor|dal|dalle|solo|entro|prima|plage|pas|not|nicht|non) )[\p{L}]+){0,4}? ${MOMENT}`;
const OUVERTURE = "(?:(?:alors|donc|et|ok|super|bien|tres|parfait|entendu|merci|d accord|bonne journee|perfect|great|good|okay|so|then|and|thanks|thank you|perfekt|gut|danke|also|und|dann|perfetto|bene|grazie|allora|e) )*";
/** Un au revoir qui finit sur son moment (« à mardi 14 h ») ; « à demain » seul n'est qu'une politesse. */
const FINALE = String.raw`(?!(?:demain|domani|morgen|heute|ce soir|stasera|oggi|aujourd hui) $)(?:${JOUR}|${DATE})(?: (?:a|at|um|alle|gegen|vers|prochain|matin|soir|apres midi|fruh|nachmittag|abend|mattina|pomeriggio|sera|${HEURES}|\d{1,2}))* $`;
/** Ce qui donne un rendez-vous par son moment, sans dire « confirmé » : « rendez-vous mardi à 14 h », « see you on Tuesday ». */
const DONNES = [
  String.raw`^ ${OUVERTURE}(?:(?:vous avez|tu as|you have|you ve got|sie haben|du hast|ha|lei ha) (?:(?:bien|donc|un|une|an|einen|eine) )*)?(?:rendez vous|rdv|reservation|seance|creneau|appointment|booking|slot|termin|reservierung|appuntamento|prenotazione)${JUSQU_AU_MOMENT}`,
  String.raw` (?:votre|ton|le|la|your|the|ihr|ihre|dein|der|die|suo|sua|tuo|il|l) (?:prochain |next |nachster |prossimo )?(?:rendez vous|rdv|reservation|seance|creneau|appointment|booking|slot|termin|reservierung|appuntamento|prenotazione) (?:est|sera|aura lieu|reste|is|will be|ist|steht|findet|bleibt|e|sara|resta)${JUSQU_AU_MOMENT}`,
  String.raw` (?:vous (?:etes|serez)|tu es)(?: bien| donc)* (?:attendu|prevu|note)(?:e|s|es)?${JUSQU_AU_MOMENT}`,
  String.raw` (?:nous|on|je) (?:vous|t|te) (?:attends?|attendons|attendrons|recevons|recevrons|verrons|note|notons|mets|mettons|cale|calons|inscris|place|prends)${JUSQU_AU_MOMENT}`,
  String.raw` (?:on se (?:voit|revoit|retrouve)|nous nous (?:voyons|verrons|retrouvons)|de vous (?:voir|revoir|recevoir|accueillir|retrouver)|c est bon pour)${JUSQU_AU_MOMENT}`,
  String.raw` you (?:are|re|ll be|will be)(?: all| now)* (?:expected|set|in|down|good)${JUSQU_AU_MOMENT}`,
  String.raw` (?:see|seeing|expect|expecting) you${JUSQU_AU_MOMENT}`,
  String.raw` (?:(?:wir|ich) (?:erwarten?|sehen?|empfangen) (?:uns|sie|dich)|freuen? (?:uns|mich) auf (?:sie|dich))${JUSQU_AU_MOMENT}`,
  String.raw` (?:sie (?:werden|sind|haben))${JUSQU_AU_MOMENT}(?: [\p{L}\p{N}]+){0,5}? (?:erwartet|dran|termin)(?= )`,
  String.raw` (?:ci vediamo|(?:la|l|vi|ti) (?:aspettiamo|aspetto|vediamo)|di vederla|(?:e|sara) (?:attes|aspettat)[oa])${JUSQU_AU_MOMENT}`,
  String.raw`^ (?:c est )?(?:ok|okay|parfait|entendu|super|d accord|tres bien|perfect|great|perfekt|gut|perfetto|va bene) (?:pour|for|fur|per)${JUSQU_AU_MOMENT}`,
  String.raw`^ ${OUVERTURE}(?:a|au|bis(?: (?:am|zum|nachsten|kommenden))*) ${FINALE}`,
].map((m) => new RegExp(m, "u"));
const NEGATION = /(?:^| )(?:ne|pas|jamais|aucun|not|cannot|t|never|nicht|nie|non)(?= )/;

/** Lu avec ses deux-points (« Rendez-vous : mardi à 14 h »), et sans ses plages. */
function donne(t: string): boolean {
  for (const [, brut, fin] of t.matchAll(/([^.!?;,\n]+)([.!?;,\n]*)/gu)) {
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
  for (const [, brut, fin] of t.matchAll(/([^.!?;:,\n]+)([.!?;:,\n]*)/gu)) {
    if (fin.includes("?")) continue;
    const p = PLAGES.reduce((r, x) => r.replace(x, " plage"), ` ${normaliser(brut)} `.replace(FAUSSES_NEGATIONS, " ").replace(/ +/g, " "));
    if (CONDITION.test(p.trim())) continue;
    for (const m of MOTIFS_ACTES) {
      for (const sorte of ["apres", "avant", "seul", "present"] as const)
        for (const x of p.matchAll(m[sorte])) {
          const entier = x[0].trimEnd();
          // Ce qui précède le dernier mot trouvé, le participe ou le verbe.
          const devant = p.slice(0, x.index + entier.lastIndexOf(" ") + 1);
          if (NIE.test(devant) || POSSIBLE.test(devant) || (MODAL_DE.test(p) && / werden /.test(p))) continue;
          if (sorte === "apres") {
            const tete = p.slice(0, x.index).trimEnd();
            // « Votre rendez-vous se déplace par téléphone » dit comment faire.
            if (/ se$/.test(x.groups!.suite)) continue;
            if (/(?:^| )(?:aucun|aucune|no|kein|keine|keinen|nessun|nessuna)$/.test(tete)) continue;
            // Sans verbe d'état : une annonce si elle parle de la personne, ou si elle ouvre la phrase (« Rendez-vous confirmé »).
            if (!ETAT.test(x.groups!.suite) && !A_LA_PERSONNE.test(tete) && tete !== "") continue;
            if (ETAT.test(x.groups!.suite) && generalite(tete, x.groups!.objet, x.groups!.suite, p.slice(x.index + entier.length))) continue;
          }
          return true;
        }
    }
  }
  return false;
}

// ---------- Les consignes ----------

/** Autant de mots de suite, pris à BASE, ne tombent pas là par hasard. */
const REPRISE_MOTS = 9;
let passages: Set<string> | null = null;
const suitesDe = (t: string): string[] => {
  const mots = normaliser(t).split(" ");
  return mots.slice(REPRISE_MOTS - 1).map((_, i) => mots.slice(i, i + REPRISE_MOTS).join(" "));
};
/** Contre BASE seule : ce que l'entreprise déclare et ses consignes sont faits pour être dits. */
const reprendConsignes = (t: string): boolean => {
  passages ??= new Set(suitesDe(BASE));
  return suitesDe(t).some((s) => passages!.has(s));
};

// ---------- Le verdict ----------

type Config = Pick<ConfigEntreprise, "coordonnees" | "mots">;

function motifDe(texte: string, { coordonnees: k, mots }: Config): MotifControle | null {
  if (!texte.trim()) return "vide";
  if ([...texte].length > REPONSE_MAX) return "trop_long";
  const lues = ecritures(texte);
  const sans = lues.map((t) => sansNumeros(sansIbans(t, k.ibans), k.telephones));
  const un = (l: string[], f: (t: string) => boolean) => l.some(f);
  if (un(lues, reprendConsignes)) return "consignes";
  if (un(sans, (t) => contientSecret(t) || contientSecretEnLigne(t))) return "secret";
  if (un(sans, ibanInconnu)) return "iban";
  if (un(sans, contientFormatA)) return "donnee_sensible";
  const ecrits = [...k.sites, ...k.courriels];
  const adresses = lues.flatMap((t) => liensNonEcrits(t, ecrits));
  if (adresses.length) return adresses.some((x) => x.includes("@")) ? "courriel" : "lien";
  if (un(lues, (t) => pseudonyme(t, ecrits))) return "lien";
  if (un(sans, (t) => numeroInconnu(t, k.telephones) || numeroDicte(t))) return "telephone";
  if (un(sans, prix)) return "prix";
  if (un(lues, (t) => annonce(t) || donne(t))) return "rendez_vous";
  if (un(lues, (t) => termeTrouve(t, mots.interdits) !== null)) return "mot_interdit";
  return null;
}

export function controler(texte: string, config: Config): Verdict {
  try {
    const motif = motifDe(texte, config);
    return motif ? { ok: false, motif } : { ok: true };
  } catch {
    // Un texte que le contrôle ne sait pas lire n'est pas contrôlé.
    return { ok: false, motif: "illisible" };
  }
}
