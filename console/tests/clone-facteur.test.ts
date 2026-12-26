import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as preuveEntreprise } from "@/app/api/admin/compte/preuve/route";
import { POST as activite } from "@/app/api/clone/activite/route";
import { POST as adresse } from "@/app/api/clone/adresse/route";
import { POST as codesSecours } from "@/app/api/clone/codes-secours/route";
import { POST as comptesLies } from "@/app/api/clone/comptes-lies/route";
import { GET as conversation } from "@/app/api/clone/conversation/route";
import { POST as deconnexion } from "@/app/api/clone/deconnexion/route";
import { POST as effacer } from "@/app/api/clone/effacer/route";
import { POST as exporter } from "@/app/api/clone/export/route";
import { POST as motDePasse } from "@/app/api/clone/mot-de-passe/route";
import { POST as oubli } from "@/app/api/clone/mot-de-passe-oublie/route";
import { POST as nom } from "@/app/api/clone/nom/route";
import { GET as facteursDuCompte, POST as preuve } from "@/app/api/clone/preuve/route";
import PagePremiereFois, { generateMetadata } from "@/app/clone/securite/premiere/page";
import { EtapeSecurite } from "@/app/clone/securite/premiere/etape";
import MiseEnPage from "@/app/clone/securite/premiere/layout";
import { retirerDoubleAuthentification } from "@/lib/admin/comptes";
import { TS } from "@/lib/admin/textes-securite";
import { optionsAuth } from "@/lib/auth";
import { delierDuClone, ENTETE_CLONE, jetonInscriptionClone, lier, oublierSessions } from "@/lib/clone";
import { etapeClone, gardeClone, PAGE_SECURITE } from "@/lib/clone-garde";
import { changementEnCours, chiffrerCodes, CODES_SEULS, creerSecours, garer, liberer, prendre, remettre, reparer } from "@/lib/clone-secours";
import { titulaireDe } from "@/lib/clone-session";
import type { Base } from "@/lib/donnees/base";
import { DERNIER_FACTEUR, type Facteurs, methodesDe } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { acces, baseEssai, membre } from "./admin/aides";
import { type CleEssai, cleEssai, entreeDe, poseDe } from "./cle-acces-aides";
import { sujetDe } from "./courriels-aides";

// Un clone ouvert depuis le compte d'une entreprise attend une clé d'accès ou l'application d'authentification (décision de
// Julien du 22.12.2026) : ses pages, ses routes, la connexion, les codes de secours (dès la première clé), le dernier facteur. Un clone né d'une
// inscription publique garde l'étape facultative. Un vrai Better Auth, une vraie clé d'essai, une porte simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const COURRIEL = "lea@fleuriste.ch";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, cookie: "", ecran: "", courriels: [] as Courriel[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: (f: () => unknown) => void f() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000", cookie: etat.cookie, ...(etat.ecran ? { "x-megga-ecran": etat.ecran } : {}) }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("introuvable");
  },
  redirect: (ou: string) => {
    throw new Error(`vers ${ou}`);
  },
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const de = (headers: Headers) => (etat.auth as A).api.getSession({ headers });
  return { ...(await original<typeof import("@/lib/auth")>()), auth: () => etat.auth, sessionDe: (r: Request) => de(r.headers), session: () => de(new Headers({ cookie: etat.cookie })) };
});
vi.mock("@/lib/deux-espaces", async (original) => ({ ...(await original<typeof import("@/lib/deux-espaces")>()), espaceDuCompte: async () => "/accueil/fleuriste" }));
vi.mock("@/lib/courriel", async (original) => ({ ...(await original<typeof import("@/lib/courriel")>()), envoyer: async (m: Courriel) => void etat.courriels.push(m) }));

const porte = [] as string[];
const genres = [] as string[];
beforeEach(async () => {
  oublierSessions();
  porte.length = 0;
  genres.length = 0;
  etat.courriels.length = 0;
  etat.cookie = "";
  for (const [k, v] of Object.entries({ BETTER_AUTH_SECRET: SECRET, CLONE_URL: "http://porte.test", CLONE_JETON: "jeton-de-la-console-des-essais-32-caracteres-au-moins" })) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const chemin = new URL(url).pathname;
    porte.push(chemin);
    if (chemin === "/interne/activite") genres.push((JSON.parse(String(init?.body)) as { genre: string }).genre);
    return Response.json({ jeton: "session-porte", messages: [], evenements: [], efface: true });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET, baseURL: BASE });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Record<string, unknown> & Response>;
const api = () => (etat.auth as A).api as unknown as Record<string, Route>;
const entetes = (cookie: string, plus: Record<string, string> = {}) => new Headers({ cookie, origin: BASE, ...plus });
/** Les cookies d'une réponse, posés par-dessus ceux d'avant. */
const avec = (cookie: string, r: Response) => {
  const l = new Map(cookie.split("; ").filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c]));
  for (const c of r.headers.getSetCookie().map((x) => x.split(";")[0])) l.set(c.slice(0, c.indexOf("=")), c);
  return [...l.values()].filter((c) => !c.endsWith("=")).join("; ");
};
const entrer = async (mdp = MOT_DE_PASSE) => {
  const r = await api().signInEmail({ body: { email: COURRIEL, password: mdp }, asResponse: true });
  return { cookie: avec("", r), corps: (await r.json()) as { twoFactorRedirect?: boolean } };
};

/** Le client d'une entreprise, son clone, et une session sans preuve. `exige` : le clone est né dans ce compte. */
async function client(exige = true): Promise<{ id: string; cookie: string }> {
  const { user } = (await api().signUpEmail({
    body: { name: "Léa Favre", email: COURRIEL, password: MOT_DE_PASSE },
    headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }),
  })) as unknown as { user: { id: string } };
  await etat.db.ecrire("DELETE FROM session");
  await membre(etat.db, { utilisateur: user.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
  await lier(etat.db, user.id, { titulaire: "t_lea", zone: "europe" }, "Zoé", exige);
  return { id: user.id, cookie: (await entrer()).cookie };
}

const appeler = (f: (r: Request) => Promise<Response>, cookie: string, corps?: unknown) =>
  f(new Request(`${BASE}/api/clone/essai`, { method: corps === undefined ? "GET" : "POST", headers: entetes(cookie, { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }), ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) }));
const dernierCode = (id: "c-preuve" | "c-oubli") => etat.courriels.filter((c) => c.sujet === sujetDe(id)).at(-1)!.texte.match(/\d{6}/)![0];
/** La preuve par le code reçu par e-mail, la seule d'un compte sans facteur. */
async function prouverParCourriel(cookie: string): Promise<void> {
  expect((await appeler(preuve, cookie, { geste: "envoyer" })).status).toBe(200);
  expect((await appeler(preuve, cookie, { geste: "verifier", code: dernierCode("c-preuve") })).status).toBe(204);
}
const prouver = (cookie: string) => etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE token = ?', new Date().toISOString(), jetonDe(cookie));
const jetonDe = (cookie: string) => decodeURIComponent(cookie.split("; ").find((c) => c.includes("session_token="))!.split("=")[1]).split(".")[0];

/** La session entre-t-elle dans le clone ? Les pages et les routes disent la même chose. */
async function entre(cookie: string): Promise<boolean> {
  etat.cookie = cookie;
  const page = (await etapeClone()).etape;
  const route = !!(await titulaireDe(new Request(BASE, { headers: entetes(cookie) })));
  expect([page, route]).toEqual(route ? ["pret", true] : ["a-proteger", false]);
  return route;
}
const manque = async (cookie: string) => {
  etat.cookie = cookie;
  const e = await etapeClone();
  return e.etape === "a-proteger" ? e.manque : null;
};
const sessionVit = async (cookie: string) => !!(await (etat.auth as A).api.getSession({ headers: new Headers({ cookie }) }));

