// L'agent de l'immobilier (lot A3.1) : créé sans liste, il a les outils du clone, sauf `retenir`, et les autres métiers gardent les lectures.
// Aucune écriture d'un agent ne part seule, même quand le titulaire laisse son clone agir : en direct, confiée, reprise après un
// « oui » ou dans un workflow. Et les workflows que le titulaire seul lance (metadata.parLeTitulaire) s'ouvrent à un agent qui
// n'est pas en lecture seule, quand le titulaire les lui demande lui-même avant toute lecture. Face au faux Pipedrive
// (test/faux-modeles.js) : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { definition } from "../commun/specialistes";
import { convient, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import * as agents from "../src/titulaire/agents";
import { sousTache } from "../src/titulaire/delegation";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, type Tache, texteDe } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, journal, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const IMMOBILIER = "real-estate-buyer-seller";
const COMPTABLE = "finance-bookkeeper-controller";
const LECTURES = ["chercher_mails", "lire_mail", "voir_agenda"];
/** Les outils de départ de l'immobilier : ceux du clone, sauf la mémoire, qui n'attend pas de « oui ». */
const PROPOSITIONS = ["chercher_mails", "lire_mail", "envoyer_mail", "archiver_mail", "voir_agenda", "creer_evenement", "etiqueter_mail", "modifier_evenement", "repondre_invitation"];
const JETON = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const VISITE = "compte-rendu-visite";
const MANDATS = "echeances-mandats";
const ENTREE = { courriel: "ada@exemple.fr", compte_rendu: "Le séjour plaît, la cuisine est à refaire.", tache: "Rappeler Ada pour son offre", jours: 3 };
/** La clé du champ « Fin de mandat » du faux, quarante signes. */
const FIN = "f6".repeat(20);
const TITULAIRE = { parLeTitulaire: true, tapes: Object.keys(ENTREE), exacts: Object.keys(ENTREE) };
/** À une personne que la demande nomme : la seule raison de proposer serait le réglage, ou l'agent. */
const envoi = (n: number) => ["envoyer_mail", { a: "julie@exemple.fr", sujet: `Visite ${n}`, corps: "Bonjour Julie, la visite est confirmée." }];
const vrai = (m: unknown) => m as VraiMagasin;
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const faites = (r: Json) => (r.actions as Json[]).map((a) => [a.outil, a.decision]);
const creer = async (jeton: string, d: Json) => {
  const r = await appel("/agents", jeton, { prenom: "Paul", ...d });
  expect(r.statut).toBe(201);
  return r.corps as Json;
};
const demander = async (jeton: string, agent: number, texte: string) => (await appel(`/agents/${agent}/messages`, jeton, { texte })).corps as Json;
const file = (titulaire: string) => lignes(titulaire, "SELECT v.id, v.outil, v.motif, v.etat, t.agent FROM a_valider v JOIN taches t ON t.id = v.tache ORDER BY v.id");
const enAttente = async (titulaire: string) => (await file(titulaire)).filter((x) => x.etat === "en_attente");
const leWorkflow = async (titulaire: string) => (await lignes(titulaire, "SELECT w.id, w.workflow, w.etat, t.agent FROM workflows w JOIN taches t ON t.id = w.id"))[0];
const versPipedrive = async () => (await journal()).filter((x) => x.hote === "api.pipedrive.com");
const ecrites = async () => (await versPipedrive()).filter((x) => x.methode !== "GET").map((x) => ({ ligne: `${x.methode} ${x.chemin}`, corps: JSON.parse(x.corps) as Json }));
const reglerApplications = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });

