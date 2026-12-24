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
// Et pour le lot 4 (les écritures de sécurité confirmées, le registre d'effacements), par le vrai code de la console :
//   POST /ecrire-confirme?texte=…    écrit une ligne, puis la confirme par la recopie (confirmer) : 200, ou 503
//   POST /compte?id=…                un compte, une ligne dans chacune des tables qu'efface la suppression d'un compte
//   GET  /compte?id=…                le nombre de ses lignes, toutes ces tables comprises (et ses jetons : jetons)
//   POST /effacer-compte?id=…        comme effacerCompte : le registre d'abord, l'effacement partagé, la confirmation
//   GET  /comptes                    les comptes, dans l'ordre

import { createServer } from "node:http";
import "../../scripts/chargeur.mjs";
import { effacerUnCompte, LIGNES_DU_COMPTE } from "../compte.mjs";

// Chargés après le chargeur : sqlite.ts importe un fichier voisin sans extension, comme toute la console.
const { confirmer, etatRecopie, inscrireEffacement } = await import("../../src/lib/donnees/recopie.ts");
const { baseSqlite } = await import("../../src/lib/donnees/sqlite.ts");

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
    if (url.pathname === "/ecrire-confirme" && req.method === "POST") {
      await base.ecrire("INSERT INTO essai (texte) VALUES (?)", url.searchParams.get("texte") ?? "");
      try {
        return json(200, await confirmer());
      } catch (e) {
        return json(503, { raison: String(e?.message ?? e) });
      }
    }
    if (url.pathname === "/compte" && req.method === "POST") {
      const id = url.searchParams.get("id") ?? "";
      for (const [table, colonne] of LIGNES_DU_COMPTE) {
        // L'id d'un agent et le titulaire d'un clone : les lignes par le compte (compte.mjs, LIGNES_PAR_LE_COMPTE) passent par eux.
        const plus = table === "agent" ? ', "id" TEXT' : table === "clone_compte" ? ', "titulaire" TEXT' : "";
        await base.executer(`CREATE TABLE IF NOT EXISTS "${table}" ("${colonne}" TEXT, donnee TEXT${plus})`);
        await base.ecrire(`INSERT INTO "${table}" ("${colonne}", donnee) VALUES (?, ?)`, id, `${id}-${table}`);
      }
      // Les tables des lignes par le compte, comme dans la console : l'effacement en ligne les parcourt toutes.
      for (const t of ['usage_agent (agent TEXT, jour TEXT)', 'admin_clone_relance (titulaire TEXT)', 'clone_accord_cle (titulaire TEXT)', 'clone_code (courriel TEXT, empreinte TEXT)'])
        await base.executer(`CREATE TABLE IF NOT EXISTS ${t}`);
      // Un jeton en cours de Better Auth (un défi de double authentification) : il part avec le compte, et à une restauration.
      await base.executer("CREATE TABLE IF NOT EXISTS verification (id TEXT, identifier TEXT, value TEXT)");
      await base.ecrire("INSERT INTO verification (id, identifier, value) VALUES (?, ?, ?)", `v-${id}`, `defi-${id}`, id);
      return json(200, { id });
    }
    if (url.pathname === "/compte") {
      let n = 0;
      for (const [table, colonne] of LIGNES_DU_COMPTE) n += Number((await base.un(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${colonne}" = ?`, url.searchParams.get("id") ?? "")).n);
      const jetons = Number((await base.un("SELECT COUNT(*) AS n FROM verification WHERE value = ?", url.searchParams.get("id") ?? "").catch(() => ({ n: 0 })))?.n ?? 0);
      return json(200, { lignes: n, jetons });
    }
    if (url.pathname === "/effacer-compte" && req.method === "POST") {
      const id = url.searchParams.get("id") ?? "";
      try {
        await inscrireEffacement(id);
        await base.transaction((tx) => effacerUnCompte(tx, id));
        await confirmer();
        return json(200, { id });
      } catch (e) {
        return json(503, { raison: String(e?.constructor?.name ?? "erreur") });
      }
    }
    if (url.pathname === "/comptes") return json(200, { comptes: (await base.tous('SELECT id FROM "user" ORDER BY id')).map((l) => l.id) });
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
