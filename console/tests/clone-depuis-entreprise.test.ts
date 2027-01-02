import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FormulaireClone, type CompteEnAttente } from "@/app/clone/inscription/formulaire";
import InscriptionMiseEnPage from "@/app/clone/inscription/layout";
import { PreuveCompte } from "@/components/admin/preuve-compte";
import { paysTries } from "@/lib/pays-clone";
import { TC } from "@/lib/textes-clone";

// Ouvrir son clone depuis le compte d'une entreprise (docs/clones-et-agents.md, règle 7) : l'état du formulaire
// d'inscription, qui n'offre jamais d'effacer ce compte. Ce que Mon compte montre est dans deux-espaces.test.ts ; le geste
// lui-même (l'envoi, la preuve) se joue dans un navigateur.

const etat = vi.hoisted(() => ({ ouverture: async (): Promise<object | null> => ({}) }));
const nav = vi.hoisted(() => ({ chemin: "/clone/inscription/accords" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-megga-ecran": "/clone/inscription/accords" }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("introuvable");
  },
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  usePathname: () => nav.chemin,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/admin/atelier", () => ({ atelierBranche: () => true, ouRefus: (p: unknown) => p, RefusChamps: class {} }));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", () => ({ cloneBranche: () => true }));
vi.mock("@/lib/deux-espaces", () => ({ ouvertureDuClone: () => etat.ouverture(), espaceDuCompte: async () => "/accueil/fleuriste" }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/clone-garde", () => ({ etapeClone: async () => ({ etape: "sans-clone", utilisateur: "u1" }), courrielDe: async () => "" }));
vi.mock("@/lib/auth", () => ({ facteursDe: async () => ({ cle: true, code: true }), fournisseursActifs: () => [], effacerCompteEnAttente: async () => {} }));
vi.mock("@/lib/fournisseurs", async (original) => ({ ...(await original<typeof import("@/lib/fournisseurs")>()), purgerAuPassage: async () => {} }));

describe("l'inscription, depuis le compte d'une entreprise", () => {
  const compte: CompteEnAttente = { utilisateur: "u1", courriel: "ondine@exemple.fr", fournisseur: null, prenom: "Ondine", entreprise: { espace: "/accueil/fleuriste" } };
  const rendre = (c: CompteEnAttente) => renderToStaticMarkup(createElement(FormulaireClone, { pays: paysTries(), compte: c }));

  it("s'ouvre à « Vos accords » : le prénom proposé, le pays, les deux accords, et à gauche le retour vers son espace", () => {
    for (const chemin of ["/clone/inscription", "/clone/inscription/email", "/clone/inscription/accords", "/clone/inscription/code"]) {
      nav.chemin = chemin;
      const html = rendre(compte);
      expect(html).toContain(`>${TC.presqueFini}</h1>`);
      expect(html).toMatch(/aria-current="step">.*Vos accords<\/span>/);
      expect(html).toContain(`>${TC.prenom}<`);
      expect(html).toMatch(/id="prenom"[^>]*value="Ondine"/);
      expect(html).not.toContain(`>${TC.motDePasse}<`);
      expect((html.match(/type="checkbox"/g) ?? []).length).toBe(2);
      expect(html).toContain(`<a href="/accueil/fleuriste" class="ob-lien">${TC.votreEntreprise}</a>`);
      expect(html).not.toContain(TC.changerDeCompte);
    }
  });

  it("la preuve se donne par la clé d'accès ou l'application, jamais par un code de secours", async () => {
    etat.ouverture = async () => ({ utilisateur: "u1", courriel: "ondine@exemple.fr", prenom: "Ondine" });
    const page = (await InscriptionMiseEnPage({ children: null, params: Promise.resolve({}) } as never)) as ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>;
    const preuve = page.props.children[1];
    expect(preuve.type).toBe(PreuveCompte);
    expect(preuve.props).toMatchObject({ facteurs: { cle: true, code: true }, secours: false });
    const formulaire = preuve.props.children as ReactElement<{ compte: CompteEnAttente; adresse: string }>;
    expect(formulaire.props.adresse).toBe("/clone/inscription/accords");
    expect(formulaire.props.compte).toEqual({
      utilisateur: "u1", courriel: "ondine@exemple.fr", prenom: "Ondine", fournisseur: null, entreprise: { espace: "/accueil/fleuriste" },
    });
  });

  it("le prénom vide quand le compte n'en a pas ; rien à gauche quand son espace ne se lit pas", () => {
    const html = rendre({ ...compte, prenom: "", entreprise: { espace: null } });
    expect(html).toContain(`>${TC.prenom}<`);
    expect(html).not.toContain(TC.votreEntreprise);
    expect(html).not.toContain(TC.changerDeCompte);
  });

  it("un compte né d'un fournisseur garde son écran, sans retour vers une entreprise", () => {
    expect(rendre({ ...compte, fournisseur: "google", entreprise: undefined })).not.toContain(TC.votreEntreprise);
  });
});
