import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Coquille } from "@/components/clone/onboarding/coquille";

// La coquille de l'onboarding (Julien, 29.12.2026) : Nilo dans le panneau, à la place de la liste des étapes, qui ne reste que
// pour les lecteurs d'écran. Qu'elle ne se voie pas se vérifie dans un navigateur (e2e/clone-premiers-pas.spec.ts).

type Props = Parameters<typeof Coquille>[0];
const rendre = (p: Partial<Props>) => renderToStaticMarkup(createElement(Coquille, { panneau: "lilas", ...p }));
const liste = ["Connexion", "Votre métier", "Vos outils", "Votre clone"];

describe("la coquille de l'onboarding", () => {
  it("avec une scène : un seul canevas dans le panneau, muet ; la liste sans bouton ni icône, l'étape en cours marquée", () => {
    const h = rendre({ scene: "outils", liste, ici: 2, passees: [1] });
    expect(h).toMatch(/<div class="onboarding ob-avec-nilo [^"]*"><div class="ob-panneau ob-lilas"><svg.*<\/svg><canvas aria-hidden="true" class="ob-nilo"><\/canvas><\/div>/);
    expect(h.match(/<canvas/g)).toHaveLength(1);
    const nav = h.slice(h.indexOf("<nav"), h.indexOf("</nav>"));
    expect(nav).toMatch(/^<nav aria-label="Étapes"><ol class="ob-etapes">/);
    expect(nav).not.toMatch(/<button|<svg|tabindex/);
    expect([...nav.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1])).toEqual(["Connexion fait", "Votre métier passée", '<span aria-current="step">Vos outils</span>', "Votre clone"]);
  });

  it("sans scène (la connexion, une preuve d'identité, une suppression) : le dégradé seul, ni canevas ni liste", () => {
    const h = rendre({ onglet: "Connexion" });
    expect(h).toContain('<div class="ob-panneau ob-lilas"><svg');
    expect(h).not.toMatch(/<canvas|ob-avec-nilo|<nav/);
  });
});
