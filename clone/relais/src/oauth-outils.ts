// La connexion aux serveurs d'outils du catalogue (lot C4.6b) : OAuth 2.1 tel que MCP le décrit. Le relais lit chez le
// serveur où se connecter (RFC 9728, RFC 8414), s'y enregistre comme client (RFC 7591, un client par titulaire), puis échange
// et renouvelle les jetons (PKCE S256, « resource » RFC 8707). Il ne parle qu'au domaine de l'éditeur du serveur du
// catalogue (son serveur de connexion, épinglé), jamais ailleurs ; il ne garde rien : la configuration et les jetons vivent chiffrés dans l'instance du titulaire.

import { CATALOGUE, CATALOGUE_ESSAI, type ConfigOAuth, type JetonsOutils, type ServeurCatalogue } from "../../commun/tiers";
import { adresseServeur, lireBorne } from "./mcp";

const DELAI = 15_000;

export interface EnvOutils {
  /** Le retour après l'écran de connexion de l'éditeur : la console, qui le passe à l'instance. */
  OUTILS_RETOUR: string;
}

/** Le serveur du catalogue à cette adresse, et son serveur de connexion épinglé. */
function duCatalogue(url: string): { serveur: URL; c: ServeurCatalogue; connexion: string } {
  const serveur = adresseServeur(url);
  const c = [...CATALOGUE, ...CATALOGUE_ESSAI].find((x) => new URL(x.url).toString() === serveur.toString());
  if (!c?.oauth || !c.connexion) throw new Error("serveur d'outils : connexion refusée");
  return { serveur, c, connexion: new URL(c.connexion).origin };
}

/** Une adresse donnée par le serveur : en HTTPS, chez son serveur de connexion épinglé, et nulle part ailleurs. */
function adresseEditeur(brut: unknown, connexion: string): string {
  if (typeof brut !== "string" || brut.length > 500) throw new Error("serveur d'outils : connexion illisible");
  let u: URL;
  try {
    u = new URL(brut);
  } catch {
    throw new Error("serveur d'outils : connexion illisible");
  }
  if (u.protocol !== "https:" || u.username || u.password || u.origin !== connexion) throw new Error("serveur d'outils : connexion refusée");
  u.hash = "";
  return u.toString();
}

