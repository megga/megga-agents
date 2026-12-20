// La fiche PDF d'une annonce, sur le modèle « Refonte design My Properties » des fiches de Grégory (A4), composée
// par un gabarit pdfme (10.12.2026) au lieu de coordonnées posées à la main avec pdf-lib :
//
//   page 1     la photo de couverture, l'adresse en petites capitales,
//              puis le titre, les chiffres clés (quatre par rangée au plus) et le prix
//   ensuite    l'accroche et la description, puis le tableau des détails
//              et les équipements sur trois colonnes
//   enfin      les photos, deux par page
//
// Deux versions : « marque » ajoute le logo sur la couverture, les coordonnées du courtier et la marque en pied de
// page ; « anonyme » n'a ni logo, ni nom d'agence, ni coordonnées, jusque dans les métadonnées.
//
// Rien ne se coupe : le texte s'allonge et pdfme le fait passer à la page suivante ; un titre, un équipement ou un
// détail long s'écrit sur plusieurs lignes. Ce qui ne peut pas tenir (une couverture trop chargée, un bloc plus
// haut qu'une page) lève une erreur qui le dit, et rien n'est composé. Un caractère qu'aucune police n'a prend sa
// forme simple (« ᵉ » devient « e ») ou est retiré.
//
// Trois documents pdfme, réunis à la fin : la couverture et les photos (sans marge, à fond perdu), et le texte, qui
// coule de page en page avec la même marge haute sur chaque page.
//
// `fiche` vient de la gestion du site (gestion/fiche.mjs) ou des éléments donnés sur WhatsApp ; `photos` sont les
// octets des images, la première faisant la couverture. JPEG et PNG seulement ; une autre image est ignorée.
import { generate } from "@pdfme/generator";
import { PDFDocument } from "@pdfme/pdf-lib";
import { image, rectangle, svg, text } from "@pdfme/schemas";
import { measureTextHeight } from "@pdfme/schemas/utils";
import * as fontkit from "fontkit";
import { readFileSync } from "node:fs";
import { ficheSansPrix } from "./sansprix.js";

// Les mesures en points, comme le modèle (pdf.js d'avant) ; pdfme compte en millimètres.
const MM = 25.4 / 72;
const mm = (pt) => pt * MM;
const W = 595.28;
const H = 841.89;
const M = 42;
// La ligne de base de la première ligne de texte d'une page, à 56 points du haut, sur chaque page ; le texte
// s'arrête à BAS points du bas.
const PREMIERE_LIGNE = 56;
const BAS = 76;
// La photo de couverture garde au moins cette hauteur : au-delà, la couverture est trop chargée.
const PHOTO_MIN = 240;

const NUIT = "#0c1836";
const TEXTE = "#3d3d48";
const FONCE = "#2a2a33";
const GRIS = "#8a8a96";
const FILET = "#e6e1da";
const BLANC = "#ffffff";
const NOIR = "#000000";

const MOTS = {
  fr: { equipements: "Équipements et prestations", contact: "Votre contact", tel: "Tél." },
  en: { equipements: "Amenities", contact: "Your contact", tel: "Tel." },
};

// L'écriture des titres, des chiffres, du prix et du contact : Instrument Serif, celle de l'application de gestion,
// choisie par Julien le 12.11.2026 pour son cachet, plus fine, donc composée plus grand, le prix en italique.
// Gambetta, la serif du site et des fiches d'origine de Grégory, reste disponible (serif: "gambetta"). Le texte
// courant est en Poppins.
const TYPO = {
  gambetta: { titre: 25, interligne: 30, chiffre: 19, prix: 16, intertitre: 13.5, contact: 15 },
  instrument: { titre: 31, interligne: 33, chiffre: 24, prix: 21, intertitre: 17, contact: 20 },
};

// Le repli pour l'arabe : Noto Sans Arabic (SIL Open Font License 1.1, polices/OFL-NotoSansArabic.txt), 142 Ko.
// Les polices du modèle n'ont pas l'arabe ; Noto Sans Arabic n'a pas l'alphabet latin.
const ARABE = readFileSync(new URL("./polices/NotoSansArabic-Regular.ttf", import.meta.url));
const EN_ARABE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const octetsDe = (b64) => Buffer.from(b64, "base64");

/** Le type d'une image d'après ses premiers octets. */
export function typeImage(o) {
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "jpeg";
  if (o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47) return "png";
  return null;
}

/**
 * Une erreur de composition : rien n'est composé. `constat` dit ce qui ne tient pas (le courtier peut le lire),
 * `consigne` ce que l'agent peut y faire ; le message les donne ensemble, pour l'agent.
 */
export class FicheIntenable extends Error {
  constructor(constat, consigne) {
    super(`${constat} : ${consigne}`);
    this.constat = constat;
    this.consigne = consigne;
  }
}

