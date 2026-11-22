import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as couper } from "@/app/api/admin/clones/[id]/couper/route";
import { POST as relancer } from "@/app/api/admin/clones/[id]/relancer/route";
import { identifiant } from "@/lib/admin/clones";
import { lireJournal } from "@/lib/admin/journal";
import { creerTablesAdmin } from "@/lib/admin/tables";
import { TCA } from "@/lib/admin/textes-clones";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// L'écran Clones de l'admin (lot C1.6) : couper par une personne, relancer à deux (une autre confirme), à clones.gerer
// seulement ; chaque geste au journal. La porte est simulée.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const porte = { coupe: false, panne: false, appels: [] as string[] };
const ID = "t_abcdef123456";

beforeEach(async () => {
  porte.coupe = false;
  porte.panne = false;
  porte.appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "cle-admin-essai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    porte.appels.push(`${init.method ?? "GET"} ${u.pathname}`);
    if ((init.headers as Record<string, string>).authorization !== "Bearer cle-admin-essai") return new Response(null, { status: 401 });
    if (u.pathname === "/interne/admin/titulaire")
      return u.searchParams.get("id") === ID ? Response.json({ titulaire: ID, zone: "europe", pays: "FR", offre: "free", inscrit_le: "x", vu_le: null, coupe: porte.coupe, releve: {} }) : new Response(null, { status: 404 });
    if (u.pathname === "/interne/admin/couper") return (porte.coupe = true), Response.json({ coupe: true });
    if (u.pathname === "/interne/admin/relancer" && porte.panne) return new Response(null, { status: 500 });
    if (u.pathname === "/interne/admin/relancer") return (porte.coupe = false), Response.json({ coupe: false });
    return new Response(null, { status: 404 });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "second", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route = (r: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const appeler = (route: Route, qui: string, id = ID, corps: unknown = {}) =>
  route(new Request("http://localhost/api/admin/clones/x", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) }), { params: Promise.resolve({ id }) });
const demander = (qui: string) => appeler(relancer, qui, ID, { geste: "demander" });
const confirmer = (qui: string) => appeler(relancer, qui, ID, { geste: "confirmer" });
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.resultat, l.detail]).reverse();

