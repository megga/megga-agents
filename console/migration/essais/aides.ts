// Les aides des essais de la migration (phase 6, lot 6). Neon est joué par un Postgres local ou celui de l'intégration
// continue (CONSOLE_BASE_ESSAI_URL), jamais par Neon : les essais écrivent et effacent. Chaque base est neuve, à un rôle neuf
// qui la possède et n'est pas superutilisateur (comme le rôle de la console chez Neon), et elle est effacée à la fin.

import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import pg from "pg";
import { optionsAuth } from "@/lib/auth";
import { preparer } from "@/lib/base";
import type { Base } from "@/lib/donnees/base";

export const SERVEUR = process.env.CONSOLE_BASE_ESSAI_URL;
/** La raison de passer les essais qui demandent Postgres, ou false. */
export const SANS_POSTGRES: string | false = SERVEUR ? false : "CONSOLE_BASE_ESSAI_URL absente : un Postgres local ou celui de l'intégration continue, jamais Neon";

async function surServeur(sql: string): Promise<void> {
  const c = new pg.Client({ connectionString: SERVEUR });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

export type BaseNeon = {
  /** L'adresse de la base, au rôle qui la possède. */
  url: string;
  base: string;
  role: string;
  /** Le droit d'écriture retiré comme chez Neon (ADR-018) : la base en lecture seule par défaut, les autres sessions du rôle fermées. */
  retirer(): Promise<void>;
  /** Le droit d'écriture rendu. */
  rendre(): Promise<void>;
  /** Du SQL du rôle, sa session repassée en écriture (pour préparer un cas, jamais pendant une étape de la migration). */
  executer(sql: string, params?: unknown[]): Promise<pg.QueryResult>;
  fermer(): Promise<void>;
};

/** Une base « Neon » neuve, vide, à un rôle neuf qui la possède. */
export async function nouvelleBaseNeon(): Promise<BaseNeon> {
  const jeton = randomBytes(5).toString("hex");
  const role = `essai_mc_${jeton}`;
  const base = role;
  const mot = randomBytes(16).toString("hex");
  await surServeur(`CREATE ROLE ${role} LOGIN PASSWORD '${mot}'`);
  await surServeur(`CREATE DATABASE ${base} OWNER ${role}`);
  const u = new URL(SERVEUR!);
  u.username = role;
  u.password = mot;
  u.pathname = `/${base}`;
  const url = u.toString();
  const executer = async (sql: string, params: unknown[] = []) => {
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      await c.query("SET default_transaction_read_only = off");
      return await c.query(sql, params);
    } finally {
      await c.end();
    }
  };
  return {
    url,
    base,
    role,
    async retirer() {
      await executer(`ALTER DATABASE ${base} SET default_transaction_read_only = on`);
      await executer(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'",
      );
    },
    async rendre() {
      await executer(`ALTER DATABASE ${base} RESET default_transaction_read_only`);
    },
    executer,
    async fermer() {
      await surServeur(`DROP DATABASE IF EXISTS ${base} WITH (FORCE)`);
      await surServeur(`DROP ROLE IF EXISTS ${role}`);
    },
  };
}

/** Les tables de la console sur une base ouverte, par son code : ce que fait pret() au démarrage. */
export async function creerParLeCodeSur(b: Base): Promise<void> {
  const { runMigrations } = await getMigrations(optionsAuth(b, {}));
  await runMigrations();
  await preparer(b);
}

/** Un dossier temporaire pour les bases locales d'un essai, effacé par sa fonction. */
export function dossierTemporaire(): { chemin(nom: string): string; effacer(): void } {
  const d = mkdtempSync(join(tmpdir(), "migration-console-"));
  return { chemin: (nom) => join(d, nom), effacer: () => rmSync(d, { recursive: true, force: true }) };
}

export const SECRET = "secret-des-essais-de-la-migration-de-la-console";
export const URL_CONSOLE = "http://localhost:3000";
export const COURRIEL = "ondine@exemple.fr";
export const MOT_DE_PASSE = "un-bon-mot-de-passe-pour-les-essais";
const ENV = { CONSOLE_INSCRIPTION: "ouverte", BETTER_AUTH_SECRET: SECRET, BETTER_AUTH_URL: URL_CONSOLE };

type Appel = (o: { body?: unknown; headers?: Headers; asResponse?: boolean; query?: unknown }) => Promise<Response>;
export type Api = Record<string, Appel>;

/** Better Auth avec les options de la console (ses extensions, ses crochets), sur une base donnée, comme en production. */
export function apiSur(b: Base): Api {
  return betterAuth({ ...optionsAuth(b, ENV), secret: SECRET, baseURL: URL_CONSOLE }).api as unknown as Api;
}

/** Les biscuits d'un appareil : ce que le navigateur garderait d'une réponse à l'autre. */
export class Appareil {
  readonly biscuits = new Map<string, string>();
  entetes(): Headers {
    const cookie = [...this.biscuits].map(([k, v]) => `${k}=${v}`).join("; ");
    return new Headers({ cookie, origin: URL_CONSOLE, "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36" });
  }
  /** Les biscuits posés ou retirés par une réponse ; rend son corps en JSON (ou null). */
  async prendre(r: Response): Promise<Record<string, unknown> | null> {
    for (const c of r.headers.getSetCookie()) {
      const [paire, ...attributs] = c.split(";");
      const i = paire.indexOf("=");
      const nom = paire.slice(0, i).trim();
      const valeur = paire.slice(i + 1).trim();
      const expire = attributs.some((a) => /^\s*max-age=0\s*$/i.test(a));
      if (!valeur || expire) this.biscuits.delete(nom);
      else this.biscuits.set(nom, valeur);
    }
    const texte = await r.text();
    try {
      return texte ? (JSON.parse(texte) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

/** Le code à six chiffres de l'application d'authentification, d'après l'adresse otpauth:// que Better Auth donne. */
export function codeDe(uri: string): Promise<string> {
  const secret = new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!));
  return createOTP(secret).totp();
}

/** Les appels réseau de la console (porte du clone, e-mails) : répondus ici, comptés, jamais envoyés. */
export function sansReseau(): { appels: string[]; rendre(): void } {
  const avant = globalThis.fetch;
  const appels: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    appels.push(new URL(url instanceof Request ? url.url : String(url)).pathname);
    return Response.json({ ok: true });
  }) as typeof fetch;
  return { appels, rendre: () => void (globalThis.fetch = avant) };
}
