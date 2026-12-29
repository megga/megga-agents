// Les gestes du titulaire dans le Portrait, et les questions du point du jour : un geste fait pendant la nuit reste ;
// une question ne survit pas à la ligne qu'elle cite ; oublier une personne oublie ses leçons, quelle que soit son adresse.

import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { apprendre, noterLecon } from "../src/titulaire/apprendre";
import { ecrire } from "../src/titulaire/banque";
import { consolider } from "../src/titulaire/consolidation";
import { clePersonne, cleSansAdresse, refuser, refuses } from "../src/titulaire/extraction";
import { corrigerPortrait, faire } from "../src/titulaire/faire";
import type { Magasin } from "../src/titulaire/magasin";
import { dans as dansOutils, inscrire } from "./c3-outils";

/** Une instance neuve, et de quoi y poser des lignes et les relire. */
const chez = (f: (o: ReturnType<typeof outils>) => Promise<void>) => async () => {
  const { titulaire } = await inscrire(`gestes-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
  await dansOutils(titulaire, async (m) => f(outils(m as unknown as Magasin)));
};

const lecon = (m: Magasin, outil: string, entree: Record<string, unknown>) => noterLecon(m, { domaine: "mails", genre: "envoyer", outil, resultat: "valide", entree });
/** Les leçons, puis les décisions. */
const compte = (m: Magasin) => [m.compte("SELECT COUNT(*) AS n FROM lecons"), m.compte("SELECT COUNT(*) AS n FROM decisions")];

function outils(m: Magasin) {
  const lire = (table: string, champ: string) =>
    Promise.all(m.sql<Record<string, string | number | null>>(`SELECT * FROM ${table} ORDER BY id`).map(async (x) => ({ id: x.id as number, confirme: x.confirme as number, vu: x.vu as number, texte: x[`${champ}_c`] === null ? null : await m.d(x[`${champ}_c`] as string, `${table}:${champ}`) })));
  return {
    m,
    async personne(nom: string, courriel: string | null = null, vu = 1) {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu) VALUES (?, ?, 'gmail_envoyes', 0, ?, ?)",
        await m.c(nom, "personnes:nom"), courriel && (await m.c(courriel, "personnes:courriel")), Date.now(), vu,
      );
      return m.dernier();
    },
    async fait(attribut: string, valeur: string, confirme = 0, source = confirme ? "seance" : "gmail_envoyes") {
      m.sql(
        "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, vu) VALUES (?, ?, ?, 1, ?, 0, ?, 1)",
        await m.c(attribut, "faits:attribut"), await m.c(valeur, "faits:valeur"), source, confirme, Date.now(),
      );
      return m.dernier();
    },
    async question(genre: "personne" | "conflit", ref: number, autre: number | null = null) {
      m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES (?, ?, ?, ?, 'gmail_envoyes', ?)", genre, ref, autre, await m.c("C'est juste ?", "questions:texte"), Date.now());
    },
    liens: () => lire("personnes", "lien"),
    valeurs: () => lire("faits", "valeur"),
    questions: () => m.sql<{ genre: string; ref: number }>("SELECT genre, ref FROM questions ORDER BY id").map((q) => [q.genre, q.ref]),
  };
}

type Geste = { genre: "personne" | "fait" | "regle"; id: number; valeur?: string; supprimer?: boolean };

/** La vraie nuit, par l'alarme, et ce geste fait dans l'app quand elle relit ce champ pour la première fois. Rend ce que le geste a répondu. */
async function nuitAvec(champ: string, preparer: (o: ReturnType<typeof outils>) => Promise<Geste>, apres: (o: ReturnType<typeof outils>, geste: Geste) => Promise<void>) {
  const { titulaire } = await inscrire(`gestes-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
  await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (instance) => {
    const t = instance as unknown as { m: Magasin; corriger(g: Geste): Promise<void>; alarm(): Promise<void> };
    const o = outils(t.m);
    const geste = await preparer(o);
    t.m.sql("DELETE FROM echeances");
    t.m.sql("INSERT INTO echeances (genre, donnees, quand) VALUES ('consolidation', '{}', 0)");
    const d = t.m.d;
    let reponse: Promise<void> | null = null;
    t.m.d = async (x, ou) => {
      if (ou === champ && !reponse) {
        reponse = t.corriger(geste);
        // Le temps qu'un geste sans attente se finisse, au milieu de la nuit.
        await Promise.race([reponse.catch(() => undefined), new Promise((r) => setTimeout(r, 50))]);
      }
      return d.call(t.m, x, ou);
    };
    await t.alarm();
    t.m.d = d;
    expect(reponse).not.toBeNull();
    // La nuit est allée au bout.
    expect(t.m.sql("SELECT nom FROM compteurs WHERE nom LIKE 'consolidation%' AND nom <> 'consolidation_fondus'").map((x) => x.nom)).toEqual(["consolidations"]);
    await (reponse as unknown as Promise<void>);
    await apres(o, geste);
  });
}

