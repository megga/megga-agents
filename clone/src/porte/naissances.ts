// Le débit des naissances (POST /interne/titulaires), compté par Cloudflare comme celui de debit.ts. Deux bornes, par minute :
// - par adresse du visiteur (DEBIT_NAISSANCES_ADRESSE), que la console relaie signée (dictee.ts, relayee) : une même personne
//   n'use pas la part des autres. Sans adresse relayée, toutes ces demandes se partagent une seule part ;
// - toutes ensemble (DEBIT_NAISSANCES) : une console en boucle, ou beaucoup d'adresses à la fois, ne vident pas les places
//   gratuites du mois d'un coup.
// L'adresse d'abord : une demande refusée pour son adresse ne compte pas dans la part de tous. L'adresse n'est jamais gardée :
// seule son empreinte sert de clé, comme au débit.

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";
import { cleAdresseDictee, relayee } from "./dictee";

/** « passe », ou la borne atteinte (429) : « adresse » ou « toutes ». */
export async function debitNaissances(env: Env, r: Request): Promise<"passe" | "adresse" | "toutes"> {
  const adresse = await relayee(env, r);
  const cle = await hmac(env.CLE_ANNUAIRE, `naissance:${adresse ? cleAdresseDictee(adresse) : "sans-adresse"}`);
  if (!(await env.DEBIT_NAISSANCES_ADRESSE.limit({ key: cle })).success) return "adresse";
  return (await env.DEBIT_NAISSANCES.limit({ key: "console" })).success ? "passe" : "toutes";
}
