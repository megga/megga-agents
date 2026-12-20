// La fiche PDF d'une annonce, composée par Typst (0.14.2, par @myriaddreamin/typst-ts-node-compiler 0.7.0, Apache 2.0) :
// le moteur en service depuis le 16.12.2026 (plan docs/superpowers/specs/2026-12-15-fiche-pdf-libre.md). Même demande et
// mêmes erreurs que ../pdf.js ; son bilan dit en plus la carte des pages (`carte`, `hauteur_utile`) et les avertissements
// du moteur. Le modèle est le même, sans saut de page avant les détails.
//
// Le paquet de typst.ts pour Node plutôt que le binaire typst : il s'installe avec npm (binaire NAPI précompilé pour
// macOS, Linux glibc et musl, x64 et arm64), rien à télécharger à côté dans l'image ni dans la CI, et il vient de la
// même famille que la version WebAssembly qui ferait l'aperçu de l'éditeur (étape 5). Il voit les polices du système
// (aucune option ne les retire) : le gabarit nomme ses familles avec `fallback: false`, et un essai (test/typst.test.js)
// vérifie que le PDF n'embarque que les polices du modèle et Noto Sans Arabic.
//
// Les textes passent par un fichier JSON virtuel que le gabarit lit (fiche.typ) : jamais concaténés dans du balisage.
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import * as fontkit from "fontkit";
import { readFileSync } from "node:fs";
import { ficheSansPrix } from "../sansprix.js";
import { EN_ARABE, FLUX_MAX, FicheIntenable, MOTS, imageLisible, nettoyer, ordreDuTexte, texteCourant, textesAttendus, tropDElements, tropDeTexte, typeImage } from "./commun.mjs";

export { FLUX_MAX, FicheIntenable, textesAttendus };

const GABARIT = readFileSync(new URL("./fiche.typ", import.meta.url), "utf8");
// FLUX_MAX : le plafond des éléments du texte, pour les deux moteurs (commun.mjs).
const ARABE = readFileSync(new URL("../polices/NotoSansArabic-Regular.ttf", import.meta.url));
const RACINE = "/fiche";

const TYPO = {
  gambetta: { titre: 25, interligne: 30, chiffre: 19, prix: 16, intertitre: 13.5, contact: 15 },
  instrument: { titre: 31, interligne: 33, chiffre: 24, prix: 21, intertitre: 17, contact: 20 },
};

// Le logo du modèle en SVG, comme ../pdf.js le dessine.
function svgLogo(LOGO, formes) {
  const corps = formes.map((f) => (f.d ? `<path d="${f.d}" fill="${f.fill}"/>` : `<rect x="${f.rect[0]}" y="${f.rect[1]}" width="${f.rect[2]}" height="${f.rect[3]}" fill="${f.fill}"/>`)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO.largeur} ${LOGO.hauteur}">${corps}</svg>`;
}

const extrait = (t) => [...nettoyer(t)].slice(0, 60).join("");

/**
 * Les octets du PDF, comme composerFiche de ../pdf.js : mêmes options, même `bilan` (photos, images, attendus, pieds), plus
 * la carte des pages et les avertissements du moteur.
 * `trace` n'est pas pris en charge (les tests de pdfme seulement).
 */
