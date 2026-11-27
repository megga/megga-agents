import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as creerClient } from "@/app/api/admin/clients/route";
import { PUT as codeClient } from "@/app/api/admin/clients/[id]/parrainage/code/route";
import { POST as refuserClient } from "@/app/api/admin/clients/[id]/parrainage/refuser/route";
import { POST as codeClone } from "@/app/api/admin/clones/parrainage/code/route";
import { POST as refuserClone } from "@/app/api/admin/clones/parrainage/refuser/route";
import { PUT as regler } from "@/app/api/admin/parrainage/route";
import { oublier } from "@/lib/admin/atelier";
import { lireJournal } from "@/lib/admin/journal";
import { bornerParrainages } from "@/lib/admin/payants";
import { TCA } from "@/lib/admin/textes-clones";
import { TP } from "@/lib/admin/textes-parrainage";
import type { Base } from "@/lib/donnees/base";
import { vueAdmin } from "@/lib/parrainage";
import { acces, baseEssai, membre } from "./aides";

// Le parrainage dans l'admin (docs/parrainage.md) : le réglage (périmètre complet), refuser un parrainage et suspendre un
// code, pour les entreprises (tarifs.regler, le client du périmètre) comme pour les clones (clones.gerer, des identifiants
// opaques) ; le code donné à la création d'un client ; chaque geste au journal. L'atelier et la porte sont simulés.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const simule = { statut: 200, reponse: {} as unknown, appels: [] as { hote: string; methode: string; chemin: string; corps: unknown; cle: string }[] };

beforeEach(async () => {
  oublier();
  simule.statut = 200;
  simule.reponse = {};
  simule.appels.length = 0;
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "cle-admin-essai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    simule.appels.push({ hote: u.host, methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined,
      cle: (init.headers as Record<string, string>).authorization });
    if (simule.statut !== 200) return Response.json({ erreur: "refus de l'essai" }, { status: simule.statut });
    return Response.json(simule.reponse, { status: 200 });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "finance-limitee", role: "finance", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (methode: string, qui: string, corps: unknown) =>
  new Request("http://localhost/api/admin/x", { method: methode, headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) });
const sans = { params: Promise.resolve({}) };
const pour = (id: string) => ({ params: Promise.resolve({ id }) });
const appels = () => simule.appels.map((a) => [a.hote, a.methode, a.chemin, a.corps]);
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.resultat, l.cible, l.detail]).reverse();
const REGLAGE = { actif: true, conversations_parrain: 150, conversations_filleul: 50, plafond_annuel: 12 };

