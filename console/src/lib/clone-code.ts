import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { Base } from "./donnees/base";

// Le code de vérification du courriel d'un clone (décision de Julien du 22.11.2026) : six chiffres, envoyés au courriel avant
// la naissance, valables 10 minutes, 5 essais au plus. Seule son empreinte est gardée. Et une limite : 5 demandes de code
// par heure et par adresse IP, et autant par sujet (sujetDeDemande : le motif et son courriel, ou son compte), l'une et
// l'autre gardées seulement en empreinte.
//
// Deux bornes de plus (audit du 21.12.2026). Le budget des demandes se compte par motif : une demande anonyme (inscription,
// mot de passe oublié) ne prend plus rien au budget des codes d'un compte connecté (preuve, changement d'adresse). Quand
// l'adresse où part le code est choisie par un autre que son titulaire (inscription, oubli, nouvelle adresse), elle ne
// reçoit pas plus de DEST_PAR_HEURE codes par heure, ces motifs et tous les comptes confondus. Et les mauvais codes se
// comptent par clé sur 24 heures : après ECHECS_JOUR, un code à six chiffres ne vaut plus pour cette clé, et le prochain code
// envoyé en a douze (CHIFFRES_LONG). Redemander un code ne rend donc pas d'essais sans fin à qui devine, et dix erreurs ne
// ferment plus la clé d'un autre pour un jour. Ce qui reste possible sans session : prendre les cinq essais du code en cours
// d'un autre, ou le budget de l'heure de son adresse ; il redemande alors un code.

const VALIDITE_MS = 10 * 60_000;
const ESSAIS = 5;
const PAR_HEURE = 5;
const DEST_PAR_HEURE = 10;
const VERIFS_PAR_HEURE = 20;
const ECHECS_JOUR = 10;
const JOUR_MS = 24 * 3600_000;
const CHIFFRES = 6;
const CHIFFRES_LONG = 12;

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
  // Les mauvais codes d'une clé (courriel d'inscription, ou cleDeCode), en empreinte : ni courriel ni compte en clair.
  await b.executer(`CREATE TABLE IF NOT EXISTS clone_echec (
    cle TEXT NOT NULL,
    le TEXT NOT NULL
  )`);
  await b.executer("CREATE INDEX IF NOT EXISTS clone_echec_cle ON clone_echec (cle, le)");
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
 * Le sujet d'une demande de code, pour son budget : le motif, et le courriel d'une demande sans session (inscription, mot de
 * passe oublié) ou le compte d'une demande sous session. Un inconnu qui épuise le budget d'une adresse ne touche ainsi ni un
 * autre motif, ni les codes que le compte de cette adresse demande une fois connecté.
 */
export const sujetDeDemande = (motif: "inscription" | "oubli" | "preuve" | "actuelle" | "nouvelle" | "connexion" | "ouverture", qui: string) => `${motif}:${qui}`;

/**
 * Une demande de code de plus pour cette adresse IP et ce sujet (sujetDeDemande) ; false au-delà de 5 dans l'heure pour l'un
 * ou l'autre. `destination` : l'adresse où part le code, quand un autre que son titulaire peut la choisir (inscription,
 * oubli, nouvelle adresse) ; false aussi au-delà de 10 codes par heure vers elle, ces motifs et tous les comptes confondus.
 * Jamais pour un code qu'un compte connecté demande à sa propre adresse : un inconnu ne doit pas pouvoir l'en priver.
 */
export async function demandePermise(b: Base, ip: string, sujet: string, destination: string | null, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [empreinte(`ip:${cleAdresseIp(ip)}`, env), empreinte(`sujet:${sujet}`, env)], maintenant, destination === null ? [] : [empreinte(`dest:${destination}`, env)]);
}

