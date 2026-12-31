import type { StaticImageData } from "next/image";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import brio from "./grille/brio-fixe.webp";
import kumo from "./grille/kumo-fixe.webp";
import lumo from "./grille/lumo-fixe.webp";
import mimo from "./grille/mimo-fixe.webp";
import nilo from "./grille/nilo-fixe.webp";
import ouma from "./grille/ouma-fixe.webp";
import tilo from "./grille/tilo-fixe.webp";
import zephi from "./grille/zephi-fixe.webp";

// Les mascottes de la grille « Choisissez votre clone », enregistrées d'avance par leur moteur, à la taille des vignettes : ni
// moteur ni carte graphique ici. Une séquence est un en-tête (JSON, sa longueur sur 4 octets), puis des images H.264, la couleur
// au-dessus de son masque de transparence ; le navigateur les décode (WebCodecs), et elles se peignent sur une toile ordinaire.
// L'image 0 est la pose de repos, celle de l'image fixe ; puis viennent la poitrine qui se remplit, les paupières, et le geste.

/** L'image fixe de chaque vignette : le repos, dessiné par le même moteur, dans le même cadre. */
export const FIXES: Record<Mascotte, StaticImageData> = { Nilo: nilo, Mimo: mimo, Lumo: lumo, Brio: brio, Kumo: kumo, Tilo: tilo, Ouma: ouma, Zephi: zephi };

const ADRESSES: Record<Mascotte, () => URL> = {
  Nilo: () => new URL("./grille/nilo.seq", import.meta.url),
  Mimo: () => new URL("./grille/mimo.seq", import.meta.url),
  Lumo: () => new URL("./grille/lumo.seq", import.meta.url),
  Brio: () => new URL("./grille/brio.seq", import.meta.url),
  Kumo: () => new URL("./grille/kumo.seq", import.meta.url),
  Tilo: () => new URL("./grille/tilo.seq", import.meta.url),
  Ouma: () => new URL("./grille/ouma.seq", import.meta.url),
  Zephi: () => new URL("./grille/zephi.seq", import.meta.url),
};

/** Gauche, haut, largeur et hauteur, en pixels de la vignette ; toujours pairs. */
export type Boite = readonly [number, number, number, number];
/** Des images qui se suivent, de la `de`-ième à la `n`-ième d'après, et le seul rectangle qu'elles changent. */
export type Partie = { de: number; n: number; boite: Boite };
export type Entete = {
  /** Le côté de la vignette, en pixels. */
  cote: number;
  /** Le poids de chaque image, dans l'ordre. */
  tailles: number[];
  souffle: Partie;
  clin: Partie;
  geste: Partie;
  /** Les images du geste, comptées depuis le repos (0) : jusqu'où il va dans la vague d'ouverture, et celle d'où part le retour. */
  pic: number;
  tour: number;
  /** La durée du retour, en secondes. */
  retour: number;
  /** Le chemin parcouru du repos à chaque image, jusqu'à `tour`, de 0 à 1000. */
  chemin: number[];
  /** Après `tour` (des mains qui battent), l'image du chemin la plus proche de chacune. */
  pont: number[];
};
export type Sequence = Entete & { flux: Uint8Array<ArrayBuffer> };

/** Gardées d'un passage à l'autre sur cet écran : 90 Ko chacune. */
const venues = new Map<Mascotte, Sequence>();

export async function charger(m: Mascotte, signal: AbortSignal): Promise<Sequence> {
  const deja = venues.get(m);
  if (deja) return deja;
  const r = await fetch(ADRESSES[m](), { signal, priority: "low" });
  if (!r.ok) throw new Error(`${m} : ${r.status}`);
  const octets = await r.arrayBuffer();
  const long = new DataView(octets).getUint32(0, true);
  const entete = JSON.parse(new TextDecoder().decode(new Uint8Array(octets, 4, long))) as Entete;
  const s = { ...entete, flux: new Uint8Array(octets, 4 + long) };
  venues.set(m, s);
  return s;
}