// Une espace insécable, fine, une tabulation, un retour à la ligne ou un séparateur de ligne ou de paragraphe
// (U+2028, U+2029) : une espace, comme avant. Les caractères invisibles d'un copier-coller (WhatsApp en laisse) sont
// retirés : espace sans chasse, marques, enchâssements et isolats de direction (WhatsApp entoure d'isolats un nom
// copié), joint de mots, opérateurs invisibles, indicateur d'ordre des octets. Les polices latines de la fiche ne
// les ont pas : un texte latin qui en portait un était refusé à tort. Les liants (ZWNJ, ZWJ) restent dans un texte
// arabe, dont ils règlent la forme des lettres (Noto Sans Arabic les a), et sont retirés ailleurs.
const INVISIBLES = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const nettoyer = (t) => {
  const s = String(t ?? "").replace(INVISIBLES, "");
  return (EN_ARABE.test(s) ? s : s.replace(/[\u200c\u200d]/g, "")).replace(/[   \t\r\n\u2028\u2029]+/g, " ").trim();
};

// Un bloc : des éléments posés ensemble, que la mise en page ne sépare jamais (une ligne des détails et son filet, une
// rangée d'équipements, les coordonnées). Chaque élément est rendu par le greffon pdfme de son type.
const RENDUS = { text: text.pdf, rectangle: rectangle.pdf, svg: svg.pdf, image: image.pdf };
const bloc = {
  pdf: async (arg) => {
    const { x, y } = arg.schema.position;
    for (const e of arg.schema.elements) {
      await RENDUS[e.type]({ ...arg, value: e.valeur ?? "", schema: { ...e, position: { x: x + e.position.x, y: y + e.position.y } } });
    }
  },
  ui: () => {},
  propPanel: { schema: {}, defaultSchema: { name: "", type: "bloc", position: { x: 0, y: 0 }, width: 10, height: 10, elements: [] } },
};
const GREFFONS = { text, image, rectangle, svg, bloc };

/**
 * Les textes que la fiche doit montrer, tirés des données (et non de la mise en page), dans l'ordre où la fiche les
 * pose : le contrôle avant envoi (packs/immobilier/fiche.py) les cherche l'un après l'autre dans le texte du PDF
 * produit, chacun après le précédent. Une case de la couverture et une ligne des détails s'y cherchent libellé et
 * valeur ensemble (« CHAMBRES 5 », « Lac 200 mètres ») : un texte court seul se trouverait presque toujours ailleurs.
 * `fiche` est déjà sans prix si la fiche l'est.
 */
export function textesAttendus(fiche, { marque, nomMarque = "" }) {
  const capitales = (t) => nettoyer(t).toLocaleUpperCase(fiche.langue === "en" ? "en" : "fr");
  const mots = MOTS[fiche.langue === "en" ? "en" : "fr"];
  const a = [capitales(fiche.adresse), capitales(fiche.confidentiel), fiche.titre];
  for (const c of fiche.chiffres || []) a.push(`${capitales(c.libelle)} ${nettoyer(c.valeur)}`);
  a.push(fiche.prix);
  const { accroche } = texteCourant(fiche);
  if (accroche) a.push(accroche);
  // Le texte, les détails et les équipements à leur place dans la description (ses marqueurs).
  for (const { bloc: b, marqueur } of ordreDuTexte(fiche)) {
    if (marqueur === "details") for (const [l, v] of fiche.details || []) a.push(`${nettoyer(l)} ${nettoyer(v)}`);
    else if (marqueur === "equipements") {
      if ((fiche.equipements || []).map(nettoyer).some(Boolean)) a.push(capitales(mots.equipements), ...fiche.equipements);
    } else if (marqueur) continue;
    else if (typeof b === "string") a.push(b);
    else if (b[0] === "titre") a.push(b[1]);
    else if (b[0] === "liste") a.push(...b[1]);
  }
  const c = fiche.contact;
  if (marque && c) a.push(capitales(mots.contact), c.nom, c.fonction, c.email, c.telephone && `${mots.tel} ${c.telephone}`, c.site);
  return a.map(nettoyer).filter(Boolean);
}

// Les marqueurs de la description (décision de Julien du 16.12.2026) : ["saut"], un saut de page à cet endroit ;
// ["details"] et ["equipements"], la place du tableau des détails et celle des équipements, une fois chacun au plus.
const MARQUEURS = ["saut", "details", "equipements"];

/**
 * Le texte de la fiche dans l'ordre où elle le pose, comme ordreDuTexte de typst/commun.mjs : chaque bloc de la
 * description ({ bloc, n }), les marqueurs ({ marqueur, n }), puis les détails et les équipements qu'aucun marqueur ne
 * place. Un bloc inconnu, ou un marqueur de place en double, est refusé (FicheIntenable).
 */
function ordreDuTexte(fiche) {
  const blocs = Array.isArray(fiche.description) ? fiche.description : [];
  const sortie = [];
  const places = new Set();
  for (const [n, x] of blocs.entries()) {
    if (typeof x === "string" || (Array.isArray(x) && (x[0] === "titre" || (x[0] === "liste" && Array.isArray(x[1]))))) {
      sortie.push({ bloc: x, n });
    } else if (Array.isArray(x) && x.length === 1 && MARQUEURS.includes(x[0])) {
      if (x[0] !== "saut" && places.has(x[0])) {
        throw new FicheIntenable(`la place ${x[0] === "details" ? "des détails" : "des équipements"} apparaît deux fois dans la description`,
          "garde une seule place");
      }
      places.add(x[0]);
      sortie.push({ marqueur: x[0], n });
    } else {
      throw new FicheIntenable("un bloc de la description est illisible",
        'un bloc est un texte, ["titre", texte], ["liste", [textes]], ["saut"], ["details"] ou ["equipements"]');
    }
  }
  for (const m of ["details", "equipements"]) if (!places.has(m)) sortie.push({ marqueur: m });
  return sortie;
}

