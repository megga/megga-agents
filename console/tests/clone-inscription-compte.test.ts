import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as demanderCode } from "@/app/api/clone/code/route";
import { POST as ouvrir } from "@/app/api/clone/inscription/compte/route";
import { VERSIONS } from "@/lib/accords";
import { optionsAuth } from "@/lib/auth";
import { ENTETE_CLONE, facteurExige, jetonInscriptionClone, lier, prenomAPart } from "@/lib/clone";
import { COURRIEL_SANS_SESSION, cleDeCode, demandePermise, nouveauCode, sujetDeDemande } from "@/lib/clone-code";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { ouvertureDuClone } from "@/lib/deux-espaces";
import type { Base } from "@/lib/donnees/base";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";

// Le client d'une entreprise ouvre son clone depuis son compte connecté (api/clone/inscription/compte) : la règle d'ouverture,
// chaque refus, la naissance, et le compte de l'entreprise intact quoi qu'il arrive. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const BASE = "http://localhost:3000";
type Auth = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown, session: null as unknown }));
const courriels = vi.hoisted(() => [] as { a: string; id: string; code?: string }[]);
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  auth: () => etat.auth,
  session: async () => etat.session,
  sessionDe: (r: Request) => (etat.auth as Auth).api.getSession({ headers: r.headers }),
}));
vi.mock("@/lib/courriel-modele", async (original) => ({
  ...(await original<typeof import("@/lib/courriel-modele")>()),
  envoyerCourriel: async (a: string, d: { id: string; code?: string }) => void courriels.push({ a, ...d }),
}));

const porte = {
  statut: 201,
  erreur: "panne",
  deja: false,
  parrainage: undefined as string | undefined,
  /** Le statut que rend le changement de prénom. */
  prenom: 200,
  /** Ce qui se passe ailleurs pendant la naissance. */
  pendant: null as (() => Promise<unknown>) | null,
  appels: [] as { chemin: string; corps: Record<string, unknown> }[],
};
/** L'activité et le thème de l'e-mail suivent chaque ouverture : hors de la naissance, vérifiés à part. */
const SUITES = ["/interne/activite", "/interne/theme"];
const appels = () => porte.appels.filter((a) => !SUITES.includes(a.chemin));
const chemins = () => appels().map((a) => a.chemin);

beforeEach(async () => {
  Object.assign(porte, { statut: 201, erreur: "panne", deja: false, parrainage: undefined, prenom: 200, pendant: null });
  porte.appels.length = 0;
  courriels.length = 0;
  for (const [k, v] of Object.entries({
    CONSOLE_INSCRIPTION: "invitation",
    BETTER_AUTH_SECRET: SECRET,
    CLONE_URL: "http://porte.test",
    CLONE_JETON: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
    ATELIER_URL: "http://atelier.test",
    ATELIER_JETON: "jeton-megga",
  }))
    vi.stubEnv(k, v);
  const nes = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname;
    const corps = JSON.parse(String(init.body)) as Record<string, unknown>;
    porte.appels.push({ chemin, corps });
    if (chemin === "/interne/effacer") nes.clear();
    if (chemin === "/interne/prenom" && porte.prenom !== 200) return Response.json({ erreur: "panne" }, { status: porte.prenom });
    if (chemin !== "/interne/titulaires") return Response.json({});
    await porte.pendant?.();
    if (porte.statut !== 201) return Response.json({ erreur: porte.erreur }, { status: porte.statut });
    // Comme la porte : un titulaire actif à cette adresse est rendu tel quel, sinon il naît.
    const deja = porte.deja || nes.has(String(corps.courriel));
    nes.add(String(corps.courriel));
    return Response.json({ titulaire: "t_essai", zone: "europe", ...(deja ? { deja: true } : {}), ...(porte.parrainage ? { parrainage: porte.parrainage } : {}) }, { status: deja ? 200 : 201 });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  etat.session = null;
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "invitation", BETTER_AUTH_SECRET: SECRET }), secret: SECRET, baseURL: BASE });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Compte = { id: string; courriel: string; cookie: string };
const MOT_DE_PASSE = "un-bon-mot-de-passe";