async function poserCle(cookie: string, cle: CleEssai = cleEssai()): Promise<{ cookie: string; cle: CleEssai }> {
  const o = await api().generatePasskeyRegistrationOptions({ headers: entetes(cookie), asResponse: true });
  const c = avec(cookie, o);
  const r = await api().verifyPasskeyRegistration({ body: { name: "Safari", response: poseDe(cle, await o.json(), BASE) }, headers: entetes(c), asResponse: true });
  expect(r.status).toBe(200);
  return { cookie: avec(c, r), cle };
}
/** Entrer par la clé d'accès, ou la donner dans une session ouverte. */
async function donnerCle(cle: CleEssai, cookie = ""): Promise<string> {
  const o = await api().generatePasskeyAuthenticationOptions({ headers: entetes(cookie), asResponse: true });
  const c = avec(cookie, o);
  const r = await api().verifyPasskeyAuthentication({ body: { response: entreeDe(cle, await o.json(), BASE) }, headers: entetes(c), asResponse: true });
  expect(r.status).toBe(200);
  return avec(c, r);
}
/** Les codes de secours d'un compte à clé seule, créés comme la page de l'étape de sécurité. */
async function recevoirCodes(cookie: string): Promise<string[]> {
  const r = await appeler(codesSecours, cookie, { geste: "creer" });
  expect(r.status).toBe(200);
  return ((await r.json()) as { codes: string[] }).codes;
}
const totp = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();
async function poserAppli(cookie: string): Promise<{ cookie: string; uri: string; secours: string[] }> {
  const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })) as unknown as { totpURI: string; backupCodes: string[] };
  return { cookie: await donnerCode(r.totpURI, cookie), uri: r.totpURI, secours: r.backupCodes };
}
async function donnerCode(uri: string, cookie: string): Promise<string> {
  const r = await api().verifyTOTP({ body: { code: await totp(uri) }, headers: entetes(cookie), asResponse: true });
  expect(r.status).toBe(200);
  return avec(cookie, r);
}
async function donnerSecours(code: string, cookie: string): Promise<string> {
  const r = await api().verifyBackupCode({ body: { code }, headers: entetes(cookie), asResponse: true });
  expect(r.status).toBe(200);
  return avec(cookie, r);
}
/** Le mot de passe refait par le code reçu par e-mail ; toutes les sessions se ferment. */
async function refaireMotDePasse(nouveau: string): Promise<void> {
  expect((await appeler(oubli, "", { geste: "demander", courriel: COURRIEL })).status).toBe(204);
  await vi.waitFor(() => expect(etat.courriels.some((c) => c.sujet === sujetDe("c-oubli"))).toBe(true));
  expect((await appeler(oubli, "", { geste: "changer", courriel: COURRIEL, code: dernierCode("c-oubli"), nouveau })).status).toBe(204);
}

describe("sans clé d'accès ni application", () => {
  it("les pages mènent à l'étape de sécurité, les routes du clone refusent sans rien demander à la porte", async () => {
    const { cookie } = await client();
    await prouver(cookie);
    expect(await entre(cookie)).toBe(false);
    expect(await manque(cookie)).toBe("facteur");
    await expect(gardeClone()).rejects.toThrow(`vers ${PAGE_SECURITE}`);
    porte.length = 0;
    for (const [nomRoute, f, corps] of [
      ["activite", activite, { geste: "autres" }],
      ["adresse", adresse, { geste: "envoyer", courriel: "neuve@fleuriste.ch" }],
      ["codes-secours", codesSecours, {}],
      ["comptes-lies", comptesLies, { geste: "delier", fournisseur: "google" }],
      ["conversation", conversation, undefined],
      ["export", exporter, {}],
      ["mot-de-passe", motDePasse, { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe" }],
      ["nom", nom, { prenom: "Lou" }],
    ] as const)
      expect((await appeler(f as (r: Request) => Promise<Response>, cookie, corps)).status, nomRoute).toBe(401);
    expect(porte).toEqual([]);
    // L'espace de l'entreprise n'attend rien : la même session y vaut toujours.
    expect(await sessionVit(cookie)).toBe(true);
  });

  it("la preuve, la suppression et la déconnexion restent ouvertes", async () => {
    const { id, cookie } = await client();
    expect(await (await appeler(facteursDuCompte, cookie)).json()).toEqual({ facteurs: { cle: false, code: false } });
    expect((await appeler(deconnexion, cookie, {})).status).toBe(204);
    expect((await appeler(effacer, cookie, { raison: "cher", cloneSeul: true })).status).toBe(403);
    await prouverParCourriel(cookie);
    expect(await entre(cookie)).toBe(false);
    const r = await appeler(effacer, cookie, { raison: "cher", cloneSeul: true });
    expect([r.status, await r.json()]).toEqual([200, { suite: "/" }]);
    expect(await etat.db.un("SELECT 1 AS n FROM clone_compte WHERE utilisateur = ?", id)).toBeUndefined();
    expect(await sessionVit(cookie)).toBe(true);
  });

  it("une clé d'accès posée ouvre le clone à cette session, elle seule", async () => {
    const { cookie } = await client();
    const autre = (await entrer()).cookie;
    await expect(poserCle(cookie)).rejects.toThrow(); // sans preuve
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    expect(await manque(ouverte)).toBe("codes");
    await recevoirCodes(ouverte);
    expect(await entre(ouverte)).toBe(true);
    expect(await entre(autre)).toBe(false);
    expect(await manque(autre)).toBe("preuve");
  });

  it("l'application posée l'ouvre aussi", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    expect(await entre((await poserAppli(cookie)).cookie)).toBe(true);
  });
});

describe("un clone né d'une inscription publique, le même compte membre d'une entreprise", () => {
  it("s'ouvre sans facteur, et avec une clé que la session n'a pas donnée", async () => {
    const { cookie } = await client(false);
    expect(await entre(cookie)).toBe(true);
    await prouverParCourriel(cookie);
    await poserCle(cookie);
    expect(await entre((await entrer()).cookie)).toBe(true);
  });

  it("le dernier facteur se retire", async () => {
    const { cookie } = await client(false);
    await prouverParCourriel(cookie);
    const p = await poserCle(cookie);
    await api().deletePasskey({ body: { id: await uneCle() }, headers: entetes(p.cookie) });
    expect(await etat.db.tous("SELECT id FROM passkey")).toEqual([]);
  });
});

const uneCle = async () => (await etat.db.un<{ id: string }>("SELECT id FROM passkey ORDER BY \"createdAt\" LIMIT 1"))!.id;

describe("la connexion", () => {
  it("mot de passe oublié, l'application posée : le code est demandé, le clone s'ouvre après lui", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { uri, cookie: ouverte } = await poserAppli(cookie);
    await refaireMotDePasse("le-nouveau-mot-de-passe");
    expect(await sessionVit(ouverte)).toBe(false);
    const e = await entrer("le-nouveau-mot-de-passe");
    expect(e.corps.twoFactorRedirect).toBe(true);
    expect(await sessionVit(e.cookie)).toBe(false);
    expect(await entre(await donnerCode(uri, e.cookie))).toBe(true);
  });

  it("mot de passe oublié, une clé seule : la session ne vaut que dans l'entreprise, jusqu'à la clé", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cle, cookie: posee } = await poserCle(cookie);
    await recevoirCodes(posee);
    await refaireMotDePasse("le-nouveau-mot-de-passe");
    const { cookie: neuve } = await entrer("le-nouveau-mot-de-passe");
    expect(await sessionVit(neuve)).toBe(true);
    expect(await entre(neuve)).toBe(false);
    expect(await manque(neuve)).toBe("preuve");
    // Un code reçu par e-mail ne remplace pas la clé, ni ici ni dans l'espace de l'entreprise.
    expect((await appeler(preuve, neuve, { geste: "envoyer" })).status).toBe(409);
    const entreprise = (r: Request) => preuveEntreprise(r, { params: Promise.resolve({}) });
    expect((await appeler(entreprise, neuve, { geste: "envoyer" })).status).toBe(409);
    await expect(poserCle(neuve)).rejects.toThrow();
    // La clé donnée dans cette session, ou une entrée par elle.
    expect(await entre(await donnerCle(cle, neuve))).toBe(true);
    expect(await entre(await donnerCle(cle))).toBe(true);
  });

  it("un mot de passe changé garde à la session le facteur qu'elle a donné ; il n'en donne pas à une autre", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    await recevoirCodes(ouverte);
    const changer = async (c: string, actuel: string, nouveau: string) =>
      avec(c, await api().changePassword({ body: { currentPassword: actuel, newPassword: nouveau, revokeOtherSessions: true }, headers: entetes(c), asResponse: true }));
    const suivante = await changer(ouverte, MOT_DE_PASSE, "un-autre-mot-de-passe");
    expect(jetonDe(suivante)).not.toBe(jetonDe(ouverte));
    expect(await entre(suivante)).toBe(true);
    const { cookie: simple } = await entrer("un-autre-mot-de-passe");
    await prouver(simple);
    expect(await entre(await changer(simple, "un-autre-mot-de-passe", MOT_DE_PASSE))).toBe(false);
  });
});

