// Les clés d'API d'un client, dans son espace (atelier/routes_cles.py, docs/api.md) : ce que l'écran en montre, le nom d'un
// logiciel tel que l'atelier l'admet, et l'adresse que ce logiciel appelle. Pur : la page, les routes et le navigateur s'en servent.

/** Le nom d'un logiciel (noyau/api.py, LOGICIEL) et l'identifiant d'une clé (IDENT_CLE), jamais la clé elle-même. */
export const LOGICIEL = /^[a-z0-9][a-z0-9-]{0,19}$/;
export const IDENTIFIANT_CLE = /^[0-9a-f]{12}$/;

/** Ce que la personne tape, ramené à un nom admis : minuscules sans accent, un tiret pour une espace, 20 signes au plus. */
export function nomLogiciel(saisi: string): string {
  return saisi.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+/, "").slice(0, 20);
}

/** Une clé en service ; cree : le moment de sa création, en secondes, quand l'atelier le donne. */
export type CleClient = { id: string; logiciel: string; cree: number | null };

/** Les clés en service de GET /clients/{id}/cles ; une clé retirée, ou d'une autre forme, est écartée. */
export function clesEnService(v: unknown): CleClient[] {
  const liste = v && typeof v === "object" ? (v as { cles?: unknown }).cles : null;
  return (Array.isArray(liste) ? liste : []).flatMap((c: unknown) => {
    const { id, logiciel, cree, retiree } = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    if (typeof id !== "string" || !IDENTIFIANT_CLE.test(id) || typeof logiciel !== "string" || retiree) return [];
    return [{ id, logiciel, cree: typeof cree === "number" ? cree : null }];
  });
}

/** L'adresse que le logiciel d'un client servi par MEGGA appelle (docs/api.md ; porte/wrangler.jsonc, API_HOTE). */
export const adresseApi = (client: string) => `https://api.megga.ai/api/${encodeURIComponent(client)}/messages`;
