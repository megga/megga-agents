import { vi } from "vitest";

// Une page sans navigateur, pour ce qui s'y pose sans React (components/clone/visages/regie.ts) : ses éléments, ses évènements,
// ses observateurs, et un écran qui affiche soixante images par seconde. ouvrirPage() la pose, vi.unstubAllGlobals() l'enlève.

const IMAGE = 1000 / 60;

/** Ce qui reçoit des évènements. */
export class Cible {
  ecoutes: { type: string; f: (e: object) => void }[] = [];
  addEventListener(type: string, f: (e: object) => void, { signal }: { signal?: AbortSignal } = {}): void {
    const ecoute = { type, f };
    this.ecoutes.push(ecoute);
    signal?.addEventListener("abort", () => (this.ecoutes = this.ecoutes.filter((e) => e !== ecoute)));
  }
  /** L'évènement arrive ici, avec ce qu'on y lit. */
  emettre(type: string, detail: object = {}): void {
    for (const e of this.ecoutes) if (e.type === type) e.f({ type, target: this, ...detail });
  }
}

/** Les sélecteurs que la régie emploie ; un autre fait échouer l'essai. */
const EST: Record<string, (e: Noeud) => boolean> = {
  "a,button": (e) => e.tagName === "A" || e.tagName === "BUTTON",
  '[inert],[aria-hidden="true"]': (e) => e.attributs.has("inert") || e.attributs.get("aria-hidden") === "true",
};

/** Un élément carré de la page. */
export class Noeud extends Cible {
  readonly tagName: string;
  largeur: number;
  /** Son coin en haut à gauche, dans l'écran. */
  gauche = 0;
  haut = 0;
  /** Dans la partie de l'écran qu'on voit. */
  visible = true;
  width = 0;
  height = 0;
  value = "";
  selectionEnd = 0;
  parentElement: Noeud | null = null;
  enfants: Noeud[] = [];
  readonly style = { visibility: "", cssText: "" };
  readonly attributs = new Map<string, string>();
  constructor(tagName: string, largeur = 0) {
    super();
    this.tagName = tagName;
    this.largeur = largeur;
  }
  append(e: Noeud): void {
    e.parentElement = this;
    this.enfants.push(e);
  }
  remove(): void {
    if (this.parentElement) this.parentElement.enfants = this.parentElement.enfants.filter((e) => e !== this);
    this.parentElement = null;
  }
  closest(selecteur: string): Noeud | null {
    return EST[selecteur](this) ? this : (this.parentElement?.closest(selecteur) ?? null);
  }
  get isConnected(): boolean {
    return this.tagName === "HTML" || !!this.parentElement?.isConnected;
  }
  get offsetWidth(): number {
    return this.isConnected ? this.largeur : 0;
  }
  getAttribute(nom: string): string | null {
    return this.attributs.get(nom) ?? null;
  }
  setAttribute(nom: string, valeur: string): void {
    this.attributs.set(nom, valeur);
    if (this.isConnected) page.marquer(nom);
  }
  removeAttribute(nom: string): void {
    this.attributs.delete(nom);
    if (this.isConnected) page.marquer(nom);
  }
  getBoundingClientRect() {
    return { left: this.gauche, top: this.haut, width: this.largeur, height: this.largeur };
  }
  /** Chaque lettre a dix points de large. */
  getContext() {
    return { canvas: this, font: "", measureText: (texte: string) => ({ width: 10 * texte.length }) };
  }
}

/** Un observateur de tailles ou de visibilité : il dit une fois par image ce qui a changé. */
type Observateur = { vus: Map<Noeud, unknown>; relire: () => void };

let page: Page;

class Page {
  readonly racine = new Noeud("HTML");
  readonly corps = new Noeud("BODY");
  readonly fenetre = new Cible();
  readonly document = Object.assign(new Cible(), { hidden: false, documentElement: this.racine, createElement: (nom: string) => new Noeud(nom.toUpperCase()) });
  readonly reduit = Object.assign(new Cible(), { matches: false });
  readonly tailles = new Set<Observateur>();
  readonly vues = new Set<Observateur>();
  readonly marques = new Map<object, { f: () => void; noms: string[] }>();
  /** Les images demandées au navigateur, pas encore affichées. */
  readonly demandes = new Map<number, (n: number) => void>();
  /** Combien d'images ont été demandées en tout. */
  demandees = 0;
  /** Combien d'éléments ont été posés. */
  poses = 0;

