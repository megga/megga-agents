// Le moteur d'Apprendre après sa relecture (choix de Julien du 21.12.2026). Un fait corrigé ou gardé prend la date du jour ;
// les remarques du jeu qui attendent leur question ont leur borne ; le registre d'un tour lit l'adresse comme la paire, et le
// lien du titulaire mot à mot ; une leçon en panne n'empêche jamais l'annulation ; une décision sensible n'entre jamais dans
// le dossier ; la question d'une remarque du jeu sans point en trop ; une réponse du moment d'avant la migration 34 reste.

import { describe, expect, it } from "vitest";
import { contientA } from "../passerelle/src/classes";
import { ouvertes } from "../src/titulaire/banque";
import { remarquer, REMARQUES_EN_ATTENTE, repondre as repondreTour } from "../src/titulaire/jeu";
import { dossier, FAITS_STABLES, maintenantChez } from "../src/titulaire/lectures";
import type { Magasin } from "../src/titulaire/magasin";
import { appel, dans as dansOutils, inscrire, type Json } from "./c3-outils";
import { dejaFait } from "./deja-fait";

const JOUR = 86_400_000;
const dans = <T>(titulaire: string, f: (m: Magasin) => Promise<T>) => dansOutils(titulaire, async (m) => f(m as unknown as Magasin));

/** La nuit : la consolidation, puis l'apprentissage. */
const nuit = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const { consolider } = await import("../src/titulaire/consolidation");
    const { apprendre } = await import("../src/titulaire/apprendre");
    await consolider(m);
    await apprendre(m);
  });

const repondreSeance = (jeton: string, id: string, reponse: string) => appel("/apprentissage/questions", jeton, { id, reponse });
const compteur = (m: Magasin, nom: string) => m.compte("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = ?", nom);
const duMoment = (titulaire: string, cle: string) =>
  dans(titulaire, async (m) => (await ouvertes(m, { repondues: {}, lignes: {} })).find((q) => q.id.startsWith(`${cle}:`))!.id);

