// Ce que l'oubli efface, et ce qu'il laisse au titulaire : tout ce qui nomme la personne part avec elle ; elle revient s'il en
// reparle, elle seule et par ses mots seuls (reparler.ts) ; un fait qu'il a retiré du Portrait ne revient pas par les mails.

import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { apprendre, noterLecon } from "../src/titulaire/apprendre";
import { repondre } from "../src/titulaire/consolidation";
import { cleFait, clePersonne, cleSansAdresse, extraireLot, refuser, refuses, refusGardes } from "../src/titulaire/extraction";
import { corrigerPortrait, faire } from "../src/titulaire/faire";
import { repondre as repondreTour } from "../src/titulaire/jeu";
import { exporter } from "../src/titulaire/lectures";
import type { Magasin } from "../src/titulaire/magasin";
import { nommeUneOubliee, nommeur } from "../src/titulaire/reparler";
import { appel, dans, inscrire } from "./c3-outils";

/** Une instance neuve, et de quoi y poser des lignes et les relire. */
const chez = (f: (o: ReturnType<typeof outils>) => Promise<void>) => async () => {
  const { titulaire } = await inscrire(`oubli-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
  await dans(titulaire, async (m) => f(outils(m as unknown as Magasin)));
};

/** De même, sur une seule instance vidée à chaque essai : un fichier d'essais n'a que cinquante inscriptions (PLACES_GRATUITES). */
let commune: ReturnType<typeof inscrire> | undefined;
const vide = async () => {
  const { titulaire } = await (commune ??= inscrire("oubli-commune@exemple.fr"));
  await dans(titulaire, async (m) => {
    for (const table of ["personnes", "faits", "exemples", "decisions", "questions"]) m.sql(`DELETE FROM ${table}`);
    (m as unknown as Magasin).poser("refuses_c", "");
  });
  return titulaire;
};
const chezVide = (f: (o: ReturnType<typeof outils>) => Promise<void>) => async () => dans(await vide(), async (m) => f(outils(m as unknown as Magasin)));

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
    async fait(attribut: string, valeur: string, source = "seance", confirme = 1) {
      m.sql(
        "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, ?, 1, ?, ?)",
        await m.c(attribut, "faits:attribut"), await m.c(valeur, "faits:valeur"), source, confirme, Date.now(),
      );
      return m.dernier();
    },
    async exemple(texte: string, source = "gmail_envoyes") {
      m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le) VALUES ('mail:pro', ?, ?, ?)", await m.c(texte, "exemples:texte"), source, Date.now());
      return m.dernier();
    },
    async decision(situation: string, choix = "Accepter", raison: string | null = null, source = "gmail_envoyes") {
      m.sql(
        "INSERT INTO decisions (domaine, situation_c, choix_c, raison_c, source, certitude, cree_le, dit) VALUES ('mails', ?, ?, ?, ?, 1, ?, ?)",
        await m.c(situation, "decisions:situation"), await m.c(choix, "decisions:choix"), raison && (await m.c(raison, "decisions:raison")), source, Date.now(), source === "seance" ? 1 : 0,
      );
      return m.dernier();
    },
    async question(genre: "personne" | "conflit" | "decision", ref: number, autre: number | null = null) {
      m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES (?, ?, ?, ?, 'gmail_envoyes', ?)", genre, ref, autre, await m.c("C'est juste ?", "questions:texte"), Date.now());
      return m.dernier();
    },
    textes: () => Promise.all(m.sql<{ texte_c: string }>("SELECT texte_c FROM exemples ORDER BY id").map((x) => m.d(x.texte_c, "exemples:texte"))),
    ids: (table: string) => m.sql<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`).map((x) => x.id),
    valeurs: () => Promise.all(m.sql<{ valeur_c: string; confirme: number }>("SELECT valeur_c, confirme FROM faits ORDER BY id").map(async (x) => ({ texte: await m.d(x.valeur_c, "faits:valeur"), confirme: x.confirme }))),
  };
}

const PAUL = "paul@exemple.fr";
const oublier = async (m: Magasin, id: number) => corrigerPortrait(m, { genre: "personne", id, supprimer: true });

