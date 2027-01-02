// La voix d'un agent (src/titulaire/agents.ts, migration 42) : sa clé, sa vitesse, sa langue, gardées dans l'instance, null tant
// que rien n'est choisi ; la voix de départ suit alors la mascotte du moment. Tout est derrière VOIX_AGENTS, fermé par défaut.
// Les voix viennent de commun/voix.ts, jamais recopiées ici.

import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LANGUES_VOIX, VITESSE, VOIX, VOIX_DE_DEPART, VOIX_MONTREES, voixDe, voixPour } from "../commun/voix";
import { instanceDe } from "../src/porte/instances";
import { creer, modifier, poserVoix, supprimer, voixDeLAgent } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { MASCOTTES, poserProfil } from "../src/titulaire/onboarding";
import { INDEX, MIGRATIONS, PREUVES, SCHEMA } from "../src/titulaire/schema";
import { appel, dans, inscrire, toutDechiffre } from "./c3-outils";

type Json = Record<string, any>;

const REFUS = { statut: 400, corps: { erreur: "voix invalide", champ: "voix" } };
/** Une image PNG d'un point. */
const PNG = { type: "image/png", image: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" };
/** Deux voix qui ne sont celles de départ ni de Nilo, ni de Kumo, ni d'un agent sans mascotte. */
const [A, B] = VOIX.filter((v) => ![VOIX_DE_DEPART.Nilo, VOIX_DE_DEPART.Kumo, voixDe(null, null).cle].includes(v.cle));
const DEPART = { vitesse: VITESSE.normale, langue: "auto" };

/** VOIX_AGENTS, lu par la porte et par l'instance. */
const regler = (v?: string) => void ((env as Json).VOIX_AGENTS = v);
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const gardee = async (titulaire: string, id: number) => (await lignes(titulaire, "SELECT voix, voix_vitesse, voix_langue FROM agents WHERE id = ?", id))[0];
const agents = async (jeton: string) => (await appel("/agents", jeton)).corps as Json[];
const poser = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}`, jeton, corps, "PUT");

/** Un titulaire et un agent (l'agent 2), à la mascotte Nilo. */
async function avecAgent(courriel: string, plus: Json = {}) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Assistante" }, image: { mascotte: "Nilo" }, ...plus });
  expect(r.statut).toBe(201);
  return { ...t, agent: r.corps.id as number, cree: r.corps as Json };
}

/** La retenue du faux fournisseur (test/faux-modeles.js) : les requêtes de modèle qui portent ce mot attendent. */
const retenue = async (corps?: Json) => (await (await env.FAUX.fetch("https://x/__retenue", corps && { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const relacher = () => retenue({ mot: null });
/** Une demande à un agent (au clone : 1), lancée sans l'attendre, que le modèle tient jusqu'à relacher. */
async function demandeTenue(jeton: string, id: number, mot: string) {
  await retenue({ mot, remettre: true });
  const d = { finie: false, fin: appel(id === 1 ? "/messages" : `/agents/${id}/messages`, jeton, { texte: `SUITE ${JSON.stringify([["chercher_mails", { requete: mot }]])}` }) };
  void d.fin.then(() => (d.finie = true));
  for (let i = 0; i < 1000; i++) {
    if ((await retenue()).retenues) return d;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}
/** Une requête lancée sans l'attendre, reçue par l'instance (et dans sa file) avant la suite. */
async function enFile<T>(p: Promise<T>): Promise<{ fin: Promise<T> }> {
  await new Promise((r) => setTimeout(r, 50));
  return { fin: p };
}

const REGLAGE = env.VOIX_AGENTS;
beforeEach(() => regler("ouverte"));
afterEach(async () => {
  regler(REGLAGE);
  await relacher();
});

describe("VOIX_AGENTS", () => {
  it("fermé dans wrangler.jsonc ; fermé, les agents n'ont pas de voix, GET /voix n'existe pas, l'écrire est refusé", async () => {
    expect(REGLAGE).toBe("fermee");
    regler(REGLAGE);
    const { jeton, titulaire, agent, cree } = await avecAgent("voix-ferme@exemple.fr");
    expect(cree).not.toHaveProperty("voix");
    const avant = await lignes(titulaire, "SELECT * FROM agents ORDER BY id");
    // Tout sauf « ouverte » vaut fermé, l'absence comprise.
    for (const v of ["fermee", undefined, "", "ouvert", "Ouverte", "true", "1"]) {
      regler(v);
      for (const a of await agents(jeton)) expect(a, String(v)).not.toHaveProperty("voix");
      expect(await appel("/voix", jeton), String(v)).toEqual(await appel("/route-inconnue", jeton));
      for (const id of [1, agent]) expect(await poser(jeton, id, { couleur: "#112233", voix: { cle: A.cle } }), String(v)).toEqual(REFUS);
      expect(await appel("/agents", jeton, { prenom: "Zoé", specialite: { libre: "Rédactrice" }, voix: { cle: A.cle } }), String(v)).toEqual(REFUS);
    }
    expect((await appel("/voix", jeton)).statut).toBe(404);
    expect(await lignes(titulaire, "SELECT * FROM agents ORDER BY id")).toEqual(avant);
    // Le reste s'écrit comme avant.
    expect((await poser(jeton, agent, { couleur: "#112233" })).statut).toBe(200);
  });

  it("ouvert, GET /voix rend les voix, les langues et les bornes, au titulaire connecté", async () => {
    const { jeton } = await inscrire("voix-ouvert@exemple.fr");
    expect(await appel("/voix", jeton)).toEqual({ statut: 200, corps: { voix: VOIX_MONTREES, langues: [...LANGUES_VOIX], vitesse: { min: 0.75, max: 1.2, normale: 1 } } });
    expect((await appel("/voix")).statut).toBe(401);
  });
});

describe("la voix de départ", () => {
  it("chacune des huit mascottes a la sienne ; rien n'est écrit", async () => {
    const { jeton, titulaire } = await inscrire("voix-depart@exemple.fr");
    for (const mascotte of MASCOTTES) {
      const { corps } = await appel("/agents", jeton, { prenom: mascotte, specialite: { libre: "Assistante" }, image: { mascotte } });
      const { cle, nom } = voixDe(VOIX_DE_DEPART[mascotte], null);
      expect(corps.voix, mascotte).toEqual({ cle, nom, ...DEPART });
      expect(await gardee(titulaire, corps.id)).toEqual({ voix: null, voix_vitesse: null, voix_langue: null });
    }
  });

  it("suit l'image tant qu'aucune voix n'est choisie, même la vitesse et la langue réglées", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-suit@exemple.fr");
    const regle = { vitesse: 1.15, langue: "de" };
    expect((await poser(jeton, agent, { voix: regle })).corps.voix).toMatchObject({ cle: VOIX_DE_DEPART.Nilo, ...regle });
    expect((await poser(jeton, agent, { image: { mascotte: "Kumo" } })).corps.voix).toMatchObject({ cle: VOIX_DE_DEPART.Kumo, ...regle });
    for (const image of [PNG, null]) expect((await poser(jeton, agent, { image })).corps.voix).toMatchObject({ cle: voixDe(null, null).cle, ...regle });
    expect(await gardee(titulaire, agent)).toEqual({ voix: null, voix_vitesse: 1.15, voix_langue: "de" });
  });
});

describe("la voix choisie", () => {
  it("reste à chaque changement d'image : une autre mascotte, une photo importée, aucune", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-reste@exemple.fr");
    const voix = { cle: A.cle, nom: A.nom, vitesse: 0.9, langue: "it" };
    expect((await poser(jeton, agent, { voix: { cle: A.cle, vitesse: 0.9, langue: "it" } })).corps.voix).toEqual(voix);
    for (const image of [{ mascotte: "Kumo" }, PNG, null, { mascotte: "Nilo" }]) expect((await poser(jeton, agent, { image })).corps.voix).toEqual(voix);
    expect((await agents(jeton))[1].voix).toEqual(voix);
    expect(await gardee(titulaire, agent)).toEqual({ voix: A.cle, voix_vitesse: 0.9, voix_langue: "it" });
  });

  it("se donne aussi à la création", async () => {
    const { titulaire, agent, cree } = await avecAgent("voix-creation@exemple.fr", { voix: { cle: A.cle, vitesse: 1.1 } });
    expect(cree.voix).toEqual({ cle: A.cle, nom: A.nom, vitesse: 1.1, langue: "auto" });
    expect(await gardee(titulaire, agent)).toEqual({ voix: A.cle, voix_vitesse: 1.1, voix_langue: null });
  });

  it("un champ seul n'efface pas les autres ; « auto » se garde null ; la vitesse a deux décimales", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-champ@exemple.fr", { voix: { cle: A.cle, vitesse: 1.1, langue: "fr" } });
    const suite: [Json, Json][] = [
      [{ cle: B.cle }, { voix: B.cle, voix_vitesse: 1.1, voix_langue: "fr" }],
      [{ vitesse: 1.12345 }, { voix: B.cle, voix_vitesse: 1.12, voix_langue: "fr" }],
      [{ langue: "auto" }, { voix: B.cle, voix_vitesse: 1.12, voix_langue: null }],
      [{ vitesse: VITESSE.min }, { voix: B.cle, voix_vitesse: VITESSE.min, voix_langue: null }],
      [{ vitesse: VITESSE.max }, { voix: B.cle, voix_vitesse: VITESSE.max, voix_langue: null }],
    ];
    for (const [voix, attendu] of suite) {
      expect((await poser(jeton, agent, { voix })).statut).toBe(200);
      expect(await gardee(titulaire, agent), JSON.stringify(voix)).toEqual(attendu);
    }
    // Une écriture sans voix ne la touche pas.
    await poser(jeton, agent, { couleur: "#112233", prenom: "Zoé" });
    expect((await agents(jeton))[1].voix).toEqual({ cle: B.cle, nom: B.nom, vitesse: VITESSE.max, langue: "auto" });
  });

  it("toute autre valeur est refusée, et rien du corps ne s'écrit", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-refus@exemple.fr", { voix: { cle: A.cle } });
    const avant = await lignes(titulaire, "SELECT * FROM agents ORDER BY id");
    const refuses: unknown[] = [
      null, {}, [], [A.cle], A.cle, 1, true,
      { cle: "inconnue" }, { cle: "" }, { cle: null }, { cle: 1 }, { cle: A.nom }, { cle: [A.cle] }, { cle: Object.values(A.ids)[0] }, { cle: "constructor" },
      { vitesse: 0.74 }, { vitesse: 1.21 }, { vitesse: 1.5 }, { vitesse: 0 }, { vitesse: -1 }, { vitesse: null }, { vitesse: "1" }, { vitesse: [1] }, { vitesse: NaN }, { vitesse: Infinity },
      { langue: "pt" }, { langue: "FR" }, { langue: "" }, { langue: null }, { langue: 1 }, { langue: ["fr"] },
      { cle: B.cle, autre: 1 }, { nom: B.nom }, { cle: B.cle, vitesse: 9 }, { cle: B.cle, vitesse: 1, langue: "pt" },
    ];
    // Dans l'instance : la porte borne les demandes d'une minute.
    await vrai(titulaire, async (m) => {
      for (const voix of refuses) {
        for (const id of [1, agent]) {
          expect(await modifier(m, id, { couleur: "#112233", voix }), JSON.stringify(voix)).toEqual({ statut: 400, ...REFUS.corps });
          expect(await poserVoix(m, id, { voix }), JSON.stringify(voix)).toEqual({ statut: 400, ...REFUS.corps });
        }
        expect(await creer(m, { prenom: "Zoé", specialite: { libre: "Rédactrice" }, voix }), JSON.stringify(voix)).toEqual({ statut: 400, ...REFUS.corps });
      }
    });
    // Par la porte aussi.
    expect(await poser(jeton, agent, { couleur: "#112233", voix: { cle: "inconnue" } })).toEqual(REFUS);
    expect(await lignes(titulaire, "SELECT * FROM agents ORDER BY id")).toEqual(avant);
    expect(await poser(jeton, 999, { voix: { cle: B.cle } })).toMatchObject({ statut: 404 });
  });

  it("une clé ou une langue retirée de la liste : la voix de départ et « auto » valent, le choix reste gardé", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-retiree@exemple.fr", { voix: { vitesse: 1.1 } });
    await lignes(titulaire, "UPDATE agents SET voix = 'voix-retiree', voix_langue = 'pt' WHERE id = ?", agent);
    const depart = voixDe(VOIX_DE_DEPART.Nilo, null);
    expect((await agents(jeton))[1].voix).toEqual({ cle: depart.cle, nom: depart.nom, vitesse: 1.1, langue: "auto" });
    expect((await poser(jeton, agent, { voix: { langue: "es" } })).corps.voix).toMatchObject({ cle: depart.cle, langue: "es" });
    expect(await gardee(titulaire, agent)).toEqual({ voix: "voix-retiree", voix_vitesse: 1.1, voix_langue: "es" });
  });

  it("une vitesse gardée au-delà de la jauge : sa borne vaut partout, et l'agent se règle encore", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-trop-vite@exemple.fr", { voix: { cle: A.cle } });
    await lignes(titulaire, "UPDATE agents SET voix_vitesse = 1.5 WHERE id = ?", agent);
    expect((await agents(jeton))[1].voix).toMatchObject({ cle: A.cle, vitesse: VITESSE.max });
    expect(await vrai(titulaire, (m) => voixDeLAgent(m, agent, "fr"))).toMatchObject({ vitesse: VITESSE.max });
    expect(await poser(jeton, agent, { voix: { langue: "es" } })).toMatchObject({ statut: 200, corps: { voix: { vitesse: VITESSE.max, langue: "es" } } });
    expect(await poser(jeton, agent, { voix: { vitesse: 1.1 } })).toMatchObject({ statut: 200, corps: { voix: { vitesse: 1.1, langue: "es" } } });
  });
});

describe("le clone", () => {
  it("part de la voix de sa mascotte, au profil, et choisit la sienne comme les autres", async () => {
    const { jeton, titulaire } = await inscrire("voix-clone@exemple.fr");
    expect((await agents(jeton))[0].voix).toMatchObject({ cle: VOIX_DE_DEPART.Zephi, ...DEPART });
    await vrai(titulaire, (m) => poserProfil(m, { mascotte: "Mimo" }));
    expect((await agents(jeton))[0].voix).toMatchObject({ cle: VOIX_DE_DEPART.Mimo });
    expect(await poser(jeton, 1, { voix: { cle: A.cle, vitesse: 1.2 } })).toMatchObject({ statut: 200, corps: { id: 1, premier: true, prenom: "Mimo", voix: { cle: A.cle, nom: A.nom, vitesse: 1.2, langue: "auto" } } });
    await vrai(titulaire, (m) => poserProfil(m, { mascotte: "Nilo" }));
    expect((await agents(jeton))[0]).toMatchObject({ prenom: "Nilo", voix: { cle: A.cle } });
    // Son prénom et son image restent au profil.
    expect(await poser(jeton, 1, { prenom: "Autre", voix: { cle: B.cle } })).toMatchObject({ statut: 409, corps: { champ: "prenom" } });
    expect(await gardee(titulaire, 1)).toEqual({ voix: A.cle, voix_vitesse: 1.2, voix_langue: null });
  });
});

describe("pendant une demande qui dure", () => {
  const VOIX_A = { voix: A.cle, voix_vitesse: 1.1, voix_langue: null };

  for (const [qui, clone] of [["un agent", false], ["le clone", true]] as const)
    it(`${qui} : sa voix s'écrit sans attendre la fin de sa demande, qui finit normalement`, async () => {
      const { jeton, titulaire, agent } = await avecAgent(`voix-pendant-${clone ? "clone" : "agent"}@exemple.fr`);
      const id = clone ? 1 : agent;
      const d = await demandeTenue(jeton, id, `zz-voix-${clone ? "clone" : "agent"}`);
      expect(await poser(jeton, id, { voix: { cle: A.cle, vitesse: 1.1 } })).toMatchObject({ statut: 200, corps: { id, voix: { cle: A.cle, nom: A.nom, vitesse: 1.1, langue: "auto" } } });
      expect(await gardee(titulaire, id)).toEqual(VOIX_A);
      expect(d.finie).toBe(false);
      await relacher();
      expect(await d.fin).toMatchObject({ statut: 200, corps: { reponse: expect.stringMatching(/./) } });
      expect(await lignes(titulaire, "SELECT agent, etat FROM taches")).toEqual([{ agent: clone ? null : agent, etat: "finie" }]);
      expect(await gardee(titulaire, id)).toEqual(VOIX_A);
    });

  it("les autres champs, seuls ou avec la voix, attendent leur tour ; à la fin, tout est gardé", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-pendant-modif@exemple.fr");
    const couleur = async () => (await lignes(titulaire, "SELECT couleur FROM agents WHERE id = ?", agent))[0].couleur;
    const d = await demandeTenue(jeton, agent, "zz-voix-modif");
    const prenom = await enFile(poser(jeton, agent, { prenom: "Zoé" }));
    const mixte = await enFile(poser(jeton, agent, { couleur: "#112233", voix: { langue: "it" } }));
    expect(await poser(jeton, agent, { voix: { cle: A.cle, vitesse: 1.1 } })).toMatchObject({ statut: 200, corps: { prenom: "Margaux", couleur: null, voix: { cle: A.cle, langue: "auto" } } });
    expect(await gardee(titulaire, agent)).toEqual(VOIX_A);
    expect(await couleur()).toBeNull();
    await relacher();
    expect((await d.fin).statut).toBe(200);
    // Leurs réponses relisent la ligne : la voix y est.
    expect(await prenom.fin).toMatchObject({ statut: 200, corps: { prenom: "Zoé", voix: { cle: A.cle, vitesse: 1.1 } } });
    expect(await mixte.fin).toMatchObject({ statut: 200, corps: { couleur: "#112233", voix: { cle: A.cle, vitesse: 1.1, langue: "it" } } });
    expect((await agents(jeton))[1]).toMatchObject({ prenom: "Zoé", couleur: "#112233", voix: { cle: A.cle, vitesse: 1.1, langue: "it" } });
  });

  it("une suppression attend son tour : une voix écrite avant elle ne la gêne pas, après elle l'agent est introuvable", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-pendant-suppression@exemple.fr");
    const d = await demandeTenue(jeton, 1, "zz-voix-suppression");
    const suppression = await enFile(appel(`/agents/${agent}`, jeton, undefined, "DELETE"));
    expect((await poser(jeton, agent, { voix: { cle: A.cle } })).statut).toBe(200);
    await relacher();
    expect((await d.fin).statut).toBe(200);
    expect(await suppression.fin).toEqual({ statut: 200, corps: { ok: true } });
    expect(await poser(jeton, agent, { voix: { cle: B.cle } })).toEqual({ statut: 404, corps: { erreur: "agent introuvable", champ: "id" } });
    expect(await lignes(titulaire, "SELECT id FROM agents")).toEqual([{ id: 1 }]);
  });
});

