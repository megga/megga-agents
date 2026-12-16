// Le lot A1 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, bloc A) : les gestes de la gestion de projet portés vers
// Trello, Asana, ClickUp, Jira, monday et Microsoft Planner, sur la voie du fournisseur de connexions. La tâche créée va vers
// les six ; la liste des tickets vers Trello, Jira et Planner, chacune avec sa coupe. Asana, ClickUp et monday ne lisent pas
// sans un identifiant que le geste n'a pas (un espace de travail, une équipe, un tableau). Chaque équipe, liste, projet,
// tableau ou plan tapé par le titulaire est contrôlé par une forme fermée de son fichier d'application. Les outils sont ceux
// du faux fournisseur (test/faux-modeles.js, test/outils/<application>.json), sous les noms et versions relevés : aucun compte
// réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import specialistesJson from "../commun/specialistes.json";
import { couperReponse, COUPES_REPONSE, coupeReponseDe } from "../commun/coupes";
import { FORMES_FERMEES, GESTES, lireGestes, nomTiers, TEXTE_LIBRE_PAR_APPLICATION } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import { FICHIERS_APPLICATIONS } from "../commun/tables-applications";
import { PARTAGES } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { genreTiers } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const OUTILS = import.meta.glob("./outils/*.json", { eager: true, import: "default" }) as Record<string, { application: string; version: string; outils: Json[] }>;
const outilsDe = (application: string) => Object.values(OUTILS).find((f) => f.application === application)!;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement, sauf `exacts` donné. */
const lancer = (titulaire: string, id: string, entree: Json, exacts = Object.keys(entree)) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: Object.keys(entree), exacts })) as Promise<Json>;
/** Les exécutions d'outils d'application parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les consignes envoyées à l'agent de rédaction, et tous les appels aux modèles. */
const consignes = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);
const appelsModeles = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).length;

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Brancher une application du faux fournisseur : le lien, puis le retour avec le compte ouvert. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = (await journal()).filter((x) => x.hote === "composio.example" && x.chemin.endsWith("/connected_accounts/link")).at(-1)!;
  const etatLien = new URLSearchParams(JSON.parse(lien.corps).callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
  await viderJournaux();
}
async function titulaireAvec(courriel: string, ...slugs: string[]) {
  const t = await inscrire(courriel);
  for (const s of slugs) await brancher(t.jeton, s);
  return t;
}
/** Ce que le faux modèle d'extraction rendra, encodé pour une adresse. */
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;