  constructor() {
    this.racine.append(this.corps);
  }
  /** Un élément de la page, à une place qui n'est qu'à lui : ce qui se mesure depuis le coin de l'écran tombe à côté. */
  poser(tagName: string, largeur = 0, dans: Noeud = this.corps): Noeud {
    const e = new Noeud(tagName, largeur);
    this.poses++;
    e.gauche = 70 * this.poses;
    e.haut = 45 * this.poses;
    dans.append(e);
    return e;
  }
  /** L'image d'un visage dans sa boîte, comme visage.tsx les rend : au même endroit, et l'image porte elle-même aria-hidden. */
  image(largeur: number, dans?: Noeud): Noeud {
    const boite = this.poser("SPAN", largeur, dans);
    const img = this.poser("IMG", largeur, boite);
    Object.assign(img, { gauche: boite.gauche, haut: boite.haut });
    img.attributs.set("aria-hidden", "true");
    return img;
  }
  marquer(nom: string): void {
    for (const { f, noms } of this.marques.values()) if (noms.includes(nom)) queueMicrotask(f);
  }
  /** Tant de millisecondes à l'écran : les minuteries, les images demandées, puis les tailles et ce qui est en vue. */
  async passer(ms: number, image = IMAGE): Promise<void> {
    for (let reste = ms; reste > 0; reste -= image) {
      vi.advanceTimersByTime(image);
      await tour();
      if (this.document.hidden) continue;
      const images = [...this.demandes.values()];
      this.demandes.clear();
      for (const f of images) f(performance.now());
      for (const o of [...this.tailles, ...this.vues]) o.relire();
      await tour();
    }
  }
  /** L'onglet passe en arrière-plan, ou revient. */
  cacher(oui: boolean): void {
    this.document.hidden = oui;
    this.document.emettre("visibilitychange");
  }
  reduire(oui: boolean): void {
    this.reduit.matches = oui;
    this.reduit.emettre("change");
  }
}
export type { Page };

/** Ce qui attendait la fin de l'instant. */
const tour = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

/** Un ResizeObserver ou un IntersectionObserver, selon ce qu'il lit d'un élément. */
const observateur = <T>(liste: Set<Observateur>, depart: T, lire: (e: Noeud) => T, dire: (v: T) => object) =>
  class implements Observateur {
    readonly vus = new Map<Noeud, T>();
    readonly f: (entrees: object[]) => void;
    constructor(f: (entrees: object[]) => void) {
      this.f = f;
      liste.add(this);
    }
    observe(e: Noeud) {
      this.vus.set(e, depart);
    }
    unobserve(e: Noeud) {
      this.vus.delete(e);
    }
    disconnect() {
      liste.delete(this);
    }
    relire() {
      const entrees: object[] = [];
      for (const [e, avant] of this.vus) {
        const v = lire(e);
        if (v === avant) continue;
        this.vus.set(e, v);
        entrees.push({ target: e, ...dire(v) });
      }
      if (entrees.length) this.f(entrees);
    }
  };

export function ouvrirPage(): Page {
  const p = (page = new Page());
  vi.stubGlobal("window", Object.assign(p.fenetre, { devicePixelRatio: 2, matchMedia: () => p.reduit }));
  vi.stubGlobal("document", p.document);
  vi.stubGlobal("requestAnimationFrame", (f: (n: number) => void) => {
    p.demandes.set(++p.demandees, f);
    return p.demandees;
  });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => void p.demandes.delete(n));
  vi.stubGlobal("getComputedStyle", () => ({ paddingLeft: "10px", fontWeight: "400", fontSize: "15px", fontFamily: "sans-serif" }));
  vi.stubGlobal("ResizeObserver", observateur(p.tailles, 0, (e) => e.offsetWidth, (width) => ({ contentRect: { width } })));
  vi.stubGlobal("IntersectionObserver", observateur<boolean | null>(p.vues, null, (e) => e.offsetWidth > 0 && e.visible, (isIntersecting) => ({ isIntersecting })));
  vi.stubGlobal(
    "MutationObserver",
    class {
      readonly f: () => void;
      constructor(f: () => void) {
        this.f = f;
      }
      observe(_e: Noeud, { attributeFilter }: { attributeFilter: string[] }) {
        p.marques.set(this, { f: this.f, noms: attributeFilter });
      }
      disconnect() {
        p.marques.delete(this);
      }
    },
  );
  return p;
}
