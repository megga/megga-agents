// Les sources de l'ingestion, choisies par le titulaire (lot C3.1) : le relais lit Gmail et l'agenda (ici, un faux Google),
// l'instance garde chiffré, extrait, puis efface les corps ; reprise au même point, jeton renouvelé, autorisation retirée,
// plafond de 0,50 $, arrêt et effacement de ce qui vient d'une source. La porte et l'instance ne sortent jamais elles-mêmes.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;
type Magasin = { c(t: string, ou: string): Promise<string>; d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[] };

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

async function brancher(jeton: string, service: string, code: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}

/** Dans l'instance : son magasin, pour lire et préparer ce que les essais vérifient. */
async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

/** Les lots d'une source, joués l'un après l'autre par l'alarme, sans attendre leur heure. */
async function jouer(titulaire: string, tours = 20) {
  const stub = await instanceDe(env, titulaire, "europe");
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'source' AND quand < ?", Date.now() + 2 * 3600_000);
      return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source' AND quand = 0")[0].n as number;
    });
    if (!reste) return;
    await runDurableObjectAlarm(stub);
  }
}

const sources = async (jeton: string) => Object.fromEntries(((await appel("/sources", jeton)).corps as Json[]).map((s) => [s.genre, s]));
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; corps: string }[];
const compteur = (titulaire: string, nom: string) => dans(titulaire, async (m) => (m.sql("SELECT valeur FROM compteurs WHERE nom = ?", nom)[0]?.valeur as number) ?? 0);

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les sources de l'ingestion", () => {
  it("se choisissent une fois le compte branché, avec leur période", async () => {
    const { jeton } = await inscrire("sources1@exemple.fr");
    let s = await sources(jeton);
    expect(s.gmail_envoyes).toMatchObject({ service: "gmail", branche: false, etat: "non_choisie", moisParDefaut: 12 });
    expect((await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT")).statut).toBe(400);
    await brancher(jeton, "gmail", "code-gmail");
    expect((await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 30 }, "PUT")).statut).toBe(400);
    expect((await appel("/sources", jeton, { genre: "inconnue" }, "PUT")).statut).toBe(400);
    expect((await appel("/sources", jeton, { genre: "agenda" }, "PUT")).statut).toBe(400); // l'agenda n'est pas branché
    s = (await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT")).corps.reduce((a: Json, x: Json) => ({ ...a, [x.genre]: x }), {});
    expect(s.gmail_envoyes).toMatchObject({ branche: true, etat: "en_cours", mois: 12, lus: 0 });
  });

  it("lit les mails envoyés par lots, extrait, puis efface les corps ; la porte et l'instance ne sortent jamais", async () => {
    const { jeton, titulaire } = await inscrire("sources2@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes).toMatchObject({ etat: "finie", lus: 25, estimation: 25 });
    // Deux pages de Gmail (20, puis 5), lues par le relais seul.
    const lectures = (await journal()).filter((x) => x.hote === "gmail.google.example" && x.chemin === "/gmail/v1/users/me/messages");
    expect(lectures).toHaveLength(2);
    expect(await (await env.GARDE.fetch("https://x/__journal")).json()).toEqual([]);
    const etat = await dans(titulaire, async (m) => {
      const mails = m.sql("SELECT corps_c, externe, source, lu_par_ingestion FROM mails WHERE source = 'gmail_envoyes'");
      const corps = await Promise.all(mails.map((x) => m.d(x.corps_c, "mails:corps")));
      return {
        nombre: mails.length,
        corpsVides: corps.every((c) => c === ""),
        externes: new Set(mails.map((x) => x.externe)).size,
        extraits: mails.every((x) => x.lu_par_ingestion === 1),
        exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'gmail_envoyes'")[0].n,
        personnes: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'gmail_envoyes' AND confirme = 0")[0].n,
        style: m.sql("SELECT COUNT(*) AS n FROM styles WHERE contexte = 'mail'")[0].n,
      };
    });
    expect(etat).toEqual({ nombre: 25, corpsVides: true, externes: 25, extraits: true, exemples: expect.any(Number), personnes: 2, style: 1 });
    expect(etat.exemples).toBeGreaterThan(0);
    // L'extraction est passée par les modèles maison seulement (données brutes) ; sa dépense est comptée.
    expect((await journal()).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
    expect(await compteur(titulaire, "ingestion_cout_micro")).toBeGreaterThan(0);
    // Rejouée, la lecture n'ajoute rien.
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n)).toBe(25);
  });

  it("lit les mails reçus sans garder leur corps, et l'agenda", async () => {
    const { jeton, titulaire } = await inscrire("sources3@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "google_agenda", "code-agenda");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await appel("/sources", jeton, { genre: "agenda", mois: 2 }, "PUT");
    await jouer(titulaire);
    const s = await sources(jeton);
    expect(s.gmail_recus).toMatchObject({ etat: "finie", lus: 3 });
    expect(s.agenda).toMatchObject({ etat: "finie", lus: 2, mois: 2 });
    const lu = await dans(titulaire, async (m) => {
      const mails = m.sql("SELECT sujet_c, corps_c FROM mails WHERE source = 'gmail_recus' ORDER BY le");
      const ev = m.sql("SELECT titre_c, debut, avec_c FROM evenements WHERE source = 'agenda' ORDER BY debut");
      return {
        sujets: await Promise.all(mails.map((x) => m.d(x.sujet_c, "mails:sujet"))),
        corps: await Promise.all(mails.map((x) => m.d(x.corps_c, "mails:corps"))),
        titres: await Promise.all(ev.map((x) => m.d(x.titre_c, "evenements:titre"))),
        avec: ev[0].avec_c ? JSON.parse(await m.d(ev[0].avec_c, "evenements:avec")) : [],
      };
    });
    expect(lu).toEqual({ sujets: ["Question 0", "Question 1", "Question 2"], corps: ["", "", ""], titres: ["Rendez-vous avec Julie", "Congés"], avec: ["julie@exemple.fr"] });
  });

  it("renouvelle un jeton expiré ; une autorisation retirée chez Google arrête la lecture et rend le compte à rebrancher", async () => {
    const { jeton, titulaire } = await inscrire("sources4@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    const expirer = (renouvellement?: string) =>
      dans(titulaire, async (m) => {
        const j = JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'")[0].jetons_c, "comptes:google"));
        m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, expire: 0, ...(renouvellement ? { renouvellement } : {}) }), "comptes:google"));
      });
    await expirer();
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_recus.etat).toBe("finie");
    const renouvellements = (await journal()).filter((x) => x.chemin === "/token" && new URLSearchParams(x.corps).get("grant_type") === "refresh_token");
    expect(renouvellements).toHaveLength(1);
    // Le jeton neuf est gardé : le lot suivant n'en redemande pas.
    await expirer("rt-revoque");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("a_rebrancher");
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);
  });

  it("s'arrête au plafond d'ingestion, et reprend au même point après une panne de Google", async () => {
    const { jeton, titulaire } = await inscrire("sources5@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    // Un accès que Google refuse (la panne) : la page ne bouge pas, rien n'est perdu.
    await dans(titulaire, async (m) => {
      const j = JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'")[0].jetons_c, "comptes:google"));
      m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, acces: "refuse" }), "comptes:google"));
    });
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire, 1);
    expect((await sources(jeton)).gmail_envoyes).toMatchObject({ etat: "en_cours", lus: 0 });
    expect(await compteur(titulaire, "google_en_panne")).toBe(1);
    // Au plafond : la source s'arrête et le dit.
    await dans(titulaire, async (m) => m.sql("INSERT INTO compteurs (nom, valeur) VALUES ('ingestion_cout_micro', 500000) ON CONFLICT(nom) DO UPDATE SET valeur = 500000"));
    await dans(titulaire, async (m) => m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'source'"));
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("plafond");
  });

  it("arrêtée, la source garde ce qu'elle a lu ; effacée, tout ce qui en vient s'efface, sauf ce que le titulaire a dit", async () => {
    const { jeton, titulaire } = await inscrire("sources6@exemple.fr");
    await appel("/accueil", jeton, { message: "Mon associé s'appelle Marc Dupont." });
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    await appel("/sources/arreter", jeton, { genre: "gmail_envoyes" });
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("arretee");
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n)).toBe(25);
    await appel("/sources/arreter", jeton, { genre: "gmail_envoyes", effacer: true });
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("non_choisie");
    const reste = await dans(titulaire, async (m) => ({
      mails: m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n,
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'gmail_envoyes'")[0].n,
      deduites: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'gmail_envoyes'")[0].n,
      dites: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'accueil'")[0].n,
      style: m.sql("SELECT COUNT(*) AS n FROM styles")[0].n,
    }));
    expect(reste).toEqual({ mails: 0, exemples: 0, deduites: 0, dites: 1, style: 0 });
    expect((await appel("/sources/arreter", jeton, { genre: "gmail_envoyes" })).statut).toBe(400);
  });

  it("une instance née en version 2 passe en version 3 ; une instance pas encore née aussi", async () => {
    const { titulaire } = await inscrire("sources7@exemple.fr");
    const versionDe = (t: string) => dans(t, async (m) => m.sql("SELECT valeur FROM reglages WHERE cle = 'schema'")[0]?.valeur);
    const retirer = ["DROP INDEX mails_externe", "DROP INDEX evenements_externe", "ALTER TABLE mails DROP COLUMN externe", "ALTER TABLE mails DROP COLUMN fil", "ALTER TABLE mails DROP COLUMN source", "ALTER TABLE evenements DROP COLUMN externe", "ALTER TABLE evenements DROP COLUMN source"];
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      for (const q of retirer) e.storage.sql.exec(q);
      e.storage.sql.exec("UPDATE reglages SET valeur = '2' WHERE cle = 'schema'");
      (o as unknown as { migrer(): void }).migrer();
    });
    expect(await versionDe(titulaire)).toBe("3");
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v2"));
    await runInDurableObject(vierge, async (o, e) => {
      for (const q of retirer) e.storage.sql.exec(q);
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('mails')").toArray().map((c) => c.name)).toEqual(expect.arrayContaining(["externe", "fil", "source"]));
    });
  });
});
