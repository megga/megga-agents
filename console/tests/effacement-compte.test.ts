import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exigerRecopie } from "@/lib/admin/recopie";
import { Refus } from "@/lib/agents";
import { effacerCompte } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { RecopieNonConfirmee, RegistreInjoignable } from "@/lib/donnees/recopie";
import { baseEssai, compte } from "./admin/aides";

// La suppression d'un compte sous l'option B (phase 6 de la base, lot 4) : D6, la demande au registre d'effacements de
// l'objet AVANT l'effacement (rien sans lui), puis D3, l'effacement confirmé par la recopie. Hors de l'option B, rien ne
// change. Sur le moteur des essais (SQLite, ou Postgres avec CONSOLE_ESSAI_MOTEUR).

let db: Base;
const dossiers: string[] = [];
const serveurs: Server[] = [];

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-des-essais-de-la-console-assez-long");
  db = await baseEssai();
  await compte(db, { id: "ondine", courriel: "ondine@exemple.fr" });
  await compte(db, { id: "paul", courriel: "paul@exemple.ch" });
  for (const u of ["ondine", "paul"]) {
    await db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", u, `t_${u}12345678`);
    await db.ecrire("INSERT INTO compte_connexion (utilisateur, derniere) VALUES (?, 'x')", u);
  }
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  const ouverts = serveurs.splice(0);
  for (const s of ouverts) s.closeAllConnections?.();
  await Promise.all(ouverts.map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

const existe = async (id: string) => Boolean(await db.un('SELECT 1 AS n FROM "user" WHERE id = ?', id));
const lignesDe = async (id: string) =>
  Number((await db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM clone_compte WHERE utilisateur = ?", id))?.n) +
  Number((await db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM compte_connexion WHERE utilisateur = ?", id))?.n);

/** Le faux registre de l'objet : il note si le compte existait encore quand la demande est arrivée. */
async function registre(statut: number): Promise<{ url: string; vus: { personne: unknown; compteEncore: boolean }[] }> {
  const vus: { personne: unknown; compteEncore: boolean }[] = [];
  const s = createServer((req, res) => {
    let t = "";
    req.on("data", (m) => (t += String(m)));
    req.on("end", () => {
      void existe("ondine").then((compteEncore) => {
        vus.push({ personne: JSON.parse(t || "{}").personne, compteEncore });
        res.writeHead(statut).end();
      });
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  serveurs.push(s);
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, vus };
}

/** La fausse socket de Litestream : elle note si le compte était déjà effacé quand la confirmation a été demandée. */
async function socket(recopie: number): Promise<{ chemin: string; vus: boolean[] }> {
  const d = mkdtempSync(join(tmpdir(), "console-effacement-"));
  dossiers.push(d);
  const chemin = join(d, "ls.sock");
  const vus: boolean[] = [];
  const s = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      void existe("ondine").then((encore) => {
        vus.push(!encore);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "synced", txid: 7, replicated_txid: recopie }));
      });
    });
  });
  await new Promise<void>((ok) => s.listen(chemin, ok));
  serveurs.push(s);
  return { chemin, vus };
}

function optionB(registreUrl: string, sock: string) {
  vi.stubEnv("MEGGA_RECOPIE", "1");
  vi.stubEnv("CONSOLE_BASE", "/data/base.db");
  vi.stubEnv("MEGGA_EFFACEMENTS_URL", registreUrl);
  vi.stubEnv("MEGGA_LITESTREAM_SOCKET", sock);
}

describe("effacerCompte", () => {
  it("hors de l'option B : le compte et ses lignes partent, l'autre compte reste, sans registre ni recopie", async () => {
    await effacerCompte(db, "ondine");
    expect([await existe("ondine"), await lignesDe("ondine")]).toEqual([false, 0]);
    expect([await existe("paul"), await lignesDe("paul")]).toEqual([true, 2]);
  });

  it("sous l'option B : le registre d'abord (le compte encore là), puis l'effacement, puis la confirmation (le compte parti)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await registre(200);
    const s = await socket(7);
    optionB(r.url, s.chemin);
    await effacerCompte(db, "ondine");
    expect(r.vus).toEqual([{ personne: "compte:ondine", compteEncore: true }]);
    expect(s.vus).toEqual([true]);
    expect(await existe("ondine")).toBe(false);
    expect(await existe("paul")).toBe(true);
  });

  it("le registre refuse (un autre bail, l'objet injoignable) : rien n'est effacé", async () => {
    const r = await registre(403);
    const s = await socket(7);
    optionB(r.url, s.chemin);
    await expect(effacerCompte(db, "ondine")).rejects.toThrow(RegistreInjoignable);
    expect([await existe("ondine"), await lignesDe("ondine")]).toEqual([true, 2]);
    expect(s.vus).toEqual([]);
  });

  it("la purge des comptes pas finis : le registre seul, jamais la recopie (une page d'entrée n'attend pas R2)", async () => {
    const r = await registre(200);
    const s = await socket(6);
    optionB(r.url, s.chemin);
    await effacerCompte(db, "ondine", { purge: true });
    expect(r.vus).toEqual([{ personne: "compte:ondine", compteEncore: true }]);
    expect(s.vus).toEqual([]);
    expect(await existe("ondine")).toBe(false);
  });

  it("la recopie ne confirme pas : l'effacement est fait ici, mais pas acquitté (le registre le rejouera)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await registre(200);
    const s = await socket(6);
    optionB(r.url, s.chemin);
    await expect(effacerCompte(db, "ondine")).rejects.toThrow(RecopieNonConfirmee);
    expect(await existe("ondine")).toBe(false);
  });
});

describe("exigerRecopie : les gestes de l'administration", () => {
  it("hors de l'option B : rien", async () => {
    await expect(exigerRecopie()).resolves.toBeUndefined();
  });

  it("une recopie qui ne confirme pas : un Refus 503, que les routes de l'admin rendent tel quel", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await socket(6);
    optionB("http://127.0.0.1:9", s.chemin);
    const e = await exigerRecopie().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Refus);
    expect((e as Refus).statut).toBe(503);
  });
});
