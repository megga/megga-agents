// Les tables qui font d'une base celle de la console (console/migration/liste.ts, TABLES_DE_GARDE ; un essai de l'amorce
// les compare) : celles de Better Auth et admin_semis, qu'aucune base de client ni de l'atelier n'a. Un export les exige,
// une restauration depuis un export aussi (console/sauvegarde : tablesExigees, tablesAttendues) : jamais une base vide
// exportée, jamais une autre base ouverte. Ici en JavaScript : l'image ne porte pas les sources TypeScript.
export const TABLES_DE_GARDE = Object.freeze(["user", "session", "account", "verification", "twoFactor", "passkey", "admin_semis"]);
