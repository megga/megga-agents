// Les règles sans modèle d'un tour (plan 26.E, E2) : le mot d'alerte et le « stop ». Pures, elles lisent le texte d'une personne
// et ne coûtent rien : elles passent avant les plafonds et avant tout modèle.
//
// La comparaison est celle des règles d'un titulaire (commun/autonomie.ts, normaliser) : sans accents, majuscules, signes
// invisibles ni lettres sosies. S'y ajoute le mot épelé (« u r g e n c e », « s.t.o.p »), que la ponctuation couperait en lettres.

import { normaliser } from "../../../commun/autonomie";

/** Au-delà, un terme est aussi cherché sans aucun séparateur ; plus court, il se trouverait à cheval sur deux mots. Comme E0. */
const COLLE_MIN = 6;

/** Les mots d'un texte, ceux qu'on a épelés recollés : au moins trois signes seuls à la suite (« s t o p » ; jamais « a b »). */
const recolle = (mots: string) => mots.replace(/(?<=^| )[\p{L}\p{N}](?: [\p{L}\p{N}]){2,}(?= |$)/gu, (x) => x.replaceAll(" ", ""));

/** Les termes d'une liste, normalisés une fois : elle en compte deux mille au plus, et sert à chaque tour. */
const LUS = new WeakMap<readonly string[], { terme: string; mots: string; serre: string }[]>();
function lireTermes(termes: readonly string[]) {
  let lus = LUS.get(termes);
  if (!lus) {
    lus = termes.map((terme) => {
      const mots = normaliser(terme);
      return { terme, mots, serre: mots.replaceAll(" ", "") };
    });
    LUS.set(termes, lus);
  }
  return lus;
}

/** Le premier terme d'une liste que le texte porte, en mots entiers ; long, d'un trait aussi. Null sans aucun. */
export function termeTrouve(texte: string, termes: readonly string[]): string | null {
  const mots = normaliser(texte);
  const lectures = [` ${mots} `, ` ${recolle(mots)} `];
  const colle = mots.replaceAll(" ", "");
  return (
    lireTermes(termes).find(({ terme, mots: t, serre }) =>
      // Un terme sans lettre ni chiffre (un signe seul) n'a pas de mots : il se cherche tel quel.
      t ? lectures.some((l) => l.includes(` ${t} `)) || (serre.length >= COLLE_MIN && colle.includes(serre)) : texte.includes(terme),
    )?.terme ?? null
  );
}

/** Le mot d'alerte de l'entreprise que ces messages portent : chacun seul, puis tous ensemble, car une phrase se coupe en deux messages. */
export const alerte = (messages: readonly string[], mots: readonly string[]): boolean => [...messages, messages.join("\n")].some((t) => termeTrouve(t, mots) !== null);

/**
 * Les façons d'écrire « stop », en français, anglais, allemand, italien et espagnol. Une liste courte et fermée : le message entier
 * doit être ce mot, et aucun ne dit autre chose dans une conversation (« annuler » parle d'un rendez-vous, « fin » d'une phrase).
 */
export const STOPS: readonly string[] = [
  "stop", "stopp", "arret", "arretez", "desabonner", "desabonnement", "desinscrire", "desinscription", "medesabonner", "medesinscrire",
  "unsubscribe", "optout", "stopall", "abmelden", "abbestellen", "austragen", "disiscrivimi", "disiscriviti", "cancellami",
  "darmedebaja", "darsedebaja", "dardebaja", "damedebaja", "demedebaja", "desuscribir", "desuscribirme", "desuscripcion", "cancelarsuscripcion", "cancelarlasuscripcion",
];

/** Le message est-il un « stop », et rien d'autre ? Sans séparateur : « S T O P », « stop !! » et « opt-out » en sont. */
export const estStop = (texte: string): boolean => STOPS.includes(normaliser(texte).replaceAll(" ", ""));
