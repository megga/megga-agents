import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mesures from "@/components/clone/visages/mesures.json";
import type { Mesures, Visage } from "@/components/clone/visages/moteur";
import { type Mascotte, MASCOTTES } from "@/lib/clone-premiers-pas";
import { Cible } from "./page-simulee";

// Le vrai moteur des visages (components/clone/visages/moteur.js) sur une carte graphique factice : quand une mascotte est prête,
// ce qui est copié dans le canevas d'un visage, et ce qui arrive quand la carte ou l'image manque. Le dessin lui-même, seule une
// vraie carte le montre.

type Moteur = typeof Visage;

/** La carte graphique que le navigateur donne : son nom, et celui que certains gardent caché ; rien, il n'en donne pas. */
let carte: Record<string, string> | null;
/** Les canevas qui ont reçu une carte, dans l'ordre. */
let cartes: Canevas[];
/** Les images demandées au réseau. */
let images: { src: string; arriver: () => void; manquer: () => void }[];
/** Ce que le visage a reçu à chaque copie : le dessin entier, un morceau à côté, ou du vide. */
let copies: string[];

/** Un canevas. Sa carte graphique réussit tout ce qu'on lui demande, tant qu'elle n'est pas perdue. */
class Canevas extends Cible {
  width = 300;
  height = 150;
  perdue = false;
  /** Où est le dessin, compté du haut à gauche ; rien, le canevas est vide. */
  dessin: number[] | null = null;

  getContext(type: string): object | null {
    if (type === "2d") return { drawImage: () => {} };
    if (!carte) return null;
    const noms = carte;
    cartes.push(this);
    let zone: number[] = [];
    const extensions: Record<string, object> = {
      WEBGL_debug_renderer_info: { UNMASKED_RENDERER_WEBGL: "UNMASKED_RENDERER_WEBGL" },
      WEBGL_lose_context: { loseContext: () => this.perdre() },
    };
    const suivi: Record<string, (...x: never[]) => unknown> = {
      getParameter: (nom: string) => noms[nom],
      getExtension: (nom: string) => extensions[nom] ?? null,
      getProgramParameter: () => !this.perdue,
      isContextLost: () => this.perdue,
      // La carte compte du bas, le canevas du haut.
      viewport: (x: number, y: number, l: number, h: number) => void (zone = [x, this.height - y - h, l, h]),
      drawArrays: () => {
        if (!this.perdue) this.dessin = zone;
      },
    };
    // Une constante est son propre nom ; ce qui n'est pas suivi ne fait rien.
    return new Proxy(suivi, { get: (s, nom: string) => s[nom] ?? (/^[A-Z]/.test(nom) ? nom : () => ({})) });
  }
  /** La carte est perdue, son dessin avec. Le navigateur ne l'annonce que plus tard. */
  perdre(): void {
    this.perdue = true;
    this.dessin = null;
  }
  annoncer(): void {
    this.emettre("webglcontextlost", { preventDefault: () => {} });
  }
}

const ctx = {
  setTransform: () => {},
  clearRect: () => {},
  drawImage: ({ dessin }: Canevas, ...zone: number[]) => void copies.push(!dessin ? "vide" : dessin.join() === zone.slice(0, 4).join() ? "entier" : "à côté"),
} as unknown as CanvasRenderingContext2D;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  carte = { RENDERER: "ANGLE Metal Renderer" };
  cartes = [];
  images = [];
  copies = [];
  vi.stubGlobal("document", { createElement: () => new Canevas() });
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode() {
        return new Promise<void>((arriver, manquer) => images.push({ src: this.src, arriver, manquer }));
      }
    },
  );
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ajouter = (moteur: Moteur, nom: Mascotte) => moteur.ajouter(nom, (mesures as unknown as Record<Mascotte, Mesures>)[nom], `/${nom}.avif`);
const dessiner = (moteur: Moteur, nom: Mascotte = "Nilo", cote = 72) => moteur.dessiner(ctx, nom, moteur.NEUTRE, cote, 0.12);

/** Un moteur neuf, qui connaît ces mascottes. */
async function ouvrir(...noms: Mascotte[]): Promise<Moteur> {
  const moteur = (await import("@/components/clone/visages/moteur")).Visage;
  for (const nom of noms) ajouter(moteur, nom);
  return moteur;
}

/** Le même, une fois Nilo prêt et dessiné. */
async function ouvrirAvecNilo(): Promise<Moteur> {
  const moteur = await ouvrir("Nilo");
  moteur.prete("Nilo");
  images[0].arriver();
  await vi.advanceTimersByTimeAsync(0);
  expect([moteur.prete("Nilo"), dessiner(moteur)]).toEqual([true, true]);
  return moteur;
}

