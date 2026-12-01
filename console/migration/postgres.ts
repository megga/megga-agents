// Postgres, côté migration (phase 6, lot 6) : la base Neon de la console, lue ou réécrite par pg, une session à la fois,
// jamais dans un pool (une connexion rendue à un pool après un instantané en lecture seule y repartirait en écriture : R37).
// Rien de ce module ne montre l'adresse : une erreur de connexion remonte par son code (refus.ts, raison).

import pg from "pg";
import { normaliserSsl } from "@/lib/donnees/postgres";
import { IDENTITE, type Table, nomSql } from "./liste";
import { Refus } from "./refus";
import type { SchemaLu } from "./schema";

// Lus en texte brut : les horodatages (convertis par formes.ts, au microseconde près), bigint et numeric (jamais arrondis
// par un nombre de JavaScript), JSON. Le reste comme pg le lit par défaut : booléen, entier sur quatre octets, texte.
const BRUTS = new Set([1082, 1083, 1114, 1184, 1266, 20, 1700, 114, 3802]);
const brut = (x: string) => x;
const LECTURES = {
  getTypeParser: ((oid: number, format?: "text" | "binary") => (BRUTS.has(oid) ? brut : pg.types.getTypeParser(oid, format))) as typeof pg.types.getTypeParser,
};

const PROTOCOLES = new Set(["postgres:", "postgresql:"]);

/**
 * L'adresse Neon de la console, vérifiée sans être montrée : une base Postgres nommée, par le point d'accès direct. Une
 * adresse par le regroupement de Neon (un hôte en « -pooler ») est refusée : le regroupement repose
 * default_transaction_read_only à off dans chaque session, la lecture seule de la base ne l'y tient pas (ADR-018, R38).
 */
export function verifierAdresse(adresse: string | undefined): string {
  let u: URL;
  try {
    u = new URL(adresse ?? "");
  } catch {
    throw new Refus("adresse Neon illisible (un caractère à encoder dans le mot de passe ?)");
  }
  if (!PROTOCOLES.has(u.protocol) || !u.hostname || u.pathname.length < 2) throw new Refus("adresse Neon : une base Postgres nommée est attendue");
  // La casse de l'hôte est gardée pour postgres: (URL ne la ramène en minuscules que pour http, https…).
  if (u.hostname.toLowerCase().split(".")[0].endsWith("-pooler")) {
    throw new Refus("l'adresse passe par le regroupement de Neon (un hôte en « -pooler ») : la lecture seule n'y tient pas ; donner l'adresse directe");
  }
  return normaliserSsl(u.toString());
}

/** Une session neuve. `options` : des réglages de session au démarrage (-c …), ajoutés à ceux que l'adresse porte déjà (Neon). */
async function session(url: string, options: string[] = []): Promise<pg.Client> {
  const u = new URL(url);
  const toutes = [u.searchParams.get("options"), ...options].filter((x) => x).join(" ");
  if (toutes) u.searchParams.set("options", toutes);
  const c = new pg.Client({ connectionString: u.toString(), types: LECTURES, application_name: "megga-migration-console", connectionTimeoutMillis: 15_000 });
  // Une coupure se voit à la requête suivante, qui échoue ; sans écouteur, elle tuerait le processus avec une trace.
  c.on("error", () => undefined);
  try {
    await c.connect();
    await c.query("SET TimeZone = 'UTC'");
    await c.query("SET DateStyle = 'ISO, MDY'");
  } catch (e) {
    await c.end().catch(() => undefined);
    throw e;
  }
  return c;
}

/** Une session de lecture : le serveur refuse toute écriture, même une erreur de notre code (ADR-017). Vérifiée. */
export async function sessionDeLecture(url: string): Promise<pg.Client> {
  const c = await session(url, ["-c default_transaction_read_only=on"]);
  try {
    await exigerLectureSeule(c);
  } catch (e) {
    await c.end().catch(() => undefined);
    throw e;
  }
  return c;
}

/** Une session d'écriture, pour le retour arrière seulement. */
export function sessionDEcriture(url: string): Promise<pg.Client> {
  return session(url);
}

/** La session, et sa transaction si une est ouverte, en lecture seule ; sinon un refus. */
export async function exigerLectureSeule(c: pg.Client): Promise<void> {
  const d = (await c.query("SHOW default_transaction_read_only")).rows[0]?.default_transaction_read_only;
  const t = (await c.query("SHOW transaction_read_only")).rows[0]?.transaction_read_only;
  if (d !== "on" || t !== "on") throw new Refus("la session de lecture de Neon n'est pas en lecture seule");
}

/**
 * La base est-elle en lecture seule pour une session neuve de ce rôle, sans option (ce qu'aurait la console) ? C'est ainsi
 * que le droit d'écriture se retire chez Neon (ADR-018 ; scripts/droits_neon_console.py) : un REVOKE n'y retirerait rien.
 */
export async function lectureSeuleParDefaut(url: string): Promise<boolean> {
  const c = await session(url);
  try {
    return (await c.query("SHOW default_transaction_read_only")).rows[0]?.default_transaction_read_only === "on";
  } finally {
    await c.end();
  }
}

/**
 * Les autres sessions de ce rôle sur cette base (la console qui tournerait encore, une connexion gardée d'avant le retrait du
 * droit d'écriture). Une session qui vient d'être fermée reste listée un instant : revue jusqu'à `attenteMs`.
 */
