// Le retour vers Neon ne vide jamais la base Neon sur la foi d'une mauvaise base locale (relecture de la phase 6,
// docs/base-cloudflare/relecture-phase-6.md) : une base locale sans aucun compte, ou une base Neon qui n'a plus la forme
// de la console, font refuser le retour avant toute écriture. Contre un Postgres local qui joue Neon, jamais Neon.

import assert from "node:assert/strict";
import { test } from "node:test";
import { noter } from "@/lib/admin/journal";
import type { Base } from "@/lib/donnees/base";
import { basePostgres } from "@/lib/donnees/postgres";
import { baseSqlite } from "@/lib/donnees/sqlite";
import { revenir } from "../migration";
import { Appareil, COURRIEL, MOT_DE_PASSE, SANS_POSTGRES, type BaseNeon, apiSur, creerParLeCodeSur, dossierTemporaire, nouvelleBaseNeon, sansReseau } from "./aides";

/** La console sur « Neon » : ses tables par son code, un compte inscrit par Better Auth, une ligne au journal. */
async function consoleSurNeon(neon: BaseNeon): Promise<void> {
  const b: Base = basePostgres(neon.url);
  try {
    await creerParLeCodeSur(b);
    const a = new Appareil();
    const r = await apiSur(b).signUpEmail({ body: { name: "Ondine", email: COURRIEL, password: MOT_DE_PASSE }, headers: a.entetes(), asResponse: true });
    assert.ok(r.ok, `inscription : ${r.status}`);
    await noter(b, { qui: null, courriel: null, action: "essai.avant-le-retour", cible: null, resultat: "ok", detail: {} });
  } finally {
    await b.fermer();
  }
}

/** Ce que Neon garde de la console : ses comptes et son journal. */
async function ceQueNeonGarde(neon: BaseNeon): Promise<{ comptes: string[]; journal: string[] }> {
  const comptes = (await neon.executer('SELECT email FROM "user" ORDER BY email')).rows.map((l) => String(l.email));
  const journal = (await neon.executer("SELECT action FROM admin_journal ORDER BY id")).rows.map((l) => String(l.action));
  return { comptes, journal };
}

/** Une base locale neuve, créée par le code de la console (ce que fait pret() au démarrage) : ses tables, aucun compte. */
async function baseLocaleNeuve(chemin: string): Promise<void> {
  const b = baseSqlite(chemin);
  try {
    await creerParLeCodeSur(b);
  } finally {
    await b.fermer();
  }
}

test("un retour depuis une base locale sans aucun compte est refusé, et Neon garde tout", { skip: SANS_POSTGRES }, async () => {
  const neon = await nouvelleBaseNeon();
  const d = dossierTemporaire();
  const reseau = sansReseau();
  try {
    await consoleSurNeon(neon);
    const avant = await ceQueNeonGarde(neon);
    assert.deepEqual(avant.comptes, [COURRIEL]);
    // Une console démarrée à vide : la forme de la console, ses rôles et ses semis, aucun compte. Avant la correction, le
    // retour vidait Neon, y écrivait ces quelques lignes, et rendait « aucun écart ».
    const chemin = d.chemin("vide.db");
    await baseLocaleNeuve(chemin);
    await assert.rejects(revenir({ neon: neon.url, chemin }), /la base locale n'a aucun compte, la base Neon en a 1/);
    assert.deepEqual(await ceQueNeonGarde(neon), avant, "rien n'est effacé chez Neon");
  } finally {
    reseau.rendre();
    d.effacer();
    await neon.fermer();
  }
});

test("le retour juge aussi la base Neon : une colonne de trop chez elle fait refuser le retour, avant toute écriture", { skip: SANS_POSTGRES }, async () => {
  const neon = await nouvelleBaseNeon();
  const d = dossierTemporaire();
  const reseau = sansReseau();
  try {
    await consoleSurNeon(neon);
    // Une colonne que la liste ne connaît pas : l'INSERT du retour ne la nommerait pas, et les empreintes ne la verraient
    // pas. Sans la garde côté Neon, elle serait vidée en silence.
    await neon.executer("ALTER TABLE agent ADD COLUMN note text");
    const avant = await ceQueNeonGarde(neon);
    const chemin = d.chemin("locale.db");
    await baseLocaleNeuve(chemin);
    await assert.rejects(revenir({ neon: neon.url, chemin }), /colonne en trop : agent\.note/);
    assert.deepEqual(await ceQueNeonGarde(neon), avant, "rien n'est effacé chez Neon");
  } finally {
    reseau.rendre();
    d.effacer();
    await neon.fermer();
  }
});
