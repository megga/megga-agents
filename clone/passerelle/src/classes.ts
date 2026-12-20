// Le classement des données (docs/clone-agent/12-confidentialite.md, « Les trois classes »).
//
// A : sensible (santé, comptes, identité officielle, juridique, secrets) : jamais à l'extérieur, même pseudonymisée.
// B : personnelle : à l'extérieur seulement pseudonymisée.
// C : neutre.
//
// Prototype : des règles (formats et vocabulaire). En production, un détecteur d'entités ouvert s'y ajoute, servi
// par les modèles maison. Dans le doute, la classe la plus haute.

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
  fr: string;
  en: string;
  de: string;
  it: string;
  es?: string;
}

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
    fr: String.raw`diagnosti\w*(?! (?:immobilier|[ée]nerg|de performance|technique|amiante|plomb|termites|dpe))`,
    en: String.raw`diagnosed|(?:medical|clinical|psychiatric|cancer|terminal|his|her|my|their) diagnos(?:is|es)`,
    de: String.raw`(?:die|eine|meine|deine|seine|ihre|ihrer|seiner|ae?rztliche[nr]?|medizinische[nr]?) diagnose\w*|diagnose:|diagnostiz\w*`,
    it: String.raw`diagnosi|diagnosticat[oaie]`,
  },
  {
    concept: "ordonnance et médicaments",
    fr: String.raw`ordonnances?|m[ée]dicaments?|antibiotiques?|antid[ée]presseurs?`,
    en: String.raw`prescriptions?|medications?|medicines?|antibiotics?|antidepressants?`,
    de: String.raw`\w*medikament\w*|antibiotik\w*|antidepressiv\w*|\w*pharmaka`,
    it: String.raw`farmac[oi]|antibiotic[oi]|antidepressiv[oi]|psicofarmac[oi]`,
  },
  {
    concept: "médical",
    fr: String.raw`m[ée]dica(?!l (?:insurance|aid))\w*|m[ée]decine|(?:probl[èe]mes?|[ée]tat|raisons?) de sant[ée]|certificat m[ée]dical`,
    en: String.raw`medical(?! (?:insurance|aid))\w*|health (?:condition|issues?|problems?|records?)|sick note|doctor's note`,
    de: String.raw`medizin\w*|ae?rztlich\w*|gesundheit(?:szustand|sproblem\w*|lich\w*)|arbeitsunfae?hig\w*`,
    it: String.raw`medica|medicina|(?:stato|problemi?|motivi) di salute|certificato medico`,
  },
  {
    concept: "médecin",
    fr: String.raw`m[ée]decins?|chez (?:le|mon|un) (?:docteur|toubib)|(?:chez )?(?:le|la|mon|ma|son|sa|votre|notre) g[ée]n[ée]raliste`,
    en: String.raw`doctors?(?! of (?:philosophy|science|law|arts|letters|business|education|music|divinity))|physicians?|medics?|(?:my|our|your|his|her|the) gp|gp (?:appointment|surgery)`,
    // Le dentiste (Zahnarzt) en est ; le vétérinaire (Tierarzt), le thé noir (Schwarztee), « verharzt » non.
    de: String.raw`(?!\w*(?:tier|schw|verh)ae?rzt)\w*ae?rzt\w*|(?:beim|zum) doktor`,
    it: String.raw`(?<!famiglia |casa |villa |palazzo |cappelle |de' )medic[oi]|medichessa|dal (?:dottore|medico)`,
  },
  {
    concept: "soignants",
    fr: String.raw`infirmi\w*|aides?-soignant\w*|sages?-femmes?|ost[ée]opathes?|chirurg\w*|p[ée]diatres?|gyn[ée]co(?:logues?)?|dentistes?|kin[ée]s?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    en: String.raw`nurses?|nursing (?:home|care)|midwi(?:fe|ves)|osteopaths?|surgeons?|surger(?:y|ies)|pediatricians?|gyn(?:a)?ecologists?|paramedics?|dentists?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    de: String.raw`krankenpfleg\w*|krankenschwester\w*|altenpfleg\w*|pflege(?:fach\w*|kraft\w*|heim\w*|dienst\w*|personal|bedue?rftig\w*)|spitex|hebamme\w*|osteopath\w*|chirurg\w*|gynae?kolog\w*|physios?|(?:onko|kardio|neuro|dermato)log\w*`,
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
    fr: String.raw`(?<!(?:assurances?|caisses?|cotisations?|primes?)[- ])maladies?|malades?`,
    en: String.raw`illness\w*|diseases?|sick (?:leave|days?|pay)`,
    de: String.raw`(?!kinderkrankheit)\w*krankheit\w*|erkrank\w*|(?<!das |es )(?:bin|ist|sind|bist|seid|war|waren|wurde|wurden|werde|seit|schwer|chronisch|psychisch) krank|todkrank\w*|krankgeschrieben|krankmeldung\w*|krankschreibung\w*|kranken(?!kasse|versicher)\w*`,
    it: String.raw`(?<!assicurazion[ei] )malatti\w*|(?<!cass[ae] )malat[oaie]`,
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
    fr: String.raw`cancers?|tumeurs?|leuc[ée]mi\w*|biopsies?`,
    en: String.raw`cancers?|tumou?rs?|leuka?e?mi\w*|(?<!mechanic |code |data |design )biops(?:y|ies)`,
    de: String.raw`\w*tumor\w*|leukae?mi\w*|biopsie\w*|(?:brust|darm|lungen|haut|prostata|blut|magen|knochen|gebae?rmutterhals|bauchspeicheldrue?sen|hoden|eierstock)krebs|krebs(?:erkrank\w*|diagnose|patient\w*|behandlung|therapie|zell\w*|vorsorge|leiden)|(?:hat|habe|hast|hatte|an|gegen) krebs`,
    it: String.raw`cancro|tumor[ei]|leucemi\w*|biopsi[ae]`,
  },
  {
    concept: "santé courante",
    fr: String.raw`avc|infarctus|crises? cardiaques?|h[ée]patites?|aux urgences|prises? de sang|analyses? de sang|r[ée]sultats? d'analyses? (?:de sang|m[ée]dicales|sanguines)|arr[êe]ts? de travail|covid long|positi(?:f|ve) au covid|(?:j'ai|il a|elle a|ils ont|ai eu|a eu|attrap[ée]e?) (?:le )?covid|infections? sexuellement transmissibles?|d[ée]pistage (?:des |d'une )?(?:ist|mst)|(?:parcours|une|la|en) pma|f[ée]condation in vitro|assurance[- ]invalidit[ée]|rente ai`,
    en: String.raw`(?:had|has|have|suffered|suffering|after) a stroke|stroke patients?|heart attacks?|hepatitis|emergency room|(?:in|to) the er|blood (?:tests?|work)|long covid|(?:tested|tests) positive for covid|(?:have|has|had|got|caught) covid|sexually transmitted|stds|stis|an (?:std|sti)|ivf|disability insurance`,
    de: String.raw`schlaganfall\w*|\w*infarkt\w*|hepatitis|notaufnahme|blutuntersuchung\w*|blutwerte|blutbild|long covid|(?:positiv auf|habe|hat|hatte) (?:corona|covid)|corona-?positiv|kue?nstliche befruchtung|ivf|iv-rente|invalidenversicherung`,
    it: String.raw`ictus|(?:un|l'|ha avuto un|colpito da) infarto|infarto (?:del miocardio|cardiaco)|epatite|pronto soccorso|(?:esami|analisi) del sangue|long covid|positiv[oa] al covid|(?:ho|ha|hanno|avuto|preso) (?:il )?covid|malattie sessualmente trasmissibili|(?:la|una) pma|procreazione (?:medicalmente )?assistita|fecondazione assistita|rendita ai`,
  },
  {
    concept: "dépression et santé mentale",
    fr: String.raw`(?<!tropical |tropicale |tropische |tropischen |tropicali )d[ée]pressions?(?! (?:atmosph|tropical))|d[ée]pressi(?:f|fs|ve|ves)|suicid\w*`,
    en: String.raw`(?<!tropical |tropicale |tropische |tropischen |tropicali )depressions?(?! (?:atmosph|tropical))|depressive|(?:i'm|i am|i was|i've been|he's|she's|he is|she is|he was|she was|they're|they are|you're|you are|feel|feels|feeling|felt|clinically|severely) depressed|suicid\w*`,
    de: String.raw`(?<!tropical |tropicale |tropische |tropischen |tropicali )depression(?:en)?(?! (?:atmosph|tropisch))|depressiv\w*|suizid\w*|selbstmord\w*`,
    it: String.raw`(?<!tropical |tropicale |tropische |tropischen |tropicali )depression[ei](?! (?:atmosf|tropical))|depress[oa]|suicid\w*`,
  },
  {
    concept: "santé mentale et dépendances",
    fr: String.raw`sant[ée] mentale|troubles? anxieux|anxi[ée]t[ée] g[ée]n[ée]ralis[ée]e|crises? d'(?:angoisse|anxi[ée]t[ée])|souffre d'anxi[ée]t[ée]|(?:fait|faire|fais|en|un|son|mon|ma|sa|leur|apr[èe]s (?:un|son|mon|sa)) burn-?out|bipolaires?|tdah|alcooliques?|alcoolisme|addictions?|d[ée]pendance (?:[àa] l'alcool|aux? (?:drogues?|jeux?|opiac[ée]s|m[ée]dicaments?)|affective)|toxicomane\w*|d[ée]sintox\w*|anorexi\w*|boulimi\w*`,
    en: String.raw`mental health|anxiety (?:disorder|attacks?)|social anxiety|panic attacks?|suffers? from anxiety|(?:recovering from|suffering from|suffers from|had|has|have|in|after|my|his|her|their) (?:a )?burn-?out|burned out|burnt out|bipolar(?! (?:transistor|junction|stepper|motor|electrode))|adhd(?!-(?:friendly|aware))|alcoholics?|alcoholism|addiction|drug addicts?|in rehab|rehab (?:center|centre|clinic|facility)|went to rehab|anorexi\w*|bulimi\w*`,
    de: String.raw`psychische (?:gesundheit|erkrankung\w*|probleme|stoe?rung\w*)|angststoe?rung\w*|panikattacke\w*|(?:ein|einen|einem|im|mein|meinen|sein|seinen|ihr|ihren|hat|hatte|habe|nach dem|nach einem) burn-?out|bipolar\w*|adhs|alkoholkrank\w*|alkoholiker\w*|(?:alkohol|drogen|spiel|mager|ess|tabletten|medikamenten|nikotin|heroin|kokain|opiat)sucht\w*|sucht(?:klinik|kranke?\w*|krankheit|beratung|therapie|problem\w*|erkrank\w*|mittel)\w*|(?:alkohol|drogen|spiel|tabletten)?sue?chtig\w*|reha(?:klinik|zentrum|aufenthalt)?\w*|bulimi\w*|anorexi\w*`,
    it: String.raw`salute mentale|disturb[oi] (?:d'ansia|bipolare|alimentar[ei]|mental[ei])|attacchi? di panico|(?:attacchi|crisi|soffre) d'ansia|(?:un|in|il suo|il mio|ha avuto un|avuto un|dopo un) burn-?out|bipolare|adhd(?!-(?:friendly|aware))|alcolizzat[oaie]|alcolista|dipendenza (?:da|dall'|dalla|dal|dai|dagli|dalle) ?(?:alcol|alcool|droga|droghe|gioco|farmaci|cocaina|eroina)|tossicodipenden\w*|(?:centro di |in )riabilitazione|riabilitazione (?:motoria|cardiologica|neurologica|psichiatrica)|anoressi\w*|bulimi\w*`,
  },
  {
    concept: "grossesse",
    fr: String.raw`grossesses?|enceintes?(?! (?:bluetooth|connect|portable|acoustique|sans fil|sonore|hi-?fi))|avortements?|fausses? couches?|ivg`,
    en: String.raw`pregnan\w*|abortions?|miscarriages?`,
    de: String.raw`\w*schwanger\w*|abtreibung\w*|fehlgeburt\w*`,
    it: String.raw`incinta|gravidanz[ae]|abort[oi]`,
    es: String.raw`embarazada`,
  },
  {
    concept: "hospitalisation",
    fr: String.raw`hospitalis\w*|h[ôo]pita(?:l|ux)`,
    en: String.raw`hospitali[sz]\w*|hospitals?`,
    // Spital et Klinik en fin de mot composé (Kantonsspital, Privatklinik), pas une rue (Spitalgasse) ni un atelier (Velo-Klinik).
    de: String.raw`hospitalisi\w*|\w*spital(?:ae?ler|ae?lern|s|aufenthalt|eintritt)?|krankenhaus\w*|(?!\w*(?:tier|zahn|fahrrad|velo|handy|puppen|auto|computer|pc|schuh|uhren)klinik)\w*klinik(?:um|en|aufenthalt)?`,
    it: String.raw`ospedal\w*|ricoverat[oaie]|ricovero (?:in|ospedaliero)`,
  },
  {
    concept: "séropositivité",
    fr: String.raw`s[ée]ropositi\w*|vih|sida`,
    en: String.raw`hiv`,
    de: String.raw`hiv-positiv\w*|hiv`,
    it: String.raw`sieropositiv[oaie]|hiv`,
  },
  {
    concept: "handicap",
    fr: String.raw`handicap\w*|invalidit[ée]`,
    en: String.raw`disabilit(?:y|ies)|invalidity`,
    de: String.raw`(?:mit|eine[rn]?|seine[rn]?|ihre[rn]?|meine[rn]?|deine[rn]?|unsere[rn]?|geistige[rn]?|koe?rperliche[rn]?|psychische[rn]?|schwere[rn]?|kognitive[rn]?) behinderung(?:en)?|behindertenausweis\w*|schwerbehindert\w*|invaliditae?t\w*`,
    // « disabilità » avec son accent ; sans lui, c'est le verbe (« disabilita la notifica »), sauf dans une tournure de nom.
    it: String.raw`disabilit[àÀ]|disabilita'|(?:la|sua|mia|tua) disabilita (?:di|del|della|dei|delle)|(?:con|portatore di|portatori di|affett[oa] da) disabilita|disabil[ei]|invalidit[àÀ]`,
  },
  {
    concept: "violences",
    fr: String.raw`violences? (?:conjugales?|domestiques?|sexuelles?)|viols?|agressions? sexuelles?|harc[èe]lement sexuel|abus sexuels?|attouchements?|ordonnance de protection|inceste|p[ée]dophil\w*`,
    en: String.raw`domestic (?:violence|abuse)|rapes?|raped|raping|rapists?|sexual(?:ly)? (?:assault\w*|abuse\w*|harass\w*)|restraining order|child abuse|incest|pedophil\w*`,
    de: String.raw`hae?usliche gewalt|vergewaltig\w*|sexuelle[nr]? (?:belae?stigung|gewalt|ue?bergriff\w*|missbrauch)|sexueller missbrauch|kindesmissbrauch|kontaktverbot\w*|rayonverbot\w*|annae?herungsverbot\w*|gewaltschutz\w*|inzest`,
    it: String.raw`violenz[ae] (?:domestic[ah]e?|sessual[ei]|di genere)|stupr[oi]|stuprat[oaie]|molestie sessuali|abus[oi] sessual[ei]|ordine (?:restrittivo|di protezione)|divieto di avvicinamento|pedofil\w*|incesto|femminicidi\w*`,
  },

  // Droit
  {
    concept: "avocat",
    fr: String.raw`(?<![0-9] |salade d'|toast [àa] l'|tartine [àa] l'|pur[ée]e d')avocat(?:e|es|s)?(?! (?:bien |tr[èe]s )?m[ûu]rs?| (?:et|aux) crevettes)|juristes?|conseill(?:er|ère|ere)s? juridiques?`,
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
    fr: String.raw`proc[èe]s(?![- ]verba)|judiciair\w*|prud'?hom\w*|en justice|cour d'(?:appel|assises)|cour de cassation|assignations? (?:en justice|[àa] compara[iî]tre)|jugements? (?:rendu|du tribunal|de divorce|d[ée]finitif|par d[ée]faut)|(?:le|un) jugement a [ée]t[ée] rendu`,
    en: String.raw`lawsuits?|sued|court (?:case|hearing|order|date|ruling)s?|in court|courtroom|judicial\w*|subpoena\w*|(?:we're|i'm|they're|we are|i am|they are|he's|she's|is|are) suing|(?:going to|will|gonna|threatened to|want to|decided to) sue (?:them|him|her|us|you|me|the|my|our|their)|pleaded (?:guilty|not guilty)|pled guilty|probation officer|guilty verdict|jury verdict|(?:the )?court ruled|small claims court|criminal trial|on trial|stand trial|(?:the )?judge ruled`,
    de: String.raw`(?:gerichts|straf|zivil)prozess\w*|(?:straf|ermittlungs|gerichts|zivil|schlichtungs|scheidungs|asyl)verfahren\w*|schlichtungs(?:stelle|behoe?rde)\w*|gerichtlich\w*|gerichts(?:termin|verhandlung|urteil|beschluss|kosten|akte)\w*|das urteil ist gefallen|urteil des \w*gerichts|berufung (?:einlegen|eingelegt|einreichen|eingereicht)|in berufung (?:gehen|gegangen)`,
    it: String.raw`processo (?:penale|civile)|causa (?:legale|civile|penale|di divorzio)|(?:fare|fatto|faccio|fa) causa|giudiziari\w*|giudizial[ei]|sentenz[ae] (?:del tribunale|di (?:primo grado|appello|condanna|divorzio|separazione)|definitiva|della corte)|citazion[ei] in giudizio|citat[oa] in giudizio|ricorso in appello|corte d'(?:appello|assise)|corte di cassazione`,
    es: String.raw`demanda judicial`,
  },
  {
    concept: "tribunal",
    fr: String.raw`tribunal\w*|juge (?:d'instruction|des enfants|aux affaires familiales)|devant (?:le|la) juge`,
    en: String.raw`tribunal\w*`,
    // Les tribunaux nommés (Bezirksgericht, Handelsgericht…), jamais un plat (Hauptgericht, Fischgericht) ni « gerichtet ».
    de: String.raw`vor gericht|\w*(?:amts|bezirks|land|landes|kantons|ober|bundes|arbeits|familien|straf|zivil|verwaltungs|schieds|sozial|jugend|appellations|kassations|berufungs|kriminal|handels|miet|finanz|steuer|patent|militae?r|schwur|schoe?ffen|kreis|polizei|friedens|insolvenz|nachlass|vormundschafts|verfassungs|vollstreckungs|register|scheidungs)gericht(?:s|e|en|es|shof)?|gerichtshof\w*|gericht (?:hat|hatte) (?:entschieden|geurteilt|verurteilt|abgewiesen|festgestellt|angeordnet)|gericht (?:entschied|urteilte|verurteilte|ordnete)`,
    it: String.raw`tribunal[ei]|giudice (?:di pace|istruttore|tutelare|del lavoro|penale|civile|delle indagini)|davanti al giudice`,
  },
  {
    // La plainte d'un client (« gestion des plaintes », SAV) n'en est pas une : seulement la plainte en justice.
    concept: "plainte",
    fr: String.raw`port(?:e|es|ons|ez|ent|er|ais|ait|erai|era|erons|eront)? plainte|(?:d[ée]p[ôo]t|d[ée]pos[ée]e?s?|retir[ée]e?s?|classement) (?:de |d'une |une |sa |ma |la |leur |notre )?plainte|plaintes? (?:contre|p[ée]nales?|aupr[èe]s de la police|pour (?:vol|agression|harc[èe]lement|viol|escroquerie|fraude|diffamation|violences?))`,
    en: String.raw`pressed charges|criminal (?:charges?|complaint)|charged with (?:murder|theft|fraud|assault|dui|drunk driving|a crime|a felony|a misdemeanor|manslaughter|rape|battery|possession|burglary|robbery|harassment)|criminally charged`,
    de: String.raw`klage|anklage\w*|sammelklage\w*|klageschrift\w*|verklag\w*|strafanzeige\w*|anzeige (?:erstattet|erstatten|gegen)`,
    it: String.raw`denunci[ae](?! dei redditi)|denunciat[oaie]|querel[ae]`,
  },
  {
    concept: "litige",
    fr: String.raw`litiges? avec|litiges? (?:judiciaires?|devant)|en litige|contentieux`,
    en: String.raw`litigation`,
    de: String.raw`rechtsstreit\w*`,
    it: String.raw`contenzios[oi]|controversia legale|lite giudiziaria|vertenza legale`,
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
    fr: String.raw`garde [àa] vue|mis(?:e)? en examen|inculp\w*|incarc[ée]r\w*|d[ée]tention provisoire|en prison`,
    en: String.raw`(?:was|were|been|got|get|being|is|are|be|police) arrested|arrested (?:for|on suspicion|after)|taken into custody|police custody|remanded in custody|indicted|incarcerat\w*|jailed|in prison|prison sentence`,
    de: String.raw`festgenommen|(?:wurde|wurden|worden|wird|werden) verhaftet|verhaftung\w*|untersuchungshaft|polizeigewahrsam|gefae?ngnis\w*|haftstrafe\w*|angeklagt\w*`,
    it: String.raw`arrestat[oaie]|custodia cautelare|fermo di polizia|in carcere|carcerat[oaie]|l'imputat[oa]|imputat[oaie] (?:di|per) (?:omicidio|furto|frode|truffa|rapina|corruzione|lesioni|violenza|stalking|reato|reati)`,
  },
  {
    concept: "condamnation",
    fr: String.raw`condamn\w*|casier judiciaire`,
    en: String.raw`convicted|sentenced to|criminal record`,
    de: String.raw`verurteil\w*|vorbestraft\w*|strafregister\w*|strafbefehl\w*`,
    it: String.raw`condann\w*|fedina penale|precedenti penali`,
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
    fr: String.raw`testaments?(?! to )|h[ée]riti(?:er|ers|ère|ere|ères|eres)|la succession(?! (?:d|du|des|au|en|[àa] la t[êe]te))|succession de (?:mon|ma|son|sa|leur|feu)|d[ée]claration de succession|droits de succession`,
    en: String.raw`testaments?(?! to )|probate|last will and testament|inheritance tax`,
    de: String.raw`testament(?:e|en|s|arisch\w*)?(?! to )|erbschaft\w*|erbschein\w*|erbvertrag\w*|erbteil\w*|erbschaftssteuer\w*`,
    it: String.raw`testament[oi]|eredi (?:legittimi|testamentari)|successione (?:ereditaria|legittima|testamentaria)|dichiarazione di successione`,
  },
];

