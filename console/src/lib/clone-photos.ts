// Les photos d'une annonce : chacune part seule dès qu'elle est jointe (POST /agents/:id/photos de la porte), le message ne
// porte que leurs identifiants, et la carte d'« À valider » les montre dans l'ordre où elles iront sur l'annonce. La console les
// borne avant de les envoyer, sans les lire ni les garder ; le moteur reste juge (le contrat : clone/commun/photos.ts). Des
// fonctions pures, sans React : les routes, les écrans et les essais les partagent.

import { CODES_PIECES, type CodePiece, extensionDe, texteDuRefus } from "./clone-pieces";
import { TC } from "./textes-clone";

/** Les bornes de la console, celles du moteur (BORNES_PHOTOS). Les tailles en octets, la petite image en points. */
export const BORNES_PHOTOS = {
  octets: 15_000_000,
  vignette: 200 * 1024,
  coteVignette: 640,
  nombre: 20,
  /** Le corps d'un dépôt au plus : la photo, sa petite image, et l'enveloppe du multipart. */
  corps: 15_000_000 + 200 * 1024 + 4 * 1024,
  /** Le côté d'une photo au plus, en points. */
  cote: 20_000,
} as const;

/** L'application par laquelle passe le système de l'agence (clone/commun/tables-applications.ts) : connectée, une image jointe est une photo d'annonce. */
export const SERVICE_AGENCE = "k-agence";

/** L'identifiant d'une photo tel que le moteur le donne ; null sinon. */
export const idPhoto = (v: unknown): string | null => (typeof v === "string" && /^ph[bcdfghjklmnpqrstvwxz]{24}$/.test(v) ? v : null);

/** Une photo telle que la porte la rend : jamais son nom, ni où elle a été prise. */
export type VuePhoto = { id: string; largeur: number; hauteur: number };

const cote = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= BORNES_PHOTOS.cote ? (v as number) : null);

export function photoDe(v: unknown): VuePhoto | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const id = idPhoto(o.id);
  const largeur = cote(o.largeur);
  const hauteur = cote(o.hauteur);
  return id && largeur && hauteur ? { id, largeur, hauteur } : null;
}

/** Les photos d'un message ou d'une carte, relues une à une ; une photo illisible ou en double est laissée de côté. */
export function photosDe(v: unknown): VuePhoto[] {
  if (!Array.isArray(v)) return [];
  const l: VuePhoto[] = [];
  for (const x of v.slice(0, BORNES_PHOTOS.nombre)) {
    const p = photoDe(x);
    if (p && !l.some((y) => y.id === p.id)) l.push(p);
  }
  return l;
}

/** Une liste d'identifiants reçue de l'écran : 1 à 20, aucun en double ; null dès que l'un ne va pas. */
export function idsPhotos(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.length || v.length > BORNES_PHOTOS.nombre) return null;
  const l = v.map(idPhoto);
  return l.every((x) => x !== null) && new Set(l).size === l.length ? (l as string[]) : null;
}

/** Le champ « photos » d'un message en JSON : vide s'il est absent, null s'il est mal fait. */
export const lirePhotos = (v: unknown): string[] | null => (v === undefined ? [] : idsPhotos(v));

/** Le même champ dans un formulaire : une fois au plus, la liste en JSON. */
export function lirePhotosDuFormulaire(l: readonly unknown[]): string[] | null {
  if (!l.length) return [];
  if (l.length > 1 || typeof l[0] !== "string" || l[0].length > 1000) return null;
  try {
    return idsPhotos(JSON.parse(l[0]));
  } catch {
    return null;
  }
}

export const adressePhoto = (id: string) => `/api/clone/photos/${id}`;
export const adresseVignette = (id: string) => `/api/clone/photos/${id}/vignette`;

const RAISONS = ["illisible", "type", "poids"] as const;
export type RaisonPhoto = (typeof RAISONS)[number];

