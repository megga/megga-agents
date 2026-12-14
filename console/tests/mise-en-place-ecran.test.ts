import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MiseEnPlace } from "@/app/clone/securite/premiere/mise-en-place";
import { PremiereFois } from "@/app/clone/securite/premiere/premiere-fois";

// La première protection d'un compte. Le premier temps de l'application d'authentification est celui de la toile (E ter.
// Application, le mot de passe) : son titre au milieu, « Votre mot de passe », « Passer » à gauche, « Continuer » à droite.

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: {} }));
vi.mock("@/components/clone/avec-preuve", () => ({ useAvecPreuve: () => ({ demanderPreuve: () => {}, fenetre: null }) }));

describe("le mot de passe de l'application d'authentification", () => {
  const rendu = renderToStaticMarkup(createElement(MiseEnPlace));

  it("a pour titre « Application d'authentification », au milieu", () => {
    expect(rendu).toMatch(/^<h1 class="[^"]*text-center[^"]*">Application d&#x27;authentification<\/h1>/);
    expect(rendu).not.toContain("Sécurisez votre compte");
  });

  it("demande le mot de passe, avec « Passer » avant « Continuer »", () => {
    expect(rendu).toContain(">Votre mot de passe</label>");
    expect(rendu).toMatch(/<input[^>]*type="password"[^>]*placeholder="••••••••"/);
    expect(rendu).toMatch(/<button type="button"[^>]*>Passer<\/button>.*<button[^>]*type="submit"[^>]*>Continuer<\/button>/);
  });

  it("garde sous le titre la ligne de la page", () => {
    const avecNote = renderToStaticMarkup(createElement(MiseEnPlace, { note: createElement("p", null, "Une ligne") }));
    expect(avecNote).toMatch(/<\/h1><p>Une ligne<\/p><form/);
  });

  it("ne demande pas de mot de passe à un compte qui n'en a pas", () => {
    const sans = renderToStaticMarkup(createElement(MiseEnPlace, { motDePasse: false }));
    expect(sans).toContain("Application d&#x27;authentification</h1>");
    expect(sans).not.toContain("<input");
    expect(sans).toMatch(/Passer<\/button>.*Continuer<\/button>/);
  });
});

// Le choix est celui de la toile (E. Double authentification, les états : « Clé d'accès sans réponse ») : le titre au milieu,
// la clé d'abord, « Passer » en dernier.
describe("le choix de la première protection", () => {
  const rendu = renderToStaticMarkup(createElement(PremiereFois, { note: createElement("p", null, "Une ligne") }));

  it("a pour titre « Sécurisez votre compte », au milieu, puis la ligne de la page", () => {
    expect(rendu).toMatch(/^<h1 class="[^"]*text-center[^"]*">Sécurisez votre compte<\/h1><p>Une ligne<\/p>/);
  });

  it("propose la clé d'accès, recommandée, puis l'application, puis « Passer »", () => {
    expect(rendu).toMatch(/Clé d&#x27;accès<span[^>]*>Recommandé<\/span><\/button><button[^>]*>Application d&#x27;authentification<\/button>.*>Passer<\/button>/);
    expect(rendu).not.toContain('role="alert"');
  });
});
