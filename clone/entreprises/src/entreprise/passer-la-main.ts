// « Passer la main » (plan 26.E, section 5) : l'outil de la plateforme que le modèle d'une entreprise reçoit toujours, à côté des gestes
// de son rôle ; l'autre lit une règle (regles-pays.ts). L'appeler finit le tour : la personne lit le texte `main` de
// l'entreprise, et l'équipe lit la question résumée.

import type { OutilDef } from "../../../commun/modele";
import { nettoyer } from "../../../commun/outils-gardes";

/** Aucun geste ne porte ce nom : les leurs commencent tous par « t_ ». */
export const PASSER_LA_MAIN = "passer_la_main";
/** La question que l'équipe lit, en signes ; plus longue, elle est coupée. */
export const QUESTION_MAX = 500;

export const OUTIL_MAIN: OutilDef = {
  nom: PASSER_LA_MAIN,
  description:
    "Hands this conversation over to the company's team and ends your turn: the person reads a message from the company, the team reads your question, and you stay silent until the team is done. Call it alone, with no text. Use it when the person asks for someone, when only the team can do or know what they want, or when the answer is missing and the team would have it. Do not use it when you have the answer, when someone may be in danger, for a request that has nothing to do with the company, or for spam.",
  schema: {
    type: "object",
    properties: {
      question: {
        type: "string",
        description:
          "For the team, in the person's language, in 500 characters at most: what the person wants, with the facts that help, such as the reference of the item or the day they asked for. Leave out names, phone numbers, email addresses and private details: the team can read the conversation.",
      },
    },
    required: ["question"],
    additionalProperties: false,
  },
};

/** La question à montrer à l'équipe, sur une ligne ; null si l'appel n'en porte pas : la main passe quand même. */
export const questionDe = (entree: Record<string, unknown>): string | null => (typeof entree.question === "string" && nettoyer(entree.question, QUESTION_MAX)) || null;
