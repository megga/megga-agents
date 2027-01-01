// Un fait ou un exemple gardé avant que la classe A s'élargisse porte encore l'ancienne marque (sensible = 0). Le dossier le
// rejuge à la lecture : il n'entre pas dans les consignes, et les autres demandes du compte gardent leur route.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { contientA } from "../passerelle/src/classes";
import { instanceDe } from "../src/porte/instances";
import { extraireLot } from "../src/titulaire/extraction";
import { faire } from "../src/titulaire/faire";
import { dossier, FAITS_STABLES } from "../src/titulaire/lectures";
import { vectoriser } from "../src/titulaire/sens";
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
const outil = (m: Magasin, nom: string, e: Record<string, unknown> = {}) => faire(m as unknown as Parameters<typeof faire>[0], nom, e);
const lu = (t: string) => dans(t, async (m) => dossier(m as unknown as Parameters<typeof dossier>[0]));
/** Une demande ordinaire part-elle encore chez un modèle extérieur ? */
const dehors = async (jeton: string) => {
  await viderJournaux();
  await appel("/messages", jeton, { texte: "Bonjour." });
  return (await journal()).some((x) => (x as unknown as { chemin: string }).chemin === "/v1/messages");
};

describe("la classe A se juge à la lecture", () => {
  for (const [attribut, valeur] of [["note", "Mon fils Tom a 8 ans"], ["salaire", "7500 CHF"], ["note", "L'école de mes enfants ferme à 16h"], ["enfants", "Léa, 8 ans"], ["syndicat", "Unia"], ["garde", "alternée"], ["membre de", "Unia"]])
    it(`un fait noté avant (« ${attribut} : ${valeur} ») reste hors des consignes, et la demande garde sa route`, async () => {
      const { jeton, titulaire } = await inscrire(`lecture-${attribut.replace(" ", "-")}-${valeur.length}@exemple.fr`);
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

  it("le lien sensible d'une personne est tu, son nom et son adresse restent", async () => {
    const { jeton, titulaire } = await inscrire("lecture-personne@exemple.fr");
    await dans(titulaire, async (m) => {
      for (const [nom, lien, courriel] of [["Tom", "mon fils, 8 ans", "tom@exemple.fr"], ["Alma", "ma comptable", null]])
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le) VALUES (?, ?, ?, 0, 'accueil', 1, ?)",
          await m.c(nom as string, "personnes:nom"), courriel ? await m.c(courriel, "personnes:courriel") : null, await m.c(lien as string, "personnes:lien"), Date.now(),
        );
    });
    const { variable } = await lu(titulaire);
    expect(variable).toContain("Tom, tom@exemple.fr");
    expect(variable).not.toContain("8 ans");
    expect(variable).toContain("Alma, ma comptable");
    expect(await dehors(jeton)).toBe(true);
  });

  it("un trait de style devenu sensible est tu, les autres restent", async () => {
    const { titulaire } = await inscrire("lecture-style@exemple.fr");
    await dans(titulaire, async (m) => {
      for (const [contexte, t] of [["mail:pro", "Phrases courtes."], ["mail:proche", "Parle de l'école de ses enfants."]])
        m.sql("INSERT INTO styles (contexte, description_c, maj_le) VALUES (?, ?, ?)", contexte, await m.c(t, "styles:description"), Date.now());
    });
    const { stable } = await lu(titulaire);
    expect(stable).toContain("Phrases courtes.");
    expect(stable).not.toContain("enfants");
  });

  it("une règle avec un détail sensible se redit sans lui avant d'être notée ; une règle déjà là reste", async () => {
    const { titulaire } = await inscrire("lecture-regle@exemple.fr");
    const { redite, notee } = await dans(titulaire, async (m) => {
      return {
        redite: await outil(m, "noter_regle", { texte: "Mon fils Tom a 8 ans, aucun rendez-vous après 16 h" }),
        notee: await outil(m, "noter_regle", { texte: "Aucun rendez-vous après 16 h" }),
      };
    });
    expect(redite).toMatch(/^Not recorded/);
    expect(contientA(redite as string)).toBe(false);
    expect(notee).toMatch(/^Noted/);
    await dans(titulaire, async (m) => m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, NULL, 1, ?)", await m.c("Pas de réunion le mercredi, l'école de mes enfants ferme à midi", "regles:texte"), Date.now()));
    const { stable } = await lu(titulaire);
    expect(stable).toContain("Aucun rendez-vous après 16 h");
    expect(stable).not.toContain("Tom");
    expect(stable).toContain("Pas de réunion le mercredi");
  });

  it("un fait coupé en deux par l'extraction est marqué sensible dès qu'il est noté", async () => {
    const { titulaire } = await inscrire("lecture-extraction@exemple.fr");
    const marques = await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, source) VALUES ('envoye', ?, ?, ?, ?, ?, 1, 0, 'ext-1', 'gmail_envoyes')",
        await m.c("camille@exemple.fr", "mails:de"), await m.c("Paul <paul@exemple.fr>", "mails:a"), await m.c("Demain", "mails:sujet"), await m.c("Bonjour,\n\nÀ demain.", "mails:corps"), Date.now(),
      );
      const faits = [{ attribut: "garde", valeur: "alternée", mail: 1 }, { attribut: "membre de", valeur: "Unia", mail: 1 }, { attribut: "ville", valeur: "Lyon", mail: 1 }];
      const generer = async () => ({ cout: 0, route: "maison", arret: "fin", blocs: [{ type: "texte", texte: JSON.stringify({ faits }) }] });
      const avecModele = new Proxy(m as any, { get: (t, k) => (k === "env" ? { ...t.env, PASSERELLE: { generer } } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
      await extraireLot(avecModele, m.sql("SELECT id, de_c, a_c, sujet_c, corps_c, source, le FROM mails") as never, false);
      return Promise.all(m.sql("SELECT valeur_c, sensible FROM faits ORDER BY id").map(async (x: any) => [await m.d(x.valeur_c, "faits:valeur"), x.sensible]));
    });
    expect(marques).toEqual([["alternée", 1], ["Unia", 1], ["Lyon", 0]]);
  });

  it("des faits devenus sensibles, plus proches de la demande, n'empêchent pas d'en lire un autre", async () => {
    const { titulaire } = await inscrire("lecture-proches@exemple.fr");
    const vieux = Date.now() - 10_000_000;
    await fait(titulaire, "note", "Devis menuiserie : Alma garde les clefs, ouvre le lundi", "accueil", vieux);
    for (let i = 0; i < 6; i++) await fait(titulaire, "devis menuiserie", `mon salaire ${i}`, "accueil", vieux + i);
    for (let i = 0; i < FAITS_STABLES; i++) await fait(titulaire, "note", `Repère ${i}.`);
    const { variable, stable } = await dans(titulaire, async (m) => {
      await vectoriser(m as never);
      return dossier(m as never, "devis menuiserie");
    });
    expect(stable).not.toContain("Alma");
    expect(variable).toContain("Alma garde les clefs");
    expect(variable).not.toContain("salaire");
  });

  it("un outil souhaité dit avec un détail sensible est tu, les autres restent", async () => {
    const { titulaire } = await inscrire("lecture-outils@exemple.fr");
    await dans(titulaire, async (m) => (m as any).poser("outils_souhaites", await m.c(JSON.stringify(["notion", "suivi de mon diabète"]), "reglages:outils")));
    const { stable, variable } = await lu(titulaire);
    expect(stable + variable).toContain("notion");
    expect(stable + variable).not.toContain("diabète");
  });

  it("le portrait montré au modèle tait un lien et une mission sensibles, et une règle ne s'y corrige pas vers un détail sensible", async () => {
    const { titulaire } = await inscrire("lecture-portrait@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO personnes (nom_c, lien_c, tutoiement, source, confirme, cree_le) VALUES (?, ?, 0, 'accueil', 1, ?)",
        await m.c("Tom", "personnes:nom"), await m.c("mon fils, 8 ans", "personnes:lien"), Date.now(),
      );
      for (const d of ["Trier les devis", "Suivre la garde alternée de Tom"])
        m.sql("INSERT INTO missions (description_c, domaine, cree_le) VALUES (?, 'mails', ?)", await m.c(d, "missions:description"), Date.now());
      m.sql("INSERT INTO regles (texte_c, domaine, dure, cree_le) VALUES (?, NULL, 1, ?)", await m.c("Aucun rendez-vous après 16 h", "regles:texte"), Date.now());
      const id = m.sql("SELECT id FROM regles")[0].id;
      const montre = await outil(m, "montrer_portrait");
      const refusee = await outil(m, "corriger_portrait", { genre: "regle", id, valeur: "Aucun rendez-vous après 16 h, l'école de mes enfants ferme" });
      const gardee = await m.d(m.sql("SELECT texte_c FROM regles")[0].texte_c, "regles:texte");
      const corrigee = await outil(m, "corriger_portrait", { genre: "regle", id, valeur: "Aucun rendez-vous après 15 h" });
      return { montre, refusee, gardee, corrigee };
    });
    expect(r.montre).toMatch(/personne \d+: Tom\n/);
    expect(r.montre).toContain("Trier les devis");
    expect(r.montre).not.toContain("alternée");
    expect(r.refusee).toMatch(/^Not recorded/);
    expect(r.gardee).toBe("Aucun rendez-vous après 16 h");
    expect(r.corrigee).toBe("Corrected.");
  });

  it("la route des règles refuse un détail sensible, sans le répéter", async () => {
    const { titulaire } = await inscrire("lecture-route-regle@exemple.fr");
    const r = await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
      const i = o as unknown as { ajouterRegle(r: { texte: string }): Promise<number> };
      return { refus: await i.ajouterRegle({ texte: "Mon fils Tom a 8 ans, rien après 16 h" }).catch((e: Error) => e.message), id: await i.ajouterRegle({ texte: "Rien après 16 h" }) };
    });
    expect(r.refus).toBe("règle invalide : à redire sans le détail personnel");
    expect(r.id).toBeGreaterThan(0);
  });

  it("une règle qui protège un sujet privé se redit avec un mot plus large, qui se note", async () => {
    const { titulaire } = await inscrire("lecture-protection@exemple.fr");
    const r = await dans(titulaire, async (m) => ({
      avocat: await outil(m, "noter_regle", { texte: "Ne jamais répondre à mon avocat sans me demander" }),
      conseils: await outil(m, "noter_regle", { texte: "Ne jamais répondre à mes conseils sans me demander" }),
    }));
    expect(r.avocat).toContain("a broader word");
    expect(contientA(r.avocat)).toBe(false);
    expect(r.conseils).toMatch(/^Noted/);
  });
});
