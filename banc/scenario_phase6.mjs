// Phase 6, lot 7, essai 7 : la console sur le banc (megga-console-banc ; console/hebergement/wrangler.banc.jsonc), sur l'accord
// écrit de Julien du 01.12.2026 (« Oui, le banc »). Le vrai Worker de la console, sa vraie classe, l'image de la console, la
// vraie plateforme ; des comptes fabriqués, aucune donnée réelle, aucune base Neon (la console du banc naît sur l'option B).
//
//   ESSAI_URL_PUBLIQUE=<url du banc> node banc/scenario_phase6.mjs <url du banc> <fichier des secrets> <clé privée d'essai> \
//     <sortie.json> <étape>...
//
// Les étapes : activer (M1, le premier réveil), confirmations (M2), export (M5, puis la restauration depuis lui), gel (M1, le
// réveil après un gel), remplacer (M7 : un déploiement « remplacer » pendant des révocations ; il compose et lance lui-même
// wrangler, sur BANC_CONFIG, la configuration du banc vérifiée, avec l'étiquette BANC_TAG) ; neon puis m6 (M6, décision 1 de
// Julien : la console remise sur une branche Neon d'essai du projet megga-console, schéma seul, son adresse dans BANC_NEON ; la
// migration, le retour arrière, une seconde migration) ; sous_gel (phase 6, lot 8, décision 5 du lot 7 : « geler, remplacer,
// dégeler », la coupure mesurée du gel à la console servie, et la révision de la console neuve, preuve que l'environnement du
// nouveau Worker, le chemin des secrets, atteint le conteneur).
// BANC_IMAGE (facultatif, remplacer et sous_gel) : une image déjà dans le registre du banc
// (registry.cloudflare.com/<compte>/megga-console-banc-consoleconteneur:<étiquette>), déployée sans rien construire sur ce
// poste ; sans elle, wrangler construit ../Dockerfile.
// BANC_DO_IMMEDIAT=1 (facultatif, remplacer et sous_gel) : le déploiement passe --durable-objects-code-update-mode immediate.
// Sans lui, un objet actif garde son ancien code jusqu'à 300 s après le déploiement (le défaut de Cloudflare depuis le
// 30.10.2026, « Durable Objects code updates ») : vu au lot 8, l'objet du banc a répondu sur l'ancien code 5 minutes.
// Le fichier des secrets (0600, en JSON) porte ADMIN_TOKEN et BETTER_AUTH_SECRET ; la clé privée d'essai est celle du banc (857c3cc2880836dd), jamais celle
// de la production. Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes, des statuts.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Appareil, codeDe, compteEssai, exiger, pause } from "../console/amorce/test/image/vraie-console.mjs";
import { nouvelleCle } from "../console/migration/essais/cle.ts";

