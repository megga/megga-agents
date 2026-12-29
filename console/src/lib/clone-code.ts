import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Base } from "./donnees/base";

// Le code de vérification du courriel d'un clone (décision de Julien du 22.11.2026) : six chiffres, envoyés au courriel avant
// la naissance, valables 10 minutes, 5 essais au plus. Seule son empreinte est gardée. Et une limite : 5 demandes de code
// par heure et par adresse IP, et autant par courriel, l'une et l'autre gardées seulement en empreinte.

const VALIDITE_MS = 10 * 60_000;
const ESSAIS = 5;
const PAR_HEURE = 5;

type Env = Record<string, string | undefined>;

const empreinte = (texte: string, env: Env) => createHmac("sha256", `code-clone:${env.BETTER_AUTH_SECRET ?? ""}`).update(texte).digest("base64url");

export async function creerTablesCode(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_code (
    courriel TEXT PRIMARY KEY,
    empreinte TEXT NOT NULL,
    expire_le TEXT NOT NULL,
    essais INTEGER NOT NULL DEFAULT 0
  )`);
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_demande (
    adresse TEXT NOT NULL,
    le TEXT NOT NULL
  )`);
  await b.executer("CREATE INDEX IF NOT EXISTS clone_demande_adresse ON clone_demande (adresse, le)");
}

/** La part d'une adresse IP : la même que celle des naissances et de la dictée (clone/src/porte/dictee.ts, cleAdresseDictee). */
export function cleAdresseIp(adresse: string): string {
  const ipv4 = adresse.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (ipv4) return ipv4[1];
  if (!adresse.includes(":")) return adresse;
  const [tete, queue = ""] = adresse.split("::");
  const debut = tete.split(":").filter(Boolean);
  const fin = queue.split(":").filter(Boolean);
  while (debut.length + fin.length < 8) debut.push("0");
  const g = [...debut, ...fin].slice(0, 4).map((x) => parseInt(x, 16) || 0);
  g[3] &= 0xff00;
  return `${g.map((x) => x.toString(16)).join(":")}/56`;
}

/**
 * Une demande de code de plus pour cette adresse IP et ce courriel ; false au-delà de 5 dans l'heure pour l'un ou l'autre.
 * sansSession : ce que n'importe qui demande pour n'importe quelle adresse (l'inscription, le mot de passe oublié) se compte
 * par motif, à part des codes d'un compte connecté (la connexion de l'équipe, la preuve, le changement d'adresse).
 */
export async function demandePermise(b: Base, ip: string, courriel: string, sansSession: "inscription" | "oubli" | null = null, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [empreinte(`ip:${cleAdresseIp(ip)}`, env), empreinte(`courriel:${sansSession ? `${sansSession}:` : ""}${courriel}`, env)], maintenant);
}

/** Un export de plus pour ce compte (Mes données) ; false au-delà de 5 dans l'heure. À part des essais de mot de passe : l'un n'épuise jamais l'autre. */
export async function exportPermis(b: Base, utilisateur: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [empreinte(`export:${utilisateur}`, env)], maintenant);
}

/** De nouveaux codes de secours pour ce compte ; false au-delà de 5 dans l'heure (chacun part en alerte par e-mail). */
export async function renouvellementPermis(b: Base, utilisateur: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [empreinte(`secours:${utilisateur}`, env)], maintenant);
}

/** Un essai de mot de passe de plus pour ce compte (l'effacement d'un clone) ; false au-delà de 5 dans l'heure. */
export async function essaiPermis(b: Base, utilisateur: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [empreinte(`essai:${utilisateur}`, env)], maintenant);
}

async function permis(b: Base, cles: string[], maintenant: Date): Promise<boolean> {
  const depuis = new Date(maintenant.getTime() - 3600_000).toISOString();
  return b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_demande WHERE le < ?", depuis);
    for (const cle of cles) {
      const n = await tx.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_demande WHERE adresse = ?", cle);
      if (Number(n?.n ?? 0) >= PAR_HEURE) return false;
    }
    for (const cle of cles) await tx.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", cle, maintenant.toISOString());
    return true;
  });
}

/**
 * La clé d'un code lié à un compte (docs/clone-agent/24) : son motif (l'adresse actuelle ou la nouvelle d'un changement
 * d'adresse, le mot de passe oublié, la preuve d'identité, la connexion d'un membre de l'équipe), le compte et l'adresse où il part. Un code d'inscription (dont
 * la clé est le courriel seul) n'en vaut donc jamais un, un code demandé par un compte ne sert pas à un autre, et une
 * demande n'efface pas le code d'un autre motif.
 */
