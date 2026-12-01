// Le registre d'effacements de la console rejoué (phase 6 de la base, lot 4 ; D6) : le cœur partagé (amorce/compte.mjs) et le
// point d'accroche de l'amorce (amorce/effacements.mjs), avec le vrai registre de la porte (porte/src/effacements.js).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { empreinte as empreintePorte, Registre } from "../../../porte/src/effacements.js";
import { reglages, rejouerEffacements } from "../amorce.mjs";
import { empreinte, LIGNES_DU_COMPTE, personneDuCompte } from "../compte.mjs";
import { fermerLesSessionsDeLaBase, rejouerSurLaBase } from "../effacements.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const ACCROCHE = join(ICI, "..", "effacements.mjs");
const dossiers = [];
after(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

function dossier() {
  const d = mkdtempSync(join(tmpdir(), "console-effacements-"));
  dossiers.push(d);
  return d;
}

/**
 * Une base aux tables du compte (les colonnes qui le nomment, et une donnée), plus agent, que l'effacement ne touche pas ;
 * deux comptes, chacun une ligne par table ; l'adresse d'Ondine, une marque qu'on cherche ensuite dans le fichier.
 */
function base(sans = []) {
  const chemin = join(dossier(), "base.db");
  const db = new DatabaseSync(chemin);
  db.exec("PRAGMA journal_mode = WAL");
  for (const [table, colonne] of LIGNES_DU_COMPTE) {
    if (sans.includes(table)) continue;
    db.exec(`CREATE TABLE "${table}" ("${colonne}" TEXT, donnee TEXT)`);
    for (const u of ["ondine", "paul"]) db.prepare(`INSERT INTO "${table}" ("${colonne}", donnee) VALUES (?, ?)`).run(u, `${u}-marque-${table}@exemple.fr`);
  }
  db.exec("CREATE TABLE agent (utilisateur TEXT, prenom TEXT)");
  db.prepare("INSERT INTO agent (utilisateur, prenom) VALUES (?, ?)").run("ondine", "Alix");
  db.close();
  return chemin;
}

const compter = (chemin, u) => {
  const db = new DatabaseSync(chemin, { readOnly: true });
  try {
    return LIGNES_DU_COMPTE.reduce((n, [t, c]) => {
      try {
        return n + Number(db.prepare(`SELECT COUNT(*) AS n FROM "${t}" WHERE "${c}" = ?`).get(u).n);
      } catch {
        return n; // une table absente
      }
    }, 0);
  } finally {
    db.close();
  }
};

/** Un registre de la porte, en mémoire, où les comptes nommés sont inscrits ; rend ce que GET /_effacements rendrait. */
async function registre(...comptes) {
  const m = new Map();
  const stockage = { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, v), list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))) };
  const r = new Registre(stockage);
  for (const c of comptes) await r.inscrire(personneDuCompte(c));
  return r.tout();
}

describe("le cœur partagé (compte.mjs)", () => {
  it("l'empreinte d'un compte est celle de la porte, au caractère près", async () => {
    const cle = "a1".repeat(32);
    for (const p of ["compte:ondine", "compte:Ab-9_x", "compte:é"]) assert.equal(empreinte(cle, p), await empreintePorte(cle, p));
    assert.equal(personneDuCompte("u1"), "compte:u1");
  });

  it("une clé de registre invalide est refusée, jamais devinée", () => {
    assert.throws(() => empreinte("zz", "compte:u1"), /clé du registre invalide/);
  });
});

