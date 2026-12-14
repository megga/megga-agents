import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dateDe, joursDuFil } from "@/lib/clone-fil";

// Les intitulés de jour du fil (la toile, Main : `.jour`). Le fuseau et le « maintenant » sont toujours donnés : l'essai
// ne doit dépendre ni de l'heure ni du réglage de la machine qui le lance.

const PARIS = "Europe/Paris";
const LA = "America/Los_Angeles";
const KOLKATA = "Asia/Kolkata";
/** Un instant, écrit en temps universel, comme la porte le rend. */
const t = (iso: string) => new Date(iso).getTime();
const le = (iso: string) => ({ le: iso });

describe("les intitulés d'une suite de messages", () => {
  // Vendredi 11 décembre 2026, 14 h 30 à Paris.
  const maintenant = t("2026-12-11T13:30:00Z");

  it("en pose un avant le premier, puis à chaque changement de journée", () => {
    expect(
      joursDuFil([le("2026-12-09T08:00:00Z"), le("2026-12-09T17:00:00Z"), le("2026-12-10T07:00:00Z"), le("2026-12-11T08:00:00Z")], PARIS, maintenant),
    ).toEqual(["Mercredi 9 déc.", null, "Hier", "Aujourd’hui"]);
  });

  it("n'en pose qu'un quand tout le fil tient dans la même journée", () => {
    expect(joursDuFil([le("2026-12-11T07:00:00Z"), le("2026-12-11T08:00:00Z"), le("2026-12-11T09:00:00Z")], PARIS, maintenant)).toEqual([
      "Aujourd’hui",
      null,
      null,
    ]);
  });

  it("dit « Demain » d'un message daté d'un peu plus tard que l'horloge du navigateur", () => {
    expect(joursDuFil([le("2026-12-12T08:00:00Z")], PARIS, maintenant)).toEqual(["Demain"]);
  });

  it("laisse un message sans date lisible sous l'intitulé en cours, sans couper le fil", () => {
    expect(joursDuFil([le("2026-12-10T09:00:00Z"), { le: undefined }, le("2026-12-10T10:00:00Z"), le("2026-12-11T09:00:00Z")], PARIS, maintenant)).toEqual([
      "Hier",
      null,
      null,
      "Aujourd’hui",
    ]);
  });

  it("pose le premier intitulé même si le fil commence par un message sans date", () => {
    expect(joursDuFil([{ le: null }, le("2026-12-11T09:00:00Z")], PARIS, maintenant)).toEqual([null, "Aujourd’hui"]);
  });

  it("ne pose rien sur un fil vide", () => {
    expect(joursDuFil([], PARIS, maintenant)).toEqual([]);
  });

  it("compte les journées dans le fuseau du titulaire, pas en temps universel", () => {
    // 23 h 30 le 11 décembre à Los Angeles, c'est déjà le 12 en temps universel. Vu de là-bas, c'est « Aujourd’hui » ;
    // une version qui compterait en UTC dirait « Demain ». L'essai tombe donc où qu'il tourne, le fuseau étant donné.
    const laMaintenant = t("2026-12-11T20:00:00Z"); // 12 h à Los Angeles
    expect(joursDuFil([le("2026-12-12T07:30:00Z")], LA, laMaintenant)).toEqual(["Aujourd’hui"]);
    // Et vu de Paris, le même instant est bien le lendemain.
    expect(joursDuFil([le("2026-12-12T07:30:00Z")], PARIS, laMaintenant)).toEqual(["Demain"]);
  });

  it("tient les fuseaux à la demi-heure", () => {
    // 00 h 15 le 12 décembre à Kolkata (+5:30), soit 18 h 45 le 11 en temps universel.
    const kolkataMaintenant = t("2026-12-11T19:00:00Z");
    expect(joursDuFil([le("2026-12-11T18:45:00Z")], KOLKATA, kolkataMaintenant)).toEqual(["Aujourd’hui"]);
    expect(joursDuFil([le("2026-12-11T18:15:00Z")], KOLKATA, kolkataMaintenant)).toEqual(["Hier"]);
  });

  it("tient le changement d'heure : une journée de 23 h et une de 25 h restent des journées", () => {
    // Paris, nuit du 24 au 25 octobre 2026 (on recule d'une heure) et du 28 au 29 mars (on avance).
    expect(joursDuFil([le("2026-10-24T21:30:00Z")], PARIS, t("2026-10-25T09:00:00Z"))).toEqual(["Hier"]);
    expect(joursDuFil([le("2026-03-28T22:30:00Z")], PARIS, t("2026-03-29T08:00:00Z"))).toEqual(["Hier"]);
    // 0 h 30 le 25 à Paris, le jour même du recul : « Aujourd'hui » dans le fuseau, « Hier » si le calcul se faisait en UTC.
    expect(joursDuFil([le("2026-10-24T22:30:00Z")], PARIS, t("2026-10-25T09:00:00Z"))).toEqual(["Aujourd’hui"]);
  });

  it("écrit la date sans « 1er », comme la planche, et l'année dès qu'elle n'est pas celle du jour", () => {
    // Décision de Julien du 13.12.2026 (issue 457) : l'année paraît hors de l'année en cours, pour qu'un fil qu'on
    // remonte ne donne pas deux fois le même intitulé à douze mois d'écart.
    expect(joursDuFil([le("2026-11-01T09:00:00Z")], PARIS, maintenant)).toEqual(["Dimanche 1 nov."]);
    expect(joursDuFil([le("2025-12-12T09:00:00Z")], PARIS, maintenant)).toEqual(["Vendredi 12 déc. 2025"]);
    expect(joursDuFil([le("2027-01-04T09:00:00Z")], PARIS, maintenant)).toEqual(["Lundi 4 janv. 2027"]);
  });
});

