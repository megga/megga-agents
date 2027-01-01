// secrets.sh, avec un faux npx : il note les commandes de wrangler et ce que chaque « secret put » reçoit sur son entrée.
// Aucun appel à Cloudflare. Ce que le script affiche ne doit jamais contenir une valeur de secret.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const SCRIPT = new URL("../secrets.sh", import.meta.url).pathname;
const CLAUDE = "sk-ant-cle-de-claude-des-essais";

// La cible de chaque commande : la porte (-c wrangler.jsonc), la passerelle (-c passerelle/…), la console (--name) ou les entreprises
// (-c entreprises/…).
const FAUX_NPX = `#!/usr/bin/env bash
[ "$1" = wrangler ] || exit 9
shift
echo "$*" >> "$DOSSIER/journal"
case "$*" in *passerelle*) cible=passerelle ;; *relais*) cible=relais ;; *megga-console*) cible=console ;; *entreprises/*) cible=entreprises ;; *) cible=porte ;; esac
case "$1 $2" in
  "secret list") [ -n "\${LISTE_EN_PANNE-}" ] && exit 1; p="LISTE_EN_PANNE_$cible"; [ -n "\${!p-}" ] && exit 1; v="EXISTANTS_$cible"; printf '%s' "\${!v:-[]}" ;;
  "secret put") v="ECHEC_PUT_$cible"; [ -n "\${!v-}" ] && { cat > /dev/null; exit 1; }; cat > "$DOSSIER/put-$cible-$3" ;;
  *) exit 8 ;;
esac
`;

function lancer({ args = [], env = {}, entree = "", trace = false } = {}) {
  const dossier = mkdtempSync(join(tmpdir(), "secrets-clone-"));
  writeFileSync(join(dossier, "npx"), FAUX_NPX);
  chmodSync(join(dossier, "npx"), 0o755);
  const r = spawnSync("bash", [...(trace ? ["-x"] : []), SCRIPT, ...args], {
    input: entree,
    encoding: "utf8",
    env: { PATH: `${dossier}:${process.env.PATH}`, HOME: dossier, DOSSIER: dossier, ...env },
  });
  const poses = Object.fromEntries(readdirSync(dossier).filter((f) => f.startsWith("put-")).map((f) => [f.slice(4), readFileSync(join(dossier, f), "utf8")]));
  const journal = existsSync(join(dossier, "journal")) ? readFileSync(join(dossier, "journal"), "utf8") : "";
  rmSync(dossier, { recursive: true, force: true });
  return { statut: r.status, sortie: r.stdout + r.stderr, poses, journal };
}

const liste = (...noms) => JSON.stringify(noms.map((name) => ({ name, type: "secret_text" })));

function rienAffiche(r) {
  for (const [nom, valeur] of Object.entries(r.poses)) assert.ok(!r.sortie.includes(valeur), `${nom} affiché`);
  assert.ok(!r.sortie.includes(CLAUDE) && !r.journal.includes(CLAUDE));
}

test("première fois : toutes les clés tirées au hasard, la paire de la console identique des deux côtés", () => {
  const r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE } });
  assert.equal(r.statut, 0, r.sortie);
  for (const nom of ["CLE_SESSION", "CLE_ANNUAIRE", "CLE_CONSOLE", "CLE_ADMIN"]) assert.match(r.poses[`porte-${nom}`], /^[A-Za-z0-9+/]{43}=$/, nom);
  assert.match(r.poses["porte-CLE_ZONE_EUROPE"], /^[A-Za-z0-9_-]{43}$/); // 32 octets en base64url
  assert.equal(r.poses["console-CLONE_JETON"], r.poses["porte-CLE_CONSOLE"]);
  assert.equal(r.poses["console-CLONE_ADMIN_JETON"], r.poses["porte-CLE_ADMIN"]);
  assert.notEqual(r.poses["porte-CLE_CONSOLE"], r.poses["porte-CLE_ADMIN"]);
  assert.equal(r.poses["passerelle-ANTHROPIC_API_KEY"], CLAUDE);
  rienAffiche(r);
});

test("le client OAuth de Google, saisi pour le relais, jamais affiché ; vide, il passe son tour", () => {
  let r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE }, entree: "client-id-essai.apps.googleusercontent.com\nsecret-google-essai\n" });
  assert.equal(r.statut, 0, r.sortie);
  assert.equal(r.poses["relais-GOOGLE_CLIENT_ID"], "client-id-essai.apps.googleusercontent.com");
  assert.equal(r.poses["relais-GOOGLE_CLIENT_SECRET"], "secret-google-essai");
  assert.ok(!r.sortie.includes("secret-google-essai"));
  r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE } });
  assert.equal(r.poses["relais-GOOGLE_CLIENT_ID"], undefined);
  assert.match(r.sortie, /GOOGLE_CLIENT_SECRET : rien posé, passé/);
});

