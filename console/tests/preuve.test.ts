import { base32 } from "@better-auth/utils/base32";
import { createHMAC } from "@better-auth/utils/hmac";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as valider } from "@/app/api/clone/a-valider/route";
import { APPAREIL_DE_CONFIANCE, ECHECS_PREUVE_MAX, ESSAIS_EPUISES, optionsAuth, rpIdDe } from "@/lib/auth";
import { auClone, auCloneFort, oublierSessions } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { estRefusSansPreuve, FORTE_MAX_MS, forteLe, PREUVE_ATTENDUE, PREUVE_MS, recente } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";

// L'authentification forte (décision de Thomas du 26.11.2026, docs/clone-agent/05, le plancher) : la clé d'accès ou le code
// marquent la session de la console, jamais le mot de passe seul ni un mauvais code ; changer une clé d'accès ou la double
// authentification attend une preuve récente ; la console dit l'heure de la preuve à la porte du clone (forte_le) quand elle
// valide une proposition, et rend le refus du plancher reconnaissable par l'écran. La porte est simulée.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
type A = ReturnType<typeof betterAuth>;
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, auth: undefined as unknown }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => {
  const o = await original<typeof import("@/lib/auth")>();
  return { ...o, auth: () => etat.auth, sessionDe: (r: Request) => (etat.auth as A).api.getSession({ headers: r.headers }) };
});

const porte = { sessions: [] as Record<string, unknown>[], appels: [] as { chemin: string; jeton: string; corps: unknown }[], refus: null as string | null };
let n = 0;

beforeEach(async () => {
  oublierSessions();
  n = 0;
  porte.sessions.length = 0;
  porte.appels.length = 0;
  porte.refus = null;
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      const corps = init.body ? JSON.parse(String(init.body)) : undefined;
      if (chemin === "/interne/session") {
        porte.sessions.push(corps);
        // Une session de 15 minutes ; la forte se reconnaît à son jeton : la porte y garde l'heure dite.
        const exp = Buffer.from(JSON.stringify({ exp: Date.now() + 15 * 60_000 })).toString("base64url");
        return Response.json({ jeton: `${exp}.${corps.forte_le ? `forte-${corps.forte_le}` : "ordinaire"}-${++n}` });
      }
      porte.appels.push({ chemin, jeton: String((init.headers as Record<string, string>).authorization).replace(/^Bearer (.*\.)?/, ""), corps });
      if (porte.refus) return Response.json({ erreur: porte.refus }, { status: 400 });
      return Response.json({ etat: "valide" });
    }),
  );
  etat.db = await baseEssai();
  etat.auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Les routes de Better Auth et de ses extensions (passkey, twoFactor), que le type de betterAuth() sans options ne connaît pas. */
type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Record<string, unknown> & Response>;
const api = () => (etat.auth as A).api as unknown as Record<string, Route> & Pick<A["api"], "getSession">;
const cookieDe = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
const entetes = (cookie: string) => new Headers({ cookie });

async function inscrire(): Promise<{ cookie: string; id: string }> {
  const r = await api().signUpEmail({ body: { name: "Ondine", email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true });
  return { cookie: cookieDe(r), id: ((await r.json()) as { user: { id: string } }).user.id };
}

type Marques = { forteLe?: Date | null; preuveLe?: Date | null };
const marquesDe = async (cookie: string) => ((await api().getSession({ headers: entetes(cookie) })) as { session: Marques } | null)?.session;
const forteDe = async (cookie: string) => (await marquesDe(cookie))?.forteLe ?? null;
const preuveDe = async (cookie: string) => (await marquesDe(cookie))?.preuveLe ?? null;

/** Le code du moment pour une adresse otpauth:// (ce que montrerait l'application). */
const codeDe = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();

/**
 * La double authentification posée : son adresse et ses codes de secours. Le premier code, vérifié dans la session, la
 * remplace par une neuve (Better Auth) : son cookie.
 */
async function poserDouble(cookie: string): Promise<{ cookie: string; uri: string; secours: string[] }> {
  const r = (await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })) as unknown as { totpURI: string; backupCodes: string[] };
  const v = await api().verifyTOTP({ body: { code: await codeDe(r.totpURI) }, headers: entetes(cookie), asResponse: true });
  return { cookie: cookieDe(v), uri: r.totpURI, secours: r.backupCodes };
}

