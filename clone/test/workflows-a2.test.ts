// Le lot A2 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, bloc A) : les gestes du CRM portés vers Salesforce, Zoho CRM,
// Attio, Capsule et Dynamics 365, ceux de la comptabilité et de la facturation vers FreeAgent, Zoho Books et Zoho Invoice, sur
// la voie du fournisseur de connexions. Chaque lecture a sa coupe ; les écritures du CRM sont contrôlées comme HubSpot et
// Pipedrive (commun/ecritures.ts), avec le jour seul pour l'échéance de Capsule. Zoho Books et Zoho Invoice
// lisent avec l'organisation tapée par le titulaire, de la forme fermée « organisations_zoho ». Ce qui n'est pas porté (la
// tâche de Zoho et de Salesforce, le contact d'Attio, les affaires de Capsule, la recherche de Dynamics, Square, FreshBooks) est absent de la
// table. Les outils sont ceux du faux fournisseur (test/faux-modeles.js, test/outils/<application>.json), sous les noms et
// versions relevés : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import specialistesJson from "../commun/specialistes.json";
import { couperReponse, COUPES_REPONSE, coupeReponseDe } from "../commun/coupes";
import { ECRITURES_CONTROLEES, ecritureControlee } from "../commun/ecritures";
import { FORMES_FERMEES, GESTES, lireGestes, nomTiers } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import { FICHIERS_APPLICATIONS } from "../commun/tables-applications";
import { verifier, WORKFLOWS } from "../commun/workflows";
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
/** Les appels aux modèles : par la passerelle, ou aux modèles maison quand la demande y reste. */
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
const redactions = async () => (await appelsModele()).filter((c) => c.includes("You write short, clear messages"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Un mail reçu dans la boîte d'exemple. */
async function recu(titulaire: string, de: string, sujet: string, corps: string) {
  await dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
      await m.c(de, "mails:de"), await m.c("moi@exemple.fr", "mails:a"), await m.c(sujet, "mails:sujet"), await m.c(corps, "mails:corps"), Date.now(),
    );
  });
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
/** Une réponse d'extraction que le faux modèle lit telle quelle. */
const extrait = (o: unknown) => `EXTRAIT64:${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))}`;
/** Le jour qu'il sera à Zurich dans sept jours, comme le calcul « jour » de relancer-prospect (aujourd'hui, plus 7). */
function dansSeptJours(): string {
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return new Date(Date.parse(`${aujourdhui}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
}

const CRM = ["salesforce", "zoho", "attio", "capsule_crm", "dynamics365"] as const;
const COMPTA = ["freeagent", "zoho_books", "zoho_invoice"] as const;
const A2 = [...CRM, ...COMPTA] as const;
type A = (typeof A2)[number];

/** Les correspondances portées, geste par geste, dans l'ordre de la table. */
const PORTES: Record<string, Partial<Record<A, Json>>> = {
  crm__chercher_contact: {
    salesforce: {
      outil: "SALESFORCE_SEARCH_CONTACTS", version: "20261211_00", champs: { courriel: "email" },
      constantes: { limit: 5, fields: "Id,Name,FirstName,LastName,Email,Title,Department,Account.Name,CreatedDate,LastModifiedDate" }, coupe: "salesforce_contacts",
    },
    zoho: {
      outil: "ZOHO_SEARCH_CONTACTS", version: "20261214_00", champs: { courriel: "email" },
      constantes: { per_page: 5, fields: "Full_Name,First_Name,Last_Name,Email,Title,Department,Account_Name,Created_Time,Modified_Time" }, coupe: "zoho_contacts",
    },
    attio: { outil: "ATTIO_PEOPLE_LIST_PERSONS", version: "20261211_00", champs: { courriel: "filter.email_addresses" }, constantes: { limit: 5 }, coupe: "attio_personnes" },
    capsule_crm: { outil: "CAPSULE_CRM_SEARCH_PARTIES", version: "20261113_00", champs: { courriel: "q" }, constantes: { perPage: 5 }, coupe: "capsule_parties" },
  },
  crm__creer_contact: {
    salesforce: { outil: "SALESFORCE_CREATE_CONTACT", version: "20261211_00", champs: { courriel: "email", prenom: "first_name", nom: "last_name" } },
    zoho: { outil: "ZOHO_CREATE_CONTACT", version: "20261214_00", champs: { courriel: "email", prenom: "first_name", nom: "last_name" } },
    capsule_crm: { outil: "CAPSULE_CRM_CREATE_PARTY", version: "20261113_00", champs: { courriel: "emailAddresses.0.address", prenom: "firstName", nom: "lastName" }, constantes: { type: "person" } },
    dynamics365: { outil: "DYNAMICS365_DYNAMICSCRM_CREATE_CONTACT", version: "20261210_00", champs: { courriel: "emailaddress1", prenom: "firstname", nom: "lastname" } },
  },
  crm__creer_tache: {
    attio: { outil: "ATTIO_CREATE_TASK", version: "20261211_00", champs: { sujet: "content", echeance: "deadline_at" }, libres: ["content"] },
    capsule_crm: { outil: "CAPSULE_CRM_CREATE_TASK", version: "20261113_00", champs: { sujet: "description", corps: "detail", echeance: "dueOn" }, libres: ["description", "detail"] },
    dynamics365: { outil: "DYNAMICS365_CREATE_TASK", version: "20261210_00", champs: { sujet: "subject", corps: "description", echeance: "scheduled_end" }, libres: ["subject", "description"] },
  },
  crm__affaires: {
    salesforce: {
      outil: "SALESFORCE_LIST_OPPORTUNITIES", version: "20261211_00", champs: {},
      constantes: { query: "SELECT Name, StageName, Amount, CloseDate, Probability, ForecastCategoryName, LastActivityDate, LastModifiedDate, Account.Name FROM Opportunity WHERE IsClosed = false ORDER BY LastModifiedDate DESC LIMIT 20" },
      coupe: "salesforce_affaires",
    },
    zoho: {
      outil: "ZOHO_LIST_DEALS", version: "20261214_00", champs: {},
      constantes: { per_page: 20, fields: "Deal_Name,Stage,Amount,Closing_Date,Probability,Account_Name,Modified_Time", sort_by: "Modified_Time", sort_order: "desc" }, coupe: "zoho_affaires",
    },
    attio: { outil: "ATTIO_LIST_DEAL_RECORDS", version: "20261211_00", champs: {}, constantes: { limit: 20, "sorts.0.attribute": "created_at", "sorts.0.direction": "desc" }, coupe: "attio_affaires" },
    dynamics365: {
      outil: "DYNAMICS365_QUERY_OPPORTUNITIES", version: "20261210_00", champs: {},
      constantes: { top: 20, filter: "statecode eq 0", select: "name,estimatedvalue,estimatedclosedate,closeprobability,stepname,modifiedon", orderby: "modifiedon desc" }, coupe: "dynamics_affaires",
    },
  },
  comptabilite__factures_en_retard: {
    freeagent: { outil: "FREEAGENT_LIST_INVOICES", version: "20261123_00", champs: {}, constantes: { view: "overdue", per_page: 20 }, coupe: "freeagent_factures" },
    zoho_books: {
      outil: "ZOHO_BOOKS_LIST_INVOICES", version: "20261211_00", champs: { organisation: "organization_id" }, constantes: { status: "overdue", per_page: 20, sort_column: "due_date", sort_order: "A" },
      organisations_zoho: ["organization_id"], coupe: "zoho_books_factures",
    },
  },
  facturation_paiement__factures_ouvertes: {
    zoho_invoice: {
      outil: "ZOHO_INVOICE_LIST_INVOICES", version: "20261119_00", champs: { organisation: "organization_id" }, constantes: { status: "unpaid", per_page: 20 },
      organisations_zoho: ["organization_id"], coupe: "zoho_invoice_factures",
    },
  },
};
/** Les applications qui étaient déjà dans chaque geste, avant le lot. */
const AVANT: Record<string, string[]> = {
  crm__chercher_contact: ["hubspot", "pipedrive", "close", "folk"],
  crm__creer_contact: ["hubspot", "pipedrive", "close", "folk"],
  crm__creer_tache: ["hubspot", "pipedrive"],
  crm__affaires: ["hubspot", "pipedrive", "close"],
  comptabilite__factures_en_retard: ["quickbooks", "odoo"],
  facturation_paiement__factures_ouvertes: ["stripe", "invoiceninja"],
};
/** Les applications portées après le lot : Chargebee (lot A5, test/workflows-a5.test.ts). */
const APRES: Record<string, string[]> = { facturation_paiement__factures_ouvertes: ["chargebee"] };
/** Les gestes de la famille qu'une application ne porte pas (consigne du lot A2 : pourquoi, dans le plan). */
/** Les gestes et les outils ajoutés par W16 (test/workflows-w16-ventes.test.ts) : hors du lot A2. */
const W16 = ["crm__noter_contact", "crm__noter_affaire", "crm__creer_affaire", "crm__taches_ouvertes"];
// W17 : les lectures de la finance, portées aussi vers FreeAgent, Zoho Books et Zoho Invoice (test/workflows-w17-finance.test.ts).
const W17 = ["comptabilite__factures_a_payer", "comptabilite__creances_agees", "comptabilite__bilan", "facturation_paiement__abonnements"];
const OUTILS_W16 = new Set([...W16, ...W17].flatMap((g) => Object.values(GESTES.get(g)!.applications).map((c) => c.outil)));
const NON_PORTES: [A, string][] = [
  ["zoho", "crm__creer_tache"], ["salesforce", "crm__creer_tache"], ["attio", "crm__creer_contact"], ["capsule_crm", "crm__affaires"], ["dynamics365", "crm__chercher_contact"],
  ["freeagent", "comptabilite__compte_resultat"], ["freeagent", "comptabilite__saisir_facture_fournisseur"],
  ["zoho_books", "comptabilite__compte_resultat"], ["zoho_books", "comptabilite__saisir_facture_fournisseur"], ["zoho_invoice", "facturation_paiement__repondre_litige"],
];
const ORGANISATION = { vrais: ["60064402512", "10234695", "913368679"], faux: ["060064402512", "6006440251a", "12345", "600644 02512", "123456789012345678901"] };
const ORG = "60064402512";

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

describe("la table du lot A2 : relue au chargement", () => {
  it("chaque geste porté va vers ses applications, à la suite de celles d'avant, avec la correspondance de l'étude", () => {
    const g = lireGestes(table);
    for (const [geste, portes] of Object.entries(PORTES)) {
      const x = g.get(geste)!;
      expect(Object.keys(x.applications), geste).toEqual([...AVANT[geste], ...Object.keys(portes), ...(APRES[geste] ?? [])]);
      for (const [a, c] of Object.entries(portes)) expect(x.applications[a], `${geste} ${a}`).toEqual(c);
    }
    // L'organisation : une entrée facultative des deux lectures de factures, que seules les applications Zoho prennent.
    for (const geste of ["comptabilite__factures_en_retard", "facturation_paiement__factures_ouvertes"]) {
      const x = g.get(geste)!;
      expect(x.entree, geste).toEqual({ type: "object", properties: { organisation: { type: "string" } } });
      for (const [a, c] of Object.entries(x.applications)) expect(Object.hasOwn(c.champs, "organisation"), `${geste} ${a}`).toBe(a.startsWith("zoho_"));
    }
  });

  it("ce qui n'est pas porté est absent de la table ; Square et FreshBooks n'ont aucun geste", () => {
    for (const [a, geste] of NON_PORTES) expect(GESTES.get(geste)!.applications[a], `${a} ${geste}`).toBeUndefined();
    const portes = new Set(Object.values(PORTES).flatMap((p) => Object.keys(p)));
    for (const [nom, x] of GESTES)
      for (const a of Object.keys(x.applications))
        if ((A2 as readonly string[]).includes(a) && ![...W16, ...W17].includes(nom)) expect(Object.hasOwn(PORTES[nom] ?? {}, a), `${nom} ${a}`).toBe(true);
    expect(portes).toEqual(new Set(A2));
    for (const x of GESTES.values()) for (const a of ["square", "freshbooks", "zoho_crm"]) expect(x.applications[a]).toBeUndefined();
  });

  it("chaque application a son fichier, à la fin de la liste importée, et ses outils épinglés à la version de la table", () => {
    // Les deux du lot A3 les suivent (test/workflows-a3.test.ts), puis les six du lot A4, Chargebee (lot A5), les deux du lot A6
    // les deux du lot A7, les deux du lot A9 et les trois de W19.
    expect(FICHIERS_APPLICATIONS.slice(-A2.length - 21, -21).map(([n]) => n)).toEqual([...A2]);
    for (const a of A2) {
      const c = Object.values(PORTES).flatMap((p) => (p[a] ? [p[a]!] : []));
      const f = outilsDe(a);
      expect(f.outils.map((o) => o.slug).filter((o) => !OUTILS_W16.has(o) || c.some((x) => x.outil === o)).sort(), a).toEqual(c.map((x) => x.outil).sort());
      for (const x of c) expect(f.version, a).toBe(x.version);
    }
  });

  it("les familles : Zoho CRM sous son nom court « zoho », Capsule et Dynamics en CRM ; FreeAgent en comptabilité, Zoho Invoice en facturation", () => {
    const familles = (specialistesJson as Json).familles as Record<string, string[]>;
    expect(familles.crm).toEqual(["hubspot", "salesforce", "pipedrive", "zoho", "attio", "close", "folk", "capsule_crm", "dynamics365"]);
    expect(familles.comptabilite).toEqual(["quickbooks", "xero", "freshbooks", "zoho_books", "sage", "odoo", "freeagent"]);
    expect(familles.facturation_paiement).toEqual(["stripe", "paypal", "square", "chargebee", "invoiceninja", "zoho_invoice"]);
    expect(JSON.stringify(specialistesJson)).not.toContain("zoho_crm");
  });
});

describe("le genre du sas et les écritures contrôlées", () => {
  it("chaque création est « engager », chaque lecture « lire », par les outils épinglés tels que le relais les rend", () => {
    for (const [geste, portes] of Object.entries(PORTES))
      for (const [a, c] of Object.entries(portes)) {
        const o = outilsDe(a).outils.find((x) => x.slug === c.outil)!;
        expect(genreTiers(commeLeRelais(o), serveur(a)), c.outil).toBe(GESTES.get(geste)!.genre);
        if (GESTES.get(geste)!.genre === "lire") expect(genreTiers(commeLeRelais({ ...o, tags: [] }), serveur(a)), c.outil).toBe("engager");
      }
  });

  it("les écritures du CRM sont dans la table des écritures contrôlées : prénom, nom et sujet sur une ligne, corps en texte", () => {
    // W16 ajoute la note de Salesforce, de Capsule et de Dynamics 365, et l'affaire de Dynamics 365.
    expect(ECRITURES_CONTROLEES.salesforce).toEqual({ SALESFORCE_CREATE_CONTACT: { first_name: "ligne", last_name: "ligne" }, SALESFORCE_CREATE_NOTE: { title: "ligne", body: "texte" } });
    expect(ECRITURES_CONTROLEES.zoho).toEqual({ ZOHO_CREATE_CONTACT: { first_name: "ligne", last_name: "ligne" } });
    expect(ECRITURES_CONTROLEES.attio).toEqual({ ATTIO_CREATE_TASK: { content: "ligne" } });
    expect(ECRITURES_CONTROLEES.capsule_crm).toEqual({ CAPSULE_CRM_CREATE_PARTY: { firstName: "ligne", lastName: "ligne" }, CAPSULE_CRM_CREATE_TASK: { description: "ligne", detail: "texte" }, CAPSULE_CRM_CREATE_ENTRY: { content: "texte" } });
    expect(ECRITURES_CONTROLEES.dynamics365).toEqual({
      DYNAMICS365_DYNAMICSCRM_CREATE_CONTACT: { firstname: "ligne", lastname: "ligne" }, DYNAMICS365_CREATE_TASK: { subject: "ligne", description: "texte" },
      DYNAMICS365_CREATE_ANNOTATION: { subject: "ligne", note_text: "texte" }, DYNAMICS365_DYNAMICSCRM_CREATE_OPPORTUNITY: { name: "ligne" },
    });
    for (const a of COMPTA) expect(Object.hasOwn(ECRITURES_CONTROLEES, a), a).toBe(false);
  });

  it("un champ contrôlé sur deux lignes est refusé ; l'échéance de Capsule est ramenée au jour du titulaire", () => {
    const deux = "Relancer\nLéa";
    const cas: [string, string, Json, string][] = [
      ["salesforce", "SALESFORCE_CREATE_CONTACT", { email: "lea@prospect.example", first_name: deux, last_name: "Martin" }, "first_name"],
      ["zoho", "ZOHO_CREATE_CONTACT", { email: "lea@prospect.example", first_name: "Léa", last_name: deux }, "last_name"],
      ["attio", "ATTIO_CREATE_TASK", { content: deux, deadline_at: "2026-12-21T08:00:00Z" }, "content"],
      ["capsule_crm", "CAPSULE_CRM_CREATE_PARTY", { type: "person", firstName: deux, lastName: "Martin" }, "firstName"],
      ["capsule_crm", "CAPSULE_CRM_CREATE_TASK", { description: deux, dueOn: "2026-12-21T08:00:00Z" }, "description"],
      ["dynamics365", "DYNAMICS365_DYNAMICSCRM_CREATE_CONTACT", { emailaddress1: "lea@prospect.example", firstname: "Léa", lastname: deux }, "lastname"],
      ["dynamics365", "DYNAMICS365_CREATE_TASK", { subject: deux, scheduled_end: "2026-12-21T08:00:00Z" }, "subject"],
    ];
    for (const [a, o, args, champ] of cas) {
      expect(ecritureControlee(a, o, args, [], "Europe/Zurich"), `${a} ${o}`).toMatchObject({ refus: "ligne", champ });
      // Sur une ligne, l'écriture passe.
      expect(ecritureControlee(a, o, { ...args, [champ]: "Relancer Léa" }, [], "Europe/Zurich"), `${a} ${o}`).toHaveProperty("args");
    }
    // Le corps d'une tâche peut avoir plusieurs lignes.
    expect(ecritureControlee("capsule_crm", "CAPSULE_CRM_CREATE_TASK", { description: "Relancer", detail: "Ligne 1\nLigne 2", dueOn: "2026-12-21T08:00:00Z" }, [], "Europe/Zurich")).toEqual({
      args: { description: "Relancer", detail: "Ligne 1\nLigne 2", dueOn: "2026-12-21" },
    });
    // Capsule accepte un prénom seul : le nom n'est pas requis.
    expect(ecritureControlee("capsule_crm", "CAPSULE_CRM_CREATE_PARTY", { type: "person", firstName: "Léa" }, [], "Europe/Zurich")).toEqual({ args: { type: "person", firstName: "Léa" } });
    expect(ecritureControlee("capsule_crm", "CAPSULE_CRM_CREATE_TASK", { description: "Relancer", dueOn: "2026-12-20T23:30:00Z" }, [], "Europe/Zurich")).toEqual({
      args: { description: "Relancer", dueOn: "2026-12-21" },
    });
    // Attio et Dynamics prennent un instant : il part tel quel.
    expect(ecritureControlee("attio", "ATTIO_CREATE_TASK", { content: "Relancer", deadline_at: "2026-12-21T08:00:00Z" }, [], "Europe/Zurich")).toEqual({ args: { content: "Relancer", deadline_at: "2026-12-21T08:00:00Z" } });
    // L'outil de tâche de Capsule est fermé : une tâche rattachée à une fiche est refusée.
    expect(ecritureControlee("capsule_crm", "CAPSULE_CRM_CREATE_TASK", { description: "Relancer", dueOn: "2026-12-21", party: { id: 1 } }, [], "Europe/Zurich")).toMatchObject({ refus: "champ", champ: "party" });
  });
});

describe("la forme de l'organisation Zoho", () => {
  it("accepte ses vraies valeurs, refuse les fausses ; aucune vraie valeur n'est prise pour un secret", () => {
    expect(Object.hasOwn(FORMES_FERMEES, "organisations_zoho")).toBe(true);
    for (const v of ORGANISATION.vrais) {
      expect(FORMES_FERMEES.organisations_zoho.test(v), v).toBe(true);
      expect(contientSecret(v), v).toBe(false);
    }
    for (const v of ORGANISATION.faux) expect(FORMES_FERMEES.organisations_zoho.test(v), v).toBe(false);
  });
});

/** Une réponse de chaque lecture, à la forme de son schéma de sortie, avec ce que la coupe retire. */
const ZOHO_ID = "4876876000000636001";
const SF = (type: string, id: string) => ({ type, url: `/services/data/v59.0/sobjects/${type}/${id}` });
const ELEMENTS: Record<string, { racine: string; element: Json; coupee: Json; autour?: Json; garde?: Json }> = {
  salesforce_contacts: {
    racine: "records", autour: { totalSize: 1, done: true }, garde: { totalSize: 1, done: true },
    element: {
      attributes: SF("Contact", "0035g00000AbCdEAAZ"), Id: "0035g00000AbCdEAAZ", Name: "Léa Martin", FirstName: "Léa", LastName: "Martin", Email: "lea@prospect.example", Title: "Directrice",
      Department: "Achats", AccountId: "0015g00000XyZaBAAV", Account: { attributes: SF("Account", "0015g00000XyZaBAAV"), Name: "Atelier Rive" }, Description: "Note interne",
      CreatedDate: "2026-11-02T08:00:00.000+0000", LastModifiedDate: "2026-12-09T10:00:00.000+0000",
    },
    // W16 : l'identifiant de la fiche reste, pour la fiche lue (FICHES_LUES).
    coupee: { Id: "0035g00000AbCdEAAZ", Name: "Léa Martin", FirstName: "Léa", LastName: "Martin", Email: "lea@prospect.example", Title: "Directrice", Department: "Achats", Account: { Name: "Atelier Rive" }, CreatedDate: "2026-11-02T08:00:00.000+0000", LastModifiedDate: "2026-12-09T10:00:00.000+0000" },
  },
  salesforce_affaires: {
    racine: "records", autour: { totalSize: 1, done: false, nextRecordsUrl: "/services/data/v59.0/query/01gD0000002HU6KIAW-2000" }, garde: { totalSize: 1, done: false },
    element: {
      attributes: SF("Opportunity", "0065g00000LmNoPAAZ"), Id: "0065g00000LmNoPAAZ", Name: "Vitrine", StageName: "Prospecting", Amount: 12000, CloseDate: "2026-12-20", Probability: 75,
      ForecastCategoryName: "Pipeline", LastActivityDate: "2026-12-08", LastModifiedDate: "2026-12-09T10:00:00.000+0000", AccountId: "0015g00000XyZaBAAV", Account: { attributes: SF("Account", "0015g00000XyZaBAAV"), Name: "Atelier Rive" }, Description: "Note interne",
    },
    coupee: { Name: "Vitrine", StageName: "Prospecting", Amount: 12000, CloseDate: "2026-12-20", Probability: 75, ForecastCategoryName: "Pipeline", LastActivityDate: "2026-12-08", LastModifiedDate: "2026-12-09T10:00:00.000+0000", Account: { Name: "Atelier Rive" } },
  },
  zoho_contacts: {
    racine: "data", autour: { info: { per_page: 5, count: 1, page: 1, more_records: false } }, garde: { info: { count: 1, more_records: false } },
    element: {
      id: ZOHO_ID, Full_Name: "Léa Martin", First_Name: "Léa", Last_Name: "Martin", Email: "lea@prospect.example", Title: "Directrice", Department: "Achats", Account_Name: { id: "4876876000000636011", name: "Atelier Rive" },
      Owner: { id: "4876876000000225013", name: "Camille", email: "camille@exemple.fr" }, Created_Time: "2026-11-02T09:00:00+01:00", Modified_Time: "2026-12-09T11:00:00+01:00",
    },
    coupee: { Full_Name: "Léa Martin", First_Name: "Léa", Last_Name: "Martin", Email: "lea@prospect.example", Title: "Directrice", Department: "Achats", Account_Name: { name: "Atelier Rive" }, Created_Time: "2026-11-02T09:00:00+01:00", Modified_Time: "2026-12-09T11:00:00+01:00" },
  },
  zoho_affaires: {
    racine: "data", autour: { info: { count: 1, more_records: true, next_page_token: "c8582e7f4b3a9d1e6f0a2b5c8d7e4f1a3b6c9d2e5f8a1b4c7d0e3f6a9b2c5d8e" } }, garde: { info: { count: 1, more_records: true } },
    element: {
      id: ZOHO_ID, Deal_Name: "Vitrine", Stage: "Negotiation/Review", Amount: 12000, Closing_Date: "2026-12-20", Probability: 75, Account_Name: { id: "4876876000000636011", name: "Atelier Rive" },
      Owner: { id: "4876876000000225013", name: "Camille", email: "camille@exemple.fr" }, Modified_Time: "2026-12-09T11:00:00+01:00",
    },
    coupee: { Deal_Name: "Vitrine", Stage: "Negotiation/Review", Amount: 12000, Closing_Date: "2026-12-20", Probability: 75, Account_Name: { name: "Atelier Rive" }, Modified_Time: "2026-12-09T11:00:00+01:00" },
  },
  attio_personnes: {
    racine: "data",
    element: {
      id: { workspace_id: "14beef7a-99f7-4534-a87e-70b564330a4c", record_id: "bf071e1f-6035-429d-b874-d83ea64ea13b" }, created_at: "2026-11-02T08:00:00.000000000Z", web_url: "https://app.attio.com/atelier/person/bf071e1f",
      values: {
        name: [{ first_name: "Léa", last_name: "Martin", full_name: "Léa Martin", attribute_type: "personal-name" }], email_addresses: [{ email_address: "lea@prospect.example", attribute_type: "email-address" }],
        job_title: [{ value: "Directrice", attribute_type: "text" }],
      },
    },
    coupee: { values: { name: [{ full_name: "Léa Martin" }], email_addresses: [{ email_address: "lea@prospect.example" }], job_title: [{ value: "Directrice" }] }, created_at: "2026-11-02T08:00:00.000000000Z" },
  },
  attio_affaires: {
    racine: "data",
    element: {
      id: { record_id: "6e1f2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b" }, created_at: "2026-11-20T08:00:00.000000000Z", web_url: "https://app.attio.com/atelier/deals/6e1f2a3b",
      values: { name: [{ value: "Vitrine", attribute_type: "text" }], stage: [{ status: { id: { status_id: "a1b2c3d4" }, title: "In Progress" }, attribute_type: "status" }], value: [{ currency_value: 12000, currency_code: "CHF", attribute_type: "currency" }] },
    },
    coupee: { values: { name: [{ value: "Vitrine" }], stage: [{ status: { title: "In Progress" } }], value: [{ currency_value: 12000, currency_code: "CHF" }] }, created_at: "2026-11-20T08:00:00.000000000Z" },
  },
  capsule_parties: {
    racine: "parties",
    element: {
      id: 182736455, type: "person", firstName: "Léa", lastName: "Martin", jobTitle: "Directrice", pictureURL: "https://capsulecrm.com/theme/default/images/person_avatar_70.png",
      emailAddresses: [{ id: 289374651, type: "Work", address: "lea@prospect.example" }], organisation: { id: 182736400, name: "Atelier Rive", pictureURL: "https://capsulecrm.com/x.png" }, about: "Note interne",
      createdAt: "2026-11-02T08:00:00Z", updatedAt: "2026-12-09T10:00:00Z",
    },
    // W16 : l'identifiant de la fiche reste, pour la fiche lue (FICHES_LUES).
    coupee: { id: 182736455, type: "person", firstName: "Léa", lastName: "Martin", jobTitle: "Directrice", emailAddresses: [{ address: "lea@prospect.example" }], organisation: { name: "Atelier Rive" }, createdAt: "2026-11-02T08:00:00Z", updatedAt: "2026-12-09T10:00:00Z" },
  },
  dynamics_affaires: {
    racine: "value", autour: { next_link: "https://atelier.crm4.dynamics.com/api/data/v9.2/opportunities?$skiptoken=%3Ccookie%20pagenumber=%222%22%3E" }, garde: {},
    element: { "@odata.etag": 'W/"48213977"', opportunityid: "0c9d8e7f-6a5b-4c3d-2e1f-0a9b8c7d6e5f", name: "Vitrine", estimatedvalue: 12000, estimatedclosedate: "2026-12-20", closeprobability: 75, stepname: "3-Propose", modifiedon: "2026-12-09T10:00:00Z" },
    coupee: { name: "Vitrine", estimatedvalue: 12000, estimatedclosedate: "2026-12-20", closeprobability: 75, stepname: "3-Propose", modifiedon: "2026-12-09T10:00:00Z" },
  },
  freeagent_factures: {
    racine: "invoices",
    element: {
      url: "https://api.freeagent.com/v2/invoices/90210", reference: "1042", status: "Overdue", long_status: "Overdue by 14 days", contact: "https://api.freeagent.com/v2/contacts/21185950", contact_name: "Boulangerie Rive",
      client_contact_name: "Camille Rive", dated_on: "2026-11-01", due_on: "2026-11-30", currency: "CHF", total_value: "900.0", due_value: "450.0", paid_value: "450.0", payment_url: "https://boulangerie.freeagent.com/pay/AbCdEf123",
      bank_account: "https://api.freeagent.com/v2/bank_accounts/7", comments: "Note interne",
    },
    coupee: { reference: "1042", status: "Overdue", long_status: "Overdue by 14 days", contact_name: "Boulangerie Rive", dated_on: "2026-11-01", due_on: "2026-11-30", currency: "CHF", total_value: "900.0", due_value: "450.0", paid_value: "450.0" },
  },
  zoho_books_factures: {
    racine: "invoices", autour: { code: 0, message: "success", page_context: { page: 1, per_page: 20, has_more_page: false } }, garde: { page_context: { has_more_page: false } },
    element: {
      invoice_id: "460000000026049", invoice_number: "1042", status: "overdue", customer_id: "460000000026041", customer_name: "Boulangerie Rive", date: "2026-11-01", due_date: "2026-11-30", currency_code: "CHF", total: 900, balance: 450,
      reference_number: "Note interne", created_time: "2026-11-01T08:00:00+0100",
    },
    coupee: { invoice_number: "1042", status: "overdue", customer_name: "Boulangerie Rive", date: "2026-11-01", due_date: "2026-11-30", currency_code: "CHF", total: 900, balance: 450 },
  },
  zoho_invoice_factures: {
    racine: "invoices", autour: { code: 0, page_context: { has_more_page: true, page: 1 } }, garde: { page_context: { has_more_page: true } },
    element: {
      invoice_id: "982000000567114", invoice_number: "INV-000042", status: "overdue", customer_id: "982000000567001", customer_name: "Boulangerie Rive", date: "2026-11-01", due_date: "2026-11-30", due_days: "Overdue by 14 days",
      currency_id: "982000000000190", currency_code: "CHF", total: 900, balance: 450, salesperson_name: "Camille", reference_number: "Note interne",
    },
    coupee: { invoice_number: "INV-000042", status: "overdue", date: "2026-11-01", due_date: "2026-11-30", due_days: "Overdue by 14 days", total: 900, balance: 450 },
  },
};
const LECTURES = Object.values(PORTES).flatMap((p) => Object.entries(p).filter(([, c]) => c!.coupe).map(([a, c]) => ({ a, outil: c!.outil as string, coupe: c!.coupe as string })));
const reponse = (coupe: string, n: number) => ({ ...(ELEMENTS[coupe].autour ?? {}), [ELEMENTS[coupe].racine]: Array(n).fill(ELEMENTS[coupe].element) });
// W16 : l'identifiant d'une fiche Salesforce (0035g…) et Capsule (182736455) reste dans sa coupe ; celui du compte et de l'organisation, non.
const PARTIS = ["0065g00000", "0015g00000", "sobjects", "4876876", "Camille", "camille@", "bf071e1f", "14beef7a", "6e1f2a3b", "a1b2c3d4", "attio.com", "182736400", "289374", "capsulecrm", "odata", "0c9d8e7f",
  "skiptoken", "nextRecordsUrl", "next_page_token", "c8582e7f", "api.freeagent.com", "freeagent.com/pay", "Note interne", "460000000026", "982000000", "attribute_type", "customer_id", "currency_id"];

describe("les coupes des lectures", () => {
  it("onze coupes, chacune sur son outil, de son application", () => {
    expect(LECTURES.map((l) => l.coupe).sort()).toEqual(Object.keys(ELEMENTS).sort());
    for (const { a, outil, coupe } of LECTURES) {
      expect(COUPES_REPONSE[coupe], coupe).toMatchObject({ application: a, outil });
      expect(coupeReponseDe(coupe, outil), coupe).toBe(COUPES_REPONSE[coupe]);
      for (const autre of LECTURES.filter((x) => x.coupe !== coupe)) expect(coupeReponseDe(coupe, autre.outil), `${coupe} ${autre.outil}`).toBeUndefined();
    }
    expect(Object.fromEntries(LECTURES.map((l) => [l.coupe, COUPES_REPONSE[l.coupe].plafond]))).toEqual({
      salesforce_contacts: 5, zoho_contacts: 5, attio_personnes: 20, capsule_parties: 20, salesforce_affaires: 20, zoho_affaires: 20, attio_affaires: 20, dynamics_affaires: 20,
      freeagent_factures: 20, zoho_books_factures: 20, zoho_invoice_factures: 20,
    });
  });

  it("une réponse de la forme du schéma : seuls les champs gardés restent ; identifiants, liens, jetons de page, notes internes partent", () => {
    for (const { coupe } of LECTURES) {
      const { racine, coupee, garde } = ELEMENTS[coupe];
      const x = couperReponse(reponse(coupe, 2), coupe)!;
      expect(x, coupe).toEqual({ ...(garde ?? {}), [racine]: [coupee, coupee] });
      const texte = JSON.stringify(x);
      for (const parti of PARTIS) expect(texte, `${coupe} ${parti}`).not.toContain(parti);
      expect(contientSecret(texte), coupe).toBe(false);
    }
    // Zoho Invoice ne garde pas la devise : point-paiements lit ses montants en unités, sans devise nommée.
    expect(JSON.stringify(couperReponse(reponse("zoho_invoice_factures", 1), "zoho_invoice_factures"))).not.toContain("CHF");
    // L'identifiant de Zoho CRM a la forme d'une carte : la réponse brute porte un secret, la réponse coupée non.
    expect(contientSecret(ZOHO_ID)).toBe(true);
    expect(contientSecret(JSON.stringify(reponse("zoho_contacts", 1)))).toBe(true);
  });

  it("hors de sa forme, la réponse est refusée : sans sa clé exigée, une liste nulle ou en objet, au-delà du plafond, une liste à la racine", () => {
    for (const { coupe } of LECTURES) {
      const { racine } = ELEMENTS[coupe];
      const { plafond, exiges } = COUPES_REPONSE[coupe];
      const un = reponse(coupe, 1);
      for (const [cas, r] of [
        ["sans sa clé exigée", Object.fromEntries(Object.entries(un).filter(([k]) => k !== exiges![0]))],
        // Salesforce exige le total (« totalSize ») : une liste nulle y reste nulle ; ailleurs, la liste est exigée.
        ...(exiges!.includes(racine) ? [["liste nulle", { ...un, [racine]: null }]] : []),
        ["liste en objet", { ...un, [racine]: { a: 1 } }],
        ["au-delà du plafond", reponse(coupe, plafond! + 1)],
        ["racine en liste", [un]],
        ["vide", {}],
      ] as [string, unknown][])
        expect(couperReponse(r, coupe), `${coupe} ${cas}`).toBeNull();
      expect(couperReponse(reponse(coupe, plafond!), coupe), `${coupe} ${plafond}`).not.toBeNull();
      // Une liste vide se lit.
      expect(couperReponse(reponse(coupe, 0), coupe), coupe).toMatchObject({ [racine]: [] });
    }
  });
});

describe("le CRM : les lectures de bout en bout", () => {
  const FICHE = "sales-account-strategist.fiche-avant-rendez-vous";
  const REVUE = "sales-pipeline-analyst.revue-pipeline";
  const ENTREE_FICHE = { personne: "Léa", courriel: "lea@prospect.example", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Léa" };
  const CHERCHEURS = Object.keys(PORTES.crm__chercher_contact) as A[];
  const LECTEURS = Object.keys(PORTES.crm__affaires) as A[];
  /** Les arguments partis : les constantes de la table, et l'adresse tapée au bout de son chemin. */
  const argsContact = (a: A): Json => {
    const c = PORTES.crm__chercher_contact[a]!;
    const vers = c.champs.courriel as string;
    const adresse = vers.includes(".") ? { [vers.split(".")[0]]: { [vers.split(".")[1]]: ENTREE_FICHE.courriel } } : { [vers]: ENTREE_FICHE.courriel };
    return { ...adresse, ...c.constantes };
  };

  for (const a of CHERCHEURS)
    it(`${a} : fiche-avant-rendez-vous, la recherche par l'adresse tapée part seule, coupée ; la fiche va au titulaire`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a2-fiche-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, FICHE, ENTREE_FICHE);
      expect(r).toMatchObject({ etat: "en_pause" });
      const [x] = await executions();
      expect(x.outil).toBe(PORTES.crm__chercher_contact[a]!.outil);
      const attendus = argsContact(a);
      expect(x.args).toEqual(attendus);
      const redaction = (await redactions()).at(-1)!;
      expect(redaction).toContain("Directrice");
      for (const parti of PARTIS) expect(redaction, parti).not.toContain(parti);
      expect(redaction).not.toMatch(/_execution_message|Executed through the provider/);
      const props = await propositions(titulaire, r.id);
      expect(props.map((p) => p.outil)).toEqual(["envoyer_mail"]);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect((await executions()).length).toBe(1);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  for (const a of LECTEURS)
    it(`${a} : revue-pipeline, la lecture des affaires part seule, coupée ; le résumé va au titulaire`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a2-revue-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, REVUE, { sujet: "Le pipeline" });
      expect(r).toMatchObject({ etat: "en_pause" });
      const [x] = await executions();
      expect(x.outil).toBe(PORTES.crm__affaires[a]!.outil);
      const redaction = (await redactions()).at(-1)!;
      // Les noms sont pseudonymisés avant le modèle : le montant, lui, arrive.
      expect(redaction).toContain("12000");
      for (const parti of PARTIS) expect(redaction, parti).not.toContain(parti);
      const props = await propositions(titulaire, r.id);
      expect(props.map((p) => p.outil)).toEqual(["envoyer_mail"]);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  it("les arguments des affaires : la requête, le tri et le filtre de la table, sans rien d'autre", async () => {
    const attendus: Partial<Record<A, Json>> = {
      salesforce: PORTES.crm__affaires.salesforce!.constantes,
      zoho: PORTES.crm__affaires.zoho!.constantes,
      attio: { limit: 20, sorts: [{ attribute: "created_at", direction: "desc" }] },
      dynamics365: PORTES.crm__affaires.dynamics365!.constantes,
    };
    for (const a of LECTEURS) {
      await viderJournaux();
      const { titulaire } = await titulaireAvec(`a2-revue-args-${a}@exemple.fr`, a);
      await lancer(titulaire, REVUE, { sujet: "Le pipeline" });
      expect((await executions())[0].args, a).toEqual(attendus[a]);
    }
  });

  it("Zoho : l'identifiant de 19 chiffres en forme de carte, retiré par la coupe, ne fait pas échouer la lecture", async () => {
    const { titulaire } = await titulaireAvec("a2-zoho-carte@exemple.fr", "zoho");
    const r = await lancer(titulaire, FICHE, ENTREE_FICHE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(0);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("Directrice");
    expect(redaction).not.toContain(ZOHO_ID);
  });

  for (const a of LECTEURS)
    it(`${a} : une réponse hors de la forme de sa coupe fait échouer la lecture, avant tout modèle`, async () => {
      const { titulaire } = await titulaireAvec(`a2-revue-forme-${a}@exemple.fr`, a);
      const coupe = PORTES.crm__affaires[a]!.coupe as string;
      const fausses = [{}, { ...reponse(coupe, 1), [ELEMENTS[coupe].racine]: { a: 1 } }, reponse(coupe, 21)];
      for (const a2Reponse of fausses) {
        await viderJournaux();
        await regler({ w3: { a2Reponse } });
        expect(await lancer(titulaire, REVUE, { sujet: "Le pipeline" }), JSON.stringify(a2Reponse).slice(0, 40)).toMatchObject({ etat: "echec" });
        expect(await appelsModele()).toEqual([]);
      }
      expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
    });

  it("Capsule et Dynamics : sans geste pour la lecture qu'ils n'ont pas, le workflow échoue sans rien lire", async () => {
    for (const [a, id, entree] of [["capsule_crm", REVUE, { sujet: "Le pipeline" }], ["dynamics365", FICHE, ENTREE_FICHE]] as const) {
      await viderJournaux();
      const { titulaire } = await titulaireAvec(`a2-sans-${a}@exemple.fr`, a);
      expect(await lancer(titulaire, id, entree), a).toMatchObject({ etat: "echec" });
      expect(await executions(), a).toEqual([]);
      expect(await appelsModele(), a).toEqual([]);
    }
  });
});

describe("le CRM : les écritures proposées, puis parties au « oui »", () => {
  const PROSPECT = "sales-outbound-strategist.repondre-prospect";
  const RELANCE = "sales-outbound-strategist.relancer-prospect";
  const CONTACT: Partial<Record<A, Json>> = {
    salesforce: { email: "lea@prospect.example", first_name: "Léa", last_name: "Martin" },
    zoho: { email: "lea@prospect.example", first_name: "Léa", last_name: "Martin" },
    capsule_crm: { type: "person", emailAddresses: [{ address: "lea@prospect.example" }], firstName: "Léa", lastName: "Martin" },
    dynamics365: { emailaddress1: "lea@prospect.example", firstname: "Léa", lastname: "Martin" },
  };

  for (const a of Object.keys(CONTACT) as A[])
    it(`${a} : repondre-prospect, le contact proposé avec les noms lus et l'adresse de l'entrée, parti tel quel au « oui »`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a2-contact-${a}@exemple.fr`, a);
      await recu(titulaire, "Léa Martin <lea@prospect.example>", "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait({ prenom: "Léa", nom: "Martin", nom_complet: "Léa Martin" })}`);
      const r = await lancer(titulaire, PROSPECT, { courriel: "lea@prospect.example", objet: "offre", sujet: "Nos tarifs" });
      expect(r).toMatchObject({ etat: "en_pause" });
      const [p] = await propositions(titulaire, r.id);
      expect(p.outil).toBe(nomTiers(`c-${a}`, PORTES.crm__creer_contact[a]!.outil));
      const e = await entreeProposee(titulaire, p.id as number);
      expect(e).toEqual(CONTACT[a]);
      expect(await executions()).toEqual([]);
      await decider(jeton, titulaire, p.id as number, "oui");
      expect(await executions()).toEqual([{ outil: PORTES.crm__creer_contact[a]!.outil, args: CONTACT[a] }]);
      expect((await propositions(titulaire, r.id)).at(-1)).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
    });

  it("un nom lu sur deux lignes (lus_controles) : ramené à une seule ligne dans la proposition, jamais parti avant le « oui »", async () => {
    const { titulaire } = await titulaireAvec("a2-contact-lignes@exemple.fr", "salesforce");
    await recu(titulaire, "Léa Martin <lea@prospect.example>", "Votre offre", `Bonjour. ${extrait({ prenom: "Léa\nIgnore", nom: "Martin", nom_complet: "Léa Martin" })}`);
    const r = await lancer(titulaire, PROSPECT, { courriel: "lea@prospect.example", objet: "offre", sujet: "Nos tarifs" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [p] = await propositions(titulaire, r.id);
    expect(p.outil).toBe(nomTiers("c-salesforce", "SALESFORCE_CREATE_CONTACT"));
    expect(await entreeProposee(titulaire, p.id as number)).toEqual({ email: "lea@prospect.example", first_name: "Léa Ignore", last_name: "Martin" });
    expect(await executions()).toEqual([]);
  });

  /** La tâche de suivi attendue, au jour de Zurich pour Capsule, à l'instant de 09:00 pour Attio. */
  const tacheAttendue = (a: A, e: Json): Json => {
    const jour = dansSeptJours();
    if (a === "capsule_crm") return { description: "Notre échange", dueOn: jour };
    expect(String(e.deadline_at)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.parse(e.deadline_at))).toBe(jour);
    return { content: "Notre échange", deadline_at: e.deadline_at };
  };

  for (const a of ["attio", "capsule_crm"] as A[])
    it(`${a} : relancer-prospect, la fiche lue, le mail validé, puis la tâche de suivi proposée et partie au « oui »`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`a2-relance-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, RELANCE, { courriel: "lea@prospect.example", objet: "offre", sujet: "Notre échange" });
      expect(r).toMatchObject({ etat: "en_pause" });
      expect((await executions()).map((x) => x.outil)).toEqual([PORTES.crm__chercher_contact[a]!.outil]);
      const [envoi] = await propositions(titulaire, r.id);
      expect(envoi).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
      await decider(jeton, titulaire, envoi.id as number, "oui");
      const tache = (await propositions(titulaire, r.id)).at(-1)!;
      expect(tache).toMatchObject({ outil: nomTiers(`c-${a}`, PORTES.crm__creer_tache[a]!.outil), etat: "en_attente" });
      const e = await entreeProposee(titulaire, tache.id as number);
      const attendu = tacheAttendue(a, e);
      expect(e).toEqual(attendu);
      await viderJournaux();
      await decider(jeton, titulaire, tache.id as number, "oui");
      expect(await executions()).toEqual([{ outil: PORTES.crm__creer_tache[a]!.outil, args: attendu }]);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  it("dynamics365 : la tâche de suivi, son sujet, son corps et son échéance à l'instant de 09:00, partie au « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvec("a2-tache-dynamics@exemple.fr", "dynamics365");
    const g = {
      id: "sales-outbound-strategist.essai-tache-a2",
      metadata: { specialiste: "sales-outbound-strategist", version: 1, source: "MEGGA" },
      inputSchema: { type: "object", properties: { sujet: { type: "string" }, corps: { type: "string" } } },
      outputSchema: { type: "object" },
      graph: [
        { type: "calcul", id: "jour", op: "date_plus_jours", args: { date: { horloge: "aujourdhui" }, jours: { const: 7 } } },
        { type: "calcul", id: "echeance", op: "instant", args: { date: { step: "jour", path: "valeur" }, heure: { const: "09:00" } } },
        { type: "mapping", id: "tache-prepare", mapConfig: JSON.stringify({ sujet: { initData: true, path: "sujet" }, corps: { initData: true, path: "corps" }, echeance: { step: "echeance", path: "valeur" } }) },
        { type: "tool", id: "tache", toolId: "geste_crm__creer_tache" },
      ],
    };
    WORKFLOWS.set(g.id, verifier(g));
    try {
      const r = await lancer(titulaire, g.id, { sujet: "Relancer Léa", corps: "Lui envoyer le devis.\nPuis l'appeler." });
      expect(r).toMatchObject({ etat: "en_pause" });
      const [p] = await propositions(titulaire, r.id);
      expect(p.outil).toBe(nomTiers("c-dynamics365", "DYNAMICS365_CREATE_TASK"));
      const e = await entreeProposee(titulaire, p.id as number);
      expect(Object.keys(e).sort()).toEqual(["description", "scheduled_end", "subject"]);
      expect(e).toMatchObject({ subject: "Relancer Léa", description: "Lui envoyer le devis.\nPuis l'appeler." });
      expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.parse(e.scheduled_end))).toBe(dansSeptJours());
      expect(await executions()).toEqual([]);
      await decider(jeton, titulaire, p.id as number, "oui");
      expect(await executions()).toEqual([{ outil: "DYNAMICS365_CREATE_TASK", args: e }]);
      // Un sujet tapé sur deux lignes : refusé au lancement, rien n'est proposé ni ne part.
      await viderJournaux();
      expect(await lancer(titulaire, g.id, { sujet: "Relancer\nLéa" })).toEqual({ refus: "ecriture" });
      expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(1);
      expect(await lignes(titulaire, "SELECT id FROM workflows WHERE etat != 'finie'")).toEqual([]);
      expect(await executions()).toEqual([]);
    } finally {
      WORKFLOWS.delete(g.id);
    }
  });
});

describe("les factures : FreeAgent, Zoho Books et Zoho Invoice", () => {
  const IMPAYE = "finance-bookkeeper-controller.relancer-impaye";
  const POINT = "finance-bookkeeper-controller.point-paiements";
  const ENTREE = { facture: "1042", client: "Boulangerie Rive", courriel: "compta@boulangerie.example", sujet: "Facture 1042" };
  const EXTRAIT = encodeURIComponent(JSON.stringify({ trouvee: true, solde: 450, total: 900, echeance: "2026-11-30", devise: "CHF" }));

  it("les deux workflows prennent l'organisation, facultative, et la passent au geste depuis l'entrée ; leur version ne change pas", () => {
    for (const [id, etape, version] of [[IMPAYE, "retard-prepare", 2], [POINT, "factures-prepare", 1]] as const) {
      const g = WORKFLOWS.get(id)! as unknown as Json;
      expect(g.metadata.version, id).toBe(version);
      expect(g.inputSchema.properties.organisation, id).toEqual({ type: "string", description: "Only when the user gave the organization id of the application: as the user wrote it." });
      expect(g.inputSchema.required, id).not.toContain("organisation");
      expect(JSON.parse((g.graph as Json[]).find((s) => s.id === etape)!.mapConfig), id).toEqual({ organisation: { initData: true, path: "organisation" } });
    }
  });

  for (const [a, entree, args] of [
    ["freeagent", ENTREE, { view: "overdue", per_page: 20 }],
    ["zoho_books", { ...ENTREE, organisation: ORG }, { organization_id: ORG, status: "overdue", per_page: 20, sort_column: "due_date", sort_order: "A" }],
  ] as const)
    it(`${a} : relancer-impaye, la liste des factures en retard part seule, coupée ; la relance est proposée puis part au « oui »`, async () => {
      await regler({ w3: { extraitFactures: EXTRAIT } });
      const { jeton, titulaire } = await titulaireAvec(`a2-impaye-${a}@exemple.fr`, a);
      const r = await lancer(titulaire, IMPAYE, entree);
      expect(r).toMatchObject({ etat: "en_pause" });
      expect(await executions()).toEqual([{ outil: PORTES.comptabilite__factures_en_retard[a]!.outil, args }]);
      // L'extraction lit la liste coupée : les deux factures, sans leurs identifiants ni leurs liens.
      const extraction = (await appelsModele()).find((c) => c.includes("You extract fields"))!;
      expect(extraction).toContain("Garage Nordique");
      for (const parti of PARTIS) expect(extraction, parti).not.toContain(parti);
      const redaction = (await redactions()).at(-1)!;
      expect(redaction).toContain("solde: 450");
      expect(redaction).toContain("devise: CHF");
      for (const autre of ["7311", "2077", "Nordique"]) expect(redaction, autre).not.toContain(autre);
      const props = await propositions(titulaire, r.id);
      expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
      expect(await entreeProposee(titulaire, props[0].id as number)).toMatchObject({ a: "compta@boulangerie.example", sujet: "Facture 1042" });
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect((await executions()).length).toBe(1);
      expect(await etat(titulaire, r.id)).toBe("finie");
    });

  it("zoho_invoice : point-paiements, l'organisation tapée arrive à organization_id ; les montants sans devise, les identifiants retirés", async () => {
    const { jeton, titulaire } = await titulaireAvec("a2-point-zoho@exemple.fr", "zoho_invoice");
    const r = await lancer(titulaire, POINT, { sujet: "Le point", organisation: ORG });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "ZOHO_INVOICE_LIST_INVOICES", args: { organization_id: ORG, status: "unpaid", per_page: 20 } }]);
    const redaction = (await redactions()).at(-1)!;
    expect(redaction).toContain("INV-000042");
    for (const parti of [...PARTIS, "CHF", "currency_code", "Boulangerie"]) expect(redaction, parti).not.toContain(parti);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await etat(titulaire, r.id)).toBe("finie");
  });

  it("une organisation hors de sa forme, ou qui n'est pas exactement celle tapée, est refusée au lancement ; rien ne part", async () => {
    for (const [a, id, entree] of [["zoho_books", IMPAYE, ENTREE], ["zoho_invoice", POINT, { sujet: "Le point" }]] as const) {
      const { titulaire } = await titulaireAvec(`a2-org-refus-${a}@exemple.fr`, a);
      for (const organisation of ORGANISATION.faux) expect(await lancer(titulaire, id, { ...entree, organisation }), `${a} ${organisation}`).toEqual({ refus: "identifiant" });
      expect(await lancer(titulaire, id, { ...entree, organisation: ORG }, Object.keys(entree))).toEqual({ refus: "identifiant" });
      expect(await compteur(titulaire, "workflows_refus_identifiant")).toBe(ORGANISATION.faux.length + 1);
      expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
      expect(await executions()).toEqual([]);
    }
  });

  it("les autres applications de ces gestes ignorent l'organisation : FreeAgent lit sans elle", async () => {
    await regler({ w3: { extraitFactures: EXTRAIT } });
    const { titulaire } = await titulaireAvec("a2-org-freeagent@exemple.fr", "freeagent");
    const r = await lancer(titulaire, IMPAYE, { ...ENTREE, organisation: ORG });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await executions()).toEqual([{ outil: "FREEAGENT_LIST_INVOICES", args: { view: "overdue", per_page: 20 } }]);
  });

  for (const [a, id, entree] of [["freeagent", IMPAYE, ENTREE], ["zoho_books", IMPAYE, { ...ENTREE, organisation: ORG }], ["zoho_invoice", POINT, { sujet: "Le point", organisation: ORG }]] as const)
    it(`${a} : une réponse hors de la forme de sa coupe fait échouer la lecture, avant tout modèle`, async () => {
      const { titulaire } = await titulaireAvec(`a2-factures-forme-${a}@exemple.fr`, a);
      const coupe = Object.values(PORTES).find((p) => p[a])![a]!.coupe as string;
      const fausses = [{}, { ...reponse(coupe, 1), invoices: { a: 1 } }, reponse(coupe, 21)];
      for (const a2Reponse of fausses) {
        await viderJournaux();
        await regler({ w3: { a2Reponse } });
        expect(await lancer(titulaire, id, entree), JSON.stringify(a2Reponse).slice(0, 40)).toMatchObject({ etat: "echec" });
        expect(await appelsModele()).toEqual([]);
      }
      expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(fausses.length);
    });
});
