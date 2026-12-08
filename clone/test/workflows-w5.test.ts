// Les workflows des spécialistes, sous-lot W5 : sept points (forme F4) sur les applications du premier lot et trois nouvelles
// (Stripe, Google Analytics, Mailchimp, Linear). Chaque point lit avec des constantes de la table (des périodes relatives,
// jamais une date calculée), résume, et envoie le résumé au titulaire ; lancé par lui seul. Le rapport Analytics est une
// lecture déclarée par MEGGA (LECTURES_DECLAREES), et sa propriété est lue du compte connecté (IDENTITES). Les applications
// sont celles du faux fournisseur (test/faux-modeles.js), sous les noms et versions relevés le 08.12.2026 : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { GESTES, GestesInvalides, IDENTITES, LECTURES_DECLAREES, lectureDeclaree, lecturesDeclareesValides, lireGestes } from "../commun/gestes";
import { besoinDuTitulaire, copieDuClone, PARTAGES, reserveAuTitulaire, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { contientSecret } from "../src/titulaire/secrets";
import { genreTiers } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const regler = (d: Json) => env.FAUX.fetch("https://x/__composio", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: parLeTitulaire ? Object.keys(entree as Json) : [] })) as Promise<Json>;
/** Les exécutions d'outils parties chez le faux fournisseur : l'outil et ses arguments. */
const executions = async () =>
  (await journal())
    .filter((x) => x.hote === "composio.example" && x.chemin.includes("/tools/execute/"))
    .map((x) => ({ outil: x.chemin.split("/").at(-1)!, args: (JSON.parse(x.corps).arguments ?? {}) as Json }));
/** Les consignes envoyées à l'agent de rédaction. */
const consignes = async () => (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => x.corps);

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
  const retour = await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" });
  expect(retour.statut, slug).toBe(201);
  await viderJournaux();
}
async function titulaireAvec(courriel: string, ...slugs: string[]) {
  const t = await inscrire(courriel);
  for (const s of slugs) await brancher(t.jeton, s);
  return t;
}

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

/** Les sept points, leur application, et ce que leurs lectures doivent faire partir. */
const POINTS: { nom: string; specialiste: string; slug: string; lectures: { outil: string; args: Json }[]; lu: string }[] = [
  {
    nom: "point-paiements",
    specialiste: "finance-bookkeeper-controller",
    slug: "stripe",
    lectures: [
      { outil: "STRIPE_RETRIEVE_BALANCE", args: {} },
      { outil: "STRIPE_LIST_BALANCE_TRANSACTIONS", args: { limit: 100 } },
      { outil: "STRIPE_LIST_INVOICES", args: { status: "open", limit: 100 } },
    ],
    lu: "F-0042",
  },
  {
    nom: "point-mensuel",
    specialiste: "finance-bookkeeper-controller",
    slug: "quickbooks",
    lectures: [
      { outil: "QUICKBOOKS_GET_PROFIT_AND_LOSS_REPORT", args: { summarize_column_by: "Month" } },
      { outil: "QUICKBOOKS_GET_AGED_RECEIVABLES_REPORT", args: { date_macro: "Today" } },
    ],
    lu: "18450.00",
  },
  {
    nom: "revue-pipeline",
    specialiste: "sales-pipeline-analyst",
    slug: "hubspot",
    lectures: [
      { outil: "HUBSPOT_LIST_DEALS", args: { limit: 100, properties: ["dealname", "amount", "dealstage", "closedate", "pipeline", "hs_lastmodifieddate"] } },
      { outil: "HUBSPOT_RETRIEVE_PIPELINE_STAGES", args: { objectType: "deals", pipelineId: "default" } },
    ],
    lu: "Atelier Rive",
  },
  {
    nom: "synthese-demandes",
    specialiste: "customer-success-manager",
    slug: "zendesk",
    lectures: [{ outil: "ZENDESK_SEARCH_ZENDESK", args: { query: "type:ticket created>7days", per_page: 100, sort_by: "created_at" } }],
    lu: "Livraison en retard",
  },
  {
    nom: "tableau-visites-semaine",
    specialiste: "support-analytics-reporter",
    slug: "google_analytics",
    lectures: [
      { outil: "GOOGLE_ANALYTICS_LIST_ACCOUNT_SUMMARIES", args: {} },
      {
        outil: "GOOGLE_ANALYTICS_RUN_REPORT",
        args: {
          property: "properties/123456",
          dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }, { name: "keyEvents" }],
          dimensions: [{ name: "sessionDefaultChannelGroup" }],
        },
      },
    ],
    lu: "Organic Search",
  },
  {
    nom: "resultats-campagnes",
    specialiste: "marketing-email-strategist",
    slug: "mailchimp",
    lectures: [{ outil: "MAILCHIMP_LIST_CAMPAIGN_REPORTS", args: { count: 5, exclude_fields: ["reports._links"] } }],
    lu: "Lettre de décembre",
  },
  {
    nom: "point-avancement",
    specialiste: "project-manager-senior",
    slug: "linear",
    lectures: [{ outil: "LINEAR_LIST_LINEAR_ISSUES", args: { first: 100, include_transitions: false } }],
    lu: "Refaire la vitrine",
  },
];