/** Recule une date de la session (sa création, sa preuve) de `ms`, dans le format où la base la garde. */
async function reculer(colonne: "createdAt" | "forteLe" | "preuveLe", ms: number): Promise<void> {
  const v = (await etat.db.un<{ v: unknown }>(`SELECT "${colonne}" AS v FROM session`))?.v;
  const t = new Date(typeof v === "number" ? v : String(v)).getTime() - ms;
  await etat.db.ecrire(`UPDATE session SET "${colonne}" = ?`, typeof v === "number" ? t : new Date(t).toISOString());
}

const refusSansPreuve = { body: { code: PREUVE_ATTENDUE } };
/** Combien de fois la porte a révoqué les sessions du clone. */
const revocations = () => porte.appels.filter((a) => a.chemin === "/interne/revoquer").length;
/** Combien de fois l'activité du clone a noté une session fermée par des codes faux. */
const codesFaux = () => porte.appels.filter((a) => a.chemin === "/interne/activite" && (a.corps as { genre?: string } | undefined)?.genre === "codes_faux").length;
const echecsDe = async (jeton: string) => (await etat.db.un<{ n: unknown }>('SELECT "echecsPreuve" AS n FROM session WHERE token = ?', jeton))?.n;

describe("forte_le et la fenêtre d'une preuve", () => {
  it("forte_le : moins de 12 heures, jamais dans le futur, sous toutes ses formes", () => {
    const m = Date.UTC(2026, 10, 26, 12);
    expect(forteLe(new Date(m - 60_000), m)).toBe(m - 60_000);
    expect(forteLe(new Date(m - 60_000).toISOString(), m)).toBe(m - 60_000);
    expect(forteLe(m - FORTE_MAX_MS + 1, m)).toBe(m - FORTE_MAX_MS + 1);
    for (const v of [m - FORTE_MAX_MS, m + 1000, null, undefined, "", "pas une date"]) expect(forteLe(v, m), String(v)).toBeUndefined();
  });

  it("une preuve vaut 10 minutes", () => {
    const m = Date.UTC(2026, 10, 26, 12);
    expect(recente(m - PREUVE_MS + 1, m)).toBe(true);
    expect(recente(m - PREUVE_MS, m)).toBe(false);
    expect(recente(m + 1, m)).toBe(false);
    expect(recente(null, m)).toBe(false);
  });

  it("le refus du plancher se reconnaît au texte de la porte", () => {
    expect(estRefusSansPreuve("preuve d'identité attendue : confirmez avec votre clé d'accès, puis validez de nouveau")).toBe(true);
    expect(estRefusSansPreuve("proposition déjà expirée")).toBe(false);
  });

  it("une clé d'accès sert sur les deux adresses de la console : leur domaine commun", () => {
    expect(rpIdDe({ BETTER_AUTH_URL: "https://console.megga.ai", APP_URL: "https://app.megga.ai" })).toBe("megga.ai");
    expect(rpIdDe({ BETTER_AUTH_URL: "https://console.megga.ai" })).toBe("console.megga.ai");
    // Jamais un seul label (« ai », « localhost ») : l'adresse de l'espace client, alors.
    expect(rpIdDe({ BETTER_AUTH_URL: "http://localhost:3311", APP_URL: "http://app.localhost:3311" })).toBe("app.localhost");
    expect(rpIdDe({ BETTER_AUTH_URL: "https://console.megga.ai", APP_URL: "https://app.autre.ai" })).toBe("app.autre.ai");
    expect(rpIdDe({ PASSKEY_RP_ID: "megga.ai", BETTER_AUTH_URL: "https://x.y.z" })).toBe("megga.ai");
    expect(rpIdDe({})).toBeUndefined();
  });
});