const A1 = ["trello", "asana", "clickup", "jira", "monday", "microsoft_planner"] as const;
type A = (typeof A1)[number];
/** La forme de chaque application, ce qu'elle accepte et ce qu'elle refuse (relevé du lot A1). */
const FORMES: Record<A, { nom: string; vrais: string[]; faux: string[] }> = {
  trello: { nom: "listes_trello", vrais: ["60d5f0f5b3f3d50029f7a3b2", "5abbe4b7ddc1b351ef961414"], faux: ["60D5F0F5B3F3D50029F7A3B2", "60d5f0f5b3f3d50029f7a3b", "60d5f0f5b3f3d50029f7a3b2 ", "../lists"] },
  asana: { nom: "projets_asana", vrais: ["1210124791807961", "1205766922013215"], faux: ["12a", "1.5", "-1", "123456789012345678901"] },
  clickup: { nom: "listes_clickup", vrais: ["901234567890", "123456789"], faux: ["abc", "9012 3456", "90123456789a"] },
  jira: { nom: "projets_jira", vrais: ["KAN", "PROJ", "DEV2", "A_B"], faux: ["kan", "K", "PROJ-1", "2DEV", "ABCDEFGHIJK", "_AB"] },
  monday: { nom: "tableaux_monday", vrais: ["1234567890", "9876543210"], faux: ["board", "12 34", "123456789012345678901"] },
  microsoft_planner: {
    nom: "plans_planner",
    vrais: ["xqQg5FS2LkCp935s-FIFm2QAFkHM", "hsOf2dhOJkqyYYZEtdzDe2QAIUCR", "01gzSlKkIUSUl6DF_EilrmQAKDhh"],
    faux: ["short", "xqQg5FS2LkCp935s-FIFm2QAFkH", "xqQg5FS2LkCp935s-FIFm2QAFkHMx", "xqQg5FS2LkCp935s.FIFm2QAFkHM"],
  },
};
/** La correspondance de la tâche créée, par application ; l'échéance vers Trello, Asana et Jira depuis W15. */
const CREER: Record<A, Json> = {
  trello: { outil: "TRELLO_ADD_CARDS", version: "20261211_00", champs: { titre: "name", description: "desc", equipe: "idList", echeance: "due" }, libres: ["name", "desc"], listes_trello: ["idList"] },
  asana: { outil: "ASANA_CREATE_A_TASK", version: "20261116_01", champs: { titre: "data.name", description: "data.notes", equipe: "data.projects.0", echeance: "data.due_on" }, libres: ["data.name", "data.notes"], projets_asana: ["data.projects.0"] },
  clickup: { outil: "CLICKUP_CREATE_TASK", version: "20261211_00", champs: { titre: "name", description: "description", equipe: "list_id" }, libres: ["name", "description"], listes_clickup: ["list_id"] },
  jira: {
    outil: "JIRA_CREATE_ISSUE", version: "20261207_00", champs: { titre: "summary", description: "description", equipe: "project_key", echeance: "due_date" }, libres: ["summary", "description"], projets_jira: ["project_key"],
    constantes: { issue_type: "Task" },
  },
  monday: { outil: "MONDAY_CREATE_ITEM", version: "20261203_00", champs: { titre: "item_name", equipe: "board_id" }, libres: ["item_name"], tableaux_monday: ["board_id"] },
  microsoft_planner: { outil: "MICROSOFT_PLANNER_CREATE_TASK", version: "00000000_00", champs: { titre: "title", equipe: "plan_id" }, libres: ["title"], plans_planner: ["plan_id"] },
};
/** Les lectures des tickets : l'outil, ses arguments (des constantes seules) et sa coupe. */
/** Les champs que la liste Jira demande : sans eux, la recherche peut ne rendre que la clé des tickets. */
const JIRA_CHAMPS = ["summary", "status", "priority", "issuetype", "duedate", "created", "updated", "labels", "project"];
const LIRE = {
  trello: {
    outil: "TRELLO_GET_MEMBERS_CARDS_BY_ID_MEMBER", version: "20261211_00", coupe: "trello_cartes",
    args: { idMember: "me", filter: "open", limit: "25", fields: "idShort,name,closed,due,dueComplete,start,dateLastActivity,labels" },
  },
  jira: { outil: "JIRA_SEARCH_FOR_ISSUES_USING_JQL_GET", version: "20261207_00", coupe: "jira_tickets", args: { jql: "updated >= -30d ORDER BY updated DESC", max_results: 25, fields: JIRA_CHAMPS }, constantes: { jql: "updated >= -30d ORDER BY updated DESC", max_results: 25, ...Object.fromEntries(JIRA_CHAMPS.map((c, i) => [`fields.${i}`, c])) } },
  microsoft_planner: { outil: "MICROSOFT_PLANNER_LIST_MY_ASSIGNED_TASKS", version: "00000000_00", coupe: "planner_taches", args: { page_size: 25 } },
} as const;
type L = keyof typeof LIRE;
const LECTEURS = Object.keys(LIRE) as L[];

