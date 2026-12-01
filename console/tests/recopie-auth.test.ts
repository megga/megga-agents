import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { optionsAuth } from "@/lib/auth";
import type { Base } from "@/lib/donnees/base";
import { baseEssai } from "./admin/aides";

// D3 par le vrai Better Auth de la console (optionsAuth, l'extension recopie-confirmee comprise), sous l'option B : une
// inscription et une connexion ne demandent rien à Litestream ; déconnecter les autres appareils est confirmé par la
// recopie après l'écriture, avant la réponse ; une recopie en retard fait répondre 503 (RECOPIE_NON_CONFIRMEE), le geste
// écrit mais pas acquitté. Une fausse socket de contrôle de Litestream ; la vraie est essayée par amorce/test/confirmation.test.mjs.

const SECRET = "secret-des-essais-de-la-console-assez-long";
const COURRIEL = "ondine@exemple.fr";
const MOT_DE_PASSE = "un-bon-mot-de-passe";
const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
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
async function optionB(recopie: number): Promise<{ vus: { chemin: unknown; sessions: number }[] }> {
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
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "synced", txid: 7, replicated_txid: recopie }));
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
