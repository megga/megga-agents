// Le learning score (docs/clone-agent/20-learning.md) : 1 % à la naissance, un plafond jamais atteint, une érosion lente et
// plafonnée ; ses deux voies : les questions, à tout moment, d'une banque qui se renouvelle ; le mode Learning, qui observe
// les comptes en direct et l'écran (avec accord exprès).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { type Acquis, AFFICHE_MAX, calculer, RIEN } from "../commun/apprentissage";
import { instanceDe } from "../src/porte/instances";
import * as apprentissage from "../src/titulaire/apprentissage";

type Magasin = { d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[]; reglage(c: string): string | null; poser(c: string, v: string): void };

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

const plein = (n: number): Acquis => ({
  styles: n,
  exemples: n,
  decisions: n,
  decisionsSures: n,
  faitsConfirmes: n,
  personnesConfirmees: n,
  personnesDeduites: n,
  regles: n,
  missions: n,
  habitudes: n,
  evenements: n,
  jeuTours: n,
  jeuTrompes: n / 2,
  validations: n,
  sansRetouche: n,
});

describe("le calcul du learning score", () => {
  it("vaut 1 % à la naissance, monte avec ce qui est appris et avec le temps, et n'atteint jamais le plafond", () => {
    expect(calculer(RIEN, { joursApprentissage: 0, joursSansApprendre: null }).score).toBe(1);
    let avant = 1;
    for (const n of [1, 5, 20, 100, 1000]) {
      const s = calculer(plein(n), { joursApprentissage: 10, joursSansApprendre: 0 }).score;
      expect(s).toBeGreaterThan(avant);
      avant = s;
    }
    // Le même savoir vaut plus avec du temps passé à apprendre : une boîte mail lue d'un coup n'est pas un mois.
    expect(calculer(plein(50), { joursApprentissage: 60, joursSansApprendre: 0 }).score).toBeGreaterThan(calculer(plein(50), { joursApprentissage: 1, joursSansApprendre: 0 }).score);
    // Tout appris, des années d'apprentissage : toujours sous le plafond, jamais 99 à l'affichage.
    const max = calculer(plein(1e6), { joursApprentissage: 1e5, joursSansApprendre: 0 });
    expect(max.score).toBeLessThanOrEqual(AFFICHE_MAX);
    expect(max.score).toBeGreaterThan(95);
  });

  it("s'érode lentement après quatorze jours sans apprendre, au plus 15 %, et se rattrape dès qu'il réapprend", () => {
    const a = plein(40);
    const t = (sans: number | null) => calculer(a, { joursApprentissage: 60, joursSansApprendre: sans });
    expect(t(14).erosion).toBe(0);
    expect(t(21).erosion).toBeCloseTo(0.4, 5);
    expect(t(28).erosion).toBeCloseTo(0.8, 5);
    const loin = t(2000);
    expect(loin.erosion).toBeCloseTo(0.15 * (loin.brut - 1), 0);
    expect(loin.score).toBeGreaterThan(0.84 * loin.brut);
    expect(t(0).score).toBe(t(0).brut);
  });

  it("dit où apprendre rapporte le plus", () => {
    expect(calculer(RIEN, { joursApprentissage: 0, joursSansApprendre: null }).prochaine).toBe("ecriture");
    const sansFidelite = { ...plein(200), jeuTours: 0, jeuTrompes: 0, validations: 0, sansRetouche: 0 };
    expect(calculer(sansFidelite, { joursApprentissage: 30, joursSansApprendre: 0 }).prochaine).toBe("fidelite");
  });
});

