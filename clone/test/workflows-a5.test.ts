// Le lot A5 du plan 29 (docs/clone-agent/29-plan-80-workflows.md, bloc A) : la facturation portée vers Chargebee, par sa clé
// (@activepieces/piece-chargebee 0.1.9, famille « b »), seule application de la vague (choix de Julien du 15.12.2026).
// Chargebee est en lecture seule, comme Stripe : aucune de ses écritures n'arrive aux agents, ni ne part du Worker. Sa clé part
// en Basic, « clé: » sans mot de passe, la forme que le moteur masque déjà ; elle est vérifiée par notre sonde
// (GET /api/v2/customers?limit=1), parce que la vérification de la piece prend un 429 ou une panne pour une clé refusée.
// Deux gestes portés : les factures ouvertes (list_invoices, « payment_due ») et les paiements échoués (list_transactions,
// « failure »), 20 au plus chacun. Ni les abonnements (des prix en centimes, que la consigne de point-abonnements lit en
// unités), ni la réponse à un litige (aucune action). Les éditeurs sont les faux de test/faux-modeles.js, sous des clés et des
// comptes d'essai : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import { APPLICATIONS_CLE, applicationCle, cleValide, hotesDeLaCle } from "../commun/applications";
import { couperReponse, COUPES_REPONSE, coupeReponseCle, coupeReponseDe } from "../commun/coupes";
import { GESTES, lireGestes } from "../commun/gestes";
import { contientSecret } from "../commun/secrets";
import specialistesJson from "../commun/specialistes.json";
import { FICHIERS_APPLICATIONS } from "../commun/tables-applications";
import { PARTAGES } from "../commun/workflows";
import { contientA } from "../passerelle/src/classes";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { garder, genreTiers, texteArguments } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: Json) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
const message = (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );
/** Le compte Chargebee d'essai (test/faux-modeles.js, CHARGEBEE) : l'adresse de son site et sa clé. */
const CB = { hote: "atelier.chargebee.com", cle: { site: "https://atelier.chargebee.com", api_key: "test_CleEssaiChargebee0123456789" } };
/** Les appels partis chez Chargebee : la méthode, le chemin, la requête lue en clés et valeurs, le corps. */
const versChargebee = async () =>
  (await journal()).filter((x) => x.hote === CB.hote).map((x) => ({ methode: x.methode, chemin: x.chemin, q: Object.fromEntries(new URLSearchParams(x.q)), corps: x.corps }));
/** Tout ce qui sort, hors des modèles. */
const sorties = async () => (await journal()).filter((x) => !/(^\/v1\/messages|\/chat\/completions|\/embeddings)$/.test(x.chemin)).map((x) => [x.hote, x.chemin]);
const appelsModele = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps);
const redactions = async () => (await appelsModele()).filter((c) => c.includes("You write short, clear messages"));

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}
/** Un titulaire avec Chargebee branché par sa clé. */
async function titulaireChargebee(courriel: string) {
  const t = await inscrire(courriel);
  expect((await appel("/applications/cle", t.jeton, { application: "chargebee", cle: CB.cle })).statut).toBe(201);
  await viderJournaux();
  return t;
}
const premier = (nom: string) => `${(PARTAGES as Json[]).find((y) => y.nom === nom)!.specialistes[0]}.${nom}`;

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

/** Les correspondances portées, geste par geste, dans l'ordre de la table. */
const PORTES: Record<string, Json> = {
  facturation_paiement__factures_ouvertes: { chargebee: { outil: "list_invoices", champs: {}, constantes: { status: "payment_due", limit: 20 }, coupe: "chargebee_factures" } },
  facturation_paiement__paiements_echoues: { chargebee: { outil: "list_transactions", champs: {}, constantes: { status: "failure", limit: 20 }, coupe: "chargebee_paiements_echoues" } },
};
const AVANT: Record<string, string[]> = {
  facturation_paiement__factures_ouvertes: ["stripe", "invoiceninja", "zoho_invoice"],
  facturation_paiement__paiements_echoues: ["stripe"],
};
/** Les sept autres applications de la vague, laissées de côté (choix de Julien du 15.12.2026). */
const LAISSEES = ["shopify", "bigcommerce", "zoho_inventory", "gumroad", "boldsign", "zoho_sign", "mollie"];

