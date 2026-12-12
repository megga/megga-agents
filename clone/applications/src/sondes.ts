// La vérification d'une clé pour une intégration qui n'en a pas, ou dont la vérification ne répond pas à la question
// (sous-lot 26.4, W11) : Brevo, MailerLite et DeepL n'ont pas d'`auth.validate` ; celle de WooCommerce ne regarde que le
// début de l'adresse, sans requête ; celle de PandaDoc avale toute erreur (un 429 ou une panne y devient une clé refusée) ;
// celle de WordPress lit une route publique, qui répond sans la clé. Une lecture sans effet chez l'éditeur, avec la clé
// posée comme l'intégration la pose. Elle passe par le même `fetch` filtré que tout le Worker (src/creer.ts) : seulement les
// hôtes de la famille, ou de la clé de l'appel, sans suivre de redirection.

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
 * JSON (null sinon), au lieu des deux règles précédentes.
 */
export type ReglesSonde = { remplacer?: boolean; injoignable?: (statut: number) => boolean; juger?: (statut: number, corps: unknown) => Jugement };

/** Le corps d'une réponse lu en JSON, ses 16 premiers Kio au plus ; null s'il n'en est pas. */
async function corpsJson(r: Response): Promise<unknown> {
  const lecteur = r.body?.getReader();
  if (!lecteur) return null;
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    morceaux.push(value);
    taille += value.byteLength;
    if (taille > 16_384) {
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
  try {
    return JSON.parse(new TextDecoder().decode(octets));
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
      const j = regles.juger(r.status, await corpsJson(r));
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
