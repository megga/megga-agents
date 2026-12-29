// Ce qu'un agent sait faire, à l'écran (docs/clone-agent/30-workflows-a-l-ecran.md) : GET /agents/:id/workflows rend la liste de son
// lanceur, avec le prix de chacun, sans rien d'impossible ; et GET /a-valider dit quelles cartes viennent d'un même lancement
// et peuvent partir ensemble (POST /a-valider/workflow), jamais une que ce geste écarterait.

import { describe, expect, it } from "vitest";
import { litUneApplication, nomDuWorkflow, redactionsDe, toutesLesEtapes, WORKFLOWS } from "../commun/workflows";
import { gesteDe } from "../commun/gestes";
import { POIDS } from "../commun/offres";
import { appel, dans, inscrire, type Json } from "./c3-outils";

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const lire = async (jeton: string, id: number) => await appel(`/agents/${id}/workflows`, jeton);
const parNom = (l: Json[]) => new Map(l.map((x) => [x.nom as string, x]));
const sansApplication = (g: ReturnType<typeof WORKFLOWS.offerts>[number]) => !toutesLesEtapes(g).some((s) => s.type === "tool" && gesteDe(s.toolId));

describe("GET /agents/:id/workflows", () => {
  it("le clone : tous ceux qui ne demandent aucune application, avec leur prix ; ce qui ne peut pas se connecter n'y est pas", async () => {
    const { jeton } = await inscrire("savoir-clone@exemple.fr");
    const { statut, corps } = await lire(jeton, 1);
    expect(statut).toBe(200);
    const l = parNom(corps as Json[]);
    // Un nom une seule fois : un workflow partagé n'y est pas par spécialiste.
    expect(l.size).toBe((corps as Json[]).length);
    const libres = WORKFLOWS.offerts().filter(sansApplication);
    expect(libres.length).toBeGreaterThanOrEqual(9);
    for (const g of libres) expect(l.get(nomDuWorkflow(g)), g.id).toMatchObject({ credits: POIDS.tache + redactionsDe(g) * POIDS.style, manque: [] });
    // Les autres y sont seulement avec la famille à connecter.
    const noms = new Set(libres.map(nomDuWorkflow));
    for (const x of corps as Json[]) if (!noms.has(x.nom)) expect(x.manque.length, x.nom).toBeGreaterThan(0);
    expect(l.get("relance-facture")).toEqual({ nom: "relance-facture", credits: 3, variable: false, manque: [] });
    // Une boucle qui rédige : le prix annoncé est un plafond.
    const boucle = WORKFLOWS.offerts().find((g) => g.graph.some((e) => e.type === "foreach" && e.steps.some((s) => s.type === "agent")) && l.has(nomDuWorkflow(g)));
    if (boucle) expect(l.get(nomDuWorkflow(boucle))!.variable).toBe(true);
  });

  it("un agent : ceux de son spécialiste, dans ses droits ; une spécialité libre, aucun ; un agent absent, 404", async () => {
    const { jeton } = await inscrire("savoir-agent@exemple.fr");
    const comptable = "finance-bookkeeper-controller";
    const creer = async (corps: Json) => (await appel("/agents", jeton, corps)).corps.id as number;
    const lecture = await creer({ prenom: "Margaux", specialite: { catalogue: comptable } });
    // Sa liste par défaut ne fait que lire : rien qui envoie.
    for (const x of (await lire(jeton, lecture)).corps as Json[]) {
      const g = WORKFLOWS.offerts(comptable).find((y) => nomDuWorkflow(y) === x.nom)!;
      expect(toutesLesEtapes(g).some((s) => s.type === "tool" && s.toolId === "clone_envoyer_mail"), x.nom).toBe(false);
    }
    const complet = await creer({ prenom: "Paul", specialite: { catalogue: comptable }, outils: ["chercher_mails", "voir_agenda", "envoyer_mail", "creer_evenement"] });
    const noms = ((await lire(jeton, complet)).corps as Json[]).map((x) => x.nom);
    expect(noms).toContain("relance-facture");
    const siens = new Set(WORKFLOWS.offerts(comptable).map(nomDuWorkflow));
    expect(noms.filter((n) => !siens.has(n))).toEqual([]);
    const libre = await creer({ prenom: "Léa", specialite: { libre: "Assistante" } });
    expect((await lire(jeton, libre)).corps).toEqual([]);
    expect((await lire(jeton, 999)).statut).toBe(404);
  });

  it("une application branchée : son geste est prêt ; en niveau Strict, plus rien qui passe par une application", async () => {
    const { jeton } = await inscrire("savoir-strict@exemple.fr");
    // Le serveur de notes d'essai sert « chercher » de la famille documents_notes (commun/gestes).
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    expect(parNom((await lire(jeton, 1)).corps as Json[]).get("retrouver-document")).toMatchObject({ manque: [] });
    expect((await appel("/confidentialite", jeton, { niveau: "strict" })).statut).toBe(200);
    const noms = ((await lire(jeton, 1)).corps as Json[]).map((x) => x.nom).sort();
    expect(noms).toEqual(WORKFLOWS.offerts().filter(sansApplication).map(nomDuWorkflow).sort());
  });
});