describe("le rejeu sur une base SQLite (effacements.mjs)", () => {
  it("le compte inscrit perd toutes ses lignes ; l'autre compte et les autres tables restent", async () => {
    const chemin = base();
    const r = await rejouerSurLaBase(chemin, await registre("ondine"));
    assert.deepEqual(r, { personnes: 2, effacees: 1, lignes: LIGNES_DU_COMPTE.length });
    assert.equal(compter(chemin, "ondine"), 0);
    assert.equal(compter(chemin, "paul"), LIGNES_DU_COMPTE.length);
    const db = new DatabaseSync(chemin, { readOnly: true });
    assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM agent").get().n), 1); // hors de l'effacement d'un compte, comme en ligne
    db.close();
  });

  it("rejoué deux fois, la même base : rien de plus ne part", async () => {
    const chemin = base();
    const reg = await registre("ondine");
    await rejouerSurLaBase(chemin, reg);
    assert.deepEqual(await rejouerSurLaBase(chemin, reg), { personnes: 1, effacees: 0, lignes: 0 });
  });

  it("secure_delete : l'adresse du compte effacé ne reste nulle part dans le fichier", async () => {
    const chemin = base();
    await rejouerSurLaBase(chemin, await registre("ondine"));
    const octets = readFileSync(chemin).toString("latin1");
    assert.equal(octets.includes("ondine-marque"), false);
    assert.equal(octets.includes("paul-marque"), true);
  });

  it("l'heure de la demande n'y fait rien : un identifiant n'est jamais redonné", async () => {
    const chemin = base();
    const reg = await registre("ondine");
    reg.entrees = reg.entrees.map((x) => ({ ...x, quand: 1 })); // une demande très ancienne
    assert.equal((await rejouerSurLaBase(chemin, reg)).effacees, 1);
  });

  it("une base d'un export ancien, sans une table : le reste est effacé", async () => {
    const chemin = base(["compte_fournisseur"]);
    const r = await rejouerSurLaBase(chemin, await registre("ondine"));
    assert.equal(r.effacees, 1);
    assert.equal(compter(chemin, "ondine"), 0);
  });

  it("une lignée jamais écrite, sans base : rien à effacer", async () => {
    assert.deepEqual(await rejouerSurLaBase(join(dossier(), "absente.db"), await registre("ondine")), { personnes: 0, effacees: 0, lignes: 0, base: "absente" });
  });

  it("une entrée illisible : refus, rien n'est effacé (jamais un effacement oublié sans bruit)", async () => {
    const chemin = base();
    const reg = await registre("ondine");
    reg.entrees.push({ e: "pas-une-empreinte", quand: 1 });
    await assert.rejects(rejouerSurLaBase(chemin, reg), /registre d'effacements illisible : 1 entrée/);
    assert.equal(compter(chemin, "ondine"), LIGNES_DU_COMPTE.length);
  });

  it("un registre vide, ou d'empreintes inconnues : rien ne part", async () => {
    const chemin = base();
    assert.deepEqual(await rejouerSurLaBase(chemin, { cle: null, entrees: [] }), { personnes: 0, effacees: 0, lignes: 0 });
    assert.equal((await rejouerSurLaBase(chemin, await registre("personne"))).effacees, 0);
    assert.equal(compter(chemin, "ondine"), LIGNES_DU_COMPTE.length);
  });
});

describe("après une restauration, les sessions fermées (fermerLesSessionsDeLaBase)", () => {
  /** Les jetons en cours de Better Auth (un défi de double authentification, l'état d'une connexion par Google) et un code par e-mail. */
  const avecJetons = (chemin) => {
    const db = new DatabaseSync(chemin);
    db.exec("CREATE TABLE verification (identifier TEXT, value TEXT)");
    db.prepare("INSERT INTO verification VALUES (?, ?), (?, ?)").run("defi-double", "ondine", "etat-oauth", "{}");
    db.exec("CREATE TABLE clone_code (courriel TEXT, empreinte TEXT)");
    db.prepare("INSERT INTO clone_code VALUES (?, ?)").run("oubli", "x");
    db.close();
  };
  const compterTable = (chemin, table) => {
    const db = new DatabaseSync(chemin, { readOnly: true });
    try {
      return Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n);
    } finally {
      db.close();
    }
  };

  it("toutes les sessions, tous les jetons et tous les codes partent ; les comptes et le reste de leurs lignes restent", async () => {
    const chemin = base();
    avecJetons(chemin);
    assert.deepEqual(await fermerLesSessionsDeLaBase(chemin), { sessions: 2, jetons: 2, codes: 1 });
    assert.deepEqual([compterTable(chemin, "session"), compterTable(chemin, "verification"), compterTable(chemin, "clone_code")], [0, 0, 0]);
    for (const u of ["ondine", "paul"]) assert.equal(compter(chemin, u), LIGNES_DU_COMPTE.length - 1, u); // tout sauf sa session
    assert.equal(compterTable(chemin, "agent"), 1);
  });

  it("un garde-fou : une table absente n'est pas une erreur (le service n'en restaure pas : les tables de garde) ; sans base, rien", async () => {
    assert.deepEqual(await fermerLesSessionsDeLaBase(base()), { sessions: 2, jetons: 0, codes: 0 });
    assert.deepEqual(await fermerLesSessionsDeLaBase(join(dossier(), "absente.db")), { sessions: 0, jetons: 0, codes: 0 });
  });

  it("le rejeu du registre (celui de chaque démarrage) ne ferme jamais les sessions des comptes qui restent", async () => {
    const chemin = base();
    await rejouerSurLaBase(chemin, await registre("ondine"));
    assert.equal(compterTable(chemin, "session"), 1);
  });
});

describe("le point d'accroche, lancé comme l'amorce le lance", () => {
  const lancer = (args, entree) => spawnSync(process.execPath, [ACCROCHE, ...args], { input: entree, encoding: "utf8" });

  it("« rejouer <base> », le registre sur l'entrée standard : la dernière ligne est le résumé", async () => {
    const chemin = base();
    const p = lancer(["rejouer", chemin], JSON.stringify(await registre("ondine")));
    assert.equal(p.status, 0, p.stderr);
    const fin = JSON.parse(p.stdout.trim().split("\n").at(-1));
    assert.deepEqual(fin, { evt: "effacements_rejoues", personnes: 2, effacees: 1, lignes: LIGNES_DU_COMPTE.length });
  });

  it("un usage faux : 2 ; un registre illisible : 1, la raison seule, jamais une trace", () => {
    assert.equal(lancer(["autre"], "").status, 2);
    const p = lancer(["rejouer", base()], "pas du json");
    assert.equal(p.status, 1);
    assert.deepEqual(Object.keys(JSON.parse(p.stderr.trim().split("\n").at(-1))), ["evt", "raison"]);
  });

  it("l'amorce le trouve dans son dossier et rend {effacees}", async () => {
    const avant = reglages.accroches;
    reglages.accroches = join(ICI, "..");
    try {
      const chemin = base();
      const r = await rejouerEffacements(chemin, await registre("ondine", "paul"));
      assert.equal(r.effacees, 2);
      assert.equal(compter(chemin, "paul"), 0);
    } finally {
      reglages.accroches = avant;
    }
  });
});
