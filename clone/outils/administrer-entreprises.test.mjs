// entreprises/administrer.sh, face à un petit serveur HTTP local. Aucun appel à Cloudflare. Un faux curl note ses arguments,
// puis lance le vrai : la clé de l'opérateur ne doit pas y être, et rien de secret ne doit s'afficher.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

const SCRIPT = new URL("../entreprises/administrer.sh", import.meta.url).pathname;
const CLE = "cle-de-l-operateur-des-essais_0123456789";
const RENDU = { version: 2, cle: "CLE-RENDUE-des-essais-Aa1Bb2Cc3Dd4", secret: "SECRET-RENDU-des-essais-Ee5Ff6Gg7" };
const JETON = "Zk9vQ2x7Lw3TnR8sYp4HdB6mXc1VaE5uJg0KqWf";
const VRAI_CURL = execFileSync("bash", ["-c", "command -v curl"], { encoding: "utf8" }).trim();

let dossier, serveur, adresse, recues, repondre;

before(async () => {
  serveur = createServer((req, res) => {
    let corps = "";
    req.on("data", (m) => (corps += m)).on("end", () => {
      recues.push({ methode: req.method, chemin: req.url, autorisation: req.headers.authorization, type: req.headers["content-type"], corps: corps && JSON.parse(corps) });
      repondre(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  adresse = `http://127.0.0.1:${serveur.address().port}`;
  dossier = mkdtempSync(join(tmpdir(), "administrer-"));
  writeFileSync(join(dossier, "curl"), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" >> "$JOURNAL"\nexec "$VRAI_CURL" "$@"\n`);
  chmodSync(join(dossier, "curl"), 0o755);
  writeFileSync(join(dossier, "cle"), `${CLE}\n`, { mode: 0o600 });
});
after(() => {
  serveur.close();
  rmSync(dossier, { recursive: true, force: true });
});
beforeEach(() => {
  recues = [];
  repondre = json(200, { etat: "fait" });
  for (const f of ["journal", "sortie.json", "op-1.cle"]) rmSync(join(dossier, f), { force: true });
});

const json = (code, corps, entetes = {}) => (_req, res) => res.writeHead(code, { "Content-Type": "application/json", ...entetes }).end(JSON.stringify(corps));

// spawn, pas spawnSync : le serveur tourne dans ce processus.
function lancer(args, { env = {}, entree = "", trace = false } = {}) {
  return new Promise((ok) => {
    const p = spawn("bash", [...(trace ? ["-x"] : []), SCRIPT, ...args], {
      env: { PATH: `${dossier}:${process.env.PATH}`, HOME: dossier, JOURNAL: join(dossier, "journal"), VRAI_CURL, ENTREPRISES_URL: adresse, ENTREPRISES_CLE_FICHIER: join(dossier, "cle"), ...env },
    });
    let sortie = "";
    p.stdout.on("data", (m) => (sortie += m));
    p.stderr.on("data", (m) => (sortie += m));
    p.on("close", (statut) => ok({ statut, sortie, curl: existsSync(join(dossier, "journal")) ? readFileSync(join(dossier, "journal"), "utf8") : "" }));
    p.stdin.on("error", () => {}); // le script peut finir sans lire son entrée
    p.stdin.end(entree);
  });
}
const sortie = () => join(dossier, "sortie.json");

function rienDeSecret(r) {
  for (const v of [CLE, RENDU.cle, RENDU.secret, JETON]) assert.ok(!r.sortie.includes(v) && !r.curl.includes(v), "une valeur secrète est visible");
}

test("emettre : les valeurs dans un fichier 600, la version seule à l'écran, la clé hors des arguments de curl", async () => {
  repondre = json(200, RENDU);
  const r = await lancer(["emettre", "cabinet-1", "recu", "site", sortie()], { trace: true });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(recues, [{ methode: "POST", chemin: "/interne/admin/emettre", autorisation: `Bearer ${CLE}`, type: "application/json", corps: { entreprise: "cabinet-1", sens: "recu", portee: "site" } }]);
  assert.deepEqual(JSON.parse(readFileSync(sortie(), "utf8")), { entreprise: "cabinet-1", sens: "recu", portee: "site", ...RENDU });
  assert.equal(statSync(sortie()).mode & 0o777, 0o600);
  assert.ok(r.sortie.includes("Version 2") && r.sortie.includes(sortie()));
  assert.ok(r.curl.includes("/interne/admin/emettre")); // le faux curl a bien servi
  rienDeSecret(r);
});

test("emettre : un fichier qui existe, ou un lien, est refusé avant l'appel et reste intact", async () => {
  writeFileSync(sortie(), "déjà là");
  let r = await lancer(["emettre", "cabinet-1", "emis", sortie()]);
  assert.equal(r.statut, 2);
  assert.equal(readFileSync(sortie(), "utf8"), "déjà là");
  rmSync(sortie());
  symlinkSync(join(dossier, "nulle-part"), sortie());
  r = await lancer(["emettre", "cabinet-1", "emis", sortie()]);
  assert.equal(r.statut, 2);
  r = await lancer(["emettre", "cabinet-1", "emis", join(dossier, "absent", "sortie.json")]);
  assert.equal(r.statut, 2);
  assert.deepEqual(recues, []);
});

test("emettre : un refus n'affiche que le champ « erreur » et ne laisse aucun fichier", async () => {
  repondre = json(409, { erreur: "deux versions déjà actives", ...RENDU });
  const r = await lancer(["emettre", "cabinet-1", "emis", sortie()]);
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /deux versions déjà actives/);
  assert.doesNotMatch(r.sortie, /à retirer|retirez/);
  assert.ok(!existsSync(sortie()));
  rienDeSecret(r);
});

test("emettre : un nom de fichier long, daté, avec une majuscule, est admis", async () => {
  repondre = json(200, RENDU);
  const nom = join(dossier, "cles-cabinet-1-site-2026-12-31-Paris.json");
  const r = await lancer(["emettre", "cabinet-1", "recu", "site", nom]);
  assert.equal(r.statut, 0, r.sortie);
  assert.ok(existsSync(nom));
});

test("emettre : après l'appel, un échec dit que la version est à retirer", async () => {
  // La version est connue, mais la réponse est incomplète.
  repondre = json(200, { version: 7, cle: RENDU.cle });
  let r = await lancer(["emettre", "cabinet-1", "emis", sortie()]);
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /La version 7 est née.*retirez-la/);
  assert.ok(!existsSync(sortie()));
  rienDeSecret(r);
  // Une panne du Worker, puis une liaison coupée : la version a pu naître.
  for (const panne of [json(500, { erreur: "panne", ...RENDU }), (_q, res) => res.destroy()]) {
    repondre = panne;
    r = await lancer(["emettre", "cabinet-1", "emis", sortie()]);
    assert.equal(r.statut, 1);
    assert.match(r.sortie, /Une version a pu naître.*à retirer/);
    assert.ok(!existsSync(sortie()));
    rienDeSecret(r);
  }
  // Personne à l'adresse : rien n'est né.
  r = await lancer(["emettre", "cabinet-1", "emis", sortie()], { env: { ENTREPRISES_URL: "http://127.0.0.1:1" } });
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /rien n'a été demandé/);
  assert.ok(!existsSync(sortie()));
});

test("un secret passé en argument, à n'importe quelle place, est refusé sans être répété ni envoyé", async () => {
  const config = join(dossier, "config.json");
  writeFileSync(config, "{}");
  const hexa = createHash("sha256").update("essai").digest("hex").slice(0, 40);
  // Une clé en base64url dont les tirets coupent toutes les suites : aucune n'a vingt signes.
  const hachee = "aB3dE_fG7hI-jK9lM_nO2pQ-rS4tU_vW6xY-zA8bC_d";
  for (const s of [JETON, hexa, hachee]) {
    for (const args of [
      [s], ["creer", s, "europe", config], ["creer", "cabinet-1", s, config], ["creer", "cabinet-1", "europe", s], ["creer", "cabinet-1", "europe", config, s], ["configurer", s, config], ["configurer", "cabinet-1", s], ["configurer", "cabinet-1", config, s],
      ["couper", s], ["couper", "cabinet-1", s], ["effacer", "cabinet-1", s], ["effacer", "cabinet-1", "--listes-videes", s], ["effacements", s],
      ["emettre", "cabinet-1", s], ["emettre", "cabinet-1", s, sortie()], ["emettre", "cabinet-1", "recu", s, sortie()], ["emettre", "cabinet-1", "emis", s],
      ["emettre", "cabinet-1", "emis", sortie(), s], ["retirer", "cabinet-1", "emis", s], ["retirer", "cabinet-1", "recu", "site", s], ["cle-operateur", s, sortie()], ["cle-operateur", "op-1", s],
    ]) {
      const r = await lancer(args);
      assert.equal(r.statut, 2, `${args.map((a) => (a === s ? "<secret>" : a)).join(" ")} : ${r.sortie}`);
      assert.ok(!r.sortie.includes(s), "le secret est répété");
      assert.equal(r.curl, "");
    }
  }
  assert.deepEqual(recues, []);
  assert.ok(!existsSync(sortie()));
});

test("la clé : lue dans un fichier fermé aux autres, ou sur l'entrée ; jamais répétée", async () => {
  const ouverte = join(dossier, "cle-ouverte");
  writeFileSync(ouverte, CLE);
  chmodSync(ouverte, 0o640);
  let r = await lancer(["empreintes", "cabinet-1"], { env: { ENTREPRISES_CLE_FICHIER: ouverte } });
  assert.equal(r.statut, 2);
  rienDeSecret(r);
  // La clé posée dans la variable à la place du chemin.
  r = await lancer(["empreintes", "cabinet-1"], { env: { ENTREPRISES_CLE_FICHIER: CLE } });
  assert.equal(r.statut, 2);
  rienDeSecret(r);
  r = await lancer(["empreintes", "cabinet-1"], { env: { ENTREPRISES_CLE_FICHIER: "" }, entree: `${CLE}"\n` });
  assert.equal(r.statut, 2);
  rienDeSecret(r);
  assert.deepEqual(recues, []);
  r = await lancer(["empreintes", "cabinet-1"], { env: { ENTREPRISES_CLE_FICHIER: "" }, entree: `${CLE}\n` });
  assert.equal(r.statut, 0, r.sortie);
  assert.equal(recues[0].autorisation, `Bearer ${CLE}`);
  rienDeSecret(r);
});

test("l'adresse : http distant, chemin ou compte dans l'adresse refusés ; aucune redirection suivie", async () => {
  for (const url of ["", "http://exemple.test", "http://localhost.exemple.test", "http://127.0.0.1@exemple.test", "ftp://localhost", `https://op:${JETON}@exemple.test`, "https://exemple.test/chemin"]) {
    const r = await lancer(["empreintes", "cabinet-1"], { env: { ENTREPRISES_URL: url } });
    assert.equal(r.statut, 2, url);
    assert.equal(r.curl, "");
    rienDeSecret(r);
  }
  repondre = json(307, {}, { Location: `${adresse}/ailleurs` });
  const r = await lancer(["empreintes", "cabinet-1"]);
  assert.equal(r.statut, 1);
  assert.equal(recues.length, 1);
});

test("le .curlrc de la machine ne s'applique pas", async () => {
  writeFileSync(join(dossier, ".curlrc"), "verbose\n");
  const r = await lancer(["empreintes", "cabinet-1"]);
  rmSync(join(dossier, ".curlrc"));
  assert.equal(r.statut, 0, r.sortie);
  rienDeSecret(r);
});

test("chaque commande appelle sa route avec son corps, et montre la réponse", async () => {
  const config = join(dossier, "config.json");
  writeFileSync(config, JSON.stringify({ metier: "accueil", noms: ["L'Étoile"] }));
  for (const [args, route, corps] of [
    [["creer", "cabinet-1", "europe", config], "creer", { entreprise: "cabinet-1", zone: "europe", config: { metier: "accueil", noms: ["L'Étoile"] } }],
    [["configurer", "cabinet-1", config], "configurer", { entreprise: "cabinet-1", config: { metier: "accueil", noms: ["L'Étoile"] } }],
    [["ouvrir", "cabinet-1"], "ouvrir", { entreprise: "cabinet-1" }],
    [["couper", "cabinet-1"], "couper", { entreprise: "cabinet-1" }],
    [["relancer", "cabinet-1"], "relancer", { entreprise: "cabinet-1" }],
    [["effacer", "cabinet-1"], "effacer", { entreprise: "cabinet-1" }],
    [["effacer", "cabinet-1", "--listes-videes"], "effacer", { entreprise: "cabinet-1", listes_videes: true }],
    [["retirer", "cabinet-1", "recu", "export", "3"], "retirer", { entreprise: "cabinet-1", sens: "recu", portee: "export", version: 3 }],
    [["retirer", "cabinet-1", "emis", "1"], "retirer", { entreprise: "cabinet-1", sens: "emis", version: 1 }],
    [["empreintes", "cabinet-1"], "empreintes", { entreprise: "cabinet-1" }],
    [["gestes", "cabinet-1", "visiteur"], "gestes", { entreprise: "cabinet-1", role: "visiteur" }],
    [["accorder", "cabinet-1", "visiteur", "0a".repeat(32), "lire_prix", "lire_horaires"], "accorder", { entreprise: "cabinet-1", role: "visiteur", empreinte: "0a".repeat(32), lectures: ["lire_prix", "lire_horaires"] }],
    [["accorder", "cabinet-1", "visiteur", "0a".repeat(32)], "accorder", { entreprise: "cabinet-1", role: "visiteur", empreinte: "0a".repeat(32), lectures: [] }],
    [["essai", "cabinet-1", "ecrire", "Bonjour, c'est \"ouvert\" l'été ?"], "essai", { entreprise: "cabinet-1", texte: "Bonjour, c'est \"ouvert\" l'été ?" }],
    [["essai", "cabinet-1", "ecrire", "Bonjour", "a".repeat(43)], "essai", { entreprise: "cabinet-1", texte: "Bonjour", personne: "a".repeat(43) }],
    [["essai", "cabinet-1", "lire", "a".repeat(43)], "essai", { entreprise: "cabinet-1", personne: "a".repeat(43) }],
    [["essai", "cabinet-1", "lire", "a".repeat(43), "1:12"], "essai", { entreprise: "cabinet-1", personne: "a".repeat(43), rang: { epoque: 1, numero: 12 } }],
  ]) {
    recues = [];
    const r = await lancer(args);
    assert.equal(r.statut, 0, r.sortie);
    assert.equal(`${recues[0].methode} ${recues[0].chemin}`, `POST /interne/admin/${route}`);
    assert.deepEqual(recues[0].corps, corps);
    assert.match(r.sortie, /"etat":"fait"/);
  }
  recues = [];
  assert.equal((await lancer(["effacements"])).statut, 0);
  assert.equal(`${recues[0].methode} ${recues[0].chemin}`, "GET /interne/admin/effacements");
  repondre = json(404, { erreur: "introuvable" });
  const r = await lancer(["ouvrir", "cabinet-1"]);
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /introuvable[\s\S]*fermée/);
  repondre = (_q, res) => { res.writeHead(404, { "content-type": "text/html" }); res.end("<h1>Not found</h1>"); };
  assert.match((await lancer(["ouvrir", "cabinet-1"])).sortie, /fermée, ou l'adresse/);
  repondre = json(404, { erreur: "version jamais émise" });
  assert.doesNotMatch((await lancer(["retirer", "cabinet-1", "emis", "9"])).sortie, /fermée/);
});

test("la réponse s'affiche sans aucun signe de commande, C1 compris, et ses accents restent", async () => {
  // Écrits tels quels dans la réponse : JSON.stringify n'échappe pas les signes C1.
  repondre = json(200, { texte: "Été\u009b31m\u0085\u0080\u009f à 9 h : œ, ß, €, « oui »\u001b\u007f" });
  const r = await lancer(["essai", "cabinet-1", "lire", "a".repeat(43)]);
  assert.equal(r.statut, 0, r.sortie);
  assert.doesNotMatch(r.sortie, /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  assert.match(r.sortie, /Été31m/);
  assert.match(r.sortie, /à 9 h : œ, ß, €, « oui »/);
});

test("essai : un argument de travers n'appelle rien, et n'est pas répété", async () => {
  recues = [];
  for (const args of [["ecrire"], ["ecrire", ""], ["ecrire", "Bonjour", "camille-privee"], ["lire", "camille-privee"], ["lire", "a".repeat(43), "camille-privee"], ["effacer", "camille-privee"], ["lire", "a".repeat(43), "1:2", "camille-privee"]]) {
    const r = await lancer(["essai", "cabinet-1", ...args]);
    assert.equal(r.statut, 2, args.join(" "));
    assert.doesNotMatch(r.sortie, /camille-privee/);
  }
  assert.equal(recues.length, 0);
});

test("cle-operateur : la clé dans un fichier 600, l'empreinte à l'écran, et cette clé ouvre", async () => {
  const fichier = join(dossier, "op-1.cle");
  let r = await lancer(["cle-operateur", "op-1", fichier]);
  assert.equal(r.statut, 0, r.sortie);
  const cle = readFileSync(fichier, "utf8").trim();
  assert.match(cle, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(statSync(fichier).mode & 0o777, 0o600);
  assert.ok(r.sortie.includes(`op-1:${createHash("sha256").update(cle).digest("hex")}\n`));
  assert.ok(!r.sortie.includes(cle));
  assert.equal((await lancer(["cle-operateur", "op-1", fichier])).statut, 2);
  assert.equal(readFileSync(fichier, "utf8").trim(), cle);
  r = await lancer(["effacements"], { env: { ENTREPRISES_CLE_FICHIER: fichier } });
  assert.equal(r.statut, 0, r.sortie);
  assert.equal(recues[0].autorisation, `Bearer ${cle}`);
});
