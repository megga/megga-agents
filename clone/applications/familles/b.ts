// La famille « b » des applications à clé (sous-lot 26.4), chacune chargée à la demande : celles dont l'adresse est dans la
// clé du titulaire (sa boutique, son serveur), au lieu d'une liste fixe d'hôtes. Le filtre de sortie de cette famille ne
// permet, à chaque appel, que l'hôte lu dans la clé de cet appel (src/creer.ts, commun/applications.ts, hotesDeLaCle). Des
// paquets publiés, tels quels. WooCommerce reçoit notre vérification de la clé (src/sondes.ts) : la sienne accepte toute
// clé sans requête. WordPress (W11) aussi : la sienne lit une route publique, qui répond sans la clé. Freshservice (lot A3 du
// plan 29) aussi : la sienne prend un 429 ou une panne pour une clé refusée. Chargebee (lot A5) de même. Workable (lot A6)
// aussi, et sa clé passe par un adaptateur (src/adaptateurs.ts) : l'adresse du compte et le jeton, rendus à la piece comme
// elle les attend. Formbricks (lot A7) reçoit notre vérification ; Ghost (lot A7) aussi, et sa clé passe par un adaptateur :
// l'identifiant et le secret de la clé d'administration, recollés pour la piece. Le système
// de l'agence est une intégration écrite ici (sources/agence), avec sa propre vérification.

import { cleGhost, cleWorkable } from "../src/adaptateurs";
import { creerApplications } from "../src/creer";
import type { Integration } from "../src/moteur";
import {
  avecSonde,
  injoignableChargebee,
  injoignableFreshservice,
  jugerFormbricks,
  jugerGhost,
  jugerWordPress,
  jugerWorkable,
  MAX_WORKABLE,
  sondeChargebee,
  sondeFormbricks,
  sondeFreshservice,
  sondeGhost,
  sondeWooCommerce,
  sondeWordPress,
  sondeWorkable,
} from "../src/sondes";

const piece = (x: unknown) => x as Integration;

export const Applications = creerApplications("b", {
  invoiceninja: async () => piece((await import("@activepieces/piece-invoiceninja")).invoiceninja),
  odoo: async () => piece((await import("@activepieces/piece-odoo")).odoo),
  woocommerce: async () => avecSonde(piece((await import("@activepieces/piece-woocommerce")).woocommerce), "CUSTOM_AUTH", sondeWooCommerce, { remplacer: true }),
  wordpress: async () => avecSonde(piece((await import("@activepieces/piece-wordpress")).wordpress), "CUSTOM_AUTH", sondeWordPress, { remplacer: true, juger: jugerWordPress }),
  freshservice: async () => avecSonde(piece((await import("@activepieces/piece-freshservice")).freshservice), "CUSTOM_AUTH", sondeFreshservice, { remplacer: true, injoignable: injoignableFreshservice }),
  chargebee: async () => avecSonde(piece((await import("@activepieces/piece-chargebee")).chargebee), "CUSTOM_AUTH", sondeChargebee, { remplacer: true, injoignable: injoignableChargebee }),
  // Sur une ligne : outils/gestes-cle.mjs lit le paquet de chaque intégration sur la ligne de son nom.
  workable: async () => avecSonde(cleWorkable(piece((await import("@activepieces/piece-workable")).workable)), "CUSTOM_AUTH", sondeWorkable, { remplacer: true, juger: jugerWorkable, max: MAX_WORKABLE }),
  formbricks: async () => avecSonde(piece((await import("@activepieces/piece-formbricks")).formbricks), "CUSTOM_AUTH", sondeFormbricks, { remplacer: true, juger: jugerFormbricks }),
  ghost: async () => avecSonde(cleGhost(piece((await import("@activepieces/piece-ghostcms")).ghostcms)), "CUSTOM_AUTH", sondeGhost, { remplacer: true, juger: jugerGhost }),
  agence: async () => (await import("../sources/agence/src/index")).agence,
});

export default {
  async fetch() {
    return new Response(null, { status: 404 });
  },
};
