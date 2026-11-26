// C4 : le journal de confidentialité (docs/clone-agent/12, « Ce que le titulaire voit ») : pour chaque tâche, si elle est
// restée chez MEGGA ou si un partenaire IA externe en a vu une version pseudonymisée, et combien d'éléments ont été
// masqués ; sans jamais nommer un modèle.

import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le journal de confidentialité (C4)", () => {
  it("chaque tâche : chez MEGGA ou vue pseudonymisée par un partenaire, combien d'éléments masqués, ce qui l'a provoquée", async () => {
    const { jeton } = await inscrire("confidentialite@exemple.fr");
    // Une demande qui nomme quelqu'un : partie pseudonymisée.
    await appel("/messages", jeton, { texte: "Dis bonjour à Julie Martin de ma part, julie.martin@atelier.example" });
    // Une demande avec un IBAN : la classe A reste chez MEGGA.
    await appel("/messages", jeton, { texte: "Mon IBAN est FR76 3000 6000 0112 3456 7890 189, garde-le en tête" });
    // Un mail reçu, trié chez MEGGA : la cause dite, jamais son texte.
    await appel("/demo/mail-entrant", jeton, { de: "Lettre <info@lettre.example>", sujet: "Nouveautés", corps: "Le texte secret de la lettre." });
    const j = (await appel("/confidentialite", jeton)).corps as Json;
    expect(j.niveau).toBe("standard");
    const [tri, iban, nom] = j.taches as Json[];
    expect(nom).toMatchObject({ chez: "partenaire", cause: { genre: "demande", texte: expect.stringContaining("Dis bonjour à Julie") } });
    expect(nom.masques).toBeGreaterThan(0);
    expect(iban).toMatchObject({ chez: "megga" });
    expect(tri).toMatchObject({ chez: "megga", cause: { genre: "mail" } });
    expect(JSON.stringify(j)).not.toMatch(/Le texte secret|claude|anthropic|sonnet|haiku|opus|gpt/i);
    // L'export le donne aussi.
    expect(((await appel("/export", jeton)).corps as Json).confidentialite.taches).toHaveLength(3);
  });

  it("au niveau strict, tout reste chez MEGGA", async () => {
    const { jeton } = await inscrire("confidentialite-strict@exemple.fr");
    expect((await appel("/confidentialite", jeton, { niveau: "strict" })).statut).toBe(200);
    await appel("/messages", jeton, { texte: "Dis bonjour à Julie Martin de ma part" });
    const j = (await appel("/confidentialite", jeton)).corps as Json;
    expect(j).toMatchObject({ niveau: "strict", taches: [{ chez: "megga", masques: 0 }] });
  });
});

describe("la migration 13", () => {
  it("une instance née en version 12 : les colonnes ajoutées, et une tâche partie avant est dite partie", async () => {
    const { runInDurableObject } = await import("cloudflare:test");
    const { instanceDe } = await import("../src/porte/instances");
    const { VERSION_SCHEMA } = await import("../src/titulaire/schema");
    const { jeton, titulaire } = await inscrire("confidentialite-migration@exemple.fr");
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      e.storage.sql.exec("ALTER TABLE taches DROP COLUMN exterieur");
      e.storage.sql.exec("ALTER TABLE taches DROP COLUMN masques");
      e.storage.sql.exec("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, route) VALUES ('avant', 'titulaire', 'standard', 'finie', 1, ?, 'exterieur')", Date.now());
      e.storage.sql.exec("UPDATE reglages SET valeur = '12' WHERE cle = 'schema'");
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'schema'").one().valeur).toBe(String(VERSION_SCHEMA));
    });
    expect(((await appel("/confidentialite", jeton)).corps as Json).taches).toEqual([expect.objectContaining({ tache: "avant", chez: "partenaire", masques: 0 })]);
  });
});
