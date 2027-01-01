// L'instance d'une entreprise (plan 26.E, section 5) : ce qu'elle refuse d'elle-même, sa clé, sa rotation, sa fin.

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { Magasin } from "../../entreprises/src/entreprise/magasin";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../../entreprises/src/entreprise/schema";
import INSTANCE from "../../entreprises/src/entreprise/instance.ts?raw";
import type { Env } from "../../entreprises/src/env";
import { clesDeZone, Coffre } from "../../src/titulaire/chiffrement";
import { CONFIG, creee, dansInstance, environnement, HEURE, instance, neuf } from "./outils";
import { aRepondre, cle, equipe } from "./equipe";
import { ENTREPRISES_ESSAI } from "./reglages";

const EMISSION = { portee: "site", secret: "s", plancher: 0, actives: [], maintenant: HEURE };

/**
 * Le magasin d'une instance, ouvert dans l'essai sur une copie de ses réglages et de sa configuration : on n'entre pas dans
 * l'instance d'un Worker joint.
 */
async function magasin(e: Env, id: string, plus: Partial<Env> = {}) {
  const reglages = new Map((await dansInstance(e, id, "SELECT cle, valeur FROM reglages")).map((l) => [l.cle as string, l.valeur as string]));
  const config = await dansInstance(e, id, "SELECT version, contenu_c FROM config");
  const exec = (q: string, ...p: string[]) => ({
    toArray: () => {
      if (q.startsWith("SELECT valeur")) return reglages.has(p[0]) ? [{ valeur: reglages.get(p[0]) }] : [];
      if (q.startsWith("SELECT version, contenu_c")) return config;
      reglages.set(p[0], p[1]);
      return [];
    },
  });
  return { m: new Magasin({ storage: { sql: { exec } } } as unknown as DurableObjectState, { ...e, ...plus }), reglages };
}

describe("une instance sans marque « prête »", () => {
  it("refuse tout, et n'écrit rien", async () => {
    const e = await environnement();
    const id = neuf("vide");
    const i = await instance(e, id);
    expect(await i.etat()).toEqual({ prete: false, coupee: true });
    const refus = { refus: "pas_prete" };
    expect([await i.configurer({ config: CONFIG, maintenant: HEURE }), await i.couper(), await i.relancer(), await i.emettreRecu(EMISSION), await i.emettreEmis({ secret: "s", cle: "c", maintenant: HEURE }), await i.emise(1), await i.retirer({ sens: "emis", portee: "", version: 1 })]).toEqual(Array(7).fill(refus));
    // Le constructeur a posé les tables et leur version, rien de plus.
    expect(await dansInstance(e, id, "SELECT * FROM reglages")).toEqual([{ cle: "schema", valeur: String(VERSION_SCHEMA) }]);
    expect(await dansInstance(e, id, "SELECT * FROM cles_echange")).toEqual([]);
  });
});

