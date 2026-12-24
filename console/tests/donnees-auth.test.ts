import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import type { Kysely } from "kysely";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Base } from "@/lib/donnees/base";
import { baseVide } from "./moteurs";

// Better Auth et la console sur la même connexion SQLite, par la même file (src/lib/donnees/pour-auth.ts) : jamais une
// opération de l'un dans la transaction ouverte par l'autre, et un crochet qui entre dans celle qui l'appelle.

/** Une porte : on attend qu'elle s'ouvre. */
function porte() {
  let ouvrir!: () => void;
  const ouverte = new Promise<void>((r) => (ouvrir = r));
  return { ouvrir, ouverte };
}

/** Laisse passer tout ce qui peut avancer. */
const souffler = () => new Promise((r) => setTimeout(r, 10));

const FIN = new Date("2030-01-01T00:00:00Z");
const jeton = (identifier: string) => ({ identifier, value: "v", expiresAt: FIN });
const COMPTE = { name: "Ada", email: "ada@exemple.fr", password: "un-mot-de-passe" };

let b: Base;
beforeEach(async () => {
  b = await baseVide("sqlite");
  await b.executer("CREATE TABLE t (id TEXT PRIMARY KEY)");
});

async function authSur(databaseHooks: BetterAuthOptions["databaseHooks"] = {}) {
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "secret-d-essai-de-plus-de-32-signes-0123456789",
    database: b.pourAuth() as BetterAuthOptions["database"],
    emailAndPassword: { enabled: true },
    telemetry: { enabled: false },
    databaseHooks,
  });
  await (await getMigrations(auth.options)).runMigrations();
  return { auth, contexte: await auth.$context };
}

const lignes = async () => (await b.tous<{ id: string }>("SELECT id FROM t ORDER BY id")).map((l) => l.id);
const jetons = async () => (await b.tous<{ identifier: string }>("SELECT identifier FROM verification ORDER BY identifier")).map((l) => l.identifier);
const comptes = async () => (await b.un<{ n: number }>('SELECT count(*) AS n FROM "user"'))?.n;

describe("une seule file pour Better Auth et la console", () => {
  it("une écriture de la console, lancée pendant une transaction de Better Auth qui s'annule, reste", async () => {
    const { contexte } = await authSur();
    const [dedans, suite] = [porte(), porte()];
    const annulee = contexte.adapter.transaction(async (trx) => {
      await trx.create({ model: "verification", data: jeton("annule") });
      dedans.ouvrir();
      await suite.ouverte;
      throw new Error("échec voulu");
    });
    await dedans.ouverte;
    const ecriture = b.ecrire("INSERT INTO t VALUES (?)", "console");
    await souffler();
    suite.ouvrir();
    await expect(annulee).rejects.toThrow("échec voulu");
    expect(await ecriture).toEqual({ changements: 1 });
    expect(await lignes()).toEqual(["console"]);
    expect(await jetons()).toEqual([]);
  });

  it("une écriture de Better Auth, lancée pendant une transaction de la console qui s'annule, reste", async () => {
    const { contexte } = await authSur();
    const [dedans, suite] = [porte(), porte()];
    const annulee = b.transaction(async (tx) => {
      await tx.ecrire("INSERT INTO t VALUES (?)", "annulee");
      dedans.ouvrir();
      await suite.ouverte;
      throw new Error("échec voulu");
    });
    await dedans.ouverte;
    const ecriture = contexte.internalAdapter.createVerificationValue(jeton("auth"));
    await souffler();
    suite.ouvrir();
    await expect(annulee).rejects.toThrow("échec voulu");
    expect(await ecriture).toMatchObject({ identifier: "auth" });
    expect(await jetons()).toEqual(["auth"]);
    expect(await lignes()).toEqual([]);
  });

  it("une transaction de la console attend celle de Better Auth, et l'inverse", async () => {
    const { contexte } = await authSur();
    const ordre: string[] = [];
    const longue = (nom: string) => async () => {
      ordre.push(`${nom} commence`);
      await souffler();
      ordre.push(`${nom} finit`);
    };
    await Promise.all([contexte.adapter.transaction(longue("auth 1")), b.transaction(longue("console")), contexte.adapter.transaction(longue("auth 2"))]);
    expect(ordre).toHaveLength(6);
    for (let i = 0; i < 6; i += 2) expect(ordre[i + 1]).toBe(ordre[i].replace("commence", "finit"));
  });
});