test("la clé de Google, saisie en dernier pour la passerelle, jamais affichée ; vide, elle passe son tour", () => {
  let r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE }, entree: "\n\n\n\n\ncle-google-des-essais\n" });
  assert.equal(r.statut, 0, r.sortie);
  assert.equal(r.poses["passerelle-GOOGLE_API_KEY"], "cle-google-des-essais");
  assert.ok(!r.sortie.includes("cle-google-des-essais"));
  r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE } });
  assert.equal(r.poses["passerelle-GOOGLE_API_KEY"], undefined);
  assert.match(r.sortie, /GOOGLE_API_KEY : rien posé, passé/);
});

test("déjà posées : rien n'est remplacé, surtout pas les clés des données", () => {
  const r = lancer({
    env: {
      EXISTANTS_porte: liste("CLE_SESSION", "CLE_ANNUAIRE", "CLE_ZONE_EUROPE", "CLE_CONSOLE", "CLE_ADMIN"),
      EXISTANTS_console: liste("CLONE_JETON", "CLONE_ADMIN_JETON"),
      EXISTANTS_passerelle: liste("ANTHROPIC_API_KEY"),
    },
  });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(r.poses, {});
  assert.match(r.sortie, /CLE_ZONE_EUROPE déjà posé : gardé/);
});

test("une paire incomplète (la console sans sa clé) est retirée des deux côtés ; --nouvelles-cles-console la remplace", () => {
  const avant = { EXISTANTS_porte: liste("CLE_SESSION", "CLE_ANNUAIRE", "CLE_ZONE_EUROPE", "CLE_CONSOLE", "CLE_ADMIN"), EXISTANTS_console: liste("CLONE_ADMIN_JETON") };
  const r = lancer({ env: avant });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(Object.keys(r.poses).sort(), ["console-CLONE_JETON", "porte-CLE_CONSOLE"]);
  assert.equal(r.poses["console-CLONE_JETON"], r.poses["porte-CLE_CONSOLE"]);
  const n = lancer({ args: ["--nouvelles-cles-console"], env: { ...avant, EXISTANTS_console: liste("CLONE_JETON", "CLONE_ADMIN_JETON") } });
  assert.deepEqual(Object.keys(n.poses).sort(), ["console-CLONE_ADMIN_JETON", "console-CLONE_JETON", "porte-CLE_ADMIN", "porte-CLE_CONSOLE"]);
  assert.ok(!Object.keys(n.poses).includes("porte-CLE_ZONE_EUROPE"));
});

test("la clé de Claude lue sur l'entrée, sans l'afficher ; vide, elle passe son tour", () => {
  const r = lancer({ entree: `${CLAUDE}\n` });
  assert.equal(r.poses["passerelle-ANTHROPIC_API_KEY"], CLAUDE);
  rienAffiche(r);
  const v = lancer({ entree: "\n" });
  assert.equal(v.poses["passerelle-ANTHROPIC_API_KEY"], undefined);
  assert.match(v.sortie, /ANTHROPIC_API_KEY : rien posé, passé/);
});

test("même lancé avec bash -x, aucune valeur ne s'affiche ; sans les Workers, rien n'est posé", () => {
  const r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE }, trace: true });
  assert.equal(r.statut, 0, r.sortie);
  rienAffiche(r);
  const p = lancer({ env: { LISTE_EN_PANNE: "1" } });
  assert.equal(p.statut, 1);
  assert.deepEqual(p.poses, {});
  // Le relais seul pas encore déployé : rien n'est posé non plus, nulle part.
  const sansRelais = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE, LISTE_EN_PANNE_relais: "1" } });
  assert.equal(sansRelais.statut, 1);
  assert.deepEqual(sansRelais.poses, {});
  assert.equal(lancer({ args: ["--autre"] }).statut, 2);
});

test("la console ne reçoit pas sa clé : arrêt, avec ce qu'il faut faire, sans valeur affichée", () => {
  const r = lancer({ env: { ECHEC_PUT_console: "1" } });
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /CLE_CONSOLE est posé sur la porte, mais CLONE_JETON n'a pas pu l'être sur la console : relancez secrets\.sh --nouvelles-cles-console\./);
  rienAffiche(r);
});


const EMPREINTE = (c) => c.repeat(64);

test("--entreprises : ses clés tirées au hasard, la liste des opérateurs saisie, et aucun autre Worker lu ni touché", () => {
  const liste2 = `op-1:${EMPREINTE("a")},op-2:${EMPREINTE("b")}`;
  const r = lancer({ args: ["--entreprises"], env: { ANTHROPIC_API_KEY: CLAUDE }, entree: `${liste2}\n`, trace: true });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(Object.keys(r.poses).sort(), ["CLES_ADMIN_ENTREPRISES", "CLE_ANNUAIRE_ENTREPRISES", "CLE_EMPREINTES_ENTREPRISES", "CLE_ZONE_ENTREPRISES_EUROPE"].map((n) => `entreprises-${n}`));
  assert.match(r.poses["entreprises-CLE_ZONE_ENTREPRISES_EUROPE"], /^[A-Za-z0-9_-]{43}$/); // 32 octets en base64url
  assert.notEqual(r.poses["entreprises-CLE_ANNUAIRE_ENTREPRISES"], r.poses["entreprises-CLE_EMPREINTES_ENTREPRISES"]);
  assert.equal(r.poses["entreprises-CLES_ADMIN_ENTREPRISES"], liste2);
  for (const ligne of r.journal.trim().split("\n")) assert.match(ligne, /-c entreprises\/wrangler\.jsonc$/);
  rienAffiche(r);
});

