// Les comptes branchés par le titulaire lui-même (lot C2.2, docs/clone-agent/03, « Brancher les comptes »).
//
// La boîte du titulaire : Google (lot C2.2) ou Microsoft (lot C4.5), une seule à la fois (choix de Julien du 23.11.2026).
// Une seule autorisation par titulaire (la ligne « google » ou « microsoft » de la table comptes), qui grandit service par
// service (les mails, puis l'agenda) ; ses jetons sont chiffrés avec la clé du titulaire et ne quittent l'instance que vers
// le relais. Le connecteur « demo » (la boîte d'exemple du prototype) reste à part.

import { AGENDA, ECRITURE, type Fournisseur, LECTURE, MAIL, type Service, SERVICES, fournisseurDe } from "../../commun/relais";
import type { Magasin } from "./magasin";

export const FOURNISSEURS: Fournisseur[] = ["google", "microsoft"];
export type Domaine = "mail" | "agenda";
/** Le service des mails ou de l'agenda chez ce fournisseur. */
export const serviceDe = (f: Fournisseur, d: Domaine): Service => (d === "mail" ? MAIL[f] : AGENDA[f]);
/** Le nom d'un service, pour un message au titulaire. */
export const NOMS: Record<Service, string> = { gmail: "Gmail", google_agenda: "Agenda Google", outlook: "Outlook", outlook_agenda: "Agenda Outlook" };

export interface JetonsGardes {
  renouvellement?: string;
  acces: string;
  expire: number;
  portees: string[];
  courriel: string;
  sujet: string;
}

/** Des jetons, avec le fournisseur de la boîte. */
export type Jetons = JetonsGardes & { fournisseur: Fournisseur };

/** Les jetons de la boîte branchée, qui servent à lire ; null s'il n'y en a pas, ou si elle est à rebrancher. */
export async function jetonsBoite(m: Magasin): Promise<Jetons | null> {
  const g = await compteBoite(m);
  return g?.etat === "branche" ? g.jetons : null;
}

/** La boîte gardée, branchée ou à rebrancher (l'autorisation retirée chez le fournisseur) : le même compte, qu'on peut débrancher. */
export async function compteBoite(m: Magasin): Promise<{ fournisseur: Fournisseur; etat: string; jetons: Jetons } | null> {
  const l = m.sql<{ fournisseur: Fournisseur; etat: string; jetons_c: string | null }>("SELECT fournisseur, etat, jetons_c FROM comptes WHERE fournisseur IN ('google', 'microsoft') ORDER BY cree_le LIMIT 1")[0];
  if (!l?.jetons_c) return null;
  const jetons = JSON.parse(await m.d(l.jetons_c, `comptes:${l.fournisseur}`)) as JetonsGardes;
  return { fournisseur: l.fournisseur, etat: l.etat, jetons: { ...jetons, fournisseur: l.fournisseur } };
}

/** Des accès couverts par l'autorisation (« A B » : tous les deux), sans tenir compte des majuscules. */
const couvre = (j: JetonsGardes, portees: string) => portees.split(" ").every((p) => j.portees.some((x) => x.toLowerCase() === p.toLowerCase()));

/** Les services que l'autorisation couvre vraiment (le titulaire peut décocher un accès chez le fournisseur). */
export const servicesDe = (j: JetonsGardes | null): Service[] =>
  // Chez Microsoft, l'accès qui écrit permet aussi de lire.
  j ? SERVICES.filter((s) => couvre(j, LECTURE[s]) || (fournisseurDe(s) === "microsoft" && couvre(j, ECRITURE[s].split(" ")[0]))) : [];

/** Les services où le titulaire a autorisé son clone à agir (lot C4.2) : l'accès en écriture, en plus de la lecture. */
export const ecrituresDe = (j: JetonsGardes | null): Service[] => (j ? servicesDe(j).filter((s) => couvre(j, ECRITURE[s])) : []);

/** Les mails ou l'agenda de la boîte branchée. */
export const brancheDe = (j: Jetons | null, d: Domaine): boolean => !!j && servicesDe(j).includes(serviceDe(j.fournisseur, d));

/** Les mails ou l'agenda, branchés et autorisés à agir : le clone y agit vraiment. */
export async function ecritureBoite(m: Magasin, d: Domaine): Promise<boolean> {
  const j = await jetonsBoite(m);
  return !!j && ecrituresDe(j).includes(serviceDe(j.fournisseur, d));
}

/** Ce qui est branché, service par service, avec le compte : pour l'app et pour l'agent d'accueil. Jamais un jeton. */
export async function comptesBranches(m: Magasin): Promise<{ service: string; etat: string; compte?: string; agir?: boolean }[]> {
  const g = await compteBoite(m);
  const j = g?.jetons ?? null;
  const ecrit = ecrituresDe(j);
  const l: { service: string; etat: string; compte?: string; agir?: boolean }[] = servicesDe(j).map((service) => ({
    service,
    etat: g?.etat ?? "branche",
    ...(j?.courriel ? { compte: j.courriel } : {}),
    agir: ecrit.includes(service),
  }));
  for (const c of m.sql<{ fournisseur: string; etat: string }>("SELECT fournisseur, etat FROM comptes WHERE fournisseur NOT IN ('google', 'microsoft') ORDER BY cree_le"))
    l.push({ service: c.fournisseur, etat: c.etat });
  return l;
}

/**
 * Un jeton d'accès valable une minute au moins (lot C3.1) : le gardé, ou un neuf par le relais. null si l'autorisation n'existe
 * plus chez Google (le titulaire l'a retirée) : le compte passe « à rebrancher », et rien ne se lit plus.
 */
export async function accesBoite(m: Magasin): Promise<string | null> {
  const j = await jetonsBoite(m);
  if (!j) return null;
  if (j.expire - Date.now() > 60_000) return j.acces;
  if (!j.renouvellement) return null;
  const f = j.fournisseur;
  const neuf = f === "microsoft" ? await m.env.RELAIS.renouvelerMicrosoft({ renouvellement: j.renouvellement, portees: j.portees }) : await m.env.RELAIS.renouvelerGoogle(j.renouvellement);
  if (!neuf) {
    m.sql("UPDATE comptes SET etat = 'a_rebrancher' WHERE fournisseur = ?", f);
    m.compter(`${f}_a_rebrancher`);
    return null;
  }
  // Les accès qu'il couvre encore, tels que le fournisseur les dit (le titulaire peut en avoir retiré un).
  const portees = j.portees.filter((p) => neuf.portees.length === 0 || neuf.portees.some((x) => x.toLowerCase() === p.toLowerCase()));
  const { fournisseur: _, ...garde } = j;
  // Microsoft rend un nouveau jeton de longue durée, qui remplace l'ancien.
  const renouvellement = "renouvellement" in neuf && neuf.renouvellement ? { renouvellement: neuf.renouvellement } : {};
  m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = ?", await m.c(JSON.stringify({ ...garde, ...renouvellement, acces: neuf.acces, expire: neuf.expire, portees }), `comptes:${f}`), f);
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
/** Des retraits chez Google attendent-ils encore ? */
export const enAttenteDeRetrait = async (m: Magasin): Promise<boolean> => (await aRevoquer(m)).length > 0;

export async function reessayerRevocations(m: Magasin): Promise<boolean> {
  const l = await aRevoquer(m);
  if (!l.length) return true;
  const b = await jetonsBoite(m);
  const branche = b?.fournisseur === "google" ? b.sujet : undefined;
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

export const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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
