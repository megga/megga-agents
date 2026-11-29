import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as retirerDouble } from "@/app/api/admin/comptes/[id]/double-authentification/route";
import { DELETE as deconnecter } from "@/app/api/admin/comptes/[id]/sessions/route";
import { DELETE as reactiver, POST as suspendre } from "@/app/api/admin/comptes/[id]/suspension/route";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// Les routes des comptes, appelées comme Next.js les appelle : la session vient de l'en-tête x-essai-qui, la base est celle de
// l'essai, l'adaptateur de Better Auth (réactiver, déconnecter) est simulé. Le journal note le motif d'une suspension (coupé), rien d'autre.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, appels: [] as unknown[][] }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));
vi.mock("@/lib/admin/comptes", async (original) => ({
  ...(await original<typeof import("@/lib/admin/comptes")>()),
  adaptateurComptes: async () => ({
    updateUser: async (...a: unknown[]) => {
      etat.appels.push(["updateUser", ...a]);
    },
    deleteUserSessions: async (...a: unknown[]) => {
      etat.appels.push(["deleteUserSessions", ...a]);
    },
  }),
}));

type Route<P> = (r: Request, ctx: { params: Promise<P> }) => Promise<Response>;

function appeler<P>(route: Route<P>, methode: string, params: P, qui: string, corps?: unknown) {
  const requete = new Request("http://localhost/api/admin/comptes/essai", {
    method: methode,
    headers: { origin: "http://localhost", "x-essai-qui": qui },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return route(requete, { params: Promise.resolve(params) });
}

async function ouvrirSession(utilisateur: string) {
  await etat.db.ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
    `s-${utilisateur}`, "2026-12-01T10:00:00.000Z", `jeton-${utilisateur}`, "2026-11-18T10:00:00.000Z", "2026-11-18T10:00:00.000Z", utilisateur);
}

/** Banni (1 ou 0 sous les deux moteurs), le motif, les sessions d'un compte. */
async function etatCompte(id: string) {
  const u = (await etat.db.un<{ banni: number; motif: string | null }>(
    'SELECT CASE WHEN banned THEN 1 ELSE 0 END AS banni, "banReason" AS motif FROM "user" WHERE id = ?', id))!;
  const { n } = (await etat.db.un<{ n: number }>('SELECT COUNT(*) AS n FROM session WHERE "userId" = ?', id))!;
  return { ...u, sessions: n };
}

const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.cible, l.resultat, l.detail]);

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.appels = [];
  await compte(etat.db, { id: "c", courriel: "garage@exemple.test" });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
});

