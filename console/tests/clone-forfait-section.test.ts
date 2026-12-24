import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContenuReglages } from "@/app/clone/(logiciel)/reglages/contenu";
import { oublierSessions } from "@/lib/clone";

// Forfait et crédits côté serveur (lot 3 de l'audit, 3.4) : la section n'existe pas paiement coupé (et quitte le menu), le
// retour de Stripe relit l'abonnement puis rend la page sans son paramètre, et Utilisation dit l'essai. La porte est simulée.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("introuvable");
  },
}));
vi.mock("@/lib/clone-garde", async (original) => ({
  ...(await original<typeof import("@/lib/clone-garde")>()),
  gardeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Ondine", lien: { titulaire: "t1", zone: "europe" }, deuxFacteurs: false }),
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => ({ un: async () => compte.place }) }));
const compte = vi.hoisted(() => ({ place: undefined as object | undefined }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), facteursDe: async () => ({ cle: false, code: true }) }));

const PAIEMENT = {
  paiement: "test",
  etat: "essai",
  offre: "pro",
  rythme: "mois",
  devise: "chf",
  essai: { jours: 14, credits: 50 },
  prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
  finEssai: Date.UTC(2026, 11, 6),
  usage: { actif: false, plafond: null, credits: 0, montant: 0 },
};
const UTILISATION = {
  periode: { debut: "2026-11-22", fin: "2026-12-05", renouvellement: "2026-12-06", aujourdhui: "2026-11-27" },
  jauge: { inclus: 50, recharges: 0, utilises: 12, reste: 38 },
  jours: [],
  services: [],
  agents: [],
};
const porte = { paiement: PAIEMENT as Record<string, unknown>, appels: [] as string[] };

beforeEach(() => {
  oublierSessions();
  porte.paiement = PAIEMENT;
  porte.appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const chemin = new URL(url).pathname;
    if (chemin === "/interne/session") return Response.json({ jeton: "session-porte" });
    porte.appels.push(chemin);
    if (chemin === "/paiement") return Response.json(porte.paiement);
    if (chemin === "/paiement/retour") return Response.json({ etat: "actif", offre: "pro" });
    if (chemin === "/utilisation") return Response.json(UTILISATION);
    return Response.json({ erreur: "inconnu" }, { status: 404 });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Bento = ReactElement<{ cachees: string[]; children: ReactElement<Record<string, unknown>> }>;
const reglages = (chemin: string[], recherche: Record<string, string> = {}) => ContenuReglages({ chemin, recherche, pleinePage: true }) as Promise<Bento>;

describe("Forfait et crédits, côté serveur", () => {
  it("paiement ouvert : la section, au menu, avec l'abonnement relu", async () => {
    const b = await reglages(["forfait"]);
    expect(b.props.cachees).toEqual([]);
    expect(isValidElement(b.props.children)).toBe(true);
    expect(b.props.children.props.initial).toMatchObject({ ouvert: true, etat: "essai", offre: "pro" });
  });

  it("paiement coupé : la section n'existe pas, et quitte le menu des autres sections", async () => {
    porte.paiement = { ...PAIEMENT, paiement: "coupe", etat: "ancien", offre: null };
    await expect(reglages(["forfait"])).rejects.toThrow("introuvable");
    expect((await reglages(["utilisation"])).props.cachees).toEqual(["forfait"]);
  });

  it("la porte qui ne répond pas : la section ouverte reste au menu et dit la panne ; ailleurs, elle n'est pas au menu", async () => {
    porte.paiement = { etat: "<script>" };
    const b = await reglages(["forfait"]);
    expect(b.props.cachees).toEqual([]);
    expect(b.props.children.props.initial).toBeUndefined();
    // Une porte d'avant le paiement (404 sur /paiement), ou muette : les comptes d'aujourd'hui ne voient rien de plus.
    expect((await reglages(["utilisation"])).props.cachees).toEqual(["forfait"]);
  });

  it("le retour de Stripe : l'abonnement relu tout de suite, puis la page sans le paramètre", async () => {
    await expect(reglages(["forfait"], { session: "cs_test_a1B2" })).rejects.toThrow("redirect:/clone/reglages/forfait");
    expect(porte.appels).toContain("/paiement/retour");
    // Un paramètre qui n'est pas une session de Stripe : rien n'est relu.
    porte.appels.length = 0;
    await reglages(["forfait"], { session: "../pirate" });
    expect(porte.appels).not.toContain("/paiement/retour");
  });

  it("Utilisation pendant l'essai : l'écran le sait ; au-delà de l'offre, ce que l'usage a payé", async () => {
    let b = await reglages(["utilisation"]);
    expect(b.props.children.props).toMatchObject({ essai: true, auDela: null });
    porte.paiement = { ...PAIEMENT, etat: "actif", usage: { actif: true, plafond: 2000, credits: 46, montant: 276 } };
    b = await reglages(["utilisation"]);
    expect(b.props.children.props).toMatchObject({ essai: false, auDela: { credits: 46, montant: 276, devise: "chf" } });
  });

  it("Confidentialité : ce qui s'arrête avec le compte vient de l'abonnement", async () => {
    const b = await reglages(["confidentialite"]);
    expect(b.props.children.props.abonnement).toEqual({ etat: "essai", offre: "pro" });
    expect(b.props.children.props.cloneSeul).toBe(false);
  });

  it("Confidentialité : un compte qui a une place supprime son clone seul", async () => {
    compte.place = { n: 1 };
    try {
      expect((await reglages(["confidentialite"])).props.children.props.cloneSeul).toBe(true);
    } finally {
      compte.place = undefined;
    }
  });
});