describe("les cartes d'un même lancement (GET /a-valider)", () => {
  const LIVRE = WORKFLOWS.offerts().find((g) => !litUneApplication(g))!;
  const LIT = WORKFLOWS.offerts().find((g) => litUneApplication(g))!;
  const lancer = async (titulaire: string, g: { id: string }, agent = 1) => {
    const id = crypto.randomUUID();
    await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace, agent) VALUES (?, 'mission', 'standard', 'en_cours', 0, ?, ?, ?)", id, Date.now(), id, agent);
    await lignes(titulaire, "INSERT INTO workflows (id, workflow, etape, etat, etat_c, cree_le, maj_le) VALUES (?, ?, 0, 'en_cours', '', ?, ?)", id, g.id, Date.now(), Date.now());
    return id;
  };
  const proposer = (titulaire: string, tache: string, o: { genre?: string; motif?: string; raison?: string; pieces?: number[] } = {}) =>
    dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES (?, 'mails', ?, 'envoyer_mail', ?, ?, ?, ?, ?)",
        tache, o.genre ?? "envoyer", await m.c(JSON.stringify({ a: "julie@exemple.fr", sujet: "Rappel", corps: "Bonjour", ...(o.pieces ? { pieces: o.pieces } : {}) }), "a_valider:entree"),
        o.raison ?? "essai", Date.now(), Date.now() + 3_600_000, o.motif ?? "contenu",
      );
      return m.dernier();
    });

  /** Un titulaire inscrit, Julie confirmée dans son portrait : sans cela, chaque mail irait à une inconnue. */
  const avecJulie = async (courriel: string) => {
    const r = await inscrire(courriel);
    await dans(r.titulaire, async (m) => {
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)", await m.c("Julie", "personnes:nom"), await m.c("julie@exemple.fr", "personnes:courriel"), Date.now());
    });
    return r;
  };

  it("le lancement n'est dit que sur les cartes que le geste groupé laisserait partir", async () => {
    const { jeton, titulaire } = await avecJulie("savoir-cartes@exemple.fr");
    const w = await lancer(titulaire, LIVRE);
    const a = await proposer(titulaire, w);
    const b = await proposer(titulaire, w);
    const engage = await proposer(titulaire, w, { genre: "engager" });
    const inconnu = await proposer(titulaire, w, { motif: "inconnu" });
    const pieces = await proposer(titulaire, w, { pieces: [1] });
    const lu = await proposer(titulaire, await lancer(titulaire, LIT));
    const hors = await proposer(titulaire, crypto.randomUUID());
    const vues = new Map(((await appel("/a-valider", jeton)).corps as Json[]).map((v) => [v.id, v.lancement]));
    const attendu = { id: w, nom: nomDuWorkflow(LIVRE) };
    expect([vues.get(a), vues.get(b)]).toEqual([attendu, attendu]);
    for (const x of [engage, inconnu, pieces, lu, hors]) expect(vues.get(x), String(x)).toBeNull();
  });

  it("jamais pour un destinataire hors du portrait, même sous un autre motif", async () => {
    const { jeton, titulaire } = await inscrire("savoir-hors-portrait@exemple.fr");
    const x = await proposer(titulaire, await lancer(titulaire, LIVRE));
    expect(((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === x)!.lancement).toBeNull();
  });

  it("jamais pour un domaine passé en observation depuis, ni quand le clone est en pause ; le geste les écarte aussi", async () => {
    const { jeton, titulaire } = await avecJulie("savoir-revu@exemple.fr");
    const w = await lancer(titulaire, LIVRE);
    const x = await proposer(titulaire, w);
    const vue = async () => ((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === x)!.lancement;
    expect(await vue()).not.toBeNull();
    await appel("/pause", jeton, { pause: true });
    expect(await vue()).toBeNull();
    await appel("/pause", jeton, { pause: false });
    expect(await vue()).not.toBeNull();
    await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "observer" }, "PUT");
    expect(await vue()).toBeNull();
    expect((await appel("/a-valider/workflow", jeton, { workflow: w, ids: [x] })).corps).toMatchObject({ valides: [], ecartes: [x] });
  });

  it("jamais pour un agent en pause", async () => {
    const { jeton, titulaire } = await avecJulie("savoir-pause@exemple.fr");
    const agent = (await appel("/agents", jeton, { prenom: "Margaux", specialite: { libre: "Assistante" } })).corps.id as number;
    const x = await proposer(titulaire, await lancer(titulaire, LIVRE, agent));
    const vue = async () => ((await appel("/a-valider", jeton)).corps as Json[]).find((v) => v.id === x)!.lancement;
    expect(await vue()).not.toBeNull();
    await appel(`/agents/${agent}/etat`, jeton, { pause: true }, "PUT");
    expect(await vue()).toBeNull();
  });
});
