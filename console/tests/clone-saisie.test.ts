import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aEnvoyerDe, Saisie } from "@/components/clone/fil";

// La barre de saisie de la conversation (P2, 3 sur 3), comme la toile (Main : `.saisie`, `aTexte`, `sansTexte`) : le bouton
// d'envoi ne vient qu'avec quelque chose à envoyer ; le champ porte le nom de la toile, « Votre message », sans texte d'attente.

const rendre = (aEnvoyer: boolean, peutEnvoyer = true) =>
  renderToStaticMarkup(
    createElement(Saisie, {
      texte: aEnvoyer ? "Bonjour" : "",
      ecrire: () => {},
      envoyer: () => {},
      aEnvoyer,
      peutEnvoyer,
    }),
  );

describe("la barre de saisie", () => {
  it("sans rien à envoyer, n'a pas de bouton d'envoi", () => {
    const html = rendre(false);
    expect(html).not.toContain('aria-label="Envoyer"');
    expect(html).not.toContain('type="submit"');
  });

  it("avec quelque chose à envoyer, montre le bouton plein, actif", () => {
    const html = rendre(true);
    const bouton = html.match(/<button type="submit"[^>]*>/)?.[0] ?? "";
    expect(bouton).toContain('aria-label="Envoyer"');
    expect(bouton).not.toContain('disabled=""');
  });

  it("pendant un tour, garde le bouton mais grisé", () => {
    expect(rendre(true, false)).toMatch(
      /<button type="submit" aria-label="Envoyer"[^>]*disabled=""/,
    );
  });

  it("nomme le champ « Votre message », sans texte d'attente", () => {
    const html = rendre(false);
    expect(html).toContain('aria-label="Votre message"');
    expect(html).not.toContain("placeholder=");
  });

  it("montre le bouton pour du texte ou une pièce sans refus, jamais pour des espaces ni des pièces refusées", () => {
    expect(aEnvoyerDe("", [])).toBe(false);
    expect(aEnvoyerDe("   \n ", [])).toBe(false);
    expect(aEnvoyerDe("Bonjour", [])).toBe(true);
    expect(aEnvoyerDe("", [null])).toBe(true);
    expect(aEnvoyerDe("", ["taille", "genre"])).toBe(false);
    expect(aEnvoyerDe("", ["taille", null])).toBe(true);
  });
});
