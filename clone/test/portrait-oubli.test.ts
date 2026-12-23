// Ce que l'oubli laisse au titulaire : une personne oubliée revient s'il en reparle, elle seule et par ses mots seuls (reparler.ts) ;
// un fait qu'il a retiré du Portrait ne revient pas par les mails.

import { describe, expect, it } from "vitest";
import { repondre } from "../src/titulaire/consolidation";
import { cleFait, clePersonne, cleSansAdresse, refuser, refuses } from "../src/titulaire/extraction";
import { corrigerPortrait, faire } from "../src/titulaire/faire";
import type { Magasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire } from "./c3-outils";

/** Une instance neuve, et de quoi y poser des lignes et les relire. */
const chez = (f: (o: ReturnType<typeof outils>) => Promise<void>) => async () => {
  const { titulaire } = await inscrire(`oubli-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
  await dans(titulaire, async (m) => f(outils(m as unknown as Magasin)));
};

function outils(m: Magasin) {
  return {
    m,
    async personne(nom: string, courriel: string | null = null, source = "gmail_envoyes") {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, ?, 0, ?)",
        await m.c(nom, "personnes:nom"), courriel && (await m.c(courriel, "personnes:courriel")), source, Date.now(),
      );
      return m.dernier();
    },
    async fait(attribut: string, valeur: string) {
      m.sql(
        "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, 'seance', 1, 1, ?)",
        await m.c(attribut, "faits:attribut"), await m.c(valeur, "faits:valeur"), Date.now(),
      );
      return m.dernier();
    },
    valeurs: () => Promise.all(m.sql<{ valeur_c: string; confirme: number }>("SELECT valeur_c, confirme FROM faits ORDER BY id").map(async (x) => ({ texte: await m.d(x.valeur_c, "faits:valeur"), confirme: x.confirme }))),
  };
}

describe("une personne oubliée dont le titulaire reparle", () => {
  const FAIT = "Paul Durand est son associé.";
  const NOTE = "Saved as a note to confirm: tell the user it will be used once they confirm it in their portrait.";
  const PAUL = "paul@exemple.fr";
  const ABSENT = "the user has to write this person's full name in their own message";
  const oublier = async (m: Magasin, id: number) => corrigerPortrait(m, { genre: "personne", id, supprimer: true });
  /** Le modèle appelle `outil` pendant cette demande du titulaire. */
  const dire = (m: Magasin, demande: string, entree: Record<string, unknown>, outil = "retenir") =>
    faire(m, outil, outil === "retenir" ? { fait: FAIT, ...entree } : entree, undefined, undefined, undefined, false, undefined, [demande]);
  const fiches = (m: Magasin) =>
    Promise.all(m.sql<Record<string, string | null>>("SELECT nom_c, courriel_c, lien_c FROM personnes ORDER BY id").map(async (p) => [await m.d(p.nom_c as string, "personnes:nom"), p.courriel_c && (await m.d(p.courriel_c, "personnes:courriel")), p.lien_c && (await m.d(p.lien_c, "personnes:lien"))]));
  const etats = (m: Magasin) => m.sql("SELECT source, confirme, lien_dit FROM personnes ORDER BY id");

  it("par son nom seul : sa fiche revient, confirmée, avec le lien dit ; ses refus se lèvent, et la phrase n'est pas gardée en double", chez(async ({ m, personne, valeurs }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    expect(await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" })).toBe(
      "Saved in the portrait: name, relation. Who this person is to the user is saved, never save it again. Only if the sentence also said something else, call retenir once more with that part alone, without personne.",
    );
    expect([await fiches(m), etats(m)]).toEqual([[["Paul Durand", null, "mon associé"]], [{ source: "accueil", confirme: 1, lien_dit: 1 }]]);
    expect(await refuses(m)).toEqual([]);
    expect(await valeurs()).toEqual([]);
  }));

  it("sans lien, ou avec un lien qu'il n'a pas écrit : sa fiche, et la note à confirmer", chez(async ({ m, personne, valeurs }) => {
    for (const lien of [undefined, "mon cousin"]) {
      await oublier(m, await personne("Paul Durand", PAUL));
      expect(await dire(m, "Paul Durand aime le thé.", { fait: "Paul Durand aime le thé.", personne: "Paul Durand", lien })).toBe(`Saved in the portrait: name. ${NOTE}`);
      expect([await fiches(m), etats(m)]).toEqual([[["Paul Durand", null, null]], [{ source: "accueil", confirme: 1, lien_dit: 0 }]]);
      expect((await valeurs()).map((f) => [f.texte, f.confirme])).toEqual([["Paul Durand aime le thé.", 0]]);
      expect(await refuses(m)).toEqual([]);
      for (const table of ["personnes", "faits"]) m.sql(`DELETE FROM ${table}`);
    }
  }));

  it("son adresse n'est posée que s'il l'a écrite", chez(async ({ m, personne }) => {
    for (const [demande, courriel] of [["Paul Durand (Paul@exemple.fr) est mon associé.", PAUL], ["Paul Durand est mon associé.", null]] as const) {
      await oublier(m, await personne("Paul Durand", PAUL));
      expect(await dire(m, demande, { personne: "Paul Durand", courriel: PAUL, lien: "associé" })).toMatch(courriel ? /^Saved in the portrait: name, email, relation\. / : /^Saved in the portrait: name, relation\. /);
      expect(await fiches(m)).toEqual([["Paul Durand", courriel, "associé"]]);
      expect(await refuses(m)).toEqual([]);
      m.sql("DELETE FROM personnes");
    }
  }));

  it.each([
    ["Jean-Marc Roux", "ROUX Jean Marc passe demain.", "Jean-Marc Roux"],
    ["Mme Marie Blanc", "J'ai revu Marie Blanc hier.", "Marie Blanc"],
    ["Marie Blanc", "J'ai revu madame Marie BLANC hier.", "Mme Marie Blanc"],
    ["Éric Petit", "eric petit revient au bureau", "Éric Petit"],
    ["Paolo D’Angelo", "C'est l'idée de Paolo D'Angelo.", "Paolo D'Angelo"],
    ["Durand, Paul", "Paul Durand revient.", "Paul Durand"],
    ["Vert", "Monsieur Vert revient.", "M. Vert"],
  ])("oubliée sous « %s », dite dans « %s »", (oubliee, demande, nom) =>
    chez(async ({ m, personne }) => {
      await oublier(m, await personne(oubliee, PAUL));
      await oublier(m, await personne("Anne Petit", "anne@exemple.fr"));
      await dire(m, demande, { personne: nom });
      expect((await fiches(m)).map((p) => p[0])).toEqual([nom]);
      expect(await refuses(m)).toEqual([clePersonne("", "anne@exemple.fr"), clePersonne("Anne Petit", null), "p=anne@exemple.fr anne petit"]);
    })());

  it("son nom désigne une fiche connue, en entier ou par un de ses mots : une note, rien ne se lève", chez(async ({ m, personne, valeurs }) => {
    for (const [oubliee, connue, courriel] of [["Paul Durand", "Paul Durand", "paul@exemple.org"], ["Paul", "Paul Martin", null], ["M. Durand", "Anne Durand", null]] as const) {
      await oublier(m, await personne(oubliee, PAUL));
      const avant = await refuses(m);
      expect(avant.length).toBeGreaterThan(0);
      await personne(connue, courriel);
      expect(await dire(m, `${oubliee} est mon associé.`, { fait: `${oubliee} est son associé.`, personne: oubliee, lien: "mon associé" })).toBe(NOTE);
      expect(await fiches(m)).toEqual([[connue, courriel, null]]);
      expect(await valeurs()).toHaveLength(1);
      expect(await refuses(m)).toEqual(avant);
      for (const table of ["personnes", "faits"]) m.sql(`DELETE FROM ${table}`);
    }
  }));

  it("une fiche tirée d'un reçu ne porte pas son nom", chez(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    await personne("Paul Durand", "paul@exemple.org", "gmail_recus");
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    expect(await fiches(m)).toEqual([["Paul Durand", "paul@exemple.org", null], ["Paul Durand", null, "mon associé"]]);
    expect(await refuses(m)).toEqual([]);
  }));

  it("un homonyme jamais oublié, ou une autre personne : une note, comme aujourd'hui", chez(async ({ m, personne, valeurs }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    const avant = await refuses(m);
    expect(await dire(m, "Paul Durand, paul@exemple.org, est mon voisin.", { personne: "Paul Durand", courriel: "paul@exemple.org", lien: "mon voisin" })).toBe(NOTE);
    expect(await dire(m, "Anne Petit est ma voisine.", { fait: "Anne Petit est sa voisine.", personne: "Anne Petit", lien: "ma voisine" })).toBe(NOTE);
    expect(await fiches(m)).toEqual([]);
    expect(await valeurs()).toHaveLength(2);
    expect(await refuses(m)).toEqual(avant);
  }));

  it("deux homonymes oubliés : l'adresse dit lequel ; le nom seul ne lève rien", chez(async ({ m, personne }) => {
    const deux = [await personne("Paul Durand", PAUL), await personne("Paul Durand", "paul@exemple.org")];
    for (const id of deux) await oublier(m, id);
    const avant = await refuses(m);
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    expect(await fiches(m)).toEqual([["Paul Durand", null, "mon associé"]]);
    expect(await refuses(m)).toEqual(avant);
    m.sql("DELETE FROM personnes");
    const avec = { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" };
    await dire(m, `Paul Durand, ${PAUL}, est mon associé.`, avec);
    const reste = ["p=paul@exemple.org paul durand", clePersonne("", "paul@exemple.org"), clePersonne("Paul Durand", null)];
    expect((await refuses(m)).sort()).toEqual([...reste].sort());
    // Dit de nouveau, avec son adresse ou son nom seul, c'est de lui qu'il parle.
    expect(await dire(m, `Paul Durand, ${PAUL}, est mon associé.`, avec)).toBe(NOTE);
    expect(await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" })).toBe(NOTE);
    expect(await fiches(m)).toEqual([["Paul Durand", PAUL, "mon associé"]]);
    expect((await refuses(m)).sort()).toEqual([...reste].sort());
  }));

  it("deux homonymes oubliés, l'un sans adresse : le nom reste refusé pour lui quand l'autre revient", chez(async ({ m, personne }) => {
    const [avec, sans] = [await personne("Paul Durand", PAUL), await personne("Paul Durand")];
    for (const id of [sans, avec]) await oublier(m, id);
    const avant = await refuses(m);
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    expect(await refuses(m)).toEqual(avant);
    m.sql("DELETE FROM personnes");
    await dire(m, `Paul Durand, ${PAUL}, est mon associé.`, { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" });
    expect(await fiches(m)).toEqual([["Paul Durand", PAUL, "mon associé"]]);
    expect(await refuses(m)).toEqual([cleSansAdresse("Paul Durand"), clePersonne("Paul Durand", null)]);
  }));

  it("oubliée sans adresse : par son nom, ou avec l'adresse qu'il écrit, sauf celle d'une fiche déjà là", chez(async ({ m, personne }) => {
    for (const courriel of [null, PAUL]) {
      await oublier(m, await personne("Paul Durand"));
      await dire(m, `Paul Durand ${courriel ?? ""} est mon associé.`, { personne: "Paul Durand", courriel, lien: "mon associé" });
      expect(await fiches(m)).toEqual([["Paul Durand", courriel, "mon associé"]]);
      expect(await refuses(m)).toEqual([]);
      m.sql("DELETE FROM personnes");
    }
    await oublier(m, await personne("Paul Durand"));
    await personne("Cabinet", PAUL);
    expect(await dire(m, `Paul Durand ${PAUL} est mon associé.`, { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" })).toBe(NOTE);
    expect(await refuses(m)).toEqual([cleSansAdresse("Paul Durand")]);
  }));

  it("après un « non » à sa question, avec ou sans adresse", chez(async ({ m, personne }) => {
    for (const courriel of [null, PAUL]) {
      const ref = await personne("Paul Durand", courriel);
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('personne', ?, ?, 'gmail_envoyes', ?)", ref, await m.c("C'est juste ?", "questions:texte"), Date.now());
      await repondre(m, m.dernier(), false);
      expect(await refuses(m)).toEqual(courriel ? [clePersonne("", courriel), "p=paul@exemple.fr paul durand"] : [clePersonne("Paul Durand", null)]);
      await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
      expect(await fiches(m)).toEqual([["Paul Durand", null, "mon associé"]]);
      expect(await refuses(m)).toEqual([]);
      m.sql("DELETE FROM personnes");
    }
  }));

  it("oubliée depuis un reçu, ou avant que l'adresse soit liée au nom : le nom lève le nom, l'adresse se lève s'il l'écrit", chez(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", PAUL, "gmail_recus"));
    expect(await refuses(m)).toEqual([clePersonne("", PAUL), clePersonne("Paul Durand", null)]);
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    expect(await fiches(m)).toEqual([["Paul Durand", null, "mon associé"]]);
    expect(await refuses(m)).toEqual([clePersonne("", PAUL)]);
    m.sql("DELETE FROM personnes");
    await dire(m, `Paul Durand, ${PAUL}, est mon associé.`, { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" });
    expect(await fiches(m)).toEqual([["Paul Durand", PAUL, "mon associé"]]);
    expect(await refuses(m)).toEqual([]);
  }));

  it.each(["Paul est mon associé.", "Paul Martin et Anne Durand sont mes associés.", "C'est mon associé : paul.durand@exemple.fr"])("son nom n'est pas dans la demande (« %s ») : rien n'est écrit, le modèle le demande", (demande) =>
    chez(async ({ m, personne, valeurs }) => {
      await oublier(m, await personne("Paul Durand", "paul.durand@exemple.fr"));
      const avant = await refuses(m);
      const entree = { personne: "Paul Durand", courriel: "paul.durand@exemple.fr", lien: "mon associé" };
      const attendu = ABSENT;
      await expect(dire(m, demande, entree)).rejects.toThrow(attendu);
      // Sans aucun mot du titulaire, de même.
      await expect(faire(m, "retenir", { fait: FAIT, ...entree })).rejects.toThrow(attendu);
      expect([await fiches(m), await valeurs(), await refuses(m)]).toEqual([[], [], avant]);
    })());

  it.each([
    ["dans la phrase seulement", "C'est de nouveau mon associé.", { lien: "associé" }],
    ["sous une autre écriture", "C'est de nouveau mon associé.", { fait: "DURAND, Paul : son associé." }],
    ["à propos d'une autre personne", "Anne Petit travaille avec lui.", { fait: "Anne Petit travaille avec Paul Durand.", personne: "Anne Petit" }],
  ])("son nom, lu plus haut dans le fil, %s : rien n'est écrit, le modèle le demande", (_, demande, entree) =>
    chez(async ({ m, personne, valeurs }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      await expect(dire(m, demande, entree)).rejects.toThrow(ABSENT);
      expect([await fiches(m), await valeurs(), await refuses(m)]).toEqual([[], [], avant]);
      // Une fois écrit, la phrase est notée, même si le modèle ne dit pas de qui elle parle.
      expect(await dire(m, "Paul Durand est mon associé.", {})).toBe(NOTE);
    })());

  it.each([["Paul est de nouveau mon associé.", "Paul"], ["M. Durand est mon associé.", "M. Durand"]])("un morceau de son nom (« %s ») : une note, et le modèle demande son nom complet", (demande, nom) =>
    chez(async ({ m, personne, valeurs }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      expect(await dire(m, demande, { fait: demande, personne: nom, lien: "associé" })).toBe(`${NOTE} Then ask them for this person's full name.`);
      expect([await fiches(m), (await valeurs()).length, await refuses(m)]).toEqual([[], 1, avant]);
      // Une adresse jamais oubliée dit que c'est une autre personne.
      expect(await dire(m, `${demande} paul@exemple.org`, { fait: demande, personne: nom, courriel: "paul@exemple.org" })).toBe(NOTE);
    })());

  it.each(["Paul Durand n'est plus mon associé.", "N'écris plus jamais à Paul Durand."])("une rupture (« %s »), que le modèle note sans dire de qui : la note seule, ses refus restent", (demande) =>
    chez(async ({ m, personne, valeurs }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      expect(await dire(m, demande, { fait: demande })).toBe(NOTE);
      expect([await fiches(m), await valeurs(), await refuses(m)]).toEqual([[], [{ texte: demande, confirme: 0 }], avant]);
    })());

  it("la phrase nomme une fiche connue, ou un mot courant qui est aussi le nom d'une personne oubliée : une note", chez(async ({ m, personne, valeurs }) => {
    for (const nom of ["Paul Durand", "Vert"]) await oublier(m, await personne(nom, `${nom.slice(-4)}@exemple.fr`));
    const avant = await refuses(m);
    expect(await dire(m, "Ma voiture a la couleur d'un sapin.", { fait: "Sa voiture est de couleur vert sapin." })).toBe(NOTE);
    await personne("Paul Durand", "paul@exemple.org");
    for (const entree of [{}, { personne: "Paul" }]) expect(await dire(m, "C'est mon associé, Paul.", entree)).toBe(NOTE);
    expect(await valeurs()).toHaveLength(3);
    expect(await refuses(m)).toEqual(avant);
  }));

  it.each(["personne", "courriel", "lien"])("un secret dans « %s » : rien n'est écrit", (champ) =>
    chez(async ({ m, personne, valeurs }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      const secret = "mot de passe : Tournesol-8841";
      await expect(dire(m, `Paul Durand est mon associé, ${secret}`, { personne: "Paul Durand", lien: "mon associé", [champ]: secret })).rejects.toThrow("a secret is never recorded");
      expect([await fiches(m), await valeurs(), await refuses(m)]).toEqual([[], [], avant]);
    })());

  it.each([PAUL, "paul\uff20exemple.fr", "?", "12"])("« %s » n'est pas un nom : une note", (nom) =>
    chez(async ({ m, personne }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      expect(await dire(m, `${nom} ${PAUL} est mon associé.`, { fait: "Un nouvel associé.", personne: nom, courriel: PAUL, lien: "mon associé" })).toBe(NOTE);
      expect(await fiches(m)).toEqual([]);
      expect(await refuses(m)).toEqual(avant);
    })());

  it("à l'accueil, sa fiche s'écrit comme avant ; ses refus se lèvent si son nom est dans ses mots", chez(async ({ m, personne }) => {
    const entree = { nom: "Paul Durand", courriel: PAUL, lien: "mon associé" };
    for (const [demande, leves] of [["Mon associé.", false], ["Paul Durand est mon associé.", true]] as const) {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      expect(await dire(m, demande, entree, "noter_personne")).toBe("Noted.");
      expect([await fiches(m), etats(m)]).toEqual([[["Paul Durand", PAUL, "mon associé"]], [{ source: "accueil", confirme: 1, lien_dit: 1 }]]);
      expect(await refuses(m)).toEqual(leves ? [] : avant);
      m.sql("DELETE FROM personnes");
    }
  }));

  it("un refus écrit pendant que les siens se lèvent reste", chez(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    const c = m.c;
    let autre: Promise<void> | undefined;
    m.c = async (t, ou) => {
      const chiffre = await c.call(m, t, ou);
      if (ou === "reglages:refuses" && !autre) await (autre = refuser(m, "une autre"));
      return chiffre;
    };
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    m.c = c;
    expect(await refuses(m)).toEqual(["une autre"]);
  }));

  it("par la porte : le titulaire l'écrit, elle est dans son Portrait", async () => {
    const { titulaire, jeton } = await inscrire(`oubli-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
    await dans(titulaire, async (m) => {
      const o = outils(m as unknown as Magasin);
      await oublier(o.m, await o.personne("Paul Durand", PAUL));
    });
    const appelle = `OUTIL retenir ${JSON.stringify({ fait: FAIT, personne: "Paul Durand", courriel: PAUL, lien: "associé" })}`;
    expect((await appel("/messages", jeton, { texte: appelle })).corps.actions).toEqual([{ outil: "retenir", decision: "lu" }]);
    const { personnes, faits } = (await appel("/portrait", jeton)).corps;
    expect(personnes).toMatchObject([{ nom: "Paul Durand", courriel: PAUL, lien: "associé", source: "accueil", confirme: true }]);
    expect(faits).toEqual([]);
    await dans(titulaire, async (m) => expect(await refuses(m as unknown as Magasin)).toEqual([]));
  });
});

describe("un fait retiré du Portrait", () => {
  const retirer = (m: Magasin, id: number) => corrigerPortrait(m, { genre: "fait", id, supprimer: true });

  it("est refusé avant d'être effacé : arrêté en route, il se refait", chez(async ({ m, fait, valeurs }) => {
    const id = await fait("ville", "Lyon");
    const sql = m.sql;
    m.sql = ((q: string, ...p: never[]) => {
      if (q.startsWith("DELETE FROM faits")) throw new Error("arrêt");
      return sql.call(m, q, ...p);
    }) as typeof m.sql;
    await expect(retirer(m, id)).rejects.toThrow("arrêt");
    m.sql = sql;
    expect(await refuses(m)).toEqual([cleFait("ville", "Lyon")]);
    await retirer(m, id);
    expect([await valeurs(), await refuses(m)]).toEqual([[], [cleFait("ville", "Lyon")]]);
  }));

  it("illisible, il s'efface quand même", chez(async ({ m, fait }) => {
    const id = await fait("ville", "Lyon");
    m.sql("UPDATE faits SET valeur_c = 'illisible' WHERE id = ?", id);
    await retirer(m, id);
    expect(m.compte("SELECT COUNT(*) AS n FROM faits")).toBe(0);
    expect(await refuses(m)).toEqual([]);
  }));
});