describe("la date d'un échange", () => {
  it("ne lit que ce qui est lisible", () => {
    for (const mauvais of [undefined, null, "", "pas une date", 12, {}, new Date("x")]) expect(dateDe(mauvais)).toBeNull();
    expect(dateDe("2026-12-11T13:30:00Z")?.toISOString()).toBe("2026-12-11T13:30:00.000Z");
  });
});

describe("les intitulés dans l'écran", () => {
  // Le calcul ne sert à rien s'il n'est pas rendu. Ces lignes lisent la SOURCE, pas le rendu : elles gardent le câblage
  // (la fonction appelée, l'intitulé écrit devant le message, la date gardée à la lecture) et les classes de la toile.
  // Elles ne prouvent pas qu'un intitulé paraît à l'écran : c'est à l'œil et au navigateur de le dire.
  const ecran = readFileSync("src/app/clone/(logiciel)/conversation.tsx", "utf8");

  it("sont calculés pour les messages affichés, dans le fuseau du titulaire, et écrits devant eux", () => {
    expect(ecran).toContain("joursDuFil(echanges, fuseau)");
    expect(ecran).toMatch(/\{jours\[i\] && </);
  });

  it("portent les mesures de la toile : centré, 12 px, 500, la troisième encre", () => {
    const ligne = ecran.split("\n").find((l) => l.includes("jours[i] &&"));
    expect(ligne).toBeDefined();
    for (const classe of ["self-center", "text-[12px]", "font-medium", "text-c-texte-3"]) expect(ligne).toContain(classe);
  });

  it("prennent le fuseau seul, pas « fuseau|année » que rend lireFuseau (Intl le refuserait et l'écran planterait)", () => {
    expect(ecran).toContain('useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|")');
    expect(ecran).not.toContain("useState(lireFuseau)");
    expect(() => joursDuFil([{ le: "2026-12-11T13:30:00Z" }], "Europe/Paris|2026")).toThrow();
  });

  it("gardent la date que la porte rend, sans quoi il n'y aurait rien à grouper", () => {
    expect(ecran).toContain("...(e.le ? { le: e.le } : {})");
  });
});
