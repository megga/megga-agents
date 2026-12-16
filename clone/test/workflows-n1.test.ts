// Le lot N1 du plan 29 : des gestes de lecture déjà écrits portés vers des applications à clé déjà intégrées (Brevo,
// MailerLite, Close, folk, Invoice Ninja, Odoo), chacun avec sa coupe fermée de la réponse, faite par le relais sur la voie à
// clé ; et la date « hier » qu'une lecture d'Odoo fait poser par MEGGA. Aucun workflow n'est réécrit : chaque geste est
// appelé par un workflow de sa famille. Les éditeurs sont les faux de test/faux-modeles.js, sous des clés d'essai.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { COUPES_REPONSE, coupeReponseCle, coupeReponseDe } from "../commun/coupes";
import { DATES_DE_MEGGA, dateDeMegga, GESTES, GestesInvalides, LECTURES_DECLAREES_CLE, lireGeste } from "../commun/gestes";
import { PARTAGES } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appeler } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";
import { commeLInstance } from "./coupe-comme-instance";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const episodes = (titulaire: string, id: string) => lignes(titulaire, "SELECT genre, resultat FROM episodes WHERE tache = ? ORDER BY id", id);
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: Json) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
/** Tous les appels aux modèles : rédactions et extractions. */
const appelsModeles = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
const vers = async (hote: string) => (await journal()).filter((x) => x.hote === hote);
/** Ce que `f` ajoute à un compteur du titulaire. */
const ecart = async (titulaire: string, nom: string, f: () => Promise<unknown>) => {
  const avant = await compteur(titulaire, nom);
  await f();
  return (await compteur(titulaire, nom)) - avant;
};

const ODOO = { base_url: "https://odoo.exemple.ch", database: "essai_sa", username: "ada@exemple.ch", api_key: "CleEssaiOdooA1cafe" };
const CLES: Record<string, Json> = {
  brevo: { secret_text: "xkeysib-cle-essai-brevo1" },
  mailerlite: { secret_text: "eyJessai.mailerlite.CleEssai1" },
  close: { secret_text: "api_EssaiId1.CleEssaiClose1" },
  folk: { secret_text: "folk_cle-essai-1" },
  invoiceninja: { base_url: "https://factures.exemple-client.ch", access_token: "CleEssaiNinjaA1" },
  odoo: ODOO,
};
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  for (const a of applications) expect((await appel("/applications/cle", t.jeton, { application: a, cle: CLES[a] })).statut, a).toBe(201);
  await viderJournaux();
  return t;
}
const fuseauDe = (titulaire: string) => dans(titulaire, async (m) => (m as unknown as VraiMagasin).config().fuseau);

const FICHE = { personne: "Ada", courriel: "ada@exemple.fr", du: "2026-12-15T00:00:00Z", au: "2026-12-15T23:59:59Z", sujet: "Fiche : Ada" };
const RELANCE = { facture: "FAC/2026/PARTENAIRE_ESSAI_ODOO", client: "Essai SA", courriel: "compta@essai.example", sujet: "Votre facture" };

