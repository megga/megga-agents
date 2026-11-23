// Les boîtes synthétiques (lot C3.6, docs/clone-agent/08, « C3 ») : une boîte entière, avec des tiers en trois langues et
// deux registres, lue et extraite de bout en bout. L'extraction range les styles par langue et registre, les personnes avec
// leur lien, les faits ; chaque élément avec sa source, le mail d'où il vient et une certitude qui grandit avec les mails.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { certitudeDe } from "../src/titulaire/extraction";
import { appel, brancherBoite, dans, ingerer, inscrire, viderJournaux } from "./c3-outils";

beforeEach(viderJournaux);

describe("une boîte synthétique (fr, en, de ; pro, proche)", () => {
  it("range les styles par langue et registre, les personnes, les faits, chacun avec sa source et sa certitude", async () => {
    const { jeton, titulaire } = await inscrire("boite-camille@exemple.fr");
    await brancherBoite(jeton, "camille");
    await ingerer(jeton, titulaire);
    const s = Object.fromEntries(((await appel("/sources", jeton)).corps as any[]).map((x) => [x.genre, x]));
    expect(s.gmail_envoyes).toMatchObject({ etat: "finie", lus: 30 });
    expect(s.gmail_recus).toMatchObject({ etat: "finie", lus: 15 });

    const etat = await dans(titulaire, async (m) => {
      const d = (v: string | null, ou: string) => (v ? m.d(v, ou) : Promise.resolve(null));
      const styles: Record<string, { description: string; source: string }> = {};
      for (const x of m.sql("SELECT contexte, description_c, source FROM styles")) styles[x.contexte] = { description: (await d(x.description_c, "styles:description"))!, source: x.source };
      const personnes = [];
      for (const x of m.sql("SELECT * FROM personnes ORDER BY id"))
        personnes.push({ nom: await d(x.nom_c, "personnes:nom"), courriel: await d(x.courriel_c, "personnes:courriel"), lien: await d(x.lien_c, "personnes:lien"), tutoiement: !!x.tutoiement, source: x.source, vu: x.vu, certitude: x.certitude, confirme: x.confirme });
      const faits = [];
      for (const x of m.sql("SELECT * FROM faits ORDER BY id"))
        faits.push({ attribut: await d(x.attribut_c, "faits:attribut"), valeur: await d(x.valeur_c, "faits:valeur"), source: x.source, ref: x.ref, vu: x.vu, certitude: x.certitude, confirme: x.confirme });
      const exemples = [];
      for (const x of m.sql("SELECT * FROM exemples ORDER BY id")) exemples.push({ texte: await d(x.texte_c, "exemples:texte"), contexte: x.contexte, source: x.source, ref: x.ref });
      const decisions = m.sql("SELECT source, ref, vu, certitude FROM decisions");
      const refs = new Map(m.sql("SELECT id, source FROM mails").map((x) => [x.id, x.source]));
      const corps = await Promise.all(m.sql("SELECT corps_c FROM mails").map((x) => d(x.corps_c, "mails:corps")));
      return { styles, personnes, faits, exemples, decisions, refs: Object.fromEntries(refs), corpsVides: corps.every((c) => !c), attend: m.sql("SELECT COUNT(*) AS n FROM mails WHERE attend = 1")[0].n };
    });

    // Les styles : un par langue et registre, tirés des envoyés, avec la formule d'appel et la signature de chacun.
    expect(Object.keys(etat.styles).filter((k) => k.startsWith("mail:")).sort()).toEqual(["mail:de:pro", "mail:en:pro", "mail:en:proche", "mail:fr:pro", "mail:fr:proche"]);
    expect(etat.styles["mail:de:pro"].description).toMatch(/ouverture: Hallo.*cloture: Viele Grüße/);
    expect(etat.styles["mail:en:pro"].description).toMatch(/ouverture: Hi.*cloture: Best regards/);
    expect(etat.styles["mail:en:proche"].description).toMatch(/ouverture: Hey.*cloture: Cheers/);
    expect(etat.styles["mail:fr:proche"].description).toMatch(/ouverture: Coucou.*cloture: Bisous/);
    expect(etat.styles["mail:fr:pro"].description).toMatch(/ouverture: Bonjour.*cloture: Cordialement/);
    expect(Object.values(etat.styles).every((x) => x.source === "gmail_envoyes")).toBe(true);

    // Les personnes : les cinq tiers, avec leur lien, le tutoiement, vus dans six envoyés chacun (puis leurs reçus) ;
    // la facture n'en fait qu'une personne des reçus ; le titulaire lui-même n'en est jamais une.
    const tiers = etat.personnes.filter((p) => p.source === "gmail_envoyes");
    expect(tiers.map((p) => [p.nom, p.lien, p.tutoiement])).toEqual([
      ["Paul Durand", "client", false],
      ["Anna Weber", "colleague", true],
      ["John Carter", "client", false],
      ["Maman", "famille", true],
      ["Tom Baker", "friend", true],
    ]);
    for (const p of tiers) {
      expect(p.vu).toBeGreaterThanOrEqual(6);
      expect(p.certitude).toBe(certitudeDe(p.vu));
      expect(p.confirme).toBe(0);
    }
    expect(etat.personnes.filter((p) => p.source === "gmail_recus").map((p) => p.nom)).toEqual(["Free"]);
    expect(etat.personnes.some((p) => /boite\.example/.test(p.courriel ?? ""))).toBe(false);

    // Les faits : chacun tient au mail d'où il vient, à sa source, et sa certitude grandit avec les mails qui le disent.
    const fait = (a: string) => etat.faits.filter((f) => f.attribut === a);
    expect(fait("ville")).toEqual([expect.objectContaining({ valeur: "Lyon", source: "gmail_envoyes", vu: 2, certitude: certitudeDe(2), confirme: 0 })]);
    expect(fait("métier")).toEqual([expect.objectContaining({ valeur: "graphic designer", source: "gmail_envoyes", vu: 2, certitude: certitudeDe(2) })]);
    expect(fait("service utilisé")).toEqual([expect.objectContaining({ valeur: "Free", source: "gmail_recus", vu: 1, certitude: certitudeDe(1) })]);
    for (const f of etat.faits) expect(etat.refs[f.ref]).toBe(f.source);

    // Les exemples : des passages tels quels, dans les deux registres, chacun avec son mail ; deux par lot au plus.
    expect(etat.exemples.length).toBeGreaterThan(0);
    expect(etat.exemples.length).toBeLessThanOrEqual(4);
    expect(new Set(etat.exemples.map((x) => x.contexte))).toEqual(new Set(["mail:pro", "mail:proche"]));
    for (const x of etat.exemples) expect(etat.refs[x.ref]).toBe("gmail_envoyes");
    // Les décisions : le devis envoyé, vu dans plusieurs mails.
    expect(etat.decisions).toEqual([expect.objectContaining({ source: "gmail_envoyes", vu: 2, certitude: certitudeDe(2) })]);
    for (const x of etat.decisions) expect(etat.refs[x.ref]).toBe("gmail_envoyes");
    // Rien de brut ne reste ; les questions des tiers attendent une réponse, pas les factures.
    expect(etat.corpsVides).toBe(true);
    expect(etat.attend).toBe(14);
    // L'extraction est restée sur les modèles maison.
    expect((await (await env.FAUX.fetch("https://x/__journal")).json() as any[]).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
  });
});