export async function autresSessions(c: pg.Client, attenteMs = 3_000): Promise<number> {
  const fin = Date.now() + attenteMs;
  for (;;) {
    const r = await c.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'",
    );
    const n = Number(r.rows[0]?.n ?? 0);
    if (!n || Date.now() >= fin) return n;
    await new Promise((ok) => setTimeout(ok, 300));
  }
}

let curseurs = 0;

/**
 * Les lignes d'une requête, par paquets (un curseur de la transaction ouverte) : une grosse table ne se charge jamais
 * entière en mémoire. À appeler dans une transaction. Un paquet incomplet est le dernier : pas de requête de plus pour le
 * voir vide, et le curseur fini se ferme avec la transaction (chaque requête est un aller et retour vers Neon).
 */
export async function* curseur(c: pg.Client, sql: string, paquet = 500): AsyncGenerator<Record<string, unknown>> {
  const nom = `migration_${++curseurs}`;
  await c.query(`DECLARE ${nom} NO SCROLL CURSOR FOR ${sql}`);
  let fini = false;
  try {
    for (;;) {
      const r = await c.query(`FETCH ${paquet} FROM ${nom}`);
      fini = r.rows.length < paquet;
      yield* r.rows as Record<string, unknown>[];
      if (fini) return;
    }
  } finally {
    if (!fini) await c.query(`CLOSE ${nom}`).catch(() => undefined);
  }
}

/** Le SELECT d'une table de la liste : ses colonnes, dans l'ordre de la liste ; trié par ses colonnes de tri, par point de code. */
export function selectPostgres(table: Table, tri: readonly string[] | null): string {
  const colonnes = table.colonnes.map(([c]) => nomSql(c)).join(", ");
  const ordre = tri?.length
    ? ` ORDER BY ${tri.map((c) => `${nomSql(c)}${table.colonnes.find(([n]) => n === c)?.[1] === "texte" ? ' COLLATE "C"' : ""}`).join(", ")}`
    : "";
  return `SELECT ${colonnes} FROM public.${nomSql(table.nom)}${ordre}`;
}

/**
 * Le schéma, lu dans pg_catalog (information_schema ne montre que les tables sur lesquelles le rôle a un droit : une table
 * d'un autre propriétaire y serait invisible, et resterait chez Neon sans le dire).
 */
export async function lireSchemaPostgres(c: pg.Client): Promise<SchemaLu> {
  const tables = await c.query<{ schema: string; nom: string }>(
    `SELECT n.nspname AS schema, c.relname AS nom FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')`,
  );
  const colonnes = await c.query<{ nom: string; colonne: string; type: string; identite: string }>(
    `SELECT c.relname AS nom, a.attname AS colonne, format_type(a.atttypid, a.atttypmod) AS type, a.attidentity::text AS identite
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attnum`,
  );
  const cles = await c.query<{ nom: string; cle: string[] }>(
    `SELECT c.relname AS nom, array_agg(a.attname::text ORDER BY k.ordre) AS cle
     FROM pg_constraint co JOIN pg_class c ON c.oid = co.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     CROSS JOIN LATERAL unnest(co.conkey) WITH ORDINALITY AS k(attnum, ordre)
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
     WHERE co.contype = 'p' AND n.nspname = 'public' GROUP BY c.relname`,
  );
  const etrangeres = await c.query<{ de: string; vers: string }>(
    `SELECT c.relname AS de, f.relname AS vers FROM pg_constraint co JOIN pg_class c ON c.oid = co.conrelid
     JOIN pg_class f ON f.oid = co.confrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE co.contype = 'f' AND n.nspname = 'public'`,
  );
  const lu: SchemaLu = { tables: new Map(), etrangeres: etrangeres.rows.map((r) => [r.de, r.vers]), ailleurs: [] };
  for (const t of tables.rows) {
    if (t.schema === "public") lu.tables.set(t.nom, { colonnes: new Map(), cle: [] });
    else lu.ailleurs.push(`${t.schema}.${t.nom}`);
  }
  for (const r of colonnes.rows) lu.tables.get(r.nom)?.colonnes.set(r.colonne, { type: r.type, identite: r.identite === "a" });
  for (const r of cles.rows) {
    const t = lu.tables.get(r.nom);
    if (t) t.cle = r.cle;
  }
  return lu;
}

/**
 * Le dernier numéro que l'identité de admin_journal a donné (0 si aucun) : une identité « appelée » a donné last_value ;
 * sinon (neuve, ou remise par RESTART) elle donnera last_value.
 */
export async function identitePostgres(c: pg.Client): Promise<number> {
  const s = (await c.query("SELECT pg_get_serial_sequence($1, $2) AS s", [`public.${nomSql(IDENTITE.table)}`, IDENTITE.colonne])).rows[0]?.s;
  if (typeof s !== "string" || !/^[A-Za-z0-9_."]+$/.test(s)) throw new Refus(`aucune identité sur ${IDENTITE.table}.${IDENTITE.colonne} sous Postgres`);
  const r = (await c.query(`SELECT last_value::text AS dernier, is_called AS appelee FROM ${s}`)).rows[0];
  const dernier = Number(r?.dernier);
  if (!Number.isSafeInteger(dernier)) throw new Refus(`identité illisible : ${IDENTITE.table}.${IDENTITE.colonne}`);
  return r?.appelee ? dernier : Math.max(0, dernier - 1);
}
