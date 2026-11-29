import { Refus } from "@/lib/agents";
import type { Base } from "@/lib/donnees/base";
import { estObjet } from "./champs";
import { TA } from "./textes";

// Les gestes de « Mon compte » (/api/admin/compte/...) : lire leurs corps, et ce que le journal en garde. Jamais un mot de
// passe, jamais les octets d'une photo au journal. Les écritures passent par l'API serveur de Better Auth, dans les routes.

export const NOM_MAX = 80;
/** La limite de Better Auth (maxPasswordLength par défaut) ; minPasswordLength est posé dans auth.ts. */
export const MOT_DE_PASSE_MIN = 8;
export const MOT_DE_PASSE_MAX = 128;

/** Le nom affiché : un texte, sans les espaces autour, de 1 à 80 caractères ; sinon 400. */
export function lireNom(corps: unknown): string {
  const nom = estObjet(corps) && typeof corps.nom === "string" ? corps.nom.trim() : "";
  if (!nom || [...nom].length > NOM_MAX) throw new Refus(400, TA.nomCompteManquant);
  return nom;
}

/** Ce que le journal garde d'un changement de nom : le nom, coupé à 80 caractères. */
export function detailNom(corps: unknown): { nom: string | null } {
  const nom = estObjet(corps) && typeof corps.nom === "string" ? corps.nom.trim() : null;
  return { nom: nom === null ? null : [...nom].slice(0, NOM_MAX).join("") };
}

/** Le corps d'une photo : { donnees (base64), type } ; les vérifications elles-mêmes sont dans photo.ts. */
export function lirePhotoEnvoyee(corps: unknown): { donnees: string; type: string } {
  if (!estObjet(corps) || typeof corps.donnees !== "string" || typeof corps.type !== "string") throw new Refus(400, TA.photoInvalide);
  return { donnees: corps.donnees, type: corps.type };
}

/** Ce que le journal garde d'une photo : son type annoncé et sa taille en octets, jamais ses données. */
export function detailPhoto(corps: unknown): { type: string | null; octets: number | null } {
  const type = estObjet(corps) && typeof corps.type === "string" ? corps.type.slice(0, 40) : null;
  const donnees = estObjet(corps) && typeof corps.donnees === "string" ? corps.donnees : null;
  // En temps constant, sur un corps de n'importe quelle taille (même refusé 413) : jamais d'expression régulière ici.
  const remplissage = donnees === null ? 0 : donnees.endsWith("==") ? 2 : donnees.endsWith("=") ? 1 : 0;
  const octets = donnees === null ? null : Math.max(0, Math.floor((donnees.length * 3) / 4) - remplissage);
  return { type, octets };
}

/** Le corps d'un changement de mot de passe : { actuel, nouveau }, le nouveau de 8 à 128 caractères ; sinon 400. */
export function lireMotsDePasse(corps: unknown): { actuel: string; nouveau: string } {
  const actuel = estObjet(corps) && typeof corps.actuel === "string" ? corps.actuel : "";
  const nouveau = estObjet(corps) && typeof corps.nouveau === "string" ? corps.nouveau : "";
  if (!actuel) throw new Refus(400, TA.ancienMotDePasseManquant);
  if (nouveau.length < MOT_DE_PASSE_MIN) throw new Refus(400, TA.motDePasseCourt);
  if (nouveau.length > MOT_DE_PASSE_MAX) throw new Refus(400, TA.motDePasseLong);
  return { actuel, nouveau };
}

/** Le code d'un refus de Better Auth (APIError : body.code), s'il en a un. */
function codeDe(e: unknown): string | undefined {
  const body = estObjet(e) ? (e as { body?: unknown }).body : undefined;
  return estObjet(body) && typeof body.code === "string" ? body.code : undefined;
}

const REFUS_MOT_DE_PASSE: Record<string, string> = {
  INVALID_PASSWORD: TA.ancienMotDePasseFaux,
  PASSWORD_TOO_SHORT: TA.motDePasseCourt,
  PASSWORD_TOO_LONG: TA.motDePasseLong,
  CREDENTIAL_ACCOUNT_NOT_FOUND: TA.sansMotDePasse,
};

/** Un refus de Better Auth au changement de mot de passe, dit en français (jamais son message anglais) ; le reste repart tel quel. */
export function refusMotDePasse(e: unknown): never {
  const texte = REFUS_MOT_DE_PASSE[codeDe(e) ?? ""];
  if (texte) throw new Refus(400, texte);
  throw e;
}

/** Un appareil connecté : une session ouverte du compte, sans jeton ni adresse IP ; sa ville, si Cloudflare l'a vue à l'ouverture. */
export type Appareil = { id: string; ouverteLe: string; vueLe: string; agent: string | null; ville: string | null; courant: boolean };

/**
 * Les sessions ouvertes d'un compte, celle en cours d'abord, puis la plus récemment vue. Lues dans la table de Better Auth
 * plutôt que par listSessions : celle-ci refuse une session ouverte depuis plus d'un jour (freshAge), le cas ordinaire ici.
 */
export async function appareilsDe(b: Base, utilisateur: string, courante: string | null, maintenant = new Date()): Promise<Appareil[]> {
  const lignes = await b.tous<{ id: string; createdAt: string; updatedAt: string; userAgent: string | null; ville: string | null }>(
    'SELECT id, "createdAt", "updatedAt", "userAgent", ville FROM session WHERE "userId" = ? AND "expiresAt" > ? ORDER BY "updatedAt" DESC, id',
    utilisateur, maintenant.toISOString(),
  );
  const appareils = lignes.map((l) => ({ id: l.id, ouverteLe: l.createdAt, vueLe: l.updatedAt, agent: l.userAgent || null, ville: l.ville || null, courant: l.id === courante }));
  return [...appareils.filter((x) => x.courant), ...appareils.filter((x) => !x.courant)];
}

/**
 * Le mot de passe du compte, s'il en a un (la ligne credential de Better Auth) : quand il a été posé, et quand la ligne a changé
 * pour la dernière fois (Better Auth met updatedAt à jour à chaque changement de mot de passe). Jamais le mot de passe lui-même.
 */
export async function motDePasseDe(b: Base, utilisateur: string): Promise<{ creeLe: string; majLe: string } | null> {
  const l = await b.un<{ createdAt: unknown; updatedAt: unknown }>(
    'SELECT "createdAt", "updatedAt" FROM account WHERE "userId" = ? AND "providerId" = \'credential\'',
    utilisateur,
  );
  // Un texte ISO sous SQLite, une date sous Postgres.
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
  return l ? { creeLe: iso(l.createdAt), majLe: iso(l.updatedAt) } : null;
}