/** H.264 High, niveau 3 : ce que les navigateurs savent lire partout où WebCodecs existe. Décodée par le processeur : à cette
 * taille c'est l'affaire de quelques millisecondes, et la carte graphique reste à la grande mascotte. */
const CODEC = { codec: "avc1.64001e", optimizeForLatency: true, hardwareAcceleration: "prefer-software" } as const;
const PAS = 16_667;

export async function saitLire(): Promise<boolean> {
  if (typeof VideoDecoder === "undefined") return false;
  try {
    return !!(await VideoDecoder.isConfigSupported(CODEC)).supported;
  } catch {
    return false;
  }
}

/** Une image ouverte, telle que la vidéo la donne, dans son seul rectangle : la clarté, le masque, puis les couleurs deux fois
 * moins fines ; deux octets et demi par point. */
export type Image = Uint8Array<ArrayBuffer>;
/** Une image de geste ; elles se rendent et resservent, sans quoi chaque geste laisserait 15 Mo à ramasser. */
export const PLACE = 128 * 1024;
const libres: Image[] = [];
const tampons: Image[] = [];
export function rendre(images: Iterable<Image>): void {
  for (const i of images) if (i.length === PLACE) libres.push(i);
}
export function vider(garde = 0): void {
  liberer(libres.splice(garde));
  liberer(tampons.splice(0));
  if (!garde) void apres(async () => fermer());
}

/** Rendre leur mémoire tout de suite, là où le navigateur le permet : la vague laisse 40 Mo, que Safari ne ramasse pas tant que la page est calme. */
function liberer(images: Image[]) {
  for (const { buffer } of images) (buffer as ArrayBuffer & { transfer?: (taille: number) => ArrayBuffer }).transfer?.(0);
}

/** Un seul lecteur, qui sert à toutes : chacune attend son tour. */
let lecteur: VideoDecoder | null = null;
let sortie: { image: (v: VideoFrame) => void; rater: (e: unknown) => void } | null = null;
let file: Promise<unknown> = Promise.resolve();
function apres<T>(f: () => Promise<T>): Promise<T> {
  const r = file.then(f);
  file = r.catch(() => {});
  return r;
}
function fermer() {
  if (lecteur && lecteur.state !== "closed") lecteur.close();
  lecteur = null;
}
function preter(): VideoDecoder {
  if (lecteur?.state === "configured") return lecteur;
  lecteur = new VideoDecoder({ output: (v) => (sortie ? sortie.image(v) : v.close()), error: (e) => sortie?.rater(e) });
  lecteur.configure(CODEC);
  return lecteur;
}
const souffler = () => new Promise((r) => setTimeout(r, 0));

/**
 * Les images d'une séquence jusqu'à la `derniere`, dans le seul rectangle que `cadre` donne pour chacune ; aucune où il rend null.
 * Elles se lisent toutes depuis la première, qui seule se lit sans les autres : 100 images prennent quelques dizaines de ms.
 */
export function ouvrir(s: Sequence, derniere: number, cadre: (i: number) => Boite | null, signal: AbortSignal): Promise<Map<number, Image>> {
  return apres(() => lire(s, derniere, cadre, signal));
}
async function lire(s: Sequence, derniere: number, cadre: (i: number) => Boite | null, signal: AbortSignal): Promise<Map<number, Image>> {
  signal.throwIfAborted();
  const images = new Map<number, Image>();
  let enVol = 0;
  const recevoir = async (v: VideoFrame) => {
    enVol++;
    try {
      const i = Math.round(v.timestamp / PAS);
      const b = signal.aborted ? null : cadre(i);
      if (!b) return;
      const poids = v.allocationSize();
      const tampon = tampons.pop();
      const octets = tampon && tampon.length >= poids ? tampon : new Uint8Array(poids);
      const plans = await v.copyTo(octets);
      images.set(i, ranger(octets, plans, v, b, s.cote, i >= s.geste.de));
      tampons.push(octets);
    } finally {
      v.close();
      enVol--;
    }
  };
  try {
    await new Promise<void>((fini, rater) => {
      sortie = { image: (v) => void recevoir(v).catch(rater), rater };
      const tout = async () => {
        const d = preter();
        for (let i = 0, ici = 0; i <= derniere && !signal.aborted; ici += s.tailles[i++]) {
          // Quelques images en vol à la fois : cent d'un coup prendraient 20 Mo le temps de les ranger.
          while (d.decodeQueueSize + enVol > 8) await souffler();
          d.decode(new EncodedVideoChunk({ type: i ? "delta" : "key", timestamp: i * PAS, data: s.flux.subarray(ici, ici + s.tailles[i]) }));
        }
        await d.flush();
        while (enVol) await souffler();
      };
      tout().then(fini, rater);
    });
    signal.throwIfAborted();
  } catch (e) {
    if (!signal.aborted) fermer();
    rendre(images.values());
    // Arrêtée parce que la grille s'en va : la réserve a déjà été vidée, rien n'y revient.
    if (signal.aborted) vider();
    throw e;
  } finally {
    sortie = null;
  }
  return images;
}

