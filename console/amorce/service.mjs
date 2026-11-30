// Ce que partagent les services à part de l'amorce (restauration.mjs et migration.mjs, phase 6, lot 3) : l'état de la
// réserve lu sur l'entrée standard, un SIGTERM noté, la recopie de la base dans la lignée neuve avant le compte rendu, et
// la fin du service (son compte rendu d'échec, son code de sortie). Le modèle : noyau/amorce.py (recopier_et_finir,
// service_restauration, service_migration). Du JavaScript sans dépendance, hors de Next.

import { realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Arret, ECHEC_SERVICE, Evenement, Refus, configuration, journal, lancerAvecTube, litestream, rapporter, reglages, sansNeon, socketDe } from "./amorce.mjs";

/** Un délai en secondes lu dans l'environnement (les essais le raccourcissent), rendu en millisecondes. */
function delaiMs(nom, defaut) {
  const v = Number(process.env[nom] ?? defaut);
  return (Number.isFinite(v) && v >= 0 ? v : defaut) * 1000;
}

// La recopie de la base dans la lignée neuve : le temps laissé à Litestream pour tout envoyer (comme le noyau).
export const ATTENTE_RECOPIE_MS = delaiMs("MEGGA_ATTENTE_RECOPIE_S", 900);
// Litestream arrêté par SIGTERM après la recopie : il a ce temps pour sortir (shutdown-timeout : 45 s).
const ARRET_LITESTREAM_MS = 60_000;

export { TABLES_DE_GARDE } from "./tables.mjs";

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const arrondi = (x) => Math.round(x * 100) / 100;

/** La raison d'une erreur qu'on peut journaliser : la nôtre, ou son code ou son nom, jamais son message (une adresse). */
export const raisonDe = (e) => (e instanceof Refus || e?.name === "ErreurSauvegarde" ? String(e.message) : String(e?.cause?.code ?? e?.code ?? e?.name ?? "erreur")).slice(0, 200);

/** L'état de la réserve, que l'amorce passe sur l'entrée standard, en une ligne JSON. */
export async function lireEtat(entree = process.stdin) {
  let texte = "";
  for await (const morceau of entree) texte += String(morceau);
  const etat = JSON.parse(texte);
  if (!etat || typeof etat !== "object" || !/^[0-9a-f]{32}$/.test(String(etat.secret ?? ""))) throw new Error("état de la réserve illisible");
  return etat;
}

/** Le drapeau du SIGTERM (et de SIGINT) : relayé une fois par l'amorce. */
export function arretSurSignal() {
  const arret = new Evenement();
  for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => arret.poser());
  return arret;
}

/**
 * La base recopiée dans la lignée neuve : Litestream la recopie, on attend par la socket de contrôle qu'un TXID recopié
 * atteigne le TXID local, puis Litestream s'arrête en douceur (SIGTERM, sa dernière recopie). Rend le TXID recopié ; lève
 * Refus si rien n'est recopié à temps ou si Litestream ne s'arrête pas proprement, Arret sous SIGTERM.
 */
export async function recopierEtFinir(base, etat, arret) {
  const { socket, dossierTravail } = socketDe(base);
  const p = lancerAvecTube(reglages.litestream, ["replicate", "-no-expand-env", "-config", "/dev/fd/3"], configuration(base, etat.lignee, etat.secret, socket), {
    env: sansNeon(),
    cwd: dossierTravail ?? undefined,
  });
  // Les journaux de Litestream relayés tels quels (ils ne portent ni le secret, passé par le tube, ni un contenu).
  p.stdout.on("data", (m) => process.stdout.write(m));
  p.stderr.on("data", (m) => process.stderr.write(m));
  const fin = new Promise((ok) => {
    p.on("error", () => ok({ code: null, signal: "SIGKILL" }));
    p.on("exit", (code, signal) => ok({ code, signal }));
  });
  const vivant = () => p.exitCode === null && p.signalCode === null;
  // La socket nommée depuis le dossier de la base (un chemin trop long, sur un poste d'essai) : on s'y place pour la joindre.
  const chemin = dossierTravail ? join(dossierTravail, socket) : socket;
  const limite = Date.now() + ATTENTE_RECOPIE_MS;
  let txid = 0;
  let erreur = null;
  try {
    while (!txid && Date.now() < limite && !arret.pose) {
      if (!vivant()) throw new Refus(`Litestream arrêté pendant la recopie (code ${p.exitCode ?? p.signalCode})`);
      try {
        const r = await litestream(chemin, "POST", "/sync", { path: base, wait: true, timeout: 30 }, 35_000);
        const local = Number(r.txid ?? 0);
        const recopie = Number(r.replicated_txid ?? 0);
        if (local >= 1 && recopie >= local) txid = recopie;
      } catch {
        // la base n'est pas encore suivie (le premier tic de Litestream), ou la recopie prend du temps
      }
      if (!txid) await arret.attendre(500);
    }
    if (!txid) throw arret.pose ? new Arret() : new Refus("la base n'a pas été recopiée dans la lignée neuve à temps");
  } catch (e) {
    erreur = e;
  }
  if (vivant()) p.kill("SIGTERM");
  let issue = await Promise.race([fin, pause(ARRET_LITESTREAM_MS).then(() => null)]);
  if (!issue) {
    p.kill("SIGKILL");
    issue = { ...(await fin), tue: true };
  }
  if (erreur) throw erreur;
  if (issue.tue || issue.code !== 0) throw new Refus(`Litestream ne s'est pas arrêté proprement (code ${issue.code ?? issue.signal})`);
  return txid;
}

/**
 * Un service mené jusqu'au bout : `f()` fait le travail et rend le compte rendu, envoyé ici à l'objet (sans lui, l'objet
 * ne bascule jamais). Un refus est rendu à l'objet, avec sa raison ; un SIGTERM sort sans rien rendre (l'objet conclura
 * par l'arrêt du conteneur). Rend le code de sortie du conteneur.
 */
export async function mener(service, etat, f, { chemin = "/_restauration", etape = undefined } = {}) {
  const debut = performance.now();
  try {
    const compteRendu = await f();
    journal("compte_rendu", { txid: compteRendu.txid ?? null });
    await rapporter(etat.secret, compteRendu, chemin);
    // Le journal : des comptes, des durées, des noms de tables ; jamais une empreinte (neon, attendu).
    journal(`${service}_finie`, { ...Object.fromEntries(Object.entries(compteRendu).filter(([k]) => !["neon", "attendu"].includes(k))), total_s: arrondi((performance.now() - debut) / 1000) });
    return 0;
  } catch (e) {
    if (e instanceof Arret) {
      journal("arret", { raison: `SIGTERM pendant le service « ${service} »` });
      return 0;
    }
    const raison = raisonDe(e);
    journal("refus", { raison });
    try {
      await rapporter(etat.secret, { ok: false, ...(etape ? { etape } : {}), raison }, chemin);
    } catch {
      // la réserve ne répond plus : l'objet conclura sans compte rendu, à l'arrêt du conteneur
    }
    return ECHEC_SERVICE;
  }
}

/** La sortie d'un service, ses journaux écrits d'abord (process.exit couperait une écriture en cours vers un tube). */
export function sortir(code) {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 1000).unref();
}

/** Le module est-il la commande lancée (et non importé par un essai) ? */
export function lanceDirectement(url) {
  try {
    return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
}
