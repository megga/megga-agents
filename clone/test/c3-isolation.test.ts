// L'isolation (lot C3.6, docs/clone-agent/08, « C3 ») : deux titulaires, chacun avec sa boîte (faux-modeles.js : « camille »
// et « lena »), qui connaissent chacun un Paul différent. Après l'ingestion, la consolidation, les brouillons, une partie du
// jeu et un tour du clone, rien de l'un n'apparaît chez l'autre : ni dans ce que l'instance garde (vecteurs, exemples,
// questions, jeu, brouillons...), ni dans ce que la passerelle envoie aux modèles pendant le travail de l'autre.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { dossier } from "../src/titulaire/lectures";
import { appel, brancherBoite, dans, ingerer, inscrire, jouer, journal, toutDechiffre, viderJournaux } from "./c3-outils";

/** Ce qui n'appartient qu'à chaque boîte : les tiers, leurs adresses, les lieux, les métiers. */
const PROPRE = {
  camille: [/Durand/, /durand-btp/, /façade/, /Weber/, /Carter/, /Tom Baker/, /baker-friends/, /famille-martin/, /\bLyon\b/, /graphic designer/, /camille@boite/],
  lena: [/Moreau/, /moreau-avocats/, /Genève/, /Hoffmann/, /Sarah Lee/, /lee-partners/, /roux-famille/, /notary/, /lena@boite/, /Léna/],
};
const trouves = (t: string, l: RegExp[]) => l.filter((x) => x.test(t)).map(String);

/**
 * Toute la vie d'un titulaire sur sa boîte, en étapes : lue, consolidée, des brouillons, une partie du jeu, un tour du clone.
 * Les étapes des deux titulaires s'entrelacent : une donnée gardée par erreur entre deux requêtes (un cache, une variable
 * commune) passerait de l'un à l'autre.
 */
const etapes = (jeton: string, titulaire: string, boite: string): (() => Promise<unknown>)[] => [
  () => brancherBoite(jeton, boite),
  () => ingerer(jeton, titulaire),
  async () => {
    await dans(titulaire, async (m) => m.sql("INSERT INTO echeances (genre, quand) VALUES ('consolidation', 0)"));
    await jouer(titulaire, "consolidation", 2);
  },
  async () => {
    await appel("/brouillons", jeton, {});
    expect(((await appel("/brouillons", jeton)).corps as unknown[]).length).toBeGreaterThan(0);
  },
  async () => {
    expect((await appel("/jeu", jeton, {})).statut).toBe(200);
    for (let i = 0; i < 3; i++) {
      const { tour } = (await appel("/jeu/tour", jeton, {})).corps;
      if (!tour) break;
      await appel("/jeu/repondre", jeton, { tour: tour.id, choix: tour.a.includes("je vous réponds demain") ? "b" : "a" });
    }
  },
  () => appel("/messages", jeton, { texte: "Réponds à Paul pour jeudi." }),
];

beforeEach(viderJournaux);

