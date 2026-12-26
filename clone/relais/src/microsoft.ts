// Les comptes Microsoft du relais (lot C4.5) : Outlook et son agenda, par Microsoft Graph, sur le modèle de Google.
//
// Les identifiants sont « immuables » (Prefer: IdType="ImmutableId") : un mail archivé, ou un brouillon envoyé, garde le
// même identifiant ; l'instance le désigne toujours par lui. Le journal ne contient que des genres et des nombres.

import { couperExpediteur } from "../../commun/expediteur";
import { type EvenementCree, type EvenementLu, type JetonsGoogle, type MailLu, type MailParti, type PieceJointe, piecesConformes, PORTEES_ECRITURE_MICROSOFT, PORTEES_MICROSOFT, type RechercheMail, SERVICES_MICROSOFT, type ServiceMicrosoft } from "../../commun/relais";

export interface EnvMicrosoft {
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /** L'adresse où Microsoft ramène le titulaire : la console, qui remet le code à la porte. */
  MICROSOFT_RETOUR: string;
  /** L'écran d'accord et l'adresse des jetons (le locataire « common » : comptes d'entreprise et personnels). */
  MICROSOFT_COMPTES_URL: string;
  MICROSOFT_JETONS_URL: string;
  /** Microsoft Graph. */
  MICROSOFT_GRAPH_URL: string;
}

const DELAI = 10_000;
const CORPS_MAX = 20_000;
/** Les accès toujours demandés : l'identité, le jeton de longue durée, l'adresse du compte. */
const BASE = "openid email offline_access User.Read";

function client(e: EnvMicrosoft): { id: string; secret: string } {
  if (!e.MICROSOFT_CLIENT_ID || !e.MICROSOFT_CLIENT_SECRET) throw new Error("Microsoft non disponible");
  return { id: e.MICROSOFT_CLIENT_ID, secret: e.MICROSOFT_CLIENT_SECRET };
}

