// Les outils tiers (lot C4.6, docs/clone-agent/19-plan-c4-6.md) : des serveurs MCP, plus tard Composio. Un outil tiers est
// du code d'un autre : tout ce qui lui part passe par un contrôle, tout ce qui en revient est un contenu reçu, jamais une
// consigne.

import { logoCopie } from "./logos";

/** Un outil annoncé par un serveur MCP (tools/list), tel que le relais le rend. */
export interface OutilTiers {
  nom: string;
  description: string;
  schema: Record<string, unknown>;
  /** Les annotations MCP (indications du serveur, jamais une garantie). */
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  /**
   * La marque « important » du fournisseur de connexions (sous-lot 26.2), lue de façon tolérante : son nom exact est à vérifier
   * en 26.0. Elle choisit seulement les outils montrés en premier ; jamais le genre, jamais le plancher.
   */
  important?: boolean;
}

/**
 * Les lectures du fournisseur de connexions que le sas classerait « engager » faute d'un verbe de lecture dans leur nom (relevé de
 * W3, 08.12.2026) : une table écrite par MEGGA, par application nommée (« c-<application> »), outil par outil. Elle ne reclasse
 * vers la lecture qu'un outil qu'elle nomme, pour l'application qu'elle nomme, et seulement si le fournisseur le dit aussi
 * « lecture seule » sans le dire destructif (src/titulaire/tiers.ts, genreTiers) ; elle ne relâche rien d'autre. Choix de
 * Julien du 08.12.2026.
 */
export const LECTURES_DECLAREES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  google_analytics: Object.freeze(["GOOGLE_ANALYTICS_RUN_REPORT"]),
  quickbooks: Object.freeze(["QUICKBOOKS_QUERY_ACCOUNTS"]),
  shopify: Object.freeze(["SHOPIFY_GET_ORDER_REFUNDS"]),
  googleads: Object.freeze(["GOOGLEADS_LIST_ACCESSIBLE_CUSTOMERS"]),
  linkedin: Object.freeze(["LINKEDIN_WHO_AM_I"]),
});

/** Un serveur du catalogue de MEGGA : un nom à montrer, une adresse, et le genre de ses outils quand MEGGA le connaît. */
export interface ServeurCatalogue {
  id: string;
  nom: string;
  url: string;
  /** Le genre de chaque outil connu de MEGGA (lire, agir, envoyer, engager) : il prime sur les annotations du serveur. */
  genres?: Record<string, "lire" | "agir" | "envoyer" | "engager">;
  /** Seulement ces outils (Stripe en lecture) : les autres n'arrivent jamais au modèle. */
  seulement?: string[];
  /** Le titulaire se connecte chez l'éditeur (OAuth, enregistrement automatique du client) avant le branchement. */
  oauth?: boolean;
  /** Le serveur de connexion de l'éditeur, épinglé : le relais n'en accepte aucun autre, ni ses adresses ailleurs. */
  connexion?: string;
  /** Les accès demandés, au plus juste ; sinon ceux que le serveur annonce. */
  portees?: string;
  /** Ce que le service contient, pour le modèle (en anglais), avant qu'il ne l'ouvre : ses outils ne lui arrivent qu'alors. */
  sujet?: string;
  /** Une application branchée par Composio (lot C4.6c) : pas au catalogue, branchée par le titulaire parmi celles de Composio. */
  composio?: boolean;
  /** Une application à clé d'API (sous-lot 26.4) : la clé du titulaire, gardée chiffrée, et nos Workers d'applications. */
  cle?: boolean;
  /** Seulement les lectures arrivent au modèle. */
  lectureSeule?: boolean;
}

const lire = (...noms: string[]) => Object.fromEntries(noms.map((n) => [n, "lire" as const]));

/**
 * Le logo officiel d'un serveur du catalogue, pour la carte qui propose de le connecter dans la conversation : sa copie sur
 * notre domaine (commun/logos.ts, sous-lot 26.1), sous le nom court de la même application chez Composio. Un serveur sans
 * logo copié n'en a pas : jamais une icône à sa place.
 */
/** Le nom court, chez Composio, de chaque serveur du catalogue : son logo, et jamais une seconde connexion par Composio. */
export const LOGO_DE: Record<string, string> = { notion: "notion", linear: "linear", airtable: "airtable", clickup: "clickup", calcom: "cal", stripe: "stripe", atlassian: "atlassian" };
export const logoDe = (id: string): string | undefined => (Object.hasOwn(LOGO_DE, id) ? logoCopie(LOGO_DE[id]) : undefined);

/**
 * Le catalogue fermé de MEGGA, choisi par Julien le 23.11.2026 : des serveurs officiels, hébergés par leur éditeur, où le
 * titulaire se connecte lui-même. Seules les lectures que MEGGA connaît sont des lectures ; tout autre outil est « engager »,
 * toujours proposé, jusqu'à ce que MEGGA le classe.
 */
