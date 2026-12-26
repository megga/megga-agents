// L'extraction riche et la consolidation de nuit (lot C3.2) : la classe de chaque mail, les faits, personnes, styles,
// exemples et décisions avec leur source et leur certitude ; un fait qui contredit ce que le titulaire a dit devient une
// question ; la nuit, les doublons se fondent et trois questions au plus attendent le point du jour.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { consolider, repondre } from "../src/titulaire/consolidation";
import { certitudeDe, extraireLot, refuser } from "../src/titulaire/extraction";
import { corrigerPortrait, faire } from "../src/titulaire/faire";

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
    expect(await dans(titulaire, async (m) => JSON.stringify(await (await import("../src/titulaire/lectures")).dossier(m as never)))).not.toContain("ville: Lyon");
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
    expect(q).toEqual([{ id: expect.any(Number), genre: "conflit", texte: "Vous m'avez dit « ville : Paris ». Un mail dit « Lyon ». Je remplace ?", etat: "nouvelle" }]);
    let faits = (await appel("/portrait", jeton)).corps.faits.filter((f: Json) => f.attribut === "ville");
    expect(faits.map((f: Json) => [f.valeur, f.confirme])).toEqual([["Paris", true], ["Lyon", false]]);
    expect((await appel("/questions/repondre", jeton, { id: q[0].id, oui: true })).statut).toBe(200);
    faits = (await appel("/portrait", jeton)).corps.faits.filter((f: Json) => f.attribut === "ville");
    expect(faits.map((f: Json) => [f.valeur, f.confirme])).toEqual([["Lyon", true]]);
    q = (await appel("/questions", jeton)).corps;
    expect(q).toEqual([]);
    expect((await appel("/questions/repondre", jeton, { id: 999, oui: true })).statut).toBe(400);
  });

  it("deux mails contredisent le même fait : un oui efface l'autre question ; un non ne revient jamais", async () => {
    const { jeton, titulaire } = await inscrire("extraction4@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, 'accueil', 1, 1, ?)", await m.c("ville", "faits:attribut"), await m.c("Genève", "faits:valeur"), Date.now());
      await mailEnvoye(m, "Voici le devis 1. Écrit à Lyon.");
      await extraireLot(m as never, lot(m) as never, false);
    });
    let q = (await appel("/questions", jeton)).corps as Json[];
    expect(q).toHaveLength(1);
    // Non : Lyon s'efface, et un nouveau mail qui le redit ne le fait pas revenir.
    await appel("/questions/repondre", jeton, { id: q[0].id, oui: false });
    await dans(titulaire, async (m) => {
      await mailEnvoye(m, "Voici le devis 2. Écrit à Lyon.");
      await extraireLot(m as never, lot(m) as never, false);
    });
    expect((await appel("/questions", jeton)).corps).toEqual([]);
    expect((await appel("/portrait", jeton)).corps.faits.map((f: Json) => f.valeur)).toEqual(["Genève"]);
    // Deux conflits sur le même fait : le premier oui remplace, l'autre question s'efface.
    await dans(titulaire, async (m) => {
      for (const v of ["Paris", "Berne"])
        m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le, ref, vu) VALUES (?, ?, 'gmail_envoyes', 0.3, 0, ?, 1, 1)", await m.c("ville", "faits:attribut"), await m.c(v, "faits:valeur"), Date.now());
      const geneve = m.sql("SELECT id FROM faits WHERE confirme = 1")[0].id;
      for (const x of m.sql("SELECT id FROM faits WHERE confirme = 0"))
        m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES ('conflit', ?, ?, ?, 'gmail_envoyes', ?)", x.id, geneve, await m.c("?", "questions:texte"), Date.now());
    });
    q = (await appel("/questions", jeton)).corps;
    expect(q).toHaveLength(2);
    await appel("/questions/repondre", jeton, { id: q[0].id, oui: true });
    expect((await appel("/questions", jeton)).corps).toEqual([]);
    expect((await appel("/portrait", jeton)).corps.faits.filter((f: Json) => f.confirme).map((f: Json) => f.valeur)).toEqual(["Paris"]);
  });

  it("un fait retiré du Portrait ne revient pas par un mail qui le redit, même retiré pendant qu'un lot se lit ; une autre valeur, si", async () => {
    const { titulaire } = await inscrire("extraction-retire@exemple.fr");
    await dans(titulaire, async (m) => {
      const lire = async (ville: string) => {
        await mailEnvoye(m, `Bonjour Paul,\n\nJ'habite à ${ville}.`, "paul@exemple.fr");
        await extraireLot(m as never, lot(m) as never, false);
      };
      const valeurs = () => Promise.all(m.sql("SELECT valeur_c FROM faits ORDER BY id").map((x) => m.d(x.valeur_c, "faits:valeur")));
      const retirer = () => corrigerPortrait(m as never, { genre: "fait", id: m.sql("SELECT id FROM faits")[0].id as number, supprimer: true });
      await lire("Lyon");
      await retirer();
      for (const ville of ["Lyon", "Genève"]) await lire(ville);
      expect(await valeurs()).toEqual(["Genève"]);
      const d = m.d;
      let retrait: Promise<void> | undefined;
      m.d = async (x, ou) => {
        const clair = await d.call(m, x, ou);
        if (ou === "reglages:refuses" && !retrait) await (retrait = retirer());
        return clair;
      };
      await lire("Genève");
      m.d = d;
      expect(retrait).toBeDefined();
      expect(await valeurs()).toEqual([]);
    });
  });

  it("vu compte des mails distincts, même quand le modèle se répète ; une sortie illisible n'efface rien avant trois essais", async () => {
    const { titulaire } = await inscrire("extraction5@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      await mailEnvoye(m, "DOUBLER Voici le devis 1. Écrit à Lyon.");
      await extraireLot(m as never, lot(m) as never, false);
      const vus = { fait: m.sql("SELECT vu FROM faits")[0].vu, personne: m.sql("SELECT vu FROM personnes")[0].vu };
      const id = await mailEnvoye(m, "ILLISIBLE");
      const essais = [];
      for (let i = 0; i < 3; i++) essais.push(await extraireLot(m as never, lot(m) as never, false));
      const corps = async () => m.d(m.sql("SELECT corps_c FROM mails WHERE id = ?", id)[0].corps_c, "mails:corps");
      return { vus, essais, corps: await corps(), lu: m.sql("SELECT lu_par_ingestion FROM mails WHERE id = ?", id)[0].lu_par_ingestion };
    });
    expect(r).toEqual({ vus: { fait: 1, personne: 1 }, essais: ["reporte", "reporte", "fait"], corps: "", lu: 1 });
  });

  it("une personne lue dans un reçu puis dans un envoyé tient aux envoyés : effacer les reçus ne l'emporte pas", async () => {
    const { jeton, titulaire } = await inscrire("extraction7@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('recu', ?, ?, ?, ?, ?, 1, 0, 'r-1', 'gmail_recus')",
        await m.c("Paul Durand <paul@exemple.fr>", "mails:de"),
        await m.c("camille@gmail.example", "mails:a"),
        await m.c("Bonjour", "mails:sujet"),
        await m.c("Bonjour Camille.", "mails:corps"),
        Date.now(),
      );
      await extraireLot(m as never, lot(m) as never, true);
      await mailEnvoye(m, "Voici le devis 1. Écrit à Lyon.");
      await extraireLot(m as never, lot(m) as never, false);
      m.sql("INSERT INTO sources (genre, mois, etat, cree_le, maj_le, depuis, jusqua) VALUES ('gmail_recus', 3, 'finie', 0, 0, 0, 0)");
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('personne', 999, ?, 'gmail_recus', ?)", await m.c("?", "questions:texte"), Date.now());
    });
    expect((await appel("/sources/arreter", jeton, { genre: "gmail_recus", effacer: true })).statut).toBe(200);
    const p = (await appel("/portrait", jeton)).corps.personnes as Json[];
    expect(p.map((x) => [x.courriel, x.source, x.vu])).toEqual([["paul@exemple.fr", "gmail_envoyes", 1]]);
    expect((await appel("/questions", jeton)).corps).toEqual([]);
  });

  it("un expéditeur de mails reçus n'entre jamais dans les consignes du clone, ni dans une question", async () => {
    const { jeton, titulaire } = await inscrire("extraction6@exemple.fr");
    await brancher(jeton);
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire);
    const d = await dans(titulaire, async (m) => {
      m.sql("UPDATE personnes SET vu = 50");
      await consolider(m as never);
      return JSON.stringify(await (await import("../src/titulaire/lectures")).dossier(m as never));
    });
    expect(d).not.toContain("EDF");
    expect(d).not.toContain("julie@exemple.fr");
    expect((await appel("/questions", jeton)).corps).toEqual([]);
  });
});

