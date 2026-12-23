import { describe, expect, it } from "vitest";
import { borner, lignesDeCarte, lignesDeFait, lignesDeRoutine, lignesDuMessage, textesMenuJournal, lignesDuRail, type LigneMenu, placer, sansTraitsVides, texteTransmis } from "@/lib/clone-menu";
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

  it("Transmettre n'est offert que là où son geste est donné, et remet ce que Copier copierait", () => {
    // La réponse d'un agent remise au clone (docs/clones-et-agents.md, levier 2) : après Copier, avec son nom.
    const transmis: string[] = [];
    const textes = { ...TC.menuMessage, transmettre: TC.menuMessage.transmettreA("Nilo") };
    const faire = { copier: rien, telecharger: rien, transmettre: (t: string) => transmis.push(t) };
    const l = lignesDuMessage({ texte: "Trois factures en retard.", selection: " factures " }, faire, textes);
    expect(lib(l)).toEqual(["Copier", "Transmettre à Nilo"]);
    for (const x of l) if (!("sep" in x)) x.faire();
    expect(transmis).toEqual(["factures"]);
    // Sans le geste (un message du clone, le vôtre), ou sans son nom : la ligne n'est pas là.
    expect(lib(lignesDuMessage({ texte: "Bonjour" }, { copier: rien, telecharger: rien }, textes))).toEqual(["Copier"]);
    expect(lib(lignesDuMessage({ texte: "Bonjour" }, faire, TC.menuMessage))).toEqual(["Copier"]);
    // Une bulle sans texte n'a rien à transmettre.
    expect(lignesDuMessage({ texte: " " }, faire, textes)).toEqual([]);
  });

  it("ce qui arrive dans la saisie du clone dit de qui vient le texte, sans rien qui ne se voie, dans la borne de la saisie", () => {
    const entete = TC.menuMessage.transmis("Lea");
    expect(texteTransmis(entete, "Trois factures en retard.", 4000)).toBe("Lea a répondu\u00A0:\n\nTrois factures en retard.");
    // Les signes qui ne se voient pas (largeur nulle, sens d'écriture forcé, contrôle, usage privé) ne passent pas : la
    // personne relit tout ce qui partira. Les sauts de ligne et les tabulations restent.
    expect(texteTransmis("", "a\u200Bb\u202Ec\u0007d\uE000e\n\tf\u2066g", 4000)).toBe("abcde\n\tfg");
    // Plus long que la saisie : coupé à sa borne, avec les points de suspension.
    const long = texteTransmis(entete, "é".repeat(5000), 4000);
    expect(long.length).toBe(4000);
    expect(long.endsWith("é…")).toBe(true);
    // À la borne exacte : rien n'est coupé.
    expect(texteTransmis("", "a".repeat(4000), 4000)).toBe("a".repeat(4000));
  });

  it("la borne se compte comme à l'envoi (la route, la porte, le champ) : ce qui est posé dans la saisie peut toujours partir", () => {
    // Une réponse de 3 990 signes dont 20 émojis hors du plan de base : 4 010 unités, que l'envoi refuserait.
    const reponse = `${"a".repeat(3970)}${"😀".repeat(20)}`;
    expect([...reponse].length).toBe(3990);
    expect(reponse.length).toBe(4010);
    const pose = texteTransmis("", reponse, 4000);
    expect(pose.length).toBeLessThanOrEqual(4000);
    expect(pose.endsWith("…")).toBe(true);
    // Un émoji ne se coupe jamais en deux : aucune moitié seule ne reste, que la borne tombe au milieu ou non.
    for (const max of [5, 6, 7, 8]) {
      const t = texteTransmis("", "😀".repeat(10), max);
      expect(t.length, String(max)).toBeLessThanOrEqual(max);
      expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t), String(max)).toBe(false);
      expect(t.endsWith("😀…"), String(max)).toBe(true);
    }
    expect(texteTransmis("", "😀".repeat(10), 5)).toBe("😀😀…");
  });

  it("borner coupe un texte à la borne de la saisie sans casser un caractère, et laisse entier ce qui y tient", () => {
    expect(borner("abc", 4000)).toBe("abc");
    expect(borner("a".repeat(4001), 4000)).toBe("a".repeat(4000));
    expect(borner(`${"a".repeat(3999)}😀`, 4000)).toBe("a".repeat(3999));
    expect(borner(`${"a".repeat(3998)}😀`, 4000)).toBe(`${"a".repeat(3998)}😀`);
    expect(borner("😀😀", 3)).toBe("😀");
    expect(borner("😀", 0)).toBe("");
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

describe("le menu d'une ligne du Journal (toile, Journal : menuFait, menuRoutine)", () => {
  const ico = (l: LigneMenu[]) => l.map((x) => ("sep" in x ? "" : `${x.ico}${x.rouge ? " rouge" : ""}`));

  it("offre Arrêter pour la tâche qui tourne, Annuler en rouge pour un mail dans sa fenêtre, sans trait en tête", () => {
    const fait: string[] = [];
    const arreter = lignesDeFait({ arreter: () => fait.push("arreter") }, textesMenuJournal(TC));
    expect(lib(arreter)).toEqual(["Arrêter"]);
    expect(ico(arreter)).toEqual(["pause"]);
    const annuler = lignesDeFait({ annuler: () => fait.push("annuler") }, textesMenuJournal(TC));
    expect(lib(annuler)).toEqual(["Annuler"]);
    expect(ico(annuler)).toEqual(["refuser rouge"]);
    for (const x of [...arreter, ...annuler]) if (!("sep" in x)) x.faire();
    expect(fait).toEqual(["arreter", "annuler"]);
  });

  it("n'offre rien à une ligne sans geste : le menu du système reste", () => {
    expect(lignesDeFait({}, textesMenuJournal(TC))).toEqual([]);
  });

  const faire = (fait: string[]) => ({
    modifier: () => fait.push("modifier"),
    pause: () => fait.push("pause"),
    lancer: () => fait.push("lancer"),
    supprimer: () => fait.push("supprimer"),
  });

  it("offre, pour une routine qui tourne, Modifier, Mettre en pause, Lancer maintenant, un trait, Supprimer en rouge", () => {
    const fait: string[] = [];
    const l = lignesDeRoutine({ active: true, parti: false, fini: false, lancee: false }, faire(fait), textesMenuJournal(TC));
    expect(lib(l)).toEqual(["Modifier", "Mettre en pause", "Lancer maintenant", "—", "Supprimer"]);
    expect(ico(l)).toEqual(["crayon", "pause", "reprendre", "", "supprimer rouge"]);
    for (const x of l) if (!("sep" in x)) x.faire();
    expect(fait).toEqual(["modifier", "pause", "lancer", "supprimer"]);
  });

  it("offre Reprendre pour une routine en pause, sans Lancer maintenant", () => {
    const l = lignesDeRoutine({ active: false, parti: false, fini: false, lancee: false }, faire([]), textesMenuJournal(TC));
    expect(lib(l)).toEqual(["Modifier", "Reprendre", "—", "Supprimer"]);
    expect(ico(l)[1]).toBe("reprendre");
  });

  it("n'offre ni pause ni lancement pour une routine dont l'agent est parti ou qui a fini", () => {
    expect(lib(lignesDeRoutine({ active: false, parti: true, fini: false, lancee: false }, faire([]), textesMenuJournal(TC)))).toEqual(["Modifier", "—", "Supprimer"]);
    expect(lib(lignesDeRoutine({ active: false, parti: false, fini: true, lancee: false }, faire([]), textesMenuJournal(TC)))).toEqual(["Modifier", "—", "Supprimer"]);
    // Finie, elle n'offre plus Reprendre, même si l'état la disait encore active.
    expect(lib(lignesDeRoutine({ active: true, parti: false, fini: true, lancee: false }, faire([]), textesMenuJournal(TC)))).toEqual(["Modifier", "Lancer maintenant", "—", "Supprimer"]);
  });

  it("n'offre plus Lancer maintenant à une routine déjà lancée (son bouton dit « Lancée »)", () => {
    expect(lib(lignesDeRoutine({ active: true, parti: false, fini: false, lancee: true }, faire([]), textesMenuJournal(TC)))).toEqual(["Modifier", "Mettre en pause", "—", "Supprimer"]);
  });
});

describe("le menu d'une carte d'À valider (toile, A-valider : menuCarte)", () => {
  const ico = (l: LigneMenu[]) => l.map((x) => ("sep" in x ? "" : `${x.ico}${x.rouge ? " rouge" : ""}`));
  const textes = { geste: "Envoyer", modifier: TC.modifier, ecarter: TC.ecarter };
  const carte = { plancher: false, mail: true, montree: true, vide: false, edition: false };
  const libre = { attend: false, eteinte: false };
  const faire = (fait: string[]) => ({ valider: () => fait.push("valider"), modifier: () => fait.push("modifier"), ecarter: () => fait.push("ecarter") });

  it("offre le geste, Modifier pour un mail, un trait, Écarter en rouge, avec les mots des boutons", () => {
    const fait: string[] = [];
    const l = lignesDeCarte(carte, libre, faire(fait), textes);
    expect(lib(l)).toEqual(["Envoyer", "Modifier", "—", "Écarter"]);
    expect(ico(l)).toEqual(["aValider", "crayon", "", "refuser rouge"]);
    for (const x of l) if (!("sep" in x)) x.faire();
    expect(fait).toEqual(["valider", "modifier", "ecarter"]);
  });

  it("met le cadenas au geste d'une carte au plancher, et n'offre Modifier qu'au texte d'un mail", () => {
    const l = lignesDeCarte({ ...carte, plancher: true, mail: false }, libre, faire([]), textes);
    expect(lib(l)).toEqual(["Envoyer", "—", "Écarter"]);
    expect(ico(l)[0]).toBe("confidentialite");
  });

  it("n'offre le geste qu'à la carte montrée à l'écran, ni quand le clone attend, ni pour un mail sans texte", () => {
    expect(lib(lignesDeCarte(carte, { attend: false, eteinte: true }, faire([]), textes))).toEqual(["Modifier", "—", "Écarter"]);
    expect(lib(lignesDeCarte({ ...carte, vide: true }, libre, faire([]), textes))).toEqual(["Modifier", "—", "Écarter"]);
    expect(lib(lignesDeCarte({ ...carte, montree: false }, libre, faire([]), textes))).toEqual(["Modifier", "—", "Écarter"]);
  });

  it("n'offre rien en édition (un texte corrigé part relu, par son bouton) ni pendant un geste en route", () => {
    expect(lignesDeCarte({ ...carte, edition: true }, libre, faire([]), textes)).toEqual([]);
    expect(lignesDeCarte(carte, { attend: true, eteinte: false }, faire([]), textes)).toEqual([]);
  });
});
