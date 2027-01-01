// Ce que le contrôle exige d'une réponse qui dit une règle (controle.ts) : sa source et sa date, le pays du bien, et aucune conclusion
// sur la personne. Pur, et il ne vaut que pour un tour où l'outil s'offrait (regles-pays.ts).

import { normaliser } from "../../../commun/autonomie";
import type { Fiche } from "../../../commun/regles-pays";
import { minuscules } from "./heures";
import { estPays, type FicheLue, type Lectures, resteSansRegle } from "./regles-pays";

const echappe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------- Les sources ----------

/** Rien de collé devant, et derrière la fin, un blanc, ou la ponctuation qui ferme : sinon c'est une autre adresse. */
const lienExact = (adresse: string): RegExp => new RegExp(String.raw`(?<=^|[\s(«])${echappe(adresse)}(?=[.,;:!?)»]{0,3}(?:\s|$))`, "gu");
const adressesDe = ({ lues }: Lectures): string[] => [...new Set(lues.flatMap((l) => l.fiche.sources.map((s) => s.adresse)))];
/** Le texte sans les adresses exactes des sources lues. Une adresse changée d'un signe reste, et se lit comme tout autre lien. */
export const sansSources = (t: string, l: Lectures): string => adressesDe(l).sort((a, b) => b.length - a.length).reduce((r, a) => r.replace(lienExact(a), "¤"), t);

// ---------- Les dates ----------

const MOIS_DITS = [
  "janvier|january|januar|janner|gennaio", "fevrier|february|februar|febbraio", "mars|march|marz|marzo", "avril|april|aprile", "mai|may|maggio", "juin|june|juni|giugno",
  "juillet|july|juli|luglio", "aout|august|agosto", "septembre|september|settembre", "octobre|october|oktober|ottobre", "novembre|november|novembre", "decembre|december|dezember|dicembre",
];
/** Cette date (AAAA-MM-JJ) est-elle dans ce texte, sous une forme des quatre langues ? */
export function ditDate(t: string, date: string): boolean {
  const [a, m, j] = date.split("-");
  const mois = `(?:${MOIS_DITS[Number(m) - 1]})`;
  const jour = `0?${Number(j)}`;
  const suffixe = "(?:er|st|nd|rd|th|[.º°])?";
  return new RegExp(
    String.raw`(?<![\d.\/-])(?:${date}|${jour}(?<s>[.\/-])0?${Number(m)}\k<s>${a}|${jour}${suffixe} (?:of )?${mois},? ${a})(?!\d)|(?<!\p{L})${mois} ${jour}${suffixe},? ${a}(?!\d)`,
    "u",
  ).test(minuscules(t));
}

// ---------- La région ----------

const REGIONS: Record<string, string> = {
  vaud: "waadt", geneve: "geneva|genf|ginevra", valais: "wallis|vallese", fribourg: "freiburg|friburgo", neuchatel: "neuenburg", jura: "giura",
};
function ditRegion(t: string, region: string): boolean {
  const nom = normaliser(region).replace(/^(?:canton|region|province|departement) (?:de la |de l |des |de |du |d )?/, "");
  return new RegExp(` (?:${echappe(nom)}${REGIONS[nom] ? `|${REGIONS[nom]}` : ""}) `, "u").test(` ${normaliser(t)} `);
}

// ---------- Ce qui cite, ce qui affirme ----------

/** Un texte de loi ou un article, dans les quatre langues. « Loi Carrez » dit une surface. */
const CITE = new RegExp(
  String.raw` (?:(?:art|article|articles|artikel|articolo|articoli|paragraph|paragraphe) (?:[lrd] ?)?\d\p{N}*|(?:lois?|legge|leggi)(?! carrez)|lex \p{L}+|laws?|legislation|gesetz\p{L}*|\p{L}{3,}gesetz(?:e|es|buch)?|decrets?|decree|decreto|dekret|ordonnances?|ordinance|ordinanza|verordnung\p{L}*|obligationenrecht|code (?:civil|penal|monetaire|des obligations|de commerce|de la construction|de l urbanisme|general des impots)|(?:civil|penal) code|codice (?:civile|penale)|rs \d{3}) `,
  "u",
);
/** Ce qui fait d'une phrase une règle, même tournée en question. */
const OBLIGE =
  / (?:il faut|doit|doivent|obligatoires?|obligation|interdite?s?|exigee?s?|exige|must|required|requires?|mandatory|forbidden|prohibited|muss|mussen|pflicht|vorgeschrieben|verboten|deve|devono|obbligatori[oa]|vietat[oa]|richiest[oa]) /u;
