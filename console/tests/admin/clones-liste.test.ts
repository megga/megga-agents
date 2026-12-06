import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as liste } from "@/app/api/admin/clones/liste/route";
import { courrielDuTitulaire, debutInscription, type PageDeClones } from "@/lib/admin/clones";
import { lireJournal } from "@/lib/admin/journal";
import { TCA } from "@/lib/admin/textes-clones";
import { empreinteCourriel, PAGES_CLONES_PAR_HEURE, MORCEAU_MAX } from "@/lib/clone-support";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// La grille des clones (décision de Julien du 06.12.2026) : 9 titulaires par page avec leur e-mail, lu dans la base de la
// console ; un morceau d'e-mail cherché ici, la porte ne reçoit que des identifiants opaques ; à clones.voir ; 120 pages par
// heure et par membre ; les recherches au journal, jamais le morceau. La porte est simulée : elle filtre et pagine comme
// clone/src/porte/admin.ts (pageTitulaires), dont les essais sont dans clone/test/admin-liste.test.ts.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

type Ligne = { titulaire: string; pays: string; offre: string; inscrit_le: string; vu_le: string | null; etat: string };
type Corps = { page: number; etats: string[]; offres: string[]; depuis: number | null; ids?: string[] };

// Douze titulaires à la porte, t_grille00 (le plus ancien) à t_grille11 ; les dix premiers ont un compte ici.
const LIGNES: Ligne[] = Array.from({ length: 12 }, (_, i) => ({
  titulaire: `t_grille${String(i).padStart(2, "0")}`,
  pays: i % 2 ? "CH" : "FR",
  offre: i % 3 ? "plus" : "pro",
  inscrit_le: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
  vu_le: null,
  etat: i === 4 ? "coupe" : i % 2 ? "actif" : "inactif",
}));
const COURRIEL = (i: number) => (i % 2 ? `paul.martin${i}@exemple.ch` : `lea_${i}@cabinet.fr`);

const porte = { corps: [] as Corps[] };

beforeEach(async () => {
  porte.corps.length = 0;
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-des-essais-de-la-console-assez-long");
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "cle-admin-essai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    if ((init.headers as Record<string, string>).authorization !== "Bearer cle-admin-essai") return new Response(null, { status: 401 });
    if (u.pathname !== "/interne/admin/titulaires" || init.method !== "POST") return new Response(null, { status: 404 });
    const c = JSON.parse(String(init.body)) as Corps;
    porte.corps.push(c);
    const l = LIGNES.filter((x) => (!c.ids || c.ids.includes(x.titulaire)) && (!c.etats.length || c.etats.includes(x.etat)) && (!c.offres.length || c.offres.includes(x.offre)) && (c.depuis === null || Date.parse(x.inscrit_le) >= c.depuis)).reverse();
    return Response.json({ total: l.length, page: c.page, par_page: 9, lignes: l.slice((c.page - 1) * 9, c.page * 9) });
  }));
  etat.db = await baseEssai();
  for (let i = 0; i < 10; i++) {
    await compte(etat.db, { id: `u${i}`, courriel: COURRIEL(i) });
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", `u${i}`, LIGNES[i].titulaire);
  }
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "second", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const appel = (qui: string, corps: unknown = {}) =>
  liste(new Request("http://localhost/api/admin/clones/liste", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) }), {
    params: Promise.resolve({}),
  });
const lire = async (qui: string, corps: unknown = {}) => {
  const r = await appel(qui, corps);
  expect(r.status).toBe(200);
  return (await r.json()) as PageDeClones;
};
const journal = async () =>
  (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "clones.liste").reverse().map((l) => [l.qui, l.resultat, l.detail]);

