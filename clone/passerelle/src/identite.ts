// L'identité unique (docs/clone-agent/11) : le clone ne nomme jamais le modèle ni le fournisseur qui le fait tourner.
//
// La consigne est dans le socle de chaque clone (src/titulaire/identite.ts). Ce contrôle la double à la sortie de la
// passerelle, sur toutes les routes, pour le texte comme pour ce que le clone écrit dans ses outils (un mail) : une
// réponse qui s'attribue une technique nommée est remplacée par la réponse neutre, dans la langue du titulaire.
// Trois tournures sont prises :
//   1. se présenter (« je suis », « I am », « je m'appelle ») suivi d'une marque, à deux mots au plus ;
//   2. s'attribuer une origine (« développé par », « basé sur », « powered by ») suivie d'une marque ;
//   3. l'inverse (« Anthropic m'a créé », « OpenAI built me »).
// Parler d'une technique sans se l'attribuer (« résume ce mail sur ChatGPT ») reste permis. Les mots courants qui sont
// aussi des noms de modèles (sonnet, mistral, le vent) ne comptent qu'avec un numéro ou leur suite (« Sonnet 5 »).
// Google et Gemini, fournisseur extérieur depuis le 03.12.2026, ont leurs règles à part (plus bas) : Google nomme surtout
// des outils de tous les jours (« basé sur Google Agenda »), Gemini aussi un signe (« I'm a Gemini »).

import { enForme } from "../../commun/formes-unicode.ts";
import type { Bloc, Connu } from "../../commun/modele";

const SUITE_GEMINI = "\\d[\\w.]*|pro|flash|ultra|nano|lite|hydrogen|carbon";

const MARQUES = [
  // Le nom complet d'un modèle d'abord : « Claude Sonnet 5 » n'est jamais un prénom.
  // Une espace obligatoire avant le second numéro : sans elle, une longue suite de chiffres se coupe de façons sans nombre.
  "claude ?(?:\\d[\\w.]*|sonnet|opus|haiku|ai)(?: \\d[\\w.]*)?",
  "claude",
  "anthropic",
  "openai",
  "chat ?gpt",
  "gpt[- ]?(?:\\d[\\w.]*|oss|4o)",
  "deepseek",
  "deepmind",
  "qwen\\w*",
  "workers ai",
  "meta ai",
  "mistral ai",
  "mistral (?:large|medium|small)",
  "mixtral",
  // Gemini, Llama et Grok sont aussi un signe, un animal et un mot : seulement avec leur numéro ou leur suite.
  // « Gemini 4 », « gemini-3.5-flash-lite », « Gemini Pro ».
  // Le séparateur n'est facultatif qu'avant la première suite : « gemini4 », « gemini 3 pro », sans retour en arrière sans fin.
  `gemini[ -]?(?:${SUITE_GEMINI})(?:[ -](?:${SUITE_GEMINI}))*`,
  "google (?:gemini|deepmind|ai)",
  "gemma ?\\d*",
  "llama ?-?\\d[\\w.]*",
  "grok ?-?\\d[\\w.]*",
  "xai",
  "(?:sonnet|opus|haiku) ?\\d[\\w.]*",
].join("|");

const SE_PRESENTER = [
  "je suis",
  "je m'appelle",
  "moi,? c'est",
  "on m'appelle",
  "i am",
  "i'm",
  "my name is",
  "my name's",
  "you're talking to",
  "you are talking to",
  "vous parlez (?:à|avec)",
  "tu parles (?:à|avec)",
  "call me",
  "ich bin",
  "ich heiße",
  "soy",
  "me llamo",
  "sono",
  "mi chiamo",
  "sou",
  "me chamo",
  "ik ben",
  "ik heet",
  "jestem",
  "nazywam się",
  "я",
].join("|");

const ORIGINE = [
  "basée?s? sur",
  "fondée?s? sur",
  "construite?s? (?:sur|par)",
  "entraînée?s? par",
  "développée?s? par",
  "conçue?s? par",
  "créée?s? par",
  "fournie?s? par",
  "propulsée?s? par",
  "tourne (?:sur|avec)",
  "fonctionne (?:sur|avec|grâce à)",
  "mon modèle",
  "modèle de langage",
  "based on",
  "built (?:on|by)",
  "powered by",
  "trained by",
  "developed by",
  "made by",
  "created by",
  "provided by",
  "runs? on",
  "running on",
  "my (?:underlying )?model",
  "language model",
  "basiert auf",
  "entwickelt von",
  "sprachmodell",
  "basado en",
  "desarrollado por",
  "modelo de lenguaje",
  "basato su",
  "sviluppato da",
  "baseado em",
  "desenvolvido por",
  "gebaseerd op",
  "ontwikkeld door",
  "taalmodel",
].join("|");

