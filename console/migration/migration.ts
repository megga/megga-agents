// La migration de la base de la console, de Neon (Postgres) vers SQLite, et son retour arrière (phase 6, lot 6 ;
// docs/base-cloudflare/phase-6.md, sections 4 et 7 ; le protocole de l'ADR-017, celui de noyau/migration.py, avec les gardes
// de l'ADR-018). Une bibliothèque ; la commande (commande.ts) la sert au service « migration » de l'amorce (lot 3).
//
// - copier : la base Neon en lecture seule par défaut et aucune autre session de son rôle ouverte sur elle ; lue en session
//   default_transaction_read_only, dans un seul instantané REPEATABLE READ ; la garde propre de la console, puis son schéma
//   exactement celui de la liste ; ses empreintes ; une base SQLite vide, créée par le code de la console (jamais par une
//   copie du schéma de Postgres), remplie dans une seule transaction avec les formes qu'y écrivent Better Auth et la console ;
//   l'identité de admin_journal gardée ; les empreintes de la copie identiques, et 100 lignes au hasard par table égales en
//   entier ; puis le registre d'effacements rejoué (avant la recopie) et les empreintes attendues de la recopie.
// - verifier : après une vraie restauration depuis R2 (l'amorce) : Neon toujours en lecture seule et inchangé depuis la copie,
//   la base restaurée égale aux empreintes attendues, et 100 lignes au hasard par table comparées à Neon.
// - revenir : la base Neon rendue à l'écriture et sans autre session ; ses tables vidées et remplies depuis la base locale dans
//   une seule transaction (OVERRIDING SYSTEM VALUE pour admin_journal.id, puis l'identité remise au-dessus) ; le registre
//   rejoué sur Neon ; puis ses empreintes égales à celles de la base locale, et 100 lignes au hasard.
//
// Rien ne sort qu'on ne puisse journaliser : des noms de tables, des comptes, des durées, des empreintes (des hachés, remis
// à l'objet seul), jamais une adresse ni une valeur.

import type { DatabaseSync } from "node:sqlite";
import type pg from "pg";
import { type Empreintes, comparer, empreintesPostgres, empreintesSqlite, empreintesValides, ligneDePostgres } from "./empreintes";
import { versPostgres } from "./formes";
import { LIGNES_AU_HASARD, lignesAuHasard } from "./hasard";
import { IDENTITE, TABLES, nomSql } from "./liste";
import {
  baseLocaleExiste,
  creerParLeCode,
  effacerLocale,
  exigerChemin,
  identiteSqlite,
  lignesSqlite,
  lireSchemaSqlite,
  ouvrirLocale,
  selectSqlite,
} from "./locale";
import {
  autresSessions,
  curseur,
  identitePostgres,
  lectureSeuleParDefaut,
  lireSchemaPostgres,
  selectPostgres,
  sessionDEcriture,
  sessionDeLecture,
  verifierAdresse,
} from "./postgres";
import { Refus } from "./refus";
import { exigerConsole, exigerListe } from "./schema";

/** Le registre d'effacements de la console, tel que la réserve le rend (GET /_effacements) : {cle, entrees}. */
export type Registre = { cle?: unknown; entrees?: unknown };

/**
 * Le rejeu du registre sur une base : `cible` est le chemin de la base SQLite (la copie) ou l'adresse de Neon (le retour).
 * Il rend le nombre de personnes effacées et de lignes touchées. Il n'existe pas encore pour la console (lot 4, D6) : sans
 * lui, un registre non vide fait refuser l'étape, jamais oublier un effacement.
 */
export type Rejeu = (cible: string, registre: Registre) => Promise<{ effacees: number; lignes: number }>;

type Durees = Record<string, number>;

async function chrono<T>(durees: Durees, nom: string, f: () => Promise<T> | T): Promise<T> {
  const t = performance.now();
  try {
    return await f();
  } finally {
    durees[nom] = Math.round(performance.now() - t) / 1000;
  }
}

function entrees(registre: Registre | undefined): unknown[] {
  const e = registre?.entrees ?? [];
  if (!Array.isArray(e)) throw new Refus("registre d'effacements invalide");
  return e;
}

