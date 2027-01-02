// Des photos d'essai, bâties octet par octet : un JPEG avec ce qu'un téléphone y écrit (la position, l'appareil, une légende, une
// vignette cachée, un fichier collé après la fin), un PNG avec ses textes.

const enc = new TextEncoder();
const u16 = (n: number) => [n >> 8, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const signes = (t: string) => [...enc.encode(t)];
/** Un segment de JPEG : son marqueur, sa longueur, son corps. */
export const segment = (marqueur: number, corps: number[]) => [0xff, marqueur, ...u16(corps.length + 2), ...corps];

/** La position d'essai, telle que l'Exif l'écrit : 46° 31' 12'', 6° 38' 1''. */
export const POSITION = [46, 31, 12].flatMap((x) => [...u32(x), ...u32(1)]);
export const LONGITUDE = [6, 38, 1].flatMap((x) => [...u32(x), ...u32(1)]);

/** Un Exif complet : l'appareil, l'orientation et un répertoire de position. */
export function exif(orientation: number): number[] {
  const etiquette = (id: number, genre: number, nombre: number, valeur: number[]) => [...u16(id), ...u16(genre), ...u32(nombre), ...valeur];
  // L'en-tête (8), le premier répertoire (2 + 3 × 12 + 4 = 42), le nom de l'appareil (16), puis la position (2 + 4 × 12 + 4 = 54).
  const appareil = 50;
  const position = 66;
  const valeurs = position + 54;
  return [
    ...signes("Exif\0\0"), ...signes("MM"), 0, 42, ...u32(8),
    ...u16(3), ...etiquette(0x0110, 2, 16, u32(appareil)), ...etiquette(0x0112, 3, 1, [0, orientation, 0, 0]), ...etiquette(0x8825, 4, 1, u32(position)), ...u32(0),
    ...signes("APPAREIL-ESSAI-1"),
    ...u16(4), ...etiquette(1, 2, 2, [...signes("N"), 0, 0, 0]), ...etiquette(2, 5, 3, u32(valeurs)), ...etiquette(3, 2, 2, [...signes("E"), 0, 0, 0]), ...etiquette(4, 5, 3, u32(valeurs + 24)), ...u32(0),
    ...POSITION, ...LONGITUDE,
  ];
}

export const PROFIL = [...signes("ICC_PROFILE\0"), 1, 1, ...signes("profil-de-couleur-essai")];
export const TABLE = segment(0xdb, [0, ...Array.from({ length: 64 }, (_, i) => i + 1)]);
export const entete = (largeur: number, hauteur: number) => segment(0xc0, [8, ...u16(hauteur), ...u16(largeur), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
/** Un balayage : ses données portent un octet échappé et une reprise ; `marque` distingue deux photos. */
export const balayage = (marque = 7) => [...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]), 1, 2, 0xff, 0x00, 3, 0xff, 0xd0, marque, 9];

type Jpeg = { largeur?: number; hauteur?: number; orientation?: number; marque?: number; poids?: number };
/** Un JPEG de téléphone. `poids` : sa taille exacte, atteinte par les données de son balayage. */
export function jpeg({ largeur = 400, hauteur = 300, orientation = 1, marque = 7, poids }: Jpeg = {}): Uint8Array<ArrayBuffer> {
  const debut = [
    0xff, 0xd8, ...segment(0xe0, [...signes("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...segment(0xe1, exif(orientation)), ...segment(0xe1, signes("http://ns.adobe.com/xap/1.0/\0LEGENDE-ESSAI")),
    ...segment(0xe2, PROFIL), ...segment(0xe2, signes("MPF\0SECONDE-IMAGE")), ...segment(0xed, signes("Photoshop 3.0\0AUTEUR-ESSAI")), ...segment(0xfe, signes("COMMENTAIRE-ESSAI")),
    ...TABLE, ...entete(largeur, hauteur), ...balayage(marque),
  ];
  const fin = [0xff, 0xd9, ...signes("COLLE-APRES-LA-FIN")];
  const o = new Uint8Array(Math.max(poids ?? 0, debut.length + fin.length));
  o.set(debut);
  o.set(fin, o.length - fin.length);
  return o;
}
/** La petite image que fait le navigateur. */
export const vignetteJpeg = (largeur = 64, hauteur = 48) => jpeg({ largeur, hauteur, marque: 5 });

const TABLE_CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** Un bloc de PNG, avec sa somme. */
export function bloc(nom: string, corps: number[]): number[] {
  let c = 0xffffffff;
  for (const x of [...signes(nom), ...corps]) c = TABLE_CRC[(c ^ x) & 255] ^ (c >>> 8);
  return [...u32(corps.length), ...signes(nom), ...corps, ...u32((c ^ 0xffffffff) >>> 0)];
}
export const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const ihdr = (largeur: number, hauteur: number) => bloc("IHDR", [...u32(largeur), ...u32(hauteur), 8, 2, 0, 0, 0]);
export const png = (largeur = 400, hauteur = 300) =>
  Uint8Array.from([
    ...SIGNATURE_PNG, ...ihdr(largeur, hauteur), ...bloc("gAMA", u32(45455)), ...bloc("tEXt", signes("Author\0AUTEUR-ESSAI")), ...bloc("eXIf", exif(6).slice(6)), ...bloc("tIME", [7, 234, 12, 1, 1, 1, 1]),
    ...bloc("IDAT", [1, 2, 3]), ...bloc("IDAT", [4, 5]), ...bloc("IEND", []), ...signes("COLLE-APRES-LA-FIN"),
  ]);

/** `aiguille` se trouve-t-elle dans `o` ? */
export function contient(o: Uint8Array, aiguille: string | number[]): boolean {
  const a = typeof aiguille === "string" ? signes(aiguille) : aiguille;
  for (let i = 0; i + a.length <= o.length; i++) if (a.every((x, k) => o[i + k] === x)) return true;
  return false;
}