describe("un geste fait pendant la nuit", () => {
  it("un fait corrigé reste, sans le vecteur de l'ancien", () =>
    nuitAvec(
      "faits:valeur",
      async ({ m, fait }) => {
        const id = await fait("ville", "Lyon", 1);
        await fait("ville", "Orléans");
        m.sql("INSERT INTO vecteurs (genre, ref, v_c) VALUES ('fait', ?, 'v')", id);
        return { genre: "fait", id, valeur: "Genève" };
      },
      async ({ m, valeurs }, { id }) => {
        expect((await valeurs()).find((f) => f.id === id)).toMatchObject({ confirme: 1, texte: "Genève" });
        expect(m.compte("SELECT COUNT(*) AS n FROM vecteurs WHERE genre = 'fait'")).toBe(0);
      },
    ));

  it("une personne oubliée n'a ni question ni décision", () =>
    nuitAvec(
      "lecons:situation",
      async ({ m, personne }) => {
        const id = await personne("Paul Durand", "paul@exemple.fr", 3);
        await lecon(m, "envoyer_mail", { a: "paul@exemple.fr" });
        return { genre: "personne", id, supprimer: true };
      },
      async ({ m, liens, questions }) => {
        expect(await liens()).toEqual([]);
        expect(questions()).toEqual([]);
        expect(compte(m)).toEqual([0, 0]);
      },
    ));

  it("sur une ligne que la nuit a fondue dans une autre, il répond « élément introuvable »", () =>
    expect(
      nuitAvec(
        "personnes:nom",
        async ({ personne }) => {
          await personne("Paul Durand");
          return { genre: "personne", id: await personne("Paul Durand"), valeur: "mon associé" };
        },
        async () => undefined,
      ),
    ).rejects.toThrow("élément introuvable"));
});

describe("deux lignes d'une même adresse, que la nuit fond", () => {
  /** Paul Durand sur deux lignes, chacune avec son lien et confirmée ou non ; le titulaire corrige la seconde, puis la nuit passe. */
  const corriger = (premier: [string | null, 0 | 1], second: [string | null, 0 | 1], valeur: string, garde: (string | null)[]) =>
    chez(async ({ m, personne, question, liens, questions }) => {
      let id = 0;
      for (const [lien, confirme] of [premier, second]) {
        id = await personne("Paul Durand", "paul@exemple.fr");
        m.sql("UPDATE personnes SET lien_c = ?, lien_dit = ?, confirme = ? WHERE id = ?", lien && (await m.c(lien, "personnes:lien")), confirme && lien ? 1 : 0, confirme, id);
        if (!confirme) await question("personne", id);
      }
      const autre = await personne("Anne Petit", "anne@exemple.fr");
      await corrigerPortrait(m, { genre: "personne", id, valeur });
      await consolider(m);
      expect((await liens()).filter((p) => p.id !== autre).map((p) => p.texte)).toEqual(garde);
      expect((await liens()).find((p) => p.id === autre)?.texte).toBeNull();
      expect(questions()).toEqual([]);
    });

  it("un mot qui sert aussi aux mails : la correction reste", corriger(["client", 0], ["client", 0], "ami", ["ami"]));
  it("la ligne qui la reçoit est confirmée, sans lien", corriger([null, 1], [null, 0], "ami", ["ami"]));
  it("la ligne qui la reçoit a déjà le lien du titulaire", corriger(["mon cousin", 1], ["client", 0], "ami", ["mon cousin"]));
  it("deux personnes confirmées restent deux, chacune la sienne", corriger([null, 1], ["client", 1], "ami", [null, "ami"]));

  it.each([
    [[null, null], ["ami", null]],
    [["mon cousin", null], ["mon cousin", null]],
  ])("deux personnes confirmées à la même adresse (%j) : seule la première, qui reçoit la ligne, peut en prendre le lien", (avant, apres) =>
    chez(async ({ m, personne, liens }) => {
      for (const lien of avant) {
        const id = await personne("Paul Durand", "cabinet@exemple.fr");
        m.sql("UPDATE personnes SET lien_c = ?, lien_dit = ?, confirme = 1 WHERE id = ?", lien && (await m.c(lien, "personnes:lien")), lien ? 1 : 0, id);
      }
      await corrigerPortrait(m, { genre: "personne", id: await personne("Cabinet", "cabinet@exemple.fr"), valeur: "ami" });
      await consolider(m);
      expect((await liens()).map((p) => p.texte)).toEqual(apres);
    })());

  it("sans lien, celle qui reste prend celui de l'autre, sauf confirmée", chez(async ({ m, personne, question, liens, questions }) => {
    for (const [courriel, confirme] of [["paul@exemple.fr", 0], ["anne@exemple.fr", 1]] as const) {
      const id = await personne("Paul Durand", courriel);
      m.sql("UPDATE personnes SET confirme = ? WHERE id = ?", confirme, id);
      if (!confirme) await question("personne", id);
      await personne("Paul Durand", courriel);
      m.sql("UPDATE personnes SET lien_c = ? WHERE id = ?", await m.c("client", "personnes:lien"), m.sql<{ id: number }>("SELECT MAX(id) AS id FROM personnes")[0].id);
    }
    await consolider(m);
    expect((await liens()).map((p) => [p.confirme, p.texte])).toEqual([[0, "client"], [1, null]]);
    expect(questions()).toEqual([]);
  }));
});

