// La fausse console des essais de l'amorce : lancée comme server.js (par l'amorce, ou par Litestream sous -exec), elle
// écrit dans la vraie base par le vrai src/lib/donnees/sqlite.ts (les réglages de l'option B), et dit ce qu'elle a reçu.
// Sous SIGTERM, comme Next 16 (next/dist/server/lib/start-server.js) : plus de nouvelle connexion, les requêtes en
// cours finissent, puis la sortie avec le code 143.
//
//   GET  /api/sante                  200
//   POST /ecrire?texte=…&attente=ms  attend, écrit une ligne, rend le nombre de lignes
//   GET  /lignes                     les lignes, dans l'ordre
//   GET  /env                        ce que l'amorce lui a passé (sans valeur sensible)
//   GET  /reglages                   les réglages de SQLite sur sa connexion
//   GET  /ecart                      l'écart de recopie, par le vrai calcul de /api/sante (src/lib/donnees/recopie.ts)

import { createServer } from "node:http";
import { etatRecopie } from "../../src/lib/donnees/recopie.ts";
import { baseSqlite } from "../../src/lib/donnees/sqlite.ts";

const env = process.env;
const base = env.CONSOLE_BASE ? baseSqlite(env.CONSOLE_BASE) : null;
if (base) await base.executer("CREATE TABLE IF NOT EXISTS essai (id INTEGER PRIMARY KEY AUTOINCREMENT, texte TEXT NOT NULL)");

const serveur = createServer(async (req, res) => {
  const url = new URL(req.url, "http://console");
  const json = (statut, corps) => {
    res.writeHead(statut, { "content-type": "application/json" });
    res.end(JSON.stringify(corps));
  };
  try {
    if (url.pathname === "/api/sante") return json(200, { ok: true, pid: process.pid });
    if (url.pathname === "/ecrire" && req.method === "POST") {
      const attente = Number(url.searchParams.get("attente") ?? 0);
      if (attente) await new Promise((ok) => setTimeout(ok, attente));
      await base.ecrire("INSERT INTO essai (texte) VALUES (?)", url.searchParams.get("texte") ?? "");
      return json(200, { n: (await base.un("SELECT COUNT(*) AS n FROM essai")).n });
    }
    if (url.pathname === "/lignes") return json(200, { lignes: (await base.tous("SELECT texte FROM essai ORDER BY id")).map((l) => l.texte) });
    if (url.pathname === "/env")
      return json(200, {
        pid: process.pid,
        argv: process.argv.slice(1),
        MEGGA_RECOPIE: env.MEGGA_RECOPIE ?? null,
        CONSOLE_BASE: env.CONSOLE_BASE ?? null,
        MEGGA_LITESTREAM_SOCKET: env.MEGGA_LITESTREAM_SOCKET ?? null,
        MEGGA_RESTAURATION_S: env.MEGGA_RESTAURATION_S ?? null,
        ESSAI_MARQUE: env.ESSAI_MARQUE ?? null,
        neon: Boolean(env.DATABASE_URL_NEON || env.CONSOLE_BASE_URL),
      });
    if (url.pathname === "/ecart") return json(200, await etatRecopie());
    if (url.pathname === "/reglages") {
      const lire = async (p) => Object.values(await base.un(`PRAGMA ${p}`))[0];
      return json(200, Object.fromEntries(await Promise.all(["journal_mode", "busy_timeout", "synchronous", "secure_delete", "wal_autocheckpoint"].map(async (p) => [p, await lire(p)]))));
    }
    json(404, {});
  } catch (e) {
    json(500, { erreur: String(e?.message ?? e) });
  }
});

let fin = false;
process.on("SIGTERM", () => {
  if (fin) return;
  fin = true;
  serveur.close(() => process.exit(143));
  serveur.closeIdleConnections();
});

serveur.listen(Number(env.PORT ?? 3000), "127.0.0.1");
