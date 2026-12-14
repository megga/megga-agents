import { describe, expect, it } from "vitest";
import { parJour } from "@/lib/clone-fil";
import { heureLocaleEnMots } from "@/lib/clone-routines";

// Le Journal, vue « Fait » (la toile, Journal : `.groupe-jour`, `.fait-ligne .heure`) : les actions rangées par journée du
// titulaire, chacune avec son heure dans son fuseau. Le fuseau et le « maintenant » sont toujours donnés.

const PARIS = "Europe/Paris";
const LA = "America/Los_Angeles";
const t = (iso: string) => new Date(iso).getTime();
const l = (id: number, le: string | undefined) => ({ id, le });

describe("le Journal rangé par journée", () => {
  // Vendredi 11 décembre 2026, 14 h 30 à Paris.
  const maintenant = t("2026-12-11T13:30:00Z");

  it("ouvre un groupe à chaque journée, dans l'ordre de la porte (du plus récent au plus ancien)", () => {
    const g = parJour([l(4, "2026-12-11T09:00:00Z"), l(3, "2026-12-11T05:40:00Z"), l(2, "2026-12-10T17:05:00Z"), l(1, "2026-12-08T08:10:00Z")], PARIS, maintenant);
    expect(g.map((x) => [x.jour, x.lignes.map((y) => y.id)])).toEqual([
      ["Aujourd’hui", [4, 3]],
      ["Hier", [2]],
      ["Mardi 8 déc.", [1]],
    ]);
  });

  it("range par la journée du titulaire, pas par celle du serveur", () => {
    // 5 h 40 à Paris le 11, mais 21 h 40 le 10 à Los Angeles.
    const lignes = [l(2, "2026-12-11T05:40:00Z"), l(1, "2026-12-10T20:00:00Z")];
    expect(parJour(lignes, PARIS, maintenant).map((x) => x.jour)).toEqual(["Aujourd’hui", "Hier"]);
    expect(parJour(lignes, LA, maintenant).map((x) => x.jour)).toEqual(["Hier"]);
  });

  it("dit l'année d'une journée qui n'est pas de l'année en cours", () => {
    expect(parJour([l(1, "2025-12-30T10:00:00Z")], PARIS, maintenant)[0].jour).toBe("Mardi 30 déc. 2025");
  });

  it("laisse une ligne sans date lisible dans la journée en cours, et en tête dans un groupe sans intitulé", () => {
    expect(parJour([l(3, "2026-12-11T09:00:00Z"), l(2, undefined), l(1, "2026-12-10T09:00:00Z")], PARIS, maintenant).map((x) => [x.jour, x.lignes.map((y) => y.id)])).toEqual([
      ["Aujourd’hui", [3, 2]],
      ["Hier", [1]],
    ]);
    expect(parJour([l(2, "illisible"), l(1, "2026-12-10T09:00:00Z")], PARIS, maintenant).map((x) => [x.jour, x.lignes.map((y) => y.id)])).toEqual([
      [null, [2]],
      ["Hier", [1]],
    ]);
  });

  it("ne rend rien d'une suite vide", () => {
    expect(parJour([], PARIS, maintenant)).toEqual([]);
  });
});

describe("l'heure d'une ligne", () => {
  it("se dit comme la toile, dans le fuseau du titulaire", () => {
    expect(heureLocaleEnMots(t("2026-12-11T05:40:00Z"), PARIS)).toBe("6 h 40");
    expect(heureLocaleEnMots(t("2026-12-11T08:00:00Z"), PARIS)).toBe("9 h");
    expect(heureLocaleEnMots(t("2026-12-11T08:05:00Z"), LA)).toBe("0 h 05");
  });
});
