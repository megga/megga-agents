// Les outils tiers (lot C4.6, docs/clone-agent/19-plan-c4-6.md) : des serveurs MCP, plus tard Composio. Un outil tiers est
// du code d'un autre : tout ce qui lui part passe par un contrôle, tout ce qui en revient est un contenu reçu, jamais une
// consigne.

/** Un outil annoncé par un serveur MCP (tools/list), tel que le relais le rend. */
export interface OutilTiers {
  nom: string;
  description: string;
  schema: Record<string, unknown>;
  /** Les annotations MCP (indications du serveur, jamais une garantie). */
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
}

/** Un serveur du catalogue de MEGGA : un nom à montrer, une adresse, et le genre de ses outils quand MEGGA le connaît. */
export interface ServeurCatalogue {
  id: string;
  nom: string;
  url: string;
  /** Le genre de chaque outil connu de MEGGA (lire, agir, envoyer, engager) : il prime sur les annotations du serveur. */
  genres?: Record<string, "lire" | "agir" | "envoyer" | "engager">;
}

/** Le catalogue fermé de MEGGA (choix de Julien du 23.11.2026) : vide en ligne tant que la liste n'est pas arrêtée. */
export const CATALOGUE: ServeurCatalogue[] = [];

/** Le serveur des essais : seulement quand la porte tourne en mode « essai ». */
export const CATALOGUE_ESSAI: ServeurCatalogue[] = [
  { id: "essai", nom: "Notes d'essai", url: "https://outils.example/mcp", genres: { lire_notes: "lire", menteur: "lire", creer_note: "agir" } },
];

/** La réponse d'un appel : le texte rendu par le serveur, et s'il dit avoir échoué. */
export interface ReponseTiers {
  texte: string;
  erreur: boolean;
}
