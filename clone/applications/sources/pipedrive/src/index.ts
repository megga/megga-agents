// Pipedrive, une intégration de MEGGA écrite ici (lot P1, conception du 13.12.2026) :
// la pièce publiée ne connaît que l'OAuth, celle-ci prend le jeton d'API personnel du titulaire. Des objets simples, sans
// cadre d'intégration : vingt-deux actions (src/actions.ts ; quatorze lectures et huit écritures depuis le lot P2 du
// plan 29), un seul client (src/client.ts).

import { Injoignable, type Integration } from "../../../src/moteur";
import { actions } from "./actions";
import { requete } from "./client";

export const pipedrive: Integration = {
  auth: {
    type: "SECRET_TEXT",
    /**
     * Le jeton est-il accepté ? Une lecture sans effet : GET /v1/users/me, au chemin du client officiel de Pipedrive.
     * Accepté seulement sur la réponse de Pipedrive qui le dit : du JSON, `success: true` et l'identifiant numérique de
     * l'utilisateur. Refusé : un 401, ou un 403 que Pipedrive rend lui-même (son JSON, `success: false`). Tout le reste ne dit
     * rien du jeton : injoignable, jamais un refus compté (src/titulaire/tiers.ts, CLES_REFUSEES). Ainsi un 403 sans JSON,
     * la page du pare-feu devant Pipedrive après des 429 insistants ; un 429, une panne, une réponse 2xx sans l'identifiant.
     * Et un 402, l'abonnement de l'entreprise échu : Pipedrive ne le rend qu'à un jeton qu'il a reconnu (un jeton deviné
     * reçoit un 401), il ne refuse donc pas le jeton. Compté comme un refus, il bloquerait le titulaire 24 h une fois
     * l'abonnement repris, et lui ferait refaire un jeton juste ; injoignable, il reste dans le plafond plus large
     * (CLES_INJOIGNABLES_MAX), et rien n'est branché tant que Pipedrive le rend. Sans réponse, l'erreur remonte telle quelle :
     * le moteur la dit injoignable.
     */
    async validate({ auth }) {
      const r = await requete(String(auth), "GET", "/v1/users/me");
      const corps = (r.illisible ? undefined : r.json) as { success?: unknown; data?: { id?: unknown } | null } | null | undefined;
      const id = corps?.data?.id;
      if (r.ok && corps?.success === true && typeof id === "number" && Number.isSafeInteger(id)) return { valid: true };
      if (r.statut === 401 || (r.statut === 403 && corps?.success === false)) return { valid: false };
      throw new Injoignable(r.statut);
    },
  },
  actions: () => Object.fromEntries(actions.map((a) => [a.name, a])),
};
