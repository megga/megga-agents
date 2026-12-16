// La vérification d'une clé pour une intégration qui n'en a pas, ou dont la vérification ne répond pas à la question
// (sous-lot 26.4, W11) : Brevo, MailerLite et DeepL n'ont pas d'`auth.validate` ; celle de WooCommerce ne regarde que le
// début de l'adresse, sans requête ; celle de PandaDoc avale toute erreur (un 429 ou une panne y devient une clé refusée) ;
// celle de WordPress lit une route publique, qui répond sans la clé ; celle de Freshservice (lot A3 du plan 29) avale aussi
// toute erreur, comme celle de Chargebee (lot A5) ; celle de Workable (lot A6) ne lit pas le compte de l'adresse tapée ;
// celles de Formbricks et de Ghost (lot A7) prennent aussi un 429 pour un refus, comme celle de Toggl Track (lot A9). Une lecture sans effet chez l'éditeur, avec
// la clé posée comme l'intégration la pose. Elle passe par le même `fetch` filtré que tout le Worker (src/creer.ts) : seulement les
// hôtes de la famille, ou de la clé de l'appel, sans suivre de redirection.

import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { adresseSure } from "../../commun/applications";
import { Injoignable, type Integration } from "./moteur";

/** La requête qui vérifie une clé : la clé telle que la vérification la reçoit (le secret seul, ou les champs). */
export type Sonde = (auth: unknown) => { url: string; entetes: Record<string, string> };

/** Ce qu'une réponse dit de la clé, lue avec son corps (ReglesSonde.juger). */
export type Jugement = "acceptee" | "refusee" | "injoignable";

/**
 * `remplacer` : la nôtre prend la place de celle de l'intégration (WooCommerce, PandaDoc, WordPress). `injoignable` : les
 * statuts, hors 2xx, 401 et 403, qui ne disent rien de la clé (un 429, une route absente) : la vérification est alors
 * « injoignable », jamais un refus compté. `juger` (W11, WordPress) : la réponse jugée sur son statut et son corps, lu en
 * JSON (null sinon), au lieu des deux règles précédentes ; avec la clé telle que la sonde la reçoit (lot A6, Workable : le
 * compte de l'adresse tapée cherché dans la réponse). `max` : les octets du corps lus pour juger (16 Kio sinon).
 */
export type ReglesSonde = { remplacer?: boolean; injoignable?: (statut: number) => boolean; juger?: (statut: number, corps: unknown, auth: unknown) => Jugement; max?: number };

/** Le corps d'une réponse en texte, `max` octets au plus (16 Kio par défaut) ; null au-delà ou sans corps. */
async function corpsTexte(r: Response, max = 16_384): Promise<string | null> {
  const lecteur = r.body?.getReader();
  if (!lecteur) return null;
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    morceaux.push(value);
    taille += value.byteLength;
    if (taille > max) {
      await lecteur.cancel();
      return null;
    }
  }
  const octets = new Uint8Array(taille);
  let i = 0;
  for (const m of morceaux) {
    octets.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(octets);
}

