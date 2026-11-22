// L'extraction riche et la consolidation de nuit (lot C3.2) : la classe de chaque mail, les faits, personnes, styles,
// exemples et décisions avec leur source et leur certitude ; un fait qui contredit ce que le titulaire a dit devient une
// question ; la nuit, les doublons se fondent et trois questions au plus attendent le point du jour.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { consolider } from "../src/titulaire/consolidation";
import { certitudeDe, extraireLot } from "../src/titulaire/extraction";

type Json = Record<string, any>;
type Magasin = { c(t: string, ou: string): Promise<string>; d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[]; dernier(): number };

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

async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

async function brancher(jeton: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: u.searchParams.get("state") })).statut).toBe(200);
}

async function jouer(titulaire: string, genre = "source", tours = 20) {
  const stub = await instanceDe(env, titulaire, "europe");
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = ? AND quand < ?", genre, Date.now() + 2 * 86_400_000);
      return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ? AND quand = 0", genre)[0].n as number;
    });
    if (!reste) return;
    await runDurableObjectAlarm(stub);
  }
}

/** Un mail envoyé gardé comme s'il venait d'être lu chez Gmail. */
async function mailEnvoye(m: Magasin, corps: string, a = "Paul Durand <paul@exemple.fr>") {
  m.sql(
    "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('envoye', ?, ?, ?, ?, ?, 1, 0, ?, 'gmail_envoyes')",
    await m.c("camille@gmail.example", "mails:de"),
    await m.c(a, "mails:a"),
    await m.c("Devis", "mails:sujet"),
    await m.c(corps, "mails:corps"),
    Date.now(),
    `ext-${crypto.randomUUID()}`,
  );
  return m.dernier();
}

const lot = (m: Magasin) => m.sql("SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails WHERE lu_par_ingestion = 0 ORDER BY id");

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("l'extraction riche", () => {
  it("donne à chaque élément sa source, le mail d'où il vient et une certitude qui grandit avec les mails", async () => {
    const { jeton, titulaire } = await inscrire("extraction1@exemple.fr");
    await brancher(jeton);
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    const p = (await appel("/portrait", jeton)).corps;
    const ville = p.faits.find((f: Json) => f.attribut === "ville");
    expect(ville).toMatchObject({ valeur: "Lyon", source: "gmail_envoyes", confirme: false, vu: 23, certitude: 0.9 });
    const paul = p.personnes.find((x: Json) => x.courriel === "paul@exemple.fr");
    expect(paul).toMatchObject({ source: "gmail_envoyes", confirme: false, lien: "client" });
    expect(paul.vu).toBeGreaterThan(10);
    expect(p.decisions).toEqual([expect.objectContaining({ situation: "Une demande de devis", choix: "Envoyer le devis", source: "gmail_envoyes", certitude: 0.9 })]);
    expect(certitudeDe(1)).toBe(0.3);
    expect(certitudeDe(2)).toBe(0.51);
    // Un fait lu n'entre jamais dans les consignes du clone tant que le titulaire ne l'a pas confirmé.
    expect(await dans(titulaire, async (m) => (await import("../src/titulaire/lectures")).dossier(m as never))).not.toContain("ville: Lyon");
  });

  it("classe chaque mail : un mail de classe A ne donne ni exemple ni décision, et ses faits sont sensibles", async () => {
    const { titulaire } = await inscrire("extraction2@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const a = await mailEnvoye(m, "Voici le devis 99. Écrit à Lyon.\nMon ordonnance est prête chez le médecin.");
      await extraireLot(m as never, lot(m) as never, false);
      return {
        classe: m.sql("SELECT classe FROM mails WHERE id = ?", a)[0].classe,
        exemples: m.sql("SELECT COUNT(*) AS n FROM exemples")[0].n,
        decisions: m.sql("SELECT COUNT(*) AS n FROM decisions")[0].n,
        sensible: m.sql("SELECT sensible FROM faits")[0]?.sensible,
      };
    });
    expect(r).toEqual({ classe: "A", exemples: 0, decisions: 0, sensible: 1 });
  });

  it("un fait lu qui contredit ce que le titulaire a dit ne l'écrase pas : il devient une question", async () => {
    const { jeton, titulaire } = await inscrire("extraction3@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, 'accueil', 1, 1, ?)", await m.c("ville", "faits:attribut"), await m.c("Paris", "faits:valeur"), Date.now());
      await mailEnvoye(m, "Bonjour Paul,\n\nVoici le devis 1. Écrit à Lyon.\n\nCamille");
      await extraireLot(m as never, lot(m) as never, false);
    });
    let q = (await appel("/questions", jeton)).corps as Json[];
    expect(q).toEqual([{ id: expect.any(Number), genre: "conflit", texte: "Vous m'avez dit « ville : Paris », un mail dit « Lyon ». Le mail a raison ?", etat: "nouvelle" }]);
    let faits = (await appel("/portrait", jeton)).corps.faits.filter((f: Json) => f.attribut === "ville");
    expect(faits.map((f: Json) => [f.valeur, f.confirme])).toEqual([["Paris", true], ["Lyon", false]]);
    expect((await appel("/questions/repondre", jeton, { id: q[0].id, oui: true })).statut).toBe(200);
    faits = (await appel("/portrait", jeton)).corps.faits.filter((f: Json) => f.attribut === "ville");
    expect(faits.map((f: Json) => [f.valeur, f.confirme])).toEqual([["Lyon", true]]);
    q = (await appel("/questions", jeton)).corps;
    expect(q).toEqual([]);
    expect((await appel("/questions/repondre", jeton, { id: 999, oui: true })).statut).toBe(400);
  });
});

