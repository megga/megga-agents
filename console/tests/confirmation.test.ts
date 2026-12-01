import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirme, confirmer, inscrireEffacement, RecopieNonConfirmee, RegistreInjoignable } from "@/lib/donnees/recopie";
import { aConfirmer, CHEMINS_CONFIRMES_EN_PLUS } from "@/lib/recopie-confirmee";
import { optionsAuth } from "@/lib/auth";
import { baseEssai } from "./admin/aides";

// D3 et D6 dans la console (phase 6 de la base, lot 4) : la confirmation par la recopie (POST /sync avec wait sur la socket
// de contrôle de Litestream, ici une fausse socket aux réponses de Litestream 0.5.18), le chemin du registre d'effacements,
// et le choix des gestes que l'extension de Better Auth confirme.

const dossiers: string[] = [];
const serveurs: Server[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  const ouverts = serveurs.splice(0);
  for (const s of ouverts) s.closeAllConnections?.();
  await Promise.all(ouverts.map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

const lire = (req: IncomingMessage) =>
  new Promise<string>((ok) => {
    let t = "";
    req.on("data", (m) => (t += String(m)));
    req.on("end", () => ok(t));
  });

/** Une fausse socket de contrôle : `repondre` reçoit le corps de POST /sync ; null, elle ne répond jamais (muette). */
async function fausseSocket(repondre: (corps: Record<string, unknown>) => Record<string, unknown> | null, statut = 200): Promise<{ socket: string; corps: Record<string, unknown>[] }> {
  const d = mkdtempSync(join(tmpdir(), "console-confirmation-"));
  dossiers.push(d);
  const socket = join(d, "ls.sock");
  const corps: Record<string, unknown>[] = [];
  const s = createServer((req, res) => {
    void lire(req).then((texte) => {
      const c = JSON.parse(texte || "{}") as Record<string, unknown>;
      corps.push(c);
      const r = repondre(c);
      if (r === null) return; // muette : la connexion reste ouverte, sans réponse
      res.writeHead(statut, { "content-type": "application/json" });
      res.end(JSON.stringify(r));
    });
  });
  await new Promise<void>((ok) => s.listen(socket, ok));
  serveurs.push(s);
  return { socket, corps };
}

const env = (socket: string, extra: Record<string, string> = {}) => ({ MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db", MEGGA_LITESTREAM_SOCKET: socket, ...extra });

describe("confirmer : une écriture de sécurité acquittée seulement recopiée", () => {
  it("hors de l'option B, rien : null, sans appeler Litestream", async () => {
    expect(await confirmer({})).toBeNull();
    expect(await confirmer({ MEGGA_RECOPIE: "0", MEGGA_LITESTREAM_SOCKET: "/nulle/part" })).toBeNull();
  });

  it("recopiée jusqu'au TXID local : confirmée ; la demande est un /sync qui attend, avec un délai plus court que le nôtre", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const f = await fausseSocket(() => ({ status: "synced", path: "/data/base.db", txid: 12, replicated_txid: 12 }));
    const r = await confirmer(env(f.socket));
    expect(r?.txid).toBe(12);
    expect(f.corps).toEqual([{ path: "/data/base.db", wait: true, timeout: 9 }]);
  });

  it("une recopie en retard sur le TXID local : refusée", async () => {
    const f = await fausseSocket(() => ({ status: "synced", txid: 12, replicated_txid: 11 }));
    await expect(confirmer(env(f.socket))).rejects.toThrow(RecopieNonConfirmee);
  });

  it("une réponse sans TXID local : refusée (plus strict que le noyau)", async () => {
    const f = await fausseSocket(() => ({ status: "no_change" }));
    await expect(confirmer(env(f.socket))).rejects.toThrow(/sans TXID/);
  });

  it("Litestream en erreur (son délai dépassé, R2 indisponible) : refusée", async () => {
    const f = await fausseSocket(() => ({ error: "context deadline exceeded" }), 500);
    await expect(confirmer(env(f.socket))).rejects.toThrow(RecopieNonConfirmee);
  });

  it("une socket muette : refusée au délai, jamais plus tard", async () => {
    const f = await fausseSocket(() => null);
    const debut = Date.now();
    await expect(confirmer(env(f.socket), 1500)).rejects.toThrow(RecopieNonConfirmee);
    const ms = Date.now() - debut;
    expect(ms).toBeGreaterThanOrEqual(1400);
    expect(ms).toBeLessThan(3000);
  });

  it("pas de socket, ou pas de base : refusée", async () => {
    await expect(confirmer(env(join(tmpdir(), "absente-console.sock")))).rejects.toThrow(RecopieNonConfirmee);
    await expect(confirmer({ MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db" })).rejects.toThrow(RecopieNonConfirmee);
  });

  it("confirme() rend faux et note la raison, sans jamais rendre l'erreur à la route", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const f = await fausseSocket(() => ({ txid: 5, replicated_txid: 4 }));
    expect(await confirme(env(f.socket))).toBe(false);
    expect(String(journal.mock.calls[0]?.[0])).toContain("recopie_non_confirmee");
    expect(await confirme({})).toBe(true);
  });
});

describe("inscrireEffacement : le registre d'effacements avant l'effacement", () => {
  async function fauxRegistre(statut: number): Promise<{ url: string; recus: unknown[] }> {
    const recus: unknown[] = [];
    const s = createServer((req, res) => {
      void lire(req).then((texte) => {
        recus.push({ methode: req.method, chemin: req.url, corps: JSON.parse(texte || "null") });
        res.writeHead(statut, { "content-type": "application/json" });
        res.end(statut === 200 ? JSON.stringify({ nouvelle: true }) : "");
      });
    });
    await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
    serveurs.push(s);
    const a = s.address() as { port: number };
    return { url: `http://127.0.0.1:${a.port}`, recus };
  }

  it("hors de l'option B, rien n'est appelé", async () => {
    const r = await fauxRegistre(200);
    await inscrireEffacement("u1", { MEGGA_EFFACEMENTS_URL: r.url });
    expect(r.recus).toEqual([]);
  });

  it("sous l'option B : « compte:<identifiant> », jamais une adresse", async () => {
    const r = await fauxRegistre(200);
    await inscrireEffacement("Abc123", { MEGGA_RECOPIE: "1", MEGGA_EFFACEMENTS_URL: r.url });
    expect(r.recus).toEqual([{ methode: "POST", chemin: "/inscrire", corps: { personne: "compte:Abc123" } }]);
  });

  it("refusée par l'objet (un autre bail) ou injoignable : RegistreInjoignable, rien n'est effacé ensuite", async () => {
    const r = await fauxRegistre(403);
    await expect(inscrireEffacement("u1", { MEGGA_RECOPIE: "1", MEGGA_EFFACEMENTS_URL: r.url })).rejects.toThrow(RegistreInjoignable);
    await expect(inscrireEffacement("u1", { MEGGA_RECOPIE: "1", MEGGA_EFFACEMENTS_URL: "http://127.0.0.1:9" })).rejects.toThrow(RegistreInjoignable);
  });
});

describe("l'extension de Better Auth : quels gestes sont confirmés", () => {
  const REVOCATION = ["/change-password", "/two-factor/disable", "/passkey/delete-passkey", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions"];
  const chemins = new Set([...REVOCATION, ...CHEMINS_CONFIRMES_EN_PLUS]);
  // Ce que Better Auth 1.7.25 laisse au crochet after : la réponse (le jeton rendu, le compte) et la session neuve.
  const ctx = (path: string, o: { erreur?: boolean; neuve?: string; rendu?: string } = {}) => ({
    path,
    context: { returned: o.erreur ? new Error("refusé") : { token: o.rendu, user: { id: "u1" } }, newSession: o.neuve ? { session: { token: o.neuve } } : null },
  });

  it("les révocations, la double authentification posée, une clé posée, l'adresse, le mot de passe remis, les codes renouvelés", () => {
    for (const c of [...REVOCATION, "/two-factor/enable", "/passkey/verify-registration", "/change-email", "/reset-password", "/two-factor/generate-backup-codes"])
      expect(aConfirmer(ctx(c), chemins), c).toBe(true);
  });

  it("le premier code juste qui allume la double authentification : une session neuve, le jeton de l'ancienne rendu", () => {
    expect(aConfirmer(ctx("/two-factor/verify-totp", { neuve: "s2", rendu: "s1" }), chemins)).toBe(true);
  });

  it("jamais une connexion, une preuve, un code, ni un geste refusé", () => {
    // La fin d'une connexion par le code : le jeton rendu est celui de la session neuve.
    expect(aConfirmer(ctx("/two-factor/verify-totp", { neuve: "s2", rendu: "s2" }), chemins)).toBe(false);
    // Une preuve dans une session ouverte : aucune session neuve.
    expect(aConfirmer(ctx("/two-factor/verify-totp", { rendu: "s1" }), chemins)).toBe(false);
    for (const c of ["/sign-in/email", "/sign-up/email", "/two-factor/verify-backup-code", "/passkey/verify-authentication", "/sign-out", "/get-session", "/update-user"])
      expect(aConfirmer(ctx(c, { neuve: "s2", rendu: "s2" }), chemins), c).toBe(false);
    expect(aConfirmer(ctx("/change-password", { erreur: true }), chemins)).toBe(false);
  });

  it("l'extension de la console, telle qu'optionsAuth la pose : les chemins de lib/auth.ts, jamais une connexion", async () => {
    const db = await baseEssai();
    const p = optionsAuth(db, { BETTER_AUTH_SECRET: "secret-des-essais-de-la-console-assez-long" }).plugins?.find((x) => x.id === "recopie-confirmee");
    const prend = (path: string) => p!.hooks!.after!.some((h) => h.matcher({ path } as never));
    for (const c of [...REVOCATION, ...CHEMINS_CONFIRMES_EN_PLUS, "/two-factor/verify-totp"]) expect(prend(c), c).toBe(true);
    for (const c of ["/sign-in/email", "/sign-up/email", "/get-session", "/two-factor/verify-backup-code"]) expect(prend(c), c).toBe(false);
  });
});
