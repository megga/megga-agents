// Les cinq retouches mineures de M1 (lot M1 de la barre) : une réponse reçue avant l'échéance tient même si elle attend dans la
// file (instance.ts, trancher, validerLot, validerWorkflow) ; un travail tenu puis relâché est tenu de nouveau pendant une
// coupure générale ou une attente de paiement si le clone est en pause (instance.ts, alarm), toujours jusqu'à la même fin
// (agents.ts, tenueJusque), et seulement s'il est encore prêt (agents.ts, tenir) ; une pause tombée pendant qu'une reprise se
// prépare la tient (reprise.ts, preparer ; instance.ts, arreterParPause).

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as reprise from "../src/titulaire/reprise";
import { NUIT } from "../src/titulaire/mesures";
import { LOT_APRES } from "../src/titulaire/validation";
import * as workflows from "../src/titulaire/workflows";
import { appel, inscrire, jouer, journal, passer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
type Instance = {
  m: VraiMagasin;
  enSerie<T>(f: () => Promise<T>): Promise<T>;
  etatAgent(id: number, c: Json): Promise<unknown>;
  regler(r: { pause?: boolean }): Promise<void>;
  couperParMegga(coupe: boolean): Promise<void>;
  arreterTache(tache: string): Promise<unknown>;
  trancher(id: number, decision: "oui" | "modifier", corps?: string): Promise<Json>;
  validerLot(domaine: string, genre: string, ids: number[]): Promise<Json>;
  validerWorkflow(workflow: string, ids: number[]): Promise<Json | null>;
  aValider(): Promise<unknown>;
  alarm(): Promise<void>;
};

const JOUR = 86_400_000;
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const dans = async <T>(titulaire: string, f: (o: Instance) => Promise<T>): Promise<T> => runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f(o as unknown as Instance));
/** D'un trait : aucun autre évènement de l'instance ne passe avant la fin, même l'alarme, qui part seule dès qu'une échéance est due. */
const dUnTrait = (titulaire: string, f: (o: Instance) => Promise<void>) => dans(titulaire, (o) => o.m.ctx.blockConcurrencyWhile(() => f(o)));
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

/** Un titulaire et son agent (l'agent 2), à spécialité libre, avec tous les outils du clone. */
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
  return { id: r.id as string, proposition: (await lignes(titulaire, "SELECT id FROM a_valider WHERE tache = ?", r.id))[0].id as number };
}

/** Pendant la prochaine lecture de cette donnée : le geste, une seule fois. */
const pendant = (titulaire: string, ou: string, geste: () => Promise<unknown>) =>
  dans(titulaire, async (o) => {
    const m = o.m as unknown as { d?: (x: string, ou: string) => Promise<string> };
    const vrai = m.d!.bind(m);
    m.d = async (x, y) => {
      if (y === ou) {
        delete m.d;
        await geste();
      }
      return vrai(x, y);
    };
  });

/** L'alarme peut tourner encore : son passage est attendu, quelle que soit la vitesse de la machine. */
const bientot = (f: () => Promise<void>) => vi.waitFor(f, { timeout: 10_000, interval: 10 });
/** Le temps de l'instance n'avance qu'aux attentes : attendre qu'il dépasse cette heure. */
const apres = async (fin: number) => {
  while (Date.now() <= fin) await new Promise((f) => setTimeout(f, 20));
};
/** La file de l'instance occupée, jusqu'à ce que l'essai la rende. */
const occuper = (o: Instance) => {
  let rendre = () => {};
  void o.enSerie(() => new Promise<void>((f) => (rendre = f)));
  return () => rendre();
};

