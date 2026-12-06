import { beforeEach, describe, expect, it, vi } from "vitest";
import { chercher, initiales, PAR_GROUPE, sansAccents } from "@/lib/admin/recherche";
import { noter } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre, T0 } from "./aides";

// La recherche de la console (⌘K, toile K-Recherche) : les entreprises, les membres et le journal, chacun borné aux droits du
// membre (le rôle Lecture ne voit ni Membres ni Journal) et à son périmètre ; 5 au plus par groupe ; les accents ignorés.

vi.mock("server-only", () => ({}));
const simule = vi.hoisted(() => ({ clients: [] as { id: string; entreprise: string | null; nom_agent: string | null }[] }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return { ...vrai, atelier: { ...vrai.atelier, clients: async () => ({ clients: simule.clients, porte: true }) } };
});

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
  simule.clients = [
    { id: "les-melezes", entreprise: "Les Mélèzes", nom_agent: "Max" },
    { id: "garage-essai", entreprise: "Garage du Lac", nom_agent: "Léa" },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `boulangerie-${i}`, entreprise: `Boulangerie ${i}`, nom_agent: null })),
  ];
});

describe("la recherche de la console", () => {
  it("trouve une entreprise sans accents, par son nom ou celui de son agent", async () => {
    const a = acces({ superadmin: true });
    const r = await chercher(db, a, "melezes");
    expect(r.entreprises.map((e) => [e.nom, e.sous, e.lien, e.ini])).toEqual([["Les Mélèzes", "Max", "/admin/entreprises/les-melezes", "LM"]]);
    expect((await chercher(db, a, "LEA")).entreprises.map((e) => e.nom)).toEqual(["Garage du Lac"]);
  });

  it("5 au plus par groupe, rien pour un texte vide", async () => {
    const a = acces({ superadmin: true });
    expect((await chercher(db, a, "boulangerie")).entreprises).toHaveLength(PAR_GROUPE);
    expect(await chercher(db, a, "   ")).toEqual({ entreprises: [], membres: [], journal: [] });
  });

  it("une entreprise hors du périmètre ne se trouve pas", async () => {
    const a = acces({ externe: true, droits: ["clients.voir"], perimetre: ["garage-essai"] });
    expect((await chercher(db, a, "les")).entreprises).toEqual([]);
    expect((await chercher(db, a, "garage")).entreprises.map((e) => e.nom)).toEqual(["Garage du Lac"]);
  });

  it("les membres et le journal, à leurs droits seulement", async () => {
    const chef = await membre(db, { utilisateur: "camille", role: "superadmin" });
    await noter(db, { qui: "camille", courriel: "camille@megga.test", action: "membres.modifier", cible: "camille", resultat: "ok", detail: null }, T0);
    const r = await chercher(db, chef, "camille", T0);
    expect(r.membres.map((m) => [m.nom, m.lien])).toEqual([["CAMILLE", "/admin/equipe/membres/camille"]]);
    expect(r.journal.map((g) => g.nom)).toEqual([TA.actionsJournal["membres.modifier"]]);
    expect(r.journal[0].lien).toMatch(/^\/admin\/journal\?g=\d+$/);
    // Lecture : ni Membres ni Journal
    const lecture = acces({ droits: ["clients.voir"] });
    const l = await chercher(db, lecture, "camille", T0);
    expect([l.membres, l.journal]).toEqual([[], []]);
  });

  it("les initiales et les accents", () => {
    expect(initiales("Les Mélèzes")).toBe("LM");
    expect(initiales("Garage")).toBe("G");
    expect(sansAccents("Mélèzes")).toBe("melezes");
  });
});
