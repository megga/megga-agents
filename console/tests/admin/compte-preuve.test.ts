import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as changerNom } from "@/app/api/admin/compte/route";
import { POST as changerCourriel } from "@/app/api/admin/compte/courriel/route";
import { GET as facteursPreuve, POST as preuve } from "@/app/api/admin/compte/preuve/route";
import { POST as codeMail } from "@/app/api/equipe/code-mail/route";
import { lireJournal } from "@/lib/admin/journal";
import { listerMembres } from "@/lib/admin/membres";
import { optionsAuth } from "@/lib/auth";
import type { Base, Valeur } from "@/lib/donnees/base";
import { ECHECS_PREUVE_MAX, reserverEssai } from "@/lib/auth";
import { PREUVE_ATTENDUE, PREUVE_MS } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { codeAffiche, sujetDe, themeDe } from "../courriels-aides";
import { acces, baseEssai, membre } from "./aides";

// La preuve d'identité de l'équipe par un code reçu par e-mail (api/admin/compte/preuve) et le changement d'adresse d'un membre
// (api/admin/compte/courriel), par leurs routes, avec un vrai Better Auth sur la base de l'essai. Les e-mails sont retenus.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const MDP = "ancien-mot-de-passe";
type Auth = ReturnType<typeof betterAuth>;

const etat = vi.hoisted(() => ({
  db: undefined as unknown as Base,
  auth: undefined as unknown as ReturnType<typeof betterAuth>,
  mails: [] as { a: string; sujet: string; texte: string; html: string }[],
  panne: false,
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  sessionDe: async (r: Request) => etat.auth.api.getSession({ headers: r.headers }),
}));
vi.mock("@/lib/courriel", () => ({
  envoyer: async (m: { a: string; sujet: string; texte: string; html: string }) => {
    if (etat.panne) throw new Error("panne");
    etat.mails.push(m);
  },
}));

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte" }), secret: SECRET, baseURL: "http://localhost:3000" }) as Auth;
  etat.mails = [];
  etat.panne = false;
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.test");
});

const cookieDe = (h: Headers) => h.getSetCookie().map((c) => c.split(";")[0]).join("; ");

async function inscrire(courriel: string) {
  const { headers, response } = await etat.auth.api.signUpEmail({ body: { name: "Chef", email: courriel, password: MDP }, returnHeaders: true });
  return { id: response.user.id, cookie: cookieDe(headers) };
}

/** Un membre de l'équipe, inscrit puis connecté : sa session ne porte aucune preuve. */
async function membreInscrit(courriel = "chef@megga.test") {
  const c = await inscrire(courriel);
  await membre(etat.db, { utilisateur: c.id, role: "superadmin" });
  return c;
}

/** Une autre session du compte (un autre appareil), son code reçu par e-mail donné. */
async function connecter(courriel: string): Promise<string> {
  const { headers } = await etat.auth.api.signInEmail({ body: { email: courriel, password: MDP }, returnHeaders: true });
  const cookie = cookieDe(headers);
  const s = await etat.auth.api.getSession({ headers: new Headers({ cookie }) });
  await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE token = ?', false, s!.session.token);
  return cookie;
}

