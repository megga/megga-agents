import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as routeAppareils } from "@/app/api/clone/activite/route";
import { POST as routeSecours } from "@/app/api/clone/codes-secours/route";
import { POST as routeMotDePasse } from "@/app/api/clone/mot-de-passe/route";
import { POST as routeNom } from "@/app/api/clone/nom/route";
import { GET as routePreuveFacteurs, POST as routePreuve } from "@/app/api/clone/preuve/route";
import { TA } from "@/lib/admin/textes";
import { optionsAuth } from "@/lib/auth";
import { oublierSessions } from "@/lib/clone";
import { contactSecurite } from "@/lib/courriel";
import type { Base } from "@/lib/donnees/base";
import { PREUVE_ATTENDUE, PREUVE_MS } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { estModif, sujetDe } from "./courriels-aides";
import { baseEssai } from "./admin/aides";
import { sousOptionB } from "./recopie-aides";

// La page Sécurité d'un clone (docs/clone-agent/24, étape 1) : toute modification du compte attend la preuve d'identité, et
// un compte sans clé ni application la donne par un code reçu à son courriel ; le prénom change dans le compte et à la
// porte ; le mot de passe, avec ou sans les autres appareils ; les codes de secours se voient ; un appareil, ou tous les
// autres, se déconnectent ; chaque modification part à l'activité et en courriel d'alerte. La porte et les courriels sont
// simulés.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const COURRIEL = "ondine@exemple.fr";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as Courriel[], panneCourriel: false }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  return { ...o, auth: () => etat.auth, sessionDe: (r: Request) => (etat.auth as A).api.getSession({ headers: r.headers }) };
});
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => {
    if (etat.panneCourriel) throw new Error("panne du courriel");
    etat.courriels.push(m);
  },
}));

const porte = { appels: [] as { chemin: string; corps: Record<string, unknown> }[], prenom: 200 };

beforeEach(async () => {
  etat.panneCourriel = false;
  oublierSessions();
  porte.appels.length = 0;
  porte.prenom = 200;
  etat.courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      if (chemin === "/interne/prenom" && porte.prenom !== 200) return Response.json({ erreur: "non" }, { status: porte.prenom });
      porte.appels.push({ chemin, corps: init.body ? JSON.parse(String(init.body)) : {} });
      return Response.json({ ok: true });
    }),
  );
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Record<string, unknown> & Response>;
const api = () => (etat.auth as A).api as unknown as Record<string, Route> & Pick<A["api"], "getSession">;
const cookieDe = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
const entetes = (cookie: string) => new Headers({ cookie, "user-agent": CHROME_MAC });
const codeDe = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();
const refusSansPreuve = { body: { code: PREUVE_ATTENDUE } };

/** Un compte (ondine@exemple.fr), lié au titulaire t1 si clone ; sa session, ouverte par le mot de passe, sans preuve. */
async function inscrire(clone = true, courriel = COURRIEL): Promise<{ cookie: string; id: string }> {
  const r = await api().signUpEmail({ body: { name: "Ondine", email: courriel, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true });
  const id = ((await r.json()) as { user: { id: string } }).user.id;
  if (clone) await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
  return { cookie: cookieDe(r), id };
}
const seConnecter = async () => cookieDe(await api().signInEmail({ body: { email: COURRIEL, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true }));
const poster = (route: (r: Request) => Promise<Response>, chemin: string, cookie: string, corps: unknown) =>
  route(new Request(`http://localhost${chemin}`, { method: "POST", headers: { origin: "http://localhost", cookie, "user-agent": CHROME_MAC, "content-type": "application/json" }, body: JSON.stringify(corps) }));
const idDe = async (cookie: string) => ((await api().getSession({ headers: new Headers({ cookie }) })) as { session: { id: string } }).session.id;
const vivante = async (cookie: string) => !!(await api().getSession({ headers: new Headers({ cookie }) }));
const genres = () => porte.appels.filter((a) => a.chemin === "/interne/activite").map((a) => a.corps.genre);
/** La preuve par un code reçu au courriel, par la route : le code envoyé, puis vérifié. */
async function prouverParCourriel(cookie: string): Promise<void> {
  expect(await (await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" })).json()).toEqual({ courriel: COURRIEL });
  const code = etat.courriels.filter((c) => c.sujet === sujetDe("c-preuve")).at(-1)!.texte.match(/\d{6}/)![0];
  expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code })).status).toBe(204);
}
const sansPreuve = () => etat.db.ecrire('UPDATE session SET "preuveLe" = NULL, "forteLe" = NULL');
/** La double authentification posée : Better Auth ouvre une session neuve, marquée par le code de l'application. */
async function poserDouble(cookie: string): Promise<{ cookie: string; uri: string; secours: string[] }> {
  await prouverParCourriel(cookie);
  const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })) as unknown as { totpURI: string; backupCodes: string[] };
  const v = await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: entetes(cookie), asResponse: true });
  return { cookie: cookieDe(v) || cookie, uri: r.totpURI, secours: r.backupCodes };
}