/** Un compte à mot de passe, connecté, sans preuve d'identité. */
async function compte(o: { courriel?: string; nom?: string } = {}): Promise<Compte> {
  const courriel = o.courriel ?? "lea@fleuriste.ch";
  const auth = etat.auth as Auth;
  const { user } = await auth.api.signUpEmail({
    body: { name: o.nom ?? "Léa Favre", email: courriel, password: MOT_DE_PASSE },
    headers: new Headers({ [ENTETE_CLONE]: jetonInscriptionClone({ BETTER_AUTH_SECRET: SECRET })! }),
  });
  await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', user.id);
  const r = await auth.api.signInEmail({ body: { email: courriel, password: MOT_DE_PASSE }, asResponse: true });
  return { id: user.id, courriel, cookie: r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ") };
}
/** Le client d'une seule entreprise. */
async function client(o: Parameters<typeof compte>[0] = {}): Promise<Compte> {
  const c = await compte(o);
  await membre(etat.db, { utilisateur: c.id, role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
  return c;
}

/** Le code d'ouverture de ce compte, rangé sous lui comme le fait api/clone/code sous sa session. */
const codeDe = (c: { id: string; courriel: string }) => nouveauCode(etat.db, cleDeCode("ouverture", c.id, c.courriel));
const CORPS = { prenom: "Léa", pays: "CH", majeur: true, accordConditions: true, accordConfidentialite: true };
/** L'appel ; `corps` sans « code » : celui reçu à l'adresse du compte y est mis. */
const envoyer = async (c: Compte | null, corps: unknown = CORPS, o: { origine?: string | null; compte?: string | null } = {}) => {
  const donne = c && corps && typeof corps === "object" && !("code" in corps) ? { ...corps, code: await codeDe(c) } : corps;
  const entetes = new Headers({ "content-type": "application/json", cookie: c?.cookie ?? "" });
  if (o.origine !== null) entetes.set("origin", o.origine ?? BASE);
  const dit = o.compte === undefined ? c?.id : o.compte;
  if (dit) entetes.set(ENTETE_COMPTE, dit);
  return ouvrir(new Request(`${BASE}/api/clone/inscription/compte`, { method: "POST", headers: entetes, body: JSON.stringify(donne) }));
};
const lu = async (r: Response) => [r.status, await r.json()] as const;
const lienDe = (id: string) => etat.db.un<{ titulaire: string }>("SELECT titulaire FROM clone_compte WHERE utilisateur = ?", id);
const accordsDe = (id: string) => etat.db.tous("SELECT accord, version FROM compte_accord WHERE utilisateur = ? ORDER BY accord", id);

/** Le compte de l'entreprise : son nom, son adresse, son mot de passe, sa place, sa session. */
const photo = async (id: string) => ({
  user: await etat.db.un('SELECT * FROM "user" WHERE id = ?', id),
  account: await etat.db.tous('SELECT * FROM account WHERE "userId" = ?', id),
  membre: await etat.db.un("SELECT * FROM admin_membre WHERE utilisateur = ?", id),
  session: await etat.db.tous('SELECT * FROM session WHERE "userId" = ?', id),
});

describe("qui peut ouvrir son clone (ouvertureDuClone)", () => {
  const vue = async (c: Compte) => {
    etat.session = { user: await etat.db.un('SELECT * FROM "user" WHERE id = ?', c.id), session: {} };
    return ouvertureDuClone();
  };

  it("le client d'une seule entreprise, sans clone ; le prénom du nom, s'il est fait de lettres", async () => {
    expect(await ouvertureDuClone()).toBeNull(); // sans session
    const lea = await client();
    expect(await vue(lea)).toEqual({ utilisateur: lea.id, courriel: "lea@fleuriste.ch", prenom: "Léa" });
    expect(await vue(await client({ courriel: "b@fleuriste.ch", nom: "24h Fleurs" }))).toMatchObject({ prenom: "" });
    await lier(etat.db, lea.id, { titulaire: "t_lea", zone: "europe" });
    expect(await vue(lea)).toBeNull();
  });
});

describe("les refus : rien ne naît, le compte ne change pas", () => {
  it("l'origine, la porte absente, la session, l'onglet d'un autre compte", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    expect((await envoyer(lea, CORPS, { origine: "https://ailleurs.test" })).status).toBe(403);
    expect((await envoyer(lea, CORPS, { origine: null })).status).toBe(403);
    expect((await envoyer(null)).status).toBe(401);
    expect((await envoyer(lea, CORPS, { compte: null })).status).toBe(401);
    expect((await envoyer(lea, CORPS, { compte: "u-autre" })).status).toBe(401);
    vi.stubEnv("CLONE_URL", "");
    expect(await lu(await envoyer(lea))).toEqual([503, { erreur: TC.erreurIndisponible }]);
    expect(porte.appels).toEqual([]);
    expect(await photo(lea.id)).toEqual(avant);
  });

  it("une session qui attend encore son code par e-mail", async () => {
    const lea = await client();
    await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE "userId" = ?', true, lea.id);
    expect((await envoyer(lea)).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("l'équipe de MEGGA, plusieurs entreprises, un accès fini, aucune entreprise : 409, relu à chaque appel", async () => {
    const un = await compte({ courriel: "a@essai.ch" });
    // Sans entreprise.
    expect(await lu(await envoyer(un))).toEqual([409, { erreur: TC.erreurGenerale }]);
    // Des sessions sans code attendu : le refus vient de la règle d'ouverture.
    await membre(etat.db, { utilisateur: un.id, role: "administration", perimetre: ["fleuriste-geneve"] });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "superadmin" });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
    expect((await envoyer(un)).status).toBe(409);
    await membre(etat.db, { utilisateur: un.id, role: "administration", externe: true, perimetre: ["a-un"] });
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = '2026-01-01' WHERE utilisateur = ?", un.id);
    expect((await envoyer(un)).status).toBe(409);
    expect(porte.appels).toEqual([]);
    await etat.db.ecrire("UPDATE admin_membre SET fin_acces = NULL WHERE utilisateur = ?", un.id);
    expect((await envoyer(un)).status).toBe(201);
  });

  it("les champs et les deux accords", async () => {
    const lea = await client();
    for (const corps of [null, "x", { ...CORPS, prenom: "" }, { ...CORPS, prenom: "R2" }, { ...CORPS, pays: "XX" }, { ...CORPS, majeur: false }, { ...CORPS, accordConditions: false }, { ...CORPS, accordConfidentialite: "oui" }])
      expect(await lu(await envoyer(lea, corps))).toEqual([400, { erreur: TC.erreurChamps }]);
    // Une page ouverte avant la mise en ligne n'envoie pas l'âge : il faut la recharger.
    expect(await lu(await envoyer(lea, { ...CORPS, majeur: undefined }))).toEqual([400, { erreur: TC.erreurPageAncienne }]);
    expect(porte.appels).toEqual([]);
  });

  it("un compte qui a une clé d'accès ou l'application : l'une des deux depuis moins de 10 minutes, sinon 403 preuve, le code gardé", async () => {
    const poser = {
      cle: (id: string) => etat.db.ecrire(`INSERT INTO passkey (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp") VALUES (?, 'k', ?, ?, 0, 'x', ?)`, `p-${id}`, id, `c-${id}`, false),
      appli: (id: string) => etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, id),
    };
    for (const [facteur, poserLe] of Object.entries(poser)) {
      const lea = await client({ courriel: `${facteur}@fleuriste.ch` });
      await poserLe(lea.id);
      porte.appels.length = 0;
      const marquer = (champ: string, minutes: number) => etat.db.ecrire(`UPDATE session SET "${champ}" = ? WHERE "userId" = ?`, new Date(Date.now() - minutes * 60_000).toISOString(), lea.id);
      const code = await codeDe(lea);
      expect(await lu(await envoyer(lea, { ...CORPS, code }))).toEqual([403, { erreur: T.preuveAttendue, preuve: true }]);
      // Une preuve qui n'est pas forte (un code de secours) ne suffit pas, ni une forte d'il y a 11 minutes.
      await marquer("preuveLe", 1);
      await marquer("forteLe", 11);
      expect((await envoyer(lea, { ...CORPS, code })).status).toBe(403);
      expect(porte.appels).toEqual([]);
      await marquer("forteLe", 1);
      // L'une des deux ne remplace pas le code.
      expect(await lu(await envoyer(lea, { ...CORPS, code: "" }))).toEqual([400, { erreur: TC.erreurCode }]);
      expect((await envoyer(lea, { ...CORPS, code })).status).toBe(201);
      await etat.db.ecrire("DELETE FROM clone_compte");
    }
  });

  it("la porte refuse : 409, inscriptions fermées, 429, panne", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    for (const [statut, erreur, attendu, texte] of [
      [409, "Un compte existe déjà pour ce courriel.", 409, TC.erreurDejaInscrit],
      [403, "pays non ouvert", 403, TC.inscriptionFermee],
      [403, "bloqué par le pare-feu", 503, TC.erreurGenerale],
      [429, "trop", 429, TC.erreurTropDInscriptions],
      [503, "panne", 503, TC.erreurGenerale],
    ] as const) {
      Object.assign(porte, { statut, erreur });
      expect(await lu(await envoyer(lea))).toEqual([attendu, { erreur: texte }]);
    }
    expect(new Set(chemins())).toEqual(new Set(["/interne/titulaires"]));
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await photo(lea.id)).toEqual(avant);
  });
});

