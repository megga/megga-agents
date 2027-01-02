// Une photo reçue, réduite à ce qui s'affiche : d'un JPEG, l'image, son profil de couleur et son orientation ; d'un PNG,
// l'image et ses couleurs. Le reste (la position, l'appareil, la date, les légendes, une vignette cachée, une seconde image) ne
// se recopie pas, et rien ne suit la fin de l'image.
//
// Les octets viennent du dehors et ne sont jamais crus : chaque longueur est tenue dans le fichier, chaque octet n'est lu qu'un
// nombre fixe de fois, le nombre de morceaux gardés est borné, et tout ce qui sort de la forme attendue est refusé. L'image
// n'est pas décodée : un JPEG bien formé dont les pixels sont abîmés passe.

/** Les types reçus, lus dans les octets, jamais dans ce que le navigateur déclare. */
export type TypePhoto = "image/jpeg" | "image/png";

export interface PhotoPropre {
  type: TypePhoto;
  octets: Uint8Array<ArrayBuffer>;
  /** Telles qu'on voit la photo : l'orientation appliquée. */
  largeur: number;
  hauteur: number;
}

/** Une photo que l'on ne sait pas lire sans deviner. */
export class PhotoIllisible extends Error {}

/** Les segments d'un JPEG au plus : une vraie photo en a quelques dizaines. */
const SEGMENTS_MAX = 4096;
/** Les blocs d'un PNG au plus : l'image y vient souvent par blocs de huit kilooctets. */
const BLOCS_MAX = 200_000;
/** Un profil de couleur au plus, tous ses segments ensemble. */
const PROFIL_MAX = 4 * 1024 * 1024;

const illisible = (pourquoi: string): never => {
  throw new PhotoIllisible(pourquoi);
};

