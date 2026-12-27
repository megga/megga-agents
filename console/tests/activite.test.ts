import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as route } from "@/app/api/clone/activite/route";
import { POST as routeMotDePasse } from "@/app/api/clone/mot-de-passe/route";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";
import { optionsAuth } from "@/lib/auth";
import { oublierSessions } from "@/lib/clone";
import { appareilALaConnexion, contexteDe, noterActivite, purgerAppareils, TEMOIN_APPAREIL } from "@/lib/clone-activite";
import type { Base } from "@/lib/donnees/base";
import { baseEssai } from "./admin/aides";
import { sujetDe, themeDe } from "./courriels-aides";
import { sousOptionB } from "./recopie-aides";

// L'activité et les alertes d'un clone (docs/clone-agent/24, étape 3) : chaque connexion (l'appareil, la ville, jamais l'adresse
// IP) et chaque modification du compte partent à l'instance du titulaire ; ce que la porte n'a pas reçu attend et repart ; un
// appareil inconnu déclenche un courriel ; « Ce n'était pas moi » déconnecte l'appareil, puis le mot de passe se change. La
// porte et l'envoi des courriels sont simulés.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const FIREFOX_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
type A = ReturnType<typeof betterAuth>;
type Courriel = { a: string; sujet: string; texte: string; html: string };
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, courriels: [] as Courriel[] }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  return { ...o, auth: () => etat.auth, sessionDe: (r: Request) => (etat.auth as A).api.getSession({ headers: r.headers }) };
});
vi.mock("@/lib/courriel", async (original) => ({
  ...(await original<typeof import("@/lib/courriel")>()),
  envoyer: async (m: Courriel) => void etat.courriels.push(m),
}));

const porte = { appels: [] as { chemin: string; corps: Record<string, unknown> }[], activite: 200, theme: "clair" };

beforeEach(async () => {
  oublierSessions();
  porte.appels.length = 0;
  porte.activite = 200;
  porte.theme = "clair";
  etat.courriels.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      const corps = init.body ? JSON.parse(String(init.body)) : {};
      if (chemin === "/interne/activite" && porte.activite !== 200) return Response.json({ erreur: "non" }, { status: porte.activite });
      porte.appels.push({ chemin, corps });
      if (chemin === "/interne/theme") return Response.json({ theme: porte.theme });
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
const cookiesDe = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
const cookieDe = (r: Response) => cookiesDe(r).join("; ");
const temoinDe = (r: Response) => cookiesDe(r).find((c) => c.startsWith(`${TEMOIN_APPAREIL}=`));
const appareil = (agent = CHROME_MAC, ville?: string, cookie?: string) =>
  new Headers({ "user-agent": agent, "x-forwarded-for": "203.0.113.7", ...(ville ? { "x-megga-ville": encodeURIComponent(ville) } : {}), ...(cookie ? { cookie } : {}) });

/** Un clone inscrit (ondine@exemple.fr), lié au titulaire t1. */
async function inscrire(): Promise<{ cookie: string; id: string }> {
  const r = await api().signUpEmail({ body: { name: "Ondine", email: "ondine@exemple.fr", password: MOT_DE_PASSE }, headers: appareil(), asResponse: true });
  const id = ((await r.json()) as { user: { id: string } }).user.id;
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
  // Comme la route d'inscription : le code du courriel vient d'être vérifié, la session naît prouvée.
  await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), id);
  return { cookie: cookieDe(r), id };
}
const seConnecter = (h: Headers) => api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, headers: h, asResponse: true });
const activites = () => porte.appels.filter((a) => a.chemin === "/interne/activite").map((a) => a.corps);
const genres = () => activites().map((a) => a.genre);
const codeDe = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();

describe("ce que la console sait d'un appareil", () => {
  it("le navigateur et la ville, jamais plus", () => {
    expect(contexteDe(appareil(CHROME_MAC, "Zürich"))).toEqual({ appareil: "Chrome sur macOS", ville: "Zürich" });
    expect(contexteDe(new Headers({ "x-megga-ville": "%E0%A4%A" }))).toEqual({});
    expect(contexteDe(null)).toEqual({});
  });
});

