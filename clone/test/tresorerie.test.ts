// La trésorerie (C1.3) : le coût de chaque appel, le plafond du jour de chaque titulaire, et celui de chaque
// fournisseur, au-delà desquels la passerelle échoue fermée.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { cout, coutMaximal, lirePrix, plafondMicro } from "../passerelle/src/tresorerie";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return (await r.json()) as Json;
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } })) as { jeton: string; titulaire: string };

const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { chemin: string }[];
const vers = (j: { chemin: string }[], route: "exterieur" | "maison") => j.filter((x) => (route === "exterieur" ? x.chemin === "/v1/messages" : x.chemin.endsWith("/chat/completions")));
const caisse = (f: "anthropic" | "maison" | "anthropic:gratuit") => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(f));

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le coût", () => {
  it("se compte en millionièmes de dollar ; un prix illisible compte au plus cher", () => {
    expect(cout(lirePrix("2,10,0.1"), { entree: 1_000_000, sortie: 0, cache: 0 })).toBe(2_000_000);
    expect(cout(lirePrix("2,10,0.1"), { entree: 120, sortie: 30, cache: 10 })).toBe(541);
    expect(lirePrix("2,10")).toEqual([100, 100, 100]);
    expect(lirePrix("2,-1,0")).toEqual([100, 100, 100]);
    expect(plafondMicro("50")).toBe(50_000_000);
    expect(plafondMicro("beaucoup")).toBe(0);
    // L'écriture du cache compte 1,25 fois l'entrée.
    expect(cout(lirePrix("2,10,0.1"), { entree: 0, sortie: 0, cache: 0, creation: 1000 })).toBe(2500);
    expect(coutMaximal(lirePrix("4,20,0.2"), 3000, 16_000)).toBe(7500 + 320_000);
  });

  it("la réservation : des appels simultanés ne dépassent jamais le plafond ensemble", async () => {
    const c = env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName("essai-reservation"));
    const reponses = await Promise.all(Array.from({ length: 10 }, () => c.reserver(300_000, 1_000_000)));
    expect(reponses.filter(Boolean)).toHaveLength(3);
    await c.regler(reponses.find(Boolean) ?? null, 100_000);
    expect(await c.reserver(300_000, 1_000_000)).toBeTruthy();
    expect(await c.etat()).toMatchObject({ depense: 100_000, reserve: 900_000 });
  });

  it("chaque tâche est comptée chez le titulaire et chez le fournisseur", async () => {
    const { jeton } = await inscrire("cout@exemple.fr");
    const avant = (await caisse("anthropic").etat()).depense;
    const avantMaison = (await caisse("maison").etat()).depense;
    await appel("/messages", jeton, { texte: "Bonjour." });
    const apres = (await caisse("anthropic").etat()).depense;
    // Le palier léger (lot C4.4) : 120 jetons lus à 0,10 $ et 30 écrits à 0,50 $ le million.
    expect(apres - avant).toBe(27);
    // Le détecteur d'entités et les vecteurs du tour, sur les modèles maison, sont comptés aussi.
    const maison = (await caisse("maison").etat()).depense - avantMaison;
    expect(maison).toBeGreaterThan(0);
    const releves = (await (await SELF.fetch("https://clone.megga.ai/interne/releves", { headers: { authorization: "Bearer admin-essai" } })).json()) as Json[];
    expect(releves.find((r) => r.releve.cout_micro)?.releve.cout_micro).toBe(27 + maison);
  });
});

describe("les plafonds", () => {
  it("un titulaire au plafond du jour : plus aucun appel, rien de facturé", async () => {
    const { jeton, titulaire } = await inscrire("plafond@exemple.fr");
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (_o, ctx) => {
      const jour = new Date().toISOString().slice(0, 10);
      ctx.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('depense_jour', ?), ('depense_micro', '500000') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", jour);
    });
    const r = await appel("/messages", jeton, { texte: "Bonjour." });
    expect(r.reponse).toMatch(/limite du jour/);
    expect(r.credits).toBe(0);
    expect(await journal()).toHaveLength(0);
    expect((await appel("/moi", jeton)).credits.utilises).toBe(0);
  });

  it("la part des gratuits prise : un gratuit passe aux modèles maison, un payant va encore chez Claude", async () => {
    const gratuit = await inscrire("part-gratuit@exemple.fr");
    const payant = await inscrire("part-payant@exemple.fr");
    await runInDurableObject(await instanceDe(env, payant.titulaire, "europe"), async (_o, ctx) => {
      ctx.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('offre', 'plus') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur");
    });
    // 30 % des 50 dollars du jour : 15 dollars pour tous les gratuits.
    await caisse("anthropic:gratuit").regler(null, 15_000_000);
    await appel("/messages", gratuit.jeton, { texte: "Bonjour." });
    let j = await journal();
    expect(vers(j, "exterieur")).toHaveLength(0);
    expect(vers(j, "maison").length).toBeGreaterThan(0);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/messages", payant.jeton, { texte: "Bonjour." });
    j = await journal();
    expect(vers(j, "exterieur").length).toBeGreaterThan(0);
  });

  it("Claude au plafond : la tâche passe aux modèles maison ; les deux au plafond, rien ne part", async () => {
    const { jeton } = await inscrire("fournisseur@exemple.fr");
    await caisse("anthropic").regler(null, 60_000_000);
    await appel("/messages", jeton, { texte: "Bonjour." });
    let j = await journal();
    expect(vers(j, "exterieur")).toHaveLength(0);
    expect(vers(j, "maison").length).toBeGreaterThan(0);

    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await caisse("maison").regler(null, 30_000_000);
    const r = await appel("/messages", jeton, { texte: "Bonjour." });
    expect(r.reponse).toMatch(/pas pu terminer/);
    expect(r.credits).toBe(0);
    j = await journal();
    expect(j).toHaveLength(0);

    // L'ingestion aussi attend : aucun mail n'est marqué lu sans avoir été lu.
    await appel("/comptes", jeton, { fournisseur: "demo" });
    const stub = await instanceDe(env, (await appel("/moi", jeton)).titulaire, "europe");
    await runDurableObjectAlarm(stub);
    await runInDurableObject(stub, async (_o, ctx) => {
      expect(ctx.storage.sql.exec("SELECT COUNT(*) AS n FROM mails WHERE lu_par_ingestion = 1").one().n).toBe(0);
    });
    expect(await journal()).toHaveLength(0);
  });
});