describe("la table du lot A5 : relue au chargement", () => {
  it("chaque geste porté va vers Chargebee, à la suite des applications d'avant, sans version ; ni abonnements, ni litige", () => {
    const g = lireGestes(table);
    for (const [geste, portes] of Object.entries(PORTES)) {
      const x = g.get(geste)!;
      expect(Object.keys(x.applications), geste).toEqual([...AVANT[geste], ...Object.keys(portes)]);
      for (const [a, c] of Object.entries(portes)) expect(x.applications[a], `${geste} ${a}`).toEqual(c);
      expect(x.applications.chargebee.version, geste).toBeUndefined();
    }
    for (const geste of ["facturation_paiement__abonnements", "facturation_paiement__repondre_litige"]) expect(GESTES.get(geste)!.applications.chargebee, geste).toBeUndefined();
    // Chargebee porte ces deux gestes seulement ; les sept autres applications de la vague, aucun.
    expect([...GESTES].filter(([, x]) => x.applications.chargebee).map(([n]) => n).sort()).toEqual(Object.keys(PORTES).sort());
    for (const x of GESTES.values()) for (const a of LAISSEES) expect(x.applications[a], a).toBeUndefined();
  });

  it("le fichier suit ceux du lot A4 dans la liste importée ; aucun fichier pour les sept autres", () => {
    // Les deux du lot A6 le suivent (test/workflows-a6.test.ts), puis les deux du lot A7 (test/workflows-a7.test.ts), les deux
    // du lot A9 (test/workflows-a9.test.ts) et les trois de W19.
    expect(FICHIERS_APPLICATIONS.at(-19)![0]).toBe("chargebee");
    for (const a of LAISSEES) expect(FICHIERS_APPLICATIONS.some(([n]) => n === a), a).toBe(false);
  });

  it("Chargebee est la dix-huitième application à clé, de la famille « b », en lecture seule, jointe à l'hôte de l'adresse tapée", () => {
    const a = applicationCle("chargebee")!;
    expect(a).toMatchObject({ id: "chargebee", nom: "Chargebee", famille: "b", genreCle: "CUSTOM_AUTH", hotes: [], hoteDe: "site", logo: "chargebee", lectureSeule: true, basic: { utilisateur: "api_key" } });
    expect(a.basic).toEqual({ utilisateur: "api_key" });
    expect(a.champs).toEqual([{ nom: "site", secret: false, sorte: "adresse" }, { nom: "api_key", secret: true }]);
    // A6 : Workable la suit, dix-neuvième (test/workflows-a6.test.ts) ; A7 : Formbricks et Ghost (test/workflows-a7.test.ts) ;
    // A9 : Toggl Track (test/workflows-a9.test.ts).
    expect(APPLICATIONS_CLE.map((x) => x.id).at(-5)).toBe("chargebee");
    expect(APPLICATIONS_CLE.length).toBe(22);
    expect([...hotesDeLaCle(a, CB.cle)!]).toEqual([CB.hote]);
    const familles = (specialistesJson as Json).familles as Record<string, string[]>;
    expect(familles.facturation_paiement).toEqual(["stripe", "paypal", "square", "chargebee", "invoiceninja", "zoho_invoice"]);
  });

  it("la clé : l'adresse entière et une clé ; le nom seul du site, une adresse sans protocole ou en http, une clé courte ou un champ en plus sont refusés", () => {
    const a = applicationCle("chargebee")!;
    expect(cleValide(a, CB.cle)).toBe(true);
    for (const cle of [{ ...CB.cle, site: "atelier" }, { ...CB.cle, site: "http://atelier.chargebee.com" }, { ...CB.cle, site: "atelier.chargebee.com" }, { ...CB.cle, api_key: "court" }, { ...CB.cle, autre: "x" }, { site: CB.cle.site }])
      expect(cleValide(a, cle as never), JSON.stringify(cle)).toBe(false);
  });
});

