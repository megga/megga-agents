import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ECHECS_PREUVE_MAX, optionsAuth } from "@/lib/auth";
import type { Base } from "@/lib/donnees/base";
import { baseEssai } from "./admin/aides";

// D3 par le vrai Better Auth de la console (optionsAuth, l'extension recopie-confirmee comprise), sous l'option B : une
// inscription et une connexion ne demandent rien à Litestream ; déconnecter les autres appareils est confirmé par la
// recopie après l'écriture et après le crochet de la console (la porte du clone), avant la réponse ; une recopie en retard
// fait répondre 503 (RECOPIE_NON_CONFIRMEE), le geste écrit mais pas acquitté. La double authentification : son activation
// confirmée, et le code suivant aussi après un 503 ; jamais une connexion ni une preuve par le code. Une fausse socket de
// contrôle de Litestream ; la vraie est essayée par amorce/test/confirmation.test.mjs.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const COURRIEL = "ondine@exemple.fr";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, ordre: [] as string[] }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));

type A = ReturnType<typeof betterAuth>;
type Route = (o: { body?: unknown; headers?: Headers; asResponse?: boolean }) => Promise<Response>;
let auth: unknown;
const api = () => (auth as A).api as unknown as Record<string, Route>;
const dossiers: string[] = [];
const serveurs: Server[] = [];

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("CLONE_URL", "");
  etat.ordre.length = 0;
  etat.db = await baseEssai();
  auth = betterAuth({ ...optionsAuth(etat.db, { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET }), secret: SECRET });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  const ouverts = serveurs.splice(0);
  for (const s of ouverts) s.closeAllConnections?.();
  await Promise.all(ouverts.map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

const sessions = async () => Number((await etat.db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM session"))?.n);

/** La fausse socket de Litestream, posée sous l'option B : elle note, à chaque /sync, le nombre de sessions dans la base. */
async function optionB(recopie: number | (() => number)): Promise<{ vus: { chemin: unknown; sessions: number }[] }> {
  const d = mkdtempSync(join(tmpdir(), "console-recopie-auth-"));
  dossiers.push(d);
  const socket = join(d, "ls.sock");
  const vus: { chemin: unknown; sessions: number }[] = [];
  const s = createServer((req, res) => {
    let t = "";
    req.on("data", (m) => (t += String(m)));
    req.on("end", () => {
      void sessions().then((n) => {
        vus.push({ chemin: (JSON.parse(t || "{}") as { path?: unknown }).path, sessions: n });
        etat.ordre.push("recopie");
        const r = typeof recopie === "function" ? recopie() : recopie;
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "synced", txid: 7, replicated_txid: r }));
      });
    });
  });
  await new Promise<void>((ok) => s.listen(socket, ok));
  serveurs.push(s);
  vi.stubEnv("MEGGA_RECOPIE", "1");
  vi.stubEnv("CONSOLE_BASE", "/data/base.db");
  vi.stubEnv("MEGGA_LITESTREAM_SOCKET", socket);
  return { vus };
}

const cookieDe = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
const entetes = (cookie: string) => new Headers({ cookie, "user-agent": "Mozilla/5.0 (Macintosh) Chrome/131.0" });

