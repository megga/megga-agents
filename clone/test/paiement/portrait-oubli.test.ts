// Le métier d'un compte qui n'a jamais payé, effacé après 30 jours (réponse 13 de Julien, portrait/calcul.ts, oublier), en
// paiement réel simulé : la branche qui efface. Le métier, le Portrait gardé, les réponses d'une construction pas finie et le
// vecteur du métier s'effacent ; rien d'autre. Un compte qui a payé garde tout, et l'échéance ne revient pas. Le paiement
// coupé (rien d'effacé, l'échéance qui revient) est essayé dans test/portrait-accueil.test.ts.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { instanceDe } from "../../src/porte/instances";
import * as calcul from "../../src/titulaire/portrait/calcul";

type M = {
  sql(q: string, ...p: unknown[]): any[];
  c(t: string, ou: string): Promise<string>;
  d(t: string, ou: string): Promise<string>;
  poser(c: string, v: unknown): void;
  reglage(c: string): string | null;
};
const dans = async <T>(titulaire: string, f: (m: M) => Promise<T>) => runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: M }).m));

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), "cf-connecting-ip": "203.0.113.200" },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as Record<string, any> };
}

let numero = 0;
/** Un compte construit par l'onboarding K, son métier rangé, un Portrait gardé et des réponses gardées, le vecteur du métier. */
async function prepare() {
  const r = await appel("/inscription", undefined, { courriel: `portrait-oubli${++numero}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } });
  expect(r.statut).toBe(201);
  const t = r.corps as { titulaire: string; jeton: string };
  const k = await appel("/accueil/reponses", t.jeton, { parcours: "k", clone: { mascotte: "Kumo" }, travail: "Fleuriste à Bulle.", outils: [], regles: [], passees: [] });
  expect(k.statut).toBe(202);
  await dans(t.titulaire, async (m) => {
    m.poser("portrait_c", await m.c(JSON.stringify({ v: 1, cle: "p2_x", travail: "Fleuriste à Bulle." }), "reglages:portrait"));
    m.poser("construction_reponses", await m.c("{}", "reglages:construction"));
    const metier = await metierDe(m);
    expect(metier).toHaveLength(1);
    m.sql("UPDATE faits SET confirme = 1, sensible = 0 WHERE id = ?", metier[0]);
    m.sql("INSERT OR REPLACE INTO vecteurs (genre, ref, v_c) VALUES ('fait', ?, 'v')", metier[0]);
    // Un mail lu dit un autre métier : sa question cite celui du titulaire.
    m.sql("INSERT INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES ('conflit', 999, ?, 'q', 'gmail_envoyes', ?)", metier[0], Date.now());
    // Comme l'alarme : l'échéance retirée, puis jouée.
    expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ?", calcul.OUBLI)[0].n).toBe(1);
    m.sql("DELETE FROM echeances WHERE genre = ?", calcul.OUBLI);
  });
  return t;
}
async function metierDe(m: M): Promise<number[]> {
  const ids = [];
  for (const f of m.sql("SELECT id, attribut_c FROM faits WHERE source = 'accueil'")) if ((await m.d(f.attribut_c, "faits:attribut")) === "métier") ids.push(f.id);
  return ids;
}

describe("le métier d'un compte qui n'a jamais payé, paiement réel", () => {
  it("à 30 jours : le métier, le Portrait gardé, les réponses gardées et le vecteur du métier s'effacent ; rien d'autre", async () => {
    const t = await prepare();
    await dans(t.titulaire, async (m) => {
      const agents = m.sql("SELECT COUNT(*) AS n FROM agents")[0].n;
      const faitsAutres = m.sql("SELECT COUNT(*) AS n FROM faits")[0].n - 1;
      expect(calcul.jamaisPaye(m as never)).toBe(true);
      await calcul.oublier(m as never);
      expect(await metierDe(m)).toEqual([]);
      expect(m.reglage("portrait_c")).toBeNull();
      expect(m.reglage("construction_reponses")).toBeNull();
      expect(m.sql("SELECT COUNT(*) AS n FROM vecteurs WHERE genre = 'fait'")[0].n).toBe(0);
      expect(m.sql("SELECT COUNT(*) AS n FROM questions WHERE genre = 'conflit'")[0].n).toBe(0);
      expect(m.sql("SELECT COUNT(*) AS n FROM faits")[0].n).toBe(faitsAutres);
      expect(m.sql("SELECT COUNT(*) AS n FROM agents")[0].n).toBe(agents);
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ?", calcul.OUBLI)[0].n).toBe(0);
    });
  });

  it("un compte qui a payé garde tout, et l'échéance ne revient pas", async () => {
    const t = await prepare();
    await dans(t.titulaire, async (m) => {
      m.poser("abo_paye", "1");
      expect(calcul.jamaisPaye(m as never)).toBe(false);
      await calcul.oublier(m as never);
      expect(await metierDe(m)).toHaveLength(1);
      expect(m.reglage("portrait_c")).not.toBeNull();
      expect(m.reglage("construction_reponses")).not.toBeNull();
      expect(m.sql("SELECT COUNT(*) AS n FROM vecteurs WHERE genre = 'fait'")[0].n).toBe(1);
      expect(m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ?", calcul.OUBLI)[0].n).toBe(0);
    });
  });
});
