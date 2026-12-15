import { describe, expect, it } from "vitest";
import { lignesDuMessage, lignesDuRail, type LigneMenu, placer, sansTraitsVides } from "@/lib/clone-menu";
import { TC } from "@/lib/textes-clone";

const lib = (l: LigneMenu[]) => l.map((x) => ("sep" in x ? "—" : x.lib));
const rien = () => undefined;
const ligne = (t: string): LigneMenu => ({ lib: t, faire: rien });
const ECRAN = { gauche: 0, haut: 0, droite: 1280, bas: 820 };

describe("le menu du clic droit (toile, Main : ouvrirMenu, placerMenu, menuMsg)", () => {
  it("ne montre aucun trait en tête, en fin ni en double", () => {
    const sep = { sep: true } as const;
    expect(lib(sansTraitsVides([sep, ligne("A"), sep, sep, ligne("B"), sep]))).toEqual(["A", "—", "B"]);
    expect(sansTraitsVides([sep, sep])).toEqual([]);
  });

  it("se pose au point du clic, retourné s'il déborde, à 8 px des bords", () => {
    expect(placer(100, 100, 232, 120, ECRAN)).toEqual({ left: 100, top: 100, origine: "left top" });
    expect(placer(1200, 780, 232, 120, ECRAN)).toEqual({ left: 968, top: 660, origine: "right bottom" });
    // Retourné, il déborderait encore à gauche : il est gardé dans l'écran.
    expect(placer(100, 100, 232, 120, { gauche: 0, haut: 0, droite: 300, bas: 820 })).toEqual({ left: 8, top: 100, origine: "right top" });
    expect(placer(4, 4, 232, 120, ECRAN)).toEqual({ left: 8, top: 8, origine: "left top" });
    // Un parent transformé : les bords de l'écran sont dans le repère du menu.
    expect(placer(-40, 10, 232, 120, { gauche: -50, haut: -20, droite: 1230, bas: 800 })).toEqual({ left: -40, top: 10, origine: "left top" });
  });

  it("offre Copier et Télécharger, dans l'ordre de la toile, avec ses mots", () => {
    const copies: string[] = [];
    const telecharges: number[] = [];
    const faire = { copier: (t: string) => copies.push(t), telecharger: (d: { id: number }) => telecharges.push(d.id) };
    const l = lignesDuMessage({ texte: "Bonjour", document: { id: 7, nom: "a.pdf" } }, faire, TC.menuMessage);
    expect(lib(l)).toEqual(["Copier", "Télécharger"]);
    for (const x of l) if (!("sep" in x)) x.faire();
    expect(copies).toEqual(["Bonjour"]);
    expect(telecharges).toEqual([7]);
  });

  it("copie la sélection faite dans la bulle plutôt que tout le texte", () => {
    const copies: string[] = [];
    const [c] = lignesDuMessage({ texte: "Bonjour à vous", selection: " à vous " }, { copier: (t) => copies.push(t), telecharger: rien }, TC.menuMessage);
    if (!("sep" in c)) c.faire();
    expect(copies).toEqual(["à vous"]);
  });

  it("n'offre rien pour une bulle sans texte ni document gardé : le menu du système reste", () => {
    expect(lignesDuMessage({ texte: "  " }, { copier: rien, telecharger: rien }, TC.menuMessage)).toEqual([]);
  });

  it("garde les mots de la toile", () => {
    expect(TC.menuMessage.votre).toBe("Votre message");
    expect(TC.menuMessage.de("Zephi")).toBe("Message de Zephi");
    expect(TC.menuMessage.copie).toBe("Copié");
  });
});

describe("le menu d'un agent dans la barre (toile, Rail : menuDe)", () => {
  it("offre Ouvrir la fiche, un trait, puis Renommer, avec les mots et les icônes de la toile", () => {
    const fait: string[] = [];
    const l = lignesDuRail({ clone: false }, { fiche: () => fait.push("fiche"), renommer: () => fait.push("renommer") }, TC.menuRail);
    expect(lib(l)).toEqual(["Ouvrir la fiche", "—", "Renommer"]);
    expect(l.map((x) => ("sep" in x ? "" : x.ico))).toEqual(["fiche", "", "crayon"]);
    for (const x of l) if (!("sep" in x)) x.faire();
    expect(fait).toEqual(["fiche", "renommer"]);
  });

  it("n'offre pas Renommer pour le clone, dont le prénom est celui du profil, ni de trait seul en fin", () => {
    expect(lib(lignesDuRail({ clone: true }, { fiche: rien, renommer: rien }, TC.menuRail))).toEqual(["Ouvrir la fiche"]);
  });
});