const graph = (e: EnvMicrosoft) => `${e.MICROSOFT_GRAPH_URL.replace(/\/$/, "")}/v1.0`;
const entetes = (acces: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer ${acces}`,
  prefer: ['IdType="ImmutableId"', 'outlook.body-content-type="text"', ...(extra.prefer ? [extra.prefer] : [])].join(", "),
  ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== "prefer")),
});

/** Un identifiant de Graph : sûr à mettre dans un chemin. */
const ID = /^[A-Za-z0-9=+/_-]{1,512}$/;
const segment = (id: string) => encodeURIComponent(id);

async function lire<T>(url: string, acces: string, extra: Record<string, string> = {}): Promise<T> {
  const r = await fetch(url, { headers: entetes(acces, extra), signal: AbortSignal.timeout(DELAI) }).catch(() => {
    throw new Error("Microsoft non disponible (délai)");
  });
  console.log(JSON.stringify({ relais: "microsoft-lecture", statut: r.status }));
  if (r.status === 401 || r.status === 403) throw new Error("accès refusé par Microsoft");
  if (r.status === 404) throw new Error("introuvable chez Microsoft (404)");
  if (!r.ok) throw new Error(`Microsoft non disponible (${r.status})`);
  return r.json() as Promise<T>;
}

/** Une écriture chez Microsoft : rendue seulement si Microsoft l'a acceptée ; une réponse perdue est « incertaine ». */
async function ecrire<T>(url: string, acces: string, methode: string, corps: unknown): Promise<T | null> {
  const r = await fetch(url, {
    method: methode,
    headers: { ...entetes(acces), "content-type": "application/json" },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(DELAI),
  }).catch(() => {
    throw new Error("incertain : réponse de Microsoft perdue");
  });
  console.log(JSON.stringify({ relais: "microsoft-ecriture", statut: r.status }));
  if (r.status === 401 || r.status === 403) throw new Error("accès refusé par Microsoft");
  if (r.status === 404) throw new Error("introuvable chez Microsoft (404)");
  if (r.status === 409) throw new Error("déjà fait chez Microsoft (409)");
  if (r.status !== 429 && r.status >= 400 && r.status < 500) throw new Error(`demande refusée par Microsoft (${r.status})`);
  if (!r.ok) throw new Error(`Microsoft non disponible (${r.status})`);
  // Envoyer, accepter une invitation : 202, sans corps.
  const texte = await r.text();
  return texte ? (JSON.parse(texte) as T) : null;
}

/** Une adresse seule (« a@b.fr », ou « Nom <a@b.fr> » réduit à l'adresse) ; null pour tout le reste. */
function adresse(v: string): string | null {
  const m = v.trim().match(/^(?:[^<>"@,;:\p{Cc}]*<([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,})>|([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}))$/u);
  return m ? (m[1] ?? m[2]) : null;
}

/** Les accès rendus par Microsoft, sans le préfixe de Graph (« https://graph.microsoft.com/Mail.Read » devient « Mail.Read »). */
const portees = (brut: unknown) =>
  String(brut ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.replace(/^https:\/\/graph\.microsoft\.com\//i, ""));

/** L'identifiant stable du compte, lu dans le jeton d'identité (rendu par Microsoft en réponse directe sur TLS). */
function sujetDe(jetonIdentite: unknown): string {
  try {
    const octets = Uint8Array.from(atob(String(jetonIdentite).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const c = JSON.parse(new TextDecoder().decode(octets)) as { sub?: unknown; tid?: unknown };
    // Le « sub » est propre à l'application et au compte ; avec le locataire, il ne désigne qu'un seul compte.
    const sub = typeof c.sub === "string" && /^[\w-]{1,255}$/.test(c.sub) ? c.sub : "";
    const tid = typeof c.tid === "string" && /^[\w-]{1,64}$/.test(c.tid) ? c.tid : "";
    return sub ? `${tid}:${sub}` : "";
  } catch {
    return "";
  }
}

type Adresse = { emailAddress?: { name?: string; address?: string } };
type Message = {
  id: string;
  conversationId?: string;
  subject?: string;
  from?: Adresse;
  toRecipients?: Adresse[];
  ccRecipients?: Adresse[];
  sentDateTime?: string;
  receivedDateTime?: string;
  isRead?: boolean;
  isDraft?: boolean;
  parentFolderId?: string;
  internetMessageId?: string;
  body?: { contentType?: string; content?: string };
};
const CHAMPS = "id,conversationId,subject,from,toRecipients,ccRecipients,sentDateTime,receivedDateTime,isRead,isDraft,parentFolderId,internetMessageId";

const nomAdresse = (x?: Adresse) => {
  const a = x?.emailAddress?.address ?? "";
  const n = (x?.emailAddress?.name ?? "").replace(/[<>"\\\r\n]/g, " ").trim();
  // Un nom qui contient une adresse va entre guillemets, comme chez Gmail : il ne se lit pas comme celle du champ.
  const nom = n.includes("@") ? `"${n}"` : n;
  return a ? (n && n.toLowerCase() !== a.toLowerCase() ? `${nom} <${a}>` : a) : nom;
};

function versMail(x: Message, envoyes: string | null, avecCorps: boolean, envoye?: boolean): MailLu {
  const sens = envoye ?? (envoyes !== null && x.parentFolderId === envoyes) ? "envoye" : "recu";
  const date = Date.parse((sens === "envoye" ? x.sentDateTime : x.receivedDateTime) ?? x.receivedDateTime ?? "") || Date.now();
  return {
    id: x.id,
    fil: x.conversationId ?? x.id,
    sens,
    de: couperExpediteur(nomAdresse(x.from)),
    a: [...(x.toRecipients ?? []), ...(x.ccRecipients ?? [])].map(nomAdresse).filter(Boolean).join(", ").slice(0, 1000),
    sujet: (x.subject ?? "").slice(0, 300),
    date,
    corps: avecCorps ? (x.body?.content ?? "").replace(/\r\n/g, "\n").slice(0, CORPS_MAX) : "",
    ...(x.internetMessageId ? { messageId: x.internetMessageId.slice(0, 300) } : {}),
  };
}

/** Un terme pour une recherche KQL : sans guillemets ni parenthèses, qui changeraient la recherche. */
const terme = (v: unknown) => String(v ?? "").replace(/["()\r\n{}:\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
/** « from:Jean from:Dupont » : chaque mot dans le champ (« from:Jean Dupont » chercherait « Dupont » partout). */
const champ = (nom: string, v: string | undefined) => (v ? terme(v).split(" ").filter(Boolean).map((x) => `${nom}:${x}`).join(" ") : "");
const chaine = (v: string) => `'${v.replace(/'/g, "''")}'`;

export function lienMicrosoft(env: EnvMicrosoft, d: { service: ServiceMicrosoft; etat: string; defi: string; indice?: string; ecriture?: boolean }): string {
  const { id } = client(env);
  if (!SERVICES_MICROSOFT.includes(d.service)) throw new Error("service inconnu");
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(d.etat) || !/^[A-Za-z0-9_-]{43}$/.test(d.defi)) throw new Error("état ou défi invalide");
  const u = new URL(env.MICROSOFT_COMPTES_URL);
  u.search = new URLSearchParams({
    client_id: id,
    redirect_uri: env.MICROSOFT_RETOUR,
    response_type: "code",
    response_mode: "query",
    // L'écriture s'ajoute à la lecture, par une autorisation de plus : jamais demandée sans le titulaire.
    scope: `${BASE} ${PORTEES_MICROSOFT[d.service]}${d.ecriture ? ` ${PORTEES_ECRITURE_MICROSOFT[d.service]}` : ""}`,
    prompt: "select_account",
    state: d.etat,
    code_challenge: d.defi,
    code_challenge_method: "S256",
    ...(d.indice ? { login_hint: d.indice } : {}),
  }).toString();
  return u.toString();
}