describe("l'appareil perdu", () => {
  it("un code de secours ouvre le clone, laisse poser une clé, et ne vaut pas pour supprimer", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { secours } = await poserAppli(cookie);
    const ouverte = await donnerSecours(secours[0], (await entrer()).cookie);
    expect(await entre(ouverte)).toBe(true);
    expect((await appeler(effacer, ouverte, { raison: "cher", cloneSeul: true })).status).toBe(403);
    // La clé posée, l'ancienne application se retire.
    const { cookie: avecCle } = await poserCle(ouverte);
    const r = await api().disableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(avecCle), asResponse: true });
    expect(r.status).toBe(200);
    expect(await entre(avec(avecCle, r))).toBe(true);
    // Le code a servi.
    await expect(donnerSecours(secours[0], (await entrer()).cookie)).rejects.toThrow();
  });

  it("la double authentification retirée par l'équipe de MEGGA : l'étape de sécurité revient", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    await poserAppli(cookie);
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', false, id);
    await etat.db.ecrire('DELETE FROM "twoFactor" WHERE "userId" = ?', id);
    const { cookie: neuve } = await entrer();
    expect(await entre(neuve)).toBe(false);
    expect(await manque(neuve)).toBe("facteur");
  });
});

const cleDuServeur = async () => ((await (etat.auth as A).$context) as unknown as { secretConfig: Parameters<typeof garer>[3] }).secretConfig;
type LigneDouble = { secret: string; backupCodes: string; verified: number };
const lignes = () => etat.db.tous<LigneDouble>('SELECT secret, "backupCodes", verified FROM "twoFactor"');
const valables = async (id: string) => ((await (api().viewBackupCodes as unknown as (o: unknown) => Promise<{ backupCodes: string[] }>)({ body: { userId: id } })) as { backupCodes: string[] }).backupCodes;
/** Une requête à Better Auth par son adresse, comme le navigateur. */
const appelAuth = (chemin: string, cookie: string, corps: unknown, plus: Record<string, string> = {}) =>
  (etat.auth as A).handler(new Request(`${BASE}/api/auth${chemin}`, { method: "POST", headers: entetes(cookie, { "content-type": "application/json", ...plus }), body: JSON.stringify(corps) }));
const secoursPar = (cookie: string, code: string, plus: Record<string, unknown> = {}) => appelAuth("/two-factor/verify-backup-code", cookie, { code, ...plus });
const SUJET = "Code de secours utilisé sur votre compte MEGGA";
const emploisNotes = () => [genres.filter((g) => g === "code_secours").length, etat.courriels.filter((c) => c.sujet === SUJET).length];

/** Un clone d'entreprise ouvert par une clé d'accès, ses codes reçus. */
async function aCleSeule() {
  const { id, cookie } = await client();
  await prouverParCourriel(cookie);
  const p = await poserCle(cookie);
  return { id, cle: p.cle, cookie: p.cookie, codes: await recevoirCodes(p.cookie) };
}