/** Le corps d'une réponse lu en JSON, `max` octets au plus (16 Kio par défaut) ; null s'il n'en est pas. */
async function corpsJson(r: Response, max?: number): Promise<unknown> {
  const t = await corpsTexte(r, max);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

/**
 * L'intégration, avec une vérification de la clé pour son genre de clé : acceptée si l'éditeur répond 2xx, refusée sur un
 * 401 ou un 403. Un statut que `injoignable` retient lève Injoignable. Toute autre réponse lève une erreur portant son
 * statut : une erreur de serveur ou une redirection devient « injoignable » (moteur.ts, verifier), le reste un refus.
 */
export function avecSonde(i: Integration, genre: "SECRET_TEXT" | "CUSTOM_AUTH", sonde: Sonde, regles: ReglesSonde = {}): Integration {
  const auths = Array.isArray(i.auth) ? i.auth : i.auth ? [i.auth] : [];
  const validate = async ({ auth }: { auth: unknown }) => {
    const { url, entetes } = sonde(auth);
    const r = await fetch(url, { headers: { accept: "application/json", ...entetes } });
    if (regles.juger) {
      const j = regles.juger(r.status, await corpsJson(r, regles.max), auth);
      if (j === "injoignable") throw new Injoignable(r.status);
      return { valid: j === "acceptee" };
    }
    await r.body?.cancel();
    if (r.ok) return { valid: true };
    if (r.status === 401 || r.status === 403) return { valid: false };
    if (regles.injoignable?.(r.status)) throw new Injoignable(r.status);
    throw Object.assign(new Error("vérification"), { status: r.status });
  };
  return {
    actions: () => i.actions(),
    auth: auths.map((a) => (a.type === genre && (regles.remplacer || !a.validate) ? { ...a, validate } : a)),
  };
}

const secret = (auth: unknown) => (typeof auth === "string" ? auth : "");
const champ = (auth: unknown, nom: string) => {
  const v = auth && typeof auth === "object" ? (auth as Record<string, unknown>)[nom] : undefined;
  return typeof v === "string" ? v : "";
};

/** Brevo : le compte (GET /v3/account), clé dans l'en-tête « api-key », comme la piece. */
export const sondeBrevo: Sonde = (auth) => ({ url: "https://api.brevo.com/v3/account", entetes: { "api-key": secret(auth) } });

/** MailerLite : un groupe au plus (GET /api/groups), jeton en « Bearer », comme la piece. */
export const sondeMailerLite: Sonde = (auth) => ({ url: "https://connect.mailerlite.com/api/groups?limit=1", entetes: { authorization: `Bearer ${secret(auth)}` } });

/** DeepL : l'usage du compte (GET /v2/usage), sur l'hôte du plan, clé en « DeepL-Auth-Key », comme la piece. */
export const sondeDeepL: Sonde = (auth) => ({
  url: `${champ(auth, "type") === "free" ? "https://api-free.deepl.com" : "https://api.deepl.com"}/v2/usage`,
  entetes: { authorization: `DeepL-Auth-Key ${champ(auth, "key")}` },
});

/**
 * WooCommerce : un produit au plus, son identifiant seul (GET /wp-json/wc/v3/products), sur l'adresse de la boutique, clé et
 * secret en « Basic », comme la piece. Une adresse qui n'est pas sûre ne part pas (le filtre la refuserait aussi).
 */
export const sondeWooCommerce: Sonde = (auth) => {
  const base = adresseSure(champ(auth, "baseUrl")) ?? "https://adresse-refusee.invalid";
  return {
    url: `${base}/wp-json/wc/v3/products?per_page=1&_fields=id`,
    entetes: { authorization: `Basic ${btoa(`${champ(auth, "consumerKey")}:${champ(auth, "consumerSecret")}`)}` },
  };
};

/**
 * PandaDoc : le membre à qui appartient la clé (GET /public/v1/members/current), la clé en « API-Key », ôtée de ses blancs
 * comme la piece le fait. Un 429 (le bac à sable de PandaDoc : 10 requêtes par minute) ne dit rien de la clé.
 */
export const sondePandaDoc: Sonde = (auth) => ({ url: "https://api.pandadoc.com/public/v1/members/current", entetes: { authorization: `API-Key ${secret(auth).trim()}` } });
export const injoignablePandaDoc = (statut: number) => statut === 429;

/** Un compte Freshservice : son sous-domaine, en minuscules, sous freshservice.com (la piece le construit ainsi : buildBaseUrl). */
const HOTE_FRESHSERVICE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.freshservice\.com$/;
/**
 * Freshservice (lot A3 du plan 29) : l'agent à qui appartient la clé (GET /api/v2/agents/me), sur l'hôte de l'adresse tapée,
 * la clé en « Basic » avec le mot de passe « X », comme la piece (freshserviceRequest). La piece n'accepte qu'un hôte sous
 * freshservice.com : une autre adresse ne part pas, même si le filtre de sortie la permettrait. Un 429 ou une erreur de
 * serveur ne dit rien de la clé (injoignableFreshservice).
 */
export const sondeFreshservice: Sonde = (auth) => {
  const base = adresseSure(champ(auth, "domain"));
  const hote = base ? new URL(base).hostname : "";
  return {
    url: `${HOTE_FRESHSERVICE.test(hote) ? `https://${hote}` : "https://adresse-refusee.invalid"}/api/v2/agents/me`,
    entetes: { authorization: `Basic ${btoa(`${champ(auth, "api_key")}:X`)}` },
  };
};
export const injoignableFreshservice = (statut: number) => statut === 429 || statut >= 500;

/** Un compte Workable : son sous-domaine, en minuscules, sous workable.com (la forme que la piece accepte : normalizeSubdomain). */
const HOTE_WORKABLE = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workable\.com$/;
/**
 * Le sous-domaine du compte Workable de l'adresse tapée (« https://acme.workable.com » : « acme »), ou undefined pour une
 * adresse qui n'est pas sûre (adresseSure), qui porte un chemin, ou dont l'hôte n'est pas un sous-domaine direct de
 * workable.com (lot A6 du plan 29).
 */
export function compteWorkable(adresse: unknown): string | undefined {
  const base = adresseSure(adresse);
  if (base === null) return undefined;
  const u = new URL(base);
  if (u.pathname !== "/" && u.pathname !== "") return undefined;
  return HOTE_WORKABLE.exec(u.hostname)?.[1];
}
/**
 * Workable (lot A6 du plan 29) : les comptes que le jeton voit (GET https://workable.com/spi/v3/accounts, en « Bearer », le
 * jeton ôté de ses blancs, comme la piece : listAccounts), jugés par jugerWorkable. Une adresse hors de
 * « <sous-domaine>.workable.com » ne part pas : la sonde vise alors une adresse qui n'existe pas, que le filtre de sortie
 * refuse.
 */
export const sondeWorkable: Sonde = (auth) => ({
  url: compteWorkable(champ(auth, "account_url")) ? "https://workable.com/spi/v3/accounts" : "https://adresse-refusee.invalid/spi/v3/accounts",
  entetes: { authorization: `Bearer ${champ(auth, "access_token").trim()}` },
});
/**
 * La réponse de Workable : acceptée seulement en 2xx avec une liste de comptes qui porte le sous-domaine de l'adresse tapée ;
 * refusée sur un 401 ou un 403, ou quand le jeton ne voit pas ce compte (la liste lue sans lui, vide comprise). Un 429, une
 * erreur de serveur, tout autre statut et une réponse qui n'a pas la forme d'une liste de comptes ne disent rien de la clé :
 * injoignable.
 */
export function jugerWorkable(statut: number, corps: unknown, auth: unknown): Jugement {
  if (statut === 401 || statut === 403) return "refusee";
  if (statut < 200 || statut >= 300) return "injoignable";
  const comptes = corps && typeof corps === "object" && !Array.isArray(corps) ? (corps as Record<string, unknown>).accounts : undefined;
  if (!Array.isArray(comptes)) return "injoignable";
  const voulu = compteWorkable(champ(auth, "account_url"));
  const sous = (c: unknown) => {
    const v = c && typeof c === "object" ? (c as Record<string, unknown>).subdomain : undefined;
    return typeof v === "string" ? v.trim().toLowerCase() : undefined;
  };
  return voulu !== undefined && comptes.some((c) => sous(c) === voulu) ? "acceptee" : "refusee";
}
/** Les octets lus de la liste des comptes : une description de compte peut être longue. */
export const MAX_WORKABLE = 262_144;

/**
 * Un site Chargebee : son nom, en minuscules, sous chargebee.com ; la même expression que la piece (normalizeChargebeeSite),
 * qui ne construit que `https://<site>.chargebee.com/api/v2` (getChargebeeBaseUrl).
 */
const HOTE_CHARGEBEE = /^[a-z0-9][a-z0-9-]{0,62}\.chargebee\.com$/;
/**
 * Chargebee (lot A5 du plan 29) : un client au plus (GET /api/v2/customers?limit=1, la lecture de la vérification de la piece),
 * sur l'hôte de l'adresse tapée, la clé ôtée de ses blancs en « Basic » sans mot de passe, comme la piece
 * (getChargebeeAuthHeader). Une autre adresse que `<site>.chargebee.com` ne part pas. La vérification de la piece rend un
 * refus sur toute erreur : un 429 ou une erreur de serveur ne dit rien de la clé (injoignableChargebee).
 */
export const sondeChargebee: Sonde = (auth) => {
  const base = adresseSure(champ(auth, "site"));
  const hote = base ? new URL(base).hostname : "";
  return {
    url: `${HOTE_CHARGEBEE.test(hote) ? `https://${hote}` : "https://adresse-refusee.invalid"}/api/v2/customers?limit=1`,
    entetes: { authorization: `Basic ${btoa(`${champ(auth, "api_key").trim()}:`)}` },
  };
};
export const injoignableChargebee = (statut: number) => statut === 429 || statut >= 500;

/**
 * L'adresse d'un serveur Formbricks telle que la piece la construit (@activepieces/piece-formbricks 0.4.7, normalizeAppUrl) :
 * l'adresse tapée, sûre (adresseSure), sans « /api », « /api/v1 », « /api/v2 » ni « /management » à la fin ; null sinon.
 */
export function baseFormbricks(adresse: unknown): string | null {
  const base = adresseSure(adresse);
  if (base === null) return null;
  const u = new URL(base);
  const chemin = u.pathname.replace(/\/+$/, "").replace(/\/api(\/v[12])?(\/management)?$/i, "").replace(/\/+$/, "");
  return `https://${u.host}${chemin}`;
}
/**
 * Formbricks (lot A7 du plan 29) : ce que la clé voit (GET /api/v1/management/me, la lecture de la vérification de la piece),
 * sur l'adresse tapée, la clé ôtée de ses blancs dans l'en-tête « x-api-key », comme la piece (formbricksRequest). La
 * vérification de la piece rend un refus sur toute erreur : un 429 ou une panne ne disent rien de la clé (jugerFormbricks).
 */
export const sondeFormbricks: Sonde = (auth) => ({
  url: `${baseFormbricks(champ(auth, "appUrl")) ?? "https://adresse-refusee.invalid"}/api/v1/management/me`,
  entetes: { "x-api-key": champ(auth, "apiKey").trim() },
});
/**
 * La réponse de Formbricks : acceptée seulement en 2xx avec un objet JSON (ce que voit la clé) ; refusée sur un 401 ou un 403.
 * Un 429, une erreur de serveur, tout autre statut et une réponse qui n'est pas un objet ne disent rien de la clé : injoignable.
 */
export function jugerFormbricks(statut: number, corps: unknown): Jugement {
  if (statut === 401 || statut === 403) return "refusee";
  if (statut < 200 || statut >= 300) return "injoignable";
  return corps && typeof corps === "object" && !Array.isArray(corps) ? "acceptee" : "injoignable";
}

/**
 * Toggl Track (lot A9 du plan 29), en « Classic » : le compte du jeton (GET https://api.track.toggl.com/api/v9/me, la lecture
 * de la vérification de la piece), le jeton ôté de ses blancs en « Basic » avec le mot de passe « api_token », comme la piece
 * (@activepieces/piece-toggl-track 0.3.0, authorizationHeader). La vérification de la piece rend un refus sur toute erreur :
 * un 429 ou une panne ne disent rien de la clé (jugerToggl).
 */
export const sondeToggl: Sonde = (auth) => ({
  url: "https://api.track.toggl.com/api/v9/me",
  entetes: { authorization: `Basic ${btoa(`${secret(auth).trim()}:api_token`)}` },
});
/**
 * La réponse de Toggl Track, sur le modèle de jugerFormbricks : acceptée seulement en 2xx avec un objet JSON (le compte du
 * jeton) ; refusée sur un 401 ou un 403. Un 429, une erreur de serveur, tout autre statut et une réponse qui n'est pas un
 * objet ne disent rien de la clé : injoignable.
 */
export function jugerToggl(statut: number, corps: unknown): Jugement {
  if (statut === 401 || statut === 403) return "refusee";
  if (statut < 200 || statut >= 300) return "injoignable";
  return corps && typeof corps === "object" && !Array.isArray(corps) ? "acceptee" : "injoignable";
}

/** L'identifiant d'une clé d'administration Ghost : 24 chiffres hexadécimaux en minuscules (un identifiant d'objet de Ghost). */
export const ID_CLE_GHOST = /^[0-9a-f]{24}$/;
/** Le secret d'une clé d'administration Ghost : 64 chiffres hexadécimaux (supposé d'après les clés que Ghost crée). */
const SECRET_GHOST = /^[0-9A-Fa-f]{64}$/;
const base64url = (x: string | Buffer) => Buffer.from(x).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
/**
 * Le jeton d'une requête à l'API d'administration de Ghost, comme la piece le signe (@activepieces/piece-ghostcms 0.4.5,
 * signToken) : HS256, le secret lu en hexadécimal, l'identifiant de la clé en « kid », l'audience « /admin/ », cinq minutes.
 * null pour un identifiant ou un secret hors de leur forme. `maintenant` : en secondes, pour les essais.
 */
export function jetonGhost(id: string, secret: string, maintenant = Math.floor(Date.now() / 1000)): string | null {
  if (!ID_CLE_GHOST.test(id) || !SECRET_GHOST.test(secret)) return null;
  const tete = base64url(JSON.stringify({ alg: "HS256", typ: "JWT", kid: id }));
  const charge = base64url(JSON.stringify({ iat: maintenant, exp: maintenant + 300, aud: "/admin/" }));
  const signature = base64url(createHmac("sha256", Buffer.from(secret, "hex")).update(`${tete}.${charge}`).digest());
  return `${tete}.${charge}.${signature}`;
}
/**
 * Ghost (lot A7 du plan 29) : un membre de l'équipe au plus (GET /ghost/api/admin/users/?limit=1, la lecture de la
 * vérification de la piece), sur l'adresse tapée, le jeton signé par jetonGhost en « Ghost <jeton> ». Une adresse qui n'est
 * pas sûre, ou une clé hors de sa forme, ne part pas. La vérification de la piece rend un refus sur toute erreur : un 429 ou
 * une erreur de serveur ne disent rien de la clé (jugerGhost).
 */
export const sondeGhost: Sonde = (auth) => {
  const base = adresseSure(champ(auth, "site_url"));
  const jeton = jetonGhost(champ(auth, "admin_key_id"), champ(auth, "admin_key_secret"));
  return {
    url: `${base !== null && jeton !== null ? base : "https://adresse-refusee.invalid"}/ghost/api/admin/users/?limit=1`,
    entetes: jeton === null ? ({} as Record<string, string>) : { authorization: `Ghost ${jeton}` },
  };
};
/**
 * La réponse de Ghost (relecture du 16.12.2026, sur le modèle de jugerFormbricks) : acceptée seulement en 2xx avec un objet
 * JSON qui porte une liste « users » (l'équipe que lit la sonde) ; refusée sur un 401 ou un 403. Un 429, une erreur de
 * serveur, tout autre statut et un 2xx d'une autre forme (une page d'accueil, un site qui n'est pas un Ghost) ne disent rien
 * de la clé : injoignable.
 */
export function jugerGhost(statut: number, corps: unknown): Jugement {
  if (statut === 401 || statut === 403) return "refusee";
  if (statut < 200 || statut >= 300) return "injoignable";
  const objet = corps && typeof corps === "object" && !Array.isArray(corps) ? (corps as Record<string, unknown>) : undefined;
  return Array.isArray(objet?.users) ? "acceptee" : "injoignable";
}

/**
 * WordPress : l'utilisateur de la clé, son identifiant seul (GET /wp-json/wp/v2/users/me), sur l'adresse du site sans barre
 * finale (adresseSure), identifiant et mot de passe d'application en « Basic », comme la piece. Une route qui ne répond
 * qu'avec une clé acceptée. La réponse est jugée avec son corps (jugerWordPress).
 */
export const sondeWordPress: Sonde = (auth) => {
  const base = adresseSure(champ(auth, "website_url")) ?? "https://adresse-refusee.invalid";
  return {
    url: `${base}/wp-json/wp/v2/users/me?_fields=id`,
    entetes: { authorization: `Basic ${btoa(`${champ(auth, "username")}:${champ(auth, "password")}`)}` },
  };
};
/**
 * La réponse de WordPress (W11) : acceptée seulement en 2xx avec un utilisateur, en JSON, à l'identifiant entier. Refusée sur
 * un 401 ou un 403 que WordPress écrit (une erreur JSON à « code » : `incorrect_password`, `invalid_username`,
 * `invalid_email`, `application_passwords_disabled`…), sauf `rest_not_logged_in` : la clé n'est pas arrivée
 * (un hébergeur qui retire l'en-tête Authorization), rien n'est dit d'elle. Un 401 ou un 403 que WordPress n'a pas écrit (un
 * pare-feu, une protection par mot de passe du serveur), un 2xx sans utilisateur (une page d'accueil rendue à la place de
 * l'API REST) et tout autre statut (un site sans API REST, des permaliens « Simple », un 429 de l'hébergeur) ne disent rien
 * de la clé : injoignable.
 */
export function jugerWordPress(statut: number, corps: unknown): Jugement {
  const objet = corps && typeof corps === "object" && !Array.isArray(corps) ? (corps as Record<string, unknown>) : undefined;
  if (statut >= 200 && statut < 300) return Number.isInteger(objet?.id) ? "acceptee" : "injoignable";
  const code = typeof objet?.code === "string" ? objet.code : undefined;
  if (statut === 401 && code !== undefined && code !== "rest_not_logged_in") return "refusee";
  if (statut === 403 && code !== undefined) return "refusee";
  return "injoignable";
}

// ---------- La page d'accord de l'éditeur (26.8) : lue sur le site, sans clé, par le même filtre de sortie ----------

/** Le chemin de la page d'accord de WordPress : des segments sûrs, finis par authorize-application.php. */
const PAGE_WORDPRESS = /^(\/[A-Za-z0-9._~-]+)*\/authorize-application\.php$/;

/**
 * WordPress (depuis 5.6) : l'index de l'API REST du site (GET /wp-json/, son seul champ « authentication ») nomme la page
 * d'accord des mots de passe d'application quand le site les offre. Acceptée seulement en https, sur l'hôte du site, sans
 * port, identifiants, requête ni fragment, à un chemin de authorize-application.php : rendue refaite de ces seuls morceaux.
 * null sinon (un site sans API REST, en permaliens « Simple », sans https, ou qui a coupé les mots de passe d'application).
 */
export async function accordWordPress(adresse: string): Promise<string | null> {
  const r = await fetch(`${adresse}/wp-json/?_fields=authentication`, { headers: { accept: "application/json" } });
  if (!r.ok) {
    await r.body?.cancel();
    return null;
  }
  // Un site qui ignore « _fields » rend tout l'index : lu jusqu'à 1 Mio.
  const corps = (await corpsJson(r, 1_048_576)) as { authentication?: { "application-passwords"?: { endpoints?: { authorization?: unknown } } } } | null;
  const point = corps?.authentication?.["application-passwords"]?.endpoints?.authorization;
  if (typeof point !== "string" || point.length > 500) return null;
  let u: URL;
  try {
    u = new URL(point);
  } catch {
    return null;
  }
  const site = new URL(adresse);
  if (u.protocol !== "https:" || u.hostname !== site.hostname || u.port || u.username || u.password || u.search || u.hash || !PAGE_WORDPRESS.test(u.pathname)) return null;
  return `https://${u.hostname}${u.pathname}`;
}

/**
 * WooCommerce : sa page d'accord (/wc-auth/v1/authorize) ouverte sans paramètre répond 401 et nomme le premier paramètre
 * manquant, « app_name » (class-wc-auth.php, make_validation) ; un site sans WooCommerce, ou en permaliens « Simple », rend
 * autre chose. Rendue telle quelle, sur l'adresse de la boutique ; null sinon.
 */
export async function accordWooCommerce(adresse: string): Promise<string | null> {
  const point = `${adresse}/wc-auth/v1/authorize`;
  const r = await fetch(point);
  if (r.status !== 401) {
    await r.body?.cancel();
    return null;
  }
  return (await corpsTexte(r, 65_536))?.includes("app_name") ? point : null;
}

/** Les pages d'accord, par application (ApplicationCle.accord). */
export const PAGES_ACCORD: Readonly<Record<string, (adresse: string) => Promise<string | null>>> = { wordpress: accordWordPress, woocommerce: accordWooCommerce };
