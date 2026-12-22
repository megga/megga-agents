// Les retouches de M1 (lot M1 de la barre) : un « oui » relit la pause du clone et l'état de l'agent juste avant l'action
// (instance.ts, trancherUn) ; un travail tenu dont l'agent reprend avant le clone reste tenu jusqu'à la levée de la pause du
// clone (agents.ts, reveillerEcheances, reveillerTenus ; instance.ts, regler, couperParMegga) ; quatre gardes sans essai
// jusqu'ici (instance.ts, reception ; agents.ts, reveillerEcheances ; workflows.ts, reprendre).

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { leverPause, OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { LOT_APRES } from "../src/titulaire/validation";
import * as workflows from "../src/titulaire/workflows";
import { appel, inscrire, journal, passer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
type Instance = {
  m: VraiMagasin;
  enSerie<T>(f: () => Promise<T>): Promise<T>;
  etatAgent(id: number, c: Json): Promise<unknown>;
  messageAgent(id: number, t: string): Promise<Json>;
  regler(r: { pause?: boolean }): Promise<void>;
};

const JOUR = 86_400_000;
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const dans = async <T>(titulaire: string, f: (o: Instance) => Promise<T>): Promise<T> => runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f(o as unknown as Instance));
const lignes = (titulaire: string, q: string, ...p: (string | number)[]) => dans(titulaire, async ({ m }) => m.sql(q, ...p) as Json[]);
const etat = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}/etat`, jeton, corps, "PUT");
const pauseClone = (jeton: string, pause: boolean) => appel("/pause", jeton, { pause });
/** L'alarme de l'instance, avec ce qui est dû. */
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
/** Les appels aux modèles. */
const appels = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));
/** MEGGA coupe ou relance ce clone, par la route d'administration. */
async function megga(titulaire: string, quoi: "couper" | "relancer") {
  const r = await SELF.fetch(`https://clone.megga.ai/interne/admin/${quoi}`, {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer admin-essai" }, body: JSON.stringify({ titulaire }),
  });
  expect(r.status).toBe(200);
}

/** Un titulaire et un agent à spécialité libre (l'agent 2), avec tous les outils du clone. */
async function avecAgent(courriel: string) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Assistante administrative" }, outils: [...OUTILS_AGENT] });
  expect(r.statut).toBe(201);
  return { ...t, agent: r.corps.id as number };
}

