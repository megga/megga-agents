import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { basePostgres } from "@/lib/donnees/postgres";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { moteurParDefaut, nouvelleBasePostgres } from "../moteurs";

// La commande telle que package.json la lance (npm run admin:inviter -- <courriel>), sous Node, sans compilation, sur le
// moteur des essais : un fichier SQLite (CONSOLE_BASE), ou une base Postgres neuve du serveur d'essai (CONSOLE_BASE_URL).
const CONSOLE = join(__dirname, "../..");
const script = (JSON.parse(readFileSync(join(CONSOLE, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts["admin:inviter"];
const ARGUMENTS = script.split(" ").slice(1); // sans « node »

let dossier: string;
let postgres: string | null;
beforeEach(async () => {
  dossier = mkdtempSync(join(tmpdir(), "admin-inviter-"));
  postgres = moteurParDefaut() === "postgres" ? (await nouvelleBasePostgres()).url : null; // supprimée après l'essai
});
afterEach(() => rmSync(dossier, { recursive: true, force: true }));

/** La base que la commande a écrite. */
async function lire<T>(f: (b: Base) => Promise<T>): Promise<T> {
  const b = postgres ? basePostgres(postgres) : baseSqlite(join(dossier, "b.sqlite"));
  try {
    return await f(b);
  } finally {
    await b.fermer();
  }
}

/** La commande avec un environnement donné, sans en attendre la fin de façon bloquante (un serveur d'essai répond). */
function lancerAsync(env: NodeJS.ProcessEnv, ...args: string[]): Promise<{ code: number | null; sortie: string; erreurs: string }> {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [...ARGUMENTS, ...args], { cwd: CONSOLE, env, stdio: ["ignore", "pipe", "pipe"] });
    let sortie = "";
    let erreurs = "";
    p.stdout.on("data", (m) => (sortie += m));
    p.stderr.on("data", (m) => (erreurs += m));
    p.on("close", (code) => ok({ code, sortie, erreurs }));
  });
}

function lancerAvec(env: NodeJS.ProcessEnv, ...args: string[]): { code: number; sortie: string; erreurs: string } {
  try {
    const sortie = execFileSync(process.execPath, [...ARGUMENTS, ...args], { cwd: CONSOLE, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, sortie, erreurs: "" };
  } catch (e) {
    const x = e as { status: number; stdout: string; stderr: string };
    return { code: x.status, sortie: x.stdout, erreurs: x.stderr };
  }
}

function lancer(...args: string[]): { code: number; sortie: string; erreurs: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, CONSOLE_BASE: join(dossier, "b.sqlite") };
  if (postgres) env.CONSOLE_BASE_URL = postgres;
  else delete env.CONSOLE_BASE_URL;
  delete env.BETTER_AUTH_URL;
  try {
    const sortie = execFileSync(process.execPath, [...ARGUMENTS, ...args], { cwd: CONSOLE, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, sortie, erreurs: "" };
  } catch (e) {
    const x = e as { status: number; stdout: string; stderr: string };
    return { code: x.status, sortie: x.stdout, erreurs: x.stderr };
  }
}

describe("npm run admin:inviter", () => {
  it("imprime le lien d'une invitation superadmin, et elle est en base", async () => {
    const r = lancer("Chef@Megga.test");
    expect(r.code).toBe(0);
    expect(r.sortie).toMatch(/^http:\/\/localhost:3000\/admin\/invitation\/[A-Za-z0-9_-]{43}\n$/);
    expect(await lire((db) => db.tous("SELECT courriel, role, externe, perimetre, fin_acces FROM admin_invitation")))
      .toEqual([{ courriel: "chef@megga.test", role: "superadmin", externe: 0, perimetre: null, fin_acces: null }]);
  });

  it("note son geste au journal, sans le jeton", async () => {
    const r = lancer("chef@megga.test");
    const jeton = r.sortie.trim().split("/").at(-1)!;
    const { id, lignes, tout } = await lire(async (db) => ({
      id: (await db.un<{ id: string }>("SELECT id FROM admin_invitation"))!.id,
      lignes: await db.tous("SELECT qui, courriel, action, cible, resultat, detail FROM admin_journal"),
      tout: await db.tous("SELECT * FROM admin_journal"),
    }));
    expect(lignes).toEqual([{ qui: null, courriel: null, action: "invitations.commande", cible: `invitation:${id}`, resultat: "ok",
      detail: JSON.stringify({ courriel: "chef@megga.test" }) }]);
    expect(JSON.stringify(tout)).not.toContain(jeton);
  });

  it("sans base nommée ni console en ligne : rien n'est écrit nulle part, code 1 (R61)", () => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const k of ["CONSOLE_BASE", "CONSOLE_BASE_URL", "CONSOLE_ADMIN_URL", "CONSOLE_ADMIN_JETON"]) delete env[k];
    const r = lancerAvec(env, "chef@megga.test");
    expect(r.code).toBe(1);
    expect(r.sortie).toBe("");
    expect(r.erreurs).toContain("Aucune base nommée");
  });

  it("en ligne : demandée au Worker de la console avec son jeton, le lien imprimé, aucune base ouverte (phase 6, lot 3)", async () => {
    const lien = "https://console.megga.ai/admin/invitation/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
    const recues: { chemin: string; autorisation: string | undefined; corps: string }[] = [];
    let reponse: [number, unknown] = [200, { lien }];
    const serveur = createServer((req, res) => {
      let corps = "";
      req.on("data", (m) => (corps += m));
      req.on("end", () => {
        recues.push({ chemin: req.url ?? "", autorisation: req.headers.authorization, corps });
        res.writeHead(reponse[0], { "content-type": "application/json" });
        res.end(JSON.stringify(reponse[1]));
      });
    });
    await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
    const { port } = serveur.address() as AddressInfo;
    try {
      const env: NodeJS.ProcessEnv = { ...process.env, CONSOLE_ADMIN_URL: `http://127.0.0.1:${port}`, CONSOLE_ADMIN_JETON: "jeton-admin-console" };
      delete env.CONSOLE_BASE;
      delete env.CONSOLE_BASE_URL;
      const r = await lancerAsync(env, "chef@megga.test");
      expect(r.code).toBe(0);
      expect(r.sortie).toBe(`${lien}\n`);
      expect(recues).toEqual([{ chemin: "/admin/console/inviter", autorisation: "Bearer jeton-admin-console", corps: JSON.stringify({ courriel: "chef@megga.test" }) }]);
      // Un refus de la console : son message, code 1. Sans le jeton : rien n'est demandé.
      reponse = [409, { erreur: TA.courrielInvalide }];
      const refus = await lancerAsync(env, "chef.megga.test");
      expect(refus.code).toBe(1);
      expect(refus.erreurs).toContain(TA.courrielInvalide);
      const sansJeton = await lancerAsync({ ...env, CONSOLE_ADMIN_JETON: "" }, "chef@megga.test");
      expect(sansJeton.code).toBe(1);
      expect(recues).toHaveLength(2);
    } finally {
      serveur.close();
    }
  });

  // Cinq lancements de la commande, l'un après l'autre : sur l'intégration continue, plus que les 5 s par défaut (le fichier
  // entier y prend 10 à 14 s ; l'essai a dépassé une fois sur main, au commit de la PR 301).
  it("en ligne : le jeton ne part qu'en https, en clair seulement vers ce poste, jamais avec des identifiants dans l'adresse", { timeout: 30_000 }, () => {
    for (const adresse of ["http://console.megga.ai", "http://127.0.0.1:80@exemple.test", "https://u:p@console.megga.ai", "ftp://console.megga.ai", "pas une adresse"]) {
      const env: NodeJS.ProcessEnv = { ...process.env, CONSOLE_ADMIN_URL: adresse, CONSOLE_ADMIN_JETON: "jeton-admin-console" };
      delete env.CONSOLE_BASE;
      delete env.CONSOLE_BASE_URL;
      const r = lancerAvec(env, "chef@megga.test");
      expect(r.code, adresse).toBe(1);
      expect(r.erreurs, adresse).toContain("une adresse https est attendue");
      expect(r.sortie, adresse).toBe("");
    }
  });

  it("sans courriel, ou avec un courriel refusé : le message sur la sortie d'erreur, code 1", () => {
    const sans = lancer();
    expect(sans.code).toBe(1);
    expect(sans.erreurs).toContain(TA.usageCommande);
    expect(sans.sortie).toBe("");
    const refuse = lancer("chef.megga.test");
    expect(refuse.code).toBe(1);
    expect(refuse.erreurs).toContain(TA.courrielInvalide);
  });
});