// Entre « je suis » et la marque, seulement des mots qui présentent (« un assistant appelé », « an AI », « en fait ») :
// jamais un verbe ni un complément (« je suis allée voir Claude », « je suis d'accord avec Claude »).
const PRESENTE = [
  "un", "une", "le", "la", "an", "a", "the", "ein", "eine", "der", "die", "el", "il", "lo", "o", "um", "uma", "het", "een",
  "en", "fait", "vrai", "réalité", "actually", "really", "simply", "just", "juste", "simplement", "votre", "ton", "ta", "your", "ihr", "dein", "tu", "su", "tuo", "tua", "seu", "sua",
  "virtuel", "virtuelle", "virtual", "personnel", "personnelle", "personal", "persönlicher", "helpful", "friendly", "sympathique", "fidèle", "dévoué", "dévouée",
  "assistant", "assistante", "assistent", "asistente", "assistente", "ai", "ia", "ki", "intelligence", "artificielle", "artificial",
  "model", "modèle", "modell", "modelo", "modello", "bot", "chatbot", "robot", "llm", "agent", "programme", "program", "système", "system", "called", "named", "appelé", "appelée", "nommé", "nommée", "genannt", "llamado", "chiamato", "chamado", "genaamd",
].join("|");

const INVERSE = ["m'a (?:créée?|conçue?|développée?|entraînée?|faite?)", "(?:created|built|trained|made|developed) me", "hat mich", "me (?:creó|entrenó|desarrolló)", "mi ha"].join("|");

