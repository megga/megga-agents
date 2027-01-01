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

  it("lit les reçus récents en mémoire, propose un brouillon par mail qui attend une réponse, sans rien envoyer, garder ni apprendre", async () => {
    const { jeton, titulaire } = await inscrire("premier2@exemple.fr");
    await brancher(jeton);
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 1 });
    const l = (await appel("/brouillons", jeton)).corps as Json[];
    expect(l).toEqual([
      {
        id: expect.any(Number),
        de: "julie@exemple.fr",
        nom: null,
        sujet: "Question 0",
        texte: "Bonjour Julie Martin,\n\nMerci pour votre message, je vous réponds demain.\n\nBelle journée,\nCamille",
        etat: "propose",
        lien: "https://mail.google.com/mail/?authuser=camille%40gmail.example#all/fil-r0",
      },
    ]);
    const j = await journal();
    // Une recherche des reçus récents et chaque mail lu une fois (en mémoire : pas de seconde lecture pour écrire).
    expect(j.filter((x) => x.hote === "gmail.google.example").map((x) => x.chemin).sort()).toEqual([
      "/gmail/v1/users/me/messages",
      "/gmail/v1/users/me/messages/recu-0",
      "/gmail/v1/users/me/messages/recu-1",
      "/gmail/v1/users/me/messages/recu-2",
    ]);
    expect(new URLSearchParams(j.find((x) => x.chemin === "/gmail/v1/users/me/messages")!.q).get("q")).toContain("newer_than:14d");
    // Vers Claude, pseudonymisé.
    const claude = j.filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);
    expect(claude).toHaveLength(1);
    expect(claude[0]).toContain("Draft the user's reply");
    expect(claude[0]).not.toMatch(/Julie|julie@exemple/);
    // Seulement les en-têtes du mail du brouillon ; aucune source créée, rien d'appris (ni personne ni service).
    const etat = await dans(titulaire, async (m) => ({
      mails: await Promise.all(m.sql("SELECT source, corps_c FROM mails").map(async (x) => [x.source, await m.d(x.corps_c, "mails:corps")])),
      sources: m.sql("SELECT COUNT(*) AS n FROM sources")[0].n,
      personnes: m.sql("SELECT COUNT(*) AS n FROM personnes")[0].n,
      faits: m.sql("SELECT COUNT(*) AS n FROM faits")[0].n,
    }));
    expect(etat).toEqual({ mails: [["premier_service", ""]], sources: 0, personnes: 0, faits: 0 });
    // Plus rien à préparer.
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 0, raison: "aucun" });
  });

  it("garder un brouillon corrigé : un exemple seulement pour une vraie correction, sans adresse ; écarté, il ne revient plus", async () => {
    const { jeton, titulaire } = await inscrire("premier3@exemple.fr");
    await brancher(jeton);
    await appel("/brouillons", jeton, {});
    const [b] = (await appel("/brouillons", jeton)).corps as Json[];
    const exemples = () => dans(titulaire, async (m) => Promise.all(m.sql("SELECT texte_c FROM exemples WHERE source = 'retouche'").map((x) => m.d(x.texte_c, "exemples:texte"))));
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "envoye" })).statut).toBe(400);
    // Une virgule de plus : gardé, mais rien n'est appris.
    await appel(`/brouillons/${b.id}`, jeton, { etat: "garde", texte: b.texte.replace("Bonjour", "Bonjour,") });
    expect(await exemples()).toEqual([]);
    // Une adresse (venue du mail, peut-être) : rien n'est appris non plus.
    await appel(`/brouillons/${b.id}`, jeton, { etat: "garde", texte: "Salut Julie, j'envoie tout à compta@pirate.example ce soir. Bises, Camille" });
    expect(await exemples()).toEqual([]);
    // Une vraie correction : un exemple, un seul par brouillon.
    await appel(`/brouillons/${b.id}`, jeton, { etat: "garde", texte: "Salut Julie, je regarde le devis ce soir. Bises, Camille" });
    await appel(`/brouillons/${b.id}`, jeton, { etat: "garde", texte: "Salut Julie, je regarde le devis demain matin. Bises, Camille" });
    expect(await exemples()).toEqual(["Salut Julie, je regarde le devis demain matin. Bises, Camille"]);
    expect((await appel("/brouillons", jeton)).corps).toEqual([expect.objectContaining({ etat: "garde", texte: "Salut Julie, je regarde le devis demain matin. Bises, Camille" })]);
    // Écarté : il disparaît, ne se garde plus, et le mail n'est plus proposé.
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "ecarte" })).statut).toBe(200);
    expect((await appel(`/brouillons/${b.id}`, jeton, { etat: "garde" })).statut).toBe(400);
    expect((await appel("/brouillons", jeton)).corps).toEqual([]);
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 0, raison: "aucun" });
    expect((await appel("/brouillons/999", jeton, { etat: "garde" })).statut).toBe(400);
  });

  it("le numéro d'un brouillon effacé avec sa source ne ressert pas : corriger le suivant garde l'exemple tiré du premier", async () => {
    const { jeton, titulaire } = await inscrire("premier7@exemple.fr");
    await brancher(jeton);
    const preparer = async () => {
      expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 1 });
      return ((await appel("/brouillons", jeton)).corps as Json[])[0].id as number;
    };
    const premier = await preparer();
    await appel(`/brouillons/${premier}`, jeton, { etat: "garde", texte: "Salut Julie, je regarde le devis ce soir. Bises, Camille" });
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    expect((await appel("/sources/arreter", jeton, { genre: "gmail_recus", effacer: true })).statut).toBe(200);
    expect((await appel("/brouillons", jeton)).corps).toEqual([]);
    const suivant = await preparer();
    expect(suivant).toBeGreaterThan(premier);
    await appel(`/brouillons/${suivant}`, jeton, { etat: "garde", texte: "Salut Julie, on se voit lundi au bureau. Bises, Camille" });
    expect(await dans(titulaire, async (m) => Promise.all(m.sql("SELECT texte_c FROM exemples WHERE source = 'retouche' ORDER BY id").map((x) => m.d(x.texte_c, "exemples:texte"))))).toEqual([
      "Salut Julie, je regarde le devis ce soir. Bises, Camille",
      "Salut Julie, on se voit lundi au bureau. Bises, Camille",
    ]);
  });

  it("un clone coupé par MEGGA ne lit rien et n'écrit rien", async () => {
    const { jeton, titulaire } = await inscrire("premier5@exemple.fr");
    await brancher(jeton);
    await dans(titulaire, async (m) => m.sql("INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"));
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 0, raison: "pause" });
    expect((await journal()).filter((x) => x.hote === "gmail.google.example" || x.chemin === "/v1/messages")).toEqual([]);
  });

  it("un mail lu par l'ingestion qui attend : relu chez Gmail pour écrire ; supprimé chez Gmail, on passe au suivant", async () => {
    const { jeton, titulaire } = await inscrire("premier6@exemple.fr");
    await brancher(jeton);
    await dans(titulaire, async (m) => {
      for (const [externe, le] of [["supprime-1", 3], ["recu-0", 2]] as const)
        m.sql(
          "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, fil, source, attend) VALUES ('recu', ?, ?, ?, ?, ?, 1, 1, ?, 'fil-x', 'gmail_recus', 1)",
          await (m as any).c("Julie Martin <julie@exemple.fr>", "mails:de"),
          await (m as any).c("camille@gmail.example", "mails:a"),
          await (m as any).c("Question", "mails:sujet"),
          await (m as any).c("", "mails:corps"),
          Date.now() - le * 1000,
          externe,
        );
    });
    expect((await appel("/brouillons", jeton, {})).corps).toEqual({ prepares: 1 });
    expect(await dans(titulaire, async (m) => m.sql("SELECT externe FROM mails WHERE attend = 1"))).toEqual([]);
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
