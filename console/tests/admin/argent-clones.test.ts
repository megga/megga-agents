import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as credits } from "@/app/api/admin/clones/[id]/credits/route";
import { POST as portail } from "@/app/api/admin/clones/[id]/portail/route";
import { POST as decider } from "@/app/api/admin/clones/[id]/remboursements/[demande]/route";
import { POST as rembourser } from "@/app/api/admin/clones/[id]/rembourser/route";
import { debutDuMois } from "@/app/admin/(espace)/argent/clones";
import { grilleClones, remboursementsDepuis } from "@/lib/admin/argent-clones";
import { abonnement, credits as lesCredits, date, factureStripe, ligneDemande, ligneFacture, lireArgent, lireMontant, lireMotif, nombre, type AbonnementClone } from "@/lib/admin/argent-clones-vue";
import { lireJournal } from "@/lib/admin/journal";
import { TAC } from "@/lib/admin/textes-argent-clones";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// L'argent des clones dans la console de l'équipe (lot 3 de l'audit, 3.6 ; toile v282) : la vue en mots de la toile, et les
// gestes (offrir des crédits, rembourser jusqu'à 50 ou demander l'accord de Thomas au-delà, l'accord par un autre superadmin,
// le portail), à tarifs.regler pour qui voit les clones, chacun au journal. La porte est simulée.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const ID = "t_abcdef123456";
const JOUR = 86_400_000;
const NOW = Date.parse("2026-12-01T10:00:00Z");

/** Une facture de la porte. */
const facture = (o: Record<string, unknown> = {}) => ({ id: "in_abonnement", montant: 2000, devise: "chf", etat: "payee", le: NOW - JOUR, credits: null, rembourse: 0, avoirs: [], ...o });

/**
 * La porte simulée : elle garde les avoirs par clé (une clé rejouée rend le même avoir, comme la #327), tient ce qui reste
 * payé, et sait perdre sa réponse après avoir remboursé (perdre) ou refuser comme Stripe (refusStripe).
 */
const porte = {
  appels: [] as { chemin: string; corps: Record<string, unknown> | null }[],
  factures: [] as Record<string, unknown>[],
  avoirs: {} as Record<string, { avoir: string; montant: number }>,
  perdre: false,
  refusStripe: false,
  /** Retenir la réponse du remboursement jusqu'à ce que l'essai la lâche. */
  retenir: null as Promise<void> | null,
  /** Une réponse imposée à une route de la porte. */
  surcharge: null as { chemin: string; reponse: Response } | null,
};

async function rembourserALaPorte(c: Record<string, unknown>): Promise<Response> {
  if (porte.retenir) await porte.retenir;
  if (porte.refusStripe) return Response.json({ erreur: "remboursement refusé par Stripe" }, { status: 409 });
  const k = String(c.cle);
  if (!porte.avoirs[k]) {
    const f = porte.factures.find((x) => x.id === c.facture);
    if (!f) return Response.json({ erreur: "facture introuvable" }, { status: 404 });
    const reste = Number(f.montant) - Number(f.rembourse);
    if (Number(c.montant) > reste) return Response.json({ erreur: "montant au-delà du payé", reste }, { status: 409 });
    f.rembourse = Number(f.rembourse) + Number(c.montant);
    porte.avoirs[k] = { avoir: `cn_${Object.keys(porte.avoirs).length + 1}`, montant: Number(c.montant) };
  }
  if (porte.perdre) return new Response(null, { status: 502 });
  return Response.json({ ...porte.avoirs[k], devise: "chf", le: NOW });
}

