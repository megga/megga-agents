// La mesure de la migration de la console (phase 6, lot 6) : la durée de chaque étape et le nombre de requêtes envoyées à
// Postgres, sur une base de la taille de celle de Neon (44 lignes mesurées le 30.11.2026, une photo de 82 Ko), puis sur une
// base cent fois plus grosse en lignes. Contre un Postgres local (CONSOLE_BASE_ESSAI_URL), jamais Neon. Depuis console/ :
//
//   node --conditions=react-server --disable-warning=ExperimentalWarning --import ./scripts/chargeur.mjs migration/essais/mesure.ts
//
// Le nombre de requêtes donne le coût de la latence de Neon, que la mesure locale n'a pas : la durée sur Neon, estimée, est
// celle mesurée ici plus le nombre de requêtes fois l'aller et retour entre le conteneur et Neon.

import { randomBytes } from "node:crypto";
import { statSync } from "node:fs";
import pg from "pg";
import { basePostgres } from "@/lib/donnees/postgres";
import { copier, revenir, verifier } from "../migration";
import { creerParLeCodeSur, dossierTemporaire, nouvelleBaseNeon } from "./aides";

let requetes = 0;
const query = pg.Client.prototype.query;
pg.Client.prototype.query = function (this: pg.Client, ...a: unknown[]) {
  requetes++;
  return (query as (...x: unknown[]) => unknown).apply(this, a);
} as typeof query;

const QUAND = "2026-11-30T10:00:00.000Z";

/** Une base de la console aux lignes données ; `photos` de 82 Ko (la taille mesurée chez Neon). */
type Taille = { comptes: number; sessionsParCompte: number; journal: number; photos: number; usage: number };

async function semer(url: string, { comptes, sessionsParCompte, journal, photos, usage }: Taille): Promise<void> {
  const b = basePostgres(url);
  await creerParLeCodeSur(b);
  await b.transaction(async (tx) => {
    for (let i = 0; i < comptes; i++) {
      const u = `u${i}`;
      await tx.ecrire(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "twoFactorEnabled") VALUES (?, ?, ?, ?, ?, ?, ?)`,
        u, `Personne ${i}`, `p${i}@exemple.fr`, i % 2 === 0, QUAND, QUAND, i % 3 === 0);
      await tx.ecrire(`INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?)`,
        `a${i}`, u, "credential", u, `scrypt:${randomBytes(32).toString("hex")}`, QUAND, QUAND);
      await tx.ecrire("INSERT INTO compte_connexion (utilisateur, derniere) VALUES (?, ?)", u, QUAND);
      for (let j = 0; j < sessionsParCompte; j++) {
        await tx.ecrire(`INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "forteLe", "codeAttendu") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          `s${i}-${j}`, "2026-12-30T10:00:00.000Z", randomBytes(16).toString("hex"), QUAND, QUAND, u, j % 2 ? QUAND : null, j % 2 === 0);
      }
    }
    for (let i = 0; i < photos; i++) {
      await tx.ecrire("INSERT INTO compte_photo (utilisateur, type, donnees, version, modifiee_le) VALUES (?, ?, ?, ?, ?)", `u${i}`, "image/webp", randomBytes(61_500).toString("base64"), "v1", QUAND);
    }
    for (let i = 0; i < usage; i++) await tx.ecrire("INSERT INTO usage_agent (agent, jour, messages) VALUES (?, ?, ?)", `agent-${i % 50}`, `jour-${i}`, i);
  });
  for (let i = 0; i < journal; i++) {
    await b.ecrire("INSERT INTO admin_journal (quand, action, resultat, detail) VALUES (?, ?, ?, ?)", QUAND, "essai.mesure", "ok", JSON.stringify({ i }));
  }
  await b.fermer();
}

async function mesurer(nom: string, taille: Taille): Promise<Record<string, unknown>> {
  const neon = await nouvelleBaseNeon();
  const d = dossierTemporaire();
  try {
    await semer(neon.url, taille);
    await neon.retirer();
    const chemin = d.chemin("base.db");
    const etape = async <T>(f: () => Promise<T>) => {
      requetes = 0;
      const t = performance.now();
      const r = await f();
      return { r, s: Math.round(performance.now() - t) / 1000, requetes };
    };
    const c = await etape(() => copier({ neon: neon.url, chemin }));
    const v = await etape(() => verifier({ neon: neon.url, chemin, neonAttendu: c.r.neon, attendu: c.r.attendu, touchees: c.r.touchees }));
    await neon.rendre();
    const r = await etape(() => revenir({ neon: neon.url, chemin }));
    return {
      base: nom, lignes: c.r.lignes, sqlite_mo: Math.round(statSync(chemin).size / 10_000) / 100,
      copie: { s: c.s, requetes: c.requetes, ecarts: c.r.ecarts, comparees: c.r.comparees, durees: c.r.durees },
      verification: { s: v.s, requetes: v.requetes, ecarts: v.r.ecarts, comparees: v.r.comparees },
      retour: { s: r.s, requetes: r.requetes, ecarts: r.r.ecarts, comparees: r.r.comparees, durees: r.r.durees },
    };
  } finally {
    d.effacer();
    await neon.fermer();
  }
}

if (!process.env.CONSOLE_BASE_ESSAI_URL) throw new Error("CONSOLE_BASE_ESSAI_URL absente : un Postgres local, jamais Neon");
const sortie = {
  quand: new Date().toISOString(),
  node: process.version,
  postgres: await (async () => {
    const c = new pg.Client({ connectionString: process.env.CONSOLE_BASE_ESSAI_URL });
    await c.connect();
    const v = (await c.query("SHOW server_version")).rows[0].server_version as string;
    await c.end();
    return v;
  })(),
  // La taille de Neon : 4 comptes, 3 sessions, 1 photo, 7 lignes au journal (avec les 5 rôles et le semis : une trentaine de lignes).
  mesures: [
    await mesurer("taille de Neon", { comptes: 4, sessionsParCompte: 1, journal: 7, photos: 1, usage: 0 }),
    await mesurer("cent fois plus de lignes", { comptes: 400, sessionsParCompte: 3, journal: 700, photos: 100, usage: 2_000 }),
  ],
};
console.log(JSON.stringify(sortie, null, 1));
