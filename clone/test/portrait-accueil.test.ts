// Le Portrait de l'onboarding K (écran 7, lot O5b) par la porte : POST et GET /accueil/portrait, la correction, le calcul en
// échéance, face au faux fournisseur (test/faux-modeles.js, portraitFaux). Les deux livrables d'un compte puis le plafond ;
// une panne qui ne consomme rien ; la même clé sans aucun appel ; un compte sans abonnement ; les bornes vues par le
// fournisseur (gratuit, sans montée, sortie bornée) ; ni métier ni adresse dans les journaux ; le coût au relevé ; puis
// « Continuer » : une clé périmée, un rang ou un spécialiste hors de la liste refusés, les agents et les missions créés.

import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import porte from "../src/index";
import { instanceDe } from "../src/porte/instances";
import { empreinteAdressePortrait, reserverLivrable } from "../src/porte/quota-portrait";
import * as calcul from "../src/titulaire/portrait/calcul";
import { NOM_LIVRABLE, PRENOM, PRENOMS_DE_REPLI, prenomAgent } from "../src/titulaire/onboarding";
import noms from "../commun/specialistes-fr.json";
import { SORTIE_LECTURE, SORTIE_LIVRABLE } from "../src/titulaire/portrait/consignes";

type Json = Record<string, any>;
let ip = 0;
/** Une adresse neuve par essai : les livrables d'une adresse (6 par jour) ne se mêlent pas d'un essai à l'autre. */
const nouvelleAdresse = () => `203.0.113.${++ip}`;

