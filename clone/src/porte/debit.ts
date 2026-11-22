// Le débit (docs/clone-agent/08, C1 : « la limitation du débit ») : compté par Cloudflare, avant tout réveil d'une
// instance, pour qu'un abus ne coûte ni calcul ni modèle. Par adresse pour ce qui vient sans session (inscription,
// Stripe), par titulaire ensuite. L'adresse n'est jamais gardée : seule son empreinte sert de clé, le temps du compte.
//
// L'instance garde son propre compte (30 messages par minute) : une seconde ligne, si la porte était contournée.

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";

/** Vrai si la requête passe. Sans adresse (le moteur local des essais), rien n'est compté ; en production, Cloudflare la donne toujours. */
export async function parAdresse(env: Env, r: Request): Promise<boolean> {
  const adresse = r.headers.get("cf-connecting-ip");
  if (!adresse) return env.MODE === "essai";
  return (await env.DEBIT_ADRESSE.limit({ key: await hmac(env.CLE_ANNUAIRE, `adresse:${adresse}`) })).success;
}

export async function parTitulaire(env: Env, titulaire: string): Promise<boolean> {
  return (await env.DEBIT_TITULAIRE.limit({ key: titulaire })).success;
}