const ESSAI = "finance-bookkeeper-controller.essai";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
beforeEach(async () => {
  await viderJournaux();
  // Un rappel proposé, puis une rédaction.
  const g = structuredClone(WORKFLOWS.get("finance-bookkeeper-controller.relance-facture")!) as unknown as Json;
  g.id = ESSAI;
  g.graph = [
    { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
    { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
    { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Extract the contact.\n<texte>${initData.client}</texte>" } }) },
    { type: "agent", id: "brouillon", agentId: "redaction" },
  ];
  WORKFLOWS.set(ESSAI, verifier(g) as never);
  return () => {
    WORKFLOWS.delete(ESSAI);
  };
});

/** Le workflow d'essai, lancé par une tâche de l'agent : en pause sur son rappel, à valider. */
async function lancer(titulaire: string, agent: number) {
  const parent = crypto.randomUUID();
  await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, agent, trace) VALUES (?, 'titulaire', 'standard', 'finie', 0, ?, ?, ?)", parent, Date.now(), agent, parent);
  const r = (await dans(titulaire, ({ m }) => workflows.lancer(m, ESSAI, ENTREE, { parLeTitulaire: true, parent, agent }))) as Json;
  expect(r.etat).toBe("en_pause");
  return { id: r.id as string, parent, proposition: (await lignes(titulaire, "SELECT id FROM a_valider WHERE tache = ?", r.id))[0].id as number };
}

/** Pendant la `fois`-ième lecture (d) ou écriture (c) de cette donnée : le geste, une seule fois. */
const pendant = (titulaire: string, sens: "c" | "d", ou: string, geste: () => Promise<unknown>, fois = 1) =>
  dans(titulaire, async (o) => {
    const m = o.m as unknown as Record<"c" | "d", (x: string, ou: string) => Promise<string>>;
    const vrai = m[sens].bind(m);
    let n = 0;
    m[sens] = async (x, y) => {
      if (y === ou && ++n === fois) {
        delete (m as Partial<typeof m>)[sens];
        await geste();
      }
      return vrai(x, y);
    };
  });

const REPOS = [
  ["l'agent en pause", "agent", { pause: true }, { statut: 409, corps: { erreur: "agent en pause : rien ne part" } }],
  ["l'agent archivé", "agent", { archive: true }, { statut: 409, corps: { erreur: "agent archivé : rien ne part" } }],
  ["le clone en pause", "clone", { pause: true }, { statut: 400, corps: { erreur: "clone en pause : rien ne part" } }],
] as const;

describe("une pause ou une archive tombée pendant qu'un « oui » se traite : rien ne part, rien n'est consommé", () => {
  const RDV = { titre: "Point", debut: "2026-12-29T09:00:00Z", fin: "2026-12-29T09:30:00Z", avec: ["paul (at) ailleurs.fr"] };
  const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
  const compter = async (titulaire: string) =>
    (await lignes(titulaire, "SELECT (SELECT COUNT(*) FROM evenements) + (SELECT COUNT(*) FROM mails WHERE sens = 'envoye' AND lu_par_ingestion = 1) AS partis, (SELECT COUNT(*) FROM episodes) AS episodes, (SELECT COUNT(*) FROM exemples) AS exemples, (SELECT COUNT(*) FROM lecons) AS lecons, (SELECT COUNT(*) FROM compteurs WHERE nom LIKE 'validations_%') AS compteurs"))[0];

  for (const decision of ["oui", "modifier"] as const)
    for (const [i, [nom, qui, repos, refus]] of REPOS.entries())
      it(`« ${decision} », ${nom} : le refus de la garde d'avant, la proposition en attente ; repris, il part, une seule fois`, async () => {
        const { jeton, titulaire, agent } = await avecAgent(`retouche-${decision}-${i}@exemple.fr`);
        const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([decision === "oui" ? ["creer_evenement", RDV] : ["envoyer_mail", PAUL]]) })).corps as Json;
        const id = r.actions[0].aValider as number;
        const corps = decision === "oui" ? { decision } : { decision, corps: "Bonjour Paul, à bientôt." };
        const avant = await compter(titulaire);
        // La dernière attente avant l'action : la règle relue (« oui »), la retouche chiffrée (« modifier »).
        const geste = () => (qui === "clone" ? pauseClone(jeton, true) : etat(jeton, agent, repos));
        await (decision === "oui" ? pendant(titulaire, "d", "taches:cause", geste) : pendant(titulaire, "c", "exemples:texte", geste));
        expect(await appel(`/a-valider/${id}`, jeton, corps)).toEqual(refus);
        expect(await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", id)).toEqual([{ etat: "en_attente" }]);
        expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
        expect(await compter(titulaire)).toEqual(avant);
        await (qui === "clone" ? pauseClone(jeton, false) : etat(jeton, agent, "pause" in repos ? { pause: false } : { archive: false }));
        expect(await appel(`/a-valider/${id}`, jeton, corps)).toMatchObject({ statut: 200, corps: { etat: decision === "oui" ? "valide" : "retouche" } });
        expect(await compter(titulaire)).toMatchObject({ partis: avant.partis + 1, episodes: avant.episodes + 1, exemples: avant.exemples + (decision === "oui" ? 0 : 1) });
      });

  it("en lot : la proposition d'avant la pause part, celle d'après est écartée et reste en attente", async () => {
    const courriel = "retouche-lot@exemple.fr";
    const { jeton, titulaire, agent } = await avecAgent(courriel);
    // Assez de « oui » simples pour que les envois se valident en lot (validation.ts, sur).
    await dans(titulaire, async ({ m }) => {
      for (let i = 0; i < LOT_APRES; i++) m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'valide', 1)", await m.c("x {}", "episodes:resume"));
    });
    const mail = (sujet: string) => ["envoyer_mail", { a: courriel, sujet, corps: "Le bilan." }];
    const r = (await appel(`/agents/${agent}/messages`, jeton, { texte: suite([mail("Un"), mail("Deux")]) })).corps as Json;
    const [un, deux] = r.actions.map((x: Json) => x.aValider) as number[];
    // Chaque proposition est revue par le lot, puis par son « oui » : la quatrième lecture est celle du second « oui ».
    await pendant(titulaire, "d", "taches:cause", () => etat(jeton, agent, { pause: true }), 4);
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [un, deux] })).corps).toEqual({ valides: [un], ecartes: [deux] });
    expect(await lignes(titulaire, "SELECT etat FROM a_valider ORDER BY id")).toEqual([{ etat: "valide_lot" }, { etat: "en_attente" }]);
  });

  it("« Tout valider » d'un workflow : écartée, elle reste en attente et son workflow en pause", async () => {
    const { jeton, titulaire, agent } = await avecAgent("retouche-workflow@exemple.fr");
    const w = await lancer(titulaire, agent);
    // Lu après la première garde seulement : le geste de la proposition, comparé à celui du lancement (gestesChanges).
    await pendant(titulaire, "d", `workflows:etat:${w.id}`, () => etat(jeton, agent, { pause: true }));
    expect((await appel("/a-valider/workflow", jeton, { workflow: w.id, ids: [w.proposition] })).corps).toEqual({ valides: [], ecartes: [w.proposition] });
    expect(await lignes(titulaire, "SELECT v.etat, w.etat AS workflow FROM a_valider v JOIN workflows w ON w.id = v.tache")).toEqual([{ etat: "en_attente", workflow: "en_pause" }]);
    await etat(jeton, agent, { pause: false });
    expect((await appel("/a-valider/workflow", jeton, { workflow: w.id, ids: [w.proposition] })).corps).toEqual({ valides: [w.proposition], ecartes: [] });
  });
});

