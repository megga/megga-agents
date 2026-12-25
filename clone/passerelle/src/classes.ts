// Le classement des données (docs/clone-agent/12-confidentialite.md, « Les trois classes »).
//
// A : sensible (santé, comptes, identité officielle, juridique, secrets) : jamais à l'extérieur, même pseudonymisée.
// B : personnelle : à l'extérieur seulement pseudonymisée.
// C : neutre.
//
// Prototype : des règles (formats et vocabulaire). En production, un détecteur d'entités ouvert s'y ajoute, servi
// par les modèles maison. Dans le doute, la classe la plus haute.

import { enForme } from "../../commun/formes-unicode";
import type { Classe } from "../../commun/modele";

/** Ce qui fait passer un texte en classe A, avec le nom de la raison (sans la valeur, pour le journal). */
interface Detecteur {
  raison: string;
  trouve(texte: string): boolean;
}

const sansEspaces = (s: string) => s.replace(/[\s.-]/g, "");

/**
 * Les suites de groupes d'un passage trouvé, de toutes les longueurs. Un motif glouton avale le mot qui suit (« … 7034
 * merci » : « merc » passe pour un groupe d'IBAN) ou un code (« 4111 … 1111 123 », 19 chiffres faux) ; chaque suite est
 * essayée, pour que le vrai numéro ne passe jamais pour du texte (relecture de l'audit, 25.11.2026).
 */
export function suites(brut: string): string[] {
  const g = brut.split(/[\s.-]+/).filter(Boolean);
  const l: string[] = [];
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j <= g.length; j++) l.push(g.slice(i, j).join(""));
  return l;
}

/** Une suite de groupes qui a la forme d'une carte : un bloc de 13 à 19 chiffres, des groupes de quatre (le dernier de un à quatre), ou 4-6-5. */
const formeCarte = (s: string[]) =>
  (s.length === 1 && /^\d{13,19}$/.test(s[0])) ||
  (s.length >= 4 && s.slice(0, -1).every((x) => x.length === 4) && s[s.length - 1].length <= 4) ||
  (s.length === 3 && s[0].length === 4 && s[1].length === 6 && s[2].length === 5);

/**
 * Pour les cartes : le passage entier, comme avant, et seulement les suites qui ont la forme d'une carte. Toutes les suites
 * d'un numéro de commande, de deux téléphones ou de dates feraient passer une sur dix pour une carte (la clé de Luhn).
 */
export function suitesCarte(brut: string): string[] {
  const g = brut.split(/[\s.-]+/).filter(Boolean);
  const l = [g.join("")];
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j <= g.length; j++) if (formeCarte(g.slice(i, j))) l.push(g.slice(i, j).join(""));
  return l;
}

/** Ce qui sépare deux lignes, ou deux cellules d'un tableau. */
const ENTRE_CELLULES = /[\t\n\v\f\r\u2028\u2029]+/;
/** Les groupes de chiffres au bout d'une cellule, ou à son début : trente signes suffisent à une carte. */
const groupesA = (bout: string, place: 0 | -1) => bout.split(/[^0-9 .]/).at(place)!.split(/[ .]+/).filter(Boolean);
/**
 * Une carte dans un texte dont le sas a ôté les échappements (`lisible` : le résultat d'un outil, en JSON). Ses lignes et ses
 * cellules se suivent sans faire un seul numéro : un téléphone et le code postal dessous, ou une colonne d'années, passeraient
 * pour une carte une fois sur dix (la clé de Luhn). Une carte s'y lit donc dans une cellule, ou coupée une fois, avec sa forme.
 */
function carteEnCellules(t: string): boolean {
  let avant = "";
  for (const brute of t.split(ENTRE_CELLULES)) {
    if (!brute.trim()) continue;
    const ls = /\p{Nd}/u.test(brute) ? lectures(brute) : [""];
    if (ls === null || ls.some(carteDans)) return true;
    const cellule = ls.at(-1)!.trim();
    const [a, b] = [groupesA(avant.slice(-30), -1), groupesA(cellule.slice(0, 30), 0)];
    for (let i = 0; i < a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        const s = [...a.slice(i), ...b.slice(0, j)];
        if (formeCarte(s) && luhn(s.join(""))) return true;
      }
    avant = cellule;
  }
  return false;
}

/** IBAN : forme et clé de contrôle (mod 97). */
function ibanValide(brut: string): boolean {
  const s = sansEspaces(brut).toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const tourne = s.slice(4) + s.slice(0, 4);
  let reste = 0;
  for (const c of tourne) {
    const v = /\d/.test(c) ? c : String(c.charCodeAt(0) - 55);
    for (const ch of v) reste = (reste * 10 + Number(ch)) % 97;
  }
  return reste === 1;
}