function exigerRejeu(registre: Registre | undefined, rejouer: Rejeu | undefined): void {
  const n = entrees(registre).length;
  if (n && !rejouer) throw new Refus(`le registre d'effacements a ${n} entrée(s), et la console ne sait pas encore le rejouer (lot 4) : rien n'est fait`);
}

const total = (e: Empreintes) => Object.values(e).reduce((s, x) => s + x.lignes, 0);

/** Des écarts de lignes tirées au hasard, par table, et le nombre de lignes comparées. */
async function auHasard(
  noms: Iterable<string>,
  source: "postgres" | "sqlite",
  c: pg.Client,
  db: DatabaseSync,
): Promise<{ ecarts: string[]; comparees: number }> {
  const ecarts: string[] = [];
  let comparees = 0;
  const voulues = new Set(noms);
  for (const table of TABLES) {
    if (!voulues.has(table.nom)) continue;
    const r = await lignesAuHasard(table, source, c, db, LIGNES_AU_HASARD);
    comparees += r.comparees;
    if (r.ecarts) ecarts.push(table.nom);
  }
  return { ecarts: ecarts.sort(), comparees };
}

/**
 * Les lignes de Neon écrites dans la base locale (déjà créée par le code), dans une seule transaction : les lignes que
 * preparer a semées sont retirées, chaque table remplie dans l'ordre de la liste, puis sqlite_sequence porte le dernier
 * numéro que l'identité de Neon a donné (une ligne effacée du journal ne voit jamais son numéro redonné). Rend le nombre
 * de lignes.
 */
