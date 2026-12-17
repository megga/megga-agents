// Le lot S2d du plan 29, la part de l'état d'un workflow (décisions de Julien du 14.12.2026) : l'empreinte de chaque geste
// (sa correspondance et le fichier de son application, commun/empreintes-gestes.ts) entre dans l'état au lancement ; une
// empreinte différente à la reprise, ou au « oui » d'une de ses propositions, le fait échouer (motif gestes_changes), sans
// appel. Un état sans empreintes (écrit avant S2d) échoue de même depuis le lot S2e. Le changement d'un déploiement est simulé en
// réécrivant l'état chiffré, comme les essais de reprise des lots W. Les applications sont celles des faux
// (test/faux-modeles.js) : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contenuGeste, DONNEES_LIVREES, type DonneesGestes, empreinteGeste, empreinteGesteDe } from "../commun/empreintes-gestes";
import { FORME_EMPREINTE } from "../commun/empreinte";
import { type Graphe, PARTAGES, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const etatDe = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const enAttente = async (titulaire: string, id: string) => (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const executions = async () => (await journal()).filter((x) => x.chemin.includes("/tools/execute/")).map((x) => x.chemin.split("/").at(-1)!);
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).length;
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;

/** L'état gardé d'un workflow, déchiffré. */
const etatGarde = (titulaire: string, id: string) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT etat_c FROM workflows WHERE id = ?", id)[0].etat_c, `workflows:etat:${id}`)) as Json);
/** L'état gardé réécrit (un déploiement simulé), chiffré pour sa ligne comme l'interprète l'écrit. */
const reecrire = (titulaire: string, id: string, f: (e: Json) => void) =>
  dans(titulaire, async (m) => {
    const e = JSON.parse(await m.d(m.sql("SELECT etat_c FROM workflows WHERE id = ?", id)[0].etat_c, `workflows:etat:${id}`)) as Json;
    f(e);
    m.sql("UPDATE workflows SET etat_c = ? WHERE id = ?", await m.c(JSON.stringify(e), `workflows:etat:${id}`), id);
  });
/** Une autre empreinte pour un geste gardé : celle qu'aurait donnée une correspondance changée. */
const changer = (geste: string) => (e: Json) => {
  expect(e.empreintes[geste]).toMatch(FORME_EMPREINTE);
  e.empreintes[geste] = "0".repeat(64);
};

const lancer = (titulaire: string, id: string, entree: unknown) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree as Json);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}
const alarme = async (titulaire: string) => runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
const oui = (jeton: string, item: number) => appel(`/a-valider/${item}`, jeton, { decision: "oui" });

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("l'empreinte d'un geste, sur les données brutes", () => {
  // Un geste que plusieurs applications savent faire, et une de ses applications avec son fichier.
  const [NOM, GESTE] = Object.entries(DONNEES_LIVREES.gestes).find(([, g]) => Object.keys((g as Json).applications).filter((a) => DONNEES_LIVREES.fichiers.has(a)).length >= 2)! as [string, Json];
  const [APPLI, AUTRE] = Object.keys(GESTE.applications).filter((a) => DONNEES_LIVREES.fichiers.has(a));
  const copie = (): { gestes: Json; fichiers: Map<string, Json> } => ({ gestes: structuredClone(DONNEES_LIVREES.gestes) as Json, fichiers: new Map(structuredClone([...DONNEES_LIVREES.fichiers])) as Map<string, Json> });
  const de = (d: DonneesGestes, apps: readonly string[] | undefined, nom = NOM) => empreinteGesteDe(d, nom, apps);

  it("une empreinte en hexadécimal, la même que celle mise en cache, et la même quel que soit l'ordre des clés", async () => {
    const e = await de(DONNEES_LIVREES, [APPLI]);
    expect(e).toMatch(FORME_EMPREINTE);
    expect(await empreinteGeste(NOM, [APPLI])).toBe(e);
    expect(await empreinteGeste(NOM, [APPLI, APPLI])).toBe(e);
    const d = copie();
    d.gestes[NOM].applications[APPLI] = Object.fromEntries(Object.entries(d.gestes[NOM].applications[APPLI] as Json).reverse());
    expect(await de(d, [APPLI])).toBe(e);
  });

  it("une valeur changée dans la correspondance retenue, ou dans le fichier de son application, la change", async () => {
    const e = await de(DONNEES_LIVREES, [APPLI]);
    const d1 = copie();
    d1.gestes[NOM].applications[APPLI].outil = `${d1.gestes[NOM].applications[APPLI].outil}_V2`;
    expect(await de(d1, [APPLI])).not.toBe(e);
    const d2 = copie();
    d2.fichiers.get(APPLI)!.__essai = 1;
    expect(await de(d2, [APPLI])).not.toBe(e);
    // Retirée du geste ou du catalogue : changée aussi.
    const d3 = copie();
    delete d3.gestes[NOM].applications[APPLI];
    expect(await de(d3, [APPLI])).not.toBe(e);
    const d4 = copie();
    d4.fichiers.delete(APPLI);
    expect(await de(d4, [APPLI])).not.toBe(e);
  });

  it("un genre ou une entrée changés dans l'en-tête du geste la changent, pour une application comme pour toutes", async () => {
    for (const apps of [[APPLI], undefined]) {
      const e = await de(DONNEES_LIVREES, apps);
      const d1 = copie();
      d1.gestes[NOM].genre = d1.gestes[NOM].genre === "lire" ? "ecrire" : "lire";
      expect(await de(d1, apps)).not.toBe(e);
      const d2 = copie();
      d2.gestes[NOM].entree = { ...d2.gestes[NOM].entree, required: ["champ_essai"] };
      expect(await de(d2, apps)).not.toBe(e);
      // Une clé de plus dans l'en-tête aussi.
      const d3 = copie();
      d3.gestes[NOM].lus = ["champ_essai"];
      expect(await de(d3, apps)).not.toBe(e);
    }
    expect((contenuGeste(DONNEES_LIVREES, NOM, [APPLI]) as Json).entete).toEqual(Object.fromEntries(Object.entries(GESTE).filter(([k]) => k !== "applications")));
  });

  it("une autre application du geste, un autre geste ou un autre fichier ne la changent pas", async () => {
    const e = await de(DONNEES_LIVREES, [APPLI]);
    const d = copie();
    d.gestes[NOM].applications[AUTRE].outil = "AUTRE_OUTIL";
    d.fichiers.get(AUTRE)!.__essai = 1;
    const autreGeste = Object.keys(d.gestes).find((n) => n !== NOM)!;
    d.gestes[autreGeste].genre = "engager";
    expect(await de(d, [APPLI])).toBe(e);
    // Toutes les applications du geste : cette fois, l'autre compte.
    expect(await de(d, undefined)).not.toBe(await de(DONNEES_LIVREES, undefined));
  });

  it("application inconnue : toutes celles du geste, chacune avec son fichier ; une application sans fichier n'apporte que sa correspondance", () => {
    const tout = contenuGeste(DONNEES_LIVREES, NOM, undefined) as Json;
    expect(Object.keys(tout.applications)).toEqual(Object.keys(GESTE.applications).sort());
    expect(tout.applications[APPLI]).toEqual({ correspondance: GESTE.applications[APPLI], fichier: DONNEES_LIVREES.fichiers.get(APPLI) });
    const d: DonneesGestes = { gestes: DONNEES_LIVREES.gestes, fichiers: new Map() };
    expect((contenuGeste(d, NOM, [APPLI]) as Json).applications[APPLI]).toEqual({ correspondance: GESTE.applications[APPLI], fichier: null });
  });

  it("empreintesDe : l'application retenue de la famille ; toutes quand une correspondance qui précède le geste pose « application », ou sans application retenue", async () => {
    const famille = NOM.split("__")[0];
    const graphe = (avecApplication: boolean) =>
      ({
        graph: [
          { id: "a", type: "mapping", mapConfig: JSON.stringify(avecApplication ? { application: { const: APPLI } } : {}) },
          { id: "b", type: "tool", toolId: `geste_${NOM}` },
        ],
      }) as unknown as Graphe;
    expect(await workflows.empreintesDe(graphe(false), { applications: { [famille]: APPLI } })).toEqual({ [NOM]: await empreinteGeste(NOM, [APPLI]) });
    // Un état d'avant S1 : l'application nommée pour tout le graphe.
    expect(await workflows.empreintesDe(graphe(false), { application: APPLI })).toEqual({ [NOM]: await empreinteGeste(NOM, [APPLI]) });
    expect(await workflows.empreintesDe(graphe(true), { applications: { [famille]: APPLI } })).toEqual({ [NOM]: await empreinteGeste(NOM, undefined) });
    expect(await workflows.empreintesDe(graphe(false), {})).toEqual({ [NOM]: await empreinteGeste(NOM, undefined) });
  });
});