describe("les codes de secours d'une clé d'accès seule", () => {
  it("dix codes, créés une seule fois même par deux onglets, sans note ni second e-mail ; Sécurité les remontre et les renouvelle", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    genres.length = 0;
    etat.courriels.length = 0;
    const [a, c] = await Promise.all([recevoirCodes(ouverte), recevoirCodes(ouverte)]);
    expect(a).toHaveLength(10);
    expect(new Set(a).size).toBe(10);
    expect(c).toEqual(a);
    expect(await lignes()).toMatchObject([{ secret: CODES_SEULS, verified: 0 }]);
    expect(genres).not.toContain("codes_secours");
    expect(etat.courriels.filter((m) => m.sujet === sujetDe("s-modif", "Nouveaux codes de secours"))).toEqual([]);
    expect(await (await appeler(facteursDuCompte, ouverte)).json()).toEqual({ facteurs: { cle: true, code: false, secours: true } });
    expect(await (await appeler(codesSecours, ouverte, {})).json()).toEqual({ codes: a });
    const neufs = ((await (await appeler(codesSecours, ouverte, { geste: "renouveler" })).json()) as { codes: string[] }).codes;
    expect(neufs.filter((x) => a.includes(x))).toEqual([]);
    expect(await valables(id)).toEqual(neufs);
    expect(genres).toContain("codes_secours");
  });

  it("jamais sans la clé donnée dans cette session, ni sans preuve récente", async () => {
    const { cookie } = await client();
    expect((await appeler(codesSecours, cookie, { geste: "creer" })).status).toBe(401);
    await prouverParCourriel(cookie);
    expect((await appeler(codesSecours, cookie, { geste: "creer" })).status).toBe(401);
    const { cookie: ouverte } = await poserCle(cookie);
    const autre = (await entrer()).cookie;
    expect((await appeler(codesSecours, autre, { geste: "creer" })).status).toBe(401);
    for (const corps of [{}, { geste: "renouveler" }]) expect((await appeler(codesSecours, ouverte, corps)).status).toBe(401);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = NULL, "forteLe" = NULL');
    const r = await appeler(codesSecours, ouverte, { geste: "creer" });
    expect([r.status, ((await r.json()) as { preuve?: boolean }).preuve]).toEqual([403, true]);
    expect(await lignes()).toEqual([]);
  });

  it("une clé posée avant d'ouvrir le clone les reçoit aussi ; un clone né d'une inscription publique, jamais", async () => {
    const { id, cookie } = await client(false);
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    expect(await entre(ouverte)).toBe(true);
    expect((await appeler(codesSecours, ouverte, { geste: "creer" })).status).toBe(409);
    expect(await lignes()).toEqual([]);
    expect(await (await appeler(facteursDuCompte, ouverte)).json()).toEqual({ facteurs: { cle: true, code: false } });
    // Le même compte, son clone rouvert depuis l'entreprise.
    await etat.db.ecrire("DELETE FROM clone_compte");
    await lier(etat.db, id, { titulaire: "t_neuf", zone: "europe" }, null, true);
    expect(await manque(ouverte)).toBe("codes");
    await recevoirCodes(ouverte);
    expect(await entre(ouverte)).toBe(true);
  });

  it("la création relit ce que le compte attend : un clone d'entreprise, une clé, pas d'application", async () => {
    const { id, cookie } = await client();
    const key = await cleDuServeur();
    const creer = () => creerSecours(etat.db, id, key);
    expect(await creer()).toBeNull();
    await prouverParCourriel(cookie);
    await poserCle(cookie);
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 0");
    expect(await creer()).toBeNull();
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 1");
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = 1');
    expect(await creer()).toBeNull();
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = 0');
    expect(await creer()).toHaveLength(10);
  });

  it("le mot de passe n'attend aucun code ; hors session, un code n'ouvre rien et reste valable", async () => {
    const { id, codes } = await aCleSeule();
    const e = await entrer();
    expect(e.corps.twoFactorRedirect).toBeUndefined();
    expect(await sessionVit(e.cookie)).toBe(true);
    const avant = await etat.db.tous("SELECT id FROM session");
    for (const plus of [{}, { disableSession: true }]) expect((await secoursPar("", codes[0], plus)).status).toBe(401);
    expect(await etat.db.tous("SELECT id FROM session")).toEqual(avant);
    expect(await valables(id)).toEqual(codes);
    expect(emploisNotes()).toEqual([0, 0]);
  });

  it("une connexion commencée avec l'application ne se finit plus par un code une fois l'application retirée", async () => {
    const { id, cle, cookie } = await aCleSeule();
    const { cookie: deux } = await poserAppli(await donnerCle(cle, cookie));
    const commencee = (await entrer()).cookie;
    expect((await appelAuth("/two-factor/disable", deux, { password: MOT_DE_PASSE })).status).toBe(200);
    const codes = await valables(id);
    const sessions = async () => (await etat.db.tous("SELECT id FROM session")).length;
    const avant = await sessions();
    expect((await secoursPar(commencee, codes[0])).status).toBe(401);
    expect(await valables(id)).toEqual(codes);
    // Même si l'étape de cette connexion existait encore, aucune session ne naîtrait.
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = 1');
    const reprise = (await entrer()).cookie;
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = 0');
    expect((await secoursPar(reprise, codes[0])).status).toBe(403);
    expect(await sessions()).toBe(avant);
    expect(emploisNotes()).toEqual([0, 0]);
  });

  it("ni code d'application ni adresse de son secret : refusés sans rien activer ni compter", async () => {
    const { id, cookie } = await aCleSeule();
    for (const [chemin, corps] of [["/two-factor/verify-totp", { code: "123456" }], ["/two-factor/get-totp-uri", { password: MOT_DE_PASSE }]] as const) {
      const r = await appelAuth(chemin, cookie, corps);
      expect([r.status, ((await r.json()) as { code: string }).code], chemin).toEqual([400, "TOTP_NOT_ENABLED"]);
    }
    expect(await etat.db.un('SELECT "twoFactorEnabled" AS v FROM "user" WHERE id = ?', id)).toEqual({ v: 0 });
    expect(await etat.db.un('SELECT "echecsPreuve" AS n FROM session WHERE token = ?', jetonDe(cookie))).not.toMatchObject({ n: 1 });
    expect(await lignes()).toMatchObject([{ secret: CODES_SEULS, verified: 0 }]);
  });

  it("la clé perdue : un code, une nouvelle clé, l'ancienne retirée, puis la suppression prouvée par la nouvelle", async () => {
    const { id, codes } = await aCleSeule();
    const ancienne = await uneCle();
    const { cookie: neuve } = await entrer();
    expect(await manque(neuve)).toBe("preuve");
    const ouverte = await donnerSecours(codes[0], neuve);
    expect(await entre(ouverte)).toBe(true);
    expect((await appeler(effacer, ouverte, { raison: "cher", cloneSeul: true })).status).toBe(403);
    const { cookie: posee, cle } = await poserCle(ouverte);
    await api().deletePasskey({ body: { id: ancienne }, headers: entetes(posee) });
    expect(await etat.db.tous("SELECT id FROM passkey")).toHaveLength(1);
    expect((await appeler(effacer, posee, { raison: "cher", cloneSeul: true })).status).toBe(403);
    const forte = await donnerCle(cle, posee);
    expect((await appeler(effacer, forte, { raison: "cher", cloneSeul: true })).status).toBe(200);
    // Les codes du clone partent avec lui ; le compte et sa clé restent.
    expect(await lignes()).toEqual([]);
    expect(await etat.db.un('SELECT id FROM "user" WHERE id = ?', id)).toEqual({ id });
    expect(await etat.db.tous("SELECT id FROM passkey")).toHaveLength(1);
  });

  it("cinq mauvais codes ferment la session ; aucun n'est noté comme employé", async () => {
    const { id, codes } = await aCleSeule();
    const { cookie: neuve } = await entrer();
    for (let i = 0; i < 5; i++) expect((await secoursPar(neuve, "faux0-faux0")).status).toBe(401);
    expect(await sessionVit(neuve)).toBe(false);
    expect((await secoursPar(neuve, codes[0])).status).toBe(401);
    expect(await valables(id)).toEqual(codes);
    expect(emploisNotes()).toEqual([0, 0]);
  });
});

