// Les essais de l'amorce sans Litestream : chaque règle de refus, cas par cas, comme tests/test_amorce.py pour le noyau
// (le nom de l'essai du noyau est rappelé au-dessus de chacun). Un faux binaire joue les issues d'une restauration.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import {
  Arret,
  Evenement,
  Refus,
  cheminBase,
  effacerLocal,
  etatReserve,
  configuration,
  lireEffacements,
  protocoles,
  reglages,
  rejouerEffacements,
  restaurer,
  sansNeon,
  sansRecopie,
} from "../amorce.mjs";
import { SECRET, dossierEssai, fausseReserve, portLibre, script } from "./outils.mjs";

const AVANT = { ...reglages };
beforeEach(() => Object.assign(reglages, AVANT));
after(() => Object.assign(reglages, AVANT));

const BON = { ok: true, v: 2, lignee: 1, temoin: 0, source: null, temoin_source: null, service: "normal", secret: SECRET };

async function reserveQuiRend(t, etat, statut = 200) {
  const r = await fausseReserve(t, { "/_etat": () => ({ statut, corps: etat() }) });
  reglages.reserve = r.url;
  reglages.attenteReserveMs = 1000;
  return r;
}

// test_la_base_vit_dans_son_dossier
describe("la base vit dans son dossier", () => {
  it("sqlite:////data/base.db, et rien d'autre", () => {
    reglages.dossier = "/data";
    assert.equal(cheminBase({ DATABASE_URL: "sqlite:////data/base.db" }), "/data/base.db");
    for (const url of ["postgresql://x", "sqlite:///base.db", "sqlite:////tmp/base.db", "sqlite:////data/../etc/base.db", "sqlite:////data/sous/base.db", "sqlite:////data/", ""])
      assert.throws(() => cheminBase({ DATABASE_URL: url }), Refus, url);
  });

  it("jamais une adresse Postgres ni une autre base nommée pour la console", () => {
    reglages.dossier = "/data";
    const url = "sqlite:////data/base.db";
    assert.throws(() => cheminBase({ DATABASE_URL: url, CONSOLE_BASE_URL: "postgresql://role@hote.invalid/base" }), /CONSOLE_BASE_URL posée sous l'option B/);
    assert.throws(() => cheminBase({ DATABASE_URL: url, CONSOLE_BASE: "/console/.donnees/console.sqlite" }), /une autre base/);
    assert.equal(cheminBase({ DATABASE_URL: url, CONSOLE_BASE: "/data/base.db" }), "/data/base.db");
  });
});

// test_la_reserve_doit_repondre_et_remettre_son_secret
describe("la réserve doit répondre et remettre son secret", () => {
  it("rend l'état, refuse un secret déjà remis, une version, un témoin ou une lignée invalides", async (t) => {
    let etat = BON;
    await reserveQuiRend(t, () => etat);
    assert.equal((await etatReserve()).lignee, 1);
    for (const [mauvais, raison] of [
      [{ ...BON, secret: null }, /déjà été remis/],
      [{ ...BON, v: 9 }, /version/],
      [{ ...BON, temoin: -1 }, /temoin invalide/],
      [{ ...BON, lignee: "1" }, /lignee invalide/],
      [{ ...BON, ok: false }, /version/],
      [{ ...BON, source: 2, temoin_source: "3" }, /source invalide/],
    ]) {
      etat = mauvais;
      await assert.rejects(etatReserve(), (e) => e instanceof Refus && raison.test(e.message), JSON.stringify(mauvais));
    }
  });

  it("un refus de la réserve (403) : le bail retiré, ou une image trop ancienne", async (t) => {
    const r = await fausseReserve(t, { "/_etat": { statut: 403, corps: "AccessDenied : MEGGA-BAIL-RETIRE" } });
    reglages.reserve = r.url;
    await assert.rejects(etatReserve(), /bail retiré/);
    r.reponses["/_etat"] = { statut: 403, corps: "MEGGA-VERSION : image trop ancienne pour ce service" };
    await assert.rejects(etatReserve(), /trop ancienne pour ce service/);
  });

  it("une réserve muette vaut refus", async (t) => {
    const r = await fausseReserve(t, { "/_etat": { statut: 503, corps: {} } });
    reglages.reserve = r.url;
    reglages.attenteReserveMs = 1000;
    await assert.rejects(etatReserve(), /réserve muette \(réserve 503\)/);
    reglages.reserve = `http://127.0.0.1:${await portLibre()}`; // personne n'écoute
    await assert.rejects(etatReserve(), /réserve muette \(ECONNREFUSED\)/);
  });
});

// test_un_sigterm_pendant_l_attente_de_la_reserve
it("un SIGTERM pendant l'attente de la réserve", async (t) => {
  const r = await fausseReserve(t, { "/_etat": { statut: 503, corps: {} } });
  reglages.reserve = r.url;
  reglages.attenteReserveMs = 30_000;
  const arret = new Evenement();
  arret.poser();
  const t0 = Date.now();
  await assert.rejects(etatReserve(arret), Arret);
  assert.ok(Date.now() - t0 < 5000, "la réserve muette n'est pas attendue jusqu'au bout");
});

// Le faux Litestream : il lit sa configuration par le tube et joue une issue de restauration (test_amorce.py,
// FAUX_LITESTREAM).
const FAUX_LITESTREAM = `
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const issue = process.env.ISSUE;
const base = args.at(-1);
const chemin = args[args.indexOf("-config") + 1];
const config = readFileSync(chemin, "utf8");
if (!config.includes("access-key-id: ${SECRET}") || !chemin.startsWith("/dev/fd/")) { process.stderr.write("configuration hors du tube\\n"); process.exit(9); }
if (issue === "echec") { process.stderr.write("erreur de restauration\\n"); process.exit(1); }
if (issue === "vide") { process.stderr.write("Error: no matching backup files available\\n"); process.exit(1); }
if (["ecrit", "en_retard", "juste", "illisible"].includes(issue)) writeFileSync(base, "SQLite format 3\\0");
if (issue === "illisible") process.stderr.write(Buffer.from("un octet hors UTF-8 : \\xff\\n", "latin1"));
const txid = { ecrit: 5, en_retard: 3, juste: 7, illisible: 7 }[issue] ?? 0;
if (issue !== "rien") process.stdout.write(JSON.stringify({ txid: txid.toString(16).padStart(16, "0") }) + "\\n");
`;

// test_la_restauration_verifiee_contre_le_temoin
describe("la restauration vérifiée contre le témoin", () => {
  for (const [temoin, issue, refus] of [
    [0, "rien", null],
    [0, "ecrit", /témoin est nul/],
    [7, "rien", /rien n'a été restauré/],
    [7, "en_retard", /en retard sur le témoin/],
    [7, "echec", /en échec/],
    [7, "vide", /la recopie est vide/],
    [7, "juste", null],
    [7, "illisible", null], // un octet hors UTF-8 dans les journaux de Litestream : la restauration se lit quand même
  ]) {
    it(`témoin ${temoin}, issue « ${issue} »`, async (t) => {
      const d = dossierEssai(t);
      reglages.litestream = script(join(d, "litestream.mjs"), FAUX_LITESTREAM);
      process.env.ISSUE = issue;
      t.after(() => delete process.env.ISSUE);
      const base = join(d, "base.db");
      if (refus) await assert.rejects(restaurer(base, 1, temoin, SECRET), (e) => e instanceof Refus && refus.test(e.message));
      else assert.equal((await restaurer(base, 1, temoin, SECRET)).txid, temoin ? 7 : 0);
    });
  }

  it("un SIGTERM pendant la restauration l'arrête, sans rien ouvrir", async (t) => {
    const d = dossierEssai(t);
    reglages.litestream = script(join(d, "litestream.mjs"), "setTimeout(() => {}, 60_000);");
    const arret = new Evenement();
    setTimeout(() => arret.poser(), 300);
    await assert.rejects(restaurer(join(d, "base.db"), 1, 7, SECRET, arret), Arret);
  });
});

// test_l_etat_local_efface_avant_la_restauration
it("l'état local effacé avant la restauration", (t) => {
  const d = dossierEssai(t);
  for (const f of ["base.db", "base.db-wal", "base.db-shm", "autre.db", ".base.db.export-1", ".sauvegarde-0a1b2c.db"]) writeFileSync(join(d, f), "x");
  mkdirSync(join(d, ".base.db-litestream", "ltx"), { recursive: true });
  effacerLocal(join(d, "base.db"));
  assert.deepEqual(readdirSync(d).sort(), ["autre.db"]);
});

// test_la_configuration_de_litestream (sa lecture par le vrai binaire : litestream.test.mjs)
it("la configuration de Litestream", () => {
  reglages.reserve = "http://r2.megga.internal";
  const c = configuration("/data/base.db", 3, SECRET, "/data/litestream.sock");
  for (const ligne of [
    "  - path: /data/base.db",
    "      bucket: recopie",
    '      path: "3"',
    "      endpoint: http://r2.megga.internal",
    `      part-size: ${16 * 1024 * 1024}`,
    "      sync-interval: 1s",
    "shutdown-timeout: 45s",
    "shutdown-sync-timeout: 15s",
    "  stderr: true",
    "  path: /data/litestream.sock",
  ])
    assert.ok(c.split("\n").includes(ligne), ligne);
  assert.ok(!configuration("/data/base.db", 3, SECRET).includes("socket:"));
});

// test_l_amorce_annonce_ses_versions_et_lit_une_reserve_de_la_version_1
describe("l'amorce annonce ses versions de l'échange", () => {
  it("1 et 2 ; 3 seulement quand l'image a la commande de la migration", async (t) => {
    const r = await reserveQuiRend(t, () => ({ ...BON, v: 1 }));
    const d = dossierEssai(t);
    reglages.accroches = d;
    assert.equal((await etatReserve()).v, 1);
    assert.equal(r.vus.at(-1).entetes["x-megga-protocoles"], "1,2");
    writeFileSync(join(d, "migration.mjs"), "");
    assert.deepEqual(protocoles(), [1, 2, 3]);
    await etatReserve();
    assert.equal(r.vus.at(-1).entetes["x-megga-protocoles"], "1,2,3");
  });

  it("le service « restauration » face à une réserve en version 1 : refus", async (t) => {
    await reserveQuiRend(t, () => ({ ...BON, v: 1, service: "restauration", restauration: { quand: "2026-11-28T10:00:00Z" }, source: 1, temoin_source: 3 }));
    await assert.rejects(etatReserve(), /trop ancienne/);
  });
});

// test_une_demande_de_restauration_mal_formee_est_refusee
it("une demande de restauration mal formée est refusée", async (t) => {
  const base = { ...BON, lignee: 2, source: 1, temoin_source: 5, service: "restauration" };
  let etat;
  await reserveQuiRend(t, () => etat);
  for (const [r, raison] of [
    [{}, /l'un des deux/],
    [{ quand: "2026-11-28T10:00:00Z", export: "quotidien/x" }, /l'un des deux/],
    [{ export: "quotidien/20261128T020000Z-0123456789abcdef.export" }, /clé de données/],
    [{ quand: "hier" }, /instant/],
    [null, /l'un des deux/],
  ]) {
    etat = { ...base, restauration: r };
    await assert.rejects(etatReserve(), (e) => e instanceof Refus && raison.test(e.message), JSON.stringify(r));
  }
});

// test_un_service_inconnu_est_refuse
it("un service inconnu est refusé ; sans service nommé, le service normal", async (t) => {
  let etat;
  await reserveQuiRend(t, () => etat);
  const sans = Object.fromEntries(Object.entries(BON).filter(([k]) => k !== "service"));
  for (const e of [sans, { ...BON, service: null }, { ...BON, service: "normal" }]) {
    etat = e;
    assert.equal((await etatReserve()).lignee, 1);
  }
  for (const service of ["sauvegarde", "", "Normal", "normal ", 1, true, ["normal"], { nom: "normal" }]) {
    etat = { ...BON, service };
    await assert.rejects(etatReserve(), /service inconnu/, JSON.stringify(service));
  }
});

// test_une_demande_de_migration_invalide_est_refusee
describe("une demande de migration invalide est refusée", () => {
  const migration = (etape, m = {}) => ({
    ...BON,
    service: "migration",
    lignee: 2,
    temoin: etape === "copie" ? 0 : 5,
    migration: { id: "0123456789abcdef", etape, proprietaire: "console", ...m },
  });
  for (const [nom, etat, raison] of [
    ["version 1", { ...migration("copie"), v: 1 }, /demande invalide/],
    ["étape inconnue", migration("bascule"), /demande invalide/],
    ["propriétaire invalide", migration("copie", { proprietaire: "../autre" }), /propriétaire invalide/],
    ["vérification sans empreintes", migration("verification"), /empreintes de la copie manquent/],
    ["copie dans une lignée écrite", { ...migration("copie"), temoin: 3 }, /pas neuve/],
    ["copie dans une lignée en préparation", { ...migration("copie"), source: 1, temoin_source: 4 }, /pas neuve/],
    ["retour d'une lignée vide", { ...migration("retour"), temoin: 0 }, /lignée à restaurer est vide/],
  ]) {
    it(nom, async (t) => {
      await reserveQuiRend(t, () => etat);
      await assert.rejects(etatReserve(), (e) => e instanceof Refus && raison.test(e.message));
    });
  }
  it("une demande bien formée passe", async (t) => {
    await reserveQuiRend(t, () => migration("verification", { neon: {}, attendu: {} }));
    assert.equal((await etatReserve()).migration.etape, "verification");
  });
});

// Le registre d'effacements (ADR-014) : rendu une fois, avec le secret ; rejoué par la fonction d'effacement de la console.
describe("le registre d'effacements", () => {
  it("se lit avec le secret du bail ; illisible ou mal formé, c'est un refus", async (t) => {
    const r = await fausseReserve(t, { "/_effacements": { corps: { cle: "c".repeat(64), entrees: [{ e: "d".repeat(64), quand: 1 }] } } });
    reglages.reserve = r.url;
    assert.equal((await lireEffacements(SECRET)).entrees.length, 1);
    assert.equal(r.vus.at(-1).entetes["x-megga-secret"], SECRET);
    for (const [reponse, raison] of [
      [{ statut: 403, corps: "MEGGA-REGISTRE-REMIS" }, /illisible \(réserve 403\)/],
      [{ corps: { cle: null, entrees: [{ e: "d".repeat(64) }] } }, /invalide/],
      [{ corps: { entrees: "rien" } }, /invalide/],
      [{ corps: "pas du JSON" }, /illisible \(SyntaxError\)/],
    ]) {
      r.reponses["/_effacements"] = reponse;
      await assert.rejects(lireEffacements(SECRET), raison);
    }
  });

  it("vide, il n'a besoin d'aucune fonction ; non vide sans la fonction de la console, c'est un refus", async (t) => {
    reglages.accroches = dossierEssai(t);
    assert.deepEqual(await rejouerEffacements("/data/base.db", { cle: null, entrees: [] }), { effacees: 0, duree_s: 0 });
    await assert.rejects(rejouerEffacements("/data/base.db", { cle: "c".repeat(64), entrees: [{ e: "d".repeat(64), quand: 1 }] }), /ne peut pas être rejoué/);
  });

  // test_la_sortie_illisible_d_un_sous_processus_de_l_amorce_se_lit_quand_meme
  it("la sortie illisible de la fonction d'effacement se lit quand même ; un échec est un refus", async (t) => {
    const d = dossierEssai(t);
    reglages.accroches = d;
    script(
      join(d, "effacements.mjs"),
      `import { readFileSync, writeFileSync } from "node:fs";
const registre = JSON.parse(readFileSync(0, "utf8"));
writeFileSync(${JSON.stringify(join(d, "vu.json"))}, JSON.stringify({ args: process.argv.slice(2), n: registre.entrees.length, recopie: process.env.MEGGA_RECOPIE ?? null, neon: Boolean(process.env.DATABASE_URL_NEON || process.env.CONSOLE_BASE_URL) }));
process.stderr.write(Buffer.from("un octet hors UTF-8 : \\xff\\n", "latin1"));
process.stdout.write(Buffer.concat([Buffer.from("journal \\xff\\n", "latin1"), Buffer.from('{"effacees": 2}\\n')]));
process.exit(Number(process.env.ESSAI_CODE ?? 0));`,
    );
    process.env.MEGGA_RECOPIE = "1";
    process.env.DATABASE_URL_NEON = "postgresql://role:secret@ep-essai.example.invalid/essai";
    t.after(() => {
      delete process.env.MEGGA_RECOPIE;
      delete process.env.DATABASE_URL_NEON;
      delete process.env.ESSAI_CODE;
    });
    const registre = { cle: "c".repeat(64), entrees: [{ e: "d".repeat(64), quand: 1 }, { e: "e".repeat(64), quand: 2 }] };
    assert.equal((await rejouerEffacements("/data/base.db", registre)).effacees, 2);
    // Le registre par l'entrée standard, la base en argument ; ni MEGGA_RECOPIE (Litestream ne tourne pas encore) ni Neon.
    assert.deepEqual(JSON.parse(readFileSync(join(d, "vu.json"), "utf8")), { args: ["rejouer", "/data/base.db"], n: 2, recopie: null, neon: false });
    process.env.ESSAI_CODE = "1";
    await assert.rejects(rejouerEffacements("/data/base.db", registre), /n'a pas pu être rejoué/);
  });
});

// test_l_adresse_neon_n_est_remise_qu_a_noyau_migration (la part de l'amorce ; la migration est au lot 6)
it("l'adresse Neon n'est jamais remise à Litestream ni au rejeu", () => {
  const env = { DATABASE_URL_NEON: "postgresql://x", CONSOLE_BASE_URL: "postgresql://y", MEGGA_RECOPIE: "1", AUTRE: "garde" };
  assert.deepEqual(sansNeon(env), { MEGGA_RECOPIE: "1", AUTRE: "garde" });
  assert.deepEqual(sansRecopie(env), { AUTRE: "garde" });
  // L'outil de la migration seul (lot 6) reçoit l'adresse que l'objet donne au service ; jamais CONSOLE_BASE_URL.
  assert.deepEqual(sansRecopie(env, { neon: true }), { DATABASE_URL_NEON: "postgresql://x", AUTRE: "garde" });
});
