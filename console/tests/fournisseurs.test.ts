import { betterAuth } from "better-auth";
import { generateKeyPairSync, sign as signerRsa, verify as verificateur } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as notifierApple } from "@/app/api/clone/apple/route";
import { POST as gesteLie } from "@/app/api/clone/comptes-lies/route";
import { DELETE as abandonner, POST as finir } from "@/app/api/clone/inscription/fournisseur/route";
import { POST as motDePasse } from "@/app/api/clone/mot-de-passe/route";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, effacerCompte, jetonInscriptionClone } from "@/lib/clone";
import { nouveauCode } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import {
  adresseGarantie,
  aUnMotDePasse,
  attenteDe,
  attendreLien,
  comptesLiesDe,
  lireNotificationApple,
  noterAttente,
  oublierSecretApple,
  politiqueFournisseur,
  purgerAttentes,
  revoquerApple,
  secretApple,
} from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";

// Créer son compte et se connecter avec Google, Microsoft ou Apple (décisions de Julien du 29.11.2026). Les fournisseurs, la
// porte et Apple sont simulés : le retour d'un fournisseur passe par Better Auth en entier (état, échange du code, profil).

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
const ENV = {
  CONSOLE_INSCRIPTION: "invitation",
  BETTER_AUTH_SECRET: SECRET,
  GOOGLE_CLIENT_ID: "client-google",
  GOOGLE_CLIENT_SECRET: "secret-google",
  MICROSOFT_CLIENT_ID: "client-microsoft",
  MICROSOFT_CLIENT_SECRET: "secret-microsoft",
  CLONE_URL: "http://porte.test",
  CLONE_JETON: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
};

type Auth = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  sessionDe: (r: Request) => (etat.auth as Auth).api.getSession({ headers: r.headers }),
}));

/** Ce que les fournisseurs, la porte et Apple répondent ; ce que la console leur a envoyé. */
const reseau = { profil: {} as Record<string, unknown>, porte: [] as string[], revoques: [] as string[], cles: [] as object[] };
const morceau = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** Le jeton d'identité que le fournisseur rend à l'échange du code (Better Auth le lit sans le vérifier : il vient du fournisseur). */
const jetonIdentite = (c: Record<string, unknown>) => `${morceau({ alg: "RS256", kid: "k" })}.${morceau({ iat: Math.floor(Date.now() / 1000), ...c })}.signature`;

beforeEach(async () => {
  reseau.profil = {};
  reseau.porte.length = 0;
  reseau.revoques.length = 0;
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entree: string | URL | Request, init?: RequestInit) => {
      const url = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
      if (url.startsWith("https://oauth2.googleapis.com/token") || /^https:\/\/login\.microsoftonline\.com\/[^/]+\/oauth2\/v2\.0\/token/.test(url))
        return Response.json({ access_token: "jeton-acces", refresh_token: "jeton-rafraichissement", id_token: jetonIdentite(reseau.profil), token_type: "Bearer", expires_in: 3600 });
      if (url.startsWith("http://porte.test")) {
        const chemin = new URL(url).pathname;
        reseau.porte.push(chemin);
        return chemin === "/interne/titulaires" ? Response.json({ titulaire: "t_fournisseur", zone: "europe" }, { status: 201 }) : Response.json({ note: true });
      }
      if (url === "https://appleid.apple.com/auth/keys") return Response.json({ keys: reseau.cles });
      if (url === "https://appleid.apple.com/auth/revoke") {
        reseau.revoques.push(String(init?.body));
        return new Response(null, { status: 200 });
      }
      throw new Error(`réseau fermé aux essais : ${url}`);
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, ENV), secret: SECRET, baseURL: BASE });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const auth = () => etat.auth as Auth;

