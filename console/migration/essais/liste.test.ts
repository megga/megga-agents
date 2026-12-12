// La liste explicite (liste.ts) est exactement le schéma que crée le code de la console, sous SQLite et sous Postgres : une
// table ou une colonne ajoutée à la console fait échouer cet essai, avant de faire refuser une migration. Et ses comptes
// sont ceux mesurés chez Neon le 30.11.2026 (docs/base-cloudflare/mesures/console-neon-2026-11-30.json), plus les colonnes
// que la console a ajoutées depuis, chacune nommée ci-dessous.

import assert from "node:assert/strict";
import { test } from "node:test";
import { basePostgres } from "@/lib/donnees/postgres";
import { TABLES } from "../liste";
import { creerParLeCode, lireSchemaSqlite, ouvrirLocale } from "../locale";
import { lireSchemaPostgres, sessionDeLecture } from "../postgres";
import { ecartsDeSchema } from "../schema";
import { SANS_POSTGRES, creerParLeCodeSur, dossierTemporaire, nouvelleBaseNeon } from "./aides";

// Le nombre de colonnes de chaque table, mesuré chez Neon le 30.11.2026 (colonnes_par_table, en lecture seule, le catalogue seul),
// plus session.courrielLe : une date, ajoutée par la PR 298 (déployée le 30.11.2026 à 20 h 08 UTC, après la mesure), que Better
// Auth ajoute chez Neon au premier démarrage de cette console (estimé : à vérifier par la mesure de la bascule, lot 8) ;
// plus compte_accord : cinq textes, les accords d'un compte (lot 1 de l'audit, 01.12.2026), table que la console crée chez Neon
// à son premier démarrage (preparer, CREATE TABLE IF NOT EXISTS), comme toutes les siennes ; plus clone_inscription_defaite :
// deux textes, le compte d'une inscription défaite que le registre a refusé d'effacer (relecture de la PR 329), créée de même ;
// plus admin_clone_remboursement : onze textes et un entier, les remboursements des clones par l'équipe (lot 3 de l'audit,
// 3.6), créée de même ; plus clone_accord_cle : trois textes, l'état d'une page d'accord de WooCommerce et son titulaire
// (sous-lot 26.8), créée de même.
const COLONNES_CHEZ_NEON: Record<string, number> = {
  clone_support: 3, agent: 8, clone_appareil: 3, admin_journal: 8, usage_agent: 3, passkey: 11, clone_compte: 4, compte_photo: 5,
  admin_clone_relance: 3, clone_code: 4, account: 13, clone_adresse: 6, user: 12, twoFactor: 7, compte_connexion: 2, admin_semis: 1,
  admin_membre: 7, compte_fournisseur: 5, clone_activite_attente: 4, verification: 6, session: 14 + 1, admin_invitation: 13, clone_depart: 4,
  admin_role: 7, clone_demande: 2, compte_accord: 5, clone_inscription_defaite: 2, admin_clone_remboursement: 12,
  clone_accord_cle: 3,
};

test("la liste a les comptes mesurés chez Neon, plus session.courrielLe, compte_accord, clone_inscription_defaite, admin_clone_remboursement et clone_accord_cle : 29 tables, leurs colonnes, 140 textes, 18 dates, 13 entiers, 6 booléens, une identité", () => {
  const genres: Record<string, number> = {};
  for (const t of TABLES) for (const [, g] of t.colonnes) genres[g] = (genres[g] ?? 0) + 1;
  assert.equal(TABLES.length, 25 + 4);
  assert.deepEqual(genres, { texte: 119 + 5 + 2 + 11 + 3, date: 17 + 1, entier: 12 + 1, booleen: 6, identite: 1 });
  assert.deepEqual(Object.fromEntries(TABLES.map((t) => [t.nom, t.colonnes.length])), COLONNES_CHEZ_NEON);
  assert.equal(new Set(TABLES.map((t) => t.nom)).size, 25 + 4);
  assert.deepEqual(TABLES.filter((t) => !t.cle.length).map((t) => t.nom), ["clone_demande"]);
});

test("le code de la console crée exactement la liste sous SQLite", async () => {
  const d = dossierTemporaire();
  try {
    await creerParLeCode(d.chemin("base.db"));
    const db = ouvrirLocale(d.chemin("base.db"), true);
    try {
      assert.deepEqual(ecartsDeSchema(lireSchemaSqlite(db), "sqlite"), []);
    } finally {
      db.close();
    }
  } finally {
    d.effacer();
  }
});

test("le code de la console crée exactement la liste sous Postgres", { skip: SANS_POSTGRES }, async () => {
  const neon = await nouvelleBaseNeon();
  try {
    const b = basePostgres(neon.url);
    await creerParLeCodeSur(b);
    await b.fermer();
    const c = await sessionDeLecture(neon.url);
    try {
      assert.deepEqual(ecartsDeSchema(await lireSchemaPostgres(c), "postgres"), []);
    } finally {
      await c.end();
    }
  } finally {
    await neon.fermer();
  }
});
