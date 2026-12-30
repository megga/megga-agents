import { texteDe } from "./clone-confiee";

// La question à choix (lot G du multi-agents) : le clone, ou un agent, s'arrête et demande de choisir entre deux à quatre
// options, au lieu de deviner. Sa carte arrive avec la réponse et avec la conversation relue (`genre: "choix"`) ; elle dit la
// demande (`tache`) et le rang de la question dans cette demande, que la réponse renvoie : une ancienne carte ne répond jamais à
// la suivante. Relue champ par champ, sans confiance, à la route comme à l'écran. Des fonctions pures, sans React.

/** attend : à répondre ; choisie : répondue ; close : échue, ou remplacée par un message écrit à la place. */
export type EtatChoix = "attend" | "choisie" | "close";
/** choisie : le numéro de l'option choisie, dès 1. Une question illisible à la porte est close, sans texte ni option. */
export type CarteChoix = { genre: "choix"; tache: string; rang: number; question: string; options: string[]; etat: EtatChoix; choisie?: number };
/** Ce que l'écran envoie : la question visée, et l'option choisie, dès 1. */
export type Choix = { tache: string; rang: number; option: number };

/** Les bornes du moteur (clone/src/titulaire/question.ts). */
export const QUESTION_MAX = 500;
export const OPTION_MAX = 150;
export const OPTIONS_MAX = 4;
/** Une demande se reprend trois fois au plus : le rang d'une question reste petit. */
const RANG_MAX = 20;

/** L'identifiant d'une tâche, à la forme que le clone accepte (POST /taches/arreter, /taches/choisir, GET /trace). */
export const estTache = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,100}$/.test(v);
const estRang = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= RANG_MAX;
const estOption = (v: unknown, n: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= n;

/**
 * Une question rendue par la porte. Une option illisible ne s'enlève pas de la liste (les numéros des autres changeraient) : la
 * question entière est alors close, sans option, comme celle que la porte ne sait plus lire.
 */
export function carteChoixDe(v: unknown): CarteChoix | null {
  const c = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (c?.genre !== "choix" || !estTache(c.tache) || !estRang(c.rang)) return null;
  const base = { genre: "choix" as const, tache: c.tache, rang: c.rang };
  const question = texteDe(c.question, QUESTION_MAX);
  const options = Array.isArray(c.options) ? c.options.map((o) => texteDe(o, OPTION_MAX).replace(/\s+/g, " ")) : [];
  if (!question || options.length < 2 || options.length > OPTIONS_MAX || options.some((o) => !o)) return { ...base, question, options: [], etat: "close" };
  if (c.etat === "choisie" && estOption(c.choisie, options.length)) return { ...base, question, options, etat: "choisie", choisie: c.choisie };
  return { ...base, question, options, etat: c.etat === "attend" ? "attend" : "close" };
}

export const memeQuestion = (a: Pick<CarteChoix, "tache" | "rang">, b: Pick<CarteChoix, "tache" | "rang">) => a.tache === b.tache && a.rang === b.rang;

/** Les questions d'une réponse ou d'un échange, chacune une fois. */
export function cartesChoix(v: unknown): CarteChoix[] {
  if (!Array.isArray(v)) return [];
  const l: CarteChoix[] = [];
  for (const x of v.slice(0, 20)) {
    const c = carteChoixDe(x);
    if (c && !l.some((y) => memeQuestion(y, c))) l.push(c);
  }
  return l;
}

/** Le corps reçu de l'écran, relu avant la porte : ces trois champs, et rien d'autre. */
export function choixDe(v: unknown): Choix | null {
  const c = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  return c && estTache(c.tache) && estRang(c.rang) && estOption(c.option, OPTIONS_MAX) ? { tache: c.tache, rang: c.rang, option: c.option } : null;
}

/** Ce que la zone d'annonce lit d'une question qui arrive : elle, puis ses options, numérotées. */
export const annonceDesChoix = (l: readonly CarteChoix[]): string[] =>
  l.filter((c) => c.etat === "attend").map((c) => [c.question, ...c.options.map((o, i) => `${i + 1}. ${o}`)].join("\n"));

/**
 * Ce que le clone a écrit après une question répondue, dans la page relue à la porte. L'échange qui porte la question n'en est
 * pas : quand la relecture d'après l'envoi a échoué, l'écran ne connaît pas encore son identifiant, et il paraîtrait neuf ; tout
 * ce qui le précède non plus. `connu` : le dernier échange connu au moment du choix.
 */
export function suiteDuChoix<T extends { id: number | string; auteur: string; choix?: readonly CarteChoix[] }>(relues: readonly T[], carte: Pick<CarteChoix, "tache" | "rang">, connu: number): T[] {
  const porteuses = relues.filter((x) => x.choix?.some((q) => memeQuestion(q, carte))).map((x) => (typeof x.id === "number" ? x.id : 0));
  const depuis = Math.max(connu, ...porteuses);
  return relues.filter((x) => typeof x.id === "number" && x.id > depuis && x.auteur === "clone");
}

/**
 * Après un choix, la demande repart d'elle-même chez le clone et sa suite rejoint la conversation : les attentes, en
 * millisecondes, avant chaque relecture. Deux minutes en tout, comme après une réponse qui tarde.
 */
export const RELIRE_SUITE_MS = [1500, 2000, 3000, 4000, 5000, 8000, 12_000, 20_000, 30_000, 35_000] as const;