/**
 * Les noms de métiers de santé et de droit, avec leurs lieux et leurs domaines, dans les quatre langues : retirés d'un métier
 * dit par le titulaire avant de le juger (`contientAMetier`, choix de Julien, PR 648). « Je suis médecin » n'est pas un fait
 * sensible ; « infirmière, en arrêt pour un cancer » l'est, par le cancer. Ailleurs, ces mots gardent leur rôle.
 */
const METIERS = new RegExp(
  String.raw`\b(?:` +
    [
      // fr
      String.raw`m[ée]decins?|docteurs?|infirmi\w*|aides?-soignant\w*|sages?-femmes?|ost[ée]opathes?|chirurgien\w*|\w*th[ée]rapeutes?|dentistes?|kin[ée]s?|physios?|g[ée]n[ée]ralistes?|psychiatres?|psychologues?|avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?|h[ôo]pital|clinique|cabinet m[ée]dical|ehpad|droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers|du travail|des affaires|civil)`,
      // en
      String.raw`doctors?|physicians?|medics?|gps?|nurses?|midwi(?:fe|ves)|osteopaths?|surgeons?|\w*therapists?|dentists?|psychiatrists?|psychologists?|pediatricians?|paramedics?|lawyers?|attorneys?|solicitors?|barristers?|paralegals?|legal (?:counsel|advisor)|hospital|clinic|nursing home|(?:family|criminal|immigration|employment|divorce) law(?:yers?)?`,
      // de
      String.raw`\w*ae?rzt(?:in|innen|e|en)?|doktor(?:in)?|\w*pfleger(?:in|innen)?|pflegefach\w*|pflegekraft\w*|krankenschwester\w*|hebamme\w*|osteopath\w*|chirurg(?:in|innen|en)?|\w*therapeut(?:in|innen|en)?|\w*psychiater(?:in|innen)?|\w*psycholog(?:e|en|in|innen)|\w*anwae?lt\w*|advokat\w*|jurist(?:in|innen|en)?|rechtsberat\w*|spitex|\w*spital|\w*klinik|krankenhaus|pflegeheim|praxis|\w*recht`,
      // it
      String.raw`medic[oi]|medichessa|infermier\w*|ostetric[ah]e?|osteopat[ai]|chirurg[oh]i?|\w*terapeut[ai]|\w*terapist[ai]|dentist[ai]|psichiatr[ai]|psicolog[oaie]|avvocat\w*|giurist[aei]|ospedale|clinica|casa di cura|diritto (?:di famiglia|penale|successorio|dell'immigrazione|del lavoro|civile)|di (?:base|famiglia)`,
      // Les spécialités, dans toutes les langues : oncologie, pédiatrie, psychiatrie…
      String.raw`\w*(?:olog|iatr)\w*`,
    ].join("|") +
    String.raw`)(?!\w)`,
  "gi",
);

