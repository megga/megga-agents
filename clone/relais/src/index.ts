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
type Partie = { mimeType?: string; body?: { data?: string }; parts?: Partie[] };

function decoder64(b: string): string {
  const octets = Uint8Array.from(atob(b.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(octets);
}

function corpsDe(p: Partie | undefined): string {
  const toutes: Partie[] = [];
  const parcourir = (x: Partie | undefined) => {
    if (!x) return;
    toutes.push(x);
    for (const y of x.parts ?? []) parcourir(y);
  };
  parcourir(p);
  const texte = toutes.find((x) => x.mimeType === "text/plain" && x.body?.data);
  if (texte?.body?.data) return decoder64(texte.body.data).slice(0, CORPS_MAX);
  const html = toutes.find((x) => x.mimeType === "text/html" && x.body?.data);
  if (html?.body?.data)
    return decoder64(html.body.data)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/[ \t]+/g, " ")
      .trim()
      .slice(0, CORPS_MAX);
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

export class Relais extends WorkerEntrypoint<EnvRelais> implements RelaisRpc {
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

  async lotGmail(d: { acces: string; recherche: string; page?: string; nombre?: number }): Promise<{ mails: MailLu[]; suivante: string | null; estimation: number }> {
    if (!d.acces || d.recherche.length > 500) throw new Error("demande invalide");
    const base = this.env.GOOGLE_GMAIL_URL.replace(/\/$/, "");
    const q = new URLSearchParams({ q: d.recherche, maxResults: String(Math.min(20, Math.max(1, d.nombre ?? 20))) });
    if (d.page) q.set("pageToken", d.page);
    const liste = await lireApi<{ messages?: { id: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>(`${base}/gmail/v1/users/me/messages?${q}`, d.acces);
    const mails: MailLu[] = [];
    for (const m of liste.messages ?? []) {
      type Message = { id: string; threadId: string; labelIds?: string[]; internalDate?: string; payload?: Partie & { headers?: { name: string; value: string }[] } };
      const x = await lireApi<Message>(`${base}/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=full`, d.acces);
      const entete = (nom: string) => x.payload?.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? "";
      mails.push({
        id: x.id,
        fil: x.threadId,
        sens: x.labelIds?.includes("SENT") ? "envoye" : "recu",
        de: entete("from").slice(0, 300),
        a: [entete("to"), entete("cc")].filter(Boolean).join(", ").slice(0, 1000),
        sujet: entete("subject").slice(0, 300),
        date: Number(x.internalDate) || Date.now(),
        corps: corpsDe(x.payload),
      });
    }
    return { mails, suivante: liste.nextPageToken ?? null, estimation: Number(liste.resultSizeEstimate) || mails.length };
  }

  async lotAgenda(d: { acces: string; depuis: string; page?: string }): Promise<{ evenements: EvenementLu[]; suivante: string | null }> {
    if (!d.acces || Number.isNaN(Date.parse(d.depuis))) throw new Error("demande invalide");
    const q = new URLSearchParams({ timeMin: new Date(d.depuis).toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100" });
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
