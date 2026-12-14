// Le registre d'effacements et le retour vers Neon (phase 6 de la base, lot 4 ; relecture de la phase 6, points 5 et 8) :
// le rejeu par la fonction partagée (amorce/compte.mjs) sur la copie et sur Neon, et le retour qui compare Neon à ce que
// l'objet garde de lui, puis vérifie tout avant de valider. Contre un Postgres local, jamais Neon.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { basePostgres } from "@/lib/donnees/postgres";
import { empreinte, personneDuCompte, rejouerRegistre } from "../../amorce/compte.mjs";
import { type BaseDeRejeu, copier, revenir, verifier } from "../migration";
import pg from "pg";
import { type BaseNeon, SANS_POSTGRES, SERVEUR, creerParLeCodeSur, dossierTemporaire, nouvelleBaseNeon } from "./aides";

async function neonAvecDeuxComptes(): Promise<BaseNeon> {
  const neon = await nouvelleBaseNeon();
  const b = basePostgres(neon.url);
  try {
    await creerParLeCodeSur(b);
    for (const [id, courriel] of [["u1", "ondine@exemple.fr"], ["u2", "paul@exemple.ch"]]) {
      await b.ecrire(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "twoFactorEnabled") VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id, id, courriel, true, "2026-11-30T10:00:00.123Z", "2026-11-30T10:00:00.456Z", false);
      await b.ecrire(`INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)`,
        `s-${id}`, "2026-12-30T10:00:00.000Z", `jeton-${id}`, "2026-11-30T10:00:00.000Z", "2026-11-30T10:00:00.000Z", id);
      await b.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, `t_${id}`);
    }
  } finally {
    await b.fermer();
  }
  return neon;
}

/**
 * Un registre où les comptes nommés sont inscrits, tel que GET /_effacements le rend. L'empreinte de compte.mjs est celle
 * de la porte (porte/src/effacements.js), comparée au caractère près dans amorce/test/effacements.test.mjs : la porte
 * reste hors du contexte de l'image, que next build vérifie.
 */
function registreDe(...comptes: string[]) {
  const cle = randomBytes(32).toString("hex");
  return { cle, entrees: comptes.map((c, i) => ({ e: empreinte(cle, personneDuCompte(c)), quand: 1_764_000_000_000 + i })) };
}

const compter = async (neon: BaseNeon, sql: string, ...p: unknown[]) => Number((await neon.executer(sql, p)).rows[0].n);
const local = (chemin: string, sql: string, ...p: (string | number)[]) => {
  const db = new DatabaseSync(chemin);
  try {
    return db.prepare(sql).run(...p);
  } finally {
    db.close();
  }
};
const compterLocal = (chemin: string, sql: string, ...p: string[]) => {
  const db = new DatabaseSync(chemin, { readOnly: true });
  try {
    return Number((db.prepare(sql).get(...p) as { n: number }).n);
  } finally {
    db.close();
  }
};
/** Une écriture de la console sous l'option B, après la copie : un agent de plus dans la base locale. */
const ecrireSousOptionB = (chemin: string) =>
  local(chemin, "INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?)", "a-local", "u2", "Mimo", "assistant", "2026-12-01T09:00:00.000Z");

