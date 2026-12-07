// La famille « a » des applications à clé (sous-lot 26.4) : Stripe et Notion, chacune chargée à la demande.
// Stripe : le paquet publié, tel quel. Notion : reconstruit depuis ses sources (applications/sources/notion), avec le fetch
// natif à la place de node-fetch (alias de applications/a.jsonc).

import { creerApplications } from "../src/creer";
import type { Integration } from "../src/moteur";

export const Applications = creerApplications("a", {
  stripe: async () => (await import("@activepieces/piece-stripe")).stripe as unknown as Integration,
  notion: async () => (await import("../sources/notion/src/index")).notion as unknown as Integration,
});

export default {
  async fetch() {
    return new Response(null, { status: 404 });
  },
};