describe("une question ne survit pas à la ligne qu'elle cite", () => {
  it("le lien d'une personne corrigé : sa question, qui dit l'ancien, s'efface ; à confirmer, elle est reposée la nuit", chez(async ({ m, personne, question, questions }) => {
    const seule = await personne("Paul Durand", null, 3);
    const avec = await personne("Anne Petit", "anne@exemple.fr", 3);
    for (const id of [seule, avec]) await question("personne", id);
    for (const id of [seule, avec]) await corrigerPortrait(m, { genre: "personne", id, valeur: "mon associé" });
    expect(questions()).toEqual([]);
    await consolider(m);
    expect(questions()).toEqual([["personne", avec]]);
  }));

  it("une réponse qui remplace un fait efface la question qui le citait", chez(async ({ m, fait, question, questions, valeurs }) => {
    const lu = await fait("ville", "Orléans");
    const dit = await fait("ville", "Lyon", 1);
    m.sql("INSERT INTO vecteurs (genre, ref, v_c) VALUES ('fait', ?, 'v')", dit);
    await question("conflit", lu, dit);
    const q = { stockage: { genre: "fait", attribut: "ville", source: "seance", remplace: "ville" } };
    await ecrire(m, { repondues: {}, lignes: { ville: dit } }, q as never, "Genève");
    // Le nouveau fait a un numéro neuf.
    expect((await valeurs()).map((f) => [f.id, f.texte])).toEqual([[lu, "Orléans"], [dit + 1, "Genève"]]);
    expect(questions()).toEqual([]);
    expect(m.compte("SELECT COUNT(*) AS n FROM vecteurs")).toBe(0);
  }));

  it("la nuit, celles dont la ligne n'est plus, ou n'est plus à confirmer, rendent leur place", chez(async ({ m, personne, fait, question, questions }) => {
    const paul = await personne("Paul Durand", null, 3);
    m.sql("UPDATE personnes SET confirme = 1");
    const anne = await personne("Anne Petit", "anne@exemple.fr", 3);
    for (const ref of [paul, 998, 999]) await question("personne", ref);
    const [dit, lu, orphelin] = [await fait("ville", "Lyon", 1), await fait("ville", "Orléans"), await fait("ville", "Genève")];
    await question("conflit", lu, dit);
    await question("conflit", orphelin, 999);
    await question("conflit", dit, null);
    await consolider(m);
    expect(questions()).toEqual([["conflit", lu], ["personne", anne]]);
  }));
});