test("la copie rejoue le registre par la fonction partagée : le compte effacé n'entre pas dans la copie, Neon reste intact", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const r = await copier({ neon: neon.url, chemin, registre: registreDe("u1"), rejouer: rejouerRegistre });
    assert.equal(r.effacees, 1);
    assert.deepEqual([...r.touchees].sort(), ["clone_compte", "session", "user"]);
    assert.equal(compterLocal(chemin, 'SELECT COUNT(*) AS n FROM "user" WHERE id = ?', "u1"), 0);
    assert.equal(compterLocal(chemin, 'SELECT COUNT(*) AS n FROM "user" WHERE id = ?', "u2"), 1);
    assert.equal(r.neon.user.lignes, 2);
    assert.deepEqual((await verifier({ neon: neon.url, chemin, neonAttendu: r.neon, attendu: r.attendu, touchees: r.touchees })).ecarts, []);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("le retour : Neon inchangé depuis la copie, l'écriture validée, ses empreintes d'après l'écriture rendues ; le registre rejoué chez Neon sans effet", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const registre = registreDe("u1");
    const copie = await copier({ neon: neon.url, chemin, registre, rejouer: rejouerRegistre });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    const r = await revenir({ neon: neon.url, chemin, registre, rejouer: rejouerRegistre, neonAttendu: copie.neon });
    assert.deepEqual(r.ecarts, []);
    assert.equal(r.ecrit, true);
    assert.equal(r.effacees, 0); // la base locale est déjà rejouée : rien de plus chez Neon
    assert.equal(r.neon?.agent.lignes, 1);
    assert.equal(r.neon?.user.lignes, 1);
    assert.equal(await compter(neon, 'SELECT COUNT(*) AS n FROM "user" WHERE id = $1', "u1"), 0);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("Neon changé depuis la copie : refusé sous le verrou, avant toute écriture, et Neon garde ce qu'on y a écrit", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    await neon.executer("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a-neon', 'u1', 'Zephi', 'assistant', '2026-12-01T10:00:00.000Z')");
    await assert.rejects(revenir({ neon: neon.url, chemin, neonAttendu: copie.neon }), /Neon a changé depuis la copie \(1 table\(s\) : agent\)/);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id = $1", "a-neon"), 1);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id = $1", "a-local"), 0);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("Neon déjà égal à la base locale (l'écriture d'un retour dont le compte rendu s'est perdu) : accepté, sans écart", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    // Le premier retour écrit chez Neon ; l'objet n'en reçoit pas les empreintes (une coupure au COMMIT, l'outil tué).
    assert.deepEqual((await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon })).ecarts, []);
    // Le suivant reçoit encore celles de la copie : Neon en diffère, mais il est exactement la base locale.
    const r = await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon });
    assert.deepEqual([r.ecarts, r.ecrit], [[], true]);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("un écart avant la validation annule tout : rien n'est écrit chez Neon, aucune empreinte rendue", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    // Un rejeu qui retire chez Neon, dans la transaction, une ligne que la base locale garde aussi (la session de u2, des
    // deux côtés) : un écart avant la validation. Validée, l'écriture aurait ajouté a-local et retiré s-u2.
    const fautif = async (b: BaseDeRejeu) => ({ effacees: 1, lignes: (await b.ecrire("DELETE FROM session WHERE id = ?", "s-u2")).changements });
    const r = await revenir({ neon: neon.url, chemin, registre: { cle: "c".repeat(64), entrees: [{ e: "e".repeat(64), quand: 1 }] }, rejouer: fautif, neonAttendu: copie.neon });
    assert.deepEqual([r.ecarts, r.ecrit, r.neon, r.effacees, r.lignes], [["session"], false, undefined, 0, 0]);
    // Rien n'est écrit : ni la ligne ajoutée, ni la ligne retirée ; le retour suivant n'est pas bloqué.
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id = $1", "a-local"), 0);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM session WHERE id = $1", "s-u2"), 1);
    assert.deepEqual((await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon })).ecarts, []);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("un compte effacé encore dans la base locale n'est jamais ramené chez Neon : le rejeu le retire, l'écart annule le retour", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    await neon.rendre();
    // u2 effacé après la copie, mais la base locale (non rejouée, une faute du service) l'a encore.
    const r = await revenir({ neon: neon.url, chemin, registre: registreDe("u2"), rejouer: rejouerRegistre, neonAttendu: copie.neon });
    assert.equal(r.ecrit, false);
    assert.ok(r.ecarts.includes("user"));
    assert.equal(await compter(neon, 'SELECT COUNT(*) AS n FROM "user"'), 2); // Neon tel qu'avant le retour
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("un retour écrit dont l'objet n'a pas reçu les empreintes, puis la console qui écrit : la marque laisse passer le suivant", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    const premier = await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon });
    assert.deepEqual([premier.ecrit, premier.marque], [true, true]);
    // Son compte rendu perdu, le gel levé : la console repart sur l'option B et écrit encore.
    local(chemin, "INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?)", "a-apres", "u2", "Alix", "assistant", "2026-12-01T11:00:00.000Z");
    // L'objet n'a que les empreintes de la copie : Neon en diffère, et de la base locale aussi ; il porte la marque de
    // ce qu'il a reçu du premier retour.
    const second = await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon });
    assert.deepEqual([second.ecarts, second.ecrit], [[], true]);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id IN ($1, $2)", "a-local", "a-apres"), 2);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("après un retour écrit, quelqu'un écrit chez Neon : la marque ne couvre plus, refusé avant d'écrire", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    assert.equal((await revenir({ neon: neon.url, chemin, neonAttendu: copie.neon })).ecrit, true);
    local(chemin, "INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?)", "a-apres", "u2", "Alix", "assistant", "2026-12-01T11:00:00.000Z");
    await neon.executer("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a-neon', 'u1', 'Zephi', 'assistant', '2026-12-01T10:00:00.000Z')");
    await assert.rejects(revenir({ neon: neon.url, chemin, neonAttendu: copie.neon }), /Neon a changé depuis la copie \(1 table\(s\) : agent\)/);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id = $1", "a-neon"), 1);
  } finally {
    d.effacer();
    await neon.fermer();
  }
});

test("une écriture chez Neon qui attend le verrou du retour : la comparaison la voit, refusé, elle reste", { skip: SANS_POSTGRES }, async () => {
  const neon = await neonAvecDeuxComptes();
  const d = dossierTemporaire();
  // Une session d'un autre rôle (celui du serveur d'essai) : le retour ne la compte pas parmi celles de la console.
  const u = new URL(SERVEUR!);
  u.pathname = `/${neon.base}`;
  const autre = new pg.Client({ connectionString: u.toString() });
  try {
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const copie = await copier({ neon: neon.url, chemin });
    ecrireSousOptionB(chemin);
    await neon.rendre();
    await autre.connect();
    await autre.query("BEGIN READ WRITE");
    await autre.query("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a-neon', 'u1', 'Zephi', 'assistant', '2026-12-01T10:00:00.000Z')");
    // Le retour attend le verrou que l'écriture tient ; elle est validée pendant qu'il attend.
    const retour = revenir({ neon: neon.url, chemin, neonAttendu: copie.neon });
    await new Promise((ok) => setTimeout(ok, 1_000));
    await autre.query("COMMIT");
    await assert.rejects(retour, /Neon a changé depuis la copie \(1 table\(s\) : agent\)/);
    assert.equal(await compter(neon, "SELECT COUNT(*) AS n FROM agent WHERE id = $1", "a-neon"), 1);
  } finally {
    await autre.end().catch(() => undefined);
    d.effacer();
    await neon.fermer();
  }
});