describe("le moteur des visages", () => {
  it.each(MASCOTTES)("%s : prêt une fois son image arrivée, il se dessine en entier ; rien avant", async (nom) => {
    const moteur = await ouvrir(nom);
    expect([moteur.prete(nom), moteur.prete(nom), dessiner(moteur, nom), moteur.echec(nom)]).toEqual([false, false, false, false]);
    expect(images.map((i) => i.src)).toEqual([`/${nom}.avif`]);
    images[0].arriver();
    await vi.advanceTimersByTimeAsync(0);
    expect(moteur.prete(nom)).toBe(true);
    // Le petit passe après le grand, sur la même carte.
    expect([dessiner(moteur, nom, 640), dessiner(moteur, nom, 72)]).toEqual([true, true]);
    expect(copies).toEqual(["entier", "entier"]);
  });

  it.each([
    ["ANGLE (SwiftShader Device (Subzero))"],
    ["llvmpipe (LLVM 15.0.7, 256 bits)"],
    ["ANGLE (Basic Render Driver Direct3D11)"],
    ["WebKit WebGL", "Software Renderer"],
  ])("une carte imitée par le processeur est refusée et rendue, l'image fixe reste : %s", async (nom, cache = "") => {
    carte = { RENDERER: nom, UNMASKED_RENDERER_WEBGL: cache };
    const moteur = await ouvrir("Nilo");
    expect([moteur.echec("Nilo"), moteur.prete("Nilo"), dessiner(moteur)]).toEqual([true, false, false]);
    expect([cartes.map((c) => c.perdue), images.length]).toEqual([[true], 0]);
  });

  it("une vraie carte au nom caché est gardée ; sans carte graphique, l'image fixe reste", async () => {
    carte = { RENDERER: "WebKit WebGL", UNMASKED_RENDERER_WEBGL: "GPU" };
    expect((await ouvrir("Nilo")).echec("Nilo")).toBe(false);
    vi.resetModules();
    carte = null;
    const moteur = await ouvrir("Nilo");
    expect([moteur.echec("Nilo"), moteur.prete("Nilo"), images.length]).toEqual([true, false, 0]);
  });

  it("la carte perdue, un canevas vide n'est jamais pris pour un dessin", async () => {
    const moteur = await ouvrirAvecNilo();
    cartes[0].perdre();
    // Rien n'est annoncé, et ce n'est pas un échec : une autre carte viendra.
    expect([dessiner(moteur), moteur.echec("Nilo")]).toEqual([false, false]);
    expect(copies).toEqual(["entier"]);
  });

  it("la carte perdue est remplacée : la mascotte se prépare de nouveau, sans redemander son image, et se dessine", async () => {
    const moteur = await ouvrirAvecNilo();
    cartes[0].perdre();
    cartes[0].annoncer();
    expect(moteur.prete("Nilo", false)).toBe(false);
    expect([moteur.prete("Nilo"), dessiner(moteur)]).toEqual([true, true]);
    expect([cartes.length, images.length, copies]).toEqual([2, 1, ["entier", "entier"]]);
  });

  it("la carte rendue est redemandée au visage suivant ; sa perte, annoncée après, ne coupe pas la nouvelle", async () => {
    const moteur = await ouvrirAvecNilo();
    moteur.fermer();
    expect(cartes[0].perdue).toBe(true);
    expect([moteur.prete("Nilo"), dessiner(moteur)]).toEqual([true, true]);
    cartes[0].annoncer();
    expect([dessiner(moteur), cartes.length, images.length]).toEqual([true, 2, 1]);
  });

  it("une image qui n'arrive pas compte pour un échec au bout de dix secondes, tout de suite si le réseau la refuse ; ajoutée de nouveau, la mascotte la redemande", async () => {
    const moteur = await ouvrir("Nilo", "Mimo");
    moteur.prete("Nilo");
    moteur.prete("Mimo");
    images[1].manquer();
    await vi.advanceTimersByTimeAsync(9900);
    expect([moteur.echec("Nilo"), moteur.echec("Mimo")]).toEqual([false, true]);
    await vi.advanceTimersByTimeAsync(200);
    expect(moteur.echec("Nilo")).toBe(true);
    ajouter(moteur, "Nilo");
    expect([moteur.echec("Nilo"), moteur.prete("Nilo")]).toEqual([false, false]);
    images[2].arriver();
    await vi.advanceTimersByTimeAsync(0);
    expect([moteur.prete("Nilo"), dessiner(moteur)]).toEqual([true, true]);
  });
});
