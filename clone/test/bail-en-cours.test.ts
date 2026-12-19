// Le bail de l'état « en cours » (lot 2 de solidité, arret.ts) : la tâche qui tourne porte une échéance, repoussée avant chaque
// tour et chaque outil de sa boucle ; passée, la route ne la montre plus, et l'arrêt la trouve toujours. Pendant une
// délégation, l'état dit l'agent qui travaille, puis le clone quand la main lui revient.

import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { bail, pendant } from "../src/titulaire/arret";
import { BORNES, delegation } from "../src/titulaire/delegation";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { appel, dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const compteur = async (titulaire: string, nom: string) =>
  ((await dans(titulaire, async (m) => m.sql("SELECT valeur FROM compteurs WHERE nom = ?", nom)))[0]?.valeur as number | undefined) ?? 0;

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
const lancer = (jeton: string, texte: string) =>
  SELF.fetch("https://clone.megga.ai/messages", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte }) }).then(
    async (r) => ({ statut: r.status, corps: (await r.json()) as Json }),
  );
const enCours = (jeton: string) =>
  SELF.fetch("https://clone.megga.ai/taches/en-cours", { headers: { authorization: `Bearer ${jeton}` } }).then(async (r) => ({ statut: r.status, corps: r.status === 204 ? null : ((await r.json()) as Json) }));

/** La passerelle de l'instance enveloppée le temps de f : `avant` voit chaque requête, avant qu'elle ne parte. */
async function enveloppe<T>(m: VraiMagasin, f: () => Promise<T>, avant: (req: Json) => void): Promise<T> {
  const vraie = m.env.PASSERELLE;
  const passerelle = {
    generer: async (x: Parameters<typeof vraie.generer>[0]) => {
      avant(x as unknown as Json);
      return vraie.generer(x);
    },
  };
  const e = m.env;
  (m as unknown as { env: unknown }).env = new Proxy(e, { get: (o, k) => (k === "PASSERELLE" ? passerelle : (o as unknown as Record<string | symbol, unknown>)[k]) });
  try {
    return await f();
  } finally {
    (m as unknown as { env: unknown }).env = e;
  }
}

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("le bail de la tâche en cours", () => {
  it("la route rend son échéance ; passée, la tâche ne se montre plus, l'arrêt la trouve toujours", async () => {
    const { jeton, titulaire } = await inscrire("bail-echu@exemple.fr");
    await retenir("zz-bail-1");
    const p = lancer(jeton, "Où en est le dossier zz-bail-1 ?");
    await attendreRetenue();

    const avant = Date.now();
    const e = await enCours(jeton);
    expect(e.statut).toBe(200);
    expect(e.corps).toMatchObject({ agent: 1, genre: "demande" });
    // Repoussée avant le tour retenu : au plus un bail devant elle.
    expect(e.corps!.echeance).toBeGreaterThan(avant);
    expect(e.corps!.echeance).toBeLessThanOrEqual(Date.now() + bail());
    const tache = e.corps!.tache as string;

    // Le bail passe sans rafraîchissement (une boucle bloquée) : plus « en cours », compté une fois pour deux lectures.
    await vrai(titulaire, async (m) => void (m.enCours!.echeance = Date.now() - 1));
    expect((await enCours(jeton)).statut).toBe(204);
    expect((await enCours(jeton)).statut).toBe(204);
    expect(await compteur(titulaire, "en_cours_bail_echu")).toBe(1);
    // L'arrêt ne lit pas le bail : la tâche bloquée s'arrête quand même.
    expect(await appel("/taches/arreter", jeton, { tache })).toEqual({ statut: 200, corps: { etat: "arretee", annules: 0 } });

    await relacher();
    expect((await p).statut).toBe(200);
    expect((await enCours(jeton)).statut).toBe(204);
  });

  it("repoussé avant chaque tour ; pendant une délégation, l'état dit l'agent qui travaille, puis le clone", async () => {
    const { jeton, titulaire } = await inscrire("bail-delegation@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    const vus = await vrai(titulaire, async (m) => {
      const vus: { travaille?: number; frais: boolean; tache?: string }[] = [];
      const id = crypto.randomUUID();
      const confier = (await delegation(m, BORNES, 0))!;
      await enveloppe(
        m,
        () =>
          pendant(m, { tache: id, agent: 1, genre: "demande", quoi: "Bonjour." }, () =>
            executerTache(m, {
              id, origine: "titulaire", gamme: "standard", cout: 1, systeme: "personal AI clone", variable: confier.consigne, outils: OUTILS_CLONE, tiers: true, delegation: confier,
              nouveaux: [texteDe(suite([["confier", { agent: 2, demande: "Bonjour." }]]))],
            }),
          ),
        (req) => {
          // Les contrôles de cohérence passent aussi par la passerelle : ce ne sont pas des tours de la boucle.
          if (String(req.tache).startsWith("coherence")) return;
          // À chaque tour, un bail neuf ; puis on le fait passer, pour que seul le rafraîchissement suivant le rende.
          vus.push({ travaille: m.enCours?.travaille, frais: (m.enCours?.echeance ?? 0) > Date.now(), tache: req.tache as string });
          if (m.enCours) m.enCours.echeance = 0;
        },
      );
      return { vus, apres: m.enCours ?? null, id };
    });
    expect(vus.apres).toBeNull();
    // Le clone (son tour qui confie), l'agent 2 (ses tours, sa tâche), puis le clone (son tour qui répond).
    const parTour = vus.vus.map((v) => [v.travaille, v.tache === vus.id ? "clone" : "agent", v.frais]);
    expect(parTour[0]).toEqual([1, "clone", true]);
    expect(parTour.some(([a, qui]) => a === 2 && qui === "agent")).toBe(true);
    expect(parTour.at(-1)).toEqual([1, "clone", true]);
    expect(parTour.every(([, , frais]) => frais)).toBe(true);
    expect(parTour.every(([a, qui]) => (qui === "agent" ? a === 2 : a === 1))).toBe(true);
  });
});