describe("l'état d'un workflow en pause, contre un geste changé", () => {
  const ID = `${(PARTAGES as Json[]).find((y) => y.nom === "brouillon-campagne")!.specialistes[0]}.brouillon-campagne`;
  const GESTE = "emailing__brouillon_campagne";
  const ENTETES = { objet: "Noël à l'atelier", apercu: "Nos pains de fête sont là", titre: "Noël 2026" };
  const ENTREE = { audience: "a1b2c3d4e5", campagne: `Nos pains de fête arrivent le 15.\n${extraitUri(ENTETES)}`, sujet: "Campagne de Noël" };

  /** Lancé jusqu'au brouillon proposé, dans l'outil d'e-mailing branché. */
  async function enPause(courriel: string) {
    const t = await inscrire(courriel);
    await brancher(t.jeton, "mailchimp");
    const r = await lancer(t.titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [brouillon] = await enAttente(t.titulaire, r.id);
    expect(brouillon.outil).toBe("t_c-mailchimp__MAILCHIMP_ADD_CAMPAIGN");
    await viderJournaux();
    return { ...t, id: r.id as string, brouillon: brouillon.id as number };
  }

  it("le lancement garde l'empreinte de chaque geste, sur l'application retenue ; la même empreinte reprend jusqu'au bout", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-meme@exemple.fr");
    const garde = await etatGarde(titulaire, id);
    expect(garde.applications).toEqual({ emailing: "mailchimp" });
    expect(garde.empreintes).toEqual(await workflows.empreintesDe(WORKFLOWS.get(ID)!, garde));
    expect(garde.empreintes[GESTE]).toBe(await empreinteGeste(GESTE, ["mailchimp"]));
    // Le « oui » avec la même empreinte : le brouillon part, la reprise passe, le mail au titulaire est proposé.
    expect((await oui(jeton, brouillon)).statut).toBe(200);
    await alarme(titulaire);
    expect(await executions()).toEqual(["MAILCHIMP_ADD_CAMPAIGN"]);
    const [mail] = await enAttente(titulaire, id);
    expect(mail.outil).toBe("envoyer_mail");
    expect((await oui(jeton, mail.id as number)).statut).toBe(200);
    await alarme(titulaire);
    expect(await etatDe(titulaire, id)).toBe("finie");
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(0);
  });

  it("une empreinte différente à la reprise : échec gestes_changes, sans aucun appel de plus", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-reprise@exemple.fr");
    expect((await oui(jeton, brouillon)).statut).toBe(200);
    expect(await executions()).toEqual(["MAILCHIMP_ADD_CAMPAIGN"]);
    expect(await etatDe(titulaire, id)).toBe("prete");
    // Le déploiement passe entre le « oui » et la reprise.
    await reecrire(titulaire, id, changer(GESTE));
    await viderJournaux();
    await alarme(titulaire);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await executions()).toEqual([]);
    expect(await appelsModele()).toBe(0);
    expect(await enAttente(titulaire, id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
    expect(await compteur(titulaire, "workflows_echecs")).toBe(1);
  });

  // Lot S2e : la tolérance de S2d pour un état sans empreintes est retirée, au « oui » comme à la reprise.
  const sansEmpreintes = (e: Json) => {
    expect(e.empreintes).toBeDefined();
    delete e.empreintes;
  };

  it("un état sans empreintes (écrit avant S2d), au « oui » : rien ne part, la proposition échue, le workflow en échec", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-avant@exemple.fr");
    await reecrire(titulaire, id, sansEmpreintes);
    const r = await oui(jeton, brouillon);
    expect(r.statut).not.toBe(200);
    expect(r.corps).toEqual({ erreur: "proposition déjà expirée" });
    await alarme(titulaire);
    expect(await executions()).toEqual([]);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
  });

  it("un état sans empreintes (écrit avant S2d), à la reprise : échec gestes_changes, sans aucun appel de plus", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-avant-reprise@exemple.fr");
    expect((await oui(jeton, brouillon)).statut).toBe(200);
    expect(await executions()).toEqual(["MAILCHIMP_ADD_CAMPAIGN"]);
    await reecrire(titulaire, id, sansEmpreintes);
    await viderJournaux();
    await alarme(titulaire);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await executions()).toEqual([]);
    expect(await enAttente(titulaire, id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
  });

  it("un « oui » sur une proposition d'un workflow dont l'empreinte a changé : rien ne part, la proposition échue, le workflow en échec", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-oui@exemple.fr");
    await reecrire(titulaire, id, changer(GESTE));
    const r = await oui(jeton, brouillon);
    expect(r.statut).not.toBe(200);
    expect(r.corps).toEqual({ erreur: "proposition déjà expirée" });
    await alarme(titulaire);
    expect(await executions()).toEqual([]);
    expect(await propositions(titulaire, id)).toEqual([{ id: brouillon, outil: "t_c-mailchimp__MAILCHIMP_ADD_CAMPAIGN", etat: "expire" }]);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
    // Un second « oui » ne rejoue rien.
    expect((await oui(jeton, brouillon)).statut).not.toBe(200);
    expect(await executions()).toEqual([]);
  });

  /** Le brouillon validé et parti, puis le mail au titulaire proposé : une proposition que « tout valider » prend. */
  async function jusquAuMail(courriel: string) {
    const t = await enPause(courriel);
    expect((await oui(t.jeton, t.brouillon)).statut).toBe(200);
    await alarme(t.titulaire);
    const [mail] = await enAttente(t.titulaire, t.id);
    expect(mail.outil).toBe("envoyer_mail");
    await viderJournaux();
    return { ...t, mail: mail.id as number };
  }
  const toutValider = (jeton: string, workflow: string, ids: number[]) => appel("/a-valider/workflow", jeton, { workflow, ids });
  /** Les mails faits après un « oui » : au journal, « valide_lot » pour le groupe (la boîte d'exemple, rien ne sort). */
  const mailsFaits = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache = ? AND resultat IN ('valide', 'valide_lot') AND genre = 'envoyer'", id))[0].n as number;

  it("« tout valider pour ce workflow » avec la même empreinte : le mail part, comme avant", async () => {
    const { jeton, titulaire, id, mail } = await jusquAuMail("s2d-lot-meme@exemple.fr");
    const r = await toutValider(jeton, id, [mail]);
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ valides: [mail], ecartes: [] });
    expect(await mailsFaits(titulaire, id)).toBe(1);
    expect((await propositions(titulaire, id)).find((x) => x.id === mail)?.etat).toBe("valide_lot");
  });

  it("« tout valider pour ce workflow » avec une empreinte changée : rien ne part, la proposition échue, le workflow en échec", async () => {
    const { jeton, titulaire, id, mail } = await jusquAuMail("s2d-lot@exemple.fr");
    await reecrire(titulaire, id, changer(GESTE));
    const r = await toutValider(jeton, id, [mail]);
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ valides: [], ecartes: [mail] });
    await alarme(titulaire);
    expect(await mailsFaits(titulaire, id)).toBe(0);
    expect(await executions()).toEqual([]);
    expect((await propositions(titulaire, id)).find((x) => x.id === mail)?.etat).toBe("expire");
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(1);
  });

  it("une proposition qui n'est pas d'un workflow : gestesChanges ne la regarde pas", async () => {
    const { titulaire, id } = await enPause("s2d-hors@exemple.fr");
    expect(await dans(titulaire, async (m) => workflows.gestesChanges(m as unknown as VraiMagasin, "pas-un-workflow"))).toBeNull();
    expect(await dans(titulaire, async (m) => workflows.gestesChanges(m as unknown as VraiMagasin, id))).toBeNull();
  });

  // Le graphe lui-même changé (section 5 du plan 29, annexe F) : une version livrée pendant la pause, ou la copie sortie du
  // catalogue. Avant, le « oui » laissait partir l'appel figé, et la reprise échouait ensuite.
  const autreVersion = (e: Json) => {
    expect(e.version).toBe(WORKFLOWS.get(ID)!.metadata.version);
    e.version += 1;
  };
  /** La copie sortie du catalogue : la ligne et son état nomment un workflow qui n'est plus livré. */
  const retirer = async (titulaire: string, id: string) => {
    const RETIRE = "specialiste-retire.brouillon-campagne";
    expect(WORKFLOWS.has(RETIRE)).toBe(false);
    await reecrire(titulaire, id, (e) => (e.workflow = RETIRE));
    await lignes(titulaire, "UPDATE workflows SET workflow = ? WHERE id = ?", RETIRE, id);
  };

  it("un « oui » sur une proposition d'un workflow dont le graphe a changé de version : rien ne part, la proposition échue, le workflow en échec graphe_change", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-version-oui@exemple.fr");
    await reecrire(titulaire, id, autreVersion);
    expect(await dans(titulaire, async (m) => workflows.gestesChanges(m as unknown as VraiMagasin, id))).toBe("graphe_change");
    const r = await oui(jeton, brouillon);
    expect(r.statut).not.toBe(200);
    expect(r.corps).toEqual({ erreur: "proposition déjà expirée" });
    await alarme(titulaire);
    expect(await executions()).toEqual([]);
    expect(await propositions(titulaire, id)).toEqual([{ id: brouillon, outil: "t_c-mailchimp__MAILCHIMP_ADD_CAMPAIGN", etat: "expire" }]);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
    expect(await compteur(titulaire, "workflows_echecs_gestes_changes")).toBe(0);
    expect(await compteur(titulaire, "workflows_pannes")).toBe(0);
    expect(await lignes(titulaire, "SELECT issue, motif, n FROM mesures_workflows WHERE issue = 'echec'")).toEqual([{ issue: "echec", motif: "graphe_change", n: 1 }]);
    // Un second « oui » ne rejoue rien.
    expect((await oui(jeton, brouillon)).statut).not.toBe(200);
    expect(await executions()).toEqual([]);
  });

  it("un « oui » sur une proposition d'un workflow dont la copie a quitté le catalogue : rien ne part, la proposition échue, le workflow en échec graphe_change", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-retire-oui@exemple.fr");
    await retirer(titulaire, id);
    const r = await oui(jeton, brouillon);
    expect(r.statut).not.toBe(200);
    expect(r.corps).toEqual({ erreur: "proposition déjà expirée" });
    await alarme(titulaire);
    expect(await executions()).toEqual([]);
    expect(await enAttente(titulaire, id)).toEqual([]);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
    expect(await compteur(titulaire, "workflows_pannes")).toBe(0);
  });

  it("le « non » d'une proposition d'un workflow dont le graphe a changé de version passe ; la reprise échoue en graphe_change, sans appel", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-version-non@exemple.fr");
    await reecrire(titulaire, id, autreVersion);
    expect((await appel(`/a-valider/${brouillon}`, jeton, { decision: "non" })).statut).toBe(200);
    await alarme(titulaire);
    expect(await executions()).toEqual([]);
    expect(await propositions(titulaire, id)).toEqual([{ id: brouillon, outil: "t_c-mailchimp__MAILCHIMP_ADD_CAMPAIGN", etat: "refuse" }]);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
    expect(await compteur(titulaire, "workflows_pannes")).toBe(0);
  });

  it("une version livrée entre le « oui » et la reprise : échec graphe_change, sans aucun appel de plus", async () => {
    const { jeton, titulaire, id, brouillon } = await enPause("s2d-version-reprise@exemple.fr");
    expect((await oui(jeton, brouillon)).statut).toBe(200);
    expect(await executions()).toEqual(["MAILCHIMP_ADD_CAMPAIGN"]);
    expect(await etatDe(titulaire, id)).toBe("prete");
    await reecrire(titulaire, id, autreVersion);
    await viderJournaux();
    await alarme(titulaire);
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await executions()).toEqual([]);
    expect(await appelsModele()).toBe(0);
    expect(await enAttente(titulaire, id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
    expect(await compteur(titulaire, "workflows_echecs")).toBe(1);
    expect(await compteur(titulaire, "workflows_pannes")).toBe(0);
  });

  it("« tout valider pour ce workflow » quand le graphe a changé de version : rien ne part, la proposition échue, le workflow en échec", async () => {
    const { jeton, titulaire, id, mail } = await jusquAuMail("s2d-version-lot@exemple.fr");
    await reecrire(titulaire, id, autreVersion);
    const r = await toutValider(jeton, id, [mail]);
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ valides: [], ecartes: [mail] });
    await alarme(titulaire);
    expect(await mailsFaits(titulaire, id)).toBe(0);
    expect(await executions()).toEqual([]);
    expect((await propositions(titulaire, id)).find((x) => x.id === mail)?.etat).toBe("expire");
    expect(await etatDe(titulaire, id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_graphe_change")).toBe(1);
  });
});