describe("la voix écrite au milieu d'une autre écriture du même agent", () => {
  it("s'écrit avant la première attente ; une modification commencée garde les deux, une suppression commencée emporte tout", async () => {
    const { titulaire, agent } = await avecAgent("voix-milieu@exemple.fr");
    await vrai(titulaire, async (m) => {
      const voix = () => m.sql<{ voix: string | null }>("SELECT voix FROM agents WHERE id = ?", agent);
      const modification = modifier(m, agent, { prenom: "Zoé" });
      const pendantElle = poserVoix(m, agent, { voix: { cle: A.cle } });
      expect(voix()).toEqual([{ voix: A.cle }]);
      expect(await pendantElle).toMatchObject({ agent: { voix: { cle: A.cle } } });
      expect(await modification).toMatchObject({ agent: { prenom: "Zoé", voix: { cle: A.cle } } });
      const suppression = supprimer(m, agent);
      const derniere = poserVoix(m, agent, { voix: { cle: B.cle } });
      expect(voix()).toEqual([{ voix: B.cle }]);
      expect(await derniere).toMatchObject({ agent: { id: agent, voix: { cle: B.cle } } });
      expect(await suppression).toEqual({ supprime: true });
      expect(await poserVoix(m, agent, { voix: { cle: A.cle } })).toEqual({ statut: 404, erreur: "agent introuvable", champ: "id" });
      expect(voix()).toEqual([]);
    });
  });
});

