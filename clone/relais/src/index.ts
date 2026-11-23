// Le relais des connecteurs (docs/clone-agent/12 et 09) : la seule sortie réseau vers les services des titulaires.
//
// Un Worker à part, sans adresse publique : on ne l'atteint que par une liaison de service, depuis l'instance du
// titulaire. Il détient seul les clés de MEGGA chez Google (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET), ne garde rien, et
// ne parle qu'à l'adresse des jetons de Google. Son journal ne contient que des genres et des nombres, jamais un jeton,
// un code ni une adresse de courriel.

import { WorkerEntrypoint } from "cloudflare:workers";
import { type EvenementLu, type JetonsGoogle, type MailLu, PORTEES, type RelaisRpc, SERVICES_GOOGLE, type ServiceGoogle } from "../../commun/relais";

export interface EnvRelais {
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
  const r = await fetch(url, { headers: { authorization: `Bearer ${acces}` }, signal: AbortSignal.timeout(DELAI) });
  console.log(JSON.stringify({ relais: "google-lecture", statut: r.status }));
  if (r.status === 401) throw new Error("accès refusé par Google");
  if (!r.ok) throw new Error(`Google non disponible (${r.status})`);
  return r.json() as Promise<T>;
}

const DELAI = 10_000;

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
  const format = avecCorps ? "format=full" : "format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject";
  return versMail(await lireApi<Message>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(id)}?${format}`, acces), avecCorps);
}

/** Un message déjà lu (dans un fil), mis au format d'un mail lu. */
function versMail(x: Message, avecCorps: boolean): MailLu {
  const entete = (nom: string) => x.payload?.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? "";
  return {
    id: x.id,
    fil: x.threadId,
    sens: x.labelIds?.includes("SENT") ? "envoye" : "recu",
    de: entete("from").slice(0, 300),
    a: [entete("to"), entete("cc")].filter(Boolean).join(", ").slice(0, 1000),
    sujet: entete("subject").slice(0, 300),
    date: Number(x.internalDate) || Date.now(),
    corps: avecCorps ? corpsDe(x.payload) : "",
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

  async lienGoogle(d: { service: ServiceGoogle; etat: string; defi: string; indice?: string }): Promise<string> {
    const { id } = lire(this.env);
    if (!SERVICES_GOOGLE.includes(d.service)) throw new Error("service inconnu");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(d.etat) || !/^[A-Za-z0-9_-]{43}$/.test(d.defi)) throw new Error("état ou défi invalide");
    const u = new URL(this.env.GOOGLE_COMPTES_URL);
    u.search = new URLSearchParams({
      client_id: id,
      redirect_uri: this.env.GOOGLE_RETOUR,
      response_type: "code",
      scope: `openid email ${PORTEES[d.service]}`,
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
    type Evenement = { id: string; summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; attendees?: { email?: string }[] };
    const r = await lireApi<{ items?: Evenement[]; nextPageToken?: string }>(`${this.env.GOOGLE_AGENDA_URL.replace(/\/$/, "")}/calendar/v3/calendars/primary/events?${q}`, d.acces);
    return {
      evenements: (r.items ?? []).map((e) => ({
        id: e.id,
        titre: (e.summary ?? "").slice(0, 300),
        debut: e.start?.dateTime ?? e.start?.date ?? "",
        fin: e.end?.dateTime ?? e.end?.date ?? "",
        avec: (e.attendees ?? []).map((a) => a.email ?? "").filter(Boolean).slice(0, 50),
      })),
      suivante: r.nextPageToken ?? null,
    };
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

export default {
  // Aucune adresse publique : tout appel HTTP direct est refusé.
  fetch: () => new Response("introuvable", { status: 404 }),
};
