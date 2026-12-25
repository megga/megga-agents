import { betterAuth } from "better-auth";
import { NextRequest } from "next/server";
import { generateKeyPairSync, sign as signerRsa, verify as verificateur } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as notifierApple } from "@/app/api/clone/apple/route";
import { POST as gesteLie } from "@/app/api/clone/comptes-lies/route";
import { DELETE as abandonner, POST as finir } from "@/app/api/clone/inscription/fournisseur/route";
import { POST as motDePasse } from "@/app/api/clone/mot-de-passe/route";
import { messageErreur } from "@/app/connexion/erreurs";
import { VERSIONS } from "@/lib/accords";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, effacerCompte, jetonInscriptionClone } from "@/lib/clone";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { nouveauCode } from "@/lib/clone-code";
import type { Base } from "@/lib/donnees/base";
import {
  adresseGarantie,
  aUnMotDePasse,
  attenteDe,
  comptesLiesDe,
  LIEN_VOULU,
  lireNotificationApple,
  oublierClesApple,
  oublierSecretApple,
  politiqueFournisseur,
  purgerAttentes,
  purgerAuPassage,
  retourApple,
  revoquerApple,
  secretApple,
} from "@/lib/fournisseurs";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";
import { flux, requeteEnFlux, suite } from "./flux-aides";
import { sousOptionB } from "./recopie-aides";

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
const reseau = { profil: {} as Record<string, unknown>, porte: [] as string[], revoques: [] as string[], cles: [] as object[], fermee: false };
const morceau = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** Le jeton d'identité que le fournisseur rend à l'échange du code (Better Auth le lit sans le vérifier : il vient du fournisseur). */
const jetonIdentite = (c: Record<string, unknown>) => `${morceau({ alg: "RS256", kid: "k" })}.${morceau({ iat: Math.floor(Date.now() / 1000), ...c })}.signature`;