describe("un crochet pendant une transaction de Better Auth", () => {
  const crochet = async () => {
    const lu = await b.un<{ n: number }>("SELECT count(*) AS n FROM t");
    await b.ecrire("INSERT INTO t VALUES (?)", `lu ${lu?.n}`);
    await b.transaction(async (tx) => {
      await tx.ecrire("INSERT INTO t VALUES (?)", "par tx");
      await b.ecrire("INSERT INTO t VALUES (?)", "par la base");
    });
  };

  it("lit, écrit et ouvre une transaction sans s'attendre lui-même ; tout est gardé avec le compte", async () => {
    const { auth } = await authSur({ account: { create: { before: crochet } } });
    await auth.api.signUpEmail({ body: COMPTE });
    expect(await lignes()).toEqual(["lu 0", "par la base", "par tx"]);
    expect(await comptes()).toBe(1);
  });

  it("est annulé avec elle", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { auth } = await authSur({
      user: { create: { before: crochet } },
      session: {
        create: {
          before: async () => {
            // Tout est écrit, et vu d'ici : le compte et ce qu'a fait le crochet.
            expect([await comptes(), (await lignes()).length]).toEqual([1, 3]);
            throw new Error("échec voulu");
          },
        },
      },
    });
    await expect(auth.api.signUpEmail({ body: COMPTE })).rejects.toThrow("échec voulu");
    expect([await comptes(), await lignes()]).toEqual([0, []]);
  });

  it("à l'inverse, Better Auth appelé dans une transaction de la console est refusé, sa transaction comprise", async () => {
    const { contexte } = await authSur();
    const REFUS = "Better Auth appelé dans une transaction de la console";
    await b.transaction(async (tx) => {
      await tx.ecrire("INSERT INTO t VALUES (?)", "console");
      await expect(contexte.internalAdapter.createVerificationValue(jeton("seul"))).rejects.toThrow(REFUS);
      await expect(contexte.adapter.transaction((trx) => trx.create({ model: "verification", data: jeton("en transaction") }))).rejects.toThrow(REFUS);
      // Une transaction ouverte dans celle-ci reste une transaction de la console.
      await tx.transaction(async () => expect(contexte.internalAdapter.createVerificationValue(jeton("imbriquee"))).rejects.toThrow(REFUS));
    });
    // Le refus attrapé n'a rien écrit ni annulé, et la file est libre.
    expect([await lignes(), await jetons()]).toEqual([["console"], []]);
    await contexte.internalAdapter.createVerificationValue(jeton("apres"));
    expect(await jetons()).toEqual(["apres"]);
  });

  // Pris entre deux requêtes, cet appel fige la base : la console tient la file et attend le verrou du jeton (en mémoire,
  // chez Better Auth), que l'autre requête tient en attendant la file. Refusé même seul, il ne marche donc jamais.
  it("un jeton consommé dans une transaction de la console, sans personne d'autre : refusé, la base répond encore", async () => {
    const { contexte } = await authSur();
    await contexte.internalAdapter.createVerificationValue(jeton("x"));
    await expect(b.transaction(() => contexte.internalAdapter.consumeVerificationValue("x"))).rejects.toThrow("dans une transaction de la console");
    expect(await jetons()).toEqual(["x"]);
    expect(await contexte.internalAdapter.consumeVerificationValue("x")).toMatchObject({ identifier: "x" });
  });
});

describe("une opération détachée, après la fin de sa transaction", () => {
  /** Lance `detachee` une fois sa transaction finie, pendant une autre transaction de la console, qui s'annule. */
  async function pendantUneAutre(detachee: () => Promise<unknown>) {
    const [dedans, suite] = [porte(), porte()];
    const autre = b.transaction(async (tx) => {
      await tx.ecrire("INSERT INTO t VALUES (?)", "autre");
      dedans.ouvrir();
      await suite.ouverte;
      throw new Error("échec voulu");
    });
    await dedans.ouverte;
    const ecriture = detachee();
    await souffler();
    suite.ouvrir();
    await expect(autre).rejects.toThrow("échec voulu");
    await ecriture;
  }

  it("de la console : elle repasse par la file, jamais dans la transaction d'un autre", async () => {
    const lancer = porte();
    let detachee!: Promise<unknown>;
    await b.transaction(async (tx) => {
      detachee = lancer.ouverte.then(async () => {
        await tx.ecrire("INSERT INTO t VALUES (?)", "par tx");
        await b.ecrire("INSERT INTO t VALUES (?)", "par la base");
        await b.transaction((neuve) => neuve.ecrire("INSERT INTO t VALUES (?)", "transaction neuve"));
      });
    });
    await pendantUneAutre(() => (lancer.ouvrir(), detachee));
    expect(await lignes()).toEqual(["par la base", "par tx", "transaction neuve"]);
  });

  it("de Better Auth, lancée dans une transaction de la console : de même", async () => {
    const { contexte } = await authSur();
    const lancer = porte();
    let detachee!: Promise<unknown>;
    await b.transaction(async () => {
      detachee = lancer.ouverte.then(() => contexte.internalAdapter.createVerificationValue(jeton("detachee")));
    });
    await pendantUneAutre(() => (lancer.ouvrir(), detachee));
    expect(await jetons()).toEqual(["detachee"]);
    expect(await lignes()).toEqual([]);
  });

  // Celui-ci passait déjà avant la file commune : c'est Kysely qui refuse. Il garde ce refus sous les yeux.
  it("de Better Auth, lancée dans la sienne : Kysely la refuse, rien n'est écrit", async () => {
    const { contexte } = await authSur();
    const lancer = porte();
    let detachee!: Promise<unknown>;
    await contexte.adapter.transaction(async (trx) => {
      detachee = lancer.ouverte.then(() => trx.create({ model: "verification", data: jeton("detachee") })).catch((e: unknown) => e);
    });
    await pendantUneAutre(() => (lancer.ouvrir(), detachee));
    expect(String(await detachee)).toMatch(/already committed/);
    expect(await jetons()).toEqual([]);
  });
});

it("une transaction de Kysely ouverte sans passer par la file est refusée", async () => {
  const { db } = b.pourAuth() as { db: Kysely<unknown> };
  await expect(db.startTransaction().execute()).rejects.toThrow("hors de la file");
});
