// Le lot S9 du plan 29, droitsActuels (choix de Julien du 14.12.2026) : un workflow lancé par un agent du catalogue, en pause,
// dont l'agent change de spécialité. À la reprise comme au « oui » d'une de ses propositions : échec, motif
// specialite_changee, rien ne part, ses propositions closes comme pour des gestes changés ; de même vers une spécialité qui a
// aussi ce workflow (test/workflows-bascule.test.ts). Un simple changement de prénom ne l'arrête pas. Au
// « oui », l'agent passé en spécialité libre ou l'outil de la proposition retiré de sa liste : échec, motif droits. Un workflow
// lancé par le titulaire, sans droits gardés, n'est jamais recoupé.

import { beforeEach, describe, expect, it } from "vitest";
import { definition } from "../commun/specialistes";
import { verifier, WORKFLOWS } from "../commun/workflows";
import * as agents from "../src/titulaire/agents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as tiers from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const ID = "relance-facture";
const ESSAI = "essai-s9";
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

/** Un rappel proposé (la pause), puis un envoi au titulaire lui-même. */
const ETAPES = [
  { type: "mapping", id: "rappel-prepare", mapConfig: JSON.stringify({ titre: { initData: true, path: "titre_rappel" }, debut: { template: "2026-12-14T09:00:00Z" }, fin: { template: "2026-12-14T09:15:00Z" } }) },
  { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
  { type: "mapping", id: "envoi-prepare", mapConfig: JSON.stringify({ a: { initData: true, path: "courriel" }, sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "client" } }) },
  { type: "tool", id: "envoi", toolId: "clone_envoyer_mail" },
];

/** Le graphe d'essai du métier du comptable, ajouté aux workflows livrés le temps de l'essai. */
async function injecte<T>(f: () => Promise<T>): Promise<T> {
  const g = structuredClone(WORKFLOWS.get(ID)!) as unknown as Json;
  g.id = ESSAI;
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

  it("la même spécialité gardée, le prénom seul changé : le workflow continue ; l'envoi, proposé, part au « oui », il finit", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-specialite-temoin@exemple.fr");
      expect((await appel("/agents/2", jeton, { prenom: "Paula" }, "PUT")).statut).toBe(200);
      await changerSpecialite(jeton, COMPTABLE);
      expect((await oui(jeton, rappel)).statut).toBe(200);
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      // Un agent n'envoie jamais seul (lot A3.1) : l'envoi attend à son tour.
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("en_pause");
      expect(await envoyes(titulaire)).toBe(0);
      const envoi = (await propositions(titulaire, id)).at(-1)!;
      expect(envoi).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
      expect((await oui(jeton, envoi.id as number)).statut).toBe(200);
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
      expect(await dans(titulaire, async (m) => workflows.droitsAuOui(vrai(m), w.id, "creer_evenement", {}, "agir"))).toBeNull();
      const [rappel] = await propositions(titulaire, w.id);
      expect((await oui(jeton, rappel.id)).statut).toBe(200);
      expect(await compteur(titulaire, "workflows_echecs_specialite_changee")).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(0);
    }));
});

/** Les droits gardés au lancement, réécrits dans l'état chiffré du workflow (ce que lancer aurait gardé pour un autre agent). */
const garderDroits = (titulaire: string, id: string, droits: { outils: string[]; applications: string[]; lecture: boolean }) =>
  dans(titulaire, async (m) => {
    const contexte = `workflows:etat:${id}`;
    const [l] = m.sql("SELECT etat_c FROM workflows WHERE id = ?", id) as { etat_c: string }[];
    const etat = JSON.parse(await m.d(l.etat_c, contexte)) as Json;
    etat.droits = droits;
    m.sql("UPDATE workflows SET etat_c = ? WHERE id = ?", await m.c(JSON.stringify(etat), contexte), id);
  });

/**
 * Invoice Ninja branché par sa clé (le faux éditeur, comme mesures-messages.test.ts), ajouté le temps de l'essai aux applications
 * du comptable : une de ses lectures et une de ses écritures, selon le sas.
 */
