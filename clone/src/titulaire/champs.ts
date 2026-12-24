// Les champs numérotés d'un mail (« [COMMANDE_1] », « [LOT 2] ») : ils ont la forme des jetons du sas, que le modèle extérieur a
// pour consigne de recopier sans rien demander (passerelle/src/consigne-jetons.ts). Il les laissait donc dans le mail sans le
// dire, et la consigne ne peut pas les distinguer sans dérégler le reste. Le moteur s'en charge (moteur.ts) : un tel mail ne part
// jamais seul, et la réponse à la proposition nomme les champs. Un jeton que le modèle invente a la même forme, et s'y voit aussi.

/** Un mot en capitales, puis un numéro d'un ou deux chiffres : au-delà, c'est une référence (« [TICKET_4521] »). */
const CHAMP = /\[\p{Lu}[\p{Lu}_ ]{0,38}[_ ]\d{1,2}\]/gu;
const CHAMPS_MAX = 5;

export const champsNumerotes = (corps: unknown): string[] =>
  typeof corps === "string" ? [...new Set(corps.match(CHAMP) ?? [])].slice(0, CHAMPS_MAX) : [];

/**
 * Ce que la réponse à la proposition ajoute, vide sans champ : le modèle le dit au titulaire avant son accord. Réglée avec le vrai
 * modèle : « if these are blanks » le laissait souvent muet au palier léger.
 */
export function rappelDesChamps(corps: unknown): string {
  const champs = champsNumerotes(corps);
  return champs.length ? ` The email would leave with ${champs.join(", ")} written as they are: nobody fills them in. Tell the user, and ask what to put there.` : "";
}