/** Numéro de carte : 13 à 19 chiffres et clé de Luhn. */
function luhn(brut: string): boolean {
  const s = sansEspaces(brut);
  if (!/^\d{13,19}$/.test(s)) return false;
  let somme = 0;
  for (let i = 0; i < s.length; i++) {
    let d = Number(s[s.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    somme += d;
  }
  return somme % 10 === 0;
}

/** Un concept de santé ou de droit, décliné dans les quatre langues des clients (et l'espagnol, quand il y est). */
interface ConceptA {
  concept: string;
  /**
   * Ce qui ne doit pas précéder le mot (une adresse, un cyclone), et ce par quoi il ne doit pas commencer (« bipolar
   * transistor »), quelle que soit la langue qui le trouve : les quatre langues d'un concept forment un seul motif.
   */
  avant?: string;
  sauf?: string;
  fr: string;
  en: string;
  de: string;
  it: string;
  es?: string;
}

/** Un âge de moins de 18 ans, ou une suite d'âges (« 6 et 9 »), en chiffres ou en lettres ; jamais un intervalle (« 3 à 6 »). */
const age = (mots: string, et: string) => String.raw`(?:(?:1[0-7]|[1-9]|${mots})(?!\w)(?:(?:,| ${et}|, ${et}) (?:1[0-7]|[1-9]|${mots})(?!\w)){0,4})`;
const AGE = {
  fr: age("un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix-sept", "et"),
  en: age("one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen", "and"),
  de: String.raw`(?:(?:1[0-7]|[1-9]|zwei|drei|vier|fue?nf|sechs|sieben|acht|neun|zehn|elf|zwoe?lf|dreizehn|vierzehn|fue?nfzehn|sechzehn|siebzehn)(?: und (?:1[0-7]|[1-9]|zwei|drei|vier|fue?nf|sechs|sieben|acht|neun|zehn|elf|zwoe?lf|dreizehn|vierzehn|fue?nfzehn|sechzehn|siebzehn)){0,4})`,
  it: age("due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette", "e"),
} as const;
/** Une somme : « 8500 », « 8 500 », « 8'500 », « 8.500 » ; pas une teneur (« Gehalt von 5000 mg »), des points ou des vues. */
const SOMME = String.raw`(?:\d{1,3}(?:[ '.,]\d{3})+|\d{4,6})(?!\d)(?! ?(?:mg|ml|kg|g|km|punkte|points?|punti|vues|views)(?!\w))`;
/** Une somme seule : la fourchette d'une annonce (« 45 000 à 50 000 € ») n'en est pas une. */
const MONTANT = String.raw`${SOMME}(?! ?(?:€|euros?|eur|chf|francs?|fr\.?|k)? ?(?:[àa]|-|et|bis|to|and|und|a|e) ?(?:€|chf|eur)? ?\d)`;
/** Les convictions, comme on les dit d'une personne. « Orthodoxe » seul est aussi une méthode. */
const FOI = { fr: String.raw`musulmane?s?|juifs?|juives?|catholiques?|protestante?s?|bouddhistes?|hindoue?s?|hindouistes?|ath[ée]es?|mormone?s?|[ée]vang[ée]liques?|t[ée]moins? de j[ée]hovah|chr[ée]tien(?:ne)?s?|croyante?s?` } as const;
/** Les partis et leurs sigles, seulement après un vote ou une adhésion : seuls, « PS » ou « SP » sont aussi autre chose. */
const PARTI = {
  fr: String.raw`udc|plr|ps|pss|verts|vert-e-s|[ée]cologistes|rn|rassemblement national|lfi|france insoumise|lr|r[ée]publicains|modem|pcf|reconqu[êe]te|macron|le pen|m[ée]lenchon|mcg|socialistes?|communistes?|extr[êe]me[- ](?:droite|gauche)|gauche|droite|ptb|vlaams belang`,
  en: String.raw`labour|tory|tories|conservatives?|democrats?|democratic|republicans?|reform uk|lib dems?|greens|trump|biden|harris|gop|snp`,
  de: String.raw`svp|sp(?! ?\d)|fdp|glp|afd|cdu|csu|spd|bsw|oe?vp|fpoe?|neos|(?:gruene|grue?nen|linken?)(?= ?[.,!?;)]|$| (?:und|seit|weil|wie|aber)(?!\w))`,
  it: String.raw`lega|pd|fratelli d'italia|forza italia|movimento (?:5|cinque) stelle|m5s|meloni|salvini|udc|plr|verdi|rifondazione`,
} as const;

/**
 * La santé et le droit, un concept par ligne, tenus au même niveau en français, anglais, allemand et italien : un concept
 * ajouté dans une langue l'est dans les quatre (essai : test/classe-a-langues.test.ts).
 *
 * Ils se lisent sur la lecture du vocabulaire (`lectureVocabulaire`) de chaque lecture du texte : les apostrophes en « ' »,
 * les tirets en « - », toute suite de blancs en une espace, « _ » en espace, un mot en CamelCase coupé. Une exclusion écrite
 * avec une espace vaut donc aussi pour deux espaces ou une fin de ligne. Les motifs sont écrits sans accents : la lecture
 * signe à signe (`lectures`) retire les marques (« Ärztin » y devient « Arztin »), et \b ne compte pas une lettre accentuée
 * comme une lettre dans le texte tel quel. Une voyelle allemande à tréma s'écrit aussi suivie d'un e (« Aerztin ») : le
 * motif porte « ae? » à sa place. Seule exception aux accents, « disabilità » : sans accent, c'est le verbe « désactive ».
 * La fin d'un mot se lit par (?!\w), qui vaut \b après une lettre ASCII et reste juste après une lettre accentuée.
 *
 * Un mot ambigu seul n'y entre pas, ou seulement dans une tournure sans doute : Gericht (le plat), Recht, Verfahren,
 * Prozess, Praxis, Behandlung, Pflege, Rezept, Anzeige, Richter, Krebs (le crabe, un nom de famille), sucht (le verbe),
 * klagen ; processo, causa, cura, ricetta, paziente, dottore, legale, giudice, litigio, autista (le chauffeur) ; patient,
 * droit, juge, santé, clinique, plaintes et litiges d'un service client ; trial, court, judge, complaint, disabled, aids,
 * custody, sue, verdict. Le notaire, la poursuite pour dettes (Betreibung), les primes et contrats d'assurance maladie n'y
 * sont pas : une caisse maladie ne fait A qu'avec une maladie ou un soin (choix de Julien, PR 648). Un faux positif renvoie
 * toute une tâche aux modèles maison, ou bloque une action.
 *
 * Chaque motif part d'un début de mot (\b) et ne lit qu'un mot ou une courte tournure depuis là : le temps reste linéaire.
 */
export const CONCEPTS_A: readonly ConceptA[] = [
  // Santé
  {
    concept: "diagnostic",
    sauf: String.raw`diagnosti\w* (?:immobilier|[ée]nerg|de performance|technique|amiante|plomb|termites|dpe|du (?:v[ée]hicule|moteur|syst[èe]me|r[ée]seau))`,
    fr: String.raw`diagnosti\w*`,
    en: String.raw`diagnosed|(?:medical|clinical|psychiatric|cancer|terminal|his|her|my|their) diagnos(?:is|es)`,
    de: String.raw`(?:die|eine|meine|deine|seine|ihre|ihrer|seiner|ae?rztliche[nr]?|medizinische[nr]?) diagnose\w*|diagnose:|diagnostiz\w*`,
    it: String.raw`diagnosi|diagnosticat[oaie]`,
  },
  {
    concept: "ordonnance et médicaments",
    sauf: String.raw`prescriptions? (?:techniques?|de (?:vente|s[ée]curit[ée]|montage|pose|mise en [œo]uvre|construction|l'architecte)|g[ée]n[ée]rales|particuli[èe]res|r[ée]glementaires|d'(?:usage|entretien|utilisation|installation))|\w*medikamentenschra?e?nk\w*`,
    fr: String.raw`ordonnances?|m[ée]dicaments?|antibiotiques?|antid[ée]presseurs?|m[ée]thadone|antir[ée]trovira\w*|insuline|(?:sous|prend du|prendre du|traitement au) lithium`,
    en: String.raw`prescriptions?|medications?|medicines?|antibiotics?|antidepressants?|methadone|antiretrovira\w*|insulin|(?:on|takes|taking|prescribed) lithium`,
    de: String.raw`\w*medikament\w*|antibiotik\w*|antidepressiv\w*|\w*pharmaka|methadon\w*|antiretrovira\w*|insulin\w*|(?:nimmt|nehme|nehmen|unter|bekommt) lithium`,
    it: String.raw`farmac[oi]|antibiotic[oi]|antidepressiv[oi]|psicofarmac[oi]|metadone|antiretrovira\w*|insulina|(?:prende il|prendo il|in terapia con|sotto|assume) litio`,
  },
  {
    concept: "médical",
    sauf: String.raw`m[ée]dical (?:insurance|aid)|medizin(?:technik|produkt)\w*`,
    fr: String.raw`m[ée]dica\w*|m[ée]decine|(?:probl[èe]mes?|[ée]tat|raisons?) de sant[ée]|certificat m[ée]dical`,
    en: String.raw`medical\w*|health (?:condition|issues?|problems?|records?)|sick note|doctor's note`,
    de: String.raw`medizin\w*|ae?rztlich\w*|gesundheit(?:szustand|sproblem\w*|lich\w*)|arbeitsunfae?hig\w*`,
    it: String.raw`medica|medicina|(?:stato|problemi?|motivi) di salute|certificato medico`,
  },
  {
    concept: "médecin",
    avant: String.raw`famiglia |casa |villa |palazzo |cappelle |de' `,
    sauf: String.raw`doctors? of (?:philosophy|science|law|arts|letters|business|education|music|divinity)`,
    fr: String.raw`m[ée]decins?|chez (?:le|mon|un) (?:docteur|toubib)|(?:chez )?(?:le|la|mon|ma|son|sa|votre|notre) g[ée]n[ée]raliste`,
    en: String.raw`doctors?|physicians?|medics?|(?:my|our|your|his|her|the) gp|gp (?:appointment|surgery)`,
    // Le dentiste (Zahnarzt) en est ; le vétérinaire (Tierarzt), le thé noir (Schwarztee), « verharzt » non.
    de: String.raw`(?!\w*(?:tier|schw|verh)ae?rzt)\w*ae?rzt\w*|(?:beim|zum) doktor`,
    it: String.raw`medic[oi]|medichessa|dal (?:dottore|medico)`,
  },
  {
    concept: "soignants",
    sauf: String.raw`dermatolog\w*(?: |-)(?:test\w*|cosm[ée]ti\w*|getestet|testat[oa])|dermatologically|dermatologicamente|neurolog\w* of design`,
    fr: String.raw`infirmi\w*|aides?-soignant\w*|sages?-femmes?|ost[ée]opathes?|chirurg\w*|p[ée]diatres?|gyn[ée]co(?:logues?)?|dentistes?|kinés?|(?:chez (?:le|la|mon|ma|un|une) |s[ée]ances? de |rendez-vous (?:chez le|de) |mon |ma |du |au )kines?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    en: String.raw`nurses?|nursing (?:home|care)|midwi(?:fe|ves)|osteopaths?|surgeons?|surger(?:y|ies)|pediatricians?|gyn(?:a)?ecologists?|paramedics?|dentists?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    de: String.raw`krankenpfleg\w*|krankenschwester\w*|altenpfleg\w*|pflege(?:fach\w*|kraft\w*|heim\w*|dienst\w*|personal|bedue?rftig\w*)|spitex|hebamme\w*|osteopath\w*|chirurg\w*|gynae?kolog\w*|physio(?:s|termin\w*|praxis)?|(?:onko|kardio|neuro|dermato)log\w*`,
    it: String.raw`infermier\w*|badant[ei]|ostetric\w*|osteopat[ai]|chirurg\w*|pediatr[ai]|ginecolog[oaie]|dentist[ai]|fisio|(?:onco|cardio|neuro|dermato)log[oaie]\w*`,
  },
  {
    concept: "psychologue et psychiatre",
    fr: String.raw`psychologues?|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    en: String.raw`psychologists?|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    de: String.raw`\w*psycholog(?:e|en|in|innen)|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    it: String.raw`psicolog[oaie]|\w*psichiatr\w*|schizofreni\w*`,
  },
  {
    concept: "thérapie",
    fr: String.raw`\w*therap\w*|chimio`,
    en: String.raw`\w*therap\w*|chemo`,
    de: String.raw`\w*therap\w*|chemo`,
    it: String.raw`(?:psico|fisio|chemio|radio|logo|ergo|immuno)?terap\w*|chemio`,
    es: String.raw`terapia`,
  },
  {
    // Une caisse ou une assurance maladie seule n'est pas un soin : ses primes et ses contrats restent hors de la classe A.
    concept: "maladie",
    // Une rue (« Krankenhausstrasse 2 »).
    sauf: String.raw`\w*krankenhaus(?:strasse|stra[sß]e|gasse|weg|platz|allee)\w*`,
    fr: String.raw`(?<!(?:assurances?|caisses?|cotisations?|primes?)[- ])maladies?|malades?`,
    en: String.raw`illness\w*|diseases?|sick (?:leave|days?|pay)`,
    de: String.raw`(?!kinderkrankheit)\w*krankheit\w*|erkrank\w*|(?<!das |es )(?:bin|ist|sind|bist|seid|war|waren|wurde|wurden|werde|seit|schwer|chronisch|psychisch) krank|todkrank\w*|krankgeschrieben|krankmeldung\w*|krankschreibung\w*|kranken(?!kasse|versicher)\w*`,
    it: String.raw`(?<!(?:assicurazion[ei]|cass[ae]) )malatti\w*|(?<!cass[ae] )malat[oaie]`,
    es: String.raw`enfermedad\w*`,
  },
  {
    // Le nom, ou l'adjectif dans une tournure de soin : « allergic to scope creep » (le catalogue) n'en est pas une.
    concept: "allergie",
    fr: String.raw`allergies?|(?:r[ée]actions?|asthme|rhinite|choc) allergiques?|allergiques? (?:aux?|[àa] la|[àa] l'|au) (?:arachides|noix|fruits [àa] coque|gluten|lactose|pollens?|chats?|acariens|p[ée]nicilline|piq[ûu]res?|abeilles|gu[êe]pes|crustac[ée]s|fruits de mer|[œo]ufs?|lait|soja|bl[ée]|latex|poils|poissons?|antibiotiques?|m[ée]dicaments?)`,
    en: String.raw`allerg(?:y|ies)|allergic (?:reactions?|rhinitis|asthma|shock)|allergic to (?:\w+ )?(?:nuts|peanuts|tree nuts|shellfish|penicillin|gluten|lactose|pollen|cats?|dogs?|dust|latex|eggs?|milk|dairy|soy|wheat|seafood|fish|bees?|wasps?|antibiotics?|medications?|stings?)`,
    de: String.raw`allergie(?:n)?|allergiker\w*|allergische[nrs]? (?:reaktion\w*|schock|asthma|schnupfen)|allergisch (?:gegen|auf) (?:\w+ )?(?:nue?sse|erdnue?sse|gluten|laktose|pollen|katzen|hunde|hausstaub|penicillin|latex|eier|milch|soja|weizen|meeresfrue?chte|fisch|bienen|wespen|antibiotika|medikamente)`,
    it: String.raw`allergi(?:a|e)|(?:reazion[ei]|asma|rinite|shock) allergic[oaih]e?|allergic[oaih]e? (?:a|al|alla|alle|ai|agli) (?:arachidi|noci|frutta a guscio|glutine|lattosio|polline|pollini|gatti|cani|acari|penicillina|lattice|uova|latte|soia|frumento|crostacei|frutti di mare|pesce|api|vespe|antibiotici|farmaci)`,
  },
  {
    concept: "maladies chroniques",
    fr: String.raw`diab[èe]t\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|[ée]pilep\w*|scl[ée]rose en plaques|autism\w*|autistes?|autistique\w*`,
    en: String.raw`diabet\w*|alzheimer'?s?|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)(?:'?s)?|epilep\w*|multiple sclerosis|autism\w*|autistic\w*`,
    de: String.raw`diabet\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|epilep\w*|multiple sklerose|autismus|autist(?:in|innen|en)|autistisch\w*`,
    it: String.raw`diabet\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|epiless\w*|sclerosi multipla|autismo|autistic[oaih]e?`,
  },
  {
    concept: "cancer",
    avant: String.raw`mechanic |code |data |design `,
    fr: String.raw`cancers?|tumeurs?|leuc[ée]mi\w*|biopsies?|m[ée]tastase\w*`,
    en: String.raw`cancers?|tumou?rs?|leuka?e?mi\w*|biops(?:y|ies)|metasta\w*`,
    de: String.raw`\w*tumor\w*|leukae?mi\w*|biopsie\w*|metasta\w*|(?:brust|darm|lungen|haut|prostata|blut|magen|knochen|gebae?rmutterhals|bauchspeicheldrue?sen|hoden|eierstock)krebs|krebs(?:erkrank\w*|diagnose|patient\w*|behandlung|therapie|zell\w*|vorsorge|leiden)|(?:hat|habe|hast|hatte|an|gegen) krebs`,
    it: String.raw`cancro|tumor[ei]|leucemi\w*|biopsi[ae]|metasta\w*`,
  },
  {
    concept: "santé courante",
    sauf: String.raw`heart attack (?:sale|deal|price|offer)s?`,
    fr: String.raw`avc|infarctus|crises? cardiaques?|h[ée]patites?|aux urgences|prises? de sang|analyses? de sang|r[ée]sultats? d'analyses? (?:de sang|m[ée]dicales|sanguines)|arr[êe]ts? de travail|covid long|positi(?:f|ve) au covid|(?:j'ai|il a|elle a|ils ont|ai eu|a eu|attrap[ée]e?) (?:le )?covid|infections? sexuellement transmissibles?|d[ée]pistage (?:des |d'une )?(?:ist|mst)|(?:parcours|une|la|en) pma|f[ée]condation in vitro|assurance[- ]invalidit[ée]|rente ai|dialyses?|(?:(?:mon|ma|son|sa|une|leur|passer une|pass[ée]e? une) |l'|r[ée]sultats? de (?:l'|mon |son )?)irm`,
    en: String.raw`(?:had|has|have|suffered|suffering|after) a stroke|stroke patients?|heart attacks?|hepatitis|emergency room|(?:in|to) the er|blood (?:tests?|work)|long covid|(?:tested|tests) positive for covid|(?:have|has|had|got|caught) covid|sexually transmitted|stds|stis|an (?:std|sti)|ivf|disability insurance|dialysis|(?:my|his|her|their|an|the) mri(?: scan)?|mri (?:scan|results)`,
    de: String.raw`schlaganfall\w*|\w*infarkt\w*|hepatitis|notaufnahme|blutuntersuchung\w*|blutwerte|blutbild|long covid|(?:positiv auf|habe|hat|hatte) (?:corona|covid)|corona-?positiv|kue?nstliche befruchtung|ivf|iv-(?:rente|anmeldung|stelle|verfahren|entscheid|abkla?e?rung\w*)|invalidenversicherung|dialyse\w*|(?:ein|eine|das|mein|meine|zum|im) (?:mrt|mri)|mrt-(?:termin|untersuchung|bild\w*)`,
    it: String.raw`ictus|(?:un|l'|ha avuto un|colpito da) infarto|infarto (?:del miocardio|cardiaco)|epatite|pronto soccorso|(?:esami|analisi) del sangue|long covid|positiv[oa] al covid|(?:ho|ha|hanno|avuto|preso) (?:il )?covid|malattie sessualmente trasmissibili|(?:la|una) pma|procreazione (?:medicalmente )?assistita|fecondazione assistita|rendita ai|dialisi|risonanza magnetica|(?:la|una|mia|sua) rmn`,
  },
  {
    concept: "dépression et santé mentale",
    sauf: String.raw`(?:d[ée]pressions?|depression(?:en|i|e)?) (?:atmosph|atmosf|tropic)`,
    avant: String.raw`tropical |tropicale |tropische |tropischen |tropicali `,
    fr: String.raw`d[ée]pressions?|d[ée]pressi(?:f|fs|ve|ves)|suicid\w*`,
    en: String.raw`depressions?|depressive|(?:i'm|i am|i was|i've been|he's|she's|he is|she is|he was|she was|they're|they are|you're|you are|feel|feels|feeling|felt|clinically|severely) depressed|suicid\w*`,
    de: String.raw`depression(?:en)?|depressiv\w*|suizid\w*|selbstmord\w*`,
    it: String.raw`depression[ei]|depress[oa]|suicid\w*`,
  },
  {
    concept: "santé mentale et dépendances",
    sauf: String.raw`bipolar\w* (?:transistor\w*|junction|stepper|motor\w*|electrode\w*|elektrode\w*|plate\w*|cell\w*)|adhd-(?:friendly|aware)`,
    fr: String.raw`sant[ée] mentale|troubles? anxieux|anxi[ée]t[ée] g[ée]n[ée]ralis[ée]e|crises? d'(?:angoisse|anxi[ée]t[ée])|souffre d'anxi[ée]t[ée]|(?:fait|faire|fais|en|un|son|mon|ma|sa|leur|apr[èe]s (?:un|son|mon|sa)) burn-?out|burn-?out depuis|bipolaires?|tdah|alcooliques?|alcoolisme|addictions?|d[ée]pendance (?:[àa] l'alcool|aux? (?:drogues?|jeux?|opiac[ée]s|m[ée]dicaments?)|affective)|toxicomane\w*|d[ée]sintox\w*|sevrage (?:alcoolique|tabagique|aux? \w+)|anorexi\w*|boulimi\w*|toxicomani\w*|(?<!du )(?<!de l')sevrages?(?! (?:du |de (?:l'|la |mon |ma |son |sa )?)?(?:b[ée]b[ée]|nourrisson|enfant|allaitement|sein|chaton|veau|agneau|chiot))|(?:suivi|accompagnement|soutien) psychologique`,
    en: String.raw`mental health|anxiety (?:disorder|attacks?)|social anxiety|panic attacks?|suffers? from anxiety|(?:recovering from|suffering from|suffers from|had|has|have|in|after|my|his|her|their) (?:a )?burn-?out|burn-?out since|burned out|burnt out|bipolar|adhd|alcoholics?|alcoholism|addiction|drug addicts?|in rehab|rehab (?:center|centre|clinic|facility)|went to rehab|(?:in|through) (?:withdrawal|detox)|anorexi\w*|bulimi\w*|substance abuse|drug abuse|withdrawal symptoms|psychological (?:support|counselling|counseling|treatment)|counsell?ing sessions`,
    de: String.raw`psychische (?:gesundheit|erkrankung\w*|probleme|stoe?rung\w*)|angststoe?rung\w*|panikattacke\w*|(?:ein|einen|einem|im|mein|meinen|sein|seinen|ihr|ihren|hat|hatte|habe|nach dem|nach einem|wegen|wegen eines|wegen einem) burn-?outs?|burn-?out seit|bipolar\w*|adhs|alkoholkrank\w*|alkoholiker\w*|(?:alkohol|drogen|spiel|mager|ess|tabletten|medikamenten|nikotin|heroin|kokain|opiat)sucht\w*|sucht(?:klinik|kranke?\w*|krankheit|beratung|therapie|problem\w*|erkrank\w*|mittel)\w*|(?:alkohol|drogen|spiel|tabletten)?sue?chtig\w*|reha(?:-?klinik(?:en)?|-?zentrum|-?zentren|aufenthalt\w*)?|(?:alkohol|drogen|nikotin|heroin|opiat|medikamenten)entzug\w*|entzugs(?:klinik|therapie|programm|erscheinung)\w*|(?:im|in den|kalten|kalter) entzug|bulimi\w*|anorexi\w*|drogenabhae?ngig\w*|psychologische (?:betreuung|begleitung|behandlung|unterstue?tzung)`,
    it: String.raw`salute mentale|disturb[oi] (?:d'ansia|bipolare|alimentar[ei]|mental[ei])|attacchi? di panico|(?:attacchi|crisi|soffre) d'ansia|(?:un|in|il suo|il mio|ha avuto un|avuto un|dopo un) burn-?out|burn-?out da|bipolare|adhd|alcolizzat[oaie]|alcolista|dipendenza (?:da|dall'|dalla|dal|dai|dagli|dalle) ?(?:alcol|alcool|droga|droghe|gioco|farmaci|cocaina|eroina)|tossicodipenden\w*|(?:centro di |in )riabilitazione|riabilitazione (?:motoria|cardiologica|neurologica|psichiatrica)|anoressi\w*|bulimi\w*|crisi di astinenza|astinenza da|(?:supporto|sostegno|percorso|aiuto) psicologico`,
  },
  {
    concept: "grossesse",
    sauf: String.raw`enceintes? (?:bluetooth|connect|portable|acoustique|sans fil|sonore|hi-?fi|de (?:s[ée]curit[ée]|l'[ée]tablissement|la ville|du ch[âa]teau)|ext[ée]rieure|fortifi[ée]e)`,
    fr: String.raw`grossesses?|enceintes?|avortements?|fausses? couches?|ivg`,
    en: String.raw`pregnan\w*|abortions?|miscarriages?`,
    de: String.raw`\w*schwanger\w*|abtreibung\w*|fehlgeburt\w*`,
    it: String.raw`incinta|gravidanz[ae]|abort[oi]`,
    es: String.raw`embarazada`,
  },
  {
    concept: "hospitalisation",
    sauf: String.raw`hospitals? (?:road|street|st|lane|avenue|ave|drive|hill|way|square)|\w*(?:spital|krankenhaus|klinik|ospedale)(?:strasse|stra[sß]e|gasse|weg|platz|allee)\w*`,
    avant: String.raw`(?:rue|avenue|av\.|chemin|place|route|boulevard|bd|quai|impasse|all[ée]e|passage|sentier) (?:de l'|de la |du |des |de )?|(?:via|viale|piazza|piazzale|vicolo|corso|largo) (?:dell'|del |della |degli )?|(?:tier|fahrrad|velo|handy|puppen|auto|computer|pc|schuh|uhren)-`,
    fr: String.raw`hospitalis\w*|h[ôo]pita(?:l|ux)`,
    en: String.raw`hospitali[sz]\w*|hospitals?`,
    // Spital et Klinik en fin de mot composé (Kantonsspital, Privatklinik), pas une rue (Spitalgasse) ni un atelier (Velo-Klinik).
    de: String.raw`hospitalisi\w*|\w*spital(?:ae?ler|ae?lern|s|aufenthalt|eintritt)?|krankenhaus\w*|(?!\w*(?:tier|fahrrad|velo|handy|puppen|auto|computer|pc|schuh|uhren)klinik)\w*klinik(?:um|en|aufenthalt)?`,
    it: String.raw`ospedal\w*|ricoverat[oaie]|ricovero (?:in|ospedaliero)`,
  },
  {
    concept: "séropositivité",
    fr: String.raw`s[ée]ropo(?:s|sitif\w*|sitiv\w*)?|vih|sida`,
    en: String.raw`hiv`,
    de: String.raw`hiv-positiv\w*|hiv`,
    it: String.raw`sieropositiv[oaie]|hiv`,
  },
  {
    concept: "handicap",
    fr: String.raw`handicap\w*|invalidit[ée]|infirmit[ée]s?`,
    en: String.raw`disabilit(?:y|ies)|invalidity`,
    de: String.raw`(?:mit|eine[rn]?|seine[rn]?|ihre[rn]?|meine[rn]?|deine[rn]?|unsere[rn]?|geistige[rn]?|koe?rperliche[rn]?|psychische[rn]?|schwere[rn]?|kognitive[rn]?) behinderung(?:en)?|behindertenausweis\w*|schwerbehindert\w*|invaliditae?t\w*`,
    // « disabilità » avec son accent ; sans lui, c'est le verbe (« disabilita la notifica »), sauf dans une tournure de nom.
    it: String.raw`disabilit[àÀ]|disabilita'|(?:la|sua|mia|tua) disabilita (?:di|del|della|dei|delle)|(?:con|portatore di|portatori di|affett[oa] da) disabilita|disabil[ei]|invalidit[àÀ]`,
  },
  {
    concept: "violences",
    sauf: String.raw`rape ?seed\w*|rapes? (?:oil|field)`,
    fr: String.raw`violences? (?:conjugales?|domestiques?|sexuelles?)|viols?|agressions? sexuelles?|harc[èe]lement sexuel|abus sexuels?|attouchements?|ordonnance de protection|inceste|p[ée]dophil\w*`,
    en: String.raw`domestic (?:violence|abuse)|rapes?|raped|raping|rapists?|sexual(?:ly)? (?:assault\w*|abuse\w*|harass\w*)|restraining order|child abuse|incest|pedophil\w*`,
    de: String.raw`hae?usliche gewalt|vergewaltig\w*|sexuelle[nr]? (?:belae?stigung|gewalt|ue?bergriff\w*|missbrauch)|sexueller missbrauch|kindesmissbrauch|kontaktverbot\w*|rayonverbot\w*|annae?herungsverbot\w*|gewaltschutz\w*|inzest`,
    it: String.raw`violenz[ae] (?:domestic[ah]e?|sessual[ei]|di genere)|stupr[oi]|stuprat[oaie]|molestie sessuali|abus[oi] sessual[ei]|ordine (?:restrittivo|di protezione)|divieto di avvicinamento|pedofil\w*|incesto|femminicidi\w*`,
  },

  // Droit
  {
    concept: "avocat",
    sauf: String.raw`avocats? (?:bien |tr[èe]s )?m[ûu]rs?|avocats? (?:et|aux) crevettes`,
    avant: String.raw`[0-9] |salade d'|toast [àa] l'|tartine [àa] l'|pur[ée]e d'`,
    fr: String.raw`avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?`,
    en: String.raw`lawyers?|attorneys?|solicitors?|barristers?|paralegals?|legal (?:counsel|advisor)`,
    de: String.raw`\w*anwalt\w*|advokat\w*|jurist(?:in|innen|en)?|rechtsberat\w*|strafverteidig\w*`,
    it: String.raw`avvocat\w*|giurist[aei]|consulent[ei] legal[ei]`,
    es: String.raw`abogad[oa]s?`,
  },
  {
    concept: "huissier",
    fr: String.raw`huissiers?`,
    en: String.raw`bailiffs?`,
    de: String.raw`gerichtsvollzieher\w*`,
    it: String.raw`ufficial[ei] giudiziari[oi]`,
  },
  {
    concept: "procès",
    sauf: String.raw`proc[èe]s[- ]verba`,
    fr: String.raw`proc[èe]s|judiciair\w*|prud'?hom\w*|en justice|cour d'(?:appel|assises)|cour de cassation|assignations? (?:en justice|[àa] compara[iî]tre)|jugements? (?:rendu|du tribunal|de divorce|d[ée]finitif|par d[ée]faut)|(?:le|un) jugement a [ée]t[ée] rendu|convoqu[ée]e?s? (?:au commissariat|[àa] la gendarmerie|par la police|au tribunal|devant le juge)|convocation (?:au commissariat|[àa] la gendarmerie|de la police|au tribunal)|sursis (?:avec mise [àa] l'[ée]preuve|probatoire)|(?:peine|prison|emprisonnement|mois|ans) (?:de prison )?avec sursis|demandes? d'asile|requ[ée]rant(?:e|s|es)? d'asile|demandeu(?:r|se|rs|ses) d'asile`,
    en: String.raw`lawsuits?|sued|court (?:case|hearing|order|date|ruling)s?|in court|courtroom|judicial\w*|subpoena\w*|(?:we're|i'm|they're|we are|i am|they are|he's|she's|is|are) suing|(?:going to|will|gonna|threatened to|want to|decided to) sue (?:them|him|her|us|you|me|the|my|our|their)|pleaded (?:guilty|not guilty)|pled guilty|on probation|probation officer|(?:on|out on|released on|granted|denied) parole|parole (?:officer|board|hearing)|guilty verdict|jury verdict|(?:the )?court ruled|small claims court|criminal trial|on trial|stand trial|(?:the )?judge ruled|summoned (?:to court|by the police)|police summons|asylum (?:applications?|seekers?|claims?|requests?|cases?)|applied for asylum`,
    de: String.raw`(?:gerichts|straf|zivil)prozess\w*|(?:straf|ermittlungs|gerichts|zivil|schlichtungs|scheidungs|asyl)verfahren\w*|schlichtungs(?:stelle|behoe?rde)\w*|gerichtlich\w*|gerichts(?:termin|verhandlung|urteil|beschluss|kosten|akte)\w*|das urteil ist gefallen|urteil des \w*gerichts|berufung (?:einlegen|eingelegt|einreichen|eingereicht)|in berufung (?:gehen|gegangen)|vorladung\w*|(?:auf|zur|ohne|mit) bewae?hrung|bewae?hrungs(?:strafe|helfer\w*|frist|auflage\w*)\w*|asyl(?:antrag|gesuch|bewerber|suchend|verfahren)\w*`,
    it: String.raw`processo (?:penale|civile)|causa (?:legale|civile|penale|di divorzio)|(?:fare|fatto|faccio|fa) causa|giudiziari\w*|giudizial[ei]|sentenz[ae] (?:del tribunale|di (?:primo grado|appello|condanna|divorzio|separazione)|definitiva|della corte)|citazion[ei] in giudizio|citat[oa] in giudizio|ricorso in appello|corte d'(?:appello|assise)|corte di cassazione|libert[àa] (?:vigilata|condizionale)|affidamento in prova|convocat[oa] (?:in questura|dai carabinieri|in procura|dalla polizia)|richiest[ae] d'asilo|richiedent[ei] asilo|domand[ae] d'asilo`,
    es: String.raw`demanda judicial`,
  },
  {
    concept: "tribunal",
    fr: String.raw`tribuna(?:l|ux)\w*|juge (?:d'instruction|des enfants|aux affaires familiales)|devant (?:le|la) juge`,
    en: String.raw`tribunal\w*`,
    // Les tribunaux nommés (Bezirksgericht, Handelsgericht…), jamais un plat (Hauptgericht, Fischgericht) ni « gerichtet ».
    de: String.raw`vor gericht|\w*(?:amts|bezirks|land|landes|kantons|ober|bundes|arbeits|familien|straf|zivil|verwaltungs|schieds|sozial|jugend|appellations|kassations|berufungs|kriminal|handels|miet|finanz|steuer|patent|militae?r|schwur|schoe?ffen|kreis|polizei|friedens|insolvenz|nachlass|vormundschafts|verfassungs|vollstreckungs|register|scheidungs)gericht(?:s|e|en|es|shof)?|gerichtshof\w*|gericht (?:hat|hatte) (?:entschieden|geurteilt|verurteilt|abgewiesen|festgestellt|angeordnet)|gericht (?:entschied|urteilte|verurteilte|ordnete)`,
    it: String.raw`tribunal[ei]|giudice (?:di pace|istruttore|tutelare|del lavoro|penale|civile|delle indagini)|davanti al giudice`,
  },
  {
    // La plainte d'un client (« gestion des plaintes », SAV) n'en est pas une : seulement la plainte en justice.
    concept: "plainte",
    sauf: String.raw`denunci[ae] dei redditi`,
    fr: String.raw`port(?:e|es|ons|ez|ent|er|ais|ait|erai|era|erons|eront)? plainte|(?:d[ée]p[ôo]t|d[ée]pos[ée]e?s?|retir[ée]e?s?|classement) (?:de |d'une |une |sa |ma |la |leur |notre )?plainte|plaintes? (?:contre|p[ée]nales?|aupr[èe]s de la police|pour (?:vol|agression|harc[èe]lement|viol|escroquerie|fraude|diffamation|violences?))`,
    en: String.raw`pressed charges|criminal (?:charges?|complaint)|charged with (?:murder|theft|fraud|assault|dui|drunk driving|a crime|a felony|a misdemeanor|manslaughter|rape|battery|possession|burglary|robbery|harassment)|criminally charged`,
    de: String.raw`klage|anklage\w*|sammelklage\w*|klageschrift\w*|verklag\w*|strafanzeige\w*|anzeige (?:erstattet|erstatten|gegen)`,
    it: String.raw`denunci[ae]|denunciat[oaie]|querel[ae]`,
  },
  {
    concept: "litige",
    fr: String.raw`litiges? (?:judiciaires?|prud'?homa(?:l|ux)|(?:(?:a|ont) [ée]t[ée] )?port[ée]s? (?:devant|en justice)|devant (?:le|les|la) (?:tribuna\w*|juge\w*|prud'?hom\w*|justice))|contentieux (?:judiciaire|p[ée]nal|prud'?homal|devant)`,
    en: String.raw`litigation`,
    de: String.raw`rechtsstreit\w*`,
    it: String.raw`contenzios[oi] (?:giudiziari[oi]|legal[ei]|penal[ei]|civil[ei]|in tribunale)|controversia legale|lite giudiziaria|vertenza legale`,
  },
  {
    concept: "mise en demeure",
    fr: String.raw`mises? en demeure`,
    en: String.raw`cease and desist`,
    de: String.raw`abmahnung\w*`,
    it: String.raw`(?:una|la|lettera di|ricevuto una|mandato una) diffida|diffida (?:legale|formale|ad adempiere)|messa in mora`,
  },
  {
    concept: "garde à vue",
    fr: String.raw`garde [àa] vue|mis(?:e)? en examen|inculp\w*|incarc[ée]r\w*|d[ée]tention provisoire|en prison|prison depuis|(?:sorti|sortie|lib[ée]r[ée]e?) de prison|d[ée]tenu(?:e|s|es)? depuis`,
    en: String.raw`(?:was|were|been|got|get|being|is|are|be|police) arrested|arrested (?:for|on suspicion|after)|taken into custody|police custody|remanded in custody|indicted|incarcerat\w*|jailed|in prison|prison sentence|in jail|(?:out of|released from|got out of) (?:prison|jail)|behind bars`,
    de: String.raw`festgenommen|(?:wurde|wurden|worden|wird|werden) verhaftet|verhaftung\w*|untersuchungshaft|polizeigewahrsam|gefae?ngnis\w*|haftstrafe\w*|angeklagt\w*|justizvollzugsanstalt\w*|in haft|(?:aus der|nach der) haft`,
    it: String.raw`arrestat[oaie]|custodia cautelare|fermo di polizia|in carcere|carcerat[oaie]|l'imputat[oa]|imputat[oaie] (?:di|per) (?:omicidio|furto|frode|truffa|rapina|corruzione|lesioni|violenza|stalking|reato|reati)|carcere da(?:l|ll'|lla)?|(?:uscit[oa]|scarcerat[oa]) dal carcere|(?:e|sono|era|erano|ex|un|una|il|i|come) detenut[oaie]`,
  },
  {
    concept: "condamnation",
    fr: String.raw`condamn\w*|casier judiciaire|(?:mon|son|ton|leur|sa) casier(?! (?:de |du |des |[àa] |au |dans |n°|num[ée]ro|\d))|(?:un|sans) casier(?= judiciaire| vierge| charg)`,
    en: String.raw`convicted|sentenced to|criminal record|(?:my|his|her|their|a|no) (?:police|prison) record`,
    de: String.raw`verurteil\w*|vorbestraft\w*|strafregister\w*|strafbefehl\w*|vorstrafen?(?:register)?`,
    it: String.raw`condann\w*|fedina penale|precedenti penali|casellario giudiziale`,
  },
  {
    concept: "divorce et famille",
    fr: String.raw`divorc\w*|pension alimentaire|droit de garde|garde (?:altern[ée]e|exclusive)|droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers)`,
    en: String.raw`divorc\w*|alimony|child support|child custody|custody (?:battle|hearing|dispute)|family law|criminal law|immigration law`,
    de: String.raw`scheidung\w*|(?:bin|ist|sind|seid|bist|war|waren) geschieden(?! aus)|geschiedene[nrs]?|(?:lassen|lasse|lasst|lassen) (?:uns|mich|sich) scheiden|sorgerecht\w*|unterhalts(?:zahlung|pflicht|klage|beitrag|anspruch)\w*|(?:familien|straf|erb|scheidungs|asyl|auslae?nder|migrations)recht\w*|asyl(?:antrag|verfahren|gesuch)\w*`,
    it: String.raw`divorzi\w*|separazione (?:legale|consensuale|giudiziale)|assegno di mantenimento|affidamento (?:dei figli|condiviso|esclusivo)|diritto (?:di famiglia|penale|successorio|dell'immigrazione)`,
  },
  {
    concept: "succession",
    sauf: String.raw`testaments? to `,
    fr: String.raw`testaments?|h[ée]riti(?:er|ers|ère|ere|ères|eres)|la succession(?! (?:d|du|des|au|en|[àa] la t[êe]te))|succession de (?:mon|ma|son|sa|leur|feu)|d[ée]claration de succession|droits de succession`,
    en: String.raw`testaments?|probate|last will and testament|inheritance tax`,
    de: String.raw`testament(?:e|en|s|arisch\w*)?|erbschaft\w*|erbschein\w*|erbvertrag\w*|erbteil\w*|erbschaftssteuer\w*`,
    it: String.raw`testament[oi]|eredi (?:legittimi|testamentari)|successione (?:ereditaria|legittima|testamentaria)|dichiarazione di successione`,
  },
  // Les enfants, l'argent d'une personne, ses convictions et sa vie privée (RGPD, art. 9, et la table de
  // docs/clone-agent/12-confidentialite.md). Toujours liés à quelqu'un : un possessif, un verbe d'état, un montant.
  {
    // Un âge seul (« un jouet pour enfants de 3 à 6 ans »), « un détail mineur », une interdiction aux mineurs n'en sont pas.
    concept: "enfants mineurs",
    fr: String.raw`(?:mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?) (?:petite?s? )?(?:fils|filles?|enfants?|gar[çc]ons?|petits-enfants|jumeaux|jumelles|b[ée]b[ée]s?)(?:(?: (?!de |a |ont )[a-zà-ÿ][\wà-ÿ-]*){0,3} ?(?:,| de| d'| a| a eu| ont| ont eu| aura)(?: bient[ôo]t| presque| d[ée]j[àa]| seulement)? ?${AGE.fr} (?:ans|mois)(?! d(?:e |'))|(?: [a-zà-ÿ][\wà-ÿ-]*)? \(${AGE.fr}(?: ans| mois)?\))`
      + String.raw`|(?:enfants?|[ée]l[èe]ves?|fils|filles?|gar[çc]ons?|adolescente?s?|apprentie?s?) mineure?s?|mineure? (?:de|d'|[âa]g[ée]e? de) ?${AGE.fr} ans`
      + String.raw`|(?:[ée]cole|cr[èe]che|garderie|coll[èe]ge|ma[îi]tresse|enseignante?|instit\w*|classe|nounou|bulletin) (?:de |d')(?:mon|ma|mes|son|sa|ses|notre|nos|votre|vos|leurs?) (?:fils|filles?|enfants?)`
      + String.raw`|autorit[ée] parentale|bulletins? scolaires?|protection de l'enfance|aide sociale [àa] l'enfance`,
    en: String.raw`(?:my|his|her|our|your|their) (?:(?:little|youngest|eldest|oldest|younger|older) )?(?:sons?|daughters?|child(?:ren)?|kids?|grandson|granddaughter|twins?)(?:(?: (?!is |are |aged |age )[a-z][\w'-]*){0,3}(?:(?: is| are| turns| turned| just turned)(?: now| only| just| almost)? ${AGE.en}(?= (?:years?|yrs?|and |months? old)| ?[.,!?;)]|$)|,? aged? ${AGE.en}|, ${AGE.en}(?= years? old|,)| ${AGE.en} years? old)|(?: [a-z][\w'-]*)? \(${AGE.en}(?: years? old)?\))`
      + String.raw`|${AGE.en}(?: |-)years?(?: |-)old (?:son|daughter|nephew|niece|grandson|granddaughter|stepson|stepdaughter)s?|(?:my|his|her|our|their|your) ${AGE.en}(?: |-)years?(?: |-)olds?(?= (?:has|is|was|needs|can|cannot|boy|girl|child|kid|twins?)(?!\w)| ?[.,!?]|$)`
      + String.raw`|(?:minor|underage) (?:child(?:ren)?|sons?|daughters?|students?|pupils?)|(?:my|his|her|our|their) (?:sons?|daughters?|child(?:ren)?|kids?)'s? (?:school|teachers?|daycare|kindergarten|nursery|class|grades)`
      + String.raw`|child protect(?:ion|ive) services|parental (?:responsibility|authority)`,
    de: String.raw`(?:mein|dein|sein|ihr|unser|euer|eure)(?:e|er|en|em|es)? (?:(?:kleine|jue?ngste|ae?lteste)[nrs]? )?(?:sohn|soe?hne|toe?chter|kind(?:er|ern)?|enkel(?:in|kind)?|zwillinge)(?:(?: (?!ist |sind |wird )[a-zà-ÿ][\wà-ÿ-]*){0,3}(?: ist| sind| wird| werden|,)?(?: erst| schon| jetzt| bald| gerade)? ${AGE.de} (?:jahre|monate) alt|(?: [a-zà-ÿ][\wà-ÿ-]*)? \(${AGE.de}(?: jahre)?\))`
      + String.raw`|${AGE.de}(?: |-)?jae?hrige[nrsm]? (?:sohn(?:es)?|toe?chter|enkel(?:in)?)|(?:mein|dein|sein|ihr|unser)(?:e|er|en|em|es)? ${AGE.de}(?: |-)?jae?hrige[nrsm]? (?:kind(?:er|ern|es)?|junge|mae?dchen)`
      + String.raw`|minderjae?hrige[nrsm]? (?:kind(?:er|ern|es)?|sohn(?:es)?|soe?hne|toe?chter|schue?ler\w*|lernende[nr]?|lehrlinge?n?)`
      + String.raw`|(?:kita|schule|kindergarten|klasse|lehrer(?:in)?|klassenlehrer(?:in)?) (?:von )?(?:meine|seine|ihre|unsere)[rsmn] (?:sohn(?:e?s)?|tochter|kind(?:e?s|er|ern)?)|jugendamt\w*|kesb|elterliche[nr]? sorge|schulzeugnis\w*|kindeswohlgefae?hrdung`,
    it: String.raw`(?:mi[oa]|tu[oa]|su[oa]|nostr[oa]|vostr[oa]|miei|mie|tuoi|tue|suoi|sue|nostri|nostre|loro) (?:figli[oae]?|bambin[oaie]|nipotin[oaie]|gemell[ie])(?:(?: (?!di |ha |hanno )[a-zà-ÿ][\wà-ÿ-]*){0,3} ?(?:,| di| ha| hanno)(?: quasi| gi[àa]| solo)? ${AGE.it} (?:anni|mesi)(?! di )|(?: [a-zà-ÿ][\wà-ÿ-]*)? \(${AGE.it}(?: anni| mesi)?\))`
      + String.raw`|figli[oae]? minor(?:e|i|enne|enni)|(?:alunn[oaie]|student[ei]|ragazz[oaie]|bambin[oaie]) minorenn[ei]|minorenne di ${AGE.it} anni`
      + String.raw`|(?:scuola|asilo|maestr[ao]|classe) (?:di|del|della|dei|delle) (?:mi[oa]|su[oa]|nostr[oa]|miei|mie|suoi|sue|nostri|nostre) (?:figli[oae]?|bambin[oaie])|responsabilit[àa] genitoriale|pagell[ae] scolastic(?:a|he)`,
  },
  {
    // L'annonce d'un poste (« Salaire : 45 000 à 50 000 € »), le service de paie d'une fiduciaire n'en sont pas.
    concept: "rémunération d'une personne",
    sauf: String.raw`(?:my|his|her|their) (?:\w+ )?(?:salary|wages?) (?:bands?|survey|calculator|ranges?)|salaires? (?:\w+ )?(?:minimums?|minimal|m[ée]dian|moyen)|(?:\w+ )?gehalt an |(?:minimum|average|median) (?:salary|wage)`,
    fr: String.raw`(?:mon|ton|son|mes|ses|leurs?) (?:(?:ancien|nouveau|premier|futur|dernier|propre)s? )?(?:salaires?|r[ée]mun[ée]rations?)|votre salaire (?:est|sera|passe|s'[ée]l[èe]ve|mensuel|annuel|brut|net)|(?:mes|ses) pr[ée]tentions? salariales?`
      + String.raw`|salaires?(?: [a-zà-ÿ'][\wà-ÿ'-]*){0,4}? ?(?:[:=] ?)?(?:chf |eur |fr\.? |€ ?)?${MONTANT}`
      + String.raw`|(?:la|ma|ta|sa|une|cette|votre|derni[èe]re) (?:fiche|feuille) de (?:paie|paye|salaire)|(?:le|mon|ton|son|un|ce|votre|dernier) (?:bulletin|d[ée]compte|certificat) de (?:paie|paye|salaire)|(?:mes|tes|ses|leurs|vos) (?:(?:trois|deux|six) )?(?:derni[èe]res? |derniers? )?(?:fiches|feuilles|bulletins|d[ée]comptes|certificats) de (?:paie|paye|salaire)`
      + String.raw`|(?:fiches?|feuilles?|bulletins?|d[ée]comptes?|certificats?) de (?:paie|paye|salaire) (?:de |du mois |d')?(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre|20\d\d)`
      + String.raw`|(?:saisies?|avances?) (?:de|sur) (?:le |son |mon )?salaires?|augmentation de (?:mon |son )?salaire`
      + String.raw`|(?:je|tu|il|elle|on|ils|elles|(?:mon|ma|son|sa) [a-zà-ÿ][\wà-ÿ-]*) (?:gagn|touch|per[çc]o)(?:e|es|ent|ait|aient|is|it|ivent)(?: environ| actuellement| plus de| pr[èe]s de| moins de)? ${SOMME} ?(?:€|euros?|eur|chf|frs?|francs?)? ?(?:bruts?|nets?)? ?(?:par|\/|chaque) ?(?:mois|an)`,
    en: String.raw`(?:my|his|her|their) (?:(?:current|new|old|base|annual|monthly|net|gross|last|own) )?(?:salary|salaries|wages?|payslips?|pay ?slips?|pay ?stubs?|pay ?che(?:ck|que)s?|pay (?:rise|raise|cut))|(?:the|this|a|your) (?:latest |last )?(?:payslip|pay slip|pay ?stub)(?! (?:software|generator|templates?|app|portal))`
      + String.raw`|salary(?: (?:of|is|was|at|to))? ?(?:[:=] ?)?(?:[$€£] ?|chf |usd |eur |gbp )?${MONTANT}|(?:i|he|she|they|(?:my|his|her) [a-z][\w-]*) (?:earns?|makes?|earned|made)(?: about| around| over| only)? (?:[$€£] ?|chf |usd |eur |gbp )?${SOMME}k? ?(?:dollars|euros|pounds|francs|chf|usd|eur|gbp)? ?(?:an?|per|each|every|\/) ?(?:month|year|annum)|wage garnishment|salary advance`,
    de: String.raw`(?:mein|dein|sein|ihr|unser)(?:e|er|en|em|es)? (?:(?:aktuelle|neue|alte|letzte|jetzige)[nrsm]? )?(?:(?:brutto|netto|monats|jahres|grund)?(?:gehalt(?:e?s)?|gehae?lter|lohn(?:e?s)?|loe?hne))|(?:meine|deine|seine)[nrs]? (?:letzte[nr]? )?(?:lohn|gehalts)abrechnung(?:en)?|(?:lohn|gehalts)abrechnung (?:fue?r |von |vom |per )?(?:januar|februar|mae?rz|april|mai|juni|juli|august|september|oktober|november|dezember|\d{1,2}[./]\d{4}|20\d\d)`
      + String.raw`|(?:gehalt|lohn)(?: (?:von|betrae?gt|ist|bei|auf))? ?(?:[:=] ?)?(?:chf |eur |fr\.? |€ ?)?${MONTANT}|(?:ich|er|sie|(?:mein|seine?|ihre?)e? [a-zà-ÿ][\wà-ÿ-]*) verdien(?:e|t|te|en|ten)(?: etwa| rund| ca\.?| nur| ue?ber| knapp)? (?:chf |eur )?${SOMME}`
      + String.raw`|lohnausweis(?:es)?|lohnzettel|(?:lohn|gehalts)(?:pfae?ndung|erhoe?hung|vorschuss|vorschusses)(?:en)?`,
    it: String.raw`(?:mi[oa]|tu[oa]|su[oa]|nostr[oa]|loro) (?:(?:nuov|ultim|attual|vecchi)[oae] )?(?:stipendi[oi]?|salari[oi]?|retribuzion[ei])|(?:la|una|mia|tua|sua|questa) (?:ultima )?busta paga|(?:mie|tue|sue) (?:ultime )?(?:(?:tre|due|sei) )?(?:ultime )?buste paga|busta paga (?:di |del )?(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|20\d\d)|(?:il|un|mio|tuo|suo) cedolino`
      + String.raw`|stipendio(?: (?:di|da|[èe] di|attuale|mensile|annuo|netto|lordo)){0,2} ?(?:[:=] ?)?(?:chf |eur |€ ?)?${MONTANT}|(?:guadagn[oai]|guadagnano|percepisc(?:o|e|ono))(?: circa| solo| quasi)? (?:chf |eur |€ ?)?${SOMME} ?(?:€|euro|eur|chf|franchi)? ?(?:nett[oi]|lord[oi])? ?(?:al mese|all'anno|mensili|annui)|pignoramento dello stipendio|cessione del quinto|aumento di stipendio`,
  },
  {
    // Le syndic d'un immeuble, un syndicat d'initiative, une grève annoncée, l'Union européenne n'en sont pas.
    concept: "appartenance syndicale",
    fr: String.raw`syndiqu[ée]e?s?|syndicalistes?|(?:carte|cotisations?|d[ée]l[ée]gu[ée]e?s?|repr[ée]sentante?s?|section|adh[ée]sion|permanente?s?|mandats?|appartenance|engagement) syndica(?:le?s?|ux)`
      + String.raw`|(?:adh[ée]rente?|membre|d[ée]l[ée]gu[ée]e?|[ée]lue?|encart[ée]e?|cotise|milite|adh[èe]re|inscrite?|affili[ée]e?) (?:de la |de l'|du |de |d'un |d'|[àa] la |[àa] l'|[àa] un |[àa] |au |chez |dans un )?(?:syndicat(?! (?:d'initiative|de copropri|des copropri|de communes|des eaux|de gestion|intercommunal|mixte|professionnel des))|cgt|cfdt|cftc|cfe-cgc|force ouvri[èe]re|fo|unsa|sud-rail|solidaires|unia|syna|ssp|fgtb|csc)`,
    en: String.raw`(?:trade|labou?r) union (?:members?|membership|reps?|representatives?|dues|card|officials?|stewards?|activists?)|trade unionists?|(?<!(?:european|credit|students?|student's|students'|customs|western|soviet|monetary|banking|the) )union (?:reps?|representatives?|dues|stewards?|membership)|(?:joined|member of|belongs to|belong to|in) (?:a|my|his|her|their) (?:(?:trade|labou?r|teachers'?|workers'?|nurses'?) )?union(?! (?:of|types?|square|jack|city))`,
    de: String.raw`gewerkschafts(?:mitglied\w*|beitrag(?:s|es)?|beitrae?gen?|sekretae?r\w*|vertreter\w*|ausweis(?:e?s)?|funktionae?r\w*|zugehoe?rigkeit)|gewerkschafter\w*|mitglied (?:der|bei der|in der|in einer|einer|bei|von) (?:gewerkschaft|unia|syna|ver\.?di|ig metall|igbce|vpod)|(?:ist|bin|war) (?:in (?:der|einer) gewerkschaft|gewerkschaftlich organisiert)`,
    it: String.raw`sindacalist[aei]|(?:iscritt[oaie]|aderent[ei]|tesserat[oaie]|delegat[oaie]) (?:al |alla |all'|a |della |del |a un |ad un )(?:sindacato|cgil|cisl|uil|unia|ocst|fiom|cobas|ugl)|(?:tessera|iscrizione|delegat[oaie]|quota|rappresentant[ei]|attivit[àa]) sindacal[ei]`,
  },
  {
    // Une fête, une école ou un lieu de culte ne disent la religion de personne ; « Christian » est un prénom.
    concept: "convictions religieuses",
    sauf: String.raw`[\w']+ (?:an? |not )?(?:muslim|jewish|catholic|protestant|buddhist|hindu|sikh) (?:schools?|church(?:es)?|universit(?:y|ies)|hospitals?|charit(?:y|ies)|holidays?|festivals?|cemeter(?:y|ies)|museums?|quarter|temples?|food|cuisine|deli|relief|vegetarian|owned)`,
    fr: String.raw`(?:suis|es|est|sont|[ée]tait|devenue?s?) (?:(?:tr[èe]s|une?|plut[ôo]t|aussi) )?(?:${FOI.fr})(?! (?:de|du|et demi))|(?:de|sa|ma|leur|la) confession (?:musulmane|juive|catholique|protestante|orthodoxe|isra[ée]lite|[ée]vang[ée]lique|chr[ée]tienne)|convertie?s? (?:[àa] l'islam|au (?:juda[ïi]sme|catholicisme|christianisme|bouddhisme|protestantisme))|(?:${FOI.fr}) (?:pratiquante?|convaincue?|non[- ]pratiquante?)s?|(?:fait|font|fais) (?:le|son) (?:ramadan|car[êe]me)`,
    en: String.raw`(?:is|am|are|was|became|i'm|he's|she's) (?:(?:an?|very|not|also) )?(?:muslims?|jewish|catholics?|protestants?|buddhists?|hindus?|sikhs?|mormons?|atheists?|jehovah's witness(?:es)?)|(?:practi[cs]ing|devout|born-again) (?:muslim|christian|catholic|jew|protestant|buddhist|hindu)s?|converted to (?:islam|judaism|catholicism|christianity|buddhism)|religious (?:beliefs?|affiliation|denomination)`,
    de: String.raw`(?:ist|bin|sind|war|wurde) (?:(?:sehr|streng|glae?ubige?r?|praktizierende?r?|eine?|auch) ){0,2}(?:muslimisch|muslim(?:in|a)?|moslem|jue?disch|jude|jue?din|katholisch|katholik(?:in)?|evangelisch|protestantisch|protestant(?:in)?|buddhist(?:in)?|hindu|atheist(?:in)?|konfessionslos|zeugin? jehovas)|konfession(?:en|slos\w*|szugehoe?rigkeit)?|religionszugehoe?rigkeit|religioe?se[nr]? ue?berzeugung(?:en)?|zum (?:islam|judentum|katholizismus|christentum|buddhismus) (?:konvertiert|ue?bergetreten)`,
    it: String.raw`(?:\w+ (?:è|e')|sono|era|diventat[oa]) (?:(?:una?|molto|anche) )?(?:musulman[oaie]|ebre[oa]|ebrei|cattolic(?:o|a|i|he)|protestant[ei]|buddist[aei]|ateo|atea|atei|induist[aei]|testimon[ei] di geova)|convertit[oaie] (?:all'(?:islam|ebraismo)|al (?:cattolicesimo|cristianesimo|buddismo))|(?:musulman[oa]|cattolic[oa]|ebre[oa]) praticante|di (?:religione|fede|confessione) (?:musulmana|cattolica|ebraica|islamica|ortodossa|protestante|valdese)|(?:convinzioni|credo) religios[eo]`,
  },
  {
    // Le vote d'une assemblée ou d'un conseil n'en est pas un : il faut un parti, ou l'adhésion à un parti.
    concept: "opinions politiques",
    fr: String.raw`(?:(?<!(?:le|du|au|un|ce) )vot(?:e|es|ent|ait|era|erai|erait)|a vot[ée]|ai vot[ée]) (?:(?:pour|[àa]) )?(?:(?:les?|la|l'|aux?) ?)?(?:${PARTI.fr})|(?:membre|adh[ée]rente?|militante?|encart[ée]e?|[ée]lue?|sympathisante?|candidate?|vote) (?:du |de la |de l'|des |au |aux |[àa] l'|[àa] la |chez les |pour l'|pour le )(?:${PARTI.fr}|parti(?: (?:socialiste|lib[ée]ral|communiste|radical|pirate))?(?! (?:pris|p)))|(?:opinions?|convictions?|appartenance|engagement) politiques?`,
    en: String.raw`(?:(?<!(?:the|a) )votes?|voted|voting|will vote) (?:for )?(?:the )?(?:${PARTI.en})|(?:member of the|joined the|card-carrying|registered) (?:(?:labour|conservative|republican|democratic|communist|socialist|green) party|(?:republican|democrat)s?)|political (?:opinions?|affiliations?|beliefs)`,
    de: String.raw`(?:wae?hl(?:t|e|te|ten|en)|stimm(?:t|e|te|en) fue?r) (?:die )?(?:${PARTI.de})|(?:mitglied|kandidat(?:in)?) (?:der|bei der|in der|fue?r die) (?:${PARTI.de}|partei)|parteimitglied\w*|parteibuch|politische[nr]? (?:meinung|gesinnung|ue?berzeugung|einstellung)(?:en)?`,
    it: String.raw`(?:(?<!(?:il|del|un) )vot(?:a|o|ano|ava|er[àa])|ha votato|ho votato) (?:per )?(?:(?:la|il|i|le|l'|al|alla) ?)?(?:${PARTI.it})|(?:iscritt[oa]|tesserat[oa]|militante|membro|candidat[oa]) (?:al |alla |del |della |dei |di )(?:${PARTI.it}|partito)|opinion[ei] politic(?:a|he)|orientamento politico`,
  },
  {
    concept: "orientation et identité de genre",
    // « Es ist schwül » : sans tréma, le temps lourd se lit comme l'orientation.
    avant: String.raw`es |heute |wetter |luft |sommer |abend |nacht |draussen `,
    fr: String.raw`(?:suis|es|est|sont|[ée]tait) (?:(?:ouvertement|aussi) )?(?:gays?|lesbiennes?|homos?|bisexuel(?:le)?s?|pansexuel(?:le)?s?|transgenres?|trans(?!-)|queers?|non[- ]binaires?)|(?:couple|mariage)s? (?:gays?|homos?|lesbiens?)|(?:son|mon|leur) coming[- ]out|transition de genre|changement de sexe|identit[ée] de genre`,
    en: String.raw`(?:is|am|are|was|i'm|he's|she's|came out as) (?:(?:an?|openly|also|not) )?(?:gay|lesbians?|bisexual|homosexual|pansexual|transgender|queer|non-?binary)(?! (?:bars?|clubs?|pride|friendly))|sexual orientation|gender (?:identity|reassignment)`,
    de: String.raw`(?:ist|bin|sind|war) (?:(?:offen|auch) )?(?:schwul|lesbisch|bisexuell|homosexuell|transgender|trans(?!-)|queer|non-?binae?r)|homosexuell\w*|sexuelle[nr]? orientierung|geschlechtsidentitae?t|geschlechtsangleichung`,
    it: String.raw`(?:\w+ (?:è|e')|sono|era) (?:(?:una?|anche|apertamente) )?(?:gay|lesbica|bisessuale|transgender|transessuale|trans(?!-))|omosessual[ei]|orientamento sessuale|identit[àa] di genere`,
  },
  {
    // Les noms qui sont aussi un prénom (Asma), un logiciel (Insomnia) ou une image (« la fracture numérique ») demandent
    // une tournure de soin.
    concept: "affections et examens courants",
    fr: String.raw`asthm(?:e|atiques?)|migraines?|migraineu(?:x|ses?)|(?:mon|ton|son|votre|du|taux de) cholest[ée]rol|hypertension|hypertendue?s?|endom[ée]triose|m[ée]nopaus(?:e|[ée]es?)|fibromyalgie|arthros(?:e|ique)|arthrite|trisomi(?:e|ques?)|d[ée]mence (?:s[ée]nile|pr[ée]coce)|hernies? (?:discales?|inguinales?|hiatales?)|[ée]chographies?|mammographies?|coloscopies?|proth[èe]ses? (?:de (?:la )?(?:hanche|genou)|du genou|dentaires?|auditives?)|appareils? auditifs?|groupe sanguin|soins palliatifs|phase terminale|insomni(?:es?|aques?)`
      + String.raw`|(?:(?<!(?:accessibles?|acc[èe]s) )en|mon|ton|son|leur|votre) fauteuils? roulants?|fractures? (?:ouverte )?(?:du |de la |de l'|des |au |[àa] la )(?:poignet|bras|avant-bras|jambe|cheville|tibia|f[ée]mur|col du f[ée]mur|c[ôo]tes?|clavicule|genou|coude|[ée]paule|main|pied|nez|bassin|hanche|cr[âa]ne)|(?:me|te|se) (?:faire|fait|fais) op[ée]rer`,
    en: String.raw`asthma(?:tic)?|migraines?|(?:my|his|her|your|high) cholesterol(?! (?:foods?|recipes?))|hypertension|high blood pressure|endometriosis|menopaus(?:e|al)|fibromyalgia|arthritis|down'?s syndrome|dementia|(?:slipped|herniated) dis[ck]|(?:pregnancy|abdominal|pelvic|my|her) ultrasound|mammograms?|colonoscop(?:y|ies)|(?:hip|knee) replacement|hearing aids?|blood type|palliative care|terminally ill|(?:in|uses|needs) a wheelchair|(?:broken|fractured) (?:wrist|arm|leg|ankle|ribs?|collarbone|hip|nose|foot|hand|elbow|shoulder)(?! (?:of|cone))|(?:chronic|from|my|his|her) insomnia`,
    de: String.raw`asthma\w*|migrae?ne\w*|cholesterin(?:spiegel|wert)\w*|(?:mein|sein|ihr|hohes|erhoe?htes) cholesterin|bluthochdruck|endometriose|wechseljahren?|menopause|fibromyalgie|arthrose|arthritis|trisomie|down-syndrom|demenz\w*|bandscheibenvorfall|bandscheibenvorfae?lle|ultraschall(?:untersuchung|termin|bild)\w*|mammogra(?:f|ph)ie|darmspiegelung|koloskopie|(?:hue?ft|knie)prothese|hoe?rgerae?t(?:e?s|e|en)?|blutgruppe|palliativ\w*|(?:im|einen|den|mit dem) rollstuhl|(?:handgelenk|bein|arm|knoe?chel|rippen|schlue?sselbein|schenkelhals|finger|fuss)bruch|schlafstoe?rung(?:en)?`,
    it: String.raw`(?:d'|di |l'|per l')asma|asma (?:bronchiale|allergica)|asmatic[oaie]|emicrani[ae]|(?:mio|suo|tuo|di) colesterolo|colesterolo alto|ipertension[ei]|ipertes[oaie]|endometriosi|menopausa|fibromialgia|artrosi|artrite|sindrome di down|trisomia|demenza|ernia (?:del disco|al disco|inguinale|iatale)|ecografi[ae]|mammografi[ae]|colonscopi[ae]|protesi (?:all'anca|dell'anca|al ginocchio|del ginocchio|dentari[ae]|acustic(?:a|he))|apparecchi[oi]? acustic[oi]|gruppo sanguigno|cure palliative|malat[oa] terminale|(?:in|sulla) sedia a rotelle|frattura (?:del |della |al |alla |dell')(?:polso|braccio|gamba|caviglia|tibia|femore|costola|clavicola|ginocchio|gomito|spalla|mano|piede|naso|bacino|anca)|insonnia`,
  },
];


// Santé et droit (CONCEPTS_A). Le début d'un mot par \b, sa fin par (?!\w). Lus sur la lecture du vocabulaire, noms de
// fichier et CamelCase coupés compris (lectureVocabulaire).
const CONCEPTS_MOTS = CONCEPTS_A.map((c) => motifConcept(c));

/**
 * Le motif d'un concept, ses langues réunies (ou une seule, `langue`) : ses exclusions valent pour toutes, quelle que soit
 * la langue qui trouve le mot.
 */
export function motifConcept(c: ConceptA, langue?: "fr" | "en" | "de" | "it"): RegExp {
  const corps = langue ? c[langue] : [c.fr, c.en, c.de, c.it, c.es].filter(Boolean).join("|");
  return new RegExp(String.raw`\b${c.avant ? `(?<!${c.avant})` : ""}${c.sauf ? `(?!${c.sauf})` : ""}(?:${corps})(?!\w)`, "i");
}

// Le reste du vocabulaire, lu sans couper « _ » ni le CamelCase : « ${DB_MDP} » est un nom de variable, pas un secret dit.
const MOTS_A = [
  // Opinions, religion, orientation
  /\b(religion|religieu\w*|syndiqu\w*|orientation sexuelle|homosexu\w*|parti politique)\b/i,
  // Secrets
  /\b(mot de passe|mots de passe|mdp|password|code secret|code pin|code d'acc[èe]s)\b/i,
  // Pièces d'identité (pas de bord de mot après une lettre accentuée : \b ne la compte pas comme une lettre)
  /\b(passeport|carte (?:nationale )?d['’]identit[ée]|pi[èe]ce d['’]identit[ée]|permis de conduire|titre de s[ée]jour)/i,
  /\b(?:passport (?:number|no|details|scan|copy|photo)\b|passport (?:n°|#)|(?:national )?id(?:entity)? card\b|driver['’]?s licen[cs]e\b|driving licen[cs]e\b|residence permit\b)/i,
];

/** Une ligne lisible à la machine d'un passeport ou d'une carte d'identité : 30, 36 ou 44 signes A-Z, 0-9 ou <. */
function mrz(t: string): boolean {
  for (const m of t.matchAll(/(?<![A-Z0-9<])[A-Z0-9<]{30,44}(?![A-Z0-9<])/g)) {
    const l = m[0];
    if ((l.length === 30 || l.length === 36 || l.length === 44) && l.includes("<<") && l.replace(/</g, "").length >= 10) return true;
  }
  return false;
}

// Les clés d'API, jetons et clés privées : des formes reconnaissables (un préfixe, une structure ou le nom de la valeur),
// chacune avec sa longueur réelle, pour éviter les faux positifs : un faux positif renvoie une tâche entière aux modèles
// maison. Chaque motif lit au plus quelques centaines de signes depuis chaque début possible : le temps reste linéaire sur un
// long texte.

/**
 * Le début d'une clé : après un signe qui ne peut pas en faire partie (`exclus`), ou après un signe échappé ou encodé
 * (« \n » en deux signes, « %22 », « \u0022 ») : le contrôle de sortie lit le JSON de ce qui part, et une clé peut venir
 * d'une adresse encodée.
 */
const avant = (exclus: string) => String.raw`(?:(?<!${exclus})|(?<=\\[nrt])|(?<=%[0-9A-Fa-f]{2})|(?<=\\u[0-9A-Fa-f]{4}))`;
const DEBUT = avant("[A-Za-z0-9_]");
/** Pour un corps qui admet le tiret : un tiret avant le début n'en ouvre pas un nouveau. */
const DEBUT_TIRET = avant("[A-Za-z0-9_-]");
const FIN = String.raw`(?![A-Za-z0-9_-])`;
/** Après un préfixe : `n` signes, dont une lettre collée à un chiffre (un mot composé, une date ou un nom de fichier n'en a pas). */
const suite = (signes: string, n: number) => String.raw`(?=${signes}{0,64}?(?:[A-Za-z]\d|\d[A-Za-z]))${signes}{${n}}`;
const cle = (corps: string, drapeaux = "", debut = DEBUT) => new RegExp(debut + corps, drapeaux);

/** Reprises par l'instance, qui retire aussi ces clés d'un message (commun/secrets.ts, par `trouveCle`). */
export const MOTIFS_CLES: readonly RegExp[] = [
  // Clés à préfixe « sk- », suivi ou non d'un second préfixe.
  cle(String.raw`sk-${suite("[A-Za-z0-9_-]", 20)}`),
  // Clés secrètes et restreintes à préfixe « sk_ » ou « rk_ », et secrets de signature. La clé publiable (pk_live_, pk_test_)
  // est faite pour être servie dans une page web : publique, elle reste en dehors.
  cle(String.raw`(?:sk|rk)_(?:live_|test_)?[A-Za-z0-9]{24}`),
  cle(String.raw`gsk_[A-Za-z0-9]{40}`),
  cle(String.raw`whsec_[A-Za-z0-9]{24}`),
  // Identifiants de clés d'accès d'infrastructure : 20 signes exactement.
  cle(String.raw`(?:AKIA|ASIA)[A-Z0-9]{16}${FIN}`),
  // Jetons de dépôts de code.
  cle(String.raw`gh[pousr]_[A-Za-z0-9]{36}`),
  cle(String.raw`github_pat_[A-Za-z0-9_]{50}`),
  cle(String.raw`glpat-[A-Za-z0-9_-]{20}`, "", DEBUT_TIRET),
  // Jetons et liens d'entrée de messageries d'équipe, et jeton d'un robot de messagerie (son numéro, « : », puis « AA »).
  cle(String.raw`(?:xox[abposre]|xapp)-${suite("[A-Za-z0-9-]", 20)}`),
  /hooks\.slack\.com\/services\/T[A-Z0-9]{6,16}\/B[A-Z0-9]{6,16}\/[A-Za-z0-9]{20}/,
  cle(String.raw`\d{8,10}:AA[A-Za-z0-9_-]{33}${FIN}`, "", `(?:${DEBUT}|(?<=bot))`),
  // Clés d'API, secrets et jetons d'accès à préfixe des grands services : 39 signes pour AIza, 36 après npm_.
  cle(String.raw`AIza[A-Za-z0-9_-]{35}${FIN}`),
  cle(String.raw`GOCSPX-[A-Za-z0-9_-]{24}`),
  cle(String.raw`ya29\.[A-Za-z0-9_-]{30}`),
  cle(String.raw`hf_[A-Za-z0-9]{30}`),
  cle(String.raw`npm_[A-Za-z0-9]{36}${FIN}`),
  cle(String.raw`SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}${FIN}`),
  cle(String.raw`shp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}${FIN}`),
  cle(String.raw`EAA[A-Za-z0-9]{60}`),
  // Un jeton signé (JWT) : trois parties en base64url, l'en-tête et le contenu en JSON. Chaque partie est lue d'un seul tenant.
  cle(String.raw`eyJ(?=([A-Za-z0-9_-]{10,1000}))\1\.ey(?=([A-Za-z0-9_-]{10,20000}))\2\.[A-Za-z0-9_-]{16}`, "", DEBUT_TIRET),
  // Une clé privée en bloc PEM, suivie de son contenu (une ligne de base64).
  /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,300}?(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{40}/,
  // Une clé privée PEM encodée en base64, où qu'elle soit : « PRIVATE KEY----- » sous ses trois alignements.
  /UFJJVkFURSBLRVktLS0tL|BSSVZBVEUgS0VZLS0tLS|QUklWQVRFIEtFWS0tLS0t/,
  // Une adresse avec identifiant (vide ou non) et mot de passe (schéma://nom:mot-de-passe@hôte), le mot de passe jusqu'au
  // dernier « @ » devant un hôte.
  cle(
    String.raw`[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'<>\\]{0,64}:(?!\d{1,5}[/?])(?!(?:password|passwd|pass|pwd|secret|motdepasse|mdp|changeme|\*{1,64}|x{1,64}|•{1,64}|<[^>]{0,64}>|\$\{?\w{1,64}\}?|\{\{?[^}]{0,64}\}?\})@)[^\s"'<>\\]{3,128}@[A-Za-z0-9]`,
    "i",
  ),
  // Une valeur d'en-tête d'autorisation.
  cle(String.raw`Bearer\s{1,8}${suite("[A-Za-z0-9._~+/-]", 20)}`, "i"),
  // Une valeur nommée comme un secret (« api_key », « client_secret », « access_token »…), en JSON, en variable ou dans une
  // adresse.
  cle(
    String.raw`(?:api[_-]?key|client[_-]?secret|secret[_-]?access[_-]?key|secret[_-]?key|api[_-]?secret|app[_-]?secret|jwt[_-]?secret|npm[_-]?token|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|AccountKey)["'\\\s]{0,10}[:=]["'\\\s]{0,10}${suite("[A-Za-z0-9_+/=.~-]", 16)}`,
    "i",
    avant("[A-Za-z0-9]"),
  ),
];

/** Une suite en base64 décodée, ou null. */
function base64(s: string): string | null {
  const b = s.replace(/=+$/, "");
  try {
    return atob(b.length % 4 === 1 ? b.slice(0, -1) : b);
  } catch {
    return null;
  }
}

/** Les formes vérifiées après coup : le motif trouve un candidat, `valide` décide sur sa valeur (le premier groupe). */
const VERIFIES: readonly { motif: RegExp; valide: (v: string) => boolean }[] = [
  // Un en-tête d'autorisation « Basic » : les octets décodés sont « nom:mot-de-passe ».
  {
    motif: /Authorization["'\\\s]{0,10}:["'\\\s]{0,10}Basic[ \t]{1,4}([A-Za-z0-9+/]{8,2048}={0,2})/gi,
    valide: (v) => /^[^\x00-\x1F\x7F:]{0,256}:[^\x00-\x1F\x7F]*$/.test(base64(v) ?? ""),
  },
  // Une clé privée PEM encodée en base64 (« -----BEGIN » donne « LS0tLS1CRUdJTi »).
  {
    motif: /(LS0tLS1CRUdJTi[A-Za-z0-9+/]{30,82})/g,
    valide: (v) => /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/.test(base64(v.slice(0, v.length - (v.length % 4))) ?? ""),
  },
];

function cleDans(t: string): boolean {
  if (MOTIFS_CLES.some((r) => r.test(t))) return true;
  for (const { motif, valide } of VERIFIES) for (const m of t.matchAll(motif)) if (valide(m[1])) return true;
  return false;
}

/**
 * Les invisibles que retire la lecture des détecteurs (W12, choix de Julien du 12.12.2026) : tout signe ignorable par défaut
 * (\p{Default_Ignorable_Code_Point} : signes sans largeur, joints, U+034F, sélecteurs de variante, remplissages hangul
 * U+115F, U+1160, U+3164, U+FFA0…), tout \p{Cf}, le blanc braille U+2800, les contrôles C0 hors tabulation et fins de ligne, DEL
 * et les contrôles C1. Plus large que sansInvisibles de commun/html-restreint.ts, qui sert aux articles et ne change pas.
 */
const INVISIBLES_LECTURE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/gu;
const MARQUES = /\p{M}/gu;
const CHIFFRES_AUTRES = /(?![0-9])\p{Nd}/gu;
const TIRETS = /[\p{Pd}\u2212]/gu;
const TIRET_ENTRE_CHIFFRES = /(?<=[0-9])-(?=[0-9])/g;
const BARRE_ENTRE = /(?<=[A-Za-z0-9])[/·](?=[A-Za-z0-9])/g;
const BLANCS = /[\s\p{Zs}]+/gu;
const APOSTROPHES = /[\u2018\u2019\u02BC\u2032]/g;
const CAMEL = /(?<=\p{Ll})(?=\p{Lu})/gu;
/**
 * La lecture du vocabulaire (CONCEPTS_A), faite sur chaque lecture du texte : en NFC (« a » et son accent combiné font « à »),
 * les apostrophes en « ' », les tirets en « - », « _ » en espace
 * (« ordonnance_2026.pdf »), un mot en CamelCase coupé (« CertificatMedical »), toute suite de blancs en une espace. Les formats
 * et les clés se lisent sans elle.
 */
export function lectureVocabulaire(t: string): string {
  return coupee(lectureCommune(t));
}

/** « _ » en espace et le CamelCase coupé, seulement s'il y en a : la plupart des textes n'en ont pas. */
const A_COUPER = /_|\p{Ll}\p{Lu}/u;
const coupee = (t: string) => (A_COUPER.test(t) ? reunirBlancs(t.replace(/_/g, " ").replace(CAMEL, " ")) : t);
/** Toute suite de blancs en une espace, seulement s'il y a autre chose qu'une espace seule (en JavaScript, \s couvre \p{Zs}). */
const A_REUNIR = /[^\S ]| {2}/;
const reunirBlancs = (t: string) => (A_REUNIR.test(t) ? t.replace(BLANCS, " ") : t);

/** La lecture du vocabulaire sans « _ » ni CamelCase coupés, pour le reste de MOTS_A. */
function lectureCommune(t: string): string {
  return reunirBlancs(enForme(t, "NFC").replace(APOSTROPHES, "'").replace(TIRETS, "-"));
}

/** La prophylaxie du VIH, écrite comme son sigle : « prep » en minuscules est une préparation (« meal prep »). */
const PREP = /\bPrEP\b/;

function vocabulaireA(t: string): boolean {
  const commune = lectureCommune(t);
  if (PREP.test(commune) || MOTS_A.some((r) => r.test(commune))) return true;
  const v = coupee(commune);
  return CONCEPTS_MOTS.some((r) => r.test(v));
}

/**
 * Un chiffre d'une autre écriture (\p{Nd}) ramené au chiffre ASCII de même valeur. Unicode n'attribue les chiffres décimaux
 * que par suites contiguës de dix, de 0 à 9 : la valeur est le nombre de chiffres qui le précèdent sans interruption,
 * modulo 10 (plusieurs suites peuvent se suivre).
 */
const valeurs = new Map<string, string>();
function chiffreAscii(c: string): string {
  let v = valeurs.get(c);
  if (v === undefined) {
    let cp = c.codePointAt(0)!;
    let n = 0;
    while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1))) {
      cp--;
      n++;
    }
    v = String(n % 10);
    valeurs.set(c, v);
  }
  return v;
}

/**
 * La garde de mémoire de la lecture (W12) : un texte de plus de LECTURE_MAX signes n'est pas lu, et une lecture qui dépasse
 * CROISSANCE fois la longueur du texte (plus MARGE, pour qu'un texte de quelques signes qui se décomposent, « ﷺ » en donne
 * 18, ne compte pas) est arrêtée là. Dans les deux cas, le texte est de classe A d'office, raison « lecture-bornee » : un
 * échec fermé. Le texte tel quel n'est jamais jugé seul à la place, une donnée cachée dans la lecture passerait.
 *
 * Effet voulu sur les appelants : une requête de modèle de plus de deux millions de signes reste sur les modèles maison
 * (passerelle, route « maison »), et un document dont le texte dépasse la borne est déposé sensible (src/titulaire/
 * documents.ts, preparer : un fichier va jusqu'à 10 Mio).
 *
 * La recherche des secrets (commun/secrets.ts) lit avec une borne absolue, BORNE_SECRETS, au lieu de la borne relative : à la
 * passerelle, un texte qui gonfle est un doute et va en classe A ; pour les secrets, un signe répété n'est pas un secret.
 * BORNE_SECRETS ne laisse pas la lecture dépasser LECTURE_MAX signes : au-delà, la forme NFKC du texte, que la recherche des
 * secrets lit aussi, dépasserait elle-même LECTURE_MAX, et le texte serait un secret d'office ; le lire en entier ne
 * changerait rien au verdict, et coûterait jusqu'à quatre fois plus de mémoire.
 */
export const LECTURE_MAX = 2_000_000;
const CROISSANCE = 4;
const MARGE = 64;
/** La borne de la lecture pour la recherche des secrets : LECTURE_MAX signes lus, quel que soit le texte. */
export const BORNE_SECRETS = LECTURE_MAX + MARGE;
/** La lecture se fait par morceaux de cette taille au plus, coupés devant un signe ASCII : la borne s'y contrôle en route. */
const MORCEAU = 1 << 16;

/**
 * La lecture signe à signe : sans invisibles, NFKD sans marques (\p{M}), NFKC, chaque chiffre en ASCII, chaque tiret
 * (\p{Pd}, U+2212) en « - ». null si elle dépasse `borne`. Coupée en morceaux devant un signe ASCII, qui ne se compose
 * avec aucun signe qui le précède et garde ses marques avec lui ; sans signe ASCII dans le dernier demi-morceau, la coupe
 * ne sépare jamais deux moitiés d'un signe (une paire de substitution). Les marques étant retirées, une coupe ailleurs ne
 * change que la composition des jamos hangul, sans chiffre ni lettre latine.
 */
export function lectureDesSignes(t: string, borne: number): string | null {
  const s = t.replace(INVISIBLES_LECTURE, "");
  const morceaux: string[] = [];
  let n = 0;
  for (let i = 0; i < s.length; ) {
    let j = Math.min(i + MORCEAU, s.length);
    if (j < s.length) {
      let k = j;
      while (k > i + MORCEAU / 2 && s.charCodeAt(k) >= 0x80) k--;
      if (s.charCodeAt(k) < 0x80) j = k;
      else if (s.charCodeAt(j) >= 0xdc00 && s.charCodeAt(j) <= 0xdfff) j--;
    }
    const p = enForme(enForme(s.slice(i, j), "NFKD").replace(MARQUES, ""), "NFKC").replace(CHIFFRES_AUTRES, chiffreAscii).replace(TIRETS, "-");
    n += p.length;
    if (n > borne) return null;
    morceaux.push(p);
    i = j;
  }
  return morceaux.join("");
}

/** Un texte tout en ASCII visible, sans blancs répétés, sans « - » entre deux chiffres ni « / » entre deux lettres ou chiffres. */
const ASCII_VISIBLE = /^[\x20-\x7E]*$/;
const A_RELIRE = /  |[0-9]-[0-9]|[A-Za-z0-9]\/[A-Za-z0-9]/;

/**
 * Les lectures d'un texte que jugent les détecteurs (W12, choix de Julien du 12.12.2026), ou null si le texte dépasse la
 * garde de mémoire (LECTURE_MAX, CROISSANCE) : il est alors de classe A d'office.
 *
 * 1. Le texte tel quel, toujours jugé en premier.
 * 2. Sa lecture signe à signe (lectureDesSignes) : sans invisibles, sans marques, en NFKC, ses chiffres en ASCII, ses tirets
 *    en « - ». Un numéro, un mot ou une clé coupés par un signe sans largeur ou un remplissage, accentués, écrits en pleine
 *    chasse ou en chiffres d'une autre écriture sont lus entiers ; une clé ou un numéro de sécurité sociale américain y
 *    gardent leurs tirets et leurs « / ».
 * 3. La même, ses séparateurs relus (secondeLecture) : « - » entre deux chiffres, « / » et « · » entre deux lettres ou
 *    chiffres ASCII comme une espace, toute suite de blancs (tabulations, fins de ligne, espaces de toute largeur) comme une
 *    espace. Ni « _ » ni « , » : ils séparent des noms de code et les nombres d'un tracé, lus ainsi à tort.
 *
 * Chaque lecture s'ajoute aux autres : elle ne peut que trouver plus. Leur limite : des lettres d'un autre alphabet qui
 * imitent le latin, ou un numéro espacé signe par signe, ne sont pas reconnus.
 *
 * Un texte en ASCII visible, sans blancs répétés, sans « - » entre deux chiffres ni « / » entre deux lettres ou chiffres
 * (ASCII_VISIBLE, A_RELIRE) a une seule lecture : chaque étape le laisse tel quel (aucun invisible, aucune marque, NFKD et
 * NFKC sans effet sur l'ASCII, « - » est déjà le tiret lu, son seul blanc est l'espace, jamais doublée).
 */
export function lectures(t: string, borne = CROISSANCE * t.length + MARGE): readonly string[] | null {
  if (t.length > LECTURE_MAX) return null;
  if (ASCII_VISIBLE.test(t) && !A_RELIRE.test(t)) return [t];
  const signes = lectureDesSignes(t, borne);
  if (signes === null) return null;
  const separes = signes.replace(TIRET_ENTRE_CHIFFRES, " ").replace(BARRE_ENTRE, " ").replace(BLANCS, " ");
  return [...new Set([t, signes, separes])];
}

/** La dernière lecture d'un texte (lectures, 3), ou null au-delà de la garde de mémoire : pour les essais. */
export function secondeLecture(t: string): string | null {
  const ls = lectures(t);
  return ls && ls[ls.length - 1];
}

/**
 * Le texte contient-il une clé d'API, un jeton ou une clé privée ? Dans l'une de ses lectures ; oui au-delà de la garde.
 * `borne`, celle de la lecture (lectures) : BORNE_SECRETS pour la recherche des secrets.
 */
export function trouveCle(t: string, borne?: number): boolean {
  const ls = lectures(t, borne);
  return ls === null || ls.some(cleDans);
}

const carteDans = (t: string) => [...t.matchAll(/\b(?:\d[ .-]?){13,19}\b/g)].some((m) => suitesCarte(m[0]).some(luhn));

const DETECTEURS: Detecteur[] = [
  {
    raison: "iban",
    // En majuscules ou non, groupé par des espaces, des points ou des tirets.
    trouve: (t) => [...t.matchAll(/\b[A-Z]{2}\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,4})?\b/gi)].some((m) => suites(m[0]).some(ibanValide)),
  },
  { raison: "carte", trouve: carteDans },
  { raison: "avs", trouve: (t) => /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/.test(t) },
  { raison: "secu-fr", trouve: (t) => /\b[12][\s]?\d{2}[\s]?\d{2}[\s]?(?:\d{2}|2A|2B)[\s]?\d{3}[\s]?\d{3}[\s]?\d{2}\b/.test(t) },
  { raison: "ssn-us", trouve: (t) => /\b\d{3}-\d{2}-\d{4}\b/.test(t) },
  { raison: "mrz", trouve: mrz },
  { raison: "cle", trouve: cleDans },
  { raison: "vocabulaire", trouve: vocabulaireA },
];

/** La raison d'un texte au-delà de la garde de mémoire de la lecture (LECTURE_MAX, CROISSANCE) : classe A d'office. */
export const RAISON_BORNEE = "lecture-bornee";

/** Un détecteur trouve-t-il dans l'une des lectures d'un texte ? `lu` : ses échappements sont ôtés (carteEnCellules). */
const trouveDans = (d: Detecteur, texte: string, ls: readonly string[], lu: boolean) => (lu && d.raison === "carte" ? carteEnCellules(texte) : ls.some(d.trouve));

/** Les raisons de classe A d'un texte : chaque détecteur juge chacune de ses lectures (`lectures`). */
function raisonsDe(texte: string, lu = false): string[] {
  const ls = lectures(texte);
  if (ls === null) return [RAISON_BORNEE];
  return DETECTEURS.filter((d) => trouveDans(d, texte, ls, lu)).map((d) => d.raison);
}

export interface Classement {
  classe: Classe;
  raisons: string[];
}

/**
 * La classe d'un ensemble de textes. `personnel` : ces textes viennent de la vie du titulaire (toujours vrai pour
 * une requête de l'instance), donc au moins B. `lus` : les mêmes, sans les échappements du JSON qu'ils portent (`lisible`).
 */
export function classer(textes: string[], personnel: boolean, sensibles: string[] = [], lus: string[] = []): Classement {
  const raisons = new Set<string>();
  if (sensibles.length) raisons.add("marque-sensible");
  for (const t of textes) for (const r of raisonsDe(t)) raisons.add(r);
  for (const t of new Set(lus)) if (!textes.includes(t)) for (const r of raisonsDe(t, true)) raisons.add(r);
  if (raisons.size) return { classe: "A", raisons: [...raisons] };
  return { classe: personnel ? "B" : "C", raisons: [] };
}

/** Pour les essais et le contrôle de sortie : un texte contient-il encore une donnée de classe A ? `lu` : comme `classer`. */
export function contientA(texte: string, lu = false): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => trouveDans(d, texte, ls, lu));
}

