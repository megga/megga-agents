// Le client de Pipedrive (lot P1) : le seul endroit de l'intégration qui appelle `fetch`. Un seul hôte, en https, le jeton
// d'API dans l'en-tête x-api-token, jamais dans l'adresse. Il passe par le `fetch` filtré du Worker (applications/src/creer.ts).
// Les chemins suivent le client officiel de Pipedrive (pipedrive/client-nodejs) : « /v1 » pour l'API v1, « /api/v2 » pour la v2.
// Lot P2 du plan 29 : les écritures contrôlées modifient, en PATCH (v2 : une affaire, une personne).

const HOTE = "https://api.pipedrive.com";
/** Le texte d'erreur de Pipedrive rendu au plus long. */
const ERREUR_MAX = 300;

/** Une réponse de Pipedrive, lue sans rien décider : son statut, son JSON, et `illisible` si son corps n'en est pas. */
export type Reponse = { statut: number; ok: boolean; json: unknown; illisible: boolean };

/**
 * Les verbes du client : lire, créer, et depuis P2 modifier (PATCH, en v2). Jamais DELETE, ni PUT (la fusion de deux
 * personnes, en v1, passe par PUT).
 */
export type Methode = "GET" | "POST" | "PATCH";

/**
 * Une requête à Pipedrive et sa réponse lue. Sans réponse (le réseau, le délai), l'erreur remonte telle quelle. `fin` : un
 * délai propre à cette requête (la recherche d'avant une création), sous celui de l'action.
 */
export async function requete(jeton: string, methode: Methode, chemin: string, corps?: unknown, fin?: AbortSignal): Promise<Reponse> {
  const r = await fetch(`${HOTE}${chemin}`, {
    method: methode,
    headers: { "x-api-token": jeton, accept: "application/json", ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    ...(fin ? { signal: fin } : {}),
  });
  const texte = await r.text();
  try {
    return { statut: r.status, ok: r.ok, json: JSON.parse(texte) as unknown, illisible: false };
  } catch {
    return { statut: r.status, ok: r.ok, json: undefined, illisible: true };
  }
}

/**
 * Le message d'un 429, pour le modèle : ne pas réessayer dans la même tâche. Le budget de requêtes de Pipedrive est celui de
 * tout le compte (tous ses utilisateurs, toutes ses intégrations), et des appels qui insistent se font bloquer (un 403). Aucune
 * durée n'est promise : la doc de Pipedrive remet le budget du jour à minuit, sans rien dire de la fin du blocage.
 */
export const LIMITE_ATTEINTE = "Pipedrive rate limit reached. Do not retry Pipedrive in this task: the limit is shared by the whole Pipedrive account, and repeated calls get blocked.";

/**
 * Une requête à Pipedrive : le JSON de la réponse. Une lecture dont la réponse 2xx ne se lit pas en JSON lève une erreur,
 * avec son statut : elle n'a rien rendu, jamais une liste vide. Une écriture acceptée (2xx) est faite même si sa réponse ne
 * se lit pas, comme le moteur la tient (executer) : null. Hors 2xx, une erreur avec son `status`, que le moteur lit
 * (statutDe) : un message court, en anglais, pour le modèle. Jamais un en-tête envoyé dans le message ; ce que Pipedrive y
 * recopie, le moteur le masque (sansCle).
 */
export async function pipedrive(jeton: string, methode: Methode, chemin: string, corps?: unknown, fin?: AbortSignal): Promise<unknown> {
  const r = await requete(jeton, methode, chemin, corps, fin);
  if (r.ok && !r.illisible) return r.json;
  if (r.ok && methode !== "GET") return null;
  if (r.ok) throw Object.assign(new Error("Pipedrive returned a response that is not JSON"), { status: r.statut });
  if (r.statut === 429) throw Object.assign(new Error(LIMITE_ATTEINTE), { status: 429 });
  const detail = (r.json as { error?: unknown } | null | undefined)?.error;
  const suite = typeof detail === "string" && detail.trim() ? `: ${detail.replace(/\s+/g, " ").trim().slice(0, ERREUR_MAX)}` : "";
  throw Object.assign(new Error(`Pipedrive error ${r.statut}${suite}`), { status: r.statut });
}

/** Le champ `data` d'une réponse de Pipedrive. */
export const donnees = (r: unknown): unknown => (r as { data?: unknown } | null)?.data;