/** L'outil tel que le relais le rend à l'instance : ses étiquettes en annotations, comme relais/src (lecture seule sans indication contraire). */
const commeLeRelais = (o: Json) => {
  const tags = o.tags as string[];
  const lecture = tags.includes("readOnlyHint") && !tags.some((t) => ["createHint", "updateHint", "destructiveHint"].includes(t));
  return { nom: o.slug, description: o.description, schema: o.input_parameters, annotations: { ...(lecture ? { readOnlyHint: true } : {}), ...(tags.includes("destructiveHint") ? { destructiveHint: true } : {}) } } as never;
};
const serveur = (application: string) => ({ id: `c-${application}`, nom: application, url: `composio:${application}`, composio: true }) as never;

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("la table du lot A1 : relue au chargement", () => {
  it("la tâche créée va vers Linear et les six ; la liste des tickets vers Linear, Trello, Jira et Planner", () => {
    const g = lireGestes(table);
    const tache = g.get("gestion_projet__creer_tache")!;
    expect(tache.genre).toBe("engager");
    expect(Object.keys(tache.applications)).toEqual(["linear", ...A1]);
    for (const a of A1) expect(tache.applications[a], a).toEqual(CREER[a]);
    // monday et Planner n'ont pas de champ de description dans leur outil de création : la description n'y part pas.
    for (const a of ["monday", "microsoft_planner"] as const) expect(Object.keys(tache.applications[a].champs), a).toEqual(["titre", "equipe"]);
    const tickets = g.get("gestion_projet__tickets")!;
    expect(tickets.genre).toBe("lire");
    expect(Object.keys(tickets.applications)).toEqual(["linear", ...LECTEURS]);
    for (const a of LECTEURS) {
      const { outil, version, coupe, args } = LIRE[a];
      const constantes = "constantes" in LIRE[a] ? (LIRE[a] as { constantes: unknown }).constantes : args;
      expect(tickets.applications[a], a).toEqual({ outil, version, champs: {}, constantes, coupe });
    }
    // Asana, ClickUp et monday ne lisent pas les tickets ; OneNote n'a aucun geste. Confluence et Coda ont les leurs
    // (test/workflows-a1-documents.test.ts).
    for (const a of ["asana", "clickup", "monday"]) expect(tickets.applications[a], a).toBeUndefined();
    for (const x of GESTES.values()) expect(x.applications.onenote).toBeUndefined();
  });

  it("chaque application a son fichier, à la fin de la liste importée, et ses outils épinglés à la version de la table", () => {
    // Confluence et Coda les suivent (test/workflows-a1-documents.test.ts), puis les huit du lot A2 (test/workflows-a2.test.ts)
    // les deux du lot A3 (test/workflows-a3.test.ts), les six du lot A4, Chargebee (lot A5), les deux du lot A6 et
    // les deux du lot A7, les deux du lot A9, les trois de W19.
    expect(FICHIERS_APPLICATIONS.slice(-A1.length - 28, -28).map(([n]) => n)).toEqual([...A1]);
    for (const a of A1) {
      const f = outilsDe(a);
      // W15 : la recherche des cartes en retard, chez Trello (Jira la fait par l'outil des tickets).
      const slugs = [CREER[a].outil, ...(a in LIRE ? [LIRE[a as L].outil] : []), ...(a === "trello" ? ["TRELLO_GET_SEARCH"] : [])];
      expect(f.outils.map((o) => o.slug).sort(), a).toEqual(slugs.sort());
      expect(f.version, a).toBe(CREER[a].version);
    }
    // Les textes libres : le dernier segment de chaque chemin « libres », déclaré par le fichier de l'application.
    const libresDe = (a: string) => Object.entries(TEXTE_LIBRE_PAR_APPLICATION).flatMap(([champ, applis]) => (applis.includes(a) ? [champ] : [])).sort();
    expect(Object.fromEntries(A1.map((a) => [a, libresDe(a)]))).toEqual({
      trello: ["desc", "name"], asana: ["name", "notes"], clickup: ["description", "name"], jira: ["description", "summary"], monday: ["item_name"], microsoft_planner: ["title"],
    });
  });

  it("les familles : Jira et Planner en gestion de projet, Confluence et OneNote en documents ; « atlassian » reste", () => {
    const familles = (specialistesJson as Json).familles as Record<string, string[]>;
    expect(familles.gestion_projet).toEqual(["linear", "clickup", "atlassian", "asana", "trello", "monday", "jira", "microsoft_planner"]);
    expect(familles.documents_notes).toEqual(["notion", "atlassian", "googledocs", "google_docs", "coda", "confluence", "onenote"]);
  });

  it("taches-compte-rendu et point-avancement restent tels quels : un geste chacun, et leurs spécialistes", () => {
    expect((PARTAGES as Json[]).find((y) => y.nom === "taches-compte-rendu")!.specialistes[0]).toBe("project-management-meeting-notes-specialist");
    expect((PARTAGES as Json[]).find((y) => y.nom === "point-avancement")!.specialistes[0]).toBe("project-manager-senior");
  });
});

describe("les formes des identifiants tapés", () => {
  it("chaque forme accepte ses vraies valeurs, refuse les fausses ; aucune vraie valeur n'est prise pour un secret", () => {
    for (const a of A1) {
      const { nom, vrais, faux } = FORMES[a];
      expect(Object.hasOwn(FORMES_FERMEES, nom), nom).toBe(true);
      for (const v of vrais) {
        expect(FORMES_FERMEES[nom].test(v), `${nom} ${v}`).toBe(true);
        expect(contientSecret(v), `${nom} ${v}`).toBe(false);
      }
      for (const v of faux) expect(FORMES_FERMEES[nom].test(v), `${nom} ${v}`).toBe(false);
    }
  });
});