/**
 * Le métier dit par le titulaire (l'onboarding, la question c1 de la séance ; choix de Julien, PR 648) : seul le métier en
 * tête de la valeur ne compte pas (« Médecin - chirurgien », « Infirmière aux urgences », « Avocate - droit de la famille »).
 * Tout le reste se juge comme tout texte, et, dans le doute, compte : un nom de métier, de lieu ou de domaine de la santé et
 * du droit qui ne précise pas ce travail (« Médecin traité par un psychiatre », « Lawyer, divorce pending ») le garde en A.
 *
 * La valeur se lit en morceaux (virgule, point-virgule, parenthèse, « - » entre deux espaces). Le premier commence, après une
 * annonce facultative (« je suis », « ich bin », « I work as »…) et au plus trois qualificatifs, par un ou deux noms de métier ;
 * suivent au plus deux précisions collées (« en droit de la famille », « für Psychiatrie », « à l'hôpital », « im
 * Kantonsspital ») et, s'il y en a, seulement un complément nommé (« de Sion », « in Bern », une année). Un morceau suivant
 * n'est du travail que s'il est fait uniquement d'un métier, d'une précision et d'un complément nommé. Sans métier en tête, la
 * valeur se juge comme tout texte, sa clientèle mise à part (« Fiduciaire spécialisée cabinets médicaux »).
 */
