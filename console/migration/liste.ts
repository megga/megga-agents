// La liste explicite des tables et des colonnes de la base de la console (phase 6, lot 6 ; docs/base-cloudflare/phase-6.md,
// section 4). Ce sont celles que crée le code de la console sous SQLite (pret() : les migrations de Better Auth 1.7.25, puis
// preparer), et rien d'autre. La copie, les empreintes, la vérification et le retour arrière ne portent que sur elles ; une
// table ou une colonne présente d'un côté et absente de l'autre fait refuser l'étape, en la nommant (schema.ts). Un essai
// vérifie que le code crée exactement cette liste sur les deux moteurs (essais/liste.test.ts) : une colonne ajoutée à la
// console fait échouer cet essai, avant de faire refuser une migration.

/**
 * Le genre d'une colonne décide de sa forme sur chaque moteur (lu dans Better Auth 1.7.25 et dans le code de la console) :
 * - texte : `text` sous Postgres, TEXT sous SQLite, tel quel ;
 * - entier : `integer`, INTEGER ;
 * - identite : `bigint GENERATED ALWAYS AS IDENTITY`, `INTEGER PRIMARY KEY AUTOINCREMENT` (admin_journal.id), gardé tel quel ;
 * - date : `timestamptz` ; sous SQLite, le texte de toISOString() (UTC, à la milliseconde, avec « Z ») sous le type déclaré
 *   « date » (Better Auth : supportsDates vaut false pour SQLite) ;
 * - booleen : `boolean` ; 0 ou 1 sous INTEGER (supportsBooleans vaut false pour SQLite).
 * Les dates et les listes que la console écrit elle-même sont du texte sur les deux moteurs : du genre texte.
 */
export type Genre = "texte" | "entier" | "identite" | "date" | "booleen";

export type Table = {
  readonly nom: string;
  /** La clé primaire ; vide pour une table qui n'en a pas (clone_demande) : ses lignes se trient et se cherchent alors par toutes leurs colonnes. */
  readonly cle: readonly string[];
  /** Les colonnes, dans l'ordre où le code les crée, et leur genre. */
  readonly colonnes: readonly (readonly [string, Genre])[];
};

/** Le type que Postgres montre (format_type) pour chaque genre. */
export const TYPES_POSTGRES: Readonly<Record<Genre, string>> = {
  texte: "text",
  entier: "integer",
  identite: "bigint",
  date: "timestamp with time zone",
  booleen: "boolean",
};

/** Le type déclaré sous SQLite (PRAGMA table_info), comparé sans tenir compte de la casse. */
export const TYPES_SQLITE: Readonly<Record<Genre, string>> = {
  texte: "TEXT",
  entier: "INTEGER",
  identite: "INTEGER",
  date: "DATE",
  booleen: "INTEGER",
};

const t = (nom: string, cle: readonly string[], colonnes: readonly (readonly [string, Genre])[]): Table => ({ nom, cle, colonnes });
const textes = (...noms: string[]) => noms.map((n) => [n, "texte"] as const);

/**
 * Les 29 tables, dans un ordre où chacune vient après celles qu'elle référence (user avant session, account, twoFactor et
 * passkey : les seules clés étrangères, vérifiées sur chaque moteur par schema.ts). Les tables de Better Auth d'abord, puis
 * celles de la console dans l'ordre de preparer().
 */