describe("une personne lue, et l'en-tête des mails cités", () => {
  /** Une instance où le modèle rend ces personnes, quel que soit le mail ; `lire` garde un mail de cet en-tête, puis l'extrait. */
  const inscrits: Record<string, ReturnType<typeof inscrire>> = {};
  const avecModele = async <T>(courriel: string, f: (x: { m: Magasin; lire: (recu: boolean, entete: string, personne: Json, corps?: string) => Promise<void>; personnes: () => Promise<Json[]>; questions: () => Promise<string[]> }) => Promise<T>) =>
    dans((await (inscrits[courriel] ??= inscrire(courriel))).titulaire, async (vrai) => {
      let rendu: Json = {};
      const generer = async () => ({ cout: 0, route: "maison", arret: "fin", blocs: [{ type: "texte", texte: JSON.stringify({ personnes: [rendu, ...((rendu.plus as Json[]) ?? [])], ...rendu.reste }) }] });
      const env = { ...(vrai as unknown as { env: object }).env, PASSERELLE: { generer } };
      const m = new Proxy(vrai, { get: (t, k) => (k === "env" ? env : typeof t[k as keyof Magasin] === "function" ? (t[k as keyof Magasin] as () => unknown).bind(t) : t[k as keyof Magasin]) });
      return f({
        m,
        lire: async (recu, entete, personne, corps = "Bonjour,\n\nÀ demain.") => {
          rendu = { mails: [1], ...personne };
          const id = await mailEnvoye(m, corps, recu ? "camille@gmail.example" : entete);
          if (recu) m.sql("UPDATE mails SET sens = 'recu', source = 'gmail_recus', de_c = ? WHERE id = ?", await m.c(entete, "mails:de"), id);
          expect(await extraireLot(m as never, lot(m) as never, recu)).toBe("fait");
        },
        personnes: () =>
          Promise.all(m.sql("SELECT nom_c, courriel_c, vu FROM personnes ORDER BY id").map(async (x) => ({ nom: await m.d(x.nom_c, "personnes:nom"), courriel: x.courriel_c && (await m.d(x.courriel_c, "personnes:courriel")), vu: x.vu }))),
        questions: () => Promise.all(m.sql("SELECT texte_c FROM questions WHERE genre = 'personne' ORDER BY id").map((q) => m.d(q.texte_c, "questions:texte"))),
      });
    });

  it("lue d'abord dans un reçu, elle prend le nom de l'envoyé, sauf un seul de ses mots ou un envoi à plusieurs", async () => {
    await avecModele("entete1@exemple.fr", async ({ m, lire, personnes, questions }) => {
      await lire(true, "Paul Durand Atelier <paul@exemple.fr>", { nom: "Paul Durand Atelier", courriel: "paul@exemple.fr" });
      for (let i = 0; i < 3; i++) await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      expect(await personnes()).toEqual([{ nom: "Paul Durand", courriel: "paul@exemple.fr", vu: 3 }]);
      await consolider(m as never);
      expect(await questions()).toEqual(["Paul Durand (paul@exemple.fr) : je l'ai lu dans 3 de vos mails. C'est juste ?"]);
      const renommee = async (avant: string, apres: string, ...entetes: string[]) => {
        m.sql("DELETE FROM personnes");
        await lire(true, "luc@exemple.fr", { nom: avant, courriel: "luc@exemple.fr" });
        for (const a of entetes.slice(1)) await mailEnvoye(m, "Bonjour,\n\nÀ demain.", a);
        await lire(false, entetes[0], { nom: apres, courriel: "luc@exemple.fr", mails: entetes.map((_, i) => i + 1) });
        return (await personnes())[0].nom;
      };
      expect(await renommee("Atelier", "Luc Blanc", "Blanc, Luc <luc@exemple.fr>")).toBe("Luc Blanc");
      for (const avant of ["Luc Blanc", "Blanc, Luc"]) expect(await renommee(avant, "Luc", "luc@exemple.fr")).toBe(avant);
      const a = "Atelier Blanc <luc@exemple.fr>";
      // Un second destinataire, lisible, illisible ou coupé ; ou, parmi les mails cités, un envoi à plusieurs ou à un autre.
      for (const entetes of [
        [`Anne Petit <anne@exemple.fr>, ${a}`],
        [`Anne Petit <anne exemple.fr>, ${a}`],
        [`Anne " <anne@exemple.fr>, Atelier Blanc " <luc@exemple.fr>`],
        [`${a}, "${"x".repeat(300)}`.slice(0, 300)],
        [a, `${a}, anne@exemple.fr`],
        [a, `Anne " <anne@exemple.fr>, ${a}`],
        [a, "Atelier Blanc <anne@exemple.fr>"],
      ])
        expect(await renommee("Luc Blanc", "Atelier Blanc", ...entetes)).toBe("Luc Blanc");
    });
  });

  it("un nom qui se lit comme une adresse, ou sans une lettre, n'est pas noté", async () => {
    await avecModele("entete2@exemple.fr", async ({ lire, personnes }) => {
      for (const a of ["@", "\uff20", "\ufe6b"]) await lire(false, "Paul Durand <paul@exemple.fr>", { nom: `paul.durand${a}exemple.org`, courriel: "paul@exemple.fr" });
      await lire(false, "paul@exemple.fr", { nom: "?", courriel: "paul@exemple.fr" });
      expect(await personnes()).toEqual([]);
    });
  });

  it("son adresse est dans l'en-tête d'un mail cité, ou rien n'est noté", async () => {
    await avecModele("entete3@exemple.fr", async ({ m, lire, personnes }) => {
      const adresse = async (recu: boolean, entete: string, personne: Json) => {
        m.sql("DELETE FROM personnes");
        await lire(recu, entete, { nom: "Paul Durand", courriel: "paul@exemple.fr", ...personne });
        return (await personnes()).map((x) => x.courriel);
      };
      expect(await adresse(false, "Anne Petit <anne@exemple.fr>, Paul Durand <Paul@exemple.fr>", {})).toEqual(["paul@exemple.fr"]);
      expect(await adresse(true, "Paul Durand <paul@exemple.fr>", {})).toEqual(["paul@exemple.fr"]);
      expect(await adresse(false, "Paul Durand <paul@exemple.org>", {})).toEqual([]);
      expect(await adresse(true, "Paul Durand <paul@exemple.org>", {})).toEqual([]);
      expect(await adresse(false, "Paul Durand <paul@exemple.fr>", { mails: [] })).toEqual([]);
      for (const courriel of ["", "paul@exemple"]) expect(await adresse(true, "Paul Durand <paul@exemple.fr>", { courriel })).toEqual([]);
      // Un autre du même nom n'est pas vu pour autant.
      const homonyme = { nom: "Paul Durand", courriel: "paul@exemple.fr", vu: 1 };
      await adresse(false, "Paul Durand <paul@exemple.fr>", {});
      for (const recu of [true, false]) await lire(recu, "Site <site@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.org" });
      expect(await personnes()).toEqual([homonyme]);
      // De plusieurs mails cités, seuls comptent ceux dont l'en-tête la porte.
      await mailEnvoye(m, "Bonjour,\n\nÀ demain.", "Anne Petit <anne@exemple.fr>");
      await lire(false, "Paul Durand <paul@exemple.fr>", { ...homonyme, mails: [1, 2] });
      expect(await personnes()).toEqual([{ ...homonyme, vu: 2 }]);
    });
  });

  it("un lien lu après la question : elle est reposée avec lui", async () => {
    await avecModele("entete4@exemple.fr", async ({ m, lire, questions }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      for (let i = 0; i < 3; i++) await lire(false, "Paul Durand <paul@exemple.fr>", paul);
      await consolider(m as never);
      expect(await questions()).toEqual(["Paul Durand (paul@exemple.fr) : je l'ai lu dans 3 de vos mails. C'est juste ?"]);
      await lire(false, "Paul Durand <paul@exemple.fr>", { ...paul, lien: "client" });
      expect(await questions()).toEqual([]);
      await consolider(m as never);
      const reposee = ["Paul Durand (paul@exemple.fr), un client : je l'ai lu dans 4 de vos mails. C'est juste ?"];
      expect(await questions()).toEqual(reposee);
      // Le lien ne change plus : la question reste.
      await lire(false, "Paul Durand <paul@exemple.fr>", { ...paul, lien: "friend" });
      expect(await questions()).toEqual(reposee);
    });
  });

  it("son compte est celui des envoyés : ni les reçus d'avant, ni ceux d'après", async () => {
    await avecModele("entete5@exemple.fr", async ({ m, lire, personnes, questions }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      const entete = "Paul Durand <paul@exemple.fr>";
      for (let i = 0; i < 4; i++) await lire(true, entete, paul);
      expect(await personnes()).toEqual([{ ...paul, vu: 4 }]);
      await lire(false, entete, paul);
      expect(await personnes()).toEqual([{ ...paul, vu: 1 }]);
      expect(m.sql("SELECT certitude FROM personnes")).toEqual([{ certitude: certitudeDe(1) }]);
      for (let i = 0; i < 4; i++) await lire(true, entete, paul);
      await lire(false, entete, paul);
      expect(await personnes()).toEqual([{ ...paul, vu: 2 }]);
      await consolider(m as never);
      expect(await questions()).toEqual([]);
    });
  });

  it("une fiche sans adresse qui en reçoit une repart de zéro : ni le compte, ni le lien, ni le tutoiement d'un homonyme", async () => {
    await avecModele("entete6@exemple.fr", async ({ m, lire, personnes }) => {
      const tout = async () => (await personnes()).map((x, i) => ({ ...x, ...m.sql("SELECT lien_c IS NULL AS sans_lien, tutoiement, certitude FROM personnes ORDER BY id")[i] }));
      const seul = { nom: "Paul Durand", lien: "friend", tutoiement: true };
      for (let i = 0; i < 4; i++) await lire(false, "Anne Petit <anne@exemple.fr>", seul);
      expect(await tout()).toEqual([{ nom: "Paul Durand", courriel: null, vu: 4, sans_lien: 0, tutoiement: 1, certitude: certitudeDe(4) }]);
      const avec = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      await lire(false, "Paul Durand <paul@exemple.fr>", avec);
      const depart = { ...avec, vu: 1, sans_lien: 1, tutoiement: 0, certitude: certitudeDe(1) };
      expect(await tout()).toEqual([depart]);
      // Un nom seul n'ajoute rien à une fiche qui a une adresse, et n'en fait pas une autre.
      await lire(false, "Anne Petit <anne@exemple.fr>", seul);
      expect(await tout()).toEqual([depart]);
      // Un autre du même nom, à une autre adresse, a la sienne.
      await lire(false, "Paul Durand <paul@exemple.org>", { ...avec, courriel: "paul@exemple.org" });
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([["paul@exemple.fr", 1], ["paul@exemple.org", 1]]);
    });
  });

  it("dans le même mail, nommée sans son adresse puis avec : une fiche, comptée une fois", async () => {
    await avecModele("entete7@exemple.fr", async ({ lire, personnes }) => {
      const seul = { nom: "Paul Durand", mails: [1] };
      await lire(false, "Paul Durand <paul@exemple.fr>", { ...seul, plus: [{ ...seul, courriel: "paul@exemple.fr" }, { ...seul, courriel: "paul@exemple.fr" }, seul] });
      expect(await personnes()).toEqual([{ nom: "Paul Durand", courriel: "paul@exemple.fr", vu: 1 }]);
    });
  });

  it("la fiche de son adresse passe avant celle de son nom", async () => {
    await avecModele("entete8@exemple.fr", async ({ m, lire, personnes }) => {
      for (const courriel of ["paul@exemple.org", null, "paul@exemple.fr"])
        m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'gmail_envoyes', 0, 0)", await m.c("Paul Durand", "personnes:nom"), courriel && (await m.c(courriel, "personnes:courriel")));
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([["paul@exemple.org", 1], [null, 3], ["paul@exemple.fr", 2]]);
    });
  });

  it("oubliée par le titulaire, les mails ne la ramènent pas, ni à son adresse ni par son nom seul", async () => {
    await avecModele("entete9@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      const relire = async () => {
        for (const recu of [true, false]) await lire(recu, "Paul Durand <paul@exemple.fr>", paul);
        await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      };
      await relire();
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await relire();
      expect(await personnes()).toEqual([]);
      // Un autre du même nom se note.
      await lire(false, "Paul Durand <paul@exemple.org>", { ...paul, courriel: "paul@exemple.org" });
      expect((await personnes()).map((x) => x.courriel)).toEqual(["paul@exemple.org"]);
    });
  });

  it("oubliée, redite par le titulaire, puis oubliée encore : les mails ne la ramènent pas", async () => {
    await avecModele("entete24@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      const relire = async () => {
        for (const recu of [true, false]) await lire(recu, "Paul Durand <paul@exemple.fr>", paul);
        await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      };
      const oublier = () => corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await relire();
      for (const courriel of [null, "paul@exemple.fr"]) {
        await oublier();
        await faire(m as never, "retenir", { fait: "Paul Durand est son associé.", personne: "Paul Durand", courriel, lien: "associé" }, undefined, undefined, undefined, false, undefined, [`Paul Durand ${courriel ?? ""} est mon associé.`]);
        // Confirmée, les mails n'y changent rien.
        await relire();
        expect(await personnes()).toEqual([{ nom: "Paul Durand", courriel, vu: 1 }]);
      }
      await oublier();
      await relire();
      expect(await personnes()).toEqual([]);
    });
  });

  it("oubliée sans adresse, elle ne revient avec aucune, même si un reçu porte son nom", async () => {
    await avecModele("entete10@exemple.fr", async ({ m, lire, personnes }) => {
      const [seul, recu] = [{ nom: "Paul Durand" }, { nom: "Paul Durand", courriel: "paul@exemple.org" }];
      await lire(true, "Paul Durand <paul@exemple.org>", recu);
      await lire(false, "Anne Petit <anne@exemple.fr>", seul);
      expect((await personnes()).map((x) => x.courriel)).toEqual(["paul@exemple.org", null]);
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes WHERE courriel_c IS NULL")[0].id as number, supprimer: true });
      await lire(false, "Anne Petit <anne@exemple.fr>", seul);
      for (const r of [true, false]) await lire(r, "Paul Durand <paul@exemple.fr>", { ...seul, courriel: "paul@exemple.fr" });
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([["paul@exemple.org", 1]]);
      // La fiche déjà là, à son adresse, continue.
      await lire(true, "Paul Durand <paul@exemple.org>", recu);
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([["paul@exemple.org", 2]]);
    });
  });

  it("oubliée sans adresse alors qu'un homonyme a la sienne, elle ne revient pas ; lui reste lu", async () => {
    await avecModele("entete12@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = (courriel: string) => lire(false, `Paul Durand <${courriel}>`, { nom: "Paul Durand", courriel });
      await paul("paul@exemple.org");
      m.sql("INSERT INTO personnes (nom_c, source, confirme, cree_le) VALUES (?, 'accueil', 1, ?)", await m.c("Paul Durand", "personnes:nom"), Date.now());
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes WHERE courriel_c IS NULL")[0].id as number, supprimer: true });
      for (const courriel of ["paul@exemple.fr", "paul@exemple.org"]) await paul(courriel);
      await lire(false, "paul@exemple.fr", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([["paul@exemple.org", 2]]);
      // Un mail à cet homonyme peut nommer quelqu'un d'autre.
      await lire(false, "Paul Durand <paul@exemple.org>", { nom: "Luc" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Paul Durand", "Luc"]);
    });
  });

  it("un reçu qui porte son nom n'empêche pas de le refuser", async () => {
    await avecModele("entete15@exemple.fr", async ({ m, lire, personnes }) => {
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      await lire(true, "Paul Durand <paul@exemple.org>", { nom: "Paul Durand", courriel: "paul@exemple.org" });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes ORDER BY id")[0].id as number, supprimer: true });
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      expect((await personnes()).map((x) => x.courriel)).toEqual(["paul@exemple.org"]);
    });
  });

  it("oubliée, elle ne revient pas non plus sous une partie de son nom", async () => {
    await avecModele("entete13@exemple.fr", async ({ m, lire, personnes }) => {
      const oublier = () => corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      await oublier();
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul" });
      // Dans un envoi à deux, ou sans mail cité.
      for (const deux of ["Paul Durand <paul@exemple.fr>, Anne Petit <anne@exemple.fr>", "anne@exemple.fr, paul@exemple.fr"]) await lire(false, deux, { nom: "Paul" });
      for (const nom of ["Paul D.", "P. Durand", "M. Durand", "Monsieur Durand"]) await lire(false, "Paul Durand <paul@exemple.fr>, Anne Petit <anne@exemple.fr>", { nom });
      await mailEnvoye(m, "Bonjour,\n\nÀ demain.", "Anne Petit <anne@exemple.fr>");
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul", mails: [1, 2] });
      for (const mails of [[], [7]]) await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul", mails });
      // Dans un mail qui ne va qu'à elle, un surnom est le sien.
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Popaul" });
      expect(await personnes()).toEqual([]);
      // Un en-tête sans adresse lisible ne désigne personne.
      await lire(false, "Anne Petit", { nom: "Zoé" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Zoé"]);
      await oublier();
      // Nommée dans un mail qui va aussi à quelqu'un d'autre, une autre personne se note.
      await lire(false, "paul@exemple.fr, Anne Petit <anne@exemple.fr>", { nom: "Luc" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Luc"]);
      await oublier();
      // Sans adresse connue, le nom écrit dans l'en-tête la désigne.
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Marie Blanc" });
      await oublier();
      for (const recu of [true, false]) await lire(recu, '"Marie Blanc" <marie@exemple.fr>', { nom: "Marie", courriel: "marie@exemple.fr" });
      await lire(false, "Marie Blanc <marie@exemple.fr>", { nom: "Marie" });
      for (const seule of [{ nom: "Marie", courriel: "marie@exemple.fr" }, { nom: "Marie" }]) await lire(false, "Marie Blanc <marie@exemple.fr>, Anne Petit <anne@exemple.fr>", seule);
      expect(await personnes()).toEqual([]);
      await lire(false, "Marie Blanc <marie@exemple.fr>, Anne Petit <anne@exemple.fr>", { nom: "Anne Petit", courriel: "anne@exemple.fr" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Anne Petit"]);
    });
  });

  it("oubliée pendant qu'un lot se lit, son adresse ne se pose pas sur un homonyme", async () => {
    await avecModele("entete14@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      await lire(true, "Paul Durand <paul@exemple.fr>", paul);
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Paul Durand" });
      await refuser(m as never, "une autre");
      const d = m.d;
      let oubli: Promise<void> | undefined;
      m.d = async (t, ou) => {
        const clair = await d.call(m, t, ou);
        if (ou === "reglages:refuses" && !oubli) await (oubli = corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes WHERE courriel_c IS NOT NULL")[0].id as number, supprimer: true }));
        return clair;
      };
      await lire(false, "Paul Durand <paul@exemple.fr>", paul);
      m.d = d;
      expect(oubli).toBeDefined();
      expect((await personnes()).map((x) => [x.courriel, x.vu])).toEqual([[null, 1]]);
    });
  });

  it("oubliée, elle n'emporte pas une autre personne nommée comme le domaine de son adresse, ou d'un seul de ses mots", async () => {
    await avecModele("entete17@exemple.fr", async ({ m, lire, personnes }) => {
      await lire(false, "Julie Roux <julie@durand.example>", { nom: "Julie Roux", courriel: "julie@durand.example" });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      for (const nom of ["Durand", "Julie Blanc", "Julie"]) await lire(false, "Marc Durand <marc@durand.example>, Julie Roux <julie@durand.example>", { nom });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Durand", "Julie Blanc"]);
    });
  });

  it("oubliée, un titre ou le domaine de son adresse la désigne, sauf si le nom est celui d'un autre destinataire", async () => {
    await avecModele("entete18@exemple.fr", async ({ m, lire, personnes }) => {
      const oublier = () => corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await lire(false, "paul@durand.example", { nom: "Paul", courriel: "paul@durand.example" });
      await oublier();
      for (const nom of ["Paul Durand", "Durand", "Prof. Durand"]) await lire(false, "paul@durand.example, Anne Petit <anne@exemple.fr>", { nom });
      expect(await personnes()).toEqual([]);
      await lire(false, "Martin Roux <martin@exemple.fr>", { nom: "Martin Roux", courriel: "martin@exemple.fr" });
      await oublier();
      // Son nom avec un titre, dans un mail qui ne va pas à elle.
      for (const nom of ["M. Martin Roux", "Dr.Martin Roux"]) await lire(false, "Anne Petit <anne@exemple.fr>", { nom });
      expect(await personnes()).toEqual([]);
      await lire(false, "Martin Roux <martin@exemple.fr>, Paul Martin <pm@exemple.fr>", { nom: "M. Martin" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["M. Martin"]);
      // Un prénom que deux destinataires portent peut être le sien.
      await lire(false, "Martin Roux <martin@exemple.fr>, Martin Blanc <mb@exemple.fr>", { nom: "Martin" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["M. Martin"]);
      await oublier();
      // Sans adresse connue, le titre écrit dans l'en-tête ne la cache pas.
      await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Marie Blanc" });
      await oublier();
      await lire(false, "Mme Marie Blanc <marie@exemple.fr>, Anne Petit <anne@exemple.fr>", { nom: "Marie" });
      await lire(false, "marie@exemple.fr", { nom: "Mme Marie Blanc", courriel: "marie@exemple.fr" });
      expect(await personnes()).toEqual([]);
    });
  });

  it("oubliée, elle ne revient pas sous un nom que porte aussi un autre destinataire", async () => {
    await avecModele("entete19@exemple.fr", async ({ m, lire, personnes }) => {
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      for (const [autre, noms] of [
        ["Claire Durand <claire@exemple.fr>", ["M. Durand", "Monsieur Durand", "Durand"]],
        ["Pierre Durand <pierre@exemple.fr>", ["P. Durand"]],
        ["Paul Dupont <pd@exemple.fr>", ["Paul D.", "M. Paul"]],
        ["Claire Paul <cp@exemple.fr>", ["Paul"]],
      ] as const)
        for (const nom of noms) for (const elle of ["Paul Durand", '"Durand, Paul"', "DURAND Paul", "PAUL DURAND", '"DURAND, PAUL"', "J-P Durand", "Garage Martin - Paul Durand", "Paul Durand (Garage SA)", "Paul Durand - Garage SA"].map((x) => `${x} <paul@exemple.fr>`)) await lire(false, `${elle}, ${autre}`, { nom });
      expect(await personnes()).toEqual([]);
      // Un nom qui désigne mieux l'autre reste le sien.
      await lire(false, "Paul Durand <paul@exemple.fr>, Claire Paul <cp@exemple.fr>", { nom: "Mme Paul" });
      await lire(false, "Paul Durand <paul@exemple.fr>, Claire Maître <cm@exemple.fr>", { nom: "Mme Maître" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Mme Paul", "Mme Maître"]);
    });
  });

  it("oubliée sans adresse, elle ne revient pas sous une autre écriture de son nom", async () => {
    await avecModele("entete21@exemple.fr", async ({ m, lire, personnes }) => {
      for (const [nom, ...ecritures] of [
        ["Jean-Marc Roux", "Jean Marc Roux", "ROUX Jean-Marc", '"Roux, Jean-Marc"'],
        ["Paolo D’Angelo", "Paolo D'Angelo"],
        ["Dr Blanc", "Dr. Blanc"],
        ["Vert", "M. Vert"],
        ["Mme Anne Petit", "Anne Petit", "Madame Anne Petit"],
      ]) {
        await lire(false, "Luc Noir <luc@exemple.fr>", { nom });
        await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
        for (const x of ecritures) await lire(false, `${x} <elle@exemple.org>`, { nom: x.replaceAll('"', ""), courriel: "elle@exemple.org" });
      }
      expect(await personnes()).toEqual([]);
      await lire(false, "Mme Blanc <mb@exemple.org>", { nom: "Mme Blanc", courriel: "mb@exemple.org" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["Mme Blanc"]);
    });
  });

  it("oubliée, son nom de famille est aussi un titre", async () => {
    await avecModele("entete22@exemple.fr", async ({ m, lire, personnes }) => {
      await lire(false, "Claire Maître <cm@exemple.fr>", { nom: "Claire Maître", courriel: "cm@exemple.fr" });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await lire(false, "Claire Maître <cm@exemple.fr>, Anne Petit <anne@exemple.fr>", { nom: "Mme Maître" });
      expect(await personnes()).toEqual([]);
    });
  });

  it("un nom seul rejoint la fiche du même nom écrit autrement ; une adresse ne s'y pose pas", async () => {
    await avecModele("entete23@exemple.fr", async ({ m, lire, personnes }) => {
      for (const [nom, courriel] of [["Paul Durand", "paul@exemple.fr"], ["DURAND Paul", "paul.durand@exemple.org"]]) await lire(false, `${nom} <${courriel}>`, { nom, courriel });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes ORDER BY id")[0].id as number, supprimer: true });
      await lire(false, "Luc Noir <luc@exemple.fr>", { nom: "Paul Durand" });
      expect((await personnes()).map((x) => x.nom)).toEqual(["DURAND Paul"]);
      await lire(false, "Luc Noir <luc@exemple.fr>", { nom: "Thomas Martin" });
      await lire(false, "Martin Thomas <mt@exemple.fr>", { nom: "Martin Thomas", courriel: "mt@exemple.fr" });
      expect((await personnes()).map((x) => [x.nom, x.courriel || null])).toEqual([["DURAND Paul", "paul.durand@exemple.org"], ["Thomas Martin", null], ["Martin Thomas", "mt@exemple.fr"]]);
    });
  });

  it("oubliée, le domaine de son adresse ne désigne qu'elle, et seulement si l'en-tête n'a pas son nom entier", async () => {
    await avecModele("entete20@exemple.fr", async ({ m, lire, personnes }) => {
      const oublier = async (nom: string, courriel: string) => {
        await lire(false, `${nom} <${courriel}>`, { nom, courriel });
        await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes ORDER BY id DESC")[0].id as number, supprimer: true });
      };
      await oublier("Paul", "paul@durand.ch");
      await lire(false, "paul@durand.ch, Anne Petit <anne@exemple.fr>", { nom: "Paul D." });
      expect(await personnes()).toEqual([]);
      await oublier("Paul Roux", "paul.roux@garage-martin.ch");
      await lire(false, "paul@durand.ch, Claire <claire@durand.ch>", { nom: "C. Durand" });
      await lire(false, "paul@durand.ch, Pierre Durand <pierre@exemple.fr>", { nom: "M. P. Durand" });
      for (const nom of ["M. Martin", "Garage Martin"]) await lire(false, "Paul Roux <paul.roux@garage-martin.ch>, Anne Petit <anne@exemple.fr>", { nom });
      expect((await personnes()).map((x) => x.nom)).toEqual(["C. Durand", "M. P. Durand", "M. Martin", "Garage Martin"]);
    });
  });

  it("confirmée pendant qu'un lot se lit, elle ne change plus", async () => {
    await avecModele("entete16@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      await lire(false, "Paul Durand <paul@exemple.fr>", paul);
      const c = m.c;
      m.c = async (t, ou) => {
        if (ou === "personnes:lien") m.sql("UPDATE personnes SET confirme = 1");
        return c.call(m, t, ou);
      };
      await lire(false, "Paul Durand <paul@exemple.fr>", { ...paul, lien: "client" });
      m.c = c;
      expect(await personnes()).toEqual([{ ...paul, vu: 1 }]);
      expect(m.sql("SELECT confirme, lien_c FROM personnes")).toEqual([{ confirme: 1, lien_c: null }]);
    });
  });

  it("oubliée pendant qu'un lot se lit, elle ne revient pas", async () => {
    await avecModele("entete11@exemple.fr", async ({ m, lire, personnes }) => {
      const paul = { nom: "Paul Durand", courriel: "paul@exemple.fr" };
      await lire(false, "Paul Durand <paul@exemple.fr>", paul);
      await refuser(m as never, "une autre");
      const d = m.d;
      let oubli: Promise<void> | undefined;
      m.d = async (t, ou) => {
        const clair = await d.call(m, t, ou);
        if (ou === "reglages:refuses" && !oubli) await (oubli = corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true }));
        return clair;
      };
      await lire(false, "Paul Durand <paul@exemple.fr>", paul);
      m.d = d;
      expect(oubli).toBeDefined();
      expect(await personnes()).toEqual([]);
    });
  });

  it("oubliée, revenue par son nom seul, oubliée encore : un mail à son adresse ne la ramène pas", async () => {
    await avecModele("entete25@exemple.fr", async ({ m, lire, personnes }) => {
      const oublier = () => corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      await lire(false, "Paul Durand <paul@exemple.fr>", { nom: "Paul Durand", courriel: "paul@exemple.fr" });
      await oublier();
      await faire(m as never, "retenir", { fait: "Paul Durand est son associé.", personne: "Paul Durand", lien: "associé" }, undefined, undefined, undefined, false, undefined, ["Paul Durand est mon associé."]);
      await oublier();
      for (const entete of ["paul@exemple.fr", "Garage SA <paul@exemple.fr>"]) for (const nom of ["Paul", "P. Durand"]) await lire(false, entete, { nom, courriel: "paul@exemple.fr" });
      expect(await personnes()).toEqual([]);
    });
  });

  it("oubliée sans adresse sous « Paul Durand, Garage SA », elle ne revient pas sans sa société", async () => {
    await avecModele("entete26@exemple.fr", async ({ m, lire, personnes }) => {
      await lire(false, "Luc Noir <luc@exemple.fr>", { nom: "Paul Durand, Garage SA" });
      await corrigerPortrait(m as never, { genre: "personne", id: m.sql("SELECT id FROM personnes")[0].id as number, supprimer: true });
      for (const nom of ["Paul Durand", "Paul Durand (Garage SA)"]) await lire(false, `${nom} <paul@exemple.fr>`, { nom, courriel: "paul@exemple.fr" });
      expect(await personnes()).toEqual([]);
    });
  });

  describe("ce qui nomme une personne oubliée ne s'écrit pas", () => {
    const ENTETE = "Paul Durand <paul@exemple.fr>";
    const SALUT = "Salut Paul, je te confirme le rendez-vous de jeudi.";
    const CORPS = `${SALUT}\n\nPaul Durand reste mon associé.\n\nCamille`;
    const RESTE = {
      faits: [{ attribut: "associé", valeur: "Paul Durand", mail: 1 }, { attribut: "avis de M. Durand", valeur: "favorable", mail: 1 }],
      exemples: [{ mail: 1, registre: "pro", texte: SALUT }],
      decisions: [["Paul Durand propose un rendez-vous", "Accepter"], ["Un rendez-vous", "Voir M. Durand"], ["Un devis", "Accepter", "M. Durand le demande"]].map(([situation, choix, raison]) => ({ situation, choix, raison, mail: 1 })),
    };
    const ecrit = async (m: Magasin) => {
      const lire = async (table: string, champ: string) => Promise.all(m.sql(`SELECT ${champ}_c AS c FROM ${table} ORDER BY id`).map((x) => m.d(x.c, `${table}:${champ}`)));
      return { personnes: await lire("personnes", "nom"), faits: await lire("faits", "valeur"), exemples: await lire("exemples", "texte"), decisions: await lire("decisions", "situation") };
    };
    const RIEN = { personnes: [], faits: [], exemples: [], decisions: [] };
    const personne = async (m: Magasin, nom: string, courriel: string | null, source = "gmail_envoyes", confirme = 0) => {
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, ?, ?, ?)", await m.c(nom, "personnes:nom"), courriel && (await m.c(courriel, "personnes:courriel")), source, confirme, Date.now());
      return m.dernier();
    };
    const oublier = (m: Magasin, id: number) => corrigerPortrait(m as never, { genre: "personne", id, supprimer: true });
    /** Sur une seule instance, vidée à chaque essai : un fichier d'essais n'a que cinquante inscriptions (PLACES_GRATUITES). */
    const vide = (f: Parameters<typeof avecModele<void>>[1]) =>
      avecModele("nomme@exemple.fr", async (x) => {
        for (const table of ["personnes", "faits", "exemples", "decisions", "questions", "mails"]) x.m.sql(`DELETE FROM ${table}`);
        x.m.sql("DELETE FROM reglages WHERE cle IN ('refuses_c', 'noms_c')");
        return f(x);
      });

    it.each<[string, string | null]>([
      ["Paul Durand", "paul@exemple.fr"],
      ["Paul Durand", null],
      ["DURAND Paul", "paul@exemple.fr"],
      ["DURAND Paul", null],
      ["Durand, Paul", "paul@exemple.fr"],
    ])("« %s » (adresse : %s), dans un mail lu après ; revenue, si", async (nom, courriel) => {
      await vide(async ({ m, lire }) => {
        await oublier(m, await personne(m, nom, courriel));
        await lire(false, ENTETE, { nom: "Paul Durand", courriel: "paul@exemple.fr", reste: RESTE }, CORPS);
        expect(await ecrit(m)).toEqual(RIEN);
        await faire(m as never, "retenir", { fait: "x", personne: "Paul Durand", lien: "associé" }, undefined, undefined, undefined, false, undefined, ["Paul Durand est mon associé."]);
        await lire(false, ENTETE, { nom: "Paul Durand", courriel: "paul@exemple.fr", reste: RESTE }, CORPS);
        expect(await ecrit(m)).toEqual({ personnes: ["Paul Durand"], faits: RESTE.faits.map((f) => f.valeur), exemples: [SALUT], decisions: RESTE.decisions.map((d) => d.situation) });
      });
    });

    it("connue par un reçu : son nom entier, s'il est sûrement celui d'une personne, ou son adresse, service utilisé compris", async () => {
      await vide(async ({ m, lire }) => {
        for (const nom of ["Paul Durand", "Crédit Agricole"]) await oublier(m, await personne(m, nom, `${nom.slice(0, 4).toLowerCase()}@exemple.fr`, "gmail_recus"));
        const reste = { ...RESTE, faits: [...RESTE.faits, { attribut: "contact", valeur: "paul@exemple.fr", mail: 1 }] };
        await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Anne Petit", courriel: "anne@exemple.fr", reste }, CORPS);
        expect(await ecrit(m)).toEqual({ personnes: ["Anne Petit"], faits: ["favorable"], exemples: [SALUT], decisions: ["Un rendez-vous", "Un devis"] });
        await lire(true, "Boutique <boutique@exemple.fr>", { nom: "Boutique", courriel: "boutique@exemple.fr", reste: { services: ["Paul Durand", "Crédit Agricole"].map((nom) => ({ nom, mail: 1 })) } });
        expect((await ecrit(m)).faits).toEqual(["favorable", "Crédit Agricole"]);
      });
    });

    it("ce que porte aussi une fiche qui reste, ou le prénom du titulaire, ne la désigne pas", async () => {
      await vide(async ({ m, lire }) => {
        await personne(m, "Paul Martin", "pm@exemple.fr");
        for (const nom of ["Paul Durand", "Camille Roux"]) await oublier(m, await personne(m, nom, `${nom.slice(0, 4).toLowerCase()}@exemple.fr`));
        const signe = "Merci pour tout, à demain. Camille";
        await lire(false, ENTETE, { nom: "Paul Durand", courriel: "paul@exemple.fr", reste: { ...RESTE, exemples: [...RESTE.exemples, { mail: 1, texte: signe }] } }, `${CORPS}\n\n${signe}`);
        expect(await ecrit(m)).toEqual({ ...RIEN, personnes: ["Paul Martin"], exemples: [SALUT, signe] });
      });
    });

    it("un exemple garde les fins de ligne de son mail, lignes vides comprises, sauf celle qui coupe un nom", async () => {
      await vide(async ({ m, lire }) => {
        const corps = "Bonjour Luc,\r\n\r\n  Je vous confirme le   rendez-vous de jeudi prochain à dix heures avec M.\r\nDurand, devant l'entrée du garage de la rue des Alpes, comme convenu hier.\r\n\r\nMerci\r\nBonne soirée à vous et à toute l'équipe du garage des Alpes, SA\r\nCamille";
        const fin = "Merci\nBonne soirée à vous et à toute l'équipe du garage des Alpes, SA\nCamille";
        const textes = ["Merci Bonne soirée à vous, Zoé", corps, fin.replaceAll("\n", " ")];
        await lire(false, "Luc Noir <luc@exemple.fr>", { nom: "Luc Noir", courriel: "luc@exemple.fr", reste: { exemples: textes.map((texte) => ({ mail: 1, texte })) } }, corps);
        expect((await ecrit(m)).exemples).toEqual([
          `Bonjour Luc,\n\nJe vous confirme le rendez-vous de jeudi prochain à dix heures avec M. Durand, devant l'entrée du garage de la rue des Alpes, comme convenu hier.\n\n${fin}`,
          fin,
        ]);
      });
    });

    const LONG = "Je vous confirme que nous avons bien reçu les documents et que le dossier sera traité dans les prochains jours par toute l'équipe";
    it.each<[string, string, boolean]>([
      ["Bonne Table", "Je vous rappelle jeudi.\nMerci\nBonne soirée,\nCamille", true],
      ["Camille Roux Architecte", "Je vous rappelle demain.\nBonne journée\nCamille Roux Architecte", true],
      ["Hans Keller", "Sehr geehrter Herr Keller\nDie Offerte ist bereit.", false],
      ["Hans Keller", "Lieber Hans\n\nDie Offerte ist bereit.", false],
      ["Paul Durand", "Le devis part demain, je l'ai relu ce matin, et j'en ai parlé avec M.\nDurand au téléphone.", false],
      ["Paul Durand", "Je confirme le rendez-vous de jeudi, à dix heures, avec M.\nDurand devant le garage.", false],
      ["Paul Durand", "Je confirme le rendez-vous de jeudi, à dix heures, avec M. Paul\nDurand devant le garage.", false],
      ["Hans Keller", "Der Termin am Donnerstag um zehn Uhr ist bestätigt, mit Herrn Hans\nKeller vor der Garage.", false],
      ["Hans Keller", "Der Termin am Donnerstag um zehn Uhr ist bestätigt, mit Ing.\nKeller vor der Garage.", false],
      ["Peter Müller", "Der Vertrag liegt seit Donnerstag im Büro, unterschrieben von Hans\nPeter Müller und Luc Noir.", true],
      ["Paul Durand", "Je vous confirme que la réunion de jeudi se tient avec Luc et Paul.\nDurand SA envoie le devis.", true],
      ["Pierre Martin", "Le chantier avance bien, et nous avons reçu hier toute la pierre\nMartin SA envoie la facture.", true],
      ["Anna Rossi", "Le devis part demain, je l'ai relu ce matin avec la Dott.ssa\nRossi au téléphone.", false],
      ["Anne de la Tour", "Le devis part demain, je l'ai relu ce matin, avec les plans, avec Mme\nde la Tour au téléphone.", false],
      ["Anne de la Tour", "Le devis part demain, je l'ai relu ce matin avec Mme de la\nTour au téléphone.", false],
      ["Camille Roux Architecte", `${LONG}\nCamille Roux Architecte`, true],
      ["Bonne Table", `${LONG} Merci\nBonne soirée,\nCamille`, true],
      ["Hans Keller", `${LONG}, Herr Keller\nDie Offerte ist bereit.`, false],
      ["Éric Petit", "Bonjour Madame\nPetit rappel pour le devis de mardi.", true],
      ["Paul Martin", "Je serai là avec Claire et Paul\n\nMartin a appelé ce matin.", true],
    ])("« %s » : l'exemple se juge ligne par ligne, oubliée avant ou après (%j)", async (nom, corps, reste) => {
      for (const avant of [true, false])
        await vide(async ({ m, lire }) => {
          (m as unknown as { poser(cle: string, valeur: string): void }).poser("noms_c", await m.c(JSON.stringify(["Camille Roux"]), "reglages:noms"));
          const id = await personne(m, nom, "fiche@exemple.fr");
          if (avant) await oublier(m, id);
          await lire(false, "Luc Noir <luc@exemple.fr>", { nom: "Luc Noir", courriel: "luc@exemple.fr", reste: { exemples: [{ mail: 1, texte: corps.replace(/\s+/g, " ") }] } }, corps);
          if (!avant) {
            expect((await ecrit(m)).exemples).toHaveLength(1);
            await oublier(m, id);
          }
          expect((await ecrit(m)).exemples).toHaveLength(reste ? 1 : 0);
        });
    });

    it.each(["avant", "pendant qu'il se chiffre"])("dans les exemples de la boîte d'exemple non plus (oubliée %s)", async (quand) => {
      await vide(async ({ m }) => {
        const id = await personne(m, "Paul Durand", "paul@exemple.fr");
        const c = m.c;
        let oubli: Promise<void> | undefined;
        if (quand === "avant") await (oubli = oublier(m, id));
        m.c = async (t, ou) => {
          const chiffre = await c.call(m, t, ou);
          if (ou === "exemples:texte" && !oubli) await (oubli = oublier(m, id));
          return chiffre;
        };
        for (const corps of [CORPS, "Merci Anne, à demain."]) m.sql("UPDATE mails SET source = NULL WHERE id = ?", await mailEnvoye(m, corps));
        expect(await extraireLot(m as never, lot(m) as never, false)).toBe("fait");
        m.c = c;
        expect((await ecrit(m)).exemples).toEqual(["Merci Anne, à demain."]);
      });
    });

    it.each(["personnes:nom", "faits:valeur", "exemples:texte", "decisions:choix", "les fiches relues"])("oubliée pendant un lot : « %s »", async (quand) => {
      await vide(async ({ m, lire }) => {
        const id = await personne(m, "Paul Durand", "paul@exemple.fr", "gmail_envoyes", 1);
        // Un refus d'avant : les fiches se relisent déjà, et de nouveau quand la liste change.
        await refuser(m as never, "p*anne petit");
        const { c, d } = m;
        let [oubli, faits]: [Promise<void> | undefined, number] = [undefined, 0];
        m.c = async (t, ou) => {
          const chiffre = await c.call(m, t, ou);
          faits += ou === "faits:valeur" ? 1 : 0;
          if (ou === quand && !oubli) await (oubli = oublier(m, id));
          return chiffre;
        };
        m.d = async (x, ou) => {
          const clair = await d.call(m, x, ou);
          if (quand === "les fiches relues" && ou === "personnes:nom" && faits && !oubli) await (oubli = oublier(m, id));
          return clair;
        };
        const mail = quand === "les fiches relues" ? RESTE : { ...RESTE, faits: [{ attribut: "ville", valeur: "Lyon", mail: 1 }, ...RESTE.faits] };
        await lire(false, ENTETE, { nom: "Luc Noir", courriel: "paul@exemple.fr", plus: [{ nom: "Luc", mails: [1] }], reste: mail }, CORPS);
        Object.assign(m, { c, d });
        expect(oubli).toBeDefined();
        expect({ ...(await ecrit(m)), personnes: [] }).toEqual({ ...RIEN, faits: quand === "les fiches relues" ? [] : ["Lyon"] });
      });
    });

    it("sa fiche, qu'un oubli n'a pas encore effacée, ne la protège pas", async () => {
      await vide(async ({ m, lire }) => {
        const id = await personne(m, "Paul Durand", "paul@exemple.fr");
        m.sql("INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, 'gmail_envoyes', 1, 0, 1)", await m.c("ville", "faits:attribut"), await m.c("Lyon", "faits:valeur"));
        // L'oubli a relu les exemples et les décisions ; il s'arrête au premier fait lu, le temps d'un lot.
        let [arrive, repart] = [() => {}, () => {}];
        const [aLui, auLot] = [new Promise<void>((r) => (arrive = r)), new Promise<void>((r) => (repart = r))];
        let faits = 0;
        const lent = new Proxy(m, { get: (t, k) => (k === "d" ? async (x: string, ou: string) => (ou === "faits:valeur" && !faits++ && (arrive(), await auLot), t.d(x, ou)) : t[k as keyof Magasin]) });
        const oubli = oublier(lent, id);
        await aLui;
        await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Anne Petit", courriel: "anne@exemple.fr", reste: RESTE }, CORPS);
        repart();
        await oubli;
        expect(await ecrit(m)).toEqual({ ...RIEN, personnes: ["Anne Petit"], faits: ["Lyon"] });
        // Son numéro peut servir à une autre : elle compte.
        m.sql("INSERT INTO personnes (id, nom_c, source, confirme, cree_le) VALUES (?, ?, 'gmail_envoyes', 0, 1)", id, await m.c("Paul Martin", "personnes:nom"));
        await lire(false, ENTETE, { nom: "Paul Durand", courriel: "paul@exemple.fr", reste: { exemples: RESTE.exemples } }, CORPS);
        expect((await ecrit(m)).exemples).toEqual([SALUT]);
      });
    });

    it("les fiches se relisent une fois par lot, quel que soit le nombre d'éléments, et jamais sans refus", async () => {
      await vide(async ({ m, lire }) => {
        await personne(m, "Anne Petit", "anne@exemple.fr");
        const id = await personne(m, "Paul Durand", "paul@exemple.fr");
        const lus: number[] = [];
        const d = m.d;
        for (const n of [2, 1, 6]) {
          if (n === 1) await oublier(m, id);
          let k = 0;
          m.d = (x, ou) => ((k += ou === "personnes:nom" ? 1 : 0), d.call(m, x, ou));
          await lire(false, "Anne Petit <anne@exemple.fr>", { nom: "Anne Petit", courriel: "anne@exemple.fr", reste: { faits: Array.from({ length: n }, (_, i) => ({ attribut: `ville ${n} ${i}`, valeur: "Lyon", mail: 1 })) } });
          m.d = d;
          lus.push(k);
        }
        // Un lot lit chaque fiche deux fois (l'index, les noms connus), et une de plus pour les refus : deux fiches, puis une.
        expect(lus).toEqual([4, 3, 3]);
        expect((await ecrit(m)).faits).toHaveLength(9);
      });
    });
  });

  it("par l'instance : un « Retirer » pendant qu'un lot se lit", async () => {
    const { titulaire } = await inscrire("retirer-instance@exemple.fr");
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
      const instance = o as unknown as { m: Magasin; enSerie<T>(f: () => Promise<T>): Promise<T>; corriger(g: object): Promise<void> };
      const vrai = instance.m;
      vrai.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'gmail_envoyes', 0, 1)", await vrai.c("Paul Durand", "personnes:nom"), await vrai.c("paul@exemple.fr", "personnes:courriel"));
      const id = vrai.dernier();
      const rendu = { personnes: [{ nom: "Paul Durand", courriel: "paul@exemple.fr", mails: [1] }], faits: [{ attribut: "associé", valeur: "Paul Durand", mail: 1 }], exemples: [{ mail: 1, texte: "Salut Paul, je te confirme le rendez-vous." }], decisions: [{ situation: "Une demande de M. Durand", choix: "Accepter", mail: 1 }] };
      const generer = async () => (await instance.corriger({ genre: "personne", id, supprimer: true }), { cout: 0, route: "maison", arret: "fin", blocs: [{ type: "texte", texte: JSON.stringify(rendu) }] });
      const m = new Proxy(vrai, { get: (t, k) => (k === "env" ? { ...(t as unknown as { env: object }).env, PASSERELLE: { generer } } : typeof t[k as keyof Magasin] === "function" ? (t[k as keyof Magasin] as () => unknown).bind(t) : t[k as keyof Magasin]) });
      await mailEnvoye(m, "Salut Paul, je te confirme le rendez-vous.");
      await instance.enSerie(() => extraireLot(m as never, lot(m) as never, false));
      for (const table of ["personnes", "faits", "exemples", "decisions"]) expect([table, vrai.sql(`SELECT COUNT(*) AS n FROM ${table}`)[0].n]).toEqual([table, 0]);
    });
  });
});

describe("la consolidation de nuit", () => {
  it("deux adresses sont deux personnes : le « non » à l'une ne touche pas l'autre", async () => {
    const { titulaire } = await inscrire("andre@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const courriels = async () => (await Promise.all(m.sql("SELECT courriel_c FROM personnes ORDER BY id").map((x) => m.d(x.courriel_c, "personnes:courriel")))).sort();
      const ecrire = async (n: number) => {
        for (const a of ["René Blanc <rené@exemple.fr>", "Rene Blanc <rene@exemple.fr>", "André Roux <andré@exemple.fr>"])
          for (let i = 0; i < n; i++) await mailEnvoye(m, "Bonjour,\n\nÀ demain.\n\nCamille", a);
        await extraireLot(m as never, lot(m) as never, false);
      };
      await ecrire(3);
      // La même adresse, écrite en capitales ou sous son autre forme Unicode : la même personne.
      for (const a of ["Rene Blanc <RENE@exemple.fr>", "René Blanc <rené@exemple.fr>".normalize("NFD")]) await mailEnvoye(m, "Bonjour,\n\nÀ demain.\n\nCamille", a);
      await extraireLot(m as never, lot(m) as never, false);
      const lues = await courriels();
      await consolider(m as never);
      const consolidees = await courriels();
      for (const q of m.sql("SELECT id, texte_c FROM questions WHERE genre = 'personne'"))
        if ((await m.d(q.texte_c, "questions:texte")).includes("(rené@exemple.fr)")) await repondre(m as never, q.id, false);
      await ecrire(1);
      return { lues, consolidees, apresLeNon: await courriels(), vu: m.sql("SELECT vu FROM personnes ORDER BY vu").map((x) => x.vu) };
    });
    const toutes = ["andré@exemple.fr", "rene@exemple.fr", "rené@exemple.fr"];
    expect(r.lues).toEqual(toutes);
    expect(r.consolidees).toEqual(toutes);
    expect(r.apresLeNon).toEqual(["andré@exemple.fr", "rene@exemple.fr"]);
    expect(r.vu).toEqual([4, 5]);
  });

  it("deux personnes fondues : la question est reposée, au nom et à l'adresse que le « oui » confirme", async () => {
    const { titulaire } = await inscrire("consolidation3@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const poser = async (nom: string, courriel: string | null, vu: number) => {
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, ?, ?, 0.3)",
          await m.c(nom, "personnes:nom"),
          courriel ? await m.c(courriel, "personnes:courriel") : null,
          Date.now(),
          vu,
        );
        return m.dernier();
      };
      const questions = async () =>
        Promise.all(m.sql("SELECT id, texte_c FROM questions WHERE genre = 'personne'").map(async (q) => ({ id: q.id as number, texte: await m.d(q.texte_c, "questions:texte") })));
      const ancienne = await poser("Paul D.", null, 1);
      await poser("Paul Durand", "paul@exemple.fr", 3);
      await consolider(m as never);
      // Une question d'avant, au premier numéro de la table.
      m.sql("UPDATE questions SET id = 1");
      const avant = await questions();
      // L'adresse de la plus ancienne arrive : les deux n'en font qu'une, la plus ancienne.
      m.sql("UPDATE personnes SET courriel_c = ? WHERE id = ?", await m.c("paul@exemple.fr", "personnes:courriel"), ancienne);
      await consolider(m as never);
      const apres = await questions();
      // Un écran resté ouvert montre encore la question d'avant : son numéro n'est celui d'aucune autre.
      const surLAncienne = await repondre(m as never, avant[0].id, true).then(() => "fait", (e: Error) => e.message);
      await repondre(m as never, apres[0].id, true);
      // Fondue dans une personne déjà confirmée, elle n'a plus rien à demander.
      const doublon = await poser("P. Durand", "paul@exemple.fr", 3);
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('personne', ?, ?, 'gmail_envoyes', ?)", doublon, await m.c("?", "questions:texte"), Date.now());
      await consolider(m as never);
      const confirmees = await Promise.all(m.sql("SELECT nom_c FROM personnes WHERE confirme = 1").map((x) => m.d(x.nom_c, "personnes:nom")));
      return { avant: avant.map((q) => q.texte), apres: apres.map((q) => q.texte), surLAncienne, confirmees, reste: await questions() };
    });
    expect(r.avant).toEqual(["Paul Durand (paul@exemple.fr) : je l'ai lu dans 3 de vos mails. C'est juste ?"]);
    expect(r.apres).toEqual(["Paul D. (paul@exemple.fr) : je l'ai lu dans 4 de vos mails. C'est juste ?"]);
    expect(r.surLAncienne).toBe("question introuvable");
    expect(r.confirmees).toEqual(["Paul D."]);
    expect(r.reste).toEqual([]);
  });

  it("deux faits fondus : le « oui » confirme la valeur que la question cite", async () => {
    const { titulaire } = await inscrire("consolidation4@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const poser = async (valeur: string, confirme: 0 | 1) => {
        m.sql(
          "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le, vu) VALUES (?, ?, ?, 0.3, ?, ?, 1)",
          await m.c("ville", "faits:attribut"),
          await m.c(valeur, "faits:valeur"),
          confirme ? "accueil" : "gmail_envoyes",
          confirme,
          Date.now(),
        );
        return m.dernier();
      };
      const dit = await poser("Genève", 1);
      await poser("orleans", 0);
      const lu = await poser("Orléans", 0);
      const texte = "Vous m'avez dit « ville : Genève ». Un mail dit « Orléans ». Je remplace ?";
      m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES ('conflit', ?, ?, ?, 'gmail_envoyes', ?)", lu, dit, await m.c(texte, "questions:texte"), Date.now());
      await consolider(m as never);
      const q = m.sql("SELECT id, texte_c FROM questions");
      const posee = await Promise.all(q.map((x) => m.d(x.texte_c, "questions:texte")));
      await repondre(m as never, q[0].id, true);
      return { texte, posee, faits: await Promise.all(m.sql("SELECT valeur_c, confirme, vu FROM faits").map(async (f) => [await m.d(f.valeur_c, "faits:valeur"), f.confirme, f.vu])) };
    });
    expect(r.posee).toEqual([r.texte]);
    expect(r.faits).toEqual([["Orléans", 1, 2]]);
  });

  it("une adresse lue dans un reçu ne se pose jamais sur une personne connue ; posée depuis un envoyé, la question est reposée avec elle", async () => {
    const { titulaire } = await inscrire("consolidation2@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      // Une personne lue dans trois envoyés, sans adresse : sa question est posée sans adresse.
      m.sql("INSERT INTO personnes (nom_c, source, confirme, cree_le, vu, certitude) VALUES (?, 'gmail_envoyes', 0, ?, 3, 0.6)", await m.c("Paul Durand", "personnes:nom"), Date.now());
      const paul = m.dernier();
      await consolider(m as never);
      const questions = async () =>
        Promise.all(m.sql("SELECT id, texte_c FROM questions WHERE genre = 'personne' AND ref = ?", paul).map(async (q) => ({ id: q.id as number, texte: await m.d(q.texte_c, "questions:texte") })));
      const posee = await questions();
      const courriel = async () => {
        const c = m.sql("SELECT courriel_c FROM personnes WHERE id = ?", paul)[0].courriel_c;
        return c ? m.d(c, "personnes:courriel") : null;
      };
      // Un tiers signe du nom de Paul, depuis une autre adresse.
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('recu', ?, ?, ?, ?, ?, 1, 0, 'r-tiers', 'gmail_recus')",
        await m.c("Paul Durand <paul.durand@example.org>", "mails:de"),
        await m.c("camille@gmail.example", "mails:a"),
        await m.c("Bonjour", "mails:sujet"),
        await m.c("Bonjour Camille.", "mails:corps"),
        Date.now(),
      );
      await extraireLot(m as never, lot(m) as never, true);
      const apresRecu = { courriel: await courriel(), questions: (await questions()).map((q) => q.id) };
      // Le titulaire écrit à Paul : l'adresse se pose, la question posée sans elle s'efface.
      await mailEnvoye(m, "Voici le devis 1. Écrit à Lyon.", "Paul Durand <paul@example.com>");
      await extraireLot(m as never, lot(m) as never, false);
      const apresEnvoye = { courriel: await courriel(), questions: (await questions()).length };
      // Reposée quand trois envoyés portent cette adresse.
      await consolider(m as never);
      expect(await questions()).toEqual([]);
      for (let i = 0; i < 2; i++) {
        await mailEnvoye(m, "Voici le devis 1. Écrit à Lyon.", "Paul Durand <paul@example.com>");
        await extraireLot(m as never, lot(m) as never, false);
      }
      await consolider(m as never);
      const reposee = await questions();
      await repondre(m as never, reposee[0].id, true);
      const { adressesConfirmees } = await import("../src/titulaire/moteur");
      return { posee: posee.map((q) => q.texte), apresRecu, apresEnvoye, reposee: reposee.map((q) => q.texte), sures: [...(await adressesConfirmees(m as never))] };
    });
    expect(r.posee).toEqual(["Paul Durand : je l'ai lu dans 3 de vos mails. C'est juste ?"]);
    expect(r.apresRecu.courriel).toBeNull();
    expect(r.apresRecu.questions).toHaveLength(1);
    expect(r.apresEnvoye).toEqual({ courriel: "paul@example.com", questions: 0 });
    expect(r.reposee).toHaveLength(1);
    expect(r.reposee[0]).toContain("Paul Durand (paul@example.com)");
    expect(r.sures).toContain("paul@example.com");
    expect(r.sures).not.toContain("paul.durand@example.org");
  });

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
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, ?, 4, 0.1)",
          await m.c(nom as string, "personnes:nom"),
          courriel ? await m.c(courriel, "personnes:courriel") : null,
          Date.now(),
        );
      // Une personne confirmée, et un doublon déduit d'elle : la confirmée reste, le doublon s'y fond.
      for (const confirme of [1, 0])
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, ?, ?, 2, 1)",
          await m.c("Anne", "personnes:nom"),
          await m.c("anne@exemple.fr", "personnes:courriel"),
          confirme ? "accueil" : "gmail_envoyes",
          confirme,
          Date.now(),
        );
      for (let i = 0; i < 4; i++)
        m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES ('mail:pro', ?, 'gmail_envoyes', ?, ?)", await m.c(`Exemple ${i}`, "exemples:texte"), Date.now(), i / 10);
    });
    const paulAvant = await dans(titulaire, async (m) => {
      for (const x of m.sql("SELECT nom_c, vu FROM personnes")) if ((await m.d(x.nom_c, "personnes:nom")) === "Paul Durand") return x.vu as number;
      return 0;
    });
    await jouer(titulaire, "consolidation", 1);
    const apres = await dans(titulaire, async (m) => ({
      paul: m.sql("SELECT vu FROM personnes WHERE source = 'gmail_envoyes'").length,
      personnes: Object.fromEntries(
        await Promise.all(m.sql("SELECT nom_c, vu, certitude, confirme FROM personnes").map(async (x) => [await m.d(x.nom_c, "personnes:nom"), [x.vu, x.certitude, x.confirme]])),
      ),
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE contexte = 'mail:pro'")[0].n,
      questions: m.sql("SELECT genre, etat FROM questions"),
      suivante: m.sql("SELECT quand FROM echeances WHERE genre = 'consolidation'")[0]?.quand,
    }));
    // Paul et Paul D. ne font qu'un, Marc Petit aussi : 2 + 5 - 2 personnes ; Anne, confirmée, garde sa ligne.
    expect(apres.paul).toBe(5);
    expect(apres.personnes["Paul Durand"][0]).toBe(paulAvant + 4);
    expect(apres.personnes["Marc Petit"]).toEqual([8, certitudeDe(8), 0]);
    expect(apres.personnes["Léa"]).toEqual([4, certitudeDe(4), 0]);
    expect(apres.personnes.Anne).toEqual([2, 1, 1]);
    expect(Object.keys(apres.personnes)).toHaveLength(6);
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
    expect(await point()).toContain("J'ai 3 questions pour vous.");
    expect(await point()).not.toContain("question");
    // Répondre : oui confirme la personne, non l'oublie.
    const q = (await appel("/questions", jeton)).corps as Json[];
    expect(q.every((x) => x.etat === "posee" && /je l'ai lu dans \d+ de vos mails\. C'est juste \?$/.test(x.texte))).toBe(true);
    await appel("/questions/repondre", jeton, { id: q[0].id, oui: true });
    await appel("/questions/repondre", jeton, { id: q[1].id, oui: false });
    const p = (await appel("/portrait", jeton)).corps.personnes as Json[];
    expect(p.filter((x) => x.confirme)).toHaveLength(2);
    expect(p).toHaveLength(5);
    // Une nuit de plus : les questions répondues ne reviennent pas (ni la personne refusée, même relue), d'autres viennent.
    const refusee = q[1].texte.split(" : ")[0];
    await dans(titulaire, async (m) => consolider(m as never));
    const apres2 = (await appel("/questions", jeton)).corps as Json[];
    expect(apres2.map((x) => x.id)).not.toContain(q[0].id);
    expect(apres2.some((x) => x.texte.startsWith(refusee))).toBe(false);
    expect(apres2.some((x) => x.texte.startsWith(q[0].texte.split(" : ")[0]))).toBe(false);
  });
});