/** Garder d'une image de la vidéo le rectangle utile, ramenée à la même forme quel que soit le navigateur. */
function ranger(o: Uint8Array, plans: PlaneLayout[], v: VideoFrame, [x0, y0, l, h]: Boite, cote: number, geste: boolean): Image {
  const separes = v.format === "I420";
  if (!separes && v.format !== "NV12") throw new Error(`format ${v.format}`);
  const [Y, B, R] = plans;
  const aire = l * h;
  const im = (geste && aire * 2.5 <= PLACE && (libres.pop() ?? new Uint8Array(PLACE))) || new Uint8Array(aire * 2.5);
  for (let j = 0; j < h; j++) {
    const y = Y.offset + (y0 + j) * Y.stride + x0;
    im.set(o.subarray(y, y + l), j * l);
    im.set(o.subarray(y + cote * Y.stride, y + cote * Y.stride + l), aire + j * l);
  }
  for (let j = 0, k = 2 * aire; j < h / 2; j++) {
    const b = B.offset + (y0 / 2 + j) * B.stride;
    if (!separes) {
      im.set(o.subarray(b + x0, b + x0 + l), k);
      k += l;
    } else for (let x = x0 / 2; x < (x0 + l) / 2; x++, k += 2) {
      im[k] = o[b + x];
      im[k + 1] = o[R.offset + (y0 / 2 + j) * R.stride + x];
    }
  }
  if (v.colorSpace.fullRange) resserrer(im, aire);
  return im;
}
/** Une vidéo rendue en pleine échelle (0 à 255) revient à l'échelle d'usage (16 à 235). */
function resserrer(im: Image, aire: number) {
  for (let i = 0; i < aire * 2.5; i++) im[i] = i < 2 * aire ? 16 + (im[i] * 219) / 255 : 128 + ((im[i] - 128) * 224) / 255;
}

let feuille: ImageData | null = null;
/** Peindre une image à sa place : le calcul des couleurs (BT.709) est ici, le même dans tous les navigateurs. */
export function peindre(ctx: CanvasRenderingContext2D, im: Image, [x0, y0, l, h]: Boite): void {
  if (!feuille || feuille.width !== l || feuille.height !== h) feuille = new ImageData(l, h);
  const p = feuille.data;
  const aire = l * h;
  for (let j = 0, i = 0, k = 0; j < h; j++) {
    const c = 2 * aire + (j >> 1) * l;
    for (let x = 0; x < l; x++, i++, k += 4) {
      const a = (im[aire + i] - 16) * 1.1644;
      if (a < 4) {
        p[k + 3] = 0;
        continue;
      }
      const u = im[c + (x & ~1)] - 128;
      const w = im[c + (x | 1)] - 128;
      const g = (im[i] - 16) * 1.1644;
      p[k] = g + 1.7927 * w;
      p[k + 1] = g - 0.2132 * u - 0.5329 * w;
      p[k + 2] = g + 2.1124 * u;
      p[k + 3] = a > 251 ? 255 : a;
    }
  }
  ctx.putImageData(feuille, x0, y0);
}