beforeEach(async () => {
  reseau.profil = {};
  reseau.porte.length = 0;
  reseau.revoques.length = 0;
  reseau.fermee = false;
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
        if (chemin === "/interne/titulaires" && reseau.fermee) return Response.json({ erreur: "places gratuites prises" }, { status: 403 });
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
const requete = (url: string, corps: unknown, cookie: string, methode = "POST", compte?: string) =>
  new Request(`${BASE}${url}`, {
    method: methode,
    headers: { origin: BASE, cookie, "content-type": "application/json", ...(compte ? { [ENTETE_COMPTE]: compte } : {}) },
    body: methode === "DELETE" ? undefined : JSON.stringify(corps),
  });
/** Un geste de « Presque fini », depuis l'onglet du compte de la session (l'en-tête ENTETE_COMPTE, que l'écran pose). */
const presque = async (corps: unknown, cookie: string, methode = "POST") =>
  requete("/api/clone/inscription/fournisseur", corps, cookie, methode, (await auth().api.getSession({ headers: new Headers({ cookie }) }))?.user.id);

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
    const corps = { prenom: "Ondine", pays: "CH", majeur: true, accordConditions: true, accordConfidentialite: true };
    // Les deux accords de « Presque fini » (lot 1 de l'audit) : sans l'un d'eux, rien ne naît.
    for (const [manque, erreur] of [[{ accordConditions: false }, TC.erreurChamps], [{ majeur: false }, TC.erreurChamps], [{ majeur: undefined }, TC.erreurPageAncienne], [{ accordConfidentialite: false }, TC.erreurChamps]] as const) {
      const r = await finir(await presque({ ...corps, ...manque }, cookie));
      expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([400, erreur]);
    }
    const sansCode = await finir(await presque(corps, cookie));
    expect([sansCode.status, ((await sansCode.json()) as { erreur: string }).erreur]).toEqual([400, TC.erreurCode]);
    expect(reseau.porte).toEqual([]);
    const code = await nouveauCode(etat.db, "ondine@outlook.com");
    const r = await finir(await presque({ ...corps, code }, cookie));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ suite: "/clone/securite/premiere" });
    expect(reseau.porte).toContain("/interne/titulaires");
    expect(await etat.db.un("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", u.id)).toEqual({ titulaire: "t_fournisseur" });
    // Les accords, avec leurs versions ; un résident suisse : ses données dans l'UE, ce que les textes acceptés disent.
    expect(await etat.db.tous("SELECT accord, version FROM compte_accord WHERE utilisateur = ? ORDER BY accord", u.id)).toEqual([
      { accord: "conditions", version: VERSIONS.conditions },
      { accord: "confidentialite", version: VERSIONS.confidentialite },
      { accord: "majeur", version: VERSIONS.majeur },
    ]);
    expect(await attenteDe(etat.db, u.id)).toBeNull();
    // La session naît prouvée, comme après le code de l'inscription par e-mail ; l'adresse est prouvée.
    expect((await etat.db.un<{ v: unknown }>('SELECT "preuveLe" AS v FROM session WHERE "userId" = ?', u.id))?.v).toBeTruthy();
    expect((await etat.db.un<{ v: unknown }>('SELECT "emailVerified" AS v FROM "user" WHERE id = ?', u.id))?.v).toBeTruthy();
  });

  it("pas de liste d'attente : un refus de la porte ne fait rien naître, le dit, et ne rend pas le code", async () => {
    const { cookie } = await allerRetour("microsoft", { ...MICROSOFT, email: "ondine@outlook.com" });
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const corps = { prenom: "Ondine", pays: "FR", majeur: true, accordConditions: true, accordConfidentialite: true };
    reseau.fermee = true;
    const code = await nouveauCode(etat.db, "ondine@outlook.com");
    const r = await finir(await presque({ ...corps, code }, cookie));
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([403, TC.inscriptionFermee]);
    expect(await etat.db.un("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", u.id)).toBeUndefined();
    expect(await attenteDe(etat.db, u.id)).not.toBeNull();
    // Le même code ne vaut plus.
    reseau.fermee = false;
    const encore = await finir(await presque({ ...corps, code }, cookie));
    expect([encore.status, ((await encore.json()) as { erreur: string }).erreur]).toEqual([400, TC.erreurCode]);
  });

  it("garantie (Gmail) : sans code ; « Changer de compte » efface tout, sans rien à la porte", async () => {
    const { cookie } = await allerRetour("google", GMAIL);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const r = await abandonner(await presque(null, cookie, "DELETE"));
    expect(r.status).toBe(204);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', u.id)).toBeUndefined();
    expect(await etat.db.tous('SELECT id FROM account')).toEqual([]);
    expect(reseau.porte).toEqual([]);
    const deux = await allerRetour("google", GMAIL);
    const ok = await finir(await presque({ prenom: "Ondine", pays: "FR", majeur: true, accordConditions: true, accordConfidentialite: true }, deux.cookie));
    expect(ok.status).toBe(201);
  });

  it("« Presque fini » et « Changer de compte » n'agissent que depuis l'onglet de ce compte", async () => {
    const { cookie } = await allerRetour("google", GMAIL);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const corps = { prenom: "Ondine", pays: "FR", majeur: true, accordConditions: true, accordConfidentialite: true };
    const url = "/api/clone/inscription/fournisseur";
    // L'onglet d'un autre compte, ou un geste qui ne dit pas le sien : rien ne naît, rien ne s'efface.
    for (const compte of ["u-autre", undefined]) {
      expect((await finir(requete(url, corps, cookie, "POST", compte))).status).toBe(401);
      expect((await abandonner(requete(url, null, cookie, "DELETE", compte))).status).toBe(401);
    }
    expect(reseau.porte).toEqual([]);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', u.id)).toBeTruthy();
    expect(await attenteDe(etat.db, u.id)).not.toBeNull();
    expect((await finir(requete(url, corps, cookie, "POST", u.id))).status).toBe(201);
  });

  it("pas fini en 24 heures, le compte est effacé ; un clone, l'équipe ou une entreprise ne sont jamais touchés", async () => {
    await allerRetour("google", GMAIL);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const effacer = (id: string) => effacerCompte(etat.db, id);
    expect(await purgerAttentes(etat.db, effacer)).toBe(0);
    expect(await purgerAttentes(etat.db, effacer, new Date(Date.now() + 25 * 3600_000))).toBe(1);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', u.id)).toBeUndefined();
    // Un clone fini (lié à Google) ; un compte né de Microsoft devenu membre d'une entreprise.
    const { id } = await cloneParCourriel("lea@gmail.com");
    await allerRetour("google", { ...GMAIL, sub: "google-lea", email: "lea@gmail.com" });
    expect(await comptes(id)).toEqual(["credential", "google"]);
    await allerRetour("microsoft", { ...MICROSOFT, oid: "oid-ent", email: "ent@outlook.com" });
    const ent = (await etat.db.un<{ id: string }>(`SELECT id FROM "user" WHERE email = 'ent@outlook.com'`))!;
    await membre(etat.db, { utilisateur: ent.id, role: "administration", externe: true, perimetre: ["garage-essai"] });
    expect(await attenteDe(etat.db, ent.id)).toBeNull();
    expect(await purgerAttentes(etat.db, effacer, new Date(Date.now() + 48 * 3600_000))).toBe(0);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', id)).toBeTruthy();
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', ent.id)).toBeTruthy();
  });

  it("au passage d'une page d'entrée, les codes expirés et les appareils oubliés partent aussi, même si les comptes pas finis sont en panne", async () => {
    const poser = async () => {
      await etat.db.ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le) VALUES ('a@exemple.fr', 'e', ?)", new Date().toISOString());
      await etat.db.ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES ('u', 'e', ?)", new Date().toISOString());
    };
    const restent = async () => [(await etat.db.tous("SELECT 1 FROM clone_code")).length, (await etat.db.tous("SELECT 1 FROM clone_appareil")).length];
    await allerRetour("google", GMAIL);
    await poser();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const tard = Date.now() + 401 * 86_400_000;
    await purgerAuPassage(etat.db, () => Promise.reject(new Error("panne")), tard);
    expect(await restent()).toEqual([0, 0]);
    // Une fois toutes les 10 minutes au plus.
    await poser();
    await purgerAuPassage(etat.db, async () => undefined, tard + 9 * 60_000);
    expect(await restent()).toEqual([1, 1]);
  });

  it("un compte qui attend « Presque fini » ne lie rien : ni Google par l'adresse, ni depuis Comptes liés", async () => {
    // Né de Microsoft avec une adresse Gmail (non garantie) : le code MEGGA sera demandé.
    const { cookie } = await allerRetour("microsoft", MICROSOFT);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    expect(await attenteDe(etat.db, u.id)).toMatchObject({ garantie: false });
    // Le vrai Gmail de cette adresse ne tombe pas dans ce compte ; la garantie ne bascule pas.
    expect(erreurDe((await allerRetour("google", GMAIL)).lieu)).toBe("account_not_linked");
    await prouver(u.id);
    expect((await allerRetour("google", GMAIL, { cookie, liaison: true })).depart.status).toBe(403);
    expect(await comptes(u.id)).toEqual(["microsoft"]);
    expect(await attenteDe(etat.db, u.id)).toMatchObject({ garantie: false });
  });

  it("jamais un jeton donné directement : la connexion passe par le fournisseur", async () => {
    const r = await auth().handler(
      new Request(`${BASE}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ provider: "google", idToken: { token: jetonIdentite(GMAIL) }, requestSignUp: true }),
      }),
    );
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.headers.getSetCookie().some((c) => c.includes("session_token="))).toBe(false);
    expect(await etat.db.tous('SELECT id FROM "user"')).toEqual([]);
    // Les jetons des fournisseurs et la déliaison directe sont fermés.
    for (const chemin of ["/get-access-token", "/refresh-token", "/account-info", "/unlink-account"]) {
      const f = await auth().handler(new Request(`${BASE}/api/auth${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: "{}" }));
      expect([chemin, f.status]).toEqual([chemin, 404]);
    }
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
    // La liaison voulue ne vaut que pour son parcours : un autre Microsoft de la même adresse ne se lie pas par l'adresse.
    expect(erreurDe((await allerRetour("microsoft", { ...MICROSOFT, oid: "oid-2" })).lieu)).toBe("account_not_linked");
    expect(await comptes(id)).toEqual(["credential", "microsoft"]);
  });

  it("une liaison refaite ne garde aucun jeton", async () => {
    const { id, cookie } = await cloneParCourriel();
    await allerRetour("google", GMAIL);
    await prouver(id);
    const { lieu } = await allerRetour("google", GMAIL, { cookie, liaison: true });
    expect(lieu).toBe("/clone/securite?lie=google");
    const a = await etat.db.un<Record<string, unknown>>(`SELECT "accessToken", "refreshToken", "idToken" FROM account WHERE "userId" = ? AND "providerId" = 'google'`, id);
    expect(a).toEqual({ accessToken: null, refreshToken: null, idToken: null });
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

  // D3 (phase 6 de la base, lot 4) : sous l'option B, un compte délié n'est acquitté que recopié.
  it("délier sous l'option B, la recopie en retard : 503 ; le lien retiré ici, pas acquitté", async () => {
    const { id, cookie } = await cloneParCourriel();
    await allerRetour("google", GMAIL);
    await prouver(id);
    const b = await sousOptionB(6);
    expect((await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie))).status).toBe(503);
    expect(b.demandes()).toBe(1);
    expect(await comptes(id)).toEqual(["credential"]);
  });

  it("le dernier moyen reste : un compte né de Google crée d'abord un mot de passe", async () => {
    const { cookie } = await allerRetour("google", GMAIL);
    expect((await finir(await presque({ prenom: "Ondine", pays: "FR", majeur: true, accordConditions: true, accordConfidentialite: true }, cookie))).status).toBe(201);
    const u = (await etat.db.un<{ id: string }>('SELECT id FROM "user"'))!;
    const r = await gesteLie(requete("/api/clone/comptes-lies", { geste: "delier", fournisseur: "google" }, cookie));
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([409, TC.lienDernier]);
    // Créer le mot de passe attend la preuve d'identité de moins de 10 minutes, puis l'activité le note.
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date(Date.now() - 3600_000).toISOString(), u.id);
    const sans = await motDePasse(requete("/api/clone/mot-de-passe", { creer: true, nouveau: "un-bon-mot-de-passe" }, cookie));
    expect([sans.status, ((await sans.json()) as { preuve?: boolean }).preuve]).toEqual([403, true]);
    expect(await aUnMotDePasse(etat.db, u.id)).toBe(false);
    await prouver(u.id);
    reseau.porte.length = 0;
    expect((await motDePasse(requete("/api/clone/mot-de-passe", { creer: true, nouveau: "un-bon-mot-de-passe" }, cookie))).status).toBe(204);
    expect(await aUnMotDePasse(etat.db, u.id)).toBe(true);
    expect(reseau.porte).toContain("/interne/activite");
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

  it("un membre de l'équipe n'entre jamais par un fournisseur ; un membre d'une entreprise n'est pas pris pour l'équipe", async () => {
    const { id } = await cloneParCourriel("chef@gmail.com");
    await etat.db.ecrire("DELETE FROM clone_compte WHERE utilisateur = ?", id);
    await membre(etat.db, { utilisateur: id, role: "superadmin" });
    expect(erreurDe((await allerRetour("google", { ...GMAIL, email: "chef@gmail.com", sub: "google-chef" })).lieu)).toBe("connexion_equipe");
    expect(await comptes(id)).toEqual(["credential"]);
    const client = await cloneParCourriel("client@gmail.com");
    await etat.db.ecrire("DELETE FROM clone_compte WHERE utilisateur = ?", client.id);
    await membre(etat.db, { utilisateur: client.id, role: "administration", externe: true, perimetre: ["garage-essai"] });
    const connexion = { user: { id: client.id }, source: { method: "oauth", action: "sign-in", oauth: { providerId: "google", profile: {} } } };
    expect(await politiqueFournisseur(etat.db, connexion)).toBeUndefined();
  });

  it("le contrôle des comptes : seule la liaison voulue, inscrite côté serveur dans l'état du parcours, passe", async () => {
    const { id } = await cloneParCourriel();
    const lien = { user: { id }, source: { method: "oauth", action: "link-account", oauth: { providerId: "apple", profile: {} } } };
    expect(await politiqueFournisseur(etat.db, lien)).toEqual({ error: "account_not_linked" });
    expect(await politiqueFournisseur(etat.db, lien, { link: { userId: id }, serverContext: { [LIEN_VOULU]: id } })).toBeUndefined();
    // Sans la marque du serveur, ou pour un autre compte : refusé.
    expect(await politiqueFournisseur(etat.db, lien, { link: { userId: id } })).toEqual({ error: "account_not_linked" });
    expect(await politiqueFournisseur(etat.db, lien, { link: { userId: id }, serverContext: { [LIEN_VOULU]: "autre" } })).toEqual({ error: "account_not_linked" });
    // Jamais vers un compte sans clone (qui attend « Presque fini »).
    await etat.db.ecrire("DELETE FROM clone_compte WHERE utilisateur = ?", id);
    expect(await politiqueFournisseur(etat.db, lien, { link: { userId: id }, serverContext: { [LIEN_VOULU]: id } })).toEqual({ error: "account_not_linked" });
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
    expect(o.socialProviders?.apple).toMatchObject({ clientId: "ai.megga.app.connexion", disableImplicitSignUp: true, disableIdTokenSignIn: true });
    expect((o.socialProviders?.apple as { clientSecret: string }).clientSecret.split(".")).toHaveLength(3);
    expect(o.trustedOrigins).toContain("https://appleid.apple.com");
    expect(optionsAuth(etat.db, ENV).trustedOrigins).not.toContain("https://appleid.apple.com");
  });

  it("le POST d'Apple revient en GET sur l'espace client, avec ses seuls champs", async () => {
    const env = { APP_URL: "https://app.megga.test/" };
    const post = (url: string, corps: Record<string, string>) =>
      new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(corps) });
    const r = await retourApple(post(`${BASE}/api/auth/callback/apple`, { code: "c1", state: "s1", user: '{"name":{"firstName":"Léa"}}', autre: "x" }), env);
    expect(r?.status).toBe(303);
    const lieu = new URL(r!.headers.get("location")!);
    expect(`${lieu.origin}${lieu.pathname}`).toBe("https://app.megga.test/api/auth/callback/apple");
    expect(Object.fromEntries(lieu.searchParams)).toEqual({ code: "c1", state: "s1", user: '{"name":{"firstName":"Léa"}}' });
    expect(await retourApple(post(`${BASE}/api/auth/callback/apple`, { code: "c1" }), {})).toBeNull();
    expect(await retourApple(post(`${BASE}/api/auth/callback/google`, { code: "c1" }), env)).toBeNull();
    expect(await retourApple(new Request(`${BASE}/api/auth/callback/apple?code=c1`), env)).toBeNull();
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
      oublierClesApple();
    });

    it("vérifie la signature, l'émetteur, le destinataire et l'heure", async () => {
      const bon = { iss: "https://appleid.apple.com", aud: "ai.megga.app.connexion", iat: maintenant(), events: JSON.stringify({ type: "consent-revoked", sub: "apple-1" }) };
      expect(await lireNotificationApple(signe(bon), APPLE)).toEqual({ type: "consent-revoked", sub: "apple-1" });
      expect(await lireNotificationApple(signe({ ...bon, aud: "ailleurs" }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe({ ...bon, iss: "https://pirate.test" }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe({ ...bon, iat: maintenant() - 8 * 24 * 3600 }), APPLE)).toBeNull();
      expect(await lireNotificationApple(signe(bon, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey), APPLE)).toBeNull();
      expect(await lireNotificationApple("pas.un.jeton", APPLE)).toBeNull();
      // L'heure de l'événement suit ; les clés d'Apple ne sont lues qu'une fois l'heure.
      const avecHeure = { ...bon, events: JSON.stringify({ type: "account-delete", sub: "apple-1", event_time: 1_795_000_000_000 }) };
      expect(await lireNotificationApple(signe(avecHeure), APPLE)).toEqual({ type: "account-delete", sub: "apple-1", le: 1_795_000_000_000 });
      const lectures = vi.mocked(fetch).mock.calls.filter(([u]) => u === "https://appleid.apple.com/auth/keys").length;
      expect(lectures).toBe(1);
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

    it("account-delete délie aussi ; un événement plus ancien que la liaison ne touche à rien", async () => {
      const { id } = await cloneParCourriel();
      const lie = Date.now();
      await etat.db.ecrire(
        `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES ('a1', 'apple-1', 'apple', ?, ?, ?)`,
        id,
        new Date(lie).toISOString(),
        new Date(lie).toISOString(),
      );
      const envoyer = (type: string, le: number) =>
        notifierApple(
          new Request(`${BASE}/api/clone/apple`, {
            method: "POST",
            body: JSON.stringify({ payload: signe({ iss: "https://appleid.apple.com", aud: "ai.megga.app.connexion", iat: maintenant(), events: { type, sub: "apple-1", event_time: le } }) }),
          }),
        );
      expect((await envoyer("consent-revoked", lie - 3600_000)).status).toBe(200);
      expect(await comptes(id)).toEqual(["apple", "credential"]);
      expect((await envoyer("account-delete", lie + 1000)).status).toBe(200);
      expect(await comptes(id)).toEqual(["credential"]);
    });
  });
});

