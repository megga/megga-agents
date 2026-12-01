// Les parcours de bout en bout de la console (e2e/, Playwright) contre la vraie console sous le vrai Litestream (phase 6,
// lot 7 ; plan, section 14.4, garantie 2 : « ses parcours passent tels quels sur SQLite sous Litestream »). Ce lanceur
// tourne dans l'image : la vraie réserve de la porte, le registre d'effacements simulé, l'amorce de l'image, Next sur le
// port 3000 (publié en 3311, le port des parcours). La porte du clone tourne sur ce poste (clone/e2e/demarrer.sh, lancé
// par playwright.litestream.config.ts) ; le conteneur la joint par host.lima.internal (colima).
//
//   docker run --rm -d --name console-e2e -p 127.0.0.1:3311:3000 -p 127.0.0.1:3399:3399 -v "$PWD":/depot:ro \
//     -w /depot/console --entrypoint node -e MEGGA_LITESTREAM_ESSAI=/usr/local/bin/litestream <image> \
//     amorce/test/image/console-e2e.mjs
//   (cd console && CLONE_DIR=../clone E2E_CLONE_SEUL=1 npx playwright test -c playwright.litestream.config.ts e2e/<un fichier>)
//   curl -s localhost:3399/etat ; curl -s -X POST localhost:3399/fin
//
// Le point de contrôle (3399) : GET /etat (les confirmations, les refus, les inscriptions au registre, l'écart de recopie) ;
// POST /fin : la base relevée (chaque table : ses lignes et leur empreinte), l'arrêt doux, un conteneur neuf qui restaure,
// la base relevée de nouveau et comparée ; puis la sortie.

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tuer } from "../outils.mjs";
import { contexte, demarrerConsole, etatBase, evenements, ouvrirBanc } from "./vraie-console.mjs";

const HOTE = process.env.ESSAI_HOTE_POSTE || "host.lima.internal";
const t = contexte();
const b = await ouvrirBanc(t);
const ENV_CLONE = {
  CLONE_URL: `http://${HOTE}:8787`,
  CLONE_JETON: "jeton-de-la-console-du-parcours-e2e-32-caracteres",
  COURRIEL_URL: `http://${HOTE}:8788/courriel/envoyer`,
  // Les adresses que suit le navigateur (sur ce poste), comme playwright.config.ts.
  GOOGLE_COMPTES_URL: "http://127.0.0.1:8788/o/oauth2/v2/auth",
  MICROSOFT_COMPTES_URL: "http://127.0.0.1:8788/common/oauth2/v2.0/authorize",
};
const conteneurs = [];
let c = await demarrerConsole(b, { port: 3000, env: ENV_CLONE });
conteneurs.push(c);
console.log(JSON.stringify({ pret: true, ms: c.pret_ms }));

