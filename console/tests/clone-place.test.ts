import { describe, expect, it, vi } from "vitest";
import CoquilleLogiciel from "@/app/clone/(logiciel)/layout";
import EspaceClone from "@/app/clone/(logiciel)/page";
import PageEssai from "@/app/clone/essai/page";
import PremiersPasMiseEnPage from "@/app/clone/premiers-pas/layout";
import { ADRESSE_PLACE, type Paiement, paiementDe, type Place, placeDuTitulaire, termineDe } from "@/lib/clone-paiement";

// L'essai à la fin du parcours (onboarding K, lot O6) : où va le titulaire selon l'onboarding (fini, pas fini, inconnu) et le
// paiement, d'abord la décision seule, puis les trois pages qui la suivent (le logiciel, l'onboarding, « Votre essai »),
// redirection après redirection, pour toutes les combinaisons : chacune arrive à une page qui s'affiche, sans boucle. Les
// comptes nés dans l'ancien ordre (l'essai avant l'onboarding, lot 3 de l'audit) y sont nommés.

const etat = vi.hoisted(() => ({ accueil: null as unknown, paiement: null as unknown }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-megga-conversation": "1" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
const LIEN = { etape: "pret", utilisateur: "u1", prenom: "Camille", lien: { titulaire: "t1", zone: "europe" }, deuxFacteurs: false };
vi.mock("@/lib/clone-garde", () => ({ gardeClone: async () => LIEN, etapeClone: async () => LIEN }));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/fournisseurs", () => ({ neDUnFournisseur: async () => true }));
// La porte : GET /accueil pour l'onboarding (la mise en page de l'onboarding le lit elle-même), le reste ne sert pas ici.
vi.mock("@/lib/clone", () => ({ auClone: async (_t: string, chemin: string) => (chemin === "/accueil" ? etat.accueil : null) }));
vi.mock("@/lib/clone-profil", async (garder) => ({
  borne: ((await garder()) as { borne: unknown }).borne,
  etatDuClone: async () => etat.accueil,
  paiementDuClone: async () => etat.paiement,
  profilDuClone: async () => ({ nom: "Zephi", mascotte: "Zephi", avatar: false }),
  profilDeLaPorte: async () => null,
}));

/** Ce que la porte rend (GET /paiement), relu comme la console le relit. */
const porte = (x: Record<string, unknown>): Paiement =>
  paiementDe({
    paiement: "test", etat: "sans", devise: "chf", essaiPossible: true, essai: { jours: 14, credits: 50 }, attente: null,
    prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
    usage: { actif: false, plafond: null }, ...x,
  })!;

const PAIEMENTS: Record<string, Paiement | null> = {
  "porte muette": null,
  "coupé (la naissance d'avant)": porte({ paiement: "coupe", etat: "ancien", essaiPossible: false }),
  "coupé, sans abonnement": porte({ paiement: "coupe", etat: "sans", essaiPossible: false }),
  "ouvert, à choisir": porte({}),
  "ouvert, à choisir sans essai": porte({ essaiPossible: false }),
  "ouvert, ancien": porte({ etat: "ancien" }),
  "en essai": porte({ etat: "essai", offre: "pro", rythme: "mois" }),
  actif: porte({ etat: "actif", offre: "pro", rythme: "an" }),
  impayé: porte({ etat: "impaye", offre: "plus", rythme: "mois" }),
  "en pause": porte({ etat: "pause", offre: "plus", rythme: "mois" }),
  offert: porte({ etat: "offert" }),
};
/** Ce que rend GET /accueil : l'onboarding fini, pas fini, l'ancien accueil commencé, ou rien (la porte muette). */
const ACCUEILS: Record<string, unknown> = {
  fini: { termine: true, comptes: [], autonomie: {} },
  "pas fini": { termine: false, comptes: [], autonomie: {} },
  "ancien accueil commencé": { etape: "corvees", comptes: [], autonomie: {} },
  inconnu: null,
};
const A_CHOISIR = new Set(["ouvert, à choisir", "ouvert, à choisir sans essai"]);

describe("la place du titulaire", () => {
  it("lit l'onboarding fini de GET /accueil : true, false, ou null sans réponse", () => {
    expect(termineDe({ termine: true })).toBe(true);
    expect(termineDe({ termine: false })).toBe(false);
    expect(termineDe({ etape: "corvees" })).toBe(false);
    expect(termineDe({ termine: "oui" })).toBe(false);
    expect(termineDe(null)).toBeNull();
    expect(termineDe(undefined)).toBeNull();
    expect(termineDe("x")).toBeNull();
  });

  it("l'onboarding pas fini passe avant tout ; fini, l'essai s'il y a à choisir ; sinon le logiciel ; inconnu, rien", () => {
    for (const [nom, p] of Object.entries(PAIEMENTS)) {
      expect(placeDuTitulaire(false, p), nom).toBe("premiers-pas");
      expect(placeDuTitulaire(true, p), nom).toBe(A_CHOISIR.has(nom) ? "essai" : "logiciel");
      expect(placeDuTitulaire(null, p), nom).toBeNull();
    }
  });

  it("un compte payé, en essai ou offert n'est jamais renvoyé à l'essai", () => {
    for (const nom of ["en essai", "actif", "impayé", "en pause", "offert"]) expect(placeDuTitulaire(true, PAIEMENTS[nom])).toBe("logiciel");
  });
});

/** Une page servie : son adresse suivante (une redirection), ou null si elle s'affiche. */
async function servir(adresse: string): Promise<string | null> {
  const [chemin, recherche] = adresse.split("?");
  const q = Object.fromEntries(new URLSearchParams(recherche ?? ""));
  try {
    if (chemin === "/clone") {
      await CoquilleLogiciel({ children: null, reglages: null } as never);
      await EspaceClone({ searchParams: Promise.resolve(q) } as never);
    } else if (chemin === "/clone/premiers-pas") await PremiersPasMiseEnPage({ children: null } as never);
    else if (chemin === "/clone/essai") await PageEssai({ searchParams: Promise.resolve(q) } as never);
    else throw new Error(`adresse inattendue : ${adresse}`);
    return null;
  } catch (e) {
    const m = e instanceof Error ? /^redirect:(.*)$/.exec(e.message) : null;
    if (!m) throw e;
    return m[1];
  }
}

/** Les redirections suivies jusqu'à une page qui s'affiche ; une boucle (plus de trois sauts) fait échouer l'essai. */
async function arrivee(depart: string): Promise<{ chemin: string; sauts: string[] }> {
  const sauts = [depart];
  for (let i = 0; i < 4; i++) {
    const suite = await servir(sauts.at(-1)!);
    if (suite === null) return { chemin: sauts.at(-1)!.split("?")[0], sauts };
    sauts.push(suite);
  }
  throw new Error(`boucle : ${sauts.join(" → ")}`);
}

const DEPARTS: Record<Place, string> = { logiciel: "/clone", "premiers-pas": "/clone/premiers-pas", essai: "/clone/essai" };

describe("les trois pages, toutes les combinaisons", () => {
  for (const [nomAccueil, accueil] of Object.entries(ACCUEILS))
    for (const [nomPaiement, paiement] of Object.entries(PAIEMENTS))
      it(`onboarding ${nomAccueil}, paiement ${nomPaiement}`, async () => {
        etat.accueil = accueil;
        etat.paiement = paiement;
        const place = placeDuTitulaire(termineDe(accueil), paiement);
        for (const [depart, adresse] of Object.entries(DEPARTS) as [Place, string][]) {
          const { chemin, sauts } = await arrivee(adresse);
          // L'onboarding connu : la même page, d'où qu'on parte. Inconnu : on reste, sauf l'essai sans rien à choisir (le logiciel).
          const voulue = place ?? (depart === "essai" && !A_CHOISIR.has(nomPaiement) ? "logiciel" : depart);
          expect(chemin, sauts.join(" → ")).toBe(ADRESSE_PLACE[voulue]);
          expect(sauts.length, sauts.join(" → ")).toBeLessThanOrEqual(2);
        }
      });
});

describe("les comptes nés dans l'ancien ordre (l'essai avant l'onboarding)", () => {
  it("l'essai choisi en plein onboarding : l'onboarding reprend, puis le logiciel, sans repasser par l'essai", async () => {
    etat.paiement = PAIEMENTS["en essai"];
    etat.accueil = ACCUEILS["pas fini"];
    expect((await arrivee("/clone")).chemin).toBe("/clone/premiers-pas");
    expect((await arrivee("/clone/essai")).chemin).toBe("/clone/premiers-pas");
    etat.accueil = ACCUEILS.fini;
    expect((await arrivee("/clone/premiers-pas")).chemin).toBe("/clone");
  });

  it("l'essai pas choisi, l'onboarding pas fini (resté sur l'ancien écran de l'essai) : l'onboarding, puis l'essai à la fin", async () => {
    etat.paiement = PAIEMENTS["ouvert, à choisir"];
    etat.accueil = ACCUEILS["pas fini"];
    expect((await arrivee("/clone/essai")).chemin).toBe("/clone/premiers-pas");
    expect((await arrivee("/clone")).chemin).toBe("/clone/premiers-pas");
    etat.accueil = ACCUEILS.fini;
    expect((await arrivee("/clone/premiers-pas")).sauts).toEqual(["/clone/premiers-pas", "/clone/essai"]);
  });

  it("l'onboarding fini de l'ancien accueil : l'essai s'il y a à choisir, le logiciel sinon (paiement coupé, déjà abonné)", async () => {
    etat.accueil = ACCUEILS.fini;
    etat.paiement = PAIEMENTS["ouvert, à choisir"];
    expect((await arrivee("/clone")).chemin).toBe("/clone/essai");
    etat.paiement = PAIEMENTS["coupé (la naissance d'avant)"];
    expect((await arrivee("/clone")).chemin).toBe("/clone");
    etat.paiement = PAIEMENTS.actif;
    expect((await arrivee("/clone/essai")).chemin).toBe("/clone");
  });

  it("l'ancien accueil commencé, jamais fini : l'onboarding, même paiement ouvert", async () => {
    etat.accueil = ACCUEILS["ancien accueil commencé"];
    etat.paiement = PAIEMENTS["ouvert, à choisir"];
    expect((await arrivee("/clone")).chemin).toBe("/clone/premiers-pas");
  });
});
