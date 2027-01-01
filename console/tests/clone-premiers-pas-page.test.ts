import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GarderOffreVoulue } from "@/app/clone/inscription/offre-voulue";
import MiseEnPage from "@/app/clone/premiers-pas/layout";
import Page, { generateMetadata } from "@/app/clone/premiers-pas/page";
import { PremiersPas } from "@/components/clone/premiers-pas/parcours";
import { TC } from "@/lib/textes-clone";

// Le rendu du serveur d'un écran de l'onboarding : une seule page pour tous (src/proxy.ts), qui lit l'adresse demandée dans
// l'en-tête du proxy, pour le nom de l'onglet, la coquille du premier rendu et l'offre venue du site.

const etat = vi.hoisted(() => ({ entetes: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => etat.entetes }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, useRouter: () => ({}) }));
vi.mock("@/lib/clone-garde", () => ({ PAGE_SECURITE: "/clone/securite/premiere", etapeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Camille", lien: { titulaire: "t1", zone: "europe" }, deuxFacteurs: false }) }));
vi.mock("@/lib/clone", () => ({ auClone: async () => ({ termine: false }) }));
vi.mock("@/lib/clone-profil", () => ({ borne: async (_ms: number, f: () => unknown) => f(), paiementDuClone: async () => null, profilDeLaPorte: async () => null }));

const demander = (adresse: string) => (etat.entetes = new Headers({ "x-megga-ecran": adresse }));
beforeEach(() => void (etat.entetes = new Headers()));

/** L'écran que la mise en page donne au parcours pour son premier rendu. */
async function premierRendu() {
  const e = (await MiseEnPage({ children: null } as never)) as ReactElement<{ children: ReactNode }>;
  const parcours = Children.toArray(e.props.children).find((x) => isValidElement(x) && x.type === PremiersPas) as ReactElement<{ adresse: string | null }>;
  return parcours.props.adresse;
}

describe("un écran de l'onboarding, au rendu du serveur", () => {
  it("a son nom d'onglet et sa coquille, d'après l'adresse demandée", async () => {
    for (const [adresse, etape, place] of [["/metier", "metier", 2], ["/clone/avatar", "avatar", 4], ["/limites?offre=pro", "limites", 5], ["/%6Detier", "metier", 2]] as const) {
      demander(`/clone/premiers-pas${adresse}`);
      expect((await generateMetadata()).title).toEqual({ absolute: TC.onboarding.titreOnglet(TC.onboarding.listeK[place]) });
      expect(await premierRendu()).toBe(etape);
    }
  });

  it("dit « Présentation » à la présentation du clone, qui n'est pas une étape de la liste", async () => {
    demander("/clone/premiers-pas/presentation");
    expect((await generateMetadata()).title).toEqual({ absolute: "Présentation | MEGGA" });
    expect(await premierRendu()).toBe("presentation");
  });

  it("tient déjà la place de la carte de la présentation, sans la montrer ; les autres écrans n'ont que leur dégradé", () => {
    const rendre = (adresse: "presentation" | "metier") => renderToStaticMarkup(createElement(PremiersPas, { utilisateur: "u1", construction: null, profil: null, adresse }));
    expect(rendre("presentation")).toMatch(/<div class="invisible contents"><main/);
    expect(rendre("metier")).not.toContain("<main");
  });

  it("n'en nomme aucun pour l'adresse seule, une adresse inconnue ou sans en-tête", async () => {
    for (const adresse of ["/clone/premiers-pas", "/clone/premiers-pas?offre=pro", "/clone/premiers-pas/autre", "/clone/premiers-pas/%ZZ", ""]) {
      demander(adresse);
      expect(await generateMetadata()).toEqual({});
      expect(await premierRendu()).toBeNull();
    }
  });

  it("garde l'offre venue du site, et rien sans offre connue", async () => {
    demander("/clone/premiers-pas?offre=pro&rythme=an");
    const e = (await Page()) as ReactElement;
    expect(e.type).toBe(GarderOffreVoulue);
    expect(e.props).toEqual({ offre: "pro", rythme: "an" });
    for (const adresse of ["/clone/premiers-pas", "/clone/premiers-pas?offre=autre"]) {
      demander(adresse);
      expect(await Page()).toBeNull();
    }
  });
});