async function jetons(env: EnvMicrosoft, corps: Record<string, string>): Promise<{ statut: number; c: Record<string, unknown> }> {
  const r = await fetch(env.MICROSOFT_JETONS_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(corps),
    signal: AbortSignal.timeout(DELAI),
  });
  return { statut: r.status, c: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}

export async function echangerMicrosoft(env: EnvMicrosoft, d: { code: string; verificateur: string }): Promise<JetonsGoogle> {
  const { id, secret } = client(env);
  if (!d.code || d.code.length > 4000 || !/^[A-Za-z0-9_-]{43,128}$/.test(d.verificateur)) throw new Error("code invalide");
  const { statut, c } = await jetons(env, { code: d.code, client_id: id, client_secret: secret, redirect_uri: env.MICROSOFT_RETOUR, grant_type: "authorization_code", code_verifier: d.verificateur });
  console.log(JSON.stringify({ relais: "microsoft-echange", statut }));
  if (statut !== 200 || typeof c.access_token !== "string") throw new Error("code invalide ou expiré");
  // L'adresse du compte, lue chez Graph : la boîte elle-même, sinon le nom de connexion.
  let courriel = "";
  try {
    const moi = await lire<{ mail?: string | null; userPrincipalName?: string }>(`${graph(env)}/me?$select=mail,userPrincipalName`, c.access_token);
    const v = moi.mail || moi.userPrincipalName || "";
    courriel = adresse(v) ? v.slice(0, 320) : "";
  } catch {
    courriel = "";
  }
  return {
    ...(typeof c.refresh_token === "string" ? { renouvellement: c.refresh_token } : {}),
    acces: c.access_token,
    expire: Date.now() + Math.max(0, Number(c.expires_in) || 0) * 1000,
    portees: portees(c.scope),
    courriel,
    sujet: sujetDe(c.id_token),
  };
}

export async function renouvelerMicrosoft(env: EnvMicrosoft, d: { renouvellement: string; portees: string[] }): Promise<{ acces: string; expire: number; portees: string[]; renouvellement?: string } | null> {
  const { id, secret } = client(env);
  if (!d.renouvellement || d.renouvellement.length > 8000) return null;
  // Les mêmes accès qu'avant (jamais plus) ; à défaut, ceux du premier accord.
  const base = BASE.toLowerCase().split(" ");
  const voulus = [...new Set(d.portees.filter((p) => /^[A-Za-z.]{1,40}$/.test(p) && !base.includes(p.toLowerCase()) && p.toLowerCase() !== "profile"))];
  const { statut, c } = await jetons(env, {
    client_id: id,
    client_secret: secret,
    refresh_token: d.renouvellement,
    grant_type: "refresh_token",
    ...(voulus.length ? { scope: `${BASE} ${voulus.join(" ")}` } : {}),
  });
  console.log(JSON.stringify({ relais: "microsoft-renouvellement", statut }));
  if (statut === 400 && (c.error === "invalid_grant" || c.error === "interaction_required")) return null;
  if (statut !== 200 || typeof c.access_token !== "string") throw new Error("Microsoft non disponible");
  return {
    acces: c.access_token,
    expire: Date.now() + Math.max(0, Number(c.expires_in) || 0) * 1000,
    portees: portees(c.scope),
    // Microsoft rend un nouveau jeton de longue durée : il remplace l'ancien.
    ...(typeof c.refresh_token === "string" ? { renouvellement: c.refresh_token } : {}),
  };
}

/** Les dossiers jamais lus : brouillons, indésirables, corbeille, boîte d'envoi. */
async function ecartesDe(env: EnvMicrosoft, acces: string): Promise<string[]> {
  const l: string[] = [];
  for (const nom of ["drafts", "junkemail", "deleteditems", "outbox"]) {
    const id = await dossier(env, acces, nom);
    if (id) l.push(id);
  }
  return l;
}

/** L'identifiant d'un dossier connu (« sentitems », « drafts ») ; null s'il n'existe pas. */
async function dossier(env: EnvMicrosoft, acces: string, nom: string): Promise<string | null> {
  try {
    return (await lire<{ id?: string }>(`${graph(env)}/me/mailFolders/${nom}?$select=id`, acces)).id ?? null;
  } catch (e) {
    if (/\(404\)/.test((e as Error).message)) return null;
    throw e;
  }
}