describe("les connexions, à l'activité du clone", () => {
  it("une connexion part avec l'appareil et la ville ; la session garde la ville, jamais l'adresse IP", async () => {
    await inscrire();
    porte.appels.length = 0;
    const r = await seConnecter(appareil(FIREFOX_WIN, "Genève"));
    expect(activites()).toEqual([{ titulaire: "t1", genre: "connexion", le: expect.any(Number), appareil: "Firefox sur Windows", ville: "Genève" }]);
    const s = (await api().getSession({ headers: new Headers({ cookie: cookieDe(r) }) })) as { session: { id: string } };
    const l = await etat.db.un<{ ville: string | null; ipAddress: string | null }>('SELECT ville, "ipAddress" FROM session WHERE id = ?', s.session.id);
    expect(l).toEqual({ ville: "Genève", ipAddress: null });
  });

  it("un compte sans clone : rien ne part", async () => {
    await api().signUpEmail({ body: { name: "Sans", email: "sans@exemple.fr", password: MOT_DE_PASSE } });
    await api().signInEmail({ body: { email: "sans@exemple.fr", password: MOT_DE_PASSE }, headers: appareil() });
    expect(activites()).toEqual([]);
  });

  it("avec la double authentification : la connexion se note au code, une seule fois ; la preuve dans une session ouverte n'en est pas une", async () => {
    const { cookie } = await inscrire();
    const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: new Headers({ cookie }) })) as unknown as { totpURI: string };
    const ouverte = cookieDe(await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie }), asResponse: true }));
    expect(genres()).toEqual(["double_authentification"]);
    porte.appels.length = 0;
    const etape = await seConnecter(appareil());
    expect(genres()).toEqual([]);
    await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie: cookieDe(etape), "user-agent": CHROME_MAC }), asResponse: true });
    expect(genres()).toEqual(["connexion"]);
    // La preuve d'identité, dans la session déjà ouverte : pas une connexion.
    await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie: ouverte }) });
    expect(genres()).toEqual(["connexion"]);
  });
});

describe("l'alerte de nouvel appareil", () => {
  it("le premier appareil n'alerte pas ; le même non plus ; un nouveau, si", async () => {
    await inscrire();
    const premiere = await seConnecter(appareil(CHROME_MAC, "Lausanne"));
    const temoin = temoinDe(premiere);
    expect(temoin).toBeTruthy();
    // Le même appareil (son témoin) : rien, et le témoin ne change pas.
    const meme = await seConnecter(appareil(CHROME_MAC, "Lausanne", temoin));
    expect(temoinDe(meme)).toBeUndefined();
    await new Promise((f) => setTimeout(f, 20));
    expect(etat.courriels).toEqual([]);
    // Un autre navigateur, sans témoin : le courriel part à l'adresse du compte.
    await seConnecter(appareil(FIREFOX_WIN, "Lyon"));
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
    expect(etat.courriels[0]).toMatchObject({ a: "ondine@exemple.fr", sujet: sujetDe("s-connexion") });
    expect(etat.courriels[0].texte).toContain("Firefox sur Windows");
    expect(etat.courriels[0].texte).toContain("Près de Lyon");
    expect(etat.courriels[0].texte).toContain("/clone/securite/activite");
  });

  it("un témoin forgé ou d'un autre compte ne vaut pas un appareil connu", async () => {
    await inscrire();
    await seConnecter(appareil());
    await seConnecter(appareil(CHROME_MAC, undefined, `${TEMOIN_APPAREIL}=${"A".repeat(43)}`));
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
  });

  it("un appareil que rien n'a revu depuis 390 jours est oublié ; revu, il reste", async () => {
    const JOUR = 86_400_000;
    const { id } = await inscrire();
    const u = { id, email: "ondine@exemple.fr" };
    const depart = Date.now();
    const le = (jours: number) => new Date(depart + jours * JOUR);
    const a = await appareilALaConnexion(etat.db, u, null, {}, process.env, le(0));
    const b = await appareilALaConnexion(etat.db, u, null, {}, process.env, le(0));
    expect(await purgerAppareils(etat.db, le(390))).toBe(0);
    await appareilALaConnexion(etat.db, u, b.temoin, {}, process.env, le(300));
    expect(await purgerAppareils(etat.db, le(391))).toBe(1);
    // Celui qui est revenu est encore connu ; l'autre ne l'est plus.
    expect((await appareilALaConnexion(etat.db, u, b.temoin, {}, process.env, le(391))).nouveau).toBe(false);
    expect((await appareilALaConnexion(etat.db, u, a.temoin, {}, process.env, le(391))).nouveau).toBe(true);
  });

  it("un compte endormi dont tous les appareils sont oubliés : la connexion suivante alerte encore", async () => {
    const { id } = await inscrire();
    const u = { id, email: "ondine@exemple.fr" };
    await etat.db.ecrire("UPDATE clone_compte SET cree_le = ? WHERE utilisateur = ?", new Date().toISOString(), id);
    const tard = new Date(Date.now() + 500 * 86_400_000);
    await etat.db.ecrire("DELETE FROM clone_appareil");
    expect((await appareilALaConnexion(etat.db, u, null, {}, process.env)).nouveau).toBe(false);
    expect(await purgerAppareils(etat.db, tard)).toBe(1);
    expect((await appareilALaConnexion(etat.db, u, null, {}, process.env, tard)).nouveau).toBe(true);
    await vi.waitFor(() => expect(etat.courriels).toHaveLength(1));
  });
});

