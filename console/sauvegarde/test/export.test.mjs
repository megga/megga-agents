// L'export chiffré de la base de la console, son envoi par la vraie entrée des exports de la porte (sur un R2 simulé),
// et la restauration depuis un export : une base SQLite entière et vérifiée, ou rien.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { test } from "node:test";
import { createGzip } from "node:zlib";
import { CONTENU, ErreurSauvegarde, chiffrer, effacerRestes, exporterBase, lireEntete, restaurer, restaurerExport, sauvegarder, verifierBase } from "../index.mjs";
import { TABLES_CONSOLE, TEMOIN, dossier, enMorceaux, entree, fabriquerBase, fausseEntree, image, ouvrirEnveloppe, paire, restes } from "./outils.mjs";

const REGISTRE = { entrees: [{ e: "ab".repeat(32), quand: 1_796_000_000_000 }], cle_scellee: { alg: "X25519-HKDF-SHA256-AES256GCM", cle: "0".repeat(16) } };

const refuse = (promesse, motif, message) => assert.rejects(promesse, (e) => e instanceof ErreurSauvegarde && (!motif || motif.test(e.message)), message);

const cleDonnees = async (chiffre, privee) => ouvrirEnveloppe(await lireEntete(enMorceaux(chiffre)), privee).toString("hex");

