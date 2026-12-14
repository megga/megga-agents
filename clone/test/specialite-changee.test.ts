// Le lot S9 du plan 29, droitsActuels (choix de Julien du 14.12.2026) : un workflow lancé par un agent du catalogue, en pause,
// dont l'agent change de spécialité pour une autre à qui ce workflow n'est plus offert. À la reprise comme au « oui » d'une de
// ses propositions : échec, motif specialite_changee, rien ne part, ses propositions closes comme pour des gestes changés. Le
// même changement vers une spécialité qui offre encore le workflow, ou un simple changement de prénom, ne l'arrête pas. Au
// « oui », l'agent passé en spécialité libre ou l'outil de la proposition retiré de sa liste : échec, motif droits. Un workflow
// lancé par le titulaire, sans droits gardés, n'est jamais recoupé.

import { beforeEach, describe, expect, it } from "vitest";
import { verifier, WORKFLOWS } from "../commun/workflows";
import * as agents from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const ID = "finance-bookkeeper-controller.relance-facture";
const ESSAI = "finance-bookkeeper-controller.essai-s9";
const COMPTABLE = "finance-bookkeeper-controller";
const AUTRE = "customer-service";
const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const etatDe = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const envoyes = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))[0].n as number;
const evenements = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache IS NOT NULL AND genre = 'creer'"))[0].n as number;

/** Un rappel proposé (la pause), puis un envoi au titulaire lui-même, qui partirait seul. */
const ETAPES = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
  { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];

/** Le graphe d'essai sous le spécialiste du comptable, ajouté aux workflows livrés le temps de l'essai. */
async function injecte<T>(f: () => Promise<T>): Promise<T> {
  const g = structuredClone(WORKFLOWS.get(ID)!) as unknown as Json;
  g.id = ESSAI;
  g.metadata = { ...g.metadata, specialiste: COMPTABLE };
  g.graph = ETAPES;
  WORKFLOWS.set(ESSAI, verifier(g) as never);
  try {
    return await f();
  } finally {
    WORKFLOWS.delete(ESSAI);
  }
}

/**
 * Paul, comptable avec les outils du workflow, le lance depuis sa demande (ou depuis l'une de ses routines) ; le workflow attend
 * le « oui » sur le rappel.
 */
async function lanceParPaul(courriel: string, routine = false) {
  const { jeton, titulaire } = await inscrire(courriel);
  await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
  await dans(titulaire, async (m) => {
    m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
  });
  expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE }, outils: ["chercher_mails", "envoyer_mail", "creer_evenement"] })).statut).toBe(201);
  const appelLancer = { type: "outil" as const, id: "x", nom: "lancer_workflow", entree: { workflow: ESSAI, entree: { ...ENTREE, courriel } } };
  const mere = { origine: "titulaire" as const, gamme: "standard" as const, cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID(), agent: 2 };
  if (routine) await lignes(titulaire, "INSERT INTO routines_taches (routine, tache) VALUES (1, ?)", mere.id);
  const r = await dans(titulaire, async (m) => (await agents.tacheDe(vrai(m), 2, "Bonjour.")).workflow!.executer(appelLancer, mere, { aLu: false, aLuTiers: false }));
  expect(JSON.parse(r.contenu)).toMatchObject({ status: "started" });
  const [w] = await lignes(titulaire, "SELECT id FROM workflows");
  const [rappel] = await propositions(titulaire, w.id);
  expect(rappel).toMatchObject({ outil: "creer_evenement", etat: "en_attente" });
  return { jeton, titulaire, id: w.id as string, rappel: rappel.id as number };
}
const changerSpecialite = async (jeton: string, catalogue: string) => expect((await appel("/agents/2", jeton, { specialite: { catalogue } }, "PUT")).statut).toBe(200);
const oui = (jeton: string, rappel: number) => appel(`/a-valider/${rappel}`, jeton, { decision: "oui" });

beforeEach(viderJournaux);

