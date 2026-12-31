import { type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PageEssai from "@/app/clone/essai/page";
import { EcranEssai } from "@/app/clone/essai/offres";
import { GarderOffreVoulue } from "@/app/clone/inscription/offre-voulue";

// La page « Votre essai » côté serveur (lot 3 de l'audit ; lot O6 : l'écran 8, à la fin de l'onboarding) : le retour de Stripe
// borné à dix secondes puis le logiciel, l'offre venue du site (l'adresse d'abord, puis le cookie) qui suit un onboarding pas
// fini, et la porte muette qui mène au logiciel. Toutes les combinaisons avec les autres pages : clone-place.test.ts.

const etat = vi.hoisted(() => ({ paiement: null as unknown, accueil: null as unknown, profil: null as unknown, retours: [] as unknown[], appels: [] as number[], cookie: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (etat.cookie ? { value: etat.cookie } : undefined) }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/clone-garde", () => ({
  etapeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Camille", lien: { titulaire: "t1", zone: "europe" } }),
}));
vi.mock("@/lib/clone", () => ({
  auClone: async () => {
    etat.appels.push(Date.now());
    return etat.retours.shift() ?? null;
  },
}));
vi.mock("@/lib/clone-profil", async (garder) => ({
  borne: ((await garder()) as { borne: unknown }).borne,
  paiementDuClone: async () => etat.paiement,
  etatDuClone: async () => etat.accueil,
  profilDeLaPorte: async () => etat.profil,
}));

const PAIEMENT = {
  ouvert: true, etat: "sans", offre: null, rythme: null, devise: "chf", essaiPossible: true, renonciation: false,
  prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
  essai: { jours: 14, credits: 50 }, finEssai: null, fin: null, arret: null, impayeLe: null, attente: "abonnement",
};
const ouvrir = (q: Record<string, string> = {}) => PageEssai({ searchParams: Promise.resolve(q) } as never) as Promise<ReactElement<{ children: unknown[] }>>;

beforeEach(() => {
  etat.paiement = PAIEMENT;
  etat.accueil = { termine: true };
  etat.profil = null;
  etat.retours = [];
  etat.appels = [];
  etat.cookie = undefined;
});
afterEach(() => vi.useRealTimers());

describe("la page « Votre essai »", () => {
  it("le retour de Stripe : une seconde lecture une seconde plus tard si rien n'est encore là, jamais après une panne ; puis le logiciel", async () => {
    vi.useFakeTimers();
    etat.retours = [{ etat: "sans" }, { etat: "essai" }];
    const p = expect(ouvrir({ session: "cs_test_1" })).rejects.toThrow(/^redirect:\/clone$/);
    await vi.advanceTimersByTimeAsync(1_000);
    await p;
    expect(etat.appels).toHaveLength(2);
    expect(etat.appels[1] - etat.appels[0]).toBeGreaterThanOrEqual(1_000);
    // Une panne (rien de lisible) : pas de seconde lecture, la suite.
    etat.appels = [];
    etat.retours = [null];
    await expect(ouvrir({ session: "cs_test_1" })).rejects.toThrow(/^redirect:\/clone$/);
    expect(etat.appels).toHaveLength(1);
  });

  it("l'offre venue du site : l'adresse d'abord, gardée dans le cookie ; sinon le cookie ; sinon rien", async () => {
    const enfants = async (q: Record<string, string>) => (await ouvrir(q)).props.children as (ReactElement<Record<string, unknown>> | null)[];
    const [garder, ecran] = await enfants({ offre: "pro", rythme: "an" });
    expect(garder && garder.type).toBe(GarderOffreVoulue);
    expect(ecran && ecran.type).toBe(EcranEssai);
    expect(ecran && ecran.props.voulue).toEqual({ offre: "pro", rythme: "an" });
    etat.cookie = "ultra-mois";
    const [rien, ecran2] = await enfants({});
    expect(rien).toBeFalsy();
    expect(ecran2 && ecran2.props.voulue).toEqual({ offre: "ultra", rythme: "mois" });
  });

  it("la mascotte du clone accompagne encore cet écran ; un avatar, ou une porte muette : Nilo", async () => {
    const mascotte = async () => ((await ouvrir()).props.children as ReactElement<Record<string, unknown>>[])[1].props.mascotte;
    etat.profil = { nom: "Kumo", mascotte: "Kumo", avatar: false };
    expect(await mascotte()).toBe("Kumo");
    etat.profil = { nom: "Camille", mascotte: null, avatar: true };
    expect(await mascotte()).toBeNull();
    etat.profil = null;
    expect(await mascotte()).toBeNull();
  });

  it("la porte muette sur le paiement, ou sur tout : le logiciel, avec ou sans lien d'offre, jamais l'onboarding", async () => {
    etat.paiement = null;
    await expect(ouvrir({ offre: "pro" })).rejects.toThrow(/^redirect:\/clone$/);
    await expect(ouvrir({})).rejects.toThrow(/^redirect:\/clone$/);
    etat.accueil = null;
    await expect(ouvrir({ offre: "pro" })).rejects.toThrow(/^redirect:\/clone$/);
    // L'onboarding inconnu, le paiement à choisir : l'écran s'affiche (rien n'est imposé).
    etat.paiement = PAIEMENT;
    expect((await ouvrir({})).props.children).toHaveLength(2);
  });

  it("l'onboarding pas fini passe avant : il reprend, l'offre de l'adresse avec lui", async () => {
    etat.accueil = { termine: false };
    await expect(ouvrir({ offre: "pro", rythme: "an" })).rejects.toThrow(/^redirect:\/clone\/premiers-pas\?offre=pro&rythme=an$/);
    await expect(ouvrir({ offre: "ultra" })).rejects.toThrow(/^redirect:\/clone\/premiers-pas\?offre=ultra&rythme=mois$/);
    await expect(ouvrir({ offre: "piege" })).rejects.toThrow(/^redirect:\/clone\/premiers-pas$/);
    await expect(ouvrir({})).rejects.toThrow(/^redirect:\/clone\/premiers-pas$/);
    // Déjà en essai, onboarding pas fini (l'ancien ordre) : l'onboarding aussi.
    etat.paiement = { ...PAIEMENT, etat: "essai" };
    await expect(ouvrir({})).rejects.toThrow(/^redirect:\/clone\/premiers-pas$/);
  });

  it("rien à choisir, l'onboarding fini : le logiciel (paiement coupé, essai, abonnement)", async () => {
    for (const p of [{ ...PAIEMENT, ouvert: false, etat: "ancien" }, { ...PAIEMENT, etat: "essai" }, { ...PAIEMENT, etat: "actif" }]) {
      etat.paiement = p;
      await expect(ouvrir({ offre: "pro" })).rejects.toThrow(/^redirect:\/clone$/);
    }
  });
});
