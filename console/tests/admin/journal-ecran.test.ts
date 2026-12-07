import { beforeEach, describe, expect, it } from "vitest";
import { adresseJournal, initiales, lireParams, nombreDeFiltres } from "@/app/admin/(espace)/journal/adresse";
import { clonesDuJournal, debutPeriode, jourDeZurich, lireJournal, nombresParJour, noter } from "@/lib/admin/journal";
import { creerTableClone, lier } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, T0 } from "./aides";

// L'écran du Journal (toile Console MEGGA, Journal.dc.html) : son adresse, les filtres Résultat et Client, le nombre de gestes
// de chaque jour de Zurich sur toute la sélection, et les clones que le filtre Client propose (par leur titulaire opaque).

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
});

const geste = (action: string, cible: string | null, resultat = "ok") => ({ qui: "s", courriel: "s@megga.test", action, cible, resultat, detail: null });
const s = acces({ utilisateur: "s", superadmin: true });

describe("l'adresse du journal", () => {
  it("se lit et s'écrit pareil, sans ce qui vaut sa valeur de départ", () => {
    const p = lireParams({ q: " jeton ", membre: "u1", res: ["refuse", "ok", "refuse", "autre"], per: "7", cli: ["a1", "compte:x", "a1"], p: "3", g: "12" });
    expect(p).toEqual({ q: "jeton", membre: "u1", res: ["refuse", "ok"], per: 7, cli: ["a1", "compte:x"], p: 3, g: 12, vue: "equipe", quoi: null, m: null });
    expect(lireParams(new URLSearchParams(adresseJournal(p).split("?")[1]))).toEqual(p);
    expect(adresseJournal(lireParams({}))).toBe("/admin/journal");
    expect(adresseJournal({ ...lireParams({}), p: 1, res: ["ok"] })).toBe("/admin/journal?res=ok");
  });

  it("refuse ce qu'une adresse fabriquée pourrait gonfler", () => {
    const p = lireParams({ per: "12", p: "-4", g: "1.5", cli: [...Array(150).keys()].map((i) => `c${i}`).concat("x".repeat(101)) });
    expect([p.per, p.p, p.g, p.cli.length, p.cli.includes("x".repeat(101))]).toEqual([null, 1, null, 100, false]);
    expect(lireParams({ p: "999999999" }).p).toBe(100_000);
    expect(lireParams({ q: "a".repeat(300) }).q).toHaveLength(100);
  });

  it("compte chaque filtre actif, et tire les initiales d'un nom", () => {
    expect(nombreDeFiltres({ res: ["ok"], per: 30, cli: ["a", "b"] })).toBe(4);
    expect(nombreDeFiltres({ res: [], per: null, cli: [] })).toBe(0);
    expect(initiales("Boulangerie du Lac")).toBe("BL");
    expect(initiales("garage")).toBe("G");
    expect(initiales("Le Lac")).toBe("L");
    expect(initiales("Élodie Été")).toBe("ÉÉ");
  });
});

describe("les filtres et les nombres du journal", () => {
  it("garde les refus, les réussites, ou les deux ; plusieurs cibles à la fois", async () => {
    await noter(db, geste("a", "client:a1"), T0);
    await noter(db, geste("b", "client:b2", "refuse 403"), T0);
    await noter(db, geste("c", "compte:x"), T0);
    const actions = async (f: Parameters<typeof lireJournal>[2]) => (await lireJournal(db, s, f)).lignes.map((l) => l.action).sort();
    expect(await actions({ page: 1, resultats: ["refuse"] })).toEqual(["b"]);
    expect(await actions({ page: 1, resultats: ["ok"] })).toEqual(["a", "c"]);
    expect(await actions({ page: 1, resultats: ["ok", "refuse"] })).toEqual(["a", "b", "c"]);
    expect(await actions({ page: 1, cibles: ["client:a1", "compte:x"] })).toEqual(["a", "c"]);
    expect((await lireJournal(db, s, { page: 1, cibles: ["client:a1"] })).total).toBe(1);
  });

  it("compte les gestes de chaque jour de Zurich sur toute la sélection, au-delà de la page", async () => {
    // 23 h 30 à Zurich le 18 (22 h 30 UTC) et 0 h 30 le 19 (23 h 30 UTC le 18) : deux jours de Zurich, un seul jour UTC.
    await noter(db, geste("tard", null), new Date("2026-11-18T22:30:00Z"));
    await noter(db, geste("minuit", null), new Date("2026-11-18T23:30:00Z"));
    for (let i = 0; i < 60; i++) await noter(db, geste(`g${i}`, null, i % 2 ? "refuse 403" : "ok"), new Date(T0.getTime() - i * 60_000));
    const n = await nombresParJour(db, s, { page: 1 }, undefined, ["2026-11-18", "2026-11-19", "2026-11-17"]);
    expect(Object.fromEntries(n)).toEqual({ "2026-11-18": 61, "2026-11-19": 1, "2026-11-17": 0 });
    const refus = await nombresParJour(db, s, { page: 1, resultats: ["refuse"] }, undefined, ["2026-11-18"]);
    expect(refus.get("2026-11-18")).toBe(30);
    expect(jourDeZurich("2026-11-18T23:30:00Z")).toBe("2026-11-19");
    expect((await nombresParJour(db, s, { page: 1 }, undefined, [])).size).toBe(0);
  });

  it("borne une période au jour de Zurich : aujourd'hui seul, ou les jours d'avant", () => {
    const tard = new Date("2026-11-18T23:30:00Z"); // le 19 à Zurich
    expect(debutPeriode(1, tard)).toBe("2026-11-19");
    expect(debutPeriode(7, tard)).toBe("2026-11-13");
    expect(debutPeriode(30, new Date("2026-03-29T12:00:00Z"))).toBe("2026-02-28");
  });

  it("propose les clones touchés par leur titulaire opaque, seulement ceux que le membre voit", async () => {
    await creerTableClone(db);
    await compte(db, { id: "u-clone", courriel: "camille@exemple.test", nom: "Camille" });
    await compte(db, { id: "u-autre", courriel: "sacha@exemple.test", nom: "Sacha" });
    await lier(db, "u-clone", { titulaire: "t_abc123", zone: "europe" });
    await lier(db, "u-autre", { titulaire: "t_zzz999", zone: "europe" });
    await noter(db, geste("comptes.suspendu", "compte:u-clone"), T0);
    await noter(db, geste("comptes.suspendu", "compte:u-clone"), T0);
    expect(await clonesDuJournal(db, s)).toEqual([{ titulaire: "t_abc123", cible: "compte:u-clone" }]);
    // Un membre limité à ses propres gestes ne voit pas ceux des autres, ni donc leurs clones.
    expect(await clonesDuJournal(db, acces({ utilisateur: "autre", droits: ["clients.voir"], perimetre: ["a1"] }))).toEqual([]);
  });
});