describe("un seul jeu de codes, de la clé à l'application et retour", () => {
  it("l'application commencée puis laissée, activée, retirée : les mêmes codes, moins ceux employés", async () => {
    const { id, cookie, codes } = await aCleSeule();
    const ouverte = await donnerSecours(codes[0], cookie);
    const reste = codes.slice(1);
    // Un mauvais mot de passe : rien ne change.
    expect((await appelAuth("/two-factor/enable", ouverte, { password: "pas-le-bon" })).status).toBe(400);
    expect(await valables(id)).toEqual(reste);
    expect(await lignes()).toMatchObject([{ secret: CODES_SEULS }]);
    // Laissée avant son premier code.
    const debut = await appelAuth("/two-factor/enable", ouverte, { password: MOT_DE_PASSE });
    expect([debut.status, ((await debut.json()) as { backupCodes: string[] }).backupCodes]).toEqual([200, reste]);
    expect(await valables(id)).toEqual(reste);
    await donnerSecours(reste[0], ouverte);
    expect((await entrer()).corps.twoFactorRedirect).toBeUndefined();
    // Activée : l'écran montre ceux qui valent.
    const { cookie: deux, secours } = await poserAppli(ouverte);
    expect(secours).toEqual(reste.slice(1));
    expect(await valables(id)).toEqual(secours);
    expect(await lignes()).toHaveLength(1);
    // Un retrait refusé, puis fait.
    expect((await appelAuth("/two-factor/disable", deux, { password: "pas-le-bon" })).status).toBe(400);
    expect(await valables(id)).toEqual(secours);
    const r = await appelAuth("/two-factor/disable", deux, { password: MOT_DE_PASSE });
    expect(r.status).toBe(200);
    expect(await valables(id)).toEqual(secours);
    expect(await lignes()).toMatchObject([{ secret: CODES_SEULS, verified: 0 }]);
    expect(await entre(avec(deux, r))).toBe(true);
    expect((await entrer()).corps.twoFactorRedirect).toBeUndefined();
  });

  it("l'application d'abord, une clé ensuite : l'application retirée, ses codes restent avec la clé", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte, secours } = await poserAppli(cookie);
    const { cookie: deux } = await poserCle(ouverte);
    const r = await appelAuth("/two-factor/disable", deux, { password: MOT_DE_PASSE });
    expect(await valables(id)).toEqual(secours);
    expect(await entre(avec(deux, r))).toBe(true);
  });

  it("une application commencée sans clé puis laissée : la clé posée ensuite reçoit des codes montrés", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const laisses = ((await (await appelAuth("/two-factor/enable", cookie, { password: MOT_DE_PASSE })).json()) as { backupCodes: string[] }).backupCodes;
    const { cookie: ouverte } = await poserCle(cookie);
    expect(await manque(ouverte)).toBe("codes");
    const codes = await recevoirCodes(ouverte);
    expect(codes.filter((c) => laisses.includes(c))).toEqual([]);
    expect(await valables(id)).toEqual(codes);
    expect(await lignes()).toHaveLength(1);
  });

  it("tous les codes employés : l'activation en donne dix neufs", async () => {
    const { id, cookie, codes } = await aCleSeule();
    for (const c of codes) {
      await donnerSecours(c, cookie);
    }
    expect(await valables(id)).toEqual([]);
    const { secours } = await poserAppli(cookie);
    expect(secours).toHaveLength(10);
    expect(await valables(id)).toEqual(secours);
  });

  /** Pendant le geste de Better Auth : après la mise de côté des codes, avant leur retour. */
  async function pendant(chemin: "/two-factor/enable" | "/two-factor/disable", cookie: string, faire: () => Promise<void>): Promise<Response> {
    const c = (await (etat.auth as A).$context) as unknown as { password: { verify: (...a: unknown[]) => Promise<boolean> } };
    const verifier = c.password.verify;
    let fait = 0;
    c.password.verify = async (...a) => {
      fait++;
      await faire();
      return verifier(...a);
    };
    try {
      return await appelAuth(chemin, cookie, { password: MOT_DE_PASSE });
    } finally {
      c.password.verify = verifier;
      expect(fait).toBe(1);
    }
  }

  it.each(["/two-factor/enable", "/two-factor/disable"] as const)("un code donné pendant %s n'est pas accepté, et reste valable après ; un second geste attend", async (chemin) => {
    const a = await aCleSeule();
    const ouverte = chemin === "/two-factor/disable" ? (await poserAppli(a.cookie)).cookie : a.cookie;
    const { id, codes } = a;
    const statuts: number[] = [];
    const r = await pendant(chemin, ouverte, async () => {
      statuts.push((await secoursPar(ouverte, codes[0])).status);
      statuts.push((await appelAuth(chemin, ouverte, { password: MOT_DE_PASSE })).status);
      statuts.push((await appeler(codesSecours, ouverte, { geste: "renouveler" })).status);
      statuts.push((await appeler(codesSecours, ouverte, {})).status);
    });
    expect([r.status, ...statuts]).toEqual([200, 401, 409, 503, 503]);
    expect(await valables(id)).toEqual(codes);
    expect(emploisNotes()).toEqual([0, 0]);
  });

  it.each(["/two-factor/enable", "/two-factor/disable"] as const)("un code et %s ensemble : un code accepté ne revaut jamais", async (chemin) => {
    const a = await aCleSeule();
    let ouverte = chemin === "/two-factor/disable" ? (await poserAppli(a.cookie)).cookie : a.cookie;
    let acceptes = 0;
    for (const code of a.codes) {
      const [s, r] = await Promise.all([secoursPar(ouverte, code), appelAuth(chemin, ouverte, { password: MOT_DE_PASSE })]);
      if (s.status === 200) acceptes++;
      expect((await valables(a.id)).includes(code)).toBe(s.status !== 200);
      ouverte = avec(ouverte, r);
      if (chemin === "/two-factor/disable" && r.status === 200) ouverte = (await poserAppli(ouverte)).cookie;
    }
    expect((await valables(a.id)).length).toBe(10 - acceptes);
  });

  it("un code employé entre la lecture et la mise de côté reste employé", async () => {
    const { id, codes } = await aCleSeule();
    const key = await cleDuServeur();
    let lu = false;
    const espionnee = (tx: Base) =>
      Object.assign(Object.create(tx) as Base, {
        un: async (sql: string, ...v: never[]) => {
          const l = await tx.un(sql, ...v);
          if (!lu && sql.includes("AS codes")) {
            lu = true;
            await tx.ecrire('UPDATE "twoFactor" SET "backupCodes" = ?', await chiffrerCodes(key, codes.slice(1)));
          }
          return l;
        },
      });
    const b = Object.assign(Object.create(etat.db) as Base, { transaction: <T,>(f: (tx: Base) => Promise<T>) => etat.db.transaction((tx) => f(espionnee(tx))) });
    const g = await garer(b, id, "/two-factor/enable", key);
    expect(await valables(id)).toEqual([]);
    expect(await remettre(etat.db, g, true, key)).toEqual(codes.slice(1));
    expect([lu, await valables(id)]).toEqual([true, codes.slice(1)]);
  });

  it("la double authentification retirée par l'équipe : les codes partent, la clé en reçoit d'autres", async () => {
    const { id, cle, cookie, codes } = await aCleSeule();
    await poserAppli(cookie);
    const equipe = (await api().signUpEmail({ body: { name: "Paul", email: "paul@megga.ai", password: MOT_DE_PASSE }, headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }) })) as unknown as { user: { id: string } };
    await membre(etat.db, { utilisateur: equipe.user.id, role: "superadmin" });
    await retirerDoubleAuthentification(etat.db, acces({ utilisateur: equipe.user.id, superadmin: true }), id);
    expect(await lignes()).toEqual([]);
    const forte = await donnerCle(cle);
    expect(await manque(forte)).toBe("codes");
    // Une application recommencée puis laissée n'y change rien : personne n'a noté ses codes.
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date().toISOString());
    expect((await appelAuth("/two-factor/enable", forte, { password: MOT_DE_PASSE })).status).toBe(200);
    expect(await manque(forte)).toBe("codes");
    expect((await recevoirCodes(forte)).filter((c) => codes.includes(c))).toEqual([]);
  });

  it("le clone supprimé seul laisse au compte les codes de son application", async () => {
    const { id, cookie } = await aCleSeule();
    const { secours } = await poserAppli(cookie);
    expect(await delierDuClone(etat.db, id, "t_lea")).toBe("delie");
    expect(await valables(id)).toEqual(secours);
  });
});

type Ecriture = (o: { model: string }) => Promise<unknown>;
/** Autour d'une écriture de Better Auth dans une table, une fois ou à chaque fois. */
async function autour(ecriture: "update" | "delete", table: string, faire: (ecrire: () => Promise<unknown>) => Promise<unknown>): Promise<void> {
  const { adapter } = (await (etat.auth as A).$context) as unknown as { adapter: Record<string, Ecriture> };
  const origine = adapter[ecriture].bind(adapter);
  vi.spyOn(adapter, ecriture).mockImplementation((o) => (o.model === table ? faire(() => origine(o)) : origine(o)));
}
const attendre = (ms: number) => new Promise<void>((f) => setTimeout(f, ms));
const retirerCle = (cookie: string, id: string) => appelAuth("/passkey/delete-passkey", cookie, { id });
const retirerAppli = (cookie: string, password = MOT_DE_PASSE) => appelAuth("/two-factor/disable", cookie, { password });
/** Ce qui reste au compte : ses clés, et l'application. */
const facteursRestants = async (id: string) =>
  (await etat.db.tous('SELECT id FROM passkey WHERE "userId" = ?', id)).length + Number((await etat.db.un<{ v: number }>('SELECT "twoFactorEnabled" AS v FROM "user" WHERE id = ?', id))!.v);