describe("un fait corrigé ou gardé prend la date du jour (point 1)", () => {
  it("corrigé au Portrait, ou gardé à son rappel : daté du jour, il revient parmi les faits stables, les plus récents par date ; une réponse du moment garde sa fin de période", async () => {
    const { jeton, titulaire } = await inscrire("relecture-dates@exemple.fr");
    expect((await repondreSeance(jeton, "c3", "Genève, et je travaille à Carouge.")).statut).toBe(200);
    expect((await repondreSeance(jeton, await duMoment(titulaire, "m:s1"), "Le lancement du site.")).statut).toBe(200);
    const ancien = Date.UTC(2026, 0, 5, 12);
    const ids = await dans(titulaire, async (m) => {
      const e = JSON.parse(m.reglage("apprentissage")!);
      // « ville », répondue il y a plus de six mois : son rappel est ouvert.
      e.repondues.c3 = Date.now() - 181 * JOUR;
      m.poser("apprentissage", JSON.stringify(e));
      m.sql("UPDATE faits SET cree_le = ? WHERE id = ?", ancien, e.lignes.c3);
      const fait = async (attribut: string, valeur: string, le: number) => {
        m.sql(
          "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, 'accueil', 1, 1, 0, ?)",
          await m.c(attribut, "faits:attribut"),
          await m.c(valeur, "faits:valeur"),
          le,
        );
        return m.dernier();
      };
      // Un fait aussi ancien, que le titulaire corrigera, puis soixante autres, plus récents : ce sont eux, les stables.
      const langue = await fait("langue", "Allemand", ancien);
      for (let i = 0; i < FAITS_STABLES; i++) await fait(`projet ${String(i).padStart(2, "0")}`, "Chantier", Date.UTC(2026, 5, 1) + i * 60_000);
      const semaine = m.sql<{ id: number; expire_le: number }>("SELECT id, expire_le FROM faits WHERE id = ?", e.lignes["m:s1"])[0];
      return { ville: e.lignes.c3 as number, langue, semaine };
    });
    const stable = () => dans(titulaire, async (m) => (await dossier(m)).stable);
    const avant = await stable();
    expect(avant).not.toContain("- ville:");
    expect(avant).not.toContain("- langue:");
    const t0 = await dans(titulaire, async () => Date.now());
    expect((await appel("/portrait/corriger", jeton, { genre: "fait", id: ids.langue, valeur: "Français" })).statut).toBe(200);
    expect((await appel("/portrait/corriger", jeton, { genre: "fait", id: ids.semaine.id, valeur: "Le lancement du site, puis les vacances." })).statut).toBe(200);
    expect((await appel("/apprentissage/questions", jeton, { id: "c3", garder: true })).statut).toBe(200);
    const r = await dans(titulaire, async (m) => ({
      lignes: m.sql<{ id: number; cree_le: number; expire_le: number | null }>("SELECT id, cree_le, expire_le FROM faits WHERE id IN (?, ?, ?) ORDER BY id", ids.ville, ids.langue, ids.semaine.id),
      jour: maintenantChez(m.config().fuseau, new Date()).date,
    }));
    for (const l of r.lignes) expect(l.cree_le).toBeGreaterThanOrEqual(t0);
    expect(r.lignes.find((l) => l.id === ids.semaine.id)!.expire_le).toBe(ids.semaine.expire_le);
    const apres = await stable();
    expect(apres).toContain(`- ville: Genève, et je travaille à Carouge. (noted ${r.jour})`);
    expect(apres).toContain(`- langue: Français (noted ${r.jour})`);
    expect(apres).toContain(`- cette semaine: Le lancement du site, puis les vacances. (noted ${r.jour})`);
    // Les plus anciens par date sortent, et l'ordre est celui des dates : le plus récent des projets avant les lignes du jour.
    expect(apres).not.toContain("- projet 00:");
    expect(apres.indexOf("- projet 59:")).toBeGreaterThan(-1);
    expect(apres.indexOf("- projet 59:")).toBeLessThan(apres.indexOf("- langue:"));
    expect(apres.indexOf("- projet 59:")).toBeLessThan(apres.indexOf("- ville:"));
  });
  it("confirmé à une question de conflit : le fait lu prend aussi la date du jour", async () => {
    const { jeton, titulaire } = await inscrire("relecture-conflit@exemple.fr");
    const ancien = Date.UTC(2026, 0, 5, 12);
    const lu = await dans(titulaire, async (m) => {
      const fait = async (valeur: string, source: string, confirme: number) => {
        m.sql(
          "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, cree_le) VALUES (?, ?, ?, ?, ?, ?)",
          await m.c("ville", "faits:attribut"),
          await m.c(valeur, "faits:valeur"),
          source,
          confirme ? 1 : 0.3,
          confirme,
          ancien,
        );
        return m.dernier();
      };
      const paris = await fait("Paris", "accueil", 1);
      const lyon = await fait("Lyon", "gmail_envoyes", 0);
      m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES ('conflit', ?, ?, ?, 'gmail_envoyes', ?)", lyon, paris, await m.c("?", "questions:texte"), Date.now());
      return lyon;
    });
    const t0 = await dans(titulaire, async () => Date.now());
    const q = (await appel("/questions", jeton)).corps as Json[];
    expect(q.map((x) => x.genre)).toEqual(["conflit"]);
    expect((await appel("/questions/repondre", jeton, { id: q[0].id, oui: true })).statut).toBe(200);
    const f = await dans(titulaire, async (m) => m.sql<{ confirme: number; cree_le: number }>("SELECT confirme, cree_le FROM faits WHERE id = ?", lu)[0]);
    expect(f.confirme).toBe(1);
    expect(f.cree_le).toBeGreaterThanOrEqual(t0);
  });
});