/** Où en est l'envoi d'une proposition : ce qui est parti, sur combien ; refusée, la photo en cause et pourquoi. */
export type EnvoiPhotos = { etat: "en_route" | "refusee" | "coupee" | "ajoutees"; faites: number; total: number; photo?: string; raison?: RaisonPhoto };
/** Les photos d'une carte d'« À valider » ; `deja` : celles que l'annonce a déjà, null si le système de l'agence ne l'a pas dit. */
export type PhotosAValider = { reference: string; liste: VuePhoto[]; deja: number | null; envoi: EnvoiPhotos | null };

export function envoiDe(v: unknown): EnvoiPhotos | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const etat = (["en_route", "refusee", "coupee", "ajoutees"] as const).find((e) => e === o.etat);
  const total = Number.isSafeInteger(o.total) && (o.total as number) > 0 && (o.total as number) <= BORNES_PHOTOS.nombre ? (o.total as number) : null;
  if (!etat || total === null) return null;
  const faites = Number.isSafeInteger(o.faites) ? Math.min(total, Math.max(0, o.faites as number)) : 0;
  const photo = idPhoto(o.photo);
  const raison = RAISONS.find((r) => r === o.raison);
  return { etat, faites, total, ...(photo ? { photo } : {}), ...(raison ? { raison } : {}) };
}

/** Les photos d'une carte, relues ; undefined pour une carte d'une autre sorte. */
export function photosAValiderDe(v: unknown): PhotosAValider | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const liste = photosDe(o.liste);
  if (!liste.length) return undefined;
  return {
    reference: typeof o.reference === "string" ? o.reference.slice(0, 200) : "",
    liste,
    deja: Number.isSafeInteger(o.deja) && (o.deja as number) >= 0 ? (o.deja as number) : null,
    envoi: envoiDe(o.envoi),
  };
}

/** L'envoi est en route : rien ne se décide sur la carte tant qu'il dure. */
export const enRoute = (p: PhotosAValider | undefined) => p?.envoi?.etat === "en_route";

/**
 * La première photo sera-t-elle la couverture ? Seulement si l'annonce n'en a aucune : le système de l'agence met les nouvelles
 * à la suite. Sans réponse de sa part (null), rien n'est promis.
 */
export const aCouverture = (p: Pick<PhotosAValider, "deja">) => p.deja === 0;

/** Le mot d'un refus, tel qu'il s'écrit sur la photo ou sous la grille. */
export function motDeRaison(raison: RaisonPhoto | undefined): string {
  if (raison === "type") return TC.pieces.typeRefuse;
  if (raison === "poids") return texteDuRefusPhoto(CODES_PIECES.tropLourde);
  return TC.pieces.illisible;
}

/** Ces raisons ne tiennent pas sur une petite photo : elles s'écrivent sous la grille. */
export const raisonSousLaGrille = (raison: RaisonPhoto | undefined) => raison === "type" || raison === "poids";

/** Une photo déplacée au rang voulu (borné) ; la même liste si rien ne bouge. */
export function deplacer<T extends { id: string }>(l: readonly T[], id: string, vers: number): readonly T[] {
  const de = l.findIndex((p) => p.id === id);
  const a = Math.max(0, Math.min(l.length - 1, vers));
  if (de < 0 || de === a) return l;
  const s = [...l];
  const [p] = s.splice(de, 1);
  s.splice(a, 0, p);
  return s;
}

/** La liste sans une photo, et celle que l'on choisit à sa place : la suivante, sinon la dernière. Une seule photo reste toujours. */
export function retirer<T extends { id: string }>(l: readonly T[], id: string): { liste: readonly T[]; choisie: string } {
  const i = l.findIndex((p) => p.id === id);
  if (i < 0 || l.length < 2) return { liste: l, choisie: id };
  const liste = l.filter((p) => p.id !== id);
  return { liste, choisie: liste[Math.min(i, liste.length - 1)].id };
}

