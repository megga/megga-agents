import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AbonnementEspace from "@/app/accueil/[client]/(pages)/abonnement/page";
import { FacturesClient } from "@/app/accueil/[client]/(pages)/abonnement/factures";
import { GesteStripe } from "@/app/accueil/[client]/(pages)/abonnement/stripe";
import { PUT as choisir } from "@/app/api/accueil/[client]/depassement/route";
import { ChoixDepassementClient } from "@/app/accueil/[client]/(pages)/abonnement/depassement";
import { POST as stripe } from "@/app/api/accueil/[client]/stripe/[quoi]/route";
import { choixRecu, plafondSaisi } from "@/lib/depassement";
import type { Base } from "@/lib/donnees/base";
import { adresseStripe, entreesEspace } from "@/lib/espace";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";
import { baseEssai, membre } from "./admin/aides";

// L'abonnement de l'espace du client (lot E4.3) : lu au nom du client, sans revenu ni coût ; son paiement et son portail
// chez Stripe, au client seul, jamais à l'équipe de MEGGA ; le navigateur ne part que vers une adresse de Stripe.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));

const CLIENT = "agence-essai";
const ABONNEMENT = { client: CLIENT, forfait: "Essentiel", rythme: "mensuel", statut: "actif", prix_du_mois: 290, devise: "USD",
  mois: { debut: "2026-11-01" }, enveloppe: 200, consommees: 42, reste: 158, recharges: 0, stripe: { relie: false },
  peut_payer: true, peut_gerer: false };
const simule = { factures: [] as unknown[], abonnement: ABONNEMENT as unknown, url: "https://checkout.stripe.com/c/pay/cs_essai", statut: 200 };
const appels: { methode: string; chemin: string; entetes: Record<string, string>; corps: unknown }[] = [];