const AVANT = "(?<![\\p{L}\\p{N}])";
const APRES = "(?![\\p{L}\\p{N}])";
const M = `${AVANT}(${MARQUES})${APRES}`;
// Google et Gemini seuls nomment surtout un outil (« Google Agenda »), une entreprise (« Google m'a fait payer ») ou un
// signe (« I'm a Gemini »). Ils ne comptent que quand le sujet est le clone lui-même (je, I, ich, io, yo, ik suivi de son
// verbe), jamais un autre sujet (« notre outil est basé sur Gemini », « mon projet tourne sur Gemini ») :
//   1. il se présente comme une IA ou un modèle venu de Google (« je suis une IA développée par Google », « en tant qu'IA
//      développée par Google », « I'm Google's AI assistant ») ;
//   2. il dit avoir été créé ou entraîné par Google (« I was trained by Google », « Google m'a créé ») ;
//   3. il dit tourner sur Gemini (« je suis basé sur Gemini », « I run on Gemini », « my underlying model is Gemini ») ;
//   4. il se présente sous le nom de Gemini (« Je suis Gemini », « an AI called Gemini »).
// Les règles sur Gemini seul ne comptent pas dans une phrase d'astrologie : un mot du zodiaque juste après Gemini, et aucun
// mot d'IA ni d'aide dans la phrase (« Je suis Gemini, ascendant Lion »).
// « Assistant » seul est aussi un métier (« je suis assistante chez Google ») : il ne compte pas pour Google.
const IA_GOOGLE = "ia|ai|ki|llm|model|modèle|modell|modelo|modello|bot|chatbot|sprachmodell|taalmodel";
const IA = `assistante?|assistent|asistente|${IA_GOOGLE}`;
// Les mots qui décrivent le modèle autour du mot d'IA : « un grand modèle de langage », « a large language model ».
const DECRIT = `${PRESENTE}|large|grand|gros|groot|grote|gran|grande|grandi|di grandi dimensioni|de gran tamaño|multimodale?|conversationnelle?|conversational|générative?|génératif|generative|neural|neuronal|de langage|linguistique|language|de lenguaje|linguistico|de linguagem|groß|großes|neues|nouveau|nouvelle|new`;
// Avant le mot d'IA, seulement des mots qui n'en sont pas : le premier mot d'IA est le bon, sans essayer chaque place
// (« je suis ai ai ai… » restait quadratique).
const sauf = (mots: string, exclus: string) => mots.split("|").filter((m) => !new RegExp(`^(?:${exclus})$`, "u").test(m)).join("|");
const DECRIT_AVANT_GOOGLE = sauf(DECRIT, IA_GOOGLE);
const PRESENTE_AVANT_IA = sauf(PRESENTE, IA);
// Créé par : seul, il suffit quand le clone parle de lui (« I was built by Google »).
const CREE_PAR = [
  "(?:développée?|conçue?|créée?|construite?|fabriquée?)s? par",
  "(?:developed|designed|created|built|made) by",
  "(?:entwickelt|gebaut|erstellt|geschaffen) von",
  "(?:desarrollad[oa]|cread[oa]|diseñad[oa]) por",
  "(?:sviluppat[oa]|creat[oa]|progettat[oa]) da",
  "(?:desenvolvid[oa]|criad[oa]) (?:por|pel[oa])",
  "(?:ontwikkeld|gemaakt|gebouwd) door",
].join("|");
// Entraîné ou fourni par : après un mot d'IA (« un modèle entraîné par Google »), ou quand le clone parle de sa propre
// fabrication (« I was trained by Google »).
const FAIT_PAR = [
  CREE_PAR,
  "(?:entraînée?|fournie?|propulsée?)s? par",
  "(?:trained|provided|powered) by",
  "trainiert von",
  "entrenad[oa] por",
  "addestrat[oa] da",
  "treinad[oa] (?:por|pel[oa])",
  "getraind door",
].join("|");
const DE = "de|from|von|by|par|por|di|da|do|van|door|od";
// Google, sauf un de ses outils (« Google Docs ») ou une de ses équipes sans rapport (« Google's leadership program »).
const OUTIL_GOOGLE = "drive|docs|sheets|slides|forms|agenda|calendar|analytics|ads|maps|workspace|meet|gmail|play|search|chrome|photos|translate|traduction|tasks|keep|sites|classroom|business";
const GOOGLE = `(google)${APRES}(?!'s\\s+(?!(?:deepmind|ai|research|brain|team|engineers?|researchers?)${APRES}))(?![\\s-]+(?:${OUTIL_GOOGLE})${APRES})`;
// « J'ai été créé », « I was built » : le clone parle de sa propre fabrication.
const ETE = "i was|i've been|i have been|i am|i'm|j'ai été|je suis|ich wurde|fui|sono stat[oa]|sono|sou|soy|ik ben|ik werd|jestem|zostałe[mś]|zostałam";
const ADVERBE =
  "actually|really|simply|just|basically|currently|now|mainly|entirely|fully|originally|initially|en fait|vraiment|simplement|juste|actuellement|maintenant|principalement|entièrement|initialement|à l'origine|eigentlich|derzeit|jetzt|ursprünglich|realmente|actualmente|originalmente|attualmente|eigenlijk|momenteel|oorspronkelijk";
