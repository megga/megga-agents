import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Oubli } from "@/app/connexion/oublie/oubli";

// Le premier temps du mot de passe oublié, comme la maquette du 22.12.2026 : l'e-mail, puis dans le pied « Retour à la
// connexion » à gauche et « Recevoir un code » à droite.

const nav = vi.hoisted(() => ({ chemin: "/connexion/oublie" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.chemin }));
// next/font ne se résout qu'au build de Next.
vi.mock("@/app/admin/police", () => ({ poppins: { variable: "" } }));

describe("l'écran du mot de passe oublié", () => {
  const rendu = renderToStaticMarkup(createElement(Oubli));

  it("a son titre au-dessus de la carte, et l'e-mail dedans", () => {
    expect(rendu).toMatch(/<h1[^>]*>Mot de\u00a0passe oublié<\/h1><form/);
    expect(rendu).toContain(">E-mail</span>");
    expect(rendu.match(/<input/g)).toHaveLength(1);
  });

  it("le retour à gauche, « Recevoir un code » à droite", () => {
    expect(rendu).toMatch(/<a href="\/connexion" class="ob-lien">Retour à la connexion<\/a><span class="ob-groupe"><button[^>]*type="submit"[^>]*>Recevoir un code<\/button><\/span>/);
  });

  it("l'adresse du code ouverte sans l'avoir demandé montre l'e-mail", () => {
    nav.chemin = "/connexion/oublie/code";
    const direct = renderToStaticMarkup(createElement(Oubli));
    expect(direct).toContain("Recevoir un code");
    expect(direct).not.toContain("Nouveau mot de passe");
  });
});
