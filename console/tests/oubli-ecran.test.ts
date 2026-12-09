import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Oubli } from "@/app/connexion/oublie/oubli";

// Le premier temps du mot de passe oublié, comme la toile (C. Mot de passe oublié : Kumo et Brio) : le titre au milieu, l'e-mail,
// « Recevoir un code » seul dans la carte, et « Retour à la connexion » sous la carte.

// next/font ne se résout qu'au build de Next.
vi.mock("@/app/admin/police", () => ({ poppins: { variable: "" } }));

describe("l'écran du mot de passe oublié", () => {
  const rendu = renderToStaticMarkup(createElement(Oubli));
  const [carte, sous] = rendu.split("</form>");

  it("a son titre au milieu de la carte", () => {
    expect(carte).toMatch(/<h1 class="[^"]*text-center[^"]*">Mot de passe oublié<\/h1>/);
  });

  it("n'a dans la carte que l'e-mail et « Recevoir un code »", () => {
    expect(carte).toContain(">E-mail</label>");
    expect(carte).toMatch(/<button[^>]*type="submit"[^>]*>Recevoir un code<\/button>/);
    expect(carte).not.toContain("<a ");
    expect(carte).not.toContain("Se connecter");
  });

  it("mène à la connexion par un lien sous la carte", () => {
    expect(sous).toMatch(/<p[^>]*><a[^>]*href="\/connexion"[^>]*>Retour à la connexion<\/a><\/p>/);
  });
});
