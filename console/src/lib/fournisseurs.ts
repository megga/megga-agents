import "server-only";
import { createHash, createPrivateKey, createPublicKey, type JsonWebKey, sign as signer, verify as verificateur } from "node:crypto";
import type { Base } from "./donnees/base";

// Créer son compte et se connecter avec Google, Microsoft ou Apple, sur l'espace client seulement (décisions de Julien du
// 29.11.2026). L'équipe de MEGGA (l'admin) n'entre jamais par un fournisseur : mot de passe, code, clé d'accès.
// - Un compte né d'un fournisseur n'a encore donné aucun accord : il attend « Presque fini » (prénom, pays, majorité, accords),
//   puis le clone naît (api/clone/inscription/fournisseur). Pas fini en 24 heures, il est effacé.
// - Une adresse déjà inscrite ne se lie d'elle-même qu'à Google, et seulement quand Google la garantit (Gmail, ou Google
//   Workspace avec hd). Microsoft et Apple se lient depuis Comptes liés, après « Confirmez votre identité ».
// - Rien n'est gardé des fournisseurs que l'identité : ni photo, ni jeton de Google ou de Microsoft. D'Apple, le seul jeton qui
//   permet de couper l'accès à la suppression du compte, chiffré par Better Auth.
// - Une personne se reconnaît par l'identifiant du fournisseur (sub chez Google et Apple, oid chez Microsoft, son émetteur
//   vérifié par Better Auth), jamais par l'adresse.

type Env = Record<string, string | undefined>;

export const FOURNISSEURS = ["google", "microsoft", "apple"] as const;
export type Fournisseur = (typeof FOURNISSEURS)[number];
export const estFournisseur = (v: unknown): v is Fournisseur => typeof v === "string" && (FOURNISSEURS as readonly string[]).includes(v);
export const NOM_FOURNISSEUR: Record<Fournisseur, string> = { google: "Google", microsoft: "Microsoft", apple: "Apple" };

/** Le chemin de Better Auth du retour d'un fournisseur (connexion, inscription ou liaison). */
export const RETOUR_FOURNISSEUR = "/callback/:id";
/** Le refus d'une adresse déjà inscrite, celui que Better Auth donne aussi : la page de connexion le dit en une phrase. */
export const ADRESSE_DEJA_INSCRITE = "account_not_linked";
/** Le refus d'un membre de l'équipe qui arrive par un fournisseur. */
export const EQUIPE_SANS_FOURNISSEUR = "connexion_equipe";

/** Un compte pas fini s'efface au bout de 24 heures ; une liaison demandée vaut 10 minutes. */
export const ATTENTE_MS = 24 * 3600_000;
export const LIEN_MS = 10 * 60_000;

export async function creerTablesFournisseurs(b: Base): Promise<void> {
  // Un compte né d'un fournisseur, pas encore fini : garantie dit si le fournisseur garantit l'adresse (sinon, un code MEGGA).
  await b.executer(`CREATE TABLE IF NOT EXISTS compte_attente (
    utilisateur TEXT PRIMARY KEY,
    fournisseur TEXT NOT NULL,
    garantie INTEGER NOT NULL,
    cree_le TEXT NOT NULL
  )`);
  // L'adresse d'un compte lié, montrée dans Comptes liés, et si le fournisseur la garantit ; jamais un jeton.
  await b.executer(`CREATE TABLE IF NOT EXISTS compte_fournisseur (
    utilisateur TEXT NOT NULL,
    fournisseur TEXT NOT NULL,
    adresse TEXT,
    garantie INTEGER NOT NULL DEFAULT 0,
    lie_le TEXT NOT NULL,
    PRIMARY KEY (utilisateur, fournisseur)
  )`);
  // Une liaison demandée depuis Comptes liés, preuve d'identité à l'appui : la seule qui lie Microsoft ou Apple à un compte.
  await b.executer(`CREATE TABLE IF NOT EXISTS compte_lien_attendu (
    utilisateur TEXT NOT NULL,
    fournisseur TEXT NOT NULL,
    expire_le TEXT NOT NULL,
    PRIMARY KEY (utilisateur, fournisseur)
  )`);
}

