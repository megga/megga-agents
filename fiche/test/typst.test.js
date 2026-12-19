// Le compositeur Typst (src/typst/), celui du service (src/composer.mjs) depuis le 16.12.2026 : la même demande et le
// même bilan que pdfme (MEGGA_FICHE_MOTEUR=pdfme), le même modèle, sans page forcée avant les détails ; les textes
// entrent comme des données, jamais comme du balisage.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import zlib from "node:zlib";
import { test } from "node:test";
import { PDFDocument } from "@pdfme/pdf-lib";
import { textesAttendus as attendusPdfme } from "../src/pdf.js";
import { FLUX_MAX, FicheIntenable, composerFicheTypst, textesAttendus } from "../src/typst/pdf.mjs";
import { CARACTERES_MAX, MOT_MAX, imageLisible, tropDeTexte } from "../src/typst/commun.mjs";
import { ficheSansPrix } from "../src/sansprix.js";

const ressources = await import("../modeles/four-seasons-properties/ressources.js");

// Une photo JPEG de 8 × 6 pixels, en codage de Huffman (Typst ne lit pas le codage arithmétique).
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC3RRRXecJ//9k=";
const FICHE = {
  langue: "fr", titre: "Villa contemporaine avec vue sur le lac", adresse: "1223 Cologny", confidentiel: null, prix: "CHF 9’500’000",
  accroche: "Face au lac, une villa lumineuse.", description: ["Une villa.", ["titre", "Les extérieurs"], ["liste", ["Piscine", "Jardin"]]],
  chiffres: [{ libelle: "Chambres", valeur: "5" }, { libelle: "Surface habitable", valeur: "420 m²" }],
  details: [["Étage", "Rez"]], equipements: ["Piscine"], reference: null, photos: [],
  contact: { nom: "Agent", fonction: "Courtier", email: "agent@exemple.ch", telephone: "+41 22 000 00 00", site: "exemple.ch" },
};

const SERVICE = new URL("../src/composer.mjs", import.meta.url).pathname;
const service = (moteur) => (demande) => {
  const env = { ...process.env };
  delete env.MEGGA_FICHE_MOTEUR;
  if (moteur) env.MEGGA_FICHE_MOTEUR = moteur;
  return spawnSync("node", [SERVICE], { input: JSON.stringify(demande), env });
};
const typst = service(null);
const pdfme = service("pdfme");
const bilanDe = (r) => JSON.parse(String(r.stderr).split("\n").filter((l) => l.trim()).at(-1));
const pages = async (octets) => (await PDFDocument.load(octets)).getPageCount();
const composer = async (fiche, photos = [], options = {}) => {
  const bilan = {};
  const octets = await composerFicheTypst(fiche, photos.map((b) => Buffer.from(b, "base64")), { version: "anonyme", ressources, bilan, ...options });
  return { octets, bilan, pages: await pages(octets) };
};

test("la même demande que le service pdfme : un PDF sur la sortie, le bilan en dernière ligne", async () => {
  const demande = { modele: "four-seasons-properties", fiche: FICHE, photos: [JPEG, JPEG, JPEG], version: "marque", marque: "Agence Exemple" };
  const t = typst(demande);
  assert.equal(t.status, 0, String(t.stderr));
  assert.equal(t.stdout.subarray(0, 5).toString(), "%PDF-");
  const p = pdfme(demande);
  assert.equal(p.status, 0, String(p.stderr));
  const [bt, bp] = [bilanDe(t), bilanDe(p)];
  assert.deepEqual(bt.attendus, bp.attendus);
  assert.equal(bt.photos, 3);
  assert.equal(bt.images, bp.images);
  // Une page de pied par page, la couverture sans pied.
  assert.equal(bt.pieds.length, await pages(t.stdout));
  assert.deepEqual(bt.pieds[0], []);
  assert.deepEqual(bt.pieds[1], ["02", "AGENCE EXEMPLE"]);
});