// Santé et droit (CONCEPTS_A). Le début d'un mot par \b, sa fin par (?!\w). Lus sur la lecture du vocabulaire, noms de
// fichier et CamelCase coupés compris (lectureVocabulaire).
const CONCEPTS_MOTS = CONCEPTS_A.map((c) => new RegExp(String.raw`\b(?:${[c.fr, c.en, c.de, c.it, c.es].filter(Boolean).join("|")})(?!\w)`, "i"));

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
 * Une ligne de métier dit par le titulaire : un fait des consignes (« - métier: … », agents.ts et identite.ts), du dossier ou
 * du Portrait montré au modèle (« fait 3: métier = … », faire.ts), aussi dans un JSON (« \n » écrit en deux signes) ou dans
 * une lecture aux blancs réunis, où la ligne s'arrête au tiret de la suivante. 500 signes au plus.
 */
const LIGNE_METIER = /((?:^|\n|\\n| )(?:- |fait \d{1,9}: )m[ée]tier(?::| =) )((?:(?! - )[^\n\\]){0,500})/gi;

/**
 * La lecture du vocabulaire (CONCEPTS_A), faite sur chaque lecture du texte : en NFC (« a » et son accent combiné font « à »),
 * les apostrophes en « ' », les tirets en « - », une ligne de métier dit sans ses noms de métier (METIERS), « _ » en espace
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
  return reunirBlancs(t
    .normalize("NFC")
    .replace(APOSTROPHES, "'")
    .replace(TIRETS, "-")
    .replace(LIGNE_METIER, (_, debut: string, valeur: string) => debut + valeur.normalize("NFKD").replace(MARQUES, "").replace(METIERS, " ")));
}

function vocabulaireA(t: string): boolean {
  const commune = lectureCommune(t);
  if (MOTS_A.some((r) => r.test(commune))) return true;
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
    const p = s.slice(i, j).normalize("NFKD").replace(MARQUES, "").normalize("NFKC").replace(CHIFFRES_AUTRES, chiffreAscii).replace(TIRETS, "-");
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

const DETECTEURS: Detecteur[] = [
  {
    raison: "iban",
    // En majuscules ou non, groupé par des espaces, des points ou des tirets.
    trouve: (t) => [...t.matchAll(/\b[A-Z]{2}\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,4})?\b/gi)].some((m) => suites(m[0]).some(ibanValide)),
  },
  { raison: "carte", trouve: (t) => [...t.matchAll(/\b(?:\d[ .-]?){13,19}\b/g)].some((m) => suitesCarte(m[0]).some(luhn)) },
  { raison: "avs", trouve: (t) => /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/.test(t) },
  { raison: "secu-fr", trouve: (t) => /\b[12][\s]?\d{2}[\s]?\d{2}[\s]?(?:\d{2}|2A|2B)[\s]?\d{3}[\s]?\d{3}[\s]?\d{2}\b/.test(t) },
  { raison: "ssn-us", trouve: (t) => /\b\d{3}-\d{2}-\d{4}\b/.test(t) },
  { raison: "mrz", trouve: mrz },
  { raison: "cle", trouve: cleDans },
  { raison: "vocabulaire", trouve: vocabulaireA },
];

/** La raison d'un texte au-delà de la garde de mémoire de la lecture (LECTURE_MAX, CROISSANCE) : classe A d'office. */
export const RAISON_BORNEE = "lecture-bornee";

