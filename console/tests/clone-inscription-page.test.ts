import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GarderOffreVoulue } from "@/app/clone/inscription/offre-voulue";
import Page, { generateMetadata } from "@/app/clone/inscription/page";
import { lireAdresse } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";

// Le rendu du serveur d'un écran de l'inscription : une seule page pour tous (src/proxy.ts), qui lit l'adresse demandée dans
// l'en-tête du proxy, pour refuser une adresse inconnue, nommer l'onglet et garder l'offre venue du site.

const etat = vi.hoisted(() => ({ entetes: new Headers(), etape: "anonyme" }));
vi.mock("next/headers", () => ({ headers: async () => etat.entetes }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("introuvable"); },
}));
vi.mock("@/lib/clone-garde", () => ({ PAGE_SECURITE: "/clone/securite/premiere", etapeClone: async () => ({ etape: etat.etape, utilisateur: "u1" }) }));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/deux-espaces", () => ({ ouvertureDuClone: async () => null }));
vi.mock("@/lib/fournisseurs", () => ({ attenteDe: async () => null }));

const demander = (suite: string, etape = "anonyme") => {
  etat.entetes = new Headers({ "x-megga-ecran": `/clone/inscription${suite}` });
  etat.etape = etape;
};
beforeEach(() => demander(""));

describe("un écran de l'inscription, au rendu du serveur", () => {
  it("nomme l'onglet d'après l'adresse demandée", async () => {
    for (const [suite, nom] of [["", TC.onboarding.listeK[0]], ["/email", TC.onboarding.listeK[0]], ["/code?parrain=ZZZZ2345", TC.onboarding.listeR[1]], ["/%63ode", TC.onboarding.listeR[1]]]) {
      demander(suite);
      expect((await generateMetadata()).title).toEqual({ absolute: TC.onboarding.titreOnglet(nom) });
    }
  });

  it("refuse une adresse inconnue, et ouvre les siennes", async () => {
    for (const suite of ["/autre", "/code/autre", "/%ZZ"]) {
      demander(suite);
      await expect(Page()).rejects.toThrow("introuvable");
    }
    for (const suite of ["", "/email", "/accords", "/code"]) {
      demander(suite);
      expect(((await Page()) as ReactElement).type).toBe(GarderOffreVoulue);
    }
  });

  it("garde l'offre venue du site, même après un second « ? » dans la recherche", async () => {
    for (const recherche of ["?offre=pro&rythme=an", "?utm_source=a?b&offre=pro&rythme=an"]) {
      demander(`/email${recherche}`);
      expect(((await Page()) as ReactElement).props).toEqual({ offre: "pro", rythme: "an" });
      demander(recherche, "pret");
      await expect(Page()).rejects.toThrow("redirect:/clone/essai?offre=pro&rythme=an");
    }
  });

  it("mène à l'étape de sécurité un compte à protéger", async () => {
    demander("/code", "a-proteger");
    await expect(Page()).rejects.toThrow("redirect:/clone/securite/premiere");
  });
});

describe("l'adresse gardée dans l'en-tête", () => {
  it("se coupe au premier « ? »", () => {
    const { chemin, recherche } = lireAdresse("/clone/inscription?utm_source=a?b&parrain=ZZZZ2345");
    expect(chemin).toBe("/clone/inscription");
    expect(Object.fromEntries(recherche)).toEqual({ utm_source: "a?b", parrain: "ZZZZ2345" });
    expect(lireAdresse("/clone/inscription").recherche.size).toBe(0);
    expect(lireAdresse(null).chemin).toBeNull();
  });
});
