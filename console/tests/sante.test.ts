import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// /api/sante : ce que le Worker attend avant de transmettre. Sans session, sans base : Neon n'a pas à se réveiller pour
// dire que le conteneur est prêt. Une base touchée ferait échouer l'essai.
vi.mock("@/lib/base", () => {
  const interdit = () => {
    throw new Error("/api/sante ne touche pas à la base");
  };
  return { donnees: interdit, pret: interdit, preparer: interdit, cheminBase: interdit };
});
vi.mock("@/lib/donnees/base", () => ({
  ouvrirBase: () => {
    throw new Error("/api/sante ne touche pas à la base");
  },
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const nettoyer: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const f of nettoyer.splice(0)) await f();
});

describe("GET /api/sante", () => {
  it("dit que la console tourne, avec la révision de l'image, sans base ouverte", async () => {
    vi.stubEnv("CONSOLE_REVISION", "abc");
    const { GET } = await import("@/app/api/sante/route");
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, revision: "abc" });
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("rend une révision nulle quand l'image n'en a pas", async () => {
    vi.stubEnv("CONSOLE_REVISION", undefined);
    const { GET } = await import("@/app/api/sante/route");
    expect(await (await GET()).json()).toEqual({ ok: true, revision: null });
  });

  it("Neon retiré : une adresse Postgres restée posée en production est un refus, au format que lit la porte", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CONSOLE_IMAGE", "1");
    vi.stubEnv("CONSOLE_BASE_URL", "postgres://role@hote.invalid/console");
    vi.stubEnv("MEGGA_RECOPIE", undefined);
    vi.stubEnv("CONSOLE_REVISION", "abc");
    const { GET } = await import("@/app/api/sante/route");
    const r = await GET();
    expect(r.status).toBe(503);
    const corps = await r.json();
    expect(corps).toMatchObject({ ok: false, etat: "refus", revision: "abc" });
    expect(corps.raison).toMatch(/Neon est retiré/);
    expect(JSON.stringify(corps)).not.toMatch(/hote\.invalid/);
  });

  it("refuse, au format que lit la porte, une production sur un SQLite que rien ne recopie", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CONSOLE_IMAGE", "1");
    vi.stubEnv("CONSOLE_BASE_URL", undefined);
    vi.stubEnv("CONSOLE_BASE", undefined);
    vi.stubEnv("MEGGA_RECOPIE", undefined);
    vi.stubEnv("CONSOLE_REVISION", "abc");
    const { GET } = await import("@/app/api/sante/route");
    const r = await GET();
    expect(r.status).toBe(503);
    const corps = await r.json();
    expect(corps).toMatchObject({ ok: false, etat: "refus", revision: "abc" });
    expect(corps.raison).toMatch(/SQLite en production sans recopie/);
  });

  it("sous l'option B : l'écart de recopie lu sur la socket de contrôle de Litestream, pour l'objet seul (le jeton interne)", async () => {
    const d = mkdtempSync(join(tmpdir(), "console-sante-"));
    nettoyer.push(() => rmSync(d, { recursive: true, force: true }));
    const socket = join(d, "ls.sock");
    let appels = 0;
    const s: Server = createServer((req, res) => {
      appels++;
      req.resume();
      req.on("end", () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "no_change", path: join(d, "base.db"), txid: 5, replicated_txid: 5 }));
      });
    });
    await new Promise<void>((ok) => s.listen(socket, ok));
    nettoyer.push(() => new Promise<void>((ok) => s.close(() => ok())));
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CONSOLE_IMAGE", "1");
    vi.stubEnv("CONSOLE_BASE_URL", undefined);
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("CONSOLE_BASE", join(d, "base.db"));
    vi.stubEnv("MEGGA_LITESTREAM_SOCKET", socket);
    vi.stubEnv("CONSOLE_REVISION", "abc");
    vi.stubEnv("INTERNE_TOKEN", "f".repeat(64));
    const { GET } = await import("@/app/api/sante/route");
    const avec = (jeton: string | null) => new Request("http://container/api/sante", { headers: jeton === null ? {} : { "x-megga-interne": jeton } });
    // Depuis Internet (sans le jeton, ou avec un autre) : que la console tourne ; Litestream n'est pas appelé.
    for (const jeton of [null, "a".repeat(64), "court"]) expect(await (await GET(avec(jeton))).json()).toEqual({ ok: true, revision: "abc" });
    expect(await (await GET()).json()).toEqual({ ok: true, revision: "abc" });
    expect(appels).toBe(0);
    // L'objet de la console, avec le jeton interne : l'écart de recopie.
    let r = await GET(avec("f".repeat(64)));
    expect(r.status).toBe(200);
    // Avec lui, le relevé des confirmations de D3 (des nombres par jour, sous un identifiant tiré au hasard) : la veille de
    // l'objet le cumule, le journal des conteneurs n'arrivant pas chez Cloudflare.
    const releve = { instance: expect.stringMatching(/^[0-9a-f-]{36}$/), jours: [] };
    expect(await r.json()).toEqual({ ok: true, revision: "abc", base: { txid: 5, txid_recopie: 5, ecart_txid: 0, ecart_s: 0 }, confirmations: releve });
    expect(appels).toBe(1);
    // La socket muette : la console sert quand même, l'erreur est dite (son code, jamais un chemin).
    vi.stubEnv("MEGGA_LITESTREAM_SOCKET", join(d, "absente.sock"));
    r = await GET(avec("f".repeat(64)));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, revision: "abc", base: { erreur: "ENOENT" }, confirmations: releve });
  });

  it("n'importe ni la base ni l'authentification ; l'état de la recopie, sans moteur", () => {
    const code = readFileSync(join(__dirname, "../src/app/api/sante/route.ts"), "utf8");
    expect(code).not.toMatch(/@\/lib\/(base|auth)\b/);
    expect([...code.matchAll(/@\/lib\/donnees\/(\w+)/g)].map((m) => m[1])).toEqual(["recopie"]);
    const recopie = readFileSync(join(__dirname, "../src/lib/donnees/recopie.ts"), "utf8");
    expect([...recopie.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1])).toEqual(["node:http"]);
  });
});