const METIER = String.raw`(?:` + [
  // fr
  String.raw`m[ée]decins?|docteur(?:e|s)?|dr|infirmi(?:er|ère|ere)s?|aides?-soignant(?:e|s|es)?|sages?-femmes?|ost[ée]opathes?|chirurgien(?:ne)?s?|\w*th[ée]rapeutes?|dentistes?|kin[ée]s?|physios?|g[ée]n[ée]ralistes?|psychiatres?|psychologues?|p[ée]diatres?|\w*(?:ologue|iatre)s?|pharmacien(?:ne)?s?|ambulanci(?:er|ère|ere)s?|(?:assistant|secr[ée]taire)e?s? m[ée]dica(?:le|les|ux|l)|avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?|huissiers?(?: de justice)?|greffi(?:er|ère|ere)s?|juges?|magistrat(?:e|s|es)?|procureur(?:e|s|es)?|notaires?|(?:gardien|surveillant)(?:ne|e)?s? (?:de prison|p[ée]nitentiaires?)`,
  // en
  String.raw`doctors?|physicians?|medics?|gps?|nurses?|midwi(?:fe|ves)|osteopaths?|surgeons?|\w*therapists?|dentists?|psychiatrists?|psychologists?|pediatricians?|\w*ologists?|paramedics?|pharmacists?|medical (?:assistants?|secretar(?:y|ies)|receptionists?)|lawyers?|attorneys?|solicitors?|barristers?|paralegals?|judges?|bailiffs?|court clerks?|legal (?:counsel|advisor|assistant)s?|(?:prison|correctional) (?:guard|officer)s?`,
  // de
  String.raw`\w*ae?rzt(?:in|innen|e|en)?|doktor(?:in)?|\w*pfleger(?:in|innen)?|pflegefach(?:frau|mann|frauen|leute|person|personen)|pflegekraft|pflegekrae?fte|krankenschwester(?:n)?|hebammen?|osteopath(?:in|innen|en)?|chirurg(?:in|innen|en)?|\w*therapeut(?:in|innen|en)?|\w*psychiater(?:in|innen)?|\w*psycholog(?:e|en|in|innen)|\w*olog(?:e|en|in|innen)|apotheker(?:in|innen)?|(?:medizinische[nr]? )?(?:praxisassistent(?:in|innen|en)?|fachangestellte[nr]?)|\w*anwae?lt(?:in|innen|e|en)?|advokat(?:in|innen|en)?|jurist(?:in|innen|en)?|rechtsberater(?:in|innen)?|strafverteidiger(?:in|innen)?|richter(?:in|innen)?|gerichtsvollzieher(?:in|innen)?|gerichtsschreiber(?:in|innen)?|notar(?:in|innen|e)?|gefae?ngnis(?:wae?rter|aufseher|direktor|seelsorger)(?:in|innen)?|justizvollzugsbeamt(?:e|er|en|in|innen)`,
  // it
  String.raw`medic[oi]|medichessa|dottor(?:e|essa|i|esse)|infermier[eia]|ostetric(?:a|o|he|i)|osteopat[ai]|chirurg(?:o|a|hi|he)|\w*terapeut[ai]|\w*terapist[ai]|dentist[ai]|psichiatr[ai]|psicolog[oaie]|\w*olog[oaie]|farmacist[ai]|(?:segretari|assistent)[aeio] medic(?:a|o|he|i)|avvocat(?:o|a|i|e|essa|esse)|divorzist[ai]|penalist[ai]|giurist[aei]|giudic[ei]|cancellier(?:e|a|i)|notai[oa]|agent[ei] penitenziari[oa]`,
].join("|") + `)`;
/** Un lieu de travail nommé, après sa préposition (« à l'hôpital », « im Kantonsspital ») ; jamais une prison. */
const LIEU = String.raw`(?:h[ôo]pita(?:l|ux)|cliniques?|cabinets? m[ée]dica(?:l|ux)|ehpad|urgences|tribuna(?:l|ux)(?: de premi[èe]re instance| cantonal| d'arrondissement| de district| administratif)?|cour d'appel|hospitals?|clinics?|nursing homes?|emergency (?:room|department)|courts?|spitex|\w*spital(?:s)?|\w*klinik(?:en|um)?|krankenhaus|pflegeheim|\w*praxis|notaufnahme|\w*gericht(?:s|e|en|shof)?|ospedal[ei]|clinic[ah]e?|casa di cura|pronto soccorso|tribunal[ei])`;
const PREPOSITION_LIEU = String.raw`(?:(?:[àa] l'|au |aux |[àa] la |dans (?:un |une |le |la |l')|at (?:the |a )|in (?:the |a )|im |am |beim |in der |in einer |in einem |an der |am |all'|al |alla |allo |presso (?:l'|il |la |lo )?|nel |nella |nello |nell')(?:\w+ )?)`;
/** Le domaine du droit, qui suit le métier sans préposition (« Juriste contentieux », « Avocate - droit de la famille »). */
const DOMAINE_DROIT = String.raw`(?:droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers|du travail|des affaires|civil|de la sant[ée]|m[ée]dical)|contentieux|divorces?|\w*recht|(?:family|criminal|immigration|employment|divorce|medical|health) law|diritto (?:di famiglia|penale|successorio|dell'immigrazione|del lavoro|civile|sanitario))`;
/** Tout domaine, après une préposition de spécialité (« en oncologie », « für Psychiatrie », « specialized in divorces »). */
const DOMAINE = String.raw`(?:${DOMAINE_DROIT}|\w*(?:olog|iatr)\w*|p[ée]diatrie|sant[ée] mentale|mental health|soins palliatifs|palliative care|scheidung(?:en|srecht)?)`;
const SPECIALITE = String.raw`(?:sp[ée]cialis[ée]e?s? (?:en |dans (?:les |le |la )?|pour )?|specialized in |specialising in |specializing in |handling |spezialisiert auf (?:die |das |den )?|specializzat[oaie] (?:in |nel |nella )?|en |in |f[üu]r |di |of )`;
/** Une précision collée au métier : son domaine ou son lieu de travail. */
const PRECISION = String.raw`(?: ?(?:${SPECIALITE}${DOMAINE}|${DOMAINE_DROIT}|${PREPOSITION_LIEU}${LIEU})(?!\w))`;
const QUALIFICATIF = String.raw`(?:family|criminal|defen[cs]e|immigration|employment|divorce|tax|corporate|trial|personal injury|senior|junior|chief|head|licensed|registered|certified|general|private|public|staff|charge|community|mental health|dental|medical|legal|court|clinical|school|occupational|physical|speech|art|music|veterinary)[ -]`;
/** Un ou deux noms de métier (« Médecin généraliste », « Avvocato divorzista »), après au plus trois qualificatifs. */
const TETE_METIER = String.raw`(?:${QUALIFICATIF}){0,3}${METIER}(?: ${METIER})?(?!\w)`;
/** Ce qui peut suivre une précision : rien, ou un nom propre, une ville, une année (« de Sion », « in Bern », « depuis 2010 »). */
const COMPLEMENT = String.raw`(?: (?:(?:de|du|des|d'|[àa]|au|in|im|am|von|bei|di|at|of|en|depuis|seit|since|dal|dès)(?: |(?<=')))?[\p{Lu}0-9][\p{L}0-9'-]*(?: [\p{Lu}0-9][\p{L}0-9'-]*){0,2})?[ .]*`;
const ANNONCE = /^(?:je suis|j'exerce comme|je travaille (?:comme|en tant que)|en tant que|ich bin|ich arbeite als|arbeite als|als|sono|lavoro come|faccio (?:il|la|l')|i am|i'm|i work as|working as|work as)\s+(?:(?:un|une|ein|eine|einer|a|an|il|la|lo|l'|uno|una)\s+)?/i;
const PREMIER = new RegExp(String.raw`^(${TETE_METIER})((?:${PRECISION}){0,2})(.*)$`, "i");
const SUIVANT = new RegExp(String.raw`^(?:${TETE_METIER}(?:${PRECISION}){0,2}|(?:${PRECISION}){1,2})`, "i");
const FIN_NOMMEE = new RegExp(String.raw`^${COMPLEMENT}$`, "u");
/** Un nom de la santé ou du droit hors de la tête : dans le doute, il compte. */
const DU_TRAVAIL = new RegExp(String.raw`\b(?:${METIER}|${LIEU}|${DOMAINE})(?!\w)|\b(?:prisons?|gefae?ngnis\w*|carcere|justizvollzug\w*)(?!\w)`, "iu");
const CLIENTELE = new RegExp(
  String.raw`\b(?:sp[ée]cialis[ée]e?s?|pour|aupr[èe]s|au service|for|f[üu]r|per|clients?) (?:des |les |de |d'|the |die |i |gli |le )?(?:cabinets? m[ée]dica(?:l|ux)|m[ée]decins|cliniques|h[ôo]pitaux|avocats|[ée]tudes d'avocats|law firms|clinics|hospitals|doctors|lawyers|arztpraxen|kliniken|spitae?ler|anwaltskanzleien|anwae?lte|studi (?:medici|legali)|medici|avvocati|ospedali|cliniche)(?!\w)`,
  "giu",
);
const MORCEAUX_METIER = 20;
const douteux = (t: string) => DU_TRAVAIL.test(t) || contientA(t);

