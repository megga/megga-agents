import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { useAgents } from "@/components/clone/agents";
import { type Esprit, type Etat, type Geste, type Humeur, type Mesures, type Scene, Visage } from "@/components/clone/visages/moteur";
import type { HumeurPosee, Place, poser as poserDeLaRegie } from "@/components/clone/visages/regie";
import type { Vie } from "@/components/clone/visages/visage";
import type { AgentVu } from "@/lib/clone-agents";
import { type Mascotte, MASCOTTES } from "@/lib/clone-premiers-pas";
import { type Noeud, ouvrirPage, type Page } from "./page-simulee";

// Les visages animés du logiciel (components/clone/visages/) : l'esprit d'un visage, joué au hasard ; les huit mascottes ; la
// régie, sur une page simulée (page-simulee.ts) ; et le HTML, qui reste celui d'avant partout où aucun visage ne vit.

for (const m of MASCOTTES) {
  const fichier = m.toLowerCase();
  vi.doMock(`@/components/clone/mascottes/visage-${fichier}.webp`, () => ({ default: { src: `/${fichier}.webp`, width: 192, height: 192 } }));
  vi.doMock(`@/components/clone/visages/images/${fichier}.avif`, () => ({ default: { src: `/${fichier}.avif`, width: 1024, height: 1024 } }));
}