describe("les deux voies du learning score", () => {
  it("1 % à la naissance, mode éteint, et les questions déjà ouvertes", async () => {
    const { jeton } = await inscrire("learning1@exemple.fr");
    const e = (await appel("/apprentissage", jeton)).corps;
    expect(e).toMatchObject({ actif: false, canaux: { comptes: true, ecran: false }, score: 1, depart: 1, plafond: 99, erosion: 0, joursApprentissage: 0, prochainPas: { geste: "questions" } });
    expect(e.dimensions.map((d: any) => d.cle)).toEqual(["ecriture", "decisions", "connaissances", "habitudes", "fidelite"]);
    expect(e.questions).toMatchObject({ repondues: 0, aujourdhui: 0, parJour: 15 });
    // Le jeu : aucune boîte branchée, trois parties possibles aujourd'hui.
    expect(e.jeu).toEqual({ boite: false, restantes: 3, parJour: 3 });
    expect(e.ecranObserve).toBe(false);
    expect(e.questions.ouvertes).toBeGreaterThan(100);
    expect((await appel("/apprentissage/questions", jeton)).corps.questions).toHaveLength(5);
    expect((await appel("/apprentissage", jeton, { actif: "oui" }, "PUT")).statut).toBe(400);
    // Les séances ne sont plus un canal du mode : il n'observe que les comptes et l'écran.
    expect((await appel("/apprentissage", jeton, { canaux: { seances: true } }, "PUT")).statut).toBe(400);
  });

  it("répondre, mode éteint : chaque réponse apprise, chiffrée, le score et le temps qui montent", async () => {
    const { jeton, titulaire } = await inscrire("learning2@exemple.fr");
    const { questions } = (await appel("/apprentissage/questions", jeton)).corps;
    expect(questions).toHaveLength(5);
    // Jamais cinq questions du même genre : les quatre dimensions des questions y passent ; celles du moment d'abord.
    expect(new Set(questions.map((q: any) => q.dimension)).size).toBe(4);
    expect(questions.some((q: any) => q.origine === "moment")).toBe(true);
    // À la naissance, tout est à zéro : la séance commence par l'écriture, celle que le prochain pas annonce.
    expect(questions[0].dimension).toBe("ecriture");

    const ecriture = questions.find((q: any) => q.dimension === "ecriture");
    // Une réponse écrite doit ressembler à un message.
    expect(ecriture.minimum).toBe(15);
    expect((await appel("/apprentissage/questions", jeton, { id: ecriture.id, reponse: "Ok" })).statut).toBe(400);
    const r = (await appel("/apprentissage/questions", jeton, { id: ecriture.id, reponse: "Bonjour Marc, avec plaisir, je vous envoie le devis demain. Belle journée, Camille" })).corps;
    expect(r.apres).toBeGreaterThan(r.avant);
    const decision = questions.find((q: any) => q.dimension === "decisions");
    await appel("/apprentissage/questions", jeton, { id: decision.id, reponse: "Je la supprime sans la lire." });
    const habitude = questions.find((q: any) => q.dimension === "habitudes");
    await appel("/apprentissage/questions", jeton, { id: habitude.id, reponse: "De 8 h 30 à 18 h." });

    await dans(titulaire, async (m) => {
      const ex = m.sql("SELECT contexte, texte_c, source FROM exemples")[0];
      expect(ex.source).toBe("seance");
      expect(ex.texte_c).not.toContain("Marc");
      expect(await m.d(ex.texte_c, "exemples:texte")).toContain("Bonjour Marc");
      const d = m.sql("SELECT source, vu, certitude, choix_c FROM decisions")[0];
      expect(d).toMatchObject({ source: "seance", vu: 2, certitude: 1 });
      expect(await m.d(d.choix_c, "decisions:choix")).toBe("Je la supprime sans la lire.");
      expect(m.sql("SELECT source, confirme FROM faits")).toEqual([{ source: "seance_habitude", confirme: 1 }]);
      // La consolidation de nuit rangera ce qui est appris.
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'consolidation'")[0].n).toBe(1);
    });
    const e = (await appel("/apprentissage", jeton)).corps;
    // Répondre fait monter le score et compte un jour d'apprentissage, mode éteint.
    expect(e).toMatchObject({ actif: false, joursApprentissage: 1, joursSansApprendre: 0, questions: { repondues: 3, aujourdhui: 3 } });
    expect(e.score).toBeGreaterThan(1);
    expect(e.historique.at(-1).score).toBe(e.score);
    // Un point par jour, sans trou : la courbe ne commence qu'au premier score connu.
    expect(e.historique).toHaveLength(1);

    // Répondue deux fois, inconnue, ou avec un secret : refusée, rien n'est gardé.
    expect((await appel("/apprentissage/questions", jeton, { id: ecriture.id, reponse: "Encore une réponse assez longue." })).statut).toBe(400);
    expect((await appel("/apprentissage/questions", jeton, { id: "z9", reponse: "Rien" })).statut).toBe(400);
    const autre = questions.find((q: any) => q.dimension === "connaissances");
    expect((await appel("/apprentissage/questions", jeton, { id: autre.id, reponse: "Mon mot de passe : Lyon2024!" })).statut).toBe(400);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM faits")[0].n)).toBe(1);

    // Passée, elle revient en dernier.
    expect((await appel("/apprentissage/questions", jeton, { id: autre.id, passer: true })).corps.apres).toBe(e.score);
    const suite = (await appel("/apprentissage/questions", jeton)).corps.questions.map((q: any) => q.id);
    expect(suite).not.toContain(autre.id);
  });
});

