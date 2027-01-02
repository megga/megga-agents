// Le relais des connecteurs (docs/clone-agent/12 et 09) : la seule sortie réseau vers les services des titulaires.
//
// Un Worker à part, sans adresse publique : on ne l'atteint que par une liaison de service, depuis l'instance du
// titulaire. Il détient seul les clés de MEGGA chez Google (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET) et chez Microsoft
// (MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, lot C4.5, microsoft.ts), ne garde rien, et ne parle qu'aux adresses de
// ces deux fournisseurs, aux serveurs d'outils du catalogue et aux Workers d'applications à clé (sous-lot 26.4). Son
// journal ne contient que des genres et des nombres, jamais un jeton, une clé, un code ni une adresse de courriel.
//
// Une seconde entrée, à part, sert les entreprises (plan 26.E, E3 ; entreprises.ts) : seul leur Worker la relie, et ses adresses
// viennent d'une autre liste fermée. Aucune des deux n'expose les méthodes de l'autre.

import { WorkerEntrypoint } from "cloudflare:workers";
import { type AppelSigne, type CanalMeta, type EvenementCree, type EvenementLu, type JetonsGoogle, type MailLu, type MailParti, MARQUE_ENTREPRISES, type PieceJointe, piecesConformes, PORTEES, PORTEES_ECRITURE, type RechercheMail, type RelaisEntreprisesRpc, type RelaisRpc, SERVICES_GOOGLE, type ServiceGoogle, type ServiceMicrosoft } from "../../commun/relais";
import * as mcp from "./mcp";
import * as oauth from "./oauth-outils";
import * as composio from "./composio";
import * as ms from "./microsoft";
import * as applications from "./applications";
import * as entreprises from "./entreprises";
import type { Cle, DepotFichier } from "../../commun/applications";
import { couperExpediteur } from "../../commun/expediteur";
import type { ConfigOAuth } from "../../commun/tiers";
import { journalAppel } from "./journal";

export interface EnvRelais extends ms.EnvMicrosoft, oauth.EnvOutils, composio.EnvComposio, applications.EnvApplications, entreprises.EnvEntreprises {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** L'adresse où Google ramène le titulaire : la console (app.megga.ai), qui remet le code à la porte. */
  GOOGLE_RETOUR: string;
  /** L'écran de consentement et l'adresse des jetons : ceux de Google, sauf dans les essais. */
  GOOGLE_COMPTES_URL: string;
  GOOGLE_JETONS_URL: string;
  /** Les API de Gmail et de l'agenda : celles de Google, sauf dans les essais. */
  GOOGLE_GMAIL_URL: string;
  GOOGLE_AGENDA_URL: string;
}

/** Le corps d'un mail, en texte : la partie texte, sinon la partie HTML sans ses balises ; borné. */
const CORPS_MAX = 20_000;
type Partie = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; attachmentId?: string }; parts?: Partie[] };

/** Les octets 0x80 à 0x9F de windows-1252 (le reste est celui de l'ISO-8859-1). */
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

/** Des octets en texte, selon le jeu de caractères de la partie (Gmail rend les octets d'origine) ; UTF-8 sinon. */
function decoderOctets(octets: Uint8Array, jeu: string): string {
  const j = jeu.toLowerCase().replace(/["']/g, "").trim();
  if (/^(iso-?8859-1|latin-?1|windows-1252|cp1252|us-ascii|ascii)$/.test(j))
    return Array.from(octets, (o) => (o >= 0x80 && o <= 0x9f ? CP1252[o - 0x80] : String.fromCharCode(o))).join("");
  if (j && !/^utf-?8$/.test(j)) {
    try {
      return new TextDecoder(j).decode(octets);
    } catch {
      // Un jeu inconnu ici : UTF-8, au mieux.
    }
  }
  return new TextDecoder().decode(octets);
}

function decoder64(b: string, jeu = "utf-8"): string {
  const octets = Uint8Array.from(atob(b.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return decoderOctets(octets, jeu);
}

const ENTITES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»",
  hellip: "…", ndash: "-", mdash: "-", euro: "€", eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", ccedil: "ç",
  icirc: "î", iuml: "ï", ocirc: "ô", ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ", Eacute: "É", Egrave: "È", Agrave: "À", Ccedil: "Ç",
};

/** Le texte d'une page HTML : sans scripts ni styles ni balises, ses entités décodées. */
function texteHtml(h: string): string {
  return h
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/tr>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, x) => String.fromCodePoint(Math.min(Number.parseInt(x, 16), 0x10ffff)))
    .replace(/&#(\d{1,7});/g, (_, x) => String.fromCodePoint(Math.min(Number(x), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (t, x) => ENTITES[x] ?? t)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function corpsDe(p: Partie | undefined): string {
  const toutes: Partie[] = [];
  const parcourir = (x: Partie | undefined) => {
    if (!x) return;
    toutes.push(x);
    for (const y of x.parts ?? []) parcourir(y);
  };
  parcourir(p);
  const entete = (x: Partie, nom: string) => x.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? "";
  // Une pièce jointe (un nom de fichier, ou « attachment ») n'est jamais le corps, même en texte.
  const corps = toutes.filter((x) => x.body?.data && !x.filename && !/^\s*attachment/i.test(entete(x, "content-disposition")));
  const jeu = (x: Partie) => /charset\s*=\s*"?([^";\s]+)/i.exec(entete(x, "content-type"))?.[1] ?? "utf-8";
  const texte = corps.find((x) => x.mimeType === "text/plain");
  if (texte?.body?.data) return decoder64(texte.body.data, jeu(texte)).slice(0, CORPS_MAX);
  const html = corps.find((x) => x.mimeType === "text/html");
  if (html?.body?.data) return texteHtml(decoder64(html.body.data, jeu(html))).slice(0, CORPS_MAX);
  return "";
}