describe("oublier une personne efface ce qui la nomme", () => {
  /** Tout ce que l'instance garde du modèle de soi, déchiffré, sans les dates. */
  const tout = async (m: Magasin) => {
    const l: Record<string, unknown> = { refuses: await refuses(m), vecteurs: m.sql("SELECT genre, ref FROM vecteurs ORDER BY genre, ref") };
    for (const table of ["personnes", "faits", "exemples", "decisions", "lecons", "questions", "regles", "missions"])
      l[table] = await Promise.all(
        m.sql<Record<string, string | number | null>>(`SELECT * FROM ${table} ORDER BY id`).map(async (x) =>
          Object.fromEntries(await Promise.all(Object.entries(x).filter(([k]) => !["cree_le", "le"].includes(k)).map(async ([k, v]) => [k, k.endsWith("_c") && v !== null ? await m.d(v as string, `${table}:${k.slice(0, -2)}`) : v]))),
        ),
      );
    return l;
  };

  it.each([PAUL, null])("« Non » à sa question laisse le même état que « Retirer » (adresse : %s)", async (courriel) => {
    const etats: Record<string, unknown>[] = [];
    for (const geste of ["non", "retirer"])
      await chez(async ({ m, personne, fait, exemple, decision, question }) => {
        const paul = await personne("Paul Durand", courriel);
        const id = await question("personne", paul);
        await question("personne", await personne("paul durand", courriel));
        await question("personne", await personne("Anne Petit", "anne@exemple.fr"));
        await fait("à propos de Paul Durand", "mon associé");
        const dit = await fait("ville", "Lyon");
        await question("conflit", await fait("ville", "chez Paul Durand", "gmail_envoyes", 0), dit);
        await fait("ville", "Orléans", "gmail_envoyes", 0);
        for (const texte of ["Salut Paul, à demain.", "Merci Anne, à demain."]) await exemple(texte);
        await question("decision", await decision("Une demande de M. Durand"));
        await decision("Une demande d'Anne");
        for (const a of [PAUL, "anne@exemple.fr"]) await noterLecon(m, { domaine: "mails", genre: "envoyer", outil: "envoyer_mail", resultat: "valide", entree: { a } });
        await apprendre(m);
        m.sql("INSERT INTO vecteurs (genre, ref, v_c) SELECT 'exemple', id, 'v' FROM exemples UNION ALL SELECT 'fait', id, 'v' FROM faits WHERE confirme = 1");
        await (geste === "non" ? repondre(m, id, false) : oublier(m, paul));
        etats.push(await tout(m));
      })();
    expect(etats[0]).toEqual(etats[1]);
    const lus = JSON.stringify({ ...etats[0], refuses: [], lecons: [], decisions: (etats[0].decisions as { source: string }[]).filter((d) => courriel || d.source !== "apprentissage") });
    expect(lus).not.toMatch(/paul|durand/i);
    expect(lus).toMatch(/Anne Petit.*Lyon.*Orléans.*Merci Anne.*Une demande d'Anne/);
    expect(etats[0].refuses).toEqual(courriel ? [clePersonne("", PAUL), clePersonne("Paul Durand", null), "p=paul@exemple.fr paul durand"] : [cleSansAdresse("Paul Durand")]);
  });

  it("un « Non » attend la fin d'un « Retirer »", async () => {
    await runInDurableObject(await instanceDe(env, await vide(), "europe"), async (instance) => {
      const t = instance as unknown as { m: Magasin; corriger(g: object): Promise<void>; repondreQuestion(id: number, oui: boolean): Promise<void> };
      const { personne, question, ids } = outils(t.m);
      const id = await personne("Paul Durand", PAUL);
      const q = await question("personne", id);
      const [retirer, non] = await Promise.allSettled([t.corriger({ genre: "personne", id, supprimer: true }), t.repondreQuestion(q, false)]);
      expect(retirer.status).toBe("fulfilled");
      expect(non).toMatchObject({ status: "rejected", reason: { message: "question introuvable" } });
      expect(ids("personnes")).toEqual([]);
    });
  });

  // La fiche oubliée (son adresse est PAUL), les textes qui la nomment, ceux qui ne la nomment pas.
  it.each<[string, string[], string[]]>([
    ["Paul Durand", ["Je vois paul durand.", "DURAND Paul est là.", "Merci à M. Durand.", "merci à monsieur durand", "Salut Paul, à demain.", "Écris à : Paul@Exemple.fr."], ["La maison Durand.", "un paul, un durand", "Salut Pauline,", "Écris à : Paul.Durand@exemple.org."]],
    ["M. Paul Durand", ["Je vois Paul Durand.", "Le Dr Durand est là.", "Salut Paul,"], ["La maison Durand."]],
    ["Éric Petit", ["eric petit revient", "Salut Eric,", "Mme et M. PETIT"], ["Un Petit mot."]],
    ["Anna Meier", ["Guten Tag Frau Meier,"], ["Meier & Co"]],
    ["Marie Claire Blanc", ["Mme Blanc est là.", "Salut Marie,"], ["Salut Claire,"]],
    ["Anne de la Tour", ["Mme de la Tour est là."], ["La Tour est haute.", "De rien."]],
    ["Jean-Marc Roux", ["Salut Jean-Marc,", "Salut Jean Marc,"], ["Salut Jean,", "Salut Marc,"]],
    ["Durand, Paul", ["Salut Paul,", "Je vois Paul Durand.", "M. Durand est là."], ["La maison Durand."]],
    ["DURAND Paul", ["Salut Paul,", "M. Durand est là."], ["La maison Durand."]],
    ["M. LE GOFF Paul", ["Salut Paul,", "M. Le Goff est là."], ["Le devis est prêt."]],
    ["PAUL DURAND", ["Salut Paul,", "M. Durand est là."], ["La maison Durand."]],
    ["M. Durand", ["m. durand est là"], ["Durand est là.", "un durand"]],
    ["M. Le Goff", ["M. Le Goff est là."], ["Le devis est prêt."]],
    ["P. Durand", ["P. Durand est là.", "M. Durand est là."], ["P.S. : merci."]],
    ["Paul D.", ["Salut Paul,"], ["M. D'Angelo est là.", "M. D. est là."]],
    ["Rose", ["Merci Rose !"], ["la rose est fanée"]],
    ["Pierre Blanc", ["Salut Pierre,"], ["une pierre, un mur blanc"]],
    ["Service Client", ["Le Service Client a répondu."], ["Service compris."]],
  ])("« %s »", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  // Un mot seul ne nomme personne ; dans le doute sur ce qu'est un nom, un titre ne suffit pas non plus.
  it.each<[string, string[], string[]]>([
    ["AXA Suisse", ["AXA Suisse a répondu.", "Bonjour AXA, merci."], ["Je pars en Suisse demain, à lundi.", "AXA a répondu.", "M. Suisse est là."]],
    ["UBS Genève", ["Le compte UBS Genève est ouvert."], ["J'habite à Genève depuis dix ans.", "Bonjour,\n\nUBS a répondu."]],
    ["Étude Muller", ["L'Étude Muller a répondu."], ["L'étude Muller a répondu.", "Étude de marché en pièce jointe.", "M. Muller est là."]],
    ["Crédit Agricole", ["Le Crédit Agricole a répondu."], ["Le crédit agricole a répondu.", "Crédit accepté, merci beaucoup.", "Bonjour, Crédit accepté."]],
    ["Contact Presse", ["Écris au Contact Presse."], ["Écris au contact presse.", "Contact pris ce matin avec elle.", "Merci\nContact pris ce matin."]],
    ["JP Durand", ["Salut JP, à demain.", "Je vois JP Durand."], ["La rue Durand est barrée.", "M. Durand est là."]],
    ["SCI Roux", [], ["Salut Roux, à demain.", "La SCI est vendue."]],
    ["BLANC Claire", ["Salut Claire,", "Mme Blanc est là."], ["On voit Claire lundi.", "Claire et nette, merci.", "Blanc cassé."]],
    ["Mme Florence Roux", ["Bonjour Florence,"], ["On voit Florence lundi.", "Florence, puis Rome."]],
    ["Pierre-Yves Blanc", ["Salut Pierre-Yves,"], ["Pierre-Yves est là.", "Pierre blanche, mur gris."]],
    ["Pierre Blanc", ["Salut Pierre, à demain.", "MERCI Pierre", "M. Blanc est là."], ["J'ai vu Pierre hier.", "Pierre blanche, mur gris.", "salut pierre", "Merci ! Pierre blanche."]],
    ["Vert", ["Salut Vert,"], ["Je vois Vert demain.", "Vert de rage.", "Merci. Vert de rage.", "Call me. Vert de rage.", "Merci,\nVert de rage.", "un sapin vert"]],
    ["Vert S.A.", ["Vert S.A. a répondu."], ["Je vois Vert demain."]],
    ["Vert (Lyon)", ["Salut Vert,"], ["Merci Lyon."]],
    ["Étude Muller (Paul)", [], ["Paul est là."]],
    ["Durand, Zébulon", ["Cher Zébulon,"], ["Zébulon est là.", "Cher Durand,"]],
    ["Thomas, Paul", ["Salut Paul,", "M. Thomas est là."], ["Paul est là.", "Thomas est là."]],
    ["Le Goff, Paul (Garage SA)", ["Salut Paul,", "le dossier paul le goff"], ["Paul est là.", "Le Garage SA a répondu."]],
    ["Zébulon D.", ["Zébulon D. est là.", "Salut Zébulon,"], ["Zébulon est là.", "zébulon"]],
    ["Mme Zoubida Roux", ["Salut Zoubida,", "Mme Roux est là."], ["Zoubida est là.", "La maison Roux."]],
    ["M. et Mme Durand", ["M. Durand est là.", "Mme Durand est là."], ["Et voilà."]],
    ["Marie-Claire Blanc", ["Chère Marie-Claire,"], ["Marie-Claire est là.", "Marie est là.", "Je vois Marie. Claire aussi."]],
    ["constructor", [], ["Un mot."]],
  ])("« %s », dans le doute ou non", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  it.each(["Paul Durand, Garage SA", "Paul Durand (Garage SA)", "Paul Durand, PhD", "M. Durand, Garage SA", "Durand, Paul (Garage SA)"])("« %s » : ce qui suit son nom n'en fait pas partie", (nom) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      const restent = ["Le Garage SA a répondu.", "La maison durand."];
      for (const texte of ["Je vois M. Durand jeudi.", ...(nom.includes("Paul") ? ["Je vois Paul Durand.", "Salut Paul, à demain."] : []), ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  it.each<[string, string[], string[]]>([
    ...[", Garage SA", " (Garage SA)", " | Garage SA", " - Garage SA", " – Garage SA", " via LinkedIn", ","].map((suite): [string, string[], string[]] => [`Kate Durand${suite}`, ["Kate Durand est là.", "Salut Kate,"], ["Le Garage SA a répondu.", "Vu sur LinkedIn.", "Kate est là."]]),
    ["Étude Muller, Genève", ["L'Étude Muller a répondu."], ["Merci Genève, à demain."]],
    ["Garage SA - Paul Durand", ["Salut Paul,", "Paul Durand est là."], ["Je vois Paul.", "Le Garage SA a répondu."]],
    ["Garage SA | Paul Durand (Lyon)", ["Paul Durand est là."], ["Le Garage SA a répondu."]],
    ["Vert,", ["Salut Vert,"], ["Vert de rage."]],
    ["Vert - Garage SA", ["Salut Vert,"], ["Le Garage SA a répondu.", "Je vois Vert demain."]],
    ["Le Goff, Yannig", ["Cher Yannig,", "Je vois Yannig Le Goff."], ["La famille Le Goff."]],
    ["van der Berg, Luc", ["Salut Luc,", "M. van der Berg est là."], ["Je vois Luc.", "La famille van der Berg."]],
  ])("« %s », avec ou sans ce qui l'accompagne", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  it("avec ou sans ce qui l'accompagne, ses fiches sans adresse partent ensemble", chezVide(async ({ m, personne, ids }) => {
    await personne("Paul Durand");
    await personne("Durand, Paul (Lyon)");
    await oublier(m, await personne("Garage SA | Paul Durand (Lyon)"));
    expect(ids("personnes")).toEqual([]);
  }));

  // Un nom entier veut ses majuscules, sauf avec un prénom qui n'est rien d'autre.
  it.each<[string, string[], string[]]>([
    ["Service Client", ["J'ai appelé le Service Client.", "SERVICE CLIENT"], ["Je transmets au service client.", "Je transmets au Service client."]],
    ["La Poste", ["J'ai appelé la Poste ce matin."], ["La poste est fermée."]],
    ["Banque de Genève", ["La Banque de Genève a répondu."], ["Une banque de Genève a répondu."]],
    ["Studio 54", ["Le Studio 54 a répondu."], ["Un studio 54 fois trop cher."]],
    ["Will Be", ["Je vois Will Be."], ["It will be fine."]],
    ["Mme Bonne Journée", ["Je vois Bonne Journée."], ["Je te souhaite une bonne journée."]],
    ["Zébulon D. Roux", ["Le dossier ROUX Zébulon D. est là."], ["zébulon d. roux", "un zébulon roux"]],
    ["A. Petit", ["A. Petit est là.", "Petit A. est là.", "M. Petit est là."], ["Vendu à petit prix.", "A petit prix.", "a. petit"]],
  ])("« %s », en majuscules ou non", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  it("d'un reçu jamais confirmé, un nom qui n'est pas sûrement celui d'une personne ne compte pas, son adresse si", chezVide(async ({ m, personne, exemple, textes }) => {
    const restent = ["Merci, bonne journée à toi.", "Bonne Journée !"];
    for (const texte of [...restent, "Paul Durand est là.", "Écris à bonne@exemple.fr"]) await exemple(texte);
    await oublier(m, await personne("Paul Durand", PAUL, "gmail_recus"));
    await oublier(m, await personne("Bonne Journée", "bonne@exemple.fr", "gmail_recus"));
    expect(await textes()).toEqual(restent);
    const confirmee = await personne("Bonne Journée", "bonne@exemple.fr", "gmail_recus");
    m.sql("UPDATE personnes SET confirme = 1 WHERE id = ?", confirmee);
    await oublier(m, confirmee);
    expect(await textes()).toEqual(restent.slice(0, 1));
  }));

  it.each<[string, string, string]>([
    ["Paul Est", "Paul Est a répondu.", "Paul est en retard."],
    ["Paul Durand", "Paul DURAND a répondu.", "un mail de paul durand"],
    ["C. Est", "C. Est a répondu.", "C'est bon pour moi."],
    ["L. Équipe", "L. Équipe a répondu.", "Je vois avec l'Équipe, ou L'Équipe."],
  ])("« %s », d'un reçu jamais confirmé, veut ses majuscules : « %s » part, « %s » reste", (nom, part, reste) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [part, reste]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL, "gmail_recus"));
      expect(await textes()).toEqual([reste]);
    })());

  // Une initiale est une majuscule, sans apostrophe derrière, avec son point si elle est aussi un mot ; la lettre d'une élision ou
  // d'une liaison n'en est pas une.
  it.each<[string, string, string[], string[]]>([
    ["Marc A.", "Marc Dupont", ["Marc A. a répondu hier.", "Merci à Marc A."], ["Marc a répondu hier.", "Marc à Genève jeudi.", "À Marc de voir."]],
    ["Marc A", "Marc Dupont", ["Marc A. arrive."], ["Marc A arrive.", "Marc a répondu hier.", "A Marc de voir."]],
    ["marc a", "Marc Dupont", ["Marc A. arrive."], ["Marc a répondu hier."]],
    ["Sophie L.", "Sophie Rey", ["Sophie L. attend le devis.", "Sophie L attend le devis."], ["Sophie l'a envoyé hier.", "SOPHIE L'A ENVOYÉ", "Sophie l attend."]],
    ["Marc É. Petit", "Marc Dupont", ["Marc É. Petit est là.", "Marc Petit est là ?"], ["Marc est là."]],
    ["J.-P. Durand", "Marc Dupont", ["J.-P. Durand est là.", "J. P. Durand est là."], ["j.-p. durand", "Durance."]],
    ["Marc O'Brien", "Marc Dupont", ["Marc O'Brien est là.", "marc o’brien"], ["Marc est là."]],
    ["Jeanne d'Arc", "Jeanne Rey", ["Jeanne d'Arc est là.", "JEANNE D'ARC"], ["Jeanne est là."]],
    ["José Ortega y Gasset", "José Rey", ["José Ortega y Gasset est là."], ["José est là."]],
    ["josé ortega y gasset", "José Rey", ["José Ortega y Gasset est là."], ["José est là."]],
    ["李 明", "Marc Dupont", ["Bonjour, 李 明 est là."], ["李 est là."]],
    ["Studio 5", "Marc Dupont", ["Le Studio 5 est là."], ["Un studio à 5 minutes."]],
  ])("« %s » oublié, « %s » gardé", (nom, garde, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await personne(garde, "garde@exemple.fr");
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  // Un titre d'homme ou de femme contredit l'autre ; un prénom lié à un autre mot par un trait d'union est un autre nom.
  it.each<[string, string[], string[]]>([
    ["Mme Andrea Roux", ["Mme Roux est là.", "Andrea Roux est là.", "M. et Mme Roux sont là.", "Le Dr Roux est là.", "Merci monsieur. Andrea Roux est là."], ["Mlle Andrea est là.", "Bonjour monsieur, Andrea est là.", "M. Roux est là.", "M. Andrea Roux est là.", "m. roux est là", "m. andrea roux est là", "Monsieur Andrea est là.", "Herr Dr. Roux ist da."]],
    ["M. Roux", ["M. et Mme Roux sont là.", "Mme et M. Roux sont là."], ["Mme Roux est là.", "Frau Roux ist da."]],
    ["Andrea Roux", ["M. Roux est là.", "Mme Roux est là."], ["La maison Roux."]],
    ["Jean Roux", ["Salut Jean - Pierre aussi.", "Mme Roux-Blanc est là.", "-Jean Roux arrive."], ["Je vois Jean.", "Jean-Pierre est là.", "À Saint-Jean demain.", "Salut Jean-Pierre, à demain.", "Jean‑Pierre est là."]],
    ["Pierre Roux", ["Pierre Roux est là."], ["Jean-Pierre Roux est là.", "Roux Pierre-Yves est là.", "Je vois Saint-Pierre."]],
    ["Jean-Pierre Roux", ["Salut Jean-Pierre,", "Salut Jean Pierre,"], ["Jean-Pierre est là.", "Je vois Jean Pierre.", "Salut Jean,", "Salut Pierre,"]],
  ])("« %s », ou quelqu'un d'autre", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  // Un titre : toutes ses écritures ; abrégé en une ou deux lettres, avec sa majuscule et sans apostrophe.
  it.each<[string, string[], string[]]>([
    ["Paul Honoré", ["Me Honoré est là.", "monsieur honoré"], ["Votre confiance m'honore.", "Votre confiance M’honore.", "il me honore"]],
    ["Julie Marie", ["Mme Marie est là."], ["Je me marie samedi."]],
    ["Thomas More", ["Mr More is here."], ["Tell me more about it."]],
    ["M. Honoré", ["m. honoré est là"], ["Votre confiance m'honore.", "Merci. honoré de vous lire."]],
    ["Marco Rossi", ["Signor Rossi è qui.", "la signora Rossi", "Sig. Rossi è qui.", "Sig.ra Rossi è qui.", "Dott. Rossi è qui.", "Dott.ssa Rossi è qui."], ["La casa Rossi."]],
    ["Hans Meier", ["Professor Meier ist da."], ["Meier ist da."]],
    ["John Smith", ["Doctor Smith is here."], ["Smith is here."]],
    ["Dr. med. Paul Durand", ["Paul Durand est là.", "Salut Paul,", "Le Dr. med. dent. Durand est là.", "Le Dr Durand est là."], ["Je vois Paul.", "La rue Durand est barrée."]],
    ["Prof. Dr.iur. Zoubida Roux", ["Salut Zoubida,"], ["Je vois Zoubida.", "Je vois Iur.", "Salut Iur,"]],
    ["Dr. Phil Roux", ["Salut Phil,"], ["Je vois Phil.", "Le Roux est là."]],
  ])("« %s », avec un titre", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL));
      expect(await textes()).toEqual(restent);
    })());

  // Sur la règle seule, sans instance : ce qui nomme une personne, ce qui en nomme une autre ou personne.
  describe("ce qui la nomme", () => {
    const fiche = (ecrit: string, courriel = PAUL, source = "gmail_envoyes") => ({ ecrit, courriel, confirme: 0, source });
    const nomme = (nom: string, titulaire = ["Camille"], autres: string[] = []) => nommeur([fiche(nom)], autres.map((a, i) => fiche(a, `autre${i}@exemple.fr`)), titulaire);
    const chacun = (nom: string, partent: string[], restent: string[]) => {
      const lit = nomme(nom);
      expect([...partent, ...restent].filter(lit)).toEqual(partent);
    };

    it.each<[string, string[], string[]]>([
      ["Paul Durand", ["Durand Paul", "Salut Paul, à demain", "Hi Paul!", "Guten Morgen Paul", "Merci beaucoup Paul"], ["Paul a validé le devis", "Je vois Paul Martin demain", "12 rue Paul Bert", "avis de Paul", "Présents : Marc, Paul, Sophie.", "Paul et Marie viennent.", "Saint Paul de Vence", "Merci pour Paul"]],
      ["Paul", ["Salut Paul", "Merci Paul !"], ["Paul a validé", "M. Paul est là"]],
      ["Herr Sommer", ["Herr Sommer hat zugesagt.", "Ich habe Herrn Sommer getroffen."], ["Diesen Sommer renovieren wir.", "Hallo Sommer"]],
      ["Mme Martin", ["Madame Martin"], ["Je vois Paul Martin demain.", "Le café Martin est fermé.", "M. Martin a répondu."]],
      ["Francisco Silva", ["Hola Francisco,"], ["Viajo a San Francisco el lunes."]],
      ["Jean Blanc", ["Je vois Jean Blanc demain."], ["un jean blanc en taille 40"]],
      ["Team Zermatt", ["Team Zermatt ist da"], ["Hallo Team"]],
      ["DURAND PAUL", ["M. Durand a confirmé.", "Paul Durand"], ["Salut Paul", "Paul a confirmé."]],
      ["Rossi Mario", ["Il Sig. Rossi ha confermato."], ["Mario ha confermato."]],
      ["Zoubida Bernard", ["Salut Zoubida,", "Mme Bernard"], ["Salut Bernard, à demain"]],
      ["M. et Mme Durand", ["M. Durand", "M. et Mme Durand"], ["M. et Mme sont invités", "Mme et M. Roux"]],
    ])("« %s » : un mot seul ne nomme personne", chacun);

    it.each<[string, string[], string[]]>([
      ["Juan García López", ["Juan García ha confirmado.", "Juan López", "El Sr. García ha confirmado.", "Sr. López"], ["García López", "juan garcía", "Juan ha confirmado.", "Je vois Juan. García ne vient pas."]],
      ["Marie Claire Blanc", ["Marie Blanc est là.", "Mme Blanc est là.", "Salut Marie Claire,"], ["Marie Claire", "J'ai lu Marie Claire hier.", "Mme Claire est là."]],
      ["Anne de la Tour", ["Mme de la Tour est là.", "Mme Tour est là."], ["La Tour est haute.", "Anne de la compta est là."]],
      ["Juan de la Cruz López", ["Sr. de la Cruz", "Juan Cruz"], ["la Cruz Roja"]],
      ["Sr. de la Cruz López", ["El Sr. de la Cruz ha firmado."], ["la Cruz Roja"]],
      ["Marie Martin-Dupont", ["Mme Martin-Dupont", "Mme Dupont"], ["Marie Martin est là."]],
      ["Marie-Zoubida Roux", ["Mme Roux"], ["Mme Zoubida est là."]],
      ["Sophie Durand-Roux", ["Mme Durand a signé.", "Mme Roux a signé.", "Mme Durand-Roux a signé."], ["Durand-Roux SA"]],
    ])("« %s » : son prénom et un de ses noms de famille, ou un titre et l'un d'eux", chacun);

    it.each<[string, string[], string[]]>([
      ["Paul Durand", ["Salut Paul Durand", "Salut Paul D. est là.", "Salut Paul,\nMartin arrive demain.", "Salut Paul\nMartin", "Salut Paul ! Martin arrive"], ["Salut Paul Martin", "Salut Paul M. est là.", "Salut Paul C. est là.", "Merci à M. Paul Lefèvre.", "M. Durand Martin", "Bonjour M. Durand Martin, merci"]],
      ["Juan García López", ["Sr. García López"], ["Juan García Márquez ha confirmado.", "Sr. García Márquez"]],
      ["Paul Keller", ["Hallo Paul Vielen Dank für die Unterlagen.", "Sehr geehrter Herr Keller Vielen Dank", "Lieber Paul Herzlichen Dank"], ["Guten Tag Paul Meier, vielen Dank"]],
      ["Anne Durand", ["Salut Anne Merci pour ton mail", "Salut Anne Merci", "Salut Anne J'ai bien reçu le devis.", "Bonjour Anne Voici le devis.", "Bonjour Mme Durand Merci pour votre retour."], ["Mme Durand Martin est là."]],
      ["Hans Keller", ["Sehr geehrter Herr Keller\nDie Offerte ist bereit.", "Lieber Hans\nDie Offerte ist bereit."], ["Hallo Hans Frei, danke", "Hallo Hans Von Allmen"]],
    ])("« %s » : pas devant un autre nom ; derrière un salut, une phrase peut commencer", chacun);

    it.each<[string, string[], string[]]>([
      ["Carmen Ruiz", ["Señora Ruiz", "la Srta. Ruiz", "La Dra. Ruiz", "Doctora Ruiz", "senhora Ruiz", "signorina Ruiz"], ["Ruiz ha firmado"]],
      ["Marco Bianchi", ["Il signore Bianchi", "Dottor Bianchi", "l'avvocato Bianchi", "Avv. Bianchi", "El señor Bianchi", "O senhor Bianchi", "MM. Bianchi et Roux", "Ing. Bianchi"], ["Ing Bianchi"]],
      ["ING Direct", ["ING Direct a répondu"], ["Direct a répondu", "M. Direct"]],
      ["Ing. Marco Rossi", ["Marco Rossi", "Ciao Marco", "Sig. Rossi"], ["Marco è qui"]],
    ])("« %s » : les titres d'autres langues, et « Ing. » avec son point", chacun);

    it.each<[string, string[], string[]]>([
      ["João da Silva", ["O senhor da Silva ligou.", "Sr. Silva", "João Silva", "Olá João,"], ["O senhor da portaria ligou, ligo de volta amanhã.", "A senhora da limpeza vem na terça."]],
      ["Maria dos Santos", ["A senhora dos Santos ligou.", "Maria Santos"], ["A Maria dos recursos humanos confirmou a reunião."]],
      ["Ana del Río", ["La señora del Río ha llamado.", "Sra. Río"], ["La señora del banco me pide el contrato."]],
      ["Giulia Della Valle", ["La signora Della Valle", "Sig.ra Valle"], ["La signora della reception ha confermato."]],
      ["Marco Di Stefano", ["Il signor Di Stefano"], ["Il signor di sopra ha chiamato."]],
      ["Vincent van Gogh", ["Herr van Gogh"], ["Herr van der Berg kommt."]],
      ["Anna Maria Do", ["Frau Do hat zugesagt."], ["Do ist frei."]],
      ["Marie Claire B.", ["Marie Claire B. est là."], ["Marie B. est là."]],
    ])("« %s » : une particule n'est pas un nom de famille", chacun);

    it.each<[string, string[], string[]]>([
      ["Paul Durand", ["le dossier Durand, Paul est clos", "Merci Durand, Paul arrive", "Voir DURAND Paul demain.", "Voir Durand Paul, Directeur", "Claire, DURAND Paul et Luc", "Je vois Claire. Durand, Paul arrive.", "Luc, Paul Durand et Anne", "Présents : Paul Durand Directeur", "Présents : DURAND Paul Directeur"], ["Présents : Zoubida DURAND Paul MARTIN", "Présents : Claire Durand, Paul Martin.", "Présents : Claire Durand, Paul et Luc.", "J'ai vu Zoubida Durand, Paul et Luc.", "claire durand, paul martin", "C. Durand, Paul et Luc", "Claire Martin-Durand, Paul et Luc", "Claire Durand\nPaul Martin", "Claire Durand - Paul Martin", "Claire Durand / Paul Martin", "Claire Durand Paul est là", "Zoubida Durand Paul Martin", "MARTIN Paul, DURAND Claire", "MARTIN Paul\nDURAND Claire", "MARTIN Paul - DURAND Claire", "KELLER Paul - DURAND Claire"]],
      ["Anna Keller", ["Keller, Anna"], ["Teilnehmer: Urs Keller, Anna Meier und ich."]],
      ["Marco Rossi", ["Rossi Marco"], ["Presenti: Giulia Rossi, Marco Bianchi."]],
      ["Ana García", ["Ana García"], ["Asistentes: Luis García, Ana López y yo."]],
      ["João Costa", ["João Costa"], ["Presentes: Rita Costa, João Pinto."]],
      ["John Baker", ["John Baker"], ["Attendees: Kate Baker, John Mills and me."]],
      ["Juan García López", ["García López, Juan"], ["Ana García López, Juan Ruiz"]],
    ])("« %s » : dans une liste, le nom de l'un et le prénom du suivant sont deux personnes", chacun);

    it.each<[string, string[], string[]]>([
      ["Peter Müller", ["Peter Müller hat unterschrieben.", "Er will Peter Müller treffen.", "Je vois Hans, Peter Müller et Luc.", "Hans und Peter Müller", "Merci Hans. Peter Müller a signé.", "Hans\nPeter Müller", "Will Peter Müller den Vertrag unterschreiben?", "In Milan Peter Müller unterschrieb."], ["Jan Peter Müller hat unterschrieben.", "Hans Peter Müller hat unterschrieben.", "Je vois M. Hans Peter Müller.", "hans peter müller", "HANS PETER MÜLLER"]],
      ["Luis García", ["Luis García ha firmado."], ["José Luis García ha firmado."]],
      ["Marie Dupont", ["Voir Marie Dupont."], ["Anne Marie Dupont a signé.", "Rose Marie Dupont a signé."]],
      ["Paul Durand", ["Voir Paul Durand.", "Will Paul Durand be there on Monday?", "Grant Paul Durand access to the folder.", "À Noël Paul Durand sera absent.", "Depuis Milan Paul Durand suit le dossier."], ["Jean Paul Durand a signé.", "Pierre Paul Durand a signé."]],
      ["Garage Roux", ["Voir Luc Garage Roux demain."], []],
      ["Paolo Rossi", ["Vedo Paolo Rossi.", "Sarà Paolo Rossi a gestire la pratica."], ["Gian Paolo Rossi ha firmato."]],
      ["Paola Rossi", ["Ti presento la mia Paola Rossi.", "Vedo domani la bruna Paola Rossi.", "Mia Paola Rossi, ti scrivo domani.", "la mia paola rossi"], ["Anna Paola Rossi ha firmato.", "anna paola rossi"]],
      ["Carlos Silva", ["Carlos Silva", "Encontrei ali Carlos Silva ontem."], ["João Carlos Silva confirmou."]],
      ["Hans Peter Müller", ["Hans Peter Müller hat unterschrieben."], []],
    ])("« %s » : derrière un autre prénom, c'est quelqu'un d'autre", chacun);

    it.each<[string, string[], string[]]>([
      ["Bonne Table", ["Merci Bonne Table", "Bonne Table a répondu."], ["Merci\nBonne soirée,\nCamille", "Bonjour\nBonne année à vous"]],
      ["Grüsse Bern AG", ["Grüsse Bern AG hat zugesagt."], ["Vielen Dank\nGrüsse\nCamille"]],
      ["Contact Presse", ["Contact Presse a appelé."], ["Merci\nContact pris ce matin avec le garage."]],
      ["Sara Rossi", ["Grazie Sara, a domani", "Grazie Sara per il documento"], ["Grazie\nSarà pronto per domani mattina."]],
      ["Will Smith", ["Thanks Will, see you.", "Thanks Will for your help"], ["Thanks\nWill be there at 5."]],
      ["Zoubida Roux", ["Salut Zoubida, à demain", "Salut Zoubida on se voit demain ?"], []],
      ["Zusammen AG", ["Zusammen AG hat zugesagt."], ["Hallo Zusammen, der Termin passt."]],
      ["Equipo Soporte", ["Equipo Soporte ha confirmado."], ["Hola Equipo, gracias."]],
    ])("« %s » : derrière un salut, le prénom est sur la même ligne", chacun);

    it.each<[string, string[], string[]]>([
      ["Éric Petit", ["Bonjour Monsieur Petit, merci", "M.Petit", "M. Petit"], ["Bonjour Madame, petit rappel pour le devis de mardi.", "Bonjour Docteur\nPetit souci hier.", "Merci madame. Petit rappel : le devis expire."]],
      ["M. Petit", ["m. petit est là", "Dr. Petit", "Monsieur Petit"], ["taille m petit modèle", "Oui. Petit rappel.", "Merci madame. Petit rappel : le devis expire.", "bonjour docteur. petit souci hier"]],
      ["Laura Bueno", ["Gracias señora Bueno"], ["Gracias señora, bueno, nos vemos el lunes."]],
      ["John Will", ["Dear Doctor Will,"], ["Dear Doctor, will you be there on Monday?"]],
      ["Herr Kurz", ["Danke, Herr Kurz"], ["Vielen Dank, Frau Professor. Kurz zur Info."]],
    ])("« %s » : un titre et son nom se touchent", chacun);

    it.each<[string, string[], string[]]>([
      ["Paul Durand", ["M. Durand a signé.", "Merci à Claire, M. Durand a signé.", "Je vois Claire. M. Durand a signé.", "Voir M. Durand demain.", "Option B, M. Durand a signé.", "Mme et M. Durand", "À Milan M. Durand sera présent.", "À Florence M. Durand sera présent.", "À Constance M. Durand sera présent.", "À Noël M. Durand sera absent."], ["Milan M. Durand a signé.", "J'ai écrit à Frank M. Durand.", "J.-M. Durand a signé.", "J. M. Durand a signé.", "Jean M. Durand a signé.", "Luc M. Durand a signé."]],
      ["M. Durand", ["M. Durand a signé."], ["J.-M. Durand a signé.", "Jean M. Durand a signé."]],
      ["Lisa Keller", ["Frau Keller"], ["John M. Keller signed the contract."]],
    ])("« %s » : derrière une initiale ou un prénom, « M. » est une initiale", chacun);

    it.each<[string, string[], string[], string[]]>([
      ["Camille Roux", ["Camille"], ["Je vois Camille Roux demain.", "M. Roux est là."], ["Je regarde ça demain. Cordialement, Camille Roux", "Camille Roux, gérante", "Camille Roux gérante du garage", "Signé Camille Roux gérante du garage", "Cordialement Camille Roux gérante du garage", "Cordialement, Camille Roux gérante", "Bien à vous Camille Roux gérante", "Bonjour, c'est Camille Roux du garage.", "à jeudi\nCamille Roux gérante", "à jeudi Camille Roux\ngérante", "Je vois Camille Roux."]],
      ["Camille Roux", ["Camille", "Garage du Lac"], ["Je vois Camille Roux demain."], ["Bien à vous, Camille Roux"]],
      ["Camille Roux", ["Camille", "Camille"], ["Je vois Camille Roux demain."], ["Bien à vous, Camille Roux"]],
      ["Juan García López", ["Juan"], ["Veo a Juan García mañana."], ["Un saludo, Juan García"]],
      ["Camille Durand", ["Camille", "Camille Roux"], ["Voir avec Camille Durand"], ["Bien à vous, Camille Roux", "Durand, Camille"]],
      ["Camille Best", ["Camille", "Camille Roux"], ["Voir avec Camille Best"], ["Best, Camille", "Best Camille"]],
      ["Marie Camille Roux", ["Camille", "Camille Blanc"], ["Voir avec Marie Camille Roux"], ["Marie, Camille"]],
      ["Camille", ["Camille"], [], ["Je vois Camille demain.", "Salut Camille"]],
      ["Paul Durand", [], ["Voir avec Paul Durand"], []],
      ["Paul Durand", [""], ["Voir avec Paul Durand"], []],
      // Son nom affiché a son prénom, et pas toujours son nom de famille.
      ...["Camille - Garage du Lac", "Camille du Garage", "Camille | Garage", "Camille (Garage)", "Camille - Garage", "Camille Garage Auto Service", "Camille R."].map((affiche): [string, string[], string[], string[]] =>
        ["Camille Roux", ["Camille", affiche], ["Je vois Camille Roux demain.", "Je vois M. Roux demain."], ["Bien à vous, Camille Roux", "Camille Roux, gérante", "Cordialement Camille Roux gérante", "Cordialement, Dr Camille Roux", "Cordialement, Dr Roux", "Merci d'avance\nCamille Roux", "Dr Roux, cardiologue"]]),
      ["Camille Roux", ["Camille", "Camille Garage"], ["M. Roux est là."], ["Bien à vous, Camille Roux", "Cordialement, Dr Roux"]],
      ["Camille Durand", ["Camille", "Garage du Lac | Camille Roux"], ["Camille Durand demande un délai.", "M. Durand"], ["À jeudi, Camille Durand"]],
      ["Camille Durand", ["Camille", "Camille Roux"], ["M. Durand", "Je vois Camille Durand.", "Camille Durand demande un délai.", "Hier, Camille Durand a signé.", "Je vois M. Durand."], ["À jeudi, Camille Durand", "Camille Durand, gérante"]],
      ["Paul Blanc", ["Paul", "Paul Moreau"], ["Je vois Paul Blanc."], ["Je préfère le Blanc, Paul"]],
      ["Marie Paul", ["Jean-Paul", "Jean-Paul Moreau"], ["Je vois Marie Paul."], []],
      ["Marie-Claire", ["Camille"], ["C'est Marie-Claire."], []],
      // Il signe de son titre et de son nom, ou de son initiale.
      ["Camille Roux", ["Camille"], ["M. Roux est là.", "Je vois M. Roux demain.", "Je vois le Dr Camille Roux demain."], ["Cordialement, Dr Roux", "Bien à vous, Mme Roux", "Mme Roux, gérante", "Dr Camille Roux cardiologue", "Cordialement Dr Roux cardiologue", "À jeudi, Dr Roux cardiologue", "Merci. Dr Roux cardiologue", "Votre conseillère Camille Roux reste à votre disposition."]],
      ["Dr Camille Roux", ["Camille"], ["Je vois le Dr Roux demain."], ["Cordialement, Dr Roux", "Cordialement, Dr Camille Roux", "cordialement, dr. camille roux"]],
      ["Dr Roux", ["Camille"], ["Je vois le Dr Roux.", "Bonjour Dr Roux", "Dr Roux, cardiologue"], ["Cordialement, Dr Roux", "Bien à vous Dr Roux"]],
      ["M. Durand", ["Camille"], ["Demain M. Durand passe.", "Ist Herr Durand da?"], ["Cordialement M. Durand gérant", "Bonjour, ici M. Durand"]],
      ["Dr Martin-Roux", ["Camille"], ["Je vois le Dr Martin-Roux."], ["Cordialement, Dr Martin-Roux"]],
      ["Dr Roux", ["Camille", "Camille Blanc"], ["Demain, c'est Dr Roux."], []],
      ["Dr Paul Durand", ["Camille"], ["Demain, c'est Dr Durand."], []],
      ["C. Roux", ["Camille"], ["Je vois C. Roux demain."], ["Cordialement, C. Roux", "Cordialement, Dr Roux"]],
      // Son nom, et ce qu'il ajoute derrière.
      ["Camille Roux Architecte", ["Camille", "Camille Roux"], [`Écris à ${PAUL}`, "Je vois Camille Roux Architecte demain."], ["Je vous rappelle.\nBonne journée\nCamille Roux Architecte", "Merci\nCamille Roux Architecte\n12 rue du Lac"]],
    ])("« %s », quand le titulaire écrit sous %j : ce qu'il signe reste", (nom, titulaire, partent, restent) => {
      const lit = nomme(nom, titulaire);
      expect([...partent, ...restent].filter(lit)).toEqual(partent);
    });

    it.each(["Madame", "Monsieur", "Docteur", "Maître", "Madame, Monsieur", "Mme", "Bonjour", "Merci", "Bonjour Madame", "Madame et Monsieur", "Messieurs", "Sir", "Damen und Herren", "Client"])("une fiche « %s » ne nomme personne ; son adresse, si", (nom) => {
      const restent = ["Bonjour Madame, le devis est joint.", "Bonjour Monsieur, je confirme.", "Merci Madame", "Bonjour Docteur, merci.", "Cher Maître, le dossier est complet.", "Bonjour Madame, Monsieur, je reviens vers vous.", "Bonjour, merci pour votre retour.", "Merci Bonjour", "Madame et Monsieur, la visite est confirmée.", "Bonjour Messieurs", "Dear Sir, please find the invoice.", "Sehr geehrte Damen und Herren, anbei die Rechnung.", "Cher Client, votre devis est prêt."];
      expect([...restent, `Écris à ${PAUL}`].filter(nomme(nom))).toEqual([`Écris à ${PAUL}`]);
    });

    it.each<[string, string[], string[]]>([
      ["Paul Durand", ["Paul Durand passera jeudi.", "PAUL DURAND", "DURAND Paul", "Bonjour Paul Durand,"], ["Durand Paul", "Durand, Paul", "Salut Paul", "Bonjour Paul Durand merci"]],
      ["DURAND Paul", ["Paul Durand passera jeudi."], []],
      ["M. Paul Durand", ["Paul Durand passera jeudi."], []],
      ["P. Durand", ["P. Durand passera jeudi."], []],
      ["M. De La", [], ["Le devis de la semaine est prêt.", "Le devis De La semaine", "Bonjour Monsieur de la mairie"]],
      ["M. Garage Durand", [], ["Le Garage Durand a répondu."]],
      ["P. S. Merci", [], ["P.S. Merci de me rappeler."]],
      ["N. B. Le", [], ["N.B. Le devis est joint."]],
      ["Paul Et", [], ["Je vois Paul et Marie demain.", "JE VOIS PAUL ET MARIE"]],
      ["Paul Le", ["Paul Le est là."], ["Je vois Paul le 12 mars.", "On va chez paul Le Mans"]],
      ["Paul D.", ["Paul D. passera jeudi."], ["D. Paul a signé."]],
      ["Marie Bonjour", [], ["Bonjour Marie, le devis est prêt.", "Bonjour Marie"]],
      ["Paul Voir", [], ["Voir Paul demain."]],
      ["Marie Voici", [], ["Bonjour Marie Voici le devis."]],
    ])("« %s », lu dans un reçu : son nom entier, dit sans doute possible", (nom, partent, restent) => {
      const lit = nommeur([fiche(nom, PAUL, "gmail_recus")], [], ["Camille"]);
      expect([...partent, ...restent].filter(lit)).toEqual(partent);
    });

    it("d'un reçu, le nom du titulaire et ce qu'il ajoute derrière, là où il signe : l'adresse seule", () =>
      expect(["Bonne journée\nCamille Roux Architecte", `Écris à ${PAUL}`].map(nommeur([fiche("Camille Roux Architecte", PAUL, "gmail_recus")], [], ["Camille", "Camille Roux"]))).toEqual([false, true]));

    it.each<[string, string, string[]]>([
      ["gmail_recus", "gmail_recus", []],
      ["gmail_recus", "gmail_envoyes", []],
      ["gmail_envoyes", "gmail_recus", ["J'ai vu Jean Martin hier."]],
    ])("deux fiches du même nom : retirée de %s, l'autre reste de %s", (sienne, autre, partent) => {
      const lit = nommeur([fiche("Jean Martin", PAUL, sienne)], [fiche("Jean Martin", "jean@exemple.org", autre)], ["Camille"]);
      expect(["J'ai vu Jean Martin hier."].filter(lit)).toEqual(partent);
    });

    it.each<[string, string[], string[], string[]]>([
      ["Nicolas Petit", ["Nicolas Dupont"], ["Nicolas Petit arrive.", "nicolas petit", "Petit, Nicolas", "PETIT Nicolas", "Bonjour Nicolas Petit,", "bonjour nicolas petit", "un mail à Nicolas petit"], ["Bonjour Nicolas, petit rappel pour mardi.", "Bonjour Nicolas,\npetit rappel", "Bonjour Nicolas\nPetit rappel", "Bonjour Nicolas petit rappel pour mardi", "Un petit Nicolas", "Nicolas : petit rappel pour mardi.", "Nicolas - petit rappel", "Nicolas\npetit rappel", "@Nicolas petit point demain ?", "Nicolas : petit, moyen ou grand ?", "Bonjour Nicolas petit, moyen ou grand ?"]],
      ["Paul Bon", ["Paul Dupont"], ["Paul Bon : signé."], ["Paul : bon pour accord."]],
      ["Marie Grand", ["Marie Dupont"], ["marie grand : signé."], ["Marie : grand merci."]],
      ["Zoubida Petit", ["Zoubida Dupont"], ["Zoubida Petit arrive."], ["Bonjour Zoubida, Petit rappel pour mardi."]],
      ["Paul Martin", ["Paul Dupont", "Martin Roux"], ["Paul Martin et Julie", "Martin, Paul", "Paul\nMartin", "Dossier, Paul\nMartin"], ["Bonjour Paul, Martin et Julie, à demain.", "Je vois Paul, Martin et Julie.", "Paul / Martin"]],
      ["Durand Paul", [], ["Durand, Paul"], []],
      ["Juan García López", ["Juan Ruiz"], ["Juan García ha firmado."], ["Hola Juan, García ha firmado."]],
      ["Julie Lê", ["Julie Dupont"], ["Julie Lê arrive."], ["Je vois Julie le 12 mars.", "Bonjour Julie, le devis est parti.", "JE VOIS JULIE LE 12 MARS"]],
      ["Marc Vu", ["Marc Dupont"], ["Marc Vu arrive."], ["J'ai vu Marc hier au bureau."]],
      ["Marc A.", ["Marc Dupont"], ["MARC A. arrive."], ["Marc a signé."]],
      ["Paul Cher", ["Paul Dupont"], ["Paul Cher arrive."], ["Cher Paul, voici le devis."]],
      ["Zoubida Cher", ["Zoubida Dupont"], ["Zoubida Cher arrive."], ["Cher Zoubida, voici le devis."]],
      ["Zoubida Lê", ["Zoubida Dupont"], ["Zoubida Lê arrive."], ["Je vois Zoubida le 12 mars."]],
      ["P. Durand", [], ["P. Durand arrive."], ["Voir p. Durand"]],
      ["J. Lê", [], ["J. Lê arrive."], ["Vu par J le 12 mars."]],
      ["Cara Smith", ["Cara Jones"], ["Cara Smith is here."], []],
      ["Bonjour Marie", ["Marie Dupont"], [], ["Bonjour Marie, le devis est prêt."]],
      ["Anna Maria Do", [], ["Frau Do hat zugesagt."], ["O senhor do táxi ligou."]],
    ])("« %s », quand %j reste : une phrase ordinaire n'est pas son nom", (nom, autres, partent, restent) => {
      const lit = nomme(nom, ["Camille"], autres);
      expect([...partent, ...restent].filter(lit)).toEqual(partent);
    });

    it("un prénom courant dit une personne, dans les langues des titulaires", () => {
      const courants = "Heinz Franz Frank Stephan Dominik Otto Hanspeter Hansruedi Willi Fredy Miriam Rahel Pia Jolanda Rosmarie Annemarie Ursina Selina Gérald Colette Odette Thibaud Anouk Océane Titouan Jack Jim Bob Joe Alan Harry Oscar Gary Craig Tina Aldo Armando Franca Loredana Silvana Hélder León Vladimir Igor Olga Irina Milan Marko Dejan Vesna Blerim Driton Ali Yusuf Emre Zeynep Bilal Nabil Yasmina Mamadou Fatou Priya Sanjay".split(" ");
      expect(courants.filter((prenom) => !nomme(`${prenom} Keller`)("Herr Keller kommt."))).toEqual([]);
    });

    it.each<[string, string]>([["P. S.", "P. S. : merci"], ["S. A.", "Losinger S.A. a répondu"], ["A. M.", "At 10 A.M. tomorrow"]])("« %s » : des initiales seules ne comptent que par l'adresse", (nom, texte) =>
      expect([texte, `Écris à ${PAUL}`].map(nomme(nom))).toEqual([false, true]));

    it("les noms sous lesquels le titulaire écrit restent, et sans aucun nom pour lui rien de plus ne part", () => {
      const lui = nomme("Camille Roux", ["Camille", "ROUX Camille"]);
      expect(["Bien à vous, Camille Roux", "Mme Roux", "Salut Camille", `Écris à ${PAUL}`].map(lui)).toEqual([false, false, false, true]);
      const paul = nomme("Paul Durand", ["Paul", "Paul Moreau"]);
      expect(["Je vois Paul Durand", "M. Durand", "Salut Paul", "Paul Moreau"].map(paul)).toEqual([true, true, false, false]);
      for (const nom of ["Paul", "M. Durand"]) expect(["M. Roux est là", "Salut Anne", "Bonjour"].filter(nomme(nom, []))).toEqual([]);
    });

    it("un long texte sans lettres se lit aussi vite qu'un autre", () => {
      const lit = nomme("Juan García López");
      const debut = performance.now();
      for (const x of [" ", ".", "'"]) lit(x.repeat(60_000));
      expect(performance.now() - debut).toBeLessThan(1_000);
    });
  });

  it("son nom ne se lit pas à travers une fin de phrase ; une initiale, un titre, une virgule ou une ligne n'en font pas une", chezVide(async ({ m, personne, exemple, textes }) => {
    const restent = ["Je vois paul. Durand ne vient pas.", "Je vois paul ! Durand ne vient pas.", "\"Je vois paul.\" Durand ne vient pas.", "un mail à paul\n\nDurand ne vient pas.", "Merci, monsieur. Durand ne vient pas."];
    for (const texte of ["le dossier Durand, Paul", "le dossier paul\ndurand", "le dossier paul - durand", "Je vois M. Durand.", "Je vois Prof. Durand.", ...restent]) await exemple(texte);
    await oublier(m, await personne("Paul Durand", PAUL));
    expect(await textes()).toEqual(restent);
    for (const texte of ["un mail à A. Durand", "un mail à Durand A. hier"]) await exemple(texte);
    await oublier(m, await personne("A. Durand", PAUL));
    expect(await textes()).toEqual(restent);
  }));

  it("son adresse à apostrophe, et celle d'une autre qui la contient", chezVide(async ({ m, personne, exemple, textes }) => {
    const lignes = ["Écris à o'brien@exemple.fr", "Écris à O’Brien@exemple.fr", "l'adresse d'anne@exemple.fr", "'anne@exemple.fr'", "l'adresse d'o'brien@exemple.fr", "Écris à o'anne@exemple.fr", "Écris à brien@exemple.fr"];
    for (const texte of lignes) await exemple(texte);
    await oublier(m, await personne("Sean O'Brien", "o'brien@exemple.fr"));
    expect(await textes()).toEqual([lignes[2], lignes[3], lignes[5], lignes[6]]);
    await oublier(m, await personne("Anne Petit", "anne@exemple.fr"));
    expect(await textes()).toEqual([lignes[5], lignes[6]]);
    await exemple("Écris à d'arc@exemple.fr");
    await oublier(m, await personne("Jeanne Arc", "d'arc@exemple.fr"));
    expect(await textes()).toEqual([lignes[5], lignes[6]]);
  }));

  // Une autre fiche, qui reste : ce qu'elle porte aussi ne désigne pas que la personne oubliée.
  it.each<[string, string, string | null, string, string[], string[]]>([
    ["le même prénom", "Paul Martin", null, "gmail_envoyes", ["Je vois Paul Durand.", "M. Durand est là."], ["Salut Paul,"]],
    ["le même nom de famille", "Anne Durand", null, "gmail_envoyes", ["Je vois Paul Durand.", "Salut Paul,"], ["M. Durand est là."]],
    ["le même nom, à une autre adresse", "DURAND, Paul", "paul@exemple.org", "gmail_envoyes", ["Écris à paul@exemple.fr."], ["Je vois Paul Durand.", "Salut Paul,", "M. Durand est là."]],
    ["la même adresse", "Cabinet", PAUL, "accueil", ["Je vois Paul Durand."], ["Écris à paul@exemple.fr."]],
    ["le même nom, tiré d'un reçu", "Paul Durand", "paul@exemple.org", "gmail_recus", ["Je vois Paul Durand.", "Salut Paul,", "M. Durand est là."], []],
  ])("une autre fiche a %s", (_, nom, courriel, source, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      await personne(nom, courriel, source);
      m.sql("UPDATE personnes SET confirme = 1 WHERE source = 'accueil'");
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne("Paul Durand", PAUL));
      expect(await textes()).toEqual(restent);
    })());

  it.each([
    ["Paul Durand", ["Je vois Paul Durand.", "Écris à paul@exemple.fr."], ["Salut Paul,", "M. Durand est là."]],
    ["Rose", ["Écris à paul@exemple.fr."], ["Merci Rose !"]],
  ])("« %s », connue par un reçu seulement : son nom entier ou son adresse, rien d'autre", (nom, partent, restent) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      for (const texte of [...partent, ...restent]) await exemple(texte);
      await oublier(m, await personne(nom, PAUL, "gmail_recus"));
      expect(await textes()).toEqual(restent);
    })());

  it("le titulaire a le même prénom : ce qu'il signe reste", chezVide(async ({ m, personne, exemple, textes }) => {
    const avant = m.reglage("prenom_c");
    m.poser("prenom_c", await m.c("Paul", "reglages:prenom"));
    for (const texte of ["Merci, à demain. Paul", "Je vois Paul Durand demain.", "M. Durand est là."]) await exemple(texte);
    await oublier(m, await personne("Paul Durand", PAUL)).finally(() => m.poser("prenom_c", avant ?? ""));
    expect(await textes()).toEqual(["Merci, à demain. Paul"]);
  }));

  it.each<[string | null, string]>([[null, "gmail_recus"], [null, "gmail_envoyes"], ["Camille - Garage du Lac", "gmail_recus"], ["Camille - Garage du Lac", "gmail_envoyes"]])("une fiche à son propre nom, quand ses mails disent « %s » (%s) : ses textes signés restent, et s'apprennent encore", (affiche, source) =>
    chezVide(async ({ m, personne, exemple, textes }) => {
      const [prenom, noms] = ["prenom_c", "noms_c"].map((x) => m.reglage(x));
      const signes = ["Je regarde ça demain. Cordialement, Camille Roux", "Camille Roux, gérante", "Je vous rappelle demain. Cordialement, Dr Roux"];
      m.poser("prenom_c", await m.c("Camille", "reglages:prenom"));
      m.poser("noms_c", affiche ? await m.c(JSON.stringify([affiche]), "reglages:noms") : "");
      for (const texte of [...signes, "Je vois Camille Roux demain."]) await exemple(texte, "seance");
      try {
        await oublier(m, await personne("Camille Roux", "camille@exemple.fr", source));
        expect(await textes()).toEqual(signes);
        expect(await Promise.all(signes.map((texte) => nommeUneOubliee(m, texte)))).toEqual([false, false, false]);
      } finally {
        m.poser("prenom_c", prenom ?? "");
        m.poser("noms_c", noms ?? "");
      }
    })());

  it("deux fiches du même nom lues dans des reçus : l'une retirée, ce qui parle de l'autre reste", chezVide(async ({ m, personne, exemple, textes }) => {
    const deux = [await personne("Jean Martin", "jean@exemple.fr", "gmail_recus"), await personne("Jean Martin", "jean@exemple.org", "gmail_recus")];
    for (const texte of ["J'ai vu Jean Martin hier.", "Écris à jean@exemple.fr."]) await exemple(texte);
    await oublier(m, deux[0]);
    expect(await textes()).toEqual(["J'ai vu Jean Martin hier."]);
    await oublier(m, deux[1]);
    expect(await textes()).toEqual([]);
  }));

  it.each(["nom", "courriel"])("une fiche illisible (%s) n'empêche pas de reconnaître une personne oubliée", (champ) =>
    chezVide(async ({ m, personne }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      m.sql(`UPDATE personnes SET ${champ}_c = 'illisible' WHERE id = ?`, await personne("Anne Petit", "anne@exemple.fr"));
      expect([await nommeUneOubliee(m, "Je vois Paul Durand."), await nommeUneOubliee(m, "Je vois Anne Petit.")]).toEqual([true, false]);
    })());

  it("son adresse, à un accent décomposé près", chezVide(async ({ m, personne, exemple, textes }) => {
    await exemple("Écris à RENÉ@exemple.fr.".normalize("NFD"));
    await oublier(m, await personne("Paul Durand", "rené@exemple.fr"));
    expect(await textes()).toEqual([]);
  }));

  it("les exemples et les décisions de toutes les sources, les faits lus et pas confirmés, avec leurs questions ; ce qu'il a dicté reste", chezVide(async ({ m, personne, fait, exemple, decision, question, ids }) => {
    const NOMMEE = "Je vois Paul Durand.";
    for (const source of ["gmail_envoyes", "retouche", "seance", "jeu", "accueil", "ingestion"]) await exemple(NOMMEE, source);
    for (const champs of [[NOMMEE], ["Un mail", NOMMEE], ["Un mail", "Accepter", NOMMEE]] as [string, string?, string?][]) for (const source of ["gmail_envoyes", "seance", "apprentissage"]) await question("decision", await decision(champs[0], champs[1], champs[2], source));
    const dictes: number[] = [];
    for (const source of ["accueil", "seance", "seance_habitude", "dit"]) dictes.push(await fait("agenda", NOMMEE, source));
    // La note de retenir, et l'écran : pas confirmés, ni lus dans un mail.
    for (const source of ["clone", "ecran"]) dictes.push(await fait("note", NOMMEE, source, 0));
    dictes.push(await fait("agenda", NOMMEE, "gmail_envoyes", 1));
    for (const source of ["gmail_envoyes", "gmail_recus", "ingestion"]) for (const [attribut, valeur] of [["agenda", NOMMEE], ["avis de Paul Durand", "oui"]]) await question("conflit", await fait(attribut, valeur, source, 0), dictes[0]);
    // Ce qui parle d'autre chose : le prénom finit un champ, le nom de famille commence l'autre.
    const autres = [await exemple("Merci, à demain."), await decision("Un mail de paul", "Durand et fils"), await fait("un paul", "Durand et fils", "gmail_envoyes", 0)];
    const gardees = [await question("decision", autres[1]), await question("conflit", autres[2], dictes[0])];
    await oublier(m, await personne("Paul Durand", PAUL));
    expect([ids("exemples"), ids("decisions"), ids("faits"), ids("questions")]).toEqual([[autres[0]], [autres[1]], [...dictes, autres[2]], gardees]);
  }));

  it("une ligne illisible reste, et n'arrête pas l'oubli", chezVide(async ({ m, personne, fait, exemple, decision, ids }) => {
    const illisibles = [await exemple("?"), await decision("?"), await fait("?", "?", "gmail_envoyes", 0)];
    for (const [table, champ] of [["exemples", "texte"], ["decisions", "situation"], ["faits", "attribut"]]) m.sql(`UPDATE ${table} SET ${champ}_c = 'illisible'`);
    await exemple("Salut Paul,");
    await decision("Un mail à M. Durand");
    await fait("agenda", "voir Paul Durand", "gmail_envoyes", 0);
    await oublier(m, await personne("Paul Durand", PAUL));
    expect([ids("personnes"), ids("exemples"), ids("decisions"), ids("faits")]).toEqual([[], ...illisibles.map((id) => [id])]);
  }));

  it.each(["exemples", "decisions", "faits"])("arrêté à ses %s, l'oubli se refait depuis ses fiches", (table) =>
    chezVide(async ({ m, personne, fait, exemple, decision, ids }) => {
      const id = await personne("Paul Durand", PAUL);
      await exemple("Salut Paul,");
      await decision("Un mail à M. Durand");
      await fait("agenda", "voir Paul Durand", "gmail_envoyes", 0);
      const sql = m.sql;
      m.sql = ((q: string, ...p: never[]) => {
        if (q.startsWith(`DELETE FROM ${table}`)) throw new Error("arrêt");
        return sql.call(m, q, ...p);
      }) as typeof m.sql;
      await expect(oublier(m, id).finally(() => (m.sql = sql))).rejects.toThrow("arrêt");
      expect(ids("personnes")).toEqual([id]);
      await oublier(m, id);
      expect(["personnes", "exemples", "decisions", "faits"].map(ids)).toEqual([[], [], [], []]);
    })());
});