export async function composerFicheTypst(fiche, photos = [], { version = "marque", serif = "instrument", sansPrix = false, bilan = null, ressources, marque: nomMarque = "", balises = false } = {}) {
  const { LOGO, POLICES } = ressources;
  if (sansPrix) fiche = ficheSansPrix(fiche);
  const instrument = serif !== "gambetta";
  const marque = version !== "anonyme";
  const trop = tropDeTexte(fiche, { marque });
  if (trop) throw trop;
  const langue = fiche.langue === "en" ? "en" : "fr";
  const mots = MOTS[langue];
  const capitales = (t) => nettoyer(t).toLocaleUpperCase(langue);

  // ── Les polices, et les caractères qu'aucune n'a ──────────
  const donneesPolices = {
    titre: Buffer.from(instrument ? POLICES.instrument : POLICES.titre, "base64"),
    prix: Buffer.from(instrument ? POLICES.instrumentItalique : POLICES.titre, "base64"),
    gambetta: Buffer.from(POLICES.titre, "base64"),
    texte: Buffer.from(POLICES.texte, "base64"),
    moyen: Buffer.from(POLICES.texteMoyen, "base64"),
    arabe: ARABE,
  };
  const kit = Object.fromEntries(Object.entries(donneesPolices).map(([n, o]) => [n, fontkit.create(o)]));
  const CHAINES = [["titre", "gambetta", "texte", "arabe"], ["prix", "titre", "gambetta", "texte", "arabe"], ["texte", "gambetta", "arabe"], ["moyen", "gambetta", "arabe"]];
  // Comme ../pdf.js : un caractère qu'une chaîne ne sait pas imprimer prend sa forme simple (NFKC), sinon il est retiré.
  const imprimable = (c) => CHAINES.every((ch) => ch.some((n) => kit[n].hasGlyphForCodePoint(c.codePointAt(0))));
  const simple = (c) => {
    if (/\s/.test(c) || imprimable(c)) return c;
    const f = c.normalize("NFKC");
    return [...f].every((x) => /\s/.test(x) || imprimable(x)) ? f : "";
  };
  const ligne = (v) => {
    const s = [...v].map(simple).join("");
    return s === v ? v : s.replace(/ {2,}/g, " ");
  };
  const imprimer = (v) => typeof v === "string" ? ligne(v)
    : Array.isArray(v) ? v.map(imprimer)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, imprimer(x)])) : v;
  fiche = imprimer(fiche);

  // ── Les photos : une image illisible est sautée ───────────
  // Un premier tri sur la structure du fichier (imageLisible), puis chaque photo essayée seule par Typst, qui la décode
  // comme il le fera dans la fiche : une photo qu'il ne lit pas (données abîmées) est sautée, comme pdf-lib la sautait,
  // au lieu d'arrêter toute la fiche (relecture du 16.12.2026). Le décodage reste en cache pour la composition.
  const compilateur = NodeCompiler.create({ workspace: RACINE, fontArgs: [{ fontBlobs: Object.values(donneesPolices) }] });
  const images = [];
  for (const photo of photos) {
    const o = photo instanceof Uint8Array ? photo : Uint8Array.from(photo);
    if (!imageLisible(o)) continue;
    const chemin = `/photos/${images.length}.${typeImage(o) === "jpeg" ? "jpg" : "png"}`;
    compilateur.mapShadow(RACINE + chemin, Buffer.from(o.buffer, o.byteOffset, o.byteLength));
    const essai = compilateur.compile({ mainFileContent: `#image(${JSON.stringify(chemin)}, width: 1pt)` });
    if (essai.takeError() || !essai.result) {
      compilateur.unmapShadow(RACINE + chemin);
      continue;
    }
    images.push({ octets: o, chemin });
  }

  // ── Les données que lit le gabarit ────────────────────────
  // Chaque élément porte sa place dans la fiche (`carte`) : la carte des pages du bilan la rend, page par page.
  const flux = [];
  // Un saut demandé (["saut"]) attend le prochain élément dessiné : il s'ajoute juste avant lui (un élément « saut », le
  // saut de page faible de fiche.typ) et l'élément porte son rang (`saut`), pour que la carte le place sur la page qu'il
  // ouvre. Un saut sans rien avant lui (en tête du texte), un deuxième de suite ou un saut sans rien après lui n'ouvrirait
  // aucune page : il n'entre pas dans le flux. Chaque saut demandé compte pour un élément dans FLUX_MAX.
  // Les rangs de la carte visent la fiche d'origine : une fiche sans prix (ficheSansPrix) porte, pour chaque bloc et
  // chaque ligne qui reste, son rang d'origine (`rangs_origine`) ; sans elle, le rang est celui de la fiche.
  const origine = sansPrix ? fiche.rangs_origine : null;
  const rang = (liste, i) => (origine && Array.isArray(origine[liste]) ? origine[liste][i] ?? i : i);
  const rangElement = (n, j) => (origine && Array.isArray(origine.listes?.[n]) ? origine.listes[n][j] ?? j : j);
  // Le bloc qui suit un saut, pour le dire au contrôle avant envoi (« le saut de page avant … ») : son texte, ou les
  // détails, les équipements, le contact.
  const suivant = (e) => (["p", "puce", "titre"].includes(e.genre) ? { genre: "texte", texte: e.texte }
    : { genre: { detail: "details", equipements: "equipements", contact: "contact" }[e.genre] ?? e.genre });
  let sautDemande = null;
  let sauts = 0;
  const sautsPoses = [];
  const ajouter = (e) => {
    if (sautDemande !== null) {
      flux.push({ genre: "saut", carte: { genre: "saut", indice: sautDemande } });
      sautsPoses.push({ indice: sautDemande, avant: suivant(e) });
      e.saut = sautDemande;
      sautDemande = null;
    } else if (["p", "puce", "titre"].includes(e.genre) && flux.at(-1)?.genre === "rangee") {
      // Un texte sous les équipements : l'écart d'un paragraphe à l'autre sous leur dernière ligne.
      e.marge = 17;
    }
    flux.push(e);
  };
  const { accroche } = texteCourant(fiche);
  if (accroche) ajouter({ genre: "p", texte: accroche, carte: { genre: "accroche" } });
  for (const { bloc: x, marqueur, n } of ordreDuTexte(fiche)) {
    if (marqueur === "saut") {
      sauts += 1;
      if (flux.length && sautDemande === null) sautDemande = rang("description", n);
    } else if (marqueur === "details") {
      for (const [i, [l, v]] of (fiche.details || []).entries()) {
        ajouter({ genre: "detail", libelle: nettoyer(l), valeur: nettoyer(v), premier: i === 0, extrait: extrait(`${l} ${v}`), carte: { genre: "detail", indice: rang("details", i) } });
      }
    } else if (marqueur === "equipements") {
      const equipements = (fiche.equipements || []).map((t, i) => [nettoyer(t), i]).filter(([t]) => t);
      if (equipements.length) {
        ajouter({ genre: "equipements", titre: capitales(mots.equipements), carte: { genre: "equipements" } });
        for (let i = 0; i < equipements.length; i += 3) {
          const rangee = equipements.slice(i, i + 3);
          const elements = rangee.map(([t]) => t);
          ajouter({ genre: "rangee", elements, extrait: extrait(elements.join(" ")), carte: { genre: "equipement", indices: rangee.map(([, j]) => rang("equipements", j)) } });
        }
      }
    } else if (typeof x === "string") {
      if (nettoyer(x)) ajouter({ genre: "p", texte: nettoyer(x), carte: { genre: "description", indice: rang("description", n) } });
    } else if (x[0] === "titre") {
      if (nettoyer(x[1])) ajouter({ genre: "titre", texte: nettoyer(x[1]), extrait: extrait(x[1]), carte: { genre: "description", indice: rang("description", n) } });
    } else if (x[0] === "liste") {
      const items = x[1].map((t, j) => [nettoyer(t), j]).filter(([t]) => t);
      items.forEach(([t, j], i) => ajouter({ genre: "puce", texte: t, dernier: i === items.length - 1, carte: { genre: "description", indice: rang("description", n), element: rangElement(n, j) } }));
    }
  }
  const c = fiche.contact;
  if (marque && c) {
    const lignes = [c.email, c.telephone && `${mots.tel} ${c.telephone}`, c.site].map(nettoyer).filter(Boolean);
    ajouter({ genre: "contact", titre: capitales(mots.contact), contact: { nom: nettoyer(c.nom), fonction: nettoyer(c.fonction), lignes }, extrait: extrait(`${capitales(mots.contact)} ${c.nom}`), carte: { genre: "contact" } });
  }
  // Les sauts demandés qui n'entrent pas dans le flux comptent aussi.
  const elements = flux.length + sauts - sautsPoses.length;
  if (elements > FLUX_MAX) throw tropDElements(elements);
  const chiffres = (fiche.chiffres || []).map((ch) => {
    const valeur = nettoyer(ch.valeur);
    const [, nombre, unite] = /^(\d(?:[\d’',. ]*\d)?)\s*(.*)$/.exec(valeur) || [null, valeur, ""];
    return { libelle: capitales(ch.libelle), nombre: nombre.trim(), unite };
  });
  const donnees = {
    langue, serif: instrument ? "instrument" : "gambetta", typo: TYPO[instrument ? "instrument" : "gambetta"], marque,
    titre: nettoyer(fiche.titre), titre_document: nettoyer(fiche.titre), auteur: marque && c && nettoyer(c.nom) ? nettoyer(c.nom) : null,
    adresse: capitales(fiche.adresse), confidentiel: capitales(fiche.confidentiel), prix: nettoyer(fiche.prix), chiffres,
    couverture: images[0] ? images[0].chemin : null,
    photos: images.slice(1).map((i) => i.chemin),
    flux, pied_marque: marque && nomMarque ? nomMarque.toUpperCase() : "",
  };

  // ── La composition ────────────────────────────────────────
  compilateur.mapShadow(`${RACINE}/donnees.json`, Buffer.from(JSON.stringify(donnees)));
  compilateur.mapShadow(`${RACINE}/logo-photo.svg`, Buffer.from(svgLogo(LOGO, LOGO.surPhoto)));
  compilateur.mapShadow(`${RACINE}/logo-blanc.svg`, Buffer.from(svgLogo(LOGO, LOGO.surBlanc)));
  const resultat = compilateur.compile({ mainFileContent: GABARIT });
  const erreur = resultat.takeError();
  if (erreur || !resultat.result) {
    const messages = (erreur ? compilateur.fetchDiagnostics(erreur) : []).map((m) => String(m.message ?? m));
    // « panicked with: "FICHE-INTENABLE§<constat>§<consigne>" » : la consigne, fixe, n'a pas de « § » ; le constat peut
    // en citer un (un extrait du texte).
    const panique = messages.map((m) => /FICHE-INTENABLE§(.*)§([^§"]*)"?\s*$/s.exec(m)).find(Boolean);
    const brut = (t) => t.replace(/\\(["\\])/g, "$1");
    if (panique) throw new FicheIntenable(brut(panique[1]), brut(panique[2]));
    throw new Error(`typst : ${messages.join(" ; ").slice(0, 400) || "composition impossible"}`);
  }
  const document = resultat.result;
  // Les avertissements de Typst (une mise en page qui ne converge pas, surtout) : dans le bilan, pour le banc et l'agent.
  const avertissement = resultat.takeWarnings();
  const avertissements = avertissement ? compilateur.fetchDiagnostics(avertissement).map((m) => String(m.message ?? m).slice(0, 200)) : [];
  // Non balisé (pdfTags: false) tant que le poids du balisage n'est pas décidé : il double ou triple une page de texte.
  const octets = metadonnees(compilateur.pdf(document, { pdfTags: balises }), {
    titre: nettoyer(fiche.titre), auteur: marque && c ? nettoyer(c.nom) : "", createur: marque ? nomMarque : "",
  });

  if (bilan) {
    bilan.carte = carteDesPages(compilateur.query(document, { selector: "<carte>" }), document.numOfPages, donnees);
    bilan.hauteur_utile = UTILE;
    // Les sauts demandés qui doivent ouvrir une page ({ indice : leur rang dans la description, avant : le bloc qui les
    // suit }) : le contrôle avant envoi vérifie que chacun l'a fait.
    if (sautsPoses.length) bilan.sauts = sautsPoses;
    if (avertissements.length) bilan.avertissements = avertissements;
    bilan.photos = images.length;
    bilan.images = images.length;
    bilan.attendus = textesAttendus(fiche, { marque, nomMarque });
    bilan.pieds = Array.from({ length: document.numOfPages }, (_, i) => (i ? [String(i + 1).padStart(2, "0"), ...(marque && nomMarque ? [nomMarque.toUpperCase()] : [])] : []));
  }
  return octets;
}

export { EN_ARABE };

// La zone de texte d'une page (fiche.typ) : la première ligne commence à HAUT points du haut, la dernière finit à BAS
// points du bas au plus.
const H = 841.89;
const HAUT = 56 - 9.4;
const BAS = 79;
const UTILE = Math.round((H - HAUT - BAS) * 100) / 100;

/**
 * La carte des pages, depuis les repères du gabarit (début et fin de chaque élément, sa page et sa hauteur) : pour
 * chaque page, son genre, la hauteur que son texte utilise (en points, depuis le haut de la zone de texte) et ses blocs,
 * dans l'ordre. Un bloc commencé sur une page d'avant y est marqué `suite` : depuis le 17.12.2026, seul un texte plus
 * haut qu'une page se coupe (fiche.typ), un paragraphe ou une puce qui ne tient pas passe entier à la page suivante.
 * Une page de texte dit aussi `ecart_avant` : l'espace qui aurait séparé son premier bloc du bas de la page d'avant (null
 * si elle commence par la suite d'un bloc, ou par un saut demandé). Une page ouverte par un saut demandé porte
 * `saut: true`, et son premier bloc est { genre: "saut", indice: <rang dans la description> }.
 */
function carteDesPages(reperes, nPages, donnees) {
  const pages = Array.from({ length: nPages }, (_, i) => ({ page: i + 1, genre: i === 0 ? "couverture" : "photos", hauteur: null, blocs: [] }));
  const ouverts = new Map();
  const cle = (c) => JSON.stringify(c);
  for (const { value: r } of reperes) {
    const p = pages[r.page - 1];
    if (!p) continue;
    p.genre = "texte";
    const haut = r.y - HAUT;
    if (r.bord === "saut") {
      // Un saut demandé, posé avec l'élément qui le suit : en tête de sa page, il l'a ouverte (`saut`). Ailleurs, il n'a
      // rien ouvert, et le contrôle avant envoi refuse la fiche.
      if (!p.blocs.length) p.saut = true;
      p.blocs.push({ ...r.carte });
    } else if (r.bord === "debut") {
      ouverts.set(cle(r.carte), r.page);
      // La page commence par ce bloc : l'espace qui l'aurait séparé du bas de la page d'avant.
      if (!p.blocs.length && !("ecart_avant" in p)) p.ecart_avant = r.ecart;
      const blocs = r.carte.genre === "equipement" ? r.carte.indices.map((indice) => ({ genre: "equipement", indice })) : [r.carte];
      p.blocs.push(...blocs.map((b) => ({ ...b })));
      p.hauteur = Math.max(p.hauteur ?? 0, haut);
    } else {
      const debut = ouverts.get(cle(r.carte));
      // Un bloc coupé : il remplit ses pages jusqu'en bas, et sa fin ouvre la page où il finit.
      for (let n = debut ?? r.page; n < r.page; n++) {
        const q = pages[n - 1];
        q.genre = "texte";
        if (n > (debut ?? r.page)) q.blocs.push({ ...r.carte, suite: true });
        q.hauteur = UTILE;
      }
      if (debut !== undefined && debut < r.page) {
        // `hauteur` : jusqu'où la suite descend sur sa dernière page (jamais une ou deux lignes seules, fiche.typ).
        p.blocs.unshift({ ...r.carte, suite: true, hauteur: Math.round(haut * 10) / 10 });
        p.ecart_avant = null; // un bloc coupé : il ne tenait pas sur la page d'avant
      }
      p.hauteur = Math.max(p.hauteur ?? 0, haut);
    }
  }
  for (const p of pages) {
    if (p.genre === "photos") p.blocs = [];
    if (p.genre !== "texte") delete p.ecart_avant;
    else p.ecart_avant ??= null;
    // Sans plafond : une hauteur au-delà de la hauteur utile dit un texte sorti de la page, que le contrôle refuse.
    if (p.hauteur !== null) p.hauteur = Math.round(p.hauteur * 10) / 10;
  }
  // Les pages de photos : deux photos par page, dans l'ordre, après le texte. `indice` : le rang de la photo parmi celles
  // posées (bilan.photos), la couverture étant la 0.
  let k = 1;
  for (const p of pages) {
    if (p.genre !== "photos") continue;
    for (let j = 0; j < 2 && k <= donnees.photos.length; j++, k++) p.blocs.push({ genre: "photo", indice: k });
  }
  if (pages[0]) {
    pages[0].genre = "couverture";
    pages[0].blocs = [{ genre: "couverture" }];
  }
  return pages;
}

// Une chaîne de texte PDF, en UTF-16 (BOM puis octets en hexadécimal) : tout caractère passe, rien à échapper.
const chainePdf = (t) => `<FEFF${[...String(t)].map((c) => { const u = c.codePointAt(0); if (u < 0x10000) return u.toString(16).padStart(4, "0"); const v = u - 0x10000; return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16)); }).join("").toUpperCase()}>`;
const xmlEchappe = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Les métadonnées de la fiche, comme ../pdf.js les écrit : le titre ; l'auteur (le courtier) et le créateur (l'agence)
 * en version de marque seulement ; aucun producteur. Typst écrit les siennes (« Typst 0.14.2 » comme créateur, l'auteur,
 * un paquet XMP) : on les efface sur place, puis on ajoute les nôtres par une mise à jour incrémentale à la fin du
 * fichier (le dictionnaire /Info et le flux XMP redéfinis sous leur numéro, une table de références pour eux seuls,
 * /Prev vers la première). Rien des anciennes ne reste dans le fichier (relecture du 16.12.2026).
 *
 * Tout se lit dans la table de références de Typst et dans son trailer, que rien du texte de la fiche ne peut écrire :
 * le titre est dans l'objet /Info, avant la table. Chaque ancien objet s'efface jusqu'au début de l'objet suivant (ou de
 * la table) : un titre qui contiendrait « endobj » ne l'arrête pas.
 */
export function metadonnees(pdf, { titre, auteur, createur }) {
  const octets = Buffer.from(pdf); // une copie : les anciens objets s'effacent sur place
  const inattendu = (quoi) => new Error(`typst : PDF inattendu (métadonnées : ${quoi})`);
  const queue = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(octets.subarray(Math.max(0, octets.length - 64)).toString("latin1"));
  if (!queue) throw inattendu("fin");
  const debutTable = Number(queue[1]);
  const fin = octets.subarray(debutTable).toString("latin1");
  const table = /^xref\s+([\d\snf]*?)\s*trailer\s*<<([^<>]*)>>\s*startxref\s/.exec(fin);
  if (!table || debutTable >= octets.length) throw inattendu("table de références");
  // La table : des sous-sections « premier nombre », puis une ligne « décalage génération n|f » par objet.
  const decalages = new Map();
  const jetons = table[1].split(/\s+/).filter(Boolean);
  for (let k = 0; k < jetons.length;) {
    const [premier, nombre] = [Number(jetons[k]), Number(jetons[k + 1])];
    if (!Number.isInteger(premier) || !Number.isInteger(nombre) || k + 2 + 3 * nombre > jetons.length) throw inattendu("table de références");
    k += 2;
    for (let j = 0; j < nombre; j++, k += 3) if (jetons[k + 2] === "n") decalages.set(premier + j, Number(jetons[k]));
  }
  const entier = (motif) => { const m = motif.exec(table[2]); return m ? Number(m[1]) : null; };
  const [taille, racine, info] = [entier(/\/Size\s+(\d+)/), entier(/\/Root\s+(\d+)\s+0\s+R/), entier(/\/Info\s+(\d+)\s+0\s+R/)];
  if (!taille || ![racine, info].every((n) => n !== null && n > 0 && n < taille && decalages.has(n))) throw inattendu("trailer");
  // L'identifiant du fichier, tel que Typst l'écrit : deux chaînes de base64.
  const id = /\/ID\s*(\[\s*\([A-Za-z0-9+/=]{0,64}\)\s*\([A-Za-z0-9+/=]{0,64}\)\s*\])/.exec(table[2])?.[1];
  const debuts = [...decalages.values(), debutTable].sort((a, b) => a - b);
  const etendue = (n) => {
    const debut = decalages.get(n);
    const suivant = debuts.find((d) => d > debut);
    if (!octets.subarray(debut, debut + 24).toString("latin1").startsWith(`${n} 0 obj`) || suivant === undefined) throw inattendu(`objet ${n}`);
    return [debut, suivant];
  };
  // Le flux XMP : son numéro, lu dans le catalogue.
  const [debutCatalogue, finCatalogue] = etendue(racine);
  const meta = Number(/\/Metadata\s+(\d+)\s+0\s+R/.exec(octets.subarray(debutCatalogue, finCatalogue).toString("latin1"))?.[1]) || null;
  if (meta !== null && !(meta < taille && decalages.has(meta))) throw inattendu("métadonnées XMP");
  // Les anciens objets effacés : un dictionnaire vide, puis des espaces jusqu'à l'objet suivant (les décalages restent).
  for (const n of [info, ...(meta !== null ? [meta] : [])]) {
    const [debut, suivant] = etendue(n);
    const vide = `${n} 0 obj\n<<>>\nendobj\n`;
    if (vide.length > suivant - debut) throw inattendu(`objet ${n}`);
    octets.write(vide.padEnd(suivant - debut, " "), debut, "latin1");
  }
  const entrees = [`/Title ${chainePdf(titre)}`, `/Producer ${chainePdf("")}`, `/Creator ${chainePdf(createur)}`, ...(auteur ? [`/Author ${chainePdf(auteur)}`] : [])];
  const objets = [[info, `<< ${entrees.join(" ")} >>`]];
  if (meta !== null) {
    const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`
      + `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">`
      + `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEchappe(titre)}</rdf:li></rdf:Alt></dc:title>`
      + (auteur ? `<dc:creator><rdf:Seq><rdf:li>${xmlEchappe(auteur)}</rdf:li></rdf:Seq></dc:creator>` : "")
      + `<xmp:CreatorTool>${xmlEchappe(createur)}</xmp:CreatorTool><pdf:Producer></pdf:Producer><dc:format>application/pdf</dc:format>`
      + `</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>`;
    objets.push([meta, Buffer.from(xmp, "utf8")]);
  }
  const morceaux = [octets, Buffer.from("\n", "latin1")];
  let position = octets.length + 1;
  const nouveaux = [];
  for (const [n, corps] of objets) {
    const tete = typeof corps === "string" ? `${n} 0 obj\n${corps}\nendobj\n` : `${n} 0 obj\n<< /Type /Metadata /Subtype /XML /Length ${corps.length} >>\nstream\n`;
    const morceau = typeof corps === "string" ? Buffer.from(tete, "latin1") : Buffer.concat([Buffer.from(tete, "latin1"), corps, Buffer.from("\nendstream\nendobj\n", "latin1")]);
    nouveaux.push([n, position]);
    morceaux.push(morceau);
    position += morceau.length;
  }
  nouveaux.sort((a, b) => a[0] - b[0]);
  let xref = "xref\n";
  for (const [n, o] of nouveaux) xref += `${n} 1\n${String(o).padStart(10, "0")} 00000 n\r\n`;
  xref += `trailer\n<< /Size ${taille} /Root ${racine} 0 R /Info ${info} 0 R${id ? ` /ID ${id}` : ""} /Prev ${debutTable} >>\nstartxref\n${position}\n%%EOF\n`;
  morceaux.push(Buffer.from(xref, "latin1"));
  return new Uint8Array(Buffer.concat(morceaux));
}