describe("les leçons d'une personne, quelle que soit son adresse", () => {
  it.each(["rené.dupont@exemple.fr", "andré@exemple.fr", "anne%lyon@exemple.fr", "paul@café.example"])("%s : lue en entier, oubliée avec la personne", (courriel) =>
    chez(async ({ m, personne }) => {
      const id = await personne("Paul Durand", courriel);
      await lecon(m, "envoyer_mail", { a: `Paul Durand <${courriel}>` });
      await lecon(m, "creer_evenement", { avec: ["anne@exemple.fr", courriel.toUpperCase()] });
      await lecon(m, "envoyer_mail", { a: "anne@exemple.fr" });
      const situations = await Promise.all(m.sql<{ situation_c: string }>("SELECT situation_c FROM lecons ORDER BY id").map((l) => m.d(l.situation_c, "lecons:situation")));
      expect(situations).toEqual([`Un mail à ${courriel}`, `Un événement avec ${["anne@exemple.fr", courriel].sort().join(", ")}`, "Un mail à anne@exemple.fr"]);
      await apprendre(m);
      expect(compte(m)).toEqual([3, 3]);
      await corrigerPortrait(m, { genre: "personne", id, supprimer: true });
      expect(compte(m)).toEqual([1, 1]);
    })());

  it("oubliée, elle n'emporte pas les leçons d'une autre dont l'adresse finit comme la sienne", chez(async ({ m, personne }) => {
    const id = await personne("Éric Petit", "éric@exemple.fr");
    await personne("Ric Hochet", "ric@exemple.fr");
    await lecon(m, "envoyer_mail", { a: "ric@exemple.fr" });
    await apprendre(m);
    await corrigerPortrait(m, { genre: "personne", id, supprimer: true });
    expect(compte(m)).toEqual([1, 1]);
  }));
});