const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
type Genre = "reprise" | "workflow";
/** Une reprise ou un workflow de l'agent, prêt : son échéance due, l'alarme pas encore passée. */
async function pret(courriel: string, genre: Genre) {
  const t = await avecAgent(courriel);
  if (genre === "reprise") {
    expect((await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    const [{ tache }] = await lignes(t.titulaire, "SELECT tache FROM reprises");
    expect((await appel("/taches/choisir", t.jeton, { tache, option: 1, rang: 0 })).statut).toBe(200);
  } else {
    const w = await lancer(t.titulaire, t.agent);
    expect((await appel(`/a-valider/${w.proposition}`, t.jeton, { decision: "oui" })).statut).toBe(200);
  }
  /** Son état, la fin de son délai, et son échéance. */
  const lire = async () =>
    (
      await lignes(
        t.titulaire,
        genre === "reprise"
          ? "SELECT r.etat, r.expire_le AS fin, e.quand, json_extract(e.donnees, '$.repos') AS repos FROM reprises r LEFT JOIN echeances e ON e.genre = 'reprise'"
          : "SELECT w.etat, w.maj_le + 604800000 AS fin, e.quand, json_extract(e.donnees, '$.repos') AS repos FROM workflows w LEFT JOIN echeances e ON e.genre = 'workflow'",
      )
    )[0];
  expect(await lire()).toMatchObject({ etat: "prete", repos: null });
  return { ...t, lire };
}
/** Tenu par la pause de son agent, depuis un jour. */
async function tenu(courriel: string, genre: Genre) {
  const t = await pret(courriel, genre);
  await etat(t.jeton, t.agent, { pause: true });
  await alarme(t.titulaire);
  await passer(t.titulaire, JOUR);
  await viderJournaux();
  const avant = await t.lire();
  expect(avant).toEqual({ etat: "prete", fin: avant.quand, quand: avant.quand, repos: t.agent });
  expect(avant.quand).toBeLessThanOrEqual(Date.now() + 6 * JOUR);
  return { ...t, avant };
}
type Tenu = Awaited<ReturnType<typeof tenu>>;
/** Rien n'a bougé : sa marque, la fin de sa tenue, son échéance, même l'alarme passée, et aucun modèle appelé. */
async function intact(t: Tenu) {
  expect(await t.lire()).toEqual(t.avant);
  await alarme(t.titulaire);
  expect(await t.lire()).toEqual(t.avant);
  expect(await appels()).toEqual([]);
}
/** Il est dû, sans marque ; l'alarme le mène à sa fin. */
async function repart(t: Tenu, genre: Genre) {
  const du = await t.lire();
  expect(du).toMatchObject({ etat: "prete", repos: null });
  expect(du.quand).toBeLessThanOrEqual(Date.now());
  await alarme(t.titulaire);
  expect((await t.lire()).etat).toBe(genre === "reprise" ? "faite" : "finie");
  expect(await appels()).not.toEqual([]);
}
/** Ce que dit le Journal de ses lignes en cours. */
const vivantes = async (jeton: string) => ((await appel("/journal/taches", jeton)).corps.en_cours as Json[]).map((l) => [l.cours, l.attend]);

for (const genre of ["reprise", "workflow"] as const)
  describe(`le travail tenu d'un agent et la pause du clone : ${genre === "reprise" ? "une reprise" : "un workflow"}`, () => {
    it("l'agent repris avant le clone : tenu tel quel, en attente au Journal, jusqu'à la levée ; il repart alors", async () => {
      const t = await tenu(`retouche-${genre}-agent@exemple.fr`, genre);
      await pauseClone(t.jeton, true);
      await etat(t.jeton, t.agent, { pause: false });
      await intact(t);
      expect(await vivantes(t.jeton)).toEqual([["attend", "validation"]]);
      await pauseClone(t.jeton, false);
      await repart(t, genre);
    });

    it("le clone repris avant l'agent : tenu tel quel jusqu'à la reprise de l'agent ; il repart alors", async () => {
      const t = await tenu(`retouche-${genre}-clone@exemple.fr`, genre);
      await pauseClone(t.jeton, true);
      await pauseClone(t.jeton, false);
      await intact(t);
      await etat(t.jeton, t.agent, { pause: false });
      await repart(t, genre);
    });

    it("la fin de sa tenue passée avant la levée : abandonné, il ne repart pas", async () => {
      const t = await tenu(`retouche-${genre}-fin@exemple.fr`, genre);
      await pauseClone(t.jeton, true);
      await etat(t.jeton, t.agent, { pause: false });
      await passer(t.titulaire, 6 * JOUR);
      await pauseClone(t.jeton, false);
      await alarme(t.titulaire);
      expect(await t.lire()).toMatchObject({ etat: "abandonnee", quand: null });
      expect(await appels()).toEqual([]);
    });

    it("coupé par MEGGA : l'agent repris, tenu tel quel ; relancé, il repart", async () => {
      const t = await tenu(`retouche-${genre}-megga@exemple.fr`, genre);
      await megga(t.titulaire, "couper");
      await etat(t.jeton, t.agent, { pause: false });
      await intact(t);
      await megga(t.titulaire, "relancer");
      await repart(t, genre);
    });

    it("coupé par MEGGA pendant la pause du titulaire : relancé, la pause d'avant rendue, il reste tenu jusqu'à sa levée", async () => {
      const t = await tenu(`retouche-${genre}-rendue@exemple.fr`, genre);
      await pauseClone(t.jeton, true);
      await megga(t.titulaire, "couper");
      await etat(t.jeton, t.agent, { pause: false });
      await megga(t.titulaire, "relancer");
      await intact(t);
      await pauseClone(t.jeton, false);
      await repart(t, genre);
    });

    it("jamais tenu : la reprise de son agent n'allonge pas son délai", async () => {
      const t = await pret(`retouche-${genre}-delai@exemple.fr`, genre);
      await passer(t.titulaire, 40 * 3600_000);
      const avant = await t.lire();
      await etat(t.jeton, t.agent, { pause: true });
      await etat(t.jeton, t.agent, { pause: false });
      expect(await t.lire()).toEqual(avant);
    });
  });

describe("le travail tenu d'un agent et la pause du clone : les jonctions", () => {
  it("un message lève la pause de l'agent pendant celle du clone : son travail reste tenu jusqu'à la levée", async () => {
    const t = await tenu("retouche-message@exemple.fr", "reprise");
    await pauseClone(t.jeton, true);
    expect((await appel(`/agents/${t.agent}/messages`, t.jeton, { texte: "Bonjour." })).statut).toBe(200);
    expect(await lignes(t.titulaire, "SELECT pause FROM agents WHERE id = ?", t.agent)).toEqual([{ pause: 0 }]);
    await viderJournaux();
    await intact(t);
    await pauseClone(t.jeton, false);
    await repart(t, "reprise");
  });

  it("l'agent remis en pause avant que le clone reprenne : même tenue, même fin", async () => {
    const t = await tenu("retouche-remis@exemple.fr", "workflow");
    await pauseClone(t.jeton, true);
    await etat(t.jeton, t.agent, { pause: false });
    await etat(t.jeton, t.agent, { pause: true });
    await pauseClone(t.jeton, false);
    await intact(t);
    await etat(t.jeton, t.agent, { pause: false });
    await repart(t, "workflow");
  });

  it("l'agent repris puis supprimé pendant la pause du clone : rien ne reste tenu, rien ne part", async () => {
    const t = await tenu("retouche-supprime@exemple.fr", "workflow");
    await pauseClone(t.jeton, true);
    await etat(t.jeton, t.agent, { pause: false });
    expect((await appel(`/agents/${t.agent}`, t.jeton, undefined, "DELETE")).statut).toBe(200);
    await alarme(t.titulaire);
    expect(await t.lire()).toMatchObject({ etat: "abandonnee", quand: null });
    await pauseClone(t.jeton, false);
    await alarme(t.titulaire);
    expect(await appels()).toEqual([]);
  });
});

describe("les gardes de M1 restées sans essai", () => {
  it("un message dans la file, la pause d'avant levée puis reposée : non envoyé (409), sans tâche ni échange, la pause reste", async () => {
    const { jeton, titulaire, agent } = await avecAgent("retouche-file@exemple.fr");
    await etat(jeton, agent, { pause: true });
    const compte = () => lignes(titulaire, "SELECT (SELECT COUNT(*) FROM taches) AS taches, (SELECT COUNT(*) FROM echanges) AS echanges");
    const avant = await compte();
    const r = await dans(titulaire, async (o) => {
      let ouvrir = () => {};
      const occupee = o.enSerie(() => new Promise<void>((f) => (ouvrir = f)));
      const p = o.messageAgent(agent, "Bonjour.");
      await o.etatAgent(agent, { pause: false });
      await o.etatAgent(agent, { pause: true });
      ouvrir();
      await occupee;
      return p;
    });
    expect(r).toEqual({ statut: 409, erreur: "agent en pause" });
    expect(await lignes(titulaire, "SELECT pause FROM agents WHERE id = ?", agent)).toEqual([{ pause: 1 }]);
    expect(await compte()).toEqual(avant);
  });

  it("l'agent en pause et archivé, sa pause seule levée : la fin de la tenue ne bouge pas", async () => {
    const t = await tenu("retouche-archive@exemple.fr", "reprise");
    await etat(t.jeton, t.agent, { archive: true });
    await etat(t.jeton, t.agent, { pause: false });
    await intact(t);
  });

  it("l'agent repris : l'alarme de l'instance est posée tout de suite", async () => {
    const t = await tenu("retouche-alarme@exemple.fr", "reprise");
    // Lue dans la même entrée de l'instance, avant que l'alarme passe.
    const [avant, apres] = await dans(t.titulaire, async ({ m }) => {
      const a = await m.ctx.storage.getAlarm();
      await leverPause(m, t.agent);
      return [a, await m.ctx.storage.getAlarm()];
    });
    expect(avant === null || avant > Date.now()).toBe(true);
    expect(apres).not.toBeNull();
    expect(apres!).toBeLessThanOrEqual(Date.now());
  });

  it("la pause tombée pendant la lecture de l'état d'un workflow : il est tenu, pas abandonné", async () => {
    const t = await pret("retouche-lecture@exemple.fr", "workflow");
    const [{ id }] = await lignes(t.titulaire, "SELECT id FROM workflows");
    await viderJournaux();
    await pendant(t.titulaire, "d", `workflows:etat:${id}`, () => etat(t.jeton, t.agent, { pause: true }));
    await alarme(t.titulaire);
    const l = await t.lire();
    expect(l).toEqual({ etat: "prete", fin: l.quand, quand: l.quand, repos: t.agent });
    expect(await appels()).toEqual([]);
  });
});
