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
import PagePremiereFois from "@/app/clone/securite/premiere/page";
import { MiseEnPlace } from "@/app/clone/securite/premiere/mise-en-place";
import { ConfirmerIdentite, SortiesDuClone } from "@/app/clone/securite/premiere/obligatoire";
import { PremiereFois } from "@/app/clone/securite/premiere/premiere-fois";
import { TS } from "@/lib/admin/textes-securite";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, jetonInscriptionClone, lier, oublierSessions } from "@/lib/clone";
import { etapeClone, gardeClone, PAGE_SECURITE } from "@/lib/clone-garde";
import { titulaireDe } from "@/lib/clone-session";
import type { Base } from "@/lib/donnees/base";
import { DERNIER_FACTEUR } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";
import { type CleEssai, cleEssai, entreeDe, poseDe } from "./cle-acces-aides";
import { sujetDe } from "./courriels-aides";

// Un clone ouvert depuis le compte d'une entreprise attend une clé d'accès ou l'application d'authentification (décision de
// Julien du 22.12.2026) : ses pages, ses routes, la connexion, les codes de secours, le dernier facteur. Un clone né d'une
// inscription publique garde l'étape facultative. Un vrai Better Auth, une vraie clé d'essai, une porte simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const COURRIEL = "lea@fleuriste.ch";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, cookie: "", courriels: [] as Courriel[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000", cookie: etat.cookie }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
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
beforeEach(async () => {
  oublierSessions();
  porte.length = 0;
  etat.courriels.length = 0;
  etat.cookie = "";
  for (const [k, v] of Object.entries({ BETTER_AUTH_SECRET: SECRET, CLONE_URL: "http://porte.test", CLONE_JETON: "jeton-de-la-console-des-essais-32-caracteres-au-moins" })) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    porte.push(new URL(url).pathname);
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
    const { cle } = await poserCle(cookie);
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
  const page = async (cookie: string) => {
    etat.cookie = cookie;
    return (await PagePremiereFois({ searchParams: Promise.resolve({}) } as Parameters<typeof PagePremiereFois>[0])) as ReactElement<{ titre?: string; bas?: ReactElement<{ espace: unknown; supprimer: unknown }> | null; children: ReactElement<Record<string, unknown>> }>;
  };

  it("obligatoire sans facteur, avec l'espace de l'entreprise et la suppression ; facultative pour les autres", async () => {
    const { cookie } = await client();
    const p = await page(cookie);
    expect(p.props.children.type).toBe(PremiereFois);
    expect(p.props.children.props.obligatoire).toBe(true);
    expect(p.props.bas!.props).toMatchObject({ espace: "/accueil/fleuriste", supprimer: { cloneSeul: true } });
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 0");
    const q = await page(cookie);
    expect(q.props.children.props.obligatoire).toBe(false);
    expect(q.props.bas).toBeNull();
  });

  it("un facteur que la session n'a pas donné : « Confirmez votre identité » ; donné, son clone ; pour les autres clones, Sécurité", async () => {
    const { cookie } = await client();
    await prouverParCourriel(cookie);
    const { cle } = await poserCle(cookie);
    const { cookie: neuve } = await entrer();
    const p = await page(neuve);
    expect(p.props.titre).toBe(TS.preuveTitre);
    expect(p.props.children.type).toBe(ConfirmerIdentite);
    expect(p.props.children.props.facteurs).toEqual({ cle: true, code: false });
    const donnee = await donnerCle(cle, neuve);
    await expect(page(donnee)).rejects.toThrow(/vers \/clone$/);
    await etat.db.ecrire("UPDATE clone_compte SET facteur_exige = 0");
    await expect(page(donnee)).rejects.toThrow("vers /clone/securite");
  });

  it("« Passer » manque seulement quand l'étape est obligatoire", () => {
    for (const C of [PremiereFois, MiseEnPlace]) {
      expect(renderToStaticMarkup(createElement(C, { obligatoire: true }))).not.toContain(TC.passer);
      expect(renderToStaticMarkup(createElement(C, {}))).toContain(TC.passer);
    }
  });

  it("sous la carte : « Votre entreprise », et « Supprimer le clone » ou « Supprimer le compte »", () => {
    const bas = (cloneSeul: boolean) => renderToStaticMarkup(createElement(SortiesDuClone, { espace: "/accueil/fleuriste", supprimer: { abonnement: null, cloneSeul } }));
    expect(bas(true)).toMatch(/<a href="\/accueil\/fleuriste"[^>]*>Votre entreprise<\/a>.*>Supprimer le clone</);
    expect(bas(false)).toContain(">Supprimer le compte<");
  });
});
