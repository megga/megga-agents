import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { empreinte, personneDuCompte, rejouerRegistre } from "../amorce/compte.mjs";
import { SUPERADMIN } from "@/lib/admin/droits";
import { exigerRecopie } from "@/lib/admin/recopie";
import { Refus } from "@/lib/agents";
import { effacerCompte } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { RecopieNonConfirmee, RegistreInjoignable } from "@/lib/donnees/recopie";
import { baseEssai, compte } from "./admin/aides";

// La suppression d'un compte sous l'option B (phase 6 de la base, lot 4) : D6, la demande au registre d'effacements de
// l'objet AVANT l'effacement (rien sans lui), puis D3, l'effacement confirmé par la recopie. Hors de l'option B, rien ne
// change. Sur le moteur des essais (SQLite, ou Postgres avec CONSOLE_ESSAI_MOTEUR).

let db: Base;
const dossiers: string[] = [];
const serveurs: Server[] = [];

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-des-essais-de-la-console-assez-long");
  db = await baseEssai();
  await compte(db, { id: "ondine", courriel: "ondine@exemple.fr" });
  await compte(db, { id: "paul", courriel: "paul@exemple.ch" });
  for (const u of ["ondine", "paul"]) {
    await db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", u, `t_${u}12345678`);
    await db.ecrire("INSERT INTO compte_connexion (utilisateur, derniere) VALUES (?, 'x')", u);
  }
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  const ouverts = serveurs.splice(0);
  for (const s of ouverts) s.closeAllConnections?.();
  await Promise.all(ouverts.map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

const existe = async (id: string) => Boolean(await db.un('SELECT 1 AS n FROM "user" WHERE id = ?', id));
const lignesDe = async (id: string) =>
  Number((await db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM clone_compte WHERE utilisateur = ?", id))?.n) +
  Number((await db.un<{ n: unknown }>("SELECT COUNT(*) AS n FROM compte_connexion WHERE utilisateur = ?", id))?.n);

/** Le faux registre de l'objet : il note si le compte existait encore quand la demande est arrivée. */
async function registre(statut: number): Promise<{ url: string; vus: { personne: unknown; compteEncore: boolean }[] }> {
  const vus: { personne: unknown; compteEncore: boolean }[] = [];
  const s = createServer((req, res) => {
    let t = "";
    req.on("data", (m) => (t += String(m)));
    req.on("end", () => {
      void existe("ondine").then((compteEncore) => {
        vus.push({ personne: JSON.parse(t || "{}").personne, compteEncore });
        res.writeHead(statut).end();
      });
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  serveurs.push(s);
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, vus };
}

/** La fausse socket de Litestream : elle note si le compte était déjà effacé quand la confirmation a été demandée. */
async function socket(recopie: number): Promise<{ chemin: string; vus: boolean[] }> {
  const d = mkdtempSync(join(tmpdir(), "console-effacement-"));
  dossiers.push(d);
  const chemin = join(d, "ls.sock");
  const vus: boolean[] = [];
  const s = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      void existe("ondine").then((encore) => {
        vus.push(!encore);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "synced", txid: 7, replicated_txid: recopie }));
      });
    });
  });
  await new Promise<void>((ok) => s.listen(chemin, ok));
  serveurs.push(s);
  return { chemin, vus };
}

function optionB(registreUrl: string, sock: string) {
  vi.stubEnv("MEGGA_RECOPIE", "1");
  vi.stubEnv("CONSOLE_BASE", "/data/base.db");
  vi.stubEnv("MEGGA_EFFACEMENTS_URL", registreUrl);
  vi.stubEnv("MEGGA_LITESTREAM_SOCKET", sock);
}

