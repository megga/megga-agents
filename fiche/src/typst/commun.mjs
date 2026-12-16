// Ce que le compositeur Typst partage avec celui de pdfme (../pdf.js) sans charger pdfme : le nettoyage des textes, les
// textes attendus du contrôle avant envoi, l'erreur « fiche intenable », la reconnaissance des images. Recopié de
// ../pdf.js (16.12.2026, étape 0 du plan docs/superpowers/specs/2026-12-15-fiche-pdf-libre.md) pour que la mémoire
// mesurée par le banc soit celle de Typst seul ; test/typst.test.js vérifie que les deux rendent les mêmes textes
// attendus. Si Typst remplace pdfme, ce fichier devient le seul.

export const MOTS = {
  fr: { equipements: "Équipements et prestations", contact: "Votre contact", tel: "Tél." },
  en: { equipements: "Amenities", contact: "Your contact", tel: "Tel." },
};

// Les lettres arabes et leurs formes de présentation (FB50 à FDFF, FE70 à FEFC). Pas U+FEFF, l'espace sans chasse qui
// suit FEFC : un titre qui en porte une n'est pas de l'arabe (relecture du 16.12.2026).
export const EN_ARABE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
const INVISIBLES = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

/** Comme ../pdf.js : les caractères invisibles retirés, les blancs réduits à une espace. */
export const nettoyer = (t) => {
  const s = String(t ?? "").replace(INVISIBLES, "");
  return (EN_ARABE.test(s) ? s : s.replace(/[\u200c\u200d]/g, "")).replace(/[   \t\r\n\u2028\u2029]+/g, " ").trim();
};

export class FicheIntenable extends Error {
  constructor(constat, consigne) {
    super(`${constat} : ${consigne}`);
    this.constat = constat;
    this.consigne = consigne;
  }
}

export function typeImage(o) {
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "jpeg";
  if (o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47) return "png";
  return null;
}

/**
 * Une image dont la structure convient à Typst (premier tri, avant l'essai de décodage de pdf.mjs) : un JPEG doit avoir
 * une image en 8 bits (SOF0 à SOF2, largeur et hauteur non nulles) et des données (SOS) ; un PNG, son en-tête (IHDR),
 * des données (IDAT) et sa fin (IEND).
 */
