// Le lot S9 du plan 29, les mesures de l'instance (choix de Julien du 14.12.2026) : une mesure par clôture de workflow
// (mesures_workflows) et par appel de geste (mesures_gestes), avec une ligne de journal par appel, sans contenu ni
// identifiant de titulaire. Une mesure ne casse jamais ce qu'elle mesure. Les issues sont celles de la liste fermée
// (commun/mesures.ts) ; l'instance et le relais classent de même. L'export du titulaire rend ses mesures.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TABLES_CHANGEES } from "../commun/empreinte";
import { ECHECS_TECHNIQUES, ISSUES_GESTE, MOTIFS_WORKFLOW, versionMesure } from "../commun/mesures";
import { PARTAGES, WORKFLOWS } from "../commun/workflows";
import { issueRelais, journalAppel } from "../relais/src/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as mesures from "../src/titulaire/mesures";
import { issueDAppel, marquerAppel, RefusTiers, ReponseRefusee, TablesChangees } from "../src/titulaire/tiers";
import { MESSAGES_REFUS } from "../commun/mesures";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const enAttente = async (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil FROM a_valider WHERE tache = ? AND etat = 'en_attente' ORDER BY id", id);
const executions = async () => (await journal()).filter((x) => x.chemin.includes("/tools/execute/")).map((x) => x.chemin.split("/").at(-1)!);
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;
const oui = (jeton: string, item: number) => appel(`/a-valider/${item}`, jeton, { decision: "oui" });

async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}

/** Les lignes de journal JSON écrites pendant `f`, dans l'isolat des essais (la porte et les instances). */
async function journaux<T>(f: () => Promise<T>): Promise<{ r: T; lignes: Json[]; brut: string[] }> {
  const brut: string[] = [];
  const espion = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void brut.push(a.map(String).join(" ")));
  try {
    const r = await f();
    const lu = brut.flatMap((x) => {
      try {
        return [JSON.parse(x) as Json];
      } catch {
        return [];
      }
    });
    return { r, lignes: lu, brut };
  } finally {
    espion.mockRestore();
  }
}