describe("la session forte, dans Better Auth", () => {
  it("le mot de passe seul ne la marque pas ; un bon code la marque, un mauvais non", async () => {
    const inscrit = await inscrire();
    expect(await forteDe(inscrit.cookie)).toBeNull();
    expect(await preuveDe(inscrit.cookie)).toBeNull();
    // Poser la double authentification : le premier code vérifié ouvre une session neuve, forte et prouvée.
    const { cookie, uri } = await poserDouble(inscrit.cookie);
    expect(await forteDe(cookie)).toBeInstanceOf(Date);
    expect(await preuveDe(cookie)).toBeInstanceOf(Date);
    // Dans la session ouverte : un mauvais code ne la marque pas, un bon la marque à cette heure-là.
    await etat.db.ecrire('UPDATE session SET "forteLe" = NULL, "preuveLe" = NULL');
    await expect(api().verifyTOTP({ body: { code: "000000" }, headers: entetes(cookie) })).rejects.toThrow();
    expect(await forteDe(cookie)).toBeNull();
    expect(await preuveDe(cookie)).toBeNull();
    const avant = Date.now();
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(cookie) });
    expect((await forteDe(cookie))!.getTime()).toBeGreaterThanOrEqual(avant - 1000);
    expect((await preuveDe(cookie))!.getTime()).toBeGreaterThanOrEqual(avant - 1000);
  });

  it("un code de secours dans une session ouverte prouve l'identité, jamais la session forte", async () => {
    const { cookie, secours } = await poserDouble((await inscrire()).cookie);
    await etat.db.ecrire('UPDATE session SET "forteLe" = NULL, "preuveLe" = NULL');
    const h = entetes(cookie);
    await expect(api().generatePasskeyRegistrationOptions({ headers: h })).rejects.toMatchObject(refusSansPreuve);
    await api().verifyBackupCode({ body: { code: secours[0] }, headers: h });
    expect(await preuveDe(cookie)).toBeInstanceOf(Date);
    expect(await forteDe(cookie)).toBeNull();
    // Il ouvre les gestes sur les facteurs : poser une nouvelle clé, après un téléphone perdu.
    await expect(api().generatePasskeyRegistrationOptions({ headers: h })).resolves.toHaveProperty("challenge");
  });

  it("cinq mauvais codes d'affilée dans une session ouverte la ferment, avec les sessions de la porte", async () => {
    const inscrit = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", inscrit.id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), inscrit.id);
    const { cookie, uri } = await poserDouble(inscrit.cookie);
    const mauvais = () => expect(api().verifyTOTP({ body: { code: "000000" }, headers: entetes(cookie) })).rejects.toThrow();
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) await mauvais();
    // Un bon code remet le compte à zéro.
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(cookie) });
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) await mauvais();
    expect(await api().getSession({ headers: entetes(cookie) })).not.toBeNull();
    expect(revocations()).toBe(0);
    await mauvais();
    expect(await api().getSession({ headers: entetes(cookie) })).toBeNull();
    expect(revocations()).toBe(1);
  });

  it("cinq mauvais codes donnés ensemble dans une session ouverte la ferment aussi", async () => {
    const inscrit = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", inscrit.id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), inscrit.id);
    const { cookie } = await poserDouble(inscrit.cookie);
    await Promise.all(Array.from({ length: ECHECS_PREUVE_MAX * 2 }, () => api().verifyTOTP({ body: { code: "000000" }, headers: entetes(cookie) }).catch(() => null)));
    expect(await api().getSession({ headers: entetes(cookie) })).toBeNull();
    expect(revocations()).toBe(1);
    expect(porte.appels.filter((a) => a.chemin === "/interne/activite" && (a.corps as { genre?: string } | undefined)?.genre === "codes_faux")).toHaveLength(1);
  });

  it("au-delà de cinq essais en cours dans une session ouverte, un code n'est plus vérifié, même bon, et la session se ferme", async () => {
    const inscrit = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", inscrit.id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), inscrit.id);
    const { cookie, uri } = await poserDouble(inscrit.cookie);
    const jeton = (await api().getSession({ headers: entetes(cookie) }))!.session.token;
    // Quatre essais en cours : le cinquième se vérifie encore, et un bon code remet le compte à zéro.
    await etat.db.ecrire('UPDATE session SET "echecsPreuve" = ? WHERE token = ?', ECHECS_PREUVE_MAX - 1, jeton);
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(cookie) });
    expect(Number(await echecsDe(jeton))).toBe(0);
    // Cinq essais réservés dont les requêtes sont mortes (base en panne, Worker coupé) : le bon code n'est pas vérifié, la
    // session ne se marque pas, elle se ferme, avec les sessions de la porte, révoquées et notées une fois.
    await etat.db.ecrire('UPDATE session SET "echecsPreuve" = ?, "forteLe" = NULL, "preuveLe" = NULL WHERE token = ?', ECHECS_PREUVE_MAX, jeton);
    await expect(api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: entetes(cookie) })).rejects.toMatchObject({ statusCode: 401, body: { code: ESSAIS_EPUISES } });
    expect(await echecsDe(jeton)).toBeUndefined();
    expect(await api().getSession({ headers: entetes(cookie) })).toBeNull();
    expect([revocations(), codesFaux()]).toEqual([1, 1]);
  });

  it("une fermeture prise dont l'effacement a échoué (le compte à six, la session vivante) : le code suivant la ferme, notée une fois", async () => {
    const inscrit = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", inscrit.id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), inscrit.id);
    const { cookie, secours } = await poserDouble(inscrit.cookie);
    const jeton = (await api().getSession({ headers: entetes(cookie) }))!.session.token;
    await etat.db.ecrire('UPDATE session SET "echecsPreuve" = ? WHERE token = ?', ECHECS_PREUVE_MAX + 1, jeton);
    // Plusieurs codes ensemble, un bon code de secours parmi eux : aucun n'est vérifié, une seule requête note la fermeture.
    const r = await Promise.allSettled([
      api().verifyBackupCode({ body: { code: secours[0] }, headers: entetes(cookie) }),
      ...Array.from({ length: 3 }, () => api().verifyTOTP({ body: { code: "000000" }, headers: entetes(cookie) })),
    ]);
    expect(r.every((x) => x.status === "rejected")).toBe(true);
    expect(await api().getSession({ headers: entetes(cookie) })).toBeNull();
    expect([revocations(), codesFaux()]).toEqual([1, 1]);
  });

  it("une connexion par mot de passe puis code ouvre une session forte ; par code de secours, prouvée seulement", async () => {
    const { uri, secours } = await poserDouble((await inscrire()).cookie);
    for (const code of [() => codeDe(uri), async () => secours[0]]) {
      const r = await api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, asResponse: true });
      expect(((await r.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(true);
      const etape = cookieDe(r);
      expect(await forteDe(etape)).toBeNull();
      const valeur = await code();
      const fin =
        valeur.length === 6 && /^\d+$/.test(valeur)
          ? await api().verifyTOTP({ body: { code: valeur }, headers: entetes(etape), asResponse: true })
          : await api().verifyBackupCode({ body: { code: valeur }, headers: entetes(etape), asResponse: true });
      expect(fin.status).toBe(200);
      expect(await preuveDe(cookieDe(fin))).toBeInstanceOf(Date);
      if (valeur === secours[0]) expect(await forteDe(cookieDe(fin))).toBeNull();
      else expect(await forteDe(cookieDe(fin))).toBeInstanceOf(Date);
    }
  });

  it("un compte sans facteur fort pose sa première clé dans les 10 minutes de sa connexion", async () => {
    const { cookie } = await inscrire();
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).resolves.toHaveProperty("challenge");
    await reculer("createdAt", PREUVE_MS + 60_000);
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).rejects.toMatchObject(refusSansPreuve);
    // La double authentification redemande le mot de passe : elle se pose toujours.
    await expect(api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie) })).resolves.toHaveProperty("totpURI");
  });

  it("un compte qui a un facteur fort redonne sa preuve pour ajouter, montrer ou retirer une clé ou un code", async () => {
    const inscrit = await inscrire();
    const id = inscrit.id;
    const { cookie, uri } = await poserDouble(inscrit.cookie);
    await expect(api().generatePasskeyRegistrationOptions({ headers: entetes(cookie) })).resolves.toHaveProperty("challenge");
    await reculer("forteLe", PREUVE_MS + 60_000);
    // La preuve d'identité, plus vieille aussi : la forte seule ne suffisait pas à refuser.
    await reculer("preuveLe", PREUVE_MS + 60_000);
    const h = entetes(cookie);
    await expect(api().generatePasskeyRegistrationOptions({ headers: h })).rejects.toMatchObject(refusSansPreuve);
    await expect(api().disableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: h })).rejects.toMatchObject(refusSansPreuve);
    await expect(api().generateBackupCodes({ body: { password: MOT_DE_PASSE }, headers: h })).rejects.toMatchObject(refusSansPreuve);
    await expect(api().getTOTPURI({ body: { password: MOT_DE_PASSE }, headers: h })).rejects.toMatchObject(refusSansPreuve);
    // Une clé posée par un autre appareil : la retirer attend la preuve aussi.
    await etat.db.ecrire(
      'INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      "cle1", "Safari sur iOS", "cle-publique", id, "credential-1", 0, "multiDevice", true, new Date().toISOString(),
    );
    await expect(api().deletePasskey({ body: { id: "cle1" }, headers: h })).rejects.toMatchObject(refusSansPreuve);
    // Le code, redonné dans la session : tout repasse.
    await api().verifyTOTP({ body: { code: await codeDe(uri) }, headers: h });
    await expect(api().deletePasskey({ body: { id: "cle1" }, headers: h })).resolves.toBeTruthy();
    await expect(api().disableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: h })).resolves.toBeTruthy();
  });
});