describe("la preuve d'identité d'un clone sans clé ni application : un code reçu au courriel", () => {
  it("sans preuve, rien ne change ; le bon code l'ouvre 10 minutes, pour la double authentification comme pour une clé", async () => {
    const { cookie } = await inscrire();
    await expect(api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
    await expect(api().changePassword({ body: { currentPassword: MOT_DE_PASSE, newPassword: "un-autre-mot-de-passe" }, headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
    // Un mauvais code ne prouve rien.
    await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" });
    expect(etat.courriels.at(-1)).toMatchObject({ a: COURRIEL, sujet: sujetDe("c-preuve"), texte: expect.stringContaining("Confirmer votre identité") });
    const code = etat.courriels.at(-1)!.texte.match(/\d{6}/)![0];
    expect(await (await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: code === "000000" ? "000001" : "000000" })).json()).toEqual({ erreur: TC.erreurCode });
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
    expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code })).status).toBe(204);
    // La marque du code par courriel, la seule que le plancher accepte d'un compte sans clé ni application.
    expect((await etat.db.un<{ v: unknown }>('SELECT "courrielLe" AS v FROM session'))?.v).toBeTruthy();
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).resolves.toHaveProperty("challenge");
    await expect(api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })).resolves.toHaveProperty("totpURI");
    // Le code ne resert pas ; 10 minutes plus tard, la preuve est à redonner.
    expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code })).status).toBe(400);
    const v = (await etat.db.un<{ v: string }>('SELECT "preuveLe" AS v FROM session'))!.v;
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?', new Date(new Date(v).getTime() - PREUVE_MS - 1000).toISOString());
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
  });

  it("un code qui vaut encore n'est pas renvoyé ; « Renvoyer le code » en envoie un neuf ; un code expiré le dit", async () => {
    const { cookie } = await inscrire();
    const envoyer = async (corps: Record<string, unknown> = {}) => (await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer", ...corps })).json();
    const verifier = async (code: string) => {
      const r = await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code });
      return r.status === 204 ? null : r.json();
    };
    const dernier = () => etat.courriels.at(-1)!.texte.match(/\d{6}/)![0];
    const avant = etat.courriels.length;
    expect(await envoyer()).toEqual({ courriel: COURRIEL });
    expect(etat.courriels).toHaveLength(avant + 1);
    const premier = dernier();
    // La fenêtre rouverte : le même code, sans courriel de plus.
    expect(await envoyer()).toEqual({ courriel: COURRIEL, deja: true });
    expect(etat.courriels).toHaveLength(avant + 1);
    // Renvoyer : un code neuf, qui remplace l'autre.
    expect(await envoyer({ renvoyer: true })).toEqual({ courriel: COURRIEL });
    expect(etat.courriels).toHaveLength(avant + 2);
    const second = dernier();
    if (premier !== second) expect(await verifier(premier)).toEqual({ erreur: TC.erreurCode });
    // Expiré, le bon code le dit (mort) ; l'envoi suivant en fait partir un neuf, qui prouve et remet les essais à zéro.
    await etat.db.ecrire("UPDATE clone_code SET expire_le = ?", new Date(Date.now() - 1000).toISOString());
    expect(await verifier(second)).toEqual({ erreur: TC.erreurCode, mort: true });
    expect(await envoyer()).toEqual({ courriel: COURRIEL });
    expect(etat.courriels).toHaveLength(avant + 3);
    expect(await verifier(dernier())).toBeNull();
    expect(Number((await etat.db.un<{ n: unknown }>('SELECT "echecsPreuve" AS n FROM session'))?.n ?? 0)).toBe(0);
  });

  it("cinq mauvais codes d'affilée par courriel ferment la session, comme ceux de l'application", async () => {
    const { cookie } = await inscrire();
    await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" });
    const faux = etat.courriels.at(-1)!.texte.match(/\d{6}/)![0] === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) {
      const r = await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: faux });
      expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurCode }]);
    }
    expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: faux })).status).toBe(401);
    expect(await vivante(cookie)).toBe(false);
    expect(porte.appels.map((a) => a.chemin)).toContain("/interne/revoquer");
    expect(genres()).toContain("codes_faux");
    // La session est fermée : le bouton mène à « Mot de passe oublié », pas à la liste des appareils.
    const sujet = sujetDe("s-modif", "Cinq codes faux, session fermée");
    await vi.waitFor(() => expect(etat.courriels.find((m) => m.sujet === sujet)).toBeDefined());
    expect(etat.courriels.find((m) => m.sujet === sujet)!.html).toMatch(/href="https?:\/\/[^"]+\/connexion\/oublie\?alerte=1"/);
  });

  // La note de « Confirmer votre identité » et l'issue de « Cinq codes faux » suivent le compte ; une panne de cette lecture
  // ne retient ni le code ni l'alerte.
  it("sans mot de passe, ou quand la lecture échoue : aucun e-mail ne dit de le changer, et tous partent", async () => {
    const lu = (sujet: string) => etat.courriels.filter((m) => m.sujet === sujet).at(-1)?.texte.replace(/[\s\u00a0]+/g, " ");
    const envoyer = async (cookie: string) => expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer", renvoyer: true })).status).toBe(200);
    const { cookie, id } = await inscrire();
    await envoyer(cookie);
    expect(lu(sujetDe("c-preuve"))).toContain("ne le donnez à personne et changez votre mot de passe.");
    // La lecture en panne : le code part, sans parler du mot de passe.
    const un = etat.db.un.bind(etat.db);
    const panne = vi.spyOn(etat.db, "un").mockImplementation(((sql: string, ...v: never[]) => (sql.includes("SELECT password FROM account") ? Promise.reject(new Error("panne")) : un(sql, ...v))) as typeof etat.db.un);
    etat.courriels.length = 0;
    await envoyer(cookie);
    expect(panne.mock.calls.some(([sql]) => String(sql).includes("SELECT password FROM account"))).toBe(true);
    panne.mockRestore();
    expect(lu(sujetDe("c-preuve"))).toContain("ne le donnez à personne.");
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    etat.courriels.length = 0;
    await envoyer(cookie);
    expect(lu(sujetDe("c-preuve"))).toContain("ne le donnez à personne.");
    const faux = etat.courriels.at(-1)!.texte.match(/\d{6}/)![0] === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: faux });
    const cinq = sujetDe("s-modif", "Cinq codes faux, session fermée");
    await vi.waitFor(() => expect(lu(cinq)).toBeDefined());
    expect(lu(cinq)).toContain("Si ce n'est pas vous, contactez le support.");
  });

  // D3, point 7 de la section 7 du lot 4 (décidé par Julien le 01.12.2026) : la session que la console ferme après cinq
  // mauvais codes est confirmée par la recopie, après la fermeture ; en retard, 503, jamais le 401 « session fermée ».
  async function cinqMauvaisSousOptionB(recopie: number): Promise<{ statut: number; demandes: number; ouverteALaConfirmation: boolean | undefined; ouverte: boolean }> {
    const { cookie } = await inscrire();
    await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" });
    const faux = etat.courriels.at(-1)!.texte.match(/\d{6}/)![0] === "000000" ? "000001" : "000000";
    let ouverteALaConfirmation: boolean | undefined;
    const b = await sousOptionB(recopie, async () => void (ouverteALaConfirmation = await vivante(cookie)));
    for (let i = 0; i < 4; i++) expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: faux })).status).toBe(400);
    expect(b.demandes()).toBe(0); // un mauvais code n'est jamais confirmé
    const statut = (await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "verifier", code: faux })).status;
    return { statut, demandes: b.demandes(), ouverteALaConfirmation, ouverte: await vivante(cookie) };
  }

  it("sous l'option B, la session fermée après cinq mauvais codes par e-mail est confirmée, après la fermeture", async () => {
    expect(await cinqMauvaisSousOptionB(7)).toEqual({ statut: 401, demandes: 1, ouverteALaConfirmation: false, ouverte: false });
  });

  it("sous l'option B, la recopie en retard : 503, jamais le 401 que la fenêtre lit « session fermée » ; la session fermée quand même", async () => {
    expect(await cinqMauvaisSousOptionB(6)).toEqual({ statut: 503, demandes: 1, ouverteALaConfirmation: false, ouverte: false });
  });

  it("ce que le compte peut donner comme preuve, lu à l'instant", async () => {
    const lire = (cookie: string) => routePreuveFacteurs(new Request("http://localhost/api/clone/preuve", { headers: { cookie } }));
    const { cookie } = await inscrire();
    expect(await (await lire(cookie)).json()).toEqual({ facteurs: { cle: false, code: false } });
    const { cookie: apres } = await poserDouble(cookie);
    expect(await (await lire(apres)).json()).toEqual({ facteurs: { cle: false, code: true } });
    expect((await lire("")).status).toBe(401);
  });

  it("un courriel qui ne part pas emporte son code : l'envoi suivant en fait partir un", async () => {
    const { cookie } = await inscrire();
    etat.panneCourriel = true;
    expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" })).status).toBe(503);
    etat.panneCourriel = false;
    const avant = etat.courriels.length;
    expect(await (await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" })).json()).toEqual({ courriel: COURRIEL });
    expect(etat.courriels).toHaveLength(avant + 1);
  });

  it("ni pour un compte qui a l'application (c'est elle qui prouve), ni sans clone, ni sans session", async () => {
    const { cookie } = await poserDouble((await inscrire()).cookie);
    expect((await poster(routePreuve, "/api/clone/preuve", cookie, { geste: "envoyer" })).status).toBe(409);
    const entreprise = await inscrire(false, "entreprise@exemple.fr");
    expect((await poster(routePreuve, "/api/clone/preuve", entreprise.cookie, { geste: "envoyer" })).status).toBe(401);
    expect((await poster(routePreuve, "/api/clone/preuve", "", { geste: "envoyer" })).status).toBe(401);
  });

  it("un compte d'entreprise garde ses règles : son mot de passe change sans preuve, son nom par Better Auth", async () => {
    const { cookie } = await inscrire(false, "entreprise@exemple.fr");
    await expect(api().changePassword({ body: { currentPassword: MOT_DE_PASSE, newPassword: "un-autre-mot-de-passe" }, headers: entetes(cookie) })).resolves.toBeTruthy();
    await expect(api().updateUser({ body: { name: "Atelier" }, headers: entetes(cookie) })).resolves.toBeTruthy();
  });

  it("un clone : ni son nom par /update-user, ni le nom d'une clé sans preuve", async () => {
    const { cookie } = await inscrire();
    await prouverParCourriel(cookie);
    await expect(api().updateUser({ body: { name: "Pirate" }, headers: entetes(cookie) })).rejects.toMatchObject({ body: { code: "PAR_LA_CONSOLE" } });
    await sansPreuve();
    await expect(api().updatePasskey({ body: { id: "x", name: "Pirate" }, headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
  });
});

describe("le prénom", () => {
  const nom = (cookie: string, prenom: unknown) => poster(routeNom, "/api/clone/nom", cookie, { prenom });
  const prenomDe = async (id: string) => (await etat.db.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', id))!.name;

  it("la preuve d'abord ; puis la porte et le compte, l'activité et l'alerte", async () => {
    const { cookie, id } = await inscrire();
    expect(await (await nom(cookie, "Marie")).json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    await prouverParCourriel(cookie);
    expect((await nom(cookie, "  Marie-Ève  ")).status).toBe(204);
    expect(await prenomDe(id)).toBe("Marie-Ève");
    expect(porte.appels.find((a) => a.chemin === "/interne/prenom")?.corps).toEqual({ titulaire: "t1", prenom: "Marie-Ève" });
    expect(genres()).toEqual(["nom"]);
    await vi.waitFor(() => expect(etat.courriels.at(-1)).toMatchObject({ a: COURRIEL, sujet: sujetDe("s-modif", "Prénom changé"), texte: expect.stringContaining("Chrome sur macOS") }));
  });

  it("un prénom invalide ou une porte absente : rien ne change", async () => {
    const { cookie, id } = await inscrire();
    await prouverParCourriel(cookie);
    for (const p of ["", "<b>", "1234", "x".repeat(41), 42]) expect(await (await nom(cookie, p)).json()).toEqual({ erreur: TC.nomInvalide });
    porte.prenom = 503;
    expect((await nom(cookie, "Marie")).status).toBe(503);
    expect(await prenomDe(id)).toBe("Ondine");
    expect(genres()).toEqual([]);
  });
});

describe("le mot de passe", () => {
  const mdp = (cookie: string, corps: Record<string, unknown>) => poster(routeMotDePasse, "/api/clone/mot-de-passe", cookie, corps);

  it("avec les autres appareils déconnectés, ou sans ; l'actuel à l'appui ; l'activité et l'alerte", async () => {
    const { cookie } = await inscrire();
    const autre = await seConnecter();
    await prouverParCourriel(cookie);
    porte.appels.length = 0;
    expect(await (await mdp(cookie, { actuel: "faux", nouveau: "un-autre-mot-de-passe" })).json()).toEqual({ erreur: TA.ancienMotDePasseFaux });
    expect((await mdp(cookie, { actuel: MOT_DE_PASSE, nouveau: "un-autre-mot-de-passe", autres: false })).status).toBe(204);
    expect(await vivante(autre)).toBe(true);
    expect(await vivante(cookie)).toBe(true);
    const change = await mdp(cookie, { actuel: "un-autre-mot-de-passe", nouveau: "encore-un-autre-mot-de-passe", autres: true });
    expect(change.status).toBe(204);
    expect(await vivante(autre)).toBe(false);
    expect(await vivante(cookieDe(change))).toBe(true);
    expect(genres()).toEqual(["mot_de_passe", "mot_de_passe"]);
    await vi.waitFor(() => expect(etat.courriels.filter((c) => estModif(c.sujet))).toHaveLength(2));
    // L'alerte mène à « Mot de passe oublié » : la personne reprend son compte seule.
    expect(etat.courriels.find((c) => c.sujet === sujetDe("s-modif", "Mot de passe changé"))!.html).toMatch(/href="https?:\/\/[^"]+\/connexion\/oublie\?alerte=1"/);
  });
});

describe("créer un mot de passe (un compte né de Google, Microsoft ou Apple)", () => {
  it("ferme les autres appareils, comme le changer, sauf si on décoche", async () => {
    const { cookie, id } = await inscrire();
    const autre = await seConnecter();
    const sansMotDePasse = () => etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    await sansMotDePasse();
    await prouverParCourriel(cookie);
    const creer = (corps: Record<string, unknown> = {}) => poster(routeMotDePasse, "/api/clone/mot-de-passe", cookie, { creer: true, nouveau: "un-mot-de-passe-tout-neuf", ...corps });
    expect((await creer({ autres: false })).status).toBe(204);
    expect(await vivante(autre)).toBe(true);
    await sansMotDePasse();
    porte.appels.length = 0;
    expect((await creer()).status).toBe(204);
    expect([await vivante(autre), await vivante(cookie)]).toEqual([false, true]);
    expect(porte.appels.map((a) => a.chemin)).toContain("/interne/revoquer");
  });

  // D3 (phase 6 de la base, lot 4) : sous l'option B, le mot de passe créé n'est acquitté que recopié.
  it("sous l'option B, la recopie en retard : 503 ; le mot de passe créé et l'autre appareil fermé ici, pas acquittés", async () => {
    const { cookie, id } = await inscrire();
    const autre = await seConnecter();
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    await prouverParCourriel(cookie);
    const b = await sousOptionB(6);
    expect((await poster(routeMotDePasse, "/api/clone/mot-de-passe", cookie, { creer: true, nouveau: "un-mot-de-passe-tout-neuf" })).status).toBe(503);
    expect(b.demandes()).toBe(1);
    expect(await vivante(autre)).toBe(false);
  });
});

describe("les codes de secours", () => {
  const voir = (cookie: string) => poster(routeSecours, "/api/clone/codes-secours", cookie, {});

  it("sans la double authentification, rien ; sinon, après la preuve, ceux encore valables", async () => {
    const { cookie } = await inscrire();
    await prouverParCourriel(cookie);
    expect(await (await voir(cookie)).json()).toEqual({ erreur: TC.secoursSansDouble });
    const { cookie: double, uri, secours } = await poserDouble(cookie);
    await sansPreuve();
    expect(await (await voir(double)).json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(double) });
    expect(await (await voir(double)).json()).toEqual({ codes: secours });
    // Un code servi ne se montre plus.
    await api().verifyBackupCode({ body: { code: secours[0] }, headers: entetes(double) });
    expect(((await (await voir(double)).json()) as { codes: string[] }).codes).toEqual(secours.slice(1));
    expect(genres()).toContain("codes_secours_vus");
  });

  const renouveler = (cookie: string) => poster(routeSecours, "/api/clone/codes-secours", cookie, { geste: "renouveler" });

  // D3 (phase 6 de la base, lot 4) : sous l'option B, de nouveaux codes ne se montrent qu'une fois recopiés.
  it("de nouveaux codes sous l'option B, la recopie en retard : 503, aucun code montré", async () => {
    const { cookie } = await inscrire();
    await prouverParCourriel(cookie);
    const { cookie: double, uri } = await poserDouble(cookie);
    await sansPreuve();
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(double) });
    const b = await sousOptionB(6);
    const refuse = await renouveler(double);
    expect([refuse.status, b.demandes()]).toEqual([503, 1]);
    expect(await refuse.json()).not.toHaveProperty("codes");
  });

  it("de nouveaux codes : la preuve, jamais le mot de passe ; les anciens ne valent plus, les nouveaux oui ; l'activité et l'alerte", async () => {
    const { cookie } = await inscrire();
    await prouverParCourriel(cookie);
    expect(await (await renouveler(cookie)).json()).toEqual({ erreur: TC.secoursSansDouble });
    const { cookie: double, uri, secours } = await poserDouble(cookie);
    expect(await (await poster(routeSecours, "/api/clone/codes-secours", double, { geste: "effacer" })).json()).toEqual({ erreur: TC.erreurChamps });
    await sansPreuve();
    expect(await (await renouveler(double)).json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(double) });
    // Même prouvé : jamais depuis un autre site.
    const ailleurs = await routeSecours(
      new Request("http://localhost/api/clone/codes-secours", { method: "POST", headers: { origin: "https://ailleurs.test", cookie: double, "content-type": "application/json" }, body: JSON.stringify({ geste: "renouveler" }) }),
    );
    expect([ailleurs.status, await ailleurs.json()]).toEqual([403, { erreur: TC.erreurGenerale }]);
    porte.appels.length = 0;
    etat.courriels.length = 0;
    const r = await renouveler(double);
    expect(r.status).toBe(200);
    const { codes } = (await r.json()) as { codes: string[] };
    expect(codes).toHaveLength(10);
    for (const c of codes) expect(c).toMatch(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/);
    expect(new Set(codes).size).toBe(10);
    expect(codes.filter((c) => secours.includes(c))).toEqual([]);
    expect(await (await voir(double)).json()).toEqual({ codes });
    // Better Auth les lit lui-même : un ancien code ne vaut plus, un nouveau oui.
    await expect(api().verifyBackupCode({ body: { code: secours[1] }, headers: entetes(double) })).rejects.toBeTruthy();
    await expect(api().verifyBackupCode({ body: { code: codes[0] }, headers: entetes(double) })).resolves.toBeTruthy();
    expect(genres()).toEqual(["codes_secours", "codes_secours_vus", "code_secours"]);
    await vi.waitFor(() => expect(etat.courriels.filter((c) => estModif(c.sujet))).toHaveLength(3));
    // 5 renouvellements par heure : chacun part en alerte par e-mail.
    for (let i = 0; i < 4; i++) expect((await renouveler(double)).status).toBe(200);
    expect([(await renouveler(double)).status]).toEqual([429]);
  });

  it("un compte né de Google, Microsoft ou Apple, sans mot de passe, en a de nouveaux aussi", async () => {
    const { cookie, id } = await inscrire();
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, id);
    await prouverParCourriel(cookie);
    const r = (await api().enableTwoFactor({ body: {}, headers: entetes(cookie) })) as unknown as { totpURI: string; backupCodes: string[] };
    const v = await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: entetes(cookie), asResponse: true });
    const double = cookieDe(v) || cookie;
    const n = await renouveler(double);
    expect(n.status).toBe(200);
    const { codes } = (await n.json()) as { codes: string[] };
    expect(codes).toHaveLength(10);
    expect(codes.filter((c) => r.backupCodes.includes(c))).toEqual([]);
    await expect(api().verifyBackupCode({ body: { code: codes[0] }, headers: entetes(double) })).resolves.toBeTruthy();
  });

  it("des codes que Better Auth ne relit pas : les anciens remis ; écrits entre-temps par un autre onglet : jamais écrasés", async () => {
    const { cookie } = await inscrire();
    const { cookie: double, secours } = await poserDouble(cookie);
    const vue = vi.spyOn((etat.auth as A).api as unknown as { viewBackupCodes: () => Promise<unknown> }, "viewBackupCodes");
    vue.mockRejectedValueOnce(new Error("illisible"));
    const r = await renouveler(double);
    expect([r.status, await r.json()]).toEqual([503, { erreur: TC.erreurGenerale }]);
    expect(await (await voir(double)).json()).toEqual({ codes: secours });
    // Un autre onglet écrit pendant la relecture : ses codes restent, ce renouvellement est refusé.
    vue.mockImplementationOnce(async () => {
      await etat.db.ecrire('UPDATE "twoFactor" SET "backupCodes" = ?', "ecrits-par-un-autre-onglet");
      return { backupCodes: [] };
    });
    expect((await renouveler(double)).status).toBe(503);
    expect(await etat.db.un('SELECT "backupCodes" AS b FROM "twoFactor"')).toEqual({ b: "ecrits-par-un-autre-onglet" });
    vue.mockRestore();
    expect(genres()).not.toContain("codes_secours");
  });
});

