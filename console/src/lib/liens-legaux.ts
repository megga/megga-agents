// Les textes légaux vivent sur le site, jamais dans le logiciel ni l'application (décision de Julien du 01.12.2026, lot 1
// de l'audit) : l'inscription, Réglages › Aide et la connexion d'une boîte mail n'y renvoient que par ces liens.
export const SITE_PUBLIC = "https://megga.ai";

export const LIENS_LEGAUX = {
  conditions: `${SITE_PUBLIC}/conditions/`,
  confidentialite: `${SITE_PUBLIC}/confidentialite/`,
} as const;