beforeEach(async () => {
  porte.appels.length = 0;
  porte.factures = [facture(), facture({ id: "in_grosse", montant: 19900 })];
  porte.avoirs = {};
  porte.perdre = false;
  porte.refusStripe = false;
  porte.retenir = null;
  porte.surcharge = null;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "cle-admin-essai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const corps = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    porte.appels.push({ chemin: u.pathname, corps });
    if ((init.headers as Record<string, string>).authorization !== "Bearer cle-admin-essai") return new Response(null, { status: 401 });
    if (porte.surcharge?.chemin === u.pathname) return porte.surcharge.reponse.clone();
    if (u.pathname === "/interne/admin/argent")
      return u.searchParams.get("id") === ID
        ? Response.json({ titulaire: ID, pays: "CH", paiement: "test", stripe: true, abonnement: { etat: "actif", offre: "plus", rythme: "mois", devise: "chf", fin: NOW + 20 * JOUR, credits: { inclus: 400, utilises: 120 } }, factures: porte.factures })
        : new Response(null, { status: 404 });
    if (u.pathname === "/interne/admin/rembourser") return await rembourserALaPorte(corps ?? {});
    if (u.pathname === "/interne/admin/credits") return Response.json({ nouveau: true });
    if (u.pathname === "/interne/admin/portail") return Response.json({ url: "https://billing.stripe.com/p/session/test_123" });
    return new Response(null, { status: 404 });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "admin1", role: "administration" });
  await membre(etat.db, { utilisateur: "limite", role: "administration", perimetre: ["garage"] });
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await membre(etat.db, { utilisateur: "thomas", role: "superadmin" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route<P> = (r: Request, ctx: { params: Promise<P> }) => Promise<Response>;
async function appeler<P>(route: Route<P>, qui: string, corps: unknown, params: P) {
  const r = await route(new Request("http://localhost/api/admin/clones/x", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) }), { params: Promise.resolve(params) });
  return { statut: r.status, corps: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}
const cle = () => `cle-${crypto.randomUUID()}`;
const offrir = (qui: string, corps: Record<string, unknown>) => appeler(credits, qui, corps, { id: ID });
const remb = (qui: string, corps: Record<string, unknown>) => appeler(rembourser, qui, { facture: "in_abonnement", motif: "Double prélèvement", cle: cle(), ...corps }, { id: ID });
const decide = (qui: string, geste: string, demande: string) => appeler(decider, qui, { geste }, { id: ID, demande });
const lignes = () => remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z");
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.resultat, l.detail]).reverse();
const vers = (chemin: string) => porte.appels.filter((a) => a.chemin === chemin);
/** Les espaces insécables des prix (« 20 CHF ») lus comme des espaces. */
const blanc = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/[\u00A0\u202F]/g, " "));