describe("la sonde de la clé Chargebee", () => {
  it("acceptée : un client au plus, lu chez Chargebee, en Basic « clé: » ; refusée par un 401", async () => {
    expect(await workerB().verifier({ application: "chargebee", cle: CB.cle })).toEqual({ valide: true });
    expect(await versChargebee()).toEqual([{ methode: "GET", chemin: "/api/v2/customers", q: { limit: "1" }, corps: "" }]);
    expect(await workerB().verifier({ application: "chargebee", cle: { ...CB.cle, api_key: "test_CleFausseChargebee9876543210" } })).toEqual({ valide: false });
    await reglerApplis({ retiree: true });
    expect(await workerB().verifier({ application: "chargebee", cle: CB.cle })).toEqual({ valide: false });
  });

  it("un 429 ou une panne : injoignable, jamais un refus ; rien n'est gardé", async () => {
    const { jeton, titulaire } = await inscrire("a5-sonde-panne@exemple.fr");
    for (const reglage of [{ cbLimite: true }, { panne: true }]) {
      await reglerApplis({ defaut: true });
      await reglerApplis(reglage);
      expect(await message(workerB().verifier({ application: "chargebee", cle: CB.cle })), JSON.stringify(reglage)).toBe("application : injoignable");
      expect(await appel("/applications/cle", jeton, { application: "chargebee", cle: CB.cle }), JSON.stringify(reglage)).toMatchObject({ statut: 502, corps: { erreur: "application : injoignable" } });
    }
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
  });

  it("par la porte : refusée, rien n'est gardé ; acceptée, gardée chiffrée ; une adresse hors de chargebee.com ne reçoit jamais la clé", async () => {
    const { jeton, titulaire } = await inscrire("a5-sonde@exemple.fr");
    const refus = await appel("/applications/cle", jeton, { application: "chargebee", cle: { ...CB.cle, api_key: "test_CleFausseChargebee9876543210" } });
    expect(refus).toMatchObject({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
    expect(JSON.stringify(refus.corps)).not.toContain("CleFausseChargebee");
    expect(await dans(titulaire, async (m) => m.sql("SELECT id FROM serveurs").length)).toBe(0);
    // Un autre hôte, un site sous un domaine qui finit comme celui de Chargebee, un sous-domaine de plus : notre sonde vise
    // une adresse qui n'existe pas, que le filtre de sortie ne laisse pas partir ; refusée, rien ne sort.
    for (const site of ["https://facturation.atelier-rive.ch", "https://atelier.chargebee.com.atelier-rive.ch", "https://a.b.chargebee.com"]) {
      await viderJournaux();
      expect(await appel("/applications/cle", jeton, { application: "chargebee", cle: { ...CB.cle, site } }), site).toEqual({ statut: 400, corps: { erreur: "clé refusée par l'application" } });
      expect(await sorties(), site).toEqual([]);
    }
    await viderJournaux();
    expect((await appel("/applications/cle", jeton, { application: "chargebee", cle: CB.cle })).statut).toBe(201);
    expect((await versChargebee()).map((x) => `${x.methode} ${x.chemin}`)).toEqual(["GET /api/v2/customers"]);
    const brut = await dans(titulaire, async (m) => JSON.stringify([m.sql("SELECT * FROM serveurs"), m.sql("SELECT * FROM reglages")]));
    expect(brut).not.toContain(CB.cle.api_key);
    expect(brut).not.toContain(btoa(`${CB.cle.api_key}:`).slice(0, 20));
  });

  it("un éditeur qui recopie l'en-tête reçu dans son erreur : le base64 de « clé: » est masqué, et la clé seule aussi", async () => {
    await reglerApplis({ echo: true });
    const b64 = btoa(`${CB.cle.api_key}:`);
    const { texte, erreur } = await workerB().executer({ application: "chargebee", action: "list_invoices", cle: CB.cle, arguments: { status: "payment_due", limit: 20 } });
    expect(erreur).toBe(true);
    // L'en-tête est bien revenu dans l'erreur : sans le masque, la clé passerait.
    expect(texte).toContain("received Authorization: Basic [clé]");
    expect(texte).not.toContain(b64.replace(/=+$/, ""));
    expect(texte).not.toContain(b64.slice(4, 24));
    expect(texte).not.toContain(CB.cle.api_key);
    expect(texte).not.toContain("CleEssaiChargebee");
  });
});

/** Les neuf écritures de la piece : aucune n'est offerte aux agents, aucune ne part. */
const ECRITURES = [
  "add_charge_to_subscription", "cancel_subscription", "create_customer", "create_subscription", "pause_subscription", "reactivate_subscription", "resume_subscription", "update_customer",
  "update_subscription_item",
];
const LECTURES = ["get_customer", "get_invoice", "get_subscription", "get_transaction", "list_customers", "list_invoices", "list_item_prices", "list_subscriptions", "list_transactions"];

describe("Chargebee en lecture seule", () => {
  it("le Worker ne fait aucune écriture, quelle qu'elle soit, avant tout appel ; l'appel générique n'est pas offert", async () => {
    const { outils } = await workerB().outils({ application: "chargebee" });
    const noms = outils.map((o) => o.nom);
    for (const n of LECTURES) expect(noms, n).toContain(n);
    expect(noms).not.toContain("custom_api_call");
    for (const o of outils.filter((x) => !LECTURES.includes(x.nom))) expect(o.annotations, o.nom).toMatchObject({ readOnlyHint: false });
    expect(outils.filter((x) => !LECTURES.includes(x.nom)).map((o) => o.nom).sort()).toEqual(ECRITURES.sort());
    const args: Json = { add_charge_to_subscription: { subscription_id: "AzZTZgTQ9pXkG4kXa", amount: 1000, description: "x" }, cancel_subscription: { subscription_id: "AzZTZgTQ9pXkG4kXa", cancel_option: "immediately" } };
    for (const e of [...ECRITURES, "custom_api_call"])
      expect(await message(workerB().executer({ application: "chargebee", action: e, cle: CB.cle, arguments: args[e] ?? { subscription_id: "AzZTZgTQ9pXkG4kXa" } })), e).toBe("outil tiers inconnu");
    expect(await versChargebee()).toEqual([]);
  });

  it("le sas : les lectures « lire », la liste des transactions comprise (notre description) ; l'instance ne garde aucune écriture", async () => {
    const { outils } = await workerB().outils({ application: "chargebee" });
    const k = { id: "k-chargebee", nom: "Chargebee", url: "cle:chargebee", cle: true, sujet: applicationCle("chargebee")!.sujet, lectureSeule: true } as never;
    for (const n of ["list_invoices", "list_transactions"]) expect(genreTiers(outils.find((o) => o.nom === n)! as never, k), n).toBe("lire");
    expect(outils.find((o) => o.nom === "list_transactions")!.description).toBe(applicationCle("chargebee")!.lecturesDecrites!.list_transactions);
    for (const n of ECRITURES) expect(genreTiers(outils.find((o) => o.nom === n)! as never, k), n).not.toBe("lire");
    const { gardes } = garder("k-chargebee", k, { outils: outils as never });
    const gardees = gardes.map((g) => g.nom);
    for (const n of ECRITURES) expect(gardees, n).not.toContain(n);
    for (const n of ["list_invoices", "list_transactions"]) expect(gardees, n).toContain(n);
    for (const g of gardes) expect(g.genre, g.nom).toBe("lire");
  });
});

/** Une facture telle que la piece la rend (l'objet « invoice », sorti de son enveloppe), avec ce que la coupe retire. */
const FACTURE = (id: string | number, montant = 12900): Json => ({
  id, customer_id: "16BjiqU1ePZ9a2Xk", subscription_id: "AzZTZgTQ9pXkG4kXa", status: "payment_due", dunning_status: "in_progress", date: 1764547200, due_date: 1765152000, currency_code: "EUR",
  total: montant, amount_due: montant, amount_paid: 0, line_items: [{ id: "li_Azz1", description: "Abonnement Atelier", entity_id: "plan-atelier-EUR-Monthly", amount: montant }],
  billing_address: { email: "lea@atelier-rive.example", line1: "12 rue du Rhône", city: "Genève" }, notes: [{ note: "Note interne : relancer par téléphone." }],
  dunning_attempts: [{ transaction_id: "txn_AzZ9qQ1ePZ9b3Ym", txn_status: "failure" }],
});
const FACTURE_COUPEE = (id: string | number, montant = 12900) => ({ id, status: "payment_due", currency_code: "EUR", date: 1764547200, due_date: 1765152000, amount_due: montant, dunning_status: "in_progress" });
const TRANSACTION = (facture: string | number, montant = 12900): Json => ({
  id: "txn_AzZ9qQ1ePZ9b3Ym", customer_id: "16BjiqU1ePZ9a2Xk", subscription_id: "AzZTZgTQ9pXkG4kXa", gateway_account_id: "gw_AzZ5nB2", payment_source_id: "pm_AzZ7cC3", id_at_gateway: "ch_3Pq8xYz",
  type: "payment", date: 1765152000, currency_code: "EUR", amount: montant, payment_method: "card", status: "failure", error_code: "card_declined",
  error_text: "Carte refusée pour lea@atelier-rive.example", masked_card_number: "************4242", reference_number: "ref-88412",
  linked_invoices: [{ invoice_id: facture, applied_amount: montant, invoice_date: 1764547200, invoice_total: montant, invoice_status: "payment_due" }],
});
const TRANSACTION_COUPEE = (facture: string | number, montant = 12900) => ({
  date: 1765152000, type: "payment", status: "failure", currency_code: "EUR", amount: montant, payment_method: "card", error_code: "card_declined", linked_invoices: [{ invoice_id: facture, invoice_status: "payment_due" }],
});
const liste = (l: Json[]) => ({ items: l, next_offset: l.length ? '["1765152000000","42"]' : null });
const PARTIS = ["16BjiqU1", "AzZTZgTQ", "txn_", "gw_", "pm_", "ch_3Pq8", "li_Azz1", "plan-atelier", "atelier-rive.example", "Rhône", "Genève", "Note interne", "4242", "ref-88412", "Carte refusée", "next_offset", "Abonnement Atelier"];

describe("les coupes des lectures", () => {
  it("deux coupes d'application à clé, chacune sur son action de Chargebee", () => {
    expect(COUPES_REPONSE.chargebee_factures).toMatchObject({ application: "chargebee", outil: "list_invoices", cle: true, plafond: 20, exiges: ["items"] });
    expect(COUPES_REPONSE.chargebee_paiements_echoues).toMatchObject({ application: "chargebee", outil: "list_transactions", cle: true, plafond: 20, exiges: ["items"] });
    expect(coupeReponseCle("chargebee_factures", "chargebee", "list_invoices")).toBeTruthy();
    expect(coupeReponseCle("chargebee_factures", "invoiceninja", "list_invoices")).toBeFalsy();
    expect(coupeReponseCle("chargebee_factures", "chargebee", "list_transactions")).toBeFalsy();
    expect(coupeReponseCle("chargebee_paiements_echoues", "chargebee", "list_transactions")).toBeTruthy();
    expect(coupeReponseDe("chargebee_factures", "list_invoices")).toBeUndefined();
    expect((COUPES_REPONSE as Json).chargebee_abonnements).toBeUndefined();
  });

  it("une réponse piégée : seuls les champs gardés restent ; client, abonnement, transaction, adresse, lignes, notes, carte et curseur partent", () => {
    const cas: [string, Json, Json][] = [
      ["chargebee_factures", liste([FACTURE("1042"), FACTURE("INV-2026-00043", 4500)]), { items: [FACTURE_COUPEE("1042"), FACTURE_COUPEE("INV-2026-00043", 4500)] }],
      ["chargebee_paiements_echoues", liste([TRANSACTION("1042"), TRANSACTION("1042")]), { items: [TRANSACTION_COUPEE("1042"), TRANSACTION_COUPEE("1042")] }],
    ];
    for (const [coupe, r, attendu] of cas) {
      const x = couperReponse(JSON.parse(JSON.stringify(r)), coupe)!;
      expect(x, coupe).toEqual(attendu);
      const texte = JSON.stringify(x);
      for (const parti of PARTIS) expect(texte, `${coupe} ${parti}`).not.toContain(parti);
      expect(contientSecret(texte), coupe).toBe(false);
    }
  });

  it("hors de sa forme, la réponse est refusée : sans « items », une liste en objet, au-delà de 20, une liste à la racine ; au plafond et vide, elle se lit", () => {
    for (const [coupe, el] of [["chargebee_factures", FACTURE("1042")], ["chargebee_paiements_echoues", TRANSACTION("1042")]] as const) {
      for (const r of [{ next_offset: null }, { items: { a: 1 } }, liste(Array.from({ length: 21 }, () => el)), [el], { list: [{ invoice: el }] }])
        expect(couperReponse(JSON.parse(JSON.stringify(r)), coupe), `${coupe} ${JSON.stringify(r).slice(0, 50)}`).toBeNull();
      expect(couperReponse(JSON.parse(JSON.stringify(liste(Array.from({ length: 20 }, () => el)))), coupe), coupe).not.toBeNull();
      expect(couperReponse(liste([]), coupe), coupe).toEqual({ items: [] });
    }
    // Une transaction liée à plus de 20 factures : le plafond vaut aussi pour la liste de chacune.
    const lie = { ...TRANSACTION("1042"), linked_invoices: Array.from({ length: 21 }, (_, i) => ({ invoice_id: String(1000 + i), invoice_status: "paid" })) };
    expect(couperReponse(liste([lie]), "chargebee_paiements_echoues")).toBeNull();
  });

  it("les numéros de facture tirés au hasard, dans une réponse coupée ou en argument : jamais un secret, jamais en classe A", () => {
    let graine = 15122026;
    const hasard = (n: number) => {
      graine = (graine * 1103515245 + 12345) % 2147483648;
      return graine % n;
    };
    const chiffres = (min: number, max: number) => {
      const n = min + hasard(max - min + 1);
      return String(1 + hasard(9)) + Array.from({ length: n - 1 }, () => hasard(10)).join("");
    };
    const formes = [() => chiffres(1, 6), () => chiffres(7, 9), () => `INV-2026-${String(hasard(100000)).padStart(5, "0")}`];
    for (const forme of formes)
      for (let i = 0; i < 1000; i++) {
        const n = forme();
        const factures = JSON.stringify(couperReponse(liste([FACTURE(n)]), "chargebee_factures"));
        const echecs = JSON.stringify(couperReponse(liste([TRANSACTION(n)]), "chargebee_paiements_echoues"));
        for (const t of [factures, echecs, texteArguments({ status: "payment_due", limit: 20, invoice_id: n })]) {
          expect(contientSecret(t), t).toBe(false);
          expect(contientA(t), t).toBe(false);
        }
      }
    // Les constantes seules partent en argument : ni identifiant, ni texte tapé.
    for (const geste of Object.keys(PORTES)) expect(GESTES.get(geste)!.applications.chargebee.champs, geste).toEqual({});
  });
});

describe("point-paiements, avec Chargebee", () => {
  const ID = "finance-bookkeeper-controller.point-paiements";

  it("les factures échues, 20 au plus, lues seules et coupées ; le point va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireChargebee("a5-point@exemple.fr");
    const r = await lancer(titulaire, ID, { sujet: "Les paiements" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [lu, ...reste] = await versChargebee();
    expect(reste).toEqual([]);
    expect(lu).toMatchObject({ methode: "GET", chemin: "/api/v2/invoices", corps: "" });
    expect(lu.q).toMatchObject({ "status[is]": "payment_due", limit: "20", "sort_by[desc]": "date" });
    expect(Object.keys(lu.q).sort()).toEqual(["limit", "sort_by[desc]", "status[is]"]);
    const redaction = (await redactions()).at(-1)!;
    for (const garde of ["1042", "12900", "EUR", "currency_code", "dunning_status"]) expect(redaction, garde).toContain(garde);
    for (const parti of [...PARTIS, "CleEssaiChargebee"]) expect(redaction, parti).not.toContain(parti);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, props[0].id as number)).a).toBe("a5-point@exemple.fr");
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await etat(titulaire, r.id)).toBe("finie");
    expect((await versChargebee()).length).toBe(1);
  });

  it("21 factures, ou une réponse sans liste : la lecture échoue avant tout modèle", async () => {
    const { titulaire } = await titulaireChargebee("a5-point-forme@exemple.fr");
    const fausses = [{ list: Array.from({ length: 21 }, () => ({ invoice: FACTURE("1042") })), next_offset: null }, { message: "rien" }];
    for (const cbFactures of fausses) {
      await viderJournaux();
      await reglerApplis({ cbFactures });
      expect(await lancer(titulaire, ID, { sujet: "Les paiements" })).toMatchObject({ etat: "echec" });
      expect(await appelsModele()).toEqual([]);
    }
    expect(await compteur(titulaire, "tiers_coupes_refusees")).toBe(1);
    await viderJournaux();
    await reglerApplis({ cbFactures: { list: [], next_offset: null } });
    expect(await lancer(titulaire, ID, { sujet: "Les paiements" })).toMatchObject({ etat: "en_pause" });
  });
});