export const TABLES: readonly Table[] = [
  // Better Auth 1.7.25 : le cœur, puis les champs des extensions admin et twoFactor, et ceux que la console ajoute à la
  // session (lib/auth.ts, additionalFields).
  t("user", ["id"], [
    ...textes("id", "name", "email"), ["emailVerified", "booleen"], ["image", "texte"], ["createdAt", "date"], ["updatedAt", "date"],
    ["role", "texte"], ["banned", "booleen"], ["banReason", "texte"], ["banExpires", "date"], ["twoFactorEnabled", "booleen"],
  ]),
  t("session", ["id"], [
    ["id", "texte"], ["expiresAt", "date"], ["token", "texte"], ["createdAt", "date"], ["updatedAt", "date"],
    ...textes("ipAddress", "userAgent", "userId", "impersonatedBy"), ["forteLe", "date"], ["preuveLe", "date"],
    // Le code reçu par e-mail au plancher (PR 298, déployée le 30.11.2026 après la mesure de Neon) : Better Auth ajoute la
    // colonne à une base existante au démarrage (au bout de la table) ; la comparaison se fait par nom, pas par position.
    ["courrielLe", "date"], ["ville", "texte"],
    ["echecsPreuve", "entier"], ["codeAttendu", "booleen"],
  ]),
  t("account", ["id"], [
    ...textes("id", "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken"), ["accessTokenExpiresAt", "date"],
    ["refreshTokenExpiresAt", "date"], ...textes("scope", "password"), ["createdAt", "date"], ["updatedAt", "date"],
  ]),
  t("verification", ["id"], [...textes("id", "identifier", "value"), ["expiresAt", "date"], ["createdAt", "date"], ["updatedAt", "date"]]),
  t("twoFactor", ["id"], [...textes("id", "secret", "backupCodes", "userId"), ["verified", "booleen"], ["failedVerificationCount", "entier"], ["lockedUntil", "date"]]),
  t("passkey", ["id"], [
    ...textes("id", "name", "publicKey", "userId", "credentialID"), ["counter", "entier"], ["deviceType", "texte"], ["backedUp", "booleen"],
    ["transports", "texte"], ["createdAt", "date"], ["aaguid", "texte"],
  ]),
  // La console (lib/base.ts, preparer, et les fonctions qu'il appelle).
  t("agent", ["id"], [...textes("id", "utilisateur", "prenom", "metier"), ["couleur", "entier"], ["yeux", "entier"], ["epingle", "entier"], ["cree_le", "texte"]]),
  t("admin_role", ["id"], [...textes("id", "nom", "description", "droits"), ["systeme", "entier"], ...textes("cree_le", "modifie_le")]),
  t("admin_membre", ["utilisateur"], [...textes("utilisateur", "role"), ["externe", "entier"], ...textes("perimetre", "fin_acces", "ajoute_par", "ajoute_le")]),
  t("admin_invitation", ["id"], [
    ...textes("id", "empreinte", "courriel", "role"), ["externe", "entier"],
    ...textes("perimetre", "fin_acces", "valable_jusqua", "creee_par", "creee_le", "acceptee_le", "acceptee_par", "retiree_le"),
  ]),
  t("admin_journal", ["id"], [["id", "identite"], ...textes("quand", "qui", "courriel", "action", "cible", "resultat", "detail")]),
  t("usage_agent", ["agent", "jour"], [...textes("agent", "jour"), ["messages", "entier"]]),
  t("compte_connexion", ["utilisateur"], textes("utilisateur", "derniere")),
  t("compte_photo", ["utilisateur"], textes("utilisateur", "type", "donnees", "version", "modifiee_le")),
  t("admin_semis", ["nom"], textes("nom")),
  t("clone_compte", ["utilisateur"], textes("utilisateur", "titulaire", "zone", "cree_le")),
  // Le compte d'une inscription défaite que le registre d'effacements a refusé d'effacer (lib/clone.ts ; relecture de la PR 329).
  t("clone_inscription_defaite", ["utilisateur"], textes("utilisateur", "le")),
  t("admin_clone_relance", ["titulaire"], textes("titulaire", "demande_par", "demande_le")),
  // Les remboursements des clones par l'équipe (lot 3 de l'audit, 3.6, lib/admin/argent-clones.ts).
  t("admin_clone_remboursement", ["id"], [
    ...textes("id", "titulaire", "facture"), ["montant", "entier"],
    ...textes("devise", "motif", "demande_par", "demande_le", "etat", "accord_par", "fait_le", "avoir"),
  ]),
  t("clone_code", ["courriel"], [...textes("courriel", "empreinte", "expire_le"), ["essais", "entier"]]),
  // Sans clé primaire dans le code de la console (clone-code.ts) : deux demandes identiques au même instant sont deux lignes.
  t("clone_demande", [], textes("adresse", "le")),
  t("clone_adresse", ["utilisateur"], textes("utilisateur", "session", "commence_le", "actuelle_le", "nouvelle", "nouvelle_le")),
  t("clone_activite_attente", ["id"], textes("id", "utilisateur", "corps", "cree_le")),
  t("clone_appareil", ["utilisateur", "empreinte"], textes("utilisateur", "empreinte", "vu_le")),
  t("clone_depart", ["id"], textes("id", "raison", "precisions", "le")),
  t("clone_support", ["utilisateur"], textes("utilisateur", "identifiant", "cree_le")),
  t("compte_fournisseur", ["utilisateur", "fournisseur"], [...textes("utilisateur", "fournisseur", "adresse"), ["garantie", "entier"], ["lie_le", "texte"]]),
  // Les accords d'un compte (lib/accords.ts ; lot 1 de l'audit, 01.12.2026) : retire_le vide tant que l'accord tient.
  t("compte_accord", ["utilisateur", "accord"], textes("utilisateur", "accord", "version", "donne_le", "retire_le")),
  // L'état d'une page d'accord de WooCommerce, lié à son titulaire, 10 minutes (lib/clone-accord.ts ; sous-lot 26.8).
  t("clone_accord_cle", ["empreinte"], textes("empreinte", "titulaire", "expire_le")),
];

/**
 * La garde propre de la console : une base qui porte toutes ces tables est la sienne. Celles de Better Auth et
 * admin_semis, qu'aucune base de client ni de l'atelier n'a (leurs tables commencent par megga_ ou agno_).
 */
export const TABLES_DE_GARDE: readonly string[] = ["user", "session", "account", "verification", "twoFactor", "passkey", "admin_semis"];

/** La seule identité : la colonne dont Postgres donne les numéros, et dont SQLite garde le dernier dans sqlite_sequence. */
export const IDENTITE = { table: "admin_journal", colonne: "id" } as const;

/** Les colonnes qui rangent les lignes d'une table : sa clé primaire, sinon toutes ses colonnes. */
export function colonnesDeTri(table: Table): readonly string[] {
  return table.cle.length ? table.cle : table.colonnes.map(([c]) => c);
}

/** Le genre d'une colonne de la liste. */
export function genreDe(table: Table, colonne: string): Genre {
  const g = table.colonnes.find(([c]) => c === colonne)?.[1];
  if (!g) throw new Error(`colonne hors de la liste : ${table.nom}.${colonne}`);
  return g;
}

/** Un nom de table ou de colonne entre guillemets, pour les deux moteurs. */
export function nomSql(nom: string): string {
  return `"${nom.replaceAll('"', '""')}"`;
}
