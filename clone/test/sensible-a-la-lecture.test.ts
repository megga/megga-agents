// Un fait ou un exemple gardé avant que la classe A s'élargisse porte encore l'ancienne marque (sensible = 0). Le dossier le
// rejuge à la lecture : il n'entre pas dans les consignes, et les autres demandes du compte gardent leur route.

import { beforeEach, describe, expect, it } from "vitest";
import { dossier, FAITS_STABLES } from "../src/titulaire/lectures";
import { appel, dans, inscrire, journal, type Magasin, viderJournaux } from "./c3-outils";

beforeEach(viderJournaux);

const fait = (t: string, attribut: string, valeur: string, source = "accueil", le = Date.now()) =>
  dans(t, async (m) => {
    m.sql(
      "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le) VALUES (?, ?, ?, 1, 1, 0, ?)",
      await m.c(attribut, "faits:attribut"), await m.c(valeur, "faits:valeur"), source, le,
    );
  });
const exemple = (t: string, texte: string, qualite: number) =>
  dans(t, async (m) => {
    m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le, qualite) VALUES ('mail:pro', ?, 'gmail_envoyes', ?, ?)", await m.c(texte, "exemples:texte"), Date.now(), qualite);
  });
const lu = (t: string) => dans(t, async (m) => dossier(m as unknown as Parameters<typeof dossier>[0]));
/** Une demande ordinaire part-elle encore chez un modèle extérieur ? */
const dehors = async (jeton: string) => {
  await viderJournaux();
  await appel("/messages", jeton, { texte: "Bonjour." });
  return (await journal()).some((x) => (x as unknown as { chemin: string }).chemin === "/v1/messages");
};

describe("la classe A se juge à la lecture", () => {
  for (const [attribut, valeur] of [["note", "Mon fils Tom a 8 ans"], ["salaire", "7500 CHF"], ["note", "L'école de mes enfants ferme à 16h"], ["enfants", "Léa, 8 ans"], ["syndicat", "Unia"]])
    it(`un fait noté avant (« ${attribut} : ${valeur} ») reste hors des consignes, et la demande garde sa route`, async () => {
      const { jeton, titulaire } = await inscrire(`lecture-${attribut}-${valeur.length}@exemple.fr`);
      await fait(titulaire, "ville", "Lausanne");
      expect(await dehors(jeton)).toBe(true);
      await fait(titulaire, attribut, valeur);
      const { stable, variable } = await lu(titulaire);
      expect(stable).toContain("ville: Lausanne");
      expect(stable + variable).not.toContain(valeur);
      expect(await dehors(jeton)).toBe(true);
    });

  it("un fait devenu sensible ne prend la place d'aucun autre", async () => {
    const { titulaire } = await inscrire("lecture-places@exemple.fr");
    for (let i = 0; i < FAITS_STABLES; i++) await fait(titulaire, "note", `Repère ${i}.`, "accueil", Date.now() - (1000 - i) * 1000);
    await fait(titulaire, "note", "Mon fils Tom a 8 ans");
    const { stable } = await lu(titulaire);
    expect(stable).toContain("Repère 0.");
    expect(stable).not.toContain("Tom");
  });

  it("le métier dit par le titulaire reste, comme quand il est noté ; lu dans un mail, il se juge comme tout texte", async () => {
    const dit = await inscrire("lecture-metier-dit@exemple.fr");
    await fait(dit.titulaire, "métier", "Infirmière aux urgences");
    expect((await lu(dit.titulaire)).stable).toContain("Infirmière aux urgences");
    const vu = await inscrire("lecture-metier-lu@exemple.fr");
    await fait(vu.titulaire, "métier", "Infirmière aux urgences", "gmail_envoyes");
    expect((await lu(vu.titulaire)).stable).not.toContain("Infirmière");
  });

  it("un exemple d'écriture gardé avant n'est plus montré, le suivant prend sa place", async () => {
    const { jeton, titulaire } = await inscrire("lecture-exemple@exemple.fr");
    await exemple(titulaire, "Bonjour Paul, je dois partir à 16 h, l'école de mes enfants ferme plus tôt. On se voit demain ?", 5);
    for (let i = 1; i <= 4; i++) await exemple(titulaire, `Bonjour Paul, la réunion ${i} est décalée d'une heure. On se voit demain ?`, 1);
    const { variable } = await lu(titulaire);
    expect(variable).not.toContain("mes enfants");
    for (let i = 1; i <= 4; i++) expect(variable).toContain(`la réunion ${i} est`);
    expect(await dehors(jeton)).toBe(true);
  });
});
