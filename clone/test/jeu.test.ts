// Le jeu « Qui a écrit ça ? » (lot C3.5) : deux réponses à un vrai mail reçu, la sienne et celle du clone ; cinq tours ; ce
// qui est gardé (des nombres, sa vraie réponse reconnue, ce qui cloche dit par lui) et ce qui s'efface (les textes du tour).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;
type Magasin = { d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[] };

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

async function brancher(jeton: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: u.searchParams.get("state") })).statut).toBe(200);
}

async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; corps: string }[];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le jeu « Qui a écrit ça ? »", () => {
  it("sans Gmail, rien ne commence", async () => {
    const { jeton } = await inscrire("jeu1@exemple.fr");
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 0, raison: "compte" });
    expect((await appel("/jeu", jeton)).corps).toEqual({ partie: null, tour: null, historique: [] });
  });

  it("cinq tours sur de vrais fils, jamais un fil sensible ; les textes s'effacent à chaque réponse, le résultat reste", async () => {
    const { jeton, titulaire } = await inscrire("jeu2@exemple.fr");
    await brancher(jeton);
    // Le fil 2 parle de santé : passé.
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 5 });
    const fils = await dans(titulaire, async (m) => m.sql("SELECT fil, de_c, a_c FROM jeu_tours ORDER BY rang"));
    expect(fils.map((x) => x.fil)).not.toContain("fil-2");
    expect(fils.every((x) => x.de_c === null && x.a_c === null)).toBe(true);
    let trompes = 0;
    for (let rang = 1; rang <= 5; rang++) {
      const { tour } = (await appel("/jeu/tour", jeton, {})).corps;
      expect(tour).toMatchObject({ rang, sujet: expect.stringMatching(/^Devis \d+$/), recu: expect.stringContaining("devis") });
      const reponses = [tour.a, tour.b];
      // La sienne : celle qu'il a envoyée ; celle du clone, écrite pour ce mail.
      expect(reponses.some((r: string) => /^Bonjour Paul,|^Salut Julie,|^Bonjour Paul,\s/.test(r) && /devis \d+/.test(r)) || reponses.some((r: string) => r.includes("noté"))).toBe(true);
      expect(reponses.some((r: string) => r.includes("je vous réponds demain"))).toBe(true);
      const sienne = tour.a.includes("je vous réponds demain") ? "b" : "a";
      // Le titulaire se trompe aux tours 2 et 4, et dit ce qui cloche une fois.
      const choix = rang % 2 ? sienne : sienne === "a" ? "b" : "a";
      if (choix !== sienne) trompes++;
      const r = (await appel("/jeu/repondre", jeton, { tour: tour.id, choix, ...(rang === 1 ? { remarque: "Je ne dis jamais « je vous réponds demain »." } : {}) })).corps;
      expect(r).toEqual({ juste: choix === sienne, vrai: sienne, finie: rang === 5 });
      // Le tour joué ne garde aucun texte.
      expect(await dans(titulaire, async (m) => m.sql("SELECT de_c, sujet_c, recu_c, a_c, b_c FROM jeu_tours WHERE id = ?", tour.id)[0])).toEqual({ de_c: null, sujet_c: null, recu_c: null, a_c: null, b_c: null });
      expect((await appel("/jeu/repondre", jeton, { tour: tour.id, choix: "a" })).statut).toBe(400);
    }
    const e = (await appel("/jeu", jeton)).corps;
    expect(e.partie).toMatchObject({ tours: 5, trompes, finie: true });
    expect(e.historique).toEqual([{ le: expect.any(String), tours: 5, trompes }]);
    // Ce qui est appris : ses vraies réponses reconnues (trois), et sa remarque, une préférence d'écriture.
    const appris = await dans(titulaire, async (m) => ({
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'jeu'")[0].n,
      regles: await Promise.all(m.sql("SELECT texte_c, dure FROM regles").map(async (x) => [await m.d(x.texte_c, "regles:texte"), x.dure])),
    }));
    expect(appris).toEqual({ exemples: 3, regles: [["Je ne dis jamais « je vous réponds demain ».", 0]] });
    const { dossier } = await import("../src/titulaire/lectures");
    const d = await dans(titulaire, async (m) => dossier(m as never));
    expect(d.stable).toContain("said by them (mails): Je ne dis jamais");
    expect(d.stable).not.toContain("Their firm rules");
    // Rien n'a été écrit chez Google : des lectures seulement.
    expect((await journal()).filter((x) => x.hote === "gmail.google.example").every((x) => /^\/gmail\/v1\/users\/me\/(messages|threads)/.test(x.chemin))).toBe(true);
    // La partie finie, plus de tour.
    expect((await appel("/jeu/tour", jeton, {})).corps).toEqual({ tour: null, raison: "aucun" });
  });

  it("trois parties par jour au plus ; une nouvelle partie clôt l'ancienne et efface ses textes", async () => {
    const { jeton, titulaire } = await inscrire("jeu3@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    await appel("/jeu/tour", jeton, {});
    await appel("/jeu", jeton, {});
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_tours WHERE a_c IS NOT NULL")[0].n)).toBe(0);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_parties WHERE finie = 0")[0].n)).toBe(1);
    await appel("/jeu", jeton, {});
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 0, raison: "limite" });
    expect((await appel("/jeu/repondre", jeton, { tour: 1, choix: "c" })).statut).toBe(400);
  });
});