describe("paiements-echoues, avec Chargebee", () => {
  const ID = premier("paiements-echoues");

  it("les tentatives échouées, 20 au plus, lues seules et coupées ; aucune adresse ni carte n'arrive à la rédaction", async () => {
    const { jeton, titulaire } = await titulaireChargebee("a5-echecs@exemple.fr");
    const r = await lancer(titulaire, ID, { sujet: "Les échecs" });
    expect(r).toMatchObject({ etat: "en_pause" });
    const [lu, ...reste] = await versChargebee();
    expect(reste).toEqual([]);
    expect(lu).toMatchObject({ methode: "GET", chemin: "/api/v2/transactions", corps: "" });
    expect(lu.q).toMatchObject({ "status[is]": "failure", limit: "20", "sort_by[desc]": "date" });
    expect(Object.keys(lu.q).sort()).toEqual(["limit", "sort_by[desc]", "status[is]"]);
    const redaction = (await redactions()).at(-1)!;
    for (const garde of ["1042", "12900", "card_declined", "linked_invoices"]) expect(redaction, garde).toContain(garde);
    for (const parti of [...PARTIS, "CleEssaiChargebee"]) expect(redaction, parti).not.toContain(parti);
    const props = await propositions(titulaire, r.id);
    expect(props.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    await decider(jeton, titulaire, props[0].id as number, "oui");
    expect(await etat(titulaire, r.id)).toBe("finie");
    expect((await versChargebee()).length).toBe(1);
  });

  it("une panne chez Chargebee : le workflow échoue avant tout modèle, rien d'autre ne part", async () => {
    const { titulaire } = await titulaireChargebee("a5-echecs-panne@exemple.fr");
    await reglerApplis({ panne: true });
    expect(await lancer(titulaire, ID, { sujet: "Les échecs" })).toMatchObject({ etat: "echec" });
    expect(await appelsModele()).toEqual([]);
    expect((await versChargebee()).map((x) => x.chemin)).toEqual(["/api/v2/transactions"]);
  });
});