describe("suspendre un compte", () => {
  it("un membre Exploitation suspend un compte ordinaire : 200, le bannissement et ses sessions effacées, le motif au journal", async () => {
    await ouvrirSession("c");
    const r = await appeler(suspendre, "POST", { id: "c" }, "exploitant", { motif: "Abus répétés", autre: "rien" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    expect(await etatCompte("c")).toEqual({ banni: 1, motif: "Abus répétés", sessions: 0 });
    expect(etat.appels).toEqual([]); // par la transaction de la console, sans l'adaptateur de Better Auth
    expect(await journal()).toEqual([["exploitant", "comptes.suspendu", "compte:c", "ok", { motif: "Abus répétés" }]]);
  });

  it("une suspension en échec reste une erreur (500, notée « erreur ») : ni bannissement, ni session effacée", async () => {
    await ouvrirSession("c");
    await etat.db.executer("ALTER TABLE session RENAME TO session_cachee"); // l'effacement des sessions échouera
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await appeler(suspendre, "POST", { id: "c" }, "exploitant", { motif: "Abus" });
    expect([r.status, await r.json()]).toEqual([500, { erreur: TA.erreurInterne }]);
    await etat.db.executer("ALTER TABLE session_cachee RENAME TO session");
    expect(await etatCompte("c")).toEqual({ banni: 0, motif: null, sessions: 1 });
    expect(etat.appels).toEqual([]);
    expect(await journal()).toEqual([["exploitant", "comptes.suspendu", "compte:c", "erreur", { motif: "Abus" }]]);
    erreur.mockRestore();
  });

  it("le compte d'un membre, par un membre qui n'est pas superadmin : 403, rien n'est écrit, la tentative notée", async () => {
    const r = await appeler(suspendre, "POST", { id: "lecteur" }, "exploitant", { motif: "Abus" });
    expect([r.status, await r.json()]).toEqual([403, { erreur: TA.suspensionInterdite }]);
    for (const [route, methode] of [[reactiver, "DELETE"], [deconnecter, "DELETE"]] as const) {
      expect((await appeler(route, methode, { id: "lecteur" }, "exploitant")).status).toBe(403);
      expect((await appeler(route, methode, { id: "chef" }, "exploitant")).status).toBe(403);
    }
    expect((await appeler(suspendre, "POST", { id: "chef" }, "chef", { motif: "Abus" })).status).toBe(403);
    expect(etat.appels).toEqual([]);
    expect((await journal()).at(-1)).toEqual(["exploitant", "comptes.suspendu", "compte:lecteur", "refuse 403", { motif: "Abus" }]);
  });

  it("un motif trop long : 400 ; le journal n'en garde qu'un texte court", async () => {
    const r = await appeler(suspendre, "POST", { id: "c" }, "exploitant", { motif: "x".repeat(5000) });
    expect([r.status, await r.json()]).toEqual([400, { erreur: TA.motifManquant }]);
    const [ligne] = (await journal());
    expect(ligne[3]).toBe("refuse 400");
    expect((ligne[4] as { motif: string }).motif.length).toBeLessThanOrEqual(200);
  });

  it("sans comptes.gerer (Lecture) : 403 ; un compte inconnu : 404", async () => {
    expect((await appeler(suspendre, "POST", { id: "c" }, "lecteur", { motif: "Abus" })).status).toBe(403);
    const r = await appeler(suspendre, "POST", { id: "personne" }, "exploitant", { motif: "Abus" });
    expect([r.status, await r.json()]).toEqual([404, { erreur: TA.compteInconnu }]);
    expect(etat.appels).toEqual([]);
  });
});

describe("réactiver et déconnecter partout", () => {
  it("DELETE suspension réactive ; rien du corps au journal", async () => {
    const r = await appeler(reactiver, "DELETE", { id: "c" }, "exploitant", { motif: "à ne pas noter" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    expect(etat.appels).toEqual([["updateUser", "c", { banned: false, banReason: null, banExpires: null }]]);
    expect(await journal()).toEqual([["exploitant", "comptes.reactive", "compte:c", "ok", null]]);
  });

  it("DELETE sessions appelle deleteUserSessions ; rien du corps au journal", async () => {
    const r = await appeler(deconnecter, "DELETE", { id: "c" }, "exploitant", { secret: "à ne pas noter" });
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    expect(etat.appels).toEqual([["deleteUserSessions", "c"]]);
    expect(await journal()).toEqual([["exploitant", "comptes.deconnecte", "compte:c", "ok", null]]);
  });

  it("le compte d'un membre, par un superadmin : permis", async () => {
    expect((await appeler(deconnecter, "DELETE", { id: "lecteur" }, "chef")).status).toBe(200);
    expect(etat.appels).toEqual([["deleteUserSessions", "lecteur"]]);
  });
});

describe("retirer la double authentification", () => {
  it("sa clé, ses codes et ses sessions effacés, en une fois ; noté au journal ; Lecture refusée", async () => {
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "c");
    await etat.db.ecrire('INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId") VALUES (?, ?, ?, ?)', "tf-c", "secret", "codes", "c");
    await ouvrirSession("c");
    expect((await appeler(retirerDouble, "DELETE", { id: "c" }, "lecteur")).status).toBe(403);
    const r = await appeler(retirerDouble, "DELETE", { id: "c" }, "exploitant");
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    const u = await etat.db.un<{ v: unknown }>('SELECT "twoFactorEnabled" AS v FROM "user" WHERE id = ?', "c");
    expect(!!u?.v).toBe(false);
    expect(await etat.db.un('SELECT id FROM "twoFactor" WHERE "userId" = ?', "c")).toBeUndefined();
    expect((await etatCompte("c")).sessions).toBe(0);
    expect((await journal())[0]).toEqual(["exploitant", "comptes.sansDoubleAuthentification", "compte:c", "ok", null]);
    expect((await appeler(retirerDouble, "DELETE", { id: "inconnu" }, "exploitant")).status).toBe(404);
  });

  it("un superadmin débloque un autre superadmin, jamais lui-même ; un autre membre, non", async () => {
    await membre(etat.db, { utilisateur: "second", role: "superadmin" });
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "second");
    expect((await appeler(retirerDouble, "DELETE", { id: "second" }, "exploitant")).status).toBe(403);
    expect((await appeler(retirerDouble, "DELETE", { id: "chef" }, "chef")).status).toBe(403);
    expect((await appeler(retirerDouble, "DELETE", { id: "second" }, "chef")).status).toBe(200);
    expect((await appeler(suspendre, "POST", { id: "second" }, "chef", { motif: "x" })).status).toBe(403);
  });
});
