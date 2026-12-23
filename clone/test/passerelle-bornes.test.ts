// Les appels au coût borné (lot O5b, le Portrait de l'onboarding) : `sansMontee` garde la tâche au palier léger, `sortieMax`
// borne les jetons de sortie chez l'extérieur et en maison, et la trésorerie réserve au pire cas de cette borne. Le
// fournisseur extérieur au plafond du jour, la tâche passe aux modèles maison sous la même borne. Sans ces champs, rien ne
// change.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Gamme, Message, OutilDef, RequeteModele } from "../commun/modele";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const SYSTEME = "You are the user's personal AI clone.";
const ENVOYER: OutilDef = { nom: "envoyer_mail", description: "Send an email.", schema: { type: "object", properties: { sujet: { type: "string" }, corps: { type: "string" } } } };

const requete = (o: { texte?: string; gamme?: Gamme; titulaire?: string; fil?: string; tache?: string } & Partial<RequeteModele> = {}): RequeteModele => {
  const { texte, ...reste } = o;
  return {
    titulaire: "t_essai_bornes",
    tache: `bornes-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: SYSTEME,
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: texte ?? "Bonjour." }] }] as Message[],
    connus: [],
    lecture: false,
    ...reste,
  };
};
const generer = (r: RequeteModele) => env.PASSERELLE.generer(r);

/** Les appels partis chez le premier fournisseur extérieur, dans l'ordre : le corps lu. */
const claude = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => JSON.parse(x.corps) as Json);
/** Les appels partis chez le second fournisseur extérieur (moteurs.ts). */
const google = async () => (await journal()).filter((x) => x.chemin.endsWith(":generateContent")).map((x) => JSON.parse(x.corps) as Json);
/** Les appels du tour partis aux modèles maison, sans ceux du détecteur d'entités. */
const maison = async () =>
  (await journal())
    .filter((x) => x.chemin.endsWith("/chat/completions"))
    .map((x) => JSON.parse(x.corps) as Json)
    .filter((c) => String(c.messages?.[0]?.content ?? "").includes("personal AI clone"));
const caisse = (nom: string) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(nom));

/**
 * Une caisse tenue à `place` millionièmes de son plafond par une réservation, rendue sans rien coûter à la fin (la dépense
 * du jour ne bouge pas : les autres essais de la caisse n'en voient rien).
 */
async function sousPlafond<T>(nom: string, plafond: number, place: number, f: () => Promise<T>): Promise<T> {
  const c = caisse(nom);
  const { depense, reserve } = await c.etat();
  const id = await c.reserver(plafond - depense - reserve - place, plafond);
  expect(id).toBeTruthy();
  try {
    return await f();
  } finally {
    await c.regler(id, 0);
  }
}

beforeEach(viderJournaux);

describe("sansMontee : jamais au-dessus du palier léger", () => {
  it("le léger refuse : sa réponse est rendue telle quelle, rien n'est rejoué au standard", async () => {
    const r = await generer(requete({ texte: "ÉCHOUE-LÉGER Bonjour.", sansMontee: true }));
    expect((await claude()).map((c) => c.model)).toEqual(["claude-haiku-5-5"]);
    expect(r).toMatchObject({ route: "exterieur", arret: "refus", blocs: [], palier: "leger" });
    expect(r.montee).toBeUndefined();
    expect(r.appels).toHaveLength(1);
  });

  it("le léger ne répond rien : la réponse vide est rendue, rien n'est rejoué", async () => {
    const r = await generer(requete({ texte: "VIDE-LÉGER Bonjour.", sansMontee: true }));
    expect((await claude()).map((c) => c.model)).toEqual(["claude-haiku-5-5"]);
    expect(r).toMatchObject({ route: "exterieur", blocs: [], palier: "leger" });
    expect(r.montee).toBeUndefined();
  });

  it("le léger veut écrire au nom du titulaire : l'écriture est écartée, le tour finit en erreur, sans montée", async () => {
    const r = await generer(
      requete({ texte: `OUTIL envoyer_mail ${JSON.stringify({ sujet: "Jeudi", corps: "Oui." })}`, outils: [ENVOYER], ecritures: ["envoyer_mail"], sansMontee: true }),
    );
    expect((await claude()).map((c) => c.model)).toEqual(["claude-haiku-5-5"]);
    expect(r).toMatchObject({ arret: "erreur", blocs: [], palier: "leger" });
    expect(r.montee).toBeUndefined();
    // L'appel écarté n'entre pas au fil : le tour suivant ne le relit pas.
    expect(JSON.parse(r.fil).natif.filter((m: Json) => m.role === "assistant")).toEqual([]);
  });

  it("ni texte dans le style du titulaire, ni réflexion, ni gamme difficile ne le font partir au standard", async () => {
    for (const o of [{ style: true }, { reflechie: true }, { gamme: "difficile" as const }]) {
      await viderJournaux();
      const r = await generer(requete({ ...o, sansMontee: true }));
      expect({ o, modeles: (await claude()).map((c) => c.model) }).toEqual({ o, modeles: ["claude-haiku-5-5"] });
      expect(r.montee).toBeUndefined();
    }
  });

  it("une tâche déjà montée par un tour d'avant : son tour borné ne part pas, et finit en erreur", async () => {
    const tache = `bornes-montee-${crypto.randomUUID()}`;
    const r1 = await generer(requete({ tache, texte: "ÉCHOUE-LÉGER Bonjour." }));
    expect(r1).toMatchObject({ palier: "standard", montee: "echec" });
    await viderJournaux();
    const r2 = await generer(requete({ tache, fil: r1.fil, texte: "Et ensuite ?", sansMontee: true }));
    expect(await claude()).toEqual([]);
    expect(r2).toMatchObject({ arret: "erreur", blocs: [], cout: expect.any(Number), appels: [] });
    // Le fil garde son palier : la tâche ne redescend pas.
    expect(JSON.parse(r2.fil).palier).toBe("standard");
  });

  it("chez le second fournisseur, de même : un refus du léger n'est pas rejoué", async () => {
    const r = await generer(requete({ titulaire: "t_essai_google", texte: "ÉCHOUE-LÉGER Bonjour.", sansMontee: true }));
    expect(await google()).toHaveLength(1);
    expect(r.montee).toBeUndefined();
    expect(r.palier).toBe("leger");
  });
});

describe("sortieMax : la borne des jetons de sortie", () => {
  it("bornée chez les deux fournisseurs extérieurs et en maison", async () => {
    await generer(requete({ sortieMax: 4000 }));
    expect((await claude()).map((c) => c.max_tokens)).toEqual([4000]);
    await viderJournaux();
    await generer(requete({ titulaire: "t_essai_google", sortieMax: 4000 }));
    expect((await google()).map((c) => c.generationConfig.maxOutputTokens)).toEqual([4000]);
    await viderJournaux();
    await generer(requete({ gamme: "simple", sortieMax: 4000 }));
    expect((await maison()).map((c) => c.max_tokens)).toEqual([4000]);
  });

  it("relue sans confiance : un entier, entre le plancher et la borne de la route", async () => {
    for (const [demande, exterieur, enMaison] of [
      [3999.7, 3999, 3999],
      [10, 256, 256],
      [-5, 256, 256],
      [100_000, 16_000, 8000],
      [Number.NaN, 256, 256],
      [Number.POSITIVE_INFINITY, 256, 256],
      ["4000", 256, 256],
      [null, 256, 256],
    ] as const) {
      await viderJournaux();
      await generer(requete({ sortieMax: demande as unknown as number }));
      await generer(requete({ gamme: "simple", sortieMax: demande as unknown as number }));
      expect({ demande, exterieur: (await claude()).map((c) => c.max_tokens), maison: (await maison()).map((c) => c.max_tokens) }).toEqual({
        demande,
        exterieur: [exterieur],
        maison: [enMaison],
      });
    }
  });

  it("la réservation se fait au pire cas de la borne : bornée, la requête passe là où 16 000 jetons ne passent pas", async () => {
    // 5 000 millionièmes de place chez le fournisseur extérieur : 16 000 jetons au léger en réservent 8 000 (0,50 $ le million), 4 000 en
    // réservent 2 000.
    await sousPlafond("anthropic", 50_000_000, 5_000, async () => {
      const borne = await generer(requete({ sortieMax: 4000 }));
      expect(borne.route).toBe("exterieur");
      expect((await claude()).map((c) => c.max_tokens)).toEqual([4000]);
      await viderJournaux();
      const libre = await generer(requete({}));
      expect(libre).toMatchObject({ route: "maison", motif: "plafond-fournisseur" });
      expect(await claude()).toEqual([]);
    });
    // Rien ne reste réservé.
    expect((await caisse("anthropic").etat()).reserve).toBe(0);
  });
});

describe("le plafond du jour chez l'extérieur", () => {
  it("la requête bornée passe aux modèles maison, sous la même borne", async () => {
    await sousPlafond("anthropic", 50_000_000, 0, async () => {
      const r = await generer(requete({ sansMontee: true, sortieMax: 4000 }));
      expect(r).toMatchObject({ route: "maison", motif: "plafond-fournisseur", arret: "fin" });
      expect(r.blocs).toEqual([{ type: "texte", texte: "D'accord." }]);
      expect(await claude()).toEqual([]);
      expect((await maison()).map((c) => ({ model: c.model, max_tokens: c.max_tokens }))).toEqual([{ model: "grand", max_tokens: 4000 }]);
    });
  });

  it("la part des gratuits prise : de même, et la dépense compte dans la part des gratuits des modèles maison", async () => {
    const part = caisse("maison:gratuit");
    const avant = (await part.etat()).depense;
    await sousPlafond("anthropic:gratuit", 15_000_000, 0, async () => {
      const r = await generer(requete({ sansMontee: true, sortieMax: 4000, gratuit: true }));
      expect(r).toMatchObject({ route: "maison", motif: "plafond-fournisseur" });
      expect((await maison()).map((c) => c.max_tokens)).toEqual([4000]);
    });
    expect((await part.etat()).depense).toBeGreaterThan(avant);
  });
});

describe("sans les champs, rien ne change", () => {
  it("le léger refuse : le tour est rejoué au standard, chacun à 16 000 jetons ; en maison, 8 000", async () => {
    const r = await generer(requete({ texte: "ÉCHOUE-LÉGER Bonjour." }));
    expect((await claude()).map((c) => [c.model, c.max_tokens])).toEqual([
      ["claude-haiku-5-5", 16_000],
      ["claude-sonnet-5-5", 16_000],
    ]);
    expect(r).toMatchObject({ palier: "standard", montee: "echec" });
    await viderJournaux();
    await generer(requete({ titulaire: "t_essai_google" }));
    expect((await google()).map((c) => c.generationConfig.maxOutputTokens)).toEqual([16_000]);
    await viderJournaux();
    await generer(requete({ gamme: "simple" }));
    expect((await maison()).map((c) => c.max_tokens)).toEqual([8000]);
  });

  it("un texte dans le style du titulaire part encore au standard", async () => {
    const r = await generer(requete({ style: true }));
    expect((await claude()).map((c) => c.model)).toEqual(["claude-sonnet-5-5"]);
    expect(r.montee).toBe("style");
  });
});