type Route = (r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const appel = (f: Route, cookie: string, corps?: unknown, o: { methode?: string; origine?: string } = {}) =>
  f(new Request("http://localhost/api/admin/compte", {
    method: o.methode ?? "POST",
    headers: { "content-type": "application/json", origin: o.origine ?? "http://localhost", cookie },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }), { params: Promise.resolve({}) });

const session = (cookie: string) => etat.auth.api.getSession({ headers: new Headers({ cookie }) });
const dernierCode = (a: string) => /(\d{6})/.exec([...etat.mails].reverse().find((m) => m.a === a)!.texte)![1];
const faux = (code: string) => (code === "000000" ? "111111" : "000000");
const courrielDe = async (id: string) => (await etat.db.un<{ email: string }>('SELECT email FROM "user" WHERE id = ?', id))?.email;

/** La preuve par le code reçu par e-mail, de bout en bout. */
async function prouverParCode(cookie: string, courriel: string) {
  expect((await appel(preuve, cookie, { geste: "envoyer" })).status).toBe(200);
  expect((await appel(preuve, cookie, { geste: "verifier", code: dernierCode(courriel) })).status).toBe(204);
}

describe("la preuve d'un membre par le code reçu par e-mail", () => {
  it("GET dit les facteurs ; le code part à l'adresse du compte, en clair ; le bon code ouvre les modifications 10 minutes", async () => {
    const c = await membreInscrit();
    const f = await appel(facteursPreuve, c.cookie, undefined, { methode: "GET" });
    expect([f.status, await f.json()]).toEqual([200, { facteurs: { cle: false, code: false } }]);
    expect((await appel(changerNom, c.cookie, { nom: "Alix" }, { methode: "PATCH" })).status).toBe(403);

    const r = await appel(preuve, c.cookie, { geste: "envoyer" });
    expect([r.status, await r.json()]).toEqual([200, { courriel: "chef@megga.test" }]);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(etat.mails.map((m) => [m.a, m.sujet])).toEqual([["chef@megga.test", sujetDe("c-preuve")]]);
    expect(themeDe(etat.mails[0].html)).toBe("clair");
    const code = dernierCode("chef@megga.test");
    expect(etat.mails[0].html).toContain(codeAffiche(code));
    // Rouverte, la fenêtre garde le code qui vaut encore : rien ne repart.
    expect(await (await appel(preuve, c.cookie, { geste: "envoyer" })).json()).toEqual({ courriel: "chef@megga.test", deja: true });
    expect(etat.mails).toHaveLength(1);

    const mauvais = await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) });
    expect([mauvais.status, await mauvais.json()]).toEqual([400, { erreur: TC.erreurCode }]);
    expect((await appel(preuve, c.cookie, { geste: "verifier", code })).status).toBe(204);
    const s = await session(c.cookie);
    expect(s?.session).toMatchObject({ preuveLe: expect.any(Date) });
    expect((s?.session as { forteLe?: unknown; courrielLe?: unknown }).forteLe ?? null).toBeNull();
    expect((s?.session as { forteLe?: unknown; courrielLe?: unknown }).courrielLe ?? null).toBeNull();
    // Deux modifications dans la même preuve.
    expect((await appel(changerNom, c.cookie, { nom: "Alix" }, { methode: "PATCH" })).status).toBe(200);
    expect((await appel(changerNom, c.cookie, { nom: "Alix Martin" }, { methode: "PATCH" })).status).toBe(200);
    // Le code ne vaut qu'une fois.
    expect((await appel(preuve, c.cookie, { geste: "verifier", code })).status).toBe(400);
  });

  it("« renvoyer » remplace le code ; un code expiré se dit mort ; 5 envois par heure", async () => {
    const c = await membreInscrit();
    await appel(preuve, c.cookie, { geste: "envoyer" });
    const premier = dernierCode("chef@megga.test");
    expect(await (await appel(preuve, c.cookie, { geste: "envoyer", renvoyer: true })).json()).toEqual({ courriel: "chef@megga.test" });
    expect(etat.mails).toHaveLength(2);
    const second = dernierCode("chef@megga.test");
    if (premier !== second) expect((await appel(preuve, c.cookie, { geste: "verifier", code: premier })).status).toBe(400);
    await etat.db.ecrire("UPDATE clone_code SET expire_le = ?", new Date(Date.now() - 1000).toISOString());
    const mort = await appel(preuve, c.cookie, { geste: "verifier", code: second });
    expect([mort.status, await mort.json()]).toEqual([400, { erreur: TC.erreurCode, mort: true }]);
    for (let i = 0; i < 3; i++) expect((await appel(preuve, c.cookie, { geste: "envoyer", renvoyer: true })).status).toBe(200);
    const trop = await appel(preuve, c.cookie, { geste: "envoyer", renvoyer: true });
    expect([trop.status, await trop.json()]).toEqual([429, { erreur: TC.erreurTropDeDemandes }]);
  });

  it("un e-mail qui ne part pas : 503, et son code n'est pas gardé", async () => {
    const d = await membreInscrit("deux@megga.test");
    etat.panne = true;
    const panne = await appel(preuve, d.cookie, { geste: "envoyer" });
    expect([panne.status, await panne.json()]).toEqual([503, { erreur: TC.erreurGenerale }]);
    // Le code d'un e-mail qui n'est pas parti n'est pas gardé : le prochain envoi en crée un.
    etat.panne = false;
    expect(await (await appel(preuve, d.cookie, { geste: "envoyer" })).json()).toEqual({ courriel: "deux@megga.test" });
  });

  it("cinq mauvais codes d'affilée ferment la session (401)", async () => {
    const c = await membreInscrit();
    await appel(preuve, c.cookie, { geste: "envoyer" });
    const code = dernierCode("chef@megga.test");
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) expect((await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) })).status).toBe(400);
    const fin = await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) });
    expect([fin.status, await fin.json()]).toEqual([401, { erreur: TC.erreurCode }]);
    expect(await session(c.cookie)).toBeNull();
  });

  it("l'essai d'un code se réserve dans la base : donnés ensemble, jamais plus de cinq passent", async () => {
    const c = await membreInscrit();
    const jeton = (await session(c.cookie))!.session.token;
    const r = await Promise.all(Array.from({ length: ECHECS_PREUVE_MAX + 3 }, () => reserverEssai(etat.db, jeton)));
    expect(r.filter(Boolean)).toHaveLength(ECHECS_PREUVE_MAX);
    expect(Number((await etat.db.un<{ n: unknown }>('SELECT "echecsPreuve" AS n FROM session WHERE token = ?', jeton))?.n)).toBe(ECHECS_PREUVE_MAX);
    expect(await reserverEssai(etat.db, "jeton-inconnu")).toBe(false);
  });

  it("cinq mauvais codes donnés ensemble ferment la session, une seule fois au journal", async () => {
    const c = await membreInscrit();
    await appel(preuve, c.cookie, { geste: "envoyer" });
    const code = dernierCode("chef@megga.test");
    const r = await Promise.all(Array.from({ length: ECHECS_PREUVE_MAX }, () => appel(preuve, c.cookie, { geste: "verifier", code: faux(code) })));
    expect(r.map((x) => x.status)).toContain(401);
    expect(await session(c.cookie)).toBeNull();
    const fermees = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "compte.preuveFermee");
    expect(fermees).toHaveLength(1);
    expect(fermees[0]).toMatchObject({ qui: c.id, courriel: "chef@megga.test", resultat: "refuse code" });
  });

  it("cinq mauvais codes reçus par e-mail ferment aussi les sessions de la porte d'un membre qui a un clone, une fois", async () => {
    const c = await membreInscrit();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", c.id);
    const appels: string[] = [];
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (appels.push(new URL(url).pathname), Response.json({ revoque: true }))));
    try {
      await appel(preuve, c.cookie, { geste: "envoyer" });
      const code = dernierCode("chef@megga.test");
      await Promise.all(Array.from({ length: ECHECS_PREUVE_MAX + 2 }, () => appel(preuve, c.cookie, { geste: "verifier", code: faux(code) })));
      expect(await session(c.cookie)).toBeNull();
      expect(appels.filter((a) => a === "/interne/revoquer")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("l'e-mail et l'application comptent par la même règle : un essai en cours de l'application, puis un cinquième code par e-mail, ferment la session une fois", async () => {
    const c = await membreInscrit();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", c.id);
    const appels: string[] = [];
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (appels.push(new URL(url).pathname), Response.json({ revoque: true }))));
    try {
      await appel(preuve, c.cookie, { geste: "envoyer" });
      const code = dernierCode("chef@megga.test");
      for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) expect((await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) })).status).toBe(400);
      // Un code de l'application réserve le cinquième essai (/two-factor/verify-totp, crochet before) ; sa requête n'a pas
      // encore fini, ou ne finira jamais.
      const jeton = (await session(c.cookie))!.session.token;
      expect(await reserverEssai(etat.db, jeton)).toBe(true);
      const fin = await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) });
      expect([fin.status, await fin.json()]).toEqual([401, { erreur: TC.erreurCode }]);
      expect(await session(c.cookie)).toBeNull();
      expect(appels.filter((a) => a === "/interne/revoquer")).toHaveLength(1);
      const fermees = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "compte.preuveFermee");
      expect(fermees).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("un code de l'application et un cinquième code par e-mail donnés ensemble ferment la session, une seule fois au journal", async () => {
    const c = await membreInscrit();
    await appel(preuve, c.cookie, { geste: "envoyer" });
    const code = dernierCode("chef@megga.test");
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) await appel(preuve, c.cookie, { geste: "verifier", code: faux(code) });
    const api = etat.auth.api as unknown as Record<string, (o: { body?: unknown; headers: Headers }) => Promise<unknown>>;
    await Promise.all([
      // Sans l'application posée : TOTP_NOT_ENABLED, après avoir réservé son essai.
      api.verifyTOTP({ body: { code: "000000" }, headers: new Headers({ cookie: c.cookie }) }).catch(() => null),
      appel(preuve, c.cookie, { geste: "verifier", code: faux(code) }),
    ]);
    expect(await session(c.cookie)).toBeNull();
    const fermees = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "compte.preuveFermee");
    expect(fermees).toHaveLength(1);
  });

  it("cinq mauvais codes de l'application dans une session ouverte la ferment, une seule fois au journal", async () => {
    const c = await membreInscrit();
    await prouverParCode(c.cookie, "chef@megga.test");
    const api = etat.auth.api as unknown as Record<string, (o: { body?: unknown; headers: Headers; asResponse?: boolean }) => Promise<Response & { totpURI: string }>>;
    const { totpURI } = await api.enableTwoFactor({ body: { password: MDP }, headers: new Headers({ cookie: c.cookie }) });
    const secret = new TextDecoder().decode(base32.decode(new URL(totpURI).searchParams.get("secret")!));
    const v = await api.verifyTOTP({ body: { code: await createOTP(secret).totp() }, headers: new Headers({ cookie: c.cookie }), asResponse: true });
    const cookie = cookieDe(v.headers);
    expect(await session(cookie)).not.toBeNull();
    const bon = await createOTP(secret).totp();
    const mauvais = bon === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: ECHECS_PREUVE_MAX + 2 }, () => api.verifyTOTP({ body: { code: mauvais }, headers: new Headers({ cookie }) }).catch(() => null)));
    expect(await session(cookie)).toBeNull();
    const fermees = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "compte.preuveFermee");
    expect(fermees).toHaveLength(1);
    expect(fermees[0]).toMatchObject({ qui: c.id, courriel: "chef@megga.test", resultat: "refuse code" });
  });

  it("409 pour un compte qui a une clé ou l'application ; 400 pour un autre geste ; la garde de l'admin d'abord", async () => {
    const c = await membreInscrit();
    expect((await appel(preuve, c.cookie, { geste: "autre" })).status).toBe(400);
    await etat.db.ecrire(
      'INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      "cle1", "Safari", "cle-publique", c.id, "credential-1", 0, "multiDevice", true, new Date().toISOString(),
    );
    expect(await (await appel(facteursPreuve, c.cookie, undefined, { methode: "GET" })).json()).toEqual({ facteurs: { cle: true, code: false } });
    const r = await appel(preuve, c.cookie, { geste: "envoyer" });
    expect([r.status, await r.json()]).toEqual([409, { erreur: TC.erreurGenerale }]);
    expect((await appel(preuve, "", { geste: "envoyer" })).status).toBe(401);
    expect((await appel(preuve, c.cookie, { geste: "envoyer" }, { origine: "https://ailleurs.example" })).status).toBe(403);
    const passant = await inscrire("passant@exemple.fr");
    expect((await appel(preuve, passant.cookie, { geste: "envoyer" })).status).toBe(404);
    expect(etat.mails).toEqual([]);
  });

  it("sans facteur, la double authentification se pose après la preuve ; son premier code, donné dans la session, la marque", async () => {
    const c = await membreInscrit();
    const h = new Headers({ cookie: c.cookie });
    const api = etat.auth.api as unknown as Record<string, (o: { body?: unknown; headers: Headers; asResponse?: boolean }) => Promise<Response & { totpURI: string }>>;
    await expect(api.enableTwoFactor({ body: { password: MDP }, headers: h })).rejects.toMatchObject({ body: { code: PREUVE_ATTENDUE } });
    await prouverParCode(c.cookie, "chef@megga.test");
    const { totpURI } = await api.enableTwoFactor({ body: { password: MDP }, headers: h });
    const secret = new TextDecoder().decode(base32.decode(new URL(totpURI).searchParams.get("secret")!));
    const v = await api.verifyTOTP({ body: { code: await createOTP(secret).totp() }, headers: h, asResponse: true });
    expect(v.status).toBe(200);
    // La session neuve qu'ouvre ce premier code (Better Auth) : forte et prouvée, donnée dans une session déjà ouverte.
    expect((await session(cookieDe(v.headers)))?.session).toMatchObject({ forteLe: expect.any(Date), preuveLe: expect.any(Date) });
  });

  it("une clé ou un code donnés dans une session ouverte marquent la session neuve ; à l'entrée, jamais", async () => {
    const c = await membreInscrit();
    const s = await session(c.cookie);
    const avant = optionsAuth(etat.db, { BETTER_AUTH_SECRET: SECRET }).databaseHooks!.session!.create!.before!;
    const ctx = (jeton: string | null) =>
      ({
        path: "/passkey/verify-authentication",
        context: { session: null, secret: SECRET, authCookies: { sessionToken: { name: "better-auth.session_token" } } },
        headers: new Headers(),
        getSignedCookie: async () => jeton,
      }) as never;
    const creer = async (jeton: string | null) => ((await avant({ userId: c.id, token: "t", expiresAt: new Date() } as never, ctx(jeton))) as { data: { preuveLe?: Date; forteLe?: Date } }).data;
    expect(await creer(s!.session.token)).toMatchObject({ preuveLe: expect.any(Date), forteLe: expect.any(Date) });
    expect((await creer(null)).preuveLe).toBeUndefined();
    // La session d'un autre compte ne compte pas.
    const autre = await membreInscrit("autre@megga.test");
    expect((await creer((await session(autre.cookie))!.session.token)).preuveLe).toBeUndefined();
  });
});