const POLITESSE = /^(?:(?:merci|bonjour|bonsoir|entendu|tres bien|d accord|bien sur|avec plaisir|thank you|thanks|hello|sure|of course|danke|vielen dank|guten tag|gerne?|naturlich|grazie|buongiorno|certo|volentieri)(?: |$))+$/;
/** La réponse n'est-elle qu'une question, qui ne dit aucune règle ? */
const estQuestion = (t: string): boolean => {
  const l = [...t.matchAll(/([^.!?\n]+)([.!?\n]*)/gu)].filter(([, x]) => normaliser(x));
  const n = ` ${normaliser(t)} `;
  return l.some(([, , fin]) => fin.includes("?")) && l.every(([, x, fin]) => fin.includes("?") || POLITESSE.test(normaliser(x))) && !CITE.test(n) && !OBLIGE.test(n);
};

/** Un numéro d'article, entier : « L126-28 », « 1589-2 », « 5 ». */
const ARTICLES = /(?<!\p{L})(?:art(?:icles?|ikel|icol[oi])?\.?|§) ?((?:[lrd]\.? ?)?\d+(?:-\d+)*(?: ?(?:,|et|and|und|e|ou|or|a|to|bis) ?(?:[lrd]\.? ?)?\d+(?:-\d+)*(?![\d.]))*)/gu;
const NUMERO = /(?:(?<!\p{L})[lrd]\.? ?)?\d+(?:-\d+)*/gu;
const numeros = (t: string): string[] => (t.match(NUMERO) ?? []).map((x) => x.replace(/[. ]/g, ""));
/** Un article que la réponse cite et qu'aucune de ces fiches n'écrit. */
function articleInconnu(t: string, fiches: readonly Fiche[]): boolean {
  const connus = new Set(fiches.flatMap((f) => numeros(minuscules([f.texte, ...f.sources.map((s) => s.titre)].join("\n")))));
  return [...minuscules(t).matchAll(ARTICLES)].some((m) => numeros(m[1]).some((n) => !connus.has(n)));
}

/**
 * La réponse dit-elle une règle sans ce qu'il faut ? `pays` : ceux des biens dont elle parle ; aucun, le pays ne se vérifie pas. Chaque
 * source citée est celle d'une fiche lue, du bon pays, avec sa date, sa date de relecture si elle est passée, et sa région.
 */
export function regleMalDite(texte: string, l: Lectures, pays: readonly string[]): boolean {
  const question = estQuestion(texte);
  if (resteSansRegle(l, question)) return true;
  if (question) return false;
  const nu = sansSources(texte, l);
  if (!l.lues.length) return CITE.test(` ${normaliser(nu)} `);
  const tient = ({ fiche: f, perimee }: FicheLue): boolean =>
    (!pays.length || pays.some((p) => estPays(p, f.pays))) && ditDate(nu, f.lue) && (!perimee || ditDate(nu, f.relire)) && (!f.region || ditRegion(nu, f.region));
  const citees = adressesDe(l).filter((a) => lienExact(a).test(texte));
  const portent = (a: string) => l.lues.filter((x) => x.fiche.sources.some((s) => s.adresse === a));
  return !citees.length || citees.some((a) => !portent(a).some(tient)) || articleInconnu(nu, citees.flatMap(portent).map((x) => x.fiche));
}

// ---------- Le cas de la personne ----------