/** Un compte, ouvert sur deux appareils : les témoins des deux sessions. */
async function deuxAppareils(): Promise<[string, string]> {
  const r = await api().signUpEmail({ body: { name: "Ondine", email: COURRIEL, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true });
  expect(r.status).toBe(200);
  const autre = await api().signInEmail({ body: { email: COURRIEL, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true });
  expect(autre.status).toBe(200);
  return [cookieDe(r), cookieDe(autre)];
}

describe("la recopie confirmée, par le vrai Better Auth de la console", () => {
  it("une inscription et une connexion : rien n'est demandé à Litestream", async () => {
    const s = await optionB(7);
    await deuxAppareils();
    expect(s.vus).toEqual([]);
    expect(await sessions()).toBe(2);
  });

  it("déconnecter les autres appareils : confirmé une fois, après l'écriture, avant la réponse", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const s = await optionB(7);
    const [ici] = await deuxAppareils();
    const r = await api().revokeOtherSessions({ headers: entetes(ici), asResponse: true });
    expect(r.status).toBe(200);
    expect(s.vus).toEqual([{ chemin: "/data/base.db", sessions: 1 }]);
  });

  it("une recopie en retard : 503 RECOPIE_NON_CONFIRMEE ; le geste est écrit, pas acquitté", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await optionB(6);
    const [ici] = await deuxAppareils();
    const r = await api().revokeOtherSessions({ headers: entetes(ici), asResponse: true });
    expect(r.status).toBe(503);
    expect(((await r.json()) as { code?: unknown }).code).toBe("RECOPIE_NON_CONFIRMEE");
    expect(s.vus).toHaveLength(1);
    expect(await sessions()).toBe(1);
  });
});

// Le code du moment : Better Auth l'accepte de nouveau dans sa fenêtre, une preuve comme une activation.
const codeDe = (uri: string) => createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();

