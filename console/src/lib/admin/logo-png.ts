// Le logo d'une entreprise, recadré dans le navigateur (onglet Identité, fenêtre Recadrer) : l'image couvre un rond de 280 px
// à 100 %, se déplace et s'agrandit jusqu'à 300 % ; Enregistrer garde exactement le carré vu, redessiné en PNG de 512 px, la
// transparence gardée. Un PNG trop lourd pour l'atelier (512 Ko, fiche.ts) repart plus petit. Les calculs sont purs, pour
// les essais ; seul pngDuCadre touche au canvas.

export const LOGO_COTE = 512;
/** Le côté du rond de la fenêtre Recadrer, à l'écran. */
export const RECADRE_VU = 280;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3;
/** Le plafond de l'atelier (atelier/fiche.py, LOGO_MAX_OCTETS), en base64. */
const MAX_BASE64 = Math.ceil((512 * 1024) / 3) * 4;

export const serre = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** L'échelle qui fait couvrir le rond à l'image (z = 1), et ce qui en dépasse de chaque côté au zoom z. */
export function marges(l: number, h: number, z: number, vu = RECADRE_VU): { s0: number; mx: number; my: number } {
  const s0 = vu / Math.max(1, Math.min(l, h));
  return { s0, mx: Math.max(0, (l * s0 * z - vu) / 2), my: Math.max(0, (h * s0 * z - vu) / 2) };
}

/** Un déplacement gardé dans ce que l'image peut couvrir : le rond ne montre jamais de vide. */
export function borne(l: number, h: number, z: number, x: number, y: number, vu = RECADRE_VU): { x: number; y: number } {
  const { mx, my } = marges(l, h, z, vu);
  return { x: serre(x, -mx, mx), y: serre(y, -my, my) };
}

/** Le carré de l'image que le rond montre : son coin (sx, sy) et son côté, en pixels de l'image. */
export function cadre(l: number, h: number, z: number, x: number, y: number, vu = RECADRE_VU): { sx: number; sy: number; cote: number } {
  const k = marges(l, h, z, vu).s0 * z; // des pixels du rond par pixel de l'image
  return { sx: l / 2 - (vu / 2 + x) / k, sy: h / 2 - (vu / 2 + y) / k, cote: vu / k };
}

/** Le carré vu, en PNG de 512 px (base64, sans l'en-tête data:) ; plus petit s'il dépasse le plafond de l'atelier. */
export function pngDuCadre(img: HTMLImageElement, z: number, x: number, y: number): string {
  const { sx, sy, cote } = cadre(img.naturalWidth, img.naturalHeight, z, x, y);
  let png = "";
  for (const taille of [LOGO_COTE, 384, 256]) {
    const toile = document.createElement("canvas");
    toile.width = taille;
    toile.height = taille;
    const ctx = toile.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, cote, cote, 0, 0, taille, taille);
    png = toile.toDataURL("image/png").slice("data:image/png;base64,".length);
    if (png.length <= MAX_BASE64) break;
  }
  return png;
}

/** Une image lue par le navigateur (un fichier choisi ou déposé, ou le logo enregistré) ; null si elle ne se lit pas. */
export function lireImage(source: File | string): Promise<{ url: string; img: HTMLImageElement } | null> {
  return new Promise((resoudre) => {
    if (typeof source !== "string" && !/^image\//.test(source.type || "")) return resoudre(null);
    const url = typeof source === "string" ? source : URL.createObjectURL(source);
    const liberer = () => typeof source !== "string" && URL.revokeObjectURL(url);
    const img = new Image();
    img.onload = () => (img.naturalWidth && img.naturalHeight ? resoudre({ url, img }) : (liberer(), resoudre(null)));
    img.onerror = () => {
      liberer();
      resoudre(null);
    };
    img.src = url;
  });
}