describe("deux titulaires", () => {
  it("rien de l'un n'apparaît chez l'autre, ni dans l'instance, ni dans ce qui part vers les modèles", async () => {
    const a = await inscrire("iso-camille@exemple.fr", "Camille");
    const b = await inscrire("iso-lena@exemple.fr", "Léna");

    // Les étapes alternent : A, puis B, puis A... Ce qui part vers les modèles est relevé étape par étape, pour chacun.
    const ea = etapes(a.jeton, a.titulaire, "camille");
    const eb = etapes(b.jeton, b.titulaire, "lena");
    let pendantA = "";
    let pendantB = "";
    for (let i = 0; i < ea.length; i++) {
      await viderJournaux();
      await ea[i]();
      pendantA += (await journal()).map((x) => `${x.q}\n${x.corps}`).join("\n");
      await viderJournaux();
      await eb[i]();
      pendantB += (await journal()).map((x) => `${x.q}\n${x.corps}`).join("\n");
    }

    // Chacun a bien appris de sa boîte (sinon l'essai ne prouverait rien).
    const toutA = await toutDechiffre(a.titulaire);
    const toutB = await toutDechiffre(b.titulaire);
    const ensemble = (o: Record<string, string>) => Object.values(o).join("\n");
    // Tout s'est déchiffré : aucune colonne n'échappe à la vérification.
    expect(ensemble(toutA).match(/\[illisible [^\]]+\]/g)).toBeNull();
    expect(ensemble(toutB)).not.toContain("[illisible");
    expect(trouves(ensemble(toutA), PROPRE.camille).length).toBeGreaterThan(5);
    expect(trouves(ensemble(toutB), PROPRE.lena).length).toBeGreaterThan(5);
    for (const t of ["personnes", "exemples", "styles", "vecteurs"]) {
      expect(toutA[t], `A, ${t}`).toBeTruthy();
      expect(toutB[t], `B, ${t}`).toBeTruthy();
    }

    // 1. Dans l'instance, table par table : rien de l'autre.
    const fuitesVersB = Object.fromEntries(Object.entries(toutB).map(([t, v]) => [t, trouves(v, PROPRE.camille)]).filter(([, l]) => l.length));
    const fuitesVersA = Object.fromEntries(Object.entries(toutA).map(([t, v]) => [t, trouves(v, PROPRE.lena)]).filter(([, l]) => l.length));
    expect(fuitesVersB).toEqual({});
    expect(fuitesVersA).toEqual({});
    // Les vecteurs : aucun n'est commun aux deux.
    const vecteurs = async (titulaire: string) =>
      dans(titulaire, async (m) => new Set(await Promise.all(m.sql("SELECT v_c FROM vecteurs").map((x) => m.d(x.v_c, "vecteurs:v")))));
    const va = await vecteurs(a.titulaire);
    const vb = await vecteurs(b.titulaire);
    expect(va.size).toBeGreaterThan(0);
    expect([...vb].filter((v) => va.has(v))).toEqual([]);
    // Le Paul de l'une n'est pas celui de l'autre.
    const pauls = async (titulaire: string) =>
      dans(titulaire, async (m) => Promise.all(m.sql("SELECT courriel_c FROM personnes WHERE courriel_c IS NOT NULL").map((x) => m.d(x.courriel_c, "personnes:courriel"))));
    expect((await pauls(a.titulaire)).filter((c) => c.startsWith("paul@"))).toEqual(["paul@durand-btp.example"]);
    expect((await pauls(b.titulaire)).filter((c) => c.startsWith("paul@"))).toEqual(["paul@moreau-avocats.example"]);

    // 2. Les consignes de l'un, même pour une demande qui nomme Paul, ne portent rien de l'autre.
    const db = await dans(b.titulaire, async (m) => dossier(m as never, "Réponds à Paul pour le devis de la façade à Lyon"));
    expect(trouves(`${db.stable}\n${db.variable}`, PROPRE.camille)).toEqual([]);
    const da = await dans(a.titulaire, async (m) => dossier(m as never, "Réponds à Paul pour les statuts à Genève"));
    expect(trouves(`${da.stable}\n${da.variable}`, PROPRE.lena)).toEqual([]);

    // 3. La passerelle : pendant le travail de l'une, rien de l'autre ne part vers un modèle (ni Claude, ni la maison).
    expect(trouves(pendantB, PROPRE.camille)).toEqual([]);
    expect(trouves(pendantA, PROPRE.lena)).toEqual([]);
    expect(trouves(pendantA, PROPRE.camille).length).toBeGreaterThan(0);
    expect(trouves(pendantB, PROPRE.lena).length).toBeGreaterThan(0);

    // L'annuaire commun (D1) ne garde rien d'aucune des deux boîtes.
    const annuaire = JSON.stringify((await env.ANNUAIRE.prepare("SELECT * FROM titulaires WHERE id IN (?, ?)").bind(a.titulaire, b.titulaire).all()).results);
    expect(annuaire).toContain(a.titulaire);
    expect([...trouves(annuaire, PROPRE.camille), ...trouves(annuaire, PROPRE.lena)]).toEqual([]);

    // 4. Ce que l'API montre à l'une : ses questions, ses brouillons, son jeu, ses sources ; rien de l'autre.
    for (const chemin of ["/questions", "/brouillons", "/jeu", "/sources", "/portrait", "/ingestion"]) {
      expect(trouves(JSON.stringify((await appel(chemin, b.jeton)).corps), PROPRE.camille), chemin).toEqual([]);
      expect(trouves(JSON.stringify((await appel(chemin, a.jeton)).corps), PROPRE.lena), chemin).toEqual([]);
    }
  });
});