describe("oublier une personne l'oublie en entier", () => {
  const oublier = (m: Magasin, id: number) => corrigerPortrait(m, { genre: "personne", id, supprimer: true });
  /** Ce qu'une réponse de séance écrit d'une personne. */
  const aPropos = (m: Magasin, id: number, nom: string, valeur = "mon associé") =>
    ecrire(m, { repondues: {}, lignes: {} }, { stockage: { genre: "personne", personne: id, attribut: `à propos de ${nom}` } } as never, valeur);
  const noms = async (m: Magasin) => Promise.all(m.sql<{ nom_c: string }>("SELECT nom_c FROM personnes ORDER BY id").map((p) => m.d(p.nom_c, "personnes:nom")));
  const confirmer = (m: Magasin, id: number) => void m.sql("UPDATE personnes SET confirme = 1 WHERE id = ?", id);

  it("ses autres fiches à la même adresse, leurs questions et les faits « à propos » d'elle partent ; les autres restent", chez(async ({ m, personne, fait, question, questions, valeurs }) => {
    const paul = await personne("Paul Durand", "paul@exemple.fr");
    confirmer(m, paul);
    const doublon = await personne("Paul D.", "Paul@Exemple.fr", 3);
    const anne = await personne("Anne Petit", "anne@exemple.fr", 3);
    for (const id of [doublon, anne]) await question("personne", id);
    await aPropos(m, paul, "Paul Durand");
    // D'avant le schéma 38 : le fait ne dit pas de quelle fiche il vient.
    await fait("à propos de  Paul  Durand", "un ancien collègue", 1);
    await fait("à propos de Paul D.", "le même", 1);
    await aPropos(m, anne, "Anne Petit", "ma voisine");
    await fait("ville", "Lyon", 1);
    m.sql("INSERT INTO vecteurs (genre, ref, v_c) SELECT 'fait', id, 'v' FROM faits");
    await oublier(m, paul);
    expect(await noms(m)).toEqual(["Anne Petit"]);
    expect(questions()).toEqual([["personne", anne]]);
    expect((await valeurs()).map((f) => f.texte)).toEqual(["ma voisine", "Lyon"]);
    expect(m.compte("SELECT COUNT(*) AS n FROM vecteurs")).toBe(2);
  }));

  it("un fait suit sa fiche quand la nuit la fond dans une autre, sous un autre nom", chez(async ({ m, personne, valeurs }) => {
    const paul = await personne("Paul D.", "paul@exemple.fr");
    confirmer(m, paul);
    await aPropos(m, await personne("Paul Durand", "paul@exemple.fr"), "Paul Durand");
    await consolider(m);
    expect(await noms(m)).toEqual(["Paul D."]);
    await oublier(m, paul);
    expect(await valeurs()).toEqual([]);
  }));

  it("à une adresse partagée, une autre personne confirmée reste, avec ses faits ; du même nom, elle part", chez(async ({ m, personne, valeurs }) => {
    const [martin, cabinet, encore] = [await personne("Paul Martin", "cabinet@exemple.fr"), await personne("Cabinet", "cabinet@exemple.fr"), await personne("paul martin", "cabinet@exemple.fr")];
    for (const id of [martin, cabinet, encore]) confirmer(m, id);
    await aPropos(m, cabinet, "Cabinet", "ma comptable");
    await oublier(m, martin);
    expect(await noms(m)).toEqual(["Cabinet"]);
    expect((await valeurs()).map((f) => f.texte)).toEqual(["ma comptable"]);
  }));

  it("un fait dit d'une fiche effacée depuis part avec la fiche revenue sous ce nom", chez(async ({ m, personne, valeurs }) => {
    const avant = await personne("Paul Durand", "paul@exemple.fr");
    await aPropos(m, avant, "Paul Durand");
    // La source arrêtée efface la fiche, pas ce que le titulaire a dit.
    m.sql("DELETE FROM personnes WHERE id = ?", avant);
    await oublier(m, await personne("Paul Durand", "paul@exemple.fr"));
    expect(await valeurs()).toEqual([]);
  }));

  it("une fiche tirée d'un reçu ne désigne personne : elle ne retient pas les faits de la vraie, et n'emporte pas les siens", chez(async ({ m, personne, fait, valeurs }) => {
    const recu = async (courriel: string, nom = "Paul Durand") => {
      const id = await personne(nom, courriel);
      m.sql("UPDATE personnes SET source = 'gmail_recus' WHERE id = ?", id);
      return id;
    };
    // Un fait d'avant le schéma 38, puis un fait dont la fiche n'est plus.
    await fait("à propos de Paul Durand", "un voisin", 1);
    const avant = await personne("Paul Durand", "paul@exemple.fr");
    await aPropos(m, avant, "Paul Durand");
    m.sql("DELETE FROM personnes WHERE id = ?", avant);
    await oublier(m, await recu("inconnu@exemple.org"));
    expect((await valeurs()).map((f) => f.texte)).toEqual(["un voisin", "mon associé"]);
    // Son nom est refusé quand même : un mail qui le porte seul ne la ramène pas.
    expect(await refuses(m)).toEqual([clePersonne("", "inconnu@exemple.org"), clePersonne("Paul Durand", null)]);
    // Un prénom seul, lu dans un reçu, est aussi celui d'autres personnes.
    await oublier(m, await recu("boutique@exemple.org", "Marie"));
    expect(await refuses(m)).not.toContain(clePersonne("Marie", null));
    await recu("autre@exemple.org");
    await oublier(m, await personne("Paul Durand", "paul@exemple.fr"));
    expect(await valeurs()).toEqual([]);
    expect(await noms(m)).toEqual(["Paul Durand"]);
  }));

  it("le fait d'une autre fiche reste, même s'il est écrit à son nom", chez(async ({ m, personne, valeurs }) => {
    await aPropos(m, await personne("Paul D.", "paul@exemple.fr"), "Paul Durand");
    await oublier(m, await personne("Paul Durand", "paul@exemple.org"));
    expect((await valeurs()).map((f) => f.texte)).toEqual(["mon associé"]);
  }));

  it("arrêté en route, l'oubli se refait", chez(async ({ m, personne }) => {
    const id = await personne("Paul Durand", "paul@exemple.fr");
    for (let i = 0; i < 3; i++) await lecon(m, "envoyer_mail", { a: "paul@exemple.fr" });
    await apprendre(m);
    const sql = m.sql;
    m.sql = ((q: string, ...p: never[]) => {
      if (q.startsWith("DELETE FROM decisions")) throw new Error("arrêt");
      return sql.call(m, q, ...p);
    }) as typeof m.sql;
    await expect(oublier(m, id)).rejects.toThrow("arrêt");
    m.sql = sql;
    expect(await noms(m)).toEqual(["Paul Durand"]);
    await oublier(m, id);
    expect([await noms(m), compte(m)]).toEqual([[], [0, 0]]);
  }));

  it("l'agent d'accueil n'oublie que la personne qu'il a pu montrer : dite à l'accueil, jamais lue dans un mail", chez(async ({ m, personne }) => {
    const lue = await personne("Paul Durand", "paul@exemple.fr");
    confirmer(m, lue);
    await faire(m, "noter_personne", { nom: "Anne Petit" });
    const dite = m.dernier();
    const retirer = (id: number) => faire(m, "corriger_portrait", { genre: "personne", id, supprimer: true });
    await expect(retirer(lue)).rejects.toThrow("no such line");
    await retirer(dite);
    expect(await noms(m)).toEqual(["Paul Durand"]);
  }));

  it("un homonyme reste, avec ses faits et ceux dont rien ne dit de qui ils parlent", chez(async ({ m, personne, fait, valeurs }) => {
    const [un, deux, trois] = [await personne("Paul Durand", "paul@exemple.fr"), await personne("Paul Durand", "paul@exemple.org"), await personne("Paul Durand")];
    for (const id of [un, deux, trois]) confirmer(m, id);
    await aPropos(m, un, "Paul Durand", "mon associé");
    await aPropos(m, deux, "Paul Durand", "mon cousin");
    await fait("à propos de Paul Durand", "un voisin", 1);
    await oublier(m, un);
    expect((await valeurs()).map((f) => f.texte)).toEqual(["mon cousin", "un voisin"]);
    // Le nom seul reste lisible dans les mails tant qu'une fiche le porte.
    expect(await refuses(m)).toEqual([clePersonne("", "paul@exemple.fr"), "p=paul@exemple.fr paul durand"]);
    await oublier(m, trois);
    expect(await noms(m)).toEqual(["Paul Durand"]);
    expect(await refuses(m)).toEqual([clePersonne("", "paul@exemple.fr"), "p=paul@exemple.fr paul durand", cleSansAdresse("Paul Durand")]);
    await oublier(m, deux);
    expect(await valeurs()).toEqual([]);
    expect((await refuses(m)).sort()).toEqual([clePersonne("", "paul@exemple.fr"), "p=paul@exemple.fr paul durand", cleSansAdresse("Paul Durand"), clePersonne("", "paul@exemple.org"), "p=paul@exemple.org paul durand", clePersonne("Paul Durand", null)].sort());
  }));

  it("un nom de famille lu dans un reçu n'est pas refusé, ni un nom que porte une autre fiche, avec ou sans titre", chez(async ({ m, personne }) => {
    // Sans adresse, une fiche lue dans les mails sous le même nom, sans titre, part avec elle.
    await personne("Marie Blanc");
    await oublier(m, await personne("Mme Marie Blanc"));
    expect(await noms(m)).toEqual([]);
    await oublier(m, await personne("M. Luc Roux", "luc@exemple.fr"));
    await oublier(m, await personne("M. Durand", "durand@exemple.fr"));
    const recu = await personne("M. Petit", "petit@exemple.org");
    m.sql("UPDATE personnes SET source = 'gmail_recus' WHERE id = ?", recu);
    await oublier(m, recu);
    const attendus = [cleSansAdresse("Mme Marie Blanc"), clePersonne("", "luc@exemple.fr"), clePersonne("M. Luc Roux", null), "p=luc@exemple.fr m. luc roux", clePersonne("", "durand@exemple.fr"), clePersonne("M. Durand", null), "p=durand@exemple.fr m. durand", clePersonne("", "petit@exemple.org")];
    expect(await refuses(m)).toEqual(attendus);
    // Une autre fiche du même nom, sans titre : le nom seul est aussi le sien.
    confirmer(m, await personne("Anne Roux", "anne@exemple.org"));
    await oublier(m, await personne("Mme Anne Roux", "anne@exemple.fr"));
    expect(await refuses(m)).toEqual([...attendus, clePersonne("", "anne@exemple.fr"), "p=anne@exemple.fr mme anne roux"]);
  }));

  it("oublier « M. Camille Roux » laisse « Mme Camille Roux », et « Thomas Martin » laisse « Martin Thomas »", chez(async ({ m, personne }) => {
    for (const [nom, autre, courriel] of [["M. Camille Roux", "Mme Camille Roux"], ["Thomas Martin", "Martin Thomas"], ["M. Camille Roux", "Mme Camille Roux", "roux@exemple.fr"]]) {
      const [id, reste] = [await personne(nom, courriel), await personne(autre, courriel)];
      if (courriel) for (const x of [id, reste]) confirmer(m, x);
      await oublier(m, id);
      expect(m.sql("SELECT id FROM personnes").map((p) => p.id), nom).toEqual([reste]);
      m.sql("DELETE FROM personnes");
    }
  }));

  it("sans adresse, deux personnes confirmées du même nom restent deux ; une fiche lue dans les mails part avec elle", chez(async ({ m, personne }) => {
    const [un, deux] = [await personne("Paul"), await personne("Paul")];
    for (const id of [un, deux]) confirmer(m, id);
    await personne("paul");
    const anne = await personne("Anne");
    await oublier(m, un);
    expect(m.sql("SELECT id FROM personnes ORDER BY id").map((p) => p.id)).toEqual([deux, anne]);
  }));

  it("deux refus qui se croisent restent tous les deux", chez(async ({ m }) => {
    await Promise.all(["a", "b", "c"].map((cle) => refuser(m, cle)));
    expect((await refuses(m)).sort()).toEqual(["a", "b", "c"]);
  }));

  it.each([
    ["la réponse arrive pendant l'oubli", "reglages:refuses"],
    ["l'oubli arrive pendant la réponse", "faits:valeur"],
  ])("aucun fait ne reste d'elle : %s", (_, champ) =>
    chez(async ({ m, personne, valeurs }) => {
      const id = await personne("Paul Durand", "paul@exemple.fr");
      const c = m.c;
      let autre: Promise<unknown> | undefined;
      m.c = async (t, ou) => {
        const chiffre = await c.call(m, t, ou);
        if (ou === champ && !autre) await (autre = (champ === "faits:valeur" ? oublier(m, id) : aPropos(m, id, "Paul Durand")).catch((e) => e));
        return chiffre;
      };
      await (champ === "faits:valeur" ? expect(aPropos(m, id, "Paul Durand")).rejects.toThrow("question inconnue") : oublier(m, id));
      m.c = c;
      expect(await autre).toBeUndefined();
      expect(await noms(m)).toEqual([]);
      expect(await valeurs()).toEqual([]);
    })());

  it("elle revient si le titulaire en reparle", chez(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", "paul@exemple.fr"));
    await faire(m, "noter_personne", { nom: "Paul Durand", courriel: "paul@exemple.fr", lien: "mon associé" }, undefined, undefined, undefined, false, undefined, ["Mon associé, c'est paul@exemple.fr."]);
    expect(m.sql("SELECT confirme, lien_dit FROM personnes")).toEqual([{ confirme: 1, lien_dit: 1 }]);
  }));

  it("son numéro ne ressert pas : un geste sur un écran d'avant ne touche pas une autre ligne", chez(async ({ m, personne, fait }) => {
    const [paul, ville] = [await personne("Paul Durand", "paul@exemple.fr"), await fait("ville", "Lyon", 1)];
    await oublier(m, paul);
    await corrigerPortrait(m, { genre: "fait", id: ville, supprimer: true });
    expect(await personne("Anne Petit", "anne@exemple.fr")).toBeGreaterThan(paul);
    expect(await fait("ville", "Genève", 1)).toBeGreaterThan(ville);
    await expect(oublier(m, paul)).rejects.toThrow("élément introuvable");
  }));

  it.each([
    ["o'brien@exemple.ie", "brien@exemple.ie"],
    ["éric@exemple.fr", "ric@exemple.fr"],
  ])("%s : une leçon gardée sous son adresse coupée part aussi, sauf si une autre personne a cette adresse", (courriel, coupee) =>
    chez(async ({ m, personne }) => {
      const garder = async () => {
        await lecon(m, "envoyer_mail", { a: coupee });
        await lecon(m, "envoyer_mail", { a: "anne@exemple.fr" });
        await apprendre(m);
      };
      await garder();
      await oublier(m, await personne("Paul Durand", courriel));
      expect(compte(m)).toEqual([1, 1]);
      await personne("Anne Petit", coupee);
      await garder();
      const avant = compte(m);
      await oublier(m, await personne("Paul Durand", courriel));
      expect(compte(m)).toEqual(avant);
    })());

  it("une leçon illisible n'empêche pas d'effacer sa question ni les autres leçons", chez(async ({ m, personne, question, questions }) => {
    const id = await personne("Paul Durand", "paul@exemple.fr", 3);
    await question("personne", id);
    for (let i = 0; i < 3; i++) await lecon(m, "envoyer_mail", { a: "paul@exemple.fr" });
    const illisible = m.sql<{ id: number }>("SELECT id FROM lecons ORDER BY id")[0].id;
    m.sql("UPDATE lecons SET personne_c = 'illisible' WHERE id = ?", illisible);
    await oublier(m, id);
    expect(m.sql("SELECT id FROM lecons")).toEqual([{ id: illisible }]);
    expect(await noms(m)).toEqual([]);
    expect(questions()).toEqual([]);
  }));
});