interface Cas {
  application: string;
  geste: string;
  workflow: string;
  entree: Json;
  coupe: string;
  hote: string;
  /** La lecture partie chez l'éditeur : la vérifie et rend vrai pour celle qui compte. */
  lecture: (x: { methode: string; chemin: string; q: string; corps: string }) => boolean;
  /** Ce que la lecture doit porter : ses arguments, tels qu'ils sont partis. */
  envoi: (x: { methode: string; chemin: string; q: string; corps: string }, titulaire: string) => Promise<void>;
  /** Ce qui reste dans ce que le modèle lit, et ce que la coupe retire. */
  garde: string[];
  retire: string[];
}
const q = (x: { q: string }) => Object.fromEntries(new URLSearchParams(x.q));
const CAS: Cas[] = [
  {
    application: "brevo", geste: "emailing__rapports_campagnes", workflow: "resultats-campagnes", entree: { sujet: "Les campagnes" }, coupe: "brevo_campagnes", hote: "api.brevo.com",
    lecture: (x) => x.methode === "GET" && x.chemin === "/v3/emailCampaigns",
    envoi: async (x) => expect(q(x)).toEqual({ type: "classic", status: "sent", limit: "5", sort: "desc", excludeHtmlContent: "true" }),
    garde: ["CAMPAGNE_ESSAI_BREVO", "Nos nouveautés de décembre", "uniqueViews"], retire: ["sendibt3", "Bonjour</p>", "htmlContent", "trackableViews"],
  },
  {
    application: "mailerlite", geste: "emailing__rapports_campagnes", workflow: "resultats-campagnes", entree: { sujet: "Les campagnes" }, coupe: "mailerlite_campagnes", hote: "connect.mailerlite.com",
    lecture: (x) => x.methode === "GET" && x.chemin === "/api/campaigns",
    envoi: async (x) => expect(q(x)).toMatchObject({ "filter[status]": "sent", limit: "10" }),
    garde: ["CAMPAGNE_ESSAI_MAILERLITE", "Les ateliers de janvier", "unique_opens_count"], retire: ["preview.mailerlite", "mlcdn", "plain_text", "50%"],
  },
  {
    application: "close", geste: "crm__chercher_contact", workflow: "fiche-avant-rendez-vous", entree: FICHE, coupe: "close_contacts", hote: "api.close.com",
    lecture: (x) => x.methode === "POST" && x.chemin === "/api/v1/data/search/",
    envoi: async (x) => {
      const c = JSON.parse(x.corps) as Json;
      expect(c._limit).toBe(5);
      expect(c.query.queries).toContainEqual({ type: "text", value: "ada@exemple.fr", mode: "phrase" });
    },
    garde: ["Ada Essai", "Directrice"], retire: ["cont_", "lead_", "curseur-essai-close", "+41210000000", "cf_essai"],
  },
  {
    application: "close", geste: "crm__affaires", workflow: "revue-pipeline", entree: { sujet: "Le pipeline" }, coupe: "close_affaires", hote: "api.close.com",
    lecture: (x) => x.methode === "GET" && x.chemin === "/api/v1/opportunity/",
    envoi: async (x) => expect(q(x)).toMatchObject({ status_type: "active", _limit: "20" }),
    garde: ["AFFAIRE_ESSAI_CLOSE", "CHF 1,200", "Proposition", "exactly 20 or exactly 25 deals", "hasMore"], retire: ["oppo_", "lead_", "Note interne"],
  },
  {
    application: "folk", geste: "crm__chercher_contact", workflow: "fiche-avant-rendez-vous", entree: FICHE, coupe: "folk_personnes", hote: "api.folk.app",
    lecture: (x) => x.methode === "GET" && x.chemin === "/v1/people",
    envoi: async (x) => expect(q(x)).toEqual({ "filter[emails][like]": "ada@exemple.fr", limit: "5" }),
    garde: ["Ada Essai", "Essai SA", "Directrice"], retire: ["per_", "com_", "curseur-essai-folk", "Note libre", "+41210000000"],
  },
  {
    application: "invoiceninja", geste: "facturation_paiement__factures_ouvertes", workflow: "point-paiements", entree: { sujet: "Les paiements" }, coupe: "invoiceninja_factures", hote: "factures.exemple-client.ch",
    lecture: (x) => x.methode === "GET" && x.chemin === "/api/v1/invoices",
    envoi: async (x) => expect(q(x)).toMatchObject({ client_status: "unpaid", per_page: "20" }),
    garde: ["CLIENT_ESSAI_NINJA_A-1", "1250.5", "2026-11-30", "in units of the business's own currency", "hasMore"], retire: ["CleInvitationEssai", "Note interne", "Wpmbk5ezJn", "VolejRejNm"],
  },
  {
    application: "odoo", geste: "comptabilite__factures_en_retard", workflow: "relancer-impaye", entree: RELANCE, coupe: "odoo_factures", hote: "odoo.exemple.ch",
    lecture: (x) => x.methode === "POST" && x.corps.includes("<string>account.move</string>") && x.corps.includes("<string>search_read</string>"),
    envoi: async (x, titulaire) => {
      // Le domaine : des factures clients validées, impayées ou en partie, échues au plus tard hier, au jour du titulaire.
      const hier = dateDeMegga("hier", await fuseauDe(titulaire), Date.now());
      for (const v of ["out_invoice", "posted", "not_paid", "partial", "invoice_date_due", hier]) expect(x.corps, v).toContain(`<string>${v}</string>`);
    },
    garde: ["FAC/2026/PARTENAIRE_ESSAI_ODOO", "Essai SA", "1081"], retire: ["RF18", "REF-INTERNE", "SO042"],
  },
];

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("la table : les correspondances du lot N1", () => {
  it("chaque cas est une correspondance de la table, sans version, avec sa coupe ; la coupe vise son application et son action, sur la voie à clé seulement", () => {
    for (const c of CAS) {
      const corr = GESTES.get(c.geste)!.applications[c.application];
      expect(corr, `${c.geste} ${c.application}`).toBeDefined();
      expect(corr.version).toBeUndefined();
      expect(corr.coupe).toBe(c.coupe);
      const def = COUPES_REPONSE[c.coupe as keyof typeof COUPES_REPONSE];
      expect(def).toMatchObject({ application: c.application, outil: corr.outil, cle: true });
      expect(coupeReponseCle(c.coupe, c.application, corr.outil)).toBe(def);
      expect(coupeReponseDe(c.coupe, corr.outil)).toBeUndefined();
      expect(coupeReponseCle(c.coupe, "autre", corr.outil)).toBeUndefined();
      expect(coupeReponseCle(c.coupe, c.application, "autre_action")).toBeUndefined();
      // Une limite de 20 au plus, partout.
      for (const [k, v] of Object.entries(corr.constantes ?? {})) if (/limit|per_page/.test(k)) expect(v as number).toBeLessThanOrEqual(20);
    }
    // Les coupes du fournisseur de connexions ne servent pas la voie à clé.
    expect(coupeReponseCle("github_pr", "github", "GITHUB_GET_A_PULL_REQUEST")).toBeUndefined();
    // Les lectures déclarées des applications à clé : inchangées par N1 (A9 ajoute le résumé de Toggl Track).
    expect(LECTURES_DECLAREES_CLE).toEqual({ woocommerce: ["get_sales_report"], toggl: ["time_summary_ai"] });
  });

  it("la date d'Odoo : « hier », posée par MEGGA ; Klaviyo, Clockify et DeepL ne reçoivent rien", () => {
    // A3 : « il y a 7 jours » s'y ajoute, pour Freshservice (test/workflows-a3.test.ts) ; W17, « fin_du_mois_dernier ».
    expect(DATES_DE_MEGGA).toEqual(["hier", "il_y_a_7_jours", "fin_du_mois_dernier"]);
    expect(GESTES.get("comptabilite__factures_en_retard")!.applications.odoo.dates).toEqual({ due_date_to: "hier" });
    // W19 : Klaviyo reçoit l'ajout d'un abonné, rien d'autre (test/workflows-w19-*.test.ts).
    for (const [n, g] of Object.entries((table as Json).gestes) as [string, Json][]) for (const a of ["klaviyo", "clockify", "deepl"]) if (n !== "emailing__ajouter_contact" || a !== "klaviyo") expect(g.applications[a], `${n} ${a}`).toBeUndefined();
    // Folk n'a pas de lecture des affaires : son action demande un groupe et un type d'objet tapés.
    expect(GESTES.get("crm__affaires")!.applications.folk).toBeUndefined();
  });

  it("la clé « dates » relue au chargement : une lecture seulement, un nom de la liste, un chemin qu'aucun autre ne recouvre", () => {
    const base = { genre: "lire", entree: { type: "object", properties: {} }, applications: { odoo: { outil: "odoo_find_invoices", champs: {}, dates: { due_date_to: "hier" } } } };
    expect(lireGeste("comptabilite__essai", base).applications.odoo.dates).toEqual({ due_date_to: "hier" });
    const avec = (c: Json, genre = "lire") => () => lireGeste("comptabilite__essai", { ...base, genre, applications: { odoo: { outil: "odoo_find_invoices", champs: {}, ...c } } });
    for (const dates of [{}, { due_date_to: "demain" }, { due_date_to: "2026-12-12" }, { due_date_to: 1 }, ["hier"], "hier"]) expect(avec({ dates }), JSON.stringify(dates)).toThrow(GestesInvalides);
    expect(avec({ dates: { due_date_to: "hier" }, constantes: { due_date_to: "2026-01-01" } })).toThrow(GestesInvalides);
    expect(avec({ dates: { due_date_to: "hier" } }, "engager")).toThrow(GestesInvalides);
  });

  it("une coupe d'application à clé : refusée au chargement sur une correspondance qui porte une version", () => {
    const geste = (c: Json) => () => lireGeste("emailing__essai", { genre: "lire", entree: { type: "object", properties: {} }, applications: { brevo: { outil: "list_email_campaigns", champs: {}, coupe: "brevo_campagnes", ...c } } });
    expect(geste({})().applications.brevo.coupe).toBe("brevo_campagnes");
    expect(geste({ version: "20261201_00" })).toThrow(GestesInvalides);
  });

  it("« hier » se calcule au jour du titulaire, dans son fuseau, par le calendrier", () => {
    const instant = Date.parse("2026-12-13T23:30:00Z");
    expect(dateDeMegga("hier", "UTC", instant)).toBe("2026-12-12");
    expect(dateDeMegga("hier", "Europe/Zurich", instant)).toBe("2026-12-13");
    expect(dateDeMegga("hier", "America/Los_Angeles", instant)).toBe("2026-12-12");
    expect(dateDeMegga("hier", "Europe/Zurich", Date.parse("2027-01-01T00:30:00+01:00"))).toBe("2026-12-31");
    expect(dateDeMegga("hier", "Europe/Zurich", Date.parse("2026-03-29T12:00:00+02:00"))).toBe("2026-03-28");
    expect(() => dateDeMegga("demain", "UTC", instant)).toThrow();
    expect(() => dateDeMegga("hier", "Pas/Un_Fuseau", instant)).toThrow();
  });
});