/** Une vérification de code de plus depuis cette adresse IP, sur une route sans session ; false au-delà de 20 dans l'heure. */
export async function verificationPermise(b: Base, ip: string, env: Env = process.env, maintenant = new Date()): Promise<boolean> {
  return permis(b, [], maintenant, [empreinte(`verif:${cleAdresseIp(ip)}`, env)], VERIFS_PAR_HEURE);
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

async function permis(b: Base, cles: string[], maintenant: Date, larges: string[] = [], plafondLarge = DEST_PAR_HEURE): Promise<boolean> {
  const depuis = new Date(maintenant.getTime() - 3600_000).toISOString();
  return b.transaction(async (tx) => {
    await tx.ecrire("DELETE FROM clone_demande WHERE le < ?", depuis);
    // Les mauvais codes de plus d'un jour partent ici aussi : la table ne garde rien d'un compte au-delà de 24 heures,
    // même si personne ne s'y trompe plus.
    await tx.ecrire("DELETE FROM clone_echec WHERE le <= ?", new Date(maintenant.getTime() - JOUR_MS).toISOString());
    for (const [liste, plafond] of [[cles, PAR_HEURE], [larges, plafondLarge]] as const) {
      for (const cle of liste) {
        const n = await tx.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_demande WHERE adresse = ?", cle);
        if (Number(n?.n ?? 0) >= plafond) return false;
      }
    }
    for (const cle of [...cles, ...larges]) await tx.ecrire("INSERT INTO clone_demande (adresse, le) VALUES (?, ?)", cle, maintenant.toISOString());
    return true;
  });
}

/**
 * La clé d'un code lié à un compte (docs/clone-agent/24) : son motif (l'adresse actuelle ou la nouvelle d'un changement
 * d'adresse, le mot de passe oublié, la preuve d'identité, la connexion d'un membre de l'équipe), le compte et l'adresse où il part. Un code d'inscription (dont
 * la clé est le courriel seul) n'en vaut donc jamais un, un code demandé par un compte ne sert pas à un autre, et une
 * demande n'efface pas le code d'un autre motif.
 */
export const cleDeCode = (motif: "actuelle" | "nouvelle" | "oubli" | "preuve" | "connexion" | "ouverture", utilisateur: string, courriel: string) => `${motif}:${utilisateur}:${courriel}`;

/**
 * L'adresse d'une demande sans session, dont le code est rangé sous le courriel seul : sans deux-points. Une clé de compte
 * (cleDeCode) en porte toujours deux, une adresse admise ici jamais : sur les routes qui l'appliquent (la demande de code,
 * l'inscription), aucune adresse choisie par un inconnu ne vaut la clé d'un compte. Une adresse ordinaire n'en contient pas.
 */
export const COURRIEL_SANS_SESSION = /^[^\s@:]{1,64}@[^\s@:]{1,190}\.[^\s@:]{2,}$/;

/**
 * Un nouveau code pour ce courriel, ou cette clé (cleDeCode) : le précédent ne vaut plus ; le code en clair, à envoyer. Une
 * seule écriture : deux demandes simultanées ne se heurtent pas, la dernière gagne.
 */
export async function nouveauCode(b: Base, courriel: string, env: Env = process.env, maintenant = new Date()): Promise<string> {
  // Après trop de mauvais codes pour cette clé, douze chiffres au lieu de six : indevinable, et toujours accepté.
  const chiffres = (await tropDEchecs(b, courriel, env, maintenant)) ? CHIFFRES_LONG : CHIFFRES;
  const code = String(randomInt(0, 10 ** chiffres)).padStart(chiffres, "0");
  const expire = new Date(maintenant.getTime() + VALIDITE_MS).toISOString();
  await b.ecrire(
    "INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, ?, ?, 0) ON CONFLICT (courriel) DO UPDATE SET empreinte = excluded.empreinte, expire_le = excluded.expire_le, essais = 0",
    courriel,
    empreinteDuCode(courriel, code, env),
    expire,
  );
  return code;
}

/** L'empreinte gardée d'un code ; celle d'un code long (douze chiffres ou plus) se reconnaît à son préfixe. */
const LONG = "l.";
const empreinteDuCode = (cle: string, code: string, env: Env) => (code.length >= CHIFFRES_LONG ? LONG : "") + empreinte(`${cle}:${code}`, env);

/** Dix mauvais codes ou plus, en 24 heures, pour cette clé. */
async function tropDEchecs(b: Base, cle: string, env: Env, maintenant: Date): Promise<boolean> {
  const depuis = new Date(maintenant.getTime() - JOUR_MS).toISOString();
  const n = await b.un<{ n: number }>("SELECT COUNT(*) AS n FROM clone_echec WHERE cle = ? AND le > ?", empreinte(`echec:${cle}`, env), depuis);
  return Number(n?.n ?? 0) >= ECHECS_JOUR;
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
  await b.ecrire("DELETE FROM clone_code WHERE courriel = ? AND empreinte = ?", courriel, empreinteDuCode(courriel, code, env));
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
 * ou après 5 essais, plus rien ne vaut. Après 10 mauvais codes en 24 heures pour la même clé, seul un code à douze chiffres
 * vaut encore pour elle (nouveauCode l'envoie alors) : un code plus court est refusé sans être comparé. Le code consommé, ou null.
 */
export async function verifierCode(b: Base, courriel: string, code: string, env: Env = process.env, maintenant = new Date()): Promise<CodeConsomme | null> {
  const echecs = empreinte(`echec:${courriel}`, env);
  const depuis = new Date(maintenant.getTime() - JOUR_MS).toISOString();
  // Les espaces et les tirets d'une saisie ou d'un collage ne comptent pas.
  const saisi = code.replace(/[\s-]/g, "");
  if (saisi.length < CHIFFRES_LONG && (await tropDEchecs(b, courriel, env, maintenant))) {
    // Un code à six chiffres envoyé avant le seuil ne vaudra plus : il part, pour que l'écran le sache mort (codeVivant)
    // et que le prochain envoi en crée un long. Un code long en cours, lui, reste.
    await b.ecrire("DELETE FROM clone_code WHERE courriel = ? AND empreinte NOT LIKE ?", courriel, `${LONG}%`);
    return null;
  }
  const reserve = await b.ecrire("UPDATE clone_code SET essais = essais + 1 WHERE courriel = ? AND essais < ? AND expire_le > ?", courriel, ESSAIS, maintenant.toISOString());
  if (reserve.changements !== 1) return null;
  const l = await b.un<{ empreinte: string; expire_le: string }>("SELECT empreinte, expire_le FROM clone_code WHERE courriel = ?", courriel);
  if (!l) return null;
  const attendu = Buffer.from(l.empreinte);
  const recu = Buffer.from(empreinteDuCode(courriel, saisi, env));
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) {
    // Le mauvais code est noté ; les notes de plus d'un jour partent au passage.
    await b.ecrire("DELETE FROM clone_echec WHERE le <= ?", depuis);
    await b.ecrire("INSERT INTO clone_echec (cle, le) VALUES (?, ?)", echecs, maintenant.toISOString());
    return null;
  }
  const { changements } = await b.ecrire("DELETE FROM clone_code WHERE courriel = ? AND empreinte = ?", courriel, l.empreinte);
  return changements === 1 ? { courriel, empreinte: l.empreinte, expire_le: l.expire_le } : null;
}

/** Rendre un code consommé quand la porte n'a pas répondu (panne, trop de naissances) : il vaut encore, sans en redemander. */
export async function rendreCode(b: Base, c: CodeConsomme): Promise<void> {
  await b.ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, ?, ?, 0) ON CONFLICT (courriel) DO NOTHING", c.courriel, c.empreinte, c.expire_le);
}