const porte = (o: Uint8Array, debut: number, attendus: readonly number[]) => debut + attendus.length <= o.length && attendus.every((x, i) => o[debut + i] === x);
const signes = (t: string) => Array.from(t, (c) => c.charCodeAt(0));
const u16 = (o: Uint8Array, i: number) => (o[i] << 8) | o[i + 1];
const u32 = (o: Uint8Array, i: number) => ((o[i] << 24) | (o[i + 1] << 16) | (o[i + 2] << 8) | o[i + 3]) >>> 0;

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** Le type d'après les premiers octets ; null pour tout ce qui n'est ni un JPEG ni un PNG. */
export function typeDePhoto(o: Uint8Array): TypePhoto | null {
  if (porte(o, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  return porte(o, 0, SIGNATURE_PNG) ? "image/png" : null;
}

/** Des passages du fichier, [début, fin[ ; deux qui se touchent n'en font qu'un. */
type Passages = [number, number][];
function garder(l: Passages, a: number, b: number): void {
  const dernier = l[l.length - 1];
  if (dernier && dernier[1] === a) dernier[1] = b;
  else l.push([a, b]);
}

/** Un fichier neuf : des octets écrits ici et des passages du fichier reçu, dans l'ordre. */
function assembler(o: Uint8Array, l: (readonly number[] | Passages)[]): Uint8Array<ArrayBuffer> {
  const morceaux = l.flatMap((x) => (typeof x[0] === "number" ? [Uint8Array.from(x as readonly number[])] : (x as Passages).map(([a, b]) => o.subarray(a, b))));
  const r = new Uint8Array(morceaux.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of morceaux) {
    r.set(x, i);
    i += x.length;
  }
  return r;
}

// ---------- JPEG ----------

/** Les segments de l'image elle-même : les tables (quantification, Huffman, arithmétique) et l'intervalle de reprise. */
const TABLES = new Set([0xdb, 0xc4, 0xcc, 0xdd]);
/** Les en-têtes d'une image entière : séquentielle, séquentielle étendue, progressive, et les deux en arithmétique. */
const IMAGES = new Set([0xc0, 0xc1, 0xc2, 0xc9, 0xca]);
const PROFIL = signes("ICC_PROFILE\0");
const EXIF = signes("Exif\0\0");
const JFIF = signes("JFIF\0");
const ADOBE = signes("Adobe");

/**
 * L'orientation (1 à 8) d'un bloc Exif, lue dans son premier répertoire seulement : l'étiquette 0x0112, un entier court. 1 pour
 * un bloc que l'on ne sait pas lire : il n'est pas recopié, et l'image se montre comme elle est écrite.
 */
function orientationDe(b: Uint8Array): number {
  const petit = porte(b, 0, [0x49, 0x49, 0x2a, 0x00]);
  if (b.length < 8 || (!petit && !porte(b, 0, [0x4d, 0x4d, 0x00, 0x2a]))) return 1;
  const court = (i: number) => (petit ? b[i] | (b[i + 1] << 8) : u16(b, i));
  const long = (i: number) => (petit ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0 : u32(b, i));
  const ici = long(4);
  if (ici < 8 || ici + 2 > b.length) return 1;
  const n = court(ici);
  for (let k = 0, i = ici + 2; k < n && i + 12 <= b.length; k++, i += 12)
    if (court(i) === 0x0112) {
      const v = court(i + 8);
      return court(i + 2) === 3 && long(i + 4) === 1 && v >= 1 && v <= 8 ? v : 1;
    }
  return 1;
}

/** Un segment Exif neuf, avec l'orientation pour seule étiquette. */
const exifSeul = (orientation: number) => [
  0xff, 0xe1, 0x00, 0x22, ...EXIF,
  ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08],
  ...[0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00],
  ...[0x00, 0x00, 0x00, 0x00],
];
/** Un segment JFIF neuf : des pixels carrés, sans vignette. */
const JFIF_SEUL = [0xff, 0xe0, 0x00, 0x10, ...JFIF, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
/** Un segment Adobe neuf, avec la façon d'écrire les couleurs pour seule information. */
const adobeSeul = (couleurs: number) => [0xff, 0xee, 0x00, 0x0e, ...ADOBE, 0x00, 0x64, 0x00, 0x00, 0x00, 0x00, couleurs];

/** La fin des données d'un balayage : le prochain marqueur, hors d'un octet échappé (FF 00) et d'une reprise (FF D0 à FF D7). */
function finDuBalayage(o: Uint8Array, debut: number): number {
  for (let j = debut; ; ) {
    j = o.indexOf(0xff, j);
    if (j < 0 || j + 1 >= o.length) return illisible("coupée");
    const x = o[j + 1];
    if (x === 0xff) j += 1;
    else if (x === 0x00 || (x >= 0xd0 && x <= 0xd7)) j += 2;
    else return j;
  }
}

function lireJpeg(o: Uint8Array): Omit<PhotoPropre, "type"> {
  const profils: Passages = [];
  const image: Passages = [];
  let orientation = 0;
  let jfif = false;
  let couleurs: number | null = null;
  let poidsDuProfil = 0;
  let dims: { largeur: number; hauteur: number } | null = null;
  let balayages = 0;
  let i = 2;
  for (let n = 0; ; n++) {
    if (n >= SEGMENTS_MAX) illisible("trop de segments");
    if (o[i] !== 0xff) illisible("marqueur attendu");
    // Des octets de remplissage peuvent précéder un marqueur : le dernier FF est le sien.
    while (o[i] === 0xff) i++;
    if (i >= o.length) illisible("coupée");
    const marqueur = o[i];
    if (marqueur === 0xd9) break;
    const debut = i - 1;
    const fin = i + 1 + (i + 2 < o.length ? u16(o, i + 1) : 0);
    if (fin < i + 3 || fin > o.length) illisible("segment hors du fichier");
    const corps = o.subarray(i + 3, fin);
    i = fin;
    if (IMAGES.has(marqueur)) {
      if (dims || balayages) illisible("deux images");
      const plans = corps[5];
      if (corps.length !== 6 + 3 * plans || corps[0] !== 8 || (plans !== 1 && plans !== 3 && plans !== 4)) illisible("en-tête");
      dims = { hauteur: u16(corps, 1), largeur: u16(corps, 3) };
      if (!dims.hauteur || !dims.largeur) illisible("dimensions");
      garder(image, debut, fin);
    } else if (TABLES.has(marqueur)) garder(image, debut, fin);
    else if (marqueur === 0xda) {
      if (!dims) illisible("balayage sans en-tête");
      i = finDuBalayage(o, fin);
      balayages++;
      garder(image, debut, i);
    } else if (marqueur === 0xe0) jfif ||= porte(corps, 0, JFIF);
    else if (marqueur === 0xe1) {
      if (!orientation && porte(corps, 0, EXIF)) orientation = orientationDe(corps.subarray(EXIF.length));
    } else if (marqueur === 0xe2) {
      if (porte(corps, 0, PROFIL)) {
        poidsDuProfil += corps.length;
        if (poidsDuProfil > PROFIL_MAX) illisible("profil trop grand");
        garder(profils, debut, fin);
      }
    } else if (marqueur === 0xee) {
      // Sans ce segment, une image écrite en RVB ou en CMJN change de couleurs.
      if (couleurs === null && porte(corps, 0, ADOBE) && corps.length >= 12) couleurs = corps[11];
    } else if (marqueur < 0xe0 || (marqueur > 0xef && marqueur !== 0xfe)) illisible("marqueur inconnu");
  }
  if (!dims || !balayages) return illisible("aucune image");
  const octets = assembler(o, [
    [0xff, 0xd8],
    ...(jfif ? [JFIF_SEUL] : []),
    ...(orientation > 1 ? [exifSeul(orientation)] : []),
    ...(couleurs === null ? [] : [adobeSeul(couleurs)]),
    ...(profils.length ? [profils] : []),
    image,
    [0xff, 0xd9],
  ]);
  return orientation >= 5 ? { octets, largeur: dims.hauteur, hauteur: dims.largeur } : { octets, ...dims };
}

// ---------- PNG ----------

const nomDeBloc = (t: string) => u32(Uint8Array.from(signes(t)), 0);
const IHDR = nomDeBloc("IHDR");
const PLTE = nomDeBloc("PLTE");
const IDAT = nomDeBloc("IDAT");
const IEND = nomDeBloc("IEND");
/**
 * Ce qui dit les couleurs, à côté de l'image : la transparence, le profil, l'espace de couleurs, la plage dynamique. Chacun a les
 * longueurs que le format lui donne, et vient une fois au plus.
 */
const COULEURS: ReadonlyMap<number, readonly [min: number, max: number]> = new Map(
  ([["tRNS", 0, 256], ["gAMA", 4, 4], ["cHRM", 32, 32], ["sRGB", 1, 1], ["iCCP", 0, PROFIL_MAX], ["sBIT", 1, 4], ["cICP", 4, 4], ["mDCV", 24, 24], ["cLLI", 8, 8]] as const).map(([nom, min, max]) => [nomDeBloc(nom), [min, max]]),
);
/** Les profondeurs permises pour chaque façon d'écrire les couleurs. */
const PROFONDEURS: Readonly<Record<number, readonly number[]>> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

const TABLE_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(o: Uint8Array, a: number, b: number): number {
  let c = 0xffffffff;
  for (let i = a; i < b; i++) c = TABLE_CRC[(c ^ o[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function lirePng(o: Uint8Array): Omit<PhotoPropre, "type"> {
  const image: Passages = [];
  const couleurs = new Set<number>();
  let dims: { largeur: number; hauteur: number } | null = null;
  let palette = false;
  let type = 0;
  // Les blocs de l'image se suivent : 0, pas encore ; 1, en cours ; 2, finis.
  let pixels = 0;
  let i: number = SIGNATURE_PNG.length;
  for (let n = 0; ; n++) {
    if (n >= BLOCS_MAX) illisible("trop de blocs");
    if (i + 12 > o.length) illisible("coupée");
    const longueur = u32(o, i);
    const fin = i + 12 + longueur;
    if (fin > o.length) illisible("bloc hors du fichier");
    const nom = u32(o, i + 4);
    const corps = i + 8;
    if ((n === 0) !== (nom === IHDR)) illisible("en-tête");
    const connu = nom === IHDR || nom === PLTE || nom === IDAT || nom === IEND;
    // Un bloc inconnu dont le nom commence par une majuscule est nécessaire à l'image (le format PNG le dit ainsi).
    if (!connu && !(o[i + 4] & 0x20)) illisible("bloc inconnu");
    const bornes = COULEURS.get(nom);
    if (bornes) {
      if (longueur < bornes[0] || longueur > bornes[1] || couleurs.has(nom)) illisible("couleurs");
      couleurs.add(nom);
    }
    if (connu || bornes) {
      if (crc(o, i + 4, fin - 4) !== u32(o, fin - 4)) illisible("somme fausse");
      garder(image, i, fin);
    }
    if (pixels === 1 && nom !== IDAT) pixels = 2;
    if (nom === IHDR) {
      type = o[corps + 9];
      if (longueur !== 13 || !PROFONDEURS[type]?.includes(o[corps + 8]) || o[corps + 10] !== 0 || o[corps + 11] !== 0 || o[corps + 12] > 1) illisible("en-tête");
      dims = { largeur: u32(o, corps), hauteur: u32(o, corps + 4) };
      if (!dims.largeur || !dims.hauteur) illisible("dimensions");
    } else if (nom === PLTE) {
      if (palette || pixels || !longueur || longueur > 768 || longueur % 3) illisible("palette");
      palette = true;
    } else if (nom === IDAT) {
      if (pixels === 2) illisible("image en deux fois");
      pixels = 1;
    } else if (nom === IEND) {
      if (longueur || !pixels || (type === 3 && !palette)) illisible("aucune image");
      break;
    }
    i = fin;
  }
  return { octets: assembler(o, [[...SIGNATURE_PNG], image]), ...dims! };
}

/** Une photo réduite à ce qui s'affiche ; null pour un autre type, PhotoIllisible pour une photo abîmée ou douteuse. */
export function nettoyerPhoto(o: Uint8Array): PhotoPropre | null {
  const type = typeDePhoto(o);
  if (!type) return null;
  return { type, ...(type === "image/jpeg" ? lireJpeg(o) : lirePng(o)) };
}