describe("un lien dit par le titulaire l'emporte sur un lien lu, quand la nuit fond deux fiches", () => {
  const lien = async (m: Magasin, id: number, texte: string) => void m.sql("UPDATE personnes SET lien_c = ? WHERE id = ?", await m.c(texte, "personnes:lien"), id);

  it("la personne est dite ensuite à l'agent d'accueil, sans lien", chez(async ({ m, personne, liens }) => {
    await corrigerPortrait(m, { genre: "personne", id: await personne("Paul Durand", "paul@exemple.fr"), valeur: "mon associé" });
    await faire(m, "noter_personne", { nom: "Paul Durand", courriel: "paul@exemple.fr" }, undefined, undefined, undefined, false, undefined, ["Paul Durand, c'est paul@exemple.fr."]);
    await consolider(m);
    expect((await liens()).map((p) => [p.confirme, p.texte])).toEqual([[1, "mon associé"]]);
  }));

  it("une fiche plus ancienne a reçu l'adresse après le geste, avec un lien lu", chez(async ({ m, personne, question, liens, questions }) => {
    const ancienne = await personne("Paul D.");
    await lien(m, ancienne, "client");
    await question("personne", ancienne);
    await corrigerPortrait(m, { genre: "personne", id: await personne("Paul Durand", "paul@exemple.fr"), valeur: "mon associé" });
    m.sql("UPDATE personnes SET courriel_c = ? WHERE id = ?", await m.c("paul@exemple.fr", "personnes:courriel"), ancienne);
    await consolider(m);
    expect((await liens()).map((p) => [p.id, p.texte])).toEqual([[ancienne, "mon associé"]]);
    expect(m.sql("SELECT lien_dit FROM personnes")).toEqual([{ lien_dit: 1 }]);
    expect(questions()).toEqual([]);
  }));

  it("la fiche confirmée tenait son lien des mails ; dit par le titulaire, il reste", chez(async ({ m, personne, liens }) => {
    const confirmee = await personne("Paul Durand", "paul@exemple.fr");
    await lien(m, confirmee, "client");
    m.sql("UPDATE personnes SET confirme = 1 WHERE id = ?", confirmee);
    await corrigerPortrait(m, { genre: "personne", id: await personne("Paul D.", "paul@exemple.fr"), valeur: "mon associé" });
    expect((await liens()).map((p) => p.texte)).toEqual(["mon associé", "mon associé"]);
    await consolider(m);
    const lue = await personne("Paul D.", "paul@exemple.fr");
    await lien(m, lue, "friend");
    await consolider(m);
    expect((await liens()).map((p) => [p.id, p.texte])).toEqual([[confirmee, "mon associé"]]);
  }));

  it("la question reprend ses mots", chez(async ({ m, personne }) => {
    await corrigerPortrait(m, { genre: "personne", id: await personne("Paul Durand", "paul@exemple.fr", 3), valeur: "mon associé" });
    await consolider(m);
    const q = m.sql<{ texte_c: string }>("SELECT texte_c FROM questions")[0];
    expect(await m.d(q.texte_c, "questions:texte")).toBe("Paul Durand (paul@exemple.fr), mon associé : je l'ai lu dans 3 de vos mails. C'est juste ?");
  }));
});

it("la nuit, des reçus fondus avec des envoyés ne comptent pas : seuls comptent les mails du titulaire", chez(async ({ m, personne, liens, questions }) => {
  for (const [courriel, sources] of [["paul@exemple.fr", ["gmail_recus", "gmail_envoyes"]], ["anne@exemple.fr", ["gmail_envoyes", "gmail_recus"]]] as const)
    for (const source of sources) {
      const id = await personne("Paul Durand", courriel, source === "gmail_recus" ? 9 : 2);
      m.sql("UPDATE personnes SET source = ? WHERE id = ?", source, id);
    }
  await consolider(m);
  expect((await liens()).map((p) => p.vu)).toEqual([2, 2]);
  expect(m.sql("SELECT DISTINCT source FROM personnes")).toEqual([{ source: "gmail_envoyes" }]);
  expect(questions()).toEqual([]);
}));
