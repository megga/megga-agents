// L'envoi rejouable (lot 2 de solidité, titulaire/envois.ts) : le même identifiant renvoyé ne relance ni tâche ni crédit ;
// il rend ce qui est déjà écrit, « en_cours » tant que la tâche tourne, « inconnu » quand l'instance s'est arrêtée pendant
// sa tâche. GET /envoi relit cet état sans rien relancer. La création d'un agent suit la même règle.

import { env, evictDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { ENVOIS } from "../src/titulaire/envois";
import { appel, dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const nTaches = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM taches"))[0].n as number;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const echangesApp = async (jeton: string, chemin = "/conversation") => ((await appel(chemin, jeton)).corps as Json[]).filter((x) => x.canal === "app").map((x) => [x.auteur, x.texte]);

const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const retenir = (...mots: string[]) => retenue({ mots, remettre: true });
const relacher = () => retenue({ mot: null });
async function attendreRetenue(): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues >= 1) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}
const lancer = (jeton: string, chemin: string, texte: string) =>
  SELF.fetch(`https://clone.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte }) }).then(
    async (r) => ({ statut: r.status, corps: (await r.json()) as Json }),
  );
const etat = async (jeton: string, envoi: string) => {
  const r = await SELF.fetch(`https://clone.megga.ai/envoi?envoi=${envoi}`, { headers: { authorization: `Bearer ${jeton}` } });
  return { statut: r.status, corps: (await r.json()) as Json };
};

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("un message renvoyé avec le même identifiant", () => {
  for (const chez of ["le clone", "un agent"] as const)
    it(`chez ${chez} : une tâche, un crédit ; le renvoi rend la réponse déjà écrite, sans rien relancer`, async () => {
      const { jeton, titulaire } = await inscrire(`envoi-fini-${chez === "le clone" ? "clone" : "agent"}@exemple.fr`);
      if (chez === "un agent") expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
      const chemin = chez === "le clone" ? "/messages" : "/agents/2/messages";
      const lecture = chez === "le clone" ? "/conversation" : "/agents/2/conversation";
      const avant = await utilises(titulaire);

      const r1 = await appel(`${chemin}?envoi=envoi-fini-0001`, jeton, { texte: "Bonjour." });
      expect(r1.statut).toBe(200);
      expect(r1.corps.reponse).toBeTruthy();
      expect(r1.corps.rejoue).toBeUndefined();
      expect(await utilises(titulaire)).toBe(avant + 1);

      // Renvoyé (la console a coupé, le titulaire réessaie) : la même réponse, relue dans la conversation ; rien de plus.
      const r2 = await appel(`${chemin}?envoi=envoi-fini-0001`, jeton, { texte: "Bonjour." });
      expect(r2.statut).toBe(200);
      expect(r2.corps).toMatchObject({ reponse: r1.corps.reponse, rejoue: "fini", credits: 0, actions: [] });
      expect(await utilises(titulaire)).toBe(avant + 1);
      expect(await nTaches(titulaire)).toBe(1);
      expect((await echangesApp(jeton, lecture)).map((e) => e[0])).toEqual(["titulaire", "clone"]);
      expect(await compteur(titulaire, "envois_rejoues")).toBe(1);
      // Rien du texte dans la table des envois.
      expect(JSON.stringify(await lignes(titulaire, "SELECT * FROM envois"))).not.toContain("Bonjour");

      // Un autre identifiant, ou aucun : un nouvel envoi, comme avant.
      expect((await appel(`${chemin}?envoi=envoi-fini-0002`, jeton, { texte: "Bonjour." })).corps.rejoue).toBeUndefined();
      expect((await appel(chemin, jeton, { texte: "Bonjour." })).corps.rejoue).toBeUndefined();
      expect(await nTaches(titulaire)).toBe(3);
    });

  it("pendant sa tâche : « en_cours », sans seconde tâche ; GET /envoi le dit aussi, puis la réponse une fois finie", async () => {
    const { jeton, titulaire } = await inscrire("envoi-en-cours@exemple.fr");
    await retenir("zz-envoi-cours");
    const p = lancer(jeton, "/messages?envoi=envoi-cours-0001", "Où en est le dossier zz-envoi-cours ?");
    await attendreRetenue();
    expect((await appel("/messages?envoi=envoi-cours-0001", jeton, { texte: "Où en est le dossier zz-envoi-cours ?" })).corps).toEqual({ reponse: "", actions: [], credits: 0, rejoue: "en_cours" });
    expect(await etat(jeton, "envoi-cours-0001")).toEqual({ statut: 200, corps: { reponse: "", actions: [], credits: 0, rejoue: "en_cours" } });
    expect(await nTaches(titulaire)).toBe(1);
    await relacher();
    const r = await p;
    expect(r.statut).toBe(200);
    expect(await etat(jeton, "envoi-cours-0001")).toEqual({ statut: 200, corps: expect.objectContaining({ reponse: r.corps.reponse, rejoue: "fini" }) });
    expect(await nTaches(titulaire)).toBe(1);
  });

  it("l'instance arrêtée pendant sa tâche : « inconnu », jamais relancé ; arrêtée avant la file : il repart", async () => {
    const { jeton, titulaire } = await inscrire("envoi-inconnu@exemple.fr");
    // L'état d'une instance arrêtée pendant la tâche : l'envoi reçu, sa tâche partie, sa demande gardée à part, aucune réponse.
    await retenir("zz-envoi-perdu");
    const p = lancer(jeton, "/messages?envoi=envoi-perdu-0001", "Le dossier zz-envoi-perdu ?");
    await attendreRetenue();
    const photo = await dans(titulaire, async (m) => ({
      envois: m.sql("SELECT * FROM envois"),
      taches: m.sql("SELECT * FROM taches"),
      demandes: m.sql("SELECT * FROM demandes_en_vol"),
    }));
    expect(photo.envois).toMatchObject([{ id: "envoi-perdu-0001", genre: "message", agent: 1, etat: "recu", tache: photo.taches[0].id }]);
    await relacher();
    await p;
    await dans(titulaire, async (m) => {
      for (const t of ["envois", "taches", "demandes_en_vol", "echanges"]) m.sql(`DELETE FROM ${t}`);
      for (const [t, rangs] of [["envois", photo.envois], ["taches", photo.taches], ["demandes_en_vol", photo.demandes]] as const)
        for (const l of rangs) {
          const cols = Object.keys(l);
          m.sql(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => l[c]));
        }
    });
    await evictDurableObject(await instanceDe(env, titulaire, "europe"));
    const n = await nTaches(titulaire);
    expect((await appel("/messages?envoi=envoi-perdu-0001", jeton, { texte: "Le dossier zz-envoi-perdu ?" })).corps).toEqual({ reponse: "", actions: [], credits: 0, rejoue: "inconnu" });
    expect((await etat(jeton, "envoi-perdu-0001")).corps.rejoue).toBe("inconnu");
    expect(await nTaches(titulaire)).toBe(n);
    // Le réveil a rendu la demande à la conversation (orphelines.ts) ; le renvoi n'en ajoute pas.
    expect((await echangesApp(jeton)).map((e) => e[0])).toEqual(["titulaire"]);

    // Reçu sans tâche (l'instance s'est arrêtée pendant qu'il attendait la file) : rien n'a commencé, il repart.
    await lignes(titulaire, "INSERT INTO envois (id, genre, agent, tache, etat, le) VALUES ('envoi-file-0001', 'message', 1, NULL, 'recu', ?)", Date.now());
    expect((await etat(jeton, "envoi-file-0001")).statut).toBe(404);
    const r = await appel("/messages?envoi=envoi-file-0001", jeton, { texte: "Bonjour." });
    expect(r.corps.rejoue).toBeUndefined();
    expect(r.corps.reponse).toBeTruthy();
    expect(await nTaches(titulaire)).toBe(n + 1);
  });

  it("refusé : un identifiant mal formé (400), celui d'une autre conversation (« inconnu »), un agent introuvable (oublié)", async () => {
    const { jeton, titulaire } = await inscrire("envoi-refus@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    for (const mauvais of ["court", "a/b/c/d/e/f", "x".repeat(65), "envoi%20avec%20espaces"])
      expect((await appel(`/messages?envoi=${mauvais}`, jeton, { texte: "Bonjour." })).statut, mauvais).toBe(400);
    expect((await etat(jeton, "court")).statut).toBe(400);
    expect(await nTaches(titulaire)).toBe(0);

    expect((await appel("/messages?envoi=envoi-croise-01", jeton, { texte: "Bonjour." })).statut).toBe(200);
    // Le même identifiant vers un autre agent : rien ne part, rien n'est rendu de l'autre conversation.
    expect((await appel("/agents/2/messages?envoi=envoi-croise-01", jeton, { texte: "Bonjour." })).corps).toEqual({ reponse: "", actions: [], credits: 0, rejoue: "inconnu" });
    expect(await nTaches(titulaire)).toBe(1);

    expect((await appel("/agents/9/messages?envoi=envoi-absent-01", jeton, { texte: "Bonjour." })).statut).toBe(404);
    expect(await lignes(titulaire, "SELECT id FROM envois WHERE id = 'envoi-absent-01'")).toEqual([]);
    expect((await etat(jeton, "envoi-jamais-01")).statut).toBe(404);
  });

  it("avec des pièces : le renvoi ne redépose rien", async () => {
    const { jeton, titulaire } = await inscrire("envoi-pieces@exemple.fr");
    const envoyer = async () => {
      const f = new FormData();
      f.append("texte", "Lis ça.");
      f.append("pieces", new File([new TextEncoder().encode("Le devis du tamanoir.")], "devis.txt", { type: "text/plain" }));
      const r = await SELF.fetch("https://clone.megga.ai/messages?envoi=envoi-pieces-01", { method: "POST", headers: { authorization: `Bearer ${jeton}` }, body: f });
      return { statut: r.status, corps: (await r.json()) as Json };
    };
    const r1 = await envoyer();
    expect(r1.statut).toBe(200);
    const r2 = await envoyer();
    expect(r2.corps).toMatchObject({ reponse: r1.corps.reponse, rejoue: "fini" });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM documents")).toEqual([{ n: 1 }]);
    expect(await nTaches(titulaire)).toBe(1);
  });

  it(`gardés ${ENVOIS.ttl / 3600_000} heures, ${ENVOIS.max} clos au plus ; un envoi en cours n'est jamais purgé`, async () => {
    const { jeton, titulaire } = await inscrire("envoi-borne@exemple.fr");
    const maintenant = Date.now();
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO envois (id, genre, agent, tache, etat, le) VALUES ('envoi-vieux-01', 'message', 1, 'x', 'fini', ?)", maintenant - ENVOIS.ttl - 1);
      m.sql("INSERT INTO envois (id, genre, agent, tache, etat, le) VALUES ('envoi-reste-01', 'message', 1, 'y', 'recu', ?)", maintenant - 1000);
      for (let i = 0; i < ENVOIS.max + 20; i++) m.sql("INSERT INTO envois (id, genre, agent, tache, etat, le) VALUES (?, 'message', 1, 't', 'fini', ?)", `envoi-plein-${i}`, maintenant - 10_000 + i);
    });
    expect((await appel("/messages?envoi=envoi-neuf-0001", jeton, { texte: "Bonjour." })).statut).toBe(200);
    const restent = (await lignes(titulaire, "SELECT id, etat FROM envois")) as { id: string; etat: string }[];
    expect(restent.filter((l) => l.etat !== "recu")).toHaveLength(ENVOIS.max);
    expect(restent.map((l) => l.id)).toEqual(expect.arrayContaining(["envoi-reste-01", "envoi-neuf-0001", `envoi-plein-${ENVOIS.max + 19}`]));
    expect(restent.map((l) => l.id)).not.toContain("envoi-vieux-01");
    expect(restent.map((l) => l.id)).not.toContain("envoi-plein-0");
  });
});

