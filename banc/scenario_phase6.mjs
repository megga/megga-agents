// Phase 6, lot 7, essai 7 : la console sur le banc (megga-console-banc ; console/hebergement/wrangler.banc.jsonc), sur l'accord
// écrit de Julien du 01.12.2026 (« Oui, le banc »). Le vrai Worker de la console, sa vraie classe, l'image de la console, la
// vraie plateforme ; des comptes fabriqués, aucune donnée réelle, aucune base Neon (la console du banc naît sur l'option B).
//
//   ESSAI_URL_PUBLIQUE=<url du banc> node banc/scenario_phase6.mjs <url du banc> <fichier des secrets> <clé privée d'essai> \
//     <sortie.json> <étape>...
//
// Les étapes : activer (M1, le premier réveil), confirmations (M2), export (M5, puis la restauration depuis lui), gel (M1, le
// réveil après un gel), remplacer (M7 : un déploiement « remplacer » pendant des révocations ; il compose et lance lui-même
// wrangler, sur BANC_CONFIG, la configuration du banc vérifiée, avec l'étiquette BANC_TAG).
// Le fichier des secrets (0600, en JSON) porte ADMIN_TOKEN et BETTER_AUTH_SECRET ; la clé privée d'essai est celle du banc (857c3cc2880836dd), jamais celle
// de la production. Rien ne sort qu'on ne puisse publier : des étapes, des durées, des comptes, des statuts.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Appareil, codeDe, compteEssai, exiger, pause } from "../console/amorce/test/image/vraie-console.mjs";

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
async function admin(chemin, { methode = "GET", corps } = {}) {
  const r = await fetch(`${URL_BANC}/admin/console${chemin}`, {
    method: methode,
    headers: { authorization: `Bearer ${ADMIN}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(300_000),
  });
  const type = r.headers.get("content-type") ?? "";
  return { statut: r.status, corps: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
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
    // Le déploiement, composé ici : la configuration du banc seulement (son nom vérifié dans le fichier), jamais celle de la
    // production ; les secrets du banc en JSON ; un environnement sans jeton ni secret hérité du shell.
    const config = process.env.BANC_CONFIG;
    const etiquette = process.env.BANC_TAG;
    if (!config || !etiquette) throw new Error("BANC_CONFIG et BANC_TAG : la configuration du banc à déployer, et l'étiquette du déploiement");
    const texteConfig = readFileSync(config, "utf8");
    if (!/"name":\s*"megga-console-banc"/.test(texteConfig) || /megga\.ai"|"routes"|megga-recopies-eu|megga-exports-eu/.test(texteConfig)) throw new Error("refus : BANC_CONFIG n'est pas la configuration du banc");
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
    const journalDeploiement = join(dirname(resolve(SORTIE)), `deploiement-${etiquette}.log`);
    const t0 = Date.now();
    const deploiement = spawn("npx", ["wrangler", "deploy", "-c", config, "--containers-rollout", "immediate", "--tag", etiquette, "--secrets-file", resolve(FICHIER_SECRETS)], {
      cwd: dirname(resolve(config)),
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const sortieDeploiement = [];
    deploiement.stdout.on("data", (m) => sortieDeploiement.push(m));
    deploiement.stderr.on("data", (m) => sortieDeploiement.push(m));
    let fin = null;
    deploiement.on("error", (e) => (fin = { code: `erreur ${e.code ?? e.name}`, ms: Date.now() - t0 }));
    deploiement.on("exit", (code) => (fin ??= { code, ms: Date.now() - t0 }));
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
    if (!fin) deploiement.kill("SIGTERM");
    writeFileSync(journalDeploiement, Buffer.concat(sortieDeploiement), { mode: 0o600 });
    noter("remplacer", "deploiement", fin ?? { code: "délai dépassé" });
    const texteDeploiement = Buffer.concat(sortieDeploiement).toString("utf8");
    if (fin?.code !== 0 || !/megga-console-banc/.test(texteDeploiement) || /console\.megga\.ai|app\.megga\.ai/.test(texteDeploiement)) throw new Error("le déploiement du banc a échoué ou ne visait pas le banc (son journal est à côté de la sortie)");
    while (servieApres === null && Date.now() - t0 < 600_000) {
      const s = await sante();
      if (s.statut === 200 && s.corps?.revision === etiquette) servieApres = { ms: Date.now() - t0, revision: etiquette, apres_les_revocations: true };
      else await pause(2000);
    }
    noter("remplacer", "etats_de_l_objet", etats);
    noter("remplacer", "console_neuve", servieApres ?? { erreur: "la console neuve n'a pas annoncé l'étiquette en 10 minutes" });
    // Le verdict sur la base relue depuis R2 : un gel puis un dégel, qui redémarrent la console par l'objet.
    exiger(await admin("/base/geler", { methode: "POST", corps: { raison: "banc : M7, relire la base depuis R2" } }), 200, "geler");
    exiger(await admin("/base/degeler", { methode: "POST" }), 200, "dégeler");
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
      acquittees_avant_la_coupure: verdicts.filter((v) => v.statut === 200 && v.a < premierRefus).length,
      acquittees_apres_la_console_neuve: verdicts.filter((v) => v.statut === 200 && v.a >= coupure).length,
      refusees: verdicts.filter((v) => v.statut !== 200).length,
      illisibles: verdicts.filter((v) => v.vivante === "illisible").length,
      acquittees_perdues: verdicts.filter((v) => v.statut === 200 && v.vivante === true).length,
    };
    noter("remplacer", "bilan", bilan);
    if (bilan.acquittees_perdues || bilan.illisibles || !servieApres) throw new Error(`M7 : ${JSON.stringify(bilan)}${servieApres ? "" : ", la console neuve n'a pas annoncé l'étiquette"}`);
  },
};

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
