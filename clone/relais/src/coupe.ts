// L'empreinte de la coupe demandée (plan 29, lot S2d, décision de Julien du 14.12.2026) : l'instance envoie celle de la coupe
// qu'elle lit dans sa table ; le relais la compare à celle de sa propre table, avant tout appel vers l'application. Les deux
// voies (le fournisseur de connexions et les applications à clé) la contrôlent de même.

import { COUPES_REPONSE, empreinteCoupe } from "../../commun/coupes";
import { FORME_EMPREINTE, TABLES_CHANGEES } from "../../commun/empreinte";

/**
 * Une empreinte sans coupe, une coupe qui n'est pas une chaîne avec une empreinte, ou une empreinte hors de sa forme :
 * « demande invalide ». Une empreinte qui diffère de celle du relais, ou une coupe que sa table n'a pas : TABLES_CHANGEES, et
 * une ligne de journal qui ne dit que le nom de la coupe. Une coupe de la table du relais demandée sans empreinte (une
 * instance d'avant S2d, dont la table peut différer) : TABLES_CHANGEES de même, que le pont rend en échec `gestes_changes`
 * (lot S2e, qui retire la tolérance de S2d). Sans empreinte, une coupe que la table n'a pas, ou qui n'est pas une chaîne,
 * reste refusée ensuite comme avant (« demande invalide », coupeReponseDe et coupeReponseCle) : elle ne s'applique jamais.
 */
export async function controlerEmpreinte(d: { coupeReponse?: unknown; empreinteCoupe?: unknown }): Promise<void> {
  if (d.empreinteCoupe === undefined) {
    if (typeof d.coupeReponse !== "string" || !Object.hasOwn(COUPES_REPONSE, d.coupeReponse)) return;
    return tablesChangees(d.coupeReponse);
  }
  if (typeof d.coupeReponse !== "string" || typeof d.empreinteCoupe !== "string" || !FORME_EMPREINTE.test(d.empreinteCoupe)) throw new Error("demande invalide");
  if ((await empreinteCoupe(d.coupeReponse)) === d.empreinteCoupe) return;
  tablesChangees(d.coupeReponse);
}

function tablesChangees(coupe: string): never {
  console.log(JSON.stringify({ relais: "coupe", nom: Object.hasOwn(COUPES_REPONSE, coupe) ? coupe : null, resultat: "tables_changees" }));
  throw new Error(TABLES_CHANGEES);
}