/** Les cookies d'une réponse, ajoutés à ceux d'avant (un cookie expiré s'en va). */
function cookies(avant: string, r: Response): string {
  const jar = new Map(avant.split(/;\s*/).filter(Boolean).map((c) => [c.split("=")[0], c] as const));
  for (const c of r.headers.getSetCookie()) {
    const [paire] = c.split(";");
    const nom = paire.split("=")[0];
    if (/max-age=0/i.test(c) || paire.endsWith("=")) jar.delete(nom);
    else jar.set(nom, paire);
  }
  return [...jar.values()].join("; ");
}

/**
 * Un aller et retour chez un fournisseur, comme le navigateur le fait : le départ (connexion, ou liaison depuis Comptes liés),
 * puis le retour avec un code, l'état et les cookies.
 */
async function allerRetour(fournisseur: "google" | "microsoft", profil: Record<string, unknown>, o: { cookie?: string; liaison?: boolean } = {}) {
  reseau.profil = profil;
  const depart = o.liaison
    ? { chemin: "/link-social", corps: { provider: fournisseur, callbackURL: "/clone/securite?lie=" + fournisseur, errorCallbackURL: "/clone/securite?lien=erreur" } }
    : { chemin: "/sign-in/social", corps: { provider: fournisseur, callbackURL: "/", newUserCallbackURL: "/clone/inscription", errorCallbackURL: "/connexion", requestSignUp: true } };
  const r1 = await auth().handler(
    new Request(`${BASE}/api/auth${depart.chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: BASE, cookie: o.cookie ?? "" }, body: JSON.stringify(depart.corps) }),
  );
  if (!r1.ok) return { depart: r1, lieu: null as string | null, cookie: o.cookie ?? "" };
  const { url } = (await r1.json()) as { url: string };
  const c1 = cookies(o.cookie ?? "", r1);
  const etatOAuth = new URL(url).searchParams.get("state") ?? "";
  const r2 = await auth().handler(new Request(`${BASE}/api/auth/callback/${fournisseur}?code=un-code&state=${encodeURIComponent(etatOAuth)}`, { headers: { cookie: c1 } }));
  return { depart: r1, retour: r2, lieu: r2.headers.get("location"), cookie: cookies(c1, r2) };
}

const GMAIL = { sub: "google-1", email: "ondine@gmail.com", email_verified: true, name: "Ondine Martin", given_name: "Ondine" };
const MICROSOFT = { oid: "oid-1", tid: "9188040d-6c67-4c5b-b112-36a304b66dad", sub: "ms-1", email: "ondine@gmail.com", name: "Ondine Martin" };

/** Un clone inscrit par e-mail (son adresse a reçu le code), avec sa session. */
async function cloneParCourriel(email = "ondine@gmail.com") {
  const { user } = await auth().api.signUpEmail({
    body: { name: "Ondine", email, password: "un-bon-mot-de-passe" },
    headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }),
  });
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", user.id, `t_${user.id}`);
  const r = await auth().api.signInEmail({ body: { email, password: "un-bon-mot-de-passe" }, asResponse: true });
  return { id: user.id, cookie: cookies("", r) };
}

/** Le code d'erreur d'une redirection d'erreur au retour d'un fournisseur. */
const erreurDe = (lieu: string | null) => (lieu ? new URL(lieu, BASE).searchParams.get("error") : null);
const comptes = async (id: string) => (await etat.db.tous<{ providerId: string }>('SELECT "providerId" FROM account WHERE "userId" = ? ORDER BY "providerId"', id)).map((a) => a.providerId);
const prouver = (id: string) => etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date(Date.now() - 60_000).toISOString(), id);
const requete = (url: string, corps: unknown, cookie: string, methode = "POST") =>
  new Request(`${BASE}${url}`, { method: methode, headers: { origin: BASE, cookie, "content-type": "application/json" }, body: methode === "DELETE" ? undefined : JSON.stringify(corps) });

describe("la garantie de l'adresse", () => {
  it("Google pour Gmail ou Workspace (hd), Apple vérifiée, Microsoft jamais", () => {
    expect(adresseGarantie("google", { email: "a@gmail.com", email_verified: true })).toBe(true);
    expect(adresseGarantie("google", { email: "julien@megga.ai", email_verified: true, hd: "megga.ai" })).toBe(true);
    expect(adresseGarantie("google", { email: "a@exemple.ch", email_verified: true })).toBe(false); // un compte Google d'une autre adresse
    expect(adresseGarantie("google", { email: "a@gmail.com", email_verified: false })).toBe(false);
    expect(adresseGarantie("apple", { email: "x@privaterelay.appleid.com", email_verified: "true" })).toBe(true);
    expect(adresseGarantie("microsoft", { email: "a@outlook.com", email_verified: true })).toBe(false);
    expect(adresseGarantie("google", null)).toBe(false);
  });
});

describe("un compte neuf par un fournisseur", () => {
  it("naît en attente de « Presque fini », sans jeton ni photo gardés ; Gmail garantit l'adresse", async () => {
    const { lieu } = await allerRetour("google", { ...GMAIL, picture: "https://photo.test/a.jpg" });
    expect(lieu).toBe("/clone/inscription");
    const u = (await etat.db.un<{ id: string; name: string; image: unknown }>('SELECT id, name, image FROM "user"'))!;
    expect(u).toMatchObject({ name: "Ondine", image: null });
    expect(await attenteDe(etat.db, u.id)).toMatchObject({ fournisseur: "google", garantie: true });
    const a = await etat.db.un<Record<string, unknown>>('SELECT "accessToken", "refreshToken", "idToken", scope FROM account WHERE "userId" = ?', u.id);
    expect(a).toEqual({ accessToken: null, refreshToken: null, idToken: null, scope: null });
    expect(await comptesLiesDe(etat.db, u.id)).toMatchObject([{ fournisseur: "google", adresse: "ondine@gmail.com" }]);
    expect(await aUnMotDePasse(etat.db, u.id)).toBe(false);
  });

  it("par Microsoft : l'adresse n'est pas garantie, le code MEGGA sera demandé", async () => {
    await allerRetour("microsoft", { ...MICROSOFT, email: "ondine@outlook.com" });
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    expect(await attenteDe(etat.db, u.id)).toMatchObject({ fournisseur: "microsoft", garantie: false });
  });

  it("« Presque fini » fait naître le clone ; sans garantie, le code d'abord", async () => {
    const { cookie } = await allerRetour("microsoft", { ...MICROSOFT, email: "ondine@outlook.com" });
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const corps = { prenom: "Ondine", pays: "CH", majeur: true, accordTraitement: true, accordComptes: true, accordUe: true };
    expect((await finir(requete("/api/clone/inscription/fournisseur", { ...corps, majeur: false }, cookie))).status).toBe(400);
    const sansCode = await finir(requete("/api/clone/inscription/fournisseur", corps, cookie));
    expect([sansCode.status, ((await sansCode.json()) as { erreur: string }).erreur]).toEqual([400, TC.erreurCode]);
    expect(reseau.porte).toEqual([]);
    const code = await nouveauCode(etat.db, "ondine@outlook.com");
    const r = await finir(requete("/api/clone/inscription/fournisseur", { ...corps, code }, cookie));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ suite: "/clone/securite/premiere" });
    expect(reseau.porte).toContain("/interne/titulaires");
    expect(await etat.db.un("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", u.id)).toEqual({ titulaire: "t_fournisseur" });
    expect(await attenteDe(etat.db, u.id)).toBeNull();
    // La session naît prouvée, comme après le code de l'inscription par e-mail ; l'adresse est prouvée.
    expect((await etat.db.un<{ v: unknown }>('SELECT "preuveLe" AS v FROM session WHERE "userId" = ?', u.id))?.v).toBeTruthy();
    expect((await etat.db.un<{ v: unknown }>('SELECT "emailVerified" AS v FROM "user" WHERE id = ?', u.id))?.v).toBeTruthy();
  });

  it("garantie (Gmail) : sans code ; « Changer de compte » efface tout, sans rien à la porte", async () => {
    const { cookie } = await allerRetour("google", GMAIL);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const r = await abandonner(requete("/api/clone/inscription/fournisseur", null, cookie, "DELETE"));
    expect(r.status).toBe(204);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', u.id)).toBeUndefined();
    expect(await etat.db.tous('SELECT id FROM account')).toEqual([]);
    expect(reseau.porte).toEqual([]);
    const deux = await allerRetour("google", GMAIL);
    const ok = await finir(requete("/api/clone/inscription/fournisseur", { prenom: "Ondine", pays: "FR", majeur: true, accordTraitement: true, accordComptes: true }, deux.cookie));
    expect(ok.status).toBe(201);
  });

  it("pas fini en 24 heures, le compte est effacé ; un clone fini n'est jamais touché", async () => {
    await allerRetour("google", GMAIL);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const effacer = (id: string) => effacerCompte(etat.db, id);
    expect(await purgerAttentes(etat.db, effacer)).toBe(0);
    expect(await purgerAttentes(etat.db, effacer, new Date(Date.now() + 25 * 3600_000))).toBe(1);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', u.id)).toBeUndefined();
    const { id } = await cloneParCourriel("lea@exemple.ch");
    await noterAttente(etat.db, id, "google", new Date(Date.now() - 48 * 3600_000));
    expect(await purgerAttentes(etat.db, effacer)).toBe(0);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', id)).toBeTruthy();
  });
});

describe("une adresse déjà inscrite", () => {
  it("Google la lie de lui-même quand il la garantit, et l'activité le note", async () => {
    const { id } = await cloneParCourriel();
    reseau.porte.length = 0;
    const { lieu } = await allerRetour("google", GMAIL);
    expect(lieu).toBe("/");
    expect(await comptes(id)).toEqual(["credential", "google"]);
    expect(reseau.porte).toContain("/interne/activite");
  });

  it("Google hors Gmail et Workspace, Microsoft : refusés, jamais liés par l'adresse", async () => {
    const { id } = await cloneParCourriel("ondine@exemple.ch");
    expect(erreurDe((await allerRetour("google", { ...GMAIL, email: "ondine@exemple.ch" })).lieu)).toBe("account_not_linked");
    expect(erreurDe((await allerRetour("microsoft", { ...MICROSOFT, email: "ondine@exemple.ch" })).lieu)).toBe("account_not_linked");
    expect(await comptes(id)).toEqual(["credential"]);
    expect((await etat.db.tous('SELECT id FROM "user"')).length).toBe(1);
  });

  it("depuis Comptes liés, après la preuve : Microsoft se lie, même d'une autre adresse", async () => {
    const { id, cookie } = await cloneParCourriel();
    // Sans preuve d'identité de moins de 10 minutes : refusé.
    const sans = await allerRetour("microsoft", { ...MICROSOFT, email: "autre@outlook.com" }, { cookie, liaison: true });
    expect(sans.depart.status).toBe(403);
    await prouver(id);
    const { lieu } = await allerRetour("microsoft", { ...MICROSOFT, email: "autre@outlook.com" }, { cookie, liaison: true });
    expect(lieu).toBe("/clone/securite?lie=microsoft");
    expect(await comptes(id)).toEqual(["credential", "microsoft"]);
    expect(await comptesLiesDe(etat.db, id)).toMatchObject([{ fournisseur: "microsoft", adresse: "autre@outlook.com" }]);
    // La liaison demandée est consommée : le même Microsoft ne repasse pas par l'adresse.
    expect(await etat.db.tous("SELECT * FROM compte_lien_attendu")).toEqual([]);
  });

  it("délier : la preuve, jamais le dernier moyen de se connecter", async () => {
    const { id, cookie } = await cloneParCourriel();
    await allerRetour("google", GMAIL);
    expect((await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie))).status).toBe(403);
    await prouver(id);
    expect((await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie))).status).toBe(204);
    expect(await comptes(id)).toEqual(["credential"]);
    expect(await comptesLiesDe(etat.db, id)).toEqual([]);
  });

  it("le dernier moyen reste : un compte né de Google crée d'abord un mot de passe", async () => {
    const { cookie } = await allerRetour("google", GMAIL);
    expect((await finir(requete("/api/clone/inscription/fournisseur", { prenom: "Ondine", pays: "FR", majeur: true, accordTraitement: true, accordComptes: true }, cookie))).status).toBe(201);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const r = await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie));
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([409, TC.lienDernier]);
    expect((await motDePasse(requete("/api/clone/mot-de-passe", { creer: true, nouveau: "un-bon-mot-de-passe" }, cookie))).status).toBe(204);
    expect(await aUnMotDePasse(etat.db, u.id)).toBe(true);
    expect((await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie))).status).toBe(204);
  });
});

describe("la double authentification et l'équipe", () => {
  it("posée, le code suit Google : pas de session avant lui", async () => {
    const { id } = await cloneParCourriel();
    await allerRetour("google", GMAIL);
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, id);
    await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', id);
    const { lieu, retour } = await allerRetour("google", GMAIL);
    expect(lieu).toBe("/connexion/code");
    expect(retour!.headers.getSetCookie().some((c) => c.includes("two_factor="))).toBe(true);
    expect(await etat.db.tous('SELECT id FROM session WHERE "userId" = ?', id)).toEqual([]);
  });

  it("un membre de l'équipe n'entre jamais par un fournisseur", async () => {
    const { id } = await cloneParCourriel("chef@gmail.com");
    await etat.db.ecrire("DELETE FROM clone_compte WHERE utilisateur = ?", id);
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    expect(erreurDe((await allerRetour("google", { ...GMAIL, email: "chef@gmail.com", sub: "google-chef" })).lieu)).toBe("connexion_equipe");
    expect(await comptes(id)).toEqual(["credential"]);
  });

  it("le contrôle des comptes : la liaison demandée vaut 10 minutes", async () => {
    const { id } = await cloneParCourriel();
    const lien = { user: { id }, source: { method: "oauth", action: "link-account", oauth: { providerId: "apple", profile: {} } } };
    expect(await politiqueFournisseur(etat.db, lien)).toEqual({ error: "account_not_linked" });
    await attendreLien(etat.db, id, "apple");
    expect(await politiqueFournisseur(etat.db, lien)).toBeUndefined();
    expect(await politiqueFournisseur(etat.db, lien, new Date(Date.now() + 11 * 60_000))).toEqual({ error: "account_not_linked" });
    // L'inscription par e-mail et un compte neuf passent.
    expect(await politiqueFournisseur(etat.db, { user: {}, source: { method: "oauth", action: "create-user", oauth: { providerId: "apple" } } })).toBeUndefined();
    expect(await politiqueFournisseur(etat.db, { user: { id }, source: { method: "email-password" } })).toBeUndefined();
  });
});

describe("Apple", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const P8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const APPLE = { APPLE_CLIENT_ID: "ai.megga.app.connexion", APPLE_TEAM_ID: "EQUIPE1234", APPLE_KEY_ID: "CLE1234567", APPLE_PRIVATE_KEY: P8 };

  it("le secret client : un JWT ES256 de moins de six mois, signé par la clé privée, refait tous les 30 jours", () => {
    oublierSecretApple();
    const t0 = Date.UTC(2026, 10, 29);
    const jwt = secretApple(APPLE, t0);
    const [tete, corps, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(tete, "base64url").toString())).toEqual({ alg: "ES256", kid: "CLE1234567" });
    const c = JSON.parse(Buffer.from(corps, "base64url").toString());
    expect(c).toMatchObject({ iss: "EQUIPE1234", sub: "ai.megga.app.connexion", aud: "https://appleid.apple.com" });
    expect(c.exp - c.iat).toBeLessThanOrEqual(15_777_000);
    expect(verificateur("sha256", Buffer.from(`${tete}.${corps}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
    expect(secretApple(APPLE, t0 + 24 * 3600_000)).toBe(jwt);
    expect(secretApple(APPLE, t0 + 31 * 24 * 3600_000)).not.toBe(jwt);
    // La clé posée avec des \n écrits en toutes lettres (un secret sur une ligne) sert aussi.
    oublierSecretApple();
    expect(secretApple({ ...APPLE, APPLE_PRIVATE_KEY: P8.replace(/\n/g, "\\n") }, t0).split(".")).toHaveLength(3);
    expect(secretApple({ ...APPLE, APPLE_KEY_ID: "" })).toBe("");
  });

  it("s'allume avec ses quatre réglages ; Apple revient par un POST depuis sa page", () => {
    const o = optionsAuth(etat.db, { ...ENV, ...APPLE });
    expect(o.socialProviders?.apple).toMatchObject({ clientId: "ai.megga.app.connexion", disableImplicitSignUp: true });
    expect((o.socialProviders?.apple as { clientSecret: string }).clientSecret.split(".")).toHaveLength(3);
    expect(o.trustedOrigins).toContain("https://appleid.apple.com");
    expect(optionsAuth(etat.db, ENV).trustedOrigins).not.toContain("https://appleid.apple.com");
  });

  it("la révocation : le jeton gardé, avec le secret client", async () => {
    expect(await revoquerApple("jeton-apple", APPLE)).toBe(true);
    const corps = new URLSearchParams(reseau.revoques[0]);
    expect(Object.fromEntries(corps)).toMatchObject({ client_id: "ai.megga.app.connexion", token: "jeton-apple", token_type_hint: "refresh_token" });
    expect(await revoquerApple(null, APPLE)).toBe(false);
  });

  describe("les notifications", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const signe = (c: Record<string, unknown>, cle = rsa.privateKey) => {
      const debut = `${morceau({ alg: "RS256", kid: "cle-apple" })}.${morceau(c)}`;
      const sig = signerRsa("RSA-SHA256", Buffer.from(debut), cle).toString("base64url");
      return `${debut}.${sig}`;
    };
    const maintenant = () => Math.floor(Date.now() / 1000);
    beforeEach(() => {
      for (const [k, v] of Object.entries(APPLE)) vi.stubEnv(k, v);
      reseau.cles = [{ ...rsa.publicKey.export({ format: "jwk" }), kid: "cle-apple", alg: "RS256", use: "sig" }];
    });

    it("vérifie la signature, l'émetteur, le destinataire et l'heure", async () => {
      const bon = { iss: "https://appleid.apple.com", aud: "ai.megga.app.connexion", iat: maintenant(), events: JSON.stringify({ type: "consent-revoked", sub: "apple-1" }) };
      expect(await lireNotificationApple(signe(bon), APPLE)).toEqual({ type: "consent-revoked", sub: "apple-1" });
      expect(await lireNotificationApple(signe({ ...bon, aud: "ailleurs" }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe({ ...bon, iss: "https://pirate.test" }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe({ ...bon, iat: maintenant() - 8 * 24 * 3600 }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe(bon, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey), APPLE)).toBeNull();
      expect(await lireNotificationApple("pas.un.jeton", APPLE)).toBeNull();
    });

    it("consent-revoked délie Apple ; le compte MEGGA reste", async () => {
      const { id } = await cloneParCourriel();
      await etat.db.ecrire(
        `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES ('a1', 'apple-1', 'apple', ?, ?, ?)`,
        id,
        new Date().toISOString(),
        new Date().toISOString(),
      );
      const payload = signe({ iss: "https://appleid.apple.com", aud: "ai.megga.app.connexion", iat: maintenant(), events: { type: "consent-revoked", sub: "apple-1" } });
      const r = await notifierApple(new Request(`${BASE}/api/clone/apple`, { method: "POST", body: JSON.stringify({ payload }) }));
      expect(r.status).toBe(200);
      expect(await comptes(id)).toEqual(["credential"]);
      expect((await notifierApple(new Request(`${BASE}/api/clone/apple`, { method: "POST", body: JSON.stringify({ payload: "faux" }) }))).status).toBe(400);
    });
  });
});