async function lireApi<T>(url: string, acces: string): Promise<T> {
  const r = await fetch(url, { headers: { authorization: `Bearer ${acces}` }, signal: AbortSignal.timeout(DELAI) }).catch(() => {
    throw new Error("Google non disponible (délai)");
  });
  console.log(JSON.stringify({ relais: "google-lecture", statut: r.status }));
  if (r.status === 401) throw new Error("accès refusé par Google");
  if (r.status === 404) throw new Error("introuvable chez Google (404)");
  if (!r.ok) throw new Error(`Google non disponible (${r.status})`);
  return r.json() as Promise<T>;
}

const DELAI = 10_000;

/** Une écriture chez Google (lot C4.2) : son statut au journal, jamais son contenu ; rendue seulement si Google l'a acceptée. */
async function ecrireApi<T>(url: string, acces: string, methode: string, corps: unknown, brut?: { type: string; delai: number }): Promise<T> {
  // Une réponse qui ne vient pas : Google a pu faire l'écriture. Jamais « rien n'est fait » : « incertain ».
  // `brut` : un corps déjà formé (un mail avec ses pièces jointes, sous-lot W4), envoyé tel quel avec son type et son délai.
  const r = await fetch(url, {
    method: methode,
    headers: { authorization: `Bearer ${acces}`, "content-type": brut ? brut.type : "application/json" },
    body: brut ? (corps as string) : JSON.stringify(corps),
    signal: AbortSignal.timeout(brut ? brut.delai : DELAI),
  }).catch(() => {
    throw new Error("incertain : réponse de Google perdue");
  });
  console.log(JSON.stringify({ relais: "google-ecriture", statut: r.status }));
  if (r.status === 401 || r.status === 403) throw new Error("accès refusé par Google");
  if (r.status === 404) throw new Error("introuvable chez Google (404)");
  if (r.status === 409) throw new Error("déjà fait chez Google (409)");
  // Trop de demandes : une panne passagère. Un autre refus (une demande que Google n'accepte pas) : définitif.
  if (r.status !== 429 && r.status >= 400 && r.status < 500) throw new Error(`demande refusée par Google (${r.status})`);
  if (!r.ok) throw new Error(`Google non disponible (${r.status})`);
  return r.json() as Promise<T>;
}