describe("la courbe des 90 jours", () => {
  it("un point par jour : un jour sans apprentissage ni lecture garde le dernier score connu", async () => {
    const { jeton, titulaire } = await inscrire("learning-courbe@exemple.fr");
    const jour = (k: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - k * 86_400_000));
    await dans(titulaire, async (m) => m.poser("apprentissage_historique", JSON.stringify([[jour(120), 3], [jour(10), 5], [jour(4), 8]])));
    const h = (await appel("/apprentissage", jeton)).corps.historique;
    expect(h).toHaveLength(90);
    expect(h[0]).toEqual({ jour: jour(89), score: 3 });
    expect(h.find((x: any) => x.jour === jour(7)).score).toBe(5);
    expect(h.at(-1).jour).toBe(jour(0));
  });
});

describe("le prochain pas, quand la fidélité rapporte le plus", () => {
  const score = { ...calculer(RIEN, { joursApprentissage: 0, joursSansApprendre: null }), prochaine: "fidelite" as const };
  const jour = new Date().toISOString().slice(0, 10);
  // Un magasin réduit à ce que lit le prochain pas : la boîte branchée et le compteur des parties du jour.
  const faux = (reglages: Record<string, string>) => ({ sql: (q: string) => (q.includes("FROM comptes") ? [{ un: 1 }] : []), reglage: (c: string) => reglages[c] ?? null }) as any;
  const garde = (actif: boolean) => ({ actif, canaux: { comptes: true, ecran: false } }) as any;
  const ouvertes = [{ dimension: "ecriture" }] as any;
  const geste = (m: any, actif: boolean, questions: any, aujourdhui: number, boite = true) => apprentissage.prochainPas(m, garde(actif), score, questions, aujourdhui, boite).geste;

  it("le jeu tant qu'il reste une partie ; puis les questions, le mode Learning, et les propositions à valider", () => {
    expect(geste(faux({}), false, ouvertes, 0)).toBe("jeu");
    // Sans boîte mail jouable (l'agenda seul, une boîte à rebrancher) : brancher, jamais un jeu qui ne commencerait pas.
    expect(geste(faux({}), false, ouvertes, 0, false)).toBe("brancher");
    // Trois parties jouées aujourd'hui : le jeu est fermé, n'importe quelle question fait encore avancer.
    const ferme = faux({ jeu_parties_jour: `${jour}:3:3` });
    expect(geste(ferme, false, ouvertes, 0)).toBe("questions");
    expect(geste(ferme, false, ouvertes, 15)).toBe("activer");
    expect(geste(ferme, true, ouvertes, 15)).toBe("valider");
    // Six recherches sans partie trouvée ferment aussi le jeu ; hier ne compte plus.
    expect(geste(faux({ jeu_parties_jour: `${jour}:1:6` }), true, [], 0)).toBe("valider");
    expect(geste(faux({ jeu_parties_jour: "2020-01-01:3:6" }), true, [], 0)).toBe("jeu");
  });
});