describe("les remarques du jeu qui attendent leur question ont leur borne (point 2)", () => {
  it(`${REMARQUES_EN_ATTENTE} au plus : la plus ancienne sans question tombe ; ni une remarque posée, ni une préférence des retouches ; les questions suivent l'ordre d'arrivée, une remarque posée expire avec sa question`, async () => {
    const { titulaire } = await inscrire("relecture-borne@exemple.fr");
    const textes = await dans(titulaire, async (m) => {
      const regle = async (texte: string, motif: string, registre: string | null) => {
        m.sql(
          "INSERT INTO regles (texte_c, domaine, motif_c, dure, active, registre, cree_le) VALUES (?, 'mails', ?, 0, 0, ?, ?)",
          await m.c(texte, "regles:texte"),
          await m.c(motif, "regles:motif"),
          registre,
          Date.now(),
        );
        return m.dernier();
      };
      // Une remarque posée il y a quinze jours, sans réponse ; une préférence des retouches qui attend sa question.
      const posee = await regle("Remarque posée", "jeu", "pro");
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, etat, cree_le) VALUES ('preference', ?, ?, 'apprentissage', 'posee', ?)", posee, await m.c("« Remarque posée » ?", "questions:texte"), Date.now() - 15 * JOUR);
      await regle("Préférence des retouches", "retouche", null);
      // Onze remarques dites au jeu, l'une après l'autre.
      for (let i = 0; i < REMARQUES_EN_ATTENTE + 1; i++) {
        m.poser("jeu_dernier_reconnu", `${100 + i}:pro`);
        expect(await remarquer(m, 100 + i, `Remarque ${i}`)).toEqual({ retenue: true });
      }
      return Promise.all(m.sql<{ texte_c: string }>("SELECT texte_c FROM regles WHERE dure = 0 ORDER BY id").map((x) => m.d(x.texte_c, "regles:texte")));
    });
    expect(textes).toEqual(["Remarque posée", "Préférence des retouches", ...Array.from({ length: REMARQUES_EN_ATTENTE }, (_, i) => `Remarque ${i + 1}`)]);
    await nuit(titulaire);
    const apres = await dans(titulaire, async (m) => ({
      regles: m.compte("SELECT COUNT(*) AS n FROM regles WHERE dure = 0"),
      questions: await Promise.all(
        m.sql<{ texte_c: string }>("SELECT r.texte_c FROM questions q JOIN regles r ON r.id = q.ref WHERE q.genre = 'preference' ORDER BY q.id").map((x) => m.d(x.texte_c, "regles:texte")),
      ),
    }));
    // La remarque posée est partie avec sa question ; les trois places vont aux plus anciennes, dans l'ordre où elles sont venues.
    expect(apres).toEqual({ regles: REMARQUES_EN_ATTENTE + 1, questions: ["Préférence des retouches", "Remarque 1", "Remarque 2"] });
  });
});

describe("le registre d'un tour du jeu (point 3)", () => {
  it("l'adresse du mail reçu se lit comme pour la paire ; le lien d'un proche, mot à mot, sans casse ni accents, en français, allemand, italien et anglais", async () => {
    const { titulaire } = await inscrire("relecture-registre@exemple.fr");
    const registres = await dans(titulaire, async (m) => {
      for (const [courriel, lien] of [
        ["lea@exemple.fr", "Ma SŒUR"],
        ["claire@exemple.fr", "comptable"],
        ["hans@beispiel.de", "Großmutter väterlicherseits"],
        ["marco@esempio.it", "mio cugino"],
        ["tom@example.com", "Best Friend"],
        ["anne@exemple.fr", "Belle-mère"],
        ["paul@exemple.fr", "son comptable"],
        ["o'brien@exemple.ie", "mon frère"],
      ])
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, lien_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, 'accueil', 1, ?, 1, 1)",
          await m.c(courriel.split("@")[0], "personnes:nom"),
          await m.c(courriel, "personnes:courriel"),
          await m.c(lien, "personnes:lien"),
          Date.now(),
        );
      const partie = (m.sql("INSERT INTO jeu_parties (cree_le) VALUES (?) RETURNING id", Date.now())[0] as { id: number }).id;
      const l: string[] = [];
      for (const [i, de] of [
        "Léa Roux <LEA@exemple.fr>",
        // Un nom affiché qui porte l'adresse d'une autre : seule compte celle entre chevrons.
        '"lea@exemple.fr" <claire@exemple.fr>',
        "hans@beispiel.de",
        "Marco Bianchi <marco@esempio.it>",
        "Tom <tom@example.com>",
        "Anne <anne@exemple.fr>",
        "Paul <paul@exemple.fr>",
        "Inconnu <inconnu@exemple.fr>",
        // La même, entre chevrons dans le nom ; puis un champ qui se lit de deux façons.
        '"Léa <lea@exemple.fr>" <claire@exemple.fr>',
        "Léa <lea@exemple.fr> <claire@exemple.fr>",
        "Paddy <O'Brien@exemple.ie>",
      ].entries()) {
        m.sql(
          "INSERT INTO jeu_tours (partie, rang, fil, envoye, etat, de_c, a_c, b_c, vrai, cree_le, pret_le) VALUES (?, ?, 'fil', 'envoye', 'pret', ?, ?, ?, 'a', ?, ?)",
          partie,
          i,
          await m.c(de, "jeu:de"),
          await m.c("Sa réponse", "jeu:a"),
          await m.c("Celle du clone", "jeu:b"),
          Date.now(),
          Date.now(),
        );
        expect(await repondreTour(m, m.dernier(), "a", `Remarque ${i}`)).toMatchObject({ juste: true });
        l.push((m.sql("SELECT registre FROM regles ORDER BY id DESC LIMIT 1")[0] as { registre: string }).registre);
      }
      return l;
    });
    expect(registres).toEqual(["proche", "pro", "proche", "proche", "proche", "proche", "pro", "pro", "pro", "pro", "proche"]);
  });
});

