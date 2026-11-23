// Les comptes branchés par le titulaire lui-même (lot C2.2, docs/clone-agent/03, « Brancher les comptes »).
//
// Google : une seule autorisation par titulaire (la ligne « google » de la table comptes), qui grandit service par
// service (Gmail, puis l'agenda) ; ses jetons sont chiffrés avec la clé du titulaire et ne quittent l'instance que vers
// le relais. Le connecteur « demo » (la boîte d'exemple du prototype) reste à part.

import { PORTEES, PORTEES_ECRITURE, SERVICES_GOOGLE, type ServiceGoogle } from "../../commun/relais";
import type { Magasin } from "./magasin";

export interface JetonsGardes {
  renouvellement?: string;
  acces: string;
  expire: number;
  portees: string[];
  courriel: string;
  sujet: string;
}

/** Les jetons du compte Google branché, qui servent à lire ; null s'il n'y en a pas, ou s'il est à rebrancher. */
export async function jetonsGoogle(m: Magasin): Promise<JetonsGardes | null> {
  const g = await compteGoogle(m);
  return g?.etat === "branche" ? g.jetons : null;
}

/** Le compte Google gardé, branché ou à rebrancher (l'autorisation retirée chez Google) : le même compte, qu'on peut débrancher. */
export async function compteGoogle(m: Magasin): Promise<{ etat: string; jetons: JetonsGardes } | null> {
  const l = m.sql<{ etat: string; jetons_c: string | null }>("SELECT etat, jetons_c FROM comptes WHERE fournisseur = 'google'")[0];
  return l?.jetons_c ? { etat: l.etat, jetons: JSON.parse(await m.d(l.jetons_c, "comptes:google")) as JetonsGardes } : null;
}

/** Les services Google que l'autorisation couvre vraiment (le titulaire peut décocher un accès chez Google). */
export const servicesDe = (j: JetonsGardes | null): ServiceGoogle[] => (j ? SERVICES_GOOGLE.filter((s) => j.portees.includes(PORTEES[s])) : []);

/** Les services où le titulaire a autorisé son clone à agir (lot C4.2) : l'accès en écriture, en plus de la lecture. */
export const ecrituresDe = (j: JetonsGardes | null): ServiceGoogle[] =>
  (j ? SERVICES_GOOGLE.filter((s) => j.portees.includes(PORTEES[s]) && j.portees.includes(PORTEES_ECRITURE[s])) : []);

/** Le service Google branché et autorisé à agir : le clone y agit vraiment ; sinon null. */
export async function ecritureGoogle(m: Magasin, service: ServiceGoogle): Promise<boolean> {
  return ecrituresDe(await jetonsGoogle(m)).includes(service);
}

/** Ce qui est branché, service par service, avec le compte : pour l'app et pour l'agent d'accueil. Jamais un jeton. */
export async function comptesBranches(m: Magasin): Promise<{ service: string; etat: string; compte?: string; agir?: boolean }[]> {
  const g = await compteGoogle(m);
  const j = g?.jetons ?? null;
  const ecrit = ecrituresDe(j);
  const l: { service: string; etat: string; compte?: string; agir?: boolean }[] = servicesDe(j).map((service) => ({
    service,
    etat: g?.etat ?? "branche",
    ...(j?.courriel ? { compte: j.courriel } : {}),
    agir: ecrit.includes(service),
  }));
  for (const c of m.sql<{ fournisseur: string; etat: string }>("SELECT fournisseur, etat FROM comptes WHERE fournisseur <> 'google' ORDER BY cree_le"))
    l.push({ service: c.fournisseur, etat: c.etat });
  return l;
}

/**
 * Un jeton d'accès valable une minute au moins (lot C3.1) : le gardé, ou un neuf par le relais. null si l'autorisation n'existe
 * plus chez Google (le titulaire l'a retirée) : le compte passe « à rebrancher », et rien ne se lit plus.
 */