async function brancheNinja(jeton: string, titulaire: string) {
  const b = await appel("/applications/cle", jeton, { application: "invoiceninja", cle: { base_url: "https://canari.exemple-client.ch", access_token: "Qz7Kp2Wm9Xc4Rt8Ln3Vb6Hj" } });
  expect(b.statut, JSON.stringify(b.corps)).toBe(201);
  const outils = await dans(titulaire, async (m) => tiers.outilsTiers(vrai(m)).filter((o) => o.nom.startsWith("t_k-invoiceninja__")));
  const lecture = outils.find((o) => o.genre === "lire")!.nom;
  const ecriture = outils.find((o) => typeof o.genre === "string" && o.genre !== "lire")!.nom;
  return { lecture, ecriture };
}
async function avecNinja<T>(f: () => Promise<T>): Promise<T> {
  const famille = definition().familles.facturation_paiement;
  famille.push("invoiceninja");
  try {
    return await f();
  } finally {
    famille.splice(famille.indexOf("invoiceninja"), 1);
  }
}
/** droitsAuOui pour une proposition de cet outil ; son genre écrit, sauf mention, celui de la liste gardée (ou « agir »). */
const auOui = (titulaire: string, id: string, outil: string, genre?: string) =>
  dans(titulaire, async (m) => workflows.droitsAuOui(vrai(m), id, outil, {}, genre ?? tiers.gardeDe(vrai(m), outil)?.genre ?? "agir"));
const TOUS = ["chercher_mails", "envoyer_mail", "creer_evenement"];