export const CATALOGUE: ServeurCatalogue[] = [
  { id: "notion", nom: "Notion", url: "https://mcp.notion.com/mcp", oauth: true, sujet: "pages, databases, comments", connexion: "https://mcp.notion.com", genres: lire("notion-search", "notion-fetch", "notion-get-comments", "notion-get-users", "notion-get-user", "notion-get-self", "notion-get-teams") },
  {
    id: "linear",
    nom: "Linear",
    url: "https://mcp.linear.app/mcp",
    oauth: true,
    sujet: "issues, projects, cycles",
    connexion: "https://mcp.linear.app",
    genres: lire("list_issues", "get_issue", "list_projects", "get_project", "list_teams", "get_team", "list_users", "get_user", "list_comments", "list_documents", "get_document", "list_cycles", "list_issue_statuses", "list_issue_labels", "search_documentation"),
  },
  { id: "airtable", nom: "Airtable", url: "https://mcp.airtable.com/mcp", oauth: true, sujet: "bases, tables, records", connexion: "https://airtable.com",
    // Lire et écrire des enregistrements, jamais changer la structure d'une base.
    portees: "data.records:read data.records:write data.recordComments:read schema.bases:read workspacesAndBases:read", genres: lire("list_bases", "list_tables", "list_records", "search_records", "get_record", "describe_table") },
  { id: "clickup", nom: "ClickUp", url: "https://mcp.clickup.com/mcp", oauth: true, sujet: "tasks, lists, docs", connexion: "https://mcp.clickup.com" },
  { id: "calcom", nom: "Cal.com", url: "https://mcp.cal.com/mcp", oauth: true, sujet: "bookings, availability, event types", connexion: "https://mcp.cal.com" },
  {
    id: "stripe",
    nom: "Stripe",
    url: "https://mcp.stripe.com/",
    oauth: true,
    sujet: "payments, customers, invoices (read only)",
    connexion: "https://access.stripe.com",
    // En lecture seulement (choix de Julien) : rien qui bouge de l'argent n'arrive au modèle.
    seulement: [
      "stripe_api_read", "stripe_api_search", "stripe_api_details", "search_stripe_documentation", "get_balance_summary", "stripe_analytics",
      "list_customers", "list_products", "list_prices", "list_invoices", "list_payment_intents", "list_subscriptions", "list_coupons", "list_disputes",
      "retrieve_balance", "search_documentation", "get_stripe_account_info", "search_stripe_resources", "fetch_stripe_resources",
    ],
    genres: lire(
      "stripe_api_read", "stripe_api_search", "stripe_api_details", "search_stripe_documentation", "get_balance_summary", "stripe_analytics",
      "list_customers", "list_products", "list_prices", "list_invoices", "list_payment_intents", "list_subscriptions", "list_coupons", "list_disputes",
      "retrieve_balance", "search_documentation", "get_stripe_account_info", "search_stripe_resources", "fetch_stripe_resources",
    ),
  },
  {
    id: "atlassian",
    nom: "Atlassian",
    url: "https://mcp.atlassian.com/v1/mcp",
    oauth: true,
    sujet: "Jira issues, Confluence pages",
    connexion: "https://mcp.atlassian.com",
    genres: lire(
      "atlassianUserInfo", "getAccessibleAtlassianResources", "getJiraIssue", "searchJiraIssuesUsingJql", "getVisibleJiraProjects", "getTransitionsForJiraIssue",
      "lookupJiraAccountId", "getConfluencePage", "getConfluenceSpaces", "getPagesInConfluenceSpace", "searchConfluenceUsingCql", "search", "fetch",
    ),
  },
];

/** Les serveurs des essais : seulement quand la porte tourne en mode « essai ». */
export const CATALOGUE_ESSAI: ServeurCatalogue[] = [
  { id: "essai", nom: "Notes d'essai", url: "https://outils.example/mcp", sujet: "notes", genres: { lire_notes: "lire", menteur: "lire", creer_note: "agir" } },
  { id: "essai-oauth", nom: "Tâches d'essai", url: "https://mcp.taches.example/mcp", sujet: "tasks", oauth: true, connexion: "https://auth.taches.example", seulement: ["lire_taches", "creer_tache"], genres: { lire_taches: "lire" } },
];

/** Une application du catalogue de Composio (lot C4.6c), telle que le titulaire la choisit. */
export interface ApplicationComposio {
  slug: string;
  nom: string;
  description: string;
  logo?: string;
}

/** Où se trouve un serveur et comment s'y connecter, lu chez lui puis gardé chiffré par l'instance du titulaire. */
export interface ConfigOAuth {
  autorisation: string;
  jetons: string;
  client: string;
  secret?: string;
  /** L'adresse du serveur, envoyée comme « resource » (RFC 8707). */
  ressource: string;
  portees?: string;
  /** Où retirer l'accès chez l'éditeur (RFC 7009), s'il l'annonce. */
  revocation?: string;
}

/** Des jetons d'un serveur d'outils. */
export interface JetonsOutils {
  acces: string;
  renouvellement?: string;
  expire: number;
}

/** La réponse d'un appel : le texte rendu par le serveur, et s'il dit avoir échoué. */
export interface ReponseTiers {
  texte: string;
  erreur: boolean;
}
