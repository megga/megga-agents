// Les outils des essais de l'amorce (node --test amorce/test/) : une réserve simulée, de faux binaires, l'amorce dans son
// propre processus, et le banc : la vraie réserve de la porte (porte/test/outils/serveur-reserve.js, R2 simulé), le vrai
// binaire de Litestream (MEGGA_LITESTREAM_ESSAI) et une fausse console qui écrit par le vrai src/lib/donnees/sqlite.ts.

import { execFileSync, spawn } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request, createServer as serveurHttp } from "node:http";
import { createServer as serveurTcp, connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TABLES } from "../../migration/liste.ts";

const ICI = dirname(fileURLToPath(import.meta.url));
export const AMORCE = join(ICI, "..", "amorce.mjs");
export const SERVEUR_ESSAI = join(ICI, "serveur-essai.mjs");
export const PORTE = join(ICI, "..", "..", "..", "porte");
export const LITESTREAM = process.env.MEGGA_LITESTREAM_ESSAI || null;
export const SECRET = "a".repeat(32);

export const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Un dossier neuf, court (un chemin de socket Unix tient en 104 octets sur macOS), effacé à la fin de l'essai. */
export function dossierEssai(t) {
  const d = mkdtempSync(join(tmpdir(), "amorce-"));
  t?.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

export function portLibre() {
  return new Promise((ok) => {
    const s = serveurTcp();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

export function portOuvert(port) {
  return new Promise((ok) => {
    const c = connect(port, "127.0.0.1");
    c.once("connect", () => {
      c.destroy();
      ok(true);
    });
    c.once("error", () => ok(false));
  });
}

/** Un script exécutable par Node (un faux Litestream, une fausse commande d'accroche). */
export function script(chemin, code) {
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, `#!${process.execPath}\n${code}`);
  chmodSync(chemin, 0o755);
  return chemin;
}

/**
 * Une réserve simulée : pour chaque chemin, une réponse ({statut, corps}) ou une fonction ; elle garde ce qu'on lui
 * demande (la méthode, le chemin, les en-têtes, le corps).
 */
export async function fausseReserve(t, reponses = {}) {
  const vus = [];
  const s = serveurHttp((req, res) => {
    const morceaux = [];
    req.on("data", (m) => morceaux.push(m));
    req.on("end", () => {
      const corps = Buffer.concat(morceaux).toString("utf8");
      vus.push({ methode: req.method, chemin: req.url, entetes: req.headers, corps });
      let r = reponses[req.url] ?? { statut: 404, corps: {} };
      if (typeof r === "function") r = r({ methode: req.method, corps });
      const texte = typeof r.corps === "string" ? r.corps : JSON.stringify(r.corps);
      res.writeHead(r.statut ?? 200, { "content-type": "application/json" });
      res.end(texte);
    });
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  t?.after(() => new Promise((ok) => s.close(ok)));
  return { url: `http://127.0.0.1:${s.address().port}`, reponses, vus };
}

/** GET de la santé (/api/sante, le chemin de la console), ou {statut: 0} pendant que le port change de main. */
export async function sonder(port, chemin = "/api/sante") {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${chemin}`, { signal: AbortSignal.timeout(5000) });
    return { statut: r.status, corps: await r.json().catch(() => ({})) };
  } catch {
    return { statut: 0, corps: {} };
  }
}

/** Attend qu'une condition tienne (au plus `ms`). */
export async function attendreQue(f, ms = 20_000, pas = 100) {
  const fin = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fin) return v;
    await pause(pas);
  }
}

/**
 * L'amorce entière dans son processus, comme dans un conteneur, dans une session à elle (la panne brutale tue tout son
 * groupe). Sa sortie va dans un fichier, lu par `journal()`.
 */
export function lancerAmorce(t, env, { fichier = null, argv = [AMORCE] } = {}) {
  const journal = fichier ?? join(mkdtempSync(join(tmpdir(), "amorce-journal-")), "amorce.log");
  const fd = openSync(journal, "w");
  const p = spawn(process.execPath, argv, { env, stdio: ["ignore", fd, fd], detached: true });
  closeSync(fd);
  p.journal = () => readFileSync(journal, "utf8");
  p.fini = new Promise((ok) => p.on("exit", (code, signal) => ok({ code, signal })));
  t?.after(() => tuer(p));
  return p;
}

/**
 * Les enfants directs d'un processus (Litestream, pour l'amorce en service) : par /proc sous Linux (l'image de la console
 * n'a pas pgrep), par pgrep ailleurs. Un zombie ne compte pas.
 */
export function enfants(p) {
  if (existsSync("/proc/self/stat")) {
    const vus = [];
    for (const d of readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const s = readFileSync(`/proc/${d}/stat`, "utf8");
        const [etat, parent] = s.slice(s.lastIndexOf(")") + 2).split(" ");
        if (Number(parent) === p.pid && etat !== "Z") vus.push(Number(d));
      } catch {
        // parti entre-temps
      }
    }
    return vus;
  }
  try {
    return execFileSync("pgrep", ["-P", String(p.pid)], { encoding: "utf8" }).split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

/** La panne brutale : l'amorce, Litestream et la console d'un coup, comme une machine qui s'éteint. */
export function tuer(p) {
  for (const groupe of [p.pid, ...enfants(p)]) {
    try {
      process.kill(-groupe, "SIGKILL");
    } catch {
      // déjà parti
    }
  }
}

export async function arreter(p, ms = 60_000) {
  const t0 = Date.now();
  p.kill("SIGTERM");
  const fin = await Promise.race([p.fini, pause(ms).then(() => null)]);
  return { ...(fin ?? { code: "attente dépassée" }), duree_ms: Date.now() - t0 };
}

/** Chaque fichier d'un dossier, sa taille et l'heure de sa dernière écriture. */
export function photo(dossier) {
  return Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, `${statSync(join(dossier, f)).size}:${statSync(join(dossier, f)).mtimeMs}`]));
}

/** L'environnement de l'amorce d'essai : celui du processus d'essai, sans ce qui pourrait venir d'un vrai terminal. */
export function envDeBase(extra = {}) {
  const env = { ...process.env };
  for (const k of ["MEGGA_RECOPIE", "CONSOLE_BASE_URL", "CONSOLE_BASE", "DATABASE_URL", "DATABASE_URL_NEON", "MEGGA_ACCROCHES", "MEGGA_SERVEUR"]) delete env[k];
  return { ...env, NODE_OPTIONS: "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ...extra };
}

/** Le banc : la vraie réserve de la porte, un démarrage d'amorce par conteneur. */
export class Banc {
  processus = [];

  static async ouvrir(t) {
    const b = new Banc();
    // Avant le dossier : les crochets after passent dans l'ordre où ils sont posés, les processus d'abord, puis leur dossier.
    t.after(() => b.fermer());
    b.dossier = dossierEssai(t);
    b.donnees = join(b.dossier, "data");
    mkdirSync(b.donnees);
    b.portHarnais = await portLibre();
    b.reserve = spawn(process.execPath, ["--import", "./test/bouchons/enregistrer.js", "test/outils/serveur-reserve.js", String(b.portHarnais)], {
      cwd: PORTE,
      // Les tables de la console : les seules qu'un compte rendu de migration peut nommer (porte/src/recopie.js, lot 3).
      env: { ...process.env, RESERVE_FAMILLE: "console", RESERVE_IDENTIFIANT: "console", RESERVE_PROPRIETAIRE: "console", RESERVE_TABLES: TABLES.map((t) => t.nom).join(",") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    b.alertes = [];
    b.reserve.stderr.on("data", (m) => b.alertes.push(String(m)));
    await new Promise((ok, echec) => {
      b.reserve.stdout.once("data", (m) => (String(m).includes("harnais") ? ok() : echec(new Error(String(m)))));
      b.reserve.once("exit", (code) => echec(new Error(`réserve sortie (${code}) : ${b.alertes.join("")}`)));
    });
    return b;
  }

  /**
   * Une action du harnais, sur une connexion neuve à chaque fois (agent: false). Avec fetch, une connexion gardée que le
   * serveur fermait pendant un spawnSync (neon-essai) était reprise ensuite : « other side closed » sous l'émulation.
   */
  harnais(action, methode = "POST") {
    return new Promise((ok, echec) => {
      const req = request({ host: "127.0.0.1", port: this.portHarnais, path: `/_harnais/${action}`, method: methode, agent: false }, (res) => {
        const morceaux = [];
        res.on("data", (m) => morceaux.push(m));
        res.on("error", echec);
        res.on("end", () => {
          try {
            ok(JSON.parse(Buffer.concat(morceaux).toString("utf8")));
          } catch (e) {
            echec(e);
          }
        });
      });
      req.on("error", (e) => echec(new Error(`harnais ${action} : ${e.code ?? e.message} ; la réserve : ${this.alertes.join("").slice(-1500)}`)));
      req.end();
    });
  }

  /** Un conteneur : un bail neuf (son port de réserve), puis l'amorce ; attend la santé à 200 si demandé. */
  async demarrer({ attendreSante = true, service = "normal", env = {} } = {}) {
    const d = await this.harnais(`demarrer?service=${service}`);
    if (!d.port) throw new Error(`bail refusé : ${JSON.stringify(d)}`);
    this.port = await portLibre();
    const p = lancerAmorce(
      null,
      envDeBase({
        MEGGA_RECOPIE: "1",
        MEGGA_RESERVE_URL: `http://127.0.0.1:${d.port}`,
        // L'entrée des exports de ce démarrage (lot 3 : l'export, et la restauration depuis un export).
        MEGGA_EXPORTS_URL: `http://127.0.0.1:${d.port_exports}`,
        MEGGA_LITESTREAM: LITESTREAM,
        MEGGA_DOSSIER_BASE: this.donnees,
        DATABASE_URL: `sqlite:///${this.donnees}/base.db`,
        MEGGA_SERVEUR: SERVEUR_ESSAI,
        MEGGA_VERIFICATION_BAIL_S: "1",
        PORT: String(this.port),
        ...env,
      }),
      { fichier: join(this.dossier, `amorce-${d.port}.log`) },
    );
    this.processus.push(p);
    this.dernier = d;
    if (attendreSante) {
      const ok = await attendreQue(async () => (await sonder(this.port)).statut === 200 || p.exitCode !== null || p.signalCode !== null, 60_000, 200);
      if (!ok || (await sonder(this.port)).statut !== 200) throw new Error(`la console ne répond pas :\n${p.journal().slice(-3000)}`);
    }
    return p;
  }

  /** Une écriture de la fausse console (une ligne dans la vraie base SQLite), avec une attente avant d'écrire. */
  async ecrire(texte, { attente = 0, port = this.port } = {}) {
    const r = await fetch(`http://127.0.0.1:${port}/ecrire?texte=${encodeURIComponent(texte)}&attente=${attente}`, { method: "POST", signal: AbortSignal.timeout(60_000) });
    return { statut: r.status, corps: await r.json() };
  }

  async lignes(port = this.port) {
    return (await (await fetch(`http://127.0.0.1:${port}/lignes`)).json()).lignes;
  }

  fermer() {
    for (const p of this.processus) if (p.exitCode === null && p.signalCode === null) tuer(p);
    this.reserve?.kill();
  }
}

export const litestreamPresent = () => Boolean(LITESTREAM && existsSync(LITESTREAM));
// MEGGA_LITESTREAM_EXIGE=1 (le flux console.yml, job amorce) : les essais avec le vrai binaire ne se sautent jamais en
// silence ; sans lui, chaque fichier d'essai échoue dès son chargement (relecture de la phase 6, point 3).
if (process.env.MEGGA_LITESTREAM_EXIGE === "1" && !litestreamPresent()) throw new Error("MEGGA_LITESTREAM_EXIGE : le binaire de Litestream manque (MEGGA_LITESTREAM_ESSAI)");