describe("la naissance", () => {
  it("le clone lié, les deux accords, le prénom à la porte et gardé avec le lien ; le compte de l'entreprise inchangé", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    expect(await lu(await envoyer(lea, { ...CORPS, prenom: "Lé", courriel: "autre@essai.ch" }))).toEqual([201, { suite: "/clone/securite/premiere" }]);
    expect(appels()).toEqual([{ chemin: "/interne/titulaires", corps: { courriel: "lea@fleuriste.ch", prenom: "Lé", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } } }]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
    expect(await prenomAPart(etat.db, lea.id)).toBe("Lé");
    // Ce clone attend une clé d'accès ou l'application.
    expect(await facteurExige(etat.db, lea.id)).toBe(true);
    expect(await accordsDe(lea.id)).toEqual([
      { accord: "conditions", version: VERSIONS.conditions },
      { accord: "confidentialite", version: VERSIONS.confidentialite },
      { accord: "majeur", version: VERSIONS.majeur },
    ]);
    // Le compte garde son nom, son mot de passe et sa place ; l'adresse est vérifiée, la session prouvée par le code.
    const apres = await photo(lea.id);
    expect(apres).toMatchObject({ account: avant.account, membre: avant.membre });
    expect(await etat.db.un('SELECT name, email, "emailVerified" AS v FROM "user" WHERE id = ?', lea.id)).toEqual({ name: "Léa Favre", email: "lea@fleuriste.ch", v: 1 });
    const s = await (etat.auth as Auth).api.getSession({ headers: new Headers({ cookie: lea.cookie }) });
    expect(recente((s!.session as { preuveLe?: unknown }).preuveLe)).toBe(true);
    expect((s!.session as { forteLe?: unknown }).forteLe ?? null).toBeNull();
    // Un seul e-mail, même sans autre session fermée.
    const alerte = [{ a: "lea@fleuriste.ch", id: "s-modif", geste: "Clone ouvert" }];
    await vi.waitFor(() => expect(courriels).toMatchObject(alerte));
    // Rejoué : le compte a déjà son clone, rien ne repart.
    expect(await lu(await envoyer(lea, null))).toEqual([200, { suite: "/clone" }]);
    expect(chemins()).toEqual(["/interne/titulaires"]);
    expect(porte.appels.filter((a) => a.chemin === "/interne/activite").map((a) => a.corps.genre)).toEqual(["clone_ouvert"]);
    expect(courriels).toHaveLength(1);
  });

  it("le code reçu à l'adresse du compte, toujours : jamais sans, jamais celui d'une autre", async () => {
    const lea = await client();
    await etat.db.ecrire('UPDATE "user" SET "emailVerified" = ?', true); // une adresse déjà vérifiée n'en dispense pas
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ?, "forteLe" = ?', new Date().toISOString(), new Date().toISOString());
    expect(await lu(await envoyer(lea, { ...CORPS, code: undefined }))).toEqual([400, { erreur: TC.erreurCode }]);
    const autre = await nouveauCode(etat.db, "autre@essai.ch");
    expect((await envoyer(lea, { ...CORPS, courriel: "autre@essai.ch", code: autre })).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // Le code demandé sans session, à la même adresse, est rangé à part : il n'ouvre rien ici.
    const demander = (cookie = "") => demanderCode(new Request(`${BASE}/api/clone/code`, { method: "POST", headers: { origin: BASE, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ courriel: lea.courriel }) }));
    expect((await demander()).status).toBe(204);
    expect(courriels).toMatchObject([{ a: "lea@fleuriste.ch", id: "c-inscription" }]); // sans session : celui de l'inscription
    expect((await envoyer(lea, { ...CORPS, code: courriels[0].code })).status).toBe(400);
    // Celui demandé sous sa session ouvre. Une demande d'inconnu arrivée entre-temps ne l'écrase pas.
    courriels.length = 0;
    expect((await demander(lea.cookie)).status).toBe(204);
    expect(courriels).toMatchObject([{ a: "lea@fleuriste.ch", id: "c-preuve" }]);
    const code = courriels[0].code;
    expect((await demander()).status).toBe(204);
    // La porte en panne rend le code ; fermée, non.
    porte.statut = 503;
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(503);
    porte.statut = 201;
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(201);
    const bob = await client({ courriel: "bob@fleuriste.ch" });
    const deux = await codeDe(bob);
    Object.assign(porte, { statut: 403, erreur: "places gratuites prises" });
    expect((await envoyer(bob, { ...CORPS, code: deux })).status).toBe(403);
    porte.statut = 201;
    expect((await envoyer(bob, { ...CORPS, code: deux })).status).toBe(400);
  });

  it("le code de parrainage : bien formé, il part ; ignoré ou mal formé, l'écran suivant le dit", async () => {
    const lea = await client();
    expect((await lu(await envoyer(lea, { ...CORPS, parrain: "???" })))[1]).toEqual({ suite: "/clone/securite/premiere?parrainage=ignore" });
    expect(porte.appels[0].corps).not.toHaveProperty("parrain");
  });
});