describe("effacerCompte", () => {
  it("hors de l'option B : le compte et ses lignes partent, l'autre compte reste, sans registre ni recopie", async () => {
    await effacerCompte(db, "ondine");
    expect([await existe("ondine"), await lignesDe("ondine")]).toEqual([false, 0]);
    expect([await existe("paul"), await lignesDe("paul")]).toEqual([true, 2]);
  });

  it("sous l'option B : le registre d'abord (le compte encore là), puis l'effacement, puis la confirmation (le compte parti)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await registre(200);
    const s = await socket(7);
    optionB(r.url, s.chemin);
    await effacerCompte(db, "ondine");
    expect(r.vus).toEqual([{ personne: "compte:ondine", compteEncore: true }]);
    expect(s.vus).toEqual([true]);
    expect(await existe("ondine")).toBe(false);
    expect(await existe("paul")).toBe(true);
  });

  it("le registre refuse (un autre bail, l'objet injoignable) : rien n'est effacé", async () => {
    const r = await registre(403);
    const s = await socket(7);
    optionB(r.url, s.chemin);
    await expect(effacerCompte(db, "ondine")).rejects.toThrow(RegistreInjoignable);
    expect([await existe("ondine"), await lignesDe("ondine")]).toEqual([true, 2]);
    expect(s.vus).toEqual([]);
  });

  it("la purge des comptes pas finis : le registre seul, jamais la recopie (une page d'entrée n'attend pas R2)", async () => {
    const r = await registre(200);
    const s = await socket(6);
    optionB(r.url, s.chemin);
    await effacerCompte(db, "ondine", { purge: true });
    expect(r.vus).toEqual([{ personne: "compte:ondine", compteEncore: true }]);
    expect(s.vus).toEqual([]);
    expect(await existe("ondine")).toBe(false);
  });

  it("la recopie ne confirme pas : l'effacement est fait ici, mais pas acquitté (le registre le rejouera)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await registre(200);
    const s = await socket(6);
    optionB(r.url, s.chemin);
    await expect(effacerCompte(db, "ondine")).rejects.toThrow(RecopieNonConfirmee);
    expect(await existe("ondine")).toBe(false);
  });
});