describe("1. une réponse reçue avant l'échéance tient, même si elle attend dans la file", () => {
  const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
  const etats = (titulaire: string) => lignes(titulaire, "SELECT etat FROM a_valider ORDER BY id");
  const proposer = async (jeton: string, ...mails: Json[]) =>
    ((await appel("/messages", jeton, { texte: suite(mails.map((x) => ["envoyer_mail", x])) })).corps as Json).actions.map((x: Json) => x.aValider) as number[];
  /** Rien n'annule la suite : le mail part, la demande reprend et finit (rien d'elle ne tourne encore pendant l'essai suivant). */
  const suivie = async (titulaire: string) => {
    await jouer(titulaire, "envoi");
    await jouer(titulaire, "reprise");
    await bientot(async () => expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "faite" }]));
  };
  /** La réponse donnée juste avant l'échéance, la file occupée ; l'échéance passe (son alarme aussi), `entretemps`, puis son tour vient. */
  const enAttente = <T>(titulaire: string, ids: number[], repondre: (o: Instance) => Promise<T>, entretemps?: (o: Instance) => Promise<unknown>) =>
    dans(titulaire, async (o) => {
      const rendre = occuper(o);
      const fin = Date.now() + 100;
      for (const id of ids) {
        o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", fin, id);
        o.m.sql("UPDATE echeances SET quand = ? WHERE genre = 'expiration' AND json_extract(donnees, '$.id') = ?", fin, id);
      }
      const reponse = repondre(o).then((ok) => ({ ok }), (e: Error) => ({ erreur: e.message }));
      await apres(fin);
      const alarme = o.alarm();
      await entretemps?.(o);
      rendre();
      await alarme;
      return reponse;
    });

  for (const [decision, corps, fini] of [["oui", undefined, "valide"], ["modifier", "Bonjour Paul, à bientôt.", "retouche"]] as const)
    it(`« ${decision} » : l'échéance et son alarme passées avant son tour, il tient`, async () => {
      const { jeton, titulaire } = await inscrire(`mineur-${decision}@exemple.fr`);
      const [id] = await proposer(jeton, PAUL);
      expect(await enAttente(titulaire, [id], (o) => o.trancher(id, decision, corps))).toMatchObject({ ok: { etat: fini } });
      expect(await etats(titulaire)).toEqual([{ etat: fini }]);
      await suivie(titulaire);
    });

  it("en lot : de même", async () => {
    const courriel = "mineur-lot@exemple.fr";
    const { jeton, titulaire } = await inscrire(courriel);
    // Assez de « oui » simples pour que les envois se valident en lot (validation.ts, sur).
    await dans(titulaire, async ({ m }) => {
      for (let i = 0; i < LOT_APRES; i++) m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'valide', 1)", await m.c("x {}", "episodes:resume"));
    });
    const ids = await proposer(jeton, { a: courriel, sujet: "Un", corps: "Le bilan." }, { a: courriel, sujet: "Deux", corps: "Le bilan." });
    expect(await enAttente(titulaire, ids, (o) => o.validerLot("mails", "envoyer", ids))).toEqual({ ok: { valides: ids, ecartes: [] } });
    await suivie(titulaire);
  });

  it("« Tout valider » d'un workflow : de même, et il finit", async () => {
    const { titulaire, agent } = await avecAgent("mineur-workflow@exemple.fr");
    const w = await lancer(titulaire, agent);
    expect(await enAttente(titulaire, [w.proposition], (o) => o.validerWorkflow(w.id, [w.proposition]))).toEqual({ ok: { valides: [w.proposition], ecartes: [] } });
    await jouer(titulaire, "workflow");
    await bientot(async () => expect(await lignes(titulaire, "SELECT etat FROM workflows")).toEqual([{ etat: "finie" }]));
  });

  it("la purge de nuit, entrée avant elle dans la file : elle tient, et sa demande reprend", async () => {
    const { jeton, titulaire } = await inscrire("mineur-nuit@exemple.fr");
    const [id] = await proposer(jeton, PAUL);
    const r = await dans(titulaire, async (o) => {
      const rendre = occuper(o);
      const file = vi.spyOn(o, "enSerie");
      o.m.sql("DELETE FROM echeances WHERE genre IN ('expiration', ?)", NUIT);
      o.m.sql("INSERT INTO echeances (genre, quand) VALUES (?, ?)", NUIT, Date.now());
      const nuit = o.alarm();
      await bientot(async () => expect(file).toHaveBeenCalledTimes(1));
      const fin = Date.now() + 100;
      o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", fin, id);
      o.m.sql("UPDATE reprises SET expire_le = ?", fin);
      const reponse = o.trancher(id, "oui").catch((e: Error) => e.message);
      await apres(fin);
      rendre();
      await nuit;
      return reponse;
    });
    expect(r).toMatchObject({ etat: "valide" });
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).not.toEqual([{ etat: "abandonnee" }]);
    await suivie(titulaire);
  });

  it("reçue à l'échéance, l'alarme pas encore passée : refusée, la proposition échue", async () => {
    const { jeton, titulaire } = await inscrire("mineur-tard@exemple.fr");
    const [id] = await proposer(jeton, PAUL);
    const r = await dans(titulaire, (o) => {
      o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now(), id);
      return o.trancher(id, "oui").catch((e: Error) => e.message);
    });
    expect(r).toBe("proposition déjà expirée");
    expect(await etats(titulaire)).toEqual([{ etat: "expire" }]);
  });

  it("« Tout valider » reçu à l'échéance : écarté", async () => {
    const { titulaire, agent } = await avecAgent("mineur-workflow-tard@exemple.fr");
    const w = await lancer(titulaire, agent);
    const r = await dans(titulaire, (o) => {
      o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now(), w.proposition);
      return o.validerWorkflow(w.id, [w.proposition]);
    });
    expect(r).toEqual({ valides: [], ecartes: [w.proposition] });
  });

  // Par ses vraies clôtures (workflows.ts, clore et fermerAttentes) : l'échéance qu'elles écrivent est après la réception.
  for (const [nom, cle, clore] of [
    ["arrêté par le titulaire", "arrete", (o: Instance, id: string) => o.arreterTache(id)],
    ["clos en échec, son graphe changé", "echec", (o: Instance, id: string) => workflows.echouerGestesChanges(o.m, id, "graphe_change")],
    [
      "abandonné par la purge, ses sept jours passés", "abandonnee",
      async (o: Instance, id: string) => {
        o.m.sql("UPDATE workflows SET maj_le = ? WHERE id = ?", Date.now() - 8 * JOUR, id);
        workflows.purger(o.m);
      },
    ],
  ] as const)
    for (const [reponse, repondre, attendu] of [
      ["« oui »", (o: Instance, _: string, p: number) => o.trancher(p, "oui").catch((e: Error) => e.message), () => "proposition déjà expirée"],
      ["« Tout valider »", (o: Instance, id: string, p: number) => o.validerWorkflow(id, [p]), (p: number) => ({ valides: [], ecartes: [p] })],
    ] as const)
      it(`son workflow ${nom} pendant que ${reponse} attend : refusé, la proposition échue`, async () => {
        const { titulaire, agent } = await avecAgent(`mineur-clos-${cle}-${reponse === "« oui »" ? "oui" : "tout"}@exemple.fr`);
        const w = await lancer(titulaire, agent);
        const r = await dans(titulaire, async (o) => {
          const rendre = occuper(o);
          const recu = Date.now();
          const p = repondre(o, w.id, w.proposition);
          await apres(recu);
          await clore(o, w.id);
          expect(o.m.sql("SELECT etat FROM workflows WHERE id = ?", w.id)).toEqual([{ etat: cle === "echec" ? "echec" : "abandonnee" }]);
          expect((o.m.sql("SELECT expire_le FROM a_valider WHERE id = ?", w.proposition)[0] as Json).expire_le).toBeGreaterThan(recu);
          rendre();
          return p;
        });
        expect(r).toEqual(attendu(w.proposition));
        await dans(titulaire, (o) => o.aValider());
        expect(await etats(titulaire)).toEqual([{ etat: "expire" }]);
        expect(await lignes(titulaire, "SELECT id FROM evenements")).toEqual([]);
      });

  for (const [nom, cle] of [["la file « À valider » lue", "lue"], ["l'alarme", "alarme"]] as const)
    it(`une autre proposition échue, close par ${nom} juste avant dans la file : celle-ci tient`, async () => {
      const { jeton, titulaire } = await inscrire(`mineur-autre-${cle}@exemple.fr`);
      const [une, deux] = await proposer(jeton, PAUL, { ...PAUL, sujet: "Autre" });
      const r = await dans(titulaire, async (o) => {
        let rendre = occuper(o);
        const file = vi.spyOn(o, "enSerie");
        const entres = (n: number) => bientot(async () => expect(file).toHaveBeenCalledTimes(n));
        o.m.sql("DELETE FROM echeances WHERE genre = 'expiration'");
        o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", Date.now(), une);
        const ferme = cle === "lue" ? o.aValider() : o.alarm();
        if (cle === "alarme") {
          // Ses envois perdus d'abord, dans la file ; les propositions échues ensuite, derrière une file de nouveau occupée.
          await entres(1);
          const premier = rendre;
          rendre = occuper(o);
          premier();
          await entres(3);
        }
        const fin = Date.now() + 100;
        o.m.sql("UPDATE a_valider SET expire_le = ? WHERE id = ?", fin, deux);
        const reponse = o.trancher(deux, "oui").catch((e: Error) => e.message);
        await apres(fin);
        rendre();
        await ferme;
        return reponse;
      });
      expect(r).toMatchObject({ etat: "valide" });
      expect(await etats(titulaire)).toEqual([{ etat: "expire" }, { etat: "valide" }]);
      await suivie(titulaire);
    });
});

