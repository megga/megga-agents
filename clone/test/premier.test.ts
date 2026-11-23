// Le premier service et la progression (lot C3.4) : trois brouillons de réponse aux mails reçus qui attendent, préparés
// dans l'app et jamais envoyés ; garder (corrigé ou non) ou écarter ; ce que l'ingestion a déjà appris.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";

type Json = Record<string, any>;
type Magasin = { d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[] };

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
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

const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; q: string; corps: string }[];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le premier service", () => {
  it("sans Gmail branché, rien ne se prépare", async () => {
    const { jeton } = await inscrire("premier1@exemple.fr");
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 0, raison: "compte" });
  });

  it("lit les reçus récents, propose un brouillon par mail qui attend une réponse, sans rien envoyer ni garder de corps", async () => {
    const { jeton, titulaire } = await inscrire("premier2@exemple.fr");
    await brancher(jeton);
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 1 });
    const l = (await appel("/brouillons", jeton)).corps as Json[];
    expect(l).toEqual([
      {
        id: expect.any(Number),
        de: "Julie Martin <julie@exemple.fr>",
        sujet: "Question 0",
        texte: "Bonjour Julie Martin,\n\nMerci pour votre message, je vous réponds demain.\n\nBelle journée,\nCamille",
        etat: "propose",
        lien: "https://mail.google.com/mail/?authuser=camille%40gmail.example#all/fil-r0",
      },
    ]);
    const j = await journal();
    // Une recherche des reçus récents, chaque mail lu une fois, et celui qui attend relu pour écrire : jamais d'écriture.
    expect(j.filter((x) => x.hote === "gmail.google.example").every((x) => x.chemin.startsWith("/gmail/v1/users/me/messages"))).toBe(true);
    expect(new URLSearchParams(j.find((x) => x.chemin === "/gmail/v1/users/me/messages")!.q).get("q")).toContain("newer_than:14d");
    // Vers Claude, pseudonymisé.
    const claude = j.filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);
    expect(claude).toHaveLength(1);
    expect(claude[0]).toContain("Draft the user's reply");
    expect(claude[0]).not.toMatch(/Julie|julie@exemple/);
    // Aucun corps gardé ; la source des reçus apparaît, arrêtée, dans Mes sources.
    const etat = await dans(titulaire, async (m) => ({
      corps: await Promise.all(m.sql("SELECT corps_c FROM mails WHERE source = 'gmail_recus'").map((x) => m.d(x.corps_c, "mails:corps"))),
      source: m.sql("SELECT etat FROM sources WHERE genre = 'gmail_recus'")[0]?.etat,
    }));
    expect(etat.corps.every((c) => c === "")).toBe(true);
    expect(etat.source).toBe("arretee");
    // Plus rien à préparer.
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 0, raison: "aucun" });
  });

  it("un brouillon gardé corrigé devient un exemple du titulaire ; écarté, il disparaît ; effacer les reçus l'emporte", async () => {
    const { jeton, titulaire } = await inscrire("premier3@exemple.fr");
    await brancher(jeton);
    await appel("/brouillons", jeton, {});
    const [b] = (await appel("/brouillons", jeton)).corps as Json[];
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "envoye" })).statut).toBe(400);
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "garde", texte: "Salut Julie, je regarde le devis ce soir. Bises, Camille" })).statut).toBe(200);
    const garde = (await appel("/brouillons", jeton)).corps as Json[];
    expect(garde).toEqual([expect.objectContaining({ etat: "garde", texte: "Salut Julie, je regarde le devis ce soir. Bises, Camille" })]);
    const r = await dans(titulaire, async (m) => ({
      exemple: await Promise.all(m.sql("SELECT texte_c FROM exemples WHERE source = 'retouche'").map((x) => m.d(x.texte_c, "exemples:texte"))),
      attend: m.sql("SELECT COUNT(*) AS n FROM mails WHERE attend = 1")[0].n,
    }));
    expect(r).toEqual({ exemple: ["Salut Julie, je regarde le devis ce soir. Bises, Camille"], attend: 0 });
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "ecarte" })).statut).toBe(200);
    expect((await appel("/brouillons", jeton)).corps).toEqual([]);
    await appel("/sources/arreter", jeton, { genre: "gmail_recus", effacer: true });
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM brouillons")[0].n)).toBe(0);
    expect((await appel("/brouillons/999", jeton, { etat: "garde" })).statut).toBe(400);
  });
});

describe("la progression", () => {
  it("dit ce que l'ingestion a lu et appris, en nombres", async () => {
    const { jeton, titulaire } = await inscrire("premier4@exemple.fr");
    await brancher(jeton);
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    const stub = await instanceDe(env, titulaire, "europe");
    for (let i = 0; i < 10; i++) {
      await dans(titulaire, async (m) => m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'source'"));
      const { runDurableObjectAlarm } = await import("cloudflare:test");
      await runDurableObjectAlarm(stub);
    }
    const r = (await appel("/ingestion", jeton)).corps;
    expect(r.sources.find((s: Json) => s.genre === "gmail_envoyes")).toMatchObject({ etat: "finie", lus: 25 });
    expect(r.appris).toMatchObject({ mails: 25, personnes: 2, exemples: 4 });
    expect(Object.values(r.appris).every((n) => typeof n === "number")).toBe(true);
  });
});