describe("une leçon en panne n'empêche jamais l'annulation (point 4)", () => {
  it("l'envoi est annulé, son texte s'efface, la panne est comptée", async () => {
    const { jeton, titulaire } = await inscrire("relecture-annule@exemple.fr");
    for (const [code, ecriture] of [["code-gmail", false], ["code-ecriture", true]] as const) {
      const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail", ...(ecriture ? { ecriture: true } : {}) })).corps.url);
      expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
    }
    await dejaFait(titulaire);
    const a = ((await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie,\n\nVoici le devis." })}` })).corps.actions as Json[]).find(
      (x) => x.outil === "envoyer_mail",
    )!;
    expect(a.decision).toBe("proposer");
    const oui = (await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps;
    expect(oui).toMatchObject({ etat: "valide", envoi: expect.any(Number) });
    const resume = () => dans(titulaire, async (m) => m.d(m.sql<{ resume_c: string }>("SELECT resume_c FROM episodes WHERE id = ?", oui.envoi)[0].resume_c, "episodes:resume"));
    expect(await resume()).toContain("Voici le devis");
    // La leçon ne s'écrit plus : la table des leçons refuse toute écriture.
    await dans(titulaire, async (m) => {
      m.sql("CREATE TRIGGER lecons_panne_u BEFORE UPDATE ON lecons BEGIN SELECT RAISE(ABORT, 'panne'); END");
      m.sql("CREATE TRIGGER lecons_panne_i BEFORE INSERT ON lecons BEGIN SELECT RAISE(ABORT, 'panne'); END");
    });
    expect(await appel(`/journal/${oui.envoi}/annuler`, jeton, {})).toEqual({ statut: 200, corps: { annule: true } });
    expect(await resume()).not.toContain("Voici le devis");
    expect(
      await dans(titulaire, async (m) => ({
        sortie: m.sql("SELECT etat FROM sorties WHERE episode = ? AND genre = 'mail'", oui.envoi),
        pannes: compteur(m, "apprentissage_annulations_pannes"),
        annulations: compteur(m, "apprentissage_annulations"),
      })),
    ).toEqual({ sortie: [{ etat: "annule" }], pannes: 1, annulations: 0 });
  });
});

describe("une décision sensible n'entre jamais dans le dossier (point 5)", () => {
  it("ni dite en séance, ni écrite avant la migration 34 ; écartée avant la coupe à trois", async () => {
    const { jeton, titulaire } = await inscrire("relecture-sensible@exemple.fr");
    const sensible = "Je la paie après ma séance de chimiothérapie.";
    expect(contientA(sensible)).toBe(true);
    expect((await repondreSeance(jeton, "d4", sensible)).statut).toBe(200);
    const demande = "Une facture arrive : que faire en premier ?";
    const r = await dans(titulaire, async (m) => {
      const decision = async (situation: string, choix: string, source: string, vu: number, dit: number) =>
        m.sql(
          "INSERT INTO decisions (domaine, situation_c, choix_c, source, vu, certitude, cree_le, dit) VALUES ('administratif', ?, ?, ?, ?, 0.66, ?, ?)",
          await m.c(situation, "decisions:situation"),
          await m.c(choix, "decisions:choix"),
          source,
          vu,
          Date.now(),
          dit,
        );
      // Une réponse de séance d'avant la migration, dite par la migration et plus vue que toutes les autres.
      await decision("Ma chimiothérapie tombe un mardi", "Je décale mes rendez-vous", "seance", 5, 1);
      for (const choix of ["Répondre le jour même", "Transmettre à la comptable", "Classer dans le dossier du client"]) await decision("Une demande de client arrive", choix, "gmail_envoyes", 3, 0);
      const toutes = (await dossier(m, demande, false)).variable;
      m.sql("DELETE FROM decisions WHERE source = 'gmail_envoyes'");
      return { toutes, sensibles: (await dossier(m, demande, false)).variable };
    });
    expect(r.toutes).toContain("- Une demande de client arrive: Répondre le jour même (seen 3 times)");
    expect(r.toutes).toContain("- Une demande de client arrive: Transmettre à la comptable (seen 3 times)");
    expect(r.toutes).toContain("- Une demande de client arrive: Classer dans le dossier du client (seen 3 times)");
    expect(r.toutes).not.toContain("chimioth");
    expect(r.sensibles).not.toContain("chimioth");
  });
});

describe("la question d'une remarque du jeu (point 6)", () => {
  it("la remarque y entre sans son point final ; des points de suspension restent", async () => {
    const { jeton, titulaire } = await inscrire("relecture-point@exemple.fr");
    await dans(titulaire, async (m) => {
      for (const t of ["Je signe « Bises ».", "Plus court..."])
        m.sql("INSERT INTO regles (texte_c, domaine, motif_c, dure, active, registre, cree_le) VALUES (?, 'mails', ?, 0, 0, 'pro', ?)", await m.c(t, "regles:texte"), await m.c("jeu", "regles:motif"), Date.now());
    });
    await nuit(titulaire);
    const textes = ((await appel("/questions", jeton)).corps as Json[]).filter((x) => x.genre === "preference").map((x) => x.texte);
    expect(textes).toEqual(["Au jeu, vous avez dit : « Je signe « Bises » ». Je l'applique désormais ?", "Au jeu, vous avez dit : « Plus court... ». Je l'applique désormais ?"]);
  });
});

describe("une réponse du moment d'avant la migration 34 reste (point 8)", () => {
  it("un fait du moment et une décision du mois sans fin de période passent la nuit ; une ligne dont la fin est passée s'efface ; le fait est remplacé à la réponse suivante", async () => {
    const { jeton, titulaire } = await inscrire("relecture-avant@exemple.fr");
    const avant = await dans(titulaire, async (m) => {
      const fait = async (attribut: string, source: string, cree_le: number, expire_le: number | null) => {
        m.sql(
          "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, expire_le) VALUES (?, ?, ?, 1, 1, 0, ?, ?)",
          await m.c(attribut, "faits:attribut"),
          await m.c(`${attribut}, d'avant`, "faits:valeur"),
          source,
          cree_le,
          expire_le,
        );
        return m.dernier();
      };
      const e = JSON.parse(m.reglage("apprentissage") ?? '{"repondues":{},"lignes":{}}');
      e.lignes = { ...e.lignes, "m:s1": await fait("cette semaine", "seance", Date.now() - 8 * JOUR, null), "m:s2": await fait("contraintes de la semaine", "seance_habitude", Date.now() - 8 * JOUR, Date.now() - 1) };
      m.poser("apprentissage", JSON.stringify(e));
      m.sql(
        "INSERT INTO decisions (domaine, situation_c, choix_c, source, vu, certitude, cree_le, dit) VALUES ('memoire', ?, ?, 'seance', 2, 1, ?, 1)",
        await m.c("Quelle décision avez-vous prise récemment, et pourquoi ?", "decisions:situation"),
        await m.c("J'ai changé de banque.", "decisions:choix"),
        Date.now() - 40 * JOUR,
      );
      return { semaine: e.lignes["m:s1"] as number, contraintes: e.lignes["m:s2"] as number };
    });
    await nuit(titulaire);
    const r = await dans(titulaire, async (m) => ({
      faits: m.sql("SELECT id, expire_le FROM faits WHERE id IN (?, ?) ORDER BY id", avant.semaine, avant.contraintes),
      decisions: m.sql("SELECT domaine, expire_le FROM decisions"),
      lignes: JSON.parse(m.reglage("apprentissage")!).lignes,
      expires: compteur(m, "moment_expires"),
    }));
    expect(r.faits).toEqual([{ id: avant.semaine, expire_le: null }]);
    expect(r.decisions).toEqual([{ domaine: "memoire", expire_le: null }]);
    expect(r.lignes["m:s1"]).toBe(avant.semaine);
    expect(r.lignes["m:s2"]).toBeUndefined();
    expect(r.expires).toBe(1);
    // La réponse de cette semaine remplace celle d'avant la migration.
    expect((await repondreSeance(jeton, await duMoment(titulaire, "m:s1"), "Le salon de Lyon.")).statut).toBe(200);
    const semaine = await dans(titulaire, async (m) =>
      Promise.all(
        m
          .sql<{ attribut_c: string; valeur_c: string }>("SELECT attribut_c, valeur_c FROM faits WHERE source = 'seance'")
          .map(async (f) => [await m.d(f.attribut_c, "faits:attribut"), await m.d(f.valeur_c, "faits:valeur")]),
      ),
    );
    expect(semaine.filter(([a]) => a === "cette semaine")).toEqual([["cette semaine", "Le salon de Lyon."]]);
  });
});
