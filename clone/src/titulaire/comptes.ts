// Les comptes branchés par le titulaire lui-même (lot C2.2, docs/clone-agent/03, « Brancher les comptes »).
//
// Google : une seule autorisation par titulaire (la ligne « google » de la table comptes), qui grandit service par
// service (Gmail, puis l'agenda) ; ses jetons sont chiffrés avec la clé du titulaire et ne quittent l'instance que vers
// le relais. Le connecteur « demo » (la boîte d'exemple du prototype) reste à part.

import { PORTEES, SERVICES_GOOGLE, type ServiceGoogle } from "../../commun/relais";
import type { Magasin } from "./magasin";

export interface JetonsGardes {
  renouvellement?: string;
  acces: string;
  expire: number;
  portees: string[];
  courriel: string;
}

export async function jetonsGoogle(m: Magasin): Promise<JetonsGardes | null> {
  const l = m.sql<{ jetons_c: string | null }>("SELECT jetons_c FROM comptes WHERE fournisseur = 'google' AND etat = 'branche'")[0];
  return l?.jetons_c ? (JSON.parse(await m.d(l.jetons_c, "comptes:google")) as JetonsGardes) : null;
}

/** Les services Google que l'autorisation couvre vraiment (le titulaire peut décocher un accès chez Google). */
export const servicesDe = (j: JetonsGardes | null): ServiceGoogle[] => (j ? SERVICES_GOOGLE.filter((s) => j.portees.includes(PORTEES[s])) : []);

/** Ce qui est branché, service par service, avec le compte : pour l'app et pour l'agent d'accueil. Jamais un jeton. */
export async function comptesBranches(m: Magasin): Promise<{ service: string; etat: string; compte?: string }[]> {
  const j = await jetonsGoogle(m);
  const l: { service: string; etat: string; compte?: string }[] = servicesDe(j).map((service) => ({ service, etat: "branche", ...(j?.courriel ? { compte: j.courriel } : {}) }));
  for (const c of m.sql<{ fournisseur: string; etat: string }>("SELECT fournisseur, etat FROM comptes WHERE fournisseur <> 'google' ORDER BY cree_le"))
    l.push({ service: c.fournisseur, etat: c.etat });
  return l;
}

export async function estBranche(m: Magasin, service: string): Promise<boolean> {
  return (await comptesBranches(m)).some((c) => c.service === service && c.etat === "branche");
}

const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const auHasard = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
/** Le défi PKCE (S256) d'un vérificateur. */
export const defiDe = async (verificateur: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificateur))));

/** Deux chaînes égales, comparées sans s'arrêter au premier écart. */
export function egales(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