/** Les raisons de classe A d'un texte : chaque détecteur juge chacune de ses lectures (`lectures`). */
function raisonsDe(texte: string): string[] {
  const ls = lectures(texte);
  if (ls === null) return [RAISON_BORNEE];
  return DETECTEURS.filter((d) => ls.some(d.trouve)).map((d) => d.raison);
}

export interface Classement {
  classe: Classe;
  raisons: string[];
}

/**
 * La classe d'un ensemble de textes. `personnel` : ces textes viennent de la vie du titulaire (toujours vrai pour
 * une requête de l'instance), donc au moins B.
 */
export function classer(textes: string[], personnel: boolean, sensibles: string[] = []): Classement {
  const raisons = new Set<string>();
  if (sensibles.length) raisons.add("marque-sensible");
  for (const t of textes) for (const r of raisonsDe(t)) raisons.add(r);
  if (raisons.size) return { classe: "A", raisons: [...raisons] };
  return { classe: personnel ? "B" : "C", raisons: [] };
}

/** Pour les essais et le contrôle de sortie : un texte contient-il encore une donnée de classe A ? */
export function contientA(texte: string): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => ls.some(d.trouve));
}

/**
 * Un métier dit par le titulaire (l'onboarding, onboarding.ts) contient-il une donnée de classe A, ses noms de métier, de
 * lieu et de domaine retirés (METIERS) ? « Je suis médecin » non ; « infirmière, en arrêt pour un cancer » oui. Le même
 * jugement que la passerelle porte sur la ligne « - métier: … » des consignes, où ce fait entre.
 */
export function contientAMetier(texte: string): boolean {
  return contientA(`- métier: ${texte.replace(/\s+/g, " ")}`);
}

/**
 * contientA sans le vocabulaire : les formats seuls (un IBAN, une carte, une clé), et toujours la garde de la lecture. Pour
 * les descriptions des outils de MEGGA, qui nomment des workflows et des spécialistes (« litige », « Medical Billing »).
 */
export function contientFormatA(texte: string): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => d.raison !== "vocabulaire" && ls.some(d.trouve));
}
