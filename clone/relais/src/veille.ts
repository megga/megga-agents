// La veille de la boîte, côté relais (lot 7) : Gmail par users.watch et history.list, Outlook par les abonnements de Graph.
// Le relais ne garde rien : le curseur, l'abonnement et son clientState vivent chiffrés dans l'instance du titulaire. Il ne
// rend que des identifiants et des nombres ; le mail est relu ensuite par mailGmail ou mailOutlook. Son journal ne contient
// que des genres et des statuts.
//
// Gmail : conception reprise de Mail-0/Zero (apps/server/src/lib/driver/google.ts et la réception dans main.ts : watch,
// history.list depuis le historyId, renouvellement du watch avant ses 7 jours). Outlook : conception reprise de
// microsoftgraph/nodejs-webhooks-sample (routes/watch.js et routes/lifecycle.js : création, prolongation et retrait d'un
// abonnement, clientState, notifications de cycle de vie), en notifications simples, sans contenu ni certificat.
//
// Mail-0/Zero : MIT License, Copyright (c) 2025 Zero Email.
// microsoftgraph/nodejs-webhooks-sample : MIT License, Copyright (c) Microsoft Corporation.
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

import type { Arrivee } from "../../commun/relais";

export interface EnvVeille {
  GOOGLE_GMAIL_URL: string;
  MICROSOFT_GRAPH_URL: string;
}

const DELAI = 10_000;
/** Les arrivées rendues au plus en un appel : l'instance n'en trie que 20 par passage et garde le reste en file. */
const ARRIVEES_MAX = 200;
/** Le nom d'un sujet Pub/Sub : projects/<projet>/topics/<sujet>. */
const SUJET = /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/topics\/[A-Za-z][\w.~+%-]{2,254}$/;
const HISTORIQUE = /^\d{1,20}$/;

/** Une requête chez Google ou Microsoft : son statut au journal, jamais son contenu. Rend le statut et le corps lu. */
async function appel(genre: string, url: string, acces: string, methode = "GET", corps?: unknown, extra: Record<string, string> = {}): Promise<{ statut: number; c: Record<string, unknown> }> {
  const r = await fetch(url, {
    method: methode,
    headers: { authorization: `Bearer ${acces}`, ...(corps === undefined ? {} : { "content-type": "application/json" }), ...extra },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(DELAI),
  }).catch(() => {
    throw new Error(`${genre} : délai`);
  });
  console.log(JSON.stringify({ relais: `veille-${genre}`, statut: r.status }));
  const texte = await r.text().catch(() => "");
  let c: Record<string, unknown> = {};
  try {
    c = texte ? (JSON.parse(texte) as Record<string, unknown>) : {};
  } catch {
    c = {};
  }
  return { statut: r.status, c };
}

function attendu(genre: string, statut: number): void {
  if (statut === 401 || statut === 403) throw new Error(`accès refusé (${genre})`);
  if (statut < 200 || statut >= 300) throw new Error(`${genre} non disponible (${statut})`);
}

// ---------- Gmail ----------

const gmail = (e: EnvVeille) => `${e.GOOGLE_GMAIL_URL.replace(/\/$/, "")}/gmail/v1/users/me`;

export async function veillerGmail(e: EnvVeille, d: { acces: string; sujet: string }): Promise<{ curseur: string; expire: number }> {
  if (!d.acces || !SUJET.test(d.sujet ?? "")) throw new Error("demande invalide");
  // La boîte de réception seulement : ni les envoyés, ni les brouillons, ni les indésirables.
  const { statut, c } = await appel("gmail", `${gmail(e)}/watch`, d.acces, "POST", { topicName: d.sujet, labelIds: ["INBOX"], labelFilterBehavior: "INCLUDE" });
  attendu("Google", statut);
  const curseur = String(c.historyId ?? "");
  if (!HISTORIQUE.test(curseur)) throw new Error("Google n'a pas confirmé la surveillance");
  return { curseur, expire: Number(c.expiration) || Date.now() + 7 * 86_400_000 };
}

export async function cesserGmail(e: EnvVeille, d: { acces: string }): Promise<boolean> {
  if (!d.acces) return false;
  const { statut } = await appel("gmail", `${gmail(e)}/stop`, d.acces, "POST", {}).catch(() => ({ statut: 0 }));
  return statut >= 200 && statut < 300;
}