describe("la table et les workflows de W5 : relus au chargement", () => {
  it("les onze lectures livrées passent, chacune « lire », à sa version relevée, sans champ d'entrée", () => {
    const g = lireGestes(table);
    const noms = [
      "facturation_paiement__solde", "facturation_paiement__mouvements", "facturation_paiement__factures_ouvertes", "comptabilite__compte_resultat",
      "comptabilite__creances", "crm__affaires", "crm__etapes_pipeline", "support_client__demandes_semaine", "analytique__rapport_semaine",
      "emailing__rapports_campagnes", "gestion_projet__tickets",
    ];
    for (const n of noms) {
      const x = g.get(n)!;
      expect(x, n).toBeDefined();
      expect(x.genre, n).toBe("lire");
      expect(Object.keys(x.entree.properties), n).toEqual([]);
      for (const c of Object.values(x.applications)) {
        expect(c.version, n).toMatch(/^\d{8}_\d{2}$/);
        expect(c.champs, n).toEqual({});
      }
    }
    expect(g.get("analytique__rapport_semaine")!.applications.google_analytics.identite).toEqual({ property: "google_analytics_propriete" });
    // Aucune lecture des intentions de paiement (elles portent un secret de paiement), ni des charges ou des litiges.
    expect(JSON.stringify(table)).not.toMatch(/PAYMENT_INTENT|STRIPE_LIST_CHARGES|STRIPE_SEARCH_CHARGES|DISPUTES|SEARCH_CONSOLE/);
    // Aucune date calculée : des périodes relatives écrites par MEGGA.
    expect(JSON.stringify(table)).not.toMatch(/horloge|\d{4}-\d{2}-\d{2}/);
  });

  it("les sept points, recopiés sous leurs spécialistes ; réservés au titulaire, sans besoin de lui en route", () => {
    for (const p of POINTS) {
      const x = (PARTAGES as Json[]).find((y) => y.nom === p.nom)!;
      expect(x, p.nom).toBeDefined();
      expect(x.specialistes[0], p.nom).toBe(p.specialiste);
      for (const s of x.specialistes as string[]) {
        const g = WORKFLOWS.get(`${s}.${p.nom}`)!;
        expect(g, `${s}.${p.nom}`).toBeDefined();
        expect(reserveAuTitulaire(g), g.id).toBe(true);
      }
      expect(copieDuClone(WORKFLOWS.get(`${p.specialiste}.${p.nom}`)!)).toBe(true);
    }
  });

  it("les lectures déclarées : l'outil d'un geste « lire » de la table, sinon le clone ne démarre pas", () => {
    expect(LECTURES_DECLAREES).toEqual({ google_analytics: ["GOOGLE_ANALYTICS_RUN_REPORT"] });
    expect(() => lecturesDeclareesValides(GESTES, LECTURES_DECLAREES)).not.toThrow();
    // Un outil qu'aucun geste n'appelle, le même outil sous une autre application, un outil d'un geste « engager ».
    expect(() => lecturesDeclareesValides(GESTES, { google_analytics: ["GOOGLE_ANALYTICS_RUN_REALTIME_REPORT"] })).toThrow(GestesInvalides);
    expect(() => lecturesDeclareesValides(GESTES, { googleads: ["GOOGLE_ANALYTICS_RUN_REPORT"] })).toThrow(GestesInvalides);
    expect(() => lecturesDeclareesValides(GESTES, { hubspot: ["HUBSPOT_CREATE_CONTACT"] })).toThrow(GestesInvalides);
    for (const [a, o] of [["constructor", "GOOGLE_ANALYTICS_RUN_REPORT"], ["__proto__", "x"], ["google_analytics", "constructor"], ["toString", "toString"]])
      expect(lectureDeclaree(a, o), `${a} ${o}`).toBe(false);
  });

  it("la propriété Analytics : prise d'office quand elle est seule ; plusieurs, aucune, une page de plus ou une forme inattendue, rien", () => {
    const v = IDENTITES.google_analytics_propriete.valeur;
    const une = (property: unknown) => ({ accountSummaries: [{ account: "accounts/1", propertySummaries: [{ property }] }] });
    expect(v(une("properties/123456"))).toBe("properties/123456");
    // Un compte sans propriété, à côté de celui qui en a une : elle reste seule.
    expect(v({ accountSummaries: [{ account: "accounts/2" }, ...une("properties/9").accountSummaries] })).toBe("properties/9");
    for (const x of [
      { accountSummaries: [{ propertySummaries: [{ property: "properties/1" }, { property: "properties/2" }] }] },
      { accountSummaries: [...une("properties/1").accountSummaries, ...une("properties/2").accountSummaries] },
      { accountSummaries: [] },
      { accountSummaries: [{ propertySummaries: [] }] },
      { ...une("properties/1"), nextPageToken: "p2" },
      une("properties/1/../x"),
      une("accounts/1"),
      une(123456),
      une("properties/"),
      { accountSummaries: [{ propertySummaries: [{ property: "properties/1" }, { nom: "x" }] }] },
      { accountSummaries: [{ propertySummaries: { property: "properties/1" } }] },
      { accountSummaries: ["properties/1"] },
      { data: une("properties/1") },
      null,
      [],
      "properties/1",
    ])
      expect(v(x), JSON.stringify(x)).toBeNull();
  });
});