describe("ce qui parle", () => {
  it("voixDeLAgent lit le réglage et la mascotte du moment ; aucun agent, null", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-parle@exemple.fr");
    const parle = (id: number, langue: string | null) => vrai(titulaire, (m) => voixDeLAgent(m, id, langue));
    const rien = { cle: null, vitesse: null, langue: null };
    expect(await parle(agent, "de")).toEqual(voixPour(rien, "Nilo", "de"));
    expect(await parle(1, null)).toEqual(voixPour(rien, "Zephi", null));
    await poser(jeton, agent, { image: PNG });
    expect(await parle(agent, "fr")).toEqual(voixPour(rien, null, "fr"));
    await poser(jeton, agent, { voix: { cle: A.cle, vitesse: 0.8, langue: "es" } });
    expect(await parle(agent, "fr")).toEqual(voixPour({ cle: A.cle, vitesse: 0.8, langue: "es" }, null, "fr"));
    expect(await parle(999, "fr")).toBeNull();
  });

  it("réglage fermé, voixDeLAgent rend null, même une voix choisie", async () => {
    const { titulaire, agent } = await avecAgent("voix-muette@exemple.fr", { voix: { cle: A.cle } });
    for (const v of ["fermee", undefined]) {
      regler(v);
      for (const id of [1, agent]) expect(await vrai(titulaire, (m) => voixDeLAgent(m, id, "fr")), String(v)).toBeNull();
    }
  });

  it("aucun identifiant de voix ne sort dans une réponse", async () => {
    const { jeton, agent, cree } = await avecAgent("voix-identifiants@exemple.fr", { voix: { cle: A.cle, langue: "de" } });
    const reponses = [cree, await poser(jeton, agent, { voix: { cle: B.cle } }), await appel(`/agents/${agent}/etat`, jeton, { pause: true }, "PUT"), await agents(jeton), await appel("/voix", jeton), await appel("/export", jeton)];
    const texte = JSON.stringify(reponses);
    expect(texte).toContain(B.cle);
    for (const id of new Set(VOIX.flatMap((v) => Object.values(v.ids)))) expect(texte).not.toContain(id);
  });
});

