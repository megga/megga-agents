// La sortie filtrée d'un Worker d'applications (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md). Sans effet au
// chargement : creer.ts la pose à la place de `globalThis.fetch`, les essais la prennent telle quelle.

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Un appel en cours : ce que la sortie a vu (une panne : pas de réponse, une réponse trop grande, ou une erreur de serveur
 * chez l'éditeur ; le statut de la dernière réponse), les seuls hôtes que cet appel peut joindre, et la fin de l'appel (son
 * délai) : à ce signal, toute requête de l'appel encore en cours est annulée. `tropGrande` : une réponse refusée à
 * REPONSE_MAX ; l'éditeur a répondu, le moteur (src/moteur.ts) ne la confond pas avec une panne. `url` et `lieu` (26.8) :
 * l'adresse de la dernière requête, et l'en-tête Location de sa réponse quand c'est une redirection, notés sans rien suivre
 * (creer.ts, adresseJumelle). Chaque appel RPC a le sien
 * (AsyncLocalStorage) : deux appels simultanés ne partagent rien, et rien ne reste après l'appel.
 */
export type Appel = { panne: boolean; statut?: number; hotes: ReadonlySet<string>; fin: AbortSignal; tropGrande?: boolean; url?: string; lieu?: string };

/** Le corps d'une réponse, au plus : au-delà, la lecture s'arrête et la réponse est refusée. */
export const REPONSE_MAX = 5_000_000;

/** Les statuts dont la réponse n'a jamais de corps : une Response refaite avec un corps lèverait une erreur. */
const SANS_CORPS = new Set([101, 103, 204, 205, 304]);

/**
 * Le corps d'une réponse, lu par morceaux, comme lireBorne du relais (relais/src/mcp.ts) : au-delà de REPONSE_MAX (annoncé
 * par content-length ou lu), la lecture s'arrête et la réponse est refusée.
 */
async function lireBorne(r: Response): Promise<Uint8Array | null> {
  const longueur = Number(r.headers.get("content-length"));
  if (Number.isFinite(longueur) && longueur > REPONSE_MAX) {
    await r.body?.cancel();
    throw new Error("réponse trop grande");
  }
  if (!r.body) return null;
  const lecteur = r.body.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.byteLength;
    if (total > REPONSE_MAX) {
      await lecteur.cancel();
      throw new Error("réponse trop grande");
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(total);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return tout;
}

/**
 * Le filtre de sortie : une requête ne part qu'en https, sur le port par défaut, sans identifiants dans l'adresse, vers un
 * hôte de l'appel en cours, lu à chaque requête dans le contexte de cet appel ; hors d'un appel, rien ne sort. Elle est
 * annulée à la fin de l'appel (son délai), en plus du signal de l'intégration s'il y en a un, et sa réponse est lue ici,
 * bornée à REPONSE_MAX. Une redirection n'est jamais suivie ici (`redirect: "manual"`) : elle revient au client HTTP de
 * l'intégration, dont la requête suivante repasse par ce filtre, avec les hôtes du même appel.
 */
export function sortieFiltree(natif: typeof fetch) {
  const appel = new AsyncLocalStorage<Appel>();
  const signaler = () => {
    const v = appel.getStore();
    if (v) v.panne = true;
  };
  const fetchFiltre = async function fetchFiltre(entree: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(entree instanceof Request ? entree.url : String(entree));
    const v = appel.getStore();
    if (!v || url.protocol !== "https:" || url.port !== "" || url.username || url.password || !v.hotes.has(url.hostname)) throw new Error("sortie refusée");
    // L'appel déjà fini (une requête laissée en route par l'intégration) : rien ne part.
    if (v.fin.aborted) throw new Error("sortie refusée");
    const sien = init?.signal ?? (entree instanceof Request ? entree.signal : null);
    const signal = sien ? AbortSignal.any([v.fin, sien]) : v.fin;
    try {
      // L'adresse contrôlée, jamais relue : une entrée dont la conversion en texte changerait entre deux lectures ne joint
      // rien d'autre que l'hôte permis.
      const r = await natif(entree instanceof Request ? entree : url.href, { ...init, redirect: "manual", signal });
      v.statut = r.status;
      v.url = url.href;
      v.lieu = r.status >= 300 && r.status < 400 ? (r.headers.get("location") ?? undefined) : undefined;
      if (r.status >= 500) signaler();
      // Une réponse sans corps (HEAD, 204, 304) : rien à lire, quelle que soit la longueur qu'elle annonce.
      const methode = (init?.method ?? (entree instanceof Request ? entree.method : "GET")).toUpperCase();
      if (methode === "HEAD" || SANS_CORPS.has(r.status)) return r;
      // Le corps lu ici, sous le même signal : une réponse sans fin ou trop grande ne retient pas l'appel.
      let corps: Uint8Array | null;
      try {
        corps = await lireBorne(r);
      } catch (x) {
        if ((x as Error)?.message === "réponse trop grande") v.tropGrande = true;
        throw x;
      }
      if (!corps) return r;
      // Le corps est déjà décodé : ni son encodage ni sa longueur d'origine ne valent plus.
      const entetes = new Headers(r.headers);
      entetes.delete("content-encoding");
      entetes.delete("content-length");
      return new Response(corps, { status: r.status, statusText: r.statusText, headers: entetes });
    } catch (x) {
      signaler();
      throw x;
    }
  } as typeof fetch;
  return { appel, fetch: fetchFiltre };
}