/** Le métier dit par le titulaire contient-il une donnée de classe A, son métier en tête mis à part ? (voir plus haut) */
export function contientAMetier(texte: string): boolean {
  // Sans marques, comme la lecture signe à signe : « Ärztin » se lit « Arztin », ce que les motifs attendent.
  const t = enForme(enForme(texte, "NFKD").replace(MARQUES, ""), "NFC").replace(APOSTROPHES, "'").replace(TIRETS, "-").replace(/\s+/g, " ").trim();
  if (t.length > 600) return contientA(texte);
  const morceaux = t.split(/\s*(?:[,;()\n]|\s-\s|\.\s)\s*/).filter(Boolean);
  if (morceaux.length > MORCEAUX_METIER) return contientA(texte);
  const premier = PREMIER.exec((morceaux[0] ?? "").replace(ANNONCE, ""));
  // Sans métier en tête : comme tout texte, sa clientèle mise à part.
  if (!premier) return contientA(t.replace(CLIENTELE, " "));
  const [, , precisions, reste] = premier;
  // Après une précision, seulement un complément nommé ; sinon la précision et le reste se jugent ensemble. Le complément se
  // lit sans « i » : « [\p{Lu}] » y prendrait aussi les minuscules.
  if (precisions && !FIN_NOMMEE.test(reste) ? douteux(precisions + reste) : douteux(reste)) return true;
  return morceaux.slice(1).some((m) => {
    const tete = SUIVANT.exec(m);
    return !(tete && FIN_NOMMEE.test(m.slice(tete[0].length))) && douteux(m);
  });
}

/**
 * contientA sans le vocabulaire : les formats seuls (un IBAN, une carte, une clé), et toujours la garde de la lecture. Pour
 * les descriptions des outils de MEGGA, qui nomment des workflows et des spécialistes (« litige », « Medical Billing »).
 */
export function contientFormatA(texte: string): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => d.raison !== "vocabulaire" && ls.some(d.trouve));
}