test("--entreprises : ce qui est posé est gardé ; sans l'option, ce Worker n'est pas lu", () => {
  let r = lancer({ args: ["--entreprises"], env: { EXISTANTS_entreprises: liste("CLE_ANNUAIRE_ENTREPRISES", "CLE_EMPREINTES_ENTREPRISES", "CLE_ZONE_ENTREPRISES_EUROPE", "CLES_ADMIN_ENTREPRISES") } });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(r.poses, {});
  assert.match(r.sortie, /CLE_ANNUAIRE_ENTREPRISES déjà posé : gardé/);
  r = lancer({ args: ["--entreprises"], env: { LISTE_EN_PANNE_entreprises: "1" } });
  assert.equal(r.statut, 1);
  assert.deepEqual(r.poses, {});
  r = lancer({ env: { ANTHROPIC_API_KEY: CLAUDE, LISTE_EN_PANNE_entreprises: "1" } });
  assert.equal(r.statut, 0, r.sortie);
  assert.ok(!r.journal.includes("entreprises"));
  assert.equal(lancer({ args: ["--entreprises", "--nouvelles-cles-console"] }).statut, 2);
});

test("--entreprises : une liste d'opérateurs mal formée n'est ni posée ni répétée", () => {
  const cle = "une-cle-collee-a-la-place-de-son-empreinte";
  for (const v of [cle, `op-1:${cle}`, `op-1:${EMPREINTE("A")}`, `op-1:${EMPREINTE("a")}, op-2:${EMPREINTE("b")}`, `op-1:${EMPREINTE("a")},op-1:${EMPREINTE("b")}`, `op-1:${EMPREINTE("a")},op-2:${EMPREINTE("a")}`, `op-1:${EMPREINTE("a")},`]) {
    const r = lancer({ args: ["--entreprises"], entree: `${v}\n` });
    assert.equal(r.statut, 1, r.sortie);
    assert.equal(r.poses["entreprises-CLES_ADMIN_ENTREPRISES"], undefined);
    assert.ok(!r.sortie.includes(v));
  }
});

const LISTE_RELAIS = JSON.stringify([{ empreintes: [EMPREINTE("a")], adresse: "https://gestes.exemple.test/mcp", whatsapp: ["100000000000042"], instagram: [] }], null, 2);

test("--liste-relais : la liste contrôlée est posée telle quelle sur le relais, sans s'afficher, et aucun autre Worker n'est lu ni touché", () => {
  let r = lancer({ args: ["--liste-relais"], env: { ANTHROPIC_API_KEY: CLAUDE }, entree: `${LISTE_RELAIS}\n`, trace: true });
  assert.equal(r.statut, 0, r.sortie);
  assert.deepEqual(r.poses, { "relais-ENTREPRISES_RELAIS": LISTE_RELAIS });
  for (const ligne of r.journal.trim().split("\n")) assert.match(ligne, /-c relais\/wrangler\.jsonc$/);
  for (const v of ["exemple.test", "100000000000042", EMPREINTE("a")]) assert.ok(!r.sortie.includes(v) && !r.journal.includes(v));
  rienAffiche(r);
  r = lancer({ args: ["--liste-relais"], env: { EXISTANTS_relais: liste("ENTREPRISES_RELAIS") }, entree: "[]" });
  assert.match(r.sortie, /posé, à la place de la liste d'avant/);
});

test("--liste-relais : une liste en faute, vide, ou un relais absent : rien n'est posé", () => {
  const double = JSON.stringify([...JSON.parse(LISTE_RELAIS), { ...JSON.parse(LISTE_RELAIS)[0], empreintes: [EMPREINTE("b")] }]);
  for (const entree of ["", "\n", "{", double]) {
    const r = lancer({ args: ["--liste-relais"], entree });
    assert.equal(r.statut, 1, r.sortie);
    assert.deepEqual(r.poses, {});
    assert.equal(r.journal, "");
    assert.ok(!r.sortie.includes("exemple.test"));
  }
  const r = lancer({ args: ["--liste-relais"], env: { LISTE_EN_PANNE_relais: "1" }, entree: LISTE_RELAIS });
  assert.equal(r.statut, 1);
  assert.deepEqual(r.poses, {});
  assert.equal(lancer({ args: ["--liste-relais", "--entreprises"], entree: LISTE_RELAIS }).statut, 2);
});
