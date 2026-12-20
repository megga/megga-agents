// Les textes légaux vivent sur le site, jamais dans le logiciel ni l'application (décision de Julien du 01.12.2026, lot 1
// de l'audit) : l'inscription, Réglages › Aide et la connexion d'une boîte mail n'y renvoient que par ces liens.
//
// Depuis le 02.12.2026, megga.ai ne doit pas se voir tant que la vitrine n'est pas prête : le site répond à une adresse
// provisoire de Cloudflare (site/wrangler.jsonc). Pour remettre megga.ai en ligne, changer SITE_PUBLIC (et, dans le clone,
// courriels.ts, wrangler.jsonc et outils/catalogue-stripe.mjs ; dans commun/courriels.ts, copié ici en courriels-gabarit.ts,
// ADRESSE_IMAGES et ADRESSE_POLICES). Ce jour-là, Confidentialité et Conditions reviennent aussi dans le pied des e-mails
// (PIED, à côté de « Aide »), vers megga.ai.
export const SITE_PUBLIC = "https://megga-ai.api-963.workers.dev";

export const LIENS_LEGAUX = {
  conditions: `${SITE_PUBLIC}/conditions/`,
  confidentialite: `${SITE_PUBLIC}/confidentialite/`,
} as const;
