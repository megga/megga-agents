// Les gestes du titulaire dans le Portrait, et les questions du point du jour : un geste fait pendant la nuit reste ;
// une question ne survit pas à la ligne qu'elle cite ; oublier une personne oublie ses leçons, quelle que soit son adresse.

import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { apprendre, noterLecon } from "../src/titulaire/apprendre";
import { ecrire } from "../src/titulaire/banque";
import { consolider } from "../src/titulaire/consolidation";
import { corrigerPortrait } from "../src/titulaire/faire";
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
        m.sql("UPDATE personnes SET lien_c = ?, confirme = ? WHERE id = ?", lien && (await m.c(lien, "personnes:lien")), confirme, id);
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
        m.sql("UPDATE personnes SET lien_c = ?, confirme = 1 WHERE id = ?", lien && (await m.c(lien, "personnes:lien")), id);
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
    // Le nouveau fait a repris son numéro.
    expect((await valeurs()).map((f) => [f.id, f.texte])).toEqual([[lu, "Orléans"], [dit, "Genève"]]);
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
    await lecon(m, "envoyer_mail", { a: "ric@exemple.fr" });
    await apprendre(m);
    await corrigerPortrait(m, { genre: "personne", id, supprimer: true });
    expect(compte(m)).toEqual([1, 1]);
  }));
});