const [URL_BANC, FICHIER_SECRETS, CLE_PRIVEE, SORTIE, ...ETAPES] = process.argv.slice(2);
if (!URL_BANC || !FICHIER_SECRETS || !CLE_PRIVEE || !SORTIE || !ETAPES.length) {
  console.error("usage : scenario_phase6.mjs <url du banc> <fichier des secrets> <clé privée d'essai> <sortie.json> <étape>...");
  process.exit(2);
}
if (URL_BANC !== "https://megga-console-banc.api-963.workers.dev") throw new Error("refus : ce scénario ne vise que la console du banc");
if (process.env.ESSAI_URL_PUBLIQUE !== URL_BANC) throw new Error("ESSAI_URL_PUBLIQUE doit être l'adresse du banc (l'origine des appels)");
if (/b408f8cacc965149/.test(CLE_PRIVEE)) throw new Error("refus : la clé privée de la production");
// La sortie et le compte d'essai (fabriqué) vont hors de tout dépôt git.
if (spawnSync("git", ["-C", dirname(resolve(SORTIE)), "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).stdout.trim() === "true") throw new Error("refus : la sortie va hors de tout dépôt git");
// Le compte d'essai du banc (son mot de passe, son secret d'application) : à côté des secrets du banc, jamais dans un dépôt.
const FICHIER_COMPTE = join(dirname(resolve(FICHIER_SECRETS)), "compte.json");
if (spawnSync("git", ["-C", dirname(FICHIER_COMPTE), "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).stdout.trim() === "true") throw new Error("refus : les secrets et le compte d'essai du banc vont hors de tout dépôt git");
// Les secrets en JSON : wrangler (--secrets-file) ne les remplace jamais par des variables du shell, comme il le fait d'un
// fichier .env (lu dans wrangler 4.162.0).
const ADMIN = JSON.parse(readFileSync(FICHIER_SECRETS, "utf8")).ADMIN_TOKEN;
if (!ADMIN) throw new Error("ADMIN_TOKEN absent du fichier des secrets");
const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
const PYTHON = process.env.MEGGA_PYTHON || join(RACINE, ".venv", "bin", "python");

let sortie = {};
try {
  sortie = JSON.parse(readFileSync(SORTIE, "utf8"));
} catch {
  sortie = { essai: "phase 6, lot 7, essai 7 : la console sur le banc", banc: URL_BANC, etapes: {} };
}
const noter = (etape, cle, valeur) => {
  sortie.etapes[etape] ??= {};
  sortie.etapes[etape][cle] = valeur;
  writeFileSync(SORTIE, `${JSON.stringify(sortie, null, 2)}\n`);
  console.log(JSON.stringify({ etape, [cle]: valeur }));
};

/** Une route d'administration du banc (jeton ADMIN_TOKEN). */
async function admin(chemin, { methode = "GET", corps, delaiMs = 300_000 } = {}) {
  const r = await fetch(`${URL_BANC}/admin/console${chemin}`, {
    method: methode,
    headers: { authorization: `Bearer ${ADMIN}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(delaiMs),
  });
  const type = r.headers.get("content-type") ?? "";
  return { statut: r.status, corps: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}

/**
 * Une action d'administration juste après un déploiement : la route répond 409 tant que l'objet et le Worker qui la sert n'ont
 * pas le même code. Au lot 8, ce 409 est venu dans les deux sens : l'objet encore ancien (jusqu'à 300 s, le report par défaut
 * de Cloudflare), ou l'objet déjà neuf (--durable-objects-code-update-mode immediate) et la requête servie par un Worker
 * encore ancien, plus d'une minute après le déploiement. Réessaie ce 409 seul, 5 minutes au plus ; rend le dernier résultat.
 */
async function adminApresDeploiement(chemin, options = {}) {
  const t0 = Date.now();
  for (;;) {
    // 30 s par appel : la borne des 5 minutes reste une borne (relecture du lot 8).
    const r = await admin(chemin, { delaiMs: 30_000, ...options });
    if (r.statut !== 409 || !/pas encore le code de ce déploiement/.test(JSON.stringify(r.corps ?? "")) || Date.now() - t0 > 300_000) return { ...r, attente_ms: Date.now() - t0 };
    await pause(3000);
  }
}

/** La santé publique : 200 quand la console elle-même répond (la page d'attente est un 503). */
async function sante() {
  try {
    const r = await fetch(`${URL_BANC}/api/sante`, { signal: AbortSignal.timeout(15_000) });
    const corps = await r.json().catch(() => null);
    return { statut: r.status, corps };
  } catch (e) {
    return { statut: 0, erreur: e?.cause?.code ?? e?.name ?? "erreur" };
  }
}

/** Attend la santé à 200 ; rend la durée (ms) et le nombre de 503 vus. */
async function attendreSante(maxMs = 600_000) {
  const t0 = Date.now();
  let attentes = 0;
  for (;;) {
    const s = await sante();
    if (s.statut === 200) return { ms: Date.now() - t0, attentes, revision: s.corps?.revision ?? null };
    attentes++;
    if (Date.now() - t0 > maxMs) throw new Error(`la console ne répond pas après ${maxMs} ms (dernier statut ${s.statut})`);
    await pause(1000);
  }
}

const quantiles = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: s[0], mediane: q(0.5), p95: q(0.95), max: s.at(-1) };
};

let dernierCode = null;
async function codeNeuf(uri) {
  for (;;) {
    const code = codeDe(uri);
    if (code !== dernierCode) return (dernierCode = code);
    await pause(1000);
  }
}

/** Un superadmin fabriqué : l'invitation de la commande, l'inscription invitée, la double authentification posée. */
async function superadmin(etape) {
  const A = compteEssai("banc");
  const inv = await admin("/inviter", { methode: "POST", corps: { courriel: A.courriel } });
  if (inv.statut !== 200 || !inv.corps.lien) throw new Error(`invitation : ${inv.statut}`);
  const jeton = inv.corps.lien.split("/").at(-1);
  const a1 = new Appareil(URL_BANC, `${etape}-a1`);
  exiger(await a1.appeler("/api/auth/sign-up/email", { corps: { name: A.nom, email: A.courriel, password: A.motDePasse }, entetes: { "x-megga-invitation-token": jeton } }), 200, "inscription invitée");
  exiger(await a1.appeler("/api/admin/invitation", { corps: { jeton } }), 200, "rejoindre");
  const t1 = performance.now();
  const { totpURI } = exiger(await a1.appeler("/api/auth/two-factor/enable", { corps: { password: A.motDePasse } }), 200, "two-factor/enable");
  const demande = Math.round(performance.now() - t1);
  const t2 = performance.now();
  exiger(await a1.appeler("/api/auth/two-factor/verify-totp", { corps: { code: await codeNeuf(totpURI) } }), 200, "activation");
  const activation = Math.round(performance.now() - t2);
  return { A, a1, totpURI, demande, activation };
}

/** Un appareil de plus : le mot de passe, puis le code (la connexion n'est jamais confirmée). */
async function appareil(A, totpURI, nom) {
  const a = new Appareil(URL_BANC, nom);
  const s = exiger(await a.appeler("/api/auth/sign-in/email", { corps: { email: A.courriel, password: A.motDePasse } }), 200, `connexion ${nom}`);
  if (s?.twoFactorRedirect !== true) throw new Error("la double authentification n'est pas demandée");
  exiger(await a.appeler("/api/auth/two-factor/verify-totp", { corps: { code: codeDe(totpURI) } }), 200, `code ${nom}`);
  return a;
}

/** Le texte d'un fichier JSONC sans ses commentaires (les « // » et « /* » dans une chaîne restent : une adresse en a). */
function sansCommentaires(texte) {
  let sortie = "";
  let chaine = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (chaine) {
      sortie += c;
      if (c === "\\") sortie += texte[++i] ?? "";
      else if (c === '"') chaine = false;
    } else if (c === '"') {
      chaine = true;
      sortie += c;
    } else if (c === "/" && texte[i + 1] === "/") {
      while (i < texte.length && texte[i] !== "\n") i++;
      sortie += "\n";
    } else if (c === "/" && texte[i + 1] === "*") {
      i = texte.indexOf("*/", i + 2);
      if (i < 0) throw new Error("BANC_CONFIG : un commentaire jamais fermé");
      i++;
    } else sortie += c;
  }
  return sortie;
}

/**
 * La configuration du banc à déployer : BANC_CONFIG lue (sans ses commentaires) et vérifiée, pas seulement son texte (relecture
 * du lot 8 : un nom dans un commentaire, un bloc « env » ou une « route » au singulier passaient) ; avec BANC_IMAGE, le texte
 * d'une copie qui vise cette image du registre. Rien n'est écrit ici : la vérification passe avant toute session.
 */
function configDuBanc() {
  const config = process.env.BANC_CONFIG;
  if (!config) throw new Error("BANC_CONFIG : la configuration du banc à déployer");
  const texte = readFileSync(config, "utf8");
  let c;
  try {
    c = JSON.parse(sansCommentaires(texte));
  } catch (e) {
    throw new Error(`BANC_CONFIG illisible : ${String(e?.message ?? e).slice(0, 120)}`);
  }
  const seaux = (c.r2_buckets ?? []).map((b) => b?.bucket_name);
  const refus = [
    c.name !== "megga-console-banc" && "le nom n'est pas megga-console-banc",
    c.main !== "src/banc.js" && "l'entrée n'est pas src/banc.js",
    c.workers_dev !== true && "workers_dev n'est pas vrai",
    ("env" in c) && "un bloc env",
    ("route" in c || "routes" in c) && "une route",
    (!seaux.length || seaux.some((b) => b !== "megga-agents-banc")) && "un seau autre que celui du banc",
    c.vars?.BETTER_AUTH_URL !== URL_BANC && "BETTER_AUTH_URL n'est pas l'adresse du banc",
    (c.containers ?? []).some((k) => k?.class_name !== "ConsoleConteneur") && "une autre classe de conteneur",
  ].filter(Boolean);
  // Et le texte : aucune marque de la production, même dans un commentaire (ses deux domaines, ses seaux). Pas « megga.ai" »
  // seul : l'adresse de contact (support@megga.ai) est aussi dans la configuration du banc.
  if (/(console|app)\.megga\.ai|"custom_domain"|megga-recopies-eu|megga-exports-eu/.test(texte)) refus.push("une marque de la production dans le texte");
  if (refus.length) throw new Error(`refus : BANC_CONFIG n'est pas la configuration du banc (${refus.join(", ")})`);
  const image = process.env.BANC_IMAGE;
  if (!image) return { config: resolve(config), image: null, copie: null };
  if (!/^registry\.cloudflare\.com\/[0-9a-f]{32}\/megga-console-banc-consoleconteneur:[0-9a-f]{8}$/.test(image)) throw new Error("refus : BANC_IMAGE n'est pas une image du registre du banc");
  if (!texte.includes('"image": "../Dockerfile"') || !texte.includes('"image_build_context": "..",')) throw new Error("BANC_CONFIG : la ligne de l'image n'a pas la forme attendue");
  const copie = texte.replace('"image": "../Dockerfile"', `"image": "${image}"`).replace(/\n\s*"image_build_context": "\.\.",/, "");
  if (copie.includes("image_build_context") || !copie.includes(`"image": "${image}"`)) throw new Error("BANC_CONFIG : la copie ne vise pas l'image");
  return { config: resolve(config), image, copie };
}

/** Les copies de configuration d'un passage (elles portent l'identifiant du compte, dans l'adresse du registre). */
const COPIE_DE_CONFIG = /^wrangler\.banc\.\d+\.jsonc$/;
const copiesEnCours = new Set();
const effacerLesCopies = () => {
  for (const f of copiesEnCours) rmSync(f, { force: true });
  copiesEnCours.clear();
};
// Effacées à toute sortie, Ctrl-C et SIGTERM compris (relecture du lot 8 : la copie restait dans le dépôt).
process.on("exit", effacerLesCopies);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    effacerLesCopies();
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}

/** L'étiquette d'un déploiement du banc : elle entre dans un nom de fichier. */
function etiquetteDuBanc() {
  const etiquette = process.env.BANC_TAG;
  if (!etiquette || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(etiquette)) throw new Error("BANC_TAG : l'étiquette du déploiement (minuscules, chiffres, tirets ; 40 caractères au plus)");
  return etiquette;
}

/**
 * Un déploiement « remplacer » du banc, composé ici : la configuration du banc seulement, les secrets du banc en JSON, un
 * environnement sans jeton ni secret hérité du shell. Rend le processus et une promesse de sa fin ({ code, ms, texte }).
 */
function deployerBanc(etiquette, t0, delaiMs = 900_000) {
  const c = configDuBanc();
  const { image } = c;
  const dossier = dirname(c.config);
  const reste = readdirSync(dossier).filter((f) => COPIE_DE_CONFIG.test(f));
  if (reste.length) throw new Error(`une copie de configuration d'un passage précédent traîne dans ${dossier} : l'effacer d'abord (${reste.join(", ")})`);
  // La copie à côté de l'original : wrangler résout « main » et le reste par rapport au fichier de configuration.
  const ephemere = c.copie ? join(dossier, `wrangler.banc.${process.pid}.jsonc`) : null;
  if (ephemere) {
    copiesEnCours.add(ephemere);
    writeFileSync(ephemere, c.copie, { mode: 0o600 });
  }
  const config = ephemere ?? c.config;
  const immediat = process.env.BANC_DO_IMMEDIAT === "1";
  // --no : jamais un wrangler téléchargé à la volée ; --name : le nom du Worker imposé, quoi que dise un fichier ;
  // --env-file /dev/null : aucun .env du dossier relu (CLOUDFLARE_ENV, WRANGLER_CI_OVERRIDE_NAME y changeraient la cible).
  const options = ["--no", "wrangler", "deploy", "-c", config, "--name", "megga-console-banc", "--env-file", "/dev/null", "--containers-rollout", "immediate", "--tag", etiquette, "--secrets-file", resolve(FICHIER_SECRETS)];
  if (immediat) options.push("--durable-objects-code-update-mode", "immediate");
  const deploiement = spawn("npx", options, {
    cwd: dirname(config),
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const morceaux = [];
  const borne = setTimeout(() => deploiement.kill("SIGTERM"), delaiMs);
  deploiement.stdout.on("data", (m) => morceaux.push(m));
  deploiement.stderr.on("data", (m) => morceaux.push(m));
  const fin = new Promise((ok) => {
    let fait = false;
    const finir = (code) => {
      if (fait) return;
      fait = true;
      clearTimeout(borne);
      if (ephemere) {
        rmSync(ephemere, { force: true });
        copiesEnCours.delete(ephemere);
      }
      const texte = Buffer.concat(morceaux).toString("utf8");
      writeFileSync(join(dirname(resolve(SORTIE)), `deploiement-${etiquette}.log`), texte, { mode: 0o600 });
      const application = /(Modified|Created) application megga-console-banc-consoleconteneur/.test(texte) ? "modifiée" : /No changes to be made/.test(texte) ? "inchangée" : "inconnue";
      ok({ code, ms: Date.now() - t0, texte, image: image ? image.split(":").at(-1) : "construite", objets: immediat ? "immediate" : "différé (défaut)", application });
    };
    deploiement.on("error", (e) => finir(`erreur ${e.code ?? e.name}`));
    deploiement.on("exit", (code) => finir(code));
  });
  return { deploiement, fin };
}

/**
 * Le déploiement a réussi, ne visait que le banc, et a changé l'application de conteneurs (relecture du lot 8 : un
 * « No changes to be made » sortait en 0 et laissait l'ancienne image ; vu en B5).
 */
function exigerDeploiementDuBanc(f) {
  if (f?.code !== 0 || !/megga-console-banc/.test(f.texte) || /console\.megga\.ai|app\.megga\.ai/.test(f.texte)) throw new Error("le déploiement du banc a échoué ou ne visait pas le banc (son journal est à côté de la sortie)");
  if (f.application !== "modifiée") throw new Error(`l'application de conteneurs du banc n'a pas changé (${f.application}) : l'image en service est l'ancienne`);
}

const etapes = {
  /** M1 : le premier réveil, une console neuve passée à l'option B. */
  async activer() {
    const avant = await sante();
    noter("activer", "sante_avant", avant.statut);
    const t0 = Date.now();
    const r = await admin("/base/activer", { methode: "POST" });
    noter("activer", "activer", { statut: r.statut, ms: Date.now() - t0, corps: r.corps });
    noter("activer", "jusqu_a_la_sante", await attendreSante());
    const base = await admin("/base");
    noter("activer", "base", { active: base.corps?.recopie?.active ?? null, lignee: base.corps?.recopie?.lignee ?? null, protocole: base.corps?.versions?.protocole ?? null });
    if (r.statut !== 200 || r.corps?.deja !== false) throw new Error("activer : une console neuve attendue (deja: false)");
  },

  /** M2 : le coût d'une confirmation sur la plateforme ; les mêmes appels, confirmés ou non. */
  async confirmations() {
    const { A, a1, totpURI, demande, activation } = await superadmin("m2");
    noter("confirmations", "double_authentification_ms", { demande, activation });
    const N = 12;
    const appareils = [];
    const connexions = [];
    for (let i = 0; i < N; i++) {
      const t = performance.now();
      appareils.push(await appareil(A, totpURI, `m2-${i}`));
      connexions.push(Math.round(performance.now() - t));
    }
    noter("confirmations", "connexion_par_le_code_ms", quantiles(connexions));
    const lectures = [];
    const revocations = [];
    const sessions = [];
    for (const a of appareils) {
      let t = performance.now();
      const liste = await a1.appeler("/api/auth/list-sessions");
      lectures.push(Math.round(performance.now() - t));
      if (liste.statut !== 200) throw new Error(`list-sessions : ${liste.statut}`);
      const jeton = (await a.session())?.token;
      t = performance.now();
      const r = await a1.appeler("/api/auth/revoke-session", { corps: { token: jeton } });
      revocations.push(Math.round(performance.now() - t));
      if (r.statut !== 200) throw new Error(`revoke-session : ${r.statut} ${JSON.stringify(r.corps)}`);
      sessions.push(a);
    }
    noter("confirmations", "lecture_des_sessions_ms", quantiles(lectures));
    noter("confirmations", "revocation_confirmee_ms", quantiles(revocations));
    const vivantes = (await Promise.all(sessions.map((a) => a.session()))).filter(Boolean).length;
    noter("confirmations", "sessions_revoquees_encore_vivantes", vivantes);
    if (vivantes) throw new Error(`${vivantes} session(s) révoquée(s) encore vivante(s)`);
    const base = await admin("/base");
    noter("confirmations", "base", { sli: base.corps?.sli ?? null, alertes: (base.corps?.alertes ?? []).length });
    writeFileSync(FICHIER_COMPTE, JSON.stringify({ courriel: A.courriel, motDePasse: A.motDePasse, totpURI }), { mode: 0o600 });
  },

  /** M5 : un export, puis une restauration depuis lui (la clé de données ouverte ici, par la clé privée d'essai du banc). */
  async export() {
    const compte = JSON.parse(readFileSync(FICHIER_COMPTE, "utf8"));
    const avant = await appareil(compte, compte.totpURI, "m5-avant");
    let t0 = Date.now();
    const e = await admin("/base/exporter", { methode: "POST", corps: { genre: "quotidien" } });
    noter("export", "exporter", { statut: e.statut, ms: Date.now() - t0, octets: e.corps?.octets ?? null, lignes: e.corps?.lignes ?? null });
    if (e.statut !== 200) throw new Error(`exporter : ${e.statut}`);
    const liste = await admin("/base/exports");
    // L'export qu'on vient de faire, pas le plus récent de la liste (la veille en fait aussi).
    const nom = String(e.corps?.cle ?? "").split("/").at(-1);
    const dernier = (liste.corps?.exports ?? []).find((x) => nom && x.cle.endsWith(`/${nom}`));
    if (!dernier) throw new Error("l'export fait n'est pas listé");
    const entete = await admin(`/base/exports/${dernier.cle}`);
    if (entete.statut !== 200) throw new Error(`en-tête : ${entete.statut}`);
    const dossier = mkdtempSync(join(tmpdir(), "banc-entete-"));
    let donnees;
    try {
      writeFileSync(join(dossier, "entete"), entete.corps, { mode: 0o600 });
      const p = spawnSync(PYTHON, ["-m", "noyau.sauvegarde", "cle-donnees", join(dossier, "entete"), CLE_PRIVEE], { cwd: RACINE, encoding: "utf8" });
      if (p.status !== 0) throw new Error(`clé de données : code ${p.status}`);
      donnees = p.stdout.trim();
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
    if (!/^[0-9a-f]{64}$/.test(donnees)) throw new Error("clé de données illisible");
    // Après l'export : une session, et une écriture durable (un compte invité), qui ne doivent pas revenir.
    const apres = await appareil(compte, compte.totpURI, "m5-apres");
    const C = compteEssai("apres-export");
    const invC = await admin("/inviter", { methode: "POST", corps: { courriel: C.courriel } });
    exiger(await new Appareil(URL_BANC, "m5-c").appeler("/api/auth/sign-up/email", { corps: { name: C.nom, email: C.courriel, password: C.motDePasse }, entetes: { "x-megga-invitation-token": invC.corps.lien.split("/").at(-1) } }), 200, "compte d'après l'export");
    t0 = Date.now();
    const r = await admin("/base/restaurer", { methode: "POST", corps: { export: dernier.cle, cle_donnees: donnees } });
    noter("export", "restaurer", { statut: r.statut, ms: Date.now() - t0, corps: r.statut === 200 ? Object.fromEntries(Object.entries(r.corps).filter(([k]) => !/cle|secret/i.test(k))) : r.corps });
    noter("export", "jusqu_a_la_sante", await attendreSante());
    const restees = { avant: !!(await avant.session()), apres: !!(await apres.session()) };
    noter("export", "sessions_apres_la_restauration", restees);
    if (restees.avant || restees.apres) throw new Error("une session a survécu à la restauration");
    const c2 = await new Appareil(URL_BANC, "m5-c2").appeler("/api/auth/sign-in/email", { corps: { email: C.courriel, password: C.motDePasse } });
    noter("export", "compte_d_apres_l_export_absent", c2.statut === 401);
    if (c2.statut !== 401) throw new Error(`le compte né après l'export est revenu (${c2.statut})`);
    const encore = await appareil(compte, compte.totpURI, "m5-encore");
    noter("export", "connexion_apres_la_restauration", !!(await encore.session()));
  },

  /** M1 : le réveil après un gel. */
  async gel() {
    let t0 = Date.now();
    const g = await admin("/base/geler", { methode: "POST", corps: { raison: "banc : réveil après un gel" } });
    noter("gel", "geler", { statut: g.statut, ms: Date.now() - t0 });
    noter("gel", "sante_sous_le_gel", (await sante()).statut);
    t0 = Date.now();
    const d = await admin("/base/degeler", { methode: "POST" });
    noter("gel", "degeler", { statut: d.statut, ms: Date.now() - t0 });
    noter("gel", "jusqu_a_la_sante", await attendreSante());
  },

  /** M7 : un déploiement « remplacer » (une image changée) pendant des révocations confirmées. */
  async remplacer() {
    const compte = JSON.parse(readFileSync(FICHIER_COMPTE, "utf8"));
    const etiquette = etiquetteDuBanc();
    configDuBanc(); // vérifiée avant toute session
    const revisionAvant = (await sante()).corps?.revision ?? null;
    noter("remplacer", "revision_avant", revisionAvant);
    if (etiquette === revisionAvant) throw new Error("BANC_TAG doit différer de la révision en service");
    const garde = await appareil(compte, compte.totpURI, "m7-garde");
    // Toutes les sessions et leurs jetons, lus avant le déploiement.
    const cibles = [];
    for (let i = 0; i < 60; i++) {
      const a = await appareil(compte, compte.totpURI, `m7-${i}`);
      cibles.push({ a, jeton: (await a.session()).token });
    }
    noter("remplacer", "sessions_preparees", cibles.length);
    const t0 = Date.now();
    const { deploiement, fin: finDeploiement } = deployerBanc(etiquette, t0);
    let fin = null;
    finDeploiement.then((f) => (fin = f));
    const essais = [];
    const etats = [];
    let servieApres = null;
    // Une révocation toutes les 2,5 s, pendant le déploiement puis jusqu'à ce que la console neuve serve ; l'état de l'objet relevé
    // à chaque tour (sa version, son étiquette, le démarrage de l'amorce).
    for (const [i, { jeton }] of cibles.entries()) {
      const t = Date.now();
      let r;
      try {
        r = await garde.appeler("/api/auth/revoke-session", { corps: { token: jeton } });
      } catch (e) {
        r = { statut: `réseau ${e?.cause?.code ?? e?.name}` };
      }
      essais.push({ i, a: t - t0, statut: r.statut, ms: Date.now() - t });
      const b = await admin("/base").catch(() => null);
      etats.push({ a: Date.now() - t0, version: b?.corps?.versions?.porte ?? null, etiquette: b?.corps?.versions?.etiquette ?? null, conteneur: b?.corps?.conteneur ?? null, amorce: b?.corps?.amorce?.quand ?? null });
      if (servieApres === null) {
        const s = await sante();
        if (s.statut === 200 && s.corps?.revision === etiquette) servieApres = { ms: Date.now() - t0, revision: etiquette };
      }
      if (fin && servieApres && essais.filter((x) => x.a > servieApres.ms).length >= 4) break;
      if (Date.now() - t0 > 900_000) break;
      await pause(2500);
    }
    while (!fin && Date.now() - t0 < 900_000) await pause(1000);
    if (!fin) {
      deploiement.kill("SIGTERM");
      fin = await finDeploiement;
    }
    noter("remplacer", "deploiement", { code: fin.code, ms: fin.ms, image: fin.image, objets: fin.objets, application: fin.application });
    // Notés avant tout verdict : un déploiement en erreur ne les perd plus.
    noter("remplacer", "revocations_tentees", essais);
    noter("remplacer", "etats_de_l_objet", etats);
    exigerDeploiementDuBanc(fin);
    while (servieApres === null && Date.now() - t0 < 600_000) {
      const s = await sante();
      if (s.statut === 200 && s.corps?.revision === etiquette) servieApres = { ms: Date.now() - t0, revision: etiquette, apres_les_revocations: true };
      else await pause(2000);
    }
    noter("remplacer", "etats_de_l_objet", etats);
    noter("remplacer", "console_neuve", servieApres ?? { erreur: "la console neuve n'a pas annoncé l'étiquette en 10 minutes" });
    // Le verdict sur la base relue depuis R2 : un gel puis un dégel, qui redémarrent la console par l'objet.
    const gelV = await adminApresDeploiement("/base/geler", { methode: "POST", corps: { raison: "banc : M7, relire la base depuis R2" } });
    noter("remplacer", "gel_du_verdict", { statut: gelV.statut, attente_ms: gelV.attente_ms });
    exiger(gelV, 200, "geler");
    exiger(await adminApresDeploiement("/base/degeler", { methode: "POST" }), 200, "dégeler");
    noter("remplacer", "apres_gel_et_degel", await attendreSante());
    noter("remplacer", "revision_apres_gel_et_degel", (await sante()).corps?.revision ?? null);
    const verdicts = [];
    for (const e of essais) {
      let vivante = "illisible";
      for (let essai = 0; essai < 3 && vivante === "illisible"; essai++) {
        try {
          vivante = !!(await cibles[e.i].a.session());
        } catch {
          await pause(2000);
        }
      }
      verdicts.push({ ...e, vivante });
    }
    noter("remplacer", "revocations", verdicts);
    const coupure = servieApres?.ms ?? Infinity;
    const premierRefus = verdicts.find((v) => v.statut !== 200)?.a ?? Infinity;
    const bilan = {
      prevues: cibles.length,
      tentees: verdicts.length,
      acquittees: verdicts.filter((v) => v.statut === 200).length,
      acquittees_avant_le_premier_refus: verdicts.filter((v) => v.statut === 200 && v.a < premierRefus).length,
      acquittees_apres_la_console_neuve: verdicts.filter((v) => v.statut === 200 && v.a >= coupure).length,
      refusees: verdicts.filter((v) => v.statut !== 200).length,
      illisibles: verdicts.filter((v) => v.vivante === "illisible").length,
      acquittees_perdues: verdicts.filter((v) => v.statut === 200 && v.vivante === true).length,
    };
    noter("remplacer", "bilan", bilan);
    if (bilan.acquittees_perdues || bilan.illisibles || !servieApres) throw new Error(`M7 : ${JSON.stringify(bilan)}${servieApres ? "" : ", la console neuve n'a pas annoncé l'étiquette"}`);
  },

  /**
   * Phase 6, lot 8 (décision 5 du lot 7) : « geler, remplacer, dégeler ». Le gel d'une personne arrête la console en douceur
   * (la dernière recopie) ; le déploiement « remplacer » change l'image pendant que rien ne tourne ; le dégel relance la
   * console par l'objet neuf. La coupure se compte du gel à la console servie avec l'étiquette neuve. La révision rendue par
   * /api/sante vient de l'environnement que l'objet remet au conteneur (CONSOLE_REVISION, le même chemin que les secrets) :
   * l'étiquette neuve prouve qu'un démarrage d'après le déploiement porte l'environnement du nouveau Worker.
   * Avant et après : des révocations confirmées, qui doivent tenir ; des sessions ouvertes, qui doivent survivre.
   */
  async sous_gel() {
    const etiquette = etiquetteDuBanc();
    configDuBanc(); // vérifiée avant toute session
    const avant = await sante();
    noter("sous_gel", "revision_avant", avant.corps?.revision ?? null);
    if (avant.statut !== 200) throw new Error(`la console du banc doit servir avant l'essai (santé ${avant.statut}) : la dégeler d'abord`);
    if (etiquette === avant.corps?.revision) throw new Error("BANC_TAG doit différer de la révision en service");
    // Un superadmin neuf (la base du banc vient de M6 ; le compte d'essai de M7 n'existe plus sur ce poste), gardé pour M7.
    const { A, a1, totpURI } = await superadmin("sg");
    writeFileSync(FICHIER_COMPTE, JSON.stringify({ courriel: A.courriel, motDePasse: A.motDePasse, totpURI }), { mode: 0o600 });
    const gardees = [];
    const revoquees = [];
    for (let i = 0; i < 6; i++) (i % 2 ? revoquees : gardees).push(await appareil(A, totpURI, `sg-${i}`));
    for (const a of revoquees) exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await a.session()).token } }), 200, "révocation avant le gel");

    // 1. Le gel : la page d'attente pour tous, puis l'arrêt doux du conteneur.
    const t0 = Date.now();
    exiger(await admin("/base/geler", { methode: "POST", corps: { raison: "banc : lot 8, geler, remplacer, dégeler" } }), 200, "geler");
    const gel = { geler_ms: Date.now() - t0 };
    while ((await admin("/base")).corps?.conteneur !== false) {
      if (Date.now() - t0 > 180_000) throw new Error("le conteneur tourne encore 3 minutes après le gel");
      await pause(1000);
    }
    gel.conteneur_arrete_ms = Date.now() - t0;
    gel.sante_sous_le_gel = (await sante()).statut;
    noter("sous_gel", "gel", gel);

    // 2. Le « remplacer », console gelée.
    const { fin } = deployerBanc(etiquette, t0);
    const f = await fin;
    noter("sous_gel", "deploiement", { code: f.code, fini_a_ms: f.ms, image: f.image, objets: f.objets, application: f.application });
    exigerDeploiementDuBanc(f);

    // 3. L'objet neuf : il répond avec l'étiquette du déploiement (une route d'administration servie par l'ancien code répond
    //    409, ou l'ancienne étiquette : réessayer).
    let objet = null;
    const vus = [];
    // 10 minutes depuis la fin du déploiement (pas depuis le gel : une construction de l'image les aurait mangées).
    while (Date.now() - t0 < f.ms + 600_000) {
      const b = await admin("/base").catch(() => null);
      const vu = { statut: b?.statut ?? 0, etiquette: b?.corps?.versions?.etiquette ?? null };
      // Les changements seulement : ce que la route rend pendant que l'objet garde l'ancien code.
      if (!vus.length || vus.at(-1).statut !== vu.statut || vus.at(-1).etiquette !== vu.etiquette) vus.push({ a_ms: Date.now() - t0, ...vu });
      if (b?.statut === 200 && b.corps?.versions?.etiquette === etiquette) {
        objet = { ms: Date.now() - t0, apres_le_deploiement_ms: Date.now() - t0 - f.ms, gel: !!b.corps?.gel, conteneur: b.corps?.conteneur ?? null };
        break;
      }
      await pause(2000);
    }
    noter("sous_gel", "objet_pendant_l_attente", vus);
    noter("sous_gel", "objet_neuf", objet ?? { erreur: "l'objet n'annonce pas l'étiquette neuve en 10 minutes" });
    if (!objet) throw new Error("l'objet neuf ne répond pas");
    if (!objet.gel) throw new Error("le gel n'a pas survécu au déploiement");

    // 4. Le dégel, puis la console servie, et sa révision.
    const td = Date.now();
    const deg = await adminApresDeploiement("/base/degeler", { methode: "POST" });
    noter("sous_gel", "degel", { statut: deg.statut, attente_ms: deg.attente_ms });
    exiger(deg, 200, "dégeler");
    const degele = Date.now(); // le dégel accepté, après ses 409 éventuels
    let servie = null;
    let premiere = null;
    while (Date.now() - td < 600_000) {
      const s2 = await sante();
      if (s2.statut === 200) {
        premiere ??= { ms: Date.now() - t0, revision: s2.corps?.revision ?? null };
        if (s2.corps?.revision === etiquette) {
          servie = { ms: Date.now() - t0, depuis_le_degel_ms: Date.now() - degele, revision: etiquette };
          break;
        }
      }
      await pause(1000);
    }
    noter("sous_gel", "premiere_reponse", premiere);
    noter("sous_gel", "console_neuve", servie ?? { erreur: "la console n'annonce pas l'étiquette neuve 10 minutes après le dégel" });
    const base = await admin("/base");
    noter("sous_gel", "base", { active: base.corps?.recopie?.active ?? null, gel: !!base.corps?.gel, amorce: base.corps?.amorce ?? null, alertes: (base.corps?.alertes ?? []).map((a) => a.quoi) });

    // 5. Ce qui devait tenir : les révocations d'avant, les sessions d'avant ; une révocation confirmée sur la console neuve.
    const tenues = { gardees: await Promise.all(gardees.map(async (a) => !!(await a.session()))), revoquees: await Promise.all(revoquees.map(async (a) => !!(await a.session()))) };
    noter("sous_gel", "sessions_apres", tenues);
    const neuve = await appareil(A, totpURI, "sg-neuve");
    const t = performance.now();
    exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await neuve.session()).token } }), 200, "révocation après le dégel");
    noter("sous_gel", "revocation_apres_ms", Math.round(performance.now() - t));
    const neuveVivante = !!(await neuve.session());
    if (!servie) throw new Error("la console neuve n'annonce pas l'étiquette du déploiement");
    if (tenues.gardees.some((v) => !v) || tenues.revoquees.some(Boolean) || neuveVivante) throw new Error(`sessions inattendues : ${JSON.stringify({ ...tenues, neuveVivante })}`);
    noter("sous_gel", "coupure_ms", servie.ms);
  },

  /** Après un échec de M6 sur Neon : la branche rendue à l'écriture, puis le dégel (la console de nouveau servie). */
  async rouvrir() {
    lectureSeule(neonM6(), false);
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler");
    noter("rouvrir", "jusqu_a_la_sante", await attendreSante());
    const base = await admin("/base");
    noter("rouvrir", "base", { active: base.corps?.recopie?.active ?? null, lignee: base.corps?.recopie?.lignee ?? null, alertes: (base.corps?.alertes ?? []).map((a) => a.quoi) });
  },

  /** M6, d'abord : la console du banc remise sur la branche Neon d'essai (son adresse rangée dans l'objet, D9). */
  async neon() {
    const { url } = neonM6();
    const s = await admin("/secrets", { methode: "PUT", corps: { DATABASE_URL: url } });
    noter("neon", "secrets", { statut: s.statut, reponse: Buffer.isBuffer(s.corps) ? s.corps.toString("utf8").slice(0, 80) : s.corps });
    if (s.statut !== 200) throw new Error(`secrets : ${s.statut} ${JSON.stringify(s.corps)}`);
    await gelerEtAttendre("banc : M6, repartir sur Neon");
    const r = await admin("/base/repartir-sur-neon", { methode: "POST" });
    noter("neon", "repartir", { statut: r.statut, corps: r.corps });
    if (r.statut !== 200 || r.corps?.neon !== true) throw new Error(`repartir sur Neon : ${r.statut}`);
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler");
    noter("neon", "jusqu_a_la_sante", await attendreSante());
    const base = await admin("/base");
    noter("neon", "base", { active: base.corps?.recopie?.active ?? null, lignee: base.corps?.recopie?.lignee ?? null });
    if (base.corps?.recopie?.active !== false) throw new Error("la console n'est pas sur Neon");
  },

  /**
   * M6 : la migration depuis la vraie branche Neon d'essai, puis le retour arrière, puis une seconde migration (la console du
   * banc finit sur l'option B, gelée : décision 2). Les mêmes constats que l'essai 5 (sessions-migrees.mjs), sur la plateforme.
   */
  async m6() {
    const neon = neonM6();
    // 1. Sur Neon : un superadmin, sa double authentification, sa clé, des sessions ouvertes et une révoquée ; un second membre.
    const { A, a1, totpURI } = await superadmin("m6");
    const options = exiger(await a1.appeler("/api/auth/passkey/generate-register-options"), 200, "options de la clé");
    const cle = nouvelleCle(options.rp?.id ?? new URL(URL_BANC).hostname, URL_BANC);
    exiger(await a1.appeler("/api/auth/passkey/verify-registration", { corps: { response: cle.inscription(options.challenge), name: "Essai M6" } }), 200, "clé posée");
    const a2 = await appareil(A, totpURI, "m6-a2");
    const a3 = await parCle(cle, "m6-a3");
    const a4 = await appareil(A, totpURI, "m6-a4");
    exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await a4.session()).token } }), 200, "révocation de a4");
    const B = compteEssai("m6-chef");
    const invB = exiger(await admin("/inviter", { methode: "POST", corps: { courriel: B.courriel } }), 200, "inviter B");
    const jetonB = invB.lien.split("/").at(-1);
    const b1 = new Appareil(URL_BANC, "m6-b1");
    exiger(await b1.appeler("/api/auth/sign-up/email", { corps: { name: B.nom, email: B.courriel, password: B.motDePasse }, entetes: { "x-megga-invitation-token": jetonB } }), 200, "inscription de B");
    exiger(await b1.appeler("/api/admin/invitation", { corps: { jeton: jetonB } }), 200, "B rejoint");
    const surNeon = await vivantes({ a1, a2, a3, a4, b1 });
    noter("m6", "sur_neon", surNeon);
    if (!(surNeon.a1 && surNeon.a2 && surNeon.a3 && !surNeon.a4 && surNeon.b1)) throw new Error("sur Neon : sessions inattendues");
    const journalAvant = Number(sql(neon, "SELECT coalesce(max(id), 0) FROM admin_journal"));

    // 2. La migration : le gel, le droit d'écriture retiré (ADR-018), la copie, la vérification, la bascule ; puis le dégel.
    await gelerEtAttendre("banc : M6, la migration");
    lectureSeule(neon, true);
    noter("m6", "migration", await mener("migrer", "basculee"));
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler après la bascule");
    noter("m6", "apres_la_bascule_jusqu_a_la_sante", await attendreSante());
    const sousB = await vivantes({ a1, a2, a3, a4, b1 });
    noter("m6", "sous_l_option_b", sousB);
    if (!(sousB.a1 && sousB.a2 && sousB.a3 && !sousB.a4 && sousB.b1)) throw new Error("sous l'option B : les sessions ouvertes sur Neon doivent rester valables, la révoquée refusée");
    const a5 = await appareil(A, totpURI, "m6-a5");
    const a6 = await parCle(cle, "m6-a6");
    if (!(await a5.session()) || !(await a6.session())) throw new Error("sous l'option B : le code ou la clé posés sur Neon ne servent pas");
    let t = performance.now();
    exiger(await a1.appeler("/api/auth/revoke-session", { corps: { token: (await a2.session()).token } }), 200, "révocation de a2 sous l'option B");
    noter("m6", "revocation_sous_l_option_b_ms", Math.round(performance.now() - t));
    const C = compteEssai("m6-neuf");
    const invC = exiger(await admin("/inviter", { methode: "POST", corps: { courriel: C.courriel } }), 200, "inviter C");
    exiger(await new Appareil(URL_BANC, "m6-c1").appeler("/api/auth/sign-up/email", { corps: { name: C.nom, email: C.courriel, password: C.motDePasse }, entetes: { "x-megga-invitation-token": invC.lien.split("/").at(-1) } }), 200, "inscription de C sous l'option B");
    const baseB = await admin("/base");
    noter("m6", "base_sous_l_option_b", { active: baseB.corps?.recopie?.active ?? null, sli: baseB.corps?.sli ?? null, alertes: (baseB.corps?.alertes ?? []).map((a) => a.quoi) });

    // 3. Le retour arrière : le gel, le droit rendu, la base de l'option B ramenée dans la branche.
    await gelerEtAttendre("banc : M6, le retour arrière");
    lectureSeule(neon, false);
    noter("m6", "retour", await mener("revenir", "revenue"));
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler après le retour");
    noter("m6", "apres_le_retour_jusqu_a_la_sante", await attendreSante());
    const revenues = await vivantes({ a1, a2, a3, a4, a5, a6, b1 });
    noter("m6", "de_retour_sur_neon", revenues);
    if (!(revenues.a1 && !revenues.a2 && revenues.a3 && !revenues.a4 && revenues.a5 && revenues.a6 && revenues.b1)) throw new Error("de retour sur Neon : la révocation faite sous l'option B doit tenir, les sessions ouvertes sous l'option B vivre");
    const c2 = await new Appareil(URL_BANC, "m6-c2").appeler("/api/auth/sign-in/email", { corps: { email: C.courriel, password: C.motDePasse } });
    noter("m6", "compte_ne_sous_l_option_b_sur_neon", c2.statut);
    if (c2.statut !== 200) throw new Error(`le compte né sous l'option B ne se connecte pas sur Neon (${c2.statut})`);
    const a7 = await parCle(cle, "m6-a7");
    if (!(await a7.session())) throw new Error("de retour sur Neon : la clé ne sert pas");
    exiger(await admin("/inviter", { methode: "POST", corps: { courriel: compteEssai("m6-apres").courriel } }), 200, "invitation après le retour");
    const ids = sql(neon, "SELECT id FROM admin_journal ORDER BY id").split("\n").filter(Boolean).map(Number);
    const journal = { avant: journalAvant, lignes: ids.length, uniques: new Set(ids).size === ids.length, dernier: ids.at(-1) };
    noter("m6", "journal_sur_neon", journal);
    if (!journal.uniques || !(journal.dernier > journalAvant)) throw new Error("le journal ne reprend pas au-dessus des numéros écrits sous l'option B");

    // 4. Une seconde migration : la console du banc finit sur l'option B, gelée (décision 2), la branche en lecture seule.
    await gelerEtAttendre("banc : M6, la seconde migration");
    lectureSeule(neon, true);
    noter("m6", "seconde_migration", await mener("migrer", "basculee"));
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler après la seconde bascule");
    noter("m6", "apres_la_seconde_bascule_jusqu_a_la_sante", await attendreSante());
    const fin = await vivantes({ a1, a3, a5, a6, a7, b1, a2, a4 });
    noter("m6", "apres_la_seconde_bascule", fin);
    if (!(fin.a1 && fin.a3 && fin.a5 && fin.a6 && fin.a7 && fin.b1 && !fin.a2 && !fin.a4)) throw new Error("après la seconde bascule : sessions inattendues");
    await gelerEtAttendre("banc : gardée gelée jusqu'au lot 8 (décision 2)");
    const finale = await admin("/base");
    noter("m6", "etat_final", { active: finale.corps?.recopie?.active ?? null, gel: !!finale.corps?.gel, conteneur: finale.corps?.conteneur ?? null, alertes: (finale.corps?.alertes ?? []).map((a) => a.quoi) });
  },
};

