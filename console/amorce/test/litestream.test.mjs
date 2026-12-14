// Les essais de l'amorce avec le vrai binaire de Litestream (MEGGA_LITESTREAM_ESSAI) : la vraie réserve de la porte
// (porte/src/reserve.js, R2 simulé), une fausse console qui écrit par le vrai src/lib/donnees/sqlite.ts, des écritures,
// un arrêt doux, une restauration vérifiée contre le témoin, les lignes retrouvées ; puis un conteneur périmé arrêté,
// Litestream mort seul, une recopie tronquée et une réserve muette refusées, le registre d'effacements, l'écart de
// recopie. Sautés sans binaire : l'intégration continue le télécharge, vérifié par son empreinte (.github/workflows/console.yml).
// Le nom de l'essai du noyau (tests/test_amorce.py) est rappelé au-dessus de chacun.

import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ECHEC_LITESTREAM, configuration, lancerAvecTube } from "../amorce.mjs";
import {
  Banc,
  LITESTREAM,
  SECRET,
  SERVEUR_ESSAI,
  arreter,
  attendreQue,
  dossierEssai,
  enfants,
  litestreamPresent,
  pause,
  photo,
  portLibre,
  portOuvert,
  script,
  sonder,
} from "./outils.mjs";

const skip = litestreamPresent() ? false : "Litestream absent (MEGGA_LITESTREAM_ESSAI)";

/** Le TXID de la dernière restauration dans le journal d'une amorce. */
const restauration = (p) =>
  p
    .journal()
    .split("\n")
    .filter((l) => l.includes('"evt":"amorce_restauration"'))
    .map((l) => JSON.parse(l))
    .at(-1);

const lireJson = async (port, chemin) => (await fetch(`http://127.0.0.1:${port}${chemin}`)).json();

/** Ce qu'un journal d'amorce dit d'un échec : une panique de Go depuis sa première ligne, sinon sa fin. */
function extrait(journal) {
  const lignes = journal.split("\n");
  const i = lignes.findIndex((l) => /^(panic:|fatal error:|SIGSEGV|unexpected fault)/.test(l));
  return i >= 0 ? lignes.slice(Math.max(0, i - 5), i + 25).join("\n") : journal.slice(-4000);
}

// test_la_configuration_de_litestream : sa forme, lue par le vrai binaire, par le tube
it("la configuration est lue par le vrai binaire, par le tube", { skip }, async () => {
  const p = lancerAvecTube(LITESTREAM, ["databases", "-json", "-no-expand-env", "-config", "/dev/fd/3"], configuration("/data/base.db", 3, SECRET, "/data/litestream.sock"));
  let sortie = "";
  p.stdout.on("data", (m) => (sortie += m));
  const code = await new Promise((ok) => p.on("close", ok));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(sortie), [{ path: "/data/base.db", replica: "s3" }]);
});