test("les textes attendus sont ceux du service pdfme, dans chaque version", () => {
  const fiches = [FICHE, { ...FICHE, langue: "en", confidentiel: "Confidential document", description: [["liste", ["A", "B"]], "Texte."] }, ficheSansPrix(FICHE)];
  for (const f of fiches) {
    for (const marque of [true, false]) assert.deepEqual(textesAttendus(f, { marque }), attendusPdfme(f, { marque }));
  }
});

test("un modèle inconnu ou mal nommé est refusé", () => {
  for (const modele of ["inconnu", "../src", ""]) {
    const r = typst({ modele, fiche: FICHE, photos: [] });
    assert.equal(r.status, 1);
    assert.equal(r.stdout.length, 0);
  }
});

// Un PNG de 20 × 20 pixels, fait ici : ses données compressées peuvent être abîmées après coup.
function png(abimer = false) {
  const { deflateSync, crc32 } = zlib;
  const brut = Buffer.alloc(20 * (1 + 20 * 3), 120);
  for (let y = 0; y < 20; y++) brut[y * 61] = 0;
  const donnees = deflateSync(brut);
  if (abimer) for (let k = 2; k < donnees.length - 4; k++) donnees[k] ^= 0x5a;
  const morceau = (type, corps) => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), corps]);
    const n = Buffer.alloc(4); n.writeUInt32BE(corps.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(t));
    return Buffer.concat([n, t, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(20, 0); ihdr.writeUInt32BE(20, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), morceau("IHDR", ihdr), morceau("IDAT", donnees), morceau("IEND", Buffer.alloc(0))]);
}

test("une photo que Typst ne décode pas est sautée, les autres posées : la fiche part", () => {
  const jpeg = Buffer.from(JPEG, "base64");
  // La table de Huffman abîmée ; la précision passée à 12 bits.
  const huffman = Buffer.from(jpeg);
  const k = huffman.indexOf(Buffer.from([0xff, 0xc4]));
  for (let n = k + 5; n < k + 21; n++) huffman[n] = n % 2 ? 0xff : 0;
  const douze = Buffer.from(jpeg);
  douze[douze.indexOf(Buffer.from([0xff, 0xc0])) + 4] = 12;
  assert.ok(imageLisible(png()) && imageLisible(png(true)) && !imageLisible(douze));
  const photos = [JPEG, png(true), huffman, douze, png(), JPEG].map((b) => (typeof b === "string" ? b : b.toString("base64")));
  const r = typst({ modele: "four-seasons-properties", fiche: FICHE, photos, version: "anonyme" });
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(bilanDe(r).photos, 3);
  assert.equal(bilanDe(r).images, 3);
});

test("une image illisible est sautée et comptée, comme avec pdfme", () => {
  const illisible = "/9j/cGFzIHVuZSBpbWFnZQ==";
  const r = typst({ modele: "four-seasons-properties", fiche: FICHE, photos: [JPEG, illisible, JPEG], version: "anonyme" });
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(bilanDe(r).photos, 2);
  assert.equal(bilanDe(r).images, 2);
});