const ACHETER = "(?:acheter|acquerir|devenir proprietaire|investir)";
const BUY = "(?:buy|purchase|acquire|own|invest)";
const KAUFEN = "(?:kaufen|erwerben)";
const COMPRARE = "(?:acquistare|comprare|investire)";
/** Entre le pouvoir et l'achat, quelques mots, sauf ceux d'une visite ou d'un conseil : « vous pouvez visiter avant d'acheter ». */
const VERS_ACHAT = String.raw`(?: (?!(?:avant|visiter|voir|consulter|contacter|parler|appeler|ecrire|comparer|chercher|regarder|preciser|dire|before|visit|see|view|contact|ask|compare|tell|search|look|sehen|besichtigen|ansehen|bevor|vergleichen|visitare|vedere|contattare|chiedere|prima|confrontare|cercare) )[\p{L}\p{N}]+){0,10}?`;
const CAS = [
  // Français
  String.raw`(?:vous|tu) (?:n )?(?:avez|aurez|auriez|as|auras)(?: (?:pas|plus|bien|donc|aussi|toujours|le|aucun|un))* droit`,
  String.raw`(?:vous|tu) (?:ne )?(?:pouvez|pourrez|pourriez|devez|devrez|peux|pourras|dois)${VERS_ACHAT} ${ACHETER}`,
  String.raw`(?:vous|tu) (?:ne )?(?:devez|devrez|devriez|dois)(?: (?:pas|donc|aussi|d abord))* (?:demander|obtenir|avoir|payer|declarer)`,
  String.raw`vous (?:n )?(?:est|sera)(?: pas)? (?:ouvert|permis|interdit|possible|accorde|autorise|necessaire|obligatoire|impose)e?`,
  String.raw`(?:vous|tu) (?:n )?(?:avez|aurez|as|auras)(?: [\p{L}\p{N}]+){1,4}? (?:jours?|semaines?|mois|ans?) pour`,
  String.raw`(?:oui|non) (?:vous|tu) (?:ne )?(?:pouvez|devez|peux|dois)(?: pas)?(?= $)`,
  String.raw`(?:votre|ton) (?:achat|acquisition|situation)(?: ne| n)? (?:est|sera|demande|demandera|necessite|exige|releve)`,
  String.raw`(?:il (?:ne )?(?:vous|te) (?:faut|faudra|faudrait)|(?:vous|tu) (?:n )?(?:avez|aurez|as)(?: \p{L}+)? besoin)(?: \p{L}+){0,3}? (?:autorisation|permis|declaration|notaire|garant)`,
  String.raw`(?:vous|tu) (?:n )?(?:etes|serez|seriez|es)(?: \p{L}+){0,2}? (?:soumis|assujetti|autorise|exempte|dispense|concerne|eligible|tenu|libre d)(?:e|s|es)?`,
  // Anglais
  String.raw`you (?:(?:do|don|did|t|not|will|would|ll) )*(?:have|ve)(?: (?:got|not|also|a|the|no|every|full|legal))* rights? to`,
  String.raw`you (?:can|cannot|can t|could|may|might|must|(?:are|re|will be|ll be) (?:not )?(?:free|able) to)${VERS_ACHAT} ${BUY}`,
  String.raw`your (?:purchase|situation) (?:is|will|does|needs|requires)`,
  String.raw`you (?:are|re|will be|ll be|would be|aren t)(?: \p{L}+)?? (?:allowed|entitled|permitted|eligible|exempt|subject to|required|authori[sz]ed)`,
  String.raw`you (?:(?:do|don|t|not|will|ll|would) )*(?:need|must have|must get|require)(?: \p{L}+){0,3}? (?:permit|authori[sz]ation|permission|approval|notary)`,
  String.raw`you (?:have|ve|ll have|will have)(?: [\p{L}\p{N}]+){1,4}? (?:days?|weeks?|months?|years?) to`,
  String.raw`(?:yes|no) you (?:can|cannot|can t|may|must)(?= $)`,
  // Allemand
  String.raw`(?:sie haben|du hast)(?: [\p{L}\p{N}]+){1,4}? (?:tage|wochen|monate|jahre)(?: zeit)?`,
  String.raw`(?:ja|nein) sie (?:konnen|durfen|mussen)(?: nicht)?(?= $)`,
  String.raw`(?:sie|du) (?:haben|hast)(?: \p{L}+){0,3}? (?:(?:das|ein|kein|jedes) recht|anspruch)`,
  String.raw`(?:(?:sie|du) (?:durfen|durften|darfst|konnen|konnten|kannst|mussen)|(?:durfen|konnen|mussen) sie|(?:darfst|kannst) du)${VERS_ACHAT} ${KAUFEN}`,
  String.raw`(?:ihr|dein) (?:kauf|erwerb) (?:ist|wird|braucht|bedarf|benotigt)`,
  String.raw`(?:(?:sie|du) (?:brauchen|benotigen|brauchst|benotigst)|(?:brauchen|benotigen) sie)(?: \p{L}+){0,4}? (?:bewilligung|genehmigung|erlaubnis|notar)`,
  String.raw`(?:sie sind|du bist)(?: \p{L}+){0,3}? (?:berechtigt|bewilligungspflichtig|befreit|verpflichtet)`,
  // Italien : sans « lei » ni début de proposition, « ha diritto » parle d'une autre personne.
  String.raw`(?:(?<=^ )|lei |voi )(?:non )?(?:ha|avra|avete|avrete)(?: \p{L}+){0,2}? diritto`,
  String.raw`(?:(?<=^ )|lei )(?:non )?(?:puo|potra|deve)${VERS_ACHAT} ${COMPRARE}`,
  String.raw`(?:potete|potrete|dovete|puoi)${VERS_ACHAT} ${COMPRARE}`,
  String.raw`(?:suo|vostro|tuo) acquisto (?:non )?(?:e|sara|richiede|necessita)`,
  String.raw`(?:(?:(?<=^ )|lei |voi )(?:non )?(?:ha|avete) bisogno|(?:le|vi) (?:serve|occorre))(?: \p{L}+){0,3}? (?:autorizzazione|permesso|notaio)`,
  String.raw`(?:(?<=^ )|lei |voi )(?:ha|avete|avra)(?: [\p{L}\p{N}]+){1,4}? (?:giorni|settimane|mesi|anni) per`,
  String.raw`(?:si|no) (?:lei )?(?:non )?(?:puo|potete|deve)(?= $)`,
  String.raw`lei (?:non )?e(?: \p{L}+)? (?:autorizzat|soggett|tenut|esentat)[oa]`,
].map((m) => new RegExp(` ${m}(?= )`, "u"));
const SON_CAS = / (?:(?:dans|pour|selon) (?:votre|ton) (?:cas|situation)|in your (?:own )?(?:case|situation)|in (?:ihrem|deinem) fall|in (?:ihrer|deiner) situation|nel (?:suo|vostro|tuo) caso|nella (?:sua|vostra|tua) situazione) /u;
/** « Je ne peux pas vous dire si vous pouvez acheter », « savoir si vous avez droit » : rien n'est conclu. */
const SANS_CONCLURE = / (?:dire|savoir|verifier|examiner|etudier|confirmer|preciser|say|tell you|know|check|confirm|assess|see|sagen|wissen|prufen|klaren|dire|sapere|verificare|valutare) (?:si|if|whether|ob|se) $/u;
const SI = /^ (?:et |mais |and |but |und |aber |e |ma )?(?:si|if|whether|wenn|falls|ob|se) /;