/** Un titulaire qui a tout mis en « agir » et a déjà tout fait une fois : son clone agirait seul. */
async function toutAgir(courriel: string) {
  const t = await inscrire(courriel);
  for (const domaine of ["mails", "agenda", "administratif"])
    for (const genre of ["agir", "envoyer"]) await appel("/autonomie", t.jeton, { domaine, genre, niveau: "agir" }, "PUT");
  await dejaFait(t.titulaire);
  return t;
}
/** Le même, Pipedrive branché, et son agent de l'immobilier (l'agent 2), créé comme l'écran le crée : sans liste d'outils. */
async function avecPipedrive(courriel: string, outils?: string[]) {
  const t = await toutAgir(courriel);
  expect((await appel("/applications/cle", t.jeton, { application: "pipedrive", cle: { secret_text: JETON } })).statut).toBe(201);
  await creer(t.jeton, { specialite: { catalogue: IMMOBILIER }, ...(outils ? { outils } : {}) });
  await viderJournaux();
  return t;
}
async function oui(jeton: string, titulaire: string, item: number) {
  const r = await appel(`/a-valider/${item}`, jeton, { decision: "oui" });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  return r;
}
/** L'agent 2 lance lui-même ce workflow, par son lanceur, avec ce que sa tâche a déjà lu ; le statut rendu au modèle. */
const parSonLanceur = (titulaire: string, tache: Json, lu: Json = { aLu: false, aLuTiers: false }, options: Json = {}) =>
  dans(titulaire, async (m) => {
    const t = await agents.tacheDe(vrai(m), 2, "Bonjour.", true, options as never);
    if (!t.workflow) return null;
    const mere = { origine: "titulaire", gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [texteDe(JSON.stringify(ENTREE))], id: crypto.randomUUID(), agent: 2, ...tache };
    const r = await t.workflow.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: VISITE, entree: ENTREE } }, mere as never, lu as never);
    return JSON.parse(r.contenu) as Json;
  });
/** Ce que l'outil de lancement offre : les identifiants des workflows. */
const offerts = (l: { outil: { schema: unknown } } | undefined) => ((l?.outil.schema as Json)?.properties.workflow.enum ?? []) as string[];

beforeEach(async () => {
  await viderJournaux();
  await reglerApplications({ defaut: true });
});
afterEach(() => reglerApplications({ defaut: true }));

describe("les outils de départ", () => {
  it("l'immobilier : ceux du clone, sauf la mémoire ; un autre métier, une spécialité libre : les lectures", async () => {
    const { jeton } = await inscrire("immo-depart@exemple.fr");
    expect((await creer(jeton, { specialite: { catalogue: IMMOBILIER } })).outils).toEqual(PROPOSITIONS);
    expect((await creer(jeton, { specialite: { catalogue: COMPTABLE } })).outils).toEqual(LECTURES);
    expect((await creer(jeton, { specialite: { libre: "Agent immobilier" } })).outils).toEqual(LECTURES);
  });

  it("tout le catalogue : seuls les spécialistes du métier immobilier écrivent au départ", async () => {
    const { titulaire } = await inscrire("immo-catalogue@exemple.fr");
    const parId = await dans(titulaire, async (m) => {
      const r: Json = {};
      for (const s of definition().specialistes) {
        const p = await agents.preparer(vrai(m), { prenom: "Paul", specialite: { catalogue: s.id } });
        if (!("ecrire" in p)) throw new Error(s.id);
        const id = p.ecrire();
        r[s.id] = JSON.parse((m.sql("SELECT outils FROM agents WHERE id = ?", id) as Json[])[0].outils);
        m.sql("DELETE FROM agents WHERE id = ?", id);
      }
      return r;
    });
    for (const s of definition().specialistes) expect(parId[s.id], s.id).toEqual(s.metiers?.includes("immobilier") ? PROPOSITIONS : LECTURES);
    expect(Object.keys(parId).filter((id) => parId[id].length > LECTURES.length)).toEqual([IMMOBILIER]);
  });

  it("une liste donnée garde le dessus, vide comprise ; changer de spécialité ne touche pas à la liste", async () => {
    const { jeton } = await inscrire("immo-liste@exemple.fr");
    expect((await creer(jeton, { specialite: { catalogue: IMMOBILIER }, outils: ["voir_agenda"] })).outils).toEqual(["voir_agenda"]);
    expect((await creer(jeton, { specialite: { catalogue: IMMOBILIER }, outils: [] })).outils).toEqual([]);
    const comptable = await creer(jeton, { specialite: { catalogue: COMPTABLE } });
    const change = await appel(`/agents/${comptable.id}`, jeton, { specialite: { catalogue: IMMOBILIER } }, "PUT");
    expect(change.corps).toMatchObject({ specialite: { catalogue: IMMOBILIER }, outils: LECTURES });
  });
});

