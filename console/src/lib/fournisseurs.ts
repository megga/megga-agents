import "server-only";
import { createHash, createPrivateKey, createPublicKey, type JsonWebKey, sign as signer, verify as verificateur } from "node:crypto";
import { purgerAppareils } from "./clone-activite";
import { purgerCodes } from "./clone-code";
import { CORPS_MAX, octetsBornes } from "./corps-borne";
import type { Base } from "./donnees/base";
import { enMs } from "./preuve";

// Créer son compte et se connecter avec Google, Microsoft ou Apple, sur l'espace client seulement (décisions de Julien du
// 29.11.2026). L'équipe de MEGGA (l'admin) n'entre jamais par un fournisseur : mot de passe, code, clé d'accès.
// - Un compte né d'un fournisseur n'a encore donné aucun accord : il attend « Presque fini » (prénom, pays, majorité, accords),
//   puis le clone naît (api/clone/inscription/fournisseur). Pas fini en 24 heures, il est effacé. L'attente se lit sur le
//   compte lui-même (attenteDe), jamais dans une table à part qui pourrait dire autre chose.
// - Une adresse déjà inscrite ne se lie d'elle-même qu'à Google, et seulement quand Google la garantit (Gmail, ou Google
//   Workspace avec hd), sur un compte fini dont l'adresse est prouvée ici. Microsoft et Apple se lient depuis Comptes liés,
//   après « Confirmez votre identité » : la liaison voulue est inscrite dans l'état signé du parcours (getOAuthState).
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

/** Un compte pas fini s'efface au bout de 24 heures. */
export const ATTENTE_MS = 24 * 3600_000;

/** La marque de la liaison voulue depuis Comptes liés, posée côté serveur dans l'état du parcours (addOAuthServerContext). */
export const LIEN_VOULU = "lienVoulu";

