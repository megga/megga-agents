import { describe, expect, it } from "vitest";
import { coutsParPoste, lireRaisonnent, modelesQuiRaisonnent, posteDuModele, postesDistincts } from "@/lib/admin/postes-modeles";
import type { Acces } from "@/lib/admin/acces";

// Les modèles rangés en postes pour Argent (Tarifs, le mois) : jamais un modèle nommé à l'écran.

const tous = { perimetre: "tous" } as unknown as Acces;

describe("les postes des modèles", () => {
  const raisonnent = modelesQuiRaisonnent([{ modeles: { principal: "a", secours: "b" } }, { modeles: { principal: "c", secours: null } }, null, {}]);

  it("le principal et le secours de chaque configuration raisonnent", () => {
    expect([...raisonnent].sort()).toEqual(["a", "b", "c"]);
  });

  it("tout autre modèle est le rapide ; la voix et l'écoute restent elles-mêmes", () => {
    expect(["a", "x", "voix", "ecoute"].map((m) => posteDuModele(m, raisonnent))).toEqual(["raisonnement", "rapide", "voix", "ecoute"]);
  });

  it("les postes d'une liste, sans doublon, dans l'ordre de la toile", () => {
    expect(postesDistincts(["ecoute", "x", "y", "a", "b"], raisonnent)).toEqual(["raisonnement", "rapide", "ecoute"]);
  });

  it("les coûts regroupés par poste, le plus cher d'abord", () => {
    expect(coutsParPoste([{ poste: "a", cout: 1 }, { poste: "b", cout: 2 }, { poste: "x", cout: 4 }, { poste: "voix", cout: 0.5 }], raisonnent)).toEqual([
      { poste: "rapide", cout: 4 },
      { poste: "raisonnement", cout: 3 },
      { poste: "voix", cout: 0.5 },
    ]);
  });

  it("seules les entreprises en service sont lues ; une configuration illisible est passée", async () => {
    const lus: string[] = [];
    const l = {
      clients: async () => ({
        clients: [
          { id: "un", version_en_service: 1 },
          { id: "deux", version_en_service: null },
          { id: "trois", version_en_service: 2 },
        ],
        porte: true,
      }),
      client: async (id: string) => {
        lus.push(id);
        if (id === "trois") throw new Error("illisible");
        return { config: { modeles: { principal: "p", secours: "s" } } };
      },
    } as never;
    expect([...(await lireRaisonnent(tous, l))].sort()).toEqual(["p", "s"]);
    expect(lus.sort()).toEqual(["trois", "un"]);
  });
});
