// La grille des clones de la console de MEGGA (décision de Julien du 06.12.2026) : 9 titulaires par page, du plus récent au
// plus ancien, filtrés par état, offre et inscription, ou par les identifiants qu'une recherche d'e-mail a trouvés côté
// console ; à la clé d'administration seule ; jamais un e-mail, que l'annuaire n'a pas.

import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { debutDuJour, JOURS_ACTIF } from "../src/porte/admin";

const ADMIN = "admin-essai";
const JOUR = 86_400_000;
type Json = Record<string, any>;

async function lister(corps: unknown, jeton: string | null = ADMIN) {
  const r = await SELF.fetch("https://clone.megga.ai/interne/admin/titulaires", {
    method: "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}

// Vingt titulaires posés dans l'annuaire, du plus ancien (g_00) au plus récent (g_19), sous un préfixe propre à ce fichier :
// chaque essai les désigne par ids, pour ne compter qu'eux.
const aujourdhui = debutDuJour();
const IDS = Array.from({ length: 20 }, (_, i) => `t_grille${String(i).padStart(2, "0")}`);
const CREE = (i: number) => aujourdhui - (19 - i) * 2 * JOUR + 3600_000; // g_16 à g_19 : dans les 7 derniers jours
const COUPE = new Set([3, 17]);
const ACTIF = new Set([0, 5, 6, 10, 12, 18, 19]); // venus hier ; les autres : il y a 30 jours ou jamais
const OFFRE = (i: number) => (i % 3 === 0 ? "pro" : "plus");

beforeAll(async () => {
  const a = env.ANNUAIRE;
  await a.batch(
    IDS.map((id, i) =>
      a
        .prepare("INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, cree_le, vu_le, coupe) VALUES (?, ?, ?, 'europe', ?, ?, ?, ?)")
        .bind(id, `empreinte-grille-${i}`, i % 2 ? "CH" : "FR", OFFRE(i), CREE(i), ACTIF.has(i) ? aujourdhui - JOUR : i % 4 === 1 ? null : aujourdhui - 30 * JOUR, COUPE.has(i) ? 1 : 0),
    ),
  );
  // Un titulaire effacé n'apparaît jamais.
  await a.prepare("UPDATE titulaires SET etat = 'efface' WHERE id = ?").bind(IDS[19]).run();
});

const vivants = IDS.slice(0, 19);
const idsDe = (c: Json) => (c.lignes as Json[]).map((l) => l.titulaire);
const recents = (l: string[]) => [...l].reverse();

describe("la grille des clones", () => {
  it("à la clé d'administration seule", async () => {
    for (const jeton of [null, "mauvais", "jeton-de-la-console-des-essais-32-caracteres-au-moins"]) expect((await lister({}, jeton)).statut).toBe(401);
  });

  it("9 par page, du plus récent au plus ancien, total compris ; jamais un e-mail ni l'empreinte", async () => {
    const p1 = (await lister({ ids: IDS })).corps;
    expect([p1.total, p1.page, p1.par_page]).toEqual([19, 1, 9]);
    expect(idsDe(p1)).toEqual(recents(vivants).slice(0, 9));
    expect(p1.lignes[0]).toEqual({ titulaire: IDS[18], pays: "FR", offre: "pro", inscrit_le: new Date(CREE(18)).toISOString(), vu_le: new Date(aujourdhui - JOUR).toISOString().slice(0, 10), etat: "actif" });
    expect(Object.keys(p1.lignes[0]).sort()).toEqual(["etat", "inscrit_le", "offre", "pays", "titulaire", "vu_le"]);
    expect(JSON.stringify(p1)).not.toMatch(/@|empreinte/);
    expect(idsDe((await lister({ ids: IDS, page: 2 })).corps)).toEqual(recents(vivants).slice(9, 18));
    expect(idsDe((await lister({ ids: IDS, page: 3 })).corps)).toEqual([IDS[0]]);
    expect((await lister({ ids: IDS, page: 4 })).corps).toMatchObject({ total: 19, lignes: [] });
  });

  it("l'état : actif (venu dans les 7 jours), inactif (pas depuis, ou jamais), coupé ; plusieurs s'additionnent", async () => {
    expect(JOURS_ACTIF).toBe(7);
    const de = async (etats: string[]) => idsDe((await lister({ ids: IDS, etats })).corps).sort();
    const tri = (f: (i: number) => boolean) => vivants.filter((_, i) => f(i)).sort();
    expect(await de(["coupe"])).toEqual(tri((i) => COUPE.has(i)));
    // L'état de chaque ligne suit la même règle que le filtre.
    const etats = new Map<string, string>();
    for (const page of [1, 2, 3]) for (const l of (await lister({ ids: IDS, page })).corps.lignes as Json[]) etats.set(l.titulaire, l.etat);
    expect(vivants.map((id) => etats.get(id))).toEqual(vivants.map((_, i) => (COUPE.has(i) ? "coupe" : ACTIF.has(i) ? "actif" : "inactif")));
    expect((await lister({ ids: IDS, etats: ["actif"] })).corps.total).toBe(tri((i) => ACTIF.has(i) && !COUPE.has(i)).length);
    const inactifs = tri((i) => !ACTIF.has(i) && !COUPE.has(i));
    expect((await lister({ ids: IDS, etats: ["inactif"] })).corps.total).toBe(inactifs.length);
    // Un coupé n'est jamais actif ni inactif ; les trois ensemble rendent tout.
    expect((await lister({ ids: IDS, etats: ["actif", "inactif"] })).corps.total).toBe(19 - 2);
    expect((await lister({ ids: IDS, etats: ["actif", "inactif", "coupe"] })).corps.total).toBe(19);
    expect((await lister({ ids: IDS, etats: ["inactif", "coupe"] })).corps.total).toBe(inactifs.length + 2);
  });

  it("l'offre et l'inscription se croisent avec l'état", async () => {
    const pros = vivants.filter((_, i) => OFFRE(i) === "pro");
    expect((await lister({ ids: IDS, offres: ["pro"] })).corps.total).toBe(pros.length);
    expect((await lister({ ids: IDS, offres: ["pro", "plus"] })).corps.total).toBe(19);
    // Les 7 derniers jours, comme le filtre « Cette semaine » de la console.
    const depuis = aujourdhui - 6 * JOUR;
    const semaine = vivants.filter((_, i) => CREE(i) >= depuis);
    expect(semaine).toEqual([IDS[16], IDS[17], IDS[18]]);
    expect(idsDe((await lister({ ids: IDS, depuis })).corps)).toEqual(recents(semaine));
    expect((await lister({ ids: IDS, depuis, offres: ["pro"], etats: ["actif"] })).corps.total).toBe(
      vivants.filter((_, i) => CREE(i) >= depuis && OFFRE(i) === "pro" && ACTIF.has(i) && !COUPE.has(i)).length,
    );
    expect((await lister({ ids: IDS, jusqua: CREE(4) })).corps.total).toBe(5);
  });

  it("par identifiants (la recherche d'e-mail de la console) : seulement eux ; une liste vide ne rend rien", async () => {
    const c = (await lister({ ids: [IDS[2], IDS[11], IDS[19], "t_inconnu00"] })).corps;
    expect([c.total, idsDe(c)]).toEqual([2, [IDS[11], IDS[2]]]);
    expect((await lister({ ids: [] })).corps).toEqual({ total: 0, page: 1, par_page: 9, lignes: [] });
  });

  it("sans identifiants : tout l'annuaire, la même règle", async () => {
    const c = (await lister({ offres: ["pro"], depuis: CREE(0) })).corps;
    expect(c.total).toBeGreaterThanOrEqual(vivants.filter((_, i) => OFFRE(i) === "pro").length);
    expect(c.lignes.length).toBeLessThanOrEqual(9);
    const dates = (c.lignes as Json[]).map((l) => l.inscrit_le);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("une demande mal formée : 400", async () => {
    for (const corps of [
      { page: 0 },
      { page: 1.5 },
      { page: "2" },
      { etats: ["parti"] },
      { etats: "actif" },
      { offres: ["PRO; DROP"] },
      { ids: ["pas-un-id"] },
      { ids: Array.from({ length: 1001 }, (_, i) => `t_beaucoup${i}`) },
      { depuis: -1 },
      { jusqua: "hier" },
    ])
      expect((await lister(corps)).statut, JSON.stringify(corps).slice(0, 40)).toBe(400);
  });
});