describe("la banque qui se renouvelle", () => {
  const repondre = async (jeton: string, id: string, reponse = "Une réponse sincère, et assez longue.") => appel("/apprentissage/questions", jeton, { id, reponse });

  it("quinze réponses par jour au plus, puis encore des questions le lendemain, bien après la banque fixe", async () => {
    const { jeton, titulaire } = await inscrire("banque1@exemple.fr");
    // La banque fixe déjà toute répondue.
    await dans(titulaire, async (m) => {
      const ids = ["e", "d", "c", "h"].flatMap((p) => Array.from({ length: 10 }, (_, i) => `${p}${i + 1}`));
      m.poser("apprentissage", JSON.stringify({ actif: false, canaux: { comptes: true, ecran: false }, jours: 0, repondues: Object.fromEntries(ids.map((id) => [id, Date.now()])), passees: [], lignes: {} }));
    });
    let reponses = 0;
    for (let s = 0; s < 3; s++) {
      const { questions } = (await appel("/apprentissage/questions", jeton)).corps;
      expect(questions).toHaveLength(5);
      expect(questions.every((q: any) => !/^[edch]\d+$/.test(q.id))).toBe(true);
      for (const q of questions) {
        expect((await repondre(jeton, q.id)).statut).toBe(200);
        reponses++;
      }
    }
    expect(reponses).toBe(15);
    const bloque = (await appel("/apprentissage/questions", jeton)).corps;
    expect(bloque).toMatchObject({ questions: [], aujourdhui: 15, parJour: 15 });
    expect(bloque.ouvertes).toBeGreaterThan(50);
    const situation = (await dans(titulaire, async (m) => JSON.parse(m.reglage("apprentissage")!)));
    expect((await repondre(jeton, "x:e:0:0")).statut).toBe(400);
    // Le lendemain.
    await dans(titulaire, async (m) => m.poser("apprentissage", JSON.stringify({ ...situation, jour_reponses: "2000-01-01" })));
    expect((await appel("/apprentissage/questions", jeton)).corps.questions).toHaveLength(5);
  });

  it("les questions du moment : neuves chaque semaine, et chaque réponse remplace celle d'avant", async () => {
    const { jeton, titulaire } = await inscrire("banque2@exemple.fr");
    const semaine = (await appel("/apprentissage/questions", jeton)).corps.questions.find((q: any) => q.id.startsWith("m:s1:"));
    expect(semaine.texte).toBe("Qu'est-ce qui vous occupe le plus cette semaine ?");
    await repondre(jeton, semaine.id, "Le lancement du site.");
    expect((await appel("/apprentissage/questions", jeton)).corps.questions.map((q: any) => q.id)).not.toContain(semaine.id);
    // Une semaine plus tard : la réponse d'avant est datée de l'autre semaine.
    await dans(titulaire, async (m) => {
      const e = JSON.parse(m.reglage("apprentissage")!);
      e.repondues = { "m:s1:2000-01-03": e.repondues[semaine.id] };
      m.poser("apprentissage", JSON.stringify(e));
    });
    expect((await repondre(jeton, semaine.id, "Les devis de fin d'année.")).statut).toBe(200);
    await dans(titulaire, async (m) => {
      const faits = m.sql("SELECT valeur_c FROM faits WHERE source = 'seance'");
      expect(faits).toHaveLength(1);
      expect(await m.d(faits[0].valeur_c, "faits:valeur")).toBe("Les devis de fin d'année.");
    });
  });

  it("les rappels : une réponse vieille de six mois revient, avec ce qu'il avait dit ; corriger la remplace, garder la reconfirme", async () => {
    const { jeton, titulaire } = await inscrire("banque3@exemple.fr");
    expect((await repondre(jeton, "c1", "Graphiste indépendante, pour des agences.")).statut).toBe(200);
    expect((await repondre(jeton, "h1", "De 9 h à 18 h.")).statut).toBe(200);
    // Pas de rappel avant six mois.
    expect((await appel("/apprentissage/questions", jeton, { id: "c1", garder: true })).statut).toBe(400);
    await dans(titulaire, async (m) => {
      const e = JSON.parse(m.reglage("apprentissage")!);
      e.repondues.c1 = e.repondues.h1 = Date.now() - 200 * 86_400_000;
      m.poser("apprentissage", JSON.stringify(e));
    });
    const ouvertes = (await dans(titulaire, async (m) => {
      const { ouvertes } = await import("../src/titulaire/banque");
      return ouvertes(m as any, JSON.parse(m.reglage("apprentissage")!));
    })) as any[];
    const rappel = ouvertes.find((q) => q.id === "c1");
    expect(rappel).toMatchObject({ origine: "rappel", ancienne: "Graphiste indépendante, pour des agences." });
    expect(rappel.texte).toContain("« Graphiste indépendante, pour des agences. »");
    expect((await repondre(jeton, "c1", "Directrice artistique dans un studio.")).statut).toBe(200);
    expect((await appel("/apprentissage/questions", jeton, { id: "h1", garder: true })).statut).toBe(200);
    await dans(titulaire, async (m) => {
      const valeurs = await Promise.all(m.sql("SELECT valeur_c FROM faits ORDER BY id").map((f) => m.d(f.valeur_c, "faits:valeur")));
      expect(valeurs.sort()).toEqual(["De 9 h à 18 h.", "Directrice artistique dans un studio."]);
    });
  });

  it("les lacunes : une personne lue souvent, un rendez-vous qui revient ; jamais un rendez-vous sensible", async () => {
    const { jeton, titulaire } = await inscrire("banque4@exemple.fr");
    const { personne } = await dans(titulaire, async (m: any) => {
      m.sql("INSERT INTO personnes (nom_c, source, confirme, cree_le, vu, certitude) VALUES (?, 'gmail_envoyes', 0, ?, 4, 0.6)", await m.c("Julie Bernard", "personnes:nom"), Date.now());
      const personne = m.dernier();
      for (const titre of ["Point équipe", "Point équipe", "point équipe", "Rendez-vous psychiatre", "Rendez-vous psychiatre", "Rendez-vous psychiatre", "Déjeuner"])
        m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, source) VALUES (?, '2026-11-02T09:00:00Z', '2026-11-02T10:00:00Z', ?, 'agenda')", await m.c(titre, "evenements:titre"), Date.now());
      return { personne };
    });
    const ouvertes = (await dans(titulaire, async (m) => {
      const { ouvertes } = await import("../src/titulaire/banque");
      return ouvertes(m as any, JSON.parse(m.reglage("apprentissage") ?? '{"repondues":{},"lignes":{}}'));
    })) as any[];
    const qui = ouvertes.find((q) => q.id === `p:${personne}`);
    expect(qui.texte).toBe("Qui est Julie Bernard pour vous, et comment lui parlez-vous ?");
    expect(ouvertes.filter((q) => q.id.startsWith(`w:${personne}:`))).toHaveLength(3);
    const agenda = ouvertes.filter((q) => q.id.startsWith("a:"));
    expect(agenda).toHaveLength(1);
    expect(agenda[0].texte).toContain("« Point équipe »");
    // Les identifiants ne portent aucune donnée du titulaire.
    expect(ouvertes.every((q) => !/Julie|Point|psychiatre/.test(q.id))).toBe(true);

    expect((await repondre(jeton, qui.id, "Ma cliente principale, je la vouvoie.")).statut).toBe(200);
    expect((await repondre(jeton, agenda[0].id, "La réunion du lundi, jamais déplaçable.")).statut).toBe(200);
    await dans(titulaire, async (m) => {
      // La réponse devient un fait ; la personne n'est pas confirmée pour autant (seul le « oui » du point du jour la confirme).
      expect(m.sql("SELECT confirme, certitude FROM personnes WHERE id = ?", personne)[0]).toEqual({ confirme: 0, certitude: 0.6 });
      const attributs = await Promise.all(m.sql("SELECT attribut_c FROM faits ORDER BY id").map((f) => m.d(f.attribut_c, "faits:attribut")));
      expect(attributs).toEqual(["à propos de Julie Bernard", "rendez-vous récurrent : Point équipe"]);
    });
    // Répondue, la question sur Julie ne revient plus ; ses messages à écrire restent. La plus ancienne ligne du rendez-vous
    // sort de la fenêtre lue : un nouveau la remplace.
    await dans(titulaire, async (m: any) => {
      m.sql("DELETE FROM evenements WHERE id = ?", Number(agenda[0].id.slice(2)));
      m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, source) VALUES (?, '2026-11-09T09:00:00Z', '2026-11-09T10:00:00Z', ?, 'agenda')", await m.c("Point équipe", "evenements:titre"), Date.now());
    });
    const apres = (await dans(titulaire, async (m) => {
      const { ouvertes } = await import("../src/titulaire/banque");
      return ouvertes(m as any, JSON.parse(m.reglage("apprentissage")!));
    })) as any[];
    expect(apres.map((q) => q.id)).not.toContain(`p:${personne}`);
    // Le rendez-vous expliqué ne revient pas, même sous une autre ligne.
    expect(apres.filter((q) => q.id.startsWith("a:"))).toHaveLength(0);
    expect(apres.filter((q) => q.id.startsWith(`w:${personne}:`))).toHaveLength(3);
  });

  it("une personne lue seulement dans des reçus n'ouvre aucune question ; une réponse sur une personne ne rend pas son adresse sûre", async () => {
    const { jeton, titulaire } = await inscrire("banque5@exemple.fr");
    // Un tiers qui signe du nom d'un vrai contact, lu dans cinq reçus ; un contact à qui le titulaire écrit.
    const { tiers, contact } = await dans(titulaire, async (m: any) => {
      const personne = async (nom: string, courriel: string, source: string, vu: number) => {
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, 0, ?, ?, 0.6)",
          await m.c(nom, "personnes:nom"),
          await m.c(courriel, "personnes:courriel"),
          source,
          Date.now(),
          vu,
        );
        return m.dernier() as number;
      };
      return { tiers: await personne("Paul Durand", "paul.durand@example.org", "gmail_recus", 5), contact: await personne("Julie Bernard", "julie@example.com", "gmail_envoyes", 4) };
    });
    const ouvertes = async () =>
      ((await dans(titulaire, async (m) => {
        const { ouvertes } = await import("../src/titulaire/banque");
        return ouvertes(m as any, JSON.parse(m.reglage("apprentissage") ?? '{"repondues":{},"lignes":{}}'));
      })) as any[]).map((q) => q.id as string);
    const avant = await ouvertes();
    expect(avant.filter((id) => id === `p:${tiers}` || id.startsWith(`w:${tiers}:`))).toEqual([]);
    expect(avant).toContain(`p:${contact}`);

    expect((await repondre(jeton, `p:${contact}`, "Mon associée.")).statut).toBe(200);
    const sures = await dans(titulaire, async (m) => {
      expect(m.sql("SELECT confirme FROM personnes WHERE id = ?", contact)[0].confirme).toBe(0);
      const { adressesConfirmees } = await import("../src/titulaire/moteur");
      return [...(await adressesConfirmees(m as any))];
    });
    expect(sures).not.toContain("julie@example.com");
    // Répondue, sans être confirmée : la question ne revient pas.
    expect(await ouvertes()).not.toContain(`p:${contact}`);
  });

  it("corriger le lien d'une personne dans le Portrait ne rend pas son adresse sûre ; une personne sans adresse est confirmée", async () => {
    const { jeton, titulaire } = await inscrire("banque6@exemple.fr");
    const { tiers, sansAdresse } = await dans(titulaire, async (m: any) => {
      const personne = async (nom: string, courriel: string | null) => {
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_recus', 0, ?, 5, 0.6)",
          await m.c(nom, "personnes:nom"),
          courriel ? await m.c(courriel, "personnes:courriel") : null,
          Date.now(),
        );
        return m.dernier() as number;
      };
      return { tiers: await personne("Paul Durand", "paul.durand@example.org"), sansAdresse: await personne("Léa Martin", null) };
    });
    for (const id of [tiers, sansAdresse]) expect((await appel("/portrait/corriger", jeton, { genre: "personne", id, valeur: "client" })).statut).toBe(200);
    const r = await dans(titulaire, async (m) => {
      const { adressesConfirmees } = await import("../src/titulaire/moteur");
      return {
        personnes: await Promise.all(m.sql("SELECT id, lien_c, confirme FROM personnes WHERE id IN (?, ?) ORDER BY id", tiers, sansAdresse).map(async (p) => ({ id: p.id, lien: await m.d(p.lien_c, "personnes:lien"), confirme: p.confirme }))),
        sures: [...(await adressesConfirmees(m as any))],
      };
    });
    // Le lien s'écrit toujours ; seule la personne sans adresse est confirmée.
    expect(r.personnes).toEqual([
      { id: tiers, lien: "client", confirme: 0 },
      { id: sansAdresse, lien: "client", confirme: 1 },
    ]);
    expect(r.sures).not.toContain("paul.durand@example.org");
  });
});

