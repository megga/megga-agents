// Le client de Pipedrive (lot P1) : le seul endroit de l'intégration qui appelle `fetch`. Un seul hôte, en https, le jeton
// d'API dans l'en-tête x-api-token, jamais dans l'adresse. Il passe par le `fetch` filtré du Worker (applications/src/creer.ts).

const HOTE = "https://api.pipedrive.com";
/** Le texte d'erreur de Pipedrive rendu au plus long. */
const ERREUR_MAX = 300;

/**
 * Une requête à Pipedrive : le JSON de la réponse (null s'il ne se lit pas). Hors 2xx, une erreur avec son `status`, que le
 * moteur lit (statutDe) : un message court, en anglais, pour le modèle. Jamais un en-tête envoyé dans le message ; ce que
 * Pipedrive y recopie, le moteur le masque (sansCle).
 */
export async function pipedrive(jeton: string, methode: "GET" | "POST", chemin: string, corps?: unknown): Promise<unknown> {
  const r = await fetch(`${HOTE}${chemin}`, {
    method: methode,
    headers: { "x-api-token": jeton, accept: "application/json", ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const lu: unknown = await r.json().catch(() => null);
  if (r.ok) return lu;
  if (r.status === 429) throw Object.assign(new Error("Pipedrive rate limit reached, try again later"), { status: 429 });
  const detail = (lu as { error?: unknown } | null)?.error;
  const suite = typeof detail === "string" && detail.trim() ? `: ${detail.replace(/\s+/g, " ").trim().slice(0, ERREUR_MAX)}` : "";
  throw Object.assign(new Error(`Pipedrive error ${r.status}${suite}`), { status: r.status });
}

/** Le champ `data` d'une réponse de Pipedrive. */
export const donnees = (r: unknown): unknown => (r as { data?: unknown } | null)?.data;