describe("les appareils connectés", () => {
  const geste = (cookie: string, corps: Record<string, unknown>) => poster(routeAppareils, "/api/clone/activite", cookie, corps);

  it("un autre appareil, sans preuve ; puis tous les autres ; jamais celui-ci", async () => {
    const { cookie } = await inscrire();
    const a = await seConnecter();
    const b = await seConnecter();
    const c = await seConnecter();
    porte.appels.length = 0;
    expect((await geste(cookie, { geste: "deconnecter", session: await idDe(cookie) })).status).toBe(404);
    expect((await geste(cookie, { geste: "deconnecter", session: await idDe(a) })).status).toBe(204);
    expect(await vivante(a)).toBe(false);
    expect(await vivante(b)).toBe(true);
    expect(porte.appels.map((x) => x.chemin)).toContain("/interne/revoquer");
    expect((await geste(cookie, { geste: "deconnecter-autres" })).status).toBe(204);
    expect([await vivante(b), await vivante(c), await vivante(cookie)]).toEqual([false, false, true]);
    expect(genres()).toEqual(["appareil_deconnecte", "sessions_fermees"]);
    await vi.waitFor(() => expect(etat.courriels.filter((x) => estModif(x.sujet))).toHaveLength(2));
  });

  it("ni la session d'un autre compte", async () => {
    const { cookie } = await inscrire();
    const entreprise = await inscrire(false, "autre@exemple.fr");
    expect((await geste(cookie, { geste: "deconnecter", session: await idDe(entreprise.cookie) })).status).toBe(404);
    expect(await vivante(entreprise.cookie)).toBe(true);
  });
});