// L'accroche ouvre le texte, sauf si la description commence déjà par elle.
function texteCourant(fiche) {
  const blocs = Array.isArray(fiche.description) ? fiche.description : [];
  const accroche = nettoyer(fiche.accroche);
  const premier = typeof blocs[0] === "string" ? blocs[0] : "";
  return { accroche: accroche && !premier.startsWith(accroche.replace(/[.…]+$/, "")) ? accroche : "", blocs };
}

/**
 * Les octets du PDF. `sansPrix` : aucun prix ni montant nulle part (sansprix.js), pour la fiche partenaire. `trace`,
 * facultatif, reçoit chaque texte posé (pour les tests). `bilan`, facultatif, reçoit le nombre de photos vraiment
 * posées (`bilan.photos` : une image illisible est sautée, et l'agent doit le savoir) et ce que le contrôle avant
 * envoi doit retrouver dans le PDF (`bilan.attendus`, `bilan.images`, `bilan.pieds`).
 */
export async function composerFiche(fiche, photos = [], { version = "marque", serif = "instrument", sansPrix = false, trace = null, bilan = null, ressources, marque: nomMarque = "" } = {}) {
  // Les polices et le logo du modèle de fiche du client (modeles/<modèle>/ressources.js), et le nom de sa marque.
  const { LOGO, POLICES } = ressources;
  if (sansPrix) fiche = ficheSansPrix(fiche);
  const instrument = serif !== "gambetta";
  const T = TYPO[instrument ? "instrument" : "gambetta"];
  const marque = version !== "anonyme";
  const langue = fiche.langue === "en" ? "en" : "fr";
  const mots = MOTS[langue];
  const capitales = (t) => nettoyer(t).toLocaleUpperCase(langue);

  // ── Les polices ───────────────────────────────────────────
  // Chaque texte prend la police voulue si elle a tous ses caractères, sinon la suivante de sa chaîne. Poppins et
  // Instrument Serif ont le latin étendu (« ł », « š », « ő ») ; Instrument Serif n'a pas « ² », que Gambetta a ;
  // l'arabe passe en Noto Sans Arabic.
  const donnees = {
    titre: octetsDe(instrument ? POLICES.instrument : POLICES.titre),
    prix: octetsDe(instrument ? POLICES.instrumentItalique : POLICES.titre),
    gambetta: octetsDe(POLICES.titre),
    texte: octetsDe(POLICES.texte),
    moyen: octetsDe(POLICES.texteMoyen),
    arabe: ARABE,
  };
  const kit = Object.fromEntries(Object.entries(donnees).map(([n, d]) => [n, fontkit.create(d)]));
  const font = Object.fromEntries(Object.entries(donnees).map(([n, d]) => [n, { data: d, fallback: n === "texte", subset: true }]));
  const CHAINES = {
    titre: ["titre", "gambetta", "texte", "arabe"],
    prix: ["prix", "titre", "gambetta", "texte", "arabe"],
    texte: ["texte", "gambetta", "arabe"],
    moyen: ["moyen", "gambetta", "arabe"],
  };
  const police = (t, voulue) => {
    const car = [...new Set(t)].filter((c) => c !== " ");
    const trouvee = CHAINES[voulue].find((n) => car.every((c) => kit[n].hasGlyphForCodePoint(c.codePointAt(0))));
    if (trouvee) return trouvee;
    const sans = car.filter((c) => !CHAINES[voulue].some((n) => kit[n].hasGlyphForCodePoint(c.codePointAt(0))));
    if (sans.length) throw new FicheIntenable(`« ${sans.join(" ")} » ne s'imprime avec aucune police de la fiche (dans « ${t.slice(0, 60)} »)`, "retire-le ou remplace-le");
    // Noto Sans Arabic n'a ni l'alphabet latin, ni les chiffres latins, ni ( ) / % + ² ? ; ' ’ " : l'arabe n'est pas prêt.
    if (EN_ARABE.test(t)) throw new FicheIntenable(`la fiche ne sait pas encore composer l'arabe avec des chiffres latins, de la ponctuation ou l'alphabet latin (dans « ${t.slice(0, 60)} »)`, "propose-la en français ou en anglais");
    throw new FicheIntenable(`« ${t.slice(0, 60)} » mêle des écritures qu'aucune police de la fiche n'a ensemble`, "écris-le dans une seule écriture");
  };
  // Un caractère qu'aucune chaîne ne sait imprimer prend sa forme de compatibilité (NFKC : « ᵉ » devient « e »),
  // sinon il est retiré, et la fiche se compose quand même (10.12.2026 : le « 4ᵉ et 5ᵉ » des étages de Greg arrêtait
  // la fiche). Les caractères qu'une police a ne changent pas (« ² », « ½ », l'arabe). Fait sur la fiche entière, avant
  // la pose : les textes attendus (bilan.attendus) sont ceux qui sont posés.
  const imprimable = (c) => Object.values(CHAINES).every((ch) => ch.some((n) => kit[n].hasGlyphForCodePoint(c.codePointAt(0))));
  const simple = (c) => {
    if (/\s/.test(c) || imprimable(c)) return c;
    const f = c.normalize("NFKC");
    return [...f].every((x) => /\s/.test(x) || imprimable(x)) ? f : "";
  };
  // Un caractère retiré entre deux mots ne laisse pas deux espaces (« Villa 🌊 vue lac » devient « Villa vue lac »).
  const ligne = (v) => {
    const s = [...v].map(simple).join("");
    return s === v ? v : s.replace(/ {2,}/g, " ");
  };
  const imprimer = (v) => typeof v === "string" ? ligne(v)
    : Array.isArray(v) ? v.map(imprimer)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, imprimer(x)])) : v;
  fiche = imprimer(fiche);
  const ascent = (n) => kit[n].ascent / kit[n].unitsPerEm;

  // ── Les textes ────────────────────────────────────────────
  // Un texte se pose par la ligne de base de sa première ligne (`base`, depuis le haut de la page), comme dans le
  // modèle ; pdfme le pose par le haut de sa boîte.
  const _cache = new Map();
  const options = { font };
  let numero = 0;
  const texte = (valeur, { x, base, largeur, voulue = "texte", taille, interligne = taille, couleur = TEXTE, espace = 0, alignement = "left", opacite = 1, coule = false }) => {
    const t = nettoyer(valeur);
    const nom = police(t, voulue);
    const lh = interligne / taille;
    const haut = base - ascent(nom) * taille - ((lh - 1) * taille) / 2;
    return {
      name: `t${numero++}`, type: "text", valeur: t, fontName: nom,
      position: { x: mm(x), y: mm(haut) }, width: mm(largeur), height: mm(interligne),
      fontSize: taille, lineHeight: lh, characterSpacing: espace, fontColor: couleur,
      alignment: EN_ARABE.test(t) && alignement === "left" ? "right" : alignement, verticalAlignment: "top",
      ...(opacite < 1 ? { opacity: opacite } : {}), ...(coule ? { overflow: "expand" } : {}),
    };
  };
  // Le nombre de lignes d'un texte dans sa largeur, mesuré par pdfme comme il le composera.
  const lignes = async (s) => {
    const h = (await measureTextHeight({ value: s.valeur, schema: s, font, _cache })) / MM;
    const premiere = ascent(s.fontName) * s.fontSize * s.lineHeight;
    return Math.max(1, 1 + Math.round((h - premiere) / (s.fontSize * s.lineHeight)));
  };
  const rect = (x, haut, l, h, couleur, opacite = 1) => ({
    name: `r${numero++}`, type: "rectangle", position: { x: mm(x), y: mm(haut) }, width: mm(l), height: mm(h),
    color: couleur, borderWidth: 0, borderColor: couleur, ...(opacite < 1 ? { opacity: opacite } : {}),
  });
  const filet = (x1, y, x2, epaisseur = 0.6) => rect(x1, y - epaisseur / 2, x2 - x1, epaisseur, FILET);
  // Le logo, en tracés vectoriels, à une hauteur donnée : sa largeur suit le dessin du wordmark.
  const largeurLogo = (h) => (h * LOGO.largeur) / LOGO.hauteur;
  const logo = (formes, x, haut, h) => {
    const corps = formes.map((f) => (f.d ? `<path d="${f.d}" fill="${f.fill}"/>` : `<rect x="${f.rect[0]}" y="${f.rect[1]}" width="${f.rect[2]}" height="${f.rect[3]}" fill="${f.fill}"/>`)).join("");
    return {
      name: `l${numero++}`, type: "svg", valeur: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO.largeur} ${LOGO.hauteur}">${corps}</svg>`,
      position: { x: mm(x), y: mm(haut) }, width: mm(largeurLogo(h)), height: mm(h),
    };
  };
  // Un bloc insécable : ses éléments sont posés par rapport à son haut.
  const enBloc = (haut, hauteur, elements) => ({
    name: `b${numero++}`, type: "bloc", position: { x: 0, y: mm(haut) }, width: mm(W), height: mm(hauteur),
    elements: elements.map((e) => ({ ...e, position: { x: e.position.x, y: e.position.y - mm(haut) } })),
  });
  // Ce que la trace (les tests) voit : chaque texte posé, dans l'ordre.
  const tracer = (schemas) => {
    for (const s of schemas) {
      if (s.type === "bloc") tracer(s.elements);
      else if (s.type === "text") trace?.push(s.valeur);
      else if (s.type === "svg") trace?.push("[logo]");
    }
  };

  // ── Les photos ────────────────────────────────────────────
  // Une image que pdf-lib ne sait pas lire est sautée, et comptée (bilan.photos).
  const essai = await PDFDocument.create();
  const images = [];
  for (const photo of photos) {
    // Une copie à elle : un Buffer de Node peut n'être qu'une vue dans un tampon partagé, que pdf-lib lirait de travers.
    const o = Uint8Array.from(photo);
    const genre = typeImage(o);
    if (!genre) continue;
    try {
      await (genre === "jpeg" ? essai.embedJpg(o) : essai.embedPng(o));
      images.push(`data:image/${genre};base64,${Buffer.from(o).toString("base64")}`);
    } catch (e) {
      console.warn("fiche : image illisible", e.message);
    }
  }

  // ── La couverture ─────────────────────────────────────────
  // Tout se pose sous la photo, dont la hauteur se déduit de ce que porte le panneau : titre, chiffres, prix.
  const couverture = [];
  const panneau = [];
  const titre = texte(fiche.titre, { x: M, base: 0, largeur: W - 2 * M, voulue: "titre", taille: T.titre, interligne: T.interligne, couleur: NUIT });
  const nTitre = nettoyer(fiche.titre) ? await lignes(titre) : 0;
  let y = 60; // la ligne de base de la première ligne du titre, sous la photo
  if (nTitre) panneau.push([titre, y]);
  y += nTitre * T.interligne;
  const chiffres = fiche.chiffres || [];
  if (chiffres.length) {
    // Quatre chiffres par rangée au plus, les rangées équilibrées : six font deux rangées de trois, cinq une de trois
    // et une de deux. Toutes les rangées suivent la même grille, la dernière partant de la gauche : ses chiffres
    // restent sous ceux du dessus, et les filets verticaux s'alignent.
    const rangees = Math.ceil(chiffres.length / 4);
    const parRangee = Math.ceil(chiffres.length / rangees);
    const colonne = (W - 2 * M) / parRangee;
    for (let r = 0; r < rangees; r++) {
      const rangee = chiffres.slice(r * parRangee, (r + 1) * parRangee);
      const haut = y - 6;
      const cases = [];
      for (const [i, c] of rangee.entries()) {
        const x = M + i * colonne + (i ? 14 : 0);
        const largeur = colonne - (i ? 14 : 0) - (i < parRangee - 1 ? 8 : 0);
        const libelle = texte(capitales(c.libelle), { x, base: 0, largeur, voulue: "moyen", taille: 5.4, interligne: 7, couleur: GRIS, espace: 0.8 });
        // « 960 m² » : le nombre en grand, l'unité en petit, comme sur le modèle ; une valeur qui ne tient pas sur une
        // ligne s'écrit entière, en grand, sur plusieurs.
        const valeur = nettoyer(c.valeur);
        const [, nombre, unite] = /^(\d(?:[\d’',. ]*\d)?)\s*(.*)$/.exec(valeur) || [null, valeur, ""];
        const n = texte(nombre.trim(), { x, base: 0, largeur: 10_000, voulue: "titre", taille: T.chiffre, couleur: NUIT });
        const u = unite && texte(unite, { x, base: 0, largeur: 10_000, taille: 7.5, couleur: NUIT });
        const lN = largeurTexte(kit[n.fontName], n.valeur, T.chiffre);
        const lU = u ? largeurTexte(kit[u.fontName], u.valeur, 7.5) : 0;
        let morceaux;
        if (lN + (u ? 3 + lU : 0) <= largeur) morceaux = [[n, 0], ...(u ? [[{ ...u, position: { ...u.position, x: mm(x + lN + 3) } }, 0]] : [])];
        else {
          const tout = texte(valeur, { x, base: 0, largeur, voulue: "titre", taille: T.chiffre, interligne: T.chiffre * 1.05, couleur: NUIT });
          morceaux = [[tout, (await lignes(tout)) - 1]];
        }
        cases.push({ libelle, nLibelle: await lignes(libelle), morceaux });
      }
      const plusLibelle = Math.max(...cases.map((k) => k.nLibelle)) - 1;
      const plusValeur = Math.max(...cases.map((k) => Math.max(...k.morceaux.map(([, p]) => p))));
      const enPlus = plusLibelle * 7 + plusValeur * T.chiffre * 1.05;
      for (const [i, k] of cases.entries()) {
        if (i) panneau.push([rect(M + i * colonne - 0.3, 0, 0.6, 44 + (T.chiffre - 19) + enPlus, FILET), haut]);
        panneau.push([k.libelle, haut + 8]);
        for (const [m] of k.morceaux) panneau.push([m, haut + 34 + (T.chiffre - 19) + plusLibelle * 7]);
      }
      y = haut + 62 + (T.chiffre - 19) + enPlus;
    }
  }
  panneau.push([filet(M, 0, W - M), y - 8]);
  const prix = nettoyer(fiche.prix) && texte(fiche.prix, { x: M, base: 0, largeur: W - 2 * M, voulue: "prix", taille: T.prix, interligne: T.prix * 1.1, couleur: NUIT, alignement: "right" });
  const nPrix = prix ? await lignes(prix) : 1;
  if (prix) panneau.push([prix, y + T.prix]);
  // Le bas du panneau : 44 points sous la dernière ligne du prix, comme sur le modèle.
  const hPhoto = H - (y + T.prix + (nPrix - 1) * T.prix * 1.1 + 44);
  if (hPhoto < PHOTO_MIN) {
    throw new FicheIntenable(`la couverture ne tient pas sur une page (titre de ${nTitre} lignes, ${chiffres.length} chiffres)`, "raccourcis le titre ou passe des chiffres dans les détails");
  }
  if (images[0]) couverture.push({ name: "couverture", type: "image", valeur: images[0], objectFit: "cover", position: { x: 0, y: 0 }, width: mm(W), height: mm(hPhoto) });
  else couverture.push(rect(0, 0, W, hPhoto, NUIT));
  // Un voile sombre en bas de la photo, où se lit l'adresse ; en haut aussi, sous le logo.
  for (let i = 0; i < 16; i++) couverture.push(rect(0, hPhoto - (i + 1) * 10, W, 10, NOIR, 0.03 * (16 - i)));
  if (marque) {
    for (let i = 0; i < 12; i++) couverture.push(rect(0, i * 10, W, 10, NOIR, 0.04 * (12 - i)));
    couverture.push(logo(LOGO.surPhoto, M, 36, 15));
  }
  // L'adresse, et la mention confidentielle au-dessus : leur dernière ligne reste à sa place, sur le voile.
  let dessus = hPhoto - 26;
  for (const [t, opacite] of [[capitales(fiche.adresse), 1], [capitales(fiche.confidentiel), 0.85]]) {
    if (!t) {
      dessus -= 14;
      continue;
    }
    const s = texte(t, { x: M, base: 0, largeur: W - 2 * M, voulue: "moyen", taille: 6.6, interligne: 9, couleur: BLANC, espace: 1.4, opacite });
    const n = await lignes(s);
    couverture.push(placer(s, dessus - (n - 1) * 9));
    dessus -= 14 + (n - 1) * 9;
  }
  for (const [s, base] of panneau) couverture.push(s.type === "text" ? placer(s, hPhoto + base) : { ...s, position: { ...s.position, y: s.position.y + mm(hPhoto + base) } });

  // ── Le texte, qui coule de page en page ───────────────────
  // `b` : la ligne de base de la prochaine ligne, depuis le haut de la page. pdfme garde l'écart entre deux éléments
  // et pousse vers la page suivante ce qui ne tient pas, ligne par ligne pour un texte.
  const pages = [];
  let page = null;
  let b = 0;
  const nouvellePage = () => {
    page = [];
    pages.push(page);
    b = PREMIERE_LIGNE;
  };
  // La marge haute du texte : le haut de la boîte d'une ligne de texte courant dont la ligne de base est à
  // PREMIERE_LIGNE. Un élément qui ouvre une page (un paragraphe, une ligne des détails) y pose sa première ligne.
  const margeHaute = PREMIERE_LIGNE - ascent("texte") * 9.4 - (15 - 9.4) / 2;
  const auDessus = PREMIERE_LIGNE - margeHaute;
  const hauteurUtile = H - BAS - margeHaute;
  const insecable = (s) => {
    if (s.height / MM > hauteurUtile) throw new FicheIntenable(`un bloc de la fiche est plus haut qu'une page (« ${texteDe(s).replace(/\s+/g, " ").trim().slice(0, 60)} »)`, "raccourcis-le");
    page.push(s);
  };
  const paragraphe = async (t, { retrait = 0, puce = false } = {}) => {
    if (!page) nouvellePage();
    const s = texte(t, { x: M + retrait, base: b, largeur: W - 2 * M - retrait, taille: 9.4, interligne: 15, coule: true });
    const n = await lignes(s);
    s.height = mm(ascent(s.fontName) * 9.4 * s.lineHeight + (n - 1) * 15);
    // La puce, carrée, dans un bloc de la hauteur d'une ligne posé au même endroit que le texte : elle suit sa première ligne.
    if (puce) page.push(enBloc(s.position.y / MM, s.height / MM > 15 ? 15 : s.height / MM, [rect(M + 2, b - 2.4 - 2.6, 2.6, 2.6, NUIT)]));
    page.push(s);
    b += n * 15;
  };

  const { accroche } = texteCourant(fiche);
  if (accroche) {
    await paragraphe(accroche);
    b += 9;
  }
  // Après les équipements, un texte de la description laisse l'écart d'un paragraphe à l'autre sous leur dernière ligne.
  let apresEquipements = false;
  const texteApres = () => {
    if (apresEquipements && page) b += 17;
    apresEquipements = false;
  };

  // ── Les détails, sur une page à eux, comme sur le modèle ──
  const details = async () => {
    const rangs = fiche.details || [];
    if (!rangs.length) return;
    // Une page à eux, sauf si la page vient d'être ouverte (par un saut demandé juste avant).
    if (!page || page.length) nouvellePage();
    apresEquipements = false;
    const largeurValeur = (W - 2 * M) * 0.58;
    for (const [libelle, valeur] of rangs) {
      const l = texte(libelle, { x: M, base: b, largeur: W - 2 * M - largeurValeur - 12, taille: 8.8, interligne: 13, couleur: GRIS });
      const v = texte(valeur, { x: W - M - largeurValeur, base: b, largeur: largeurValeur, taille: 8.8, interligne: 13, couleur: FONCE, alignement: "right" });
      const n = Math.max(await lignes(l), await lignes(v));
      insecable(enBloc(b - auDessus, (n - 1) * 13 + 23, [l, v, filet(M, b + (n - 1) * 13 + 9, W - M, 0.5)]));
      b += (n - 1) * 13 + 23;
    }
  };

  const equipements = async () => {
    const liste = (fiche.equipements || []).map(nettoyer).filter(Boolean);
    if (!liste.length) return;
    if (!page) nouvellePage();
    b += 14;
    const tete = texte(capitales(mots.equipements), { x: M, base: b, largeur: W - 2 * M, voulue: "moyen", taille: 5.6, couleur: GRIS, espace: 1.6 });
    const ecart = 18;
    const colonne = (W - 2 * M - 2 * ecart) / 3;
    // `f` : la hauteur du filet de la rangée suivante.
    let f = b + 12;
    // Le titre ne reste pas seul : son bloc réserve la place d'une rangée.
    insecable(enBloc(tete.position.y / MM, f + 22 - tete.position.y / MM, [tete]));
    for (let i = 0; i < liste.length; i += 3) {
      const elements = [];
      let n = 1;
      for (const [j, e] of liste.slice(i, i + 3).entries()) {
        const x = M + j * (colonne + ecart);
        const s = texte(e, { x: x + 9, base: f + 15, largeur: colonne - 9, taille: 8.8, interligne: 12, couleur: FONCE });
        n = Math.max(n, await lignes(s));
        elements.push(filet(x, f, x + colonne, 0.5), rect(x, f + 10.8, 2.6, 2.6, NUIT), s);
      }
      insecable(enBloc(f - 0.25, 22 + (n - 1) * 12, elements));
      f += 22 + (n - 1) * 12;
    }
    b = f;
    apresEquipements = true;
  };

  // Le texte, les détails et les équipements dans l'ordre de la description. Un saut demandé ouvre une page si la page
  // courante a déjà du contenu : deux sauts de suite n'en font qu'un, un saut en tête du texte rien.
  for (const { bloc: x, marqueur } of ordreDuTexte(fiche)) {
    if (marqueur === "saut") {
      if (page && page.length) {
        nouvellePage();
        apresEquipements = false;
      }
    } else if (marqueur === "details") await details();
    else if (marqueur === "equipements") await equipements();
    else if (typeof x === "string") {
      texteApres();
      await paragraphe(x);
      b += 9;
    } else if (x[0] === "titre") {
      texteApres();
      if (!page) nouvellePage();
      b += 8;
      const s = texte(x[1], { x: M, base: b, largeur: W - 2 * M, voulue: "titre", taille: T.intertitre, interligne: T.intertitre * 1.15, couleur: NUIT });
      const n = await lignes(s);
      const fin = b + (n - 1) * T.intertitre * 1.15 + T.intertitre + 6.5;
      // L'intertitre ne reste jamais seul en bas d'une page : son bloc réserve la place d'une ligne de texte après lui.
      insecable(enBloc(s.position.y / MM, fin + 15 - s.position.y / MM - 12, [s]));
      b = fin;
    } else if (x[0] === "liste") {
      texteApres();
      for (const element of x[1]) await paragraphe(element, { retrait: 12, puce: true });
      b += 9;
    }
  }

  // ── Les coordonnées du courtier (version de marque) ───────
  const c = fiche.contact;
  if (marque && c) {
    if (!page) nouvellePage();
    const debut = b;
    b += 26;
    const elements = [filet(M, b, W - M)];
    b += 24;
    elements.push(texte(capitales(mots.contact), { x: M, base: b, largeur: W - 2 * M - largeurLogo(13) - 12, voulue: "moyen", taille: 5.6, couleur: GRIS, espace: 1.6 }));
    elements.push(logo(LOGO.surBlanc, W - M - largeurLogo(13), b - 6, 13));
    b += 9 + T.contact;
    const nom = texte(c.nom, { x: M, base: b, largeur: W - 2 * M, voulue: "titre", taille: T.contact, interligne: T.contact * 1.1, couleur: NUIT });
    elements.push(nom);
    b += 1 + T.contact + ((await lignes(nom)) - 1) * T.contact * 1.1;
    if (nettoyer(c.fonction)) {
      const s = texte(c.fonction, { x: M, base: b, largeur: W - 2 * M, taille: 8.8, interligne: 12, couleur: GRIS });
      elements.push(s);
      b += 18 + ((await lignes(s)) - 1) * 12;
    }
    for (const l of [c.email, c.telephone && `${mots.tel} ${c.telephone}`, c.site].filter((t) => nettoyer(t))) {
      const s = texte(l, { x: M, base: b, largeur: W - 2 * M, taille: 9, interligne: 14, couleur: TEXTE });
      elements.push(s);
      b += 14 * (await lignes(s));
    }
    insecable(enBloc(debut, b - debut, elements.filter(Boolean)));
  }

  // ── Les photos, deux par page ─────────────────────────────
  const reste = images.slice(1);
  const hCadre = (H - 2 * M - 12 - 22) / 2;
  const photosPages = [];
  for (let i = 0; i < reste.length; i += 2) {
    photosPages.push(reste.slice(i, i + 2).map((v, k) => ({
      name: `p${i + k}`, type: "image", valeur: v, objectFit: "cover",
      position: { x: mm(M), y: mm(M + k * (hCadre + 12)) }, width: mm(W - 2 * M), height: mm(hCadre),
    })));
  }

  // ── La composition ────────────────────────────────────────
  // Aucun schéma n'a d'expression ni n'est en lecture seule : pdfme ne passe alors aucun texte dans son évaluateur
  // d'expressions (resolveReadOnlyContent, @pdfme/common), et une description reçue avec des accolades sort telle
  // quelle (relecture du 10.12.2026 : une expression coûteuse y faisait calculer le service).
  const composer = async (schemas, padding) => {
    const inputs = {};
    const sansValeurs = (s) => {
      const { valeur, ...reste } = s;
      if (valeur !== undefined) inputs[s.name] = valeur;
      return reste;
    };
    const template = { basePdf: { width: mm(W), height: mm(H), padding: padding.map(mm) }, schemas: schemas.map((p) => p.map(sansValeurs)) };
    const octets = await generate({ template, inputs: [inputs], plugins: GREFFONS, options });
    return PDFDocument.load(octets);
  };
  for (const p of [couverture, ...pages, ...photosPages]) tracer(p);
  const flux = pages.length ? await composer(pages, [margeHaute, M, BAS, M]) : null;
  const fixe = await composer([couverture, ...photosPages], [0, 0, 0, 0]);
  // Une fiche : la couverture, le texte, les photos.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const prendre = async (doc, indices) => (await pdf.copyPages(doc, indices)).forEach((p) => pdf.addPage(p));
  await prendre(fixe, [0]);
  if (flux) await prendre(flux, flux.getPageIndices());
  await prendre(fixe, fixe.getPageIndices().slice(1));

  // ── Pieds de page, hors couverture ────────────────────────
  // Le numéro de la page dans la fiche entière (« 02 ») et, en version de marque, la marque : posés en texte simple,
  // une page de pieds par page de la fiche, composée par pdfme, puis dessinée au début de la page (le contrôle avant
  // envoi lit les pieds avant le texte).
  const pieds = pdf.getPages().map((_, i) => (i ? [String(i + 1).padStart(2, "0"), ...(marque && nomMarque ? [nomMarque.toUpperCase()] : [])] : []));
  if (pieds.length > 1) {
    const nomPied = police(nomMarque.toUpperCase() + "0123456789", "moyen");
    const pied = (valeur, alignement, taille = 6.5, espace = 0) => ({
      name: `pied${numero++}`, type: "text", valeur, fontName: nomPied,
      position: { x: mm(M), y: mm(H - 30 - ascent(nomPied) * taille) }, width: mm(W - 2 * M), height: mm(taille * 1.2),
      fontSize: taille, lineHeight: 1, characterSpacing: espace, fontColor: GRIS, alignment: alignement, verticalAlignment: "top",
    });
    const feuilles = pieds.slice(1).map(([n, m]) => [pied(n, "right"), ...(m ? [pied(m, "left", 6, 1.6)] : [])]);
    const doc = await composer(feuilles, [0, 0, 0, 0]);
    const formes = await pdf.embedPdf(doc, doc.getPageIndices());
    for (const [k, forme] of formes.entries()) {
      const page = pdf.getPage(k + 1);
      page.drawPage(forme, { x: 0, y: 0 });
      // Le flux qui dessine les pieds passe en tête de la page.
      const contenus = page.node.Contents();
      const dernier = contenus.get(contenus.size() - 1);
      contenus.remove(contenus.size() - 1);
      contenus.insert(0, dernier);
    }
  }
  // Les métadonnées aussi : une fiche anonyme ne doit rien dire de l'agence.
  pdf.setTitle(nettoyer(fiche.titre));
  pdf.setProducer("");
  pdf.setCreator(marque ? nomMarque : "");
  if (marque && c) pdf.setAuthor(nettoyer(c.nom));

  if (bilan) {
    bilan.photos = images.length;
    bilan.images = images.length;
    bilan.attendus = textesAttendus(fiche, { marque, nomMarque });
    bilan.pieds = pieds;
  }
  return pdf.save();
}

// La largeur d'un texte, comme pdfme la mesure (fontkit), en points.
function largeurTexte(f, t, taille) {
  return (f.layout(t).advanceWidth / f.unitsPerEm) * taille;
}

// Un texte posé à sa ligne de base (`base`, depuis le haut de la page) : sa boîte suit.
function placer(s, base) {
  return { ...s, position: { ...s.position, y: s.position.y + mm(base) } };
}

function texteDe(s) {
  return s.type === "bloc" ? s.elements.map(texteDe).join(" ") : String(s.valeur ?? "");
}
