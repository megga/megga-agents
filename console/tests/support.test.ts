import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as chercher } from "@/app/api/admin/clones/chercher/route";
import { chercherTitulaire, type Recherche } from "@/lib/admin/clones";
import { lireJournal } from "@/lib/admin/journal";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { effacerCompte } from "@/lib/clone";
import { courrielCherche, empreinteCourriel, identifiantSupport, identifiantSupportDe, morceauCherche, supportDuTitulaire } from "@/lib/clone-support";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./admin/aides";

// Le support d'un titulaire (lot 4 de l'audit, B7) : l'identifiant de support que le titulaire lit dans Aide, et la recherche
// de l'équipe, par cet identifiant, l'identifiant opaque ou l'adresse e-mail, toujours entiers, jamais par morceaux, notée au
// journal sans l'adresse.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const FORME = /^MG-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/;

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", "secret-des-essais-de-la-console-assez-long");
  etat.db = await baseEssai();
  await compte(etat.db, { id: "ondine", courriel: "ondine@exemple.fr" });
  await compte(etat.db, { id: "paul", courriel: "paul.martin@exemple.ch" });
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('ondine', 't_ondine1234', 'europe', 'x')");
  await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('paul', 't_paul123456', 'europe', 'x')");
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
});
afterEach(() => vi.unstubAllEnvs());

describe("l'identifiant de support", () => {
  it("MG et huit signes sans ambiguïté ; tiré une fois, même par deux demandes à la fois ; propre à chaque compte", async () => {
    const a = await identifiantSupportDe(etat.db, "ondine");
    expect(a).toMatch(FORME);
    expect(await identifiantSupportDe(etat.db, "ondine")).toBe(a);
    const b = await Promise.all([1, 2, 3].map(() => identifiantSupportDe(etat.db, "paul")));
    expect(new Set(b).size).toBe(1);
    expect(b[0]).toMatch(FORME);
    expect(b[0]).not.toBe(a);
    expect(await supportDuTitulaire(etat.db, "t_ondine1234")).toBe(a);
    expect(await supportDuTitulaire(etat.db, "t_inconnu123")).toBeNull();
  });

  it("se lit tel qu'on le tape ou le dicte ; un morceau ou un signe ambigu ne vaut rien", () => {
    for (const x of ["MG-7Q4K-2PXD", "mg-7q4k-2pxd", " MG 7Q4K 2PXD ", "7Q4K2PXD", "MG7Q4K2PXD", "7q4k-2pxd"]) expect(identifiantSupport(x), x).toBe("MG-7Q4K-2PXD");
    for (const x of ["MG-7Q4K", "7Q4K", "MG-7Q4K-2PXO", "MG-7Q4K-2PX1", "MG-7Q4K-2PXDD", "MG-7Q4K-2PX%", "", 42, null]) expect(identifiantSupport(x), String(x)).toBeNull();
  });

  it("s'efface avec le compte", async () => {
    await identifiantSupportDe(etat.db, "ondine");
    await effacerCompte(etat.db, "ondine");
    expect(await etat.db.un("SELECT 1 AS n FROM clone_support WHERE utilisateur = 'ondine'")).toBeUndefined();
  });
});