describe("au « oui », les droits de l'agent relus (droitsAuOui)", () => {
  it("un agent qui ne faisait que lire au lancement : le « oui » à une écriture du clone est refusé, rien ne part", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-droits-lecture-oui@exemple.fr");
      await garderDroits(titulaire, id, { outils: TOUS, applications: [], lecture: true });
      expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await lignes(titulaire, "SELECT issue, motif FROM mesures_workflows")).toEqual([{ issue: "echec", motif: "droits" }]);
    }));

  it("lecture seule, gardée ou actuelle : une écriture tierce refusée, une lecture tierce permise", () =>
    injecte(() => avecNinja(async () => {
      const { jeton, titulaire, id } = await lanceParPaul("s9-droits-lecture-tiers@exemple.fr");
      const { lecture, ecriture } = await brancheNinja(jeton, titulaire);
      // Gardée : l'agent ne faisait que lire au lancement.
      await garderDroits(titulaire, id, { outils: TOUS, applications: ["invoiceninja"], lecture: true });
      expect(await auOui(titulaire, id, ecriture)).toBe("droits");
      expect(await auOui(titulaire, id, lecture)).toBeNull();
      // Témoin : les mêmes droits sans lecture seule laissent passer l'écriture.
      await garderDroits(titulaire, id, { outils: TOUS, applications: ["invoiceninja"], lecture: false });
      expect(await auOui(titulaire, id, ecriture)).toBeNull();
      // Actuelle : l'agent ne garde plus que des outils qui lisent.
      expect((await appel("/agents/2", jeton, { outils: ["chercher_mails"] }, "PUT")).statut).toBe(200);
      expect(await auOui(titulaire, id, ecriture)).toBe("droits");
      expect(await auOui(titulaire, id, lecture)).toBeNull();
      // Les deux genres sont lus : une lecture du sas écrite autrement dans la proposition est refusée.
      expect(await auOui(titulaire, id, lecture, "agir")).toBe("droits");
      // Un outil tiers que la liste gardée ne connaît pas : jamais pris pour une lecture, même écrit « lire ».
      expect(await auOui(titulaire, id, "t_k-invoiceninja__inconnu", "lire")).toBe("droits");
    })));

  it("lecture seule, une lecture tierce proposée, le serveur passé à rebrancher avant le « oui » : pas de motif droits, comme un agent qui écrit", () =>
    injecte(() => avecNinja(async () => {
      const issue = async (courriel: string, lectureSeule: boolean) => {
        const { jeton, titulaire, id } = await lanceParPaul(courriel);
        const { lecture } = await brancheNinja(jeton, titulaire);
        await garderDroits(titulaire, id, { outils: TOUS, applications: ["invoiceninja"], lecture: lectureSeule });
        const p = await dans(titulaire, async (m) => {
          m.sql(
            "INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES (?, 'administratif', 'lire', ?, ?, '', ?, ?, 'reglage')",
            id, lecture, await m.c("{}", "a_valider:entree"), Date.now(), Date.now() + 86_400_000,
          );
          const n = (m.sql("SELECT last_insert_rowid() AS n") as { n: number }[])[0].n;
          m.sql("UPDATE serveurs SET etat = 'a_rebrancher' WHERE id = 'k-invoiceninja'");
          return n;
        });
        expect(await auOui(titulaire, id, lecture, "lire")).toBeNull();
        const r = await oui(jeton, p);
        return {
          statut: r.statut,
          corps: r.corps,
          proposition: (await lignes(titulaire, "SELECT etat FROM a_valider WHERE id = ?", p))[0].etat,
          workflow: await etatDe(titulaire, id),
          droits: await compteur(titulaire, "workflows_echecs_droits"),
        };
      };
      const seule = await issue("s9-droits-rebrancher-lecture@exemple.fr", true);
      const temoin = await issue("s9-droits-rebrancher-temoin@exemple.fr", false);
      expect(seule).toEqual(temoin);
      expect(seule.droits).toBe(0);
      expect(seule.workflow).not.toBe("echec");
    })));

  it("l'application de l'outil tiers hors des droits gardés : refusé ; dans les droits gardés et actuels : permis", () =>
    injecte(() => avecNinja(async () => {
      const { jeton, titulaire, id } = await lanceParPaul("s9-droits-application@exemple.fr");
      const { ecriture } = await brancheNinja(jeton, titulaire);
      await garderDroits(titulaire, id, { outils: TOUS, applications: ["quickbooks"], lecture: false });
      expect(await auOui(titulaire, id, ecriture)).toBe("droits");
      await garderDroits(titulaire, id, { outils: TOUS, applications: ["invoiceninja", "quickbooks"], lecture: false });
      expect(await auOui(titulaire, id, ecriture)).toBeNull();
    })));

  it("l'agent supprimé : ses propositions closes, droitsAuOui rend droits, la reprise échoue droits", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-droits-supprime@exemple.fr");
      const r = await appel("/agents/2", jeton, undefined, "DELETE");
      expect(r.statut, JSON.stringify(r.corps)).toBe(200);
      // La suppression clôt déjà ses propositions : aucun « oui » ne peut plus passer.
      expect(await propositions(titulaire, id)).toEqual([{ id: rappel, outil: "creer_evenement", etat: "expire" }]);
      expect((await oui(jeton, rappel)).statut).not.toBe(200);
      expect(await auOui(titulaire, id, "creer_evenement")).toBe("droits");
      await lignes(titulaire, "DELETE FROM echeances WHERE genre = 'workflow'");
      expect(await dans(titulaire, async (m) => workflows.reprendre(vrai(m), id))).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await envoyes(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(1);
    }));

  // Le graphe absent se contrôle avant les droits (graphe_change) ; droitsAuOui seul rend droits.
  it("le spécialiste de l'agent et le workflow sortis du catalogue ensemble : le « oui » refusé, échec graphe_change", () =>
    injecte(async () => {
      const { jeton, titulaire, id, rappel } = await lanceParPaul("s9-droits-catalogue@exemple.fr");
      const liste = definition().specialistes;
      const i = liste.findIndex((x) => x.id === COMPTABLE);
      const [sorti] = liste.splice(i, 1);
      try {
        expect(await auOui(titulaire, id, "creer_evenement")).toBe("droits");
        WORKFLOWS.delete(ESSAI);
        expect((await oui(jeton, rappel)).corps).toEqual({ erreur: "proposition déjà expirée" });
      } finally {
        liste.splice(i, 0, sorti);
      }
      expect(await etatDe(titulaire, id)).toBe("echec");
      expect(await evenements(titulaire)).toBe(0);
      expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
      expect(await compteur(titulaire, "workflows_echecs_droits")).toBe(0);
    }));
});