test("un export chiffré part par l'entrée des exports et se restaure en une base identique", async (t) => {
  const d = dossier(t);
  const e = await entree(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  const source = fabriquerBase(base);
  t.after(() => source.isOpen && source.close());
  assert.ok(statSync(`${base}-wal`).size > 0, "ce qui vient d'être écrit est encore dans le WAL");

  const resume = await sauvegarder({ base, genre: "quotidien", publique: publiqueB64, effacements: REGISTRE, tablesExigees: TABLES_CONSOLE, url: e.url });
  assert.match(resume.cle, /^quotidien\/\d{8}T\d{6}Z-[0-9a-f]{16}\.export$/);
  assert.equal(resume.lignes, 4 + 3 + 1 + 0 + 7 + 1);
  assert.ok(resume.octets > 0 && resume.duree_s >= 0);
  // L'entrée a choisi la clé, sous le dossier de la console ; un seul envoi, avec sa somme et sa longueur.
  assert.deepEqual([...e.r2.objets.keys()], [`quotidien/${e.dossier}/${resume.cle.split("/")[1]}`]);
  assert.deepEqual(e.requetes.map((r) => [r.methode, r.chemin]), [["PUT", "/quotidien"]]);
  assert.match(e.requetes[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(Number(e.requetes[0].longueur), resume.octets);
  // Rien n'est resté à côté de la base, et l'objet envoyé ne contient rien de lisible.
  assert.deepEqual(restes(d), []);
  const chiffre = e.objet(resume.cle);
  for (const lisible of [TEMOIN, "SQLite format 3", "hachage-de-mot-de-passe", REGISTRE.entrees[0].e, "admin_journal"]) assert.ok(!chiffre.includes(lisible), lisible);
  const entete = await lireEntete(enMorceaux(chiffre));
  assert.deepEqual(Object.keys(entete).sort(), ["alg", "cle", "contenu", "cree", "enveloppe", "ephemere", "format", "morceau"]);
  assert.equal(entete.contenu, CONTENU);
  assert.match(entete.cree, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);

  // Le service normal ne relit jamais un export : seul le service « restauration », ouvert par l'objet.
  const donnees = await cleDonnees(chiffre, privee);
  const cible = join(d, "restauree.db");
  await refuse(restaurer({ cle: resume.cle, cleDonnees: donnees, destination: cible, url: e.url }), /403/);
  assert.ok(!existsSync(cible));
  e.service("restauration");
  const r = await restaurer({ cle: resume.cle, cleDonnees: donnees, destination: cible, tablesAttendues: TABLES_CONSOLE, url: e.url });
  assert.equal(r.lignes, resume.lignes);
  assert.deepEqual(r.effacements, REGISTRE, "le registre joint revient avec la base");
  assert.deepEqual(r.tables, { account: 1, admin_journal: 7, compte_photo: 1, session: 3, user: 4, verification: 0 });
  // Prête pour Litestream : un fichier seul, à nous seuls ; aucune copie claire, aucun reste.
  assert.deepEqual(restes(d), []);
  assert.ok(!existsSync(`${cible}-wal`) && !existsSync(`${cible}-shm`));
  assert.equal(statSync(cible).mode & 0o777, 0o600);
  assert.deepEqual(image(cible), image(base), "la base restaurée est la source : schéma, lignes, prochaines clés");
  const relue = new DatabaseSync(cible);
  assert.equal(relue.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  // La clé auto-incrémentée repart au-dessus de la plus grande jamais donnée (9), pas de la plus grande présente (7).
  relue.exec("INSERT INTO admin_journal (quoi, quand) VALUES ('après la restauration', '2026-12-01T00:00:00.000Z')");
  assert.equal(relue.prepare("SELECT max(id) AS m FROM admin_journal").get().m, 10);
  relue.close();
});

test("un gros export part en plusieurs parties, par un envoi scellé, et se restaure", async (t) => {
  const d = dossier(t);
  const e = await entree(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 11 * 1024 * 1024 }).close();
  // De petites parties (5 Mio, le minimum de R2) : l'envoi en plusieurs parties sans fabriquer 32 Mio.
  const resume = await sauvegarder({ base, genre: "mensuel", publique: publiqueB64, url: e.url, simpleMax: 5 << 20, partie: 5 << 20 });
  assert.match(resume.cle, /^mensuel\//);
  const chemins = e.requetes.map((r) => `${r.methode} ${r.chemin.replace(/\/envois\/[^/]+/, "/envois/J")}`);
  assert.deepEqual(chemins, ["POST /mensuel/envois", "PUT /envois/J/1", "PUT /envois/J/2", "PUT /envois/J/3", "POST /envois/J/fin"]);
  const chiffre = e.objet(resume.cle);
  assert.equal(chiffre.length, resume.octets);
  assert.ok(resume.octets > 11 << 20, "plusieurs morceaux de chiffrement, plusieurs parties d'envoi");
  assert.deepEqual(restes(d), []);
  e.service("restauration");
  const cible = join(d, "restauree.db");
  await restaurer({ cle: resume.cle, cleDonnees: await cleDonnees(chiffre, privee), destination: cible, url: e.url });
  assert.deepEqual(image(cible), image(base));
});

test("sans clé publique, sans base, ou avec une base qui n'est pas celle de la console : aucun export", async (t) => {
  const d = dossier(t);
  const e = await entree(t);
  const { publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base).close();
  for (const mauvaise of ["", "pas du base64 !", Buffer.from("court").toString("base64"), undefined])
    await refuse(sauvegarder({ base, genre: "quotidien", publique: mauvaise, url: e.url }), /base64|longueur/);
  await refuse(sauvegarder({ base, genre: "annuel", publique: publiqueB64, url: e.url }), /genre/);
  // Une base absente est une erreur, et n'est pas créée au passage.
  await refuse(sauvegarder({ base: join(d, "absente.db"), genre: "quotidien", publique: publiqueB64, url: e.url }), /absente/);
  assert.ok(!existsSync(join(d, "absente.db")));
  // Une base neuve, sans table (une console démarrée sur un disque vide) : jamais une sauvegarde.
  new DatabaseSync(join(d, "vide.db")).close();
  await refuse(sauvegarder({ base: join(d, "vide.db"), genre: "quotidien", publique: publiqueB64, url: e.url }), /sans aucune table/);
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, tablesExigees: [...TABLES_CONSOLE, "twoFactor"], url: e.url }), /twoFactor/);
  writeFileSync(join(d, "texte.db"), "ceci n'est pas une base ".repeat(500));
  await refuse(sauvegarder({ base: join(d, "texte.db"), genre: "quotidien", publique: publiqueB64, url: e.url }), /copie de la base refusée/);
  assert.equal(e.r2.objets.size, 0, "rien n'est parti");
  assert.deepEqual(e.requetes, []);
  assert.deepEqual(restes(d), [], "aucune copie claire ni chiffrée laissée par un refus");
});

test("une restauration refusée ne laisse aucune base : mauvaise clé, export abîmé, destination prise, tables absentes", async (t) => {
  const d = dossier(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 2 * 1024 * 1024 }).close();
  const { fichier } = await exporterBase({ base, publique: publiqueB64, effacements: REGISTRE });
  const chiffre = readFileSync(fichier);
  assert.equal(statSync(fichier).mode & 0o777, 0o600);
  assert.equal(effacerRestes(d), 1, "l'export chiffré attendait son envoi");
  const donnees = await cleDonnees(chiffre, privee);
  const cible = join(d, "cible.db");
  const essayer = (octets, cle = donnees, options = {}) => restaurerExport({ source: enMorceaux(octets), cleDonnees: cle, destination: cible, ...options });

  await refuse(essayer(chiffre, randomBytes(32).toString("hex")), /mauvaise clé/);
  await refuse(essayer(chiffre, "pas une clé"), /hexadécimal/);
  const change = Buffer.from(chiffre);
  change[chiffre.length - 40] ^= 1;
  // Le dernier morceau abîmé : les premiers, authentifiés, sont déjà écrits quand le refus arrive. Rien n'en reste.
  await refuse(essayer(change), /morceau refusé/);
  await refuse(essayer(chiffre.subarray(0, chiffre.length - 1000)), /morceau refusé/);
  await refuse(essayer(chiffre.subarray(0, (1 << 20) + 16 + chiffre.indexOf(10, 17) + 1)), /morceau refusé/, "tronqué à la fin d'un morceau");
  await refuse(essayer(Buffer.from("bonjour\n")), /pas une sauvegarde/);
  await refuse(essayer(chiffre, donnees, { tablesAttendues: ["user", "passkey"] }), /passkey/);
  assert.ok(!existsSync(cible), "aucune base à la destination après un refus");
  assert.deepEqual(restes(d), [], "aucune base à moitié écrite");

  // Une destination déjà là (ou son WAL) n'est jamais écrasée : une restauration s'écrit dans une lignée neuve.
  for (const pris of [cible, `${cible}-wal`]) {
    writeFileSync(pris, "déjà là");
    await refuse(essayer(chiffre), /destination existe/);
    assert.equal(readFileSync(pris, "utf8"), "déjà là");
    effacerRestes(d);
    writeFileSync(pris, "");
    await refuse(essayer(chiffre), /destination existe/);
    rmSync(pris);
  }
  // Et le même export, intact, se restaure.
  const r = await essayer(chiffre, donnees, { tablesAttendues: TABLES_CONSOLE });
  assert.equal(r.tables.lest, 2);
  assert.deepEqual(image(cible), image(base));
});

