// Les jetons de session de la porte : signés (HMAC-SHA256), courts, liés au titulaire, à sa zone et à la génération de ses
// sessions (révoquées d'un coup quand elle augmente). La connexion elle-même (mot de passe, double authentification) se fait
// dans la console, qui demande ensuite une session courte à la porte et la renouvelle.

import { b64, deB64, egal, hmac } from "../titulaire/chiffrement";

const DUREE_MS = 12 * 3600 * 1000;

export interface Session {
  t: string; // titulaire
  z: string; // zone
  exp: number;
  g?: number; // génération des sessions du titulaire (0 si absente)
}

export async function signer(cle: string, t: string, z: string, maintenant = Date.now(), o: { g?: number; dureeMs?: number } = {}): Promise<string> {
  const corps = b64(new TextEncoder().encode(JSON.stringify({ t, z, exp: maintenant + (o.dureeMs ?? DUREE_MS), g: o.g ?? 0 } satisfies Session)));
  return `${corps}.${await hmac(cle, `session:${corps}`)}`;
}

export async function verifier(cle: string, jeton: string | null, maintenant = Date.now()): Promise<Session | null> {
  if (!jeton) return null;
  const [corps, sig] = jeton.split(".");
  if (!corps || !sig || !egal(sig, await hmac(cle, `session:${corps}`))) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(deB64(corps))) as Session;
    return typeof s.t === "string" && typeof s.z === "string" && s.exp > maintenant ? s : null;
  } catch {
    return null;
  }
}