export async function lotOutlook(
  env: EnvMicrosoft,
  d: { acces: string; recherche: RechercheMail; page?: string; nombre?: number; corps?: boolean },
): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }> {
  const r = d.recherche;
  if (!d.acces || !r || !["envoyes", "recus", "reception", "tous"].includes(r.dossier)) throw new Error("demande invalide");
  if (r.messageId !== undefined && !/^<[A-Za-z0-9.-]{1,100}@clone\.megga\.ai>$/.test(r.messageId)) throw new Error("demande invalide");
  const base = graph(env);
  const nombre = Math.min(20, Math.max(1, d.nombre ?? 20));
  const avecCorps = d.corps !== false;
  const envoyes = r.dossier === "envoyes" ? null : await dossier(env, d.acces, "sentitems");
  // Comme chez Gmail : jamais les brouillons, les indésirables, la corbeille ni la boîte d'envoi.
  const ecartes = r.dossier === "recus" || r.dossier === "tous" ? await ecartesDe(env, d.acces) : [];
  const champDate = r.dossier === "envoyes" ? "sentDateTime" : "receivedDateTime";
  // Des mots, un expéditeur, un destinataire : une recherche KQL, qui ne se combine pas avec un filtre ; la date et le
  // reste sont alors filtrés ici.
  const kql = [champ("from", r.de), champ("to", r.a), r.mots ? terme(r.mots) : ""].filter(Boolean).join(" ");
  let url: string;
  if (d.page) {
    // La page suivante : une adresse rendue par Graph lui-même, jamais une autre.
    if (!d.page.startsWith(`${base}/me/`) || d.page.length > 4000) throw new Error("demande invalide");
    url = d.page;
  } else {
    const chemin = r.dossier === "envoyes" ? "/me/mailFolders/sentitems/messages" : r.dossier === "reception" ? "/me/mailFolders/inbox/messages" : "/me/messages";
    const q = new URLSearchParams({ $top: String(nombre), $select: avecCorps ? `${CHAMPS},body` : CHAMPS });
    if (kql) q.set("$search", `"${kql}"`);
    else {
      const filtre = [
        r.depuis ? `${champDate} ge ${new Date(r.depuis).toISOString()}` : "",
        r.nonLus ? "isRead eq false" : "",
        r.messageId ? `internetMessageId eq ${chaine(r.messageId)}` : "",
      ].filter(Boolean);
      if (filtre.length) q.set("$filter", filtre.join(" and "));
      // Le tri seulement sur la date déjà filtrée (Graph refuse un tri sur un autre champ que le premier du filtre).
      if (!filtre.length || r.depuis) q.set("$orderby", `${champDate} desc`);
      // Le compte seulement d'un seul dossier : dans toute la boîte, il compterait aussi les envoyés.
      if (r.dossier === "envoyes" || r.dossier === "reception") q.set("$count", "true");
    }
    url = `${base}${chemin}?${q}`;
  }
  const liste = await lire<{ value?: Message[]; "@odata.nextLink"?: string; "@odata.count"?: number }>(url, d.acces);
  const mails: MailLu[] = [];
  for (const x of liste.value ?? []) {
    if (x.isDraft || (x.parentFolderId && ecartes.includes(x.parentFolderId))) continue;
    if (r.dossier === "recus" && envoyes && x.parentFolderId === envoyes) continue;
    if (kql) {
      const date = Date.parse((r.dossier === "envoyes" ? x.sentDateTime : x.receivedDateTime) ?? "");
      if (r.depuis && !(date >= r.depuis)) continue;
      if (r.nonLus && x.isRead !== false) continue;
      if (r.messageId && x.internetMessageId !== r.messageId) continue;
    }
    mails.push(versMail(x, envoyes, avecCorps, r.dossier === "envoyes" ? true : undefined));
  }
  const suivante = liste["@odata.nextLink"];
  return {
    mails,
    suivante: typeof suivante === "string" && suivante.startsWith(`${base}/me/`) ? suivante : null,
    estimation: Number(liste["@odata.count"]) || mails.length,
  };
}

export async function mailOutlook(env: EnvMicrosoft, d: { acces: string; id: string }): Promise<MailLu | null> {
  if (!d.acces || !ID.test(d.id)) throw new Error("demande invalide");
  try {
    const envoyes = await dossier(env, d.acces, "sentitems");
    const x = await lire<Message>(`${graph(env)}/me/messages/${segment(d.id)}?$select=${CHAMPS},body`, d.acces);
    return versMail(x, envoyes, true);
  } catch (e) {
    if (/\(404\)/.test((e as Error).message)) return null;
    throw e;
  }
}

export async function filOutlook(env: EnvMicrosoft, d: { acces: string; fil: string }): Promise<MailLu[]> {
  if (!d.acces || !ID.test(d.fil)) throw new Error("demande invalide");
  const envoyes = await dossier(env, d.acces, "sentitems");
  const ecartes = await ecartesDe(env, d.acces);
  const q = new URLSearchParams({ $filter: `conversationId eq ${chaine(d.fil)}`, $top: "50", $select: `${CHAMPS},body` });
  const r = await lire<{ value?: Message[] }>(`${graph(env)}/me/messages?${q}`, d.acces);
  // Dans l'ordre, sans les brouillons, les indésirables ni la corbeille ; les vingt derniers.
  return (r.value ?? [])
    .filter((x) => !x.isDraft && !(x.parentFolderId && ecartes.includes(x.parentFolderId)))
    .map((x) => versMail(x, envoyes, true))
    .sort((a, b) => a.date - b.date)
    .slice(-20);
}