describe("les autres sessions du compte", () => {
  const ailleurs = async () => {
    const r = await (etat.auth as Auth).api.signInEmail({ body: { email: "lea@fleuriste.ch", password: MOT_DE_PASSE }, asResponse: true });
    return r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");
  };
  const ouverte = async (cookie: string) => !!(await (etat.auth as Auth).api.getSession({ headers: new Headers({ cookie }) }));

  it("fermées à l'ouverture, celle de l'appel gardée, celles des autres comptes aussi ; l'activité et l'alerte le disent", async () => {
    const lea = await client();
    const bob = await client({ courriel: "bob@fleuriste.ch" });
    const autre = await ailleurs();
    expect((await envoyer(lea)).status).toBe(201);
    expect([await ouverte(lea.cookie), await ouverte(autre), await ouverte(bob.cookie)]).toEqual([true, false, true]);
    expect(porte.appels.find((a) => a.chemin === "/interne/activite")?.corps).toMatchObject({ titulaire: "t_essai", genre: "clone_ouvert" });
    await vi.waitFor(() => expect(courriels).toMatchObject([{ a: "lea@fleuriste.ch", id: "s-modif", geste: "Clone ouvert" }]));
    expect(courriels).toHaveLength(1);
    expect(porte.appels.filter((a) => a.chemin === "/interne/activite")).toHaveLength(1);
  });

  it("restent ouvertes quand rien n'est lié", async () => {
    const lea = await client();
    const autre = await ailleurs();
    porte.statut = 503;
    expect((await envoyer(lea)).status).toBe(503);
    expect(await ouverte(autre)).toBe(true);
  });

  it("une activité qui ne part pas ou une recopie en retard : le clone est ouvert, les sessions fermées", async () => {
    const lea = await client();
    const autre = await ailleurs();
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("MEGGA_LITESTREAM_SOCKET", "/nulle/part.sock");
    expect((await envoyer(lea)).status).toBe(201);
    expect(await ouverte(autre)).toBe(false);
  });
});