/** Un clone d'entreprise avec une clé, l'application et ses codes. */
async function aCleEtAppli() {
  const a = await aCleSeule();
  return { ...a, cookie: (await poserAppli(a.cookie)).cookie };
}

describe("un seul geste à la fois sur les facteurs d'un compte", () => {
  it.each([0, 5, 15, 30])("l'application et la clé retirées à %i ms d'écart, dans les deux ordres : un facteur reste", async (ecart) => {
    const { id, cookie } = await aCleEtAppli();
    const cle = await uneCle();
    // Des écritures lentes, pour que les deux gestes se croisent à chaque écart.
    await autour("delete", "passkey", async (ecrire) => (await attendre(50), ecrire()));
    const [a, b] = await Promise.all([retirerAppli(cookie), attendre(ecart).then(() => retirerCle(cookie, cle))]);
    expect([a.status, b.status]).toEqual([200, 409]);
    expect(await facteursRestants(id)).toBe(1);
    const { cookie: deux } = await poserAppli(avec(cookie, a));
    const [c, d] = await Promise.all([retirerCle(deux, cle), attendre(ecart).then(() => retirerAppli(deux))]);
    expect([c.status, d.status]).toEqual([200, 409]);
    expect(await facteursRestants(id)).toBe(1);
  });

  it.each([0, 5, 15, 30])("deux clés retirées à %i ms d'écart : une reste", async (ecart) => {
    const { id, cookie } = await aCleSeule();
    await poserCle(cookie);
    const [une, deux] = (await etat.db.tous<{ id: string }>("SELECT id FROM passkey")).map((c) => c.id);
    await autour("delete", "passkey", async (ecrire) => (await attendre(50), ecrire()));
    const r = await Promise.all([retirerCle(cookie, une), attendre(ecart).then(() => retirerCle(cookie, deux))]);
    expect(r.map((x) => x.status)).toEqual([200, 409]);
    expect(await facteursRestants(id)).toBe(1);
    // Le geste fini, le suivant relit l'état juste.
    expect((await retirerCle(cookie, deux)).status).toBe(403);
  });

  it("un geste plus lent que 30 secondes tient encore son compte", async () => {
    const { id, cookie } = await aCleEtAppli();
    const cle = await uneCle();
    const heure = Date.now.bind(Date);
    let second = 0;
    await autour("update", "user", async (ecrire) => {
      const horloge = vi.spyOn(Date, "now").mockImplementation(() => heure() + 40_000);
      second = (await retirerCle(cookie, cle)).status;
      horloge.mockRestore();
      return ecrire();
    });
    expect((await retirerAppli(cookie)).status).toBe(200);
    expect(second).toBe(409);
    expect(await facteursRestants(id)).toBe(1);
  });

  it("le compte est libéré après un refus du contrôle, de Better Auth, d'un corps invalide, une erreur ordinaire", async () => {
    const { id, cookie } = await aCleSeule();
    const statuts: number[] = [];
    const note = async (r: Promise<Response>) => {
      statuts.push((await r).status);
      expect(changementEnCours(id)).toBe(false);
    };
    await note(retirerCle(cookie, await uneCle()));
    await note(appelAuth("/passkey/delete-passkey", cookie, {}));
    await poserCle(cookie);
    await note(appelAuth("/passkey/delete-passkey", cookie, { id: 3 }));
    await note(retirerCle(cookie, "inconnue"));
    await note(appelAuth("/two-factor/enable", cookie, { password: "pas-le-bon" }));
    await note(appelAuth("/two-factor/enable", cookie, { password: 3 }));
    await note(appelAuth("/two-factor/generate-backup-codes", cookie, { password: MOT_DE_PASSE }));
    expect(statuts).toEqual([403, 400, 400, 404, 400, 400, 400]);
    await autour("delete", "passkey", async () => {
      throw new Error("panne");
    });
    await retirerCle(cookie, await uneCle()).catch(() => null);
    expect(changementEnCours(id)).toBe(false);
    vi.mocked(((await (etat.auth as A).$context) as unknown as { adapter: Record<string, Ecriture> }).adapter.delete).mockRestore();
    expect((await retirerCle(cookie, await uneCle())).status).toBe(200);
  });

  it("l'application qui s'active ne croise ni un autre geste ni la création des codes", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    const { totpURI } = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(ouverte) })) as unknown as { totpURI: string };
    const pendantElle: unknown[] = [];
    await autour("update", "user", async (ecrire) => {
      pendantElle.push((await appelAuth("/two-factor/enable", ouverte, { password: MOT_DE_PASSE })).status, await creerSecours(etat.db, id, await cleDuServeur()));
      return ecrire();
    });
    const r = await appelAuth("/two-factor/verify-totp", ouverte, { code: await totp(totpURI) });
    expect([r.status, pendantElle, changementEnCours(id)]).toEqual([200, [409, null], false]);
    expect(await lignes()).toMatchObject([{ verified: 1 }]);
  });
});

describe("un code refusé parce qu'un autre geste tient le compte", () => {
  it("n'est pas compté comme un mauvais code : la session reste ouverte, et le code passe ensuite", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    const { totpURI } = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(ouverte) })) as unknown as { totpURI: string };
    const donner = async () => (await appelAuth("/two-factor/verify-totp", ouverte, { code: await totp(totpURI) })).status;
    const autre = prendre(id, "essai");
    const statuts: number[] = [];
    for (let i = 0; i < 7; i++) statuts.push(await donner());
    liberer(autre);
    expect(statuts).toEqual(Array(7).fill(409));
    expect(genres).not.toContain("codes_faux");
    expect(await donner()).toBe(200);
  });
});