export async function creerTablesFournisseurs(b: Base): Promise<void> {
  // L'adresse d'un compte lié, montrée dans Comptes liés, et si le fournisseur la garantit ; jamais un jeton.
  await b.executer(`CREATE TABLE IF NOT EXISTS compte_fournisseur (
    utilisateur TEXT NOT NULL,
    fournisseur TEXT NOT NULL,
    adresse TEXT,
    garantie INTEGER NOT NULL DEFAULT 0,
    lie_le TEXT NOT NULL,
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

/**
 * Un membre de l'équipe de MEGGA (l'admin, externe = 0) : jamais par un fournisseur. Les membres des entreprises clientes
 * (externe = 1) sont des clients : ils ne sont pas refusés ici.
 */
export async function estMembreEquipe(b: Base, utilisateur: string): Promise<boolean> {
  return !!(await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ? AND externe = 0", utilisateur));
}

const LISTE_FOURNISSEURS = FOURNISSEURS.map((f) => `'${f}'`).join(", ");

/** Le compte n'a-t-il que des comptes de fournisseur (ni mot de passe, ni autre) ? Rend leurs fournisseurs, ou null. */
async function seulementFournisseurs(b: Base, utilisateur: string): Promise<string[] | null> {
  const comptes = await b.tous<{ providerId: string }>('SELECT "providerId" FROM account WHERE "userId" = ?', utilisateur);
  return comptes.length && comptes.every((c) => estFournisseur(c.providerId)) ? comptes.map((c) => c.providerId) : null;
}

export type Attente = { fournisseur: string; garantie: boolean; creeLe: string };

/**
 * Le compte attend-il « Presque fini » ? Un compte né d'un fournisseur et pas fini : aucun clone, aucune place dans une équipe
 * (MEGGA ou une entreprise), aucun mot de passe, seulement des comptes de fournisseur. L'adresse est garantie quand le compte
 * n'a qu'un fournisseur, que celui-ci la garantit, et que c'est bien l'adresse du compte (sinon, le code MEGGA la prouve).
 */
export async function attenteDe(b: Base, utilisateur: string): Promise<Attente | null> {
  if (await b.un("SELECT utilisateur FROM clone_compte WHERE utilisateur = ?", utilisateur)) return null;
  if (await b.un("SELECT utilisateur FROM admin_membre WHERE utilisateur = ?", utilisateur)) return null;
  const fournisseurs = await seulementFournisseurs(b, utilisateur);
  if (!fournisseurs) return null;
  const u = await b.un<{ email: string; createdAt: unknown }>('SELECT email, "createdAt" FROM "user" WHERE id = ?', utilisateur);
  if (!u) return null;
  const seul = fournisseurs.length === 1 ? fournisseurs[0] : null;
  const l = seul ? await b.un<{ adresse: string | null; garantie: unknown }>("SELECT adresse, garantie FROM compte_fournisseur WHERE utilisateur = ? AND fournisseur = ?", utilisateur, seul) : null;
  const garantie = !!l && Number(l.garantie) === 1 && !!l.adresse && l.adresse === u.email.toLowerCase();
  return { fournisseur: fournisseurs[0], garantie, creeLe: new Date(enMs(u.createdAt) ?? 0).toISOString() };
}

/** Ce que Better Auth passe à son contrôle des comptes (user.validateUserInfo). */
export type DonneesCompte = {
  user: { id?: string; email?: string | null };
  source: { method: string; action?: string; oauth?: { providerId: string; profile?: unknown } };
};

/** L'état du parcours chez le fournisseur, tel que Better Auth l'a lu au retour (getOAuthState) : signé, gardé côté serveur. */
export type EtatParcours = { link?: { userId?: unknown } | null; serverContext?: Record<string, unknown> | null } | null;

/** L'adresse du compte est-elle prouvée ici ? Un clone fini (son adresse a reçu le code à l'inscription), ou vérifiée par Better Auth hors attente. */
async function adresseProuveeIci(b: Base, utilisateur: string): Promise<boolean> {
  if (await b.un("SELECT utilisateur FROM clone_compte WHERE utilisateur = ?", utilisateur)) return true;
  if (await attenteDe(b, utilisateur)) return false;
  return !!(await b.un<{ v: unknown }>('SELECT "emailVerified" AS v FROM "user" WHERE id = ?', utilisateur))?.v;
}

/**
 * Le contrôle de Better Auth sur chaque compte qui arrive d'un fournisseur (user.validateUserInfo) : un membre de l'équipe est
 * refusé ; une adresse déjà inscrite ne se lie que si la liaison a été voulue depuis Comptes liés (lib/auth.ts, /link-social :
 * l'état du parcours porte le compte, côté serveur), ou par Google qui la garantit, sur un compte fini dont l'adresse est
 * prouvée ici. Jamais sur un compte qui attend « Presque fini ». Le reste (un compte neuf, une connexion) passe.
 */
export async function politiqueFournisseur(b: Base, d: DonneesCompte, etat: EtatParcours = null): Promise<{ error: string; errorDescription?: string } | undefined> {
  if (d.source.method !== "oauth") return undefined;
  const fournisseur = d.source.oauth?.providerId ?? "";
  const id = d.user.id;
  if (!id) return undefined;
  if (await estMembreEquipe(b, id)) return { error: EQUIPE_SANS_FOURNISSEUR };
  if (d.source.action !== "link-account") return undefined;
  if (etat?.link) {
    const voulue = etat.link.userId === id && etat.serverContext?.[LIEN_VOULU] === id;
    return voulue && (await b.un("SELECT utilisateur FROM clone_compte WHERE utilisateur = ?", id)) ? undefined : { error: ADRESSE_DEJA_INSCRITE };
  }
  const profil = (d.source.oauth?.profile ?? null) as Record<string, unknown> | null;
  if (fournisseur === "google" && adresseGarantie("google", profil) && (await adresseProuveeIci(b, id))) return undefined;
  return { error: ADRESSE_DEJA_INSCRITE };
}

/** Le profil d'un compte de fournisseur, lu à sa création (avant que ses jetons soient effacés) et noté juste après. */
const profilsEnCours = new Map<string, { profil: Record<string, unknown> | null; le: number }>();
const cleProfil = (fournisseur: string, compte: string) => `${fournisseur}:${compte}`;

/** À la création d'un compte de fournisseur (dans la transaction de Better Auth) : son profil, gardé le temps de l'écrire. */
export function retenirProfil(fournisseur: string, compte: string, profil: Record<string, unknown> | null, maintenant = Date.now()): void {
  for (const [k, v] of profilsEnCours) if (maintenant - v.le > 5 * 60_000) profilsEnCours.delete(k);
  profilsEnCours.set(cleProfil(fournisseur, compte), { profil, le: maintenant });
}

/**
 * Un compte de fournisseur vient d'être créé ou lié (après la transaction) : son adresse pour Comptes liés, et si le
 * fournisseur la garantit. Rien n'est écrit sans le profil retenu à la création.
 */
export async function apresCompteFournisseur(b: Base, utilisateur: string, fournisseur: Fournisseur, compte: string, maintenant = new Date()): Promise<void> {
  const cle = cleProfil(fournisseur, compte);
  const retenu = profilsEnCours.get(cle);
  profilsEnCours.delete(cle);
  if (!retenu) return;
  await b.ecrire(
    "INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, ?, ?, ?, ?) ON CONFLICT (utilisateur, fournisseur) DO UPDATE SET adresse = excluded.adresse, garantie = excluded.garantie, lie_le = excluded.lie_le",
    utilisateur,
    fournisseur,
    adresseDe(retenu.profil),
    adresseGarantie(fournisseur, retenu.profil) ? 1 : 0,
    maintenant.toISOString(),
  );
}

/**
 * Les comptes nés d'un fournisseur et pas finis depuis 24 heures (attenteDe), effacés avec tout ce qui va avec (aucun accord
 * n'a été donné). `effacer` efface un compte (lib/clone.ts, effacerCompte) ; un clone, l'équipe, une entreprise, un compte à
 * mot de passe ne sont jamais touchés, ni un compte qui a déjà eu un clone (les conditions acceptées, notées avec le lien), sauf le compte d'une inscription défaite que le registre d'effacements avait refusé
 * d'effacer (clone_inscription_defaite, noté par api/clone/inscription), repris ici quel que soit son âge s'il n'a ni clone ni place.
 */
export async function purgerAttentes(b: Base, effacer: (utilisateur: string) => Promise<unknown>, maintenant = new Date()): Promise<number> {
  const limite = maintenant.getTime() - ATTENTE_MS;
  const candidats = await b.tous<{ id: string; createdAt: unknown }>(
    `SELECT u.id, u."createdAt" FROM "user" u
     WHERE EXISTS (SELECT 1 FROM account a WHERE a."userId" = u.id AND a."providerId" IN (${LISTE_FOURNISSEURS}))
       AND NOT EXISTS (SELECT 1 FROM account a WHERE a."userId" = u.id AND a."providerId" NOT IN (${LISTE_FOURNISSEURS}))
       AND NOT EXISTS (SELECT 1 FROM clone_compte c WHERE c.utilisateur = u.id)
       AND NOT EXISTS (SELECT 1 FROM admin_membre m WHERE m.utilisateur = u.id)
       AND NOT EXISTS (SELECT 1 FROM compte_accord x WHERE x.utilisateur = u.id AND x.accord = 'conditions')`,
  );
  let n = 0;
  for (const c of candidats) {
    const le = enMs(c.createdAt);
    if (le === undefined || le >= limite || !(await attenteDe(b, c.id))) continue;
    await effacer(c.id);
    n++;
  }
  const defaites = await b.tous<{ utilisateur: string }>(
    "SELECT d.utilisateur FROM clone_inscription_defaite d WHERE NOT EXISTS (SELECT 1 FROM clone_compte c WHERE c.utilisateur = d.utilisateur) AND NOT EXISTS (SELECT 1 FROM admin_membre m WHERE m.utilisateur = d.utilisateur) ORDER BY d.le",
  );
  for (const d of defaites) {
    await effacer(d.utilisateur);
    n++;
  }
  return n;
}

/** La dernière purge de ce serveur : une fois toutes les 10 minutes au plus, quelle que soit la page qui la demande. */
let dernierePurge = 0;
const PURGE_MS = 10 * 60_000;

/**
 * Ce qui a fait son temps, purgé au passage par les pages d'entrée (connexion, inscription), au plus une fois toutes les 10
 * minutes : les comptes pas finis (purgerAttentes), les codes par e-mail expirés, les appareils oubliés. Une panne de l'une
 * n'arrête pas les autres, et ne bloque jamais la page.
 */
export async function purgerAuPassage(b: Base, effacer: (utilisateur: string) => Promise<unknown>, maintenant = Date.now()): Promise<void> {
  if (maintenant - dernierePurge < PURGE_MS) return;
  dernierePurge = maintenant;
  await purgerAttentes(b, effacer, new Date(maintenant)).catch(() => console.error("comptes pas finis : purge en panne"));
  await purgerCodes(b, new Date(maintenant)).catch(() => console.error("codes expirés : purge en panne"));
  await purgerAppareils(b, new Date(maintenant)).catch(() => console.error("appareils oubliés : purge en panne"));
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

/** Pour le texte d'un e-mail seulement : le compte n'a pas de mot de passe ? Une panne de lecture rend `siPanne`, l'e-mail part. */
export const sansMotDePasse = (b: Base, utilisateur: string, siPanne = true): Promise<boolean> => aUnMotDePasse(b, utilisateur).then((a) => !a, () => siPanne);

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

/** Les champs du retour d'un fournisseur que Better Auth lit (api/routes/callback). */
const CHAMPS_RETOUR = ["code", "state", "error", "error_description", "user", "iss", "device_id"];

/**
 * Apple revient par un POST depuis sa page (form_post). Better Auth le renverrait en GET sur son adresse de base (l'admin,
 * BETTER_AUTH_URL), où le témoin de l'état du parcours n'existe pas : le retour échouerait. Il revient donc ici en GET sur
 * l'espace client (APP_URL), avec ses seuls champs. Rend null pour toute autre requête (Better Auth la traite).
 */
export async function retourApple(requete: Request, env: Env = process.env): Promise<Response | null> {
  const app = env.APP_URL?.replace(/\/+$/, "");
  if (!app || requete.method !== "POST" || new URL(requete.url).pathname !== "/api/auth/callback/apple") return null;
  const type = requete.headers.get("content-type") ?? "";
  if (!type.includes("application/x-www-form-urlencoded")) return null;
  // Une copie : le corps reste à lire pour Better Auth quand ce retour n'est pas pour ici.
  const octets = await octetsBornes(requete.clone(), CORPS_MAX);
  if (!octets || octets === "trop") return null;
  const corps = await new Response(octets, { headers: { "content-type": type } }).formData().catch(() => null);
  if (!corps) return null;
  const champs = new URLSearchParams();
  for (const k of CHAMPS_RETOUR) {
    const v = corps.get(k);
    if (typeof v === "string" && v) champs.set(k, v);
  }
  return new Response(null, { status: 303, headers: { location: `${app}/api/auth/callback/apple?${champs}`, "cache-control": "no-store" } });
}

/** Un événement d'Apple sur un compte (notifications de serveur à serveur), et son heure (event_time, en ms) quand Apple la donne. */
export type EvenementApple = { type: string; sub: string; le?: number };

/** Les clés publiques d'Apple, gardées une heure (relues plus tôt si un kid inconnu arrive). */
const CLES_APPLE_MS = 3600_000;
let clesApple: { cles: (JsonWebKey & { kid?: string })[]; le: number } | null = null;

async function cleApple(kid: string, f: typeof fetch, maintenant: number): Promise<(JsonWebKey & { kid?: string }) | undefined> {
  const gardee = clesApple && maintenant - clesApple.le < CLES_APPLE_MS ? clesApple.cles.find((k) => k.kid === kid) : undefined;
  if (gardee) return gardee;
  const r = await f(`${AUD_APPLE}/auth/keys`, { signal: AbortSignal.timeout(10_000) });
  const { keys } = (await r.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  if (Array.isArray(keys)) clesApple = { cles: keys, le: maintenant };
  return keys?.find((k) => k.kid === kid);
}

/** Pour les essais : oublier les clés d'Apple gardées. */
export function oublierClesApple(): void {
  clesApple = null;
}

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
    const cle = await cleApple(t.kid, f, maintenant);
    if (!cle) return null;
    if (!verificateur("RSA-SHA256", Buffer.from(`${tete}.${corps}`), createPublicKey({ key: cle, format: "jwk" }), Buffer.from(signature, "base64url"))) return null;
    const c = JSON.parse(Buffer.from(corps, "base64url").toString()) as { iss?: unknown; aud?: unknown; iat?: unknown; events?: unknown };
    const destinataires = [env.APPLE_CLIENT_ID, env.APPLE_APP_ID].filter((x): x is string => !!x);
    if (c.iss !== AUD_APPLE || typeof c.aud !== "string" || !destinataires.includes(c.aud)) return null;
    if (typeof c.iat !== "number" || c.iat * 1000 > maintenant + 60_000 || maintenant - c.iat * 1000 > 7 * 24 * 3600_000) return null;
    const e = (typeof c.events === "string" ? JSON.parse(c.events) : c.events) as { type?: unknown; sub?: unknown; event_time?: unknown } | null;
    if (!e || typeof e.type !== "string" || typeof e.sub !== "string") return null;
    return { type: e.type, sub: e.sub, ...(typeof e.event_time === "number" ? { le: e.event_time } : {}) };
  } catch {
    return null;
  }
}