describe("le code de l'ouverture (api/clone/code)", () => {
  let appelN = 0;
  const demander = (courriel: string, cookie = "") =>
    demanderCode(new Request(`${BASE}/api/clone/code`, { method: "POST", headers: { origin: BASE, "content-type": "application/json", "x-forwarded-for": `203.0.113.${++appelN}`, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ courriel }) }));
  const recus = () => courriels.map((c) => [c.a, c.id]);

  it("« Confirmez votre identité » au compte qui ouvre son clone, à son adresse ; sinon celui de l'inscription, avec la même réponse", async () => {
    const lea = await client();
    const sans = await compte({ courriel: "sans@essai.ch" });
    const fait = await client({ courriel: "fait@fleuriste.ch" });
    await lier(etat.db, fait.id, { titulaire: "t_fait", zone: "europe" });
    for (const [courriel, cookie, id] of [
      ["Lea@fleuriste.ch", lea.cookie, "c-preuve"],
      ["neuve@essai.ch", lea.cookie, "c-inscription"],
      ["fait@fleuriste.ch", lea.cookie, "c-inscription"],
      ["sans@essai.ch", sans.cookie, "c-inscription"],
      ["fait@fleuriste.ch", fait.cookie, "c-inscription"],
      ["personne@essai.ch", "", "c-inscription"],
    ] as const) {
      courriels.length = 0;
      const r = await demander(courriel, cookie);
      expect([r.status, await r.text()], courriel).toEqual([204, ""]);
      expect(recus(), courriel).toEqual([[courriel.toLowerCase(), id]]);
    }
  });

  it("un inconnu qui épuise le budget de l'adresse n'empêche pas son compte connecté d'ouvrir son clone", async () => {
    const lea = await client();
    for (let i = 0; i < 5; i++) expect((await demander(lea.courriel)).status, `inconnu ${i}`).toBe(204);
    expect(await (await demander(lea.courriel)).json()).toEqual({ erreur: TC.erreurTropDeDemandes });
    courriels.length = 0;
    expect((await demander(lea.courriel, lea.cookie)).status).toBe(204);
    expect(recus()).toEqual([["lea@fleuriste.ch", "c-preuve"]]);
    // Son propre budget reste borné : cinq par heure pour le compte, à part de celui de l'adresse.
    for (let i = 0; i < 4; i++) expect((await demander(lea.courriel, lea.cookie)).status, `compte ${i}`).toBe(204);
    expect((await demander(lea.courriel, lea.cookie)).status).toBe(429);
    // Et ses codes de preuve d'identité gardent le leur.
    expect(await demandePermise(etat.db, "198.51.100.9", sujetDeDemande("preuve", lea.id), null)).toBe(true);
  });

  it("une adresse à deux-points ne vaut jamais la clé d'un compte : refusée, rien n'est écrit ni envoyé", async () => {
    const lea = await client();
    // Même pour un identifiant tout en minuscules, que la mise en minuscules de l'adresse laisserait intact.
    for (const motif of ["ouverture", "preuve", "oubli", "connexion", "actuelle", "nouvelle"] as const)
      for (const id of [lea.id, "abcdefghijklmnopqrstuvwxyz012345"]) {
        const cle = cleDeCode(motif, id, lea.courriel);
        expect(COURRIEL_SANS_SESSION.test(cle), cle).toBe(false);
        const r = await demander(cle);
        expect([r.status, await r.json()], cle).toEqual([400, { erreur: TC.erreurChamps }]);
      }
    expect((await demander("lea@fleuriste:8080.ch")).status).toBe(400);
    expect(courriels).toEqual([]);
    expect(await etat.db.tous("SELECT courriel FROM clone_code")).toEqual([]);
  });

  it("une session qui ne se lit pas : 503, aucun code ne part, celui de l'inscription ne prend pas sa place", async () => {
    const lea = await client();
    vi.spyOn((etat.auth as Auth).api, "getSession").mockRejectedValueOnce(new Error("panne"));
    const r = await demander(lea.courriel, lea.cookie);
    expect([r.status, await r.json()]).toEqual([503, { erreur: TC.erreurGenerale }]);
    expect(courriels).toEqual([]);
    expect(await etat.db.tous("SELECT courriel FROM clone_code")).toEqual([]);
    // La lecture revenue, le code du compte part.
    expect((await demander(lea.courriel, lea.cookie)).status).toBe(204);
    expect(recus()).toEqual([["lea@fleuriste.ch", "c-preuve"]]);
  });

  it("un compte sans mot de passe : l'e-mail le sait, pour ne pas lui dire de le changer", async () => {
    const lea = await client();
    await demander(lea.courriel, lea.cookie);
    expect(courriels).toMatchObject([{ id: "c-preuve", sansMotDePasse: false }]);
    courriels.length = 0;
    await etat.db.ecrire(`DELETE FROM account WHERE "userId" = ? AND "providerId" = 'credential'`, lea.id);
    await demander(lea.courriel, lea.cookie);
    expect(courriels).toMatchObject([{ id: "c-preuve", sansMotDePasse: true }]);
  });

  it("une session qui attend encore son code par e-mail : celui de l'inscription", async () => {
    const lea = await client();
    await etat.db.ecrire('UPDATE session SET "codeAttendu" = ? WHERE "userId" = ?', true, lea.id);
    expect((await demander(lea.courriel, lea.cookie)).status).toBe(204);
    expect(recus()).toEqual([["lea@fleuriste.ch", "c-inscription"]]);
  });
});

