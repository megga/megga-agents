// La réponse à une demande que les crédits restants ne couvrent pas, paiement coupé : elle dit le jour où les crédits du mois
// reviennent, le premier du mois suivant (UTC), et ne propose aucun achat.
import { describe, expect, it } from "vitest";
import { creditsManquants } from "../src/titulaire/abonnement";
import type { Magasin } from "../src/titulaire/magasin";

const coupe = { env: {}, titulaire: "t_essai", reglage: () => undefined } as unknown as Magasin;

describe("les crédits manquants, paiement coupé", () => {
  it("le jour du retour : le premier du mois suivant, au changement d'année compris", () => {
    const dit = (jour: string) => creditsManquants(coupe, Date.parse(jour));
    expect(dit("2027-01-07T09:00:00Z")).toBe("Il ne vous reste pas assez de crédits pour cette demande. Vos crédits du mois reviennent le 1er février.");
    expect(dit("2027-12-31T23:59:59Z")).toMatch(/reviennent le 1er janvier\.$/);
    expect(dit("2027-02-01T00:00:00Z")).toMatch(/reviennent le 1er mars\.$/);
  });

  it("aucun achat proposé", () => {
    expect(creditsManquants(coupe)).not.toMatch(/achet|recharg|offre|forfait|abonn/i);
  });
});