describe("les clones dans l'admin", () => {
  it("un identifiant opaque seulement : rien d'autre ne part à la porte", () => {
    expect(identifiant(" t_abcdef123456 ")).toBe(ID);
    for (const x of ["", "abc", "t_ab", "t_abc/../x", "t_abc?id=1", 42, null]) expect(identifiant(x)).toBeNull();
  });

  it("couper : une personne, à clones.gerer ; Lecture refusée ; noté au journal", async () => {
    expect((await appeler(couper, "lecteur")).status).toBe(403);
    expect(porte.appels).toEqual([]);
    const r = await appeler(couper, "exploitant");
    expect([r.status, await r.json()]).toEqual([200, { coupe: true }]);
    expect(porte.coupe).toBe(true);
    expect((await appeler(couper, "exploitant", "pas-un-id")).status).toBe(400);
    expect((await journal()).filter((l) => l[1] === "clones.coupe").map((l) => [l[0], l[2]])).toEqual([["lecteur", "refuse 403"], ["exploitant", "ok"], ["exploitant", "refuse 400"]]);
  });

  it("relancer : à deux ; la même personne ne confirme pas sa propre demande ; le geste voulu est dit", async () => {
    porte.coupe = true;
    expect((await appeler(relancer, "exploitant")).status).toBe(400); // sans geste
    expect((await confirmer("second")).status).toBe(409); // rien à confirmer
    expect(await (await demander("exploitant")).json()).toEqual({ geste: "demander" });
    expect(porte.coupe).toBe(true);
    // Une seconde demande, faite sans voir la première, ne relance jamais : elle est refusée.
    const encore = await demander("second");
    expect([encore.status, ((await encore.json()) as { erreur: string }).erreur]).toEqual([409, TCA.dejaDemandee]);
    const meme = await confirmer("exploitant");
    expect([meme.status, ((await meme.json()) as { erreur: string }).erreur]).toEqual([409, TCA.secondePersonne]);
    expect(await (await confirmer("second")).json()).toEqual({ geste: "confirmer" });
    expect(porte.coupe).toBe(false);
    expect(porte.appels.filter((x) => x.endsWith("/relancer"))).toEqual(["POST /interne/admin/relancer"]);
    expect((await demander("exploitant")).status).toBe(409); // plus coupé
    expect((await journal()).filter((l) => l[1] === "clones.relance").map((l) => [l[0], l[2], l[3]])).toEqual([
      ["exploitant", "refuse 400", null],
      ["second", "refuse 409", { geste: "confirmer" }],
      ["exploitant", "ok", { geste: "demander" }],
      ["second", "refuse 409", { geste: "demander" }],
      ["exploitant", "refuse 409", { geste: "confirmer" }],
      ["second", "ok", { geste: "confirmer" }],
      ["exploitant", "refuse 409", { geste: "demander" }],
    ]);
  });

  it("la demande d'un membre retiré ou suspendu ne vaut plus ; deux confirmations ne relancent qu'une fois", async () => {
    porte.coupe = true;
    await demander("exploitant");
    await etat.db.ecrire('UPDATE "user" SET banned = ? WHERE id = ?', true, "exploitant");
    expect((await confirmer("second")).status).toBe(409);
    await etat.db.ecrire('UPDATE "user" SET banned = ? WHERE id = ?', false, "exploitant");
    await demander("exploitant");
    const [x, y] = await Promise.all([confirmer("second"), confirmer("chef")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect(porte.appels.filter((a) => a.endsWith("/relancer"))).toHaveLength(1);
  });

  it("la demande d'une relance ne vaut que 24 heures ; couper l'efface", async () => {
    porte.coupe = true;
    await demander("exploitant");
    await etat.db.ecrire("UPDATE admin_clone_relance SET demande_le = ?", new Date(Date.now() - 25 * 3600_000).toISOString());
    expect((await confirmer("second")).status).toBe(409);
    expect(await (await demander("second")).json()).toEqual({ geste: "demander" });
    await appeler(couper, "exploitant");
    expect(await etat.db.un("SELECT 1 AS n FROM admin_clone_relance")).toBeUndefined();
  });

  it("les rôles déjà en base reçoivent une fois les droits des clones", async () => {
    const droits = async (id: string) => JSON.parse((await etat.db.un<{ droits: string }>("SELECT droits FROM admin_role WHERE id = ?", id))!.droits) as string[];
    // Une base d'avant C1.6 : Exploitation sans les droits des clones, et aucun semis passé.
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'exploitation'", JSON.stringify(["clients.voir"]));
    await etat.db.ecrire("DELETE FROM admin_semis");
    await creerTablesAdmin(etat.db);
    expect(await droits("exploitation")).toEqual(["clients.voir", "clones.voir", "clones.gerer"]);
    expect(await droits("administration")).toEqual(expect.arrayContaining(["clones.voir", "clones.gerer"]));
    expect(await droits("lecture")).not.toContain("clones.voir");
    // Retirés ensuite à l'écran, ils ne reviennent pas.
    await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'exploitation'", JSON.stringify(["clients.voir"]));
    await creerTablesAdmin(etat.db);
    expect(await droits("exploitation")).toEqual(["clients.voir"]);
  });

  it("sans la porte : un refus clair", async () => {
    vi.stubEnv("CLONE_ADMIN_JETON", "");
    const r = await appeler(couper, "exploitant");
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([503, TCA.porteAbsente]);
  });

  it("une porte en panne pendant la confirmation rend la demande ; deux demandes simultanées n'en gardent qu'une", async () => {
    porte.coupe = true;
    await demander("exploitant");
    porte.panne = true;
    expect((await confirmer("second")).status).toBe(502);
    porte.panne = false;
    expect(await etat.db.un<{ demande_par: string }>("SELECT demande_par FROM admin_clone_relance")).toEqual({ demande_par: "exploitant" });
    expect(await (await confirmer("second")).json()).toEqual({ geste: "confirmer" });
    porte.coupe = true;
    const [x, y] = await Promise.all([demander("exploitant"), demander("second")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    porte.coupe = false;
    expect((await confirmer("chef")).status).toBe(409); // le clone n'est plus coupé
  });
});