describe("le relais qui refuse une coupe dont l'empreinte diffère, dans un workflow", () => {
  const ID = `${(PARTAGES as Json[]).find((y) => y.nom === "resume-pr")!.specialistes[0]}.resume-pr`;
  const ENTREE = { proprietaire: "megga", depot: "site.web", numero: "42", sujet: "Résumé de la demande 42" };

  it("le refus du relais (TABLES_CHANGEES, compté tiers_tables_changees) : le workflow finit en échec gestes_changes, rien n'est lu ni rédigé", async () => {
    const t = await inscrire("s2d-relais@exemple.fr");
    await brancher(t.jeton, "github");
    const notes: Json[] = [];
    const r = (await dans(t.titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      // L'instance d'un autre déploiement : l'empreinte qu'elle envoie n'est plus celle de la table du relais, qui refuse.
      const relais = new Proxy(v.env.RELAIS, {
        get: (c, k) =>
          k === "appelerComposio"
            ? (d: Json) => {
                notes.push(d);
                return c.appelerComposio({ ...d, empreinteCoupe: "0".repeat(64) } as never);
              }
            : Reflect.get(c, k),
      });
      const e = { ...v.env, RELAIS: relais };
      const vm = new Proxy(v, { get: (c, k) => (k === "env" ? e : Reflect.get(c, k)) });
      const cles = Object.keys(ENTREE);
      return workflows.lancer(vm, ID, ENTREE, { parLeTitulaire: true, tapes: cles, exacts: cles, paires: ["megga/site.web"] });
    })) as Json;
    expect(r).toMatchObject({ etat: "echec" });
    // La lecture demandait bien sa coupe, avec son empreinte : c'est elle que le relais a refusée.
    expect(notes.map((d) => [d.outil, d.coupeReponse])).toEqual([["GITHUB_GET_A_PULL_REQUEST", "github_pr"]]);
    expect(notes[0].empreinteCoupe).toMatch(FORME_EMPREINTE);
    expect(await compteur(t.titulaire, "tiers_tables_changees")).toBe(1);
    expect(await compteur(t.titulaire, "workflows_echecs_gestes_changes")).toBe(1);
    expect(await executions()).toEqual([]);
    expect(await appelsModele()).toBe(0);
  });
});