type Evenement = {
  id: string;
  subject?: string;
  isAllDay?: boolean;
  isOrganizer?: boolean;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  attendees?: { emailAddress?: { address?: string } }[];
  responseStatus?: { response?: string };
  webLink?: string;
};
const REPONSES: Record<string, string> = { accepted: "accepted", declined: "declined", tentativelyAccepted: "tentative", notResponded: "needsAction", none: "needsAction" };
/** Une heure de Graph (en UTC, sans fuseau : « 2026-11-24T09:00:00.0000000 ») ; un jour entier, sa date. */
const heure = (v: string | undefined, jour: boolean) => {
  if (!v) return "";
  if (jour) return v.slice(0, 10);
  const t = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(v) ? v : `${v}Z`);
  return Number.isNaN(t) ? "" : new Date(t).toISOString();
};
const lienAgenda = (v: unknown) => (typeof v === "string" && /^https:\/\/outlook\.(live|office|office365)\.com\//.test(v) ? v : null);

export async function lotAgendaMicrosoft(env: EnvMicrosoft, d: { acces: string; depuis: string; jusqua: string; page?: string; moi?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }> {
  if (!d.acces || Number.isNaN(Date.parse(d.depuis)) || Number.isNaN(Date.parse(d.jusqua))) throw new Error("demande invalide");
  const base = graph(env);
  let url: string;
  if (d.page) {
    if (!d.page.startsWith(`${base}/me/`) || d.page.length > 4000) throw new Error("demande invalide");
    url = d.page;
  } else {
    // Une période bornée des deux côtés : une réunion répétée se déroule en occurrences, sans fin.
    const q = new URLSearchParams({
      startDateTime: new Date(d.depuis).toISOString(),
      endDateTime: new Date(d.jusqua).toISOString(),
      $top: "100",
      $orderby: "start/dateTime",
      $select: "id,subject,isAllDay,isOrganizer,start,end,attendees,responseStatus",
    });
    url = `${base}/me/calendarView?${q}`;
  }
  const moi = (d.moi ?? "").toLowerCase();
  const r = await lire<{ value?: Evenement[]; "@odata.nextLink"?: string }>(url, d.acces, { prefer: 'outlook.timezone="UTC"' });
  return {
    evenements: (r.value ?? []).map((e) => {
      const reponse = e.isOrganizer ? undefined : REPONSES[e.responseStatus?.response ?? "none"];
      return {
        id: e.id,
        titre: (e.subject ?? "").slice(0, 300),
        debut: heure(e.start?.dateTime, !!e.isAllDay),
        fin: heure(e.end?.dateTime, !!e.isAllDay),
        // Les invités, sans le titulaire lui-même.
        avec: (e.attendees ?? []).map((a) => a.emailAddress?.address ?? "").filter((a) => a && a.toLowerCase() !== moi).slice(0, 50),
        ...(reponse ? { reponse } : {}),
      };
    }),
    suivante: typeof r["@odata.nextLink"] === "string" && r["@odata.nextLink"].startsWith(`${base}/me/`) ? r["@odata.nextLink"] : null,
  };
}

/**
 * Graph joint d'un seul appel une pièce « de moins de 3 Mo » et refuse un appel de plus de 4 Mo ; une session de téléversement
 * refuse une pièce de moins de 3 Mo (ErrorAttachmentSizeShouldNotBeLessThanMinimumSize). Le seuil porte sur l'appel tel qu'il
 * part, la pièce en base64 dans son enveloppe : 4 000 000 octets au plus, sous 4 Mo qu'on les compte en Mo ou en Mio.
 */
const APPEL_DIRECT = 4_000_000;
/** Le minimum d'une session compté au plus large (3 Mio) : une pièce plus petite que Graph y refuse repart d'un seul appel. */
const MINIMUM_SESSION = 3 * 1024 * 1024;
/** Une tranche du téléversement : un multiple de 320 Kio, sous 4 Mio, comme Graph le demande. */
const TRANCHE = 9 * 320 * 1024;

function base64(octets: Uint8Array): string {
  let b = "";
  for (let i = 0; i < octets.length; i += 0x8000) b += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(b);
}

/** L'adresse de téléversement rendue par Graph : chez Microsoft seulement (Outlook, ou Graph lui-même), en HTTPS. */
function televersementPermis(v: unknown, base: string): v is string {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && (u.host === new URL(base).host || /^outlook\.(office|office365)\.com$/.test(u.host));
  } catch {
    return false;
  }
}

/**
 * Les pièces jointes d'un brouillon (sous-lot W4) : d'un seul appel jusqu'à APPEL_DIRECT, au-delà par une session de
 * téléversement, tranche par tranche (l'adresse rendue par Graph porte son propre accès : jamais le jeton du titulaire). Un
 * brouillon repris d'un essai d'avant garde les pièces déjà jointes, comptées par leur nom : aucune n'est jointe deux fois.
 */
async function joindre(base: string, acces: string, id: string, pieces: PieceJointe[], repris: boolean): Promise<void> {
  const deja = new Map<string, number>();
  if (repris)
    for (const x of (await lire<{ value?: { name?: unknown }[] }>(`${base}/me/messages/${segment(id)}/attachments?$select=name`, acces)).value ?? [])
      if (typeof x.name === "string") deja.set(x.name, (deja.get(x.name) ?? 0) + 1);
  for (const p of pieces) {
    const n = deja.get(p.nom) ?? 0;
    if (n > 0) {
      deja.set(p.nom, n - 1);
      continue;
    }
    const directe = { "@odata.type": "#microsoft.graph.fileAttachment", name: p.nom, contentType: p.type, contentBytes: base64(p.octets) };
    const joindreDirect = () => ecrire(`${base}/me/messages/${segment(id)}/attachments`, acces, "POST", directe);
    if (new TextEncoder().encode(JSON.stringify(directe)).length <= APPEL_DIRECT) {
      await joindreDirect();
      continue;
    }
    let session: { uploadUrl?: unknown } | null;
    try {
      session = await ecrire<{ uploadUrl?: unknown }>(`${base}/me/messages/${segment(id)}/attachments/createUploadSession`, acces, "POST", {
        AttachmentItem: { attachmentType: "file", name: p.nom, size: p.octets.length, contentType: p.type },
      });
    } catch (x) {
      // Entre 3 Mo et 3 Mio, Graph peut compter son minimum en Mio : la pièce part alors d'un seul appel, sous 4 Mio.
      if (p.octets.length < MINIMUM_SESSION && (x as Error).message === "demande refusée par Microsoft (400)") {
        await joindreDirect();
        continue;
      }
      throw x;
    }
    if (!televersementPermis(session?.uploadUrl, base)) throw new Error("Microsoft n'a pas confirmé la pièce jointe");
    for (let i = 0; i < p.octets.length; i += TRANCHE) {
      const tranche = p.octets.subarray(i, Math.min(i + TRANCHE, p.octets.length));
      const r = await fetch(session.uploadUrl as string, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream", "content-range": `bytes ${i}-${i + tranche.length - 1}/${p.octets.length}` },
        body: tranche,
        signal: AbortSignal.timeout(60_000),
      }).catch(() => {
        throw new Error("Microsoft non disponible (délai)");
      });
      console.log(JSON.stringify({ relais: "microsoft-televersement", statut: r.status }));
      if (!r.ok) throw new Error(`Microsoft non disponible (${r.status})`);
    }
  }
}

