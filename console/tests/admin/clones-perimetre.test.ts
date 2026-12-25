import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as couper } from "@/app/api/admin/clones/[id]/couper/route";
import { POST as credits } from "@/app/api/admin/clones/[id]/credits/route";
import { POST as portail } from "@/app/api/admin/clones/[id]/portail/route";
import { POST as relancer } from "@/app/api/admin/clones/[id]/relancer/route";
import { POST as deciderRemboursement } from "@/app/api/admin/clones/[id]/remboursements/[demande]/route";
import { POST as rembourser } from "@/app/api/admin/clones/[id]/rembourser/route";
import { POST as supprimer } from "@/app/api/admin/clones/[id]/supprimer/route";
import { POST as chercher } from "@/app/api/admin/clones/chercher/route";
import { GET as effaces } from "@/app/api/admin/clones/effaces/route";
import { POST as liste } from "@/app/api/admin/clones/liste/route";
import { POST as code } from "@/app/api/admin/clones/parrainage/code/route";
import { POST as refuser } from "@/app/api/admin/clones/parrainage/refuser/route";
import { DELETE as doubleAuthentification } from "@/app/api/admin/comptes/[id]/double-authentification/route";
import { DELETE as deconnecter } from "@/app/api/admin/comptes/[id]/sessions/route";
import { DELETE as reactiver, POST as suspendre } from "@/app/api/admin/comptes/[id]/suspension/route";
import { POST as supprimerSansClone } from "@/app/api/admin/comptes/sans-clone/route";
import { aPuDonner, exigerPerimetreComplet, peut, peutSuspendre, sectionsRail } from "@/lib/admin/acces";
import { vuesOuvertes } from "@/lib/admin/argent-ecran";
import { gestesDuClone } from "@/lib/admin/comptes";
import { DROITS } from "@/lib/admin/droits";
import { lier } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre, refus } from "./aides";

// Les clones et les comptes de leurs titulaires demandent un périmètre complet : un titulaire n'appartient à aucune entreprise,
// un membre limité à une liste de clients ne le voit pas et n'agit pas sur lui, quels que soient les droits de son rôle.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const ID = "t_camille1234";
const appels: string[] = [];

beforeEach(async () => {
  appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-assez-long-pour-les-essais");
  vi.stubEnv("CLONE_ADMIN_JETON", "cle-admin-essai");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    appels.push(new URL(url).pathname);
    return Response.json({ coupe: true });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "limite", role: "administration", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "complet", role: "administration" });
  await compte(etat.db, { id: "camille", courriel: "camille@exemple.test" });
  await lier(etat.db, "camille", { titulaire: ID, zone: "europe" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route = (r: Request, ctx: { params: Promise<never> }) => Promise<Response>;
const appeler = (route: unknown, methode: string, qui: string, params: Record<string, string>, corps: unknown = {}) =>
  (route as Route)(
    new Request("http://localhost/api/admin/essai", { method: methode, headers: { origin: "http://localhost", "x-essai-qui": qui }, ...(methode === "POST" ? { body: JSON.stringify(corps) } : {}) }),
    { params: Promise.resolve(params as never) },
  );

const cle = "cle-de-la-fenetre-0001";
const GESTES: [string, unknown, string, Record<string, string>, unknown?][] = [
  ["couper", couper, "POST", { id: ID }],
  ["relancer", relancer, "POST", { id: ID }, { geste: "demander" }],
  ["supprimer", supprimer, "POST", { id: ID }],
  ["offrir des crédits", credits, "POST", { id: ID }, { credits: 50, motif: "essai", cle }],
  ["ouvrir le portail", portail, "POST", { id: ID }],
  ["rembourser", rembourser, "POST", { id: ID }, { facture: "in_1", montant: 100, motif: "essai", cle }],
  ["décider d'un remboursement", deciderRemboursement, "POST", { id: ID, demande: cle }, { geste: "refuser" }],
  ["la liste", liste, "POST", {}, { page: 1 }],
  ["la recherche", chercher, "POST", {}, { q: ID }],
  ["les comptes effacés", effaces, "GET", {}],
  ["le code de parrainage", code, "POST", {}, { titulaire: ID, suspendu: true }],
  ["refuser un parrainage", refuser, "POST", {}, { filleul: ID }],
  ["suspendre le compte", suspendre, "POST", { id: "camille" }, { motif: "essai" }],
  ["réactiver le compte", reactiver, "DELETE", { id: "camille" }],
  ["déconnecter le compte", deconnecter, "DELETE", { id: "camille" }],
  ["retirer la double authentification", doubleAuthentification, "DELETE", { id: "camille" }],
  ["supprimer un compte sans clone", supprimerSansClone, "POST", {}, { courriel: "personne@exemple.test" }],
];

describe("un membre limité à une liste de clients, et les clones", () => {
  it.each(GESTES)("%s : 403, et rien ne part à la porte", async (_nom, route, methode, params, corps) => {
    expect((await appeler(route, methode, "limite", params, corps)).status).toBe(403);
    expect(appels).toEqual([]);
    expect(await etat.db.un('SELECT banned FROM "user" WHERE id = ?', "camille")).toMatchObject({ banned: null });
  });

  it("le même rôle sur un périmètre complet garde ces gestes", async () => {
    expect((await appeler(couper, "POST", "complet", { id: ID })).status).toBe(200);
    expect(appels).toEqual(["/interne/admin/couper"]);
    expect(await gestesDuClone(etat.db, acces({ utilisateur: "complet", droits: DROITS }), ID)).toMatchObject({ main: true, supprimer: true });
    expect(await gestesDuClone(etat.db, acces({ utilisateur: "limite", droits: DROITS, perimetre: ["garage-essai"] }), ID)).toBeNull();
  });

  it("l'écran suit : ni la section Clones, ni le côté clones de l'Argent", () => {
    const limite = acces({ droits: DROITS, perimetre: ["garage-essai"] });
    expect([peut(limite, "clones.voir"), peut(limite, "clones.gerer"), peut(limite, "clients.voir")]).toEqual([false, false, true]);
    expect(sectionsRail(limite).map((s) => s.section)).not.toContain("clones");
    expect(vuesOuvertes(limite, true).clones).toEqual(["forfaits"]);
    expect(peutSuspendre(limite, { id: "camille", membre: null })).toBe(false);
    expect(refus(() => exigerPerimetreComplet(limite)).statut).toBe(403);
    expect(() => exigerPerimetreComplet(acces({ droits: DROITS }))).not.toThrow();
  });

  it("il peut toujours inviter à son propre rôle, dans son périmètre", () => {
    const limite = acces({ droits: DROITS, perimetre: ["garage-essai"] });
    expect(aPuDonner(limite, { id: "exploitation", droits: ["clones.voir", "equipe.gerer"] }, ["garage-essai"])).toBe(true);
  });
});
