import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Confirmation } from "@/components/admin/confirmation";
import { FenetresDossiers, PETIT, PETIT_PLEIN, Pilules } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { TA } from "@/lib/admin/textes";

// Lot D6 : les fenêtres partagées prennent le style de la toile dans la coquille de l'admin seulement (le clone et l'espace
// client gardent le leur) ; nos listes dessinées remplacent celles du système ; les pilules se jouent au clavier comme des
// boutons radio (un seul arrêt de tabulation).

const dansAdmin = (e: ReactNode) => renderToStaticMarkup(createElement(FenetresDossiers, null, e));
const confirmation = (p: { plein?: boolean; rouge?: boolean } = {}) =>
  createElement(Confirmation, { titre: "Couper Lucas ?", bouton: "Couper", onConfirmer: async () => {}, ...p } as Parameters<typeof Confirmation>[0], "Couper");

describe("les fenêtres partagées", () => {
  it("dans l'admin, le bouton d'une confirmation est gris, plein pour le geste principal, au texte rouge pour ce qui coupe", () => {
    expect(dansAdmin(confirmation())).toContain(`class="${PETIT} whitespace-nowrap"`);
    expect(dansAdmin(confirmation({ plein: true }))).toContain(`class="${PETIT_PLEIN} whitespace-nowrap"`);
    expect(dansAdmin(confirmation({ rouge: true }))).toContain(`class="${PETIT} text-rouge whitespace-nowrap"`);
  });

  it("hors de l'admin, il garde son allure d'avant", () => {
    const ailleurs = renderToStaticMarkup(confirmation({ plein: true }));
    expect(ailleurs).toContain("trait rounded-full bg-bg");
    expect(ailleurs).not.toContain(PETIT_PLEIN);
  });
});

describe("nos listes dessinées", () => {
  const choix = [{ valeur: "mensuel", nom: "Mensuel" }, { valeur: "annuel", nom: "Annuel" }];

  it("un bouton (combobox) qui montre le nom de la valeur choisie, pas la liste du système", () => {
    const h = renderToStaticMarkup(createElement(Liste<string>, { nom: "Rythme", choix, valeur: "annuel", onChoix: () => {} }));
    expect(h).toContain('role="combobox"');
    expect(h).toContain('aria-label="Rythme"');
    expect(h).toContain(">Annuel<");
    expect(h).not.toContain("<select");
  });

  it("rien de choisi : l'invite ; « Changer » au bout d'une ligne, la valeur écrite ailleurs", () => {
    const vide = renderToStaticMarkup(createElement(Liste<string | null>, { nom: "Client", choix, valeur: null, placeholder: "Choisir un client", onChoix: () => {} }));
    expect(vide).toContain("Choisir un client");
    const changer = renderToStaticMarkup(createElement(Liste<string>, { nom: TA.choisirPays, choix, valeur: "annuel", changer: true, onChoix: () => {} }));
    expect(changer).toContain(`>${TA.changer}<`);
    expect(changer).not.toContain(">Annuel<");
  });
});

describe("les pilules", () => {
  const valeurs = [{ id: "tous", nom: "Tous les clients", eteint: true }, { id: "liste", nom: "Une liste" }, { id: "aucun", nom: "Aucun" }];
  const arrets = (h: string) => h.match(/tabindex="0"/g)?.length ?? 0;

  it("un seul arrêt de tabulation : la pilule choisie ; choisie mais éteinte, la première qui ne l'est pas", () => {
    const choisie = renderToStaticMarkup(createElement(Pilules<string>, { nom: "Périmètre", valeurs, valeur: "aucun", onChoix: () => {} }));
    expect(arrets(choisie)).toBe(1);
    expect(choisie).toMatch(/aria-checked="true"[^>]*tabindex="0"|tabindex="0"[^>]*aria-checked="true"/);
    const eteinte = renderToStaticMarkup(createElement(Pilules<string>, { nom: "Périmètre", valeurs, valeur: "tous", onChoix: () => {} }));
    expect(arrets(eteinte)).toBe(1);
    expect(eteinte).toMatch(/tabindex="0"[^>]*>Une liste</);
  });
});