describe("rien ne part seul d'un agent, le curseur sur « agir »", () => {
  it("en direct : le clone enverrait seul ; l'agent propose, pour l'immobilier comme pour un autre métier", async () => {
    const { jeton, titulaire } = await toutAgir("immo-direct@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    await creer(jeton, { specialite: { catalogue: COMPTABLE }, outils: [...agents.OUTILS_AGENT] });
    // Le témoin : la même demande, au clone.
    expect(faites((await appel("/messages", jeton, { texte: suite([envoi(1)]) })).corps as Json)).toEqual([["envoyer_mail", "agir"]]);
    for (const agent of [2, 3]) expect(faites(await demander(jeton, agent, suite([envoi(agent)])))).toEqual([["envoyer_mail", "proposer"]]);
    // Son motif reste celui des autres signaux, ici aucun : jamais « routine ».
    expect(await file(titulaire)).toMatchObject([
      { outil: "envoyer_mail", motif: "reglage", agent: 2 },
      { outil: "envoyer_mail", motif: "reglage", agent: 3 },
    ]);
  });

  it("un événement sans invité aussi, pas seulement un envoi ; une lecture reste faite sans demande", async () => {
    const { jeton } = await toutAgir("immo-genres@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    const evenement = ["creer_evenement", { titre: "Visite", debut: "2027-01-14T09:00:00Z", fin: "2027-01-14T09:30:00Z" }];
    expect(faites((await appel("/messages", jeton, { texte: suite([evenement]) })).corps as Json)).toEqual([["creer_evenement", "agir"]]);
    expect(faites(await demander(jeton, 2, suite([evenement])))).toEqual([["creer_evenement", "proposer"]]);
    expect(faites(await demander(jeton, 2, suite([["chercher_mails", {}]])))).toEqual([["chercher_mails", "lu"]]);
    // La mémoire n'attend pas de « oui » : il n'a pas cet outil.
    expect(faites(await demander(jeton, 2, suite([["retenir", { fait: "Vit à Lyon." }]])))).toEqual([["retenir", "refuser"]]);
  });

  it("confiée par le clone : la tâche de l'agent propose", async () => {
    const { jeton, titulaire } = await toutAgir("immo-confiee@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    const r = (await appel("/messages", jeton, { texte: suite([["confier", { agent: 2, demande: suite([envoi(1)]) }]]) })).corps as Json;
    expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer", agent: 2 }]);
    expect(await file(titulaire)).toMatchObject([{ outil: "envoyer_mail", agent: 2, etat: "en_attente" }]);
  });

  it("reprise après un « oui » : l'action suivante attend elle aussi", async () => {
    const { jeton, titulaire } = await toutAgir("immo-reprise@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    const r = await demander(jeton, 2, suite([envoi(1), "FIN", envoi(2)]));
    expect(faites(r)).toEqual([["envoyer_mail", "proposer"]]);
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect(await file(titulaire)).toMatchObject([
      { outil: "envoyer_mail", etat: "valide", agent: 2 },
      { outil: "envoyer_mail", etat: "en_attente", agent: 2 },
    ]);
  });

  it("dans un workflow : l'étape qui partirait seule chez le clone est proposée, sans le motif d'une routine", async () => {
    const moi = "immo-etape@exemple.fr";
    const { jeton, titulaire } = await toutAgir(moi);
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    const g = structuredClone(WORKFLOWS.get(VISITE)!) as unknown as Json;
    g.id = "essai-immo";
    g.metadata = { ...g.metadata };
    delete g.metadata.parLeTitulaire;
    g.graph = [
      { type: "mapping", id: "prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "tache" }, corps: { initData: true, path: "compte_rendu" } }) },
      { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
    ];
    WORKFLOWS.set(g.id, verifier(g) as never);
    try {
      const lancer = (agent?: number) =>
        dans(titulaire, async (m) =>
          workflows.lancer(vrai(m), g.id, { ...ENTREE, courriel: moi }, { ...TITULAIRE, ...(agent ? { agent, specialiste: IMMOBILIER, droits: (await agents.droitsDeLAgent(vrai(m), agent))! } : {}) }),
        ) as Promise<Json>;
      // Le témoin : lancé par le clone, l'envoi au titulaire lui-même part sans demande.
      await lancer();
      expect(await file(titulaire)).toEqual([]);
      const r = await lancer(2);
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(await file(titulaire)).toMatchObject([{ outil: "envoyer_mail", motif: "reglage", etat: "en_attente", agent: 2 }]);
    } finally {
      WORKFLOWS.delete(g.id);
    }
  });

  it("un doute du contrôle de cohérence garde son motif : jamais dans « Tout valider »", async () => {
    const { jeton, titulaire } = await toutAgir("immo-doute@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    await demander(jeton, 2, suite([["envoyer_mail", { a: "julie@exemple.fr", sujet: "INCOHERENT", corps: "Bonjour Julie." }]]));
    expect(await file(titulaire)).toMatchObject([{ outil: "envoyer_mail", motif: "coherence", agent: 2 }]);
  });

  it("une décision plus sévère passe avant : en pause, rien n'est proposé ; une routine garde son motif", async () => {
    const { jeton, titulaire } = await toutAgir("immo-severe@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER } });
    await dans(titulaire, async (m) => {
      const t = await agents.tacheDe(vrai(m), 2, suite([envoi(1)]), false, { sansLeTitulaire: true });
      await executerTache(vrai(m), { origine: "mission", gamme: "standard", cout: 0, nouveaux: [texteDe(suite([envoi(1)]))], proposer: "Une routine attend toujours votre accord.", ...t } as Tache);
    });
    expect(await file(titulaire)).toMatchObject([{ outil: "envoyer_mail", motif: "routine", agent: 2 }]);
    await appel("/pause", jeton, { pause: true });
    const r = await demander(jeton, 2, suite([envoi(2)]));
    expect((r.actions as Json[]).map((a) => a.decision)).not.toContain("proposer");
    expect(await file(titulaire)).toHaveLength(1);
  });

  it("une lecture chez une application branchée se décide comme celle du clone", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-lecture@exemple.fr");
    const lire = suite([["t_k-pipedrive__list_deals", {}]]);
    const clone = (await appel("/messages", jeton, { texte: lire })).corps as Json;
    expect(faites(clone)).toEqual([["t_k-pipedrive__list_deals", "lu"]]);
    expect((await demander(jeton, 2, lire)).actions).toEqual(clone.actions);
    expect(await file(titulaire)).toEqual([]);
  });
});

describe("les workflows que le titulaire seul lance, par son agent", () => {
  it("compte-rendu-visite de bout en bout : lu sans demande, chaque écriture proposée, faite au « oui »", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-visite@exemple.fr");
    const r = await demander(jeton, 2, suite([["lancer_workflow", { workflow: VISITE, entree: ENTREE }]]));
    expect(faites(r)).toEqual([["lancer_workflow", "agir"]]);
    expect(await leWorkflow(titulaire)).toMatchObject({ workflow: VISITE, etat: "en_pause", agent: 2 });
    // La recherche de l'affaire est faite : aucune lecture n'attend, la note seule.
    const lectures = (await versPipedrive()).filter((x) => x.methode === "GET");
    expect(lectures.length).toBeGreaterThan(0);
    const [note, ...reste] = await enAttente(titulaire);
    expect(reste).toEqual([]);
    expect(note).toMatchObject({ outil: "t_k-pipedrive__add_note", agent: 2 });
    expect(note.motif).not.toBe("routine");
    expect(await ecrites()).toEqual([]);

    expect((await oui(jeton, titulaire, note.id)).statut).toBe(200);
    expect(await ecrites()).toEqual([{ ligne: "POST /v1/notes", corps: { content: `<p>${ENTREE.compte_rendu}</p>`, deal_id: 11 } }]);
    const [tache] = await enAttente(titulaire);
    expect(tache).toMatchObject({ outil: "t_k-pipedrive__create_activity", agent: 2 });
    expect((await oui(jeton, titulaire, tache.id)).statut).toBe(200);
    expect((await ecrites()).at(-1)).toMatchObject({ ligne: "POST /api/v2/activities", corps: { subject: ENTREE.tache, deal_id: 11 } });
    expect((await leWorkflow(titulaire)).etat).toBe("finie");
  });

  it("offerts à l'agent qui écrit, et montrés sur sa fiche : la même liste ; en lecture seule ou pour une routine, aucun", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-offerts@exemple.fr");
    await creer(jeton, { specialite: { catalogue: IMMOBILIER }, outils: LECTURES });
    const reserves = [...WORKFLOWS.values()].filter((g) => g.metadata.parLeTitulaire && convient(g, IMMOBILIER)).map((g) => g.id);
    expect(reserves).toEqual(expect.arrayContaining([VISITE, MANDATS]));
    const vus = await dans(titulaire, async (m) => {
      const de = async (agent: number, o = {}) => offerts((await agents.tacheDe(vrai(m), agent, "Bonjour.", true, o)).workflow as never);
      return { ecrit: await de(2), lit: await de(3), routine: await de(2, { sansLeTitulaire: true }) };
    });
    expect(vus.ecrit).toEqual(expect.arrayContaining(reserves));
    for (const id of reserves) {
      expect(vus.lit, id).not.toContain(id);
      expect(vus.routine, id).not.toContain(id);
    }
    const fiche = async (agent: number) => ((await appel(`/agents/${agent}/workflows`, jeton)).corps as Json);
    const noms = (c: Json) => ((Array.isArray(c) ? c : (Object.values(c).find(Array.isArray) as Json[])) as Json[]).map((x) => x.nom as string);
    // La fiche ne montre rien que le lanceur n'offre pas ; ce qui manque d'application s'y dit à part (`manque`).
    for (const nom of noms(await fiche(2))) expect(vus.ecrit).toContain(nom);
    expect(noms(await fiche(2))).toEqual(expect.arrayContaining([VISITE, MANDATS]));
    for (const id of reserves) expect(noms(await fiche(3)), id).not.toContain(id);
  });

  it("le lanceur : après un contenu lu, depuis une routine ou un mail reçu, refusé ; rien n'est lu ni proposé", async () => {
    const { titulaire } = await avecPipedrive("immo-refus@exemple.fr");
    for (const lu of [{ aLu: true, aLuTiers: false }, { aLu: false, aLuTiers: true }, { aLu: false, aLuTiers: false, aLuDocuments: true }, { aLu: false, aLuTiers: false, partiTiers: true }])
      expect(await parSonLanceur(titulaire, {}, lu), JSON.stringify(lu)).toMatchObject({ status: "refused" });
    expect(await parSonLanceur(titulaire, { origine: "mission", cause: { genre: "routine" } })).toMatchObject({ status: "refused" });
    expect(await parSonLanceur(titulaire, { origine: "contenu" })).toMatchObject({ status: "refused" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await versPipedrive()).toEqual([]);
    expect(await file(titulaire)).toEqual([]);
  });

  it("hors du lanceur : sans le titulaire, en lecture seule, un agent sans droits ou des droits sans agent, refusé", async () => {
    const { titulaire } = await avecPipedrive("immo-direct-refus@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const droits = (await agents.droitsDeLAgent(vrai(m), 2))!;
      const lancer = (o: Json) => workflows.lancer(vrai(m), VISITE, ENTREE, { ...TITULAIRE, ...o } as never);
      return [
        await lancer({ agent: 2, specialiste: IMMOBILIER, droits, parLeTitulaire: false }),
        await lancer({ agent: 2, specialiste: IMMOBILIER, droits: { ...droits, lecture: true } }),
        await lancer({ agent: 2 }),
        await lancer({ specialiste: IMMOBILIER, droits }),
      ];
    });
    expect(r.map((x) => Object.keys(x))).toEqual(r.map(() => ["refus"]));
    expect(await versPipedrive()).toEqual([]);
  });

  it("une lecture seule stricte : même un workflow réservé qui ne ferait que lire reste fermé à un agent qui ne fait que lire", async () => {
    const { titulaire } = await avecPipedrive("immo-que-lire@exemple.fr");
    const g = structuredClone(WORKFLOWS.get(VISITE)!) as unknown as Json;
    g.id = "essai-immo-lire";
    g.graph = g.graph.slice(0, 2);
    WORKFLOWS.set(g.id, verifier(g) as never);
    try {
      const r = await dans(titulaire, async (m) => {
        const droits = (await agents.droitsDeLAgent(vrai(m), 2))!;
        const lecture = { ...droits, outils: LECTURES, lecture: true };
        return {
          offertLecture: offerts(workflows.lanceur(vrai(m), IMMOBILIER, lecture) as never),
          offertEcrit: offerts(workflows.lanceur(vrai(m), IMMOBILIER, droits) as never),
          lance: await workflows.lancer(vrai(m), g.id, ENTREE, { ...TITULAIRE, agent: 2, specialiste: IMMOBILIER, droits: lecture }),
        };
      });
      expect(r.offertEcrit).toContain(g.id);
      expect(r.offertLecture).not.toContain(g.id);
      expect(r.lance).toEqual({ refus: "titulaire" });
    } finally {
      WORKFLOWS.delete(g.id);
    }
  });

  it("une demande confiée par le clone n'a pas l'outil qui lance", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-confie-wf@exemple.fr");
    const sienne = await dans(titulaire, async (m) => {
      const parent: Tache & { id: string } = { id: crypto.randomUUID(), origine: "titulaire", gamme: "standard", cout: 1, systeme: "s", outils: OUTILS_CLONE, tiers: true, nouveaux: [texteDe("Bonjour.")] };
      return Object.keys(sousTache(parent, await agents.tacheDe(vrai(m), 2, "Bonjour.", false), "Bonjour.", { aLu: false, aLuTiers: false }));
    });
    expect(sienne).not.toContain("workflow");
    await appel("/messages", jeton, { texte: suite([["confier", { agent: 2, demande: suite([["lancer_workflow", { workflow: VISITE, entree: ENTREE }]]) }]]) });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await versPipedrive()).toEqual([]);
  });

  it("sa liste ramenée aux lectures pendant la pause : le « oui » ne fait rien partir", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-retire@exemple.fr");
    await demander(jeton, 2, suite([["lancer_workflow", { workflow: VISITE, entree: ENTREE }]]));
    const [note] = await enAttente(titulaire);
    expect((await appel("/agents/2", jeton, { outils: LECTURES }, "PUT")).statut).toBe(200);
    expect((await oui(jeton, titulaire, note.id)).statut).not.toBe(200);
    expect(await ecrites()).toEqual([]);
    expect(await enAttente(titulaire)).toEqual([]);
    expect((await leWorkflow(titulaire)).etat).toBe("echec");
  });

  it("sa liste ramenée aux lectures après le « oui » : la suite s'arrête, la seconde écriture n'est pas proposée", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-retire-suite@exemple.fr");
    await demander(jeton, 2, suite([["lancer_workflow", { workflow: VISITE, entree: ENTREE }]]));
    const [note] = await enAttente(titulaire);
    expect((await appel(`/a-valider/${note.id}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect((await appel("/agents/2", jeton, { outils: LECTURES }, "PUT")).statut).toBe(200);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect(await enAttente(titulaire)).toEqual([]);
    expect((await leWorkflow(titulaire)).etat).toBe("echec");
    expect((await ecrites()).map((x) => x.ligne)).not.toContain("POST /api/v2/activities");
  });

  it("Pipedrive retiré pendant la pause : le « oui » ne fait rien partir, la suite s'arrête", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-debranche@exemple.fr");
    await demander(jeton, 2, suite([["lancer_workflow", { workflow: VISITE, entree: ENTREE }]]));
    const [note] = await enAttente(titulaire);
    expect((await appel("/outils/retirer", jeton, { id: "k-pipedrive" })).statut).toBe(200);
    expect((await oui(jeton, titulaire, note.id)).statut).not.toBe(200);
    expect(await ecrites()).toEqual([]);
    expect(await enAttente(titulaire)).toEqual([]);
  });

  it("les droits du moment, pas ceux du lancement : hors de ses familles, rien n'est lu ; ramené aux lectures, la lecture attend", async () => {
    const { titulaire } = await avecPipedrive("immo-moment@exemple.fr");
    const lancer = (f: (d: workflows.Droits) => workflows.Droits) =>
      dans(titulaire, async (m) =>
        workflows.lancer(vrai(m), VISITE, ENTREE, { ...TITULAIRE, agent: 2, specialiste: IMMOBILIER, droits: f((await agents.droitsDeLAgent(vrai(m), 2))!) }),
      ) as Promise<Json>;
    expect(await lancer((d) => ({ ...d, applications: d.applications.filter((a) => a !== "pipedrive") }))).toEqual({ refus: "inconnu" });
    expect(await file(titulaire)).toEqual([]);
    // Lancé avec des droits d'écriture qu'il n'a plus : aucune lecture sans demande.
    await dans(titulaire, async (m) => agents.modifier(vrai(m), 2, { outils: LECTURES }));
    expect(await lancer((d) => ({ ...d, outils: [...agents.OUTILS_AGENT], lecture: false }))).toMatchObject({ etat: "en_pause" });
    expect(await versPipedrive()).toEqual([]);
    expect((await enAttente(titulaire)).map((x) => x.outil)).toEqual([expect.not.stringMatching(/add_note|create_activity/)]);
  });

  it("echeances-mandats : les échéances lues sans demande, une tâche proposée par mandat, au nom de l'agent", async () => {
    const { jeton, titulaire } = await avecPipedrive("immo-mandats@exemple.fr");
    const jour = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const taches = [{ sujet: "Mandat Vevey", corps: "Vevey" }, { sujet: "Mandat Lutry", corps: "Lutry" }];
    await reglerApplications({
      pdMandats: [
        { id: 71, title: `Villa EXTRAITURI:${encodeURIComponent(JSON.stringify({ taches }))}`, owner_id: 1, person_id: null, org_id: null, value: 0, currency: "CHF", status: "open", stage_id: 9, pipeline_id: 2, update_time: null, custom_fields: { [FIN]: jour(10) } },
      ],
    });
    await demander(jeton, 2, suite([["lancer_workflow", { workflow: MANDATS, entree: { tunnel: "Mandats", champ: "Fin de mandat", jours: 30 } }]]));
    expect(await leWorkflow(titulaire)).toMatchObject({ workflow: MANDATS, etat: "en_pause", agent: 2 });
    expect((await enAttente(titulaire)).map((x) => [x.outil, x.agent, x.motif])).toEqual(taches.map(() => ["t_k-pipedrive__create_activity", 2, "contenu"]));
    expect(await ecrites()).toEqual([]);
  });
});