describe.each(CAS)("$geste par $application ($workflow)", (c) => {
  it("le geste appelé par le workflow : la bonne action et ses arguments partis, la coupe demandée et faite", async () => {
    const { titulaire } = await titulaireAvec(`n1-${c.coupe}@exemple.fr`, c.application);
    const r = await lancer(titulaire, copie(c.workflow), c.entree);
    // La lecture faite (la suite du workflow dépend des faux modèles : l'extraction de relancer-impaye n'y est pas jouée).
    expect((await episodes(titulaire, r.id))[0]).toEqual({ genre: "lire", resultat: "fait" });
    if (c.application !== "odoo") expect(r.etat).not.toBe("echec");
    const lectures = (await vers(c.hote)).filter(c.lecture);
    expect(lectures).toHaveLength(1);
    await c.envoi(lectures[0], titulaire);
    const lu = (await appelsModeles()).join("\n");
    for (const t of c.garde) expect(lu, t).toContain(t);
    for (const t of c.retire) expect(lu, t).not.toContain(t);
    // La clé n'en sort jamais.
    for (const v of Object.values(CLES[c.application])) if (v.length >= 8 && !v.startsWith("https://") && !v.includes("@")) expect(lu).not.toContain(v);
    expect(await compteur(titulaire, "tiers_coupes_absentes")).toBe(0);
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(0);
  });

  it("une réponse hors de sa forme : la lecture échoue, rien n'est lu ni rédigé", async () => {
    const { titulaire } = await titulaireAvec(`n1-${c.coupe}-forme@exemple.fr`, c.application);
    await reglerApplis({ n1HorsForme: true });
    let r: Json = {};
    expect(await ecart(titulaire, "tiers_coupes_refusees", async () => (r = await lancer(titulaire, copie(c.workflow), c.entree)))).toBe(1);
    expect(r).toMatchObject({ etat: "echec" });
    expect((await vers(c.hote)).filter(c.lecture)).toHaveLength(1);
    expect(await appelsModeles()).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });

  it("une réponse piégée, un mot de passe dans un champ gardé : la réponse coupée est vidée, la lecture échoue, rien n'est rédigé", async () => {
    const { titulaire } = await titulaireAvec(`n1-${c.coupe}-piege@exemple.fr`, c.application);
    await reglerApplis({ n1Piege: true });
    let r: Json = {};
    expect(await ecart(titulaire, "tiers_coupes_secrets", async () => (r = await lancer(titulaire, copie(c.workflow), c.entree)))).toBe(1);
    expect(r).toMatchObject({ etat: "echec" });
    expect(await appelsModeles()).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
  });
});

