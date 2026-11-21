// Les jetons de session du prototype : signés (HMAC-SHA256), courts, liés au titulaire et à sa zone.
// En production (lot C1), la connexion passe par les clés d'accès (passkeys) et la double authentification ;
// ce jeton n'en est que la session qui suit.

import { b64, deB64, egal, hmac } from "../titulaire/chiffrement";

const DUREE_MS = 12 * 3600 * 1000;

export interface Session {
  t: string; // titulaire
  z: string; // zone
  exp: number;
}

export async function signer(cle: string, t: string, z: string, maintenant = Date.now()): Promise<string> {
  const corps = b64(new TextEncoder().encode(JSON.stringify({ t, z, exp: maintenant + DUREE_MS } satisfies Session)));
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
