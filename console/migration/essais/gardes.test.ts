// Les gardes de la migration de la console (phase 6, lot 6), chacune refusée, et les écarts vus (docs/base-cloudflare/phase-6.md,
// section 4 ; les gardes de noyau/migration.py et de l'ADR-018). Neon est joué par un Postgres local, jamais par Neon.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { basePostgres } from "@/lib/donnees/postgres";
import { type BaseDeRejeu, copier, revenir, verifier } from "../migration";
import { type BaseNeon, SANS_POSTGRES, creerParLeCodeSur, dossierTemporaire, nouvelleBaseNeon } from "./aides";

const CONSOLE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Une base « Neon » de la console, créée par son code, avec quelques lignes. */
async function baseConsole(): Promise<BaseNeon> {
  const neon = await nouvelleBaseNeon();
  const b = basePostgres(neon.url);
  try {
    await creerParLeCodeSur(b);
    await b.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
      "a1", "u1", "Alix", "assistant", "2026-11-30T10:00:00.000Z", "a2", "u1", "Zephi", "assistant", "2026-11-30T10:00:01.000Z");
    await b.ecrire(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "twoFactorEnabled") VALUES (?, ?, ?, ?, ?, ?, ?)`,
      "u1", "Ondine", "ondine@exemple.fr", true, "2026-11-30T10:00:00.123Z", "2026-11-30T10:00:00.456Z", false);
    await b.ecrire(`INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "codeAttendu") VALUES (?, ?, ?, ?, ?, ?, ?)`,
      "s1", "2026-12-30T10:00:00.000Z", "jeton-1", "2026-11-30T10:00:00.000Z", "2026-11-30T10:00:00.000Z", "u1", true);
  } finally {
    await b.fermer();
  }
  return neon;
}

const POOLER = "postgresql://role:motdepasse-tres-secret@ep-calme-matin-a1b2c3-pooler.c-2.eu-central-1.aws.neon.tech/neondb?sslmode=require";

test("une adresse par le regroupement de Neon est refusée, avant toute connexion", async () => {
  const d = dossierTemporaire();
  try {
    const chemin = d.chemin("base.db");
    writeFileSync(d.chemin("locale.db"), "");
    for (const etape of [copier({ neon: POOLER, chemin }), revenir({ neon: POOLER, chemin: d.chemin("locale.db") })]) {
      await assert.rejects(etape, (e: Error) => /regroupement/.test(e.message) && !e.message.includes("secret") && !e.message.includes("neon.tech"));
    }
    await assert.rejects(verifier({ neon: POOLER, chemin, neonAttendu: { agent: { lignes: 0, sha256: "0".repeat(64) } }, attendu: { agent: { lignes: 0, sha256: "0".repeat(64) } } }), /regroupement|absente/);
    assert.equal(existsSync(chemin), false);
  } finally {
    d.effacer();
  }
});

test("une base locale déjà là, même un journal seul, est refusée ; un registre non vide aussi, tant que le lot 4 manque", async () => {
  const d = dossierTemporaire();
  try {
    writeFileSync(d.chemin("base.db-wal"), "");
    await assert.rejects(copier({ neon: POOLER, chemin: d.chemin("base.db") }), /existe déjà/);
    await assert.rejects(copier({ neon: POOLER, chemin: "base.db" }), /chemin absolu/);
    const registre = { cle: "c".repeat(64), entrees: [{ e: "e".repeat(64), quand: 1 }] };
    await assert.rejects(copier({ neon: POOLER, chemin: d.chemin("neuve.db"), registre }), /registre d'effacements a 1 entrée/);
  } finally {
    d.effacer();
  }
});

test("la copie est refusée tant que la base n'est pas en lecture seule, ou qu'une autre session du rôle est ouverte", { skip: SANS_POSTGRES }, async () => {
  const neon = await baseConsole();
  const d = dossierTemporaire();
  try {
    const chemin = d.chemin("base.db");
    await assert.rejects(copier({ neon: neon.url, chemin }), /pas en lecture seule/);
    assert.equal(existsSync(chemin), false, "rien n'est créé avant les gardes");
    await neon.retirer();
    // Une session ouverte avant (la console qui tournerait encore) : refusée.
    const gardee = new pg.Client({ connectionString: neon.url });
    await gardee.connect();
    try {
      await assert.rejects(copier({ neon: neon.url, chemin }), /1 autre\(s\) session\(s\)/);
      // La session de lecture d'une copie refuse toute écriture, même si le rôle peut écrire.
      await assert.rejects(gardee.query("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('x', 'u', 'p', 'm', 'q')"), /read-only/);
    } finally {
      await gardee.end();
    }
    assert.equal(existsSync(chemin), false);
    const r = await copier({ neon: neon.url, chemin });
    assert.deepEqual(r.ecarts, []);
    assert.equal(r.lignes, 4 + 5 + 1, "quatre lignes semées, les cinq rôles de départ et le semis de la console");
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("une base qui n'est pas celle de la console est refusée", { skip: SANS_POSTGRES }, async () => {
  const neon = await nouvelleBaseNeon();
  const d = dossierTemporaire();
  try {
    await neon.executer("CREATE TABLE megga_reglages (cle text PRIMARY KEY, valeur text)");
    await neon.executer("INSERT INTO megga_reglages VALUES ('proprietaire', 'un-client')");
    await neon.retirer();
    await assert.rejects(copier({ neon: neon.url, chemin: d.chemin("base.db") }), /pas celle de la console : il lui manque user, session/);
    await neon.rendre();
    writeFileSync(d.chemin("locale.db"), "");
    await assert.rejects(revenir({ neon: neon.url, chemin: d.chemin("locale.db") }), /pas celle de la console|schéma/);
    assert.equal((await neon.executer("SELECT count(*)::int AS n FROM megga_reglages")).rows[0].n, 1, "rien n'est vidé");
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("une colonne ou une table en trop, une colonne absente, un autre type : refusés et nommés", { skip: SANS_POSTGRES }, async () => {
  const cas: [string, string[], RegExp][] = [
    ["colonne en trop", ["ALTER TABLE agent ADD COLUMN note text"], /colonne en trop : agent\.note/],
    ["colonne absente", ["ALTER TABLE clone_code DROP COLUMN essais"], /colonne absente : clone_code\.essais/],
    ["autre type", ["ALTER TABLE agent ALTER COLUMN couleur TYPE bigint"], /type de agent\.couleur : bigint au lieu de integer/],
    ["table en trop", ["CREATE TABLE public.factures (id integer PRIMARY KEY)"], /table en trop : factures/],
    ["table ailleurs", ["CREATE SCHEMA autre", "CREATE TABLE autre.notes (id integer PRIMARY KEY)"], /table en trop : autre\.notes/],
    ["identité", ["ALTER TABLE admin_journal ALTER COLUMN id SET GENERATED BY DEFAULT"], /identité de admin_journal\.id/],
  ];
  for (const [nom, ordres, attendu] of cas) {
    const neon = await baseConsole();
    const d = dossierTemporaire();
    try {
      for (const o of ordres) await neon.executer(o);
      await neon.retirer();
      await assert.rejects(copier({ neon: neon.url, chemin: d.chemin("base.db") }), attendu, nom);
      assert.equal(existsSync(d.chemin("base.db")), false, nom);
    } finally {
      d.effacer();
      await neon.fermer();
    }
  }
});

test("la vérification voit Neon changé, une copie retouchée, une date ou un booléen d'une autre forme", { skip: SANS_POSTGRES }, async () => {
  const neon = await baseConsole();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const r = await copier({ neon: neon.url, chemin });
    const verif = () => verifier({ neon: neon.url, chemin, neonAttendu: r.neon, attendu: r.attendu, touchees: r.touchees });
    const db = new DatabaseSync(chemin);
    // Les tables que Litestream ajoute à une base qu'il recopie, présentes dans une base restaurée : pas des données de la console.
    db.exec("CREATE TABLE _litestream_seq (id INTEGER PRIMARY KEY, seq INTEGER); CREATE TABLE _litestream_lock (id INTEGER)");
    assert.deepEqual((await verif()).ecarts, []);
    await assert.rejects(verifier({ neon: neon.url, chemin, neonAttendu: {}, attendu: r.attendu }), /empreintes de la copie manquent/);
    // Une date que Better Auth ne relirait pas comme il faut (sans « T », sans millisecondes, sans « Z ») : la même heure, une autre forme.
    db.exec(`UPDATE session SET "expiresAt" = '2026-12-30 10:00:00'`);
    // Un booléen en texte.
    db.exec(`UPDATE "user" SET "emailVerified" = 'true'`);
    db.close();
    const v = await verif();
    assert.deepEqual(v.ecarts_recopie, ["session", "user"]);
    assert.deepEqual(v.ecarts_hasard, ["session", "user"]);
    assert.deepEqual(v.ecarts, ["session", "user"]);
    assert.deepEqual(v.ecarts_neon, []);
    // Le droit d'écriture rendu pendant la migration : rien ne bascule.
    await neon.rendre();
    await assert.rejects(verif(), /rendu pendant la migration/);
    // Neon changé après la copie : vu.
    await neon.executer("UPDATE agent SET prenom = 'Alix bis' WHERE id = 'a1'");
    await neon.retirer();
    assert.deepEqual((await verif()).ecarts_neon, ["agent"]);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("le registre rejoué sur la copie : les tables touchées, comparées par leurs empreintes seules à la vérification", { skip: SANS_POSTGRES }, async () => {
  const neon = await baseConsole();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const registre = { cle: "c".repeat(64), entrees: [{ e: "e".repeat(64), quand: 1 }] };
    // Un rejeu d'essai, au contrat du rejeu (la base dans sa transaction) : il efface les agents de u1.
    const rejouer = async (base: BaseDeRejeu) => {
      const n = (await base.ecrire("DELETE FROM agent WHERE utilisateur = ?", "u1")).changements;
      return { effacees: 1, lignes: n };
    };
    const r = await copier({ neon: neon.url, chemin, registre, rejouer });
    assert.deepEqual(r.touchees, ["agent"]);
    assert.equal(r.effacees, 1);
    assert.equal(r.attendu.agent.lignes, 0);
    assert.equal(r.neon.agent.lignes, 2);
    assert.deepEqual((await verifier({ neon: neon.url, chemin, neonAttendu: r.neon, attendu: r.attendu, touchees: r.touchees })).ecarts, []);
    // Sans les tables touchées, les lignes au hasard voient l'écart avec Neon.
    assert.deepEqual((await verifier({ neon: neon.url, chemin, neonAttendu: r.neon, attendu: r.attendu, touchees: [] })).ecarts, ["agent"]);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("le retour : un NUL assaini et compté ; une date non conforme refusée sans rien changer chez Neon ; une autre session refusée", { skip: SANS_POSTGRES }, async () => {
  const neon = await baseConsole();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const r = await copier({ neon: neon.url, chemin });
    await neon.rendre();
    // Une date d'une autre forme sous SQLite : refusée, nommée ; la transaction annulée, Neon intact.
    let db = new DatabaseSync(chemin);
    db.exec(`UPDATE session SET "expiresAt" = '2026-12-30 10:00:00'`);
    db.close();
    await assert.rejects(revenir({ neon: neon.url, chemin }), /valeur non conforme sous SQLite : session\.expiresAt \(date\)/);
    assert.equal((await neon.executer("SELECT count(*)::int AS n FROM agent")).rows[0].n, 2);
    assert.equal((await neon.executer('SELECT "expiresAt"::text AS e FROM session')).rows[0].e, "2026-12-30 10:00:00+00");
    db = new DatabaseSync(chemin);
    db.exec(`UPDATE session SET "expiresAt" = '2026-12-30T10:00:00.000Z'`);
    // Un NUL dans un texte : SQLite le garde, Postgres le refuse ; le retour le retire et le compte.
    db.prepare("UPDATE agent SET prenom = ? WHERE id = 'a1'").run("Al\u0000ix");
    db.close();
    // Une autre session du rôle ouverte : refusée.
    const gardee = new pg.Client({ connectionString: neon.url });
    await gardee.connect();
    try {
      await assert.rejects(revenir({ neon: neon.url, chemin }), /autre\(s\) session\(s\)/);
    } finally {
      await gardee.end();
    }
    const rr = await revenir({ neon: neon.url, chemin });
    assert.deepEqual(rr.ecarts, []);
    assert.deepEqual(rr.assainies, { agent: 1 });
    assert.equal((await neon.executer("SELECT prenom FROM agent WHERE id = 'a1'")).rows[0].prenom, "Alix");
    assert.equal(r.neon.agent.lignes, 2);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

// MIGRATION_OUTIL : l'outil construit en un fichier pour l'image (migration/construire.mjs, lot 3), lancé comme dans
// l'image : par Node seul, NODE_ENV à production et CONSOLE_IMAGE à 1. Sans elle, la source sous le chargeur.
const OUTIL = process.env.MIGRATION_OUTIL;

/** La commande, comme l'amorce la lancera : rend son code, sa sortie et sa sortie d'erreur. */
function commande(args: string[], env: Record<string, string>, entree = "{}") {
  const p = spawnSync(
    process.execPath,
    OUTIL ? [OUTIL, ...args] : ["--conditions=react-server", "--disable-warning=ExperimentalWarning", "--import", "./scripts/chargeur.mjs", "migration/commande.ts", ...args],
    // Un environnement réduit : l'adresse ne passe que par DATABASE_URL_NEON, comme l'objet la donne au service « migration ».
    {
      cwd: CONSOLE,
      input: entree,
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "", ...(OUTIL ? { NODE_ENV: "production", CONSOLE_IMAGE: "1" } : {}), ...env } as unknown as NodeJS.ProcessEnv,
      timeout: 120_000,
    },
  );
  return { code: p.status, sortie: p.stdout, erreur: p.stderr };
}

test("la commande : un usage faux rend 2 ; une adresse ne sort jamais, ni dans une raison ni dans une trace", async () => {
  const d = dossierTemporaire();
  try {
    assert.equal(commande(["copier"], {}).code, 2);
    for (const adresse of [
      "postgresql://role:motdepasse-tres-secret@127.0.0.1:1/base_inconnue",
      "postgresql://role:debut@FIN-DU-SECRET:suite@hote-fictif.example.invalid/base",
      POOLER,
    ]) {
      const p = commande(["copier", d.chemin("base.db")], { DATABASE_URL_NEON: adresse });
      assert.equal(p.code, 1, p.erreur);
      const tout = p.sortie + p.erreur;
      for (const secret of ["motdepasse-tres-secret", "FIN-DU-SECRET", "hote-fictif", "127.0.0.1", "neon.tech", "suite"]) assert.ok(!tout.includes(secret), `${secret} est sorti`);
      assert.equal(p.sortie, "");
      const ligne = JSON.parse(p.erreur.trim().split("\n").at(-1)!) as { evt: string; raison: string };
      assert.equal(ligne.evt, "migration_refus");
      assert.ok(ligne.raison.length > 0);
    }
  } finally {
    d.effacer();
  }
});

test("la commande : copier, verifier et revenir, chacune une ligne JSON", { skip: SANS_POSTGRES }, async () => {
  const neon = await baseConsole();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const env = { DATABASE_URL_NEON: neon.url };
    const c = commande(["copier", chemin], env, JSON.stringify({ registre: { cle: null, entrees: [] } }));
    assert.equal(c.code, 0, c.erreur);
    const copie = JSON.parse(c.sortie.trim().split("\n").at(-1)!) as { evt: string; ecarts: string[]; neon: object; attendu: object; touchees: string[] };
    assert.equal(copie.evt, "migration_copier");
    assert.deepEqual(copie.ecarts, []);
    const v = commande(["verifier", chemin], env, JSON.stringify({ neon: copie.neon, attendu: copie.attendu, touchees: copie.touchees }));
    assert.equal(v.code, 0, v.erreur);
    assert.deepEqual((JSON.parse(v.sortie.trim()) as { ecarts: string[] }).ecarts, []);
    await neon.rendre();
    // Sans les empreintes de Neon que l'objet garde : refusé, avant toute connexion (relecture de la PR 315).
    const sans = commande(["revenir", chemin], env, JSON.stringify({ registre: { entrees: [] } }));
    assert.equal(sans.code, 1);
    assert.match(sans.erreur, /empreintes de Neon absentes/);
    const rr = commande(["revenir", chemin], env, JSON.stringify({ registre: { entrees: [] }, neon: copie.neon }));
    assert.equal(rr.code, 0, rr.erreur);
    assert.deepEqual((JSON.parse(rr.sortie.trim()) as { evt: string; ecarts: string[] }).ecarts, []);
    // Un mauvais mot de passe : le code de Postgres, jamais le mot de passe.
    const faux = new URL(neon.url);
    faux.password = "mauvais-mot-de-passe-secret";
    const p = commande(["revenir", chemin], { DATABASE_URL_NEON: faux.toString() }, JSON.stringify({ neon: copie.neon }));
    assert.equal(p.code, 1);
    assert.ok(!(p.sortie + p.erreur).includes("mauvais-mot-de-passe-secret"));
    assert.match(p.erreur, /Postgres 28P01/);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});
