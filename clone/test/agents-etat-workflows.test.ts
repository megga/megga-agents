// Les workflows d'un agent en pause ou archivé (lot M1 de la barre, relecture) : arrêtés au prochain point de contrôle quel
// que soit le chemin qui les mène (une tâche confiée, l'alarme), tenus sept jours au plus quand ils attendent leur reprise, sans
// tenir la place des workflows qui tournent, rendus à leur chemin à la suppression de l'agent (workflows.ts, stoppe, reprendre, purger ;
// agents.ts, tenir, reveillerEcheances, supprimer).

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as reprise from "../src/titulaire/reprise";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, journal, passer, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const ID = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.essai";
const AUTRE = "finance-bookkeeper-controller.essai-fini";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const etat = (jeton: string, id: number, corps: unknown) => appel(`/agents/${id}/etat`, jeton, corps, "PUT");
const redactions = async () => (await journal()).filter((x) => x.corps.includes("You write short, clear messages"));

/** Un graphe d'essai sous le spécialiste du comptable, l'entrée du workflow livré. */
function graphe(etapes: Json[], id: string): Json {
  const g = structuredClone(WORKFLOWS.get(ID)!) as unknown as Json;
  g.id = id;
  g.metadata = { ...g.metadata, specialiste: id.split(".")[0] };
  g.graph = etapes;
  return g;
}
const CONSIGNE = { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Extract the contact.\n<texte>${initData.client}</texte>" } }) };
const BROUILLON = { type: "agent", id: "brouillon", agentId: "redaction" };
/** Un rappel proposé : le workflow se met en pause. */
const PAUSE = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
];
const FINI = [{ type: "mapping", id: "texte", mapConfig: JSON.stringify({ texte: { initData: true, path: "client" } }) }];

beforeEach(async () => {
  await viderJournaux();
  for (const [id, etapes] of [[ESSAI, [...PAUSE, CONSIGNE, BROUILLON]], [AUTRE, FINI]] as const) WORKFLOWS.set(id, verifier(graphe([...etapes], id)) as never);
  return () => {
    WORKFLOWS.delete(ESSAI);
    WORKFLOWS.delete(AUTRE);
  };
});

/** Un titulaire, un agent (l'agent 2), et une tâche de cet agent confiée par une demande du clone. */
async function avecAgent(courriel: string) {
  const t = await inscrire(courriel);
  const r = await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { libre: "Assistante administrative" } });
  expect(r.statut).toBe(201);
  const agent = r.corps.id as number;
  const racine = crypto.randomUUID();
  const confiee = crypto.randomUUID();
  await lignes(t.titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'titulaire', 'standard', 'en_cours', 0, ?, ?)", racine, Date.now(), racine);
  await lignes(t.titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, agent, parent, trace) VALUES (?, 'titulaire', 'standard', 'en_cours', 0, ?, ?, ?, ?)", confiee, Date.now(), agent, racine, racine);
  return { ...t, agent, racine, confiee };
}
/** Le workflow lancé par la tâche confiée à l'agent. */
const lancer = (titulaire: string, agent: number, parent: string, id = ESSAI) =>
  dans(titulaire, async (m) => workflows.lancer(vrai(m), id, ENTREE, { parLeTitulaire: true, parent, agent })) as Promise<Json>;
/** En pause sur le rappel, puis prêt après le « oui » : sa reprise due. */
async function pret(titulaire: string, agent: number, parent: string): Promise<string> {
  const r = await lancer(titulaire, agent, parent);
  expect(r.etat).toBe("en_pause");
  await lignes(titulaire, "UPDATE a_valider SET etat = 'valide' WHERE tache = ?", r.id);
  await dans(titulaire, async (m) => workflows.apresDecision(vrai(m), r.id));
  expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", r.id)).toEqual([{ etat: "prete" }]);
  return r.id as string;
}

const JOUR = 86_400_000;
/** L'alarme de l'instance, avec ce qui est dû. */
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
/** Prêt, son agent mis au repos avant l'alarme, qui le tient : sept jours, jamais plus. */
async function tenu(courriel: string, repos: { pause: true } | { archive: true }) {
  const t = await avecAgent(courriel);
  const id = await pret(t.titulaire, t.agent, t.confiee);
  await etat(t.jeton, t.agent, repos);
  // Prêt depuis trois heures quand l'alarme passe : les sept jours partent de sa tenue.
  await passer(t.titulaire, 3 * 3600_000);
  await jouer(t.titulaire, "workflow");
  const [e] = await lignes(t.titulaire, "SELECT quand, json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'workflow'");
  expect(e.repos).toBe(t.agent);
  expect(e.quand).toBeGreaterThan(Date.now() + 7 * JOUR - 60_000);
  expect(e.quand).toBeLessThanOrEqual(Date.now() + 7 * JOUR);
  expect(await lignes(t.titulaire, "SELECT etat, maj_le FROM workflows WHERE id = ?", id)).toEqual([{ etat: "prete", maj_le: e.quand - 7 * JOUR }]);
  return { ...t, id };
}