test("un contenu bien chiffré mais faux est refusé : sans fin, aux comptes faux, suivi d'autre chose, pas de la console", async (t) => {
  const d = dossier(t);
  const { privee, publique } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base).close();
  // La copie claire d'une base, par VACUUM INTO, pour bâtir des contenus à la main.
  const copie = join(d, "copie.sqlite");
  const db = new DatabaseSync(base, { readOnly: true });
  db.prepare("VACUUM INTO ?").run(copie);
  db.close();
  const octets = readFileSync(copie);
  const sha256 = createHash("sha256").update(octets).digest("hex");
  const tables = verifierBase(copie);
  const tete = { sauvegarde: 1, effacements: {} };
  const entete = { console: 1, contenu: "sqlite", octets: octets.length, sha256, tables };
  const blocs = [];
  for (let i = 0; i < octets.length; i += 4096) blocs.push({ b: octets.subarray(i, i + 4096).toString("base64") });
  const fin = { fin: { blocs: blocs.length, octets: octets.length, sha256 } };
  let n = 0;
  const essayer = async (lignes, options = {}) => {
    const clair = Readable.from([lignes.map((l) => `${typeof l === "string" ? l : JSON.stringify(l)}\n`).join("")]).pipe(createGzip());
    const chiffre = [];
    for await (const m of chiffrer(clair, publique, { cree: "2026-11-30T00:00:00+00:00" })) chiffre.push(m);
    const tout = Buffer.concat(chiffre);
    const destination = join(d, `cible-${n++}.db`);
    return { destination, promesse: restaurerExport({ source: enMorceaux(tout), cleDonnees: await cleDonnees(tout, privee), destination, ...options }) };
  };
  const cas = {
    "sans ligne de fin": [[tete, entete, ...blocs], /sans ligne de fin/],
    "un bloc en moins": [[tete, entete, ...blocs.slice(1), fin], /comptes faux/],
    "un bloc en trop": [[tete, entete, ...blocs, blocs[0], fin], /plus long/],
    "deux blocs échangés": [[tete, entete, blocs[1], blocs[0], ...blocs.slice(2), fin], /comptes faux/],
    "la fin dément l'en-tête": [[tete, entete, ...blocs, { fin: { ...fin.fin, sha256: "0".repeat(64) } }], /comptes faux/],
    "suivi d'autre chose": [[tete, entete, ...blocs, fin, blocs[0]], /suivi d'autre chose/],
    "des comptes de lignes faux": [[tete, { ...entete, tables: { ...tables, user: 5 } }, ...blocs, fin], /n'a pas les lignes/],
    "une table de moins qu'annoncé": [[tete, { ...entete, tables: { ...tables, passkey: 1 } }, ...blocs, fin], /n'a pas les lignes/],
    "un export du noyau, pas de la console": [[tete, { format: 2, moteur: "sqlite", tables: [] }, { fin: {} }], /pas un export de la console/],
    "une première ligne inconnue": [[{ sauvegarde: 2 }, entete, ...blocs, fin], /inconnu/],
    "une ligne qui n'est pas du JSON": [[tete, entete, "pas du json", fin], /illisible/],
    "vide": [[], /inconnu/],
  };
  for (const [nom, [lignes, motif]] of Object.entries(cas)) {
    const { destination, promesse } = await essayer(lignes);
    await refuse(promesse, motif, nom);
    assert.ok(!existsSync(destination), nom);
  }
  // Un fichier qui n'est pas une base, ou une base abîmée, avec des comptes et une somme justes : refusé à l'ouverture.
  const faux = Buffer.from("x".repeat(8192));
  const s2 = createHash("sha256").update(faux).digest("hex");
  let { destination, promesse } = await essayer([tete, { ...entete, octets: faux.length, sha256: s2 }, { b: faux.toString("base64") }, { fin: { blocs: 1, octets: faux.length, sha256: s2 } }]);
  await refuse(promesse, /illisible|abîmée/);
  assert.ok(!existsSync(destination));
  const abimee = Buffer.from(octets);
  // L'en-tête de la deuxième page (un arbre de table) écrasé : la base s'ouvre, integrity_check la refuse.
  abimee.fill(0xff, 4096, 4096 + 16);
  const s3 = createHash("sha256").update(abimee).digest("hex");
  ({ destination, promesse } = await essayer([tete, { ...entete, sha256: s3 }, { b: abimee.toString("base64") }, { fin: { blocs: 1, octets: abimee.length, sha256: s3 } }]));
  await refuse(promesse, /illisible|abîmée|n'a pas les lignes/);
  assert.ok(!existsSync(destination));
  // Le contenu juste, bâti à la main, passe : les refus ci-dessus tiennent à ce qu'ils changent, pas à l'outil d'essai.
  ({ destination, promesse } = await essayer([tete, entete, ...blocs, fin]));
  await promesse;
  assert.deepEqual(image(destination), image(base));
  assert.deepEqual(restes(d), []);
});

test("l'entrée occupée se réessaie ; un refus, un plafond ou une panne ne laissent rien, et un envoi raté est abandonné", async (t) => {
  const d = dossier(t);
  const { publiqueB64 } = paire();
  const base = join(d, "base.db");
  fabriquerBase(base, { poids: 300_000 }).close();
  const cle = "quotidien/20261130T020000Z-0123456789abcdef.export";
  // 503 avec retry-after : rien n'a été écrit, l'envoi repart (deux fois au plus).
  let f = await fausseEntree(t, (req, corps, n) => (n < 3 ? [503, { erreur: "trop de corps en mémoire : réessayer" }, { "retry-after": "1" }] : [201, { cle, octets: corps.length }]));
  const r = await sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url, pauseMs: 1 });
  assert.equal(r.cle, cle);
  assert.equal(f.requetes.length, 3);
  // Toujours occupée : un refus, après trois essais.
  f = await fausseEntree(t, () => [503, { erreur: "trop de corps en mémoire : réessayer" }, { "retry-after": "1" }]);
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url, pauseMs: 1 }), /503/);
  assert.equal(f.requetes.length, 3);
  // Un 503 sans retry-after (l'écriture a peut-être eu lieu) ne se réessaie pas : un export ne s'écrit pas deux fois.
  f = await fausseEntree(t, () => [503, { erreur: "erreur passagère" }]);
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url, pauseMs: 1 }), /503 erreur passagère/);
  assert.equal(f.requetes.length, 1);
  for (const [statut, erreur] of [[429, "plafond d'exports atteint"], [403, "bail retiré"], [409, "clé déjà prise"], [413, "trop gros"]]) {
    f = await fausseEntree(t, () => [statut, { erreur }]);
    await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url }), new RegExp(`${statut} ${erreur}`));
    assert.equal(f.requetes.length, 1);
  }
  // Une réponse sans clé, ou avec une clé d'une autre forme : refusée.
  f = await fausseEntree(t, () => [201, { cle: "quotidien/../autre.export" }]);
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url }), /sans clé/);
  // L'entrée injoignable.
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: "http://127.0.0.1:1" }), /injoignable/);
  // Une partie refusée au milieu d'un envoi : l'envoi est abandonné (DELETE), l'erreur remonte.
  f = await fausseEntree(t, (req) => {
    if (req.method === "POST" && req.url === "/quotidien/envois") return [201, { envoi: "jeton.sceau" }];
    if (req.method === "PUT" && req.url === "/envois/jeton.sceau/1") return [200, { etag: "recu-1" }];
    if (req.method === "DELETE") return [204];
    return [429, { erreur: "plafond d'exports atteint" }];
  });
  await refuse(sauvegarder({ base, genre: "quotidien", publique: publiqueB64, url: f.url, simpleMax: 1000, partie: 200_000 }), /429/);
  assert.deepEqual(f.requetes.map((x) => `${x.methode} ${x.chemin}`), ["POST /quotidien/envois", "PUT /envois/jeton.sceau/1", "PUT /envois/jeton.sceau/2", "DELETE /envois/jeton.sceau"]);
  assert.equal(f.requetes[1].octets, 200_000);
  assert.deepEqual(restes(d), [], "le fichier chiffré est effacé après chaque essai, réussi ou non");
});

