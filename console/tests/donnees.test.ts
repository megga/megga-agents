import { describe, expect, it } from "vitest";
import { baseVide, moteursEssai } from "./moteurs";

// L'interface de base, jouée sur le moteur d'essai (SQLite ; Postgres est retiré avec Neon).

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.each(moteursEssai())("la base, sous %s", (moteur) => {
  it("écrit puis relit une ligne", async () => {
    const b = await baseVide(moteur);
    await b.executer("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER)");
    expect(await b.ecrire("INSERT INTO t VALUES (?, ?)", "a", 1)).toEqual({ changements: 1 });
    expect(await b.un("SELECT n FROM t WHERE id = ?", "a")).toEqual({ n: 1 });
    expect(await b.un("SELECT n FROM t WHERE id = ?", "z")).toBeUndefined();
    expect(await b.tous("SELECT id, n FROM t")).toEqual([{ id: "a", n: 1 }]);
  });

  it("annule une transaction qui échoue", async () => {
    const b = await baseVide(moteur);
    await b.executer("CREATE TABLE t (id TEXT PRIMARY KEY)");
    await expect(
      b.transaction(async (tx) => {
        await tx.ecrire("INSERT INTO t VALUES (?)", "a");
        throw new Error("échec voulu");
      }),
    ).rejects.toThrow("échec voulu");
    expect(await b.tous("SELECT id FROM t")).toEqual([]);
  });

  it("sérialise une écriture lancée pendant une transaction", async () => {
    const b = await baseVide(moteur);
    await b.executer("CREATE TABLE t (id TEXT PRIMARY KEY)");
    const dedans = b.transaction(async (tx) => {
      await tx.ecrire("INSERT INTO t VALUES (?)", "a");
      await attendre(20);
      throw new Error("échec voulu");
    });
    await attendre(5); // la transaction a écrit a et attend
    const dehors = b.ecrire("INSERT INTO t VALUES (?)", "b");
    const [r1, r2] = await Promise.allSettled([dedans, dehors]);
    expect(r1.status).toBe("rejected");
    expect(r2).toEqual({ status: "fulfilled", value: { changements: 1 } });
    expect(await b.tous("SELECT id FROM t ORDER BY id")).toEqual([{ id: "b" }]);
  });

  it("ne numérote pas un ? entre apostrophes", async () => {
    const b = await baseVide(moteur);
    expect(await b.un("SELECT '?' AS q, ? AS v", "x")).toEqual({ q: "?", v: "x" });
  });

  it("rend le nombre de lignes touchées", async () => {
    const b = await baseVide(moteur);
    await b.executer("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER)");
    await b.ecrire("INSERT INTO t VALUES (?, ?), (?, ?)", "a", 1, "b", 1);
    expect(await b.ecrire("UPDATE t SET n = ? WHERE n = ?", 2, 1)).toEqual({ changements: 2 });
    expect(await b.un("SELECT COUNT(*) AS n, SUM(n) AS s FROM t")).toEqual({ n: 2, s: 4 });
  });
});