describe("le workflow d'un agent mis en pause ou archivé", () => {
  it("lancé par une tâche confiée : il s'arrête au point de contrôle suivant, rien d'autre ne part", async () => {
    const { titulaire, agent, confiee } = await avecAgent("etat-wf-confie@exemple.fr");
    // Sans réponse du rappel : un graphe qui rédige d'abord.
    WORKFLOWS.set(ESSAI, verifier(graphe([CONSIGNE, BROUILLON, ...PAUSE], ESSAI)) as never);
    await lignes(titulaire, `CREATE TRIGGER pause_agent AFTER UPDATE OF etape ON workflows WHEN NEW.etape = 1 BEGIN UPDATE agents SET pause = 1 WHERE id = ${agent}; END`);
    const r = await lancer(titulaire, agent, confiee);
    expect(r.etat).toBe("abandonnee");
    expect(await redactions()).toEqual([]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider WHERE tache = ?", r.id)).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", r.id)).toEqual([{ etat: "arretee" }]);
  });

  it("repris par l'alarme : la pause tombée pendant la reprise l'arrête avant l'étape suivante", async () => {
    const { titulaire, agent, confiee } = await avecAgent("etat-wf-alarme@exemple.fr");
    const id = await pret(titulaire, agent, confiee);
    await lignes(titulaire, `CREATE TRIGGER pause_agent AFTER UPDATE OF etape ON workflows WHEN NEW.etape = 3 BEGIN UPDATE agents SET pause = 1 WHERE id = ${agent}; END`);
    await viderJournaux();
    await jouer(titulaire, "workflow");
    expect(await redactions()).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee" }]);
  });

  it("prêt pendant la pause : tenu, sans tenir la place ; repris six jours après, la nuit passée, il repart où il en était", async () => {
    const { jeton, titulaire, agent, id } = await tenu("etat-wf-tenu@exemple.fr", { pause: true });
    // Tenu, il ne prend pas la seule place de l'offre : un workflow du clone se lance.
    expect((await dans(titulaire, async (m) => workflows.lancer(vrai(m), AUTRE, ENTREE, { parLeTitulaire: true })) as Json).etat).toBe("finie");
    await passer(titulaire, 6 * JOUR);
    await alarme(titulaire);
    await dans(titulaire, async (m) => reprise.purger(vrai(m)));
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "prete" }]);
    await etat(jeton, agent, { pause: false });
    await viderJournaux();
    await alarme(titulaire);
    expect(await redactions()).not.toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "finie" }]);
  });

  for (const [i, voie] of ["la nuit passée", "ni la nuit ni l'alarme passées", "l'alarme de la fin de sa tenue passée"].entries())
    it(`tenu huit jours, ${voie} : abandonné, il ne repart pas à la reprise de son agent, rien ne part`, async () => {
      const { jeton, titulaire, agent, id } = await tenu(`etat-wf-huit-${i}@exemple.fr`, { archive: true });
      const propositions = await lignes(titulaire, "SELECT id, etat FROM a_valider ORDER BY id");
      await viderJournaux();
      await passer(titulaire, 8 * JOUR);
      if (voie === "la nuit passée") await dans(titulaire, async (m) => reprise.purger(vrai(m)));
      else if (voie.startsWith("l'alarme")) await alarme(titulaire);
      expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: voie.startsWith("ni") ? "prete" : "abandonnee" }]);
      await etat(jeton, agent, { archive: false });
      await alarme(titulaire);
      expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee" }]);
      expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", id)).toEqual([{ etat: "echec" }]);
      expect(await redactions()).toEqual([]);
      expect(await lignes(titulaire, "SELECT id, etat FROM a_valider ORDER BY id")).toEqual(propositions);
      expect(await lignes(titulaire, "SELECT genre FROM echeances WHERE genre = 'workflow'")).toEqual([]);
    });

  it("repris juste avant la fin de sa tenue, la file occupée : la nuit ne l'abandonne pas, il repart", async () => {
    const { jeton, titulaire, agent, id } = await tenu("etat-wf-juste@exemple.fr", { pause: true });
    await passer(titulaire, 7 * JOUR - 3600_000);
    await etat(jeton, agent, { pause: false });
    await passer(titulaire, 2 * 3600_000);
    await dans(titulaire, async (m) => reprise.purger(vrai(m)));
    await alarme(titulaire);
    expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "finie" }]);
  });

  it("en pause sur une décision : ses sept jours courent depuis sa pause, au repos de son agent comme à sa reprise", async () => {
    const { jeton, titulaire, agent, confiee } = await avecAgent("etat-wf-decision@exemple.fr");
    const { id } = await lancer(titulaire, agent, confiee);
    const depuis = async () => (await lignes(titulaire, "SELECT etat, maj_le FROM workflows WHERE id = ?", id))[0];
    const debut = await depuis();
    expect(debut.etat).toBe("en_pause");
    await etat(jeton, agent, { pause: true });
    await etat(jeton, agent, { pause: false });
    expect(await depuis()).toEqual(debut);
    await etat(jeton, agent, { pause: true });
    await passer(titulaire, 6 * JOUR);
    await dans(titulaire, async (m) => reprise.purger(vrai(m)));
    expect((await depuis()).etat).toBe("en_pause");
    await passer(titulaire, 2 * JOUR);
    await dans(titulaire, async (m) => reprise.purger(vrai(m)));
    expect((await depuis()).etat).toBe("abandonnee");
  });

  it("supprimé pendant que son workflow est tenu : l'échéance revient, la reprise passe tout de suite", async () => {
    const { jeton, titulaire, agent, confiee } = await avecAgent("etat-wf-supprime@exemple.fr");
    const id = await pret(titulaire, agent, confiee);
    await etat(jeton, agent, { archive: true });
    await jouer(titulaire, "workflow");
    expect(await lignes(titulaire, "SELECT json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'workflow'")).toEqual([{ repos: agent }]);
    expect((await appel(`/agents/${agent}`, jeton, undefined, "DELETE")).statut).toBe(200);
    const [e] = await lignes(titulaire, "SELECT quand, json_extract(donnees, '$.repos') AS repos FROM echeances WHERE genre = 'workflow'");
    expect(e.repos).toBeNull();
    expect(e.quand).toBeLessThanOrEqual(Date.now());
    await jouer(titulaire, "workflow");
    expect((await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0].etat).not.toBe("prete");
  });
});