beforeEach(async () => {
  appels.length = 0;
  simule.abonnement = ABONNEMENT;
  simule.factures = [];
  simule.url = "https://checkout.stripe.com/c/pay/cs_essai";
  simule.statut = 200;
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const chemin = new URL(url).pathname.replace(`/atelier/clients/${CLIENT}`, "");
    appels.push({ methode: String(init.method), chemin, entetes: init.headers as Record<string, string>, corps: init.body ? JSON.parse(String(init.body)) : null });
    if (chemin.startsWith("/stripe/")) return Response.json({ client: CLIENT, url: simule.url });
    if (chemin === "/depassement") return Response.json({ client: CLIENT, choix: "usage" });
    if (chemin === "/factures") return Response.json({ client: CLIENT, factures: simule.factures });
    if (simule.statut !== 200) return Response.json({ erreur: "aucun abonnement" }, { status: simule.statut });
    return Response.json(simule.abonnement);
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  etat.qui = "client";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const html = (n: unknown) => renderToStaticMarkup(n as ReactNode);
const page = () => AbonnementEspace({ params: Promise.resolve({ client: CLIENT }) } as never);
const requete = (qui: string | null, origine = "http://localhost") =>
  new Request(`http://localhost/api/accueil/${CLIENT}/stripe/lien`, { method: "POST", headers: { origin: origine, ...(qui ? { "x-essai-qui": qui } : {}) } });
const cible = (quoi: string, client = CLIENT) => ({ params: Promise.resolve({ client, quoi }) });
function geste(n: unknown): ReactElement<{ quoi: string }> | null {
  if (Array.isArray(n)) return n.map(geste).find(Boolean) ?? null;
  if (!isValidElement(n)) return null;
  const el = n as ReactElement<Record<string, unknown>>;
  return el.type === GesteStripe ? (el as ReactElement<{ quoi: string }>) : Object.values(el.props).map(geste).find(Boolean) ?? null;
}

const ChoixDepassementClientRendu = (depassement: Parameters<typeof ChoixDepassementClient>[0]["depassement"]) =>
  createElement(ChoixDepassementClient, { client: CLIENT, depassement, devise: "USD" });

describe("l'abonnement de l'espace", () => {
  it("au client seul dans le menu", () => {
    expect(entreesEspace(CLIENT).map((e) => e.ecran)).toContain("abonnement");
    expect(entreesEspace(CLIENT, true).map((e) => e.ecran)).not.toContain("abonnement");
  });

  it("le forfait, le statut, le mois et le prix, lus au nom du client ; payer, puis gérer son paiement", async () => {
    const arbre = await page();
    const h = html(arbre);
    for (const t of ["Essentiel, mensuel", T.statuts.actif, "42 sur 200"]) expect(h, t).toContain(t);
    expect(geste(arbre)?.props.quoi).toBe("lien");
    simule.abonnement = { ...ABONNEMENT, stripe: { relie: true }, peut_payer: false, peut_gerer: true };
    expect(geste(await page())?.props.quoi).toBe("portail");
    // Payé autrement (virement), ou rien à gérer : aucun bouton ; l'annuel dit qu'il se paie à l'année.
    simule.abonnement = { ...ABONNEMENT, rythme: "annuel", peut_payer: false, peut_gerer: false };
    const sans = await page();
    expect(geste(sans)).toBeNull();
    expect(html(sans)).toContain(T.prixParMoisAnnuel.replaceAll("'", "&#x27;"));
    for (const a of appels) expect(a.entetes).toMatchObject({ authorization: "Bearer jeton-megga", "x-megga-client": CLIENT });
  });

  it("payé sur facture : il le dit, sans bouton de carte ; un retard et une fin prévue se lisent en tête", async () => {
    const le = (j: string) => Date.parse(`${j}T12:00:00Z`) / 1000;
    simule.abonnement = { ...ABONNEMENT, statut: "retard", stripe: { relie: true, encaissement: "facture", fin_prevue: le("2027-02-07") }, retard_depuis: le("2027-01-20"),
      recharges_conversations: 1000, peut_payer: false, peut_gerer: true };
    const h = html(await page());
    expect(h).toContain(T.gererPaiementFacture);
    expect(h).not.toContain(T.gererPaiementDetail);
    for (const t of [T.parFacture, T.retardPaiement("20.01.2027"), T.finAbonnement("07.02.2027"), T.statuts.retard]) expect(h, t).toContain(t.replaceAll("'", "&#x27;"));
    expect(h).toContain(T.rechargesDuMois(TA.nombre(1000)).replaceAll("'", "&#x27;"));
    // Un atelier d'avant le 25.12.2026 n'en dit rien : ni retard, ni fin, ni recharge.
    simule.abonnement = ABONNEMENT;
    const avant = html(await page());
    for (const t of ["en retard depuis", "s&#x27;arrête le", "recharges du mois", T.parFacture]) expect(avant, t).not.toContain(t);
  });

  it("ses factures, lues en son nom : à régler chez Stripe, le PDF ; une adresse d'ailleurs n'est pas un lien", async () => {
    const f = { id: "in_1", numero: "MEGGA-0001", quand: Date.UTC(2027, 0, 7) / 1000, echeance: Date.UTC(2027, 1, 6) / 1000, statut: "a_payer", montant: 349, reste: 349, devise: "CHF",
      lien: "https://invoice.stripe.com/i/1", pdf: "https://pay.stripe.com/invoice/1/pdf" };
    simule.factures = [{ ...f, reste: 149 }, { ...f, id: "in_2", numero: "MEGGA-0002", statut: "payee", reste: 0, lien: "https://pieges.test/i", pdf: null }];
    const h = html(await FacturesClient({ client: CLIENT }));
    for (const t of [`MEGGA-0001, ${TA.montantEn(349, "CHF")}`, `Du 07.01.2027, à payer avant le 06.02.2027, reste ${TA.montantEn(149, "CHF")}`, T.statutsFacture.a_payer, T.statutsFacture.payee, 'href="https://invoice.stripe.com/i/1"',
      'href="https://pay.stripe.com/invoice/1/pdf"', T.reglerFacture]) expect(h, t).toContain(t);
    expect(h).not.toContain("pieges.test");
    expect(h.match(/à payer avant/g)).toHaveLength(1);
    expect(appels.at(-1)).toMatchObject({ methode: "GET", chemin: "/factures", entetes: { "x-megga-client": CLIENT } });
    simule.factures = [];
    expect(html(await FacturesClient({ client: CLIENT }))).toContain(T.aucuneFacture);
  });

  it("les conversations épuisées : choisir avant de payer, sans rien de coché ; puis le choix, le mois en cours et l'arrêt se lisent", async () => {
    const d = { choix: null, disponible: true, suspendu: false, conversations: null, montant: null };
    simule.abonnement = { ...ABONNEMENT, depassement: d };
    const avant = await page();
    expect(geste(avant)).toBeNull(); // pas de bouton de paiement sans choix
    const e = (t: string) => t.replaceAll("'", "&#x27;");
    for (const t of [T.depassementTitre, T.depassementAChoisir, T.depassementUsageDetail, T.depassementArretDetail]) expect(html(avant), t).toContain(e(t));
    expect(html(avant)).not.toContain("checked");
    simule.abonnement = { ...ABONNEMENT, depassement: { ...d, choix: "arret", suspendu: true, conversations: 3, montant: 3.24 } };
    const apres = await page();
    expect(geste(apres)?.props.quoi).toBe("lien");
    expect(html(apres).match(/checked/g)).toHaveLength(1);
    expect(html(apres)).toContain(e(T.agentSuspendu));
    expect(html(apres)).toContain(e(T.depassementEnCours("3", TA.montantEn(3.24, "USD"))));
    // Pas proposé et rien de choisi : rien ne s'affiche, et le paiement reste ouvert.
    simule.abonnement = { ...ABONNEMENT, depassement: { ...d, disponible: false } };
    const sans = await page();
    expect(html(sans)).not.toContain(e(T.depassementTitre));
    expect(geste(sans)?.props.quoi).toBe("lien");
    expect(html(ChoixDepassementClientRendu({ ...d, choix: "usage", impaye: true }))).toContain(e(T.depassementImpaye));
    // Plus proposé : l'arrêt reste possible, l'usage non.
    expect(html(ChoixDepassementClientRendu({ ...d, choix: "arret", disponible: false })).match(/disabled=""/g)).toHaveLength(1);
    // Un tarif manque : le nombre se dit, sans montant inventé.
    expect(html(ChoixDepassementClientRendu({ ...d, choix: "usage", conversations: 3 }))).toContain(e(T.depassementEnCours("3", null)));
  });

  it("la route du choix : au client seul, deux valeurs, au nom du client", async () => {
    const put = (qui: string, choix: unknown, origine = "http://localhost") => choisir(new Request(`http://localhost/api/accueil/${CLIENT}/depassement`, {
      method: "PUT", headers: { origin: origine, "x-essai-qui": qui, "content-type": "application/json" }, body: JSON.stringify({ choix }) }), { params: Promise.resolve({ client: CLIENT }) });
    expect((await put("chef", "usage")).status).toBe(403);
    expect((await put("client", "autre")).status).toBe(400);
    expect((await put("client", "usage", "https://ailleurs.test")).status).toBe(403);
    expect(appels).toEqual([]);
    expect((await put("client", "usage")).status).toBe(200);
    expect(appels).toMatchObject([{ methode: "PUT", chemin: "/depassement", corps: { choix: "usage" }, entetes: { "x-megga-client": CLIENT } }]);
  });

  it("le plafond : son champ avec le paiement à l'usage, le total avec l'abonnement, et l'arrêt une fois atteint", async () => {
    const e = (t: string) => t.replaceAll("'", "&#x27;");
    const d = { choix: "usage" as const, disponible: true, suspendu: true, conversations: 3, montant: 410, plafond: 410, plafond_atteint: true };
    simule.abonnement = { ...ABONNEMENT, prix_du_mois: 490, devise: "CHF", depassement: d };
    const vu = html(await page());
    for (const t of [T.plafond("CHF"), T.plafondAide, T.plafondAtteint, T.plafondTotal(TA.montantEn(900, "CHF"))]) expect(vu, t).toContain(e(t));
    expect(vu).toContain('value="410"');
    expect(vu).not.toContain(e(T.agentSuspendu));
    expect(vu).not.toContain(T.depassementEnregistrer); // rien n'a changé
    expect(html(ChoixDepassementClientRendu({ ...d, plafond: 5 }))).not.toContain("vous payez au plus"); // sans prix, aucun total
    simule.abonnement = { ...ABONNEMENT, prix_du_mois: 490, devise: "CHF", depassement: { ...d, plafond: 5 } };
    expect(html(await page())).toContain(e(T.plafondTotalEnsuite(TA.montantEn(495, "CHF")))); // 410 déjà dépensés ce mois-ci
    simule.abonnement = { ...ABONNEMENT, rythme: "annuel", depassement: d };
    expect(html(await page())).not.toContain("vous payez au plus"); // payé à l'année : aucun total par mois
    expect(html(ChoixDepassementClientRendu({ ...d, choix: "arret" }))).not.toContain(e(T.plafondAide));
  });

  it("un plafond se lit comme on l'écrit, et la route ne laisse passer qu'un montant", async () => {
    expect(["", "  ", "410", "1 200,50", "1'200.5", "1\u202f200"].map(plafondSaisi)).toEqual([null, null, 410, 1200.5, 1200.5, 1200]);
    for (const s of ["0", "0,99", "-5", "abc", "1,234", "1e5", "1000001", "Infinity"]) expect(plafondSaisi(s), s).toBeUndefined();
    expect(choixRecu({ choix: "usage" })).toEqual({ choix: "usage" });
    expect(choixRecu({ choix: "usage", plafond: null })).toEqual({ choix: "usage", plafond: null });
    expect(choixRecu({ choix: "arret", plafond: 5 })).toEqual({ choix: "arret" });
    for (const plafond of ["410", 0, -1, NaN, true, 1_000_001]) expect(choixRecu({ choix: "usage", plafond })).toBeNull();
    const put = (corps: unknown) => choisir(new Request(`http://localhost/api/accueil/${CLIENT}/depassement`, {
      method: "PUT", headers: { origin: "http://localhost", "x-essai-qui": "client", "content-type": "application/json" }, body: JSON.stringify(corps) }), { params: Promise.resolve({ client: CLIENT }) });
    expect((await put({ choix: "usage", plafond: "410" })).status).toBe(400);
    expect((await put({ choix: "usage", plafond: 410 })).status).toBe(200);
    expect(appels.map((a) => a.corps)).toEqual([{ choix: "usage", plafond: 410 }]);
  });

  it("sans abonnement, une phrase ; à l'équipe de MEGGA, la page n'existe pas", async () => {
    simule.statut = 404;
    expect(html(await page())).toContain(T.sansAbonnement.replaceAll("'", "&#x27;"));
    etat.qui = "chef";
    appels.length = 0;
    await expect(page()).rejects.toThrow("404");
    expect(appels).toEqual([]);
  });

  it("la route : au nom du client, une adresse de Stripe seulement ; refusée à MEGGA et ailleurs, avant tout appel", async () => {
    const r = await stripe(requete("client"), cible("lien"));
    expect([r.status, await r.json()]).toEqual([200, { url: "https://checkout.stripe.com/c/pay/cs_essai" }]);
    expect(appels.map((a) => `${a.methode} ${a.chemin}`)).toEqual(["POST /stripe/lien"]);
    expect(appels[0].corps).toEqual({}); // hors https, aucune adresse de retour : celle de MEGGA
    appels.length = 0;
    vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
    await stripe(requete("client", "https://console.megga.ai"), cible("portail"));
    expect(appels[0].corps).toEqual({ retour: `https://console.megga.ai/accueil/${CLIENT}/abonnement` });
    appels.length = 0;
    expect((await stripe(requete("chef"), cible("lien"))).status).toBe(403);
    expect((await stripe(requete("client"), cible("autre"))).status).toBe(404);
    expect((await stripe(requete("client"), cible("lien", "autre-client"))).status).toBe(404);
    expect((await stripe(requete(null), cible("lien"))).status).toBe(401);
    expect((await stripe(requete("client", "https://ailleurs.test"), cible("portail"))).status).toBe(403);
    expect(appels).toEqual([]);
    simule.url = "https://pieges.test/stripe";
    expect((await stripe(requete("client"), cible("portail"))).status).toBe(502);
    expect(adresseStripe("https://billing.stripe.com/p/session/x")).toBe("https://billing.stripe.com/p/session/x");
    expect(adresseStripe("https://checkout.stripe.com.pieges.test/")).toBeNull();
  });
});