/** Une réponse de chaque lecture, à la forme de son schéma de sortie, avec ce que la coupe retire. */
const CARTE = {
  id: "60d5f0f5b3f3d50029f7a3b2", idShort: 7, name: "Refaire la vitrine", desc: "Voir le devis.", closed: false, due: "2026-12-15T17:00:00.000Z", dueComplete: false, start: null,
  dateLastActivity: "2026-12-10T09:30:00.000Z", idList: "5abbe4b7ddc1b351ef961414", labels: [{ id: "5abbe4b7ddc1b351ef961420", name: "Urgent", color: "red" }], url: "https://trello.com/c/AbCd1234",
};
const TICKET = {
  id: "10042", key: "OPS-12", summary: "Refaire la vitrine", status: { id: "3", name: "In Progress", category: "indeterminate" }, priority: { id: "2", name: "High" },
  issue_type: { id: "10001", name: "Task", subtask: false }, assignee: { account_id: "5b10ac8d82e05b22cc7d4ef5", display_name: "Camille", email_address: "camille@exemple.fr" },
  due_date: "2026-12-15", created: "2026-12-01T08:00:00.000+0100", updated: "2026-12-10T09:30:00.000+0100", labels: ["vitrine"], project: { id: "10000", key: "OPS", name: "Atelier" },
  browser_url: "https://atelier.atlassian.net/browse/OPS-12", description: "Voir le devis.",
};
const TACHE = {
  id: "pqNmdRrD3Ea4z0V1L6EJfGUAB0Q6", title: "Refaire la vitrine", plan_id: "xqQg5FS2LkCp935s-FIFm2QAFkHM", priority: 3, percent_complete: 50, start_date_time: null,
  due_date_time: "2026-12-15T17:00:00Z", completed_date_time: null, created_date_time: "2026-12-01T08:00:00Z", assignments: { "6463a5ce-2119-4198-9f2a-628761df4a62": {} },
};
const REPONSES: Record<L, { racine: string; element: Json; reponse: (n: number) => Json; coupee: Json }> = {
  trello: {
    racine: "cards", element: CARTE, reponse: (n) => ({ cards: Array(n).fill(CARTE) }),
    coupee: { idShort: 7, name: "Refaire la vitrine", closed: false, due: "2026-12-15T17:00:00.000Z", dueComplete: false, start: null, dateLastActivity: "2026-12-10T09:30:00.000Z", labels: [{ name: "Urgent" }] },
  },
  jira: {
    racine: "issues", element: TICKET, reponse: (n) => ({ isLast: true, issues: Array(n).fill(TICKET), nextPageToken: "abc" }),
    coupee: {
      key: "OPS-12", summary: "Refaire la vitrine", status: { name: "In Progress", category: "indeterminate" }, priority: { name: "High" }, issue_type: { name: "Task" },
      due_date: "2026-12-15", created: "2026-12-01T08:00:00.000+0100", updated: "2026-12-10T09:30:00.000+0100", labels: ["vitrine"], project: { name: "Atelier" },
    },
  },
  microsoft_planner: {
    racine: "items", element: TACHE, reponse: (n) => ({ count: n, has_more: false, next_cursor: null, items: Array(n).fill(TACHE) }),
    coupee: { title: "Refaire la vitrine", priority: 3, percent_complete: 50, start_date_time: null, due_date_time: "2026-12-15T17:00:00Z", completed_date_time: null, created_date_time: "2026-12-01T08:00:00Z" },
  },
};