describe("une boucle en cours, perdue par un déploiement", () => {
  const ID = `${(PARTAGES as Json[]).find((y) => y.nom === "taches-compte-rendu")!.specialistes[0]}.taches-compte-rendu`;
  const EQUIPE = "0b5c3f7e-1d2a-4c6b-9e8f-1a2b3c4d5e6f";
  const taches = Array.from({ length: 3 }, (_, i) => ({ titre: `Tache ${i + 1}`, description: `Pour le ${i + 1} janvier` }));

  it("une proposition posée par la boucle, le workflow resté en cours, l'empreinte changée : son « oui » ne fait rien partir", async () => {
    const t = await inscrire("s2d-boucle@exemple.fr");
    await brancher(t.jeton, "linear");
    const r = await lancer(t.titulaire, ID, { compte_rendu: `Compte rendu du lundi.\n${extraitUri({ taches })}`, equipe: EQUIPE });
    expect(r).toMatchObject({ etat: "en_pause" });
    const props = await enAttente(t.titulaire, r.id);
    expect(props).toHaveLength(3);
    // La boucle perdue au milieu de ses propositions : en cours, son état d'avant la boucle, une règle changée depuis.
    await lignes(t.titulaire, "UPDATE workflows SET etat = 'en_cours', attend = NULL WHERE id = ?", r.id);
    const geste = Object.keys((await etatGarde(t.titulaire, r.id)).empreintes)[0];
    await reecrire(t.titulaire, r.id, changer(geste));
    await viderJournaux();
    const o = await oui(t.jeton, props[0].id as number);
    expect(o.statut).not.toBe(200);
    expect(o.corps).toEqual({ erreur: "proposition déjà expirée" });
    await alarme(t.titulaire);
    expect(await executions()).toEqual([]);
    expect(await etatDe(t.titulaire, r.id)).toBe("echec");
    expect(await compteur(t.titulaire, "workflows_echecs_gestes_changes")).toBe(1);
    expect((await propositions(t.titulaire, r.id))[0].etat).toBe("expire");
    // Les autres, échues : leur « oui » ne fait rien partir non plus.
    for (const p of props.slice(1)) expect((await oui(t.jeton, p.id as number)).statut).not.toBe(200);
    expect(await executions()).toEqual([]);
  });
});