describe("deux applications branchées dans la famille : le défaut sert", () => {
  const DEUX = [
    { famille: "emailing", premiere: CAS[0], seconde: CAS[1] },
    { famille: "crm", premiere: CAS[2], seconde: CAS[4] },
  ];
  it.each(DEUX)("$famille : la première branchée lit seule ; après le choix du titulaire, l'autre seule", async ({ famille, premiere, seconde }) => {
    const { jeton, titulaire } = await titulaireAvec(`n1-defaut-${famille}@exemple.fr`, premiere.application, seconde.application);
    await lancer(titulaire, copie(premiere.workflow), premiere.entree);
    expect((await vers(premiere.hote)).filter(premiere.lecture)).toHaveLength(1);
    expect(await vers(seconde.hote)).toEqual([]);
    expect((await appel("/applications/defaut", jeton, { famille, application: seconde.application }, "PUT")).statut).toBe(200);
    await viderJournaux();
    await lancer(titulaire, copie(seconde.workflow), seconde.entree);
    expect((await vers(seconde.hote)).filter(seconde.lecture)).toHaveLength(1);
    expect(await vers(premiere.hote)).toEqual([]);
  });
});

describe("la coupe sur la voie à clé : le relais et l'instance", () => {
  const relais = (titulaire: string, d: Json): Promise<Json> =>
    dans(titulaire, async (m) => (m as unknown as VraiMagasin).env.RELAIS.appelerApplication((await commeLInstance(d)) as never).then((r) => r as Json, (e: Error) => ({ erreur: e.message }) as Json));
  const BREVO = { application: "brevo", action: "list_email_campaigns", cle: CLES.brevo, arguments: { status: "sent", limit: 5 } };

  it("le relais : la coupe rendue avec la réponse coupée ; une coupe d'une autre application, d'une autre action ou d'une autre voie, refusée avant tout appel", async () => {
    const { titulaire } = await titulaireAvec("n1-relais@exemple.fr", "brevo");
    const r = await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes" });
    expect(r.coupeReponse).toBe("brevo_campagnes");
    expect(r.erreur).toBe(false);
    expect(Object.keys(JSON.parse(r.texte)).sort()).toEqual(["campaigns", "count"]);
    expect(r.texte).not.toContain("htmlContent");
    await viderJournaux();
    for (const coupeReponse of ["mailerlite_campagnes", "github_pr", "inconnue", "toString"])
      expect(await relais(titulaire, { ...BREVO, coupeReponse }), coupeReponse).toEqual({ erreur: "demande invalide" });
    expect(await relais(titulaire, { ...BREVO, action: "list_email_templates", coupeReponse: "brevo_campagnes" })).toEqual({ erreur: "demande invalide" });
    expect(await vers("api.brevo.com")).toEqual([]);
    // Sur la voie du fournisseur de connexions, une coupe d'application à clé est refusée de même.
    const autreVoie = await dans(titulaire, async (m) =>
      (m as unknown as VraiMagasin).env.RELAIS.appelerComposio(await commeLInstance({ outil: "list_email_campaigns", utilisateur: "u", compte: "ca_essai", arguments: {}, coupeReponse: "brevo_campagnes" })).then(() => "", (e: Error) => e.message),
    );
    expect(autreVoie).toBe("demande invalide");
  });

  it("le relais : une erreur de l'éditeur n'est pas coupée, elle revient comme une erreur", async () => {
    const { titulaire } = await titulaireAvec("n1-relais-erreur@exemple.fr", "brevo");
    await reglerApplis({ n1Erreur: true });
    const r = await relais(titulaire, { ...BREVO, coupeReponse: "brevo_campagnes" });
    expect(r.coupeReponse).toBeUndefined();
    expect(r.erreur).toBe(true);
    expect(String(r.texte)).toContain("limit is not valid");
  });

  it("l'instance : une coupe qui ne vise pas cette application à clé, refusée avant tout appel ; un relais qui ne la fait pas, la réponse jamais lue", async () => {
    const { titulaire } = await titulaireAvec("n1-instance@exemple.fr", "brevo");
    const nom = "t_k-brevo__list_email_campaigns";
    for (const coupe of ["mailerlite_campagnes", "github_pr"]) {
      const e = await dans(titulaire, async (m) => appeler(m as unknown as VraiMagasin, nom, { status: "sent" }, undefined, coupe).then(() => "", (x: Error) => x.message));
      expect(e, coupe).toBe("coupe de réponse invalide");
    }
    expect(await vers("api.brevo.com")).toEqual([]);
    const e = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      // Un relais d'avant N1 : il ignore la coupe demandée.
      const ancien = { ...v.env, RELAIS: new Proxy(v.env.RELAIS, { get: (t, k) => (k === "appelerApplication" ? (d: Json) => t.appelerApplication({ ...d, coupeReponse: undefined, empreinteCoupe: undefined } as never) : Reflect.get(t, k)) }) };
      const vm = new Proxy(v, { get: (t, k) => (k === "env" ? ancien : Reflect.get(t, k)) });
      return appeler(vm, nom, { status: "sent" }, undefined, "brevo_campagnes").then(() => "", (x: Error) => x.message);
    });
    expect(e).toBe("application : réponse non coupée");
    expect(await compteur(titulaire, "tiers_coupes_absentes")).toBe(1);
  });
});

// Le titulaire qui valide l'e-mail du résumé : rien d'autre ne part chez l'éditeur (la lecture n'est pas refaite).
describe("après la lecture", () => {
  it("resultats-campagnes par Brevo : le résumé proposé au titulaire ; son « oui » l'envoie, l'éditeur n'est pas rappelé", async () => {
    const { jeton, titulaire } = await titulaireAvec("n1-apres@exemple.fr", "brevo");
    const r = await lancer(titulaire, copie("resultats-campagnes"), { sujet: "Les campagnes" });
    const p = (await propositions(titulaire, r.id)).filter((x) => x.etat === "en_attente");
    expect(p.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    const avant = (await vers("api.brevo.com")).length;
    expect((await appel(`/a-valider/${p[0].id}`, jeton, { decision: "oui" })).statut).toBe(200);
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await vers("api.brevo.com")).length).toBe(avant);
  });
});