describe("la création d'un agent renvoyée avec le même identifiant", () => {
  const MARGAUX = { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] };
  it("un seul agent : le renvoi rend celui déjà créé ; une création refusée est oubliée et peut repartir", async () => {
    const { jeton, titulaire } = await inscrire("envoi-creation@exemple.fr");
    const r1 = await appel("/agents?envoi=envoi-agent-0001", jeton, MARGAUX);
    expect(r1.statut).toBe(201);
    const r2 = await appel("/agents?envoi=envoi-agent-0001", jeton, MARGAUX);
    expect(r2.statut).toBe(201);
    expect(r2.corps.id).toBe(r1.corps.id);
    expect((await appel("/agents", jeton)).corps).toHaveLength(2);

    // Deux renvois à la fois : un seul agent de plus.
    const [a, b] = await Promise.all([appel("/agents?envoi=envoi-agent-0002", jeton, { ...MARGAUX, prenom: "Léonie" }), appel("/agents?envoi=envoi-agent-0002", jeton, { ...MARGAUX, prenom: "Léonie" })]);
    expect([a.statut, b.statut]).toEqual([201, 201]);
    expect(a.corps.id).toBe(b.corps.id);
    expect((await appel("/agents", jeton)).corps).toHaveLength(3);

    // Refusée (un prénom vide) : rien n'est gardé de l'envoi ; corrigée, elle part sous le même identifiant.
    expect((await appel("/agents?envoi=envoi-agent-0003", jeton, { ...MARGAUX, prenom: "" })).statut).toBe(400);
    expect(await lignes(titulaire, "SELECT id FROM envois WHERE id = 'envoi-agent-0003'")).toEqual([]);
    expect((await appel("/agents?envoi=envoi-agent-0003", jeton, { ...MARGAUX, prenom: "Inès" })).statut).toBe(201);
    expect((await appel("/agents", jeton)).corps).toHaveLength(4);

    // L'identifiant d'un message : aucune création.
    expect((await appel("/messages?envoi=envoi-agent-0004", jeton, { texte: "Bonjour." })).statut).toBe(200);
    expect((await appel("/agents?envoi=envoi-agent-0004", jeton, MARGAUX)).statut).toBe(409);
    expect((await appel("/agents", jeton)).corps).toHaveLength(4);
  });
});