const ID = `${(PARTAGES as Json[]).find((y) => y.nom === "brouillon-campagne")!.specialistes[0]}.brouillon-campagne`;
const GESTE = "emailing__brouillon_campagne";
const ENTREE = { audience: "a1b2c3d4e5", campagne: `Nos pains de fête arrivent le 15.\n${extraitUri({ objet: "Noël à l'atelier", apercu: "Nos pains de fête sont là", titre: "Noël 2026" })}`, sujet: "Campagne de Noël" };
const lancer = (titulaire: string) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(ENTREE);
    return workflows.lancer(m as unknown as VraiMagasin, ID, ENTREE, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("les mesures d'un workflow et de ses gestes", () => {
  it("un brouillon proposé, validé, puis le workflow fini : chaque appel mesuré et journalisé, la clôture mesurée une fois", async () => {
    const { jeton, titulaire } = await inscrire("s9-mesures@exemple.fr");
    await brancher(jeton, "mailchimp");
    const version = versionMesure((await import("../commun/gestes")).gesteDe(`geste_${GESTE}`)!.geste.applications.mailchimp.version);
    const { r, lignes: lus, brut } = await journaux(() => lancer(titulaire));
    expect(r).toMatchObject({ etat: "en_pause" });
    const gestes = lus.filter((x) => x.instance === "geste");
    expect(gestes).toEqual([{ instance: "geste", geste: GESTE, application: "mailchimp", version, issue: "propose", duree_ms: expect.any(Number) }]);
    // Ni l'identifiant du titulaire, ni un contenu de l'entrée dans les lignes des mesures.
    for (const l of brut.filter((x) => x.includes('"instance":"geste"'))) for (const s of [titulaire, "Noël", "a1b2c3d4e5", "pains"]) expect(l).not.toContain(s);

    const [brouillon] = await enAttente(titulaire, r.id);
    const apres = await journaux(() => oui(jeton, brouillon.id));
    expect(apres.r.statut).toBe(200);
    expect(await executions()).toEqual(["MAILCHIMP_ADD_CAMPAIGN"]);
    expect(apres.lignes.filter((x) => x.instance === "geste")).toEqual([{ instance: "geste", geste: GESTE, application: "mailchimp", version, issue: "ok", duree_ms: expect.any(Number) }]);
    expect(await lignes(titulaire, "SELECT geste, application, version, issue, motif, n FROM mesures_gestes ORDER BY issue")).toEqual([
      { geste: GESTE, application: "mailchimp", version, issue: "ok", motif: "", n: 1 },
      { geste: GESTE, application: "mailchimp", version, issue: "propose", motif: "", n: 1 },
    ]);
    // L'arrêt du titulaire clôt le workflow : une seule mesure, même si la clôture est rejouée.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM mesures_workflows")).toEqual([{ n: 0 }]);
    await dans(titulaire, async (m) => workflows.arreter(m as unknown as VraiMagasin, r.id));
    await dans(titulaire, async (m) => workflows.arreter(m as unknown as VraiMagasin, r.id));
    expect(await lignes(titulaire, "SELECT workflow, specialiste, lanceur, issue, motif, n, credits >= 0 AS c, duree_ms >= 0 AS d FROM mesures_workflows")).toEqual([
      { workflow: ID, specialiste: WORKFLOWS.get(ID)!.metadata.specialiste, lanceur: "titulaire", issue: "abandonnee", motif: "arret", n: 1, c: 1, d: 1 },
    ]);
    // L'échéance de nuit est posée à la première mesure, une seule fois.
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'mesures'")).toEqual([{ n: 1 }]);
    // L'export du titulaire rend ses mesures.
    const e = await appel("/export", jeton, undefined, "GET");
    expect(e.statut).toBe(200);
    expect(e.corps.mesures.gestes).toHaveLength(2);
    expect(e.corps.mesures.workflows).toEqual([expect.objectContaining({ workflow: ID, issue: "abandonnee", motif: "arret", jour: new Date().toISOString().slice(0, 10) })]);
    // Sans le coût, une donnée de MEGGA : les crédits seulement, comme l'export des tâches.
    expect(e.corps.mesures.workflows[0]).not.toHaveProperty("cout");
    expect(e.corps.mesures.workflows[0]).toHaveProperty("credits");
    expect(JSON.stringify(e.corps.mesures)).not.toContain('"cout"');
  });

  it("une mesure en panne ne casse rien : comptée, jamais relancée ; un identifiant hors de la forme n'est pas écrit", async () => {
    const { titulaire } = await inscrire("s9-mesures-panne@exemple.fr");
    await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      mesures.mesurerWorkflow(v, { workflow: "Pas Un Identifiant", lanceur: "titulaire", issue: "finie", credits: 1, cout: 1, duree_ms: 1 });
      mesures.mesurerGeste(v, { geste: "x__y", application: "app avec espace", version: 1, issue: "ok", duree_ms: 1 });
      // La table absente : l'écriture lève, la mesure attrape.
      v.sql("ALTER TABLE mesures_gestes RENAME TO mesures_gestes_cachee");
      try {
        expect(() => mesures.mesurerGeste(v, { geste: "x__y", application: "mailchimp", version: 1, issue: "ok", duree_ms: 1 })).not.toThrow();
      } finally {
        v.sql("ALTER TABLE mesures_gestes_cachee RENAME TO mesures_gestes");
      }
      // Un motif hors de la liste : écrit vide.
      mesures.mesurerWorkflow(v, { workflow: "a.b", lanceur: "routine", issue: "echec", motif: "inconnu", credits: 2.6, cout: 1.4, duree_ms: -5 });
    });
    expect(await compteur(titulaire, "mesures_refusees")).toBe(2);
    expect(await compteur(titulaire, "mesures_pannes")).toBe(1);
    expect(await lignes(titulaire, "SELECT * FROM mesures_gestes")).toEqual([]);
    expect(await lignes(titulaire, "SELECT workflow, lanceur, issue, motif, n, credits, cout, duree_ms FROM mesures_workflows")).toEqual([
      { workflow: "a.b", lanceur: "routine", issue: "echec", motif: "", n: 1, credits: 3, cout: 1, duree_ms: 0 },
    ]);
  });
});