describe("l'adresse du compte changée pendant la naissance", () => {
  const changer = (id: string) => () => etat.db.ecrire(`UPDATE "user" SET email = 'neuve@fleuriste.ch' WHERE id = ?`, id);

  it("rien n'est lié ni noté, le titulaire né de cet appel est effacé", async () => {
    const lea = await client();
    porte.pendant = changer(lea.id);
    expect(await lu(await envoyer(lea))).toEqual([409, { erreur: TC.erreurGenerale }]);
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/effacer"]);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await accordsDe(lea.id)).toEqual([]);
  });

  it("un titulaire qui existait déjà n'est pas effacé", async () => {
    const lea = await client();
    Object.assign(porte, { deja: true, pendant: changer(lea.id) });
    expect((await envoyer(lea)).status).toBe(409);
    expect(chemins()).not.toContain("/interne/effacer");
    expect(await lienDe(lea.id)).toBeUndefined();
  });

  it("la même adresse, écrite autrement : liée", async () => {
    const lea = await client();
    porte.pendant = () => etat.db.ecrire(`UPDATE "user" SET email = 'Lea@Fleuriste.ch' WHERE id = ?`, lea.id);
    expect((await envoyer(lea)).status).toBe(201);
  });
});

describe("un titulaire déjà là à cette adresse (deja)", () => {
  it("sans aucun compte : le prénom choisi part à la porte, puis il est lié", async () => {
    const lea = await client();
    porte.deja = true;
    expect((await envoyer(lea, { ...CORPS, prenom: "Zoé" })).status).toBe(201);
    expect(porte.appels[1]).toEqual({ chemin: "/interne/prenom", corps: { titulaire: "t_essai", prenom: "Zoé" } });
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
    expect(await prenomAPart(etat.db, lea.id)).toBe("Zoé");
  });

  it("la porte ne prend pas le prénom : rien n'est lié ni effacé, le même code rouvre", async () => {
    const lea = await client();
    Object.assign(porte, { deja: true, prenom: 503 });
    const code = await codeDe(lea);
    expect(await lu(await envoyer(lea, { ...CORPS, code }))).toEqual([503, { erreur: TC.erreurGenerale }]);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/prenom"]);
    porte.prenom = 200;
    expect((await envoyer(lea, { ...CORPS, code })).status).toBe(201);
  });

  it("celui d'un autre compte : 409, jamais lié ni effacé", async () => {
    const lea = await client();
    const autre = await compte({ courriel: "autre@essai.ch" });
    await lier(etat.db, autre.id, { titulaire: "t_essai", zone: "europe" });
    porte.deja = true;
    expect(await lu(await envoyer(lea))).toEqual([409, { erreur: TC.erreurDejaInscrit }]);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await accordsDe(lea.id)).toEqual([]);
    expect(await lienDe(autre.id)).toEqual({ titulaire: "t_essai" });
    expect(chemins()).toEqual(["/interne/titulaires"]);
  });
});

