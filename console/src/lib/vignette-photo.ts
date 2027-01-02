import { BORNES_PHOTOS } from "./clone-photos";

// La petite image d'une photo, faite par le navigateur avant de la déposer : 640 points de côté au plus, en JPEG, 200 Ko au plus,
// à l'endroit (le navigateur lit l'orientation de l'appareil en la décodant). C'est elle que montrent le plateau, le message et
// la carte ; les photos entières, plusieurs dizaines de mégaoctets une fois dessinées, ne restent pas en mémoire.

/** Les côtés de la petite image : ceux de la photo ramenés à la borne, jamais agrandis, jamais moins d'un point. */
export function cotesVignette(largeur: number, hauteur: number, borne: number = BORNES_PHOTOS.coteVignette): { largeur: number; hauteur: number } {
  const k = Math.min(1, borne / Math.max(largeur, hauteur));
  return { largeur: Math.max(1, Math.round(largeur * k)), hauteur: Math.max(1, Math.round(hauteur * k)) };
}

const QUALITES = [0.82, 0.7, 0.55, 0.4];

const enJpeg = (c: HTMLCanvasElement, qualite: number) => new Promise<Blob | null>((fin) => c.toBlob(fin, "image/jpeg", qualite));

/** La petite image, ou null si la photo ne se lit pas. */
export async function petiteImage(photo: Blob): Promise<Blob | null> {
  const src = URL.createObjectURL(photo);
  const image = new Image();
  try {
    image.src = src;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) return null;
    for (let borne: number = BORNES_PHOTOS.coteVignette; borne >= 160; borne /= 2) {
      const { largeur, hauteur } = cotesVignette(image.naturalWidth, image.naturalHeight, borne);
      const toile = document.createElement("canvas");
      toile.width = largeur;
      toile.height = hauteur;
      const c = toile.getContext("2d");
      if (!c) return null;
      // Le fond d'une image transparente : le JPEG n'en a pas, il serait noir.
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, largeur, hauteur);
      c.imageSmoothingQuality = "high";
      c.drawImage(image, 0, 0, largeur, hauteur);
      for (const q of QUALITES) {
        const b = await enJpeg(toile, q);
        if (b && b.type === "image/jpeg" && b.size <= BORNES_PHOTOS.vignette) return b;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    image.src = "";
    URL.revokeObjectURL(src);
  }
}
