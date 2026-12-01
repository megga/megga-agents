// Une base « Neon » d'essai pour les essais de l'amorce (phase 6, lot 3), sur un Postgres local ou celui de l'intégration
// continue (CONSOLE_BASE_ESSAI_URL), jamais Neon : les essais écrivent et effacent. Créée par le code de la console (les
// aides du lot 6), avec quelques lignes ; mise en lecture seule et rendue à l'écriture comme chez Neon (ADR-018) ;
// supprimée à la fin. Une commande, lancée sous le chargeur, depuis console/ :
//
//   node --conditions=react-server --import ./scripts/chargeur.mjs amorce/test/neon-essai.ts creer
//   … neon-essai.ts retirer|rendre|compter|fermer '<la sortie de creer>'
//
// creer rend {url, base, role} sur sa sortie (l'adresse d'un rôle d'essai, sur un serveur d'essai).
import pg from "pg";
import { creerParLeCodeSur, nouvelleBaseNeon, SERVEUR } from "../../migration/essais/aides";
import { basePostgres } from "@/lib/donnees/postgres";

type Neon = { url: string; base: string; role: string };

async function sur(url: string, sql: string, params: unknown[] = []): Promise<pg.QueryResult> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("SET default_transaction_read_only = off");
    return await c.query(sql, params);
  } finally {
    await c.end();
  }
}

const [action, texte] = process.argv.slice(2);
if (!SERVEUR) throw new Error("CONSOLE_BASE_ESSAI_URL absente");
if (action === "creer") {
  const n = await nouvelleBaseNeon();
  const b = basePostgres(n.url);
  try {
    await creerParLeCodeSur(b);
  } finally {
    await b.fermer();
  }
  for (let i = 0; i < 3; i++) {
    await sur(n.url, "INSERT INTO agent (id, utilisateur, prenom, metier, couleur, yeux, epingle, cree_le) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [
      `a${i}`, "u0", ["Alix", "Zéphyr", "Ondine"][i], "assistant", i, 1, 0, "2026-11-30T20:00:00.000Z",
    ]);
  }
  await sur(n.url, "INSERT INTO admin_journal (quand, qui, courriel, action, cible, resultat, detail) VALUES ($1, NULL, NULL, $2, $3, $4, NULL)", [
    "2026-11-30T20:00:00.000Z", "essai.lot3", "console", "ok",
  ]);
  console.log(JSON.stringify({ url: n.url, base: n.base, role: n.role }));
} else {
  const n = JSON.parse(texte ?? "{}") as Neon;
  if (action === "retirer") {
    await sur(n.url, `ALTER DATABASE ${n.base} SET default_transaction_read_only = on`);
    await sur(n.url, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend'");
  } else if (action === "rendre") await sur(n.url, `ALTER DATABASE ${n.base} RESET default_transaction_read_only`);
  else if (action === "compter") {
    const r = await sur(n.url, "SELECT (SELECT COUNT(*) FROM agent)::int AS agents, (SELECT COUNT(*) FROM admin_journal)::int AS journal");
    console.log(JSON.stringify(r.rows[0]));
  } else if (action === "fermer") {
    await sur(SERVEUR, `DROP DATABASE IF EXISTS ${n.base} WITH (FORCE)`);
    await sur(SERVEUR, `DROP ROLE IF EXISTS ${n.role}`);
  } else throw new Error("action : creer, retirer, rendre, compter ou fermer");
}