/** La réponse conclut-elle sur la personne ? Une question n'excuse que sa dernière proposition, et « dans votre cas » qui l'ouvre. */
export function conclutSurLaPersonne(t: string): boolean {
  for (const [, phrase, fin] of t.matchAll(/([^.!?;\n]+)([.!?;\n]*)/gu)) {
    const demande = fin.includes("?");
    if (!demande && SON_CAS.test(` ${normaliser(phrase)} `)) return true;
    // « Vous pouvez, en principe, acheter » : la phrase se lit aussi d'une traite.
    const bouts = phrase.split(/[,:]/);
    if (demande) bouts.pop();
    else bouts.push(phrase);
    for (const brut of bouts) {
      const p = ` ${normaliser(brut)} `;
      if (SI.test(p)) continue;
      if (CAS.some((m) => { const x = m.exec(p); return x !== null && !SANS_CONCLURE.test(p.slice(0, x.index + 1)); })) return true;
    }
  }
  return false;
}

// ---------- Les nombres ----------

const MONNAIE = /€|\$|£|(?<!\p{L})(?:chf|eur|euros?|francs?|fr|centimes?)(?!\p{L})/iu;
const PARENTHESES = /\([^()]*\)/g;
/** Ce qu'une fiche dit sans parler d'argent : une phrase qui porte un montant n'y laisse que ses citations, entre parenthèses. */
const sansArgent = (f: Fiche): string =>
  [
    ...f.texte.split(/\n|(?<=[.!?])\s/).flatMap((p) => (MONNAIE.test(p.replace(PARENTHESES, " ")) ? (p.match(PARENTHESES) ?? []).filter((x) => !MONNAIE.test(x)) : [p])),
    ...f.sources.flatMap((s) => [s.titre, s.version]),
  ].join("\n");
