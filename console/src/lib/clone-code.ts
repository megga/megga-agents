import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Base } from "./donnees/base";

// Le code de vérification du courriel d'un clone (décision de Julien du 22.11.2026) : six chiffres, envoyés au courriel avant
// la naissance, valables 10 minutes, 5 essais au plus. Seule son empreinte est gardée. Et une limite d'inscriptions par
// adresse : 5 demandes de code par heure, l'adresse gardée seulement en empreinte.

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

/** Une demande de code de plus pour cette adresse IP ; false au-delà de 5 dans l'heure. */
export async function demandePermise(b: Base, ip: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  const cle = empreinte(`ip:${ip}`, env);
  const depuis = new Date(maintenant.getTime() - 3600_000).toISOString();
  await b.ecrire("DELETE FROM clone_demande WHERE le < ?", depuis);
  const n = await b.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_demande WHERE adresse = ?", cle);
  if (Number(n?.n ?? 0) >= PAR_HEURE) return false;
  await b.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", cle, maintenant.toISOString());
  return true;
}

/** Un nouveau code pour ce courriel (le précédent ne vaut plus) ; le code en clair, à envoyer. */
export async function nouveauCode(b: Base, courriel: string, env: Env = process.env, maintenant = new Date()): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expire = new Date(maintenant.getTime() + VALIDITE_MS).toISOString();
  await b.ecrire("DELETE FROM clone_code WHERE courriel = ?", courriel);
  await b.ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, ?, ?, 0)", courriel, empreinte(`${courriel}:${code}`, env), expire);
  return code;
}

/** Le code est-il le bon ? Un bon code est consommé ; un mauvais compte un essai ; au-delà de 5, ou expiré, plus rien ne vaut. */
export async function verifierCode(b: Base, courriel: string, code: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  const l = await b.un<{ empreinte: string; expire_le: string; essais: number }>("SELECT empreinte, expire_le, essais FROM clone_code WHERE courriel = ?", courriel);
  if (!l || l.expire_le < maintenant.toISOString() || Number(l.essais) >= ESSAIS) return false;
  const attendu = Buffer.from(l.empreinte);
  const recu = Buffer.from(empreinte(`${courriel}:${code.replace(/\s/g, "")}`, env));
  if (attendu.length === recu.length && timingSafeEqual(attendu, recu)) {
    await b.ecrire("DELETE FROM clone_code WHERE courriel = ?", courriel);
    return true;
  }
  await b.ecrire("UPDATE clone_code SET essais = essais + 1 WHERE courriel = ?", courriel);
  return false;
}