export async function envoyerOutlook(env: EnvMicrosoft, d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }): Promise<MailParti> {
  const a = adresse(d.a ?? "");
  if (!d.acces || !a || d.sujet.length > 500 || d.corps.length > 50_000 || !/^<[A-Za-z0-9.-]{1,100}@clone\.megga\.ai>$/.test(d.messageId)) throw new Error("demande invalide");
  if (d.pieces !== undefined && !piecesConformes(d.pieces)) throw new Error("demande invalide");
  if (d.enReponseA !== undefined && !ID.test(d.enReponseA)) throw new Error("demande invalide");
  const base = graph(env);
  // Un brouillon d'abord (une réponse reste dans son fil, d'après le mail lu chez Microsoft, jamais donné par un modèle),
  // portant notre identifiant de message : un nouvel essai vérifie chez Microsoft qu'il n'est pas déjà parti.
  const contenu = {
    subject: d.sujet.replace(/[\r\n\u2028\u2029]+/g, " ").trim(),
    body: { contentType: "Text", content: d.corps },
    toRecipients: [{ emailAddress: { address: a } }],
  };
  // Un essai d'avant a pu laisser son brouillon, déjà à notre identifiant : il est repris, jamais doublé (sinon le
  // titulaire trouverait dans ses brouillons un second exemplaire, prêt à partir).
  const q = new URLSearchParams({ $filter: `internetMessageId eq ${chaine(d.messageId)}`, $top: "1", $select: "id,conversationId,isDraft" });
  const deja = (await lire<{ value?: Message[] }>(`${base}/me/mailFolders/drafts/messages?${q}`, d.acces)).value?.find((x) => x.isDraft !== false && ID.test(x.id));
  let brouillon: Message | null = deja ?? null;
  if (!brouillon) {
    brouillon = d.enReponseA
      ? await ecrire<Message>(`${base}/me/messages/${segment(d.enReponseA)}/createReply`, d.acces, "POST", {})
      : await ecrire<Message>(`${base}/me/messages`, d.acces, "POST", contenu);
  }
  if (!brouillon || typeof brouillon.id !== "string" || !ID.test(brouillon.id)) throw new Error("Microsoft n'a pas confirmé le brouillon");
  // Notre identifiant posé tout de suite sur un brouillon neuf, avant les pièces : si l'une échoue, le nouvel essai le
  // retrouve et le reprend, sans en créer un second.
  const id = brouillon.id;
  try {
    if (!deja) await ecrire<Message>(`${base}/me/messages/${segment(id)}`, d.acces, "PATCH", { ...(d.enReponseA ? contenu : {}), internetMessageId: d.messageId });
    // Les pièces jointes (sous-lot W4), avant l'envoi : un mail ne part jamais sans elles.
    if (d.pieces?.length) await joindre(base, d.acces, id, d.pieces, !!deja);
    // Un brouillon repris : son contenu remis tel que cet essai l'envoie.
    if (deja) await ecrire<Message>(`${base}/me/messages/${segment(id)}`, d.acces, "PATCH", { ...contenu, internetMessageId: d.messageId });
    await ecrire(`${base}/me/messages/${segment(id)}/send`, d.acces, "POST", undefined);
  } catch (x) {
    // Un échec définitif (un refus de Microsoft) : le clone ne réessaiera pas. Le brouillon, créé par cet essai ou repris par
    // notre identifiant de message (donc le nôtre aussi), ne reste pas chez le titulaire avec son texte et une partie des
    // pièces, prêt à partir. Une panne de la suppression ne change pas l'issue. Une panne passagère, un délai : il reste,
    // le nouvel essai le reprend.
    if (/refusée? par Microsoft|invalide/.test((x as Error).message))
      await ecrire(`${base}/me/messages/${segment(id)}`, d.acces, "DELETE", undefined).catch(() => undefined);
    throw x;
  }
  // L'identifiant immuable du brouillon reste celui du mail parti, rangé dans les envoyés.
  return { id, fil: brouillon.conversationId ?? brouillon.id };
}

