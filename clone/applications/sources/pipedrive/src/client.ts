// Le client de Pipedrive (lot P1) : le seul endroit de l'intégration qui appelle `fetch`. Un seul hôte, en https, le jeton
// d'API dans l'en-tête x-api-token, jamais dans l'adresse. Il passe par le `fetch` filtré du Worker (applications/src/creer.ts).
// Les chemins suivent le client officiel de Pipedrive (pipedrive/client-nodejs) : « /v1 » pour l'API v1, « /api/v2 » pour la v2.

const HOTE = "https://api.pipedrive.com";
/** Le texte d'erreur de Pipedrive rendu au plus long. */
const ERREUR_MAX = 300;

/** Une réponse de Pipedrive, lue sans rien décider : son statut, son JSON, et `illisible` si son corps n'en est pas. */
export type Reponse = { statut: number; ok: boolean; json: unknown; illisible: boolean };

/** Une requête à Pipedrive et sa réponse lue. Sans réponse (le réseau, le délai), l'erreur remonte telle quelle. */
export async function requete(jeton: string, methode: "GET" | "POST", chemin: string, corps?: unknown): Promise<Reponse> {
  const r = await fetch(`${HOTE}${chemin}`, {
    method: methode,
    headers: { "x-api-token": jeton, accept: "application/json", ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const texte = await r.text();
  try {
    return { statut: r.status, ok: r.ok, json: JSON.parse(texte) as unknown, illisible: false };
  } catch {
    return { statut: r.status, ok: r.ok, json: undefined, illisible: true };
  }
}

/**
 * Une requête à Pipedrive : le JSON de la réponse (null s'il ne se lit pas). Hors 2xx, une erreur avec son `status`, que le
 * moteur lit (statutDe) : un message court, en anglais, pour le modèle. Jamais un en-tête envoyé dans le message ; ce que
 * Pipedrive y recopie, le moteur le masque (sansCle).
 */
export async function pipedrive(jeton: string, methode: "GET" | "POST", chemin: string, corps?: unknown): Promise<unknown> {
  const r = await requete(jeton, methode, chemin, corps);
  if (r.ok) return r.illisible ? null : r.json;
  if (r.statut === 429) throw Object.assign(new Error("Pipedrive rate limit reached, try again later"), { status: 429 });
  const detail = (r.json as { error?: unknown } | null | undefined)?.error;
  const suite = typeof detail === "string" && detail.trim() ? `: ${detail.replace(/\s+/g, " ").trim().slice(0, ERREUR_MAX)}` : "";
  throw Object.assign(new Error(`Pipedrive error ${r.statut}${suite}`), { status: r.statut });
}

/** Le champ `data` d'une réponse de Pipedrive. */
export const donnees = (r: unknown): unknown => (r as { data?: unknown } | null)?.data;
