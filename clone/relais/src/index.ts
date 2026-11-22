// Le relais des connecteurs (docs/clone-agent/12 et 09) : la seule sortie réseau vers les services des titulaires.
//
// Un Worker à part, sans adresse publique : on ne l'atteint que par une liaison de service, depuis l'instance du
// titulaire. Il détient seul les clés de MEGGA chez Google (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET), ne garde rien, et
// ne parle qu'à l'adresse des jetons de Google. Son journal ne contient que des genres et des nombres, jamais un jeton,
// un code ni une adresse de courriel.

import { WorkerEntrypoint } from "cloudflare:workers";
import { type JetonsGoogle, PORTEES, type RelaisRpc, SERVICES_GOOGLE, type ServiceGoogle } from "../../commun/relais";

export interface EnvRelais {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** L'adresse où Google ramène le titulaire : la console (app.megga.ai), qui remet le code à la porte. */
  GOOGLE_RETOUR: string;
  /** L'écran de consentement et l'adresse des jetons : ceux de Google, sauf dans les essais. */
  GOOGLE_COMPTES_URL: string;
  GOOGLE_JETONS_URL: string;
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
