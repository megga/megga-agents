// La sortie filtrée d'un Worker d'applications (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md). Sans effet au
// chargement : creer.ts la pose à la place de `globalThis.fetch`, les essais la prennent telle quelle.

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Un appel en cours : ce que la sortie a vu (une panne : pas de réponse, ou une erreur de serveur chez l'éditeur ; le statut
 * de la dernière réponse) et les seuls hôtes que cet appel peut joindre. Chaque appel RPC a le sien (AsyncLocalStorage) :
 * deux appels simultanés ne partagent rien, et rien ne reste après l'appel.
 */
export type Appel = { panne: boolean; statut?: number; hotes: ReadonlySet<string> };

/**
 * Le filtre de sortie : une requête ne part qu'en https, sur le port par défaut, sans identifiants dans l'adresse, vers un
 * hôte permis. `fixes` : les hôtes permis pour tout l'isolat (la famille « a », ApplicationCle.hotes). Sans eux (`null`, la
 * famille « b ») : ceux de l'appel en cours, lus à chaque requête dans le contexte de cet appel ; hors d'un appel, rien ne
 * sort. Une redirection n'est jamais suivie ici (`redirect: "manual"`) : elle revient au client HTTP de l'intégration, dont
 * la requête suivante repasse par ce filtre, avec les hôtes du même appel.
 */
export function sortieFiltree(natif: typeof fetch, fixes: ReadonlySet<string> | null) {
  const appel = new AsyncLocalStorage<Appel>();
  const signaler = () => {
    const v = appel.getStore();
    if (v) v.panne = true;
  };
  const fetchFiltre = async function fetchFiltre(entree: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(entree instanceof Request ? entree.url : String(entree));
    const permis = fixes ?? appel.getStore()?.hotes;
    if (!permis || url.protocol !== "https:" || url.port !== "" || url.username || url.password || !permis.has(url.hostname)) throw new Error("sortie refusée");
    try {
      const r = await natif(entree, { ...init, redirect: "manual" });
      const v = appel.getStore();
      if (v) v.statut = r.status;
      if (r.status >= 500) signaler();
      return r;
    } catch (x) {
      signaler();
      throw x;
    }
  } as typeof fetch;
  return { appel, fetch: fetchFiltre };
}