describe("les alertes", () => {
  it("l'adresse de contact de MEGGA, si elle est posée et bien formée ; les e-mails, eux, mènent au support du gabarit", async () => {
    expect(contactSecurite({ CONTACT_SECURITE: " securite@megga.ai " })).toBe("securite@megga.ai");
    for (const v of [undefined, "", "pas une adresse", "securite@megga.ai\nPolicy: https://pirate.test", "<b>@megga.ai"]) expect(contactSecurite({ CONTACT_SECURITE: v })).toBeNull();
    vi.stubEnv("CONTACT_SECURITE", "securite@megga.ai");
    const { cookie } = await inscrire();
    await prouverParCourriel(cookie);
    await poster(routeNom, "/api/clone/nom", cookie, { prenom: "Marie" });
    await vi.waitFor(() => expect(etat.courriels.at(-1)?.sujet).toBe(sujetDe("s-modif", "Prénom changé")));
    expect(etat.courriels.at(-1)!.texte).toContain("Aide\u00a0: support@megga.ai");
    expect(etat.courriels.at(-1)!.html).toContain("mailto:support@megga.ai");
    expect(etat.courriels.at(-1)!.texte + etat.courriels.at(-1)!.html).not.toContain("securite@megga.ai");
  });

  it("chaque modification part en courriel ; pas la connexion, qui a la sienne", async () => {
    const { cookie } = await inscrire();
    await seConnecter();
    await new Promise((f) => setTimeout(f, 20));
    expect(etat.courriels).toEqual([]);
    await poserDouble(cookie);
    await vi.waitFor(() =>
      expect(etat.courriels.filter((c) => estModif(c.sujet)).map((c) => c.texte)).toEqual([expect.stringContaining("Double authentification activée")]),
    );
  });
});