export async function curseurGmail(e: EnvVeille, d: { acces: string }): Promise<string> {
  if (!d.acces) throw new Error("demande invalide");
  const { statut, c } = await appel("gmail", `${gmail(e)}/profile`, d.acces);
  attendu("Google", statut);
  const curseur = String(c.historyId ?? "");
  if (!HISTORIQUE.test(curseur)) throw new Error("Google non disponible (curseur)");
  return curseur;
}

type Historique = { id?: string; messagesAdded?: { message?: { id?: string; labelIds?: string[]; internalDate?: string } }[] };

/** Les étiquettes qui écartent un mail : ce que le titulaire (ou son clone) a envoyé, un brouillon, un indésirable, la corbeille. */
const ECARTEES = ["SENT", "DRAFT", "SPAM", "TRASH", "CHAT"];

export async function arrivesGmail(e: EnvVeille, d: { acces: string; curseur: string }): Promise<{ arrivees: Arrivee[]; curseur: string; perime?: true }> {
  if (!d.acces || !HISTORIQUE.test(d.curseur ?? "")) throw new Error("demande invalide");
  const arrivees: Arrivee[] = [];
  const vus = new Set<string>();
  let curseur = d.curseur;
  let dernier = d.curseur;
  let page: string | undefined;
  // Cinq pages au plus par appel : le reste vient au passage suivant, depuis le curseur rendu.
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ startHistoryId: d.curseur, historyTypes: "messageAdded", labelId: "INBOX", maxResults: "100" });
    if (page) q.set("pageToken", page);
    const { statut, c } = await appel("gmail", `${gmail(e)}/history?${q}`, d.acces);
    // Un curseur trop ancien (une semaine sans lecture, ou plus) : Google ne connaît plus cet historique.
    if (statut === 404) return { arrivees: [], curseur: await curseurGmail(e, d), perime: true };
    attendu("Google", statut);
    for (const h of (c.history as Historique[] | undefined) ?? []) {
      if (h.id && HISTORIQUE.test(h.id)) dernier = h.id;
      for (const a of h.messagesAdded ?? []) {
        const x = a.message;
        if (!x?.id || !/^[A-Za-z0-9_-]{1,100}$/.test(x.id) || vus.has(x.id)) continue;
        const l = x.labelIds ?? [];
        if (!l.includes("INBOX") || l.some((y) => ECARTEES.includes(y))) continue;
        vus.add(x.id);
        if (arrivees.length < ARRIVEES_MAX) arrivees.push({ id: x.id, date: Number(x.internalDate) || 0 });
      }
    }
    if (typeof c.historyId === "string" && HISTORIQUE.test(c.historyId)) curseur = c.historyId;
    page = typeof c.nextPageToken === "string" && c.nextPageToken.length < 500 ? c.nextPageToken : undefined;
    if (!page || arrivees.length >= ARRIVEES_MAX) break;
  }
  // Des pages restent : le curseur ne saute pas au-delà de ce qui n'est pas lu ; le dernier historique lu sert de curseur
  // (Google le rend encore une fois : l'instance écarte ce qu'elle a déjà vu).
  return { arrivees, curseur: page ? dernier : curseur };
}

export async function nonLusGmail(e: EnvVeille, d: { acces: string }): Promise<number> {
  if (!d.acces) throw new Error("demande invalide");
  const { statut, c } = await appel("gmail", `${gmail(e)}/labels/INBOX`, d.acces);
  attendu("Google", statut);
  const n = Number(c.messagesUnread);
  if (!Number.isInteger(n) || n < 0) throw new Error("Google non disponible (non lus)");
  return n;
}

// ---------- Outlook ----------

const graph = (e: EnvVeille) => `${e.MICROSOFT_GRAPH_URL.replace(/\/$/, "")}/v1.0`;
const ABONNEMENT = /^[A-Za-z0-9-]{1,100}$/;
/** La boîte de réception, en notifications simples : Graph dit qu'un mail est arrivé, l'instance le relit. */
const RESSOURCE = "me/mailFolders('inbox')/messages";