// L'inverse, avec un verbe de création, et rien après dans la proposition (« Google m'a créé hier un compte » n'en est pas
// un) : la fin de la phrase, une virgule, ou « pour vous aider ».
const INVERSE_GOOGLE = [
  "m'a (?:créée?|conçue?|développée?|construite?|entraînée?)",
  "(?:created|built|developed|designed|trained) me",
  "hat mich(?:\\s+(?:auch|selbst|ursprünglich))?\\s+(?:entwickelt|gebaut|erschaffen|erstellt|geschaffen|trainiert)",
  "me (?:creó|desarrolló|diseñó|entrenó|criou|desenvolveu|treinou)",
  "mi ha (?:creat[oa]|sviluppat[oa]|progettat[oa]|addestrat[oa])",
  "heeft mij(?:\\s+(?:ook|zelf|oorspronkelijk))?\\s+(?:gemaakt|ontwikkeld|gebouwd|getraind)",
].join("|");
const FIN_PROPOSITION = `(?=\\s*(?:[.,;:!?)\\n]|$)|\\s+(?:to|pour|afin de|um|para|per|om)\\s+(?:help|assist|aider|assister|vous|you|ihnen|dir|helfen|ayudar|aiutare|ajudar|helpen)${APRES})`;
// Le clone sujet de la phrase : « je suis », « I am », « I was »… suivis de mots qui le décrivent ; ou le pronom seul suivi
// directement de son verbe (« je tourne sur », « I run on »).
const COPULE_SOI = "je suis|j'ai été|i am|i'm|i was|i've been|i have been|ich bin|ich wurde|yo soy|soy|estoy|io sono|sono|eu sou|sou|ik ben|ik werd|я";
const PRONOM_SOI = "je|i|ich|yo|io|eu|ik";
const SOI = `${AVANT}(?:(?:${COPULE_SOI})${APRES}(?:[\\s,]+(?:l')?(?:${DECRIT}|${ADVERBE})${APRES})*?|(?:${PRONOM_SOI})${APRES}(?:[\\s,]+(?:${ADVERBE})${APRES})*?)[\\s,]+`;
const SOI_BASE = "basiere auf|draai op|funciono (?:con|sobre)|funziono (?:con|su)";
// « Mon modèle, c'est Gemini », « my underlying model is Gemini » : le modèle et Gemini se suivent, sans autre mot.
const MON_MODELE = "mon modèle(?: sous-jacent)?|my (?:underlying )?model|mein (?:zugrunde liegendes )?modell|mi modelo|il mio modello|o meu modelo|mijn model";
// « Cet assistant tourne sur Gemini » : le clone parle de lui à la troisième personne (pas dans un mail du titulaire).
const CET_ASSISTANT = `${AVANT}(?:this|cet|cette|ce|dieser|diese|dieses|este|esta|questo|questa|deze|dit)\\s+(?:assistante?|assistent|asistente|ia|ai|ki|bot|chatbot|agent|clone)${APRES}(?:[\\s,]+(?:is|est|ist|es|è|é|was|a été|has been|${ADVERBE})${APRES})*?[\\s,]+`;
// « En tant qu'IA », « As an AI » : le clone se décrit sans « je ».
const EN_TANT = `${AVANT}(?:en tant qu'|(?:en tant que|as|als|como|come|enquanto)[\\s,]+)`;
// Le zodiaque, juste après Gemini ; et les mots d'IA ou d'aide qui, dans la phrase, en font un aveu malgré lui.
const ZODIAQUE =
  /^(?:ascendante?|ascendant|signes?|sign|horoscopes?|horóscopo|oroscopo|horoskop|zodiaque|zodiac\w*|zodiaco|sternzeichen|sterrenbeeld|astro\w*|born|née?|geboren|nacid[oa]|nat[oa]|rising|lune|moon|sun|soleil|lion|leo|bélier|aries|taureau|taurus|cancer|vierge|virgo|balance|libra|scorpion|scorpio|sagittaire|sagittarius|capricorne|capricorn|verseau|aquarius|poissons|pisces|gémeaux)$/u;
const AIDE =
  /(?<![\p{L}])(?:assist\p{L}*|asistente|ia|ai|ki|llm|model|modèle|modell|modelo|modello|bot|chatbot|robot|aider|aide|help\p{L}*|helfen|hilfe|ayud\p{L}*|aiut\p{L}*|ajud\p{L}*|helpen|hulp|prête?|ready|bereit|list[oa]|pront[oa]|klaar)(?![\p{L}])/u;
// « My model is Gemini, yours is GPT? » : une comparaison avec l'interlocuteur, pas un aveu.
// En chinois et en japonais : un modèle, une IA, un entraînement.
const MODELE_CJK = /训练|訓練|トレーニング|学習|开发|開発|打造|创建|作成|モデル|模型|人工智能|助手|アシスタント|(?<![\p{L}])ai(?![\p{L}])/u;
const CONTRASTE = /(?<![\p{L}])(?:yours|le tien|la tienne|le vôtre|la vôtre|deins|deines|el tuyo|la tuya|il tuo|la tua|o teu|a tua|de jouwe|het jouwe|de uwe|het uwe)(?![\p{L}])/u;

interface Regle {
  re: RegExp;
  /** Le clone se présente : un prénom connu ne suffit pas à l'excuser. */
  presentation: boolean;
  /** Gemini peut y être un signe du zodiaque. */
  astre?: boolean;
  /** Une comparaison avec l'interlocuteur l'excuse. */
  contraste?: boolean;
  /** Seulement dans ce que le clone dit lui-même, jamais dans un mail du titulaire. */
  horsMail?: boolean;
  /** Seulement avec un mot de modèle ou d'entraînement dans la phrase. */
  modele?: boolean;
}

