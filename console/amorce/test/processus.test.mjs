// L'amorce entière dans son processus, comme dans un conteneur, face à une réserve simulée et à un faux Litestream :
// ce qui se joue entre processus (execve, les signaux, les journaux relayés, les services à part). Le nom de l'essai du
// noyau (tests/test_amorce.py) est rappelé au-dessus de chacun.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { AMORCE, SECRET, arreter, attendreQue, dossierEssai, envDeBase, fausseReserve, lancerAmorce, pause, portLibre, script, sonder } from "./outils.mjs";

const BON = { ok: true, v: 2, lignee: 1, temoin: 0, source: null, temoin_source: null, service: "normal", secret: SECRET };

// Un faux Litestream : il note chaque lancement (la commande, l'adresse Neon vue ou non, le tube), ne restaure rien, et
// sous « replicate » joue ce que ESSAI_REPLIQUE demande.
const FAUX_LITESTREAM = `
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const chemin = args[args.indexOf("-config") + 1];
const config = readFileSync(chemin, "utf8");
appendFileSync(process.env.ESSAI_TRACE, JSON.stringify({ commande: args[0], tube: chemin.startsWith("/dev/fd/") && config.includes("access-key-id: ${SECRET}"), neon: Boolean(process.env.DATABASE_URL_NEON || process.env.CONSOLE_BASE_URL) }) + "\\n");
if (args[0] === "restore") process.exit(0);
const sortie = process.stdout;
if (process.env.ESSAI_REPLIQUE === "illisible") {
  sortie.write(Buffer.from("un octet hors UTF-8 : \\xff\\xfe\\n", "latin1"));
  sortie.write("la suite du journal\\n");
}
if (process.env.ESSAI_REPLIQUE === "bavard") {
  sortie.write(Buffer.from("un octet hors UTF-8 : \\xff\\n", "latin1"));
  for (let i = 0; i < 4000; i++) sortie.write("journal " + String(i).padStart(6, "0") + " " + "x".repeat(80) + "\\n");
}
`;

