import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireEtat, POST as oublier, PUT as regler } from "@/app/api/clone/apprentissage/route";
import { GET as lireQuestions, POST as repondre } from "@/app/api/clone/apprentissage/questions/route";
import { POST as jeu } from "@/app/api/clone/jeu/route";
import { oublierSessions } from "@/lib/clone";
import { courbe, ecart, etatApprentissage, fine, fr, questionsPossibles, questionsSeance, signe } from "@/lib/clone-apprentissage";
import { TC } from "@/lib/textes-clone";

// Apprendre (docs/clone-agent/20-learning.md) : l'état du mode Learning relu champ par champ, les interrupteurs, l'oubli de
// l'écran, les questions d'une séance, et la remarque d'après le verdict du jeu. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown, reponses: {} as Record<string, unknown> };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  porte.reponses = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponses[u.pathname] ?? porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lu = (chemin: string) => new Request(`https://app.megga.ai${chemin}`);
const envoi = (methode: string, chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: methode, headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

/** Un état de la porte tel que le clone le rend (GET /apprentissage), avec des champs en trop. */
const ETAT = {
  actif: true,
  canaux: { comptes: true, ecran: false },
  accordEcran: null,
  ecranObserve: false,
  score: 45.7,
  erosion: 0,
  tendance: 3.1,
  dimensions: [
    { cle: "ecriture", valeur: 68 },
    { cle: "decisions", valeur: 76 },
    { cle: "connaissances", valeur: 77 },
    { cle: "habitudes", valeur: 84 },
    { cle: "fidelite", valeur: 31 },
    { cle: "piratage", valeur: 100 },
  ],
  joursApprentissage: 22,
  prochainPas: { dimension: "fidelite", geste: "jeu" },
  questions: { repondues: 9, ouvertes: 140, aujourdhui: 12, parJour: 15 },
  jeu: { boite: true, restantes: 3, parJour: 3 },
  direct: null,
  historique: [{ jour: "2026-11-26", score: 44 }, { jour: "2026-11-27", score: 45.7 }],
  secret: "jamais",
};

describe("l'état du mode Learning, à l'écran", () => {
  it("est relu champ par champ, et rien d'autre n'arrive au navigateur", () => {
    const e = etatApprentissage(ETAT)!;
    expect(e).toEqual({
      actif: true,
      canaux: { comptes: true, ecran: false },
      ecranObserve: false,
      score: 45.7,
      erosion: 0,
      tendance: 3.1,
      dimensions: { ecriture: 68, decisions: 76, connaissances: 77, habitudes: 84, fidelite: 31 },
      joursApprentissage: 22,
      prochainPas: { dimension: "fidelite", geste: "jeu" },
      questions: { ouvertes: 140, aujourdhui: 12, parJour: 15 },
      jeu: { boite: true, restantes: 3, parJour: 3 },
      historique: [44, 45.7],
    });
    // Un geste inconnu devient les questions ; sans score lisible, pas d'état.
    expect(etatApprentissage({ ...ETAT, prochainPas: { dimension: "x", geste: "pirater" } })!.prochainPas).toEqual({ dimension: "ecriture", geste: "questions" });
    expect(etatApprentissage({ score: "45" })).toBeNull();
    expect(etatApprentissage(null)).toBeNull();
    // Trois questions restent aujourd'hui (15 au plus), cinq au plus par séance.
    expect(questionsPossibles(e)).toBe(3);
    expect(questionsPossibles({ ...e, questions: { ouvertes: 140, aujourdhui: 0, parJour: 15 } })).toBe(5);
    expect(questionsPossibles({ ...e, questions: { ouvertes: 2, aujourdhui: 0, parJour: 15 } })).toBe(2);
  });

  it("montre les nombres à la française, la courbe et les espaces insécables", () => {
    expect(fr(45.7)).toBe("45,7");
    expect(fr(46, true)).toBe("46");
    expect(fr(46, false)).toBe("46,0");
    expect(signe(0.8)).toBe("+0,8");
    expect(signe(-0.3)).toBe("−0,3");
    expect(ecart(45.66, 46.1)).toBe(0.4);
    expect(fine("Qui a écrit ça ? « Point atelier »")).toBe("Qui a écrit ça ? « Point atelier »");
    expect(courbe([12])).toEqual({ trait: "", aire: "" });
    const c = courbe([0, 10]);
    expect(c.trait).toBe("M0.0 96.0 L300.0 14.2");
    expect(c.aire).toBe("M0.0 96.0 L300.0 14.2 L300 96 L0 96 Z");
  });
});

describe("les routes d'Apprendre", () => {
  it("l'état, au titulaire seul", async () => {
    etat.titulaire = null;
    expect((await lireEtat(lu("/api/clone/apprentissage"))).status).toBe(401);
    etat.titulaire = "t_essai";
    porte.reponse = ETAT;
    const r = await (await lireEtat(lu("/api/clone/apprentissage"))).json();
    expect(r.score).toBe(45.7);
    expect(r).not.toHaveProperty("secret");
    porte.reponse = { erreur: "x" };
    expect((await lireEtat(lu("/api/clone/apprentissage"))).status).toBe(503);
  });

  it("les interrupteurs s'appliquent dès le geste ; allumer l'écran porte l'accord ; rien d'autre ne passe", async () => {
    expect((await regler(envoi("PUT", "/api/clone/apprentissage", { actif: true }, "https://pirate.example"))).status).toBe(403);
    porte.reponse = ETAT;
    expect((await regler(envoi("PUT", "/api/clone/apprentissage", { actif: false }))).status).toBe(200);
    await regler(envoi("PUT", "/api/clone/apprentissage", { canaux: { ecran: true } }));
    await regler(envoi("PUT", "/api/clone/apprentissage", { canaux: { comptes: false } }));
    expect(porte.appels.map((a) => [a.methode, a.chemin, a.corps])).toEqual([
      ["PUT", "/apprentissage", { actif: false }],
      ["PUT", "/apprentissage", { canaux: { ecran: true }, accordEcran: true }],
      ["PUT", "/apprentissage", { canaux: { comptes: false } }],
    ]);
    for (const c of [{ actif: "oui" }, { canaux: { seances: true } }, { canaux: { ecran: "oui" } }, { canaux: [true] }, null])
      expect((await regler(envoi("PUT", "/api/clone/apprentissage", c))).status).toBe(400);
  });

  it("oublier ce que l'écran a appris, puis l'état relu", async () => {
    expect((await oublier(envoi("POST", "/api/clone/apprentissage", { geste: "tout-effacer" }))).status).toBe(400);
    porte.reponses = { "/apprentissage/ecran/oublier": { oublie: true }, "/apprentissage": { ...ETAT, ecranObserve: false } };
    const r = await (await oublier(envoi("POST", "/api/clone/apprentissage", { geste: "oublier-ecran" }))).json();
    expect(r.ecranObserve).toBe(false);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/apprentissage/ecran/oublier", "/apprentissage"]);
  });

  it("les questions d'une séance : lues champ par champ ; répondre, passer, garder ; les refus dits en clair", async () => {
    porte.reponse = {
      questions: [
        { id: "m:s1:2026-11-23", dimension: "connaissances", origine: "moment", texte: "Qu'est-ce qui vous occupe ?", minimum: 2, stockage: { genre: "fait" } },
        { id: "c1", dimension: "connaissances", origine: "rappel", texte: "Il y a quelques mois…", minimum: 2, ancienne: "Graphiste" },
        { id: 3, texte: "sans identifiant lisible" },
      ],
      aujourdhui: 0,
    };
    expect((await (await lireQuestions(lu("/api/clone/apprentissage/questions"))).json()).questions).toEqual([
      { id: "m:s1:2026-11-23", dimension: "connaissances", origine: "moment", texte: "Qu'est-ce qui vous occupe ?", minimum: 2 },
      { id: "c1", dimension: "connaissances", origine: "rappel", texte: "Il y a quelques mois…", minimum: 2, ancienne: "Graphiste" },
    ]);
    expect(questionsSeance({ questions: [{ id: "x".repeat(41), texte: "t" }] })).toEqual([]);
    porte.appels.length = 0;
    porte.reponse = { avant: 45.7, apres: 45.9, x: 1 };
    expect(await (await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c5", reponse: "  Le catalogue de Julie.  " }))).json()).toEqual({ avant: 45.7, apres: 45.9 });
    await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c5", passer: true }));
    await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c1", garder: true }));
    expect(porte.appels.map((a) => a.corps)).toEqual([{ id: "c5", reponse: "Le catalogue de Julie." }, { id: "c5", passer: true }, { id: "c1", garder: true }]);
    for (const c of [{ id: "", reponse: "x" }, { id: "c5" }, { id: "c5", reponse: "   " }, { id: "c5", reponse: "x".repeat(1001) }, { id: 5, reponse: "x" }])
      expect((await repondre(envoi("POST", "/api/clone/apprentissage/questions", c))).status).toBe(400);
    porte.statut = 400;
    porte.reponse = { erreur: "réponse refusée : elle contient un mot de passe, un code ou une clé" };
    expect(await (await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c5", reponse: "mdp : soleil42" }))).json()).toEqual({ erreur: TC.apprendre.refusSecret });
    porte.reponse = { erreur: "plafond de questions du jour atteint : revenez demain" };
    expect(await (await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c6", reponse: "Oui." }))).json()).toEqual({ erreur: TC.apprendre.plafondJour });
    porte.reponse = { erreur: "question inconnue" };
    expect((await repondre(envoi("POST", "/api/clone/apprentissage/questions", { id: "c5", reponse: "Oui." }))).status).toBe(409);
  });

  it("ce qui cloche dans l'autre, après le verdict : une remarque, une fois", async () => {
    porte.reponse = { retenue: true, x: 1 };
    expect(await (await jeu(envoi("POST", "/api/clone/jeu", { geste: "remarque", tour: 7, remarque: "  Trop long.  " }))).json()).toEqual({ retenue: true });
    expect(porte.appels.map((a) => [a.chemin, a.corps])).toEqual([["/jeu/remarque", { tour: 7, remarque: "Trop long." }]]);
    for (const c of [{ geste: "remarque", tour: 0, remarque: "x" }, { geste: "remarque", tour: 7, remarque: "  " }, { geste: "remarque", tour: 7 }])
      expect((await jeu(envoi("POST", "/api/clone/jeu", c))).status).toBe(400);
    porte.statut = 400;
    porte.reponse = { erreur: "tour introuvable" };
    expect((await jeu(envoi("POST", "/api/clone/jeu", { geste: "remarque", tour: 7, remarque: "Encore." }))).status).toBe(409);
    porte.reponse = { erreur: "valeur invalide : un secret n'est jamais retenu" };
    expect(await (await jeu(envoi("POST", "/api/clone/jeu", { geste: "remarque", tour: 7, remarque: "mdp" }))).json()).toEqual({ erreur: TC.erreurSecret });
  });
});