describe("un geste mort en route", () => {
  const laisse = () => etat.db.un("SELECT jeu_gare FROM clone_compte WHERE jeu_gare IS NOT NULL");
  const enable = (cookie: string) => appelAuth("/two-factor/enable", cookie, { password: MOT_DE_PASSE });
  const preparerA = async (chemin: string) => (chemin === "/two-factor/enable" ? aCleSeule() : aCleEtAppli());
  /** Le geste s'arrête à cette écriture, faite ou non : par une erreur ordinaire, ou avec le processus. */
  async function mourir(chemin: string, cookie: string, faite: boolean, comment: "une erreur" | "un arrêt"): Promise<void> {
    let atteint = () => {};
    const la = new Promise<void>((f) => (atteint = f));
    await autour(chemin === "/two-factor/enable" ? "update" : "delete", "twoFactor", async (ecrire) => {
      if (faite) await ecrire();
      atteint();
      if (comment === "une erreur") throw new Error("panne");
      return new Promise(() => {});
    });
    const r = (chemin === "/two-factor/enable" ? enable : retirerAppli)(cookie).catch(() => null);
    await la;
    if (comment === "une erreur") await r;
    else (globalThis as unknown as { gestesFacteurs: Map<string, unknown> }).gestesFacteurs.clear();
    // Le processus reparti : un Better Auth neuf sur la même base.
    vi.mocked(((await (etat.auth as A).$context) as unknown as { adapter: Record<string, Ecriture> }).adapter[chemin === "/two-factor/enable" ? "update" : "delete"]).mockRestore();
  }

  it.each(
    ["/two-factor/enable", "/two-factor/disable"].flatMap((c) => [true, false].flatMap((f) => (["une erreur", "un arrêt"] as const).map((m) => [c, f ? "faite" : "pas faite", m] as const))),
  )("%s, son écriture %s, par %s : les codes notés reviennent, sans l'application, moins celui employé avant", async (chemin, faite, comment) => {
    const { id, cookie, codes } = await preparerA(chemin);
    await donnerSecours(codes[0], cookie);
    await mourir(chemin, cookie, faite === "faite", comment);
    expect(await laisse()).toBeDefined();
    await reparer(etat.db, id);
    expect(await laisse()).toBeUndefined();
    expect(await valables(id)).toEqual(codes.slice(1));
    expect(await lignes()).toMatchObject([{ secret: CODES_SEULS, verified: 0 }]);
    // Le jeu rendu une fois ne revient pas : un code employé depuis reste employé.
    const { cookie: neuve } = await entrer();
    await donnerSecours(codes[1], neuve);
    await reparer(etat.db);
    expect(await valables(id)).toEqual(codes.slice(2));
    expect((await secoursPar(neuve, codes[0])).status).toBe(401);
  });

  it("le retrait mort avant d'avoir rien fait : l'application et ses codes comme avant, dès la connexion par un code", async () => {
    const { id, cookie, codes } = await aCleEtAppli();
    await garer(etat.db, id, "/two-factor/disable", await cleDuServeur());
    (globalThis as unknown as { gestesFacteurs: Map<string, unknown> }).gestesFacteurs.clear();
    const e = await entrer();
    expect(e.corps.twoFactorRedirect).toBe(true);
    expect(await entre(await donnerSecours(codes[0], e.cookie))).toBe(true);
    expect(await valables(id)).toEqual(codes.slice(1));
    expect(await lignes()).toMatchObject([{ verified: 1 }]);
    expect(await sessionVit(cookie)).toBe(true);
  });

  it.each(["entrer dans le clone", "les facteurs", "la preuve par un code", "les voir", "les renouveler", "activer", "la création"])("réparé avant : %s", async (quoi) => {
    const { id, cookie, codes } = await aCleSeule();
    await mourir("/two-factor/enable", cookie, true, "un arrêt");
    if (quoi === "entrer dans le clone") expect(await entre(cookie)).toBe(true);
    if (quoi === "les facteurs") expect(await (await appeler(facteursDuCompte, cookie)).json()).toEqual({ facteurs: { cle: true, code: false, secours: true } });
    if (quoi === "la preuve par un code") {
      expect((await secoursPar(cookie, codes[0])).status).toBe(200);
      expect(await valables(id)).toEqual(codes.slice(1));
      return;
    }
    if (quoi === "les voir") expect(await (await appeler(codesSecours, cookie, {})).json()).toEqual({ codes });
    if (quoi === "les renouveler") {
      const neufs = ((await (await appeler(codesSecours, cookie, { geste: "renouveler" })).json()) as { codes: string[] }).codes;
      expect(neufs).toHaveLength(10);
      await reparer(etat.db);
      expect(await valables(id)).toEqual(neufs);
      return;
    }
    if (quoi === "activer") expect((await poserAppli(cookie)).secours).toEqual(codes);
    if (quoi === "la création") expect(await creerSecours(etat.db, id, await cleDuServeur())).toBeNull();
    expect(await valables(id)).toEqual(codes);
    expect(await laisse()).toBeUndefined();
  });

  it("jamais pendant un geste en cours ; un geste que Better Auth n'a pas commencé en 30 secondes ne compte plus", async () => {
    const { id, codes } = await aCleSeule();
    const key = await cleDuServeur();
    const g = await garer(etat.db, id, "/two-factor/enable", key);
    await reparer(etat.db);
    expect(await valables(id)).toEqual([]);
    const heure = Date.now.bind(Date);
    const horloge = vi.spyOn(Date, "now").mockImplementation(() => heure() + 30_001);
    await reparer(etat.db, id);
    expect(await valables(id)).toEqual(codes);
    // Un geste qui a perdu son compte n'écrit plus, et ne libère pas le suivant.
    const suivant = await garer(etat.db, id, "/two-factor/enable", key);
    expect(await remettre(etat.db, g, true, key)).toBeNull();
    expect(await valables(id)).toEqual([]);
    expect(changementEnCours(id)).toBe(true);
    await remettre(etat.db, suivant, false, key);
    expect(await valables(id)).toEqual(codes);
    horloge.mockRestore();
    liberer(suivant);
  });
});

describe("les codes effacés pendant le retrait de l'application", () => {
  it.each(["avant", "après"])("le clone supprimé %s l'effacement de Better Auth : aucun code ne revient au compte", async (quand) => {
    const { id, cookie } = await aCleEtAppli();
    await autour("delete", "twoFactor", async (ecrire) => {
      if (quand === "après") await ecrire();
      expect(await delierDuClone(etat.db, id, "t_lea")).toBe("delie");
      if (quand === "avant") await ecrire();
    });
    expect((await retirerAppli(cookie)).status).toBe(200);
    expect(await lignes()).toEqual([]);
    // Rouvert depuis l'entreprise, ce compte attend d'autres codes.
    await lier(etat.db, id, { titulaire: "t_neuf", zone: "europe" }, null, true);
    await reparer(etat.db);
    expect(await lignes()).toEqual([]);
  });

  it("le clone supprimé pendant un retrait refusé : l'application garde ses codes", async () => {
    const { id, cookie, codes } = await aCleEtAppli();
    const c = (await (etat.auth as A).$context) as unknown as { password: { verify: () => Promise<boolean> } };
    vi.spyOn(c.password, "verify").mockImplementationOnce(async () => {
      expect(await delierDuClone(etat.db, id, "t_lea")).toBe("delie");
      return false;
    });
    expect((await retirerAppli(cookie)).status).toBe(400);
    expect(await valables(id)).toEqual(codes);
  });

  it("la double authentification retirée par l'équipe attend la fin du geste du titulaire, puis passe", async () => {
    const { id, cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    const { totpURI } = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(ouverte) })) as unknown as { totpURI: string };
    await membre(etat.db, { utilisateur: "paul", role: "superadmin" });
    const parLEquipe = () => retirerDoubleAuthentification(etat.db, acces({ utilisateur: "paul", superadmin: true }), id);
    let refus: unknown;
    await autour("update", "user", async (ecrire) => {
      refus = await parLEquipe().catch((e: unknown) => e);
      return ecrire();
    });
    expect((await appelAuth("/two-factor/verify-totp", ouverte, { code: await totp(totpURI) })).status).toBe(200);
    expect(refus).toMatchObject({ statut: 409 });
    expect(await lignes()).toMatchObject([{ verified: 1 }]);
    await parLEquipe();
    expect(changementEnCours(id)).toBe(false);
    expect(await lignes()).toEqual([]);
    expect(await etat.db.un('SELECT "twoFactorEnabled" AS n FROM "user" WHERE id = ?', id)).toEqual({ n: 0 });
    expect(await etat.db.un("SELECT secours_le, jeu_gare FROM clone_compte")).toEqual({ secours_le: null, jeu_gare: null });
  });
});