/** Le corps d'un jeton (JWT), sans le vérifier : celui que le fournisseur vient de rendre à Better Auth. */
export function lireJeton(jeton: unknown): Record<string, unknown> | null {
  if (typeof jeton !== "string" || !jeton) return null;
  try {
    const corps = JSON.parse(Buffer.from(jeton.split(".")[1] ?? "", "base64url").toString()) as unknown;
    return corps && typeof corps === "object" ? (corps as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const vrai = (v: unknown) => v === true || v === "true";

/**
 * Le fournisseur garantit-il l'adresse ? Google seulement pour Gmail, ou pour Google Workspace (hd), adresse vérifiée ; Apple
 * quand elle est vérifiée (Apple vérifie que l'adresse marche, relais compris) ; Microsoft jamais (son claim email n'est pas
 * garanti). Sans garantie, l'inscription demande le code MEGGA à l'adresse.
 */
export function adresseGarantie(fournisseur: string, profil: Record<string, unknown> | null): boolean {
  if (!profil) return false;
  const adresse = typeof profil.email === "string" ? profil.email.toLowerCase() : "";
  if (fournisseur === "google") return vrai(profil.email_verified) && (adresse.endsWith("@gmail.com") || (typeof profil.hd === "string" && profil.hd.length > 0));
  if (fournisseur === "apple") return vrai(profil.email_verified) && adresse.length > 0;
  return false;
}

/** L'adresse d'un compte de fournisseur, pour Comptes liés (Microsoft la donne parfois seulement en preferred_username). */
export function adresseDe(profil: Record<string, unknown> | null): string | null {
  const v = profil?.email ?? profil?.preferred_username;
  return typeof v === "string" && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(v) ? v.toLowerCase() : null;
}

/** Un membre de l'équipe de MEGGA (l'admin) : jamais par un fournisseur. */
export async function estMembreEquipe(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ?", utilisateur));
}

/** L'adresse du compte est-elle prouvée ici ? Vérifiée par Better Auth, ou un clone (son adresse a reçu le code à l'inscription). */
async function adresseProuveeIci(b: Base, utilisateur: string): Promise<boolean> {
  if ((await b.un<{ v: unknown }>('SELECT "emailVerified" AS v FROM "user" WHERE id = ?', utilisateur))?.v) return true;
  return !!(await b.un("SELECT utilisateur FROM clone_compte WHERE utilisateur = ?", utilisateur));
}

/** La liaison demandée depuis Comptes liés (lib/auth.ts, /link-social), valable 10 minutes. */
export async function attendreLien(b: Base, utilisateur: string, fournisseur: Fournisseur, maintenant = new Date()): Promise<void> {
  const fin = new Date(maintenant.getTime() + LIEN_MS).toISOString();
  await b.ecrire(
    "INSERT INTO compte_lien_attendu (utilisateur, fournisseur, expire_le) VALUES (?, ?, ?) ON CONFLICT (utilisateur, fournisseur) DO UPDATE SET expire_le = excluded.expire_le",
    utilisateur,
    fournisseur,
    fin,
  );
}

async function lienAttendu(b: Base, utilisateur: string, fournisseur: string, maintenant: Date): Promise<boolean> {
  return !!(await b.un("SELECT utilisateur FROM compte_lien_attendu WHERE utilisateur = ? AND fournisseur = ? AND expire_le > ?", utilisateur, fournisseur, maintenant.toISOString()));
}

/** Ce que Better Auth passe à son contrôle des comptes (user.validateUserInfo). */
export type DonneesCompte = {
  user: { id?: string; email?: string | null };
  source: { method: string; action?: string; oauth?: { providerId: string; profile?: unknown } };
};

/**
 * Le contrôle de Better Auth sur chaque compte qui arrive d'un fournisseur (user.validateUserInfo) : un membre de l'équipe est
 * refusé ; une adresse déjà inscrite ne se lie que si la liaison a été demandée depuis Comptes liés, ou par Google qui la
 * garantit, sur un compte dont l'adresse est prouvée ici. Le reste (l'inscription par e-mail, un compte neuf) passe.
 */
export async function politiqueFournisseur(b: Base, d: DonneesCompte, maintenant = new Date()): Promise<{ error: string; errorDescription?: string } | undefined> {
  if (d.source.method !== "oauth") return undefined;
  const fournisseur = d.source.oauth?.providerId ?? "";
  const id = d.user.id;
  if (!id) return undefined;
  if (await estMembreEquipe(b, id)) return { error: EQUIPE_SANS_FOURNISSEUR };
  if (d.source.action !== "link-account") return undefined;
  if (await lienAttendu(b, id, fournisseur, maintenant)) return undefined;
  const profil = (d.source.oauth?.profile ?? null) as Record<string, unknown> | null;
  if (fournisseur === "google" && adresseGarantie("google", profil) && (await adresseProuveeIci(b, id))) return undefined;
  return { error: ADRESSE_DEJA_INSCRITE };
}

/**
 * Un compte vient de naître d'un fournisseur : il attend « Presque fini ». La garantie de l'adresse vient du compte du
 * fournisseur quand il est déjà écrit (Better Auth note la création du compte après la transaction), sinon elle suit
 * (apresCompteFournisseur).
 */
export async function noterAttente(b: Base, utilisateur: string, fournisseur: string, maintenant = new Date()): Promise<void> {
  const deja = await b.un<{ fournisseur: string; garantie: unknown }>("SELECT fournisseur, garantie FROM compte_fournisseur WHERE utilisateur = ? ORDER BY lie_le DESC", utilisateur);
  await b.ecrire(
    "INSERT INTO compte_attente (utilisateur, fournisseur, garantie, cree_le) VALUES (?, ?, ?, ?) ON CONFLICT (utilisateur) DO NOTHING",
    utilisateur,
    deja?.fournisseur ?? fournisseur,
    Number(deja?.garantie) === 1 ? 1 : 0,
    maintenant.toISOString(),
  );
}

/**
 * Un compte de fournisseur vient d'être créé ou lié : son adresse pour Comptes liés, la garantie de l'adresse pour un compte
 * qui attend « Presque fini », et la liaison demandée, consommée.
 */
export async function apresCompteFournisseur(b: Base, utilisateur: string, fournisseur: Fournisseur, profil: Record<string, unknown> | null, maintenant = new Date()): Promise<void> {
  const garantie = adresseGarantie(fournisseur, profil) ? 1 : 0;
  await b.ecrire(
    "INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (utilisateur, fournisseur) DO UPDATE SET adresse = excluded.adresse, garantie = excluded.garantie, lie_le = excluded.lie_le",
    utilisateur,
    fournisseur,
    adresseDe(profil),
    garantie,
    maintenant.toISOString(),
  );
  await b.ecrire("UPDATE compte_attente SET fournisseur = ?, garantie = ? WHERE utilisateur = ?", fournisseur, garantie, utilisateur);
  await b.ecrire("DELETE FROM compte_lien_attendu WHERE utilisateur = ? AND fournisseur = ?", utilisateur, fournisseur);
}

export type Attente = { fournisseur: string; garantie: boolean; creeLe: string };

/** Le compte attend-il « Presque fini » ? */
export async function attenteDe(b: Base, utilisateur: string): Promise<Attente | null> {
  const l = await b.un<{ fournisseur: string; garantie: unknown; cree_le: string }>("SELECT fournisseur, garantie, cree_le FROM compte_attente WHERE utilisateur = ?", utilisateur);
  return l ? { fournisseur: l.fournisseur, garantie: Number(l.garantie) === 1, creeLe: l.cree_le } : null;
}

export async function finirAttente(b: Base, utilisateur: string): Promise<void> {
  await b.ecrire("DELETE FROM compte_attente WHERE utilisateur = ?", utilisateur);
}

/**
 * Les comptes nés d'un fournisseur et pas finis depuis 24 heures, effacés avec tout ce qui va avec (aucun accord n'a été
 * donné). `effacer` efface un compte (lib/clone.ts, effacerCompte) ; un compte qui a entre-temps son clone n'est jamais touché.
 */
export async function purgerAttentes(b: Base, effacer: (utilisateur: string) => Promise<void>, maintenant = new Date()): Promise<number> {
  const vieux = await b.tous<{ utilisateur: string }>("SELECT utilisateur FROM compte_attente WHERE cree_le < ?", new Date(maintenant.getTime() - ATTENTE_MS).toISOString());
  let n = 0;
  for (const { utilisateur } of vieux) {
    if (!(await b.un("SELECT utilisateur FROM clone_compte WHERE utilisateur = ?", utilisateur))) {
      await effacer(utilisateur);
      n++;
    }
    await finirAttente(b, utilisateur);
  }
  return n;
}

/** Les comptes liés d'un compte : le fournisseur, son adresse, la date de la liaison. */
export async function comptesLiesDe(b: Base, utilisateur: string): Promise<{ fournisseur: Fournisseur; adresse: string | null; lieLe: string }[]> {
  const comptes = await b.tous<{ providerId: string; createdAt: unknown }>('SELECT "providerId", "createdAt" FROM account WHERE "userId" = ?', utilisateur);
  const adresses = await b.tous<{ fournisseur: string; adresse: string | null; lie_le: string }>("SELECT fournisseur, adresse, lie_le FROM compte_fournisseur WHERE utilisateur = ?", utilisateur);
  return FOURNISSEURS.flatMap((f) => {
    const c = comptes.find((x) => x.providerId === f);
    if (!c) return [];
    const a = adresses.find((x) => x.fournisseur === f);
    const le = a?.lie_le ?? (c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt));
    return [{ fournisseur: f, adresse: a?.adresse ?? null, lieLe: le }];
  });
}

/** Le compte a-t-il un mot de passe ? (Un compte né d'un fournisseur n'en a pas, jusqu'à ce qu'il en crée un.) */
export async function aUnMotDePasse(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un<{ password: unknown }>(`SELECT password FROM account WHERE "userId" = ? AND "providerId" = 'credential' AND password IS NOT NULL`, utilisateur));
}

// --- Apple ---

const AUD_APPLE = "https://appleid.apple.com";
/** Le secret client d'Apple : un JWT ES256 de 150 jours (Apple refuse plus de six mois), refait tous les 30 jours. */
const SECRET_APPLE_S = 150 * 24 * 3600;
const REFAIRE_MS = 30 * 24 * 3600_000;
let secretGarde: { empreinte: string; jwt: string; le: number } | null = null;

/** Apple s'allume avec ses quatre réglages : le Services ID, le Team ID, le Key ID et la clé privée (.p8), posés par Julien. */
export function appleBranche(env: Env = process.env): boolean {
  return !!(env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY);
}

/**
 * Le secret client d'Apple, fait ici depuis la clé privée : il n'est jamais posé à la main, et il ne tombe jamais en panne au
 * bout de six mois. La clé privée ne quitte pas le serveur.
 */
export function secretApple(env: Env = process.env, maintenant = Date.now()): string {
  if (!appleBranche(env)) return "";
  const cle = env.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n");
  const empreinte = createHash("sha256").update([env.APPLE_CLIENT_ID, env.APPLE_TEAM_ID, env.APPLE_KEY_ID, cle].join("\n")).digest("base64url");
  if (secretGarde && secretGarde.empreinte === empreinte && maintenant >= secretGarde.le && maintenant - secretGarde.le < REFAIRE_MS) return secretGarde.jwt;
  const iat = Math.floor(maintenant / 1000);
  const morceau = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const corps = `${morceau({ alg: "ES256", kid: env.APPLE_KEY_ID })}.${morceau({ iss: env.APPLE_TEAM_ID, iat, exp: iat + SECRET_APPLE_S, aud: AUD_APPLE, sub: env.APPLE_CLIENT_ID })}`;
  const signature = signer("sha256", Buffer.from(corps), { key: createPrivateKey(cle), dsaEncoding: "ieee-p1363" }).toString("base64url");
  const jwt = `${corps}.${signature}`;
  secretGarde = { empreinte, jwt, le: maintenant };
  return jwt;
}

/** Pour les essais : oublier le secret gardé. */
export function oublierSecretApple(): void {
  secretGarde = null;
}

/**
 * Couper l'accès de MEGGA chez Apple (à la suppression du compte, ou en déliant Apple) : le jeton de rafraîchissement gardé,
 * révoqué. Rend true quand Apple l'accepte ; ne lève jamais.
 */
export async function revoquerApple(jeton: string | null | undefined, env: Env = process.env, f: typeof fetch = fetch): Promise<boolean> {
  if (!jeton || !appleBranche(env)) return false;
  try {
    const corps = new URLSearchParams({ client_id: env.APPLE_CLIENT_ID!, client_secret: secretApple(env), token: jeton, token_type_hint: "refresh_token" });
    const r = await f(`${AUD_APPLE}/auth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: corps, signal: AbortSignal.timeout(10_000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Un événement d'Apple sur un compte (notifications de serveur à serveur). */
export type EvenementApple = { type: string; sub: string };

/**
 * Une notification d'Apple ({"payload": "<JWT>"}), vérifiée : la signature RS256 avec la clé publique d'Apple de même kid,
 * l'émetteur, le destinataire (le Services ID, ou APPLE_APP_ID, l'App ID principal), l'heure. Rend l'événement, ou null.
 */
export async function lireNotificationApple(payload: unknown, env: Env = process.env, f: typeof fetch = fetch, maintenant = Date.now()): Promise<EvenementApple | null> {
  if (typeof payload !== "string" || !appleBranche(env)) return null;
  const [tete, corps, signature] = payload.split(".");
  if (!tete || !corps || !signature) return null;
  try {
    const t = JSON.parse(Buffer.from(tete, "base64url").toString()) as { alg?: unknown; kid?: unknown };
    if (t.alg !== "RS256" || typeof t.kid !== "string") return null;
    const r = await f(`${AUD_APPLE}/auth/keys`, { signal: AbortSignal.timeout(10_000) });
    const { keys } = (await r.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    const cle = keys?.find((k) => k.kid === t.kid);
    if (!cle) return null;
    if (!verificateur("RSA-SHA256", Buffer.from(`${tete}.${corps}`), createPublicKey({ key: cle, format: "jwk" }), Buffer.from(signature, "base64url"))) return null;
    const c = JSON.parse(Buffer.from(corps, "base64url").toString()) as { iss?: unknown; aud?: unknown; iat?: unknown; events?: unknown };
    const destinataires = [env.APPLE_CLIENT_ID, env.APPLE_APP_ID].filter((x): x is string => !!x);
    if (c.iss !== AUD_APPLE || typeof c.aud !== "string" || !destinataires.includes(c.aud)) return null;
    if (typeof c.iat !== "number" || c.iat * 1000 > maintenant + 60_000 || maintenant - c.iat * 1000 > 7 * 24 * 3600_000) return null;
    const e = (typeof c.events === "string" ? JSON.parse(c.events) : c.events) as { type?: unknown; sub?: unknown } | null;
    if (!e || typeof e.type !== "string" || typeof e.sub !== "string") return null;
    return { type: e.type, sub: e.sub };
  } catch {
    return null;
  }
}