/** Une adresse seule (« a@b.fr », ou « Nom <a@b.fr> » réduit à l'adresse) ; null pour tout le reste. */
function adresse(v: string): string | null {
  const m = v.trim().match(/^(?:[^<>"@,;:\p{Cc}]*<([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,})>|([\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}))$/u);
  return m ? (m[1] ?? m[2]) : null;
}

/** Un en-tête MIME : jamais un retour à la ligne (une injection d'en-tête), encodé en UTF-8 s'il n'est pas en ASCII. */
function entete(v: string): string {
  const net = v.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  return /^[\x20-\x7e]*$/.test(net) ? net : `=?UTF-8?B?${base64(new TextEncoder().encode(net))}?=`;
}

function base64(octets: Uint8Array): string {
  // Par tranches : une pièce jointe de 10 Mio ne se lit pas octet par octet.
  let b = "";
  for (let i = 0; i < octets.length; i += 0x8000) b += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(b);
}

/** Des octets en base64, en lignes de 76 signes (MIME). */
const base64Lignes = (octets: Uint8Array) => base64(octets).replace(/.{76}/g, "$&\r\n");

/** Un nom de fichier dans un paramètre MIME (RFC 2231) : en UTF-8, chaque signe hors de la liste sûre encodé. */
const nomRfc2231 = (nom: string) => encodeURIComponent(nom).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Le corps MIME d'un mail avec ses pièces jointes (sous-lot W4) : le texte, puis chaque pièce en base64, sous une frontière
 * tirée au hasard (aucun contenu ne la reprend : tout y est en base64). Le nom de la pièce passe par entete (jamais un retour
 * à la ligne) et par la forme de la RFC 2231 ; son type est l'un des quatre permis.
 */
export function corpsMime(texte: string, pieces: PieceJointe[]): { type: string; corps: string } {
  const frontiere = `megga-${crypto.randomUUID()}`;
  const parties = [
    ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64Lignes(new TextEncoder().encode(texte.replace(/\r?\n/g, "\r\n")))].join("\r\n"),
    ...pieces.map((p) => {
      const nom = entete(p.nom).replace(/["\\]/g, "_");
      return [
        `Content-Type: ${p.type}; name="${nom}"`,
        `Content-Disposition: attachment; filename="${nom}"; filename*=UTF-8''${nomRfc2231(p.nom)}`,
        "Content-Transfer-Encoding: base64",
        "",
        base64Lignes(p.octets),
      ].join("\r\n");
    }),
  ];
  return { type: `multipart/mixed; boundary="${frontiere}"`, corps: `${parties.map((x) => `--${frontiere}\r\n${x}`).join("\r\n")}\r\n--${frontiere}--\r\n` };
}

const base64url = (t: string) => base64(new TextEncoder().encode(t)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function lire(e: EnvRelais): { id: string; secret: string } {
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) throw new Error("Google non disponible");
  return { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET };
}

/**
 * Le compte du jeton d'identité : son identifiant stable et son adresse vérifiée. Il vient de Google, en réponse directe
 * sur TLS : sa signature n'a pas à être revérifiée. Illisible : ni l'un ni l'autre, et l'instance refuse le branchement.
 */
function identiteDe(jetonIdentite: unknown): { sujet: string; courriel: string } {
  try {
    // Le corps du jeton est de l'UTF-8 en base64url : une adresse accentuée reste juste.
    const octets = Uint8Array.from(atob(String(jetonIdentite).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const corps = JSON.parse(new TextDecoder().decode(octets)) as { sub?: unknown; email?: unknown; email_verified?: unknown };
    const sujet = typeof corps.sub === "string" && /^[\w-]{1,255}$/.test(corps.sub) ? corps.sub : "";
    const courriel = typeof corps.email === "string" && corps.email_verified === true ? corps.email.slice(0, 320) : "";
    return { sujet, courriel };
  } catch {
    return { sujet: "", courriel: "" };
  }
}

type Message = { id: string; threadId: string; labelIds?: string[]; internalDate?: string; payload?: Partie & { headers?: { name: string; value: string }[] } };

/** Un mail lu chez Gmail : ses en-têtes, et son corps en texte si on le demande (sinon rien d'autre ne passe). */
async function lireMessage(base: string, acces: string, id: string, avecCorps: boolean): Promise<MailLu> {
  const format = avecCorps ? "format=full" : "format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Message-ID";
  return versMail(await lireApi<Message>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(id)}?${format}`, acces), avecCorps);
}

/** Un message déjà lu (dans un fil), mis au format d'un mail lu. */
function versMail(x: Message, avecCorps: boolean): MailLu {
  const entete = (nom: string) => x.payload?.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? "";
  const messageId = entete("message-id").trim().slice(0, 300);
  return {
    id: x.id,
    fil: x.threadId,
    sens: x.labelIds?.includes("SENT") ? "envoye" : "recu",
    de: couperExpediteur(entete("from")),
    a: [entete("to"), entete("cc")].filter(Boolean).join(", ").slice(0, 1000),
    sujet: entete("subject").slice(0, 300),
    date: Number(x.internalDate) || Date.now(),
    corps: avecCorps ? corpsDe(x.payload) : "",
    ...(messageId ? { messageId } : {}),
  };
}

export class Relais extends WorkerEntrypoint<EnvRelais> implements RelaisRpc {
  async filGmail(d: { acces: string; fil: string }): Promise<MailLu[]> {
    if (!d.acces || !/^[A-Za-z0-9_-]{1,100}$/.test(d.fil)) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    let r: { messages?: Message[] };
    try {
      r = await lireApi<{ messages?: Message[] }>(`${base}/gmail/v1/users/me/threads/${encodeURIComponent(d.fil)}?format=full`, d.acces);
    } catch (e) {
      // Un fil supprimé entre-temps : il n'a plus de mail.
      if (e instanceof Error && /\(404\)/.test(e.message)) return [];
      throw e;
    }
    // Les vingt derniers : la réponse la plus récente et ce qui la précède.
    return (r.messages ?? []).slice(-20).map((x) => versMail(x, true));
  }

  async mailGmail(d: { acces: string; id: string }): Promise<MailLu | null> {
    if (!d.acces || !/^[A-Za-z0-9_-]{1,100}$/.test(d.id)) throw new Error("demande invalide");
    try {
      return await lireMessage(this.env.GOOGLE_GMAIL_URL.replace(/\/$/, ""), d.acces, d.id, true);
    } catch (e) {
      // Un mail supprimé entre-temps : il n'existe plus.
      if (e instanceof Error && /\(404\)/.test(e.message)) return null;
      throw e;
    }
  }

  async lienGoogle(d: { service: ServiceGoogle; etat: string; defi: string; indice?: string; ecriture?: boolean }): Promise<string> {
    const { id } = lire(this.env);
    if (!SERVICES_GOOGLE.includes(d.service)) throw new Error("service inconnu");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(d.etat) || !/^[A-Za-z0-9_-]{43}$/.test(d.defi)) throw new Error("état ou défi invalide");
    const u = new URL(this.env.GOOGLE_COMPTES_URL);
    u.search = new URLSearchParams({
      client_id: id,
      redirect_uri: this.env.GOOGLE_RETOUR,
      response_type: "code",
      // L'écriture (lot C4.2) s'ajoute à la lecture, par une autorisation de plus : jamais demandée sans le titulaire.
      scope: `openid email ${PORTEES[d.service]}${d.ecriture ? ` ${PORTEES_ECRITURE[d.service]}` : ""}`,
      // Un jeton de longue durée, et les accès déjà donnés gardés : brancher l'agenda après Gmail garde Gmail.
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent",
      state: d.etat,
      code_challenge: d.defi,
      code_challenge_method: "S256",
      ...(d.indice ? { login_hint: d.indice } : {}),
    }).toString();
    return u.toString();
  }

  async echangerGoogle(d: { code: string; verificateur: string }): Promise<JetonsGoogle> {
    const { id, secret } = lire(this.env);
    if (!d.code || d.code.length > 2000 || !/^[A-Za-z0-9_-]{43,128}$/.test(d.verificateur)) throw new Error("code invalide");
    const r = await fetch(this.env.GOOGLE_JETONS_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: d.code, client_id: id, client_secret: secret, redirect_uri: this.env.GOOGLE_RETOUR, grant_type: "authorization_code", code_verifier: d.verificateur }),
      signal: AbortSignal.timeout(DELAI),
    });
    const c = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    console.log(JSON.stringify({ relais: "google-echange", statut: r.status }));
    if (!r.ok || typeof c.access_token !== "string") throw new Error("code invalide ou expiré");
    return {
      ...(typeof c.refresh_token === "string" ? { renouvellement: c.refresh_token } : {}),
      acces: c.access_token,
      expire: Date.now() + Math.max(0, Number(c.expires_in) || 0) * 1000,
      portees: String(c.scope ?? "").split(/\s+/).filter(Boolean),
      ...identiteDe(c.id_token),
    };
  }

  async renouvelerGoogle(renouvellement: string): Promise<{ acces: string; expire: number; portees: string[] } | null> {
    const { id, secret } = lire(this.env);
    if (!renouvellement || renouvellement.length > 4000) return null;
    const r = await fetch(this.env.GOOGLE_JETONS_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: renouvellement, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(DELAI),
    });
    const c = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    console.log(JSON.stringify({ relais: "google-renouvellement", statut: r.status }));
    // L'autorisation retirée chez Google (par le titulaire, ou expirée) : plus de jeton, le compte est à rebrancher.
    if (r.status === 400 && c.error === "invalid_grant") return null;
    if (!r.ok || typeof c.access_token !== "string") throw new Error("Google non disponible");
    return {
      acces: c.access_token,
      expire: Date.now() + Math.max(0, Number(c.expires_in) || 0) * 1000,
      portees: String(c.scope ?? "").split(/\s+/).filter(Boolean),
    };
  }

  async lotGmail(d: { acces: string; recherche: string; page?: string; nombre?: number; corps?: boolean }): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }> {
    if (!d.acces || d.recherche.length > 500) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    const q = new URLSearchParams({ q: d.recherche, maxResults: String(Math.min(20, Math.max(1, d.nombre ?? 20))) });
    if (d.page) q.set("pageToken", d.page);
    const liste = await lireApi<{ messages?: { id: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(`${base}/gmail/v1/users/me/messages?${q}`, d.acces);
    const mails: MailLu[] = [];
    for (const m of liste.messages ?? []) mails.push(await lireMessage(base, d.acces, m.id, d.corps !== false));
    return { mails, suivante: liste.nextPageToken ?? null, estimation: Number(liste.resultSizeEstimate) || mails.length };
  }

  async lotAgenda(d: { acces: string; depuis: string; jusqua: string; page?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }> {
    if (!d.acces || Number.isNaN(Date.parse(d.depuis)) || Number.isNaN(Date.parse(d.jusqua))) throw new Error("demande invalide");
    // Une période bornée des deux côtés : une réunion répétée sans fin ne se déroule pas sur des années.
    const q = new URLSearchParams({ timeMin: new Date(d.depuis).toISOString(), timeMax: new Date(d.jusqua).toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100" });
    if (d.page) q.set("pageToken", d.page);
    type Evenement = { id: string; summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; attendees?: { email?: string; self?: boolean; responseStatus?: string }[] };
    const r = await lireApi<{ items?: Evenement[]; nextPageToken?: string }>(`${this.env.GOOGLE_AGENDA_URL.replace(/\/$/, "")}/calendar/v3/calendars/primary/events?${q}`, d.acces);
    return {
      evenements: (r.items ?? []).map((e) => ({
        id: e.id,
        titre: (e.summary ?? "").slice(0, 300),
        debut: e.start?.dateTime ?? e.start?.date ?? "",
        fin: e.end?.dateTime ?? e.end?.date ?? "",
        // Les invités, sans le titulaire lui-même (self).
        avec: (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email ?? "").filter(Boolean).slice(0, 50),
        // La réponse du titulaire, s'il est invité (lot C4.2c) : needsAction, accepted, declined, tentative.
        ...((e.attendees ?? []).find((a) => a.self) ? { reponse: String((e.attendees ?? []).find((a) => a.self)?.responseStatus ?? "needsAction").slice(0, 20) } : {}),
      })),
      suivante: r.nextPageToken ?? null,
    };
  }

  async envoyerGmail(d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }): Promise<MailParti> {
    const a = adresse(d.a ?? "");
    if (!d.acces || !a || d.sujet.length > 500 || d.corps.length > 50_000 || !/^<[A-Za-z0-9.-]{1,100}@clone\.megga\.ai>$/.test(d.messageId)) throw new Error("demande invalide");
    if (d.pieces !== undefined && !piecesConformes(d.pieces)) throw new Error("demande invalide");
    if (d.enReponseA !== undefined && !/^[A-Za-z0-9_-]{1,128}$/.test(d.enReponseA)) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    const pieces = d.pieces ?? [];
    const mime = pieces.length ? corpsMime(d.corps, pieces) : null;
    const lignes = [`To: ${a}`, `Subject: ${entete(d.sujet)}`, `Message-ID: ${d.messageId}`, "MIME-Version: 1.0", ...(mime ? [`Content-Type: ${mime.type}`] : ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64"])];
    let fil: string | undefined;
    if (d.enReponseA) {
      // La réponse reste dans son fil : l'identifiant du mail d'origine et son fil, lus chez Gmail, jamais donnés par un modèle.
      const o = await lireApi<Message>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(d.enReponseA)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`, d.acces);
      const h = (nom: string) => o.payload?.headers?.find((x) => x.name.toLowerCase() === nom)?.value ?? "";
      const id = h("message-id").replace(/[\r\n]+/g, "").trim();
      const valide = /^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/;
      if (valide.test(id)) {
        // Les références écrites par l'expéditeur : seulement des identifiants valides, les dix derniers, un par ligne repliée.
        const refs = [...(h("references").match(/<[^<>\s]{1,250}>/g) ?? []).filter((x) => valide.test(x)), id].slice(-10);
        lignes.push(`In-Reply-To: ${id}`, `References: ${refs.join("\r\n ")}`);
      }
      fil = o.threadId;
    }
    const corps = mime ? mime.corps : base64(new TextEncoder().encode(d.corps.replace(/\r?\n/g, "\r\n"))).replace(/.{76}/g, "$&\r\n");
    const brut = `${lignes.join("\r\n")}\r\n\r\n${corps}`;
    // Avec des pièces jointes : par l'adresse de téléversement de Gmail (le mail entier jusqu'à 35 Mo), en deux parties, le
    // fil d'abord, puis le mail tel quel.
    const r = mime
      ? await (() => {
          const f = `megga-${crypto.randomUUID()}`;
          const envoi = `--${f}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(fil ? { threadId: fil } : {})}\r\n--${f}\r\nContent-Type: message/rfc822\r\n\r\n${brut}\r\n--${f}--\r\n`;
          return ecrireApi<{ id?: string; threadId?: string }>(`${base}/upload/gmail/v1/users/me/messages/send?uploadType=multipart`, d.acces, "POST", envoi, { type: `multipart/related; boundary=${f}`, delai: 60_000 });
        })()
      : await ecrireApi<{ id?: string; threadId?: string }>(`${base}/gmail/v1/users/me/messages/send`, d.acces, "POST", { raw: base64url(brut), ...(fil ? { threadId: fil } : {}) });
    if (typeof r.id !== "string") throw new Error("Google n'a pas confirmé l'envoi");
    return { id: r.id, fil: typeof r.threadId === "string" ? r.threadId : r.id };
  }

  async archiverGmail(d: { acces: string; id: string }): Promise<boolean> {
    if (!d.acces || !/^[A-Za-z0-9_-]{1,128}$/.test(d.id)) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    try {
      const r = await ecrireApi<{ id?: string; labelIds?: string[] }>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(d.id)}/modify`, d.acces, "POST", { removeLabelIds: ["INBOX"] });
      return r.id === d.id && !(r.labelIds ?? []).includes("INBOX");
    } catch (x) {
      if (/\(404\)/.test((x as Error).message)) return false;
      throw x;
    }
  }

  async creerEvenementGoogle(d: { acces: string; id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }): Promise<EvenementCree> {
    // L'identifiant choisi par le clone (base32hex) : un second essai du même événement est refusé par Google (409), jamais
    // créé deux fois, ni les invitations envoyées deux fois.
    if (!/^[a-v0-9]{5,1024}$/.test(d.id ?? "")) throw new Error("demande invalide");
    const avec = d.avec.map(adresse);
    if (!d.acces || !d.titre || d.titre.length > 300 || Number.isNaN(Date.parse(d.debut)) || Number.isNaN(Date.parse(d.fin)) || avec.length > 50 || avec.some((x) => !x))
      throw new Error("demande invalide");
    if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(d.fuseau)) throw new Error("demande invalide");
    // Avec des invités, Google leur envoie l'invitation ; sans, rien ne part.
    const q = new URLSearchParams({ sendUpdates: avec.length ? "all" : "none" });
    let r: { id?: string; htmlLink?: string };
    try {
      r = await ecrireApi<{ id?: string; htmlLink?: string }>(`${this.env.GOOGLE_AGENDA_URL.replace(/\/$/, "")}/calendar/v3/calendars/primary/events?${q}`, d.acces, "POST", {
      id: d.id,
      summary: d.titre,
      start: { dateTime: d.debut, timeZone: d.fuseau },
      end: { dateTime: d.fin, timeZone: d.fuseau },
      ...(avec.length ? { attendees: avec.map((email) => ({ email })) } : {}),
    });
    } catch (x) {
      // Déjà créé à un essai d'avant : c'est fait.
      if (/\(409\)/.test((x as Error).message)) return { id: d.id, lien: null };
      throw x;
    }
    if (typeof r.id !== "string") throw new Error("Google n'a pas confirmé l'événement");
    return { id: r.id, lien: typeof r.htmlLink === "string" && r.htmlLink.startsWith("https://www.google.com/calendar/") ? r.htmlLink : null };
  }

  async etiqueterGmail(d: { acces: string; id: string; etiquette: string }): Promise<boolean> {
    const nom = (d.etiquette ?? "").replace(/[\r\n\t]+/g, " ").trim();
    if (!d.acces || !/^[A-Za-z0-9_-]{1,128}$/.test(d.id) || !nom || nom.length > 100) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    // L'étiquette par son nom (sans tenir compte des majuscules) ; jamais une étiquette système (INBOX, SPAM, TRASH…).
    const l = await lireApi<{ labels?: { id: string; name: string; type?: string }[] }>(`${base}/gmail/v1/users/me/labels`, d.acces);
    let etiquette = (l.labels ?? []).find((x) => x.type !== "system" && x.name.toLowerCase() === nom.toLowerCase())?.id;
    if (!etiquette) {
      if ((l.labels ?? []).some((x) => x.type === "system" && x.name.toLowerCase() === nom.toLowerCase())) throw new Error("demande refusée : étiquette du système");
      etiquette = (await ecrireApi<{ id?: string }>(`${base}/gmail/v1/users/me/labels`, d.acces, "POST", { name: nom, labelListVisibility: "labelShow", messageListVisibility: "show" })).id;
      if (!etiquette) throw new Error("Gmail n'a pas confirmé l'étiquette");
    }
    try {
      const r = await ecrireApi<{ id?: string; labelIds?: string[] }>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(d.id)}/modify`, d.acces, "POST", { addLabelIds: [etiquette] });
      return r.id === d.id && (r.labelIds ?? []).includes(etiquette);
    } catch (x) {
      if (/\(404\)/.test((x as Error).message)) return false;
      throw x;
    }
  }

  async modifierEvenementGoogle(d: { acces: string; id: string; titre?: string; debut?: string; fin?: string; fuseau: string }): Promise<EvenementCree> {
    if (!d.acces || !/^[A-Za-z0-9_-]{1,1024}$/.test(d.id) || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(d.fuseau)) throw new Error("demande invalide");
    if (d.titre !== undefined && (!d.titre || d.titre.length > 300)) throw new Error("demande invalide");
    if ((d.debut !== undefined && Number.isNaN(Date.parse(d.debut))) || (d.fin !== undefined && Number.isNaN(Date.parse(d.fin)))) throw new Error("demande invalide");
    // Un événement sur la journée entière garde sa date effacée (date: null) quand il reçoit une heure.
    const changes = {
      ...(d.titre !== undefined ? { summary: d.titre } : {}),
      ...(d.debut !== undefined ? { start: { date: null, dateTime: d.debut, timeZone: d.fuseau } } : {}),
      ...(d.fin !== undefined ? { end: { date: null, dateTime: d.fin, timeZone: d.fuseau } } : {}),
    };
    if (!Object.keys(changes).length) throw new Error("demande invalide");
    // Seulement un événement que le titulaire organise, ou dont l'organisateur laisse les invités le modifier : sinon,
    // Google ne changerait que sa copie, ou refuserait, et le clone dirait les invités prévenus à tort.
    const url = `${this.env.GOOGLE_AGENDA_URL.replace(/\/$/, "")}/calendar/v3/calendars/primary/events/${encodeURIComponent(d.id)}`;
    const ev = await lireApi<{ organizer?: { self?: boolean }; guestsCanModify?: boolean }>(url, d.acces);
    if (ev.organizer?.self !== true && ev.guestsCanModify !== true) throw new Error("demande refusée : l'événement est organisé par un autre");
    // Les invités sont prévenus du changement : ils voient la nouvelle heure.
    const r = await ecrireApi<{ id?: string; htmlLink?: string }>(`${url}?sendUpdates=all`, d.acces, "PATCH", changes);
    if (r.id !== d.id) throw new Error("Google n'a pas confirmé l'événement");
    return { id: r.id, lien: typeof r.htmlLink === "string" && r.htmlLink.startsWith("https://www.google.com/calendar/") ? r.htmlLink : null };
  }

  async repondreInvitationGoogle(d: { acces: string; id: string; reponse: "accepted" | "declined" | "tentative" }): Promise<EvenementCree> {
    if (!d.acces || !/^[A-Za-z0-9_-]{1,1024}$/.test(d.id) || !["accepted", "declined", "tentative"].includes(d.reponse)) throw new Error("demande invalide");
    const url = `${this.env.GOOGLE_AGENDA_URL.replace(/\/$/, "")}/calendar/v3/calendars/primary/events/${encodeURIComponent(d.id)}`;
    type Invite = { email?: string; self?: boolean; responseStatus?: string; [k: string]: unknown };
    const ev = await lireApi<{ id: string; attendees?: Invite[]; organizer?: { self?: boolean } }>(url, d.acces);
    const invites = ev.attendees ?? [];
    if (ev.organizer?.self === true) throw new Error("demande refusée : vous organisez cet événement");
    // Seulement la réponse du titulaire lui-même (self) : jamais celle d'un autre invité.
    if (!invites.some((x) => x.self === true)) throw new Error("demande refusée : le titulaire n'est pas invité");
    // Seulement sa propre réponse (attendeesOmitted) : la liste des autres invités n'est jamais renvoyée, ni écrasée.
    const soi = invites.find((x) => x.self === true) as Invite;
    const r = await ecrireApi<{ id?: string; htmlLink?: string; attendees?: Invite[] }>(`${url}?sendUpdates=all`, d.acces, "PATCH", {
      attendeesOmitted: true,
      attendees: [{ email: soi.email, responseStatus: d.reponse }],
    });
    if (r.id !== d.id || !(r.attendees ?? []).some((x) => x.self === true && x.responseStatus === d.reponse)) throw new Error("Google n'a pas confirmé la réponse");
    return { id: r.id, lien: typeof r.htmlLink === "string" && r.htmlLink.startsWith("https://www.google.com/calendar/") ? r.htmlLink : null };
  }

  // Les outils tiers (lot C4.6a) : mcp.ts.
  listerOutilsTiers(d: { url: string; jeton?: string }) {
    return mcp.listerOutilsTiers(d);
  }
  appelerOutilTiers(d: { url: string; jeton?: string; outil: string; arguments: Record<string, unknown> }) {
    return journalAppel(null, d.outil, () => mcp.appelerOutilTiers(d));
  }
  preparerOutils(d: { url: string }) {
    return oauth.preparerOutils(this.env, d);
  }
  async lienOutils(d: { config: ConfigOAuth; serveur: string; etat: string; defi: string }) {
    return oauth.lienOutils(this.env, d);
  }
  echangerOutils(d: { config: ConfigOAuth; serveur: string; code: string; verificateur: string }) {
    return oauth.echangerOutils(this.env, d);
  }
  renouvelerOutils(d: { config: ConfigOAuth; serveur: string; renouvellement: string }) {
    return oauth.renouvelerOutils(d);
  }

  revoquerOutils(d: { config: ConfigOAuth; serveur: string; jeton: string }) {
    return oauth.revoquerOutils(d);
  }

  // Composio (lot C4.6c) : composio.ts.
  applicationsComposio(d: { recherche?: string; curseur?: string }) {
    return composio.applicationsComposio(this.env, d);
  }
  lienComposio(d: { toolkit: string; utilisateur: string; etat: string }) {
    return composio.lienComposio(this.env, d);
  }
  compteComposio(d: { compte: string }) {
    return composio.compteComposio(this.env, d);
  }
  supprimerCompteComposio(d: { compte: string }) {
    return composio.supprimerCompteComposio(this.env, d);
  }
  outilsComposio(d: { toolkit: string }) {
    return composio.outilsComposio(this.env, d);
  }
  appelerComposio(d: { outil: string; utilisateur: string; compte: string; arguments: Record<string, unknown>; version?: string; coupeReponse?: string; empreinteCoupe?: string }) {
    return journalAppel(null, d.outil, () => composio.appelerComposio(this.env, d));
  }

  // Les applications à clé (sous-lot 26.4) : applications.ts.
  outilsApplication(d: { application: string }) {
    return applications.outilsApplication(this.env, d);
  }
  verifierCle(d: { application: string; cle: Cle }) {
    return applications.verifierCle(this.env, d);
  }
  accordApplication(d: { application: string; adresse: string; etat: string }) {
    return applications.accordApplication(this.env, d);
  }
  appelerApplication(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown>; coupeReponse?: string; empreinteCoupe?: string }) {
    return journalAppel(d.application, d.action, () => applications.appelerApplication(this.env, d));
  }
  deposerFichier(d: DepotFichier) {
    return applications.deposerFichier(this.env, d);
  }

  // Microsoft (lot C4.5) : microsoft.ts.
  lienMicrosoft(d: { service: ServiceMicrosoft; etat: string; defi: string; indice?: string; ecriture?: boolean }): Promise<string> {
    return Promise.resolve(ms.lienMicrosoft(this.env, d));
  }
  echangerMicrosoft(d: { code: string; verificateur: string }): Promise<JetonsGoogle> {
    return ms.echangerMicrosoft(this.env, d);
  }
  renouvelerMicrosoft(d: { renouvellement: string; portees: string[] }) {
    return ms.renouvelerMicrosoft(this.env, d);
  }
  lotOutlook(d: { acces: string; recherche: RechercheMail; page?: string; nombre?: number; corps?: boolean }) {
    return ms.lotOutlook(this.env, d);
  }
  mailOutlook(d: { acces: string; id: string }) {
    return ms.mailOutlook(this.env, d);
  }
  filOutlook(d: { acces: string; fil: string }) {
    return ms.filOutlook(this.env, d);
  }
  lotAgendaMicrosoft(d: { acces: string; depuis: string; jusqua: string; page?: string; moi?: string }) {
    return ms.lotAgendaMicrosoft(this.env, d);
  }
  envoyerOutlook(d: { acces: string; a: string; sujet: string; corps: string; messageId: string; enReponseA?: string; pieces?: PieceJointe[] }) {
    return ms.envoyerOutlook(this.env, d);
  }
  archiverOutlook(d: { acces: string; id: string }) {
    return ms.archiverOutlook(this.env, d);
  }
  etiqueterOutlook(d: { acces: string; id: string; etiquette: string }) {
    return ms.etiqueterOutlook(this.env, d);
  }
  creerEvenementMicrosoft(d: { acces: string; id: string; titre: string; debut: string; fin: string; avec: string[]; fuseau: string }) {
    return ms.creerEvenementMicrosoft(this.env, d);
  }
  modifierEvenementMicrosoft(d: { acces: string; id: string; titre?: string; debut?: string; fin?: string; fuseau: string }) {
    return ms.modifierEvenementMicrosoft(this.env, d);
  }
  repondreInvitationMicrosoft(d: { acces: string; id: string; reponse: "accepted" | "declined" | "tentative" }) {
    return ms.repondreInvitationMicrosoft(this.env, d);
  }

  async revoquerGoogle(jeton: string): Promise<boolean> {
    if (!jeton || jeton.length > 4000) return false;
    const u = new URL(this.env.GOOGLE_JETONS_URL);
    u.pathname = u.pathname.replace(/\/token$/, "/revoke");
    const r = await fetch(u, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: jeton }),
      signal: AbortSignal.timeout(DELAI),
    }).catch(() => null);
    console.log(JSON.stringify({ relais: "google-revocation", statut: r?.status ?? 0 }));
    return !!r?.ok;
  }
}