export async function veillerOutlook(e: EnvVeille, d: { acces: string; url: string; etat: string; expire: number }): Promise<{ abonnement: string; expire: number }> {
  if (!d.acces || !/^https:\/\/[^\s?#]{1,300}$/.test(d.url ?? "") || !/^[A-Za-z0-9_-]{32,128}$/.test(d.etat ?? "") || !Number.isFinite(d.expire)) throw new Error("demande invalide");
  // Graph vérifie l'adresse (validationToken) pendant la création : la porte la renvoie.
  const { statut, c } = await appel("graph", `${graph(e)}/subscriptions`, d.acces, "POST", {
    changeType: "created",
    notificationUrl: d.url,
    lifecycleNotificationUrl: d.url,
    resource: RESSOURCE,
    expirationDateTime: new Date(d.expire).toISOString(),
    clientState: d.etat,
  });
  attendu("Microsoft", statut);
  const abonnement = String(c.id ?? "");
  if (!ABONNEMENT.test(abonnement)) throw new Error("Microsoft n'a pas confirmé l'abonnement");
  return { abonnement, expire: Date.parse(String(c.expirationDateTime ?? "")) || d.expire };
}

export async function prolongerOutlook(e: EnvVeille, d: { acces: string; abonnement: string; expire: number }): Promise<{ expire: number } | null> {
  if (!d.acces || !ABONNEMENT.test(d.abonnement ?? "") || !Number.isFinite(d.expire)) throw new Error("demande invalide");
  // Prolonger vaut aussi réautorisation (reauthorizationRequired) : Graph relit les droits avec le jeton neuf.
  const { statut, c } = await appel("graph", `${graph(e)}/subscriptions/${encodeURIComponent(d.abonnement)}`, d.acces, "PATCH", { expirationDateTime: new Date(d.expire).toISOString() });
  if (statut === 404) return null;
  attendu("Microsoft", statut);
  return { expire: Date.parse(String(c.expirationDateTime ?? "")) || d.expire };
}

export async function cesserOutlook(e: EnvVeille, d: { acces: string; abonnement: string }): Promise<boolean> {
  if (!d.acces || !ABONNEMENT.test(d.abonnement ?? "")) return false;
  const { statut } = await appel("graph", `${graph(e)}/subscriptions/${encodeURIComponent(d.abonnement)}`, d.acces, "DELETE").catch(() => ({ statut: 0 }));
  return (statut >= 200 && statut < 300) || statut === 404;
}

export async function arrivesOutlook(e: EnvVeille, d: { acces: string; depuis: number }): Promise<{ arrivees: Arrivee[] }> {
  if (!d.acces || !Number.isFinite(d.depuis) || d.depuis < 0) throw new Error("demande invalide");
  const q = new URLSearchParams({
    $filter: `receivedDateTime ge ${new Date(d.depuis).toISOString()}`,
    $orderby: "receivedDateTime asc",
    $top: "50",
    $select: "id,receivedDateTime,isDraft",
  });
  const { statut, c } = await appel("graph", `${graph(e)}/me/mailFolders/inbox/messages?${q}`, d.acces, "GET", undefined, { prefer: 'IdType="ImmutableId"' });
  attendu("Microsoft", statut);
  const arrivees: Arrivee[] = [];
  for (const x of (c.value as { id?: string; receivedDateTime?: string; isDraft?: boolean }[] | undefined) ?? []) {
    if (!x.id || x.isDraft || !/^[A-Za-z0-9=+/_-]{1,512}$/.test(x.id)) continue;
    const date = Date.parse(x.receivedDateTime ?? "");
    if (Number.isFinite(date)) arrivees.push({ id: x.id, date });
  }
  return { arrivees };
}

export async function nonLusOutlook(e: EnvVeille, d: { acces: string }): Promise<number> {
  if (!d.acces) throw new Error("demande invalide");
  const { statut, c } = await appel("graph", `${graph(e)}/me/mailFolders/inbox?$select=unreadItemCount`, d.acces);
  attendu("Microsoft", statut);
  const n = Number(c.unreadItemCount);
  if (!Number.isInteger(n) || n < 0) throw new Error("Microsoft non disponible (non lus)");
  return n;
}