export function imageLisible(o) {
  const genre = typeImage(o);
  if (genre === "png") {
    const s = Buffer.from(o.buffer, o.byteOffset, o.byteLength);
    return s.indexOf("IHDR") === 12 && s.indexOf("IDAT") > 0 && s.lastIndexOf("IEND") > 0 && s.readUInt32BE(16) > 0 && s.readUInt32BE(20) > 0;
  }
  if (genre !== "jpeg") return false;
  let i = 2;
  let image = false;
  while (i + 4 <= o.length) {
    if (o[i] !== 0xff) return false;
    const m = o[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const longueur = (o[i + 2] << 8) | o[i + 3];
    if (longueur < 2 || i + 2 + longueur > o.length) return false;
    // Le codage arithmétique (DAC, SOF9 à SOF15), le JPEG sans perte (SOF3) et hiérarchique (SOF5 à SOF7) : Typst ne les
    // décode pas (pdf-lib les recopie sans les lire).
    if (m === 0xcc || m === 0xc3 || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || m >= 0xcd && m <= 0xcf) return false;
    if (m >= 0xc0 && m <= 0xc2) {
      // Une précision de 12 bits : Typst ne la décode pas.
      if (o[i + 4] !== 8) return false;
      const h = (o[i + 5] << 8) | o[i + 6];
      const w = (o[i + 7] << 8) | o[i + 8];
      if (!h || !w) return false;
      image = true;
    }
    if (m === 0xda) return image && i + 2 + longueur < o.length;
    i += 2 + longueur;
  }
  return false;
}

// L'accroche ouvre le texte, sauf si la description commence déjà par elle.
export function texteCourant(fiche) {
  const blocs = Array.isArray(fiche.description) ? fiche.description : [];
  const accroche = nettoyer(fiche.accroche);
  const premier = typeof blocs[0] === "string" ? blocs[0] : "";
  return { accroche: accroche && !premier.startsWith(accroche.replace(/[.…]+$/, "")) ? accroche : "", blocs };
}

/** Les textes que le contrôle avant envoi cherche dans le PDF, dans l'ordre : les mêmes que ../pdf.js. */
export function textesAttendus(fiche, { marque }) {
  const capitales = (t) => nettoyer(t).toLocaleUpperCase(fiche.langue === "en" ? "en" : "fr");
  const mots = MOTS[fiche.langue === "en" ? "en" : "fr"];
  const a = [capitales(fiche.adresse), capitales(fiche.confidentiel), fiche.titre];
  for (const c of fiche.chiffres || []) a.push(`${capitales(c.libelle)} ${nettoyer(c.valeur)}`);
  a.push(fiche.prix);
  const { accroche, blocs } = texteCourant(fiche);
  if (accroche) a.push(accroche);
  for (const b of blocs) {
    if (typeof b === "string") a.push(b);
    else if (b[0] === "titre") a.push(b[1]);
    else if (b[0] === "liste") a.push(...b[1]);
  }
  for (const [l, v] of fiche.details || []) a.push(`${nettoyer(l)} ${nettoyer(v)}`);
  if ((fiche.equipements || []).map(nettoyer).some(Boolean)) a.push(capitales(mots.equipements), ...fiche.equipements);
  const c = fiche.contact;
  if (marque && c) a.push(capitales(mots.contact), c.nom, c.fonction, c.email, c.telephone && `${mots.tel} ${c.telephone}`, c.site);
  return a.map(nettoyer).filter(Boolean);
}

// La taille des textes d'une fiche (relecture du 16.12.2026). FLUX_MAX (pdf.mjs) compte les éléments, pas leur taille :
// 990 puces d'un mot de 300 lettres montaient Typst à 1,24 Go, un mot de 100 000 lettres à 487 Mo en 26 s. Le coût
// croît avec le nombre de caractères, et bien plus vite avec les mots qui ne tiennent pas dans leur colonne (fiche.typ
// les coupe lettre par lettre). Mesuré sur le Mac (16.12.2026), le service vide à 91 Mo : 40 000 caractères en mots de
// 60 « W », la lettre la plus large, montent à 248 Mo dans un paragraphe, 216 en 399 puces, 246 en 399 détails ; les
// 214 annonces du site en impriment 9 003 au plus (marbella-villa-sophia) et leur plus long mot a 25 lettres. Le contact
// (nom, adresse e-mail, adresse du site, tirée du nom de l'annonce) ne compte que dans le total : il vient du réglage de
// l'agence, pas du texte de la fiche. MOT_MAX monté de 60 à 200 le 16.12.2026 (décision de Julien : une adresse web
// longue ne doit pas faire refuser la fiche) : des mots de 200 « W » montent à 251 Mo au plus (193 détails, un
// paragraphe de 198 mots, 198 puces), sous les 265 Mo de 399 détails de 60 et 32 « W », qui reste le pire cas.
export const CARACTERES_MAX = 40000;
export const MOT_MAX = 200;

/**
 * La fiche refusée pour la taille de ses textes, comme FLUX_MAX : une FicheIntenable, ou null si elle tient dans
 * CARACTERES_MAX et MOT_MAX. Pour les deux moteurs (composer.mjs l'appelle avant de choisir).
 */
export function tropDeTexte(fiche, { marque }) {
  const total = textesAttendus(fiche, { marque }).reduce((n, t) => n + [...t].length, 0);
  if (total > CARACTERES_MAX) {
    return new FicheIntenable(`la fiche a trop de texte (${total} caractères, ${CARACTERES_MAX} au plus)`,
      "raccourcis la description ou les détails");
  }
  for (const t of textesAttendus(fiche, { marque: false })) {
    const mot = t.split(" ").find((m) => [...m].length > MOT_MAX);
    if (mot) {
      return new FicheIntenable(`un mot de la fiche a ${[...mot].length} caractères sans espace (« ${[...mot].slice(0, 30).join("")}… », ${MOT_MAX} au plus)`,
        "coupe-le ou retire-le");
    }
  }
  return null;
}