describe("changer l'adresse d'un membre", () => {
  const confirmerParcours = async (cookie: string, nouvelle: string) => {
    expect((await appel(changerCourriel, cookie, { geste: "actuelle" })).status).toBe(204);
    expect((await appel(changerCourriel, cookie, { geste: "verifier-actuelle", code: dernierCode("chef@megga.test") })).status).toBe(204);
    expect((await appel(changerCourriel, cookie, { geste: "nouvelle", courriel: nouvelle })).status).toBe(204);
    const v = await appel(changerCourriel, cookie, { geste: "verifier-nouvelle", code: dernierCode(nouvelle.toLowerCase().trim()) });
    expect([v.status, await v.json()]).toEqual([200, { actuelle: "chef@megga.test", nouvelle: nouvelle.toLowerCase().trim() }]);
    return appel(changerCourriel, cookie, { geste: "confirmer" });
  };

  it("la preuve, un code à l'adresse actuelle, un code à la nouvelle, puis le changement : sessions, e-mails, journal", async () => {
    const c = await membreInscrit();
    const autreAppareil = await connecter("chef@megga.test");
    // Sans preuve, rien ne part.
    const sans = await appel(changerCourriel, c.cookie, { geste: "actuelle" });
    expect([sans.status, await sans.json()]).toEqual([403, { erreur: T.preuveAttendue, preuve: true }]);
    expect(etat.mails).toEqual([]);

    await prouverParCode(c.cookie, "chef@megga.test");
    etat.mails = [];
    const fin = await confirmerParcours(c.cookie, "  Alix@Megga.test ");
    expect([fin.status, await fin.json()]).toEqual([200, { courriel: "alix@megga.test" }]);

    expect(await courrielDe(c.id)).toBe("alix@megga.test");
    expect(await session(c.cookie)).not.toBeNull();
    expect(await session(autreAppareil)).toBeNull();
    // Les e-mails : le code à l'actuelle, le code à la nouvelle, puis l'alerte à l'ancienne et l'accueil à la nouvelle.
    expect(etat.mails.map((m) => [m.a, m.sujet])).toEqual([
      ["chef@megga.test", sujetDe("c-adresse")],
      ["alix@megga.test", sujetDe("c-nouvelle")],
      ["chef@megga.test", sujetDe("s-adresse")],
      ["alix@megga.test", sujetDe("s-nouvelle")],
    ]);
    expect(etat.mails.every((m) => themeDe(m.html) === "clair")).toBe(true);
    expect(etat.mails[2].texte).toContain("a***@megga.test");
    expect(etat.mails[2].texte).not.toContain("alix@megga.test");
    expect(etat.mails[3].html).toContain("https://console.megga.test/admin");
    // Au journal : la nouvelle adresse à demi cachée, jamais en clair.
    const lignes = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
    expect(lignes.find((l) => l.action === "compte.courriel")).toMatchObject({ qui: c.id, courriel: "chef@megga.test", resultat: "ok", detail: { nouvelle: "a***@megga.test" } });
    expect(JSON.stringify(await etat.db.tous("SELECT * FROM admin_journal"))).not.toContain("alix@megga.test");

    // Ce qui suit l'adresse : la liste Équipe, la connexion (mot de passe et code reçu par e-mail) à la nouvelle adresse.
    expect((await listerMembres(etat.db)).find((m) => m.utilisateur === c.id)?.courriel).toBe("alix@megga.test");
    await expect(etat.auth.api.signInEmail({ body: { email: "chef@megga.test", password: MDP } })).rejects.toThrow();
    const { headers } = await etat.auth.api.signInEmail({ body: { email: "alix@megga.test", password: MDP }, returnHeaders: true });
    const nouvelleSession = cookieDe(headers);
    expect((await session(nouvelleSession))?.session).toMatchObject({ codeAttendu: true });
    etat.mails = [];
    const r = await codeMail(new Request("http://localhost/api/equipe/code-mail", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost", cookie: nouvelleSession }, body: JSON.stringify({ geste: "envoyer" }),
    }));
    expect(r.status).toBe(204);
    expect(etat.mails.map((m) => m.a)).toEqual(["alix@megga.test"]);
  });

  it("la preuve redemandée à la confirmation si elle a passé ses 10 minutes", async () => {
    const c = await membreInscrit();
    await prouverParCode(c.cookie, "chef@megga.test");
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code: dernierCode("chef@megga.test") })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "alix@megga.test" })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-nouvelle", code: dernierCode("alix@megga.test") })).status).toBe(200);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date(Date.now() - PREUVE_MS - 1000).toISOString());
    const r = await appel(changerCourriel, c.cookie, { geste: "confirmer" });
    expect([r.status, await r.json()]).toEqual([403, { erreur: T.preuveAttendue, preuve: true }]);
    expect(await courrielDe(c.id)).toBe("chef@megga.test");
  });

  it("refuse un mauvais code, la même adresse, une adresse prise, un geste hors du parcours, un compte de clone", async () => {
    const c = await membreInscrit();
    await inscrire("pris@megga.test");
    await prouverParCode(c.cookie, "chef@megga.test");
    // Hors du parcours (rien commencé) : 409.
    expect(await (await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code: "123456" })).json()).toEqual({ erreur: TC.adresseExpiree });
    expect((await appel(changerCourriel, c.cookie, { geste: "inconnu" })).status).toBe(400);
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(204);
    const code = dernierCode("chef@megga.test");
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code: faux(code) })).status).toBe(400);
    // La nouvelle adresse avant que l'actuelle soit vérifiée : 409.
    expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "alix@megga.test" })).status).toBe(409);
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code })).status).toBe(204);
    expect(await (await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "chef@megga.test" })).json()).toEqual({ erreur: TC.adresseIdentique });
    expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "pas-une-adresse" })).status).toBe(400);
    // Une adresse déjà inscrite : la même réponse que les autres jusqu'à la confirmation.
    expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "pris@megga.test" })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-nouvelle", code: dernierCode("pris@megga.test") })).status).toBe(200);
    const pris = await appel(changerCourriel, c.cookie, { geste: "confirmer" });
    expect([pris.status, await pris.json()]).toEqual([409, { erreur: TC.adresseIndisponible }]);
    expect(await courrielDe(c.id)).toBe("chef@megga.test");
    expect((await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.some((l) => l.action === "compte.courriel")).toBe(false);

    // Un membre qui a aussi un clone change son adresse par son clone.
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", c.id);
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(409);
  });

  it("une nouvelle adresse posée pendant que le code de la précédente se vérifie n'est jamais marquée vérifiée", async () => {
    const c = await membreInscrit();
    await prouverParCode(c.cookie, "chef@megga.test");
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code: dernierCode("chef@megga.test") })).status).toBe(204);
    expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "a@megga.test" })).status).toBe(204);
    const ecrire = etat.db.ecrire;
    let course = true;
    etat.db.ecrire = async (sql: string, ...p: Valeur[]) => {
      const r = await ecrire(sql, ...p);
      if (course && sql.startsWith("DELETE FROM clone_code")) {
        course = false;
        expect((await appel(changerCourriel, c.cookie, { geste: "nouvelle", courriel: "b@megga.test" })).status).toBe(204);
      }
      return r;
    };
    const v = await appel(changerCourriel, c.cookie, { geste: "verifier-nouvelle", code: dernierCode("a@megga.test") });
    etat.db.ecrire = ecrire;
    expect(course).toBe(false);
    expect([v.status, await v.json()]).toEqual([409, { erreur: TC.adresseExpiree }]);
    expect(await (await appel(changerCourriel, c.cookie, { geste: "confirmer" })).json()).toEqual({ erreur: TC.adresseExpiree });
    expect(await courrielDe(c.id)).toBe("chef@megga.test");
  });

  it("un changement recommencé par une autre session pendant que le code de l'actuelle se vérifie n'en hérite pas", async () => {
    const c = await membreInscrit();
    await prouverParCode(c.cookie, "chef@megga.test");
    const autre = await connecter("chef@megga.test");
    await prouverParCode(autre, "chef@megga.test");
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(204);
    const code = dernierCode("chef@megga.test");
    const ecrire = etat.db.ecrire;
    let course = true;
    etat.db.ecrire = async (sql: string, ...p: Valeur[]) => {
      const r = await ecrire(sql, ...p);
      if (course && sql.startsWith("DELETE FROM clone_code")) {
        course = false;
        expect((await appel(changerCourriel, autre, { geste: "actuelle" })).status).toBe(204);
      }
      return r;
    };
    const v = await appel(changerCourriel, c.cookie, { geste: "verifier-actuelle", code });
    etat.db.ecrire = ecrire;
    expect(course).toBe(false);
    expect([v.status, await v.json()]).toEqual([409, { erreur: TC.adresseExpiree }]);
    expect((await appel(changerCourriel, autre, { geste: "nouvelle", courriel: "x@megga.test" })).status).toBe(409);
    expect(etat.mails.some((m) => m.a === "x@megga.test")).toBe(false);
  });

  it("le parcours ne vaut que dans sa session ; la garde de l'admin d'abord", async () => {
    const c = await membreInscrit();
    await prouverParCode(c.cookie, "chef@megga.test");
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" })).status).toBe(204);
    const autre = await connecter("chef@megga.test");
    expect((await appel(changerCourriel, autre, { geste: "verifier-actuelle", code: dernierCode("chef@megga.test") })).status).toBe(409);
    expect((await appel(changerCourriel, "", { geste: "actuelle" })).status).toBe(401);
    expect((await appel(changerCourriel, c.cookie, { geste: "actuelle" }, { origine: "https://ailleurs.example" })).status).toBe(403);
    const passant = await inscrire("passant@exemple.fr");
    expect((await appel(changerCourriel, passant.cookie, { geste: "actuelle" })).status).toBe(404);
  });
});
