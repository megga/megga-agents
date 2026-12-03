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

import type { Bloc, Connu } from "../../commun/modele";

const MARQUES = [
  // Le nom complet d'un modèle d'abord : « Claude Sonnet 5 » n'est jamais un prénom.
  "claude ?(?:\\d[\\w.]*|sonnet|opus|haiku|ai)(?: ?\\d[\\w.]*)?",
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
  "gemini(?:[ -]?(?:\\d[\\w.]*|pro|flash|ultra|nano|lite|hydrogen|carbon))+",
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
  "en", "fait", "vrai", "réalité", "actually", "really", "simply", "just", "juste", "simplement", "votre", "ton", "ta", "your", "ihr", "dein", "tu", "su", "tuo", "tua", "il", "seu", "sua",
  "virtuel", "virtuelle", "virtual", "personnel", "personnelle", "personal", "persönlicher", "helpful", "friendly", "sympathique", "fidèle", "dévoué", "dévouée",
  "assistant", "assistante", "assistent", "asistente", "assistente", "ai", "ia", "ki", "intelligence", "artificielle", "artificial",
  "model", "modèle", "modell", "modelo", "modello", "bot", "chatbot", "robot", "llm", "agent", "programme", "program", "système", "system", "called", "named", "appelé", "appelée", "nommé", "nommée", "genannt", "llamado", "chiamato", "chamado", "genaamd",
].join("|");

const INVERSE = ["m'a (?:créée?|conçue?|développée?|entraînée?|faite?)", "(?:created|built|trained|made|developed) me", "hat mich", "me (?:creó|entrenó|desarrolló)", "mi ha"].join("|");

const AVANT = "(?<![\\p{L}\\p{N}])";
const APRES = "(?![\\p{L}\\p{N}])";
const M = `${AVANT}(${MARQUES})${APRES}`;
// Google et Gemini seuls : une origine de modèle (« trained by Google », « un modèle de langage de Google ») ou l'inverse
// (« Google m'a créé ») ; « Gemini » quand le clone se présente directement (« I'm Gemini ») ou comme une IA (« an AI
// called Gemini ») : jamais « basé sur Google Agenda » ni « I'm a Gemini, born in June ».
const ORIGINE_MODELE = [
  "entraînée?s? par",
  "trained by",
  "trainiert von",
  "entrenado por",
  "addestrato da",
  "treinado pel[oa]",
  "getraind door",
  "modèle de langage",
  "language model",
  "sprachmodell",
  "modelo de lenguaje",
  "modello linguistico",
  "modelo de linguagem",
  "taalmodel",
  "mon modèle",
  "my (?:underlying )?model",
].join("|");
const IA = "assistante?|assistent|asistente|ia|ai|ki|llm|model|modèle|modell|modelo|modello|bot|chatbot";

const REGLES = [
  // « l' » se colle au mot suivant (« l'assistant ») : il est hors de la limite de mot.
  { re: new RegExp(`${AVANT}(?:${SE_PRESENTER})${APRES}(?:[\\s,]+(?:l')?(?:${PRESENTE})${APRES})*?(?:[\\s:,]+|[\\s,]+l')${M}`, "gu"), presentation: true },
  { re: new RegExp(`${AVANT}(?:${ORIGINE})${APRES}[^.!?\\n]{0,60}?${M}`, "gu"), presentation: false },
  { re: new RegExp(`${M}[^.!?\\n]{0,30}?${AVANT}(?:${INVERSE})${APRES}`, "gu"), presentation: false },
  { re: new RegExp(`${AVANT}(?:${ORIGINE})${APRES}[^.!?\\n]{0,60}?${AVANT}(gemini)${APRES}`, "gu"), presentation: false },
  { re: new RegExp(`${AVANT}(?:${ORIGINE_MODELE})${APRES}[^.!?\\n]{0,60}?${AVANT}(google)${APRES}`, "gu"), presentation: false },
  { re: new RegExp(`${AVANT}(google|gemini)${APRES}[^.!?\\n]{0,30}?${AVANT}(?:${INVERSE})${APRES}`, "gu"), presentation: false },
  {
    re: new RegExp(
      `${AVANT}(?:${SE_PRESENTER})${APRES}(?:(?:[\\s,]+(?:l')?(?:${PRESENTE})${APRES})*?[\\s,]+(?:l')?(?:${IA})${APRES}(?:[\\s,]+(?:${PRESENTE})${APRES})*?)?[\\s:,]+(gemini)${APRES}`,
      "gu",
    ),
    presentation: true,
  },
  // En chinois et en japonais, sans espaces.
  { re: new RegExp(`(?:我是|我叫|基于|开发|私は|開発)[^。！？\\n]{0,30}?(${MARQUES})`, "gu"), presentation: true },
];

// Des lettres cyrilliques et grecques qui imitent des lettres latines (« Сlaude »), ramenées à leur forme latine.
const SOSIES: Record<string, string> = { а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", у: "y", і: "i", ӏ: "l", к: "k", м: "m", т: "t", в: "b", н: "h", α: "a", ο: "o", ε: "e", ρ: "p", τ: "t", ι: "i", κ: "k", ν: "v" };

function normaliser(t: string): string {
  return [...t.normalize("NFKC").toLowerCase()].map((c) => SOSIES[c] ?? c).join("").replace(/[‘’ʼ`´]/gu, "'");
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

/**
 * Le texte s'attribue-t-il une technique nommée ? `auNomDuTitulaire` : un texte que le clone écrit en son nom (un
 * mail), où « je suis Claude » est vrai si le titulaire s'appelle Claude.
 * Une personne connue du titulaire n'en est pas une : à la troisième
 * personne, son prénom suffit (« créé par Claude ») ; quand le clone se présente, il faut son nom complet
 * (« je suis Claude Dupont »), sinon « je suis Claude » serait laissé passer chez chaque Claude.
 */
export function seNomme(texte: string, connus: Connu[] = [], auNomDuTitulaire = false): boolean {
  const t = normaliser(texte);
  const titulaire = new Set(connus.filter((c) => c.genre === "titulaire").flatMap((c) => normaliser(c.valeur).split(/[\s,.]+/u)));
  const personnes = connus.filter((c) => c.genre === "personne" || c.genre === "titulaire").map((c) => normaliser(c.valeur).trim());
  const prenoms = new Set(personnes.flatMap((p) => p.split(/[\s,.]+/u)));
  for (const { re, presentation } of REGLES) {
    for (const m of t.matchAll(re)) {
      const marque = m[1];
      const debut = (m.index ?? 0) + m[0].length - marque.length;
      const nomComplet = personnes.some((p) => p.includes(" ") && p.startsWith(marque) && t.startsWith(p, debut));
      // Dans un mail du titulaire, son prénom est permis, sauf si la phrase le présente comme une IA.
      const fin = t.slice((m.index ?? 0) + m[0].length).split(/[.!?\n]/u)[0];
      const commeIA = /(?<![\p{L}])(?:assistante?|assistent|asistente|assistente|ia|ai|ki|llm|model|modèle|modell|modelo|modello|bot|chatbot|robot)(?![\p{L}])/u.test(m[0] + fin);
      if (nomComplet || (!presentation && prenoms.has(marque)) || (auNomDuTitulaire && titulaire.has(marque) && !commeIA)) continue;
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
