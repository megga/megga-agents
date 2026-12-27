// La migration 36 → 37 (src/titulaire/schema.ts) : une question sur une personne, passée d'une fiche à l'autre par l'ancien code,
// s'efface avec les autres du même genre ; la consolidation la repose, avec le nom et l'adresse de sa fiche.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { consolider } from "../src/titulaire/consolidation";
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

it("la migration 36 → 37 efface une fois les questions sur une personne, garde les autres ; la nuit les repose avec la bonne fiche", async () => {
  const { titulaire } = await inscrire("migration-37@exemple.fr");
  await dans(titulaire, async (m: any) => {
    m.sql(
      "INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le, vu, certitude) VALUES (?, ?, 'gmail_envoyes', 0, ?, 3, 0.6)",
      await m.c("Paul Durand", "personnes:nom"),
      await m.c("paul@example.com", "personnes:courriel"),
      Date.now(),
    );
    const ref = m.dernier();
    for (const [genre, r, texte] of [["personne", ref, "Anne Petit (anne@example.com) : … C'est juste ?"], ["decision", 7, "Une décision ?"]] as const)
      m.sql("INSERT INTO questions (genre, ref, texte_c, source, cree_le) VALUES (?, ?, ?, 'gmail_envoyes', ?)", genre, r, await m.c(texte, "questions:texte"), Date.now());
    m.sql("UPDATE reglages SET valeur = '36' WHERE cle = 'schema'");
  });
  const questions = () =>
    dans(titulaire, (m: any) => Promise.all(m.sql("SELECT genre, texte_c FROM questions ORDER BY genre").map(async (q: any) => [q.genre, await m.d(q.texte_c, "questions:texte")])));

  await reveiller(titulaire);
  expect(await dans(titulaire, async (m: any) => m.reglage("schema"))).toBe(String(VERSION_SCHEMA));
  expect(await questions()).toEqual([["decision", "Une décision ?"]]);

  await dans(titulaire, async (m: any) => consolider(m));
  const reposees = [["decision", "Une décision ?"], ["personne", "Paul Durand (paul@example.com) : je l'ai lu dans 3 de vos mails. C'est juste ?"]];
  expect(await questions()).toEqual(reposees);
  // Une seule fois : elle reste au réveil suivant.
  await reveiller(titulaire);
  expect(await questions()).toEqual(reposees);
});
