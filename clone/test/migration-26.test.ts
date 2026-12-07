// La migration 25 → 26 (src/titulaire/schema.ts) : une personne tirée des mails, confirmée par l'ancien code sans que son
// adresse ait été montrée, repasse à confirmer ; les questions sur une personne s'effacent une fois, et la consolidation les
// repose avec l'adresse.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { dans, inscrire, viderJournaux } from "./c3-outils";

/** Le réveil d'une instance, comme son constructeur : le schéma, les migrations, les index. */
const reveiller = async (titulaire: string) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
    etat.storage.sql.exec(SCHEMA);
    (o as unknown as { migrer(): void }).migrer();
    etat.storage.sql.exec(INDEX);
  });

beforeEach(viderJournaux);

describe("la migration 25 → 26", () => {
  it("efface une fois les questions sur une personne, garde les autres ; la consolidation repose la question avec l'adresse", async () => {
    const { titulaire } = await inscrire("migration-26@exemple.fr");
    const personne = await dans(titulaire, async (m: any) => {
      m.sql(
        "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, ?, 3, 0.6)",
        await m.c("Paul Durand", "personnes:nom"),
        await m.c("paul@example.com", "personnes:courriel"),
        Date.now(),
      );
      const id = m.dernier() as number;
      // Posée par l'ancien code, avant que l'adresse soit connue.
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('personne', ?, ?, 'gmail_envoyes', ?)", id, await m.c("Paul Durand : je l'ai lu dans 3 de vos mails. C'est juste ?", "questions:texte"), Date.now());
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES ('decision', 7, ?, 'apprentissage', ?)", await m.c("Une décision ?", "questions:texte"), Date.now());
      m.sql("UPDATE reglages SET valeur = '25' WHERE cle = 'schema'");
      return id;
    });

    await reveiller(titulaire);
    expect(VERSION_SCHEMA).toBe(26);
    const apres = await dans(titulaire, async (m: any) => ({
      schema: m.reglage("schema"),
      questions: m.sql("SELECT genre, ref FROM questions ORDER BY id"),
    }));
    expect(apres).toEqual({ schema: "26", questions: [{ genre: "decision", ref: 7 }] });

    // Une seule fois : une question posée après la migration reste au réveil suivant.
    const reposee = await dans(titulaire, async (m: any) => {
      const { consolider } = await import("../src/titulaire/consolidation");
      await consolider(m);
      return Promise.all(m.sql("SELECT texte_c FROM questions WHERE genre = 'personne' AND ref = ?", personne).map((q: any) => m.d(q.texte_c, "questions:texte")));
    });
    expect(reposee).toEqual(["Paul Durand (paul@example.com) : je l'ai lu dans 3 de vos mails. C'est juste ?"]);
    await reveiller(titulaire);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM questions WHERE genre = 'personne'")[0].n)).toBe(1);
  });

  it("repasse à confirmer une personne des mails confirmée avec une adresse ; garde celle de l'accueil et celle sans adresse", async () => {
    const { titulaire } = await inscrire("migration-26-confirmees@exemple.fr");
    const ids = await dans(titulaire, async (m: any) => {
      const noter = async (nom: string, courriel: string | null, source: string) => {
        m.sql(
          "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, 1, ?, 3, 1)",
          await m.c(nom, "personnes:nom"),
          courriel ? await m.c(courriel, "personnes:courriel") : null,
          source,
          Date.now(),
        );
        return m.dernier() as number;
      };
      const ids = {
        recu: await noter("Paul Durand", "paul.durand@example.org", "gmail_recus"),
        envoye: await noter("Julie Bernard", "julie@example.com", "gmail_envoyes"),
        accueil: await noter("Anne Moreau", "anne@example.com", "accueil"),
        sansAdresse: await noter("Marc Petit", null, "gmail_envoyes"),
      };
      m.sql("UPDATE reglages SET valeur = '25' WHERE cle = 'schema'");
      return ids;
    });
    const { adressesConfirmees } = await import("../src/titulaire/moteur");
    expect(await dans(titulaire, async (m: any) => [...(await adressesConfirmees(m))])).toEqual(
      expect.arrayContaining(["paul.durand@example.org", "julie@example.com", "anne@example.com"]),
    );

    await reveiller(titulaire);
    const apres = await dans(titulaire, async (m: any) => ({
      confirme: Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, m.sql("SELECT confirme FROM personnes WHERE id = ?", id)[0].confirme])),
      sures: [...(await adressesConfirmees(m))],
    }));
    expect(apres.confirme).toEqual({ recu: 0, envoye: 0, accueil: 1, sansAdresse: 1 });
    expect(apres.sures).toContain("anne@example.com");
    expect(apres.sures).not.toContain("paul.durand@example.org");
    expect(apres.sures).not.toContain("julie@example.com");
  });
});
