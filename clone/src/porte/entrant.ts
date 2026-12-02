// Les signaux des boîtes (lot 7, la veille) : deux routes publiques et anonymes de la porte, POST /entrant/gmail (Pub/Sub) et
// POST /entrant/microsoft (les abonnements de Graph). Un signal ne porte aucun contenu : il rapproche seulement le prochain
// passage de la veille, qui lit la boîte depuis son curseur, par le relais (src/titulaire/veille.ts).
//
// Les gardes : un débit par adresse, un corps borné, le jeton OIDC de Pub/Sub vérifié (par le relais, seul à lire les clés de
// Google), le clientState de chaque abonnement Microsoft vérifié par l'instance. La réponse ne dit jamais si une adresse ou un
// abonnement est connu : la même dans tous les cas. L'instance est retrouvée par une empreinte (HMAC), et le journal ne garde
// que des nombres.
//
// La réception de Graph (validationToken, clientState, notifications de cycle de vie) suit la conception de
// microsoftgraph/nodejs-webhooks-sample, routes/listen.js et routes/lifecycle.js ; celle de Pub/Sub, celle de Mail-0/Zero,
// apps/server/src/lib/gmail-push.ts (gmailNotification).
//
// microsoftgraph/nodejs-webhooks-sample : MIT License, Copyright (c) Microsoft Corporation.
// Mail-0/Zero : MIT License, Copyright (c) 2025 Zero Email.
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

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";
import { empreinte } from "../titulaire/veille";
import { adresseClient, cleAdresse } from "./debit";
import { instanceDe } from "./instances";

/** Un message de Pub/Sub pèse quelques centaines d'octets ; un lot de notifications de Graph, quelques kilo-octets. */
const MAX_GMAIL = 16 * 1024;
const MAX_MICROSOFT = 256 * 1024;
/** Les notifications lues au plus dans un lot de Graph. */
const NOTIFICATIONS_MAX = 100;
const CYCLES = ["reauthorizationRequired", "subscriptionRemoved", "missed"];
const COURRIEL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const vide = (statut: number) => new Response(null, { status: statut, headers: { "cache-control": "no-store" } });

type Lire = (r: Request, max: number) => Promise<string>;

/** L'instance d'une empreinte, si son titulaire est actif ; null sinon. */
async function instancePar(env: Env, cle: string) {
  const l = await env.ANNUAIRE.prepare("SELECT t.id AS id, t.zone AS zone FROM veilles v JOIN titulaires t ON t.id = v.titulaire WHERE v.cle = ? AND t.etat = 'actif'")
    .bind(cle)
    .first<{ id: string; zone: string }>();
  return l ? instanceDe(env, l.id, l.zone) : null;
}

/** Le débit, par adresse : un signal légitime vient de Google ou de Microsoft, en rafales, jamais d'un seul client sans fin. */
async function debit(env: Env, r: Request): Promise<Response | null> {
  const adresse = adresseClient(r);
  if (!adresse) return env.MODE === "essai" ? null : vide(400);
  const ok = (await env.DEBIT_ENTRANT.limit({ key: await hmac(env.CLE_ANNUAIRE, `entrant:${cleAdresse(adresse)}`) })).success;
  if (ok) return null;
  const rep = vide(429);
  rep.headers.set("retry-after", "60");
  return rep;
}

/** Les variables du push de Gmail, toutes posées ; sinon, la route n'existe pas. */
const pushGmail = (env: Env) => (env.GMAIL_PUSH_SUJET && env.GMAIL_PUSH_AUDIENCE && env.GMAIL_PUSH_COMPTE ? { audience: env.GMAIL_PUSH_AUDIENCE, compte: env.GMAIL_PUSH_COMPTE } : null);

/**
 * POST /entrant/gmail : un message poussé par Pub/Sub. Jeton refusé : 401 (Pub/Sub réessaie, un intrus n'apprend rien). Sinon
 * 204, que l'adresse soit connue ou non, et même si le message est illisible (Pub/Sub ne le renverrait pas mieux).
 */
