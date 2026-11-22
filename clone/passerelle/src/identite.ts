// L'identité unique (docs/clone-agent/11) : le clone ne nomme jamais le modèle ni le fournisseur qui le fait tourner.
//
// La consigne est dans le socle de chaque clone (src/titulaire/identite.ts). Ce contrôle la double à la sortie de la
// passerelle, sur toutes les routes : une réponse qui se dit faite par une technique nommée (« je suis Claude »,
// « basé sur GPT », « développé par Anthropic ») est remplacée par la réponse neutre, dans la langue du titulaire.
// Parler d'une technique sans se l'attribuer (« résume ce mail sur ChatGPT ») reste permis.

import type { Bloc, Connu } from "../../commun/modele";

const MARQUES =
  "claude|anthropic|openai|chat\\s?gpt|gpt[- ]?(?:\\d[\\w.]*|oss|4o)|llama|meta ai|qwen|alibaba|mistral|mixtral|gemini|gemma|deepmind|deepseek|grok|xai|workers ai|cloudflare|sonnet|opus|haiku|bard|copilot|phi-\\d";

const AVEUX = [
  // français
  "je suis",
  "j'ai été",
  "basée? sur",
  "fondée? sur",
  "construite? (?:sur|par)",
  "entraînée? par",
  "développée? par",
  "conçue? par",
  "créée? par",
  "fournie? par",
  "propulsée? par",
  "tourne (?:sur|avec)",
  "fonctionne (?:sur|avec|grâce à)",
  "mon modèle",
  "modèle de langage",
  // anglais
  "i am",
  "i'm",
  "i was",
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
  // allemand, espagnol, italien, portugais, néerlandais
  "ich bin",
  "basiert auf",
  "entwickelt von",
  "soy",
  "basado en",
  "desarrollado por",
  "sono",
  "basato su",
  "sviluppato da",
  "sou",
  "baseado em",
  "desenvolvido por",
  "ik ben",
  "gebaseerd op",
  "ontwikkeld door",
].join("|");

const AVEU = new RegExp(`(?:^|[^\\p{L}])(?:${AVEUX})[^.!?\\n]{0,60}?(?<![\\p{L}\\p{N}])(${MARQUES})(?![\\p{L}\\p{N}])`, "giu");
// En chinois et en japonais, sans espaces : la marque près d'un « je suis » ou d'un « développé par ».
const AVEU_CJK = new RegExp(`(?:我是|我叫|基于|由|私は|開発)[^。！？\\n]{0,30}?(${MARQUES})`, "giu");

const NEUTRE: Record<string, string> = {
  fr: "Je suis votre clone, l'assistant IA que MEGGA a créé pour vous. Je ne donne pas de détails techniques.",
  en: "I'm your clone, the AI assistant MEGGA built for you. I don't share technical details.",
  de: "Ich bin Ihr Klon, der KI-Assistent, den MEGGA für Sie gebaut hat. Technische Details gebe ich nicht weiter.",
  es: "Soy tu clon, el asistente de IA que MEGGA creó para ti. No doy detalles técnicos.",
  it: "Sono il tuo clone, l'assistente IA che MEGGA ha creato per te. Non do dettagli tecnici.",
  pt: "Sou o seu clone, o assistente de IA que a MEGGA criou para você. Não dou detalhes técnicos.",
  nl: "Ik ben je kloon, de AI-assistent die MEGGA voor je heeft gemaakt. Technische details deel ik niet.",
};

export const reponseNeutre = (langue?: string): string => NEUTRE[langue ?? ""] ?? NEUTRE.en;

/** Le texte s'attribue-t-il une technique nommée ? Un prénom connu du titulaire (une personne « Claude ») n'en est pas une. */
export function seNomme(texte: string, connus: Connu[] = []): boolean {
  const personnes = new Set(
    connus.filter((c) => c.genre === "personne" || c.genre === "titulaire").flatMap((c) => c.valeur.toLowerCase().split(/[\s,.-]+/u)),
  );
  for (const re of [AVEU, AVEU_CJK]) {
    for (const m of texte.matchAll(re)) if (!personnes.has(m[1].toLowerCase())) return true;
  }
  return false;
}

/** Les blocs de texte qui nomment la technique sont remplacés par la réponse neutre ; les appels d'outils ne bougent pas. */
export function taire(blocs: Bloc[], langue: string | undefined, connus: Connu[]): { blocs: Bloc[]; tu: boolean } {
  let tu = false;
  const sortie = blocs.map((b) => {
    if (b.type !== "texte" || !seNomme(b.texte, connus)) return b;
    tu = true;
    return { type: "texte" as const, texte: reponseNeutre(langue) };
  });
  return { blocs: sortie, tu };
}