describe("le parrainage des entreprises dans l'admin", () => {
  it("le réglage : tarifs.regler sur un périmètre complet, quatre nombres bornés ; au journal", async () => {
    expect((await regler(requete("PUT", "lecteur", REGLAGE), sans)).status).toBe(403);
    expect((await regler(requete("PUT", "finance-limitee", REGLAGE), sans)).status).toBe(403);
    const mauvais = await regler(requete("PUT", "finance", { ...REGLAGE, plafond_annuel: -1 }), sans);
    expect([mauvais.status, await mauvais.json()]).toEqual([400, { erreur: TP.reglageInvalide }]);
    expect(appels()).toEqual([]);
    simule.reponse = REGLAGE;
    const r = await regler(requete("PUT", "finance", REGLAGE), sans);
    expect([r.status, await r.json()]).toEqual([200, REGLAGE]);
    expect(appels()).toEqual([["atelier.test", "PUT", "/atelier/parrainage", REGLAGE]]);
    expect((await journal()).filter((l) => l[1] === "parrainage.regler").map((l) => [l[0], l[2]])).toEqual([
      ["lecteur", "refuse 403"], ["finance-limitee", "refuse 403"], ["finance", "refuse 400"], ["finance", "ok"],
    ]);
  });

  it("refuser un parrainage et suspendre un code : un client du périmètre ; un refus de l'atelier dit sa raison", async () => {
    expect((await refuserClient(requete("POST", "finance-limitee", {}), pour("boulangerie-essai"))).status).toBe(404);
    expect((await codeClient(requete("PUT", "finance", { suspendu: "oui" }), pour("garage-essai"))).status).toBe(400);
    expect(appels()).toEqual([]);
    simule.reponse = { filleul: "garage-essai", etat: "refuse", motif: "megga" };
    expect((await refuserClient(requete("POST", "finance-limitee", {}), pour("garage-essai"))).status).toBe(200);
    simule.reponse = { client: "garage-essai", code: "ABCD2345", suspendu: true };
    expect(await (await codeClient(requete("PUT", "finance", { suspendu: true }), pour("garage-essai"))).json()).toEqual(simule.reponse);
    simule.statut = 409;
    const r = await refuserClient(requete("POST", "finance", {}), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([409, { erreur: "refus de l'essai" }]);
    expect(appels().map((a) => a.slice(1, 3))).toEqual([
      ["POST", "/atelier/parrainages/garage-essai/refuser"],
      ["PUT", "/atelier/parrainage/codes/garage-essai"],
      ["POST", "/atelier/parrainages/garage-essai/refuser"],
    ]);
    expect((await journal()).filter((l) => String(l[1]).startsWith("parrainage.")).map((l) => [l[0], l[1], l[2], l[4]])).toEqual([
      ["finance-limitee", "parrainage.refuser", "refuse 404", null],
      ["finance", "parrainage.code", "refuse 400", { suspendu: null }],
      ["finance-limitee", "parrainage.refuser", "ok", null],
      ["finance", "parrainage.code", "ok", { suspendu: true }],
      ["finance", "parrainage.refuser", "refuse 409", null],
    ]);
  });

  it("un périmètre limité ne voit que les parrainages de ses clients, avec leurs totaux", () => {
    const v = vueAdmin({
      totaux: { codes: 9, inscrits: 7 },
      suspendus: ["garage-essai", "boulangerie-essai"],
      parrainages: [
        { filleul: "garage-essai", parrain: null, etat: "inscrit" },
        { filleul: "garage-essai-2", parrain: "garage-essai", etat: "recompense" },
        { filleul: "boulangerie-essai", parrain: "garage-essai", etat: "inscrit" },
      ],
    });
    expect(bornerParrainages(acces({ perimetre: "tous" }), v)).toBe(v);
    const b = bornerParrainages(acces({ perimetre: ["garage-essai", "garage-essai-2"] }), v);
    expect(b.lignes.map((l) => l.filleul)).toEqual(["garage-essai", "garage-essai-2"]);
    expect(b.totaux).toEqual({ inscrits: 1, recompenses: 1, plafond: 0, refuses: 0 });
    expect(b.suspendus).toEqual(["garage-essai"]);
  });

  it("le code donné à la création d'un client : bien formé, il part à l'atelier ; mal formé, rien n'est créé", async () => {
    const corps = { gabarit: "generaliste", client: { id: "nouveau-essai", entreprise: "Nouveau", zone: "europe" }, nom_agent: "Alix" };
    const mal = await creerClient(requete("POST", "exploitant", { ...corps, parrain: "abc" }), sans);
    expect([mal.status, await mal.json()]).toEqual([400, { erreur: TP.codeInvalide }]);
    expect(appels()).toEqual([]);
    simule.reponse = { client: "nouveau-essai", version: 1, parrainage: "ignore", parrainage_motif: "code inconnu" };
    const r = await creerClient(requete("POST", "exploitant", { ...corps, parrain: "abcd2345" }), sans);
    expect([r.status, await r.json()]).toEqual([201, simule.reponse]);
    expect(appels()).toEqual([["atelier.test", "POST", "/atelier/clients", { ...corps, parrain: "ABCD2345" }]]);
    expect((await journal()).filter((l) => l[1] === "clients.creer").at(-1)?.[4]).toMatchObject({ id: "nouveau-essai", parrain: "ABCD2345" });
  });
});

describe("le parrainage des clones dans l'admin", () => {
  it("refuser : clones.gerer, un identifiant opaque seulement, avec la clé d'administration ; au journal", async () => {
    expect((await refuserClone(requete("POST", "lecteur", { filleul: "t_abcdef123456" }), sans)).status).toBe(403);
    expect((await refuserClone(requete("POST", "exploitant", { filleul: "pas un id" }), sans)).status).toBe(400);
    expect(appels()).toEqual([]);
    simule.reponse = { refuse: true };
    const r = await refuserClone(requete("POST", "exploitant", { filleul: "t_abcdef123456" }), sans);
    expect([r.status, await r.json()]).toEqual([200, { filleul: "t_abcdef123456", etat: "refuse" }]);
    expect(simule.appels[0]).toMatchObject({ hote: "porte.test", methode: "POST", chemin: "/interne/admin/parrainages/refuser", corps: { filleul: "t_abcdef123456" }, cle: "Bearer cle-admin-essai" });
    // Plus inscrit : 409 et sa phrase ; inconnu : 404.
    simule.statut = 409;
    const deja = await refuserClone(requete("POST", "exploitant", { filleul: "t_abcdef123456" }), sans);
    expect([deja.status, await deja.json()]).toEqual([409, { erreur: TCA.parrainageDejaPaye }]);
    simule.statut = 404;
    expect((await refuserClone(requete("POST", "exploitant", { filleul: "t_abcdef123456" }), sans)).status).toBe(404);
    expect((await journal()).filter((l) => l[1] === "clones.parrainage_refuse").map((l) => [l[0], l[2], l[3]])).toEqual([
      ["lecteur", "refuse 403", "clone:t_abcdef123456"],
      ["exploitant", "refuse 400", null],
      ["exploitant", "ok", "clone:t_abcdef123456"],
      ["exploitant", "refuse 409", "clone:t_abcdef123456"],
      ["exploitant", "refuse 404", "clone:t_abcdef123456"],
    ]);
  });

  it("suspendre ou rétablir le code d'un titulaire : un booléen ; un titulaire inconnu, 404", async () => {
    expect((await codeClone(requete("POST", "exploitant", { titulaire: "t_abcdef123456", suspendu: "oui" }), sans)).status).toBe(400);
    expect(appels()).toEqual([]);
    simule.reponse = { suspendu: true };
    const r = await codeClone(requete("POST", "exploitant", { titulaire: "t_abcdef123456", suspendu: true }), sans);
    expect([r.status, await r.json()]).toEqual([200, { titulaire: "t_abcdef123456", suspendu: true }]);
    expect(appels()).toEqual([["porte.test", "POST", "/interne/admin/parrainages/code", { titulaire: "t_abcdef123456", suspendu: true }]]);
    simule.statut = 404;
    const inconnu = await codeClone(requete("POST", "exploitant", { titulaire: "t_abcdef123456", suspendu: false }), sans);
    expect([inconnu.status, await inconnu.json()]).toEqual([404, { erreur: TCA.codeIntrouvable }]);
    expect((await journal()).filter((l) => l[1] === "clones.parrainage_code").map((l) => [l[2], l[4]])).toEqual([
      ["refuse 400", { suspendu: null }], ["ok", { suspendu: true }], ["refuse 404", { suspendu: false }],
    ]);
  });
});