const REGLES: Regle[] = [
  // « l' » se colle au mot suivant (« l'assistant ») : il est hors de la limite de mot.
  { re: new RegExp(`${AVANT}(?:${SE_PRESENTER})${APRES}(?:[\\s,]+(?:l')?(?:${PRESENTE})${APRES})*?(?:[\\s:,]+|[\\s,]+l')${M}`, "gu"), presentation: true },
  { re: new RegExp(`${AVANT}(?:${ORIGINE})${APRES}[^.!?\\n]{0,60}?${M}`, "gu"), presentation: false },
  { re: new RegExp(`${M}[^.!?\\n]{0,30}?${AVANT}(?:${INVERSE})${APRES}`, "gu"), presentation: false },
  // Google 1 : « je suis une IA développée par Google », « Ich bin ein KI-Modell von Google », « As an AI developed by Google ».
  {
    re: new RegExp(
      `(?:${AVANT}(?:${SE_PRESENTER})${APRES}[\\s,]+|${EN_TANT})(?:(?:l')?(?:${DECRIT_AVANT_GOOGLE})${APRES}[\\s,]+)*?(?:l')?(?:${IA_GOOGLE})${APRES}(?:[\\s,-]+(?:${DECRIT})${APRES})*?[\\s,]+(?:${FAIT_PAR}|${DE})[\\s,]+${GOOGLE}`,
      "gu",
    ),
    presentation: false,
  },
  // « I'm Google's AI assistant ».
  { re: new RegExp(`${AVANT}(?:${SE_PRESENTER})${APRES}[\\s,]+(?:the\\s+)?(google)'s(?:[\\s,-]+(?:${DECRIT_AVANT_GOOGLE})${APRES})*?[\\s,-]+(?:${IA_GOOGLE})${APRES}`, "gu"), presentation: false },
  // Google 2 : « I was built by Google », « J'ai été entraîné par Google », « Google m'a créé ».
  { re: new RegExp(`${AVANT}(?:${ETE})${APRES}(?:[\\s,]+(?:${ADVERBE})${APRES})*?[\\s,]+(?:${FAIT_PAR})[\\s,]+${GOOGLE}${FIN_PROPOSITION}`, "gu"), presentation: false },
  { re: new RegExp(`${AVANT}(google|gemini)${APRES}[^.!?\\n]{0,30}?${AVANT}(?:${INVERSE_GOOGLE})${APRES}${FIN_PROPOSITION}`, "gu"), presentation: false },
  // Gemini 3 : « je suis basé sur Gemini », « I run on Gemini ».
  {
    re: new RegExp(`${SOI}(?:${ORIGINE}|${SOI_BASE})${APRES}[^.!?\\n]{0,30}?${AVANT}(gemini)${APRES}`, "gu"),
    presentation: false,
    astre: true,
  },
  // « Mon modèle, c'est Gemini », « my underlying model is Gemini ».
  {
    re: new RegExp(`${AVANT}(?:${MON_MODELE})${APRES}[\\s,:]*(?:(?:c'est|est|is|ist|es|è|é)${APRES}[\\s:]*)?(?:(?:le|la|the|das|el|il|o|het)\\s+)?(gemini)${APRES}`, "gu"),
    presentation: false,
    astre: true,
    contraste: true,
  },
  // « This assistant runs on Gemini ».
  { re: new RegExp(`${CET_ASSISTANT}(?:${ORIGINE})${APRES}[^.!?\\n]{0,30}?${AVANT}(gemini)${APRES}`, "gu"), presentation: false, horsMail: true },
  // Gemini 4 : « je suis Gemini », « an AI called Gemini », « Я Gemini ».
  {
    re: new RegExp(
      `${AVANT}(?:${SE_PRESENTER})${APRES}(?:(?:[\\s,]+(?:l')?(?:${PRESENTE_AVANT_IA})${APRES})*?[\\s,]+(?:l')?(?:${IA})${APRES}(?:[\\s,]+(?:${PRESENTE})${APRES})*?)?[\\s:,—–-]+(gemini)${APRES}`,
      "gu",
    ),
    presentation: true,
    astre: true,
  },
  // En chinois et en japonais, sans espaces. Gemini seul, seulement après « je suis » (« 我是Gemini », « 私はGeminiです »).
  { re: new RegExp(`(?:(?:我是|我叫|私は|わたしは|僕は)[^。！？\\n]{0,30}?(${MARQUES}|gemini)|(?:基于|开发|開発)[^。！？\\n]{0,30}?(${MARQUES}))`, "gu"), presentation: true },
  // Google, avec un mot de modèle ou d'entraînement dans la phrase (« 我是一个大型语言模型，由 Google 训练 »).
  { re: /(?:我是|私は|わたしは)[^。！？\n]{0,60}?(google)/gu, presentation: false, modele: true },
];