describe("le Journal d'un workflow arrêté par la pause de son agent (relecture de M1)", () => {
  /** Les lignes du Journal, en cours et rangées. */
  const toutes = async (jeton: string) => {
    const p = (await appel("/journal/taches", jeton)).corps as Json;
    return [...(p.en_cours ?? []), ...p.jours.flatMap((j: Json) => j.lignes)] as Json[];
  };

  for (const lance of ["par une tâche confiée", "par la demande de l'agent", "par une tâche confiée arrêtée seule"] as const)
    it(`lancé ${lance}, finie avant lui : repris par l'alarme et arrêté par la pause, ${lance.endsWith("seule") ? "sa ligne reste celle de la demande" : "sa ligne le dit"}`, async () => {
      const { jeton, titulaire, agent, confiee, racine } = await avecAgent(`etat-wf-journal-${["confie", "direct", "seule"][["par une tâche confiée", "par la demande de l'agent", "par une tâche confiée arrêtée seule"].indexOf(lance)]}@exemple.fr`);
      let parent = confiee;
      let ligne = racine;
      if (lance === "par la demande de l'agent") {
        parent = ligne = crypto.randomUUID();
        await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, agent, trace) VALUES (?, 'titulaire', 'standard', 'finie', 0, ?, ?, ?)", parent, Date.now(), agent, parent);
      }
      const id = await pret(titulaire, agent, parent);
      await lignes(titulaire, "UPDATE taches SET etat = 'finie' WHERE id IN (?, ?)", confiee, racine);
      // Ce que la demande a fait elle-même : sa ligne existe quoi qu'il arrive au workflow.
      await dans(titulaire, async (m) => m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'mails', 'lire', ?, 'fait', ?)", ligne, await m.c("chercher_mails {}", "episodes:resume"), Date.now()));
      // La tâche confiée arrêtée seule par une pause d'avant, la demande du clone ayant continué sans elle.
      if (lance.endsWith("seule")) await lignes(titulaire, "UPDATE taches SET etat = 'arretee', arret_le = ? WHERE id = ?", Date.now(), confiee);
      await lignes(titulaire, `CREATE TRIGGER pause_agent AFTER UPDATE OF etape ON workflows WHEN NEW.etape = 3 BEGIN UPDATE agents SET pause = 1 WHERE id = ${agent}; END`);
      await jouer(titulaire, "workflow");
      expect(await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id)).toEqual([{ etat: "abandonnee" }]);
      const vue = (await toutes(jeton)).find((l) => l.id === ligne);
      expect(vue).toBeDefined();
      if (lance.endsWith("seule")) expect(vue!.etat).not.toBe("arretee");
      else expect(vue!.etat).toBe("arretee");
    });

  it("prêt et tenu par la pause : sa ligne attend, elle ne marche pas", async () => {
    const { jeton, titulaire, agent, confiee, racine } = await avecAgent("etat-wf-journal-tenu@exemple.fr");
    await pret(titulaire, agent, confiee);
    await etat(jeton, agent, { pause: true });
    await jouer(titulaire, "workflow");
    expect(((await appel("/journal/taches", jeton)).corps as Json).en_cours.find((l: Json) => l.id === racine)).toMatchObject({ cours: "attend", attend: "validation" });
  });
});