describe("avec Litestream", { skip, concurrency: false }, () => {
  // test_aller_et_retour_avec_litestream
  it("aller et retour : écrire, arrêter en douceur, restaurer, tout retrouver", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    // La console reçoit la base, la socket et l'option B ; jamais une adresse Neon. SQLite réglé pour Litestream.
    const env = await lireJson(banc.port, "/env");
    assert.deepEqual(
      { recopie: env.MEGGA_RECOPIE, base: env.CONSOLE_BASE, socket: env.MEGGA_LITESTREAM_SOCKET, neon: env.neon },
      { recopie: "1", base: join(banc.donnees, "base.db"), socket: join(banc.donnees, "litestream.sock"), neon: false },
    );
    assert.ok(Number(env.MEGGA_RESTAURATION_S) >= 0);
    assert.deepEqual(await lireJson(banc.port, "/reglages"), { journal_mode: "wal", busy_timeout: 5000, synchronous: 1, secure_delete: 1, wal_autocheckpoint: 0 });
    assert.deepEqual(await banc.ecrire("un"), { statut: 200, corps: { n: 1 } });
    // Une écriture longue : l'arrêt doux arrive pendant elle ; la console la finit avant de s'arrêter (comme Next).
    const longue = banc.ecrire("deux", { attente: 3000 });
    await pause(1000);
    const fin = await arreter(p);
    assert.deepEqual(await longue, { statut: 200, corps: { n: 2 } });
    assert.equal(fin.code, 0, p.journal().slice(-2000));
    const temoin = (await banc.harnais("etat", "GET")).temoins["1"];
    assert.ok(temoin > 0);
    // Un redémarrage : la base locale effacée, restaurée depuis la recopie, vérifiée contre le témoin.
    p = await banc.demarrer();
    assert.ok(restauration(p).txid >= temoin, JSON.stringify(restauration(p)));
    assert.deepEqual(await banc.lignes(), ["un", "deux"]);
    assert.deepEqual(await banc.ecrire("trois"), { statut: 200, corps: { n: 3 } });
    assert.equal((await arreter(p)).code, 0);
  });

  // L'essai 1 du plan (phase 6, lot 7 ; R62) : sous Litestream, la console ne fait plus de point de contrôle
  // (wal_autocheckpoint=0) ; Litestream en fait, et prend un instant le verrou d'écriture. Des écritures en rafale, assez pour
  // qu'il en fasse un (1 000 pages du WAL, son seuil par défaut) : aucune n'échoue, SQLITE_BUSY n'est jamais remonté. Le
  // fichier de la base grossit pendant la rafale, ce que seul un point de contrôle fait (la console n'en fait aucun) : des
  // écritures passent donc pendant et après lui ; sinon la rafale continue (240 lots au plus) jusqu'à le voir.
  it("des écritures en rafale pendant les points de contrôle de Litestream : aucune n'échoue", async (t) => {
    const banc = await Banc.ouvrir(t);
    const p = await banc.demarrer();
    const base = join(banc.donnees, "base.db");
    const avant = statSync(base).size;
    // Environ 3 Ko par ligne, presque une page de 4 Kio : 1 500 écritures, 25 à la fois, environ 1 500 pages de WAL.
    const texte = "x".repeat(3000);
    const t0 = Date.now();
    let echecs = 0;
    let n = 0;
    // Le premier lot après lequel la base a grossi : un point de contrôle a eu lieu ; des lots écrivent encore après lui.
    let premier = null;
    for (let lot = 0; lot < 60 || (premier === null && lot < 240); lot++) {
      const r = await Promise.all(Array.from({ length: 25 }, () => banc.ecrire(texte).catch(() => ({ statut: 0 }))));
      echecs += r.filter((x) => x.statut !== 200).length;
      n = Math.max(n, ...r.map((x) => x.corps?.n ?? 0));
      if (premier === null && statSync(base).size > avant + 1_000_000) premier = lot;
    }
    const ms = Date.now() - t0;
    assert.equal(echecs, 0, p.journal().slice(-2000));
    assert.ok(n >= 1500, `${n} écritures`);
    assert.ok(premier !== null, `aucun point de contrôle vu : la base reste à ${statSync(base).size} octets (${avant} au départ)`);
    assert.doesNotMatch(p.journal(), /database is locked|SQLITE_BUSY/);
    console.log(JSON.stringify({ mesure: "écritures pendant les points de contrôle de Litestream", ecritures: n, ms, point_de_controle_apres_le_lot: premier, base_octets: statSync(base).size }));
    assert.equal((await arreter(p)).code, 0, p.journal().slice(-2000));
  });

  // La dernière recopie (relecture de ce lot) : une écriture acquittée juste avant l'arrêt doux, avant la recopie de la
  // seconde qui suit, revient. Sans amorce/console.mjs, Litestream la perdait (l'essai suivant le montre).
  it("une écriture acquittée juste avant l'arrêt doux revient : la dernière recopie est faite", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    await pause(2500); // la création de la table est recopiée
    const avant = (await banc.harnais("etat", "GET")).temoins["1"];
    assert.deepEqual(await banc.ecrire("juste avant"), { statut: 200, corps: { n: 1 } });
    const fin = await arreter(p);
    assert.equal(fin.code, 0, p.journal().slice(-1500));
    assert.match(p.journal(), /litestream shut down/);
    assert.ok((await banc.harnais("etat", "GET")).temoins["1"] > avant, "rien de recopié après l'écriture");
    p = await banc.demarrer();
    assert.deepEqual(await banc.lignes(), ["juste avant"]);
    await arreter(p);
  });

  // La première seconde (relecture de ce lot) : Litestream ne suit une base qu'à sa première recopie, et ne recopie à
  // l'arrêt qu'une base suivie. L'amorce la fait naître avant lui et force cette première recopie dès son lancement.
  it("une écriture dès le premier instant, puis l'arrêt, est recopiée : sur une lignée neuve, puis après une restauration", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    assert.deepEqual(await banc.ecrire("tout de suite"), { statut: 200, corps: { n: 1 } });
    assert.equal((await arreter(p)).code, 0);
    assert.match(p.journal(), /"evt":"amorce_recopie_suivie"/);
    assert.ok((await banc.harnais("etat", "GET")).temoins["1"] > 0, "rien de recopié");
    p = await banc.demarrer();
    assert.deepEqual(await banc.lignes(), ["tout de suite"]);
    assert.deepEqual(await banc.ecrire("encore"), { statut: 200, corps: { n: 2 } });
    assert.equal((await arreter(p)).code, 0);
    p = await banc.demarrer();
    assert.deepEqual(await banc.lignes(), ["tout de suite", "encore"]);
    await arreter(p);
  });

  // Ce que console.mjs contourne, gardé en essai : si une version de Litestream le corrige, cet essai le dira.
  it("Litestream 0.5.18 saute sa dernière recopie quand la console sort en 143", async (t) => {
    const d = dossierEssai(t);
    const base = join(d, "base.db");
    const config = `dbs:\n  - path: ${base}\n    replica:\n      type: file\n      path: ${join(d, "recopie")}\n      sync-interval: 1s\nlogging:\n  stderr: true\n`;
    const port = await portLibre();
    // MEGGA_RECOPIE comme en production : busy_timeout en tout premier (lot 2, défaut 6). Sans lui, la fausse console
    // tombait parfois sur le verrou que Litestream prend en commençant à suivre la base (« database is locked », vu dans
    // l'image sous émulation au lot 3), et l'essai échouait avant d'arriver à ce qu'il montre.
    const p = lancerAvecTube(LITESTREAM, ["replicate", "-no-expand-env", "-config", "/dev/fd/3", "-exec", `${process.execPath} ${SERVEUR_ESSAI}`], config, {
      env: { ...process.env, MEGGA_RECOPIE: "1", CONSOLE_BASE: base, PORT: String(port), NODE_OPTIONS: "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON" },
    });
    let journal = "";
    p.stderr.on("data", (m) => (journal += m));
    p.stdout.on("data", () => {});
    const fin = new Promise((ok) => p.on("close", (code) => ok(code)));
    assert.ok(await attendreQue(async () => (await sonder(port)).statut === 200), journal);
    p.kill("SIGTERM");
    assert.equal(await fin, 1);
    assert.match(journal, /cannot wait for exec process: exit status 143/);
    assert.doesNotMatch(journal, /litestream shut down/);
  });

  // test_un_conteneur_perime_s_arrete
  it("un conteneur périmé s'arrête", async (t) => {
    const banc = await Banc.ouvrir(t);
    const ancien = await banc.demarrer();
    assert.equal((await banc.ecrire("un")).statut, 200);
    const portAncien = banc.port;
    // Un successeur démarre (un bail neuf) alors que l'ancien tourne encore : l'ancien voit son bail retiré et s'arrête.
    const t0 = Date.now();
    const nouveau = await banc.demarrer();
    const fin = await Promise.race([ancien.fini, pause(30_000).then(() => null)]);
    assert.ok(fin, "l'ancien tourne encore");
    assert.ok(Date.now() - t0 < 30_000);
    assert.match(ancien.journal(), /bail retiré : un autre conteneur a pris la base/);
    assert.equal((await sonder(banc.port)).statut, 200);
    assert.equal(await portOuvert(portAncien), false, "l'ancienne console ne sert plus");
    await arreter(nouveau);
  });

  // test_litestream_mort_seul_le_noyau_ne_sert_plus
  it("Litestream mort seul : la console ne sert plus, l'amorce sort en échec", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    assert.equal((await banc.ecrire("un")).statut, 200);
    const litestream = enfants(p);
    assert.equal(litestream.length, 1, String(litestream));
    const t0 = Date.now();
    process.kill(litestream[0], "SIGKILL");
    const fin = await Promise.race([p.fini, pause(15_000).then(() => null)]);
    assert.equal(fin?.code, ECHEC_LITESTREAM, p.journal().slice(-2000));
    assert.ok(Date.now() - t0 < 10_000);
    assert.equal(await portOuvert(banc.port), false, "la console ne sert plus");
    assert.match(p.journal(), /"evt":"amorce_litestream_mort".*"arret_demande":false/);
    // Un arrêt doux, lui, ne passe pas pour une mort de Litestream : la dernière recopie, le code 0.
    p = await banc.demarrer();
    assert.equal((await banc.ecrire("encore là")).statut, 200);
    assert.equal((await arreter(p)).code, 0);
    assert.doesNotMatch(p.journal(), /amorce_litestream_mort/);
  });

  // test_litestream_mort_pendant_un_tour_le_tour_n_est_pas_acquitte
  it("Litestream mort pendant une écriture : elle n'est pas acquittée, et ce qui est acquitté revient", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    assert.equal((await banc.ecrire("un")).statut, 200);
    await pause(2500); // la première écriture est recopiée (sync-interval : 1 s)
    const issue = banc.ecrire("deux", { attente: 1500 }).catch((e) => ({ statut: 0, erreur: e.name }));
    await pause(500); // l'écriture attend
    process.kill(enfants(p)[0], "SIGKILL");
    assert.equal((await p.fini).code, ECHEC_LITESTREAM);
    assert.notEqual((await issue).statut, 200, "écriture acquittée après la mort de Litestream");
    p = await banc.demarrer();
    assert.deepEqual(await banc.lignes(), ["un"]);
    assert.deepEqual(await banc.ecrire("trois"), { statut: 200, corps: { n: 2 } });
    await arreter(p);
  });

  // test_une_recopie_tronquee_ou_une_reserve_muette_n_ouvrent_jamais_la_base
  it("une recopie tronquée ou une réserve muette n'ouvrent jamais la base", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    assert.equal((await banc.ecrire("un")).statut, 200);
    await arreter(p);
    const temoin = (await banc.harnais("etat", "GET")).temoins["1"];
    // Le témoin au-dessus de ce que la recopie contient : une recopie tronquée.
    await banc.harnais(`temoin?valeur=${temoin + 50}`);
    p = await banc.demarrer({ attendreSante: false });
    const refus = async () => {
      const s = await sonder(banc.port);
      return s.corps.etat === "refus" ? s : null;
    };
    let s = await attendreQue(refus);
    assert.equal(s?.statut, 503);
    assert.match(s.corps.raison, /en retard sur le témoin/);
    assert.deepEqual(enfants(p), [], "ni Litestream ni la console ne tournent");
    assert.equal((await arreter(p)).code, 0);
    // Une réserve muette : refus, jamais une base vide.
    await banc.harnais(`temoin?valeur=${temoin}`);
    await banc.harnais("muette?oui=1");
    const avant = photo(banc.donnees);
    p = await banc.demarrer({ attendreSante: false, env: { MEGGA_ATTENTE_RESERVE_S: "2" } });
    s = await attendreQue(refus);
    assert.match(s?.corps.raison ?? "", /muette/);
    // Rien n'a été ouvert : ni Litestream ni la console, et le dossier de la base tel qu'il était.
    assert.deepEqual(enfants(p), []);
    assert.deepEqual(photo(banc.donnees), avant);
    await arreter(p);
    await banc.harnais("muette?oui=0");
    // Tout revient : la restauration passe.
    p = await banc.demarrer();
    assert.deepEqual(await banc.lignes(), ["un"]);
    await arreter(p);
  });

  // Le registre d'effacements (ADR-014), rejoué avant Litestream ; la vraie fonction de la console (lot 4) est essayée dans
  // confirmation.test.mjs. Ici, une image sans elle (un dossier d'accroches vide), puis une fausse qui dit ce qu'elle reçoit.
  it("un registre d'effacements non vide : refus sans la fonction de la console, rejoué avec elle", async (t) => {
    const banc = await Banc.ouvrir(t);
    let p = await banc.demarrer();
    await arreter(p);
    await banc.harnais("effacer?personne=quelqu-un");
    p = await banc.demarrer({ attendreSante: false, env: { MEGGA_ACCROCHES: dossierEssai(t) } });
    const s = await attendreQue(async () => {
      const r = await sonder(banc.port);
      return r.corps.etat === "refus" ? r : null;
    });
    assert.match(s?.corps.raison ?? "", /registre d'effacements ne peut pas être rejoué/);
    assert.deepEqual(enfants(p), []);
    await arreter(p);
    // La fonction présente (une fausse, ici) : elle reçoit le registre et la base restaurée, avant Litestream.
    const d = dossierEssai(t);
    const vu = join(d, "vu.json");
    script(
      join(d, "effacements.mjs"),
      `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const r = JSON.parse(readFileSync(0, "utf8"));
writeFileSync(${JSON.stringify(vu)}, JSON.stringify({ n: r.entrees.length, cle: /^[0-9a-f]{64}$/.test(r.cle), base: existsSync(process.argv[3]), litestream: existsSync(${JSON.stringify(join(banc.donnees, "litestream.sock"))}) }));
console.log(JSON.stringify({ effacees: r.entrees.length }));`,
    );
    p = await banc.demarrer({ env: { MEGGA_ACCROCHES: d } });
    assert.deepEqual(JSON.parse(readFileSync(vu, "utf8")), { n: 1, cle: true, base: true, litestream: false });
    assert.equal(restauration(p).effacees, 1);
    await arreter(p);
  });

  // test_l_ecart_de_recopie_voit_une_recopie_qui_prend_du_retard (R44), par le calcul de /api/sante
  it("l'écart de recopie voit une recopie qui prend du retard", async (t) => {
    const banc = await Banc.ouvrir(t);
    const p = await banc.demarrer();
    // La réserve retient chaque écriture 0,4 s ; deux écrivains ; un relevé de l'écart toutes les 0,3 s (chacun force
    // une recopie locale, donc un TXID). L'essai note de son côté l'heure où chaque TXID apparaît : l'écart doit suivre
    // l'âge vrai du premier TXID pas encore recopié, à 1,5 s près.
    await banc.harnais("retenir?ms=400");
    let fini = false;
    const ecrire = async (qui) => {
      for (let i = 0; !fini; i++) {
        await banc.ecrire(`${qui}-${i}`).catch(() => {});
        await pause(200);
      }
    };
    const ecrivains = [ecrire("a"), ecrire("b")];
    const apparus = new Map();
    const mesures = [];
    try {
      const t0 = Date.now();
      let prochaine = t0;
      while (Date.now() - t0 < 26_000) {
        await pause(300);
        let e;
        try {
          e = await lireJson(banc.port, "/ecart");
        } catch (err) {
          // Le journal de l'amorce, pour ne pas deviner pourquoi la console ne répond plus.
          throw new Error(`relevé de l'écart impossible (${err.cause?.code ?? err.message}) après ${mesures.length} mesures :\n${extrait(p.journal())}`);
        }
        if (!apparus.has(e.txid)) apparus.set(e.txid, Date.now());
        if (Date.now() >= prochaine + 4000) {
          prochaine = Date.now();
          const premiers = [...apparus].filter(([x]) => x > e.txid_recopie).map(([, q]) => q);
          const vrai = premiers.length ? (Date.now() - Math.min(...premiers)) / 1000 : 0;
          mesures.push([e.ecart_txid, Math.round(vrai * 10) / 10, e.ecart_s]);
        }
      }
    } finally {
      fini = true;
      await Promise.all(ecrivains);
      await banc.harnais("retenir?ms=0");
    }
    const enRetard = mesures.filter((m) => m[0] >= 10);
    assert.ok(enRetard.length >= 3 && Math.max(...enRetard.map((m) => m[1])) >= 4, `la réserve retenue n'a pas fait prendre de retard : ${JSON.stringify(mesures)}`);
    assert.ok(
      enRetard.every((m) => (m[2] ?? 0) >= m[1] - 1.5),
      `l'écart ne suit pas l'âge vrai (écart en TXID, âge vrai, écart de la console) : ${JSON.stringify(mesures)}`,
    );
    assert.equal((await arreter(p)).code, 0, extrait(p.journal()));
  });
});

it("le binaire d'essai est celui de la version épinglée", { skip }, async () => {
  const p = lancerAvecTube(LITESTREAM, ["version"], "");
  let sortie = "";
  p.stdout.on("data", (m) => (sortie += m));
  await new Promise((ok) => p.on("close", ok));
  assert.equal(sortie.trim(), "0.5.18");
  assert.ok(existsSync(LITESTREAM));
});
