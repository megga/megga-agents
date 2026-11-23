// L'écart dû au sas (lot C3.6, docs/clone-agent/08, « C3 ») : sur de vrais fils d'une boîte synthétique, un brouillon écrit
// vers Claude par le sas, et un autre sur les modèles maison sans sas, comparés à la vraie réponse. Avec le faux modèle,
// c'est la mécanique : des nombres seulement, rien de gardé, et la route n'existe qu'en essai. La mesure réelle se lance à
// part, sur une boîte synthétique (docs/clone-agent/17-essais-c3.md).

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import porte from "../src/index";
import { details, distance } from "../src/titulaire/ecart";
import { appel, brancherBoite, dans, ingerer, inscrire, journal, viderJournaux } from "./c3-outils";

beforeEach(viderJournaux);

describe("l'écart dû au sas", () => {
  it("compare deux brouillons à la vraie réponse, en nombres seulement, sans rien garder", async () => {
    const { jeton, titulaire } = await inscrire("sas-c3@exemple.fr");
    await brancherBoite(jeton, "camille");
    await ingerer(jeton, titulaire);
    const garde = (m: { sql(q: string): any[] }) =>
      Object.fromEntries(["brouillons", "exemples", "regles", "taches", "faits", "questions", "personnes", "mails", "a_valider"].map((t) => [t, m.sql(`SELECT COUNT(*) AS n FROM ${t}`)[0].n]));
    const avant = await dans(titulaire, async (m) => garde(m));
    await viderJournaux();
    const r = (await appel("/essais/ecart", jeton, { n: 4 })).corps;
    expect(r).toEqual({
      fils: 4,
      avec_sas: { distance: expect.any(Number), details_repris: expect.any(Number), pseudonymes_restes: 0, longueur: expect.any(Number) },
      sans_sas: { distance: expect.any(Number), details_repris: expect.any(Number), pseudonymes_restes: 0, longueur: expect.any(Number) },
      details_attendus: expect.any(Number),
      echecs: 0,
    });
    for (const c of [r.avec_sas, r.sans_sas]) {
      expect(c.distance).toBeGreaterThan(0);
      expect(c.distance).toBeLessThanOrEqual(1);
    }
    // Des nombres seulement : aucun texte du fil dans la réponse.
    expect(JSON.stringify(r)).not.toMatch(/[A-Za-z]{3,}\s[A-Za-z]{3,}/);
    // Un brouillon par fil de chaque côté : l'un vers Claude (sans le nom en clair), l'autre chez les modèles maison.
    const j = await journal();
    const claude = j.filter((x) => x.chemin === "/v1/messages" && x.corps.includes("Draft the user's reply"));
    // (le détecteur d'entités, qui relit aussi les consignes avant le sas, n'est pas un brouillon)
    const maison = j.filter((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("Draft the user's reply") && !x.corps.includes("List every value"));
    expect([claude.length, maison.length]).toEqual([4, 4]);
    expect(claude.map((x) => x.corps).join("")).not.toMatch(/Durand|Weber|Carter/);
    // Rien n'est gardé : ni brouillon, ni exemple, ni règle.
    // Rien n'est gardé : ni brouillon, ni exemple, ni règle, ni les tâches qui ont écrit les brouillons (leur fil porte le mail).
    expect(await dans(titulaire, async (m) => garde(m))).toEqual(avant);
    // Un titulaire en niveau strict n'envoie rien à Claude : pas d'écart à mesurer, aucun appel.
    await appel("/confidentialite", jeton, { niveau: "strict" });
    await viderJournaux();
    expect((await appel("/essais/ecart", jeton, { n: 2 })).corps).toEqual({ raison: "strict" });
    expect((await journal()).filter((x) => x.corps.includes("Draft the user's reply"))).toEqual([]);
  });

  it("la distance se compte en mots, et les détails sont les noms et nombres du reçu que la réponse reprend", () => {
    expect(distance("Bonjour Paul, merci.", "Bonjour Paul, merci.")).toBe(0);
    expect(distance("a b c d", "a b x d")).toBe(0.25);
    expect(distance("", "un deux")).toBe(1);
    expect(details("Bonjour, pouvez-vous m'envoyer le devis 12 pour Lyon ? Merci, Paul.", "Bonjour Paul, voici le devis 12.")).toEqual(["12", "paul"]);
    // Les noms accentués, et la signature seule sur sa ligne.
    expect(details("Bonjour, c'est pour Élodie et José.\n\nMarc", "Salut Marc, je préviens Élodie et José.")).toEqual(["elodie", "jose", "marc"]);
  });

  it("en ligne, la route de l'écart n'existe pas", async () => {
    const { jeton } = await inscrire("sas-prod-c3@exemple.fr");
    const r = await porte.fetch(
      new Request("https://clone.megga.ai/essais/ecart", { method: "POST", headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" }, body: "{}" }),
      { ...env, MODE: "production" } as never,
    );
    expect(r.status).toBe(404);
  });
});