export async function accesGoogle(m: Magasin): Promise<string | null> {
  const j = await jetonsGoogle(m);
  if (!j) return null;
  if (j.expire - Date.now() > 60_000) return j.acces;
  if (!j.renouvellement) return null;
  const neuf = await m.env.RELAIS.renouvelerGoogle(j.renouvellement);
  if (!neuf) {
    m.sql("UPDATE comptes SET etat = 'a_rebrancher' WHERE fournisseur = 'google'");
    m.compter("google_a_rebrancher");
    return null;
  }
  // Les accès qu'il couvre encore, tels que Google les dit (le titulaire peut en avoir retiré un).
  const portees = j.portees.filter((p) => neuf.portees.length === 0 || neuf.portees.includes(p));
  m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, acces: neuf.acces, expire: neuf.expire, portees }), "comptes:google"));
  return neuf.acces;
}

export async function estBranche(m: Magasin, service: string): Promise<boolean> {
  return (await comptesBranches(m)).some((c) => c.service === service && c.etat === "branche");
}

type ARevoquer = { jeton: string; sujet: string };

/**
 * Retirer une autorisation chez Google. Sans confirmation (Google ou le relais en panne), le jeton est gardé, chiffré, avec
 * le compte qu'il ouvre, et une alarme réessaie (une heure, puis de plus en plus loin, un jour au plus) : une autorisation
 * oubliée chez Google reviendrait avec le prochain consentement (include_granted_scopes).
 */
export async function revoquer(m: Magasin, jeton: string, sujet: string): Promise<boolean> {
  const ok = await m.env.RELAIS.revoquerGoogle(jeton).catch(() => false);
  if (!ok) {
    const l = await aRevoquer(m);
    if (l.length >= 100) m.compter("revocations_perdues");
    l.push({ jeton, sujet });
    await garderARevoquer(m, l.slice(-100));
    m.compter("revocations_en_attente");
    await m.planifier("revocations", Date.now() + 3600_000, { essai: 1 });
  }
  return ok;
}

async function aRevoquer(m: Magasin): Promise<ARevoquer[]> {
  const c = m.reglage("google_a_revoquer_c");
  if (!c) return [];
  const l = JSON.parse(await m.d(c, "reglages:google_a_revoquer")) as (ARevoquer | string)[];
  // Une liste d'avant (des jetons seuls) : un compte inconnu.
  return l.map((x) => (typeof x === "string" ? { jeton: x, sujet: "" } : x));
}

async function garderARevoquer(m: Magasin, l: ARevoquer[]): Promise<void> {
  if (l.length) m.poser("google_a_revoquer_c", await m.c(JSON.stringify(l), "reglages:google_a_revoquer"));
  else m.sql("DELETE FROM reglages WHERE cle = 'google_a_revoquer_c'");
}

/**
 * Réessayer les révocations en attente ; vrai s'il n'en reste aucune. Jamais celles du compte branché en ce moment : chez
 * Google, l'ancien jeton et le nouveau tiennent à la même autorisation, et la retirer débrancherait le compte. Le titulaire
 * qui rebranche ce compte y a de nouveau consenti : elles sont abandonnées.
 */
export async function reessayerRevocations(m: Magasin): Promise<boolean> {
  const l = await aRevoquer(m);
  if (!l.length) return true;
  const branche = (await jetonsGoogle(m))?.sujet;
  const reste: ARevoquer[] = [];
  for (const x of l) {
    if (branche && x.sujet === branche) continue;
    if (!(await m.env.RELAIS.revoquerGoogle(x.jeton).catch(() => false))) reste.push(x);
  }
  await garderARevoquer(m, reste);
  return !reste.length;
}

/** L'échéance « revocations » : réessayer, et se replanifier plus loin s'il en reste. */
export async function echeanceRevocations(m: Magasin, essai: number): Promise<void> {
  if (await reessayerRevocations(m)) return;
  const prochain = Math.min(86_400_000, 3600_000 * 2 ** Math.min(essai, 5));
  await m.planifier("revocations", Date.now() + prochain, { essai: essai + 1 });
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
