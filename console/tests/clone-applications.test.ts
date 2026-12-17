import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EcranApplications } from "@/app/clone/(logiciel)/reglages/applications";
import { describe, expect, it } from "vitest";
import { cheminApplications, pageApplications } from "../src/lib/clone-applications";

describe("le catalogue des applications", () => {
  it("garde les applications bien formées, leur logo sur notre domaine et un état connu", () => {
    const p = pageApplications({
      applications: [
        { slug: "notion", nom: "Notion", description: "Pages", logo: "/logos/notion.svg", etat: "actif" },
        { slug: "Mauvais Slug", nom: "x" },
        { slug: "canva", nom: "Canva", logo: "https://ailleurs.example/canva.svg", etat: "inconnu" },
      ],
      suivant: "abc_123",
    });
    expect(p.applications).toEqual([
      { id: "c-notion", nom: "Notion", description: "Pages", logo: "/logos/notion.svg", etat: "actif" },
      { id: "c-canva", nom: "Canva", description: "", etat: "non_branche" },
    ]);
    expect(p.suivant).toBe("abc_123");
  });

  it("écarte un curseur mal formé et une réponse illisible", () => {
    expect(pageApplications({ applications: "non", suivant: "a b" })).toEqual({ applications: [] });
    expect(pageApplications(null)).toEqual({ applications: [] });
  });

  it("écrit l'adresse de lecture avec la recherche et le curseur seulement s'ils sont sûrs", () => {
    expect(cheminApplications(null, null)).toBe("/applications");
    expect(cheminApplications("  google drive ", "x".repeat(10))).toBe("/applications?recherche=google+drive&curseur=xxxxxxxxxx");
    expect(cheminApplications("", "a/b?c")).toBe("/applications");
  });
});


describe("l'écran Applications", () => {
  const rendu = () =>
    renderToStaticMarkup(
      createElement(EcranApplications, {
        comptes: { termine: true, autonomie: {}, comptes: [{ service: "gmail", etat: "branche", compte: "camille@exemple.ch" }] },
        serveurs: [{ id: "notion", nom: "Notion", etat: "non_branche", outils: 0 }],
        catalogue: { applications: [{ id: "c-canva", nom: "Canva", description: "Design", etat: "non_branche" }] },
        sources: [],
        retour: null,
        retourOutils: null,
        service: null,
      }),
    );

  it("montre la recherche, la pile des connectées et les recommandées sans redite", () => {
    const h = rendu();
    expect(h).toContain("Rechercher parmi plus de 1");
    expect(h).toContain("1 connectée");
    expect(h).toContain("Recommandé pour vous");
    expect(h).toContain('data-testid="appli-notion"');
    expect(h).toContain('data-testid="appli-c-canva"');
    // Gmail connecté n'est pas recommandé ; Outlook, d'un autre fournisseur, n'est pas proposé tant que Google est branché.
    expect(h).not.toContain('data-testid="appli-gmail"');
    expect(h).not.toContain('data-testid="appli-outlook"');
    expect(h).toContain('data-testid="appli-google_agenda"');
  });
});