describe("une personne oubliée dont le titulaire reparle", () => {
  const FAIT = "Paul Durand est son associé.";
  const NOTE = "Saved as a note to confirm: tell the user it will be used once they confirm it in their portrait.";
  const ABSENT = "the user has to write this person's full name in their own message";
  /** Le modèle appelle `outil` pendant cette demande du titulaire. */
  const dire = (m: Magasin, demande: string, entree: Record<string, unknown>, outil = "retenir") =>
    faire(m, outil, outil === "retenir" ? { fait: FAIT, ...entree } : entree, undefined, undefined, undefined, false, undefined, [demande]);
  const fiches = (m: Magasin) =>
    Promise.all(m.sql<Record<string, string | null>>("SELECT nom_c, courriel_c, lien_c FROM personnes ORDER BY id").map(async (p) => [await m.d(p.nom_c as string, "personnes:nom"), p.courriel_c && (await m.d(p.courriel_c, "personnes:courriel")), p.lien_c && (await m.d(p.lien_c, "personnes:lien"))]));
  const etats = (m: Magasin) => m.sql("SELECT source, confirme, lien_dit FROM personnes ORDER BY id");

  it("deux noms qui se suivent dans une liste ne nomment pas la personne oubliée", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("Anna Keller", "anna@exemple.fr"));
    const demande = "Retiens que le comité, c'est Anna Meier et Urs Keller.";
    expect(await dire(m, demande, { fait: "Comité : Urs Keller, Anna Meier." })).toBe(NOTE);
    await expect(dire(m, demande, { fait: "Comité : Keller, Anna." })).rejects.toThrow(ABSENT);
  }));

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
      await oublier(m, m.sql<{ id: number }>("SELECT id FROM personnes")[0].id);
      expect((await refuses(m)).sort()).toEqual([clePersonne("Paul Durand", null), "p=paul@exemple.fr paul durand", clePersonne("", PAUL)]);
      m.sql("DELETE FROM reglages WHERE cle = 'refuses_c'");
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

  it("oubliée sans adresse : par son nom ; l'adresse qu'il écrit alors, inconnue jusque-là, reste dans la note à confirmer, sauf celle d'une fiche déjà là", chez(async ({ m, personne, valeurs }) => {
    for (const [fait, note] of [[FAIT, `${FAIT} (${PAUL})`], [`Paul Durand (${PAUL}) est son associé.`, `Paul Durand (${PAUL}) est son associé.`]]) {
      const avant = await valeurs();
      await oublier(m, await personne("Paul Durand"));
      await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
      expect([await fiches(m), await refuses(m), await valeurs()]).toEqual([[["Paul Durand", null, "mon associé"]], [], avant]);
      m.sql("DELETE FROM personnes");
      await oublier(m, await personne("Paul Durand"));
      expect(await dire(m, `Paul Durand ${PAUL} est mon associé.`, { fait, personne: "Paul Durand", courriel: PAUL, lien: "mon associé" })).toBe(`Saved in the portrait: name, relation. ${NOTE}`);
      expect([await fiches(m), await refuses(m), await valeurs()]).toEqual([[["Paul Durand", null, "mon associé"]], [], [...avant, { texte: note, confirme: 0 }]]);
      m.sql("DELETE FROM personnes");
      m.sql("DELETE FROM reglages WHERE cle = 'refuses_c'");
    }
    await oublier(m, await personne("Paul Durand"));
    await personne("Cabinet", PAUL);
    expect(await dire(m, `Paul Durand ${PAUL} est mon associé.`, { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" })).toBe(NOTE);
    expect(await refuses(m)).toEqual([cleSansAdresse("Paul Durand")]);
  }));

  it("l'adresse d'une autre personne oubliée n'est pas la sienne : ses refus à elle restent, et il revient sans, s'il était oublié", chez(async ({ m, personne }) => {
    const ANNE = "anne@exemple.fr";
    const associe = { personne: "Paul Durand", courriel: ANNE, lien: "mon associé" };
    await oublier(m, await personne("Anne Blanc", ANNE));
    const siens = await refuses(m);
    expect(siens).toHaveLength(3);
    // Jamais oublié : une note, comme pour toute personne nouvelle.
    expect(await dire(m, `Paul Durand (${ANNE}) est mon associé.`, associe)).toBe(NOTE);
    expect([await fiches(m), await refuses(m)]).toEqual([[], siens]);
    for (const courriel of [null, PAUL]) {
      await oublier(m, await personne("Paul Durand", courriel));
      expect(await dire(m, `Paul Durand (${ANNE}) est mon associé.`, associe)).toBe(`Saved in the portrait: name, relation. ${NOTE}`);
      expect([await fiches(m), await refuses(m)]).toEqual([[["Paul Durand", null, "mon associé"]], siens]);
      m.sql("DELETE FROM personnes");
    }
    // Un homonyme connu : le nom désigne sa fiche.
    await oublier(m, await personne("Paul Durand"));
    await personne("Paul Durand", "autre.paul@exemple.fr");
    expect(await dire(m, `Paul Durand (${ANNE}) est mon associé.`, associe)).toBe(NOTE);
    expect(await fiches(m)).toHaveLength(1);
  }));

  it.each([
    ["Anne Blanc", "Anne Blanc", true], ["Anne Blanc", "Mme Blanc", true], ["Anne", "Anne Blanc", true], ["Anne Blanc", "Anne Blanc-Roux", true],
    ["A. Blanc", "Anne Blanc", true], ["Anne B.", "Anne Blanc", true], ["Anne Blanc", "A. Blanc", true], ["J.-M. Petit", "Jean-Marc Petit", true],
    // Un nom de famille ou un prénom en commun ne suffit pas.
    ["Anne Blanc", "Paul Blanc", false], ["Anne Blanc", "Anne Martin", false], ["Anne Blanc", "Paul Blanc-Roux", false], ["Mme Blanc", "M. Blanc", false],
    // Ni un nom écrit autrement : l'adresse reste refusée.
    ["Juergen Mueller", "Jürgen Müller", false], ["ablanc", "Anne Blanc", false],
  ] as const)("oubliée sous « %s », dite « %s » à la même adresse : c'est elle, %s", (oubliee, nom, elle) =>
    chezVide(async ({ m, personne }) => {
      await oublier(m, await personne(oubliee, PAUL));
      await dire(m, `${nom} (${PAUL}) est dans mon équipe.`, { fait: `${nom} est dans son équipe.`, personne: nom, courriel: PAUL, lien: "dans mon équipe" });
      // « M. Blanc » n'est pas Mme Blanc (deux titres) : lui s'écrit, sans rien lever d'elle.
      expect((await fiches(m)).map((p) => p[0])).toEqual(elle || nom === "M. Blanc" ? [nom] : []);
      expect((await refuses(m)).includes(clePersonne("", PAUL))).toBe(!elle);
    })());

  it("revenue avec une adresse à confirmer, puis oubliée encore : l'adresse n'est pas refusée, son nom l'est, et la note corrigée reste", chezVide(async ({ m, personne, valeurs }) => {
    await oublier(m, await personne("Paul Durand"));
    await dire(m, "Paul Durand (anne@exemple.fr) est mon associé.", { personne: "Paul Durand", courriel: "anne@exemple.fr", lien: "mon associé" });
    await corrigerPortrait(m, { genre: "fait", id: m.sql<{ id: number }>("SELECT id FROM faits")[0].id, valeur: "Je ne travaille plus le vendredi." });
    await oublier(m, m.sql<{ id: number }>("SELECT id FROM personnes")[0].id);
    expect([await fiches(m), await valeurs()]).toEqual([[], [{ texte: "Je ne travaille plus le vendredi.", confirme: 1 }]]);
    expect(await refusGardes(m)).toEqual([cleSansAdresse("Paul Durand")]);
  }));

  it("écrit derrière un autre prénom, son nom dit quelqu'un d'autre : rien ne se lève, et le modèle demande son nom complet", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("Peter Müller", PAUL));
    const avant = await refuses(m);
    for (const demande of ["Hans Peter Müller est mon client.", "Merci Nina Peter Müller est de nouveau mon associé."]) await expect(dire(m, demande, { personne: "Peter Müller" })).rejects.toThrow("full name");
    expect([await fiches(m), await refuses(m)]).toEqual([[], avant]);
    // « Mark » est aussi un mot.
    await dire(m, "Mark Peter Müller as my business partner again.", { personne: "Peter Müller" });
    expect([await fiches(m), await refuses(m)]).toEqual([[["Peter Müller", null, null]], []]);
  }));

  it("après un « non » à sa question, avec ou sans adresse", chez(async ({ m, personne, question }) => {
    for (const courriel of [null, PAUL]) {
      await repondre(m, await question("personne", await personne("Paul Durand", courriel)), false);
      expect(await refuses(m)).toEqual(courriel ? [clePersonne("", courriel), clePersonne("Paul Durand", null), "p=paul@exemple.fr paul durand"] : [cleSansAdresse("Paul Durand")]);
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
    // Lue dans un reçu, l'adresse n'a jamais été dite la sienne : elle se lève, et attend dans la note.
    expect(await dire(m, `Paul Durand, ${PAUL}, est mon associé.`, { personne: "Paul Durand", courriel: PAUL, lien: "mon associé" })).toBe(`Saved in the portrait: name, relation. ${NOTE}`);
    expect(await fiches(m)).toEqual([["Paul Durand", null, "mon associé"]]);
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

  it("la phrase du modèle nomme quelqu'un d'autre, sous un autre prénom : une note", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("Peter Müller", "peter@exemple.fr"));
    expect(await dire(m, "C'est mon client depuis mars.", { fait: "Hans Peter Müller est son client." })).toBe(NOTE);
    await expect(dire(m, "C'est mon client depuis mars.", { fait: "Peter Müller est son client." })).rejects.toThrow("full name");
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
    for (const [demande, leves] of [[`Mon associé, ${PAUL}.`, false], [`Paul Durand est mon associé, ${PAUL}.`, true]] as const) {
      await oublier(m, await personne("Paul Durand", PAUL));
      const avant = await refuses(m);
      expect(await dire(m, demande, entree, "noter_personne")).toBe("Noted.");
      expect([await fiches(m), etats(m)]).toEqual([[["Paul Durand", PAUL, "mon associé"]], [{ source: "accueil", confirme: 1, lien_dit: 1 }]]);
      expect(await refuses(m)).toEqual(leves ? [] : avant);
      m.sql("DELETE FROM personnes");
    }
  }));

  it.each([
    ...["Paul Durand, Garage SA", "Paul Durand (Garage SA)", "Garage SA - Paul Durand", "Dr. med. Paul Durand"].map((nom) => [nom, "Paul Durand"]),
    ...["Kate Durand, Garage SA", "Kate Durand (Garage SA)", "Kate Durand | Garage SA", "Kate Durand - Garage SA", "Kate Durand via LinkedIn"].map((nom) => [nom, "Kate Durand"]),
  ])("oubliée sous « %s », dite « %s »", (oubliee, nom) =>
    chezVide(async ({ m, personne }) => {
      await oublier(m, await personne(oubliee, PAUL));
      await dire(m, `${nom} est mon contact via LinkedIn.`, { personne: nom, lien: "mon contact via LinkedIn" });
      expect([await fiches(m), await refuses(m)]).toEqual([[[nom, null, "mon contact via LinkedIn"]], []]);
    })());

  it("un lien qui a la forme d'un nom et de sa société se lit mot à mot", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    await dire(m, "Paul Durand est mon contact.", { personne: "Paul Durand", lien: "mon contact via LinkedIn" });
    expect(await fiches(m)).toEqual([["Paul Durand", null, null]]);
  }));

  it("un oubli arrêté sur une erreur ne laisse rien derrière lui : la fiche compte encore, et l'oubli se refait", chezVide(async ({ m, personne, ids }) => {
    const id = await personne("Paul Durand", PAUL);
    const casse = new Proxy(m, {
      get: (t, k) => {
        const v = Reflect.get(t, k, t);
        if (k === "sql") return (requete: string, ...valeurs: unknown[]) => { if (requete.startsWith("DELETE FROM personnes")) throw new Error("panne"); return v.call(t, requete, ...valeurs); };
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
    await expect(oublier(casse, id)).rejects.toThrow("panne");
    expect([ids("personnes"), m.enOubli.size]).toEqual([[id], 0]);
    await oublier(m, id);
    expect([ids("personnes"), m.enOubli.size]).toEqual([[], 0]);
  }));

  it("un lien qu'il n'a écrit qu'en partie reste dans la note", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    await dire(m, "Paul Durand, le cousin de Marie Blanc, passe demain.", { personne: "Paul Durand", lien: "Marie Blanc, sa cousine" });
    expect(await fiches(m)).toEqual([["Paul Durand", null, null]]);
  }));

  it.each([["C'est Paul. Durand ne vient pas."], ["C'est mon ami Paul", "Durand ne vient pas."]])("son nom, à cheval sur deux phrases ou deux messages, n'est pas dans la demande", (...demandes) =>
    chezVide(async ({ m, personne }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      await expect(faire(m, "retenir", { fait: FAIT, personne: "Paul Durand" }, undefined, undefined, undefined, false, undefined, demandes)).rejects.toThrow(ABSENT);
      expect(await fiches(m)).toEqual([]);
    })());

  it("deux titres font deux personnes : l'une s'écrit, l'autre reste oubliée, et revient à son tour", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("M. Camille Roux", PAUL));
    const avant = await refuses(m);
    await dire(m, "Mme Camille Roux est ma sœur.", { personne: "Mme Camille Roux", lien: "ma sœur" });
    expect([await fiches(m), await refuses(m)]).toEqual([[["Mme Camille Roux", null, "ma sœur"]], avant]);
    // Elle a sa fiche : ce que le modèle note d'elle n'attend pas son nom.
    expect(await dire(m, "Elle aime le thé.", { fait: "Mme Camille Roux aime le thé." })).toBe(NOTE);
    await dire(m, "Monsieur Camille Roux est mon frère.", { personne: "Monsieur Camille Roux", lien: "mon frère" });
    expect([(await fiches(m))[1], await refuses(m)]).toEqual([["Monsieur Camille Roux", null, "mon frère"], []]);
  }));

  it("de même quand l'une a gardé sa fiche à l'adresse de l'autre, et avec un seul nom", chezVide(async ({ m, personne }) => {
    const elle = await personne("Mme Camille Roux", PAUL);
    m.sql("UPDATE personnes SET confirme = 1 WHERE id = ?", elle);
    await oublier(m, await personne("M. Camille Roux", PAUL));
    await dire(m, `M. Camille Roux, ${PAUL}, est mon frère.`, { personne: "M. Camille Roux", courriel: PAUL, lien: "mon frère" });
    expect((await fiches(m)).map((p) => p[0])).toEqual(["Mme Camille Roux", "M. Camille Roux"]);
    m.sql("DELETE FROM personnes");
    await oublier(m, await personne("M. Durand", PAUL));
    const avant = await refuses(m);
    await dire(m, "Mme Durand est ma voisine.", { personne: "Mme Durand", lien: "ma voisine" });
    expect([await fiches(m), await refuses(m)]).toEqual([[["Mme Durand", null, "ma voisine"]], avant]);
    // Un titre et un morceau de son nom : pas la sienne non plus.
    m.sql("DELETE FROM personnes");
    await oublier(m, await personne("M. Luc Blanc", "luc@exemple.fr"));
    expect(await dire(m, "Mme Blanc est ma voisine.", { fait: "Mme Blanc est sa voisine.", personne: "Mme Blanc" })).toBe(NOTE);
  }));

  it.each([["M. Durand", "Monsieur Durand"], ["Signor Rossi", "M. Rossi"], ["Mrs Smith", "Madame Smith"], ["Dott. Rossi", "Dr Rossi"], ["Mlle Petit", "Miss Petit"], ["Professor Meier", "Prof. Meier"], ["Me Blanc", "Maître Blanc"], ["Sig.ra Rossi", "Madame Rossi"]])("« %s » oublié revient avec « %s »", (oubliee, dite) =>
    chezVide(async ({ m, personne }) => {
      await oublier(m, await personne(oubliee, PAUL));
      await dire(m, `${dite} est mon voisin.`, { personne: dite, lien: "mon voisin" });
      expect([await fiches(m), await refuses(m)]).toEqual([[[dite, null, "mon voisin"]], []]);
    })());

  it("son adresse à apostrophe, s'il l'a écrite", chezVide(async ({ m, personne }) => {
    for (const [demande, courriel] of [["Sean O'Brien, o’brien@exemple.fr, est mon associé.", "o'brien@exemple.fr"], ["Sean O'Brien est mon associé, d'après l'adresse d'o'brien@exemple.fr.", "o'brien@exemple.fr"], ["Sean O'Brien, brien@exemple.fr, est mon associé.", null]] as const) {
      await oublier(m, await personne("Sean O'Brien", "o'brien@exemple.fr"));
      await dire(m, demande, { personne: "Sean O'Brien", courriel: "o'brien@exemple.fr", lien: "mon associé" });
      expect([await fiches(m), await refuses(m)]).toEqual([[["Sean O'Brien", courriel, "mon associé"]], []]);
      m.sql("DELETE FROM personnes");
    }
  }));

  it("revenue par son nom seul, puis oubliée encore : son adresse est refusée de nouveau, et ce qui la porte part", chezVide(async ({ m, personne, exemple, textes, ids }) => {
    await oublier(m, await personne("DURAND Paul", PAUL));
    const premiers = await refuses(m);
    for (let i = 0; i < 2; i++) {
      await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
      expect([(await fiches(m)).length, await refuses(m)]).toEqual([1, []]);
      await exemple("Écris à paul@exemple.fr");
      await noterLecon(m, { domaine: "mails", genre: "envoyer", outil: "envoyer_mail", resultat: "valide", entree: { a: PAUL } });
      await oublier(m, ids("personnes")[0]);
      expect([(await refuses(m)).sort(), await textes(), ids("lecons")]).toEqual([[...premiers].sort(), [], []]);
    }
  }));

  it("… sauf si une fiche qui reste a cette adresse, ou si elle est encore celle d'un homonyme oublié", chezVide(async ({ m, personne, ids }) => {
    await oublier(m, await personne("Paul Durand", PAUL));
    const premiers = await refuses(m);
    await oublier(m, await personne("Paul Durand"));
    expect(await refuses(m)).toEqual([...premiers, cleSansAdresse("Paul Durand")]);
    m.poser("refuses_c", "");
    await oublier(m, await personne("Paul Durand", PAUL));
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    await personne("Cabinet", PAUL);
    await oublier(m, ids("personnes")[0]);
    expect(await refuses(m)).toEqual([cleSansAdresse("Paul Durand")]);
    // Le lien gardé ne compte pas pour un homonyme : elle revient encore.
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    expect(await refuses(m)).toEqual([]);
  }));

  it("… ni pour une autre, au titre différent", chezVide(async ({ m, personne }) => {
    await oublier(m, await personne("M. Camille Roux", PAUL));
    await dire(m, "M. Camille Roux est mon frère.", { personne: "M. Camille Roux", lien: "mon frère" });
    await oublier(m, await personne("Mme Camille Roux"));
    expect(await refuses(m)).toEqual([cleSansAdresse("Mme Camille Roux")]);
  }));

  it("la liste des refus a une taille : ce qui ne refuse plus rien la quitte d'abord, puis les plus vieux", chezVide(async ({ m, personne }) => {
    await refuser(m, "le plus vieux");
    await oublier(m, await personne("Paul Durand", PAUL));
    await dire(m, "Paul Durand est mon associé.", { personne: "Paul Durand", lien: "mon associé" });
    m.sql("DELETE FROM personnes");
    const cles = Array.from({ length: 4999 }, (_, i) => clePersonne("", `p${i}@exemple.fr`));
    await refuser(m, ...cles);
    expect(await refuses(m)).toEqual(["le plus vieux", ...cles]);
    await refuser(m, clePersonne("", PAUL));
    expect(await refuses(m)).toEqual([...cles, clePersonne("", PAUL)]);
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

/** Jouer `f`, et `geste` une fois, quand l'instance vient de chiffrer ou de lire ce champ. */
async function pendant<T>(m: Magasin, champ: string, geste: () => Promise<unknown>, f: () => Promise<T>): Promise<T> {
  const { c, d } = m;
  let joue: Promise<unknown> | undefined;
  const puis = async (rendu: Promise<string>, ou: string) => {
    const r = await rendu;
    if (ou === champ && !joue) await (joue = geste());
    return r;
  };
  m.c = (t, ou) => puis(c.call(m, t, ou), ou);
  m.d = (t, ou) => puis(d.call(m, t, ou), ou);
  const r = await f().finally(() => Object.assign(m, { c, d }));
  expect(joue).toBeDefined();
  return r;
}

describe("un fait retiré du Portrait", () => {
  const retirer = (m: Magasin, id: number) => corrigerPortrait(m, { genre: "fait", id, supprimer: true });
  /** Ce que le réglage des refus garde, tel quel. */
  const gardes = async (m: Magasin) => JSON.parse(await m.d(m.reglage("refuses_c"), "reglages:refuses")) as string[];
  const garder = async (m: Magasin, ...cles: string[]) => m.poser("refuses_c", await m.c(JSON.stringify(cles), "reglages:refuses"));
  /** Un mail envoyé, dont le modèle tire ces faits. */
  const lire = async (m: Magasin, ...faits: [string, string][]) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('envoye', ?, ?, ?, ?, ?, 1, 0, ?, 'gmail_envoyes')",
      await m.c("camille@exemple.fr", "mails:de"), await m.c("anne@exemple.fr", "mails:a"), await m.c("Devis", "mails:sujet"), await m.c("Bonjour,\n\nÀ demain.", "mails:corps"), Date.now(), `ext-${crypto.randomUUID()}`,
    );
    const lot = m.sql("SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails WHERE id = ?", m.dernier());
    const texte = JSON.stringify({ faits: faits.map(([attribut, valeur]) => ({ attribut, valeur, mail: 1 })) });
    const generer = async () => ({ cout: 0, route: "maison", arret: "fin", blocs: [{ type: "texte", texte }] });
    const avecModele = new Proxy(m, { get: (t, k) => (k === "env" ? { ...t.env, PASSERELLE: { generer } } : typeof t[k as keyof Magasin] === "function" ? (t[k as keyof Magasin] as () => unknown).bind(t) : t[k as keyof Magasin]) });
    expect(await extraireLot(avecModele, lot as never, false)).toBe("fait");
  };

  it("est refusé avant d'être effacé : arrêté en route, il se refait", chez(async ({ m, fait, valeurs }) => {
    const id = await fait("ville", "Lyon");
    const sql = m.sql;
    m.sql = ((q: string, ...p: never[]) => {
      if (q.startsWith("DELETE FROM faits")) throw new Error("arrêt");
      return sql.call(m, q, ...p);
    }) as typeof m.sql;
    await expect(retirer(m, id)).rejects.toThrow("arrêt");
    m.sql = sql;
    const cle = await cleFait(m, "ville", "Lyon");
    expect(await refuses(m)).toEqual([cle]);
    await retirer(m, id);
    expect([await valeurs(), await refuses(m)]).toEqual([[], [cle]]);
  }));

  it("illisible, il s'efface quand même", chez(async ({ m, fait }) => {
    const id = await fait("ville", "Lyon");
    m.sql("UPDATE faits SET valeur_c = 'illisible' WHERE id = ?", id);
    await retirer(m, id);
    expect(m.compte("SELECT COUNT(*) AS n FROM faits")).toBe(0);
    expect(await refuses(m)).toEqual([]);
  }));

  it.each(["« Retirer »", "un « non » à sa question"])("%s n'en garde que l'empreinte, et un mail ne le ramène pas", (geste) =>
    chezVide(async ({ m, fait, question, valeurs }) => {
      const id = await fait("Couleur préférée", "Émeraude", "gmail_envoyes", 0);
      await (geste === "« Retirer »" ? retirer(m, id) : repondre(m, await question("conflit", id), false));
      expect(await gardes(m)).toEqual([expect.stringMatching(/^f#[\da-f]{64}$/)]);
      await lire(m, ["couleur  preferee", "ÉMERAUDE"], ["ville", "Lyon"]);
      expect((await valeurs()).map((f) => f.texte)).toEqual(["Lyon"]);
    })());

  it("un refus d'avant les empreintes refuse encore ; il en devient une à la première lecture, une fois pour toutes", chezVide(async ({ m, valeurs }) => {
    await garder(m, "f|couleur preferee|vert | bleu", cleSansAdresse("Anne Petit"));
    await lire(m, ["Couleur préférée", "Vert | bleu"], ["ville", "Lyon"]);
    expect((await valeurs()).map((f) => f.texte)).toEqual(["Lyon"]);
    const c = m.reglage("refuses_c");
    const attendus = [await cleFait(m, "Couleur préférée", "Vert | bleu"), cleSansAdresse("Anne Petit")];
    expect([await gardes(m), await refuses(m)]).toEqual([attendus, attendus]);
    expect(m.reglage("refuses_c")).toBe(c);
  }));

  it("un refus écrit pendant que ceux d'avant deviennent des empreintes reste", chezVide(async ({ m }) => {
    await garder(m, "f|ville|lyon");
    await pendant(m, "reglages:refuses", () => refuser(m, "une autre"), () => refuses(m));
    expect(await gardes(m)).toEqual([await cleFait(m, "ville", "Lyon"), "une autre"]);
    // L'autre passe quand la liste est relue, puis quand elle est chiffrée.
    await garder(m, "f|ville|lyon");
    const c = m.c;
    let autre: Promise<void> | undefined;
    m.c = async (t, ou) => {
      const chiffre = await c.call(m, t, ou);
      if (!autre) await (autre = refuser(m, "une autre"));
      return chiffre;
    };
    await refuses(m).finally(() => (m.c = c));
    expect(await gardes(m)).toEqual([await cleFait(m, "ville", "Lyon"), "une autre"]);
  }));

  it("refusé pendant qu'un lot le chiffre, il ne s'écrit pas", chezVide(async ({ m, valeurs }) => {
    await pendant(m, "faits:valeur", async () => refuser(m, await cleFait(m, "Ville", "Lyon")), () => lire(m, ["ville", "Lyon"], ["ville", "Berne"]));
    expect((await valeurs()).map((f) => f.texte)).toEqual(["Berne"]);
  }));
});

describe("l'oubli d'une personne : le jeu, une fiche illisible, les retouches", () => {
  const NOMMEE = "Je te confirme le rendez-vous avec Paul Durand jeudi.";

  describe("une réponse reconnue au jeu", () => {
    const TEXTES = ["de", "sujet", "recu", "a", "b"].map((champ) => `${champ}_c`);
    /** Le dernier tour d'une partie, prêt : la réponse du titulaire est « a », et ses mails envoyés se lisent. */
    const tourPret = async (m: Magasin, reponse: string) => {
      for (const table of ["jeu_tours", "jeu_parties"]) m.sql(`DELETE FROM ${table}`);
      m.sql("INSERT OR IGNORE INTO sources (genre, mois, etat, cree_le, maj_le, depuis, jusqua) VALUES ('gmail_envoyes', 12, 'finie', 0, 0, 0, 0)");
      m.sql("INSERT INTO jeu_parties (cree_le) VALUES (?)", Date.now());
      m.sql(
        `INSERT INTO jeu_tours (partie, rang, fil, envoye, etat, vrai, cree_le, pret_le, ${TEXTES.join(", ")}) VALUES (?, 1, 'fil', 'envoye', 'pret', 'a', ?, ?, ?, ?, ?, ?, ?)`,
        m.dernier(), Date.now(), Date.now(),
        await m.c("Anne Petit <anne@exemple.fr>", "jeu:de"), await m.c("Jeudi", "jeu:sujet"), await m.c("On se voit jeudi ?", "jeu:recu"), await m.c(reponse, "jeu:a"), await m.c("Bonjour, c'est noté.", "jeu:b"),
      );
      return m.dernier();
    };
    /** Le tour, joué juste : sa réponse, et ce que l'instance en garde. */
    const jouer = async (m: Magasin, id: number) => [await repondreTour(m, id, "a"), m.sql("SELECT finie, tours, trompes FROM jeu_parties"), m.sql(`SELECT etat, choix, ${TEXTES.join(", ")} FROM jeu_tours`)];
    const JOUE = [{ juste: true, vrai: "a", finie: true }, [{ finie: 1, tours: 1, trompes: 0 }], [{ etat: "joue", choix: "a", ...Object.fromEntries(TEXTES.map((x) => [x, null])) }]];

    it.each([null, "exemples:texte", "personnes:lien"])("ne devient pas un exemple si elle nomme une personne oubliée depuis ; le tour compte (pendant : %s)", (champ) =>
      chezVide(async ({ m, personne, textes }) => {
        m.sql("UPDATE personnes SET lien_c = ? WHERE id = ?", await m.c("client", "personnes:lien"), await personne("Anne Petit", "anne@exemple.fr"));
        const paul = await personne("Paul Durand", PAUL);
        const id = await tourPret(m, NOMMEE);
        if (!champ) await oublier(m, paul);
        expect(await (champ ? pendant(m, champ, () => oublier(m, paul), () => jouer(m, id)) : jouer(m, id))).toEqual(JOUE);
        expect(await textes()).toEqual([]);
      })());

    it("en devient un si elle n'en nomme aucune", chezVide(async ({ m, personne, textes }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      const reponse = "Je te confirme le rendez-vous de jeudi.";
      expect(await jouer(m, await tourPret(m, reponse))).toEqual(JOUE);
      expect(await textes()).toEqual([reponse]);
    }));

    it("une fiche illisible n'arrête pas le tour", chezVide(async ({ m, personne, textes }) => {
      await oublier(m, await personne("Paul Durand", PAUL));
      m.sql("UPDATE personnes SET nom_c = 'illisible' WHERE id = ?", await personne("Anne Petit"));
      expect(await jouer(m, await tourPret(m, NOMMEE))).toEqual(JOUE);
      expect(await textes()).toEqual([]);
    }));
  });

  /** Une fiche au nom de Paul, son nom ou son adresse illisible, un fait lié à elle et leurs questions. */
  const illisible = async ({ m, personne, fait, question }: ReturnType<typeof outils>, champ: string) => {
    const id = await personne("Paul Durand", PAUL);
    m.sql(`UPDATE personnes SET ${champ}_c = 'illisible' WHERE id = ?`, id);
    const lie = await fait("à propos de Paul Durand", "mon associé");
    m.sql("UPDATE faits SET personne = ? WHERE id = ?", id, lie);
    return { id, lie, questions: [await question("personne", id), await question("conflit", lie)] };
  };

  it.each(["nom", "courriel"])("la fiche d'une autre, illisible (%s), reste avec ce qui est à elle, et n'arrête rien", (champ) =>
    chezVide(async (o) => {
      const autre = await illisible(o, champ);
      await o.fait("à propos de Paul Durand", "mon voisin");
      await o.exemple(NOMMEE);
      await oublier(o.m, await o.personne("Paul Durand", PAUL));
      expect([o.ids("personnes"), o.ids("faits"), o.ids("questions"), await o.textes()]).toEqual([[autre.id], [autre.lie], autre.questions, []]);
      expect(await refuses(o.m)).toEqual([clePersonne("", PAUL), clePersonne("Paul Durand", null), "p=paul@exemple.fr paul durand"]);
    })());

  it.each(["nom", "courriel"])("la fiche retirée, illisible (%s), s'efface avec ses faits et leurs questions, rien d'autre", (champ) =>
    chezVide(async (o) => {
      const { id } = await illisible(o, champ);
      const autre = await o.personne("Paul Durand", PAUL);
      const reste = [[autre], [await o.fait("à propos de Paul Durand", "mon voisin")], [await o.question("personne", autre)], [NOMMEE], []];
      await o.exemple(NOMMEE);
      await oublier(o.m, id);
      expect([o.ids("personnes"), o.ids("faits"), o.ids("questions"), await o.textes(), await refuses(o.m)]).toEqual(reste);
    })());

  describe("les retouches d'un mail à quelqu'un d'autre", () => {
    const retoucher = (m: Magasin, avant: string, corps: string) => noterLecon(m, { domaine: "mails", genre: "envoyer", outil: "envoyer_mail", resultat: "retouche", entree: { a: "anne@exemple.fr", corps }, avant });
    const retouches = (m: Magasin) =>
      Promise.all(m.sql<{ avant_c: string | null; apres_c: string | null }>("SELECT avant_c, apres_c FROM lecons ORDER BY id").map((x) =>
        Promise.all([["avant", x.avant_c], ["apres", x.apres_c]].map(([champ, c]) => c && m.d(c, `lecons:${champ}`).catch(() => "illisible")))));

    it("celle qui la nomme, d'un côté ou de l'autre, perd ses deux textes ; la leçon reste, et se lit encore la nuit", chezVide(async ({ m, personne }) => {
      m.sql("DELETE FROM lecons");
      await retoucher(m, NOMMEE, "À jeudi.");
      await retoucher(m, "À jeudi.", NOMMEE);
      await retoucher(m, "Bonjour,", "Bonjour Anne,");
      await oublier(m, await personne("Paul Durand", PAUL));
      expect(await retouches(m)).toEqual([[null, null], [null, null], ["Bonjour,", "Bonjour Anne,"]]);
      const lecon = { situation: "Un mail à anne@exemple.fr", resultat: "retouche", le: expect.any(String) };
      expect((await exporter(m)).lecons).toEqual([lecon, lecon, { ...lecon, propose: "Bonjour,", envoye: "Bonjour Anne," }]);
      await apprendre(m);
      expect(m.sql("SELECT source, vu FROM decisions")).toEqual([{ source: "apprentissage", vu: 3 }]);
    }));

    it("un texte illisible reste, et n'arrête pas l'oubli", chezVide(async ({ m, personne, ids }) => {
      m.sql("DELETE FROM lecons");
      await retoucher(m, "?", "À jeudi.");
      m.sql("UPDATE lecons SET avant_c = 'illisible'");
      await retoucher(m, NOMMEE, "À jeudi.");
      await oublier(m, await personne("Paul Durand", PAUL));
      expect([await retouches(m), ids("personnes")]).toEqual([[["illisible", "À jeudi."], [null, null]], []]);
    }));

    it("arrêté à ses retouches, l'oubli se refait depuis ses fiches", chezVide(async ({ m, personne, ids }) => {
      m.sql("DELETE FROM lecons");
      await retoucher(m, NOMMEE, "À jeudi.");
      const id = await personne("Paul Durand", PAUL);
      const sql = m.sql;
      m.sql = ((q: string, ...p: never[]) => {
        if (q.startsWith("UPDATE lecons")) throw new Error("arrêt");
        return sql.call(m, q, ...p);
      }) as typeof m.sql;
      await expect(oublier(m, id).finally(() => (m.sql = sql))).rejects.toThrow("arrêt");
      expect(ids("personnes")).toEqual([id]);
      await oublier(m, id);
      expect([await retouches(m), ids("personnes")]).toEqual([[[null, null]], []]);
    }));
  });
});
