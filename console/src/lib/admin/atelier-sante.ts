import "server-only";
import { CONFIRMATION_MS, etatRecopie, sousRecopie } from "@/lib/donnees/recopie";
import type { Recopie } from "./sante";

// Ce que Santé lit hors des routes /atelier : la santé de l'atelier (GET /sante à sa racine, atelier/app.py, sans jeton : elle
// dit qu'il répond, sa version et sa révision, rien de privé) et l'écart de recopie de la base de la console (Litestream, comme
// /api/sante). Bornées dans le temps : une brique muette ne retient pas la page.

const ATTENTE_SANTE_MS = 4_000;

/** Une réponse « oui » de l'atelier vaut 15 s : chaque visite de Santé ne repaie pas l'aller-retour ; un « non » se revérifie à chaque fois. */
export const SANTE_ATELIER_GARDEE_MS = 15_000;
let repondu: { url: string; le: number } | null = null;

/** L'atelier répond-il ? null s'il n'est pas branché (ATELIER_URL absente) : sa brique n'est pas montrée. */
export async function atelierRepond(env: Record<string, string | undefined> = process.env, maintenant = Date.now()): Promise<boolean | null> {
  const url = env.ATELIER_URL;
  if (!url) return null;
  if (repondu && repondu.url === url && maintenant - repondu.le < SANTE_ATELIER_GARDEE_MS) return true;
  repondu = null;
  try {
    const r = await fetch(url.replace(/\/+$/, "") + "/sante", { cache: "no-store", signal: AbortSignal.timeout(ATTENTE_SANTE_MS) });
    if (!r.ok) return false;
    const corps = (await r.json().catch(() => null)) as { ok?: unknown } | null;
    if (corps?.ok !== true) return false;
    repondu = { url, le: maintenant };
    return true;
  } catch {
    return false;
  }
}

/** L'alerte de la recopie, en secondes : le délai d'une confirmation de recopie (recopie.ts, CONFIRMATION_MS). */
export const SEUIL_RECOPIE_S = CONFIRMATION_MS / 1000;

/** L'écart de recopie de la base de la console ; null hors de l'option B (aucune recopie : la brique n'est pas montrée). */
export async function recopieConsole(env: Record<string, string | undefined> = process.env): Promise<Recopie | null> {
  if (!sousRecopie(env)) return null;
  try {
    const d = await etatRecopie(env);
    return { ecart_s: d.ecart_s };
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    return { erreur: typeof code === "string" ? code : "illisible" };
  }
}
