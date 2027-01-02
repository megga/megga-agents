// Le système d'une agence immobilière, une intégration de MEGGA écrite ici : les recherches, les notes et les annonces d'un
// courtier, chez lui. Des objets simples, sans cadre d'intégration : ses actions (src/actions.ts), un seul client
// (src/client.ts). Chaque écriture porte l'identifiant du « oui » du titulaire (commun/applications.ts, exigeOui).

import type { Integration } from "../../../src/moteur";
import { actions } from "./actions";
import { accepte, type Cle, deposer } from "./client";

export const agence: Integration = {
  auth: {
    type: "CUSTOM_AUTH",
    /** La liste des gestes du courtier : une lecture sans effet. 401, la clé est refusée ; tout le reste, injoignable. */
    validate: async ({ auth }) => ({ valid: await accepte(auth as Cle) }),
  },
  actions: () => Object.fromEntries(actions.map((a) => [a.name, a])),
  deposer: ({ auth, type, octets }) => deposer(auth as Cle, type, octets),
};