describe("la consolidation de nuit", () => {
  it("fond les doublons, garde les meilleurs exemples, prépare trois questions au plus, posées une fois dans le point du jour", async () => {
    const { jeton, titulaire } = await inscrire("consolidation1@exemple.fr");
    await brancher(jeton);
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    // Planifiée dès la première source.
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'consolidation'")[0].n)).toBe(1);
    await dans(titulaire, async (m) => {
      // Deux doublons : la même adresse (une autre écriture du nom), le même nom sans adresse ; et des exemples en trop.
      for (const [nom, courriel] of [["Paul D.", "PAUL@exemple.fr"], ["Marc Petit", null], ["marc petit", null], ["Léa", "lea@exemple.fr"], ["Zoé", "zoe@exemple.fr"]])
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, ?, 4, 0.76)",
          await m.c(nom as string, "personnes:nom"),
          courriel ? await m.c(courriel, "personnes:courriel") : null,
          Date.now(),
        );
      for (let i = 0; i < 4; i++)
        m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES ('mail:pro', ?, 'gmail_envoyes', ?, ?)", await m.c(`Exemple ${i}`, "exemples:texte"), Date.now(), i / 10);
    });
    await jouer(titulaire, "consolidation", 1);
    const apres = await dans(titulaire, async (m) => ({
      paul: m.sql("SELECT vu FROM personnes WHERE source = 'gmail_envoyes'").length,
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE contexte = 'mail:pro'")[0].n,
      questions: m.sql("SELECT genre, etat FROM questions"),
      suivante: m.sql("SELECT quand FROM echeances WHERE genre = 'consolidation'")[0]?.quand,
    }));
    // Paul et Paul D. ne font qu'un, Marc Petit aussi : 2 + 5 - 2 personnes.
    expect(apres.paul).toBe(5);
    expect(apres.exemples).toBe(5);
    expect(apres.questions).toHaveLength(3);
    expect(apres.questions.every((q: Json) => q.genre === "personne" && q.etat === "nouvelle")).toBe(true);
    expect(apres.suivante).toBeGreaterThan(Date.now());
    // Le point du jour les pose, une fois.
    const point = async () =>
      dans(titulaire, async (m) => {
        const { pointDuJour } = await import("../src/titulaire/echeances");
        await pointDuJour(m as never);
        return m.d(m.sql("SELECT texte_c FROM notifications ORDER BY id DESC LIMIT 1")[0].texte_c, "notifications:texte");
      });
    const premier = await point();
    expect(premier).toContain("Mes questions :\n1. ");
    expect(premier).toMatch(/je l'ai lu dans \d+ de vos mails\. C'est juste \?/);
    expect(await point()).not.toContain("Mes questions");
    // Répondre : oui confirme la personne, non l'oublie.
    const q = (await appel("/questions", jeton)).corps as Json[];
    expect(q.every((x) => x.etat === "posee")).toBe(true);
    await appel("/questions/repondre", jeton, { id: q[0].id, oui: true });
    await appel("/questions/repondre", jeton, { id: q[1].id, oui: false });
    const p = (await appel("/portrait", jeton)).corps.personnes as Json[];
    expect(p.filter((x) => x.confirme)).toHaveLength(1);
    expect(p).toHaveLength(4);
    // Une nuit de plus : les questions répondues ne reviennent pas, une nouvelle peut venir.
    await dans(titulaire, async (m) => consolider(m as never));
    expect((await appel("/questions", jeton)).corps.length).toBeLessThanOrEqual(3);
  });
});