/** Un document JSON lu chez l'éditeur, borné ; null s'il n'existe pas. */
async function lireJson(url: string): Promise<Record<string, unknown> | null> {
  const r = await fetch(url, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(DELAI) }).catch(() => null);
  console.log(JSON.stringify({ relais: "outils-connexion", statut: r?.status ?? 0 }));
  if (!r || !r.ok) {
    await r?.body?.cancel();
    return null;
  }
  // Lu par morceaux, borné : un document sans fin n'est jamais lu en entier.
  const t = await lireBorne(r).catch(() => "");
  if (!t || t.length > 100_000) return null;
  try {
    const v = JSON.parse(t) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Les adresses bien connues d'une ressource ou d'un serveur d'autorisation : avec son chemin d'abord, puis à la racine. */
const connues = (base: URL, nom: string) => {
  const chemin = base.pathname.replace(/\/$/, "");
  return [...(chemin ? [`${base.origin}/.well-known/${nom}${chemin}`] : []), `${base.origin}/.well-known/${nom}`];
};

async function premier(urls: string[], requis: string): Promise<Record<string, unknown> | null> {
  for (const u of urls) {
    const d = await lireJson(u);
    if (d && requis in d) return d;
  }
  return null;
}

/**
 * Préparer la connexion à un serveur du catalogue : où se connecter, et un client enregistré pour ce titulaire. Rien n'est
 * envoyé de lui : ni son nom, ni son adresse ; le client s'appelle « MEGGA ».
 */
export async function preparerOutils(env: EnvOutils, d: { url: string }): Promise<ConfigOAuth> {
  const { serveur, c: cat, connexion } = duCatalogue(d.url);
  const pr = await premier(connues(serveur, "oauth-protected-resource"), "authorization_servers");
  const as = Array.isArray(pr?.authorization_servers) ? pr.authorization_servers[0] : connexion;
  const emetteur = new URL(adresseEditeur(as, connexion));
  const meta = await premier([...connues(emetteur, "oauth-authorization-server"), ...connues(emetteur, "openid-configuration")], "token_endpoint");
  if (!meta) throw new Error("serveur d'outils : connexion illisible");
  // L'émetteur annoncé est exactement celui qu'on attendait (RFC 8414, § 3.3).
  const sansBarre = (x: unknown) => String(x).replace(/\/+$/, "");
  if (sansBarre(adresseEditeur(meta.issuer, connexion)) !== sansBarre(emetteur.toString())) throw new Error("serveur d'outils : connexion refusée");
  // PKCE S256 annoncé, ou rien (la spécification MCP de l'autorisation : un serveur qui ne l'annonce pas est refusé).
  const pkce = meta.code_challenge_methods_supported;
  if (!Array.isArray(pkce) || !pkce.includes("S256")) throw new Error("serveur d'outils : connexion refusée");
  const autorisation = adresseEditeur(meta.authorization_endpoint, connexion);
  const jetons = adresseEditeur(meta.token_endpoint, connexion);
  const enregistrement = adresseEditeur(meta.registration_endpoint, connexion);
  // Où retirer l'accès (RFC 7009), s'il est annoncé chez l'éditeur : au débranchement et à l'effacement.
  let revocation: string | undefined;
  try {
    revocation = meta.revocation_endpoint === undefined ? undefined : adresseEditeur(meta.revocation_endpoint, connexion);
  } catch {
    revocation = undefined;
  }
  // La ressource annoncée par le serveur, si elle est bien chez lui ; sinon son adresse du catalogue.
  const ressource = typeof pr?.resource === "string" && (() => {
    try {
      return new URL(pr.resource as string).origin === serveur.origin;
    } catch {
      return false;
    }
  })() ? (pr.resource as string) : serveur.toString();
  // Les accès au plus juste quand MEGGA les connaît ; sinon ceux que le serveur annonce.
  const portees = (cat.portees ? cat.portees.split(" ") : Array.isArray(pr?.scopes_supported) ? pr.scopes_supported : [])
    .filter((p): p is string => typeof p === "string" && /^[\x21\x23-\x5b\x5d-\x7e]{1,80}$/.test(p))
    .slice(0, 20)
    .join(" ");
  const r = await fetch(enregistrement, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_name: "MEGGA",
      redirect_uris: [env.OUTILS_RETOUR],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    signal: AbortSignal.timeout(DELAI),
  }).catch(() => {
    throw new Error("serveur d'outils injoignable");
  });
  console.log(JSON.stringify({ relais: "outils-enregistrement", statut: r.status }));
  const c = objetBorne(await lireBorne(r).catch(() => ""));
  if (!r.ok || typeof c.client_id !== "string" || !c.client_id || c.client_id.length > 500) throw new Error("serveur d'outils : connexion refusée");
  return {
    autorisation,
    jetons,
    client: c.client_id,
    ...(typeof c.client_secret === "string" && c.client_secret.length <= 500 ? { secret: c.client_secret } : {}),
    ressource,
    ...(portees ? { portees } : {}),
    ...(revocation ? { revocation } : {}),
  };
}

/** Un objet JSON lu dans un texte borné ; {} pour tout le reste. */
function objetBorne(t: string): Record<string, unknown> {
  try {
    const v = JSON.parse(t) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** L'adresse de l'écran de connexion de l'éditeur, avec l'état et le défi PKCE de l'instance. */
export function lienOutils(env: EnvOutils, d: { config: ConfigOAuth; serveur: string; etat: string; defi: string }): string {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(d.etat) || !/^[A-Za-z0-9_-]{43}$/.test(d.defi)) throw new Error("état ou défi invalide");
  const u = new URL(adresseEditeur(d.config.autorisation, duCatalogue(d.serveur).connexion));
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: d.config.client,
    redirect_uri: env.OUTILS_RETOUR,
    state: d.etat,
    code_challenge: d.defi,
    code_challenge_method: "S256",
    resource: d.config.ressource,
    ...(d.config.portees ? { scope: d.config.portees } : {}),
  }).toString();
  return u.toString();
}

