import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as supprimerDuClone } from "@/app/api/admin/clones/[id]/supprimer/route";
import { POST as chercher } from "@/app/api/admin/clones/chercher/route";
import { POST as supprimerSansClone } from "@/app/api/admin/comptes/sans-clone/route";
import { gestesDuClone } from "@/lib/admin/comptes";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { lier } from "@/lib/clone";
import { empreinteCourriel } from "@/lib/clone-support";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// Supprimer le compte d'un client depuis la console, pour qu'il se réinscrive avec la même adresse : celui d'un titulaire
// (depuis la fiche de son clone) ou un compte sans clone (une inscription inachevée, trouvée par la recherche). La porte et le
// registre d'effacements sont simulés ; le reste passe par la suppression partagée, sur la base de l'essai.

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
const ADRESSE = "camille@exemple.test";
/** La porte simulée : ce qu'elle répond à /interne/effacer, et chaque appel qu'elle reçoit. */
const porte = { reponse: "ok" as "ok" | "introuvable" | "panne", appels: [] as string[], registre: 200 };

beforeEach(async () => {
  porte.reponse = "ok";
  porte.appels.length = 0;
  porte.registre = 200;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-assez-long-pour-les-essais");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    porte.appels.push(`${u.host}${u.pathname} ${String(init.body ?? "")}`);
    if (u.host === "registre.test") return new Response(null, { status: porte.registre });
    if (u.pathname !== "/interne/effacer") return new Response(null, { status: 404 });
    if (porte.reponse === "introuvable") return Response.json({ erreur: "titulaire introuvable" }, { status: 404 });
    if (porte.reponse === "panne") return new Response(null, { status: 500 });
    return Response.json({ efface: true });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  // Un rôle qui voit les clones sans gérer les comptes.
  await etat.db.ecrire("INSERT INTO admin_role (id, nom, description, droits, systeme, cree_le, modifie_le) VALUES ('support', 'Support', '', ?, 0, '', '')",
    JSON.stringify(["clones.voir"]));
  await membre(etat.db, { utilisateur: "support", role: "support" });
  await compte(etat.db, { id: "camille", courriel: ADRESSE });
  await lier(etat.db, "camille", { titulaire: ID, zone: "europe" });
  await etat.db.ecrire('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
    "s-camille", "2099-01-01T00:00:00.000Z", "jeton-camille", "2026-11-18T10:00:00.000Z", "2026-11-18T10:00:00.000Z", "camille");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Route<P> = (r: Request, ctx: { params: Promise<P> }) => Promise<Response>;
const appeler = <P>(route: Route<P>, qui: string, params: P, corps: unknown = {}) =>
  route(new Request("http://localhost/api/admin/essai", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) }),
    { params: Promise.resolve(params) });
const duClone = (qui: string, id = ID) => appeler(supprimerDuClone, qui, { id });
const sansClone = (qui: string, courriel: unknown) => appeler(supprimerSansClone, qui, {}, { courriel });

const existe = async (id: string) => !!(await etat.db.un('SELECT 1 AS n FROM "user" WHERE id = ?', id));
/** L'adresse est-elle libre : plus aucune ligne user pour cet e-mail. */
const libre = async (courriel: string) => !(await etat.db.un('SELECT 1 AS n FROM "user" WHERE email = ?', courriel));
const effacements = () => porte.appels.filter((a) => a.startsWith("porte.test/interne/effacer"));
const journal = async () =>
  (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "comptes.supprime").map((l) => [l.qui, l.cible, l.resultat, l.detail]).reverse();

