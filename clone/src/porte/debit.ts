// Le débit (docs/clone-agent/08, C1 : « la limitation du débit ») : compté par Cloudflare, avant tout réveil d'une
// instance, pour qu'un abus ne coûte ni calcul ni modèle. Par adresse pour ce qui vient sans session (inscription,
// connexion, relevés de MEGGA), par titulaire ensuite. L'adresse n'est jamais gardée : seule son empreinte sert de clé.
//
// C'est un premier filtre, approché : Cloudflare compte lieu par lieu, avec une cohérence éventuelle. La seule limite
// stricte reste celle de l'instance (30 messages par minute). Stripe n'est pas compté : sa signature sert de garde,
// et ses rafales légitimes ne doivent jamais être refusées. Les namespace_id 1001 et 1002 sont réservés à ce Worker
// dans le compte Cloudflare.

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";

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
  // Avec la « Pseudo IPv4 » de Cloudflare, cf-connecting-ip porte une fausse IPv4 : la vraie IPv6 est à côté.
  const adresse = r.headers.get("cf-connecting-ipv6") ?? r.headers.get("cf-connecting-ip");
  if (!adresse) return env.MODE === "essai" ? "passe" : "sans-adresse";
  return (await env.DEBIT_ADRESSE.limit({ key: await hmac(env.CLE_ANNUAIRE, `adresse:${cleAdresse(adresse)}`) })).success ? "passe" : "trop";
}

export async function parTitulaire(env: Env, titulaire: string): Promise<boolean> {
  return (await env.DEBIT_TITULAIRE.limit({ key: titulaire })).success;
}