test("une clé d'export d'une autre forme n'est jamais demandée à l'entrée", async (t) => {
  const d = dossier(t);
  const f = await fausseEntree(t, () => [200, {}]);
  for (const cle of ["", "quotidien/../../autre", "annuel/20261130T020000Z-0123456789abcdef.export", "/quotidien/20261130T020000Z-0123456789abcdef.export", undefined])
    await refuse(restaurer({ cle, cleDonnees: "ab".repeat(32), destination: join(d, "x.db"), url: f.url }), /clé d'export invalide/);
  assert.deepEqual(f.requetes, []);
});

test("un export pris pendant que la console écrit est un instant cohérent de la base", async (t) => {
  const d = dossier(t);
  const { privee, publiqueB64 } = paire();
  const base = join(d, "base.db");
  const source = fabriquerBase(base);
  t.after(() => source.isOpen && source.close());
  // Une transaction ouverte et non validée pendant l'export : deux lignes qui vont ensemble, ou aucune.
  source.exec("BEGIN IMMEDIATE; INSERT INTO \"user\" VALUES ('u9', 'En cours', 'u9@exemple.test', 0, '2026-11-30T18:00:00.000Z');");
  const { fichier, tables } = await exporterBase({ base, publique: publiqueB64 });
  source.exec("INSERT INTO session VALUES ('s9', 'jeton-9', 'u9', '2026-12-30T18:00:00.000Z'); COMMIT;");
  assert.deepEqual([tables.user, tables.session], [4, 3], "la transaction en cours n'est pas dans l'export");
  const chiffre = readFileSync(fichier);
  const cible = join(d, "cible.db");
  await restaurerExport({ source: createReadStream(fichier), cleDonnees: await cleDonnees(chiffre, privee), destination: cible });
  const relue = new DatabaseSync(cible, { readOnly: true });
  assert.equal(relue.prepare('SELECT count(*) AS n FROM "user" WHERE id = ?').get("u9").n, 0);
  relue.close();
});