describe("« Code de secours utilisé »", () => {
  it("une fois par code accepté, à la connexion comme dans une session ouverte ; un refus n'écrit rien", async () => {
    // Un clone né d'une inscription publique, avec l'application.
    const { cookie } = await client(false);
    await prouverParCourriel(cookie);
    const { secours } = await poserAppli(cookie);
    const etape = (await entrer()).cookie;
    expect((await secoursPar(etape, "faux0-faux0")).status).toBe(401);
    expect(emploisNotes()).toEqual([0, 0]);
    const ouverte = await donnerSecours(secours[0], etape);
    await vi.waitFor(() => expect(emploisNotes()).toEqual([1, 1]));
    await expect(donnerSecours(secours[0], ouverte)).rejects.toThrow();
    await donnerSecours(secours[1], ouverte);
    await vi.waitFor(() => expect(emploisNotes()).toEqual([2, 2]));
    // Sans ouvrir de session, le code est employé lui aussi.
    expect((await secoursPar((await entrer()).cookie, secours[2], { disableSession: true })).status).toBe(200);
    await vi.waitFor(() => expect(emploisNotes()).toEqual([3, 3]));
  });

  it("une clé d'accès seule : la même note", async () => {
    const { codes } = await aCleSeule();
    await donnerSecours(codes[0], (await entrer()).cookie);
    await vi.waitFor(() => expect(emploisNotes()).toEqual([1, 1]));
  });
});

describe("le dernier facteur", () => {
  const refus = { body: { code: DERNIER_FACTEUR, message: TS.sansFacteur } };

  it("la seule clé d'accès reste ; avec une seconde ou l'application, elle se retire", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserCle(cookie);
    const retirer = async (id: string) => api().deletePasskey({ body: { id }, headers: entetes(ouverte) });
    await expect(retirer(await uneCle())).rejects.toMatchObject(refus);
    await poserCle(ouverte);
    await retirer(await uneCle());
    await expect(retirer(await uneCle())).rejects.toMatchObject(refus);
    const { cookie: deux } = await poserAppli(ouverte);
    await api().deletePasskey({ body: { id: await uneCle() }, headers: entetes(deux) });
    expect(await etat.db.tous("SELECT id FROM passkey")).toEqual([]);
  });

  it("l'application seule reste", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cookie: ouverte } = await poserAppli(cookie);
    await expect(api().disableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(ouverte) })).rejects.toMatchObject(refus);
    expect(await entre(ouverte)).toBe(true);
  });
});

describe("l'étape de sécurité à l'écran", () => {
  type Props = Parameters<typeof EtapeSecurite>[0];
  const page = async (cookie: string, ...etape: string[]) => {
    Object.assign(etat, { cookie, ecran: [PAGE_SECURITE, ...etape].join("/") });
    return PagePremiereFois();
  };
  /** Ce que la mise en page donne à l'écran ; null quand elle le laisse à la page (qui mène plus loin). */
  const ecran = async (cookie: string): Promise<Props | null> => {
    Object.assign(etat, { cookie, ecran: `${PAGE_SECURITE}/application` });
    const m = (await MiseEnPage({ children: null } as unknown as Parameters<typeof MiseEnPage>[0])) as ReactElement<{ children: [unknown, ReactElement<Props>] }> | null;
    if (!m) return null;
    expect(m.props.children[1].type).toBe(EtapeSecurite);
    expect(m.props.children[1].props.adresse).toBe(`${PAGE_SECURITE}/application`);
    return m.props.children[1].props;
  };
  const rendu = (p: Partial<Props>) =>
    renderToStaticMarkup(
      createElement(EtapeSecurite, { utilisateur: "compte", obligatoire: true, manque: "facteur", facteurs: { cle: false, code: false }, motDePasse: true, espace: "/accueil/fleuriste", supprimer: { abonnement: null, cloneSeul: true }, ...p }),
    );

  it("obligatoire sans facteur, avec l'espace de l'entreprise et la suppression ; facultative pour les autres", async () => {
    const { cookie } = await client();
    expect(await page(cookie)).toBeNull();
    expect(await ecran(cookie)).toMatchObject({ obligatoire: true, manque: "facteur", motDePasse: true, espace: "/accueil/fleuriste", supprimer: { cloneSeul: true } });
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 0");
    expect(await page(cookie)).toBeNull();
    expect(await ecran(cookie)).toMatchObject({ obligatoire: false, manque: "facteur", espace: null, supprimer: null });
  });

  it("un facteur que la session n'a pas donné : « Confirmez votre identité » ; donné, son clone ; pour les autres clones, Sécurité", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cle, cookie: posee } = await poserCle(cookie);
    const { cookie: neuve } = await entrer();
    expect(await ecran(neuve)).toMatchObject({ manque: "preuve", facteurs: { cle: true, code: false }, supprimer: null });
    expect((await generateMetadata()).title).toEqual({ absolute: TC.onboarding.titreOnglet(TS.preuveTitre) });
    const donnee = await donnerCle(cle, neuve);
    // Sans ses codes de secours, l'étape les montre ; reçus, elle mène au clone.
    expect(await ecran(donnee)).toMatchObject({ manque: "codes", espace: "/accueil/fleuriste", supprimer: null });
    await recevoirCodes(posee);
    expect(await ecran(donnee)).toBeNull();
    await expect(page(donnee)).rejects.toThrow(/vers \/clone$/);
    await expect(page(donnee, "codes")).rejects.toThrow(/vers \/clone$/);
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 0");
    await expect(page(donnee)).rejects.toThrow("vers /clone/securite");
  });

  it("une adresse par temps ; les autres n'existent pas", async () => {
    const { cookie } = await client();
    for (const e of [["application"], ["application", "code"], ["codes", "notes"], ["identite", "secours"], ["supprimer", "identite"]]) expect(await page(cookie, ...e)).toBeNull();
    for (const e of [["autre"], ["codes", "autre"], ["supprimer", "confirmer", "encore"]]) await expect(page(cookie, ...e)).rejects.toThrow("introuvable");
  });

  it("la preuve : un code de secours pour une clé seule qui en a, jamais au plancher", () => {
    const fen = (facteurs: Facteurs, secours = true) => methodesDe(facteurs, secours);
    expect(fen({ cle: true, code: false, secours: true })).toEqual(["cle", "secours"]);
    expect(fen({ cle: true, code: false, secours: true }, false)).toEqual(["cle"]);
    expect(fen({ cle: true, code: false })).toEqual(["cle"]);
    expect(fen({ cle: false, code: true })).toEqual(["appli", "secours"]);
  });

  it("« Passer » manque seulement quand l'étape est obligatoire ; ses sorties, seulement quand elle l'est", () => {
    const obligatoire = rendu({});
    expect(obligatoire).not.toContain(TC.passer);
    expect(obligatoire).toMatch(/<a [^>]*href="\/accueil\/fleuriste"[^>]*>Votre entreprise<\/a>.*>Supprimer le clone</);
    expect(rendu({ supprimer: { abonnement: null, cloneSeul: false } })).toContain(">Supprimer le compte<");
    const facultative = rendu({ obligatoire: false, espace: null, supprimer: null });
    expect(facultative).toContain(`>${TC.passer}<`);
    expect(facultative).not.toMatch(/Votre entreprise|Supprimer le/);
  });

  it("la preuve et les codes de secours, sans la suppression", () => {
    const preuve = rendu({ manque: "preuve", facteurs: { cle: true, code: true }, supprimer: null });
    expect(preuve).toMatch(new RegExp(`<h1[^>]*>${TS.preuveTitre}</h1>.*Application d&#x27;authentification.*${TS.codeSecoursChamp}.*Votre entreprise`));
    const codes = rendu({ manque: "codes", facteurs: { cle: true, code: false }, supprimer: null });
    expect(codes).toContain('aria-busy="true"');
    expect(codes.match(/<li><\/li>/g)).toHaveLength(10);
    for (const r of [preuve, codes]) expect(r).not.toContain("Supprimer le");
  });
});