// Point 3 de la section 7 du lot 4 (décidé par Julien le 01.12.2026) : un compte supprimé ne laisse plus aucune ligne qui
// porte son identifiant ou ses données, par le chemin en ligne comme par le rejeu du registre (amorce/compte.mjs, une seule
// liste). Chaque table de la console reçoit une ligne pour chacun des deux comptes ; puis toute la base est relue.
describe("ce qu'un compte supprimé laisse : rien", () => {
  const ONDINE = "ondine7Qx2pW9tK4mZ";
  const PAUL = "paul3Hs8vB1nR6cY0";
  const QUAND = "2026-12-01T10:00:00.000Z";

  /** Une ligne par table de la console qui peut nommer le compte, ses agents ou son clone ; `marque` est dans chacune. */
  async function remplir(b: Base, id: string, marque: string, membre: { ajoutePar: string | null }): Promise<void> {
    const ecrire = (sql: string, ...p: unknown[]) => b.ecrire(sql, ...(p as never[]));
    await compte(b, { id, courriel: `${marque}@exemple.fr`, nom: marque });
    await ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)', `s-${marque}`, "2026-12-30T10:00:00.000Z", `jeton-${marque}`, QUAND, QUAND, id);
    await ecrire('INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)', `a-${marque}`, `google-${marque}`, "google", id, QUAND, QUAND);
    await ecrire('INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId") VALUES (?, ?, ?, ?)', `tf-${marque}`, "secret", "codes", id);
    await ecrire('INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      `pk-${marque}`, `clé de ${marque}`, "cle", id, `cred-${marque}`, 0, "singleDevice", false, QUAND);
    await ecrire("INSERT INTO compte_connexion (utilisateur, derniere) VALUES (?, ?)", id, QUAND);
    await ecrire("INSERT INTO compte_photo (utilisateur, type, donnees, version, modifiee_le) VALUES (?, ?, ?, ?, ?)", id, "image/webp", `photo-${marque}`, "v1", QUAND);
    await ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', ?)", id, `t_${marque}`, QUAND);
    await ecrire("INSERT INTO clone_support (utilisateur, identifiant, cree_le) VALUES (?, ?, ?)", id, `MG-${marque}`, QUAND);
    await ecrire("INSERT INTO compte_fournisseur (utilisateur, fournisseur, adresse, garantie, lie_le) VALUES (?, 'google', ?, 1, ?)", id, `${marque}@gmail.com`, QUAND);
    await ecrire("INSERT INTO compte_accord (utilisateur, accord, version, donne_le) VALUES (?, 'conditions', '2026-12-01', ?)", id, QUAND);
    // Les tables que le point 3 ajoute.
    await ecrire("INSERT INTO clone_adresse (utilisateur, session, commence_le, nouvelle) VALUES (?, ?, ?, ?)", id, `s-${marque}`, QUAND, `${marque}.nouvelle@exemple.fr`);
    await ecrire("INSERT INTO clone_activite_attente (id, utilisateur, corps, cree_le) VALUES (?, ?, ?, ?)", `act-${marque}`, id, JSON.stringify({ titulaire: `t_${marque}`, ville: "Lausanne" }), QUAND);
    await ecrire("INSERT INTO clone_appareil (utilisateur, empreinte, vu_le) VALUES (?, ?, ?)", id, `appareil-${marque}`, QUAND);
    for (const n of [1, 2]) {
      await ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES (?, ?, ?, ?, ?)", `agent-${marque}-${n}`, id, `Alix-${marque}`, "assistant", QUAND);
      await ecrire("INSERT INTO usage_agent (agent, jour, messages) VALUES (?, '2026-12-01', 3)", `agent-${marque}-${n}`);
    }
    await ecrire("INSERT INTO admin_membre (utilisateur, role, externe, perimetre, fin_acces, ajoute_par, ajoute_le) VALUES (?, ?, 0, NULL, NULL, ?, ?)", id, SUPERADMIN, membre.ajoutePar, QUAND);
    await ecrire("INSERT INTO admin_clone_relance (titulaire, demande_par, demande_le) VALUES (?, 'membre-de-l-equipe', ?)", `t_${marque}`, QUAND);
    // Une page d'accord de WooCommerce en cours (lib/clone-accord.ts) : son titulaire seul le relie au compte.
    await ecrire("INSERT INTO clone_accord_cle (empreinte, titulaire, expire_le) VALUES (?, ?, ?)", `empreinte-${marque}`, `t_${marque}`, QUAND);
    // Les jetons en cours de Better Auth qui le nomment (lus dans Better Auth 1.7.25), et ses codes par e-mail.
    const jeton = (identifier: string, value: string) =>
      ecrire('INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)', `v-${identifier}`, identifier, value, "2026-12-30T10:00:00.000Z", QUAND, QUAND);
    await jeton(`trust-device-${marque}`, id);
    await jeton(`2fa-${marque}`, id);
    await jeton(`2fa-attempts-2fa-${marque}`, "2");
    await jeton(`reset-password:${marque}`, id);
    await jeton(`defi-cle-${marque}`, JSON.stringify({ type: "registration", expectedChallenge: "x", userData: { id, name: `${marque}@exemple.fr` } }));
    await jeton(`etat-${marque}`, JSON.stringify({ codeVerifier: "x", link: { email: `${marque}@exemple.fr`, userId: id } }));
    await ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, 'e', ?, 0)", `preuve:${id}:${marque}@exemple.fr`, QUAND);
    await ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, 'e', ?, 0)", `nouvelle:${id}:${marque}.nouvelle@exemple.fr`, QUAND);
  }

  /** Toutes les tables de la base, sous chaque moteur. */
  const toutesLesTables = async (b: Base) =>
    (b.dialecte === "postgres"
      ? await b.tous<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'")
      : await b.tous<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'")
    ).map((t) => t.name);

  /** Les lignes de toute la base où `texte` paraît, sans tenir compte de la casse : « table : ligne ». */
  async function ouParait(b: Base, texte: string): Promise<string[]> {
    const trouvees: string[] = [];
    for (const t of await toutesLesTables(b))
      for (const l of await b.tous(`SELECT * FROM "${t}"`)) {
        const ligne = JSON.stringify(l, (_, v: unknown) => (typeof v === "bigint" ? String(v) : v));
        if (ligne.toLowerCase().includes(texte.toLowerCase())) trouvees.push(`${t} : ${ligne}`);
      }
    return trouvees.sort();
  }

  beforeEach(async () => {
    db = await baseEssai();
    await remplir(db, PAUL, "paul", { ajoutePar: null });
    await remplir(db, ONDINE, "ondine", { ajoutePar: PAUL });
  });

  it("par la suppression en ligne : plus une ligne ne porte son identifiant, son adresse ni ses données ; l'autre compte garde tout", async () => {
    const paul = await ouParait(db, "paul");
    expect(paul.length).toBeGreaterThanOrEqual(28);
    expect((await ouParait(db, "ondine")).length).toBeGreaterThanOrEqual(28);
    await effacerCompte(db, ONDINE);
    expect(await ouParait(db, "ondine")).toEqual([]);
    // Paul garde chaque ligne, sa ligne de l'équipe comprise, et la ligne d'Ondine qui le nommait est partie avec elle.
    expect(await ouParait(db, "paul")).toEqual(paul.filter((l) => !l.toLowerCase().includes("ondine")));
  });

  it("par le rejeu du registre (amorce/compte.mjs), la même fonction : les mêmes lignes partent", async () => {
    const cle = "c3".repeat(32);
    const registre = { cle, entrees: [{ e: empreinte(cle, personneDuCompte(ONDINE)), quand: 1 }] };
    const r = await db.transaction((tx) => rejouerRegistre(tx, registre));
    expect(r.effacees).toBe(1);
    expect(r.lignes).toBeGreaterThanOrEqual(26);
    expect(await ouParait(db, "ondine")).toEqual([]);
    expect((await db.transaction((tx) => rejouerRegistre(tx, registre))).effacees).toBe(0);
  });

  it("l'équipe : sa propre ligne part, et elle seule ; le membre qu'il a ajouté reste membre, avec son rôle", async () => {
    // Paul ajouté à l'équipe par Ondine : la trace de qui l'a ajouté reste (une ligne de l'équipe, pas une ligne d'Ondine).
    await db.ecrire("UPDATE admin_membre SET ajoute_par = ? WHERE utilisateur = ?", ONDINE, PAUL);
    await db.ecrire("UPDATE admin_membre SET ajoute_par = NULL WHERE utilisateur = ?", ONDINE);
    await effacerCompte(db, ONDINE);
    expect(await db.tous("SELECT utilisateur, role, ajoute_par FROM admin_membre ORDER BY utilisateur")).toEqual([{ utilisateur: PAUL, role: SUPERADMIN, ajoute_par: ONDINE }]);
    // Plus de superadmin fantôme : sans son compte, sa ligne comptait encore parmi les superadmins (membres.ts, autresSuperadmins).
    expect(await db.tous('SELECT m.utilisateur FROM admin_membre m LEFT JOIN "user" u ON u.id = m.utilisateur WHERE u.id IS NULL')).toEqual([]);
  });

  it("un identifiant qui en prolonge un autre, ou qui ne diffère que par la casse, n'est jamais pris pour lui", async () => {
    const voisins = [`${ONDINE}x`, ONDINE.toUpperCase()];
    for (const v of voisins) {
      await db.ecrire('INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)', `v-${v}`, `trust-device-${v}`, v, QUAND, QUAND, QUAND);
      await db.ecrire('INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)', `vj-${v}`, `etat-${v}`, JSON.stringify({ link: { userId: v } }), QUAND, QUAND, QUAND);
      await db.ecrire("INSERT INTO clone_code (courriel, empreinte, expire_le, essais) VALUES (?, 'e', ?, 0)", `preuve:${v}:voisin@exemple.fr`, QUAND);
    }
    await effacerCompte(db, ONDINE);
    expect((await db.tous<{ id: string }>("SELECT id FROM verification WHERE id LIKE 'v%-ondine7%' OR id LIKE 'v%-ONDINE7%'")).map((l) => l.id).sort()).toEqual(
      voisins.flatMap((v) => [`v-${v}`, `vj-${v}`]).sort(),
    );
    expect((await db.tous<{ courriel: string }>("SELECT courriel FROM clone_code WHERE courriel LIKE 'preuve:%voisin%'")).length).toBe(2);
  });
});

describe("exigerRecopie : les gestes de l'administration", () => {
  it("hors de l'option B : rien", async () => {
    await expect(exigerRecopie()).resolves.toBeUndefined();
  });

  it("une recopie qui ne confirme pas : un Refus 503, que les routes de l'admin rendent tel quel", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await socket(6);
    optionB("http://127.0.0.1:9", s.chemin);
    const e = await exigerRecopie().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Refus);
    expect((e as Refus).statut).toBe(503);
  });
});
