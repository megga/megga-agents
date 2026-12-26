import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT as reglerAbonnement } from "@/app/api/admin/clients/[id]/abonnement/route";
import { PUT as reglerContrat } from "@/app/api/admin/clients/[id]/contrat/route";
import { POST as noterPayee } from "@/app/api/admin/clients/[id]/factures/[facture]/payee/route";
import { POST as facturer } from "@/app/api/admin/clients/[id]/stripe/facturer/route";
import { POST as appliquerPrix } from "@/app/api/admin/clients/[id]/stripe/prix/route";
import { POST as reprendre } from "@/app/api/admin/clients/[id]/stripe/reprendre/route";
import { POST as resilier } from "@/app/api/admin/clients/[id]/stripe/resilier/route";
import { moisArgent } from "@/lib/admin/argent";
import { revenuParOffre } from "@/lib/admin/argent-ecran";
import { oublier, type Contrat, type LignePayant, type VuePayants } from "@/lib/admin/atelier";
import { adresseFacture, attendPaiement, changeLePrix, contratChangeLePrix, forfaitDuContrat, jourDe, prixDuForfait, prixPeriode, resteAPayer, seRetire, SUR_CONTRAT } from "@/lib/admin/facturation";
import { lireJournal } from "@/lib/admin/journal";
import { totauxDe } from "@/lib/admin/payants";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { TE } from "@/lib/admin/textes-entreprises";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// La facturation des entreprises côté console (25.12.2026) : ses calculs, et ses routes, qui relaient à l'atelier sans rien
// ajouter ; le journal n'en garde jamais un montant. L'atelier est simulé.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const simule = { statut: 200, reponse: {} as unknown, appels: [] as { methode: string; chemin: string; corps: unknown }[] };
beforeEach(async () => {
  oublier();
  Object.assign(simule, { statut: 200, reponse: { client: "garage-essai" } });
  simule.appels.length = 0;
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    simule.appels.push({ methode: init.method ?? "GET", chemin: u.pathname.replace("/atelier/clients/garage-essai", "") + u.search, corps: init.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json(simule.reponse, { status: simule.statut });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (corps?: unknown, qui = "finance") =>
  new Request("http://localhost/api/admin/x", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: corps === undefined ? undefined : JSON.stringify(corps) });
const pour = { params: Promise.resolve({ id: "garage-essai" }) };
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

const CONTRAT: Contrat = { nom: "Entreprise", prix_mensuel: 3500, devise: "CHF", conversations: 5000, remise_annuelle: 10,
  recharge: { conversations: 1000, prix: 600 }, mise_en_service: 7500, paiement: "facture", echeance_jours: 45, bon_de_commande: "PO-14" };

describe("les routes de la facturation", () => {
  it("le contrat : relayé avec son abonnement et les seuls montants vus ; aucun montant au journal", async () => {
    const abonnement = { rythme: "mensuel", statut: "essai", debut: "2027-01-07", seuil_recharge: null };
    expect((await reglerContrat(requete({ contrat: CONTRAT, abonnement }), pour)).status).toBe(200);
    expect((await reglerContrat(requete({ contrat: CONTRAT, abonnement, vu: { prix: 3500, mise_en_service: 7500 } }), pour)).status).toBe(200);
    expect((await reglerContrat(requete({ contrat: CONTRAT, abonnement, vu: { prix: "3500" } }), pour)).status).toBe(200);
    expect(simule.appels.map((a) => a.chemin)).toEqual(["/contrat", "/contrat?prix=3500&mise_en_service=7500", "/contrat"]);
    expect(simule.appels[1]).toMatchObject({ methode: "PUT", corps: { contrat: CONTRAT, abonnement } });
    const [ligne] = (await journal()).filter((l) => l.action === "contrat.regler");
    expect(ligne.detail).toEqual({ paiement: "facture", rythme: "mensuel" });
    expect(JSON.stringify(ligne)).not.toMatch(/3500|7500|PO-14/);
    for (const faux of [{ contrat: CONTRAT }, { abonnement }, { contrat: "x", abonnement }]) expect((await reglerContrat(requete(faux), pour)).status).toBe(400);
    expect(simule.appels).toHaveLength(3);
  });

  it("l'abonnement : le montant vu passe dans l'adresse, jamais dans le corps", async () => {
    const abonnement = { forfait: "pro", rythme: "annuel", statut: "actif", debut: "2027-01-07", seuil_recharge: null };
    await reglerAbonnement(requete({ ...abonnement, vu: { prix: 9480.5 } }), pour);
    await reglerAbonnement(requete(abonnement), pour);
    expect(simule.appels).toEqual([
      { methode: "PUT", chemin: "/abonnement?prix=9480.5", corps: abonnement }, { methode: "PUT", chemin: "/abonnement", corps: abonnement }]);
  });

  it("facturer, résilier, reprendre, noter un virement : chacun son appel ; une valeur inattendue ne part pas", async () => {
    const vu = { prix: 3500, mise_en_service: 7500, courriel: "compta@garage.test" };
    await facturer(requete({ ...vu, echeance_jours: 45, autre: 1 }), pour);
    await facturer(requete({ ...vu, echeance_jours: "45" }), pour);
    await appliquerPrix(requete({ prix: 399, autre: 1 }), pour);
    await resilier(requete({ quand: "fin" }), pour);
    await reprendre(requete(), pour);
    await noterPayee(requete(), { params: Promise.resolve({ id: "garage-essai", facture: "in_123" }) });
    expect(simule.appels.map((a) => [a.chemin, a.corps])).toEqual([["/stripe/facturer", { ...vu, echeance_jours: 45 }], ["/stripe/facturer", vu],
      ["/stripe/prix", { prix: 399 }],
      ["/stripe/resilier", { quand: "fin" }], ["/stripe/reprendre", undefined], ["/factures/in_123/payee", undefined]]);
    simule.appels.length = 0;
    expect((await resilier(requete({ quand: "demain" }), pour)).status).toBe(400);
    // Rien ne se facture sans tout ce que la fenêtre a montré.
    for (const manque of ["prix", "mise_en_service", "courriel"]) expect((await facturer(requete({ ...vu, [manque]: undefined }), pour)).status, manque).toBe(400);
    expect((await appliquerPrix(requete({ prix: "399" }), pour)).status).toBe(400);
    for (const facture of ["sub_1", "in_1/../../x", "in_"]) {
      expect((await noterPayee(requete(), { params: Promise.resolve({ id: "garage-essai", facture }) })).status, facture).toBe(404);
    }
    expect(simule.appels).toEqual([]);
  });

  it("sans tarifs.regler, rien ne part ; un refus de l'atelier garde sa phrase", async () => {
    for (const f of [reglerContrat, reglerAbonnement, facturer, appliquerPrix, resilier, reprendre]) expect((await f(requete({ quand: "fin" }, "exploitant"), pour)).status).toBe(403);
    expect(simule.appels).toEqual([]);
    Object.assign(simule, { statut: 409, reponse: { erreur: "Stripe encaisse déjà cet abonnement" } });
    const r = await facturer(requete({ prix: 349, mise_en_service: 0, courriel: "a@b.ch" }), pour);
    expect([r.status, await r.json()]).toEqual([409, { erreur: "Stripe encaisse déjà cet abonnement" }]);
  });

  it("chaque geste a son nom au journal", () => {
    for (const a of ["contrat.regler", "stripe.facturer", "stripe.prix", "stripe.resilier", "stripe.reprendre", "facture.payee"]) expect(TA.actionsJournal[a], a).toBeTruthy();
  });
});

describe("ce que l'écran dit avant un geste", () => {
  it("un abonnement déjà facturé ne se retire plus, même résilié", () => {
    const stripe = { relie: false, recharge_en_cours: false };
    expect([undefined, stripe, { ...stripe, deja_facture: false }].map(seRetire)).toEqual([true, true, true]);
    expect([{ ...stripe, deja_facture: true }, { ...stripe, relie: true }].map(seRetire)).toEqual([false, false]);
  });

  it("le reste d'une facture se dit quand une partie est payée, et seulement si elle attend encore", () => {
    const f = { statut: "a_payer" as const, montant: 3500, reste: 2500 };
    expect([resteAPayer(f), resteAPayer({ ...f, reste: 3500 }), resteAPayer({ ...f, statut: "annulee" })]).toEqual([2500, null, null]);
    expect(TE.factureDates("07.01.2027", "06.02.2027", "CHF 2500")).toBe("Du 07.01.2027, à payer avant le 06.02.2027, reste CHF 2500");
  });

  it("la différence de prix : à la prochaine facture au mois, tout de suite à l'année, une période neuve quand le rythme change", () => {
    expect(TE.prorata("mensuel")).toContain("prochaine facture");
    expect(TE.prorata("annuel", "annuel")).toContain("se facture aujourd'hui");
    for (const [r, avant] of [["annuel", "mensuel"], ["mensuel", "annuel"]]) expect(TE.prorata(r, avant)).toContain("se facture en entier");
    expect(TE.ecartPrix("CHF 3500", "CHF 3500")).toContain("autre rythme");
  });
});

describe("un contrat se compte comme un forfait", () => {
  const ligne: LignePayant = { client: "garage-essai", entreprise: "Garage", abonnement: { forfait: SUR_CONTRAT, rythme: "mensuel", statut: "actif", debut: "2026-12-01", seuil_recharge: 200 },
    forfait_inconnu: false, forfait_nom: "Entreprise", contrat: CONTRAT, mois: { debut: "2026-12-01" }, enveloppe: 6000, consommees: 100, reste: 5900, proche: false,
    recharges: { nombre: 1, conversations: 1000, prix: 600 }, devise: "CHF", revenu: 4100, cout: 0, marge: null, stripe: { relie: true, recharge_en_cours: false, encaissement: "facture" } };
  const v: VuePayants = { devise: "CHF", devise_couts: "CHF", catalogue: { devise: "CHF", multiplicateur: 3, forfaits: [] }, clients: [ligne], totaux: totauxDe([ligne], "CHF", "CHF"), releve_lisible: true };

  it("dans le mois : son nom, sa recharge à son prix ; dans le revenu par offre, sous « Contrats »", () => {
    const [l] = moisArgent(v, null, acces({ superadmin: true }), new Map(), "2026-12-25", "CHF").lignes;
    expect(l.forfait?.nom).toBe("Entreprise");
    expect(l.recharge).toEqual({ conversations: 1000, prix: 600 });
    expect(revenuParOffre(v).map((o) => [o.nom, o.montant])).toEqual([[TAG.contrats, 3500], [TAG.recharges, 600]]);
  });

  it("ses prix sont dans sa devise seulement", () => {
    expect(forfaitDuContrat(CONTRAT)).toMatchObject({ id: SUR_CONTRAT, prix_devises: { CHF: 3500 }, recharge: { prix_devises: { CHF: 600 } } });
    expect(forfaitDuContrat({ ...CONTRAT, recharge: null }).recharge).toBeNull();
  });
});

describe("les calculs de la facturation", () => {
  it("le prix de la période, au centime comme l'atelier (round de Python), même à égalité", () => {
    expect(prixPeriode(3500, 0, "mensuel")).toBe(3500);
    expect(prixPeriode(349, 20, "annuel")).toBe(3350.4);
    // Calculés par l'atelier (achat_de) : une égalité exacte va au centime pair, le reste au plus proche.
    for (const [mois, remise, annee] of [[0.25, 50, 1.44], [0.75, 50, 4.56], [1.25, 50, 7.44], [333.35, 10, 3600.24], [149.99, 17, 1493.88], [1790, 12.5, 18795]]) {
      expect(prixPeriode(mois, remise, "annuel"), `${mois} moins ${remise} %`).toBe(annee);
    }
    const f = { id: "e", nom: "E", prix_mensuel: 349, conversations: 1, remise_annuelle: 20, recharge: null };
    expect(prixDuForfait(f, "annuel", "CHF", "CHF")).toBe(3350.4);
    expect(prixDuForfait(f, "mensuel", "EUR", "CHF")).toBeNull();
    expect(prixDuForfait(null, "mensuel", "CHF", "CHF")).toBeNull();
  });

  it("ce qui change le prix encaissé : le forfait, le rythme, le prix et la remise du contrat ; pas le seuil ni la date", () => {
    const avant = { forfait: "essentiel", rythme: "mensuel" as const };
    expect(changeLePrix(avant, avant)).toBe(false);
    expect(changeLePrix(null, avant)).toBe(false);
    expect(changeLePrix(avant, { ...avant, rythme: "annuel" })).toBe(true);
    expect(changeLePrix(avant, { ...avant, forfait: "pro" })).toBe(true);
    expect(contratChangeLePrix(CONTRAT, CONTRAT)).toBe(false);
    expect(contratChangeLePrix(CONTRAT, { ...CONTRAT, remise_annuelle: 0 })).toBe(true);
    expect(contratChangeLePrix(null, CONTRAT)).toBe(true);
  });

  it("une facture ne mène qu'à Stripe ; ses dates sont celles de Zurich", () => {
    expect(adresseFacture("https://invoice.stripe.com/i/acct_1/x")).toBe("https://invoice.stripe.com/i/acct_1/x");
    for (const faux of ["https://invoice.stripe.com.pieges.test/", "http://invoice.stripe.com/", "javascript:alert(1)", null]) expect(adresseFacture(faux)).toBeNull();
    expect(jourDe(Date.UTC(2026, 11, 24, 23, 30) / 1000)).toBe("25.12.2026");
    for (const sans of [null, undefined, 0, NaN]) expect(jourDe(sans)).toBeNull();
    expect((["a_payer", "en_retard", "refusee", "payee", "annulee", "brouillon", "irrecouvrable"] as const).filter((statut) => attendPaiement({ statut }))).toEqual(["a_payer", "en_retard", "refusee"]);
  });
});