describe("le mode Learning : l'observation", () => {
  it("l'écran : jamais sans accord exprès ; des signaux sans contenu ; une habitude qui revient trois jours devient un fait ; tout s'oublie", async () => {
    const { jeton, titulaire } = await inscrire("learning3@exemple.fr");
    await appel("/apprentissage", jeton, { actif: true }, "PUT");
    expect((await appel("/apprentissage", jeton, { canaux: { ecran: true } }, "PUT")).statut).toBe(400);
    expect((await appel("/apprentissage/observations", jeton, { observations: [{ app: "Slack", debut: Date.now(), minutes: 5, appareil: "ordinateur" }] })).statut).toBe(400);
    const e = (await appel("/apprentissage", jeton, { canaux: { ecran: true }, accordEcran: true }, "PUT")).corps;
    expect(e.canaux.ecran).toBe(true);
    expect(e.accordEcran).toBeTruthy();

    // Un signal mal formé fait refuser le lot : une adresse, une durée folle, un appareil inconnu.
    for (const o of [
      { app: "https://banque.fr/compte", debut: Date.now(), minutes: 5, appareil: "ordinateur" },
      { app: "Slack", debut: Date.now(), minutes: 5000, appareil: "ordinateur" },
      { app: "Slack", debut: Date.now(), minutes: 5, appareil: "montre" },
      { app: "Slack", debut: Date.now() - 30 * 86_400_000, minutes: 5, appareil: "ordinateur" },
    ])
      expect((await appel("/apprentissage/observations", jeton, { observations: [o] })).statut).toBe(400);

    // L'accord donné il y a huit jours (pour l'essai) : trois jours de semaine, à la même heure.
    await dans(titulaire, async (m) => {
      const etat = JSON.parse(m.reglage("apprentissage")!);
      m.poser("apprentissage", JSON.stringify({ ...etat, accord_ecran: Date.now() - 8 * 86_400_000 }));
    });
    const jours: number[] = [];
    for (let k = 1; k <= 6 && jours.length < 3; k++) {
      const t = Date.now() - k * 86_400_000;
      const jour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short" }).format(new Date(t));
      if (!["Sat", "Sun"].includes(jour)) jours.push(t);
    }
    const deux = (await appel("/apprentissage/observations", jeton, { observations: jours.slice(0, 2).map((debut) => ({ app: "Figma", debut, minutes: 45, appareil: "ordinateur" })) })).corps;
    expect(deux).toEqual({ recues: 2, habitudes: 0 });
    const trois = (await appel("/apprentissage/observations", jeton, { observations: [{ app: "Figma", debut: new Date(jours[2]).toISOString(), minutes: 30, appareil: "ordinateur" }] })).corps;
    expect(trois).toEqual({ recues: 1, habitudes: 1 });
    await dans(titulaire, async (m) => {
      const f = m.sql("SELECT valeur_c, source, confirme FROM faits")[0];
      expect(f).toMatchObject({ source: "ecran", confirme: 0 });
      expect(await m.d(f.valeur_c, "faits:valeur")).toMatch(/^utilise Figma .+, en semaine, sur son ordinateur$/);
      // L'agrégat est chiffré.
      expect(m.reglage("habitudes_c")).not.toContain("Figma");
    });
    const exp = (await appel("/export", jeton)).corps.apprentissage;
    expect(exp.ecran).toEqual([expect.objectContaining({ app: "Figma", appareil: "ordinateur", jours: "semaine", jours_vus: 3, minutes: 120 })]);

    expect((await appel("/apprentissage", jeton)).corps.ecranObserve).toBe(true);
    expect((await appel("/apprentissage/ecran/oublier", jeton, {})).corps).toEqual({ oublie: true });
    await dans(titulaire, async (m) => {
      expect(m.sql("SELECT COUNT(*) AS n FROM faits")[0].n).toBe(0);
      expect(m.reglage("habitudes_c")).toBeNull();
    });
    expect((await appel("/apprentissage", jeton)).corps.ecranObserve).toBe(false);
    // Le canal éteint retire l'accord : le rallumer le redemande.
    await appel("/apprentissage", jeton, { canaux: { ecran: false } }, "PUT");
    expect((await appel("/apprentissage", jeton)).corps.accordEcran).toBeNull();
    expect((await appel("/apprentissage", jeton, { canaux: { ecran: true } }, "PUT")).statut).toBe(400);
  });

  it("le nom d'une application est borné avant le nettoyage : trop long, refusé sans être composé ; à sa borne, accepté comme avant", () => {
    const lue = (app: string) => apprentissage.lireObservations([{ app, debut: Date.now(), minutes: 5, appareil: "ordinateur" }])[0].app;
    const recus = (app: string) => {
      const espion = vi.spyOn(String.prototype, "normalize");
      try {
        try {
          lue(app);
        } catch {
          // Refusé : seules les longueurs comptent ici.
        }
        return espion.mock.contexts.map((t) => String(t).length);
      } finally {
        espion.mockRestore();
      }
    };
    const REFUS = "observation invalide : le nom de l'application seulement (40 caractères)";
    for (const n of [161, 5000]) {
      expect(() => lue("a".repeat(n))).toThrow(REFUS);
      expect(Math.max(0, ...recus("a".repeat(n)))).toBeLessThanOrEqual(160);
    }
    const quatre = "\u1fa7".normalize("NFD");
    expect([...quatre]).toHaveLength(4);
    expect(lue(quatre.repeat(40))).toBe("\u1fa7".repeat(40));
    expect(() => lue(quatre.repeat(41))).toThrow(REFUS);
    // Quarante unités au plus : vingt émojis.
    expect(lue("\u{1f33f}".repeat(20))).toBe("\u{1f33f}".repeat(20));
    expect(() => lue("\u{1f33f}".repeat(21))).toThrow(REFUS);
    const rempli = `${" \n".repeat(5000)}Final${"\t ".repeat(5000)}Cut${"\u2028".repeat(5000)}`;
    expect(lue(rempli)).toBe("Final Cut");
    expect(recus(rempli)).toEqual([9]);
    for (const vide of ["", "   "]) expect(() => lue(vide)).toThrow(REFUS);
  });

  it("les comptes en direct : une source finie repart sur ce qui est arrivé depuis, toutes les heures, et un mail envoyé compte", async () => {
    const { jeton, titulaire } = await inscrire("learning4@exemple.fr");
    const avant = Date.now() - 2 * 86_400_000;
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO sources (genre, mois, etat, page, lus, estimation, cree_le, maj_le, depuis, jusqua) VALUES ('gmail_envoyes', 12, 'finie', '', 300, 300, 0, 0, 0, 0)");
      m.sql("INSERT INTO sources (genre, mois, etat, page, lus, estimation, cree_le, maj_le, depuis, jusqua) VALUES ('gmail_recus', 3, 'finie', '', 50, 50, 0, 0, 0, 0)");
      m.sql("INSERT INTO sources (genre, mois, etat, page, lus, estimation, cree_le, maj_le, depuis, jusqua) VALUES ('agenda', 6, 'arretee', NULL, 10, 10, 0, 0, 0, 0)");
    });
    await appel("/apprentissage", jeton, { actif: true }, "PUT");
    await dans(titulaire, async (m) => {
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'apprentissage'")[0].n, "app").toBe(1);
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'consolidation'")[0].n, "conso").toBe(1);
      // Un mail envoyé depuis l'activation, lu par la source (l'horloge des Workers ne bouge pas pendant l'essai : une milliseconde plus tard).
      m.sql("INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, source) VALUES ('envoye', '', '', '', '', ?, 'gmail_envoyes')", Date.now() + 1);
      await apprentissage.direct(m as any);
      const s = Object.fromEntries(m.sql("SELECT genre, etat, page, lus, depuis FROM sources").map((x) => [x.genre, x]));
      // Les envoyés repartent ; les reçus jamais (le direct ne lit que ce que le titulaire fait) ; l'agenda arrêté reste arrêté.
      expect(s.gmail_envoyes).toMatchObject({ etat: "en_cours", page: null, lus: 0 });
      expect(s.gmail_envoyes.depuis).toBeGreaterThan(avant - 86_400_000);
      expect(s.gmail_recus.etat).toBe("finie");
      expect(s.agenda.etat).toBe("arretee");
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source'")[0].n, "source").toBe(1);
      const prochain = m.sql("SELECT quand FROM echeances WHERE genre = 'apprentissage' ORDER BY quand DESC")[0].quand;
      expect(prochain).toBeGreaterThan(Date.now() + 50 * 60_000);
    });
    const e = (await appel("/apprentissage", jeton)).corps;
    expect(e.joursApprentissage, "jours").toBe(1);
    expect(e.direct).toBeTruthy();
    // Éteint : plus aucun passage.
    await appel("/apprentissage", jeton, { actif: false }, "PUT");
    await dans(titulaire, async (m) => expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'apprentissage'")[0].n).toBe(0));
  });

  it("l'érosion se voit, hors du mode une correction n'ajoute aucun jour, et le relevé n'a que des nombres", async () => {
    const { jeton, titulaire } = await inscrire("learning5@exemple.fr");
    const { questions } = (await appel("/apprentissage/questions", jeton)).corps;
    for (const q of questions) await appel("/apprentissage/questions", jeton, { id: q.id, reponse: "Une réponse sincère et assez longue." });
    await appel("/apprentissage", jeton, { actif: true }, "PUT");
    const frais = (await appel("/apprentissage", jeton)).corps;
    expect(frais.erosion).toBe(0);
    // Quarante jours sans apprendre.
    await dans(titulaire, async (m) => {
      const etat = JSON.parse(m.reglage("apprentissage")!);
      m.poser("apprentissage", JSON.stringify({ ...etat, dernier: Date.now() - 40 * 86_400_000, jours: 30 }));
    });
    const vieux = (await appel("/apprentissage", jeton)).corps;
    expect(vieux.joursSansApprendre).toBe(40);
    expect(vieux.erosion).toBeGreaterThan(0);
    // Éteint, une correction n'ajoute aucun jour.
    await appel("/apprentissage", jeton, { actif: false }, "PUT");
    const id = await dans(titulaire, async (m) => m.sql("SELECT id FROM faits LIMIT 1")[0].id);
    await appel("/portrait/corriger", jeton, { genre: "fait", id, valeur: "Graphiste" });
    expect((await appel("/apprentissage", jeton)).corps.joursApprentissage).toBe(30);
    const releve = await dans(titulaire, async () => (await (await instanceDe(env, titulaire, "europe")).releve()) as Record<string, unknown>);
    expect(releve).toMatchObject({ apprentissage_actif: 0, apprentissage_jours: 30, apprentissage_seance: 5 });
    expect(typeof releve.apprentissage_score).toBe("number");
  });
});