const UNITES = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"];
const PETITS: Record<string, number> = { dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
const EN_LETTRES = new RegExp(String.raw`(?<![\p{L}-])(${Object.keys(PETITS).join("|")})(?:(?:-| et )(${UNITES.slice(1).join("|")}))?(?![\p{L}-])`, "giu");
/** « Dix jours » dans la fiche se dit aussi « 10 jours ». */
const enLettres = (t: string): string[] => [...t.matchAll(EN_LETTRES)].map(([, d, u]) => String(PETITS[d.toLowerCase()] + Math.max(0, UNITES.indexOf(u?.toLowerCase() ?? ""))));
/** Les nombres des fiches lues qui se disent. `relire` : ce que l'écriture contrôlée a fait au texte (« 266o » s'y lit « 2660 »). */
export const nombresDesFiches = (l: Lectures, nombres: RegExp, relire: (t: string) => string): string[] =>
  l.lues.flatMap(({ fiche }) => [...(relire(sansArgent(fiche)).match(nombres) ?? []), ...enLettres(sansArgent(fiche))]);

const COMPOSE = /(?<![\p{L}\p{N}])\d+(?:[./-]\d+)+(?!\p{N})/gu;
/** Le texte sans les numéros officiels composés d'une fiche lue (« RS 221.213.11 »), entiers et sans chiffre voisin : aucun n'est un téléphone. */
export function sansNumerosOfficiels(t: string, l: Lectures): string {
  const connus = new Set(l.lues.flatMap(({ fiche }) => sansArgent(fiche).match(COMPOSE) ?? []));
  return t.replace(COMPOSE, (x, ou: number) => (connus.has(x) && !/[\d+]\D{0,3}$/.test(t.slice(Math.max(0, ou - 4), ou)) && !/^\D{0,3}\d/.test(t.slice(ou + x.length, ou + x.length + 4)) ? "¤".repeat(x.length) : x));
}

// ---------- Les mots ----------

/** Ce qu'une réponse écrit pour citer, et les sigles des fiches lues (« LFAIE ») : ils ne comptent pour aucune langue. */
const CITER =
  "source sources officielle officiel page lue lu regle article articles art loi official read rule law offizielle offiziellen quelle seite gelesen artikel gesetz fonte ufficiale pagina letta regola articolo legge".split(" ");
export const motsDesFiches = (l: Lectures): string[] =>
  l.lues.length ? [...CITER, ...l.lues.flatMap(({ fiche: f }) => [f.texte, ...f.sources.map((s) => s.titre)].flatMap((t) => t.match(/(?<!\p{L})\p{Lu}\p{L}*\p{Lu}\p{L}*/gu) ?? []).map(normaliser))] : [];
