// Le débit (docs/clone-agent/08, C1 : « la limitation du débit ») : compté par Cloudflare, avant tout réveil d'une
// instance, pour qu'un abus ne coûte ni calcul ni modèle. Par adresse pour ce qui vient sans session (inscription,
// connexion, relevés de MEGGA), par titulaire ensuite. L'adresse n'est jamais gardée : seule son empreinte sert de clé.
//
// C'est un premier filtre, approché : Cloudflare compte lieu par lieu, avec une cohérence éventuelle. La seule limite
// stricte reste celle de l'instance (30 messages par minute). Stripe n'est pas compté : sa signature sert de garde,
// et ses rafales légitimes ne doivent jamais être refusées. Les namespace_id 1001 et 1002 sont réservés à ce Worker
// dans le compte Cloudflare.

import type { Env } from "../env";
import { egal, hmac } from "../titulaire/chiffrement";

/** La clé d'une adresse : IPv4 entière, IPv6 réduite à son préfixe /64 (un client en change à chaque requête). */
export function cleAdresse(adresse: string): string {
  // Une IPv4 portée par une IPv6 (::ffff:1.2.3.4, 64:ff9b::1.2.3.4) : c'est l'IPv4 qui désigne le client.
  const ipv4 = adresse.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (ipv4) return ipv4[1];
  if (!adresse.includes(":")) return adresse;
  const [tete, queue = ""] = adresse.split("::");
  const groupes = [...tete.split(":").filter(Boolean)];
  const fin = queue.split(":").filter(Boolean);
  while (groupes.length + fin.length < 8) groupes.push("0");
  return [...groupes, ...fin].slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":");
}

/**
 * « passe », « trop » (429), ou « sans-adresse » : hors essai, Cloudflare donne toujours l'adresse d'une requête venue
 * d'Internet. Un appel par liaison de service n'en a pas : il ne doit jamais passer par ces routes publiques.
 */
export async function parAdresse(env: Env, r: Request): Promise<"passe" | "trop" | "sans-adresse"> {
  const adresse = await adresseDe(env, r);
  if (!adresse) return env.MODE === "essai" ? "passe" : "sans-adresse";
  return (await env.DEBIT_ADRESSE.limit({ key: await hmac(env.CLE_ANNUAIRE, `adresse:${cleAdresse(adresse)}`) })).success ? "passe" : "trop";
}

/**
 * L'adresse du client, posée par Cloudflare. cf-connecting-ip d'abord : Cloudflare l'écrit toujours, un client ne la choisit
 * pas. cf-connecting-ipv6 seulement quand cf-connecting-ip est une adresse de la classe E (240.0.0.0/4) : la « Pseudo IPv4 »
 * en mode « Overwrite Headers », où Cloudflare garde la vraie IPv6 à côté. Sinon, cet en-tête peut venir du client, qui en
 * changerait à chaque requête pour échapper au débit (relecture de l'audit, 26.11.2026 ; docs de Cloudflare, Pseudo IPv4).
 */
export function adresseClient(r: Request): string | null {
  const ip = r.headers.get("cf-connecting-ip");
  const premier = Number(ip?.match(/^(\d{1,3})\.\d{1,3}\.\d{1,3}\.\d{1,3}$/)?.[1]);
  if (ip && premier >= 240 && premier <= 255) return r.headers.get("cf-connecting-ipv6") ?? ip;
  return ip;
}

/**
 * L'adresse du client relayée par la console (console/src/lib/clone.ts), qui appelle la porte depuis son serveur : vue de la
 * porte, cf-connecting-ip est alors l'adresse de ce serveur, la même pour tous. L'en-tête ENTETE_ADRESSE n'est cru qu'avec le
 * jeton de la console (CLE_CONSOLE) dans ENTETE_CONSOLE, comparé en temps constant ; sinon, ou mal formé, il est ignoré sans
 * erreur ni journal, et l'adresse vue sert.
 */
export const ENTETE_ADRESSE = "x-megga-adresse-client";
export const ENTETE_CONSOLE = "x-megga-console";

/** Une adresse IPv4 ou IPv6 bien formée, telle quelle (IPv6 en minuscules) ; null sinon. */
export function adresseValide(v: string | null | undefined): string | null {
  const a = (v ?? "").trim();
  if (!a || a.length > 45) return null;
  const quatre = a.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (quatre) return quatre.slice(1).every((o) => Number(o) <= 255 && (o === "0" || !o.startsWith("0"))) ? a : null;
  if (!a.includes(":") || !/^[0-9a-fA-F:.]+$/.test(a)) return null;
  try {
    new URL(`http://[${a}]/`);
    return a.toLowerCase();
  } catch {
    return null;
  }
}

/** L'adresse du client : celle que la console relaie, si son jeton l'accompagne ; sinon celle que Cloudflare a vue. */
export async function adresseDe(env: Env, r: Request): Promise<string | null> {
  const relayee = r.headers.get(ENTETE_ADRESSE);
  const jeton = r.headers.get(ENTETE_CONSOLE);
  const cle = env.CLE_CONSOLE;
  if (relayee !== null && jeton && cle && cle.length >= 32 && egal(await hmac(cle, jeton), await hmac(cle, cle))) {
    const a = adresseValide(relayee);
    if (a) return a;
  }
  return adresseClient(r);
}

export async function parTitulaire(env: Env, titulaire: string): Promise<boolean> {
  return (await env.DEBIT_TITULAIRE.limit({ key: titulaire })).success;
}