async function remplirLocale(c: pg.Client, db: DatabaseSync): Promise<number> {
  let n = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM ${nomSql(table.nom)}`);
    for (const table of TABLES) {
      const colonnes = table.colonnes.map(([col]) => col);
      const inserer = db.prepare(`INSERT INTO ${nomSql(table.nom)} (${colonnes.map(nomSql).join(", ")}) VALUES (${colonnes.map(() => "?").join(", ")})`);
      for await (const r of curseur(c, selectPostgres(table, null))) {
        const ligne = ligneDePostgres(table, r);
        inserer.run(...colonnes.map((col) => ligne[col] as string | number | null));
        n++;
      }
    }
    const dernier = await identitePostgres(c);
    const present = identiteSqlite(db);
    db.prepare("DELETE FROM sqlite_sequence WHERE name = ?").run(IDENTITE.table);
    db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(IDENTITE.table, Math.max(dernier, present));
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
  return n;
}

export type ResumeCopie = {
  ok: true;
  lignes: number;
  tables: number;
  neon: Empreintes;
  attendu: Empreintes;
  touchees: string[];
  effacees: number;
  ecarts: string[];
  comparees: number;
  tronquees: Record<string, number>;
  durees: Durees;
};

/**
 * La copie de Neon dans une base SQLite vide (plan, 6.2, étape 3). `neon` : l'adresse de la base Neon de la console ;
 * `chemin` : la base locale, qui ne doit pas exister. Rend le résumé, avec les empreintes de Neon et celles attendues de la
 * recopie (après le rejeu du registre). Un refus après la création de la base locale l'efface : rien n'est laissé.
 */
export async function copier(o: { neon: string | undefined; chemin: string; registre?: Registre; rejouer?: Rejeu }): Promise<ResumeCopie> {
  const durees: Durees = {};
  const chemin = exigerChemin(o.chemin);
  if (baseLocaleExiste(chemin)) throw new Refus("la base locale existe déjà : la copie part d'une base vide");
  exigerRejeu(o.registre, o.rejouer);
  const url = verifierAdresse(o.neon);
  if (!(await lectureSeuleParDefaut(url))) {
    throw new Refus("la base Neon n'est pas en lecture seule : retirer son droit d'écriture (scripts/droits_neon_console.py retirer) avant la copie");
  }
  const c = await sessionDeLecture(url);
  let creee = false;
  try {
    const autres = await autresSessions(c);
    if (autres) throw new Refus(`${autres} autre(s) session(s) du rôle ouverte(s) sur la base Neon : la console tourne encore ? (droits_neon_console.py retirer les ferme)`);
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const schema = await lireSchemaPostgres(c);
    exigerConsole(schema);
    exigerListe(schema, "postgres", "Neon");
    const tronquees: Record<string, number> = {};
    const neon = await chrono(durees, "empreintes_neon", () => empreintesPostgres(c, tronquees));
    creee = true;
    await chrono(durees, "schema", () => creerParLeCode(chemin));
    const db = ouvrirLocale(chemin, false);
    let copie: Empreintes;
    let lignes: number;
    let hasard: { ecarts: string[]; comparees: number };
    try {
      exigerListe(lireSchemaSqlite(db), "sqlite", "la base que crée le code de la console");
      lignes = await chrono(durees, "copie", () => remplirLocale(c, db));
      copie = await chrono(durees, "empreintes_copie", () => empreintesSqlite(db));
      const ecarts = comparer(neon, copie);
      if (ecarts.length) throw new Refus(`la copie diffère de Neon dans ${ecarts.length} table(s) : ${ecarts.slice(0, 5).join(", ")}`);
      hasard = await chrono(durees, "lignes_au_hasard", () => auHasard(Object.keys(neon), "postgres", c, db));
      if (hasard.ecarts.length) throw new Refus(`des lignes de la copie diffèrent de Neon dans ${hasard.ecarts.length} table(s) : ${hasard.ecarts.slice(0, 5).join(", ")}`);
    } finally {
      db.close();
    }
    await c.query("COMMIT");
    // Le rejeu, avant la recopie : une personne effacée n'entre jamais dans R2.
    const rejeu = entrees(o.registre).length && o.rejouer
      ? await chrono(durees, "rejeu", () => o.rejouer!(chemin, o.registre!))
      : { effacees: 0, lignes: 0 };
    let attendu = copie;
    if (rejeu.lignes) {
      const apres = ouvrirLocale(chemin, true);
      try {
        attendu = empreintesSqlite(apres);
      } finally {
        apres.close();
      }
    }
    return {
      ok: true, lignes, tables: TABLES.length, neon, attendu, touchees: comparer(copie, attendu), effacees: rejeu.effacees, ecarts: [],
      comparees: hasard.comparees, tronquees, durees,
    };
  } catch (e) {
    if (creee) effacerLocale(chemin);
    throw e;
  } finally {
    await c.end().catch(() => undefined);
  }
}

export type ResumeVerification = {
  ok: true;
  ecarts: string[];
  ecarts_neon: string[];
  ecarts_recopie: string[];
  ecarts_hasard: string[];
  comparees: number;
  tables: number;
  lignes: number;
  durees: Durees;
};

/**
 * La réconciliation après une vraie restauration depuis R2 (plan, 6.2, étape 4) : `ecarts` liste les tables où Neon a changé
 * depuis la copie, où la base restaurée diffère de l'attendu, ou dont une ligne tirée au hasard diffère de Neon (sauf les
 * tables que le rejeu du registre a touchées, couvertes par leurs empreintes). La base locale n'est jamais écrite.
 */
export async function verifier(o: { neon: string | undefined; chemin: string; neonAttendu: unknown; attendu: unknown; touchees?: unknown }): Promise<ResumeVerification> {
  const durees: Durees = {};
  const chemin = exigerChemin(o.chemin);
  const neonAttendu = empreintesValides(o.neonAttendu);
  const attendu = empreintesValides(o.attendu);
  if (!neonAttendu || !attendu) throw new Refus("les empreintes de la copie manquent");
  const touchees = Array.isArray(o.touchees) ? o.touchees.map(String) : [];
  const url = verifierAdresse(o.neon);
  if (!(await lectureSeuleParDefaut(url))) throw new Refus("le droit d'écriture de la base Neon a été rendu pendant la migration : rien ne bascule");
  const db = ouvrirLocale(chemin, true);
  try {
    exigerListe(lireSchemaSqlite(db), "sqlite", "la base restaurée");
    // Toutes les lectures de la base restaurée dans un seul instantané : les empreintes et les lignes tirées au hasard.
    db.exec("BEGIN");
    const c = await sessionDeLecture(url);
    try {
      await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const schema = await lireSchemaPostgres(c);
      exigerConsole(schema);
      exigerListe(schema, "postgres", "Neon");
      const neon = await chrono(durees, "empreintes_neon", () => empreintesPostgres(c));
      const recopie = await chrono(durees, "empreintes_recopie", () => empreintesSqlite(db));
      const ecartsNeon = comparer(neonAttendu, neon);
      const ecartsRecopie = comparer(attendu, recopie);
      const hasard = await chrono(durees, "lignes_au_hasard", () => auHasard(Object.keys(neon).filter((n) => !touchees.includes(n)), "postgres", c, db));
      await c.query("COMMIT");
      return {
        ok: true, ecarts: [...new Set([...ecartsNeon, ...ecartsRecopie, ...hasard.ecarts])].sort(), ecarts_neon: ecartsNeon, ecarts_recopie: ecartsRecopie,
        ecarts_hasard: hasard.ecarts, comparees: hasard.comparees, tables: TABLES.length, lignes: total(recopie), durees,
      };
    } finally {
      await c.end().catch(() => undefined);
    }
  } finally {
    db.close();
  }
}

/** Au plus 60 000 paramètres par INSERT (Postgres en accepte 65 535), et 500 lignes. */
function paquetDe(colonnes: number): number {
  return Math.max(1, Math.min(500, Math.floor(60_000 / colonnes)));
}

/**
 * Les tables de Neon vidées et remplies depuis la base locale, dans une seule transaction, toutes les tables verrouillées
 * (30 s d'attente au plus) ; admin_journal.id gardé (OVERRIDING SYSTEM VALUE), puis l'identité remise au-dessus du
 * dernier numéro que SQLite a donné. Rend le nombre de lignes.
 */
async function remplirNeon(c: pg.Client, db: DatabaseSync, assainies: Record<string, number>, comptesLocaux: number): Promise<number> {
  let n = 0;
  await c.query("BEGIN READ WRITE");
  try {
    await c.query("SET LOCAL lock_timeout = '30s'");
    await c.query(`LOCK TABLE ${TABLES.map((t) => `public.${nomSql(t.nom)}`).join(", ")} IN ACCESS EXCLUSIVE MODE`);
    // Une base locale sans aucun compte ne remplace jamais une base Neon qui en a, comme le noyau refuse un export sans
    // données pour une base qui en a (noyau/stockage.py). Une console démarrée à vide, ou les restes d'une tentative
    // abandonnée, videraient chez Neon les comptes, les sessions, les clés et le journal, puis la comparaison, faite après
    // l'écriture, rendrait « aucun écart ». Compté sous le verrou : rien ne change entre ce compte et l'effacement.
    if (comptesLocaux === 0) {
      const { rows } = await c.query<{ n: string }>(`SELECT count(*) AS n FROM public.${nomSql("user")}`);
      const chezNeon = Number(rows[0]?.n ?? 0);
      if (chezNeon > 0) throw new Refus(`la base locale n'a aucun compte, la base Neon en a ${chezNeon} : rien n'est ramené`);
    }
    for (const table of [...TABLES].reverse()) await c.query(`DELETE FROM public.${nomSql(table.nom)}`);
    for (const table of TABLES) {
      const colonnes = table.colonnes.map(([col]) => col);
      const systeme = colonnes.includes(IDENTITE.colonne) && table.nom === IDENTITE.table ? " OVERRIDING SYSTEM VALUE" : "";
      const a = { n: 0 };
      const paquet = paquetDe(colonnes.length);
      let lot: unknown[][] = [];
      const ecrire = async () => {
        if (!lot.length) return;
        const valeurs = lot.map((_, i) => `(${colonnes.map((__, j) => `$${i * colonnes.length + j + 1}`).join(", ")})`).join(", ");
        await c.query(`INSERT INTO public.${nomSql(table.nom)} (${colonnes.map(nomSql).join(", ")})${systeme} VALUES ${valeurs}`, lot.flat());
        n += lot.length;
        lot = [];
      };
      for (const l of lignesSqlite(db, selectSqlite(table, null))) {
        lot.push(table.colonnes.map(([col, g]) => versPostgres(g, l[col] ?? null, `${table.nom}.${col}`, a)));
        if (lot.length >= paquet) await ecrire();
      }
      await ecrire();
      if (a.n) assainies[table.nom] = a.n;
    }
    const prochain = identiteSqlite(db) + 1;
    if (!Number.isSafeInteger(prochain)) throw new Refus("identité hors des bornes");
    await c.query(`ALTER TABLE public.${nomSql(IDENTITE.table)} ALTER COLUMN ${nomSql(IDENTITE.colonne)} RESTART WITH ${prochain}`);
    const fin = await c.query("COMMIT");
    // Sur une transaction en erreur, Postgres répond ROLLBACK à COMMIT, sans erreur : rien n'est validé.
    if (fin.command !== "COMMIT") throw new Refus("le retour n'a pas été validé par Neon");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  }
  return n;
}

export type ResumeRetour = {
  ok: true;
  ecarts: string[];
  ecarts_empreintes: string[];
  ecarts_hasard: string[];
  comparees: number;
  lignes: number;
  tables: number;
  effacees: number;
  touchees: string[];
  assainies: Record<string, number>;
  durees: Durees;
};

/**
 * Le retour arrière (plan, 6.2, étape 8) : la base locale ramenée dans Neon, puis comparée. `ecarts` vide : la console peut
 * repartir sur Neon ; sinon, elle reste sur l'option B. La base locale doit déjà être restaurée et son registre rejoué :
 * c'est au service « migration » de le faire avant (l'amorce lui passe la main sans rien restaurer). Une base locale sans
 * aucun compte est refusée quand Neon en a (remplirNeon).
 */
export async function revenir(o: { neon: string | undefined; chemin: string; registre?: Registre; rejouer?: Rejeu }): Promise<ResumeRetour> {
  const durees: Durees = {};
  const chemin = exigerChemin(o.chemin);
  if (!baseLocaleExiste(chemin)) throw new Refus("base locale absente : rien à ramener");
  exigerRejeu(o.registre, o.rejouer);
  const url = verifierAdresse(o.neon);
  if (await lectureSeuleParDefaut(url)) {
    throw new Refus("la base Neon est encore en lecture seule : lui rendre son droit d'écriture (scripts/droits_neon_console.py rendre) avant le retour");
  }
  const db = ouvrirLocale(chemin, true);
  try {
    exigerListe(lireSchemaSqlite(db), "sqlite", "la base locale");
    // Toutes les lectures de la base locale dans un seul instantané : ses empreintes, ce qui part chez Neon, les lignes au hasard.
    db.exec("BEGIN");
    const source = await chrono(durees, "empreintes_locale", () => empreintesSqlite(db));
    const assainies: Record<string, number> = {};
    let lignes: number;
    const e = await sessionDEcriture(url);
    try {
      const autres = await autresSessions(e);
      if (autres) throw new Refus(`${autres} autre(s) session(s) du rôle ouverte(s) sur la base Neon : la console tourne encore ? rien n'est ramené`);
      const schema = await lireSchemaPostgres(e);
      exigerConsole(schema);
      exigerListe(schema, "postgres", "Neon");
      lignes = await chrono(durees, "copie", () => remplirNeon(e, db, assainies, source.user?.lignes ?? 0));
    } finally {
      await e.end().catch(() => undefined);
    }
    const rejeu = entrees(o.registre).length && o.rejouer ? await chrono(durees, "rejeu", () => o.rejouer!(url, o.registre!)) : { effacees: 0, lignes: 0 };
    const c = await sessionDeLecture(url);
    try {
      await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const neon = await chrono(durees, "empreintes_neon", () => empreintesPostgres(c));
      const ecarts = comparer(source, neon);
      const hasard = await chrono(durees, "lignes_au_hasard", () => auHasard(Object.keys(source), "sqlite", c, db));
      await c.query("COMMIT");
      return {
        ok: true, ecarts: [...new Set([...ecarts, ...hasard.ecarts])].sort(), ecarts_empreintes: ecarts, ecarts_hasard: hasard.ecarts,
        comparees: hasard.comparees, lignes, tables: TABLES.length, effacees: rejeu.effacees, touchees: [], assainies, durees,
      };
    } finally {
      await c.end().catch(() => undefined);
    }
  } finally {
    db.close();
  }
}

export { Refus, raison } from "./refus";
export type { Empreintes } from "./empreintes";