async function appel(chemin: string, jeton: string, adresse: string, corps?: unknown) {
  const r = await porte.fetch(
    new Request(`https://clone.megga.ai${chemin}`, {
      method: corps === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}`, "cf-connecting-ip": adresse },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    }),
    env,
  );
  const texte = await r.text();
  return { statut: r.status, corps: (texte ? JSON.parse(texte) : {}) as Json };
}

let n = 0;
async function inscrire() {
  const r = await porte.fetch(
    new Request("https://clone.megga.ai/inscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ courriel: `portrait${++n}-${Date.now()}@exemple.fr`, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } }),
    }),
    env,
  );
  expect(r.status).toBe(201);
  return (await r.json()) as { titulaire: string; jeton: string };
}

type M = { sql(q: string, ...p: unknown[]): any[]; c(t: string, ou: string): Promise<string>; d(t: string, ou: string): Promise<string>; poser(c: string, v: unknown): void; reglage(c: string): string | null };
const dans = async <T>(titulaire: string, f: (m: M) => Promise<T>) => runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: M }).m));
/** Les échéances du Portrait jouées par l'alarme, sans attendre leur heure (le secours compris). */
async function calculer(titulaire: string) {
  const stub = await instanceDe(env, titulaire, "europe");
  for (let i = 0; i < 6; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'portrait'");
      return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'portrait'")[0].n as number;
    });
    if (!reste) return;
    await runDurableObjectAlarm(stub);
  }
}
const compteur = (titulaire: string, nom: string) => dans(titulaire, async (m) => Number(m.sql("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = ?", nom)[0].n));
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string; corps: string }[];
/** Les appels du Portrait partis aux modèles (Claude ou maison), leur chemin et le corps lu ; le détecteur de noms n'en est pas. */
const departsPortrait = async () =>
  (await journal())
    .filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"))
    .map((x) => ({ chemin: x.chemin, corps: JSON.parse(x.corps) as Json }))
    .filter(({ corps: c }) => /You help a small business owner|You write a short example of a document/.test(JSON.stringify(c.system ?? c.messages?.[0]?.content ?? "")));
const appelsPortrait = async () => (await departsPortrait()).map((x) => x.corps);
const reservations = (titulaire: string) =>
  env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM portraits WHERE titulaire = ?").bind(titulaire).first<number>("n");

const METIER = "Graphiste indépendante à Lausanne, je fais des logos et des affiches.";

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});
afterEach(() => vi.restoreAllMocks());

describe("le calcul", () => {
  it("part en tâche (202), se suit par GET, puis rend l'équipe, les tâches et le livrable ; le fournisseur voit les bornes", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const gratuits = env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName("anthropic:gratuit"));
    const maisonGratuits = env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName("maison:gratuit"));
    const avant = (await gratuits.etat()).depense + (await maisonGratuits.etat()).depense;
    const journaux: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...x: unknown[]) => void journaux.push(x.map(String).join(" ")));

    const x = await appel("/accueil/portrait", t.jeton, adresse, { travail: METIER, outils: ["notion"] });
    expect(x.statut).toBe(202);
    expect(x.corps.cle).toMatch(/^p2_[0-9a-f]{64}$/);
    expect(x.corps.etapes).toEqual([
      { cle: "analyse", etat: "en_cours" },
      { cle: "equipe", etat: "attente" },
      { cle: "livrable", etat: "attente" },
    ]);
    expect(await reservations(t.titulaire)).toBe(1);

    await calculer(t.titulaire);
    const g = await appel("/accueil/portrait", t.jeton, adresse);
    expect(g.statut).toBe(200);
    expect(g.corps).toMatchObject({
      cle: x.corps.cle,
      etapes: [
        { cle: "analyse", etat: "fait" },
        { cle: "equipe", etat: "fait" },
        { cle: "livrable", etat: "fait" },
      ],
      taches: [
        { rang: 0, texte: "Relancer les factures en retard" },
        { rang: 1, texte: "Trier les demandes reçues" },
      ],
      livrable: { etat: "fait", texte: expect.stringContaining("Devis pour Atelier Exemple") },
      restantes: 1,
    });

    // Le fournisseur : deux appels (la lecture, le livrable), au palier léger, bornés en sortie ; payés par la part des gratuits.
    const appels = await appelsPortrait();
    expect(appels.map((c) => c.max_tokens)).toEqual([SORTIE_LECTURE, SORTIE_LIVRABLE]);
    for (const c of appels) expect(String(c.model)).not.toMatch(/sonnet|opus/);
    expect((await gratuits.etat()).depense + (await maisonGratuits.etat()).depense).toBeGreaterThan(avant);

    // Le coût au relevé de l'instance, jamais dans la dépense du jour.
    expect(await compteur(t.titulaire, "portrait_cout_micro")).toBeGreaterThan(0);
    expect(await compteur(t.titulaire, "portrait_lectures")).toBe(1);
    expect(await dans(t.titulaire, async (m) => m.reglage("depense_jour"))).toBeNull();

    // Ni le métier ni l'adresse dans les journaux.
    const tout = journaux.join("\n");
    expect(tout).toContain('"portrait"');
    expect(tout).not.toContain("Graphiste");
    expect(tout).not.toContain("Lausanne");
    expect(tout).not.toContain(adresse);
  });

  it("le livrable suit la route de la lecture ; pour un métier de la santé, les deux restent au modèle maison", async () => {
    for (const [travail, chemin] of [
      [METIER, /^\/v1\/messages$/],
      ["Dentiste à Sion.", /\/chat\/completions$/],
    ] as const) {
      await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
      const t = await inscrire();
      await appel("/accueil/portrait", t.jeton, nouvelleAdresse(), { travail, outils: [] });
      await calculer(t.titulaire);
      const partis = (await departsPortrait()).map((x) => x.chemin);
      expect(partis).toEqual([expect.stringMatching(chemin), expect.stringMatching(chemin)]);
    }
  });

  it("la même clé : rien n'est recalculé ni compté ; le Portrait gardé est chiffré", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await appel("/accueil/portrait", t.jeton, adresse, { travail: METIER, outils: [] });
    await calculer(t.titulaire);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const cout = await compteur(t.titulaire, "portrait_cout_micro");
    // Des espaces en plus, les mêmes outils dans un autre ordre : la même clé.
    const x = await appel("/accueil/portrait", t.jeton, adresse, { travail: `  ${METIER.replace(" ", "   ")} `, outils: [] });
    expect(x.statut).toBe(200);
    expect(x.corps.livrable.etat).toBe("fait");
    expect(await appelsPortrait()).toEqual([]);
    expect(await compteur(t.titulaire, "portrait_cout_micro")).toBe(cout);
    expect(await reservations(t.titulaire)).toBe(1);
    const brut = await dans(t.titulaire, async (m) => m.reglage("portrait_c") ?? "");
    expect(brut).not.toContain("Graphiste");
  });

  it("deux livrables par compte, puis le plafond : le Portrait se fait sans livrable", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    for (const [i, metier] of ["Boulanger à Genève.", "Boulanger et pâtissier à Genève.", "Boulanger, pâtissier et traiteur à Genève."].entries()) {
      const x = await appel("/accueil/portrait", t.jeton, adresse, { travail: metier, outils: [] });
      expect(x.statut).toBe(202);
      await calculer(t.titulaire);
      const g = (await appel("/accueil/portrait", t.jeton, adresse)).corps;
      expect(g.livrable.etat).toBe(i < 2 ? "fait" : "plafond");
      expect(g.restantes).toBe(i < 1 ? 1 : 0);
      expect(g.etapes.at(-1)).toEqual({ cle: "livrable", etat: "fait" });
    }
    expect(await reservations(t.titulaire)).toBe(2);
    expect(await compteur(t.titulaire, "portrait_livrables")).toBe(2);
  });

  it("une panne du fournisseur ne consomme rien : ni lecture, ni coût, ni livrable", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await appel("/accueil/portrait", t.jeton, adresse, { travail: "PORTRAIT-PANNE Menuisier à Sion.", outils: [] });
    await calculer(t.titulaire);
    const g = (await appel("/accueil/portrait", t.jeton, adresse)).corps;
    expect(g.etapes.map((e: Json) => e.etat)).toEqual(["fait", "echec", "echec"]);
    expect(g.livrable.etat).toBe("echec");
    expect(g.restantes).toBe(2);
    expect(await compteur(t.titulaire, "portrait_lectures")).toBe(0);
    expect(await compteur(t.titulaire, "portrait_livrables")).toBe(0);
    expect(await reservations(t.titulaire)).toBe(0);
  });

  it("« Réessayer » sur un livrable en échec : la seule étape du livrable relancée, une réservation de plus, puis le livrable", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const corps = { travail: "Ébéniste à Delémont.", outils: [] };
    await env.FAUX.fetch("https://x/__portrait", { method: "POST", body: JSON.stringify({ panne: true }) });
    try {
      expect((await appel("/accueil/portrait", t.jeton, adresse, corps)).statut).toBe(202);
      await calculer(t.titulaire);
    } finally {
      await env.FAUX.fetch("https://x/__portrait", { method: "POST", body: JSON.stringify({ panne: false }) });
    }
    const echec = (await appel("/accueil/portrait", t.jeton, adresse)).corps;
    expect(echec.etapes.map((e: Json) => e.etat)).toEqual(["fait", "fait", "echec"]);
    expect(echec.livrable.etat).toBe("echec");
    // La panne n'a rien pris : la réservation est rendue.
    expect(await reservations(t.titulaire)).toBe(0);
    const lectures = await compteur(t.titulaire, "portrait_lectures");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

    const x = await appel("/accueil/portrait", t.jeton, adresse, corps);
    expect(x.statut).toBe(202);
    expect(x.corps.cle).toBe(echec.cle);
    expect(x.corps.etapes.map((e: Json) => e.etat)).toEqual(["fait", "fait", "en_cours"]);
    expect(x.corps.taches).toEqual(echec.taches);
    expect(await reservations(t.titulaire)).toBe(1);
    await calculer(t.titulaire);
    const g = (await appel("/accueil/portrait", t.jeton, adresse)).corps;
    expect(g.livrable).toMatchObject({ etat: "fait", texte: expect.stringContaining("Devis") });
    expect(g.restantes).toBe(1);
    // La seule étape du livrable : aucune lecture de plus, un seul appel, celui du livrable.
    expect(await compteur(t.titulaire, "portrait_lectures")).toBe(lectures);
    expect((await appelsPortrait()).map((c) => c.max_tokens)).toEqual([SORTIE_LIVRABLE]);
  });

  it("« Réessayer » quand plus rien ne reste au compte : plafond, en 200, sans appel", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const corps = { travail: "Vitrailliste à Romont.", outils: [] };
    await env.FAUX.fetch("https://x/__portrait", { method: "POST", body: JSON.stringify({ panne: true }) });
    try {
      await appel("/accueil/portrait", t.jeton, adresse, corps);
      await calculer(t.titulaire);
    } finally {
      await env.FAUX.fetch("https://x/__portrait", { method: "POST", body: JSON.stringify({ panne: false }) });
    }
    expect((await appel("/accueil/portrait", t.jeton, adresse)).corps.livrable.etat).toBe("echec");
    // Les deux livrables du compte pris ailleurs (une autre adresse).
    const compte = (await env.ANNUAIRE.prepare("SELECT empreinte_courriel FROM titulaires WHERE id = ?").bind(t.titulaire).first<string>("empreinte_courriel"))!;
    for (let i = 0; i < 2; i++)
      expect(await reserverLivrable(env, { adresse: await empreinteAdressePortrait(env, nouvelleAdresse()), compte, maintenant: Date.now() })).toHaveProperty("id");
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });

    const x = await appel("/accueil/portrait", t.jeton, adresse, corps);
    expect(x.statut).toBe(200);
    expect(x.corps.livrable.etat).toBe("plafond");
    expect(x.corps.restantes).toBe(0);
    expect(x.corps.etapes.at(-1)).toEqual({ cle: "livrable", etat: "fait" });
    await calculer(t.titulaire);
    expect(await appelsPortrait()).toEqual([]);
    expect(await reservations(t.titulaire)).toBe(2);
  });

  it("écrans 3 et 4 passés : { vide: true }, rien de compté ; un métier vide et des outils : l'équipe des outils, sans étape", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    expect(await appel("/accueil/portrait", t.jeton, adresse, { travail: "", outils: [] })).toEqual({ statut: 200, corps: { vide: true } });
    expect(await appel("/accueil/portrait", t.jeton, adresse)).toMatchObject({ statut: 404, corps: { code: "aucun" } });
    const x = await appel("/accueil/portrait", t.jeton, adresse, { outils: ["hubspot", "notion"] });
    expect(x.statut).toBe(200);
    expect(x.corps).toMatchObject({ etapes: [], taches: [], livrable: { etat: "absent" } });
    expect(await appelsPortrait()).toEqual([]);
    expect(await reservations(t.titulaire)).toBe(0);
  });

  it("un compte sans abonnement (offre « aucune ») a son Portrait", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await dans(t.titulaire, async (m) => m.poser("offre", "aucune"));
    await env.ANNUAIRE.prepare("UPDATE titulaires SET offre = 'aucune' WHERE id = ?").bind(t.titulaire).run();
    expect((await appel("/accueil/portrait", t.jeton, adresse, { travail: "Coiffeuse à Neuchâtel.", outils: [] })).statut).toBe(202);
    await calculer(t.titulaire);
    expect((await appel("/accueil/portrait", t.jeton, adresse)).corps.livrable.etat).toBe("fait");
  });

  it("la correction : la dernière génération, puis plus rien ; refusée sans livrable", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    expect((await appel("/accueil/portrait/corriger", t.jeton, adresse, { correction: "Plus court." })).statut).toBe(409);
    await appel("/accueil/portrait", t.jeton, adresse, { travail: "Architecte à Fribourg.", outils: [] });
    await calculer(t.titulaire);
    const x = await appel("/accueil/portrait/corriger", t.jeton, adresse, { correction: "Plus court, avec le prix en euros." });
    expect(x.statut).toBe(202);
    await calculer(t.titulaire);
    const g = (await appel("/accueil/portrait", t.jeton, adresse)).corps;
    expect(g.livrable).toMatchObject({ etat: "fait", texte: expect.stringContaining("Devis corrigé") });
    expect(g.restantes).toBe(0);
    expect((await appel("/accueil/portrait/corriger", t.jeton, adresse, { correction: "Encore." })).statut).toBe(409);
    expect((await appel("/accueil/portrait/corriger", t.jeton, adresse, { correction: "x".repeat(501) })).statut).toBe(400);
  });

  it("coupé : aucun appel au modèle", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(t.titulaire).run();
    const x = await appel("/accueil/portrait", t.jeton, nouvelleAdresse(), { travail: METIER, outils: [] });
    expect(x).toMatchObject({ statut: 403, corps: { code: "coupe" } });
    expect(await appelsPortrait()).toEqual([]);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 0 WHERE id = ?").bind(t.titulaire).run();
  });
});

describe("« Continuer » avec le Portrait", () => {
  const K = { parcours: "k", clone: { mascotte: "Kumo" }, travail: "Photographe de mariage à Montreux.", outils: ["notion"], regles: [], passees: [] };

  /** Un Portrait gardé avec une équipe (les vecteurs du catalogue ne sont pas calculés dans les essais : aucun candidat). */
  async function garder(titulaire: string) {
    const cle = await calcul.cleDe("fr", K.travail, K.outils);
    await dans(titulaire, async (m) => {
      const langue = (m as unknown as { config(): { langue: string } }).config().langue;
      const g: calcul.Garde = {
        v: 1, cle: await calcul.cleDe(langue, K.travail, K.outils), travail: K.travail, outils: K.outils,
        etapes: { analyse: "fait", equipe: "fait", livrable: "fait" },
        candidats: [],
        equipe: [{ specialiste: "marketing-twitter-engager", tache: "Publier les photos de la semaine" }],
        taches: [
          { texte: "Relancer les factures en retard", domaine: "administratif", genre: "preparer" },
          { texte: "Trier les demandes reçues", domaine: "mails", genre: "lire" },
        ],
        livrable: { etat: "fait", texte: "Devis pour Atelier Exemple\n\nReportage d'une journée.", specialistes: ["marketing-twitter-engager"] },
        restantes: 1,
      };
      m.poser("portrait_c", await m.c(JSON.stringify(g), "reglages:portrait"));
    });
    return (await dans(titulaire, async (m) => JSON.parse(await m.d(m.reglage("portrait_c")!, "reglages:portrait")).cle as string)) ?? cle;
  }

  it("refuse une clé périmée (409), un rang ou un spécialiste hors de la liste (400)", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const cle = await garder(t.titulaire);
    const envoyer = (portrait: Json, plus: Json = {}) => appel("/accueil/reponses", t.jeton, adresse, { ...K, ...plus, portrait });
    expect(await envoyer({ cle: `p2_${"0".repeat(64)}`, specialistes: [], taches: [] })).toMatchObject({ statut: 409, corps: { code: "portrait_perime" } });
    // Le métier changé depuis le Portrait : la clé ne correspond plus.
    expect(await envoyer({ cle, specialistes: [], taches: [] }, { travail: "Photographe à Vevey." })).toMatchObject({ statut: 409, corps: { code: "portrait_perime" } });
    expect(await envoyer({ cle, specialistes: [], taches: [2] })).toMatchObject({ statut: 400, corps: { champ: "portrait" } });
    expect(await envoyer({ cle, specialistes: ["inconnu-du-catalogue"], taches: [] })).toMatchObject({ statut: 400, corps: { champ: "portrait" } });
    expect(await envoyer({ cle, specialistes: Array.from({ length: 21 }, () => "marketing-twitter-engager"), taches: [] })).toMatchObject({ statut: 400 });
    expect(await envoyer({ cle, specialistes: [], taches: [], autre: "mot de passe : Tournesol-8841-Brume" })).toMatchObject({ statut: 400, corps: { champ: "portrait" } });
    // Rien de construit.
    expect(await dans(t.titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM agents")[0].n)).toBe(1);
  });

  it("crée les agents, confie la tâche d'un spécialiste à son agent, garde le livrable, puis efface la proposition", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    const cle = await garder(t.titulaire);
    const r = await appel("/accueil/reponses", t.jeton, adresse, {
      ...K,
      portrait: { cle, specialistes: ["marketing-twitter-engager", "marketing-seo-specialist"], taches: [1], autre: "Classer mes contrats", livrable: true },
    });
    expect(r.statut).toBe(202);
    expect(r.corps.construction).toEqual({
      etapes: [
        { cle: "reponses", etat: "fait", nombre: expect.any(Number), sur: 3 },
        { cle: "outils", etat: "fait", nombre: 1 },
        { cle: "agents", etat: "fait", nombre: 2, sur: 2 },
        { cle: "missions", etat: "fait", nombre: 3 },
      ],
      finie: true,
    });
    const ecrit = await dans(t.titulaire, async (m) => {
      const agents = [];
      for (const a of m.sql("SELECT id, prenom_c, specialite_c FROM agents WHERE id != 1 ORDER BY id"))
        agents.push({ id: a.id, prenom: await m.d(a.prenom_c, "agents:prenom"), specialite: JSON.parse(await m.d(a.specialite_c, "agents:specialite")) });
      const missions = [];
      for (const x of m.sql("SELECT description_c, domaine, etat, agent FROM missions ORDER BY id"))
        missions.push({ texte: await m.d(x.description_c, "missions:description"), domaine: x.domaine, etat: x.etat, agent: x.agent });
      const docs = m.sql("SELECT agent, type, origine FROM documents");
      return { agents, missions, docs, portrait: m.reglage("portrait_c") };
    });
    expect(ecrit.agents).toEqual([
      { id: expect.any(Number), prenom: prenomAgent("marketing-twitter-engager"), specialite: { catalogue: "marketing-twitter-engager" } },
      { id: expect.any(Number), prenom: prenomAgent("marketing-seo-specialist"), specialite: { catalogue: "marketing-seo-specialist" } },
    ]);
    // « X (Twitter) » ne passe pas la règle du prénom : un prénom de repli, provisoire.
    expect(prenomAgent("marketing-twitter-engager")).toBe("X");
    expect(ecrit.missions).toEqual([
      { texte: "Publier les photos de la semaine", domaine: "administratif", etat: "proposee", agent: ecrit.agents[0].id },
      { texte: "Trier les demandes reçues", domaine: "mails", etat: "proposee", agent: null },
      { texte: "Classer mes contrats", domaine: "administratif", etat: "proposee", agent: null },
    ]);
    expect(ecrit.docs).toEqual([{ agent: 1, type: "text/plain", origine: "titulaire" }]);
    expect(NOM_LIVRABLE).toBeTruthy();
    expect(ecrit.portrait).toBeNull();

    // Un agent supprimé : sa mission revient au clone.
    const sup = await porte.fetch(new Request(`https://clone.megga.ai/agents/${ecrit.agents[0].id}`, { method: "DELETE", headers: { authorization: `Bearer ${t.jeton}` } }), env);
    expect(sup.status).toBe(200);
    expect(await dans(t.titulaire, async (m) => m.sql("SELECT agent FROM missions ORDER BY id").map((x) => x.agent))).toEqual([null, null, null]);

    // « Entrer » : les missions proposées sont acceptées.
    expect((await appel("/accueil/terminer", t.jeton, adresse, {})).statut).toBe(200);
    expect(await dans(t.titulaire, async (m) => m.sql("SELECT DISTINCT etat FROM missions").map((x) => x.etat))).toEqual(["acceptee"]);
  });

  it("l'ancienne forme reste lue : des corvées, sans Portrait", async () => {
    const t = await inscrire();
    const r = await appel("/accueil/reponses", t.jeton, nouvelleAdresse(), { clone: { mascotte: "Kumo" }, travail: "Graphiste.", corvees: ["envoyer_devis"], outils: [], regles: [], passees: [] });
    expect(r.statut).toBe(202);
    expect(r.corps.construction.etapes.map((e: Json) => e.cle)).toEqual(["reponses", "outils", "missions"]);
  });
});

