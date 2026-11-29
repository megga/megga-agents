import "server-only";
import { origines, surApp } from "@/lib/hotes";
import { serveurAgents } from "@/lib/serveur-agents";

// L'entrée de l'équipe de MEGGA (Julien, 27.11.2026) : console.megga.ai/admin/connexion, dans la DA de la console, qui mène
// tout droit à /admin. Sous /admin, le Worker d'hébergement la garde sur console.megga.ai (hebergement/src/index.js).

type Env = Record<string, string | undefined>;

/**
 * La requête arrive-t-elle sur l'adresse réservée à l'équipe ? Oui en ligne : deux adresses (APP_URL posée), la requête hors
 * de l'espace client, et pas de console des agents à la racine (serveurAgents). La connexion des
 * clients (/connexion) y mène alors à l'entrée de l'équipe. En local et dans les essais, la console des agents la garde.
 */
export function adresseDeLEquipe(h: Headers, env: Env = process.env): boolean {
  return !!origines(env).app && !surApp(h, env) && !serveurAgents(env);
}

/**
 * Le refus qui a fermé l'étape du code (/admin/connexion/code), en une phrase, ou null pour un autre code : l'étape a expiré
 * (INVALID_TWO_FACTOR_COOKIE), ou trop de codes faux (TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE). La connexion est à refaire.
 */
export function erreurDuCode(code: unknown): string | null {
  if (code === "INVALID_TWO_FACTOR_COOKIE") return TEXTES_ENTREE.etapeExpiree;
  if (code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") return TEXTES_ENTREE.tropDEssais;
  return null;
}

/** Les phrases propres à l'entrée de l'équipe. */
export const TEXTES_ENTREE = {
  etapeExpiree: "Connexion expirée. Reconnectez-vous.",
  tropDEssais: "Trop d'essais. Reconnectez-vous.",
};