/**
 * L'adresse directe de la branche Neon d'essai de M6 (BANC_NEON : son fichier, 0600, rangé par Julien en saisie masquée), lue
 * sans jamais l'afficher. Refusée si elle passe par le regroupement, ou si son hôte ou son mot de passe est celui d'une adresse
 * Neon d'un .env.local (la production) : la branche a son propre mot de passe.
 */
let neonLue = null;
function neonM6() {
  if (neonLue) return neonLue;
  const fichier = process.env.BANC_NEON;
  if (!fichier) throw new Error("BANC_NEON : le fichier de l'adresse de la branche Neon d'essai");
  const url = readFileSync(fichier, "utf8").trim();
  const u = new URL(url);
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname.endsWith(".neon.tech") || u.hostname.includes("-pooler")) throw new Error("refus : une adresse directe de Neon est attendue (sans « -pooler »)");
  // Le dépôt principal aussi : un worktree n'a pas de .env.local.
  const principal = dirname(spawnSync("git", ["-C", RACINE, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).stdout.trim());
  for (const f of [join(RACINE, ".env.local"), join(RACINE, "console", ".env.local"), join(principal, ".env.local"), join(principal, "console", ".env.local")]) {
    let texte = "";
    try {
      texte = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    for (const m of texte.match(/postgres(?:ql)?:\/\/[^\s"']+/g) ?? []) {
      let p;
      try {
        p = new URL(m);
      } catch {
        continue;
      }
      if (p.hostname.replace("-pooler", "") === u.hostname || (p.password && p.password === u.password)) throw new Error("refus : l'hôte ou le mot de passe est celui d'une base de .env.local");
    }
  }
  neonLue = { url, base: decodeURIComponent(u.pathname.slice(1)), u };
  return neonLue;
}

/** Une requête SQL sur la branche, par psql : l'adresse par l'environnement, jamais en argument ni à l'écran. */
function sql(neon, requete) {
  const { u } = neon;
  const p = spawnSync("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", requete], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: neon.base, PGSSLMODE: "require", PGCHANNELBINDING: "require", PGCONNECT_TIMEOUT: "30",
      // La session d'administration écrit même quand la base est en lecture seule par défaut (pour la rendre à l'écriture).
      PGOPTIONS: "-c default_transaction_read_only=off" },
  });
  if (p.status !== 0) throw new Error(`psql : code ${p.status} (${String(p.stderr).replaceAll(u.password, "***").slice(0, 200)})`);
  return p.stdout.trim();
}