describe("les modifications du compte, à l'activité du clone", () => {
  it("le mot de passe, les codes de secours, la double authentification retirée, les autres appareils déconnectés", async () => {
    const { cookie } = await inscrire();
    const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: new Headers({ cookie }) })) as unknown as { totpURI: string };
    const h = new Headers({ cookie: cookieDe(await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: new Headers({ cookie }), asResponse: true })) });
    await api().generateBackupCodes({ body: { password: MOT_DE_PASSE }, headers: h });
    await api().revokeOtherSessions({ headers: h });
    await api().changePassword({ body: { currentPassword: MOT_DE_PASSE, newPassword: "un-autre-mot-de-passe" }, headers: h });
    // Un geste refusé ne s'écrit pas.
    await expect(api().changePassword({ body: { currentPassword: "faux-mot-de-passe", newPassword: "encore-un-autre" }, headers: h })).rejects.toMatchObject({
      body: { code: "INVALID_PASSWORD" },
    });
    // Retirer la double authentification remplace la session (Better Auth) : en dernier.
    await api().disableTwoFactor({ body: { password: "un-autre-mot-de-passe" }, headers: h });
    expect(genres()).toEqual(["double_authentification", "codes_secours", "sessions_fermees", "mot_de_passe", "double_authentification_retiree"]);
  });
});

describe("ce que la porte n'a pas reçu", () => {
  it("attend ici, puis repart avant le suivant, avec son heure ; un refus définitif ne se rejoue pas", async () => {
    const { id } = await inscrire();
    porte.activite = 503;
    await noterActivite(etat.db, id, "mot_de_passe", {}, process.env, new Date(Date.now() - 60_000));
    await noterActivite(etat.db, id, "cle_ajoutee");
    expect(activites()).toEqual([]);
    expect(await etat.db.tous("SELECT id FROM clone_activite_attente")).toHaveLength(2);
    porte.activite = 200;
    await noterActivite(etat.db, id, "codes_secours");
    expect(genres()).toEqual(["mot_de_passe", "cle_ajoutee", "codes_secours"]);
    expect(activites()[0].le).toBeLessThan(activites()[1].le as number);
    expect(await etat.db.tous("SELECT id FROM clone_activite_attente")).toEqual([]);
    porte.activite = 400;
    await noterActivite(etat.db, id, "cle_retiree");
    expect(await etat.db.tous("SELECT id FROM clone_activite_attente")).toEqual([]);
  });
});

