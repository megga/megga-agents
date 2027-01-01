import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EcranParrainage as EcranEntreprise } from "@/app/accueil/[client]/(pages)/parrainage/parrainage";
import { EcranParrainage as EcranTitulaire } from "@/app/clone/parrainage/ecran";
import { GET as lireAtelier, POST as codeAtelier, PUT as parrainAtelier } from "@/app/api/accueil/[client]/parrainage/route";
import { GET as lireClone, POST as codeClone } from "@/app/api/clone/parrainage/route";
import { lireJournal } from "@/lib/admin/journal";
import { oublierSessions } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import {
  codeValable, lienParrainage, normaliserCode, reglageDe, reglageValable, suiteParrainage, totauxDe, vueAdmin, vueAtelier, vueClone,
} from "@/lib/parrainage";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { acces, baseEssai, membre } from "./admin/aides";

// Le parrainage côté clients (docs/parrainage.md) : la lecture des codes, des liens et des vues de la porte et de l'atelier ;
// la route du titulaire (relire, nouveau code) ; celle de l'entreprise, à elle seule (relire, nouveau code, le code de son
// parrain), chaque geste au journal. La porte et l'atelier sont simulés.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, titulaire: "t_essai" as string | null }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const CLIENT = "agence-essai";
const VUE_CLONE = { code: "ABCD2345", lien_chemin: "/clone/inscription?parrain=ABCD2345", credits: { parrain: 100, filleul: 100 }, plafond: 10,
  annee: { recompenses: 2, restants: 8 }, inscrits: 5, recompenses: 3, suspendu: false };
const VUE_ATELIER = { code: "WXYZ6789", message: "Avec mon code WXYZ6789, 100 conversations offertes.",
  reglage: { actif: true, conversations_parrain: 100, conversations_filleul: 100, plafond_annuel: 10 }, annee: { recompenses: 1, restants: 9 },
  inscrits: 4, recompenses: 1, suspendu: false, parrain: null, peut_saisir: true };

const simule = { statut: 200, reponse: undefined as unknown, appels: [] as { hote: string; methode: string; chemin: string; corps: unknown; entetes: Record<string, string> }[] };

