// La vérification d'une clé pour une intégration qui n'en a pas (sous-lot 26.4) : Brevo, MailerLite et DeepL n'ont pas
// d'`auth.validate`, et celle de WooCommerce ne regarde que le début de l'adresse, sans requête. Une lecture sans effet chez
// l'éditeur, avec la clé posée comme l'intégration la pose. Elle passe par le même `fetch` filtré que tout le Worker
// (src/creer.ts) : seulement les hôtes de la famille, ou de la clé de l'appel.

import { adresseSure } from "../../commun/applications";
import type { Integration } from "./moteur";

/** La requête qui vérifie une clé : la clé telle que la vérification la reçoit (le secret seul, ou les champs). */
export type Sonde = (auth: unknown) => { url: string; entetes: Record<string, string> };

/**
 * L'intégration, avec une vérification de la clé pour son genre de clé : acceptée si l'éditeur répond 2xx, refusée sur un
 * 401 ou un 403. Toute autre réponse lève une erreur portant son statut : une erreur de serveur devient « injoignable »
 * (moteur.ts, verifier), le reste un refus. `remplacer` : la nôtre prend la place de celle de l'intégration (WooCommerce,
 * qui accepte toute clé sans requête).
 */
export function avecSonde(i: Integration, genre: "SECRET_TEXT" | "CUSTOM_AUTH", sonde: Sonde, remplacer = false): Integration {
  const auths = Array.isArray(i.auth) ? i.auth : i.auth ? [i.auth] : [];
  const validate = async ({ auth }: { auth: unknown }) => {
    const { url, entetes } = sonde(auth);
    const r = await fetch(url, { headers: { accept: "application/json", ...entetes } });
    await r.body?.cancel();
    if (r.ok) return { valid: true };
    if (r.status === 401 || r.status === 403) return { valid: false };
    throw Object.assign(new Error("vérification"), { status: r.status });
  };
  return {
    actions: () => i.actions(),
    auth: auths.map((a) => (a.type === genre && (remplacer || !a.validate) ? { ...a, validate } : a)),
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
