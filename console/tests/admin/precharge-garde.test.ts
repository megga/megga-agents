import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import ListeClones from "@/app/admin/(espace)/clones/page";
import ListeEntreprises from "@/app/admin/(espace)/entreprises/layout";
import PageEntreprises from "@/app/admin/(espace)/entreprises/page";
import ListeEquipe from "@/app/admin/(espace)/equipe/layout";
import ListeReglages from "@/app/admin/(espace)/reglages/layout";
import PageReglages from "@/app/admin/(espace)/reglages/page";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre, roleVide } from "./aides";

// Entreprises (et sa fenêtre « Nouvelle entreprise »), Équipe, Clones et Réglages rendent un préchargeur avant la garde (le code
// de l'écran, pour le préchargement de la barre). Le préchargeur ne porte rien ; la partie qui porte les données appelle toujours
// gardePage, à chaque rendu.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));

type Rendu = ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>;
const ecrans = {
  entreprises: () => ListeEntreprises({ children: null } as never) as Rendu,
  nouvelle: () => PageEntreprises({ searchParams: Promise.resolve({ nouveau: "1" }) } as never) as Rendu,
  equipe: () => ListeEquipe({ children: null } as never) as Rendu,
  clones: () => ListeClones({ searchParams: Promise.resolve({}) } as never) as Rendu,
  reglages: () => ListeReglages({ children: null } as never) as Rendu,
  compte: () => PageReglages() as Rendu,
};

/** Le préchargeur (sans propriété, rendu tel quel) et la partie gardée (un composant serveur, appelé comme React le ferait). */
function parties(rendu: Rendu) {
  const [precharge, gardee] = rendu.props.children;
  const appeler = gardee.type as (p: unknown) => Promise<unknown>;
  return { precharge, gardee: () => appeler(gardee.props) };
}

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ erreur: "hors essai" }, { status: 503 })));
  etat.db = await baseEssai();
  etat.qui = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("le préchargeur des écrans de la barre", () => {
  it("ne porte rien et ne dessine rien, même sans session", () => {
    for (const [nom, ecran] of Object.entries(ecrans)) {
      const { precharge } = parties(ecran());
      expect(precharge.props, nom).toEqual({});
      expect((precharge.type as () => unknown)(), nom).toBeNull();
    }
  });

  it("la partie gardée appelle gardePage à chaque rendu : sans session, la connexion", async () => {
    for (const [nom, ecran] of Object.entries(ecrans)) await expect(parties(ecran()).gardee(), nom).rejects.toThrow("redirect:/admin/connexion");
  });

  it("un droit retiré vaut tout de suite : 404 sans le droit de l'écran", async () => {
    const vide = await roleVide(etat.db);
    await membre(etat.db, { utilisateur: "sans", role: vide });
    etat.qui = "sans";
    for (const nom of ["entreprises", "nouvelle", "equipe", "clones"] as const) await expect(parties(ecrans[nom]()).gardee(), nom).rejects.toThrow("404");
    // Les Réglages sont ouverts à tout membre : la garde le laisse passer, son compte relu.
    await expect(parties(ecrans.reglages()).gardee()).resolves.toBeTruthy();
  });
});
