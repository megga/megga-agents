// Pipedrive, une intégration de MEGGA écrite ici (lot P1, conception du 13.12.2026) :
// la pièce publiée ne connaît que l'OAuth, celle-ci prend le jeton d'API personnel du titulaire. Des objets simples, sans
// cadre d'intégration : six actions (src/actions.ts), un seul client (src/client.ts).

import { Injoignable, type Integration } from "../../../src/moteur";
import { actions } from "./actions";
import { pipedrive as appeler } from "./client";

export const pipedrive: Integration = {
  auth: {
    type: "SECRET_TEXT",
    /**
     * Le jeton est-il accepté ? Une lecture sans effet : GET /api/v1/users/me. 401 ou 403 : refusé. Tout autre statut ne dit
     * rien du jeton (un 429, une panne) : injoignable, jamais un refus compté. Sans réponse, l'erreur remonte telle quelle.
     */
    async validate({ auth }) {
      try {
        await appeler(String(auth), "GET", "/api/v1/users/me");
        return { valid: true };
      } catch (x) {
        const statut = (x as { status?: unknown })?.status;
        if (statut === 401 || statut === 403) return { valid: false };
        if (typeof statut === "number") throw new Injoignable(statut);
        throw x;
      }
    },
  },
  actions: () => Object.fromEntries(actions.map((a) => [a.name, a])),
};
