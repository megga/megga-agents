import { describe, expect, it } from "vitest";
import { ADRESSES, type EtatEtape, type Vue, vueDe, vueJuste } from "@/app/clone/securite/premiere/adresses";

// Le temps que l'étape de sécurité montre pour chaque adresse : ouverte sans ce qu'il lui faut, elle revient au bon temps.

const vide: EtatEtape = { attend: "facteur", motDePasse: true, qr: false, codes: false, geste: false, supprimable: true, raison: false, preuve: false };
const VUES = Object.keys(ADRESSES) as Vue[];
const pour = (e: Partial<EtatEtape>) => Object.fromEntries(VUES.map((v) => [v, vueJuste(v, { ...vide, ...e })]));

describe("le temps d'une adresse de l'étape de sécurité", () => {
  it("se lit dans l'adresse", () => {
    for (const v of VUES) expect(vueDe(ADRESSES[v])).toBe(v);
    expect(vueDe("/clone/securite")).toBeUndefined();
  });

  it("rechargée, rien n'est en main : le départ, le mot de passe, la raison", () => {
    expect(pour({})).toEqual({
      depart: "depart", application: "application", qr: "application", codes: "depart", notes: "depart", identite: "depart", appli: "depart", secours: "depart",
      raison: "raison", confirmer: "raison", preuve: "raison",
    });
    expect(pour({ motDePasse: false, supprimable: false })).toEqual(Object.fromEntries(VUES.map((v) => [v, "depart"])));
  });

  it("les codes de secours en main : eux seuls, jusqu'à ce qu'ils soient notés", () => {
    for (const attend of ["facteur", "codes"] as const) expect(pour({ attend, codes: true })).toEqual(Object.fromEntries(VUES.map((v) => [v, v === "notes" ? "notes" : "codes"])));
  });

  it("la clé posée : ses codes, ou la preuve que leur création attend", () => {
    expect(new Set(Object.values(pour({ attend: "codes" })))).toEqual(new Set(["codes"]));
    expect(pour({ attend: "codes", geste: true }).identite).toBe("identite");
  });

  it("un facteur à donner : ses moyens, rien d'autre", () => {
    expect(pour({ attend: "preuve", supprimable: false, geste: true })).toEqual(Object.fromEntries(VUES.map((v) => [v, v === "appli" || v === "secours" ? v : "depart"])));
  });

  it("la suppression avance d'un temps à la fois", () => {
    expect(pour({ raison: true })).toMatchObject({ raison: "raison", confirmer: "confirmer", preuve: "confirmer" });
    expect(pour({ raison: true, preuve: true }).preuve).toBe("preuve");
  });
});