async function existe(f: () => Promise<unknown>): Promise<boolean> {
  try {
    await f();
    return true;
  } catch (x) {
    if (/\(404\)/.test((x as Error).message)) return false;
    throw x;
  }
}

export async function archiverOutlook(env: EnvMicrosoft, d: { acces: string; id: string }): Promise<boolean> {
  if (!d.acces || !ID.test(d.id)) throw new Error("demande invalide");
  return existe(async () => {
    const r = await ecrire<Message>(`${graph(env)}/me/messages/${segment(d.id)}/move`, d.acces, "POST", { destinationId: "archive" });
    if (r?.id !== d.id) throw new Error("Microsoft n'a pas confirmé l'archivage");
  });
}

export async function etiqueterOutlook(env: EnvMicrosoft, d: { acces: string; id: string; etiquette: string }): Promise<boolean> {
  const nom = (d.etiquette ?? "").replace(/[\r\n\t,;]+/g, " ").trim();
  if (!d.acces || !ID.test(d.id) || !nom || nom.length > 100) throw new Error("demande invalide");
  const url = `${graph(env)}/me/messages/${segment(d.id)}`;
  return existe(async () => {
    // Les catégories d'Outlook : celles du mail gardées, la nouvelle ajoutée (par son nom, sans tenir compte des majuscules).
    const x = await lire<{ categories?: string[] }>(`${url}?$select=categories`, d.acces);
    const avant = x.categories ?? [];
    if (avant.some((c) => c.toLowerCase() === nom.toLowerCase())) return;
    const r = await ecrire<{ categories?: string[] }>(url, d.acces, "PATCH", { categories: [...avant, nom].slice(0, 25) });
    if (!(r?.categories ?? []).some((c) => c.toLowerCase() === nom.toLowerCase())) throw new Error("Microsoft n'a pas confirmé la catégorie");
  });
}

const FUSEAU = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;
/**
 * Une heure pour Graph : avec son décalage (« Z », « +01:00 »), convertie en UTC ; sans, une heure locale dans le fuseau du
 * titulaire, comme chez Google (jamais lue en UTC par erreur).
 */
const heureGraph = (v: string, fuseau: string) =>
  /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(v.trim())
    ? { dateTime: new Date(v).toISOString().replace(/Z$/, ""), timeZone: "UTC" }
    : { dateTime: v.trim().slice(0, 19), timeZone: fuseau };