describe("retrouver un titulaire", () => {
  it("par son identifiant opaque, son identifiant de support ou son adresse entière, sans les majuscules", async () => {
    const support = await identifiantSupportDe(etat.db, "paul");
    expect(await chercherTitulaire(etat.db, " t_ondine1234 ")).toEqual({ par: "identifiant", titulaire: "t_ondine1234" });
    expect(await chercherTitulaire(etat.db, "t_inexistant1234")).toEqual({ par: "identifiant", titulaire: null });
    expect(courrielCherche("andre\u0301@exemple.fr")).toBe("andr\u00e9@exemple.fr");
    expect(await chercherTitulaire(etat.db, support.toLowerCase())).toEqual({ par: "support", titulaire: "t_paul123456" });
    expect(await chercherTitulaire(etat.db, "MG-2222-2222")).toEqual({ par: "support", titulaire: null });
    expect(await chercherTitulaire(etat.db, "  Paul.Martin@Exemple.CH ")).toEqual({ par: "courriel", empreinte: empreinteCourriel("paul.martin@exemple.ch"), titulaire: "t_paul123456" });
  });

  it("jamais par morceaux : une adresse incomplète, un joker ou un prénom ne trouvent personne", async () => {
    for (const morceau of ["paul.martin@exemple.c", "aul.martin@exemple.ch", "%@exemple.ch", "paul_martin@exemple.ch", "paul.martin@%"]) {
      const r = await chercherTitulaire(etat.db, morceau).catch((e: unknown) => e);
      expect(r instanceof Refus || (r as Recherche).titulaire === null, morceau).toBe(true);
    }
    for (const rien of ["", "   ", "Paul", "paul.martin@exemple", "t_", "MG-", 42, null])
      await expect(chercherTitulaire(etat.db, rien), String(rien)).rejects.toThrow(TCA.rechercheInvalide);
    expect(courrielCherche(`${"a".repeat(250)}@exemple.ch`)).toBeNull();
  });

  it("une adresse, ou son morceau, est bornée avant le nettoyage ; à sa borne, elle se lit comme avant", () => {
    const recus = (f: () => unknown) => {
      const espion = vi.spyOn(String.prototype, "normalize");
      try {
        f();
        return espion.mock.contexts.map((t) => String(t).length);
      } finally {
        espion.mockRestore();
      }
    };
    // Une adresse trop longue : refusée sans être composée ; un morceau trop long : coupé avant de l'être.
    for (const n of [4 * 254, 5000]) {
      const longue = `${"a".repeat(n)}@exemple.ch`;
      expect(courrielCherche(longue)).toBeNull();
      expect(recus(() => courrielCherche(longue))).toEqual([]);
      expect(morceauCherche(longue)).toBe("a".repeat(254));
      expect(Math.max(...recus(() => morceauCherche(longue)))).toBeLessThanOrEqual(8 * 254);
    }
    // Des lettres décomposées en quatre points de code, des émojis, des blancs autour.
    const quatre = "\u1fa7".normalize("NFD");
    expect([...quatre]).toHaveLength(4);
    expect(courrielCherche(`${quatre.repeat(243)}@exemple.ch`)).toBe(`${"\u1fa7".repeat(243)}@exemple.ch`);
    expect(courrielCherche(`${quatre.repeat(244)}@exemple.ch`)).toBeNull();
    expect(courrielCherche(`a${"\u{1f33f}".repeat(121)}@exemple.ch`)).toBe(`a${"\u{1f33f}".repeat(121)}@exemple.ch`);
    const entouree = `${" \n".repeat(5000)}Andre\u0301@Exemple.fr${"\t".repeat(5000)}`;
    expect(courrielCherche(entouree)).toBe("andr\u00e9@exemple.fr");
    expect(recus(() => courrielCherche(entouree))).toEqual([17]);
    // Le morceau tel qu'il se lisait : composé en entier, puis en minuscules et coupé.
    const avant = (x: string) => x.trim().normalize("NFC").toLowerCase().slice(0, 254);
    const SIGNES = ["a", "E", "e\u0301", " \u0301", "o\u0302\u0323", quatre, "\u212b", "\u0130", "\u03a3", "\u{1f33f}", " ", "\n", "@", "."];
    let graine = 20261223;
    const tirer = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    for (const x of ["", "   ", entouree, quatre.repeat(254), quatre.repeat(600), "\u{1f33f}".repeat(127), "\u{1f33f}".repeat(2000), `${"a".repeat(253)}\u0130`])
      expect(morceauCherche(x), JSON.stringify(x.slice(0, 20))).toBe(avant(x));
    for (let i = 0; i < 1500; i++) {
      const x = Array.from({ length: tirer(3000) }, () => SIGNES[tirer(SIGNES.length)]).join("");
      expect(morceauCherche(x), JSON.stringify(x)).toBe(avant(x));
    }
  });

  it("la route : à clones.voir ; au journal, la voie, l'empreinte et le titulaire, jamais l'adresse ; rien trouvé : 404", async () => {
    const appel = (qui: string, q: unknown) =>
      chercher(new Request("http://localhost/api/admin/clones/chercher", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify({ q }) }), {
        params: Promise.resolve({}),
      });
    expect((await appel("lecteur", "ondine@exemple.fr")).status).toBe(403);
    const r = await appel("exploitant", "Ondine@exemple.fr");
    expect([r.status, await r.json()]).toEqual([200, { titulaire: "t_ondine1234" }]);
    const rien = await appel("exploitant", "personne@exemple.fr");
    expect([rien.status, await rien.json()]).toEqual([404, { erreur: TCA.aucunTitulaire }]);
    const invalide = await appel("exploitant", "ondine");
    expect([invalide.status, await invalide.json()]).toEqual([400, { erreur: TCA.rechercheInvalide }]);
    const lignes = (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.filter((l) => l.action === "clones.cherche").reverse();
    expect(lignes.map((l) => [l.qui, l.resultat, l.detail])).toEqual([
      ["lecteur", "refuse 403", null],
      ["exploitant", "ok", { par: "E-mail", empreinte: empreinteCourriel("ondine@exemple.fr"), titulaire: "t_ondine1234" }],
      ["exploitant", "refuse 404", { par: "E-mail", empreinte: empreinteCourriel("personne@exemple.fr"), titulaire: null }],
      ["exploitant", "refuse 400", null],
    ]);
    expect(JSON.stringify(lignes)).not.toMatch(/ondine@|personne@/i);
  });

  it("30 recherches par heure et par membre, puis 429 ; un autre membre n'en est pas gêné", async () => {
    await membre(etat.db, { utilisateur: "second", role: "exploitation" });
    const appel = (qui: string) =>
      chercher(new Request("http://localhost/api/admin/clones/chercher", { method: "POST", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify({ q: "t_ondine1234" }) }), {
        params: Promise.resolve({}),
      });
    for (let i = 0; i < 30; i++) expect((await appel("exploitant")).status).toBe(200);
    const trop = await appel("exploitant");
    expect([trop.status, await trop.json()]).toEqual([429, { erreur: TCA.tropDeRecherches }]);
    expect((await appel("second")).status).toBe(200);
  });
});
