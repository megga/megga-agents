import { estChamp, type ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";

/** Le refus d'une route : sa phrase, et pour un refus de l'atelier, ses messages champ par champ (ErreursChamps). */
export class RefusEnvoi extends Error {
  champs: ChampErreur[];
  /** Le statut de la réponse ; 0 sans réponse (le réseau) : l'issue du geste est alors inconnue. */
  statut: number;
  /** Le geste attend la preuve d'identité de moins de 10 minutes (403 { preuve: true }) : la fenêtre de la preuve, puis le geste. */
  preuve: boolean;
  constructor(message: string, champs: ChampErreur[] = [], statut = 0, preuve = false) {
    super(message);
    this.champs = champs;
    this.statut = statut;
    this.preuve = preuve;
  }
}

/**
 * Un geste envoyé à une route de /api/admin : son corps en JSON (null pour un 204), ou un RefusEnvoi qui porte la phrase du
 * refus (celle de la route, sinon une phrase générale) et ses messages champ par champ, prêt pour ErreursChamps ou Confirmation.
 */
export async function envoyer<T>(url: string, methode: "POST" | "PUT" | "PATCH" | "DELETE", corps?: unknown): Promise<T | null> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: methode,
      headers: corps === undefined ? undefined : { "Content-Type": "application/json" },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
  } catch {
    throw new RefusEnvoi(TA.erreurInterne);
  }
  if (r.status === 204) return null;
  const c = (await r.json().catch(() => null)) as { erreur?: unknown; champs?: unknown; preuve?: unknown } | null;
  if (!r.ok) {
    const champs = Array.isArray(c?.champs) ? c.champs.filter(estChamp) : [];
    throw new RefusEnvoi(typeof c?.erreur === "string" && c.erreur ? c.erreur : TA.erreurInterne, champs, r.status, r.status === 403 && c?.preuve === true);
  }
  return c as T;
}

/** Le refus d'un geste pour l'écran : sa phrase, et ses messages champ par champ s'il vient d'une route (RefusEnvoi). */
export function refusDe(e: unknown): { erreur: string; champs: ChampErreur[] } {
  return { erreur: e instanceof Error && e.message ? e.message : TA.erreurInterne, champs: e instanceof RefusEnvoi ? e.champs : [] };
}

/** Un refus qui attend la preuve d'identité (403 { preuve: true }). */
export const refusPreuve = (e: unknown) => e instanceof RefusEnvoi && e.preuve;

/** Un refus net (400 à 499) : rien n'a été fait ; sans réponse ou sur une panne (500 et plus), l'issue reste inconnue. */
export const refusNet = (e: unknown) => e instanceof RefusEnvoi && e.statut >= 400 && e.statut < 500;