describe("l'export", () => {
  it("donne ce qui a été choisi, null sinon, que le réglage soit ouvert ou fermé", async () => {
    const { jeton, agent } = await avecAgent("voix-export@exemple.fr");
    await poser(jeton, agent, { voix: { cle: A.cle, langue: "es" } });
    await poser(jeton, 1, { voix: { vitesse: 1.15 } });
    for (const v of ["ouverte", "fermee"]) {
      regler(v);
      const exporte = (await appel("/export", jeton)).corps.agents as Json[];
      expect(exporte.map((a) => a.voix), v).toEqual([{ cle: null, vitesse: 1.15, langue: null }, { cle: A.cle, vitesse: null, langue: "es" }]);
    }
  });
});

describe("la migration 41 → 42", () => {
  const COLONNES = ["voix", "voix_vitesse", "voix_langue"];
  const colonnes = async (titulaire: string) => (await lignes(titulaire, "SELECT name, type, \"notnull\", dflt_value FROM pragma_table_info('agents') WHERE name LIKE 'voix%' ORDER BY cid")) as Json[];
  /** Le schéma d'avant (version 41) : les agents sans voix. */
  const avant = (titulaire: string, ...garder: string[]) =>
    dans(titulaire, async (m) => {
      for (const c of COLONNES.filter((c) => !garder.includes(c))) m.sql(`ALTER TABLE agents DROP COLUMN ${c}`);
      m.sql("UPDATE reglages SET valeur = '41' WHERE cle = 'schema'");
    });
  /** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
  const reveiller = async (titulaire: string) =>
    runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      e.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      e.storage.sql.exec(INDEX);
    });
  const tout = async (titulaire: string) => {
    const t = await toutDechiffre(titulaire);
    return { ...t, reglages: t.reglages.replace(/^(41|42|43|44|45)$/m, "") };
  };
  const NEUVES = [
    { name: "voix", type: "TEXT", notnull: 0, dflt_value: null },
    { name: "voix_vitesse", type: "REAL", notnull: 0, dflt_value: null },
    { name: "voix_langue", type: "TEXT", notnull: 0, dflt_value: null },
  ];

  it("une instance née en 41, migrée deux fois, garde tout ; ses agents ont leur voix de départ", async () => {
    const { jeton, titulaire, agent } = await avecAgent("voix-migration@exemple.fr");
    await avant(titulaire);
    expect(await colonnes(titulaire)).toEqual([]);
    const donnees = await tout(titulaire);
    expect(MIGRATIONS[42]).toHaveLength(3);
    await reveiller(titulaire);
    await reveiller(titulaire);
    expect(await colonnes(titulaire)).toEqual(NEUVES);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: "45" }]);
    expect(await tout(titulaire)).toEqual(donnees);
    for (const id of [1, agent]) expect(await gardee(titulaire, id)).toEqual({ voix: null, voix_vitesse: null, voix_langue: null });
    expect((await agents(jeton)).map((a) => a.voix.cle)).toEqual([VOIX_DE_DEPART.Zephi, VOIX_DE_DEPART.Nilo]);
    expect((await poser(jeton, agent, { voix: { cle: A.cle } })).corps.voix.cle).toBe(A.cle);
  });

  it("reprise à moitié, elle pose les autres colonnes et garde ce qui est choisi", async () => {
    const { titulaire, agent } = await avecAgent("voix-moitie@exemple.fr", { voix: { cle: A.cle } });
    await avant(titulaire, "voix");
    await reveiller(titulaire);
    expect(await colonnes(titulaire)).toEqual(NEUVES);
    expect(await gardee(titulaire, agent)).toEqual({ voix: A.cle, voix_vitesse: null, voix_langue: null });
  });

  it("un clone qui naît a les trois colonnes ; une instance pas encore née, construite sous la version 41, est reconnue", async () => {
    const { titulaire } = await inscrire("voix-neuf@exemple.fr");
    expect(await colonnes(titulaire)).toEqual(NEUVES);
    expect(PREUVES.filter(([v]) => v === 41)).toEqual([[41, "agents", "voix"]]);
    await runInDurableObject(env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v41")), async (o, e) => {
      e.storage.sql.exec(SCHEMA);
      for (const c of COLONNES) e.storage.sql.exec(`ALTER TABLE agents DROP COLUMN ${c}`);
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('agents')").toArray().map((c) => c.name)).toEqual(expect.arrayContaining(COLONNES));
      expect(e.storage.sql.exec("SELECT COUNT(*) AS n FROM reglages WHERE cle = 'schema'").one().n).toBe(0);
    });
  });
});