describe("les coupes des trois lectures", () => {
  it("chaque coupe vise son outil, de son application, au plafond de 25", () => {
    for (const a of LECTEURS) {
      const { coupe, outil } = LIRE[a];
      expect(COUPES_REPONSE[coupe], coupe).toMatchObject({ application: a, outil, plafond: 25, exiges: [REPONSES[a].racine] });
      expect(coupeReponseDe(coupe, outil), coupe).toBe(COUPES_REPONSE[coupe]);
      for (const autre of LECTEURS.filter((x) => x !== a)) expect(coupeReponseDe(coupe, LIRE[autre].outil), `${coupe} ${autre}`).toBeUndefined();
    }
  });

  it("une réponse de la forme du schéma : seuls les champs gardés restent ; identifiants, liens, adresses et descriptions partent", () => {
    for (const a of LECTEURS) {
      const { coupe } = LIRE[a];
      const { racine, reponse, coupee } = REPONSES[a];
      const x = couperReponse(reponse(2), coupe)!;
      expect(x[racine], a).toEqual([coupee, coupee]);
      const texte = JSON.stringify(x);
      for (const parti of ["60d5f0f5", "5abbe4b7", "trello.com", "atlassian.net", "camille@exemple.fr", "5b10ac8d", "Voir le devis", "pqNmdRrD", "xqQg5FS2", "6463a5ce", "nextPageToken", "next_cursor", "count"])
        expect(texte, `${a} ${parti}`).not.toContain(parti);
    }
    expect(couperReponse(REPONSES.jira.reponse(1), "jira_tickets")!.isLast).toBe(true);
    expect(couperReponse(REPONSES.microsoft_planner.reponse(1), "planner_taches")!.has_more).toBe(false);
    // Une liste vide se lit.
    for (const a of LECTEURS) expect(couperReponse(REPONSES[a].reponse(0), LIRE[a].coupe), a).toMatchObject({ [REPONSES[a].racine]: [] });
  });

  it("hors de sa forme, la réponse est refusée : sans sa liste, une liste nulle ou en objet, plus de 25 éléments, une liste à la racine, un champ d'une autre forme", () => {
    for (const a of LECTEURS) {
      const { coupe } = LIRE[a];
      const { racine, reponse } = REPONSES[a];
      const un = reponse(1);
      for (const [cas, r] of [
        ["sans liste", Object.fromEntries(Object.entries(un).filter(([k]) => k !== racine))],
        ["liste nulle", { ...un, [racine]: null }],
        ["liste en objet", { ...un, [racine]: { a: 1 } }],
        ["26 éléments", reponse(26)],
        ["racine en liste", [un]],
        ["vide", {}],
      ] as [string, unknown][])
        expect(couperReponse(r, coupe), `${a} ${cas}`).toBeNull();
      expect(couperReponse(reponse(25), coupe), `${a} 25`).not.toBeNull();
    }
    expect(couperReponse({ cards: [{ ...CARTE, labels: { name: "Urgent" } }] }, "trello_cartes")).toBeNull();
    expect(couperReponse({ issues: [{ ...TICKET, status: "In Progress" }] }, "jira_tickets")).toBeNull();
    expect(couperReponse({ items: [{ ...TACHE, title: { texte: "x" } }] }, "planner_taches")).toBeNull();
  });
});

describe("le genre du sas", () => {
  it("chaque création est « engager », chaque lecture « lire », par les outils épinglés tels que le relais les rend", () => {
    for (const a of A1) {
      const f = outilsDe(a);
      const creer = f.outils.find((o) => o.slug === CREER[a].outil)!;
      expect(genreTiers(commeLeRelais(creer), serveur(a)), creer.slug).toBe("engager");
    }
    for (const a of LECTEURS) {
      const lire = outilsDe(a).outils.find((o) => o.slug === LIRE[a].outil)!;
      expect(genreTiers(commeLeRelais(lire), serveur(a)), lire.slug).toBe("lire");
      // Sans sa marque de lecture seule, ou marqué destructif : « engager ».
      expect(genreTiers(commeLeRelais({ ...lire, tags: [] }), serveur(a)), lire.slug).toBe("engager");
      expect(genreTiers(commeLeRelais({ ...lire, tags: [...lire.tags, "destructiveHint"] }), serveur(a)), lire.slug).toBe("engager");
    }
  });
});