describe("l'appareil de confiance de Better Auth", () => {
  /** Le mot de passe donné : l'étape du code (twoFactorRedirect), ou la session ouverte sans code. */
  const motDePasse = async (cookie = "") => {
    const r = await api().signInEmail({ body: { email: "ondine@exemple.fr", password: MOT_DE_PASSE }, headers: entetes(cookie), asResponse: true });
    return { r, code: ((await r.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect === true };
  };
  const temoinConfiance = (r: Response) => r.headers.getSetCookie().some((c) => /trust_device=[^;]/.test(c));

  it("un code donné avec trustDevice est refusé, sans témoin ; le mot de passe seul redemande toujours le code", async () => {
    const { uri, secours } = await poserDouble((await inscrire()).cookie);
    for (const donner of [
      async (h: Headers) => api().verifyTOTP({ body: { code: await codeDe(uri), trustDevice: true }, headers: h, asResponse: true }),
      async (h: Headers) => api().verifyBackupCode({ body: { code: secours[0], trustDevice: true }, headers: h, asResponse: true }),
    ]) {
      const { r, code } = await motDePasse();
      expect(code).toBe(true);
      // Refusé avant tout (le crochet before) : aucune session, aucun témoin.
      const fin = await donner(entetes(cookieDe(r))).catch((e: unknown) => e);
      expect(fin).toMatchObject({ statusCode: 400, body: { code: APPAREIL_DE_CONFIANCE } });
      // Le navigateur garde ce qu'il a reçu : le mot de passe seul demande encore le code.
      expect((await motDePasse(cookieDe(r))).code).toBe(true);
    }
  });

  it("un témoin d'appareil de confiance posé avant (signé, en base) n'ouvre plus la session par le mot de passe seul", async () => {
    const inscrit = await inscrire();
    await poserDouble(inscrit.cookie);
    // Ce que Better Auth 1.7.25 pose pour trustDevice (two-factor/verify-two-factor) : la ligne de verification et le témoin signé.
    const contexte = (await (etat.auth as A).$context) as unknown as {
      internalAdapter: { createVerificationValue: (v: { value: string; identifier: string; expiresAt: Date }) => Promise<unknown> };
      createAuthCookie: (nom: string) => { name: string };
    };
    const identifiant = "trust-device-essai0123456789abcdefghijklmnopq";
    await contexte.internalAdapter.createVerificationValue({ value: inscrit.id, identifier: identifiant, expiresAt: new Date(Date.now() + 86_400_000) });
    const valeur = `${await createHMAC("SHA-256", "base64urlnopad").sign(SECRET, `${inscrit.id}!${identifiant}`)}!${identifiant}`;
    const signe = encodeURIComponent(`${valeur}.${createHmac("sha256", SECRET).update(valeur).digest("base64")}`);
    const { r, code } = await motDePasse(`${contexte.createAuthCookie("trust_device").name}=${signe}`);
    expect(code).toBe(true);
    expect(temoinConfiance(r)).toBe(false);
  });
});

describe("forte_le, dit à la porte du clone", () => {
  it("la session ordinaire reste gardée ; la preuve part dans une session à part, jamais gardée", async () => {
    await auClone("t1", "/a-valider");
    expect(porte.sessions).toEqual([{ titulaire: "t1" }]);
    const f = Date.now() - 60_000;
    await auCloneFort("t1", f, "/a-valider/3", { decision: "oui" });
    // Un renouvellement de la session ordinaire (ce n'est pas une connexion), avec l'heure de la preuve.
    expect(porte.sessions[1]).toEqual({ titulaire: "t1", session: expect.stringMatching(/\.ordinaire-1$/), forte_le: f });
    expect(porte.appels.at(-1)).toEqual({ chemin: "/a-valider/3", jeton: `forte-${f}-2`, corps: { decision: "oui" } });
    // L'appel suivant, sans preuve, garde la session ordinaire : il n'hérite jamais de la forte.
    await auClone("t1", "/a-valider");
    expect(porte.sessions).toHaveLength(2);
    expect(porte.appels.at(-1)!.jeton).toMatch(/^ordinaire-/);
    // Sans heure, rien de plus.
    await auCloneFort("t1", undefined, "/a-valider/4", { decision: "oui" });
    expect(porte.sessions).toHaveLength(2);
  });

  const ecrit = (cookie: string, corps: unknown) =>
    valider(new Request("http://localhost/api/clone/a-valider", { method: "POST", headers: { origin: "http://localhost", cookie, "content-type": "application/json" }, body: JSON.stringify(corps) }));

  it("la validation d'une proposition dit l'heure de la preuve de la session, si elle a moins de 12 heures", async () => {
    const { cookie, id } = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), id);
    // Le mot de passe seul : pas de forte_le.
    expect((await ecrit(cookie, { geste: "oui", id: 7 })).status).toBe(200);
    expect(porte.sessions.some((s) => "forte_le" in s)).toBe(false);
    // Le code donné : forte_le, l'heure exacte de la session.
    const { cookie: forte } = await poserDouble(cookie);
    oublierSessions();
    porte.sessions.length = 0;
    expect((await ecrit(forte, { geste: "oui", id: 7 })).status).toBe(200);
    const f = (await forteDe(forte))!.getTime();
    expect(porte.sessions.at(-1)).toMatchObject({ titulaire: "t1", forte_le: f });
    // Plus de 12 heures : plus rien n'est dit.
    await reculer("forteLe", FORTE_MAX_MS + 60_000);
    porte.sessions.length = 0;
    await ecrit(forte, { geste: "oui", id: 7 });
    expect(porte.sessions.some((s) => "forte_le" in s)).toBe(false);
  });

  it("un onglet resté sur un autre compte n'agit jamais sur les cartes de la session (l'en-tête du compte)", async () => {
    const { cookie, id } = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
    const avec = (compte: string) =>
      valider(new Request("http://localhost/api/clone/a-valider", { method: "POST", headers: { origin: "http://localhost", cookie, "content-type": "application/json", "x-megga-compte": compte }, body: JSON.stringify({ geste: "oui", id: 7 }) }));
    porte.appels.length = 0;
    expect((await avec("un-autre-compte")).status).toBe(401);
    expect(porte.appels).toEqual([]);
    expect((await avec(id)).status).toBe(200);
  });

  it("un compte sans clé ni application : la porte reçoit l'heure du code par e-mail, jamais une ancienne forte", async () => {
    const { cookie, id } = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
    // Une forte récente, d'une clé retirée depuis, et pas de code par e-mail : rien n'est dit.
    await etat.db.ecrire('UPDATE session SET "forteLe" = ?, "courrielLe" = NULL WHERE "userId" = ?', new Date().toISOString(), id);
    oublierSessions();
    porte.sessions.length = 0;
    expect((await ecrit(cookie, { geste: "oui", id: 7 })).status).toBe(200);
    expect(porte.sessions.some((s) => "forte_le" in s)).toBe(false);
    // Le code donné : son heure.
    const le = new Date(Date.now() - 60_000);
    await etat.db.ecrire('UPDATE session SET "courrielLe" = ? WHERE "userId" = ?', le.toISOString(), id);
    oublierSessions();
    porte.sessions.length = 0;
    expect((await ecrit(cookie, { geste: "oui", id: 7 })).status).toBe(200);
    expect(porte.sessions.at(-1)).toMatchObject({ titulaire: "t1", forte_le: le.getTime() });
  });

  it("une session prouvée par un code de secours ne dit jamais forte_le à la porte", async () => {
    const inscrit = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", inscrit.id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), inscrit.id);
    const { cookie, secours } = await poserDouble(inscrit.cookie);
    await etat.db.ecrire('UPDATE session SET "forteLe" = NULL, "preuveLe" = NULL');
    await api().verifyBackupCode({ body: { code: secours[0] }, headers: entetes(cookie) });
    oublierSessions();
    porte.sessions.length = 0;
    expect((await ecrit(cookie, { geste: "oui", id: 7 })).status).toBe(200);
    expect(porte.sessions.some((s) => "forte_le" in s)).toBe(false);
  });

  it("le refus du plancher devient une demande de preuve que l'écran reconnaît", async () => {
    const { cookie, id } = await inscrire();
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
    await etat.db.ecrire('UPDATE session SET "preuveLe" = ? WHERE "userId" = ?', new Date().toISOString(), id);
    porte.refus = "preuve d'identité attendue : confirmez votre identité";
    const r = await ecrit(cookie, { geste: "oui", id: 7 });
    expect(r.status).toBe(403);
    // Avec les facteurs lus à l'instant : la fenêtre propose ce que le compte a vraiment (ici, ni clé ni application).
    expect(await r.json()).toEqual({ erreur: TC.preuvePlancher, preuve: true, facteurs: { cle: false, code: false } });
    // Un autre refus garde son sens.
    porte.refus = "proposition déjà expirée";
    expect(await (await ecrit(cookie, { geste: "oui", id: 7 })).json()).toEqual({ erreur: TC.expiree });
  });
});