describe("« Ce n'était pas moi »", () => {
  const geste = (cookie: string, corps: Record<string, unknown>) =>
    route(new Request("http://localhost/api/clone/activite", { method: "POST", headers: { origin: "http://localhost", cookie, "content-type": "application/json" }, body: JSON.stringify(corps) }));
  const idDe = async (cookie: string) => ((await api().getSession({ headers: new Headers({ cookie }) })) as { session: { id: string } }).session.id;

  it("l'autre appareil est déconnecté, la porte aussi ; puis le mot de passe change et ferme le reste", async () => {
    await inscrire();
    const moi = cookieDe(await seConnecter(appareil(CHROME_MAC)));
    const intrus = cookieDe(await seConnecter(appareil(FIREFOX_WIN, "Lyon")));
    const troisieme = cookieDe(await seConnecter(appareil(CHROME_MAC)));
    porte.appels.length = 0;
    porte.theme = "sombre";
    expect((await geste(moi, { geste: "pas-moi", session: await idDe(intrus) })).status).toBe(204);
    expect(await api().getSession({ headers: new Headers({ cookie: intrus }) })).toBeNull();
    expect(porte.appels.map((a) => a.chemin)).toContain("/interne/revoquer");
    expect(activites()).toEqual([{ titulaire: "t1", genre: "pas_moi", le: expect.any(Number), appareil: "Firefox sur Windows", ville: "Lyon" }]);
    // « Appareil déconnecté » (s-pasmoi) nomme l'appareil déconnecté et mène au changement du mot de passe, dans le thème du
    // compte.
    await vi.waitFor(() => expect(etat.courriels.find((m) => m.sujet === sujetDe("s-pasmoi"))).toBeDefined());
    const pasMoi = etat.courriels.find((m) => m.sujet === sujetDe("s-pasmoi"))!;
    expect(pasMoi.a).toBe("ondine@exemple.fr");
    expect(pasMoi.texte).toContain("Firefox sur Windows");
    expect(pasMoi.texte.replace(/\u00a0/g, " ")).toContain("Changer le mot de passe");
    expect(pasMoi.html).toMatch(/href="https?:\/\/[^"]+\/clone\/securite"/);
    expect(themeDe(pasMoi.html)).toBe("sombre");
    // Puis le mot de passe (api/clone/mot-de-passe) : la preuve d'identité d'abord, puis l'actuel à l'appui ; les autres
    // sessions se ferment.
    const mdp = (corps: Record<string, unknown>) =>
      routeMotDePasse(new Request("http://localhost/api/clone/mot-de-passe", { method: "POST", headers: { origin: "http://localhost", cookie: moi, "content-type": "application/json" }, body: JSON.stringify(corps) }));
    expect(await (await mdp({ actuel: MOT_DE_PASSE, nouveau: "un-nouveau-mot-de-passe" })).json()).toEqual({ erreur: T.preuveAttendue, preuve: true });
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE id = ?', new Date().toISOString(), await idDe(moi));
    expect(await (await mdp({ actuel: "faux", nouveau: "un-nouveau-mot-de-passe" })).json()).toEqual({ erreur: TA.ancienMotDePasseFaux });
    const change = await mdp({ actuel: MOT_DE_PASSE, nouveau: "un-nouveau-mot-de-passe" });
    expect(change.status).toBe(204);
    expect(await api().getSession({ headers: new Headers({ cookie: troisieme }) })).toBeNull();
    // Ce navigateur reste connecté : sa session neuve arrive avec la réponse.
    expect(await api().getSession({ headers: new Headers({ cookie: cookieDe(change) }) })).not.toBeNull();
    expect(genres()).toContain("mot_de_passe");
  });

  it("ni sa propre session, ni celle d'un autre compte ; sans clone ou d'une autre origine, refusé", async () => {
    await inscrire();
    const moi = cookieDe(await seConnecter(appareil()));
    expect((await geste(moi, { geste: "pas-moi", session: await idDe(moi) })).status).toBe(404);
    const autre = await api().signUpEmail({ body: { name: "Autre", email: "autre@exemple.fr", password: MOT_DE_PASSE }, asResponse: true });
    expect((await geste(moi, { geste: "pas-moi", session: await idDe(cookieDe(autre)) })).status).toBe(404);
    expect(await api().getSession({ headers: new Headers({ cookie: cookieDe(autre) }) })).not.toBeNull();
    expect((await geste(cookieDe(autre), { geste: "pas-moi", session: "x" })).status).toBe(401);
    const ailleurs = await route(new Request("http://localhost/api/clone/activite", { method: "POST", headers: { origin: "https://pirate.test", cookie: moi }, body: "{}" }));
    expect(ailleurs.status).toBe(403);
    expect((await geste(moi, { geste: "inconnu" })).status).toBe(400);
  });

  // D3 (phase 6 de la base, lot 4) : sous l'option B, chaque session fermée n'est acquittée que recopiée.
  it("sous l'option B : chaque geste confirmé après la fermeture ; la recopie en retard, 503, la session fermée quand même", async () => {
    await inscrire();
    const moi = cookieDe(await seConnecter(appareil(CHROME_MAC)));
    const vus: boolean[] = [];
    let cible = "";
    const b = await sousOptionB(7, async () => void vus.push(!(await etat.db.un("SELECT 1 AS n FROM session WHERE id = ?", cible))));
    for (const g of ["pas-moi", "deconnecter"]) {
      const autre = cookieDe(await seConnecter(appareil(FIREFOX_WIN)));
      cible = await idDe(autre);
      expect((await geste(moi, { geste: g, session: cible })).status, g).toBe(204);
    }
    const autre = cookieDe(await seConnecter(appareil(FIREFOX_WIN)));
    cible = await idDe(autre);
    expect((await geste(moi, { geste: "deconnecter-autres" })).status).toBe(204);
    expect([b.demandes(), vus]).toEqual([3, [true, true, true]]);
    // La recopie en retard : 503 ; la fermeture est écrite, pas acquittée.
    vi.unstubAllEnvs();
    vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
    await sousOptionB(6);
    const encore = cookieDe(await seConnecter(appareil(FIREFOX_WIN)));
    expect((await geste(moi, { geste: "deconnecter", session: await idDe(encore) })).status).toBe(503);
    expect(await api().getSession({ headers: new Headers({ cookie: encore }) })).toBeNull();
  });
});