describe("taches-compte-rendu, avec chaque application", () => {
  const ID = "project-management-meeting-notes-specialist.taches-compte-rendu";
  const taches = [{ titre: "Commander le bois", description: "Avant vendredi, par Camille" }];
  const compteRendu = `Compte rendu du lundi.\n${extraitUri({ taches })}`;
  /** Ce qui part chez l'application, au « oui » du titulaire. */
  const ATTENDU: Record<A, (equipe: string) => Json> = {
    trello: (e) => ({ name: "Commander le bois", desc: "Avant vendredi, par Camille", idList: e }),
    asana: (e) => ({ data: { name: "Commander le bois", notes: "Avant vendredi, par Camille", projects: [e] } }),
    clickup: (e) => ({ name: "Commander le bois", description: "Avant vendredi, par Camille", list_id: e }),
    jira: (e) => ({ summary: "Commander le bois", description: "Avant vendredi, par Camille", project_key: e, issue_type: "Task" }),
    monday: (e) => ({ item_name: "Commander le bois", board_id: e }),
    microsoft_planner: (e) => ({ title: "Commander le bois", plan_id: e }),
  };

  for (const a of A1)
    it(`${a} : une tâche proposée dans l'équipe tapée, partie telle quelle au « oui »`, async () => {
      const equipe = FORMES[a].vrais[1] ?? FORMES[a].vrais[0];
      const { jeton, titulaire } = await titulaireAvec(`a1-taches-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, ID, { compte_rendu: compteRendu, equipe });
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(await executions()).toEqual([]);
      const props = await propositions(titulaire, r.id);
      expect(props.map((x) => x.outil)).toEqual([nomTiers(`c-${a}`, CREER[a].outil)]);
      expect(await entreeProposee(titulaire, props[0].id as number)).toEqual(ATTENDU[a](equipe));
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect(await executions()).toEqual([{ outil: CREER[a].outil, args: ATTENDU[a](equipe) }]);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  for (const a of A1)
    it(`${a} : une équipe hors de sa forme, ou qui n'est pas exactement celle tapée, est refusée au lancement ; rien n'est proposé`, async () => {
      const { titulaire } = await titulaireAvec(`a1-refus-${a}@exemple.fr`, a);
      for (const equipe of FORMES[a].faux) expect(await lancer(titulaire, ID, { compte_rendu: compteRendu, equipe }), equipe).toEqual({ refus: "identifiant" });
      // De sa forme, mais pas écrite exactement par le titulaire.
      expect(await lancer(titulaire, ID, { compte_rendu: compteRendu, equipe: FORMES[a].vrais[0] }, ["compte_rendu"])).toEqual({ refus: "identifiant" });
      expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(FORMES[a].faux.length + 1);
      expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
      expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
      expect(await executions()).toEqual([]);
    });

  it("l'identifiant d'une autre application ne passe pas : une liste Trello pour Jira, un projet Jira pour Planner", async () => {
    const { titulaire } = await titulaireAvec("a1-croise@exemple.fr", "jira");
    expect(await lancer(titulaire, ID, { compte_rendu: compteRendu, equipe: FORMES.trello.vrais[0] })).toEqual({ refus: "identifiant" });
    const t2 = await titulaireAvec("a1-croise-2@exemple.fr", "microsoft_planner");
    expect(await lancer(t2.titulaire, ID, { compte_rendu: compteRendu, equipe: "OPS" })).toEqual({ refus: "identifiant" });
    expect(await executions()).toEqual([]);
  });
});

describe("point-avancement, avec chaque application qui lit", () => {
  const ID = "project-manager-senior.point-avancement";

  for (const a of LECTEURS)
    it(`${a} : la lecture part seule, coupée ; le résumé va au titulaire`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a1-point-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, ID, { sujet: "Le point" });
      expect(await executions()).toEqual([{ outil: LIRE[a].outil, args: LIRE[a].args }]);
      const consigne = (await consignes()).at(-1)!;
      expect(consigne).toContain("Refaire la vitrine");
      for (const parti of ["Voir le devis", "camille@exemple.fr", "trello.com", "atlassian.net", "60d5f0f5", "pqNmdRrD", "8585269235419181250", "Executed through the provider", "composio_execution_message"])
        expect(consigne, parti).not.toContain(parti);
      const props = await propositions(titulaire, r.id);
      expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
      expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe(`a1-point-${a}@exemple.fr`);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect((await executions()).length).toBe(1);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  for (const a of LECTEURS)
    it(`${a} : une réponse hors de la forme de sa coupe fait échouer la lecture, avant tout modèle`, async () => {
      const { titulaire } = await titulaireAvec(`a1-point-forme-${a}@exemple.fr`, a);
      const { racine, reponse } = REPONSES[a];
      const fausses = [{}, { [racine]: { a: 1 } }, reponse(26)];
      for (const a1Reponse of fausses) {
        await viderJournaux();
        await regler({ w3: { a1Reponse } });
        expect(await lancer(titulaire, ID, { sujet: "Le point" }), JSON.stringify(a1Reponse).slice(0, 40)).toMatchObject({ etat: "echec" });
        expect(await appelsModeles()).toBe(0);
      }
      expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
      expect(await lignes(titulaire, "SELECT id FROM a_valider")).toEqual([]);
    });

  it("Asana, ClickUp ou monday seuls branchés : aucune application ne lit, le point échoue sans rien lire", async () => {
    for (const a of ["asana", "clickup", "monday"]) {
      const { titulaire } = await titulaireAvec(`a1-point-sans-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, ID, { sujet: "Le point" });
      expect(r, a).toMatchObject({ etat: "echec" });
      expect(await executions(), a).toEqual([]);
      expect(await appelsModeles(), a).toBe(0);
    }
  });
});
