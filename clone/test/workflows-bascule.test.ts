// La bascule des listes de spécialistes vers les métiers (commun/workflows.ts, convient ; src/titulaire/workflows.ts,
// specialisteDe), vue des lignes déjà écrites. Un workflow s'appelait « <spécialiste>.<nom> », un par spécialiste ; il s'appelle
// par son nom, et sa ligne garde le spécialiste qui l'a lancé. Un ancien identifiant se résout tant que la règle offre ce
// workflow à ce spécialiste ; une pause d'avant se finit, sous les règles de l'agent qui l'a lancée, ou sans rôle pour le clone.

import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { definition, gabarit } from "../commun/specialistes";
import { convient, offerts, verifier, workflowDe, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import * as agents from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { INDEX, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { AVANT, offertA } from "./catalogue-workflows";

type Json = Record<string, any>;

const MODELE = "relance-facture";
const ESSAI = "essai-bascule";
const COMPTABLE = "finance-bookkeeper-controller";
/** Un autre spécialiste à qui les métiers offrent aussi la relance. */
const TRESORIER = "support-finance-tracker";
/** Un spécialiste à qui ils ne l'offrent pas. */
const SUPPORT = "customer-service";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
/** Un rappel proposé (la pause), puis une rédaction, à la reprise. */
const ETAPES = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
  { type: "mapping", id: "consigne", mapConfig: JSON.stringify({ prompt: { template: "Write to the client.\n<client>${initData.client}</client>" } }) },
  { type: "agent", id: "brouillon", agentId: "redaction" },
];

const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const etatDe = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0].etat as string;
const mesures = (titulaire: string) => lignes(titulaire, "SELECT workflow, specialiste, lanceur, issue, motif FROM mesures_workflows");
/** Les consignes système des rédactions parties. */
const consignes = async () =>
  (await journal()).flatMap((x) => {
    if (x.chemin !== "/v1/messages" && !x.chemin.endsWith("/chat/completions")) return [];
    const c = JSON.parse(x.corps) as Json;
    const s: string = x.chemin === "/v1/messages" ? ((c.system ?? []) as Json[]).map((y) => y.text).join("\n") : ((c.messages as Json[]).find((y) => y.role === "system")?.content ?? "");
    return s.startsWith("You write short, clear messages") ? [s] : [];
  });

/** Le graphe d'essai, des métiers de la relance livrée, ajouté aux workflows le temps de l'essai. */
async function injecte<T>(f: () => Promise<T>): Promise<T> {
  WORKFLOWS.set(ESSAI, verifier({ ...structuredClone(WORKFLOWS.get(MODELE)!), id: ESSAI, graph: ETAPES }));
  try {
    return await f();
  } finally {
    WORKFLOWS.delete(ESSAI);
  }
}
const enPause = async (titulaire: string) => {
  const [w] = await lignes(titulaire, "SELECT id, workflow, specialiste, etat FROM workflows");
  const [p] = await lignes(titulaire, "SELECT id FROM a_valider WHERE tache = ? AND etat = 'en_attente'", w.id);
  return { id: w.id as string, ligne: { workflow: w.workflow, specialiste: w.specialiste, etat: w.etat }, rappel: p.id as number };
};
/** L'agent 2, de ce spécialiste, lance le workflow d'essai et attend le « oui » sur le rappel. */
async function parLAgent(courriel: string, catalogue = COMPTABLE) {
  const { jeton, titulaire } = await inscrire(courriel);
  expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue }, outils: ["chercher_mails", "envoyer_mail", "creer_evenement"] })).statut).toBe(201);
  const mere = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID(), agent: 2 };
  await dans(titulaire, async (m) =>
    (await agents.tacheDe(vrai(m), 2, "Bonjour.")).workflow!.executer({ type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: ENTREE } }, mere, { aLu: false, aLuTiers: false }));
  return { jeton, titulaire, ...(await enPause(titulaire)) };
}
/** Le clone le lance et attend de même. */
async function parLeClone(courriel: string) {
  const { jeton, titulaire } = await inscrire(courriel);
  expect(await dans(titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, ENTREE, { parLeTitulaire: true }))).toMatchObject({ etat: "en_pause" });
  return { jeton, titulaire, ...(await enPause(titulaire)) };
}
/** La ligne et son état, tels que le code d'avant les écrivait : l'ancien identifiant, aucun spécialiste gardé. */
const dAvant = (titulaire: string, id: string) =>
  dans(titulaire, async (m) => {
    const contexte = `workflows:etat:${id}`;
    const etat = JSON.parse(await m.d(m.sql("SELECT etat_c FROM workflows WHERE id = ?", id)[0].etat_c, contexte)) as Json;
    etat.workflow = `${COMPTABLE}.${ESSAI}`;
    m.sql("UPDATE workflows SET workflow = ?, specialiste = NULL, etat_c = ? WHERE id = ?", etat.workflow, await m.c(JSON.stringify(etat), contexte), id);
  });
