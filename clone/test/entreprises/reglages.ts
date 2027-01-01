// Les réglages du Worker des entreprises dans les essais, lus par vitest.config.ts et par les essais. Aucune valeur réelle.

/** Les clés de deux opérateurs d'essai, et leurs empreintes SHA-256 (CLES_ADMIN_ENTREPRISES). */
export const CLES_OPERATEURS = { "op-1": "cle-de-l-operateur-un-des-essais", "op-2": "cle-de-l-operateur-deux-des-essais" };

export const ENTREPRISES_ESSAI = {
  MODE: "essai",
  // Fermée, comme en production : les essais des routes appellent la porte avec leur propre réglage.
  ADMINISTRATION: "fermee",
  CLE_ANNUAIRE_ENTREPRISES: "cle-annuaire-entreprises-essai",
  CLE_EMPREINTES_ENTREPRISES: "cle-empreintes-entreprises-essai",
  // 32 octets en base64url, autres que ceux des titulaires d'essai.
  CLE_ZONE_ENTREPRISES_EUROPE: "ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8",
  CLE_ZONE_ENTREPRISES_ETATS_UNIS: "QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl8",
};