describe("la grille des clones", () => {
  it("à clones.voir : Lecture refusée, la porte n'est pas appelée ; sans session, 401", async () => {
    expect((await appel("lecteur")).status).toBe(403);
    expect((await liste(new Request("http://localhost/api/admin/clones/liste", { method: "POST", headers: { origin: "http://localhost" }, body: "{}" }), { params: Promise.resolve({}) })).status).toBe(401);
    expect(porte.corps).toEqual([]);
  });

  it("9 par page, du plus récent au plus ancien, total et nombre de pages ; l'e-mail lu ici, null sans compte lié", async () => {
    const p1 = await lire("exploitant");
    expect([p1.total, p1.page, p1.pages, p1.par_page, p1.cartes.length]).toEqual([12, 1, 2, 9, 9]);
    expect(p1.cartes[0]).toEqual({ ...LIGNES[11], courriel: null });
    expect(p1.cartes[2]).toEqual({ ...LIGNES[9], courriel: COURRIEL(9) });
    const p2 = await lire("exploitant", { page: 2 });
    expect(p2.cartes.map((c) => c.courriel)).toEqual([COURRIEL(2), COURRIEL(1), COURRIEL(0)]);
    // Sans recherche aussi, chaque page lue est notée au journal : les filtres, la page et le total, jamais un e-mail.
    const filtres = { etats: [], forfaits: [], inscription: [] };
    expect(await journal()).toEqual([["exploitant", "ok", { page: 1, ...filtres, total: 12 }], ["exploitant", "ok", { page: 2, ...filtres, total: 12 }]]);
    expect(JSON.stringify(await journal())).not.toMatch(/@/);
    expect(await courrielDuTitulaire(etat.db, LIGNES[3].titulaire)).toBe(COURRIEL(3));
    expect(await courrielDuTitulaire(etat.db, LIGNES[11].titulaire)).toBeNull();
  });

  it("un morceau d'e-mail, sans les majuscules : la porte ne reçoit que les identifiants trouvés ; au journal, jamais le morceau", async () => {
    const g = await lire("exploitant", { q: "  MARTIN " });
    expect(g.cartes.map((c) => c.courriel)).toEqual([9, 7, 5, 3, 1].map(COURRIEL));
    expect(porte.corps[0].ids?.sort()).toEqual([1, 3, 5, 7, 9].map((i) => LIGNES[i].titulaire));
    expect(JSON.stringify(porte.corps)).not.toMatch(/martin|@/i);
    // % et _ tapés sont des caractères, pas des jokers ; un morceau qui ne trouve rien ne va pas à la porte.
    expect((await lire("exploitant", { q: "lea_" })).total).toBe(5);
    expect((await lire("exploitant", { q: "%" })).total).toBe(0);
    expect((await lire("exploitant", { q: "personne" })).cartes).toEqual([]);
    expect(porte.corps).toHaveLength(2);
    const lignes = await journal();
    expect(lignes[0]).toEqual(["exploitant", "ok", { empreinte: empreinteCourriel("martin"), longueur: 6, page: 1, etats: [], forfaits: [], inscription: [], total: 5 }]);
    expect(lignes.map((l) => [l[1], (l[2] as { total: number }).total])).toEqual([["ok", 5], ["ok", 5], ["ok", 0], ["ok", 0]]);
    expect(JSON.stringify(lignes)).not.toMatch(/martin|lea_|personne/i);
  });

  it("les filtres État, Forfait et Inscription partent à la porte ; une valeur inconnue est ignorée", async () => {
    await lire("exploitant", { etats: ["coupe", "actif", "parti"], forfaits: ["pro", "gold"], inscription: ["semaine"], page: 1 });
    expect(porte.corps[0]).toEqual({ page: 1, etats: ["coupe", "actif"], offres: ["pro"], depuis: expect.any(Number) });
    expect(Date.now() - porte.corps[0].depuis!).toBeLessThan(7 * 86_400_000);
    await lire("exploitant", { page: "3", etats: "actif" });
    expect(porte.corps[1]).toEqual({ page: 1, etats: [], offres: [], depuis: null });
    // Cette semaine : les 7 derniers jours ; ce mois : depuis le 1er ; les deux : la plus large.
    const t = new Date("2026-12-06T15:00:00Z");
    expect(debutInscription(["semaine"], t)).toBe(Date.UTC(2026, 10, 30));
    expect(debutInscription(["mois"], t)).toBe(Date.UTC(2026, 11, 1));
    expect(debutInscription(["mois", "semaine"], t)).toBe(Date.UTC(2026, 10, 30));
    expect(debutInscription([], t)).toBeNull();
  });

  it("120 pages par heure et par membre, recherches comprises, puis 429 noté au journal ; un autre membre n'en est pas gêné", async () => {
    for (let i = 0; i < PAGES_CLONES_PAR_HEURE; i++) expect((await appel("exploitant", { page: 1 + (i % 2) })).status).toBe(200);
    const trop = await appel("exploitant", { q: "martin" });
    expect([trop.status, await trop.json()]).toEqual([429, { erreur: TCA.tropDeRecherches }]);
    expect(porte.corps).toHaveLength(PAGES_CLONES_PAR_HEURE);
    expect((await journal()).map((l) => [l[0], l[1]]).at(-1)).toEqual(["exploitant", "refuse 429"]);
    expect((await appel("second")).status).toBe(200);
  });

  it("un morceau qui est une adresse entière compte aussi dans les 30 recherches exactes de l'heure", async () => {
    for (let i = 0; i < 30; i++) expect((await appel("exploitant", { q: COURRIEL(1) })).status).toBe(200);
    expect((await appel("exploitant", { q: COURRIEL(3) })).status).toBe(429);
    // Un morceau qui n'est pas une adresse entière reste dans les 120 pages.
    expect((await appel("exploitant", { q: "paul.martin" })).status).toBe(200);
  });

  it("un morceau qui trouve plus de 1 000 titulaires : 400, sans appel à la porte", async () => {
    await etat.db.transaction(async (tx) => {
      for (let i = 0; i <= MORCEAU_MAX; i++) {
        await tx.ecrire('INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)', `m${i}`, "M", `m${i}@masse.test`, false, "2026-11-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z");
        await tx.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", `m${i}`, `t_masse${i}`);
      }
    });
    const r = await appel("exploitant", { q: "masse" });
    expect([r.status, await r.json()]).toEqual([400, { erreur: TCA.rechercheTropLarge }]);
    expect(porte.corps).toEqual([]);
    expect((await journal()).map((l) => l[1])).toEqual(["refuse 400"]);
  });
});