describe("les migrations", () => {
  it("les index se posent après elles, et une colonne déjà là est passée", async () => {
    // Un index peut porter sur une colonne qu'une migration ajoute : aucun ne se pose avant.
    expect(SCHEMA).not.toMatch(/CREATE (UNIQUE )?INDEX/);
    expect(INDEX.match(/INDEX IF NOT EXISTS/g)).toHaveLength(31);
    const ordre = ["exec(SCHEMA)", "this.#migrer();", "exec(INDEX)"].map((x) => INSTANCE.indexOf(x));
    expect(ordre.every((x, n) => x > (ordre[n - 1] ?? 0))).toBe(true);
    const e = await environnement();
    const migrations = { 2: ["CREATE TABLE IF NOT EXISTS neuve (a TEXT, b TEXT) STRICT"], 3: ["ALTER TABLE neuve ADD COLUMN b TEXT", "ALTER TABLE config ADD COLUMN c TEXT"] };
    // La table est née complète en version 3 ; « config », de la version 1, reçoit sa colonne ; rejouée, la suite passe.
    const id = neuf("migree");
    for (let n = 0; n < 2; n++) await (await instance(e, id)).essaiMigrer(1, 3, migrations);
    const colonnes = async (t: string) => (await dansInstance(e, id, `SELECT name FROM pragma_table_info('${t}')`)).map((l) => l.name);
    expect(await colonnes("neuve")).toEqual(["a", "b"]);
    expect(await colonnes("config")).toEqual(["version", "contenu_c", "posee_le", "c"]);
  });

  it("une instance de la version 1 reçoit la clé de rejeu à son réveil, ses messages gardés ; l'équipe répond aussitôt", async () => {
    const q = await equipe();
    const { personne, conversation } = await aRepondre(q);
    const avant = await q.sql("SELECT id, etat, texte_c FROM messages ORDER BY id");
    // Telle que la version 1 l'avait laissée.
    await q.sql("DROP INDEX messages_rejeu");
    await q.sql("ALTER TABLE messages DROP COLUMN rejeu");
    await q.sql("UPDATE reglages SET valeur = '1' WHERE cle = 'schema'");
    await q.tomber();
    expect([await q.sql("SELECT valeur FROM reglages WHERE cle = 'schema'"), await q.sql("SELECT id, etat, texte_c FROM messages ORDER BY id")]).toEqual([[{ valeur: "2" }], avant]);
    expect(await q.sql("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'messages_rejeu'")).toHaveLength(1);
    const corps = { conversation, auteur: "camille", texte: "Je vous appelle.", cle: cle() };
    const r = [await q.appeler("/v1/equipe/repondre", corps), await q.appeler("/v1/equipe/repondre", corps)];
    expect([r[0].statut, r[1]]).toEqual([200, r[0]]);
    await q.passer(0);
    expect(await q.lus(personne)).toHaveLength(3);
    // La forme de la clé se tient aussi dans la colonne ajoutée.
    for (const mauvaise of ["court", "é".repeat(20), "x".repeat(65)]) await expect(q.sql("UPDATE messages SET rejeu = ? WHERE id = 1", mauvaise), mauvaise).rejects.toThrow(/CHECK constraint failed/);
  });
});

describe("la clé et les réglages", () => {
  it("rien de la configuration n'est en clair, et la clé n'est gardée qu'enveloppée", async () => {
    const e = await environnement();
    const id = await creee(e);
    const base = JSON.stringify([await dansInstance(e, id, "SELECT * FROM reglages"), await dansInstance(e, id, "SELECT * FROM config")]);
    for (const x of ["Atelier", "Camille", "33100000000", "FR76", "historian", "lire_horaires"]) expect(base).not.toContain(x);
    const r = Object.fromEntries((await dansInstance(e, id, "SELECT * FROM reglages")).map((l) => [l.cle, l.valeur]));
    expect(Object.keys(r).sort()).toEqual(["cle_empreintes", "cle_enveloppee", "cle_version", "coupe", "entreprise", "epoque", "prete", "schema", "zone"]);
    expect(r).toMatchObject({ coupe: "0", entreprise: id, epoque: "1", prete: "1", zone: "europe", cle_version: "v1" });
    expect(await (await magasin(e, id)).m.config()).toEqual(CONFIG);
  });

  it("une rotation de la clé de zone réenveloppe la clé, sans perdre la configuration ni les empreintes", async () => {
    const e = await environnement();
    const id = await creee(e);
    const nouvelle = "UFFSU1RVVldYWVpbXF1eX2BhYmNkZWZnaGlqa2xtbm8";
    const CLE_ZONE_ENTREPRISES_EUROPE = `v2:${nouvelle},v1:${ENTREPRISES_ESSAI.CLE_ZONE_ENTREPRISES_EUROPE}`;
    expect(clesDeZone(CLE_ZONE_ENTREPRISES_EUROPE)?.courante).toBe("v2");
    const avant = await (await magasin(e, id)).m.empreinte("whatsapp", "33600000000");
    const { m, reglages } = await magasin(e, id, { CLE_ZONE_ENTREPRISES_EUROPE });
    expect(await m.config()).toEqual(CONFIG);
    expect(reglages.get("cle_version")).toBe("v2");
    expect(await m.empreinte("whatsapp", "33600000000")).toBe(avant);
    // L'ancienne clé n'ouvre plus l'enveloppe neuve.
    await expect(Coffre.ouvrir(ENTREPRISES_ESSAI.CLE_ZONE_ENTREPRISES_EUROPE, reglages.get("cle_enveloppee")!, id)).rejects.toThrow();
    await expect((await magasin(e, id, { CLE_ZONE_ENTREPRISES_EUROPE: nouvelle })).m.config()).rejects.toThrow();
  });

  it("le même identifiant donne une autre empreinte sur un autre canal, et dans une autre entreprise", async () => {
    const e = await environnement();
    const [a, b] = [(await magasin(e, await creee(e))).m, (await magasin(e, await creee(e))).m];
    const lues = [await a.empreinte("whatsapp", "33600000000"), await a.empreinte("instagram", "33600000000"), await b.empreinte("whatsapp", "33600000000")];
    expect(new Set(lues).size).toBe(3);
    for (const x of lues) expect(x).toMatch(/^[0-9a-f]{64}$/);
    expect(await a.empreinte("whatsapp", "33600000000")).toBe(lues[0]);
  });

  it("une marque de coupure absente ou illisible vaut une coupure", async () => {
    const e = await environnement();
    const id = await creee(e);
    const { m, reglages } = await magasin(e, id);
    expect(m.coupee()).toBe(false);
    for (const v of ["1", "", "non"]) {
      reglages.set("coupe", v);
      expect(m.coupee()).toBe(true);
    }
    reglages.delete("coupe");
    expect(m.coupee()).toBe(true);
  });
});