describe("la vue de l'argent d'un titulaire (toile v282)", () => {
  const ab = (o: Partial<AbonnementClone>): AbonnementClone => ({ etat: "actif", offre: "plus", rythme: "mois", devise: "chf", fin: null, finEssai: null, arret: null, impayeLe: null, credits: { inclus: 0, recharges: 0, offerts: 0, achetes: 0, usage: 0, utilises: 0, reste: 0 }, ...o });

  it("les dates de la toile : « 24.12 » dans l'année, « 24.11.2027 » au-delà, à Zurich", () => {
    expect(date(Date.parse("2026-12-24T12:00:00Z"), NOW)).toBe("24.12");
    expect(date(Date.parse("2027-11-24T12:00:00Z"), NOW)).toBe("24.11.2027");
    expect(date(Date.parse("2026-12-31T23:30:00Z"), NOW)).toBe("01.01.2027");
  });

  it("l'abonnement en mots : l'essai, le mois, l'année, le refus et la pause, la résiliation, l'accès offert, sans", () => {
    const le = Date.parse("2026-12-24T12:00:00Z");
    expect(abonnement(ab({ fin: le }), NOW)).toEqual({ nom: "Plus, au mois", sous: "Renouvellement le 24.12", souci: false });
    expect(abonnement(ab({ etat: "essai", finEssai: le }), NOW)).toEqual({ nom: "Essai de Plus", sous: "Fin de l'essai le 24.12", souci: false });
    expect(abonnement(ab({ offre: "ultra", rythme: "an", fin: Date.parse("2027-11-24T12:00:00Z") }), NOW).sous).toBe("Renouvellement le 24.11.2027");
    expect(abonnement(ab({ etat: "impaye", impayeLe: Date.parse("2026-11-25T12:00:00Z") }), NOW)).toEqual({ nom: "Plus, au mois", sous: "Paiement refusé le 25.11, pause le 09.12", souci: true });
    // Déjà en pause avant les 14 jours (un abonnement jamais payé) : la pause date du refus.
    expect(abonnement(ab({ etat: "pause", impayeLe: Date.parse("2026-11-25T12:00:00Z") }), NOW).sous).toBe("Paiement refusé le 25.11, pause le 25.11");
    expect(abonnement(ab({ etat: "pause", impayeLe: Date.parse("2026-11-01T12:00:00Z") }), NOW).sous).toBe("Paiement refusé le 01.11, pause le 15.11");
    expect(abonnement(ab({ arret: le }), NOW).sous).toBe("Résilié, accès jusqu'au 24.12");
    expect(abonnement(ab({ etat: "offert", offre: "pro" }), NOW)).toEqual({ nom: "Pro", sous: TAC.accesOffert, souci: false });
    expect(abonnement(ab({ etat: "sans", offre: null }), NOW)).toEqual({ nom: TAC.aucunAbonnement, sous: null, souci: false });
  });

  it("les crédits du mois et les crédits en plus : les offerts, les achetés et l'usage, moins ce qui en a été pris", () => {
    expect(lesCredits({ inclus: 400, recharges: 0, offerts: 0, achetes: 0, usage: 0, utilises: 288, reste: 112 })).toMatchObject({ utilises: 288, total: 400, limite: false, part: 72, enPlus: 0 });
    // 400 compris pris, puis 30 des 100 offerts et 500 achetés.
    expect(lesCredits({ inclus: 400, recharges: 0, offerts: 100, achetes: 500, usage: 0, utilises: 430, reste: 570 })).toMatchObject({ utilises: 400, total: 400, limite: true, part: 100, enPlus: 570 });
  });

  it("une facture en mots : payée, un achat, remboursée en partie ou en entier, refusée, la demande qui attend Thomas", () => {
    const f = lireArgent({ factures: [facture({ le: Date.parse("2026-11-24T12:00:00Z") })] }).factures![0];
    expect(blanc(ligneFacture(f, null, "test", NOW))).toMatchObject({ montant: "20 CHF", sous: "Payée le 24.11", classe: "", reste: 2000, url: "https://dashboard.stripe.com/test/invoices/in_abonnement" });
    const achat = lireArgent({ factures: [facture({ montant: 2500, devise: "eur", credits: 500, le: Date.parse("2026-11-26T12:00:00Z") })] }).factures![0];
    expect(blanc(ligneFacture(achat, null, "reel", NOW))).toMatchObject({ montant: "25 €", sous: "Payée le 26.11, 500 crédits", url: "https://dashboard.stripe.com/invoices/in_abonnement" });
    const avoir = { id: "cn_1", montant: 2000, le: Date.parse("2026-11-24T13:00:00Z"), motif: "Double prélèvement" };
    expect(ligneFacture({ ...f, rembourse: 2000, avoirs: [avoir] }, null, "test", NOW)).toMatchObject({ sous: "Remboursée le 24.11, double prélèvement", reste: 0 });
    expect(blanc(ligneFacture({ ...f, rembourse: 500, avoirs: [{ ...avoir, montant: 500, motif: "Erreur de notre part" }] }, null, "test", NOW))).toMatchObject({ sous: "Remboursé 5 CHF, erreur de notre part", reste: 1500 });
    expect(ligneFacture({ ...f, etat: "refusee" }, null, "test", NOW)).toMatchObject({ sous: "Refusée le 24.11", classe: "souci", reste: 0 });
    const d = { id: "d", facture: f.id, montant: 6000, devise: "eur" as const, motif: "Rétractation", par: "admin1", etat: "attente" as const, accord: null, le: NOW };
    expect(blanc(ligneFacture(f, d, "test", NOW))).toMatchObject({ sous: "Remboursement de 60 € en attente de Thomas", classe: "ecart" });
    expect(blanc(ligneFacture(f, { ...d, etat: "en_cours" }, "test", NOW))).toMatchObject({ sous: "Remboursement de 60 € en cours", classe: "ecart" });
    // Une demande dont la facture n'est plus dans la liste lue : sa ligne à elle.
    expect(blanc(ligneDemande({ ...d, facture: "in_ancienne" }, "test", NOW))).toMatchObject({ id: "in_ancienne", montant: "60 €", sous: "Rétractation, en attente de Thomas", reste: 0 });
    expect(factureStripe("in_x", "coupe")).toBeNull();
  });

  it("la réponse de la porte relue : un champ faux prend la valeur la plus sûre ; une adresse publique n'est jamais gardée", () => {
    const a = lireArgent({ paiement: "autre", abonnement: { etat: "?", offre: "free", credits: { utilises: -4 } }, factures: [facture({ id: "pas-une-facture" }), facture({ url: "https://invoice.stripe.com/x" })] });
    expect(a).toMatchObject({ paiement: "coupe", stripe: false, abonnement: { etat: "ancien", offre: null, credits: { utilises: 0 } } });
    expect(a.factures).toHaveLength(1);
    expect(JSON.stringify(a)).not.toContain("invoice.stripe.com");
    expect(lireArgent({ factures: null }).factures).toBeNull();
  });

  it("les nombres comme les prix : l'espace fine pour les milliers", () => {
    expect(blanc([nombre(2000), nombre(4500), nombre(400), nombre(1000000)])).toEqual(["2 000", "4 500", "400", "1 000 000"]);
  });

  it("le montant tapé et le motif", () => {
    expect(["20", "20,50", "1 990", "12.5", " 7 "].map(lireMontant)).toEqual([2000, 2050, 199000, 1250, 700]);
    for (const x of ["", "0", "-3", "2,555", "abc", "1e3", 12]) expect(lireMontant(x)).toBeNull();
    expect(lireMotif("Rétractation", "x")).toBe("Rétractation");
    expect(lireMotif("Autre", "  Geste après une panne ")).toBe("Geste après une panne");
    expect(lireMotif("Autre", " ")).toBeNull();
    expect(lireMotif("Bon client", "")).toBeNull();
  });

  it("le début du mois de Zurich, en hiver et en été", () => {
    expect(debutDuMois("2026-12-15")).toBe("2026-11-30T23:00:00.000Z");
    expect(debutDuMois("2026-07-03")).toBe("2026-06-30T22:00:00.000Z");
  });
});