/** Chaque table de la base : ses lignes et l'empreinte de leur contenu (les tables de Litestream à part). */
function relever() {
  const db = new DatabaseSync(join(b.donnees, "base.db"), { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' ORDER BY name").all().map((l) => l.name);
    const sortie = {};
    for (const nom of tables) {
      const lignes = db.prepare(`SELECT * FROM "${nom}" ORDER BY rowid`).all();
      sortie[nom] = { lignes: lignes.length, empreinte: createHash("sha256").update(JSON.stringify(lignes)).digest("hex").slice(0, 16) };
    }
    return sortie;
  } finally {
    db.close();
  }
}

const tous = (evt) => conteneurs.flatMap((x) => evenements(x, evt));
async function etat() {
  const confirmees = tous("recopie_confirmee");
  return {
    confirmations: confirmees.length,
    confirmation_ms: confirmees.map((x) => x.ms),
    refus: tous("recopie_non_confirmee").map((x) => x.raison),
    inscriptions_au_registre: b.inscriptions,
    recopie: await etatBase(c.port).catch(() => null),
  };
}

/**
 * Un conteneur neuf, le service normal. Sous l'émulation amd64 de ce poste, Node ou Litestream plantent parfois au lancement
 * (lots 2 à 4) : il est retenté, deux fois au plus, et chaque échec est rendu (son code, la fin de son journal).
 */
async function redemarrer() {
  const relances = [];
  for (;;) {
    try {
      c = await demarrerConsole(b, { port: 3000, env: ENV_CLONE });
      conteneurs.push(c);
      return relances;
    } catch (e) {
      const p = b.courant;
      relances.push({ code: p?.exitCode ?? null, signal: p?.signalCode ?? null, journal: p?.journal().slice(-600) ?? "" });
      if (p) tuer(p); // l'amorce et le groupe de Litestream et de Next, qui garderaient le port 3000
      await b.harnais("retirer");
      if (relances.length > 2) throw e;
    }
  }
}

/** Les comptes dont l'adresse suit un motif (LIKE), dans la base du conteneur (lecture seule). */
function compte(motif) {
  const db = new DatabaseSync(join(b.donnees, "base.db"), { readOnly: true });
  try {
    return Number(db.prepare('SELECT COUNT(*) AS n FROM "user" WHERE lower(email) LIKE lower(?)').get(motif).n);
  } finally {
    db.close();
  }
}

/**
 * POST /restaurer?motif=… : la restauration à un instant pris 2 s avant la première inscription au registre (la
 * suppression d'un compte), par le service « restauration » ; puis la console sur la lignée neuve. Le compte supprimé ne doit
 * pas revenir : le service rejoue le registre avant d'écrire la lignée neuve (lot 4), et ferme toutes les sessions (PR 316).
 */
async function restaurerAvantLaSuppression(motif) {
  if (!motif) return { erreur: "motif absent" };
  if (!b.inscriptionsLe.length) return { erreur: "aucune inscription au registre" };
  const quand = b.inscriptionsLe[0] - 2000;
  const avant = compte(motif);
  c.kill("SIGTERM");
  await c.fini;
  await b.harnais("retirer");
  const ouverte = await b.harnais(`restaurer?quand=${quand}`);
  const t0 = Date.now();
  const s = await demarrerConsole(b, { service: "restauration", attendre: false });
  conteneurs.push(s);
  const fin = await s.fini;
  const service = { code: fin.code, ms: Date.now() - t0, lignee: ouverte.cible, finie: evenements(s, "amorce_restauration_finie")[0] ?? null, sessions: evenements(s, "amorce_restauration_sessions")[0] ?? null };
  if (fin.code !== 0) return { service, journal: s.journal().slice(-2000) };
  await b.harnais("terminer");
  const relances = await redemarrer();
  const apres = compte(motif);
  // Le verdict : le service a rejoué au moins un effacement, et le compte n'est pas revenu.
  const ok = (service.finie?.effacees ?? 0) >= 1 && apres === 0;
  return { ok, avant, apres, service, relances };
}

const controle = createServer(async (req, res) => {
  const repondre = (statut, corps) => {
    res.writeHead(statut, { "content-type": "application/json" });
    res.end(JSON.stringify(corps));
  };
  try {
    if (req.url === "/etat") return repondre(200, await etat());
    if (req.url.startsWith("/restaurer?") && req.method === "POST") {
      const r = await restaurerAvantLaSuppression(new URL(req.url, "http://controle").searchParams.get("motif") ?? "");
      return repondre(r.ok ? 200 : 409, r);
    }
    if (req.url === "/fin" && req.method === "POST") {
      const avant = await etat();
      const releve1 = relever();
      const t0 = Date.now();
      c.kill("SIGTERM");
      const fin = await c.fini;
      const arret = { code: fin.code, ms: Date.now() - t0, derniere_recopie: c.journal().includes("litestream shut down") };
      await b.harnais("retirer");
      const relances = await redemarrer();
      const releve2 = relever();
      const ecarts = Object.keys({ ...releve1, ...releve2 }).filter((k) => JSON.stringify(releve1[k]) !== JSON.stringify(releve2[k]));
      const restauration = evenements(c, "amorce_restauration")[0] ?? null;
      c.kill("SIGTERM");
      await c.fini;
      // Le verdict : rien de perdu à la reprise, un arrêt doux avec sa dernière recopie, aucune confirmation refusée.
      const verdict = ecarts.length === 0 && arret.code === 0 && arret.derniere_recopie && avant.refus.length === 0;
      process.exitCode = verdict ? 0 : 1;
      repondre(verdict ? 200 : 409, { ok: verdict, ...avant, arret, relances, redemarrage_ms: c.pret_ms, restauration, tables: Object.keys(releve1).length, lignes: Object.values(releve1).reduce((n, x) => n + x.lignes, 0), ecarts });
      // Les journaux des conteneurs, pour lire un échec (des comptes fabriqués, aucun secret de production).
      for (const [i, x] of conteneurs.entries()) console.log(`--- conteneur ${i + 1} ---\n${x.journal()}`);
      setTimeout(() => t.fermer().then(() => process.exit(process.exitCode ?? 0)), 200);
      return;
    }
    repondre(404, {});
  } catch (e) {
    repondre(500, { erreur: String(e?.message ?? e), journal: c?.journal().slice(-3000) });
  }
});
controle.listen(3399, "0.0.0.0");
