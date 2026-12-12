import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jourDuFil, joursDuFil } from "@/lib/clone-fil";

// Les intitulés de jour du fil (la toile, Main : `.jour`). Tout est calculé contre un « maintenant » donné, pour que
// l'essai ne dépende pas de l'heure à laquelle il tourne.

/** Une date locale, écrite comme on la lit : le fuseau de la machine est celui du titulaire. */
const local = (a: number, m: number, j: number, h = 12, mn = 0) => new Date(a, m - 1, j, h, mn);

describe("l'intitulé du jour d'un message", () => {
  const maintenant = local(2026, 12, 12, 15, 30);

  it("dit « Aujourd’hui » pour le jour même, d'un bout à l'autre de la journée", () => {
    expect(jourDuFil(local(2026, 12, 12, 0, 1).toISOString(), maintenant)).toBe("Aujourd’hui");
    expect(jourDuFil(local(2026, 12, 12, 23, 59).toISOString(), maintenant)).toBe("Aujourd’hui");
  });

  it("dit « Hier » pour la veille, même une minute avant minuit", () => {
    expect(jourDuFil(local(2026, 12, 11, 23, 59).toISOString(), maintenant)).toBe("Hier");
    expect(jourDuFil(local(2026, 12, 11, 0, 0).toISOString(), maintenant)).toBe("Hier");
  });

  it("écrit le jour et la date au-delà, avec une majuscule, comme la planche", () => {
    // Le 3 décembre 2026 est un jeudi.
    expect(jourDuFil(local(2026, 12, 3).toISOString(), maintenant)).toBe("Jeudi 3 déc.");
    expect(jourDuFil(local(2026, 1, 1).toISOString(), maintenant)).toBe("Jeudi 1 janv.");
  });

  it("ne dit rien d'une date que la porte n'a pas rendue, ou qu'on ne sait pas lire", () => {
    for (const mauvais of [undefined, null, "", "pas une date", 12, {}]) expect(jourDuFil(mauvais, maintenant)).toBeNull();
  });

  it("ne confond pas le jour local avec le jour UTC", () => {
    // 23 h 30 locales, un jour où l'écart au temps universel fait basculer la date là-bas mais pas ici.
    const tard = local(2026, 12, 12, 23, 30);
    expect(jourDuFil(tard.toISOString(), maintenant)).toBe("Aujourd’hui");
  });
});

describe("les intitulés d'une suite de messages", () => {
  const maintenant = local(2026, 12, 12, 15, 30);
  const m = (d: Date) => ({ le: d.toISOString() });

  it("en pose un avant le premier message, puis à chaque changement de jour", () => {
    expect(
      joursDuFil([m(local(2026, 12, 10, 9)), m(local(2026, 12, 10, 18)), m(local(2026, 12, 11, 8)), m(local(2026, 12, 12, 9))], maintenant),
    ).toEqual(["Jeudi 10 déc.", null, "Hier", "Aujourd’hui"]);
  });

  it("n'en pose qu'un quand tout le fil tient dans la même journée", () => {
    expect(joursDuFil([m(local(2026, 12, 12, 8)), m(local(2026, 12, 12, 9)), m(local(2026, 12, 12, 10))], maintenant)).toEqual([
      "Aujourd’hui",
      null,
      null,
    ]);
  });

  it("laisse un message sans date sous l'intitulé en cours, sans couper le fil", () => {
    expect(joursDuFil([m(local(2026, 12, 11, 9)), { le: undefined }, m(local(2026, 12, 11, 10)), m(local(2026, 12, 12, 9))], maintenant)).toEqual([
      "Hier",
      null,
      null,
      "Aujourd’hui",
    ]);
  });

  it("ne pose rien sur un fil vide", () => {
    expect(joursDuFil([], maintenant)).toEqual([]);
  });

  it("pose le premier intitulé même si le fil commence par un message sans date", () => {
    expect(joursDuFil([{ le: null }, m(local(2026, 12, 12, 9))], maintenant)).toEqual([null, "Aujourd’hui"]);
  });
});

describe("les intitulés dans l'écran", () => {
  // Le calcul ci-dessus ne sert à rien s'il n'est pas rendu. Ces lignes gardent le lien entre la fonction et le fil ;
  // elles lisent du texte, pas une mise en page, et c'est pourquoi elles disent aussi quelle classe l'intitulé porte.
  const ecran = readFileSync("src/app/clone/(logiciel)/conversation.tsx", "utf8");

  it("sont calculés pour les messages affichés, et écrits devant eux", () => {
    expect(ecran).toContain("joursDuFil(echanges)");
    expect(ecran).toMatch(/\{jours\[i\] && </);
  });

  it("portent les mesures de la toile : centré, 12 px, 500, la troisième encre", () => {
    const ligne = ecran.split("\n").find((l) => l.includes("jours[i] &&"));
    expect(ligne).toBeDefined();
    for (const classe of ["self-center", "text-[12px]", "font-medium", "text-c-texte-3"]) expect(ligne).toContain(classe);
  });

  it("gardent la date que la porte rend, sans quoi il n'y aurait rien à grouper", () => {
    expect(ecran).toContain("...(e.le ? { le: e.le } : {})");
  });
});