async function demanderJetons(d: { config: ConfigOAuth; serveur: string }, corps: Record<string, string>): Promise<{ statut: number; c: Record<string, unknown> }> {
  const url = adresseEditeur(d.config.jetons, duCatalogue(d.serveur).connexion);
  const r = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ ...corps, client_id: d.config.client, resource: d.config.ressource, ...(d.config.secret ? { client_secret: d.config.secret } : {}) }),
    signal: AbortSignal.timeout(DELAI),
  }).catch(() => {
    throw new Error("serveur d'outils injoignable");
  });
  console.log(JSON.stringify({ relais: "outils-jetons", statut: r.status }));
  return { statut: r.status, c: objetBorne(await lireBorne(r).catch(() => "")) };
}

const jetonsDe = (c: Record<string, unknown>): JetonsOutils | null =>
  typeof c.access_token === "string" && c.access_token && c.access_token.length <= 8000
    ? {
        acces: c.access_token,
        ...(typeof c.refresh_token === "string" && c.refresh_token.length <= 8000 ? { renouvellement: c.refresh_token } : {}),
        // Sans durée annoncée : une heure, puis un renouvellement.
        expire: Date.now() + Math.min(Math.max(0, Number(c.expires_in) || 3600), 90 * 86400) * 1000,
      }
    : null;

/** Le code rendu par l'éditeur, échangé contre les jetons. */
export async function echangerOutils(env: EnvOutils, d: { config: ConfigOAuth; serveur: string; code: string; verificateur: string }): Promise<JetonsOutils> {
  if (!d.code || d.code.length > 2000 || !/^[A-Za-z0-9_-]{43,128}$/.test(d.verificateur)) throw new Error("code invalide");
  const { statut, c } = await demanderJetons(d, { grant_type: "authorization_code", code: d.code, redirect_uri: env.OUTILS_RETOUR, code_verifier: d.verificateur });
  const j = jetonsDe(c);
  if (statut !== 200 || !j) throw new Error("code invalide ou expiré");
  return j;
}

/** Un jeton d'accès neuf ; null si l'autorisation n'existe plus chez l'éditeur. */
export async function renouvelerOutils(d: { config: ConfigOAuth; serveur: string; renouvellement: string }): Promise<JetonsOutils | null> {
  if (!d.renouvellement || d.renouvellement.length > 8000) return null;
  const { statut, c } = await demanderJetons(d, { grant_type: "refresh_token", refresh_token: d.renouvellement });
  if (statut === 400 || statut === 401) return null;
  const j = jetonsDe(c);
  if (statut !== 200 || !j) throw new Error("serveur d'outils indisponible");
  return j;
}


/**
 * Retirer l'accès donné à MEGGA chez l'éditeur (RFC 7009) : au débranchement d'un serveur et à l'effacement du titulaire.
 * Vrai seulement si l'éditeur l'a confirmé ; faux s'il n'annonce aucune adresse pour cela (le titulaire le retire lui-même).
 */
export async function revoquerOutils(d: { config: ConfigOAuth; serveur: string; jeton: string }): Promise<boolean> {
  if (!d.config.revocation || !d.jeton || d.jeton.length > 8000) return false;
  const url = adresseEditeur(d.config.revocation, duCatalogue(d.serveur).connexion);
  const r = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: d.jeton, token_type_hint: "refresh_token", client_id: d.config.client, ...(d.config.secret ? { client_secret: d.config.secret } : {}) }),
    signal: AbortSignal.timeout(DELAI),
  }).catch(() => null);
  console.log(JSON.stringify({ relais: "outils-retrait", statut: r?.status ?? 0 }));
  await r?.body?.cancel();
  return r?.status === 200;
}