describe("le genre du rapport Analytics : une lecture déclarée, au plus étroit", () => {
  const outil = (nom: string, annotations: Json, description = "Run a report on a property.") => ({ nom, description, schema: { type: "object" }, annotations }) as never;
  const serveur = (id: string, x: Json = {}) => ({ id, nom: id, url: `composio:${id}`, composio: true, ...x }) as never;
  it("l'outil nommé, de l'application nommée, « lecture seule » : « lire »", () => {
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), serveur("c-google_analytics"))).toBe("lire");
  });
  it("un outil voisin, la même clé pour une autre application, sans marque ou destructif : « engager »", () => {
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REALTIME_REPORT", { readOnlyHint: true }), serveur("c-google_analytics"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), serveur("c-googleads"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), serveur("c-google_analytics_2"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", {}), serveur("c-google_analytics"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true, destructiveHint: true }), serveur("c-google_analytics"))).toBe("engager");
    // Ni par une application à clé, ni par un serveur du catalogue qui porterait le même nom.
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), { id: "k-google_analytics", nom: "x", url: "x", cle: true } as never)).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), { id: "google_analytics", nom: "x", url: "x" } as never)).toBe("engager");
  });
  it("le plancher passe avant : une description qui paie ou supprime reste « engager »", () => {
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }, "Run a report, then delete the property."), serveur("c-google_analytics"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }, "Run a report and pay the invoice."), serveur("c-google_analytics"))).toBe("engager");
  });
  it("une clé du prototype ne lève rien et ne classe rien", () => {
    for (const id of ["c-constructor", "c-__proto__", "c-toString", "c-hasOwnProperty"])
      expect(() => genreTiers(outil("constructor", { readOnlyHint: true }), serveur(id)), id).not.toThrow();
    expect(genreTiers(outil("constructor", { readOnlyHint: true }), serveur("c-constructor"))).toBe("engager");
    expect(genreTiers(outil("GOOGLE_ANALYTICS_RUN_REPORT", { readOnlyHint: true }), serveur("c-constructor"))).toBe("engager");
  });
});

describe("les sept points dans l'interprète", () => {
  for (const p of POINTS)
    it(`${p.nom} : lancé par le titulaire, les lectures de la table partent seules ; le résumé va au titulaire`, async () => {
      const { jeton, titulaire } = await titulaireAvec(`w5-${p.slug}@exemple.fr`, p.slug);
      const r = await lancer(titulaire, `${p.specialiste}.${p.nom}`, { sujet: "Le point" });
      const faites = await executions();
      expect(faites.map((x) => x.outil)).toEqual(p.lectures.map((x) => x.outil));
      for (const [i, l] of p.lectures.entries()) expect(faites[i].args, l.outil).toEqual(l.args);
      const consigne = (await consignes()).at(-1)!;
      expect(consigne).toContain(p.lu);
      expect(consigne).not.toMatch(/composio_execution_message|Executed through the provider/);
      const props = await propositions(titulaire, r.id);
      expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
      expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe(`w5-${p.slug}@exemple.fr`);
      await decider(jeton, titulaire, props[0].id as number, "oui");
      expect((await executions()).length).toBe(p.lectures.length);
      expect((await etat(titulaire, r.id)).etat).toBe("finie");
    });
});