describe("les gestes de l'instance", () => {
  it("deux créations en même temps : une seule clé, une seule configuration", async () => {
    const e = await environnement();
    const id = neuf();
    const i = await instance(e, id);
    const naissance = { entreprise: id, zone: "europe", epoque: 1, config: CONFIG, maintenant: HEURE };
    const r = await Promise.all([i.creer(naissance), i.creer({ ...naissance, config: { ...CONFIG, consignes: "Autre." } }), i.creer(naissance)]);
    expect(r).toEqual([{ prete: true }, { refus: "autre_configuration" }, { prete: true }]);
    expect(await i.creer({ ...naissance, entreprise: "autre" })).toEqual({ refus: "autre_entreprise" });
    expect(await dansInstance(e, id, "SELECT version FROM config")).toEqual([{ version: 1 }]);
  });

  it("l'instance tient seule la limite de deux versions, même si la base de routage n'en dit aucune", async () => {
    const e = await environnement();
    const i = await instance(e, await creee(e));
    const r = [];
    for (let n = 0; n < 3; n++) r.push(await i.emettreRecu(EMISSION));
    expect(r).toEqual([{ version: 1 }, { version: 2 }, { refus: "limite", versions: [2, 1] }]);
    expect(await i.emettreRecu({ ...EMISSION, plancher: 7, portee: "export" })).toEqual({ version: 8 });
  });

  it("effacée, elle refuse tout dans la même vie, création comprise, et s'efface encore", async () => {
    const e = await environnement();
    const id = await creee(e);
    const i = await instance(e, id);
    const [, emission] = await Promise.all([i.effacer(), i.emettreRecu(EMISSION)]);
    expect(emission).toEqual({ refus: "pas_prete" });
    expect(await i.etat()).toEqual({ prete: false, coupee: true });
    expect(await i.couper()).toEqual({ refus: "pas_prete" });
    expect(await i.creer({ entreprise: id, zone: "europe", epoque: 1, config: CONFIG, maintenant: HEURE })).toEqual({ refus: "effacee" });
    expect(await i.effacer()).toEqual({ efface: true });
    // Plus une table, donc plus une ligne.
    expect(await i.essaiSql("SELECT * FROM reglages")).toMatchObject({ erreur: expect.stringMatching(/no such table/) });
  });

  it("ses méthodes privées ne s'appellent pas à distance", async () => {
    const i = env.INSTANCES_ENTREPRISES_ESSAI.getByName("privees") as unknown as Record<string, () => Promise<unknown>>;
    for (const nom of ["migrer", "enSerie", "m", "poser", "alarme", "servir", "horloge", "passer", "sonner", "veiller"]) await expect((async () => i[nom]())(), nom).rejects.toThrow();
  });
});
