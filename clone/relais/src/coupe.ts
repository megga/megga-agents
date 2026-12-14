// L'empreinte de la coupe demandée (plan 29, lot S2d, décision de Julien du 14.12.2026) : l'instance envoie celle de la coupe
// qu'elle lit dans sa table ; le relais la compare à celle de sa propre table, avant tout appel vers l'application. Les deux
// voies (le fournisseur de connexions et les applications à clé) la contrôlent de même.

import { COUPES_REPONSE, empreinteCoupe } from "../../commun/coupes";
import { FORME_EMPREINTE, TABLES_CHANGEES } from "../../commun/empreinte";

/**
 * Une empreinte sans coupe, ou hors de sa forme : « demande invalide ». Une empreinte qui diffère de celle du relais, ou une
 * coupe que sa table n'a pas : TABLES_CHANGEES, et une ligne de journal qui ne dit que le nom de la coupe. Une coupe demandée
 * sans empreinte passe, comme avant : la tolérance pour les instances d'avant S2d, qui gardent leur ancien code quelques
 * minutes après le déploiement du relais (décision de Julien du 14.12.2026). À retirer au lot S2e : l'empreinte sera alors
 * exigée avec toute coupe.
 */
export async function controlerEmpreinte(d: { coupeReponse?: unknown; empreinteCoupe?: unknown }): Promise<void> {
  if (d.empreinteCoupe === undefined) return;
  if (typeof d.coupeReponse !== "string" || typeof d.empreinteCoupe !== "string" || !FORME_EMPREINTE.test(d.empreinteCoupe)) throw new Error("demande invalide");
  if ((await empreinteCoupe(d.coupeReponse)) === d.empreinteCoupe) return;
  console.log(JSON.stringify({ relais: "coupe", nom: Object.hasOwn(COUPES_REPONSE, d.coupeReponse) ? d.coupeReponse : null, resultat: "tables_changees" }));
  throw new Error(TABLES_CHANGEES);
}