describe("supprimer le compte d'un titulaire", () => {
  it("le clone à la porte, puis tout le compte : l'adresse redevient libre ; au journal, sans l'adresse", async () => {
    const r = await duClone("exploitant");
    expect([r.status, await r.json()]).toEqual([200, { supprime: true }]);
    expect(effacements()).toEqual([`porte.test/interne/effacer ${JSON.stringify({ titulaire: ID })}`]);
    expect(await existe("camille")).toBe(false);
    expect(await libre(ADRESSE)).toBe(true);
    expect(await etat.db.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", ID)).toBeUndefined();
    expect(await etat.db.un('SELECT 1 AS n FROM session WHERE "userId" = ?', "camille")).toBeUndefined();
    expect(await journal()).toEqual([["exploitant", `clone:${ID}`, "ok", null]]);
    expect(JSON.stringify(await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 }))).not.toContain(ADRESSE);
    // Une seconde fois : plus rien à supprimer.
    expect((await duClone("exploitant")).status).toBe(404);
  });

  it("la porte qui ne connaît plus ce titulaire laisse supprimer le compte", async () => {
    porte.reponse = "introuvable";
    expect((await duClone("exploitant")).status).toBe(200);
    expect(await libre(ADRESSE)).toBe(true);
  });

  it("une autre panne de la porte : 503, et le compte reste entier", async () => {
    porte.reponse = "panne";
    const r = await duClone("exploitant");
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([503, TCA.porteMuette]);
    expect(await existe("camille")).toBe(true);
    expect(await etat.db.un("SELECT 1 AS n FROM clone_compte WHERE titulaire = ?", ID)).toBeDefined();
    expect(await journal()).toEqual([["exploitant", `clone:${ID}`, "refuse 503", null]]);
  });

  it("une porte qui répond 404 sans dire « titulaire introuvable » ne passe pas pour un clone déjà effacé", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    expect((await duClone("exploitant")).status).toBe(503);
    expect(await existe("camille")).toBe(true);
  });

  it("rejouable : le registre d'effacements en panne rend 503 après la porte ; le second appel finit le travail", async () => {
    vi.stubEnv("MEGGA_RECOPIE", "1");
    vi.stubEnv("MEGGA_EFFACEMENTS_URL", "http://registre.test");
    porte.registre = 500;
    const r = await duClone("exploitant");
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([503, TA.erreurInterne]);
    expect(effacements()).toHaveLength(1);
    expect(await existe("camille")).toBe(true);
    // Le clone est déjà effacé à la porte ; le registre répond de nouveau.
    porte.reponse = "introuvable";
    vi.stubEnv("MEGGA_RECOPIE", "0");
    expect((await duClone("exploitant")).status).toBe(200);
    expect(await libre(ADRESSE)).toBe(true);
  });

  it("sans comptes.gerer, refusé, et rien ne part à la porte ; un identifiant mal formé, 400", async () => {
    expect((await duClone("lecteur")).status).toBe(403);
    expect((await duClone("support")).status).toBe(403);
    expect((await duClone("exploitant", "pas-un-id")).status).toBe(400);
    expect(porte.appels).toEqual([]);
    expect(await existe("camille")).toBe(true);
  });

  it("le compte d'un membre de l'équipe ne se supprime pas, même par un superadmin, même échu", async () => {
    await membre(etat.db, { utilisateur: "camille", role: "lecture", finAcces: "2026-12-01" });
    const r = await duClone("chef");
    expect([r.status, ((await r.json()) as { erreur: string }).erreur]).toEqual([403, TA.suppressionInterdite]);
    expect(porte.appels).toEqual([]);
    expect(await existe("camille")).toBe(true);
  });

  it("le geste dans la fiche : à qui a la main, jamais sur un membre", async () => {
    const chef = acces({ superadmin: true, utilisateur: "chef" });
    expect(await gestesDuClone(etat.db, chef, ID)).toMatchObject({ id: "camille", main: true, supprimer: true });
    expect(await gestesDuClone(etat.db, acces({ utilisateur: "lecteur" }), ID)).toBeNull();
    await membre(etat.db, { utilisateur: "camille", role: "lecture" });
    expect(await gestesDuClone(etat.db, chef, ID)).toMatchObject({ main: true, supprimer: false });
  });
});

describe("supprimer un compte sans clone", () => {
  const ADRESSE_SEULE = "presque@exemple.test";
  beforeEach(async () => {
    await compte(etat.db, { id: "presque", courriel: ADRESSE_SEULE });
  });

  it("la recherche le dit à qui a comptes.gerer, en 404 ; aux autres, aucun titulaire", async () => {
    const r = await appeler(chercher, "exploitant", {}, { q: " Presque@Exemple.test " });
    expect([r.status, await r.json()]).toEqual([404, { erreur: TA.compteSansClone, sansClone: true }]);
    const l = await appeler(chercher, "support", {}, { q: ADRESSE_SEULE });
    expect([l.status, await l.json()]).toEqual([404, { erreur: TCA.aucunTitulaire }]);
    const personne = await appeler(chercher, "exploitant", {}, { q: "personne@exemple.test" });
    expect(await personne.json()).toEqual({ erreur: TCA.aucunTitulaire });
  });

  it("supprimé sans appel à la porte : l'adresse redevient libre ; le journal n'en garde que l'empreinte", async () => {
    const r = await sansClone("exploitant", "Presque@exemple.test");
    expect([r.status, await r.json()]).toEqual([200, { supprime: true }]);
    expect(porte.appels).toEqual([]);
    expect(await libre(ADRESSE_SEULE)).toBe(true);
    expect(await journal()).toEqual([["exploitant", null, "ok", { par: TCA.voies.courriel, empreinte: empreinteCourriel(ADRESSE_SEULE) }]]);
    expect(JSON.stringify(await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 }))).not.toContain("presque@");
    expect((await sansClone("exploitant", ADRESSE_SEULE)).status).toBe(404);
  });

  it("un compte lié à un clone, d'une entreprise ou de l'équipe : refusé, et rien n'est supprimé", async () => {
    expect((await sansClone("chef", ADRESSE)).status).toBe(403);
    expect(await existe("camille")).toBe(true);
    await etat.db.ecrire("INSERT INTO agent (id, utilisateur, prenom, metier, cree_le) VALUES ('a1', 'presque', 'Léa', 'accueil', 'x')");
    expect((await sansClone("chef", ADRESSE_SEULE)).status).toBe(403);
    expect(await existe("presque")).toBe(true);
    expect((await appeler(chercher, "chef", {}, { q: ADRESSE_SEULE })).status).toBe(404);
    expect((await sansClone("chef", "exploitant@megga.test")).status).toBe(403);
    expect(await existe("exploitant")).toBe(true);
    expect(porte.appels).toEqual([]);
  });

  it("sans comptes.gerer, refusé ; une adresse mal formée, 400 ; ni l'un ni l'autre ne supprime", async () => {
    expect((await sansClone("lecteur", ADRESSE_SEULE)).status).toBe(403);
    expect((await sansClone("support", ADRESSE_SEULE)).status).toBe(403);
    expect((await sansClone("exploitant", "pas une adresse")).status).toBe(400);
    expect(await existe("presque")).toBe(true);
  });
});