describe("la spécialité de l'agent changée pendant la pause d'un workflow (droitsActuels)", () => {
  it("au « oui » : rien ne part, la proposition échue, le workflow en échec specialite_changee, mesuré", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-oui@exemple.fr");
      await changerSpecialite(jeton, AUTRE);
      const r = await oui(jeton, rappel);
      expect(r.statut).not.toBe(200);
      expect(r.corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await propositions(titulaire, id)).toEqual([{ id: rappel, outil: "creer_evenement", etat: "expire" }]);
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await envoyes(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(1);
      expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(0);
      expect(await lignes(titulaire, "SELECT workflow, specialiste, lanceur, issue, motif, n FROM mesures_workflows")).toEqual([
        { workflow: ESSAI, specialiste: COMPTABLE, lanceur: "agent", issue: "echec", motif: "specialite_changee", n: 1 },
      ]);
    }));

  it("à la reprise (le « oui » donné avant le changement) : échec specialite_changee, l'envoi ne part pas", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-reprise@exemple.fr");
      expect((await oui(jeton, rappel)).statut).toBe(200);
      expect(await etatDe(titulaire, id)).toBe("prete");
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      await changerSpecialite(jeton, AUTRE);
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("echec");
      expect(await envoyes(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(1);
    }));

  it("la même spécialité gardée, le prénom seul changé : le workflow finit, l'envoi part", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-temoin@exemple.fr");
      expect((await appel("/agents/2", jeton, { prenom: "Paula" }, "PUT")).statut).toBe(200);
      await changerSpecialite(jeton, COMPTABLE);
      expect((await oui(jeton, rappel)).statut).toBe(200);
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("finie");
      expect(await envoyes(titulaire)).toBe(1);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(0);
      expect(await lignes(titulaire, "SELECT lanceur, issue, motif FROM mesures_workflows")).toEqual([{ lanceur: "agent", issue: "finie", motif: "" }]);
    }));

  it("lancé par une routine de l'agent : la spécialité changée au « oui » l'arrête de même, mesuré comme lancé par une routine", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-routine@exemple.fr", true);
      await changerSpecialite(jeton, AUTRE);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await lignes(titulaire, "SELECT lanceur, issue, motif FROM mesures_workflows")).toEqual([{ lanceur: "routine", issue: "echec", motif: "specialite_changee" }]);
    }));

  it("l'agent passé en spécialité libre au « oui » : échec droits, rien ne part", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-libre@exemple.fr");
      expect((await appel("/agents/2", jeton, { specialite: { libre: "Tenir la caisse" } }, "PUT")).statut).toBe(200);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await propositions(titulaire, id)).toEqual([{ id: rappel, outil: "creer_evenement", etat: "expire" }]);
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(1);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(0);
    }));

  it("l'outil de la proposition retiré de la liste de l'agent au « oui » : échec droits, rien ne part", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-outil@exemple.fr");
      expect((await appel("/agents/2", jeton, { outils: ["chercher_mails", "envoyer_mail"] }, "PUT")).statut).toBe(200);
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await lignes(titulaire, "SELECT issue, motif FROM mesures_workflows")).toEqual([{ issue: "echec", motif: "droits" }]);
    }));

  it("lancé par le titulaire (le clone, sans droits gardés) : un agent changé ne l'arrête pas, le « oui » passe", () =>
    injecte(async () => {
      const { jeton, titulaire } = await inscrire("s9-specialite-clone@exemple.fr");
      expect((await appel("/agents", jeton, { prenom: "Paul", specialite: { catalogue: COMPTABLE }, outils: ["creer_evenement"] })).statut).toBe(201);
      const w = (await dans(titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, { ...ENTREE, courriel: "s9-specialite-clone@exemple.fr" }, { parLeTitulaire: true }))) as Json;
      expect(w.etat).toBe("en_pause");
      await changerSpecialite(jeton, AUTRE);
      expect(await dans(titulaire, async (m) => workflows.droitsAuOui(vrai(m), w.id, "creer_evenement"))).toBeNull();
      const [rappel] = await propositions(titulaire, w.id);
      expect((await oui(jeton, rappel.id)).statut).toBe(200);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(0);
    }));
});