describe("les gestes de l'argent d'un titulaire", () => {
  it("offrir des crédits : à tarifs.regler pour qui voit les clones ; 50, 100 ou 500, un motif, une clé ; au journal", async () => {
    expect((await offrir("finance", { credits: 100, motif: "Panne du 30.11", cle: cle() })).statut).toBe(403); // ne voit pas les clones
    expect((await offrir("exploitant", { credits: 100, motif: "Panne du 30.11", cle: cle() })).statut).toBe(403); // pas tarifs.regler
    expect((await offrir("limite", { credits: 100, motif: "Panne du 30.11", cle: cle() })).statut).toBe(403); // un périmètre limité
    expect((await offrir("admin1", { credits: 100, motif: " ", cle: cle() })).statut).toBe(400);
    expect((await offrir("admin1", { credits: 70, motif: "Panne", cle: cle() })).statut).toBe(400);
    expect((await offrir("admin1", { credits: 100, motif: "Panne" })).statut).toBe(400);
    expect(vers("/interne/admin/credits")).toEqual([]);
    const k = cle();
    const r = await offrir("admin1", { credits: 500, motif: "Panne du 30.11", cle: k });
    expect(r).toEqual({ statut: 200, corps: { credits: 500 } });
    expect(vers("/interne/admin/credits").map((a) => a.corps)).toEqual([{ titulaire: ID, credits: 500, cle: k }]);
    expect((await journal()).filter((l) => l[1] === "clones.credits").at(-1)).toEqual(["admin1", "clones.credits", "ok", { credits: 500, motif: "Panne du 30.11" }]);
  });

  it("rembourser jusqu'à 50 : tout de suite, par la porte, avec la clé ; la même clé ne rembourse qu'une fois", async () => {
    const k = cle();
    const r = await remb("admin1", { montant: "20", cle: k });
    expect(r).toEqual({ statut: 200, corps: { fait: true, montant: 2000, devise: "chf" } });
    expect(vers("/interne/admin/rembourser").map((a) => a.corps)).toEqual([{ titulaire: ID, facture: "in_abonnement", montant: 2000, motif: "Double prélèvement", cle: k }]);
    expect((await remb("admin1", { montant: "20", cle: k })).corps).toEqual({ fait: true, montant: 2000, devise: "chf" });
    expect(vers("/interne/admin/rembourser")).toHaveLength(1);
    const l = await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z");
    expect(l).toEqual([expect.objectContaining({ titulaire: ID, montant: 2000, devise: "chf", motif: "Double prélèvement", etat: "fait", par: "admin1", accord: null })]);
    expect((await journal()).filter((l) => l[1] === "clones.remboursement").at(-1)?.[3]).toEqual({ facture: "in_abonnement", montant: 2000, devise: "chf", motif: "Double prélèvement", fait: true });
  });

  it("rembourser : refusé sans motif, au-delà du payé, pour une facture inconnue ou refusée, sans droit", async () => {
    porte.factures = [facture({ rembourse: 1500 }), facture({ id: "in_refusee", etat: "refusee" })];
    expect((await remb("admin1", { montant: "5", motif: "Autre", autre: "" })).statut).toBe(400);
    expect((await remb("admin1", { montant: "abc" })).statut).toBe(400);
    const trop = await remb("admin1", { montant: "6" });
    expect(blanc([trop.statut, trop.corps?.erreur])).toEqual([409, TAC.auDelaDuPaye("5 CHF")]);
    expect((await remb("admin1", { montant: "5", facture: "in_inconnue" })).statut).toBe(404);
    expect((await remb("admin1", { montant: "5", facture: "in_refusee" })).statut).toBe(409);
    expect((await remb("exploitant", { montant: "5" })).statut).toBe(403);
    expect((await remb("limite", { montant: "5" })).statut).toBe(403);
    expect(vers("/interne/admin/rembourser")).toEqual([]);
    // La porte qui refuse au dernier moment (un autre remboursement entre-temps) : sa raison, dite dans les mots de la console.
    porte.surcharge = { chemin: "/interne/admin/rembourser", reponse: Response.json({ erreur: "montant au-delà du payé", reste: 300 }, { status: 409 }) };
    const r = await appeler(rembourser, "admin1", { facture: "in_abonnement", montant: "5", motif: "Rétractation", cle: cle() }, { id: ID });
    expect(blanc([r.statut, r.corps?.erreur])).toEqual([409, TAC.auDelaDuPaye("3 CHF")]);
    expect(await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z")).toEqual([]);
  });

  it("au-delà de 50 : une demande qui attend Thomas ; un autre superadmin l'accorde, la porte rembourse avec la clé de la demande", async () => {
    const r = await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "60", motif: "Rétractation", cle: cle() }, { id: ID });
    expect(r).toEqual({ statut: 200, corps: { fait: false, montant: 6000, devise: "chf" } });
    expect(vers("/interne/admin/rembourser")).toEqual([]);
    // Une seconde demande sur la même facture attend la première.
    expect((await appeler(rembourser, "chef", { facture: "in_grosse", montant: "70", motif: "Rétractation", cle: cle() }, { id: ID })).statut).toBe(409);
    const [d] = await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z");
    expect(d).toMatchObject({ etat: "attente", par: "admin1", montant: 6000 });
    // Pas un superadmin : refusé ; celui qui a demandé ne s'accorde pas à lui-même.
    expect((await appeler(decider, "admin1", { geste: "accorder" }, { id: ID, demande: d.id })).statut).toBe(403);
    expect((await appeler(decider, "thomas", { geste: "autre" }, { id: ID, demande: d.id })).statut).toBe(400);
    const ok = await appeler(decider, "thomas", { geste: "accorder" }, { id: ID, demande: d.id });
    expect(ok).toEqual({ statut: 200, corps: { geste: "accorder" } });
    expect(vers("/interne/admin/rembourser").map((a) => a.corps)).toEqual([{ titulaire: ID, facture: "in_grosse", montant: 6000, motif: "Rétractation", cle: d.id }]);
    expect((await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z"))[0]).toMatchObject({ etat: "fait", accord: "thomas" });
    // Déjà accordée : plus rien à décider.
    expect((await appeler(decider, "chef", { geste: "accorder" }, { id: ID, demande: d.id })).statut).toBe(409);
  });

  it("le superadmin qui demande au-delà de 50 attend un autre superadmin ; la personne qui a demandé peut retirer sa demande", async () => {
    await appeler(rembourser, "chef", { facture: "in_grosse", montant: "60", motif: "Erreur de notre part", cle: cle() }, { id: ID });
    const [d] = await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z");
    expect((await appeler(decider, "chef", { geste: "accorder" }, { id: ID, demande: d.id })).corps?.erreur).toBe(TAC.autrePersonne);
    expect((await appeler(decider, "admin1", { geste: "refuser" }, { id: ID, demande: d.id })).statut).toBe(403);
    expect((await appeler(decider, "chef", { geste: "refuser" }, { id: ID, demande: d.id })).statut).toBe(200);
    expect(await remboursementsDepuis(etat.db, "2000-01-01T00:00:00.000Z")).toEqual([]);
    expect(vers("/interne/admin/rembourser")).toEqual([]);
  });

  it("l'accord dont la réponse se perd reste en cours, et se reprend avec la même clé ; un refus net de Stripe rend l'attente", async () => {
    await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "60", motif: "Rétractation", cle: cle() }, { id: ID });
    const [d] = await lignes();
    porte.perdre = true;
    expect((await decide("thomas", "accorder", d.id)).statut).toBe(502);
    expect((await lignes())[0]).toMatchObject({ etat: "en_cours", accord: "thomas" });
    // En cours, plus de refus possible (l'argent a peut-être déjà été rendu) ; seul un autre superadmin la reprend.
    expect((await decide("admin1", "refuser", d.id)).statut).toBe(409);
    expect((await decide("admin1", "reprendre", d.id)).statut).toBe(403);
    porte.perdre = false;
    expect((await decide("chef", "reprendre", d.id)).statut).toBe(200);
    expect((await lignes())[0]).toMatchObject({ etat: "fait" });
    expect(Object.keys(porte.avoirs)).toEqual([d.id]); // un seul avoir
    // Une autre demande que Stripe refuse : elle revient en attente, à refuser ensuite.
    await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "60", motif: "Rétractation", cle: cle() }, { id: ID });
    const autre = (await lignes()).find((x) => x.etat === "attente")!;
    porte.refusStripe = true;
    const r = await decide("thomas", "accorder", autre.id);
    expect([r.statut, r.corps?.erreur]).toEqual([409, TAC.refuseParStripe]);
    expect((await lignes()).find((x) => x.id === autre.id)).toMatchObject({ etat: "attente", accord: null });
  });

  it("jusqu'à 50 : une réponse perdue laisse la ligne en cours ; la même clé rejouée rend le même avoir et la note faite", async () => {
    const k = cle();
    porte.perdre = true;
    expect((await remb("admin1", { montant: "20", cle: k })).statut).toBe(502);
    expect(await lignes()).toEqual([expect.objectContaining({ id: k, etat: "en_cours" })]);
    porte.perdre = false;
    // Toute la facture est déjà rendue : la console ne refuse pas, la porte rend l'avoir fait sous cette clé.
    expect((await remb("admin1", { montant: "20", cle: k })).corps).toEqual({ fait: true, montant: 2000, devise: "chf" });
    expect(await lignes()).toEqual([expect.objectContaining({ id: k, etat: "fait", montant: 2000 })]);
    expect(Object.keys(porte.avoirs)).toEqual([k]);
    // La même clé avec un autre montant : refusée, rien ne change.
    const autre = await remb("admin1", { montant: "15", cle: k });
    expect([autre.statut, autre.corps?.erreur]).toEqual([409, TAC.montantChange]);
  });

  it("jusqu'à 50 : une ligne en cours dont la fenêtre est fermée se reprend du « … » ; une autre ne s'ouvre pas sur la même facture", async () => {
    porte.perdre = true;
    await remb("admin1", { montant: "10" });
    porte.perdre = false;
    const [l] = await lignes();
    expect((await remb("chef", { montant: "5" })).statut).toBe(409);
    expect((await decide("admin1", "reprendre", l.id)).statut).toBe(200);
    expect((await lignes())[0]).toMatchObject({ etat: "fait", accord: null });
  });

  it("une reprise que la porte refuse avant sa recherche par la clé (paiement fermé) garde la ligne en cours : l'avoir existe peut-être", async () => {
    const k = cle();
    porte.perdre = true;
    await remb("admin1", { montant: "20", cle: k });
    porte.perdre = false;
    const ferme = { chemin: "/interne/admin/rembourser", reponse: Response.json({ erreur: "paiement fermé" }, { status: 409 }) };
    porte.surcharge = ferme;
    // Le refus est dit, en 503 : la fenêtre garde sa clé (un 4xx lui en ferait tirer une autre).
    expect(await decide("admin1", "reprendre", k)).toEqual({ statut: 503, corps: { erreur: TAC.paiementFerme } });
    expect((await remb("admin1", { montant: "20", cle: k })).statut).toBe(503);
    expect(await lignes()).toEqual([expect.objectContaining({ id: k, etat: "en_cours" })]);
    // Une demande accordée, réponse perdue, puis le paiement fermé : elle reste en cours, jamais rendue à l'attente ni refusable.
    await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "60", motif: "Rétractation", cle: cle() }, { id: ID });
    const d = (await lignes()).find((x) => x.etat === "attente")!;
    porte.surcharge = null;
    porte.perdre = true;
    await decide("thomas", "accorder", d.id);
    porte.perdre = false;
    porte.surcharge = ferme;
    expect((await decide("chef", "reprendre", d.id)).statut).toBe(503);
    expect((await lignes()).find((x) => x.id === d.id)).toMatchObject({ etat: "en_cours", accord: "thomas" });
    expect((await decide("admin1", "refuser", d.id)).statut).toBe(409);
    // Une ligne qui ne se reprendra plus : un superadmin la clôt (pas un autre membre) ; la facture se rembourse de nouveau.
    expect((await decide("admin1", "clore", k)).statut).toBe(403);
    expect((await decide("chef", "clore", k)).statut).toBe(200);
    expect((await lignes()).some((x) => x.id === k)).toBe(false);
    expect((await remb("admin1", { montant: "20", cle: k })).statut).toBe(409);
  });

  it("la même clé renvoyée pendant que la porte rembourse : elle attend la même porte, un seul avoir, « fait » après lui seulement", async () => {
    const k = cle();
    let lacher = () => {};
    porte.retenir = new Promise((f) => (lacher = f));
    const premier = remb("admin1", { montant: "20", cle: k });
    while (!(await lignes()).length) await new Promise((f) => setTimeout(f, 5));
    let second: { statut: number } | null = null;
    const envoi = remb("admin1", { montant: "20", cle: k }).then((r) => (second = r));
    await new Promise((f) => setTimeout(f, 20));
    expect(second).toBeNull(); // rien n'est dit avant la réponse de la porte
    lacher();
    expect([(await premier).statut, (await envoi).statut]).toEqual([200, 200]);
    expect(Object.keys(porte.avoirs)).toEqual([k]);
    expect((await lignes())[0]).toMatchObject({ etat: "fait" });
  });

  it("« Clore » pendant que la porte rembourse : l'avoir fait l'emporte, la ligne dit fait", async () => {
    const k = cle();
    porte.perdre = true;
    await remb("admin1", { montant: "20", cle: k });
    porte.perdre = false;
    let lacher = () => {};
    porte.retenir = new Promise((f) => (lacher = f));
    const reprise = decide("admin1", "reprendre", k);
    await new Promise((f) => setTimeout(f, 20));
    expect((await decide("chef", "clore", k)).statut).toBe(200);
    lacher();
    expect((await reprise).statut).toBe(200);
    expect(await lignes()).toEqual([expect.objectContaining({ id: k, etat: "fait" })]);
  });

  it("un motif « Autre » se compte comme la porte le compte ; une grille mal formée ne s'affiche pas", async () => {
    expect(lireMotif("Autre", "😀".repeat(101))).toBeNull();
    expect(lireMotif("Autre", "😀".repeat(100))).toBe("😀".repeat(100));
    expect((await remb("admin1", { montant: "5", motif: "Autre", autre: "😀".repeat(101) })).statut).toBe(400);
    porte.surcharge = { chemin: "/interne/admin/grille", reponse: Response.json({ prix: {} }) };
    await expect(grilleClones()).rejects.toMatchObject({ statut: 502 });
  });

  it("le montant noté est celui que la porte rend", async () => {
    porte.surcharge = { chemin: "/interne/admin/rembourser", reponse: Response.json({ avoir: "cn_9", montant: 1500, devise: "chf", le: NOW }) };
    await remb("admin1", { montant: "20" });
    expect(await lignes()).toEqual([expect.objectContaining({ etat: "fait", montant: 1500 })]);
  });

  it("le seuil de 50 vaut pour la facture : 50 tout de suite, puis tout le reste attend Thomas ; 50,01 d'un coup aussi", async () => {
    expect((await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "50", motif: "Rétractation", cle: cle() }, { id: ID })).corps).toMatchObject({ fait: true });
    expect((await appeler(rembourser, "admin1", { facture: "in_grosse", montant: "1", motif: "Rétractation", cle: cle() }, { id: ID })).corps).toMatchObject({ fait: false });
    porte.factures.push(facture({ id: "in_autre", montant: 19900 }));
    expect((await appeler(rembourser, "admin1", { facture: "in_autre", montant: "50,01", motif: "Rétractation", cle: cle() }, { id: ID })).corps).toMatchObject({ fait: false });
    expect((await lignes()).filter((x) => x.etat === "attente")).toHaveLength(2);
  });

  it("deux demandes au même instant sur la même facture : une seule passe", async () => {
    const [x, y] = await Promise.all([
      appeler(rembourser, "admin1", { facture: "in_grosse", montant: "60", motif: "Rétractation", cle: cle() }, { id: ID }),
      appeler(rembourser, "chef", { facture: "in_grosse", montant: "70", motif: "Rétractation", cle: cle() }, { id: ID }),
    ]);
    expect([x.statut, y.statut].sort()).toEqual([200, 409]);
    expect(await lignes()).toHaveLength(1);
  });

  it("un refus net de Stripe jusqu'à 50 : dit dans les mots de la console, la ligne retirée", async () => {
    porte.refusStripe = true;
    const r = await remb("admin1", { montant: "5" });
    expect([r.statut, r.corps?.erreur]).toEqual([409, TAC.refuseParStripe]);
    expect(await lignes()).toEqual([]);
  });

  it("le portail : une session de Stripe seulement, à tarifs.regler ; noté sans l'adresse", async () => {
    expect((await appeler(portail, "exploitant", {}, { id: ID })).statut).toBe(403);
    expect(await appeler(portail, "admin1", {}, { id: ID })).toEqual({ statut: 200, corps: { url: "https://billing.stripe.com/p/session/test_123" } });
    porte.surcharge = { chemin: "/interne/admin/portail", reponse: Response.json({ url: "https://ailleurs.example/x" }) };
    expect((await appeler(portail, "admin1", {}, { id: ID })).statut).toBe(502);
    expect((await journal()).filter((l) => l[1] === "clones.portail").map((l) => [l[2], l[3]])).toEqual([["refuse 403", null], ["ok", null], ["refuse 502", null]]);
  });
});