export async function gmail(env: Env, r: Request, lire: Lire): Promise<Response> {
  const p = pushGmail(env);
  if (!p) return vide(404);
  const trop = await debit(env, r);
  if (trop) return trop;
  const jeton = (r.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  let brut: string;
  try {
    brut = await lire(r, MAX_GMAIL);
  } catch {
    return vide(413);
  }
  if (!jeton || !(await env.RELAIS.verifierPushGoogle({ jeton, ...p }).catch(() => false))) return vide(401);
  let adresse = "";
  try {
    const c = JSON.parse(brut) as { message?: { data?: unknown } };
    const data = typeof c.message?.data === "string" ? c.message.data : "";
    const charge = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data), (x) => x.charCodeAt(0)))) as { emailAddress?: unknown };
    adresse = typeof charge.emailAddress === "string" && COURRIEL.test(charge.emailAddress) ? charge.emailAddress : "";
  } catch {
    adresse = "";
  }
  let signale = false;
  if (adresse) {
    const stub = await instancePar(env, await empreinte(env.CLE_ANNUAIRE, "google", adresse));
    if (stub) signale = await stub.signalVeille({ fournisseur: "google" }).catch(() => false);
  }
  console.log(JSON.stringify({ porte: "entrant", genre: "gmail", signale }));
  return vide(204);
}

/**
 * POST /entrant/microsoft : la vérification de l'adresse par Graph (validationToken, renvoyé tel quel en texte), ou un lot de
 * notifications. Chaque notification n'est remise qu'à l'instance de son abonnement, qui vérifie le clientState. Toujours 202.
 */
export async function microsoft(env: Env, r: Request, lire: Lire): Promise<Response> {
  if (!env.MICROSOFT_PUSH_URL) return vide(404);
  const trop = await debit(env, r);
  if (trop) return trop;
  const validation = new URL(r.url).searchParams.get("validationToken");
  if (validation !== null) {
    if (!validation || validation.length > 1024) return vide(400);
    return new Response(validation, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }
  let brut: string;
  try {
    brut = await lire(r, MAX_MICROSOFT);
  } catch {
    return vide(413);
  }
  let lot: unknown[] = [];
  try {
    const c = JSON.parse(brut) as { value?: unknown };
    lot = Array.isArray(c.value) ? c.value.slice(0, NOTIFICATIONS_MAX) : [];
  } catch {
    lot = [];
  }
  // Une notification par abonnement et par genre : un lot de dix mails ne réveille l'instance qu'une fois.
  const vus = new Set<string>();
  let signaux = 0;
  for (const n of lot) {
    if (!n || typeof n !== "object") continue;
    const x = n as { subscriptionId?: unknown; clientState?: unknown; lifecycleEvent?: unknown };
    const abonnement = typeof x.subscriptionId === "string" && /^[A-Za-z0-9-]{1,100}$/.test(x.subscriptionId) ? x.subscriptionId : "";
    const etat = typeof x.clientState === "string" && x.clientState.length <= 128 ? x.clientState : "";
    const cycle = typeof x.lifecycleEvent === "string" && CYCLES.includes(x.lifecycleEvent) ? x.lifecycleEvent : undefined;
    if (!abonnement || !etat || vus.has(`${abonnement}|${cycle ?? ""}`)) continue;
    vus.add(`${abonnement}|${cycle ?? ""}`);
    const stub = await instancePar(env, await empreinte(env.CLE_ANNUAIRE, "microsoft", abonnement));
    if (stub && (await stub.signalVeille({ fournisseur: "microsoft", abonnement, etat, ...(cycle ? { cycle } : {}) }).catch(() => false))) signaux++;
  }
  console.log(JSON.stringify({ porte: "entrant", genre: "microsoft", notifications: lot.length, signaux }));
  return vide(202);
}