/** Un conteneur d'essai : la réserve simulée, le faux Litestream, le dossier de la base, et l'amorce. */
async function conteneur(t, { etat = BON, env = {}, argv, reponses = {} } = {}) {
  const d = dossierEssai(t);
  const donnees = join(d, "data");
  const accroches = join(d, "accroches");
  mkdirSync(donnees);
  mkdirSync(accroches);
  const reserve = await fausseReserve(t, {
    "/_etat": () => ({ corps: etat }),
    "/_effacements": { corps: { cle: null, entrees: [] } },
    "/_bail": { corps: { valide: true } },
    "/_restauration": { corps: { ok: true } },
    "/_migration": { corps: { ok: true } },
    ...reponses,
  });
  const port = await portLibre();
  const trace = join(d, "trace.jsonl");
  const p = lancerAmorce(
    t,
    envDeBase({
      MEGGA_RECOPIE: "1",
      MEGGA_RESERVE_URL: reserve.url,
      MEGGA_LITESTREAM: script(join(d, "litestream.mjs"), FAUX_LITESTREAM),
      MEGGA_DOSSIER_BASE: donnees,
      MEGGA_ACCROCHES: accroches,
      DATABASE_URL: `sqlite:///${donnees}/base.db`,
      MEGGA_ATTENTE_RESERVE_S: "2",
      ESSAI_TRACE: trace,
      PORT: String(port),
      ...env,
    }),
    argv ? { argv } : {},
  );
  const lancements = () => (existsSync(trace) ? readFileSync(trace, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { p, port, donnees, accroches, reserve, lancements, dossier: d };
}

// test_sans_recopie_le_noyau_tel_quel
it("sans MEGGA_RECOPIE, la console par console.mjs : le même processus, le même environnement", async (t) => {
  const d = dossierEssai(t);
  const serveur = script(join(d, "server.js"), 'console.log(JSON.stringify({ pid: process.pid, argv: process.argv.slice(1), marque: process.env.ESSAI_MARQUE })); process.exit(7);');
  const p = lancerAmorce(t, envDeBase({ MEGGA_SERVEUR: serveur, ESSAI_MARQUE: "gardée", PORT: String(await portLibre()) }));
  const fin = await p.fini;
  assert.equal(fin.code, 7, p.journal());
  const vu = JSON.parse(p.journal().trim().split("\n").at(-1));
  // console.mjs d'abord (ses routes internes, sur Neon aussi), puis la console, importée dans le même processus.
  assert.deepEqual(vu, { pid: p.pid, argv: [join(AMORCE, "..", "console.mjs"), serveur], marque: "gardée" });
});

// test_un_service_inconnu_n_ouvre_rien
it("un service inconnu n'ouvre rien : la santé dit le refus, la base reste telle quelle, Litestream n'est pas lancé", async (t) => {
  const c = await conteneur(t, { etat: { ...BON, service: "sauvegarde" } });
  writeFileSync(join(c.donnees, "base.db"), "la base d'avant");
  const s = await attendreQue(async () => {
    const r = await sonder(c.port);
    return r.corps.etat === "refus" ? r : null;
  });
  assert.equal(s?.statut, 503);
  assert.deepEqual(s.corps, { ok: false, etat: "refus", raison: "réserve : service inconnu" });
  assert.equal(readFileSync(join(c.donnees, "base.db"), "utf8"), "la base d'avant");
  assert.deepEqual(c.lancements(), [], "Litestream a été lancé");
  assert.equal((await arreter(c.p)).code, 0);
});

it("pendant la préparation, la santé répond 503 « restauration » à toute adresse, au format que lit la porte", async (t) => {
  const c = await conteneur(t, { reponses: { "/_etat": { statut: 503, corps: {} } }, env: { MEGGA_ATTENTE_RESERVE_S: "30" } });
  const s = await attendreQue(async () => {
    const r = await sonder(c.port);
    return r.statut ? r : null;
  });
  assert.equal(s.statut, 503);
  assert.deepEqual(s.corps, { ok: false, etat: "restauration" });
  assert.equal((await sonder(c.port, "/interne/vider")).statut, 503);
  assert.equal((await arreter(c.p)).code, 0, "SIGTERM pendant l'attente de la réserve : la sortie, sans rien ouvrir");
  assert.deepEqual(c.lancements(), []);
});

it("une adresse Postgres sous l'option B : refus, rien d'ouvert", async (t) => {
  const c = await conteneur(t, { env: { CONSOLE_BASE_URL: "postgresql://role@hote.invalid/console" } });
  const s = await attendreQue(async () => {
    const r = await sonder(c.port);
    return r.corps.etat === "refus" ? r : null;
  });
  assert.match(s.corps.raison, /CONSOLE_BASE_URL posée sous l'option B/);
  assert.equal(c.reserve.vus.length, 0, "la réserve n'est même pas appelée : le secret reste à prendre pour le bon conteneur");
  assert.equal((await arreter(c.p)).code, 0);
});

// test_un_octet_hors_utf8_dans_les_journaux_ne_tue_pas_l_amorce
it("un octet hors UTF-8 dans les journaux ne tue pas l'amorce", async (t) => {
  const c = await conteneur(t, { env: { ESSAI_REPLIQUE: "illisible" } });
  const fin = await c.p.fini;
  assert.equal(fin.code, 0, c.p.journal());
  assert.ok(c.p.journal().includes("un octet hors UTF-8 : ��\nla suite du journal\n"), c.p.journal());
});

// test_un_octet_hors_utf8_ne_bloque_pas_la_recopie_du_service (le relais du service normal : la recopie des services
// à part est aux lots qui les écrivent)
it("un flot de journaux, un octet hors UTF-8 en tête, est relayé en entier sans bloquer Litestream", async (t) => {
  const c = await conteneur(t, { env: { ESSAI_REPLIQUE: "bavard" } });
  const fin = await Promise.race([c.p.fini, pause(30_000).then(() => null)]);
  assert.equal(fin?.code, 0, "l'amorce n'a pas fini");
  const j = c.p.journal();
  assert.ok(j.includes("un octet hors UTF-8 : �\n") && j.includes("journal 003999"), j.slice(-500));
});

// test_litestream_est_lance_sans_l_adresse_neon
it("Litestream est lancé sans l'adresse Neon, et sa configuration passe par le tube", async (t) => {
  const c = await conteneur(t, { env: { DATABASE_URL_NEON: "postgresql://role:secret@ep-essai.example.invalid/essai" } });
  await c.p.fini;
  assert.deepEqual(c.lancements(), [
    { commande: "restore", tube: true, neon: false },
    { commande: "replicate", tube: true, neon: false },
  ]);
});

// test_l_amorce_annonce_ses_versions_et_lit_une_reserve_de_la_version_1 (la seconde moitié)
it("face à une réserve en version 1, le registre d'effacements n'est pas demandé", async (t) => {
  const c = await conteneur(t, { etat: { ...BON, v: 1 } });
  assert.equal((await c.p.fini).code, 0, c.p.journal());
  assert.deepEqual(
    c.reserve.vus.map((v) => v.chemin),
    ["/_etat"],
  );
  const c2 = await conteneur(t, { etat: BON });
  assert.equal((await c2.p.fini).code, 0);
  assert.deepEqual(
    c2.reserve.vus.map((v) => [v.chemin, v.entetes["x-megga-secret"] ?? null]),
    [
      ["/_etat", null],
      ["/_effacements", SECRET],
    ],
  );
});

// test_un_sigterm_juste_avant_le_service_n_est_pas_perdu
it("un SIGTERM juste avant le service n'est pas perdu : rien n'est lancé", async (t) => {
  const d = dossierEssai(t);
  // La santé de la préparation se ferme, et le SIGTERM arrive à ce moment-là.
  const lanceur = script(
    join(d, "lanceur.mjs"),
    `import { Sante, principal } from ${JSON.stringify(AMORCE)};
const fermer = Sante.prototype.fermer;
Sante.prototype.fermer = async function () {
  await fermer.call(this);
  process.kill(process.pid, "SIGTERM");
  await new Promise((ok) => setTimeout(ok, 200));
};
process.exitCode = await principal();`,
  );
  const c = await conteneur(t, { argv: [lanceur] });
  assert.equal((await c.p.fini).code, 0, c.p.journal());
  assert.deepEqual(
    c.lancements().map((l) => l.commande),
    ["restore"],
    "Litestream a été lancé en service après le SIGTERM",
  );
  assert.match(c.p.journal(), /SIGTERM avant le service/);
});

// Les services à part : le point d'accroche (les services eux-mêmes sont aux lots 3, 5 et 6).
describe("les services « restauration » et « migration »", () => {
  const RESTAURATION = { ...BON, service: "restauration", lignee: 2, source: 1, temoin_source: 5, restauration: { quand: "2026-11-28T10:00:00Z", export: null, proprietaire: "console" } };
  const MIGRATION = { ...BON, service: "migration", lignee: 2, migration: { id: "0123456789abcdef", etape: "copie", proprietaire: "console" } };
  const NEON = "postgresql://role:secret@ep-essai.example.invalid/essai";
  // Une fausse commande de service : elle lit l'état sur son entrée, note ce qu'elle a reçu, attend un SIGTERM si demandé.
  const SERVICE = (sortie) => `
import { readFileSync, writeFileSync } from "node:fs";
const etat = JSON.parse(readFileSync(0, "utf8"));
const vu = { args: process.argv.slice(2), service: etat.service, secret: etat.secret === "${SECRET}", neon: Boolean(process.env.DATABASE_URL_NEON), console_base: process.env.CONSOLE_BASE ?? null, signaux: 0 };
writeFileSync(${JSON.stringify(sortie)}, JSON.stringify(vu));
if (process.env.ESSAI_ATTENDRE) {
  process.on("SIGTERM", () => { vu.signaux += 1; writeFileSync(${JSON.stringify(sortie)}, JSON.stringify(vu)); });
  setTimeout(() => process.exit(0), 1500);
} else process.exit(Number(process.env.ESSAI_CODE ?? 0));
`;

  for (const [service, etat, compteRendu] of [
    ["restauration", RESTAURATION, "/_restauration"],
    ["migration", MIGRATION, "/_migration"],
  ]) {
    it(`« ${service} » absent de l'image : le refus est rendu à l'objet, le conteneur sort en échec`, async (t) => {
      const c = await conteneur(t, { etat });
      assert.equal((await c.p.fini).code, 3, c.p.journal());
      const rapport = c.reserve.vus.find((v) => v.chemin === compteRendu);
      assert.ok(rapport, "aucun compte rendu");
      assert.equal(rapport.entetes["x-megga-secret"], SECRET);
      assert.deepEqual(JSON.parse(rapport.corps), { ok: false, ...(service === "migration" ? { etape: "copie" } : {}), raison: `service « ${service} » absent de cette image` });
      assert.deepEqual(c.lancements(), [], "ni restauration ni Litestream");
    });
  }

  it("présent : lancé à la place de la console, l'état sur son entrée ; son code de sortie est celui du conteneur", async (t) => {
    for (const [service, etat, code] of [
      ["restauration", RESTAURATION, 0],
      ["restauration", RESTAURATION, 5],
      ["migration", MIGRATION, 0],
    ]) {
      const d = dossierEssai(t);
      const sortie = join(d, "vu.json");
      const accroches = join(d, "accroches-pretes");
      script(join(accroches, `${service}.mjs`), SERVICE(sortie));
      const c = await conteneur(t, { etat, env: { MEGGA_ACCROCHES: accroches, ESSAI_CODE: String(code), DATABASE_URL_NEON: NEON } });
      const fin = await c.p.fini;
      assert.equal(fin.code, code, c.p.journal());
      assert.deepEqual(c.lancements(), [], "le service mène lui-même Litestream");
      const vu = JSON.parse(readFileSync(sortie, "utf8"));
      assert.deepEqual(vu, { args: [join(c.donnees, "base.db")], service, secret: true, neon: service === "migration", console_base: join(c.donnees, "base.db"), signaux: 0 });
    }
  });

  it("présent : un seul SIGTERM relayé au service", async (t) => {
    const d = dossierEssai(t);
    const sortie = join(d, "vu.json");
    const accroches = join(d, "accroches-pretes");
    script(join(accroches, "restauration.mjs"), SERVICE(sortie));
    const c = await conteneur(t, { etat: RESTAURATION, env: { MEGGA_ACCROCHES: accroches, ESSAI_ATTENDRE: "1" } });
    assert.ok(await attendreQue(() => existsSync(sortie)), c.p.journal());
    c.p.kill("SIGTERM");
    await pause(100);
    c.p.kill("SIGTERM");
    assert.equal((await c.p.fini).code, 0, c.p.journal());
    assert.equal(JSON.parse(readFileSync(sortie, "utf8")).signaux, 1);
  });
});