/** Le droit d'écriture de la base de la branche retiré (ADR-018) ou rendu ; les sessions du rôle fermées. */
function lectureSeule(neon, oui) {
  const nom = `"${neon.base.replaceAll('"', '""')}"`;
  sql(neon, oui ? `ALTER DATABASE ${nom} SET default_transaction_read_only = on` : `ALTER DATABASE ${nom} RESET default_transaction_read_only`);
  sql(neon, "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'");
}

/** Le gel d'une personne, puis l'arrêt du conteneur (l'arrêt doux de la porte). */
async function gelerEtAttendre(raison) {
  exiger(await admin("/base/geler", { methode: "POST", corps: { raison } }), 200, "geler");
  const t0 = Date.now();
  while ((await admin("/base")).corps?.conteneur !== false) {
    if (Date.now() - t0 > 180_000) throw new Error("le conteneur tourne encore 3 minutes après le gel");
    await pause(2000);
  }
  // Un service lancé moins d'une seconde après l'arrêt : « There is no container instance that can be provided to this
  // Durable Object, try again later » (journal de la plateforme, M6, premier passage, 01.12.2026) ; la place de l'instance
  // arrêtée n'était pas encore libérée. Le temps de la rendre.
  await pause(30_000);
}

/**
 * Lance la migration ou le retour, puis suit l'objet jusqu'à l'étape attendue (basculee, revenue) ou l'échec. Rend les durées
 * de chaque étape vue et les comptes rendus du service, sans secret.
 */