describe("le lien qui échoue", () => {
  /** Les accords ne s'écrivent plus : le lien, écrit juste avant dans la même transaction, tombe avec eux. */
  const casser = () => etat.db.executer("CREATE TRIGGER panne BEFORE INSERT ON compte_accord BEGIN SELECT RAISE(ABORT, 'panne'); END");

  it("le titulaire né de cet appel est effacé à la porte ; le compte reste entier, et l'ouverture se refait", async () => {
    const lea = await client();
    const avant = await photo(lea.id);
    await casser();
    expect(await lu(await envoyer(lea))).toEqual([500, { erreur: TC.erreurGenerale }]);
    expect(porte.appels.at(-1)).toEqual({ chemin: "/interne/effacer", corps: { titulaire: "t_essai" } });
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(await photo(lea.id)).toEqual(avant);
    await etat.db.executer("DROP TRIGGER panne");
    expect((await envoyer(lea)).status).toBe(201);
  });

  it("un titulaire qui existait déjà n'est pas effacé", async () => {
    const lea = await client();
    porte.deja = true;
    await casser();
    expect((await envoyer(lea)).status).toBe(500);
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/prenom"]);
  });

  it("le compte supprimé pendant la naissance : aucun lien vers lui, le titulaire effacé", async () => {
    const lea = await client();
    porte.pendant = async () => {
      await etat.db.ecrire('DELETE FROM session WHERE "userId" = ?', lea.id);
      await etat.db.ecrire('DELETE FROM account WHERE "userId" = ?', lea.id);
      await etat.db.ecrire('DELETE FROM "user" WHERE id = ?', lea.id);
    };
    expect((await envoyer(lea)).status).toBe(500);
    expect(await lienDe(lea.id)).toBeUndefined();
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/effacer"]);
  });
});