beforeEach(async () => {
  oublierSessions();
  etat.titulaire = "t_essai";
  simule.statut = 200;
  simule.reponse = undefined;
  simule.appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
    simule.appels.push({ hote: u.host, methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined,
      entetes: (init.headers ?? {}) as Record<string, string> });
    if (simule.statut !== 200) return Response.json({ erreur: "refus de l'essai" }, { status: simule.statut });
    return Response.json(simule.reponse ?? (u.host === "porte.test" ? VUE_CLONE : VUE_ATELIER));
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("les codes et les liens", () => {
  it("un code se tape en majuscules, dans l'alphabet sans confusion, 8 caractères au plus", () => {
    expect(normaliserCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normaliserCode("oil01abcdefghjk")).toBe("ABCDEFGH"); // O, I, L, 0, 1 n'en sont pas
    expect(normaliserCode(42)).toBe("");
    expect(codeValable("ABCD2345")).toBe(true);
    for (const c of ["ABCD234", "ABCD23450", "ABCD234O", "abcd2345", null]) expect(codeValable(c), String(c)).toBe(false);
  });

  it("le lien : l'origine de l'espace client et le chemin de la porte, sinon celui de l'inscription ; jamais une autre adresse", () => {
    expect(lienParrainage("https://app.megga.ai/", "/clone/inscription?parrain=ABCD2345", "ABCD2345")).toBe("https://app.megga.ai/clone/inscription?parrain=ABCD2345");
    expect(lienParrainage("https://app.megga.ai", null, "ABCD2345")).toBe("https://app.megga.ai/clone/inscription?parrain=ABCD2345");
    expect(lienParrainage("https://app.megga.ai", "//ailleurs.example/x", "ABCD2345")).toBe("https://app.megga.ai/clone/inscription?parrain=ABCD2345");
    expect(lienParrainage("https://app.megga.ai", "https://ailleurs.example", null)).toBeNull();
    expect(lienParrainage(null, "/clone/inscription?parrain=ABCD2345", "ABCD2345")).toBeNull();
  });

  it("la création d'un client passe l'issue du code à l'écran suivant, et rien d'autre", () => {
    expect(suiteParrainage("rattache")).toBe("?parrainage=rattache");
    expect(suiteParrainage("ignore")).toBe("?parrainage=ignore");
    expect(suiteParrainage("<b>x</b>")).toBe("");
    expect(suiteParrainage(undefined)).toBe("");
  });
});

describe("les vues", () => {
  it("du titulaire : telle quelle ; suspendu, ni code ni lien ; un nombre absent reste inconnu", () => {
    expect(vueClone(VUE_CLONE)).toEqual(VUE_CLONE);
    const s = vueClone({ ...VUE_CLONE, code: null, lien_chemin: null, suspendu: true, inscrits: "5" });
    expect([s.code, s.lien_chemin, s.suspendu, s.inscrits]).toEqual([null, null, true, null]);
    expect(vueClone(null).credits).toEqual({ parrain: null, filleul: null });
  });

  it("de l'entreprise : les montants du réglage, le message prêt, l'état de son parrain seulement", () => {
    const v = vueAtelier({ ...VUE_ATELIER, parrain: { etat: "inscrit", code: "SECRET23" }, peut_saisir: false });
    expect(v).toMatchObject({ actif: true, code: "WXYZ6789", message: VUE_ATELIER.message, conversations: { parrain: 100, filleul: 100 }, plafond: 10,
      inscrits: 4, parrain: { etat: "inscrit" }, peut_saisir: false });
    expect(v.parrain).toEqual({ etat: "inscrit" });
    expect(vueAtelier({ ...VUE_ATELIER, reglage: { ...VUE_ATELIER.reglage, actif: false }, message: null })).toMatchObject({ actif: false, message: null });
  });

  it("de MEGGA : l'atelier en secondes, la porte en ISO ; les codes suspendus ; les totaux refaits sur des lignes", () => {
    const atelier = vueAdmin({
      reglage: { actif: false, conversations_parrain: 50, conversations_filleul: 20, plafond_annuel: 5 },
      totaux: { codes: 3, inscrits: 1, recompenses: 1, plafond: 0, refuses: 1, conversations_donnees: 150, faux: "x" },
      suspendus: ["garage-essai", 4],
      parrainages: [
        { filleul: "boulangerie", parrain: "garage-essai", etat: "recompense", motif: null, cree_le: 1_764_201_600.5, paye_le: 1_764_288_000 },
        { filleul: "fleuriste", parrain: null, etat: "refuse", motif: "megga", cree_le: 1_764_201_600, paye_le: null },
        { parrain: "sans-filleul" },
      ],
    });
    expect(atelier.reglage).toEqual({ actif: false, conversations_parrain: 50, conversations_filleul: 20, plafond_annuel: 5 });
    expect(atelier.totaux).toEqual({ codes: 3, inscrits: 1, recompenses: 1, plafond: 0, refuses: 1, conversations_donnees: 150 });
    expect(atelier.suspendus).toEqual(["garage-essai"]);
    expect(atelier.lignes.map((l) => [l.filleul, l.etat, l.cree_le?.slice(0, 10), l.paye_le?.slice(0, 10) ?? null])).toEqual([
      ["boulangerie", "recompense", "2025-11-27", "2025-11-28"],
      ["fleuriste", "refuse", "2025-11-27", null],
    ]);
    expect(totauxDe(atelier.lignes)).toEqual({ inscrits: 0, recompenses: 1, plafond: 0, refuses: 1 });
    const porte = vueAdmin({ totaux: { inscrits: 1 }, parrainages: [{ filleul: "t_b", parrain: "t_a", code: "ABCD2345", etat: "inscrit", cree_le: "2026-11-27T10:00:00.000Z" }] });
    expect([porte.reglage, porte.suspendus, porte.lignes[0].cree_le, porte.lignes[0].code]).toEqual([null, null, "2026-11-27T10:00:00.000Z", "ABCD2345"]);
  });

  it("le réglage : celui du dossier par défaut ; envoyé, quatre champs entiers et bornés", () => {
    expect(reglageDe({})).toEqual({ actif: true, conversations_parrain: 100, conversations_filleul: 100, plafond_annuel: 10 });
    expect(reglageValable({ actif: true, conversations_parrain: 100, conversations_filleul: 0, plafond_annuel: 10 })).toBe(true);
    for (const r of [
      { actif: "oui", conversations_parrain: 100, conversations_filleul: 100, plafond_annuel: 10 },
      { actif: true, conversations_parrain: 1.5, conversations_filleul: 100, plafond_annuel: 10 },
      { actif: true, conversations_parrain: -1, conversations_filleul: 100, plafond_annuel: 10 },
      { actif: true, conversations_parrain: 100, conversations_filleul: 100_000, plafond_annuel: 10 },
      { actif: true, conversations_parrain: 100, conversations_filleul: 100, plafond_annuel: 10, autre: 1 },
      { actif: true },
    ]) expect(reglageValable(r), JSON.stringify(r)).toBe(false);
  });
});

describe("les écrans", () => {
  const html = (n: React.ReactElement) => renderToStaticMarkup(n);

  it("du titulaire : le lien, le code, les nombres et la phrase sur la confidentialité ; suspendu, ni lien ni geste", () => {
    const h = html(createElement(EcranTitulaire, { utilisateur: "compte", initial: vueClone(VUE_CLONE), origine: "https://app.megga.ai" }));
    for (const t of ["https://app.megga.ai/clone/inscription?parrain=ABCD2345", TC.votreCode("ABCD2345"), TC.changerCode, TC.copierLien, TC.parrainageConfidentialite])
      expect(h, t).toContain(t.replaceAll("'", "&#x27;"));
    const s = html(createElement(EcranTitulaire, { utilisateur: "compte", initial: vueClone({ ...VUE_CLONE, code: null, lien_chemin: null, suspendu: true }), origine: "https://app.megga.ai" }));
    expect(s).toContain(TC.parrainageSuspendu);
    for (const t of ["/clone/inscription", TC.changerCode, TC.copierLien, TC.creerCode]) expect(s, t).not.toContain(t);
  });

  it("de l'entreprise : le code et le message ; le champ du code d'un parrain tant qu'il peut le saisir ; suspendu, aucun geste", () => {
    const h = html(createElement(EcranEntreprise, { client: CLIENT, initial: vueAtelier(VUE_ATELIER) }));
    for (const t of ["WXYZ6789", T.copierMessage, T.changerCode, T.recommande]) expect(h, t).toContain(t);
    const s = html(createElement(EcranEntreprise, { client: CLIENT, initial: vueAtelier({ ...VUE_ATELIER, message: null, suspendu: true, peut_saisir: false, parrain: { etat: "recompense" } }) }));
    expect(s).toContain(T.codeSuspendu);
    expect(s).toContain(T.etatsFilleul.recompense.replaceAll("'", "&#x27;"));
    for (const t of [T.copierMessage, T.changerCode, T.recommande]) expect(s, t).not.toContain(t);
  });
});

const porteAppels = () => simule.appels.filter((a) => a.hote === "porte.test").map((a) => `${a.methode} ${a.chemin}`);
const ecritClone = (corps: unknown, origine = "http://localhost") =>
  new Request("http://localhost/api/clone/parrainage", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("la route du parrainage d'un titulaire", () => {
  it("au titulaire de la session seul ; un nouveau code seulement depuis la console, avec son geste", async () => {
    etat.titulaire = null;
    expect((await lireClone(new Request("http://localhost/api/clone/parrainage"))).status).toBe(401);
    expect((await codeClone(ecritClone({ geste: "code" }))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await codeClone(ecritClone({ geste: "code" }, "https://pirate.example"))).status).toBe(403);
    expect((await codeClone(ecritClone({ geste: "autre" }))).status).toBe(400);
    expect(porteAppels()).toEqual([]);
    expect(await (await lireClone(new Request("http://localhost/api/clone/parrainage"))).json()).toEqual(VUE_CLONE);
    simule.reponse = { ...VUE_CLONE, code: "NEWC2345", lien_chemin: "/clone/inscription?parrain=NEWC2345" };
    expect(await (await codeClone(ecritClone({ geste: "code" }))).json()).toMatchObject({ code: "NEWC2345" });
    expect(porteAppels()).toEqual(["GET /parrainage", "POST /parrainage/code"]);
  });

  it("un code suspendu par MEGGA : 409 et sa phrase ; une panne de la porte : 503", async () => {
    simule.statut = 409;
    const r = await codeClone(ecritClone({ geste: "code" }));
    expect([r.status, await r.json()]).toEqual([409, { erreur: TC.parrainageSuspendu }]);
    simule.statut = 500;
    expect((await lireClone(new Request("http://localhost/api/clone/parrainage"))).status).toBe(503);
  });
});

const atelierAppels = () => simule.appels.filter((a) => a.hote === "atelier.test");
const cible = { params: Promise.resolve({ client: CLIENT }) };
const versAtelier = (methode: string, qui: string | null, corps?: unknown, origine = "http://localhost") =>
  new Request(`http://localhost/api/accueil/${CLIENT}/parrainage`, {
    method: methode,
    headers: { origin: origine, "content-type": "application/json", ...(qui ? { "x-essai-qui": qui } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.resultat, l.detail]).reverse();

describe("la route du parrainage d'une entreprise", () => {
  it("au client seul, au nom du client ; jamais à l'équipe de MEGGA", async () => {
    expect((await lireAtelier(versAtelier("GET", null), cible)).status).toBe(401);
    expect((await lireAtelier(versAtelier("GET", "chef"), cible)).status).toBe(403);
    expect((await codeAtelier(versAtelier("POST", "chef", { geste: "code" }), cible)).status).toBe(403);
    expect(atelierAppels()).toEqual([]);
    const r = await lireAtelier(versAtelier("GET", "client"), cible);
    expect(await r.json()).toEqual(vueAtelier(VUE_ATELIER));
    expect(atelierAppels()[0]).toMatchObject({ methode: "GET", chemin: `/atelier/clients/${CLIENT}/parrainage` });
    expect(atelierAppels()[0].entetes["x-megga-client"]).toBe(CLIENT);
  });

  it("un nouveau code, puis le code d'un parrain : la vue rendue par l'atelier ; chaque geste au journal", async () => {
    expect((await codeAtelier(versAtelier("POST", "client", { geste: "autre" }), cible)).status).toBe(400);
    expect((await codeAtelier(versAtelier("POST", "client", { geste: "code" }, "https://pirate.example"), cible)).status).toBe(403);
    simule.reponse = { ...VUE_ATELIER, code: "NEWC2345" };
    expect(await (await codeAtelier(versAtelier("POST", "client", { geste: "code" }), cible)).json()).toMatchObject({ code: "NEWC2345" });
    const r = await parrainAtelier(versAtelier("PUT", "client", { code: "abc" }), cible);
    expect([r.status, await r.json()]).toEqual([400, { erreur: T.codeIncomplet }]);
    simule.reponse = { ...VUE_ATELIER, parrain: { etat: "inscrit" }, peut_saisir: false };
    expect(await (await parrainAtelier(versAtelier("PUT", "client", { code: " abcd2345" }), cible)).json()).toMatchObject({ parrain: { etat: "inscrit" }, peut_saisir: false });
    expect(atelierAppels().map((a) => [a.methode, a.chemin, a.corps])).toEqual([
      ["POST", `/atelier/clients/${CLIENT}/parrainage/code`, {}],
      ["PUT", `/atelier/clients/${CLIENT}/parrain`, { code: "ABCD2345" }],
    ]);
    expect((await journal()).filter((l) => String(l[1]).startsWith("accueil.parrain"))).toEqual([
      ["client", "accueil.parrainage_code", "refuse 400", null],
      ["client", "accueil.parrainage_code", "refuse 403", null],
      ["client", "accueil.parrainage_code", "ok", null],
      ["client", "accueil.parrain", "refuse 400", { code: null }],
      ["client", "accueil.parrain", "ok", { code: "ABCD2345" }],
    ]);
  });

  it("un refus de l'atelier dit sa raison (déjà un parrain, code inconnu)", async () => {
    simule.statut = 409;
    const r = await parrainAtelier(versAtelier("PUT", "client", { code: "ABCD2345" }), cible);
    expect([r.status, await r.json()]).toEqual([409, { erreur: "refus de l'essai" }]);
  });
});