describe("la double authentification et le crochet de la console, par le vrai Better Auth", () => {
  /** Un compte, sa session, la double authentification posée (en attente du premier code) : le témoin et l'adresse TOTP. */
  async function enAttenteDuPremierCode(): Promise<{ cookie: string; uri: string }> {
    const r = await api().signUpEmail({ body: { name: "Ondine", email: COURRIEL, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true });
    const cookie = cookieDe(r);
    const e = await api().enableTwoFactor({ body: { password: MOT_DE_PASSE }, headers: entetes(cookie), asResponse: true });
    expect(e.status).toBe(200);
    return { cookie, uri: ((await e.json()) as { totpURI: string }).totpURI };
  }
  const code = (cookie: string, c: string) => api().verifyTOTP({ body: { code: c }, headers: entetes(cookie), asResponse: true });

  it("l'activation est confirmée ; une preuve par le code ensuite ne l'est pas ; une connexion par le code non plus", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const s = await optionB(7);
    const { cookie, uri } = await enAttenteDuPremierCode();
    const avant = s.vus.length; // /two-factor/enable, confirmé
    const a = await code(cookie, await codeDe(uri));
    expect(a.status).toBe(200);
    expect(s.vus.length).toBe(avant + 1);
    const ouverte = cookieDe(a);
    expect((await code(ouverte, await codeDe(uri))).status).toBe(200); // une preuve, dans la session ouverte
    expect(s.vus.length).toBe(avant + 1);
    // Une connexion : le mot de passe, puis le code (le témoin two_factor) ; jamais confirmée.
    const c = await api().signInEmail({ body: { email: COURRIEL, password: MOT_DE_PASSE }, headers: entetes(""), asResponse: true });
    const fin = await code(cookieDe(c), await codeDe(uri));
    expect(fin.status).toBe(200);
    expect(s.vus.length).toBe(avant + 1);
  });

  it("une activation refusée (503) : le code suivant, même sans session neuve, est confirmé avant d'être acquitté", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let recopie = 7;
    const s = await optionB(() => recopie);
    const { cookie, uri } = await enAttenteDuPremierCode();
    recopie = 6; // la recopie prend du retard
    const a = await code(cookie, await codeDe(uri));
    expect(a.status).toBe(503);
    const n = s.vus.length;
    // Toujours en retard : le code suivant est refusé aussi, jamais annoncé réussi.
    const apres = cookieDe(a) || cookie;
    expect((await code(apres, await codeDe(uri))).status).toBe(503);
    expect(s.vus.length).toBe(n + 1);
    recopie = 7; // la recopie revenue : le code suivant est confirmé, puis acquitté
    expect((await code(apres, await codeDe(uri))).status).toBe(200);
    expect(s.vus.length).toBe(n + 2);
    // Confirmée une fois : les preuves d'après ne le sont plus.
    expect((await code(apres, await codeDe(uri))).status).toBe(200);
    expect(s.vus.length).toBe(n + 2);
  });

  // Point 7 de la section 7 du lot 4 (décidé par Julien le 01.12.2026) : la session que la console ferme elle-même après cinq
  // mauvais codes d'affilée est une révocation ; elle est confirmée par la recopie, après la fermeture. Un mauvais code, lui,
  // ne l'est jamais.
  async function sessionOuverteAvecLeCode(): Promise<{ ouverte: string; uri: string }> {
    const { cookie, uri } = await enAttenteDuPremierCode();
    const a = await code(cookie, await codeDe(uri)); // l'activation, confirmée
    expect(a.status).toBe(200);
    return { ouverte: cookieDe(a), uri };
  }

  it("cinq mauvais codes ferment la session : la fermeture est confirmée une fois, après elle ; les mauvais codes d'avant, jamais", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const s = await optionB(7);
    const { ouverte } = await sessionOuverteAvecLeCode();
    const avant = s.vus.length;
    const ouvertes = await sessions();
    const refus: number[] = [];
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) refus.push((await code(ouverte, "000000")).status);
    expect(s.vus.length).toBe(avant);
    expect(await sessions()).toBe(ouvertes);
    const fin = await code(ouverte, "000000");
    // La réponse reste celle d'un mauvais code ; la fermeture n'est acquittée qu'une fois recopiée.
    expect(fin.status).toBe(refus[0]);
    expect(fin.status).not.toBe(503);
    expect(s.vus.slice(avant)).toEqual([{ chemin: "/data/base.db", sessions: ouvertes - 1 }]);
    expect(await sessions()).toBe(ouvertes - 1);
    expect(await api().getSession({ headers: entetes(ouverte) })).toBeNull();
  });

  // Un vrai 503, pas le 401 du mauvais code (lib/recopie-confirmee.ts, fermetureConfirmee) : l'écran lit un 401 comme
  // « session fermée » (components/compte/preuve.tsx), ce qui acquitterait la fermeture.
  it("cinq mauvais codes, la recopie en retard : 503 RECOPIE_NON_CONFIRMEE, la session fermée quand même, jamais acquittée", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const erreurs = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let recopie = 7;
    const s = await optionB(() => recopie);
    const { ouverte } = await sessionOuverteAvecLeCode();
    for (let i = 0; i < ECHECS_PREUVE_MAX - 1; i++) expect((await code(ouverte, "000000")).status).not.toBe(503);
    recopie = 6;
    const avant = s.vus.length;
    const fin = await code(ouverte, "000000");
    expect(fin.status).toBe(503);
    expect(((await fin.json()) as { code?: unknown }).code).toBe("RECOPIE_NON_CONFIRMEE");
    expect(s.vus.length).toBe(avant + 1);
    expect(await api().getSession({ headers: entetes(ouverte) })).toBeNull();
    expect(erreurs.mock.calls.map((c) => String(c[0]))).toContainEqual(expect.stringContaining('"chemin":"/two-factor/verify-totp"'));
  });

  it("la confirmation passe après le crochet de la console : la révocation à la porte du clone d'abord", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        etat.ordre.push(`porte ${new URL(url).pathname}`);
        return Response.json({ ok: true });
      }),
    );
    try {
      const s = await optionB(7);
      const [ici] = await deuxAppareils();
      const id = ((await api().getSession({ headers: entetes(ici) })) as unknown as { user: { id: string } }).user.id;
      await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, 't1', 'europe', 'x')", id);
      etat.ordre.length = 0;
      expect((await api().revokeOtherSessions({ headers: entetes(ici), asResponse: true })).status).toBe(200);
      expect(s.vus).toHaveLength(1);
      expect(etat.ordre.at(-1)).toBe("recopie");
      expect(etat.ordre.filter((x) => x.startsWith("porte"))).not.toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
