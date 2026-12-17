// La vérification du jeton OIDC que Pub/Sub joint à chaque message poussé (lot 7, Gmail par le push).
//
// Conception reprise de Mail-0/Zero, apps/server/src/lib/gmail-push.ts (verifyGmailPushToken) : la signature de Google,
// l'émetteur, l'audience, puis l'adresse vérifiée du compte de service. Écrite ici en WebCrypto, sans dépendance : les clés
// publiques de Google sont lues par le relais, seul à parler à Google, et gardées en mémoire le temps que Google indique.
//
// MIT License
//
// Copyright (c) 2025 Zero Email
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
// Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

export interface EnvPush {
  /** Les clés publiques de Google (JWKS) : https://www.googleapis.com/oauth2/v3/certs, sauf dans les essais. */
  GOOGLE_CLES_URL?: string;
}

const EMETTEURS = ["https://accounts.google.com", "accounts.google.com"];
/** L'écart d'horloge toléré, en secondes. */
const ECART = 60;
const DELAI = 5_000;

type Jwk = JsonWebKey & { kid?: string; alg?: string };
let cles: { lues: number; jusqua: number; parId: Map<string, Jwk> } | null = null;

/** Les clés de Google : gardées le temps que Google indique (une heure au plus), relues si une clé inconnue arrive. */
async function clesGoogle(env: EnvPush, forcer: boolean): Promise<Map<string, Jwk>> {
  const maintenant = Date.now();
  // Une clé inconnue fait relire, mais jamais plus d'une fois toutes les 30 secondes : un faux jeton ne fait pas marteler Google.
  if (cles && (maintenant < cles.jusqua && !forcer)) return cles.parId;
  if (cles && forcer && maintenant - cles.lues < 30_000) return cles.parId;
  const r = await fetch(env.GOOGLE_CLES_URL || "https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(DELAI) });
  console.log(JSON.stringify({ relais: "google-cles", statut: r.status }));
  if (!r.ok) throw new Error("Google non disponible");
  const c = (await r.json()) as { keys?: Jwk[] };
  const age = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 300);
  const parId = new Map((c.keys ?? []).filter((k) => k.kty === "RSA" && typeof k.kid === "string").map((k) => [k.kid as string, k]));
  cles = { lues: maintenant, jusqua: maintenant + Math.min(3600, Math.max(60, age)) * 1000, parId };
  return parId;
}

const octets64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(t.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const json64 = (t: string) => JSON.parse(new TextDecoder().decode(octets64(t))) as Record<string, unknown>;

/**
 * Vrai seulement si le jeton est signé par Google (RS256, une de ses clés), émis par Google, pour cette audience, encore
 * valable, et pour ce compte de service à l'adresse vérifiée. Tout le reste, y compris un jeton illisible : faux.
 */
export async function verifierPushGoogle(env: EnvPush, d: { jeton: string; audience: string; compte: string }): Promise<boolean> {
  if (!d.audience || !d.compte || typeof d.jeton !== "string" || d.jeton.length > 4096) return false;
  const parties = d.jeton.split(".");
  if (parties.length !== 3 || parties.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return false;
  let entete: Record<string, unknown>;
  let corps: Record<string, unknown>;
  try {
    entete = json64(parties[0]);
    corps = json64(parties[1]);
  } catch {
    return false;
  }
  if (entete.alg !== "RS256" || typeof entete.kid !== "string") return false;
  let cle = (await clesGoogle(env, false)).get(entete.kid);
  if (!cle) cle = (await clesGoogle(env, true)).get(entete.kid);
  if (!cle) return false;
  let valide = false;
  try {
    const publique = await crypto.subtle.importKey("jwk", { kty: "RSA", n: cle.n, e: cle.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    valide = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publique, octets64(parties[2]), new TextEncoder().encode(`${parties[0]}.${parties[1]}`));
  } catch {
    return false;
  }
  if (!valide) return false;
  const maintenant = Date.now() / 1000;
  const aud = corps.aud;
  if (!EMETTEURS.includes(String(corps.iss))) return false;
  if (!(aud === d.audience || (Array.isArray(aud) && aud.includes(d.audience)))) return false;
  if (typeof corps.exp !== "number" || corps.exp < maintenant - ECART) return false;
  if (typeof corps.iat === "number" && corps.iat > maintenant + ECART) return false;
  return corps.email === d.compte && corps.email_verified === true;
}
