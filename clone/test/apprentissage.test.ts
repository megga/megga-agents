// Le mode Learning et le learning score (docs/clone-agent/20-learning.md) : 1 % à la naissance, un plafond jamais atteint,
// une érosion lente et plafonnée ; les séances, les comptes en direct et les signaux de l'écran (avec accord exprès).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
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
  faitsDeduits: n,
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

describe("le mode Learning", () => {
  it("éteint à la naissance, 1 %, et les séances fermées tant qu'il n'est pas allumé", async () => {
    const { jeton } = await inscrire("learning1@exemple.fr");
    const e = (await appel("/apprentissage", jeton)).corps;
    expect(e).toMatchObject({ actif: false, score: 1, depart: 1, plafond: 99, erosion: 0, joursApprentissage: 0, prochainPas: { geste: "activer" } });
    expect(e.dimensions.map((d: any) => d.cle)).toEqual(["ecriture", "decisions", "connaissances", "habitudes", "fidelite"]);
    expect((await appel("/apprentissage/seance", jeton)).statut).toBe(400);
    expect((await appel("/apprentissage", jeton, { actif: "oui" }, "PUT")).statut).toBe(400);
    expect((await appel("/apprentissage", jeton, { canaux: { tout: true } }, "PUT")).statut).toBe(400);
  });

  it("une séance : des questions variées, chaque réponse apprise, chiffrée, et le score qui monte", async () => {
    const { jeton, titulaire } = await inscrire("learning2@exemple.fr");
    const allume = (await appel("/apprentissage", jeton, { actif: true }, "PUT")).corps;
    expect(allume).toMatchObject({ actif: true, canaux: { seances: true, comptes: true, ecran: false }, prochainPas: { geste: "seance" } });
    expect(allume.depuis).toBeTruthy();
    const { questions, restantes } = (await appel("/apprentissage/seance", jeton)).corps;
    expect(restantes).toBe(40);
    expect(questions).toHaveLength(5);
    // Jamais cinq questions du même genre : les quatre dimensions des séances y passent.
    expect(new Set(questions.map((q: any) => q.dimension)).size).toBe(4);

    const ecriture = questions.find((q: any) => q.dimension === "ecriture");
    const r = (await appel("/apprentissage/seance", jeton, { id: ecriture.id, reponse: "Bonjour Marc, avec plaisir, je vous envoie le devis demain. Belle journée, Camille" })).corps;
    expect(r.apres).toBeGreaterThan(r.avant);
    const decision = questions.find((q: any) => q.dimension === "decisions");
    await appel("/apprentissage/seance", jeton, { id: decision.id, reponse: "Je la supprime sans la lire." });
    const habitude = questions.find((q: any) => q.dimension === "habitudes");
    await appel("/apprentissage/seance", jeton, { id: habitude.id, reponse: "De 8 h 30 à 18 h." });

    await dans(titulaire, async (m) => {
      const ex = m.sql("SELECT contexte, texte_c, source FROM exemples")[0];
      expect(ex.source).toBe("seance");
      expect(ex.texte_c).not.toContain("Marc");
      expect(await m.d(ex.texte_c, "exemples:texte")).toContain("Bonjour Marc");
      const d = m.sql("SELECT source, vu, certitude, choix_c FROM decisions")[0];
      expect(d).toMatchObject({ source: "seance", vu: 2, certitude: 1 });
      expect(await m.d(d.choix_c, "decisions:choix")).toBe("Je la supprime sans la lire.");
      expect(m.sql("SELECT source, confirme FROM faits")).toEqual([{ source: "seance_habitude", confirme: 1 }]);
    });
    const e = (await appel("/apprentissage", jeton)).corps;
    expect(e).toMatchObject({ joursApprentissage: 1, joursSansApprendre: 0, seances: { repondues: 3, total: 40, restantes: 37 } });
    expect(e.score).toBeGreaterThan(1);
    expect(e.historique.at(-1).score).toBe(e.score);

    // Répondue deux fois, inconnue, vide, ou avec un secret : refusée, rien n'est gardé.
    expect((await appel("/apprentissage/seance", jeton, { id: ecriture.id, reponse: "Encore" })).statut).toBe(400);
    expect((await appel("/apprentissage/seance", jeton, { id: "z9", reponse: "Rien" })).statut).toBe(400);
    const autre = questions.find((q: any) => q.dimension === "connaissances");
    expect((await appel("/apprentissage/seance", jeton, { id: autre.id, reponse: "Mon mot de passe : Lyon2024!" })).statut).toBe(400);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM faits")[0].n)).toBe(1);

    // Passée, elle revient en dernier.
    expect((await appel("/apprentissage/seance", jeton, { id: autre.id, passer: true })).corps.apres).toBe(e.score);
    const suite = (await appel("/apprentissage/seance", jeton)).corps.questions.map((q: any) => q.id);
    expect(suite).not.toContain(autre.id);
  });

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

    expect((await appel("/apprentissage/ecran/oublier", jeton, {})).corps).toEqual({ oublie: true });
    await dans(titulaire, async (m) => {
      expect(m.sql("SELECT COUNT(*) AS n FROM faits")[0].n).toBe(0);
      expect(m.reglage("habitudes_c")).toBeNull();
    });
    // Le canal éteint retire l'accord : le rallumer le redemande.
    await appel("/apprentissage", jeton, { canaux: { ecran: false } }, "PUT");
    expect((await appel("/apprentissage", jeton)).corps.accordEcran).toBeNull();
    expect((await appel("/apprentissage", jeton, { canaux: { ecran: true } }, "PUT")).statut).toBe(400);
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

  it("l'érosion se voit, hors du mode on n'accumule pas de jours, et le relevé n'a que des nombres", async () => {
    const { jeton, titulaire } = await inscrire("learning5@exemple.fr");
    await appel("/apprentissage", jeton, { actif: true }, "PUT");
    const { questions } = (await appel("/apprentissage/seance", jeton)).corps;
    for (const q of questions) await appel("/apprentissage/seance", jeton, { id: q.id, reponse: "Une réponse sincère et assez longue." });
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