describe("les issues fermées", () => {
  it("les échecs techniques sont trois issues de la liste ; chaque motif tient dans la forme des tables", () => {
    expect(ECHECS_TECHNIQUES).toEqual(["erreur_application", "delai", "hors_forme"]);
    for (const x of ECHECS_TECHNIQUES) expect(ISSUES_GESTE).toContain(x);
    for (const x of [...ISSUES_GESTE, ...MOTIFS_WORKFLOW]) expect(x).toMatch(/^[a-z0-9._:-]{1,120}$/);
  });

  it("l'instance : une erreur de l'application, un délai, une réponse hors forme sont techniques ; la table changée et un refus ne le sont pas", () => {
    expect(issueDAppel(new RefusTiers("rate limit"))).toBe("erreur_application");
    expect(issueDAppel(new Error("incertain : l'application n'a pas répondu"))).toBe("delai");
    expect(issueDAppel(new ReponseRefusee("application : réponse hors de sa forme"))).toBe("hors_forme");
    expect(issueDAppel(new TablesChangees())).toBe("gestes_changes");
    expect(issueDAppel(new ReponseRefusee("réponse vidée : un secret"))).toBe("refus");
    expect(issueDAppel(new Error("plafond atteint"))).toBe("refus");
  });

  it("le relais : une ligne par appel, sans argument ni texte rendu, avec l'issue classée de même", async () => {
    const { lignes: lus, brut } = await journaux(async () => {
      await journalAppel("invoiceninja", "find_clients", async () => ({ texte: "Julie Martin", erreur: false }));
      await journalAppel(null, "MAILCHIMP_ADD_CAMPAIGN", async () => ({ texte: "invalid audience", erreur: true }));
      for (const m of ["incertain : l'application n'a pas répondu", "application : réponse hors de sa forme", TABLES_CHANGEES, "application : connexion à refaire", "application : service indisponible (503)"])
        await journalAppel(null, "outil avec espace", async () => {
          throw new Error(m);
        }).catch(() => undefined);
    });
    expect(lus.filter((x) => x.relais === "appel").map(({ duree_ms, ...x }) => (expect(duree_ms).toEqual(expect.any(Number)), x))).toEqual([
      { relais: "appel", application: "invoiceninja", outil: "find_clients", issue: "ok" },
      { relais: "appel", application: null, outil: "MAILCHIMP_ADD_CAMPAIGN", issue: "erreur_application" },
      { relais: "appel", application: null, outil: null, issue: "delai" },
      { relais: "appel", application: null, outil: null, issue: "hors_forme" },
      { relais: "appel", application: null, outil: null, issue: "gestes_changes" },
      { relais: "appel", application: null, outil: null, issue: "refus" },
      { relais: "appel", application: null, outil: null, issue: "erreur_application" },
    ]);
    expect(brut.join("\n")).not.toMatch(/Julie|invalid audience/);
    expect(issueRelais(new Error("demande invalide"))).toBe("refus");
  });

  it("un même message d'erreur d'un appel parti est classé pareil par l'instance et par le relais", () => {
    // La table changée : le message de commun/empreinte.ts, que commun/mesures.ts recopie.
    expect(issueRelais(new Error(TABLES_CHANGEES))).toBe("gestes_changes");
    const messages = [
      ...MESSAGES_REFUS, "serveur d'outils : accès interdit", "application : connexion refusée", "application inconnue", "outil tiers inconnu",
      "adresse du serveur invalide", "serveur d'outils : redirection refusée", "incertain : le serveur d'outils n'a pas répondu",
      "réponse du serveur trop grande", "application : service indisponible (503)", "serveur d'outils injoignable", TABLES_CHANGEES,
    ];
    for (const m of messages) expect(issueDAppel(marquerAppel(new Error(m))), m).toBe(issueRelais(new Error(m)));
    for (const m of ["serveur d'outils : accès interdit", "application : connexion refusée", "application inconnue", "outil tiers inconnu", "adresse du serveur invalide", "serveur d'outils : redirection refusée"])
      expect(issueRelais(new Error(m)), m).toBe("refus");
    expect(issueRelais(new Error("serveur d'outils injoignable"))).toBe("erreur_application");
  });
});