export const cleDeCode = (motif: "actuelle" | "nouvelle" | "oubli" | "preuve" | "connexion", utilisateur: string, courriel: string) => `${motif}:${utilisateur}:${courriel}`;

/**
 * Un nouveau code pour ce courriel, ou cette clé (cleDeCode) : le précédent ne vaut plus ; le code en clair, à envoyer. Une
 * seule écriture : deux demandes simultanées ne se heurtent pas, la dernière gagne.
 */
export async function nouveauCode(b: Base, courriel: string, env: Env = process.env, maintenant = new Date()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expire = new Date(maintenant.getTime() + VALIDITE_MS).toISOString();
  await b.ecrire(
    "INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, ?, ?, 0) ON CONFLICT (courriel) DO UPDATE SET empreinte = excluded.empreinte, expire_le = excluded.expire_le, essais = 0",
    courriel,
    empreinte(`${courriel}:${code}`, env),
    expire,
  );
  return code;
}

/** Un code vaut-il encore pour cette clé : envoyé, pas expiré, des essais devant lui ? */
export async function codeVivant(b: Base, courriel: string, maintenant = new Date()): Promise<boolean> {
  return !!(await b.un("SELECT 1 AS v FROM clone_code WHERE courriel = ? AND essais < ? AND expire_le > ?", courriel, ESSAIS, maintenant.toISOString()));
}

/**
 * Oublier ce code-là (son courriel n'est pas parti) : le prochain envoi en crée un neuf. Un code plus récent pour la même clé
 * (« Renvoyer le code » dans un autre onglet) reste.
 */
export async function oublierCode(b: Base, courriel: string, code: string, env: Env = process.env): Promise<void> {
  await b.ecrire("DELETE FROM clone_code WHERE courriel = ? AND empreinte = ?", courriel, empreinte(`${courriel}:${code}`, env));
}

/**
 * Les codes expirés, effacés (Julien, 22.12.2026) : la clé d'un code porte l'adresse en clair, et un code jamais essayé ne
 * partait jamais. Une fois expiré, il ne vaut plus rien : le retirer ne change aucune réponse.
 */
export async function purgerCodes(b: Base, maintenant = new Date()): Promise<number> {
  return (await b.ecrire("DELETE FROM clone_code WHERE expire_le <= ?", maintenant.toISOString())).changements;
}

export type CodeConsomme = { courriel: string; empreinte: string; expire_le: string };

/**
 * Le code est-il le bon ? Chaque essai est d'abord réservé en une seule écriture (5 au plus, même envoyés tous en même temps),
 * puis comparé. Un bon code est consommé, une seule fois même pour deux demandes simultanées (la suppression le dit) ; expiré,
 * ou après 5 essais, plus rien ne vaut. Le code consommé, ou null.
 */
export async function verifierCode(b: Base, courriel: string, code: string, env: Env = process.env, maintenant = new Date()): Promise<CodeConsomme | null> {
  const reserve = await b.ecrire("UPDATE clone_code SET essais = essais + 1 WHERE courriel = ? AND essais < ? AND expire_le > ?", courriel, ESSAIS, maintenant.toISOString());
  if (reserve.changements !== 1) return null;
  const l = await b.un<{ empreinte: string; expire_le: string }>("SELECT empreinte, expire_le FROM clone_code WHERE courriel = ?", courriel);
  if (!l) return null;
  const attendu = Buffer.from(l.empreinte);
  const recu = Buffer.from(empreinte(`${courriel}:${code.replace(/\s/g, "")}`, env));
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) return null;
  const { changements } = await b.ecrire("DELETE FROM clone_code WHERE courriel = ? AND empreinte = ?", courriel, l.empreinte);
  return changements === 1 ? { courriel, empreinte: l.empreinte, expire_le: l.expire_le } : null;
}

/** Rendre un code consommé quand la porte n'a pas répondu (panne, trop de naissances) : il vaut encore, sans en redemander. */
export async function rendreCode(b: Base, c: CodeConsomme): Promise<void> {
  await b.ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, ?, ?, 0) ON CONFLICT (courriel) DO NOTHING", c.courriel, c.empreinte, c.expire_le);
}