const oui = (jeton: string, rappel: number) => appel(`/a-valider/${rappel}`, jeton, { decision: "oui" });
/** Le « oui », puis la reprise ; l'alarme est retirée, la reprise est appelée ici. */
async function finir(jeton: string, titulaire: string, id: string, rappel: number) {
  expect((await oui(jeton, rappel)).statut).toBe(200);
  await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
  return dans(titulaire, async (m) => workflows.reprendre(vrai(m), id));
}

beforeEach(viderJournaux);

describe("un ancien identifiant", () => {
  it("chacun des 837 d'avant rend le workflow de ce nom", () => {
    let n = 0;
    for (const [nom, specialistes] of Object.entries(AVANT))
      for (const s of specialistes) {
        n++;
        expect(workflowDe(`${s}.${nom}`), `${s}.${nom}`).toBe(WORKFLOWS.get(nom));
      }
    expect(n).toBe(837);
  });

  it("d'un spécialiste à qui le workflow n'est pas offert, inconnu ou mal formé : aucun workflow", () => {
    expect(offertA(MODELE)).not.toContain(SUPPORT);
    for (const id of [`${SUPPORT}.${MODELE}`, `specialiste-inconnu.${MODELE}`, `.${MODELE}`, `a.${COMPTABLE}.${MODELE}`, `${COMPTABLE}.workflow-inconnu`, `${MODELE}.`, "", "constructor"]) expect(workflowDe(id), id).toBeNull();
  });
});

describe("une pause d'avant la bascule", () => {
  it("lancée par un agent : elle se finit sous le gabarit du spécialiste que l'ancien identifiant nomme, et se mesure sous lui", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await parLAgent("bascule-agent@exemple.fr");
      await dAvant(titulaire, id);
      expect(await finir(jeton, titulaire, id, rappel)).toBe("finie");
      const [c, ...reste] = await consignes();
      expect(reste).toEqual([]);
      expect(c).toContain(`<role>\n${gabarit(definition(), COMPTABLE)}\n</role>`);
      expect(await mesures(titulaire)).toEqual([{ workflow: ESSAI, specialiste: COMPTABLE, lanceur: "agent", issue: "finie", motif: "" }]);
    }));

  it("lancée par un agent qui a changé de spécialité depuis : elle s'arrête au « oui »", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await parLAgent("bascule-agent-change@exemple.fr");
      await dAvant(titulaire, id);
      expect((await appel("/agents/2", jeton, { specialite: { catalogue: TRESORIER } }, "PUT")).statut).toBe(200);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await mesures(titulaire)).toEqual([{ workflow: ESSAI, specialiste: COMPTABLE, lanceur: "agent", issue: "echec", motif: "specialite_changee" }]);
    }));

  it("lancée par le clone : elle se finit sans rôle, son préfixe n'est le spécialiste de personne", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await parLeClone("bascule-clone@exemple.fr");
      await dAvant(titulaire, id);
      expect(await finir(jeton, titulaire, id, rappel)).toBe("finie");
      const [c, ...reste] = await consignes();
      expect(reste).toEqual([]);
      expect(c).not.toContain("<role>");
      expect(await mesures(titulaire)).toEqual([{ workflow: ESSAI, specialiste: "", lanceur: "titulaire", issue: "finie", motif: "" }]);
    }));
});

