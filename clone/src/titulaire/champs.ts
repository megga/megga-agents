// Les champs numérotés d'un mail (« [COMMANDE_1] », « [LOT 2] ») : ils ont la forme des jetons du sas, que le modèle extérieur a
// pour consigne de recopier sans rien demander (passerelle/src/consigne-jetons.ts). Il les laissait donc dans le mail sans le
// dire, et la consigne ne peut pas les distinguer sans dérégler le reste. Le moteur s'en charge (moteur.ts) : un tel mail ne part
// jamais seul ni en lot, et la réponse à la proposition nomme les champs. Un jeton que rien n'a remplacé s'y voit aussi : inventé
// par le modèle, ou écrit dans la demande, où le sas change ses crochets en parenthèses.

import { neutraliserJetons } from "../../passerelle/src/pseudonymes";

/**
 * Des capitales, puis un numéro d'un ou deux chiffres : au-delà, c'est une référence (« [TICKET_4521] »). Collé, le numéro suit
 * trois lettres au moins : « [A4] » et « [MP3] » sont des sigles. Une vraie référence courte (« [ANNEXE 2] ») y passe : ce mail
 * attend un accord de trop, plutôt qu'un champ vide ne parte.
 */
const CHAMP = /\[\p{Lu}[\p{Lu}_\p{Zs}-]{0,38}(?:[_\p{Zs}-]|\p{Lu}{2})\d{1,2}\]/u;
/** La forme large d'un jeton du sas, entre crochets ou parenthèses ; estJeton garde les siens. */
const JETON = /[[(][A-Z][A-Z_]*\d*[\])]/u;
const CANDIDAT = new RegExp(`${CHAMP.source}|${JETON.source}`, "gu");
const CHAMPS_MAX = 5;

/** Un mot du sas : la liste de ses genres reste la sienne. */
function estJeton(x: string): boolean {
  const j = `[${x.slice(1, -1)}]`;
  return neutraliserJetons(j) !== j;
}

export const champsNumerotes = (texte: unknown): string[] =>
  typeof texte === "string" ? [...new Set((texte.match(CANDIDAT) ?? []).filter((x) => CHAMP.test(x) || estJeton(x)))] : [];

/** Ceux d'un mail : son sujet, puis son corps. */
export const champsDuMail = (e: { sujet?: unknown; corps?: unknown }): string[] =>
  [...new Set([...champsNumerotes(e.sujet), ...champsNumerotes(e.corps)])].slice(0, CHAMPS_MAX);

/**
 * Ce que la réponse à la proposition ajoute, vide sans champ : le modèle le dit au titulaire avant son accord. Réglée avec le vrai
 * modèle : « if these are blanks » le laissait souvent muet au palier léger.
 */
export const rappelDesChamps = (champs: string[]): string =>
  champs.length ? ` The email would leave with ${champs.join(", ")} written as they are: nobody fills them in. Tell the user, and ask what to put there.` : "";
