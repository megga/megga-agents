// Les textes légaux vivent sur le site, jamais dans le logiciel ni l'application (décision de Julien du 01.12.2026, lot 1
// de l'audit) : l'inscription, Réglages › Aide et la connexion d'une boîte mail n'y renvoient que par ces liens.
export const SITE_PUBLIC = "https://megga.ai";

/** Une entreprise n'a pas d'inscription libre : sa demande se fait sur le site. */
export const DEMANDE_ENTREPRISE = `${SITE_PUBLIC}/entreprises/demande/`;

export const LIENS_LEGAUX = {
  conditions: `${SITE_PUBLIC}/conditions/`,
  confidentialite: `${SITE_PUBLIC}/confidentialite/`,
} as const;