describe("le spécialiste gardé sur la ligne", () => {
  it("celui de l'agent, aucun pour le clone ; l'export le dit", () =>
    injecte(async () => {
      const a = await parLAgent("bascule-ligne-agent@exemple.fr");
      expect(a.ligne).toEqual({ workflow: ESSAI, specialiste: COMPTABLE, etat: "en_pause" });
      expect(await dans(a.titulaire, async (m) => workflows.exporter(vrai(m)))).toMatchObject([{ workflow: ESSAI, specialiste: COMPTABLE }]);
      const c = await parLeClone("bascule-ligne-clone@exemple.fr");
      expect(c.ligne).toEqual({ workflow: ESSAI, specialiste: null, etat: "en_pause" });
    }));

  it("un lancement au nom d'un spécialiste à qui le workflow n'est pas offert, ou d'un agent dont il manque le spécialiste ou les droits : inconnu, rien n'est écrit", async () => {
    const { titulaire } = await inscrire("bascule-pas-offert@exemple.fr");
    const droits = { outils: ["chercher_mails", "envoyer_mail", "creer_evenement"], applications: [], lecture: false };
    for (const o of [{ specialiste: SUPPORT, droits }, { specialiste: "specialiste-inconnu", droits }, { droits }, { specialiste: COMPTABLE }])
      expect(await dans(titulaire, async (m) => workflows.lancer(vrai(m), MODELE, ENTREE, { parLeTitulaire: true, ...o }))).toEqual({ refus: "inconnu" });
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
  });

  it("l'agent passé à un autre spécialiste qui a aussi ce workflow : il s'arrête, ses rédactions suivraient un autre métier", () =>
    injecte(async () => {
      expect(convient(WORKFLOWS.get(ESSAI)!, COMPTABLE) && convient(WORKFLOWS.get(ESSAI)!, TRESORIER)).toBe(true);
      const { jeton, titulaire, id, rappel } = await parLAgent("bascule-deux@exemple.fr");
      expect((await appel("/agents/2", jeton, { specialite: { catalogue: TRESORIER } }, "PUT")).statut).toBe(200);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(1);
      expect(await consignes()).toEqual([]);
    }));

  it("le workflow que le catalogue n'offre plus à ce spécialiste (sauf) : la pause s'arrête aussi", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await parLAgent("bascule-sauf@exemple.fr");
      WORKFLOWS.get(ESSAI)!.metadata.sauf.push(COMPTABLE);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(1);
    }));
});

describe("un workflow retiré (retire)", () => {
  it("plus offert ni lançable, par le clone comme par un agent ; les pauses déjà ouvertes se finissent", () =>
    injecte(async () => {
      const a = await parLAgent("bascule-retire-agent@exemple.fr");
      const c = await parLeClone("bascule-retire-clone@exemple.fr");
      WORKFLOWS.get(ESSAI)!.metadata.retire = true;
      expect(offerts().map((g) => g.id)).not.toContain(ESSAI);
      expect(offerts(COMPTABLE).map((g) => g.id)).not.toContain(ESSAI);
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d!.outil.schema as Json).properties.workflow.enum as string[];
      const vus = await dans(a.titulaire, async (m) => [...enumDe(workflows.lanceur(vrai(m))), ...enumDe((await agents.tacheDe(vrai(m), 2, "Bonjour.")).workflow)]);
      expect(vus).toContain(MODELE);
      expect(vus).not.toContain(ESSAI);
      expect(await dans(c.titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, ENTREE, { parLeTitulaire: true }))).toEqual({ refus: "inconnu" });
      for (const x of [a, c]) expect(await finir(x.jeton, x.titulaire, x.id, x.rappel)).toBe("finie");
    }));
});

describe("la migration de la colonne", () => {
  it("une instance d'avant la reçoit, vide, avec ses lignes ; un réveil de plus n'y change rien", () =>
    injecte(async () => {
      const { titulaire, id } = await parLeClone("bascule-migration@exemple.fr");
      await dAvant(titulaire, id);
      const q = "SELECT id, workflow, etape, etat, etat_c, cree_le, maj_le FROM workflows";
      const avant = await lignes(titulaire, q);
      await lignes(titulaire, "ALTER TABLE workflows DROP COLUMN specialiste");
      await lignes(titulaire, "UPDATE reglages SET valeur = ? WHERE cle = 'schema'", String(VERSION_SCHEMA - 1));
      for (let i = 0; i < 2; i++) {
        await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, etat) => {
          etat.storage.sql.exec(SCHEMA);
          (o as unknown as { migrer(): void }).migrer();
          etat.storage.sql.exec(INDEX);
        });
        expect(await lignes(titulaire, q)).toEqual(avant);
        expect(await lignes(titulaire, "SELECT specialiste FROM workflows")).toEqual([{ specialiste: null }]);
        expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: String(VERSION_SCHEMA) }]);
      }
    }));
});