export async function creerEvenementMicrosoft(env: EnvMicrosoft, d: { acces: string; id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }): Promise<EvenementCree> {
  // L'identifiant choisi par le clone devient l'identifiant de transaction : un second essai n'est pas créé deux fois.
  if (!/^[a-v0-9]{5,1024}$/.test(d.id ?? "")) throw new Error("demande invalide");
  const avec = d.avec.map(adresse);
  if (!d.acces || !d.titre || d.titre.length > 300 || Number.isNaN(Date.parse(d.debut)) || Number.isNaN(Date.parse(d.fin)) || avec.length > 50 || avec.some((x) => !x))
    throw new Error("demande invalide");
  if (!FUSEAU.test(d.fuseau)) throw new Error("demande invalide");
  // Avec des invités, Microsoft leur envoie l'invitation ; sans, rien ne part.
  const r = await ecrire<Evenement>(`${graph(env)}/me/events`, d.acces, "POST", {
    subject: d.titre,
    start: heureGraph(d.debut, d.fuseau),
    end: heureGraph(d.fin, d.fuseau),
    transactionId: d.id,
    ...(avec.length ? { attendees: avec.map((address) => ({ emailAddress: { address }, type: "required" })) } : {}),
  }).catch(async (x) => {
    if (!/\(409\)/.test((x as Error).message)) throw x;
    // Déjà créé à un essai d'avant : l'événement retrouvé par son identifiant de transaction. Introuvable ainsi : jamais
    // « échec » pour un événement qui existe peut-être, « incertain ».
    const q = new URLSearchParams({ $filter: `transactionId eq ${chaine(d.id)}`, $top: "1", $select: "id,webLink" });
    const trouve = await lire<{ value?: Evenement[] }>(`${graph(env)}/me/events?${q}`, d.acces).catch(() => null);
    if (!trouve?.value?.[0]) throw new Error("incertain : événement peut-être déjà créé chez Microsoft");
    return trouve.value[0];
  });
  if (!r || typeof r.id !== "string" || !ID.test(r.id)) throw new Error("Microsoft n'a pas confirmé l'événement");
  return { id: r.id, lien: lienAgenda(r.webLink) };
}

export async function modifierEvenementMicrosoft(env: EnvMicrosoft, d: { acces: string; id: string; titre?: string; debut?: string; fin?: string; fuseau: string }): Promise<EvenementCree> {
  if (!d.acces || !ID.test(d.id) || !FUSEAU.test(d.fuseau)) throw new Error("demande invalide");
  if (d.titre !== undefined && (!d.titre || d.titre.length > 300)) throw new Error("demande invalide");
  if ((d.debut !== undefined && Number.isNaN(Date.parse(d.debut))) || (d.fin !== undefined && Number.isNaN(Date.parse(d.fin)))) throw new Error("demande invalide");
  const changes = {
    ...(d.titre !== undefined ? { subject: d.titre } : {}),
    // Une heure donnée à un événement d'une journée entière : il n'est plus d'une journée entière.
    ...(d.debut !== undefined || d.fin !== undefined ? { isAllDay: false } : {}),
    ...(d.debut !== undefined ? { start: heureGraph(d.debut, d.fuseau) } : {}),
    ...(d.fin !== undefined ? { end: heureGraph(d.fin, d.fuseau) } : {}),
  };
  if (!Object.keys(changes).length) throw new Error("demande invalide");
  // Seulement un événement que le titulaire organise : Outlook n'a pas d'invités qui modifient l'événement d'un autre.
  const url = `${graph(env)}/me/events/${segment(d.id)}`;
  const ev = await lire<Evenement>(`${url}?$select=id,isOrganizer`, d.acces);
  if (ev.isOrganizer !== true) throw new Error("demande refusée : l'événement est organisé par un autre");
  const r = await ecrire<Evenement>(url, d.acces, "PATCH", changes);
  if (r?.id !== d.id) throw new Error("Microsoft n'a pas confirmé l'événement");
  return { id: r.id, lien: lienAgenda(r.webLink) };
}

export async function repondreInvitationMicrosoft(env: EnvMicrosoft, d: { acces: string; id: string; reponse: "accepted" | "declined" | "tentative" }): Promise<EvenementCree> {
  if (!d.acces || !ID.test(d.id) || !["accepted", "declined", "tentative"].includes(d.reponse)) throw new Error("demande invalide");
  const url = `${graph(env)}/me/events/${segment(d.id)}`;
  const ev = await lire<Evenement & { responseRequested?: boolean }>(`${url}?$select=id,isOrganizer,responseStatus,responseRequested,webLink`, d.acces);
  if (ev.isOrganizer === true) throw new Error("demande refusée : vous organisez cet événement");
  if (!ev.responseStatus || ev.responseStatus.response === "organizer") throw new Error("demande refusée : le titulaire n'est pas invité");
  const action = d.reponse === "accepted" ? "accept" : d.reponse === "declined" ? "decline" : "tentativelyAccept";
  // L'organisateur est prévenu de la réponse, sauf s'il n'en demande pas.
  await ecrire(`${url}/${action}`, d.acces, "POST", { sendResponse: ev.responseRequested !== false });
  return { id: ev.id, lien: lienAgenda(ev.webLink) };
}
