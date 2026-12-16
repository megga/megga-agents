// La question à choix (lot G du multi-agents) : le modèle demande au titulaire de choisir entre deux à quatre options, au
// lieu de deviner. La tâche s'arrête sur la question, sans autre tour ; le choix du titulaire la reprend (reprise.ts,
// déclencheur « question ») avec le seul résultat de l'outil, jamais un texte du titulaire ni une option.
//
// Offerte seulement quand le titulaire est là et qu'une reprise est possible : une demande de l'app à son clone ou à l'un de
// ses agents, à la profondeur 0, sous REPRISES_MAX ; jamais sur WhatsApp, dans l'accueil, une délégation ou une routine
// (choix de Julien du 03.12.2026 : un agent délégué rend la question au clone, qui la pose). Retirée dès qu'un mail de
// Gmail est lu : le fil de la tâche ne serait pas gardé (moteur.ts), la question ne pourrait pas reprendre.
//
// Gardée dans la conversation par une carte qui ne porte que l'identifiant de la tâche, le rang de la question dans la
// demande (reprise.ts, rangDe) et la question chiffrée (choix_c) : aucun texte du modèle en clair dans echanges.cartes.

import { bilanArret } from "./arret";
import type { Magasin } from "./magasin";
import type { Carte, DefOutil } from "./outils";
import { rangDe } from "./reprise";

export const DEMANDER_CHOIX = "demander_choix";
export const QUESTION_MAX = 500;
export const OPTION_MAX = 150;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 4;
/** Combien de temps une question attend le choix du titulaire (choix de Julien du 03.12.2026 : comme une proposition). */
export const QUESTION_MS = 48 * 3600 * 1000;

// Brouillon de description pour le modèle, à reprendre avec megga-prompts (note de conception du lot G).
export const OUTIL_CHOIX: DefOutil = {
  nom: DEMANDER_CHOIX,
  description:
    "Ask the user to choose between 2 to 4 options when the request cannot go on without their choice and you cannot decide for them. " +
    "Your work stops here: no other tool of this turn runs. When the user chooses, you get the result {\"choice\": n}, n being the option's number from 1, and you go on from there. " +
    "Use it only for a real choice that changes what you do; never to confirm an action (actions already wait for the user's approval when needed). " +
    "In the question and the options, call each item of an app (pipeline, folder, channel...) by the name the app shows, never by its id: \"Sales Geneva\", not \"123456\". " +
    "If you only know an id, first get the names from the list in the service's tools.",
  schema: {
    type: "object",
    properties: {
      question: { type: "string", description: "The question, short", maxLength: QUESTION_MAX },
      options: { type: "array", items: { type: "string", maxLength: OPTION_MAX }, minItems: OPTIONS_MIN, maxItems: OPTIONS_MAX, description: "The options, short" },
    },
    required: ["question", "options"],
    additionalProperties: false,
  },
  domaine: "administratif",
  genre: "preparer",
};

export interface Question {
  question: string;
  options: string[];
}

/** L'entrée du modèle, validée : la question et ses options, ou ce qui manque, pour le modèle. */
export function valider(entree: Record<string, unknown> | undefined): Question | { erreur: string } {
  const q = typeof entree?.question === "string" ? entree.question.trim() : "";
  const o = Array.isArray(entree?.options) ? entree.options : [];
  if (!q || q.length > QUESTION_MAX) return { erreur: `Invalid: a question of 1 to ${QUESTION_MAX} characters.` };
  if (o.length < OPTIONS_MIN || o.length > OPTIONS_MAX) return { erreur: `Invalid: ${OPTIONS_MIN} to ${OPTIONS_MAX} options.` };
  const options = o.map((x) => (typeof x === "string" ? x.trim() : ""));
  if (options.some((x) => !x || x.length > OPTION_MAX)) return { erreur: `Invalid: each option has 1 to ${OPTION_MAX} characters.` };
  return { question: q, options };
}

const CONTEXTE = "echanges:choix";

/** La carte gardée dans la conversation : le rang de la question et la question chiffrée. */
export async function carteGardee(m: Magasin, tache: string, q: Question): Promise<Carte> {
  const rang = rangDe(m, tache);
  return { genre: "choix", tache, rang, choix_c: await m.c(JSON.stringify({ question: q.question, options: q.options }), CONTEXTE) };
}

/** La question d'une carte gardée, déchiffrée ; null si elle ne se lit pas. */
export async function lireCarte(m: Magasin, choix_c: string): Promise<Question | null> {
  try {
    const x = JSON.parse(await m.d(choix_c, CONTEXTE)) as Question;
    return Array.isArray(x.options) && typeof x.question === "string" ? x : null;
  } catch {
    return null;
  }
}

/**
 * Les cartes qu'une demande laisse dans la conversation à sa fin (lot G), gardées avec sa réponse : une demande arrêtée, son
 * bilan (des nombres) ; une question, la question chiffrée.
 */
export async function cartesDeFin(m: Magasin, tache: string, r: { arretee?: true; question?: Question }): Promise<Carte[]> {
  if (r.arretee) return [bilanArret(m, tache)];
  if (r.question) return [await carteGardee(m, tache, r.question)];
  return [];
}