describe("deux appels en même temps", () => {
  it("une seule naissance, un seul code dépensé ; le second trouve le clone du premier, rien n'est effacé", async () => {
    const lea = await client();
    const code = await codeDe(lea);
    porte.pendant = () => new Promise((r) => setTimeout(r, 30));
    const r = await Promise.all([envoyer(lea, { ...CORPS, code }), envoyer(lea, { ...CORPS, code })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 201]);
    expect(chemins()).toEqual(["/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });

  it("le premier échoue : le second repart à neuf, son titulaire reste lié", async () => {
    const lea = await client();
    await etat.db.executer("CREATE TRIGGER panne BEFORE INSERT ON compte_accord BEGIN SELECT RAISE(ABORT, 'panne'); END");
    let naissances = 0;
    porte.pendant = async () => {
      if (++naissances === 2) await etat.db.executer("DROP TRIGGER panne");
    };
    // Le lien en panne a rendu le code : le même sert au second.
    const code = await codeDe(lea);
    const r = await Promise.all([envoyer(lea, { ...CORPS, code }), envoyer(lea, { ...CORPS, code })]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 500]);
    // L'effacement du premier est fini avant la naissance du second.
    expect(chemins()).toEqual(["/interne/titulaires", "/interne/effacer", "/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });

  it("le lien écrit par ailleurs pendant la naissance : le titulaire n'est jamais effacé", async () => {
    const lea = await client();
    porte.pendant = () => lier(etat.db, lea.id, { titulaire: "t_essai", zone: "europe" });
    expect(await lu(await envoyer(lea))).toEqual([200, { suite: "/clone" }]);
    expect(chemins()).toEqual(["/interne/titulaires"]);
    expect(await lienDe(lea.id)).toEqual({ titulaire: "t_essai" });
  });
});