async function mener(action, attendue) {
  const t0 = Date.now();
  const r = await admin(`/base/${action}`, { methode: "POST" });
  if (r.statut !== 200) throw new Error(`${action} : ${r.statut} ${JSON.stringify(r.corps)}`);
  const etapes = [];
  let m = null;
  for (;;) {
    await pause(3000);
    m = (await admin("/base")).corps?.recopie?.migration ?? null;
    if (m?.etape && etapes.at(-1)?.etape !== m.etape) etapes.push({ etape: m.etape, a_ms: Date.now() - t0 });
    if (m?.etape === attendue || m?.etape === "echec") break;
    if (Date.now() - t0 > 1_200_000) throw new Error(`${action} : pas fini en 20 minutes (étape ${m?.etape})`);
  }
  const propre = (x) => (x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([k]) => !/secret|cle|url|adresse/i.test(k))) : x);
  const bilan = { ms: Date.now() - t0, etapes, copie: propre(m.copie), verification: propre(m.verification), retour: propre(m.retour), raison: m.raison ?? null };
  if (m.etape === "echec") throw new Error(`${action} : échec à l'étape ${m.echouee_a} (${m.raison})`);
  return bilan;
}

async function vivantes(appareils) {
  const v = {};
  for (const [nom, a] of Object.entries(appareils)) v[nom] = !!(await a.session());
  return v;
}

async function parCle(cle, nom) {
  const a = new Appareil(URL_BANC, nom);
  const o = exiger(await a.appeler("/api/auth/passkey/generate-authenticate-options"), 200, `options ${nom}`);
  exiger(await a.appeler("/api/auth/passkey/verify-authentication", { corps: { response: cle.assertion(o.challenge) } }), 200, `clé ${nom}`);
  return a;
}

for (const e of ETAPES) {
  if (!etapes[e]) throw new Error(`étape inconnue : ${e}`);
  const t0 = Date.now();
  try {
    await etapes[e]();
    noter(e, "ok", { ms: Date.now() - t0 });
  } catch (err) {
    noter(e, "echec", String(err?.message ?? err).slice(0, 300));
    process.exitCode = 1;
    break;
  }
}