const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
type Genre = "reprise" | "workflow";
type Titulaire = { jeton: string; titulaire: string };
/** Une reprise ou un workflow de cet agent, prêt ; son échéance est repoussée d'une heure, l'essai la joue quand il veut (jouer). */
async function pret(t: Titulaire, agent: number, genre: Genre) {
  let id = "";
  if (genre === "reprise") {
    expect((await appel(`/agents/${agent}/messages`, t.jeton, { texte: suite([["demander_choix", Q1], "FIN"]) })).statut).toBe(200);
    id = (await lignes(t.titulaire, "SELECT r.tache FROM reprises r JOIN taches t ON t.id = r.tache WHERE t.agent = ?", agent))[0].tache;
  } else id = (await lancer(t.titulaire, agent)).id;
  await dUnTrait(t.titulaire, async ({ m }) => {
    if (genre === "reprise") expect(await reprise.choisir(m, id, 0, 1)).toEqual({ ok: true });
    else {
      m.sql("UPDATE a_valider SET etat = 'valide' WHERE tache = ?", id);
      await workflows.apresDecision(m, id);
    }
    m.sql("UPDATE echeances SET quand = quand + 3600000 WHERE genre = ?", genre);
    await m.ctx.storage.setAlarm(Date.now() + 3600_000);
  });
  /** Son état, la fin de son délai, et son échéance. */
  const lire = async () =>
    (
      await lignes(
        t.titulaire,
        genre === "reprise"
          ? "SELECT r.etat, r.expire_le AS fin, e.quand, json_extract(e.donnees, '$.repos') AS repos FROM reprises r LEFT JOIN echeances e ON e.genre = 'reprise' AND json_extract(e.donnees, '$.tache') = r.tache WHERE r.tache = ?"
          : "SELECT w.etat, w.maj_le + 604800000 AS fin, e.quand, json_extract(e.donnees, '$.repos') AS repos FROM workflows w LEFT JOIN echeances e ON e.genre = 'workflow' AND json_extract(e.donnees, '$.id') = w.id WHERE w.id = ?",
        id,
      )
    )[0];
  expect(await lire()).toMatchObject({ etat: "prete", repos: null });
  await viderJournaux();
  return { ...t, agent, id, lire };
}
type Pret = Awaited<ReturnType<typeof pret>>;
const unPret = async (courriel: string, genre: Genre) => {
  const { agent, ...t } = await avecAgent(courriel);
  return pret(t, agent, genre);
};
/** Tenu par la pause de son agent, depuis un jour. */
async function unTenu(courriel: string, genre: Genre) {
  const p = await unPret(courriel, genre);
  await etat(p.jeton, p.agent, { pause: true });
  await jouer(p.titulaire, genre);
  await bientot(async () => expect(await p.lire()).toMatchObject({ etat: "prete", repos: p.agent }));
  await passer(p.titulaire, JOUR);
  const avant = await p.lire();
  expect(avant).toEqual({ etat: "prete", fin: avant.quand, quand: avant.quand, repos: p.agent });
  expect(avant.quand).toBeLessThanOrEqual(Date.now() + 6 * JOUR);
  return { ...p, avant };
}
/** Il repart, seul, et le mène à sa fin. */
async function repart(t: Pret, genre: Genre) {
  await bientot(async () => expect((await t.lire()).etat).toBe(genre === "reprise" ? "faite" : "finie"));
  expect(await appels()).not.toEqual([]);
}
/** L'alarme passée, il est abandonné : aucune échéance ne reste, aucun modèle n'est appelé. */
async function abandonne(t: Pret) {
  await bientot(async () => expect(await t.lire()).toMatchObject({ etat: "abandonnee", quand: null }));
  expect(await appels()).toEqual([]);
}
/** Combien de fois il a été tenu. */
const tenues = async (t: Pret, genre: Genre) => (await lignes(t.titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", `${genre}s_tenues`))[0]?.valeur ?? 0;

/** Ce qui met l'agent, ou le clone, au repos, et ce qui l'en sort. */
const REPOS = [
  ["l'agent mis en pause", "pause", (t: Pret) => etat(t.jeton, t.agent, { pause: true }), (t: Pret) => etat(t.jeton, t.agent, { pause: false })],
  ["l'agent archivé", "archive", (t: Pret) => etat(t.jeton, t.agent, { archive: true }), (t: Pret) => etat(t.jeton, t.agent, { archive: false })],
  ["le clone mis en pause", "clone", (t: Pret) => pauseClone(t.jeton, true), (t: Pret) => pauseClone(t.jeton, false)],
  ["le clone coupé par MEGGA", "megga", (t: Pret) => megga(t.titulaire, "couper"), (t: Pret) => megga(t.titulaire, "relancer")],
] as const;

for (const genre of ["reprise", "workflow"] as const)
  describe(`un travail tenu puis relâché : ${genre === "reprise" ? "une reprise" : "un workflow"}`, () => {
    /** L'arrêt posé dans l'environnement de cette instance seulement, comme par un déploiement ; `undefined` le lève. */
    const arreter = (o: Instance, titulaire: string, quoi?: "coupure" | "attente") => {
      const m = o.m as unknown as { env: Record<string | symbol, unknown>; vraiEnv?: Record<string | symbol, unknown> };
      m.vraiEnv ??= m.env;
      const pose: Json = quoi === "coupure" ? { COUPURE_GENERALE: "1" } : quoi === "attente" ? { PAIEMENT: "test", STRIPE_CLE: "rk_test_mineurs", PAIEMENT_TEST_TITULAIRES: titulaire } : {};
      m.env = new Proxy(m.vraiEnv, { get: (x, k) => pose[k as string] ?? x[k] });
    };
    for (const [nom, quoi] of [["une coupure générale", "coupure"], ["une attente de paiement", "attente"]] as const) {
      it(`2. rattrapé par une pause du clone pendant ${nom} : tenu de nouveau, même fin ; tout levé, il repart`, async () => {
        const t = await unTenu(`mineur-${genre}-${quoi}@exemple.fr`, genre);
        await dUnTrait(t.titulaire, async (o) => {
          await o.etatAgent(t.agent, { pause: false });
          await o.regler({ pause: true });
          arreter(o, t.titulaire, quoi);
        });
        await bientot(async () => expect(await t.lire()).toEqual(t.avant));
        await alarme(t.titulaire);
        expect(await t.lire()).toEqual(t.avant);
        expect(await appels()).toEqual([]);
        await dUnTrait(t.titulaire, async (o) => {
          arreter(o, t.titulaire);
          await o.regler({ pause: false });
        });
        await repart(t, genre);
      });

      it(`2. pendant ${nom}, sans pause du clone : abandonné, même son agent remis en pause`, async () => {
        const t = await unTenu(`mineur-${genre}-${quoi}-seule@exemple.fr`, genre);
        await dUnTrait(t.titulaire, async (o) => {
          await o.etatAgent(t.agent, { pause: false });
          await o.etatAgent(t.agent, { pause: true });
          arreter(o, t.titulaire, quoi);
        });
        await abandonne(t);
        expect(await tenues(t, genre)).toBe(1);
      });
    }

    for (const [nom, cle, reposer, reprendre] of REPOS)
      it(`3. ${nom} pendant qu'il se prépare : tenu de nouveau, même fin ; repris, il repart`, async () => {
        const t = await unTenu(`mineur-${genre}-prepare-${cle}@exemple.fr`, genre);
        await pendant(t.titulaire, `${genre}s:etat:${t.id}`, () => reposer(t));
        await etat(t.jeton, t.agent, { pause: false });
        await bientot(async () => expect(await t.lire()).toEqual(t.avant));
        expect(await appels()).toEqual([]);
        expect(await lignes(t.titulaire, "SELECT id FROM taches WHERE arret_le IS NOT NULL")).toEqual([]);
        await reprendre(t);
        await repart(t, genre);
      });

    for (const [nom, cle, repos] of [["remis en pause", "pause", { pause: true }], ["archivé", "archive", { archive: true }]] as const)
      it(`4. l'agent ${nom} avant l'alarme : tenu jusqu'à la même fin, pas sept jours de plus`, async () => {
        const t = await unTenu(`mineur-${genre}-fin-${cle}@exemple.fr`, genre);
        await dUnTrait(t.titulaire, async (o) => {
          await o.etatAgent(t.agent, { pause: false });
          await o.etatAgent(t.agent, repos);
        });
        await bientot(async () => expect(await t.lire()).toEqual(t.avant));
        await etat(t.jeton, t.agent, cle === "pause" ? { pause: false } : { archive: false });
        await repart(t, genre);
      });

    if (genre === "workflow")
      it("4. relâché, il attend encore un mail dans sa fenêtre, puis l'agent est remis en pause : tenu jusqu'à la même fin", async () => {
        const t = await unTenu("mineur-workflow-fenetre@exemple.fr", genre);
        // Un mail de ce workflow, parti d'un « oui », encore dans sa fenêtre : son échéance le nomme (workflows.ts, reprendre).
        await dUnTrait(t.titulaire, async (o) => {
          const { id } = o.m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'envoyer', '', 'valide', ?) RETURNING id", t.id, Date.now())[0] as Json;
          o.m.sql("INSERT INTO sorties (episode, genre, part_le, etat, cree_le) VALUES (?, 'mail', ?, 'en_attente', ?)", id, Date.now() + JOUR, Date.now());
          o.m.sql("UPDATE echeances SET donnees = json_set(donnees, '$.episode', ?) WHERE genre = 'workflow'", id);
          await o.etatAgent(t.agent, { pause: false });
        });
        await bientot(async () => expect((await t.lire()).quand).toBeGreaterThan(Date.now() + JOUR));
        expect(await t.lire()).toMatchObject({ etat: "prete", repos: null });
        expect(await tenues(t, genre)).toBe(1);
        await dUnTrait(t.titulaire, async (o) => {
          await o.etatAgent(t.agent, { pause: true });
          o.m.sql("UPDATE echeances SET quand = ? WHERE genre = 'workflow'", Date.now());
          await o.m.ctx.storage.setAlarm(Date.now());
        });
        await bientot(async () => expect(await tenues(t, genre)).toBe(2));
        expect(await t.lire()).toEqual(t.avant);
        expect(await appels()).toEqual([]);
      });

    it("4. l'agent remis en pause, cette fin passée quand l'alarme passe : abandonné, ni reparti ni tenu", async () => {
      const t = await unTenu(`mineur-${genre}-passee@exemple.fr`, genre);
      await dUnTrait(t.titulaire, async (o) => {
        await o.etatAgent(t.agent, { pause: false });
        await o.etatAgent(t.agent, { pause: true });
        o.m.sql("UPDATE echeances SET donnees = json_set(donnees, '$.fin', ?) WHERE genre = ?", Date.now() - 1, genre);
      });
      await abandonne(t);
      expect(await tenues(t, genre)).toBe(1);
      // Échu, et pas arrêté.
      expect(await lignes(t.titulaire, "SELECT id FROM taches WHERE arret_le IS NOT NULL")).toEqual([]);
      if (genre === "reprise") expect(await lignes(t.titulaire, "SELECT nom FROM compteurs WHERE nom LIKE 'reprises_abandonnees_%'")).toEqual([{ nom: "reprises_abandonnees_expiree" }]);
    });

    it("5. arrêté par le titulaire, puis le clone coupé par MEGGA : aucune échéance, aucune tenue de plus", async () => {
      const t = await unTenu(`mineur-${genre}-arrete@exemple.fr`, genre);
      await dUnTrait(t.titulaire, async (o) => {
        await o.etatAgent(t.agent, { pause: false });
        expect(await o.arreterTache(t.id)).toMatchObject({ etat: "abandonnee" });
        await o.couperParMegga(true);
      });
      await alarme(t.titulaire);
      await bientot(async () => expect(await lignes(t.titulaire, "SELECT id FROM echeances WHERE genre = ? AND (quand <= ? OR json_extract(donnees, '$.repos') IS NOT NULL)", genre, Date.now())).toEqual([]));
      expect((await t.lire()).etat).toBe("abandonnee");
      expect(await tenues(t, genre)).toBe(1);
      expect(await appels()).toEqual([]);
    });
  });

describe("3. une reprise jamais tenue, rattrapée pendant qu'elle se prépare", () => {
  /** L'alarme la prépare ; le geste tombe pendant la lecture de son état. */
  const preparee = async (courriel: string, geste: (t: Pret) => Promise<unknown>) => {
    const t = await unPret(courriel, "reprise");
    await pendant(t.titulaire, `reprises:etat:${t.id}`, () => geste(t));
    await jouer(t.titulaire, "reprise");
    return t;
  };

  for (const [nom, cle, reposer, reprendre] of REPOS.slice(0, 2))
    it(`${nom} : tenue sept jours, sans arrêt noté ; repris, elle repart`, async () => {
      const t = await preparee(`mineur-jamais-${cle}@exemple.fr`, reposer);
      await bientot(async () => expect(await t.lire()).toMatchObject({ etat: "prete", repos: t.agent }));
      const l = await t.lire();
      expect(l.fin).toBe(l.quand);
      expect(l.quand).toBeGreaterThan(Date.now() + 6 * JOUR);
      expect(await appels()).toEqual([]);
      expect(await lignes(t.titulaire, "SELECT id FROM taches WHERE arret_le IS NOT NULL")).toEqual([]);
      await reprendre(t);
      await repart(t, "reprise");
    });

  for (const [nom, cle, reposer] of REPOS.slice(2))
    it(`${nom} : abandonnée`, async () => {
      await abandonne(await preparee(`mineur-jamais-${cle}@exemple.fr`, reposer));
    });

  it("le clone mis en pause, puis repris avant qu'elle ne soit prête : abandonnée quand même", async () => {
    await abandonne(
      await preparee("mineur-jamais-levee@exemple.fr", async (t) => {
        await pauseClone(t.jeton, true);
        await pauseClone(t.jeton, false);
      }),
    );
  });

  it("l'agent puis le clone mis en pause, l'agent seul repris : abandonnée, rien ne part d'un clone en pause", async () => {
    await abandonne(
      await preparee("mineur-jamais-deux@exemple.fr", async (t) => {
        await etat(t.jeton, t.agent, { pause: true });
        await pauseClone(t.jeton, true);
        await etat(t.jeton, t.agent, { pause: false });
      }),
    );
  });

  it("arrêtée par le titulaire, son agent mis en pause : abandonnée, pas tenue", async () => {
    const t = await preparee("mineur-jamais-arret@exemple.fr", async (x) => {
      await etat(x.jeton, x.agent, { pause: true });
      expect(await dans(x.titulaire, (o) => o.arreterTache(x.id))).toMatchObject({ etat: "arretee" });
    });
    await abandonne(t);
    expect(await tenues(t, "reprise")).toBe(0);
  });
});