/** Un hasard qui se rejoue. */
const graine = (depart: number) => {
  let s = depart;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const GESTES: Geste[] = ["rire", "clin", "curieux", "timide", "surpris", "coucou", "malin"];
const SCENES: Scene[] = ["bonjour", "repond", "eblouit", "nuit"];
const HUMEURS: Humeur[] = ["neutre", "pense", "dort"];
const IMAGE = 1 / 60;

describe("l'esprit d'un visage", () => {
  /** Jusqu'où va la tête, en radians, et le reste, dans l'unité du dessin. */
  const BORNES: Partial<Etat> = { lacet: 0.201, tangage: 0.121, roulis: 0.081, regardX: 1.151, regardY: 1.151, tigeG: 0.341, tigeD: 0.341 };
  /** Le plus grand pas d'une image à la suivante : au-delà, l'œil voit un saut. */
  const PAS: Partial<Etat> = {
    lacet: 0.035, tangage: 0.03, roulis: 0.022, regardX: 0.62, regardY: 0.62, ouvG: 0.75, ouvD: 0.75, sourire: 0.36, coin: 0.36,
    rond: 0.5, grand: 0.4, iris: 0.12, pupille: 0.06, conv: 0.12, basG: 0.12, basD: 0.12, tigeG: 0.14, tigeD: 0.14,
  };
  const cles = (o: object) => Object.keys(o) as (keyof Etat)[];

  /** Ce qui peut arriver entre deux images, n'importe quand, geste en cours ou pas. */
  const deranger = (e: Esprit, h: () => number) => {
    const x = h();
    if (x < 0.012) e.reagir();
    else if (x < 0.02) e.toucher(h() < 0.5 ? "tige" : "oeil", h() < 0.5 ? -1 : 1);
    else if (x < 0.06) e.regarder(h() * 8 - 4, h() * 8 - 4);
    else if (x < 0.07) e.oublier();
    else if (x < 0.076) e.humeur = HUMEURS[Math.floor(h() * 3)];
    else if (x < 0.084) e.jouer(SCENES[Math.floor(h() * 4)]);
  };

  it("garde la tête dans ses bornes, sans monter ni descendre, et ne saute pas quand on l'interrompt", () => {
    const hors = new Set<string>();
    const plusGrand: Record<string, number> = {};
    for (let g = 1; g <= 40; g++) {
      const h = graine(g);
      const e = Visage.esprit({ hasard: h, portee: g % 2 ? 1 : 1.2, clin: g % 4 < 2 ? "D" : "G" });
      let avant = e.avance(IMAGE, true);
      for (let i = 0; i < 60 * 60; i++) {
        deranger(e, h);
        const etat = e.avance(IMAGE, h() < 0.9);
        for (const k of cles(etat)) if (!Number.isFinite(etat[k]) || Math.abs(etat[k]) > (BORNES[k] ?? Infinity)) hors.add(k);
        for (const k of cles(PAS)) plusGrand[k] = Math.max(plusGrand[k] ?? 0, Math.abs(etat[k] - avant[k]));
        if (etat.bougeX || etat.bougeY) hors.add("la tête bouge de place");
        avant = etat;
      }
    }
    expect([...hors]).toEqual([]);
    expect(cles(PAS).filter((k) => plusGrand[k] > PAS[k]!)).toEqual([]);
  });

  it.each(GESTES)("après « %s », revient exactement au visage du logiciel", (geste) => {
    for (let g = 1; g < 12; g++) {
      const e = Visage.esprit({ hasard: graine(g), clin: g % 2 ? "D" : "G" });
      e.reagir(geste);
      let etat = e.avance(IMAGE, false);
      for (let i = 0; i < 60 * 8 && !e.calme; i++) etat = e.avance(IMAGE, false);
      expect(e.calme).toBe(true);
      // Le pli des yeux fermés ne se voit que les yeux fermés : il attend sa place au geste suivant.
      expect({ ...etat, pli: 0 }).toEqual({ ...Visage.NEUTRE, pli: 0 });
    }
  });

  it("en pause, ferme les yeux et n'a plus rien à dessiner ; le toucher ne le réveille pas", () => {
    const e = Visage.esprit({ hasard: graine(3) });
    for (let i = 0; i < 180; i++) e.avance(IMAGE, true);
    e.humeur = "dort";
    let etat = e.avance(IMAGE, true);
    for (let i = 0; i < 600 && !e.calme; i++) etat = e.avance(IMAGE, true);
    expect([e.calme, etat.ouvG, etat.ouvD]).toEqual([true, 0, 0]);
    expect(e.reveil).toBeGreaterThan(1e6);
    e.toucher("tige", 1);
    e.avance(IMAGE, true);
    expect(e.calme).toBe(true);
    e.humeur = "neutre";
    for (let i = 0; i < 300; i++) etat = e.avance(IMAGE, false);
    expect([etat.ouvG, etat.ouvD]).toEqual([1, 1]);
  });

  it("posé pendant la pause, a les yeux fermés dès la première image", () => {
    const e = Visage.esprit({ hasard: graine(3) });
    e.humeur = "dort";
    const etat = e.avance(0, false);
    expect([e.calme, etat.ouvG, etat.ouvD]).toEqual([true, 0, 0]);
  });

  it("d'un clin d'œil, Zephi ferme l'œil gauche là où les autres ferment le droit", () => {
    const fermes = (clin: "G" | "D") => {
      const e = Visage.esprit({ hasard: graine(5), clin });
      const n = { G: 0, D: 0 };
      for (let k = 0; k < 40; k++) {
        e.reagir("clin");
        let etat = e.avance(IMAGE, false);
        for (let i = 1; i < 26; i++) etat = e.avance(IMAGE, false);
        if (etat.ouvG < 0.02) n.G++;
        if (etat.ouvD < 0.02) n.D++;
        for (let i = 0; i < 200; i++) e.avance(IMAGE, false);
      }
      return n;
    };
    const autres = fermes("D");
    expect(autres.G + autres.D).toBe(40);
    expect(fermes("G")).toEqual({ G: autres.D, D: autres.G });
  });
});

describe("les huit mascottes", () => {
  it.each(MASCOTTES)("%s a ses mesures et son image", async (nom) => {
    const { VIVANTES } = await import("@/components/clone/visages/mascottes");
    expect(Object.keys(VIVANTES)).toEqual([...MASCOTTES]);
    const { mesures, image } = VIVANTES[nom];
    const fichier = `${nom.toLowerCase()}.avif`;
    expect(image).toBe(`/${fichier}`);
    expect(readFileSync(new URL(`../src/components/clone/visages/images/${fichier}`, import.meta.url)).subarray(4, 12).toString("latin1")).toBe("ftypavif");
    // Les yeux sont dans l'image, de part et d'autre de l'axe, sous ce qui se dresse sur la tête.
    const { carre: [x, y, cote], centres: { G, D }, touche } = mesures;
    for (const [ox, oy] of [G, D]) {
      expect(ox).toBeGreaterThan(x);
      expect(ox).toBeLessThan(x + cote);
      expect(oy).toBeGreaterThan(touche.haut);
      expect(oy).toBeLessThan(y + cote);
    }
    expect(G[0]).toBeLessThan(touche.axe);
    expect(D[0]).toBeGreaterThan(touche.axe);
    expect(touche.oeil).toBeGreaterThan(0);
    expect(mesures.clin).toBe(nom === "Zephi" ? "G" : undefined);
  });
});

describe("la régie", () => {
  /** L'esprit d'un visage, et ce que la régie en disait à sa dernière image : il vit, personne n'est là depuis un moment. */
  type Suivi = Esprit & { vif: boolean; lent: boolean };
  /** Un visage posé par un écran. */
  type Vue = {
    place: Place;
    img: Noeud;
    readonly toile: Noeud | null;
    readonly esprit: Suivi;
    /** L'effet se retire. */
    retirer: () => void;
    /** L'effet se retire, puis repose l'image dans le même instant. */
    reposer: (humeur?: HumeurPosee, nom?: Mascotte) => void;
    /** Le composant s'en va : l'effet se retire, puis l'image quitte la page. */
    partir: () => void;
  };
  type Dessin = { toile: Noeud; nom: Mascotte; etat: Etat; cote: number; debord: number };

  // Un visage de mille points de côté : les yeux à mi-hauteur, ce qui se dresse sur la tête au-dessus de 200.
  const MESURES: Mesures = { carre: [0, 0, 1000], centres: { G: [350, 500], D: [650, 500] }, touche: { axe: 500, haut: 200, oeil: 100 }, clin: "G" };

  let page: Page;
  let poser: typeof poserDeLaRegie;
  let vues: Vue[];
  let dessins: Dessin[];
  let suivis: Map<Noeud, Suivi>;
  let reglages: Parameters<typeof Visage.esprit>[0][];
  let chargements: number;
  let horsLigne: boolean;
  /** Les mascottes prêtes à être dessinées, celles que la régie a demandé de préparer, celles qui ont échoué. */
  let pretes: Set<Mascotte>;
  let preparees: Set<Mascotte>;
  let ratees: Set<Mascotte>;
  let ajoutees: Mascotte[];
  /** Le moteur refuse de dessiner. */
  let refuse: boolean;
  let fermetures: number;

  /** Le moteur, sans carte graphique : le vrai esprit, et ce qui est dessiné. */
  function moteurSansCarte(): typeof Visage {
    const auteurs = new WeakMap<Etat, Suivi>();
    let rang = 0;
    return {
      ...Visage,
      ajouter: (nom) => {
        ajoutees.push(nom);
        ratees.delete(nom);
      },
      prete: (nom, lancer = true) => {
        if (lancer) preparees.add(nom);
        return pretes.has(nom);
      },
      echec: (nom) => ratees.has(nom),
      mesures: () => MESURES,
      fermer: () => void fermetures++,
      dessiner: (ctx, nom, etat, cote, debord = 0) => {
        if (refuse) return false;
        const toile = ctx.canvas as unknown as Noeud;
        dessins.push({ toile, nom, etat, cote, debord });
        suivis.set(toile, auteurs.get(etat)!);
        return true;
      },
      esprit: (o) => {
        reglages.push(o);
        const e: Suivi = Object.assign(Visage.esprit({ ...o, hasard: graine(++rang) }), { vif: false, lent: false });
        const avance = e.avance;
        e.avance = (secondes, vif, lent = false) => {
          Object.assign(e, { vif, lent });
          const etat = avance.call(e, secondes, vif, lent);
          auteurs.set(etat, e);
          return etat;
        };
        for (const m of ["jouer", "toucher", "regarder", "oublier", "clignoter"] as const) vi.spyOn(e, m);
        return e;
      },
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.advanceTimersByTime(1000);
    vi.spyOn(Math, "random").mockImplementation(graine(7));
    page = ouvrirPage();
    vues = [];
    dessins = [];
    suivis = new Map();
    reglages = [];
    chargements = 0;
    horsLigne = false;
    pretes = new Set(MASCOTTES);
    preparees = new Set();
    ratees = new Set();
    ajoutees = [];
    refuse = false;
    fermetures = 0;
    vi.resetModules();
    vi.doMock("@/components/clone/visages/moteur", () => {
      chargements++;
      if (horsLigne) throw new Error("hors ligne");
      return { Visage: moteurSansCarte() };
    });
    ({ poser } = await import("@/components/clone/visages/regie"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.doUnmock("@/components/clone/visages/moteur");
  });

  /** Un écran montre un visage, comme visage.tsx : l'image dans une boîte à sa taille, puis l'effet qui la pose. */
  function montrer(place: Place, nom: Mascotte, { largeur = 36, humeur, eveille, dans }: { largeur?: number; humeur?: HumeurPosee; eveille?: boolean; dans?: Noeud } = {}): Vue {
    const img = page.image(largeur, dans);
    const poserImage = (n: Mascotte, h?: HumeurPosee) => poser(img as unknown as HTMLImageElement, { nom: n, place, humeur: h, eveille });
    let retirer = poserImage(nom, humeur);
    const vue: Vue = {
      place,
      img,
      get toile() {
        return img.parentElement?.enfants.find((e) => e.tagName === "CANVAS") ?? null;
      },
      get esprit() {
        const suivi = this.toile && suivis.get(this.toile);
        if (!suivi) throw new Error(`${place} n'est pas dessiné`);
        return suivi;
      },
      retirer: () => retirer(),
      reposer: (h, n = nom) => {
        retirer();
        retirer = poserImage(n, h);
      },
      partir: () => {
        retirer();
        img.parentElement?.remove();
      },
    };
    vues.push(vue);
    return vue;
  }

  /** Le moteur arrive, et les premiers dessins. */
  const pret = async () => {
    await page.passer(50);
    await vi.dynamicImportSettled();
    await page.passer(50);
  };
  const UNE_IMAGE = 1000 * IMAGE;
  const etatDe = (v: Vue) => ({ dessin: !!v.toile, image: v.img.style.visibility });
  const DESSINE = { dessin: true, image: "hidden" };
  const FIXE = { dessin: false, image: "" };
  /** Les places de ceux qui vivaient à leur dernière image. */
  const vivants = () => vues.filter((v) => v.toile && v.esprit.vif).map((v) => v.place);
  const dernierDe = (toile: Noeud) => dessins.findLast((d) => d.toile === toile)!.etat;
  /** Le pointeur, à tant de points du coin d'un visage. */
  const pointeur = ({ img }: Vue, x: number, y: number, pointerType = "mouse") => ({ clientX: img.gauche + x, clientY: img.haut + y, pointerType, button: 0 });
  /** Le dernier point de l'écran qu'il a regardé. Lui le reçoit compté de ses yeux, en parts de la distance où il porte. */
  const pointRegarde = ({ img: { gauche, haut, largeur }, esprit }: Vue) => {
    const [x, y] = vi.mocked(esprit.regarder).mock.lastCall!;
    const portee = Math.max(70, 2.6 * largeur);
    return [gauche + largeur / 2 + x * portee, haut + 0.52 * largeur + y * 0.85 * portee].map(Math.round);
  };
  /** Il se détourne de ce qu'il regarde au bout de ce délai, ni avant ni après. */
  const seDetourne = async ({ esprit }: Vue, delai: number) => {
    const oublier = vi.mocked(esprit.oublier).mockClear();
    await page.passer(delai - 50);
    expect(oublier).not.toHaveBeenCalled();
    await page.passer(100);
    expect(oublier).toHaveBeenCalledOnce();
  };
  /** La densité de l'écran change : un zoom, ou un autre écran. */
  const zoomer = async (devicePixelRatio: number) => {
    Object.assign(page.fenetre, { devicePixelRatio });
    page.fenetre.emettre("resize");
    await page.passer(50);
  };
  /** On écrit dans un champ, le curseur au bout du texte si rien n'est dit. */
  const ecrire = (champ: Noeud, texte: string, selectionEnd = texte.length) => page.document.emettre("input", { target: Object.assign(champ, { value: texte, selectionEnd }) });

  it("dessine par-dessus l'image, qui garde sa place ; le canevas la déborde de chaque côté et laisse passer les clics", async () => {
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    expect(etatDe(v)).toEqual(FIXE);
    await pret();
    expect(etatDe(v)).toEqual(DESSINE);
    const bord = Visage.bord(120);
    expect(bord).toBeGreaterThan(0);
    expect(v.toile!.attributs.get("aria-hidden")).toBe("true");
    expect(v.toile!.style.cssText).toContain(`left:${-bord}px;top:${-bord}px;width:${120 + 2 * bord}px;height:${120 + 2 * bord}px;`);
    expect(v.toile!.style.cssText).toContain("pointer-events:none");
    expect(dessins[0]).toMatchObject({ nom: "Nilo", cote: 2 * (120 + 2 * bord), debord: bord / 120 });
    // Trois points d'écran par point de la page, au plus.
    await zoomer(4);
    expect(dessins.at(-1)!.cote).toBe(3 * (120 + 2 * bord));
    // Un petit visage regarde un peu plus loin.
    montrer("barre", "Nilo");
    await page.passer(50);
    expect(reglages).toEqual([{ portee: 1, clin: "G" }, { portee: 1.2, clin: "G" }]);
  });

  it("à 125 %, à 150 % ou zoomé à 110 %, le canevas tient en points d'écran entiers et la tête reste à la place de l'image", async () => {
    const visages = [montrer("barre", "Nilo", { largeur: 36 }), montrer("barre", "Mimo", { largeur: 40 })];
    await pret();
    for (const densite of [0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.2, 3]) {
      await zoomer(densite);
      for (const { img, toile } of visages) {
        const { debord } = dessins.findLast((d) => d.toile === toile)!;
        const [gauche, haut, largeur, hauteur] = ["left", "top", "width", "height"].map((cote) => Number(toile!.style.cssText.match(`${cote}:(-?[\\d.]+)px`)![1]));
        const cas = `${img.largeur} points, densité ${densite}`;
        expect([haut, hauteur, toile!.height, toile!.width % 1], cas).toEqual([gauche, largeur, toile!.width, 0]);
        // Un point du canevas pour un point de l'écran, et aucun à cheval : le navigateur ne retaille rien.
        expect(largeur * densite, cas).toBeCloseTo(toile!.width, 6);
        expect(gauche * densite, cas).toBeCloseTo(Math.round(gauche * densite), 6);
        // La tête occupe le canevas moins son débord : elle part du coin de l'image, à sa largeur au demi-point près.
        const tete = largeur / (1 + 2 * debord);
        expect(gauche + debord * tete, cas).toBeCloseTo(0, 6);
        expect(Math.abs(tete - img.largeur) * densite, cas).toBeLessThan(0.5001);
      }
    }
  });

  it("sa taille change : il est redessiné à la nouvelle avant que la page ne s'affiche", async () => {
    const v = montrer("barre", "Nilo");
    await pret();
    v.img.largeur = 40;
    await page.passer(UNE_IMAGE);
    expect(dessins.at(-1)!.cote).toBe(2 * (40 + 2 * Visage.bord(40)));
    expect(v.toile!.style.cssText).toContain(`width:${40 + 2 * Visage.bord(40)}px;`);
  });

  it("un seul visage vit : celui que la souris survole, puis celui qui écrit, puis la fiche, puis le milieu de l'écran ; un doigt ne survole pas", async () => {
    const lien = page.poser("A");
    const barre = montrer("barre", "Nilo", { dans: lien });
    montrer("entete", "Mimo", { dans: page.poser("BUTTON") });
    montrer("milieu", "Lumo", { largeur: 120 });
    await pret();
    expect(vivants()).toEqual(["milieu"]);
    const fiche = montrer("fiche", "Brio", { largeur: 128 });
    montrer("fiche-tete", "Brio");
    await page.passer(100);
    expect(vivants()).toEqual(["fiche"]);
    const bulle = montrer("bulle", "Kumo", { largeur: 32, humeur: "pense" });
    await page.passer(100);
    expect(vivants()).toEqual(["bulle"]);
    lien.emettre("pointerenter", pointeur(barre, 18, 18, "touch"));
    await page.passer(100);
    expect(vivants()).toEqual(["bulle"]);
    lien.emettre("pointerenter", pointeur(barre, 18, 18));
    await page.passer(100);
    expect(vivants()).toEqual(["barre"]);
    lien.emettre("pointerleave");
    await page.passer(100);
    expect(vivants()).toEqual(["bulle"]);
    bulle.partir();
    await page.passer(100);
    expect(vivants()).toEqual(["fiche"]);
    // Celui qui dort laisse sa place.
    fiche.reposer("dort");
    await page.passer(100);
    expect(vivants()).toEqual(["milieu"]);
  });

  it("il regarde la souris là où elle est, puis se détourne ; plus tôt quand elle quitte la page", async () => {
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    await pret();
    // À trois largeurs et demie de ses yeux, il n'y prête plus que la moitié de son attention.
    page.fenetre.emettre("pointermove", pointeur(v, 60 + 3.5 * 120, 0.52 * 120));
    expect(vi.mocked(v.esprit.regarder).mock.lastCall![2]).toBeCloseTo(0.5, 10);
    // Plusieurs fois de suite : à cet instant, la page dort ou non.
    for (let i = 0; i < 5; i++) {
      page.fenetre.emettre("pointermove", pointeur(v, 200, 10));
      expect(pointRegarde(v)).toEqual([v.img.gauche + 200, v.img.haut + 10]);
      await seDetourne(v, 2400);
    }
    page.fenetre.emettre("pointermove", pointeur(v, 200, 10));
    page.racine.emettre("pointerleave", pointeur(v, 200, 10));
    await seDetourne(v, 350);
  });

  it("au doigt, le regard reste le temps d'un appui, même une fois le doigt levé", async () => {
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    await pret();
    page.fenetre.emettre("pointerdown", pointeur(v, 200, 10, "touch"));
    // Le doigt levé quitte aussi la page.
    page.racine.emettre("pointerleave", pointeur(v, 200, 10, "touch"));
    expect(pointRegarde(v)).toEqual([v.img.gauche + 200, v.img.haut + 10]);
    // Un appui a toute son attention, si loin qu'il soit.
    expect(vi.mocked(v.esprit.regarder).mock.lastCall![2]).toBe(1);
    await seDetourne(v, 1300);
  });

  it("celui qui écrit, puis répond, ne se laisse pas distraire par la souris", async () => {
    const ecrit = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await pret();
    page.fenetre.emettre("pointermove", pointeur(ecrit, 200, 10));
    ecrit.partir();
    const reponse = montrer("bulle", "Mimo", { largeur: 32 });
    await page.passer(100);
    page.fenetre.emettre("pointermove", pointeur(reponse, 200, 10));
    // Le même esprit, de la bulle qui écrit à celle qui répond.
    expect(reponse.esprit.regarder).not.toHaveBeenCalled();
  });

  it("celui qui vit cligne à son heure, même si la page dort entre deux clignements", async () => {
    montrer("milieu", "Nilo", { largeur: 120 });
    await pret();
    let repos = 0;
    for (let i = 0; i < 240; i++) {
      await page.passer(100);
      if (!page.demandes.size) repos++;
    }
    const fermes = dessins.map((d) => d.etat.ouvG < 0.1 && d.etat.ouvD < 0.1);
    expect(fermes.filter((clos, i) => clos && !fermes[i - 1]).length).toBeGreaterThan(3);
    expect(repos).toBeGreaterThan(120);
  });

  it("un écran à 120 images par seconde n'en dessine pas plus de soixante", async () => {
    montrer("bulle", "Nilo", { largeur: 32, humeur: "pense" });
    await pret();
    dessins = [];
    await page.passer(1000, 1000 / 120);
    expect(dessins.length).toBeGreaterThan(55);
    expect(dessins.length).toBeLessThan(62);
  });

  it("rien sous 30 points de large : ni dessin, ni chargement", async () => {
    const v = montrer("barre", "Nilo", { largeur: 29 });
    await pret();
    await page.passer(5000);
    expect(etatDe(v)).toEqual(FIXE);
    expect([chargements, page.demandes.size]).toEqual([0, 0]);
    v.img.largeur = 30;
    await pret();
    expect(etatDe(v)).toEqual(DESSINE);
    v.img.largeur = 29;
    await page.passer(50);
    expect(etatDe(v)).toEqual(FIXE);
  });

  it("rien de chargé hors de l'écran, ni avec le mouvement réduit ; le réglage changé en route compte aussitôt", async () => {
    page.reduire(true);
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    v.img.visible = false;
    await pret();
    v.img.visible = true;
    await pret();
    expect([chargements, page.demandes.size]).toEqual([0, 0]);
    page.reduire(false);
    await pret();
    expect(chargements).toBe(1);
    expect(etatDe(v)).toEqual(DESSINE);
    page.reduire(true);
    expect(etatDe(v)).toEqual(FIXE);
    const autre = montrer("barre", "Mimo");
    await page.passer(1000);
    expect([etatDe(v), etatDe(autre), page.demandes.size]).toEqual([FIXE, FIXE, 0]);
  });

  it("prépare une mascotte à la fois, celle qui vit d'abord ; l'image fixe reste en l'attendant", async () => {
    pretes = new Set();
    const barre = montrer("barre", "Nilo");
    const milieu = montrer("milieu", "Mimo", { largeur: 120 });
    await pret();
    await page.passer(1000);
    expect([...preparees]).toEqual(["Mimo"]);
    expect([etatDe(barre), etatDe(milieu)]).toEqual([FIXE, FIXE]);
    pretes.add("Mimo");
    await page.passer(200);
    expect([...preparees]).toEqual(["Mimo", "Nilo"]);
    expect([etatDe(barre), etatDe(milieu)]).toEqual([FIXE, DESSINE]);
  });

  it("la bulle qui n'est plus la dernière finit son geste, puis rend l'image fixe", async () => {
    const avant = montrer("bulle", "Nilo", { largeur: 32 });
    await pret();
    const toile = avant.toile!;
    avant.esprit.reagir("rire");
    await page.passer(200);
    avant.retirer();
    const apres = montrer("bulle", "Nilo", { largeur: 32 });
    await page.passer(100);
    expect(etatDe(avant)).toEqual(DESSINE);
    await page.passer(4000);
    expect([etatDe(avant), etatDe(apres)]).toEqual([FIXE, DESSINE]);
    // Son dernier dessin est celui de l'image : rien ne saute quand elle reprend.
    expect({ ...dernierDe(toile), pli: 0 }).toEqual({ ...Visage.NEUTRE, pli: 0 });
  });

  it("retiré, son image encore à l'écran, il ne vit plus et rouvre les yeux avant de la rendre", async () => {
    const milieu = montrer("milieu", "Nilo", { largeur: 120 });
    const bulle = montrer("bulle", "Mimo", { largeur: 32, humeur: "dort" });
    await pret();
    const { toile } = bulle;
    milieu.esprit.reagir("rire");
    milieu.retirer();
    bulle.retirer();
    await page.passer(100);
    expect([etatDe(milieu), vivants()]).toEqual([DESSINE, []]);
    await page.passer(4000);
    expect([etatDe(milieu), etatDe(bulle)]).toEqual([FIXE, FIXE]);
    expect({ ...dernierDe(toile!), pli: 0 }).toEqual({ ...Visage.NEUTRE, pli: 0 });
  });

  it("retiré, puis sorti de l'écran avant la fin de son geste, il rend l'image tout de suite", async () => {
    const v = montrer("bulle", "Lumo", { largeur: 32 });
    await pret();
    v.esprit.reagir("rire");
    v.retirer();
    await page.passer(UNE_IMAGE);
    expect(etatDe(v)).toEqual(DESSINE);
    v.img.visible = false;
    await page.passer(UNE_IMAGE);
    expect(etatDe(v)).toEqual(FIXE);
  });

  it("la réponse reprend le mouvement de la bulle qui écrivait, sans repasser par l'image fixe", async () => {
    const ecrit = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await pret();
    await page.passer(1000);
    const esprit = ecrit.esprit;
    const avant = dernierDe(ecrit.toile!);
    ecrit.partir();
    const reponse = montrer("bulle", "Mimo", { largeur: 32 });
    // En développement, React retire et repose chaque effet qui arrive.
    reponse.reposer();
    await page.passer(UNE_IMAGE);
    expect(etatDe(reponse)).toEqual(DESSINE);
    expect(reponse.esprit).toBe(esprit);
    expect(esprit.jouer).toHaveBeenCalledExactlyOnceWith("repond");
    expect(Math.abs(dernierDe(reponse.toile!).regardY - avant.regardY)).toBeLessThan(0.62);
    await page.passer(2000);
    expect(vivants()).toEqual(["bulle"]);
    await page.passer(500);
    expect(vivants()).toEqual([]);
  });

  it("ne répond ni en s'écrivant à la suite, ni une fois l'instant passé, ni à la place d'un autre, ni tant qu'il écrit encore", async () => {
    const premiere = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await pret();
    premiere.partir();
    const deuxieme = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await page.passer(100);
    expect(deuxieme.esprit.jouer).not.toHaveBeenCalled();
    deuxieme.partir();
    await page.passer(100);
    const plusTard = montrer("bulle", "Mimo", { largeur: 32 });
    await page.passer(100);
    expect(plusTard.esprit.jouer).not.toHaveBeenCalled();
    // La conversation d'un autre agent s'ouvre pendant que celui-ci écrit.
    const troisieme = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await page.passer(100);
    troisieme.partir();
    const autre = montrer("bulle", "Kumo", { largeur: 32 });
    await page.passer(100);
    expect(autre.esprit.jouer).not.toHaveBeenCalled();
    // Il écrit toujours, seulement reposé dans le même rendu.
    const quatrieme = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await page.passer(100);
    quatrieme.retirer();
    const voisine = montrer("bulle", "Mimo", { largeur: 32 });
    quatrieme.reposer("pense");
    await page.passer(100);
    expect(voisine.esprit.jouer).not.toHaveBeenCalled();
    expect(quatrieme.esprit.humeur).toBe("pense");
  });

  it("un envoi refusé rend sa place à la bulle d'avant, qui ne répond pas", async () => {
    const avant = montrer("bulle", "Mimo", { largeur: 32 });
    await pret();
    avant.retirer();
    const ecrit = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense" });
    await page.passer(1000);
    ecrit.partir();
    avant.reposer();
    await page.passer(100);
    expect(etatDe(avant)).toEqual(DESSINE);
    expect(avant.esprit.jouer).not.toHaveBeenCalled();
    expect(vivants()).toEqual([]);
  });

  it("la pause ferme les yeux et arrête tout ; la reprise les rouvre, sans rien recommencer", async () => {
    const v = montrer("barre", "Tilo");
    await pret();
    const { toile, esprit } = v;
    v.reposer("dort");
    await page.passer(3000);
    expect(dernierDe(toile!)).toMatchObject({ ouvG: 0, ouvD: 0 });
    const images = page.demandees;
    await page.passer(60_000);
    expect([page.demandees - images, page.demandes.size, vi.getTimerCount()]).toEqual([0, 0, 0]);
    v.reposer();
    await page.passer(1500);
    expect([v.toile, v.esprit]).toEqual([toile, esprit]);
    expect(dernierDe(toile!)).toMatchObject({ ouvG: 1, ouvD: 1 });
    // Mis en pause pendant qu'il écrivait : à la reprise, il n'écrit plus.
    v.reposer("pense");
    v.reposer("dort");
    v.reposer();
    await page.passer(100);
    expect(vivants()).toEqual([]);
  });

  it("trouvé en pause, a les yeux fermés dès son premier dessin ; mis en pause sous nos yeux, il part de l'image et les ferme", async () => {
    const yeux = (v: Vue) => dessins.filter((d) => d.toile === v.toile).map((d) => d.etat.ouvG);
    const trouve = montrer("barre", "Tilo", { humeur: "dort" });
    await pret();
    expect(yeux(trouve)[0]).toBe(0);
    const vu = montrer("bulle", "Tilo", { largeur: 32, humeur: "dort", eveille: true });
    await page.passer(1500);
    const suite = yeux(vu);
    expect([suite[0], suite.at(-1)]).toEqual([1, 0]);
    // Jamais plus d'un cinquième de l'œil d'une image à la suivante.
    expect(Math.max(...suite.slice(1).map((o, i) => suite[i] - o))).toBeLessThan(0.2);
  });

  it("mis en pause depuis les Réglages, ouverts par-dessus la conversation, il ferme les yeux sans attendre leur fermeture", async () => {
    const ecran = page.poser("MAIN");
    const derniere = montrer("bulle", "Tilo", { largeur: 32, dans: ecran });
    await pret();
    ecran.setAttribute("inert", "");
    derniere.reposer("dort");
    const davant = montrer("bulle", "Tilo", { largeur: 32, humeur: "dort", eveille: true, dans: ecran });
    await page.passer(1500);
    for (const { toile } of [derniere, davant]) expect(toile && dernierDe(toile)).toMatchObject({ ouvG: 0, ouvD: 0 });
    davant.retirer();
    await page.passer(1500);
    expect(etatDe(davant)).toEqual(FIXE);
  });

  it("au repos, aucune image n'est demandée ; sans personne qui vit, un visage cligne de temps en temps", async () => {
    for (const nom of ["Nilo", "Mimo", "Lumo"] as const) montrer("barre", nom);
    const tete = montrer("fiche-tete", "Brio");
    await pret();
    const images = page.demandees;
    let repos = 0;
    for (let i = 0; i < 600; i++) {
      await page.passer(100);
      if (!page.demandes.size) repos++;
    }
    expect(repos).toBeGreaterThan(450);
    const parVisage = vues.map((v) => vi.mocked(v.esprit.clignoter).mock.calls.length);
    expect(Math.max(...parVisage)).toBeGreaterThan(0);
    expect(page.demandees - images).toBeLessThan(900);
    // Celui du haut d'une fiche ne cligne pas à son tour : le grand visage est juste en dessous.
    expect(dessins.filter((d) => d.toile === tete.toile).length).toBe(1);
  });

  it("personne depuis vingt-cinq secondes : le visage bouge moins, jusqu'au premier geste", async () => {
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    await pret();
    await page.passer(20_000);
    expect(v.esprit.lent).toBe(false);
    await page.passer(20_000);
    expect(v.esprit.lent).toBe(true);
    page.fenetre.emettre("pointermove", pointeur(v, 0, 0));
    await page.passer(50);
    expect(v.esprit.lent).toBe(false);
  });

  it("reposée dans l'instant de son retrait, l'image garde son dessin ; sous un autre nom, il part tout de suite", async () => {
    const bouton = page.poser("BUTTON");
    const v = montrer("entete", "Kumo", { dans: bouton });
    await pret();
    const { toile, esprit } = v;
    v.reposer();
    await page.passer(100);
    expect([v.toile, v.esprit]).toEqual([toile, esprit]);
    v.reposer(undefined, "Brio");
    expect([toile!.parentElement, etatDe(v)]).toEqual([null, FIXE]);
    await page.passer(UNE_IMAGE);
    expect(etatDe(v)).toEqual(DESSINE);
    expect(dessins.at(-1)!.nom).toBe("Brio");
    expect(bouton.ecoutes.map((e) => e.type)).toEqual(["pointerenter", "pointerleave"]);
  });

  it("au retrait, plus rien ne reste ; la carte graphique est rendue quatre secondes plus tard", async () => {
    const v = montrer("milieu", "Ouma", { largeur: 120 });
    await pret();
    const { toile } = v;
    const boite = v.img.parentElement!;
    v.esprit.reagir("rire");
    v.partir();
    await Promise.resolve();
    expect([toile!.parentElement, toile!.width, v.img.style.visibility, boite.ecoutes.length]).toEqual([null, 0, "", 0]);
    // Il ne reste qu'une minuterie, celle de la carte graphique.
    expect([page.demandes.size, vi.getTimerCount()]).toEqual([0, 1]);
    await page.passer(3000);
    // Un autre écran arrive avant la fin du délai : la carte est gardée.
    const suivant = montrer("milieu", "Ouma", { largeur: 120 });
    await page.passer(6000);
    expect([fermetures, etatDe(suivant)]).toEqual([0, DESSINE]);
    suivant.partir();
    await page.passer(3900);
    expect(fermetures).toBe(0);
    await page.passer(200);
    expect(fermetures).toBe(1);
    expect([page.fenetre, page.document, page.racine, page.reduit].flatMap((c) => c.ecoutes)).toEqual([]);
    expect([page.tailles.size, page.vues.size, page.marques.size, page.demandes.size, vi.getTimerCount()]).toEqual([0, 0, 0, 0, 0]);
    // Le visage suivant repart, sans rien recharger.
    const apres = montrer("milieu", "Ouma", { largeur: 120 });
    await page.passer(100);
    expect([etatDe(apres), chargements]).toEqual([DESSINE, 1]);
  });

  it("cachée par un autre écran, l'image est rendue tout de suite", async () => {
    const v = montrer("bulle", "Nilo", { largeur: 32 });
    await pret();
    v.esprit.reagir("rire");
    v.img.largeur = 0;
    v.retirer();
    await Promise.resolve();
    expect(etatDe(v)).toEqual(FIXE);
  });

  it("dit bonjour une seule fois par place et par mascotte", async () => {
    const saluts = (v: Vue) => vi.mocked(v.esprit.jouer).mock.calls.filter(([s]) => s === "bonjour").length;
    const milieu = montrer("milieu", "Lumo", { largeur: 120 });
    await pret();
    await page.passer(350);
    expect(saluts(milieu)).toBe(0);
    await page.passer(100);
    expect(saluts(milieu)).toBe(1);
    milieu.partir();
    const encore = montrer("milieu", "Lumo", { largeur: 120 });
    await page.passer(1000);
    expect(saluts(encore)).toBe(0);
    const [autre, fiche] = [montrer("milieu", "Brio", { largeur: 120 }), montrer("fiche", "Lumo", { largeur: 128 })];
    await page.passer(1000);
    // Deux visages arrivent ensemble : le dernier seul salue.
    expect([saluts(encore), saluts(autre), saluts(fiche)]).toEqual([0, 0, 1]);
  });

  it("le bonjour attend que la mascotte soit prête, et se perd passé huit secondes", async () => {
    pretes = new Set();
    const v = montrer("milieu", "Lumo", { largeur: 120 });
    await pret();
    await page.passer(3000);
    pretes.add("Lumo");
    await page.passer(100);
    expect(v.esprit.jouer).toHaveBeenCalledExactlyOnceWith("bonjour");
    const tard = montrer("milieu", "Brio", { largeur: 120 });
    await page.passer(8200);
    pretes.add("Brio");
    await page.passer(1000);
    expect(tard.esprit.jouer).not.toHaveBeenCalled();
  });

  it("parti avant son bonjour, il le dira en revenant", async () => {
    montrer("barre", "Nilo");
    const v = montrer("milieu", "Lumo", { largeur: 120 });
    await pret();
    v.partir();
    await page.passer(1000);
    const revenu = montrer("milieu", "Lumo", { largeur: 120 });
    await page.passer(1000);
    expect(revenu.esprit.jouer).toHaveBeenCalledExactlyOnceWith("bonjour");
  });

  it("endormi, ne dit pas bonjour ; il le dira une fois réveillé", async () => {
    const v = montrer("milieu", "Lumo", { largeur: 120, humeur: "dort" });
    await pret();
    await page.passer(1000);
    expect(v.esprit.jouer).not.toHaveBeenCalled();
    v.partir();
    const reveille = montrer("milieu", "Lumo", { largeur: 120 });
    await page.passer(1000);
    expect(reveille.esprit.jouer).toHaveBeenCalledExactlyOnceWith("bonjour");
  });

  it("sous une fenêtre ouverte par-dessus, personne ne vit ; tout reprend à sa fermeture", async () => {
    const ecran = page.poser("MAIN");
    montrer("milieu", "Nilo", { largeur: 120, dans: ecran });
    const bulle = montrer("bulle", "Mimo", { largeur: 32, humeur: "pense", dans: ecran });
    await pret();
    expect(vivants()).toEqual(["bulle"]);
    for (const [marque, valeur] of [["inert", ""], ["aria-hidden", "true"]]) {
      ecran.setAttribute(marque, valeur);
      await page.passer(3000);
      dessins = [];
      await page.passer(12_000);
      expect([vivants(), bulle.esprit.humeur, dessins.length, page.demandes.size]).toEqual([[], "neutre", 0, 0]);
      ecran.removeAttribute(marque);
      await page.passer(100);
      expect([vivants(), bulle.esprit.humeur]).toEqual([["bulle"], "pense"]);
    }
    ecran.setAttribute("inert", "");
    const dessous = montrer("entete", "Lumo", { dans: ecran });
    const dessus = montrer("fiche", "Brio", { largeur: 128 });
    await page.passer(100);
    expect([etatDe(dessous), etatDe(dessus), vivants()]).toEqual([FIXE, DESSINE, ["fiche"]]);
  });

  it("arrivé sous une fenêtre ouverte, un visage ne charge rien et garde l'image fixe jusqu'à sa fermeture", async () => {
    const ecran = page.poser("MAIN");
    ecran.setAttribute("inert", "");
    const v = montrer("milieu", "Nilo", { largeur: 120, dans: ecran });
    await pret();
    await page.passer(3000);
    expect([etatDe(v), chargements, page.demandes.size]).toEqual([FIXE, 0, 0]);
    ecran.removeAttribute("inert");
    await pret();
    expect([etatDe(v), chargements]).toEqual([DESSINE, 1]);
  });

  it("le thème : le clair l'éblouit, le sombre lui ouvre grand les yeux ; rien à l'arrivée ni pour celui de l'appareil", async () => {
    page.racine.setAttribute("data-theme-clone", "clair");
    const v = montrer("entete", "Nilo", { dans: page.poser("BUTTON") });
    await pret();
    v.img.parentElement!.parentElement!.emettre("pointerenter", pointeur(v, 18, 18));
    const jouer = vi.mocked(v.esprit.jouer);
    const clignoter = vi.mocked(v.esprit.clignoter);
    /** Ce qu'il joue quand le thème change, et s'il cligne. */
    const jouees = async (t: string) => {
      jouer.mockClear();
      clignoter.mockClear();
      page.racine.setAttribute("data-theme-clone", t);
      await page.passer(50);
      return [...jouer.mock.calls.map(([s]) => s), clignoter.mock.calls.length];
    };
    expect(await jouees("clair")).toEqual([0]);
    expect(await jouees("sombre")).toEqual(["nuit", 0]);
    expect(await jouees("systeme")).toEqual([0]);
    expect(await jouees("clair")).toEqual(["eblouit", 1]);
  });

  it("la saisie : celui qui vit regarde le curseur là où il est, sinon la dernière bulle ; celui qui écrit n'est pas dérangé", async () => {
    const champ = page.poser("TEXTAREA", 420);
    const precedente = montrer("bulle", "Nilo", { largeur: 32 });
    const bulle = montrer("bulle", "Mimo", { largeur: 32 });
    await pret();
    ecrire(champ, "Bonjour");
    await page.passer(100);
    expect([precedente.esprit.vif, bulle.esprit.vif]).toEqual([false, true]);
    // Dix points de marge et sept lettres, à mi-hauteur du champ.
    expect(pointRegarde(bulle)).toEqual([champ.gauche + 80, champ.haut + 210]);
    ecrire(champ, "Une ligne\nBonjour", 12);
    expect(pointRegarde(bulle)).toEqual([champ.gauche + 30, champ.haut + 210]);
    await page.passer(1800);
    expect(vivants()).toEqual([]);
    const milieu = montrer("milieu", "Lumo", { largeur: 120 });
    await page.passer(100);
    vi.mocked(bulle.esprit.regarder).mockClear();
    ecrire(champ, "Encore");
    expect(milieu.esprit.regarder).toHaveBeenCalledOnce();
    expect(bulle.esprit.regarder).not.toHaveBeenCalled();
    ecrire(page.poser("INPUT", 200), "Ailleurs");
    // Il lit : le pointeur ne le détourne pas tout de suite.
    page.fenetre.emettre("pointermove", pointeur(milieu, 0, 0));
    expect(milieu.esprit.regarder).toHaveBeenCalledOnce();
    await page.passer(1700);
    page.fenetre.emettre("pointermove", pointeur(milieu, 0, 0));
    expect(milieu.esprit.regarder).toHaveBeenCalledTimes(2);
    const pense = montrer("bulle", "Brio", { largeur: 32, humeur: "pense" });
    await page.passer(100);
    ecrire(champ, "Et puis");
    expect(pense.esprit.regarder).not.toHaveBeenCalled();
    expect(milieu.esprit.regarder).toHaveBeenCalledTimes(2);
  });

  it("à la reprise, une bulle d'avant rend l'image fixe sans lire ce qu'on écrit : la dernière s'en charge", async () => {
    const champ = page.poser("TEXTAREA", 420);
    const derniere = montrer("bulle", "Mimo", { largeur: 32 });
    await pret();
    // En pause, celle d'avant ferme les yeux aussi : elle est posée après la dernière.
    derniere.reposer("dort");
    const avant = montrer("bulle", "Mimo", { largeur: 32, humeur: "dort" });
    await page.passer(1000);
    derniere.reposer();
    avant.retirer();
    await page.passer(UNE_IMAGE);
    const { esprit } = avant;
    ecrire(champ, "Bonjour");
    expect(esprit.regarder).not.toHaveBeenCalled();
    expect(derniere.esprit.regarder).toHaveBeenCalledOnce();
    await page.passer(1000);
    expect([etatDe(avant), etatDe(derniere)]).toEqual([FIXE, DESSINE]);
  });

  it("dans la barre, il regarde la souris qui le survole, s'en détourne quand elle quitte le lien, et la saisie ne l'en détourne pas", async () => {
    const lien = page.poser("A");
    const barre = montrer("barre", "Nilo", { dans: lien });
    montrer("bulle", "Mimo", { largeur: 32 });
    await pret();
    lien.emettre("pointerenter", pointeur(barre, 30, 12));
    lien.emettre("pointerleave", pointeur(barre, 30, 40));
    await seDetourne(barre, 300);
    lien.emettre("pointerenter", pointeur(barre, 30, 12));
    ecrire(page.poser("TEXTAREA", 420), "Bonjour");
    expect(pointRegarde(barre)).toEqual([barre.img.gauche + 30, barre.img.haut + 12]);
  });

  it.each<[Place, number]>([["milieu", 120], ["bulle", 32]])("la souris laissée sur la barre, celui de la conversation (%s) lit quand même ce qu'on écrit, puis la barre reprend", async (place, largeur) => {
    const champ = page.poser("TEXTAREA", 420);
    const lien = page.poser("A");
    const barre = montrer("barre", "Nilo", { dans: lien });
    const lecteur = montrer(place, "Nilo", { largeur });
    await pret();
    lien.emettre("pointerenter", pointeur(barre, 30, 12));
    await page.passer(100);
    expect(vivants()).toEqual(["barre"]);
    for (const texte of ["B", "Bo", "Bon"]) {
      ecrire(champ, texte);
      await page.passer(200);
      expect(vivants()).toEqual([place]);
      expect(pointRegarde(lecteur)).toEqual([champ.gauche + 10 + 10 * texte.length, champ.haut + 210]);
    }
    expect(lecteur.esprit.oublier).not.toHaveBeenCalled();
    expect(barre.esprit.regarder).toHaveBeenCalledOnce();
    await page.passer(1700);
    expect(vivants()).toEqual(["barre"]);
  });

  it("on le touche : ce qui se dresse sur la tête, un œil, ou ailleurs ; seul le bouton principal compte", async () => {
    const v = montrer("fiche", "Nilo", { largeur: 100 });
    await pret();
    const toucher = vi.mocked(v.esprit.toucher);
    const boite = v.img.parentElement!;
    for (const [x, y] of [[70, 10], [36, 51], [50, 85]]) boite.emettre("pointerdown", pointeur(v, x, y));
    expect(toucher.mock.calls).toEqual([["tige", 1], ["oeil", -1], []]);
    for (const button of [1, 2]) boite.emettre("pointerdown", { ...pointeur(v, 50, 85), button });
    // L'image fixe, elle, ne réagit pas.
    page.reduire(true);
    boite.emettre("pointerdown", pointeur(v, 50, 85));
    expect(toucher).toHaveBeenCalledTimes(3);
  });

  it("l'onglet caché, plus rien n'est demandé ; au retour, chaque visage est redessiné une fois", async () => {
    const endormis = [montrer("barre", "Nilo", { humeur: "dort" }), montrer("barre", "Mimo", { humeur: "dort" })];
    const pense = montrer("bulle", "Kumo", { largeur: 32, humeur: "pense" });
    await pret();
    expect(page.demandes.size).toBe(1);
    page.cacher(true);
    expect([page.demandes.size, vi.getTimerCount()]).toEqual([0, 0]);
    pense.partir();
    dessins = [];
    await page.passer(5000);
    expect([dessins.length, page.demandes.size]).toEqual([0, 0]);
    page.cacher(false);
    await page.passer(500);
    expect(dessins.map((d) => d.toile)).toEqual(endormis.map((v) => v.toile));
    // Celui qui vit cligne en nous revoyant.
    const milieu = montrer("milieu", "Lumo", { largeur: 120 });
    await page.passer(100);
    page.cacher(true);
    page.cacher(false);
    expect(milieu.esprit.clignoter).toHaveBeenCalledOnce();
  });

  it("la fenêtre redimensionnée ne redessine rien ; un zoom ou un autre écran, si", async () => {
    const endormis = (["Nilo", "Mimo", "Lumo"] as const).map((nom) => montrer("barre", nom, { humeur: "dort" }));
    await pret();
    dessins = [];
    page.fenetre.emettre("resize");
    await page.passer(100);
    expect(dessins).toEqual([]);
    await zoomer(3);
    expect(dessins.map((d) => d.toile)).toEqual(endormis.map((v) => v.toile));
  });

  it("la carte graphique perdue puis rendue, chaque visage est redessiné", async () => {
    const v = montrer("barre", "Nilo", { humeur: "dort" });
    await pret();
    pretes.delete("Nilo");
    page.racine.emettre("pointerleave");
    dessins = [];
    await page.passer(300);
    expect([dessins.length, etatDe(v)]).toEqual([0, DESSINE]);
    pretes.add("Nilo");
    await page.passer(300);
    expect(dessins.length).toBe(1);
    // Un dessin refusé : l'image fixe reprend.
    refuse = true;
    await zoomer(3);
    expect(etatDe(v)).toEqual(FIXE);
  });

  it("une mascotte qui échoue garde l'image fixe, sans gêner les autres ; son prochain visage retente", async () => {
    pretes.delete("Nilo");
    const nilo = montrer("milieu", "Nilo", { largeur: 120 });
    const mimo = montrer("barre", "Mimo");
    await pret();
    ratees.add("Nilo");
    await page.passer(1000);
    expect([etatDe(nilo), etatDe(mimo)]).toEqual([FIXE, DESSINE]);
    pretes.add("Nilo");
    ajoutees = [];
    const encore = montrer("fiche", "Nilo", { largeur: 128 });
    await page.passer(100);
    expect(ajoutees).toEqual(["Nilo"]);
    expect([etatDe(encore), etatDe(nilo)]).toEqual([DESSINE, DESSINE]);
    // Perdue en route : l'image fixe reprend.
    ratees.add("Nilo");
    await zoomer(3);
    expect([etatDe(encore), etatDe(nilo)]).toEqual([FIXE, FIXE]);
  });

  it("hors ligne, l'image fixe reste ; le visage suivant retente", async () => {
    horsLigne = true;
    const v = montrer("milieu", "Nilo", { largeur: 120 });
    await pret();
    await page.passer(2000);
    expect([etatDe(v), page.demandes.size]).toEqual([FIXE, 0]);
    expect(chargements).toBe(1);
    horsLigne = false;
    montrer("barre", "Mimo");
    await pret();
    expect(vues.map(etatDe)).toEqual([DESSINE, DESSINE]);
  });
});

describe("le HTML", () => {
  const ZEPHI = '<img src="/zephi.webp" alt="" aria-hidden="true" width="192" height="192" draggable="false" class="block flex-none object-contain select-none size-9"/>';
  const AVATAR = '<img src="/api/clone/avatar" alt="" aria-hidden="true" draggable="false" class="block flex-none rounded-full bg-c-champ object-cover select-none size-9"/>';
  const IMPORTEE = '<img src="/api/clone/agents/7/image?v=3" alt="" aria-hidden="true" draggable="false" class="block flex-none rounded-full bg-c-champ object-cover select-none size-9"/>';
  const KUMO = { id: 7, premier: false, prenom: "Kumo", pause: false, archive: false, image: { mascotte: "Kumo" } } as AgentVu;

  /** Le HTML rendu par le serveur, sans la ligne que React ajoute pour charger l'image plus tôt. */
  const html = (x: ReactElement) => renderToStaticMarkup(x).replace(/^<link rel="preload"[^>]*>/, "");
  const composants = async () => ({ ...(await import("@/components/clone/mascotte")), ...(await import("@/components/clone/agents")) });

  it("sans place, est celui d'avant pour une mascotte, un avatar et une image importée", async () => {
    const { FournirProfil, VisageAgent, VisageClone } = await composants();
    expect(html(createElement(VisageClone, { className: "size-9" }))).toBe(ZEPHI);
    expect(html(createElement(VisageClone))).toBe(ZEPHI.replace("size-9", "size-8"));
    expect(html(createElement(FournirProfil, { value: { nom: "Nilo", mascotte: "Nilo", avatar: false } }, createElement(VisageClone, { className: "size-9" })))).toBe(ZEPHI.replace("zephi", "nilo"));
    expect(html(createElement(FournirProfil, { value: { nom: "Alix", mascotte: null, avatar: true } }, createElement(VisageClone, { className: "size-9" })))).toBe(AVATAR);
    expect(html(createElement(VisageAgent, { agent: KUMO, className: "size-9" }))).toBe(ZEPHI.replace("zephi", "kumo"));
    expect(html(createElement(VisageAgent, { agent: { ...KUMO, pause: true } }))).toBe(ZEPHI.replace("zephi", "kumo").replace("size-9", "size-10"));
    expect(html(createElement(VisageAgent, { agent: { ...KUMO, premier: true }, className: "size-9" }))).toBe(ZEPHI);
    expect(html(createElement(VisageAgent, { agent: { ...KUMO, image: { importee: true } } as AgentVu, className: "size-9", version: 3 }))).toBe(IMPORTEE);
  });

  it("à une place où un visage vit, met la même image dans une boîte à sa taille, que rien ne sélectionne ; un avatar et une image importée ne changent pas", async () => {
    const { FournirProfil, VisageAgent, VisageClone } = await composants();
    const boite = '<span data-visage="" class="relative block flex-none select-none size-9"><img src="/zephi.webp" alt="" aria-hidden="true" width="192" height="192" draggable="false" class="block size-full object-contain"/></span>';
    expect(html(createElement(VisageClone, { place: "barre", className: "size-9" }))).toBe(boite);
    expect(html(createElement(VisageAgent, { agent: KUMO, place: "fiche", className: "size-9" }))).toBe(boite.replace("zephi", "kumo"));
    expect(html(createElement(FournirProfil, { value: { nom: "Alix", mascotte: null, avatar: true } }, createElement(VisageClone, { place: "barre", className: "size-9" })))).toBe(AVATAR);
    expect(html(createElement(VisageAgent, { agent: { ...KUMO, image: { importee: true } } as AgentVu, place: "barre", humeur: "pense", className: "size-9", version: 3 }))).toBe(IMPORTEE);
  });

  it("toutes les bulles ont la même structure, qu'un visage y vive ou non", async () => {
    const { MessageClone } = await import("@/components/clone/fil");
    const bulle = (visage?: "vit" | "pense") => html(createElement(MessageClone, { visage }, "Bonjour"));
    expect(bulle()).toContain('<span data-visage="" class="relative block flex-none select-none mt-1.5 size-8">');
    expect([bulle("vit"), bulle("pense")]).toEqual([bulle(), bulle()]);
  });
});

describe("ce que les écrans disent d'un visage", () => {
  beforeEach(() => void vi.resetModules());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const m of ["react", "@/components/clone/visages/visage", "@/components/clone/visages/regie"]) vi.doUnmock(m);
  });
  const KUMO = { id: 7, premier: false, prenom: "Kumo", pause: false, archive: false, image: { mascotte: "Kumo" } } as AgentVu;
  /** De quoi lire ce que le visage reçoit d'un écran, sans le rendre. */
  const releve = () => {
    const recus: Vie[] = [];
    vi.doMock("@/components/clone/visages/visage", () => ({ VisageVivant: (p: Vie) => (recus.push(p), null) }));
    return (x: ReactElement): Vie => {
      renderToStaticMarkup(x);
      const { place, vit, humeur } = recus.pop()!;
      return { place, vit, humeur };
    };
  };

  it("seule vit la bulle à qui on le dit, et celle qui s'écrit pense ; pareil dans la conversation d'un agent", async () => {
    const recu = releve();
    const { CloneEcrit, Interlocuteur, MessageClone } = await import("@/components/clone/fil");
    for (const agent of [null, KUMO]) {
      const vie = (x: ReactElement) => recu(createElement(Interlocuteur, { value: agent }, x));
      expect(vie(createElement(MessageClone, null, "Bonjour"))).toEqual({ place: "bulle", vit: false });
      expect(vie(createElement(MessageClone, { visage: "vit" }, "Bonjour"))).toEqual({ place: "bulle", vit: true });
      expect(vie(createElement(CloneEcrit))).toEqual({ place: "bulle", vit: true, humeur: "pense" });
    }
  });

  it("il dort pendant la pause de son agent, celle du clone sans que l'écran la dise ; une humeur donnée passe avant", async () => {
    const recu = releve();
    const { FournirSommeil, VisageClone } = await import("@/components/clone/mascotte");
    const { VisageAgent } = await import("@/components/clone/agents");
    const humeur = (pause: boolean, x: ReactElement) => recu(createElement(FournirSommeil, { value: pause }, x)).humeur;
    expect(humeur(false, createElement(VisageClone, { place: "barre" }))).toBeUndefined();
    expect(humeur(true, createElement(VisageClone, { place: "barre" }))).toBe("dort");
    expect(humeur(true, createElement(VisageClone, { place: "bulle", humeur: "pense" }))).toBe("pense");
    expect(humeur(true, createElement(VisageAgent, { agent: { ...KUMO, premier: true }, place: "fiche" }))).toBe("dort");
    expect(humeur(true, createElement(VisageAgent, { agent: KUMO, place: "barre" }))).toBeUndefined();
    expect(humeur(false, createElement(VisageAgent, { agent: { ...KUMO, pause: true }, place: "barre" }))).toBe("dort");
    expect(humeur(false, createElement(VisageAgent, { agent: { ...KUMO, pause: true }, place: "bulle", humeur: "pense" }))).toBe("pense");
  });

  it("le sommeil du clone suit « En pause » de la barre", async () => {
    const { rendre, simuler } = await import("./react-simule");
    vi.doMock("react", async (vrai) => simuler(await vrai<object>()));
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("fetch", async () => Response.json(null));
    const { FournirAgents } = await import("@/components/clone/agents");
    const vue = () => rendre(FournirAgents, { children: null, avantFiche: () => {} }).props as { value: { direEtatClone: (e: string) => void }; children: ReactElement<{ value: boolean }> };
    expect(vue().children.props.value).toBe(false);
    for (const [etat, dort] of [["pause", true], ["marche", false], ["megga", true]] as const) {
      vue().value.direEtatClone(etat);
      expect(vue().children.props.value, etat).toBe(dort);
    }
  });

  it("une photo choisie : la mascotte reste jusqu'à ce que la photo soit prête, trois secondes au plus ; entre-temps, l'agent a pu être renommé ou supprimé", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { remettreReact, rendre, simuler } = await import("./react-simule");
    remettreReact();
    vi.doMock("react", async (vrai) => simuler(await vrai<object>()));
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    const photos: { src: string; arriver: () => void }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        decode = () => new Promise<void>((arriver) => photos.push({ src: this.src, arriver }));
      },
    );
    // La porte : elle garde un agent, et rend celui qu'on vient d'écrire.
    let garde: AgentVu[] = [KUMO];
    vi.stubGlobal("fetch", async (adresse: string, { method, body }: { method?: string; body?: string } = {}) => {
      if (method === "DELETE") garde = [];
      if (method !== "PUT") return Response.json(adresse.endsWith("/agents") ? garde : null);
      const { image, ...reste } = JSON.parse(body!) as { image?: { mascotte?: Mascotte } };
      garde = garde.map((a) => ({ ...a, ...reste, ...(image && { image: image.mascotte ? { mascotte: image.mascotte } : { importee: true } }) }));
      return Response.json(garde[0]);
    });
    const { FournirAgents } = await import("@/components/clone/agents");
    const vue = () => (rendre(FournirAgents, { children: null, avantFiche: () => {} }).props as { value: ReturnType<typeof useAgents> }).value;
    const vu = () => {
      const { agents, versions } = vue();
      return agents?.map(({ prenom, image }) => [prenom, image, versions[KUMO.id] ?? 0]);
    };
    /** Choisir une image, jusqu'à ce que la porte ait répondu. La photo, elle, n'est pas encore là. */
    const choisir = async (image: object) => {
      const fini = vue().modifier(KUMO.id, { image });
      await vi.advanceTimersByTimeAsync(0);
      return { fini };
    };
    const PHOTO = { type: "image/png", image: "" };
    vue();
    await vi.advanceTimersByTimeAsync(0);

    const premiere = await choisir(PHOTO);
    expect([photos.map((p) => p.src), vu()]).toEqual([["/api/clone/agents/7/image?v=1"], [["Kumo", { mascotte: "Kumo" }, 0]]]);
    await vue().modifier(KUMO.id, { prenom: "Kim" });
    photos[0].arriver();
    await premiere.fini;
    expect(vu()).toEqual([["Kim", { importee: true }, 1]]);

    // Une mascotte n'attend rien.
    await choisir({ mascotte: "Mimo" });
    expect([photos.length, vu()]).toEqual([1, [["Kim", { mascotte: "Mimo" }, 2]]]);

    // Une photo qui n'arrive pas.
    await choisir(PHOTO);
    await vi.advanceTimersByTimeAsync(2900);
    expect(vu()).toEqual([["Kim", { mascotte: "Mimo" }, 2]]);
    await vi.advanceTimersByTimeAsync(200);
    expect(vu()).toEqual([["Kim", { importee: true }, 3]]);

    // Supprimé pendant l'attente, il ne revient pas.
    const derniere = await choisir(PHOTO);
    await vue().supprimer(KUMO.id);
    photos[2].arriver();
    await derniere.fini;
    expect(vu()).toEqual([]);
  });

  /** Le composant rendu plusieurs fois de suite, comme le fait React : ce que chaque rendu demande à la régie avant l'affichage. */
  async function composant() {
    const img = {};
    const demandes: string[] = [];
    const refs: { current: unknown }[] = [];
    let rang = 0;
    let joue: { suivis: readonly unknown[]; defaire?: () => void } | undefined;
    vi.doMock("@/components/clone/visages/regie", () => ({
      poser: (i: object, { nom, place, humeur, eveille }: Parameters<typeof poserDeLaRegie>[1]) => {
        expect(i).toBe(img);
        demandes.push(["pose", nom, place, humeur === "dort" && eveille ? "s'endort" : (humeur ?? "au repos")].join(" "));
        return () => void demandes.push(`retire ${nom}`);
      },
    }));
    vi.doMock("react", async (vrai) => ({
      ...(await vrai<object>()),
      // La première référence est l'image ; chacune garde sa valeur d'un rendu à l'autre.
      useRef: (x: unknown) => (refs[rang] ??= { current: rang ? x : img }) && refs[rang++],
      // Celui-ci ne passe qu'une fois la page affichée.
      useEffect: () => {},
      useLayoutEffect: (effet: () => (() => void) | undefined, suivis: readonly unknown[]) => {
        const avant = joue;
        if (avant && suivis.every((x, i) => Object.is(x, avant.suivis[i]))) return;
        avant?.defaire?.();
        joue = { suivis, defaire: effet() };
      },
    }));
    const { VisageVivant } = await import("@/components/clone/visages/visage");
    return (vie: Partial<Vie & { nom: Mascotte }>) => {
      demandes.length = rang = 0;
      VisageVivant({ nom: "Nilo", place: "bulle", image: { src: "/nilo.webp", width: 192, height: 192 }, className: "size-8", ...vie });
      return [...demandes];
    };
  }

  it("le composant pose son image avant que la page ne s'affiche s'il vit, et la retire dès qu'il ne vit plus", async () => {
    const rendu = await composant();
    expect(rendu({ vit: false })).toEqual([]);
    expect(rendu({})).toEqual(["pose Nilo bulle au repos"]);
    // Rien n'a changé : son mouvement continue.
    expect(rendu({})).toEqual([]);
    expect(rendu({ vit: false })).toEqual(["retire Nilo"]);
  });

  it("le composant suit l'humeur, la place et le nom du visage", async () => {
    const rendu = await composant();
    rendu({});
    expect(rendu({ humeur: "pense" })).toEqual(["retire Nilo", "pose Nilo bulle pense"]);
    expect(rendu({ humeur: "pense", place: "fiche" })).toEqual(["retire Nilo", "pose Nilo fiche pense"]);
    expect(rendu({ humeur: "pense", place: "fiche", nom: "Mimo" })).toEqual(["retire Nilo", "pose Mimo fiche pense"]);
  });

  it("en pause, une bulle d'avant ferme les yeux aussi ; à la reprise, elle rend l'image fixe ; arrivée en pause, elle dort déjà", async () => {
    const rendu = await composant();
    rendu({ vit: false });
    expect(rendu({ vit: false, humeur: "dort" })).toEqual(["pose Nilo bulle s'endort"]);
    // La mascotte change pendant la pause : la nouvelle dort déjà.
    expect(rendu({ vit: false, humeur: "dort", nom: "Mimo" })).toEqual(["retire Nilo", "pose Mimo bulle dort"]);
    expect(rendu({ vit: false, nom: "Mimo" })).toEqual(["retire Mimo"]);
    vi.resetModules();
    expect((await composant())({ vit: false, humeur: "dort" })).toEqual(["pose Nilo bulle dort"]);
  });
});