/** Le même ordre, photo pour photo. */
export const memeOrdre = (a: readonly { id: string }[], b: readonly { id: string }[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id);

/** Une image jointe, d'après son type ou son extension : elle prend la voie des photos quand le système de l'agence est connecté. */
export const estImage = (f: { name: string; type: string }) => f.type.startsWith("image/") || ["png", "jpg", "jpeg", "webp"].includes(extensionDe(f.name));

/** Le refus d'une photo avant tout envoi : son poids, puis son type (JPEG ou PNG) ; null si elle peut partir. */
export function refusDePhoto(f: { name: string; type: string; size: number }): CodePiece | null {
  if (f.size > BORNES_PHOTOS.octets) return CODES_PIECES.tropLourde;
  const type = f.type.split(";", 1)[0].trim().toLowerCase();
  if (!(type ? ["image/jpeg", "image/pjpeg", "image/png"].includes(type) : ["png", "jpg", "jpeg"].includes(extensionDe(f.name)))) return CODES_PIECES.type;
  return f.size > 0 ? null : CODES_PIECES.vide;
}

/**
 * L'attente avant de redéposer une photo après son échec numéro `n` (le premier : 0) : deux nouveaux essais après une panne
 * passagère, un troisième, une minute plus tard, quand la porte est occupée ; null quand elle ne repart plus d'elle-même.
 */
export function attenteDepot(n: number, statut: number): number | null {
  if (statut !== 0 && statut !== 429 && statut < 500) return null;
  return (statut === 429 ? [2000, 6000, 60_000] : [2000, 6000])[n] ?? null;
}

/** Les refus du plateau, photo par photo : le sien, ou le nombre atteint par celles d'avant. Une photo retirée fait de la place. */
export function codesDesPhotos(l: readonly { code: CodePiece | null }[]): (CodePiece | null)[] {
  let n = 0;
  return l.map((p) => p.code ?? (++n > BORNES_PHOTOS.nombre ? CODES_PIECES.nombre : null));
}

/** Le texte d'un refus sur le plateau : celui des pièces jointes, avec le poids et le nombre propres aux photos. */
export function texteDuRefusPhoto(code: CodePiece): string {
  if (code === CODES_PIECES.tropLourde) return TC.pieces.tropLourde(BORNES_PHOTOS.octets / 1_000_000);
  if (code === CODES_PIECES.nombre) return TC.pieces.documentsPleins;
  return texteDuRefus(code);
}

/** Le code que rend la route d'un message quand une de ses photos n'est plus là (déposée depuis plus de 24 heures). */
export const PHOTOS_PERDUES = "photos_perdues";

export type Cadre = { left: number; top: number; width: number; height: number };
/** La photo voisine dans la grille, d'après la place de chacune : la suivante ou la précédente, ou la plus proche au-dessus ou au-dessous. */
export function voisine(cadres: readonly Cadre[], i: number, touche: string): number {
  if (touche === "ArrowLeft") return Math.max(0, i - 1);
  if (touche === "ArrowRight") return Math.min(cadres.length - 1, i + 1);
  if (touche === "Home") return 0;
  if (touche === "End") return cadres.length - 1;
  const ici = cadres[i];
  const bas = touche === "ArrowDown";
  if (!ici || (!bas && touche !== "ArrowUp")) return i;
  let mieux = i;
  let ecart = Infinity;
  cadres.forEach((c, j) => {
    // Une rangée plus loin : rien de commun avec la hauteur de la photo de départ.
    if (bas ? c.top < ici.top + ici.height - 1 : c.top + c.height > ici.top + 1) return;
    // La rangée la plus proche d'abord, puis la photo la plus en face : la grande couverture l'est de toute sa largeur.
    const rangees = bas ? c.top - ici.top - ici.height : ici.top - c.top - c.height;
    const milieu = ici.left + ici.width / 2;
    const d = Math.abs(rangees) * 100 + Math.max(0, c.left - milieu, milieu - c.left - c.width) + Math.abs(c.left - ici.left) / 1000;
    if (d < ecart) {
      ecart = d;
      mieux = j;
    }
  });
  return mieux;
}

/** L'emplacement sous le pointeur ; -1 entre deux, ou hors de la grille. */
export const placeSous = (cadres: readonly Cadre[], x: number, y: number): number =>
  cadres.findIndex((c) => x >= c.left && x <= c.left + c.width && y >= c.top && y <= c.top + c.height);