/**
 * L'entrée des entreprises (plan 26.E, E3). La marque vient de la configuration de l'appelant, jamais de sa requête : elle écarte une
 * liaison écrite par erreur. Sans elle, aucune entreprise n'est dans la liste.
 */
export class RelaisEntreprises extends WorkerEntrypoint<EnvRelais> implements RelaisEntreprisesRpc {
  // Privée au sens du langage : une méthode seulement notée « private » en TypeScript resterait appelable par la liaison.
  #env(): entreprises.EnvEntreprises {
    if ((this.ctx.props as { appelant?: unknown } | undefined)?.appelant === MARQUE_ENTREPRISES) return this.env;
    console.log(JSON.stringify({ relais: "entreprises", issue: "marque-absente" }));
    return {};
  }
  destination(d: { entreprise: string }) {
    return entreprises.destination(this.#env(), d);
  }
  listerGestes(d: AppelSigne) {
    return entreprises.listerGestes(this.#env(), d);
  }
  appelerGeste(d: AppelSigne) {
    return entreprises.appelerGeste(this.#env(), d);
  }
  remettreSignal(d: AppelSigne) {
    return entreprises.remettreSignal(this.#env(), d);
  }
  envoyerMeta(d: { entreprise: string; canal: CanalMeta; compte: string; jeton: string; corps: Uint8Array }) {
    return entreprises.envoyerMeta(this.#env(), d);
  }
}

export default {
  // Aucune adresse publique : tout appel HTTP direct est refusé.
  fetch: () => new Response("introuvable", { status: 404 }),
};