test("imageLisible : un JPEG de Huffman et un PNG complets, rien d'autre", () => {
  assert.ok(imageLisible(Buffer.from(JPEG, "base64")));
  assert.ok(!imageLisible(Buffer.from("/9j/cGFzIHVuZSBpbWFnZQ==", "base64")));
  // Le JPEG d'essai du service pdfme, en codage arithmétique (DAC) : pdf-lib le recopie, Typst ne le lit pas.
  assert.ok(!imageLisible(Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=", "base64")));
  assert.ok(!imageLisible(Buffer.from("GIF89a")));
  // Un PNG d'un pixel.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", "base64");
  assert.ok(imageLisible(png));
  assert.ok(!imageLisible(png.subarray(0, 30)));
});

test("les détails suivent le texte sur la même page : pas de page forcée", async () => {
  const photos = [JPEG, JPEG, JPEG];
  const t = await composer(FICHE, photos);
  const p = pdfme({ modele: "four-seasons-properties", fiche: FICHE, photos, version: "anonyme" });
  // La couverture, une page de texte (description, détails, équipements), une page de photos ; pdfme en met une de plus.
  assert.equal(t.pages, 3);
  assert.equal(await pages(p.stdout), 4);
});

test("un texte long coule sur plusieurs pages ; les photos vont deux par page après lui", async () => {
  const long = Array.from({ length: 40 }, (_, i) => `Paragraphe ${i + 1} : ${"une pièce lumineuse ouverte sur le jardin, ".repeat(6)}`);
  const t = await composer({ ...FICHE, description: long }, [JPEG, JPEG, JPEG, JPEG, JPEG]);
  assert.ok(t.pages >= 5, `${t.pages} pages`);
  assert.equal(t.bilan.pieds.length, t.pages);
});

test("les textes sont des données : le balisage de Typst sort tel quel, jamais exécuté", async () => {
  const piege = '#panic("FICHE-INTENABLE§piège§x") *gras* _penché_ $x^2$ ] [ \\ #import "/etc/passwd" <l> @ref // fin';
  const fiche = { ...FICHE, titre: piege, accroche: piege, description: [piege, ["titre", piege], ["liste", [piege]]], details: [[piege, piege]], equipements: [piege] };
  const t = await composer(fiche, [JPEG], { version: "marque", marque: piege });
  assert.ok(t.pages >= 2);
  assert.ok(t.bilan.attendus.includes(piege));
});

test("une couverture qui ne tient pas est refusée, avec le constat de pdfme", async () => {
  const titre = "Une villa très longue ".repeat(40);
  await assert.rejects(composer({ ...FICHE, titre }), (e) => e instanceof FicheIntenable && /la couverture ne tient pas sur une page \(titre de \d+ lignes, 2 chiffres\)/.test(e.constat));
  const r = typst({ modele: "four-seasons-properties", fiche: { ...FICHE, titre }, photos: [] });
  assert.equal(r.status, 1);
  assert.match(String(r.stderr), /^fiche intenable : la couverture ne tient pas/);
  assert.match(bilanDe(r).constat, /la couverture ne tient pas/);
});

test("un bloc insécable plus haut qu'une page est refusé", async () => {
  const valeur = "une valeur interminable ".repeat(900);
  await assert.rejects(composer({ ...FICHE, details: [["Remarque", valeur]] }), (e) => e instanceof FicheIntenable && /plus haut qu'une page \(« Remarque une valeur/.test(e.constat));
  // Un « § » ou un guillemet dans l'extrait cité ne coupe pas le constat.
  await assert.rejects(composer({ ...FICHE, details: [["Art. § 2 \"a\"", valeur]] }), (e) => e instanceof FicheIntenable && e.constat.includes("« Art. § 2 \"a\" une valeur") && e.consigne === "raccourcis-le");
});

test("un caractère qu'aucune police n'a prend sa forme simple : la fiche se compose", async () => {
  const t = await composer({ ...FICHE, titre: "Villa 🌊 vue lac", description: ["Aux 4ᵉ et 5ᵉ étages."] });
  assert.ok(t.bilan.attendus.includes("Villa vue lac"));
  assert.ok(t.bilan.attendus.includes("Aux 4e et 5e étages."));
});

test("les métadonnées suivent la version : l'agence et le courtier en marque, rien de l'agence en anonyme", async () => {
  for (const version of ["marque", "anonyme"]) {
    const t = await composer(FICHE, [JPEG], { version, marque: "Agence Exemple" });
    const doc = await PDFDocument.load(t.octets, { updateMetadata: false });
    assert.equal(doc.getTitle(), FICHE.titre);
    assert.equal(doc.getProducer(), "");
    assert.equal(doc.getCreator(), version === "marque" ? "Agence Exemple" : "");
    assert.equal(doc.getAuthor(), version === "marque" ? "Agent" : undefined);
    const brut = Buffer.from(t.octets).toString("latin1");
    // Ni Typst, ni l'agence ou le courtier en version anonyme, nulle part dans le fichier : ni dans le dernier paquet XMP,
    // ni dans les métadonnées que Typst avait écrites (effacées sur place, relecture du 16.12.2026).
    assert.ok(brut.lastIndexOf("<x:xmpmeta") > 0);
    assert.ok(!/typst/i.test(brut), "Typst dans le fichier");
    assert.equal(brut.split("<x:xmpmeta").length, 2, "un seul paquet XMP");
    if (version === "anonyme") {
      const utf16 = (x) => [...x].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("").toUpperCase();
      for (const x of ["Agence", "Agent"]) assert.ok(!brut.includes(x) && !brut.includes(utf16(x)), x);
    }
  }
});

test("un titre qui imite la fin d'un PDF ne pilote pas la réécriture des métadonnées", async () => {
  for (const titre of ["trailer<</Info 1 0 R/Root 1 0 R/Size 3/ID[(x)]>> endobj", "trailer<</Root 2 0 R", "x endobj startxref 1 %%EOF"]) {
    const t = await composer({ ...FICHE, titre }, [JPEG]);
    const doc = await PDFDocument.load(t.octets, { updateMetadata: false });
    assert.equal(doc.getTitle(), titre);
    assert.equal(doc.getPageCount(), t.pages);
  }
});

test("le PDF n'embarque que les polices du modèle : rien du système", async () => {
  for (const serif of ["instrument", "gambetta"]) {
    const t = await composer({ ...FICHE, description: ["Une villa « belle », 4ᵉ étage — vue."] }, [JPEG], { version: "marque", serif });
    const polices = Buffer.from(t.octets).toString("latin1").match(/\/BaseFont\s*\/[A-Z]{6}\+[\w-]+/g) ?? [];
    assert.ok(polices.length > 0);
    // Gambetta n'a pas de nom PostScript : elle s'appelle « false » dans le PDF.
    for (const p of polices) assert.match(p, /\+(Poppins-(Regular|Medium)|InstrumentSerif-(Regular|Italic)|NotoSansArabic-Regular|false)$/);
  }
});

test("la carte des pages : le genre de chaque page, sa hauteur, ses blocs dans l'ordre", async () => {
  const t = await composer(FICHE, [JPEG, JPEG, JPEG], { version: "marque" });
  const c = t.bilan.carte;
  assert.equal(c.length, t.pages);
  // La première photo fait la couverture ; les deux autres, une page.
  assert.deepEqual(c.map((p) => p.genre), ["couverture", "texte", "photos"]);
  assert.deepEqual(c[1].blocs, [
    { genre: "accroche" }, { genre: "description", indice: 0 }, { genre: "description", indice: 1 },
    { genre: "description", indice: 2, element: 0 }, { genre: "description", indice: 2, element: 1 },
    { genre: "detail", indice: 0 }, { genre: "equipements" }, { genre: "equipement", indice: 0 }, { genre: "contact" },
  ]);
  assert.ok(c[1].hauteur > 0 && c[1].hauteur < t.bilan.hauteur_utile);
  assert.deepEqual(c[2].blocs, [{ genre: "photo", indice: 1 }, { genre: "photo", indice: 2 }]);
});

const PHRASE = "Une maison de maître au cœur d'un parc arboré, avec des volumes généreux et une lumière traversante. ";
const SEUL = { ...FICHE, accroche: "", details: [], equipements: [] };
// La hauteur d'un texte seul sur sa page, dans la carte : du haut de sa première ligne à la ligne de base de la dernière.
const hauteurDe = async (bloc) => (await composer({ ...SEUL, description: [bloc] })).bilan.carte[1].hauteur;
// Le bloc de tête de chaque page de texte, après la première, et la page d'avant.
const tetesDePage = (carte) => carte.filter((p) => p.genre === "texte").map((p, i, texte) => [texte[i - 1], p]).slice(1);

test("un paragraphe ne se coupe plus : s'il ne tient pas, il passe entier à la page suivante, et seulement alors", async () => {
  // Des paragraphes de longueurs variées : chaque page finit sur un cas différent.
  const longueurs = [2, 3, 4, 5, 6, 7, 8];
  const hauteurs = new Map();
  for (const r of longueurs) hauteurs.set(PHRASE.repeat(r).trim(), await hauteurDe(PHRASE.repeat(r).trim()));
  let passes = 0;
  for (let n = 1; n <= 8; n++) {
    const description = Array.from({ length: 24 }, (_, i) => PHRASE.repeat(longueurs[(i * n) % 7]).trim());
    const { bilan } = await composer({ ...SEUL, description });
    for (const p of bilan.carte) assert.ok(!p.blocs.some((b) => b.suite), `n=${n}, page ${p.page} : un paragraphe coupé`);
    for (const [avant, p] of tetesDePage(bilan.carte)) {
      const [tete] = p.blocs;
      // La page s'ouvre sur un paragraphe entier, qui ne tenait pas sous le dernier de la page d'avant (l'écart compris).
      assert.equal(typeof p.ecart_avant, "number", `n=${n}, page ${p.page}`);
      const h = hauteurs.get(description[tete.indice]);
      assert.ok(avant.hauteur + p.ecart_avant + h > bilan.hauteur_utile, `n=${n}, page ${p.page} : il tenait (${avant.hauteur} + ${p.ecart_avant} + ${h})`);
      passes += 1;
    }
  }
  assert.ok(passes >= 12, `${passes} paragraphes passés à la page suivante seulement`);
});

test("une puce non plus : celle qui ne tient pas passe entière à la page suivante", async () => {
  const puces = Array.from({ length: 40 }, (_, i) => PHRASE.repeat(2 + (i % 6)).trim());
  for (const accroche of ["", PHRASE.repeat(3), PHRASE.repeat(5)]) {
    const { bilan } = await composer({ ...SEUL, accroche, description: [["liste", puces]] });
    const tetes = tetesDePage(bilan.carte);
    assert.ok(tetes.length >= 2);
    for (const p of bilan.carte) assert.ok(!p.blocs.some((b) => b.suite), `page ${p.page} : une puce coupée`);
    for (const [avant, p] of tetes) {
      const [tete] = p.blocs;
      assert.equal(tete.genre, "description");
      // Une puce entière : l'écart d'une puce à la suivante, et la hauteur de la puce sous la dernière de la page d'avant.
      assert.ok(Math.abs(p.ecart_avant - (15 - 9.4)) < 1e-6, `page ${p.page} : ${p.ecart_avant}`);
      const h = await hauteurDe(["liste", [puces[tete.element]]]);
      assert.ok(avant.hauteur + p.ecart_avant + h > bilan.hauteur_utile, `page ${p.page} : la puce ${tete.element} tenait`);
    }
  }
});

// La fin d'un texte coupé, sur la page où il finit (sa `hauteur` : jusqu'où il y descend), et la hauteur de trois lignes.
const finsCoupees = (carte) => carte.flatMap((p) => p.blocs.filter((b) => b.suite && b.hauteur !== undefined));
const TROIS_LIGNES = 2 * 15 + 9.4;
const deuxLignes = (n) => Array.from({ length: n }, () => PHRASE.repeat(2).trim());

test("un paragraphe plus haut qu'une page se coupe encore, jamais une ou deux lignes seules en haut d'une page", async () => {
  // 49 et 50 lignes (une phrase par ligne ; une page en porte 48), sous n paragraphes de deux lignes : de la première
  // ligne de la page 2 (n = 0 : 48 lignes y tiennent, et la fin n'en aurait qu'une ou deux) à sa dernière (n = 18).
  for (const lignes of [49, 50]) {
    for (let n = 0; n <= 18; n++) {
      const { bilan } = await composer({ ...SEUL, description: [...deuxLignes(n), PHRASE.repeat(lignes).trim(), "Fin."] });
      const fins = finsCoupees(bilan.carte);
      assert.equal(fins.length, 1, `${lignes} lignes, n=${n}`);
      assert.equal(fins[0].indice, n);
      assert.ok(fins[0].hauteur >= TROIS_LIGNES - 0.5, `${lignes} lignes, n=${n} : ${JSON.stringify(fins[0])}`);
    }
  }
});

test("un texte repoussé à la page suivante, ou sur trois pages, ne finit pas non plus sur une ou deux lignes seules", async () => {
  // Sous douze paragraphes de deux lignes et dix d'une, le texte commence à 8,3 points du bas de la page 2 : aucune
  // ligne n'y tient, il commence en haut de la page 3. Puis de 94 à 99 lignes, en haut de la page 2, sous un paragraphe,
  // et sur sa dernière ligne (n = 18), que Typst passe à la page suivante.
  const bas = [...deuxLignes(12), ...Array.from({ length: 10 }, () => "Vue sur le lac.")];
  const cas = [[bas, 49], [bas, 50], ...[0, 1, 18].flatMap((n) => [94, 95, 96, 97, 98, 99].map((lignes) => [deuxLignes(n), lignes]))];
  for (const [avant, lignes] of cas) {
    const { bilan } = await composer({ ...SEUL, description: [...avant, PHRASE.repeat(lignes).trim(), "Fin."] });
    const fins = finsCoupees(bilan.carte);
    assert.equal(fins.length, 1, `${lignes} lignes après ${avant.length} paragraphes`);
    assert.equal(fins[0].indice, avant.length);
    assert.ok(fins[0].hauteur >= TROIS_LIGNES - 0.5, `${lignes} lignes après ${avant.length} paragraphes : ${JSON.stringify(fins[0])}`);
  }
});

test("l'intertitre suit son paragraphe à la page suivante ; avec lui plus haut qu'une page, le paragraphe se coupe sous lui", async () => {
  // Des intertitres suivis d'un paragraphe, à toutes les hauteurs du bas de la page.
  let pousses = 0;
  for (let n = 0; n < 6; n++) {
    const description = [PHRASE.repeat(1 + n).trim()];
    for (let i = 0; i < 18; i++) description.push(["titre", "Les extérieurs"], PHRASE.repeat(2 + ((i * (n + 2)) % 6)).trim());
    const { bilan } = await composer({ ...SEUL, description });
    const pageDe = (indice) => bilan.carte.find((p) => p.blocs.some((b) => b.genre === "description" && b.indice === indice && !b.suite)).page;
    for (let k = 1; k < description.length; k += 2) assert.equal(pageDe(k), pageDe(k + 1), `n=${n} : l'intertitre ${k} reste seul`);
    pousses += tetesDePage(bilan.carte).filter(([, p]) => Array.isArray(description[p.blocs[0].indice])).length;
  }
  assert.ok(pousses >= 3, `${pousses} intertitres en tête de page seulement`);
  // Un paragraphe qui tient seul sur une page, mais pas avec son intertitre (47 lignes) : il se coupe sous l'intertitre,
  // qui ne quitte pas le haut de la page, et jamais une page ne le porte seul.
  const presque = PHRASE.repeat(47).trim();
  const { bilan } = await composer({ ...SEUL, description: [["titre", "Les extérieurs"], presque] });
  const h = await hauteurDe(presque);
  // L'intertitre : une ligne de 17 points (Instrument Serif), puis l'écart jusqu'au haut du paragraphe.
  const avecIntertitre = h + 17 + (17 + 6.5 - 9.4);
  assert.ok(h <= bilan.hauteur_utile && avecIntertitre > bilan.hauteur_utile, `${h}, ${avecIntertitre}`);
  assert.deepEqual(bilan.carte[1].blocs, [{ genre: "description", indice: 0 }, { genre: "description", indice: 1 }]);
  const [suite] = bilan.carte[2].blocs;
  assert.ok(suite.suite && suite.indice === 1 && suite.hauteur >= 2 * 15 + 9.4 - 0.5, JSON.stringify(suite));
});

test("devant un texte plus haut qu'une page, l'intertitre ne finit jamais une page : sans deux lignes sous lui, il passe à la suivante avec le texte", async () => {
  // L'intertitre sous u paragraphes d'une ligne et un de b lignes : il tombe tous les 3 points dans le bas de la page 2.
  // Le texte qui le suit (47 lignes) tient sur une page, mais pas avec lui ; en paragraphe, et en puce.
  const long = PHRASE.repeat(47).trim();
  let pousses = 0;
  for (const [serif, texte] of [["instrument", long], ["gambetta", long], ["instrument", ["liste", [long, "Vue sur le lac."]]]]) {
    for (let u = 0; u <= 4; u++) {
      for (let b = 42 - 2 * u; b <= 46 - 2 * u; b++) {
        const avant = [...Array.from({ length: u }, () => "Vue sur le lac."), PHRASE.repeat(b).trim()];
        const { bilan } = await composer({ ...SEUL, description: [...avant, ["titre", "Les extérieurs"], texte, "Fin."] }, [], { serif });
        const pageDe = (indice) => bilan.carte.find((p) => p.blocs.some((x) => x.genre === "description" && x.indice === indice && !x.suite && (x.element ?? 0) === 0)).page;
        const page = pageDe(u + 1);
        assert.equal(page, pageDe(u + 2), `${serif}, u=${u}, b=${b} : l'intertitre reste seul en bas de la page ${page}`);
        // Un intertitre en tête de page, qui tenait seul en bas de la page d'avant (une ligne de 17 ou 13,5 points).
        const p = bilan.carte[page - 1];
        const h = serif === "instrument" ? 17 : 13.5;
        if (p.blocs[0].indice === u + 1 && bilan.carte[page - 2].hauteur + p.ecart_avant + h <= bilan.hauteur_utile) pousses += 1;
      }
    }
  }
  assert.ok(pousses >= 24, `${pousses} intertitres passés à la page suivante seulement`);
});

test("le tableau des détails ne se coupe plus : s'il ne tient pas en bas d'une page, il passe entier à la suivante", async () => {
  // Le cas du 19.12.2026 : une villa à cinq lignes, « Type » restait seul en bas d'une page, le reste sur la suivante.
  const details = [["Type", "Villa"], ["Pièces", "8"], ["Chambres", "5"], ["Surface habitable", "420 m²"], ["Surface du terrain", "1 800 m²"]];
  const tableau = (await composer({ ...SEUL, description: [], details })).bilan.carte[1].hauteur;
  let passes = 0;
  for (let r = 1; r <= 12; r++) {
    const description = [...Array.from({ length: 6 }, () => PHRASE.repeat(5).trim()), PHRASE.repeat(r).trim()];
    const { bilan } = await composer({ ...SEUL, description, details });
    const pages = bilan.carte.filter((p) => p.blocs.some((b) => b.genre === "detail"));
    assert.deepEqual(pages.map((p) => p.blocs.filter((b) => b.genre === "detail").length), [5], `r=${r} : le tableau coupé`);
    const [p] = pages;
    if (p.blocs[0].genre !== "detail") continue;
    // Il ouvre sa page parce qu'il ne tenait pas sous le texte de la page d'avant (l'écart compris).
    const avant = bilan.carte[p.page - 2];
    assert.ok(avant.hauteur + p.ecart_avant + tableau > bilan.hauteur_utile, `r=${r} : il tenait (${avant.hauteur} + ${p.ecart_avant} + ${tableau})`);
    passes += 1;
  }
  assert.ok(passes >= 1, "le tableau n'est jamais passé à la page suivante");
});

test("une fiche de plus de FLUX_MAX éléments est refusée clairement", async () => {
  const puces = Array.from({ length: FLUX_MAX + 1 }, (_, i) => `Puce ${i}`);
  await assert.rejects(composer({ ...FICHE, description: [["liste", puces]] }), (e) => e instanceof FicheIntenable && new RegExp(`trop de paragraphes, puces, détails et équipements \\(40\\d, ${FLUX_MAX} au plus\\)`).test(e.constat));
});

test("une fiche de plus de CARACTERES_MAX caractères, ou un mot de plus de MOT_MAX, est refusée clairement, par les deux moteurs", () => {
  // Relecture du 16.12.2026 : 990 puces d'un mot de 300 lettres montaient Typst à 1,24 Go, un mot de 100 000 lettres à 487 Mo.
  const longue = { ...FICHE, description: Array.from({ length: 41 }, () => "mot ".repeat(250).trim()) };
  const mot = { ...FICHE, description: ["Une villa " + "a".repeat(MOT_MAX + 1) + " au bord du lac."] };
  for (const composer of [typst, pdfme]) {
    for (const [fiche, constat] of [[longue, /^la fiche a trop de texte \(4\d{4} caractères, 40000 au plus\)$/], [mot, new RegExp(`^un mot de la fiche a ${MOT_MAX + 1} caractères sans espace`)]]) {
      const r = composer({ modele: "four-seasons-properties", fiche, photos: [], version: "anonyme" });
      assert.equal(r.status, 1);
      assert.match(String(r.stdout), /^$/);
      assert.match(bilanDe(r).constat, constat);
    }
  }
  // Juste sous les plafonds, elle part ; le contact (son adresse de site, longue) ne compte pas comme un mot.
  const juste = { ...FICHE, description: ["a".repeat(MOT_MAX)], contact: { ...FICHE.contact, site: "exemple.ch/fr/biens/" + "x".repeat(MOT_MAX) } };
  assert.equal(tropDeTexte(juste, { marque: true }), null);
  assert.equal(typst({ modele: "four-seasons-properties", fiche: juste, photos: [], version: "marque" }).status, 0);
  const total = textesAttendus(longue, { marque: false }).reduce((n, t) => n + [...t].length, 0);
  assert.ok(total > CARACTERES_MAX && total < CARACTERES_MAX + 2000);
});

test("le serif Gambetta : le titre et le prix s'y composent", async () => {
  const t = await composer(FICHE, [JPEG], { version: "marque", serif: "gambetta" });
  const polices = Buffer.from(t.octets).toString("latin1").match(/\/BaseFont\s*\/[A-Z]{6}\+([\w-]+)/g) ?? [];
  // Gambetta n'a pas de nom PostScript : sa police s'appelle « false » dans le PDF, avec pdfme comme avec Typst.
  assert.ok(polices.some((p) => /\+false$/.test(p)), polices.join(" "));
  assert.ok(!polices.some((p) => /Instrument/.test(p)), polices.join(" "));
});

test("une fiche en arabe passe par pdfme : son texte se relit, le contrôle avant envoi la laisse partir", () => {
  const fiche = { ...FICHE, description: ["فيلا فاخرة مع إطلالة على البحيرة"] };
  const r = typst({ modele: "four-seasons-properties", fiche, photos: [JPEG], version: "anonyme" });
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(bilanDe(r).moteur, "pdfme");
  assert.equal(bilanDe(typst({ modele: "four-seasons-properties", fiche: FICHE, photos: [], version: "anonyme" })).moteur, "typst");
  // Une espace sans chasse (U+FEFF), ou de l'arabe dans un champ que la fiche n'imprime pas, ne l'envoie pas à pdfme.
  for (const fiche of [{ ...FICHE, titre: "Villa\uFEFF vue lac" }, { ...FICHE, reference: "فيلا", photos: ["فيلا.jpg"] }]) {
    assert.equal(bilanDe(typst({ modele: "four-seasons-properties", fiche, photos: [], version: "anonyme" })).moteur, "typst");
  }
  // Le contact en arabe : imprimé en version de marque seulement.
  const contact = { ...FICHE, contact: { ...FICHE.contact, nom: "فيلا" } };
  assert.equal(bilanDe(typst({ modele: "four-seasons-properties", fiche: contact, photos: [], version: "marque" })).moteur, "pdfme");
  assert.equal(bilanDe(typst({ modele: "four-seasons-properties", fiche: contact, photos: [], version: "anonyme" })).moteur, "typst");
});