describe("les prénoms des agents", () => {
  it("les trois noms refusés ont un prénom de repli qui passe la règle ; tous les spécialistes ont un prénom accepté", () => {
    expect(Object.fromEntries(Object.keys(PRENOMS_DE_REPLI).map((id) => [id, prenomAgent(id)]))).toEqual({
      "marketing-twitter-engager": "X",
      "gis-3d-scene-developer": "Scènes",
      "macos-spatial-metal-engineer": "Mac",
    });
    for (const id of Object.keys(noms)) expect(PRENOM.test(prenomAgent(id)), id).toBe(true);
    // Le repli ne sert qu'aux noms refusés : les autres gardent leur nom français.
    for (const [id, x] of Object.entries(noms as Record<string, { nom: string }>)) if (PRENOM.test(x.nom)) expect(prenomAgent(id)).toBe(x.nom);
    expect(NOM_LIVRABLE).toMatch(/^[a-z0-9-]+\.txt$/);
  });
});

describe("le métier d'un compte qui n'a jamais payé", () => {
  it("son échéance est posée à 30 jours ; paiement coupé, rien n'est effacé et elle revient", async () => {
    const t = await inscrire();
    const adresse = nouvelleAdresse();
    await appel("/accueil/portrait", t.jeton, adresse, { travail: "Fleuriste à Bulle.", outils: [] });
    const quand = await dans(t.titulaire, async (m) => m.sql("SELECT quand FROM echeances WHERE genre = ?", calcul.OUBLI).map((x) => x.quand as number));
    expect(quand).toHaveLength(1);
    expect(quand[0]).toBeGreaterThan(Date.now() + calcul.OUBLI_MS - 60_000);
    await dans(t.titulaire, async (m) => {
      // Comme l'alarme : l'échéance retirée, puis jouée.
      m.sql("DELETE FROM echeances WHERE genre = ?", calcul.OUBLI);
      await calcul.oublier(m as never);
      expect(m.reglage("portrait_c")).not.toBeNull();
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ?", calcul.OUBLI)[0].n).toBe(1);
    });
  });
});