describe("les bornes des sept points", () => {
  /** Valider ce qui attend avant le mail (une lecture proposée), jusqu'au mail. */
  async function jusquAuMail(jeton: string, titulaire: string, id: string) {
    for (let i = 0; i < 6; i++) {
      const p = (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
      if (p.length === 0 || p[0].outil === "envoyer_mail") return p[0];
      await decider(jeton, titulaire, p[0].id as number, "oui");
    }
    throw new Error("le mail n'arrive pas");
  }

  it("un client_secret dans une facture lue n'atteint ni la consigne ni le mail", async () => {
    await regler({ w3: { secretFacture: true } });
    const { jeton, titulaire } = await titulaireAvec("w5-secret@exemple.fr", "stripe");
    const r = await lancer(titulaire, "finance-bookkeeper-controller.point-paiements", { sujet: "Le point" });
    const mail = await jusquAuMail(jeton, titulaire, r.id);
    expect((await executions()).map((x) => x.outil)).toContain("STRIPE_LIST_INVOICES");
    for (const c of await consignes()) expect(c).not.toMatch(/_secret_|client_secret/);
    if (mail) expect(JSON.stringify(await entreeProposee(titulaire, mail.id as number))).not.toMatch(/_secret_|client_secret/);
  });

  it("plusieurs propriétés Analytics : arrêt motivé « identite », aucun rapport lu, rien ne part", async () => {
    await regler({
      w3: {
        proprietes: [
          { account: "accounts/1", propertySummaries: [{ property: "properties/123456" }, { property: "properties/654321" }] },
        ],
      },
    });
    const { titulaire } = await titulaireAvec("w5-ga-deux@exemple.fr", "google_analytics");
    const r = await lancer(titulaire, "support-analytics-reporter.tableau-visites-semaine", { sujet: "Le point" });
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect((await executions()).map((x) => x.outil)).toEqual(["GOOGLE_ANALYTICS_LIST_ACCOUNT_SUMMARIES"]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await lignes(titulaire, "SELECT nom, valeur FROM compteurs WHERE nom LIKE 'workflows_echecs_%'")).toEqual([{ nom: "workflows_echecs_identite", valeur: 1 }]);
  });

  it("aucune routine ne se voit offrir un des sept points, ni ne le lance ; le titulaire les voit", async () => {
    const noms = POINTS.map((p) => `${p.specialiste}.${p.nom}`);
    const { titulaire } = await inscrire("w5-routine@exemple.fr");
    const droits = { outils: [], applications: POINTS.map((p) => p.slug), lecture: false };
    const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
    const routine = { origine: "mission", cause: { genre: "routine" }, gamme: "standard", cout: 0, systeme: "", outils: [], nouveaux: [], id: crypto.randomUUID() };
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const offerts = [
        ...enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        ...POINTS.flatMap((p) => enumDe(workflows.lanceur(v, p.specialiste, droits, { sansLeTitulaire: true }))),
      ];
      const actions = [];
      for (const n of noms)
        actions.push(...(await workflows.lanceur(v)!.executer(
          { type: "outil", id: "x", nom: "lancer_workflow", entree: { workflow: n, entree: { sujet: "Le point" } } }, routine as never, { aLu: false, aLuTiers: false } as never, undefined, 1,
        )).actions);
      return { offerts, titulaire: enumDe(workflows.lanceur(v)), actions };
    });
    expect(r.offerts.filter((x) => noms.includes(x))).toEqual([]);
    for (const n of noms) expect(r.titulaire, n).toContain(n);
    expect(r.actions).toEqual(noms.map(() => ({ outil: "lancer_workflow", decision: "refuser", raison: "titulaire" })));
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
    expect(await executions()).toEqual([]);
  });

  it("la défense de l'interprète, par un appel direct sans le titulaire, l'application branchée : aucune lecture ne part seule", async () => {
    const { titulaire } = await titulaireAvec("w5-direct@exemple.fr", "stripe");
    const r = await lancer(titulaire, "finance-bookkeeper-controller.point-paiements", { sujet: "Le point" }, false);
    expect(await executions()).toEqual([]);
    expect(await etat(titulaire, r.id)).toEqual({ etat: "en_pause", etape: 1, attend: 1 });
    expect(await propositions(titulaire, r.id)).toEqual([{ id: 1, outil: "t_c-stripe__STRIPE_RETRIEVE_BALANCE", motif: "routine", etat: "en_attente" }]);
  });
});