describe("la route de Better Auth (/api/auth), son corps borné à 64 Kio", () => {
  const CONNEXION = `${BASE}/api/auth/sign-in/email`;
  const corps = { email: "ondine@gmail.com", password: "un-bon-mot-de-passe" };

  it("une connexion normale passe : l'adresse, les en-têtes et le corps arrivent inchangés, puis la session se relit", async () => {
    const { id } = await cloneParCourriel();
    const recues: Request[] = [];
    const handler = auth().handler;
    vi.spyOn(auth(), "handler").mockImplementation((r: Request) => (recues.push(r.clone()), handler(r)));
    const entetes = { origin: BASE, cookie: "a=1; b=2", "x-forwarded-for": "203.0.113.9", "user-agent": "essai", "content-type": "application/json", host: "localhost:3000" };
    // Comme Next.js la remet : une NextRequest, son corps en flux.
    const envoi = new NextRequest(`${CONNEXION}?depuis=essai`, { method: "POST", headers: entetes, body: flux([new TextEncoder().encode(JSON.stringify(corps))]).corps, duplex: "half" } as never);
    const r = await authPost(envoi);
    expect(r.status).toBe(200);
    expect([recues[0].url, recues[0].method, Object.fromEntries(recues[0].headers), await recues[0].json()]).toEqual([`${CONNEXION}?depuis=essai`, "POST", entetes, corps]);
    const lue = await authGet(new NextRequest(`${BASE}/api/auth/get-session`, { headers: { cookie: cookies("", r) } }));
    expect((await lue.json()).user.id).toBe(id);
  });

  it("les contrôles de Better Auth restent : une autre origine est refusée, un mauvais mot de passe aussi", async () => {
    // Better Auth ne vérifie pas l'origine sous un essai : rallumé, comme en ligne.
    const options = optionsAuth(etat.db, ENV);
    etat.auth = betterAuth({ ...options, advanced: { ...options.advanced, disableOriginCheck: false }, secret: SECRET, baseURL: BASE });
    const { cookie } = await cloneParCourriel();
    const envoi = (c: object, origin: string) => authPost(new Request(CONNEXION, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(c) }));
    expect((await envoi(corps, "https://ailleurs.example")).status).toBe(403);
    const r = await envoi({ ...corps, password: "un-autre-mot-de-passe" }, BASE);
    expect([r.status, messageErreur((await r.json()).code)]).toEqual([401, "E-mail ou mot de passe incorrect."]);
  });

  it("trop lourd : 413 sans rien remettre à Better Auth ni au retour d'Apple ; l'écran montre sa phrase générale", async () => {
    vi.stubEnv("APP_URL", "https://app.megga.test");
    const handler = vi.spyOn(auth(), "handler");
    for (const [url, type] of [[CONNEXION, "application/json"], [`${BASE}/api/auth/callback/apple`, "application/x-www-form-urlencoded"]]) {
      const f = flux(suite(10_000, 1024));
      const r = await authPost(requeteEnFlux(url, f, { entetes: { origin: BASE, "content-type": type } }));
      const refus = await r.json();
      expect([r.status, refus, r.headers.get("cache-control")]).toEqual([413, { erreur: TC.erreurChamps }, "no-store"]);
      expect([f.demandes, f.annule]).toEqual([65, true]);
      expect(messageErreur(refus.code)).toBe(T.erreurGenerale);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("le retour d'Apple passe par la même route, ses champs entiers", async () => {
    vi.stubEnv("APP_URL", "https://app.megga.test");
    const r = await authPost(new Request(`${BASE}/api/auth/callback/apple`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code: "c1", state: "é&=" }) }));
    expect([r.status, Object.fromEntries(new URL(r.headers.get("location")!).searchParams)]).toEqual([303, { code: "c1", state: "é&=" }]);
  });
});