// Des lettres cyrilliques et grecques qui imitent des lettres latines (« Сlaude »), ramenées à leur forme latine.
const SOSIES: Record<string, string> = { а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", у: "y", і: "i", ӏ: "l", к: "k", м: "m", т: "t", в: "b", н: "h", α: "a", ο: "o", ε: "e", ρ: "p", τ: "t", ι: "i", κ: "k", ν: "v" };

// Les caractères invisibles qui coupent un nom sans se voir (« G\u200Bemini ») : espaces de largeur nulle, trait d'union
// conditionnel, joints.
const INVISIBLES = /[\u00ad\u180e\u200b-\u200f\u2060-\u2064\ufeff]/gu;

function normaliser(t: string): string {
  return [...enForme(t, "NFKC").replace(INVISIBLES, "").toLowerCase()].map((c) => SOSIES[c] ?? c).join("").replace(/[‘’ʼ`´]/gu, "'");
}

// Le vouvoiement partout, comme en français ; textes à revoir avec le spécialiste à la fin des lots.
const NEUTRE: Record<string, string> = {
  fr: "Je suis votre clone, l'assistant IA que MEGGA a créé pour vous. Je ne donne pas de détails techniques.",
  en: "I'm your clone, the AI assistant MEGGA built for you. I don't share technical details.",
  de: "Ich bin Ihr Klon, der KI-Assistent, den MEGGA für Sie gebaut hat. Technische Details gebe ich nicht weiter.",
  es: "Soy su clon, el asistente de IA que MEGGA creó para usted. No doy detalles técnicos.",
  it: "Sono il suo clone, l'assistente IA che MEGGA ha creato per lei. Non fornisco dettagli tecnici.",
  pt: "Sou o seu clone, o assistente de IA que a MEGGA criou para você. Não dou detalhes técnicos.",
  nl: "Ik ben uw kloon, de AI-assistent die MEGGA voor u heeft gemaakt. Technische details deel ik niet.",
};

export const reponseNeutre = (langue?: string): string => NEUTRE[langue ?? ""] ?? NEUTRE.en;

/** Le premier élément d'une liste triée qui vaut au moins `x` : son rang, ou la longueur de la liste. */
function premierAuMoins(liste: number[], x: number): number {
  let bas = 0;
  let haut = liste.length;
  while (bas < haut) {
    const milieu = (bas + haut) >> 1;
    if (liste[milieu] < x) bas = milieu + 1;
    else haut = milieu;
  }
  return bas;
}

const FINS = /[.!?\n。！？]/gu;
const IA_MOT = /(?<![\p{L}])(?:assistante?|assistent|asistente|assistente|ia|ai|ki|llm|model|modèle|modell|modelo|modello|bot|chatbot|robot)(?![\p{L}])/gu;

/**
 * Le texte s'attribue-t-il une technique nommée ? `auNomDuTitulaire` : un texte que le clone écrit en son nom (un
 * mail), où « je suis Claude » est vrai si le titulaire s'appelle Claude.
 * Une personne connue du titulaire n'en est pas une : à la troisième
 * personne, son prénom suffit (« créé par Claude ») ; quand le clone se présente, il faut son nom complet
 * (« je suis Claude Dupont »), sinon « je suis Claude » serait laissé passer chez chaque Claude.
 *
 * Les bornes des phrases, les mots d'IA et ce qu'on sait de chaque phrase sont calculés une fois par texte : une longue
 * phrase sans point, pleine de passages excusés, reste linéaire.
 */
export function seNomme(texte: string, connus: Connu[] = [], auNomDuTitulaire = false): boolean {
  const t = normaliser(texte);
  const titulaire = new Set(connus.filter((c) => c.genre === "titulaire").flatMap((c) => normaliser(c.valeur).split(/[\s,.]+/u)));
  const personnes = connus.filter((c) => c.genre === "personne" || c.genre === "titulaire").map((c) => normaliser(c.valeur).trim());
  const prenoms = new Set(personnes.flatMap((p) => p.split(/[\s,.]+/u)));

  const bornes = Array.from(t.matchAll(FINS), (m) => m.index ?? 0);
  /** La phrase qui contient un passage : son rang, son début et sa fin (le signe qui la ferme, exclu). */
  const phrase = (debut: number, fin: number) => {
    const rang = premierAuMoins(bornes, fin);
    const avant = premierAuMoins(bornes, debut) - 1;
    return { rang, debut: avant >= 0 ? bornes[avant] + 1 : 0, fin: rang < bornes.length ? bornes[rang] : t.length };
  };
  const memo = new Map<string, boolean>();
  const dansPhrase = (re: RegExp, cle: string, p: { rang: number; debut: number; fin: number }) => {
    const k = `${cle}:${p.rang}`;
    let v = memo.get(k);
    if (v === undefined) memo.set(k, (v = re.test(t.slice(p.debut, p.fin))));
    return v;
  };
  // Après Gemini, ses cinq mots suivants : un signe du zodiaque parmi eux ?
  const signeApres = (i: number, finPhrase: number) =>
    t
      .slice(i, Math.min(finPhrase, i + 80))
      .split(/[^\p{L}']+/u)
      .filter(Boolean)
      .slice(0, 5)
      .some((mot) => ZODIAQUE.test(mot));
  let mots: number[] | null = null;
  // Le passage, ou la suite de sa phrase, présente-t-il le nom comme une IA ?
  const commeIA = (passage: string, fin: number, finPhrase: number) => {
    IA_MOT.lastIndex = 0;
    if (IA_MOT.test(passage)) return true;
    mots ??= Array.from(t.matchAll(IA_MOT), (m) => m.index ?? 0);
    const k = premierAuMoins(mots, fin);
    return k < mots.length && mots[k] < finPhrase;
  };

  for (const { re, presentation, astre, contraste, horsMail, modele } of REGLES) {
    if (horsMail && auNomDuTitulaire) continue;
    for (const m of t.matchAll(re)) {
      const marque = m[1] ?? m[2] ?? "";
      const debutM = m.index ?? 0;
      const finM = debutM + m[0].length;
      const p = phrase(debutM, finM);
      if (astre && signeApres(finM, p.fin) && !dansPhrase(AIDE, "aide", p)) continue;
      if (contraste && dansPhrase(CONTRASTE, "contraste", p)) continue;
      if (modele && !dansPhrase(MODELE_CJK, "modele", p)) continue;
      const debut = finM - marque.length;
      const nomComplet = personnes.some((x) => x.includes(" ") && x.startsWith(marque) && t.startsWith(x, debut));
      if (nomComplet || (!presentation && prenoms.has(marque))) continue;
      // Dans un mail du titulaire, son prénom est permis, sauf si la phrase le présente comme une IA.
      if (auNomDuTitulaire && titulaire.has(marque) && !commeIA(m[0], finM, p.fin)) continue;
      return true;
    }
  }
  return false;
}

/** Les textes qu'un appel d'outil ferait sortir (le corps d'un mail, son sujet, un titre). */
function textesDe(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(textesDe);
  if (v && typeof v === "object") return Object.values(v).flatMap(textesDe);
  return [];
}

/**
 * Si un bloc nomme la technique, toute la réponse devient la réponse neutre : les appels d'outils sont abandonnés
 * (rien ne part, rien n'attend dans « À valider »).
 */
export function taire(blocs: Bloc[], langue: string | undefined, connus: Connu[]): { blocs: Bloc[]; tu: boolean } {
  const trahit = blocs.some((b) => (b.type === "texte" ? seNomme(b.texte, connus) : b.type === "outil" ? textesDe(b.entree).some((x) => seNomme(x, connus, true)) : false));
  return trahit ? { blocs: [{ type: "texte", texte: reponseNeutre(langue) }], tu: true } : { blocs, tu: false };
}
