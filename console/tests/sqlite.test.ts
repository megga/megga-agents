import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseSqlite } from "@/lib/donnees/sqlite";

// Les réglages de SQLite pour l'option B (docs/base-cloudflare/phase-6.md, section 3.3 ; ceux du noyau, README 5.5).

const dossiers: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fichier(): string {
  const d = mkdtempSync(join(tmpdir(), "console-sqlite-"));
  dossiers.push(d);
  return join(d, "b.sqlite");
}

const pragma = async (b: ReturnType<typeof baseSqlite>, nom: string) => Object.values((await b.un(`PRAGMA ${nom}`)) ?? {})[0];

describe("les réglages de SQLite", () => {
  it("sur chaque connexion : WAL, clés étrangères, synchronous NORMAL, pages effacées ; le verrou d'aujourd'hui hors de l'option B", async () => {
    vi.stubEnv("MEGGA_RECOPIE", undefined);
    const b = baseSqlite(fichier());
    expect(await pragma(b, "journal_mode")).toBe("wal");
    expect(await pragma(b, "foreign_keys")).toBe(1);
    expect(await pragma(b, "synchronous")).toBe(1); // NORMAL
    expect(await pragma(b, "secure_delete")).toBe(1);
    // Hors de l'option B, rien ne change au verrou (next build en dépend : ses ouvriers ouvrent la base ensemble), et
    // SQLite mène ses points de contrôle lui-même.
    expect(await pragma(b, "busy_timeout")).toBe(0);
    expect(await pragma(b, "wal_autocheckpoint")).toBe(1000);
    await b.fermer();
  });

  it("sous Litestream (MEGGA_RECOPIE=1) : attendre le verrou, et lui seul mène les points de contrôle", async () => {
    vi.stubEnv("MEGGA_RECOPIE", "1");
    const b = baseSqlite(fichier());
    expect(await pragma(b, "busy_timeout")).toBe(5000);
    expect(await pragma(b, "wal_autocheckpoint")).toBe(0);
    await b.fermer();
  });

  /**
   * Un autre lien, dans un autre processus, prend le verrou d'écriture `ms` millisecondes : ce que fait Litestream un
   * instant pendant un point de contrôle. node:sqlite est synchrone : le verrou doit être tenu hors de ce processus.
   */
  async function tenirLeVerrou(chemin: string, ms: number) {
    const autre = spawn(process.execPath, [
      "-e",
      `const { DatabaseSync } = require("node:sqlite");
       const db = new DatabaseSync(${JSON.stringify(chemin)});
       db.exec("BEGIN IMMEDIATE");
       process.stdout.write("verrou\\n");
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms});
       db.exec("COMMIT");
       db.close();`,
    ]);
    await once(autre.stdout, "data");
    return { libere: once(autre, "close") }; // dans un objet : une promesse rendue telle quelle serait attendue ici
  }

  it("sous Litestream, l'ouverture attend aussi : le passage en WAL pendant qu'un autre lien tient la base", async () => {
    // Ce que l'intégration continue a montré : une base neuve, que Litestream commence à suivre (il la passe en WAL et y crée
    // ses tables) au moment où la console l'ouvre. Ici, un autre processus la tient en BEGIN EXCLUSIVE 400 ms.
    vi.stubEnv("MEGGA_RECOPIE", "1");
    const chemin = fichier();
    const autre = spawn(process.execPath, [
      "-e",
      `const { DatabaseSync } = require("node:sqlite");
       const db = new DatabaseSync(${JSON.stringify(chemin)});
       db.exec("CREATE TABLE _essai (x); BEGIN EXCLUSIVE; INSERT INTO _essai VALUES (1);");
       process.stdout.write("verrou\\n");
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
       db.exec("COMMIT");
       db.close();`,
    ]);
    await once(autre.stdout, "data");
    const t0 = Date.now();
    const b = baseSqlite(chemin);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(100);
    expect(await pragma(b, "journal_mode")).toBe("wal");
    await once(autre, "close");
    await b.fermer();
  });

  it("sous Litestream, une écriture pendant qu'un autre lien tient le verrou attend, sans remonter SQLITE_BUSY", async () => {
    vi.stubEnv("MEGGA_RECOPIE", "1");
    const chemin = fichier();
    const b = baseSqlite(chemin);
    await b.executer("CREATE TABLE t (id INTEGER PRIMARY KEY, x TEXT NOT NULL)");
    let verrou = await tenirLeVerrou(chemin, 400);
    // Le témoin : un lien sans attente échoue net pendant ce temps (l'erreur que la console remontait sans busy_timeout).
    const sansAttente = new DatabaseSync(chemin);
    expect(() => sansAttente.exec("INSERT INTO t (x) VALUES ('sans attente')")).toThrow(/database is locked/);
    sansAttente.close();
    const t0 = Date.now();
    await expect(b.ecrire("INSERT INTO t (x) VALUES (?)", "pendant le verrou")).resolves.toEqual({ changements: 1 });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(100);
    await verrou.libere;
    // Une transaction de la console (BEGIN IMMEDIATE) aussi.
    verrou = await tenirLeVerrou(chemin, 400);
    await expect(b.transaction(async (tx) => tx.ecrire("INSERT INTO t (x) VALUES (?)", "en transaction"))).resolves.toEqual({ changements: 1 });
    await verrou.libere;
    expect(await b.tous("SELECT x FROM t ORDER BY id")).toEqual([{ x: "pendant le verrou" }, { x: "en transaction" }]);
    await b.fermer();
  });
});
