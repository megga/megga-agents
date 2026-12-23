// Les gestes du titulaire dans le Portrait, et les questions du point du jour : un geste fait pendant la consolidation reste ;
// une question ne survit pas à la ligne qu'elle cite ; oublier une personne oublie ses leçons, quelle que soit son adresse.

import { describe, expect, it } from "vitest";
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
    /** La consolidation, avec ce geste au milieu de sa lecture de ce champ. */
    async nuit(champ: string, geste: () => Promise<void>) {
      const d = m.d;
      let fait = false;
      m.d = async (t, ou) => {
        if (ou === champ && !fait) {
          fait = true;
          await geste();
        }
        return d.call(m, t, ou);
      };
      try {
        await consolider(m);
      } finally {
        m.d = d;
      }
      expect(fait).toBe(true);
    },
  };
}

describe("un geste fait pendant la consolidation", () => {
  it("un lien corrigé reste, et l'autre ligne du même nom se fond dans celle-là", chez(async ({ m, personne, liens, nuit }) => {
    await personne("Paul Durand");
    const id = await personne("Paul Durand");
    await nuit("personnes:nom", () => corrigerPortrait(m, { genre: "personne", id, valeur: "mon associé" }));
    expect(await liens()).toEqual([expect.objectContaining({ id, confirme: 1, texte: "mon associé" })]);
  }));

  it("une personne oubliée n'emporte pas l'autre ligne du même nom", chez(async ({ m, personne, liens, nuit }) => {
    const id = await personne("Paul Durand");
    const autre = await personne("Paul Durand");
    await nuit("personnes:nom", () => corrigerPortrait(m, { genre: "personne", id, supprimer: true }));
    expect((await liens()).map((p) => p.id)).toEqual([autre]);
  }));

  it("un fait corrigé reste, avec sa valeur", chez(async ({ m, fait, valeurs, nuit }) => {
    const id = await fait("ville", "Lyon");
    const autre = await fait("ville", "Lyon");
    await nuit("faits:attribut", () => corrigerPortrait(m, { genre: "fait", id: autre, valeur: "Genève" }));
    expect((await valeurs()).map((f) => [f.id, f.confirme, f.vu, f.texte])).toEqual([[id, 0, 1, "Lyon"], [autre, 1, 1, "Genève"]]);
  }));

  it("sur une ligne qui vient de se fondre, le geste le dit", chez(async ({ m, personne, fait }) => {
    const c = m.c;
    for (const [genre, table, id] of [["personne", "personnes", await personne("Paul Durand")], ["fait", "faits", await fait("ville", "Lyon")]] as const) {
      m.c = async (t, ou) => {
        m.sql(`DELETE FROM ${table} WHERE id = ?`, id);
        return c.call(m, t, ou);
      };
      await expect(corrigerPortrait(m, { genre, id, valeur: "Genève" })).rejects.toThrow("élément introuvable");
      m.c = c;
    }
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
    const dit = await fait("ville", "Lyon", 1);
    await question("conflit", await fait("ville", "Orléans"), dit);
    const q = { stockage: { genre: "fait", attribut: "ville", source: "seance", remplace: "ville" } };
    await ecrire(m, { repondues: {}, lignes: { ville: dit } }, q as never, "Genève");
    expect((await valeurs()).map((f) => f.texte)).toEqual(["Orléans", "Genève"]);
    expect(questions()).toEqual([]);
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
  const lecon = (m: Magasin, outil: string, entree: Record<string, unknown>) => noterLecon(m, { domaine: "mails", genre: "envoyer", outil, resultat: "valide", entree });
  const compte = (m: Magasin) => [m.compte("SELECT COUNT(*) AS n FROM lecons"), m.compte("SELECT COUNT(*) AS n FROM decisions")];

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

  it("les leçons gardées sous une adresse coupée s'effacent avec la personne ; sans adresse du tout, dès la nuit", chez(async ({ m, personne }) => {
    const id = await personne("René Dupont", "rené.dupont@exemple.fr");
    for (const [a, traite] of [[".dupont@exemple.fr", 0], ["", 1], ["", 0], ["dupont@exemple.fr", 0]] as const) {
      m.sql(
        "INSERT INTO lecons (domaine, genre, outil, resultat, cle_c, situation_c, personne_c, le, traite) VALUES ('mails', 'envoyer', 'envoyer_mail', 'valide', ?, ?, ?, ?, ?)",
        await m.c(`envoyer_mail|${a}`, "lecons:cle"), await m.c(`Un mail à ${a}`, "lecons:situation"), a ? await m.c(a, "lecons:personne") : null, Date.now(), traite,
      );
      if (traite)
        m.sql(
          "INSERT INTO decisions (domaine, situation_c, choix_c, source, ref, vu, certitude, cree_le) VALUES ('mails', ?, ?, 'apprentissage', ?, 1, 0.5, ?)",
          await m.c(`Un mail à ${a}`, "decisions:situation"), await m.c("Accepter", "decisions:choix"), m.dernier(), Date.now(),
        );
    }
    const situations = () => Promise.all(m.sql<{ situation_c: string }>("SELECT situation_c FROM decisions ORDER BY id").map((d) => m.d(d.situation_c, "decisions:situation")));
    await apprendre(m);
    expect(await situations()).toEqual(["Un mail à .dupont@exemple.fr", "Un mail à dupont@exemple.fr"]);
    await corrigerPortrait(m, { genre: "personne", id, supprimer: true });
    expect(await situations()).toEqual(["Un mail à dupont@exemple.fr"]);
  }));
});
