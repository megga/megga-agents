import { beforeEach, describe, expect, it } from "vitest";
import { lister } from "@/lib/agents";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, semerAgent } from "./admin/aides";

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
  for (const id of ["u1", "u2"]) await compte(db, { id, courriel: `${id}@exemple.test` });
});

describe("les agents d'un compte", () => {
  it("se lisent entiers, le plus récent en premier", async () => {
    const alix = await semerAgent(db, "u1", { prenom: "Alix", metier: "immobilier" }, new Date("2026-11-17T10:00:00Z"));
    const lea = await semerAgent(db, "u1", { prenom: "Léa", metier: "sante", couleur: 1, yeux: 2, epingle: true }, new Date("2026-11-17T11:00:00Z"));
    expect(await lister(db, "u1")).toEqual([lea, alix]);
  });

  it("ne sont jamais ceux d'un autre compte", async () => {
    await semerAgent(db, "u1", { prenom: "Alix", metier: "immobilier" });
    expect(await lister(db, "u2")).toEqual([]);
  });
});
