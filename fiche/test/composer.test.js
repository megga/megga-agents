// Le gabarit pdfme, gardé derrière MEGGA_FICHE_MOTEUR=pdfme : une demande JSON en entrée, un PDF en sortie.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@pdfme/pdf-lib";
import { FicheIntenable, composerFiche, textesAttendus } from "../src/pdf.js";

const ressources = await import("../modeles/four-seasons-properties/ressources.js");

// Une photo JPEG de 1 × 1 pixel.
const JPEG = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=";
const FICHE = {
  langue: "fr", titre: "Villa contemporaine avec vue sur le lac", adresse: "1223 Cologny", confidentiel: null, prix: "CHF 9’500’000",
  accroche: "Face au lac, une villa lumineuse.", description: ["Une villa.", ["liste", ["Piscine", "Jardin"]]],
  chiffres: [{ libelle: "Chambres", valeur: "5" }, { libelle: "Surface habitable", valeur: "420 m²" }],
  details: [["Étage", "Rez"]], equipements: ["Piscine"], reference: null, photos: [],
  contact: { nom: "Agent", fonction: "Courtier", email: "agent@exemple.ch", telephone: "+41 22 000 00 00", site: "exemple.ch" },
};

// Le service avec MEGGA_FICHE_MOTEUR=pdfme : le retour en arrière (Typst compose par défaut, test/typst.test.js).
const composer = (demande) => spawnSync("node", [new URL("../src/composer.mjs", import.meta.url).pathname], { input: JSON.stringify(demande), env: { ...process.env, MEGGA_FICHE_MOTEUR: "pdfme" } });
const bilanDe = (r) => JSON.parse(String(r.stderr).split("\n").filter((l) => l.trim()).at(-1));
const pdfDe = async (fiche, photos = [], options = {}) => {
  const trace = [];
  const bilan = {};
  const octets = await composerFiche(fiche, photos.map((b) => Buffer.from(b, "base64")), { version: "anonyme", ressources, trace, bilan, ...options });
  return { octets, trace, bilan, doc: await PDFDocument.load(octets) };
};

test("une fiche de marque, puis anonyme et sans prix", async () => {
  const marque = composer({ modele: "four-seasons-properties", fiche: FICHE, photos: [JPEG, JPEG], version: "marque", marque: "Agence Exemple" });
  assert.equal(marque.status, 0, String(marque.stderr));
  assert.equal(marque.stdout.subarray(0, 5).toString(), "%PDF-");
  assert.equal((await PDFDocument.load(marque.stdout)).getCreator(), "Agence Exemple");
  assert.ok(bilanDe(marque).attendus.includes("Agent"));
  const anonyme = composer({ modele: "four-seasons-properties", fiche: { ...FICHE, contact: null }, photos: [JPEG], version: "anonyme", sans_prix: true, marque: "Agence Exemple" });
  assert.equal(anonyme.status, 0, String(anonyme.stderr));
  assert.ok(!anonyme.stdout.includes(Buffer.from("Agence Exemple")));
  assert.equal((await PDFDocument.load(anonyme.stdout)).getCreator(), "");
  const b = bilanDe(anonyme);
  assert.ok(!b.attendus.some((t) => /9’500’000|Agent|Agence/.test(t)), JSON.stringify(b.attendus));
  assert.ok(!b.pieds.flat().length || b.pieds.flat().every((p) => /^\d\d$/.test(p)));
});

test("un modèle inconnu ou mal nommé est refusé", () => {
  for (const modele of ["inconnu", "../src", ""]) {
    const r = composer({ modele, fiche: FICHE, photos: [] });
    assert.equal(r.status, 1);
    assert.equal(r.stdout.length, 0);
  }
});

test("le bilan dit les photos vraiment posées : une image illisible est sautée", () => {
  const illisible = "/9j/cGFzIHVuZSBpbWFnZQ=="; // l'en-tête d'un JPEG, puis rien d'une image
  const r = composer({ modele: "four-seasons-properties", fiche: FICHE, photos: [JPEG, illisible, JPEG], version: "anonyme" });
  assert.equal(r.status, 0, String(r.stderr));
  const b = bilanDe(r);
  assert.equal(b.photos, 2);
  assert.equal(b.images, 2);
});

test("plus de quatre chiffres : tous sur la couverture, en rangées", async () => {
  const chiffres = ["Surface habitable", "Chambres", "Salles de bains", "Pièces", "Surface du terrain", "Année de construction"].map((libelle, i) => ({ libelle, valeur: String(1000 + i) }));
  const { trace, bilan, doc } = await pdfDe({ ...FICHE, chiffres });
  for (const c of chiffres) {
    assert.ok(trace.includes(c.libelle.toUpperCase()), c.libelle);
    assert.ok(trace.includes(c.valeur), c.valeur);
    assert.ok(bilan.attendus.includes(`${c.libelle.toUpperCase()} ${c.valeur}`));
  }
  // Tout sur la couverture : le texte commence à la page 2, les détails n'ont pas pris les chiffres.
  assert.ok(trace.indexOf("1005") < trace.indexOf("Face au lac, une villa lumineuse."));
  assert.equal(doc.getPageCount(), 3);
});

test("un équipement long et un titre long s'écrivent entiers, sur plusieurs lignes", async () => {
  const long = "Domotique complète avec pilotage à distance du chauffage, de l’éclairage, des stores et de l’alarme depuis le téléphone";
  const titre = "Propriété d’exception de onze pièces avec piscine intérieure, spa, court de tennis, maison de gardien et vue panoramique sur le lac Léman";
  const { trace } = await pdfDe({ ...FICHE, titre, equipements: [long, "Piscine", "Cave à vin"] });
  assert.ok(trace.includes(long));
  assert.ok(trace.includes(titre));
});

test("une description très longue passe sur plusieurs pages, la même marge haute sur chacune", async () => {
  const paragraphes = Array.from({ length: 30 }, (_, i) => `Paragraphe ${i + 1}. ` + "Une phrase de la description d’un bien d’exception à Genève, 600 m², CHF 1’000’000. ".repeat(6));
  const { trace, doc, bilan } = await pdfDe({ ...FICHE, description: paragraphes, details: [], equipements: [] });
  for (const p of paragraphes) assert.ok(trace.includes(p.trim()));
  assert.ok(doc.getPageCount() >= 4, String(doc.getPageCount()));
  assert.equal(bilan.pieds.length, doc.getPageCount());
});

test("les photos, deux par page après le texte", async () => {
  const { doc, bilan } = await pdfDe(FICHE, [JPEG, JPEG, JPEG, JPEG, JPEG, JPEG]);
  // couverture, texte, détails, puis cinq photos sur trois pages
  assert.equal(bilan.photos, 6);
  assert.equal(doc.getPageCount(), 3 + 3);
});

test("une couverture qui ne tient pas est refusée, sans rien couper", async () => {
  const titre = "Un titre sans fin ".repeat(40);
  await assert.rejects(pdfDe({ ...FICHE, titre }), (e) => e instanceof FicheIntenable && /couverture ne tient pas/.test(e.message));
  const r = composer({ modele: "four-seasons-properties", fiche: { ...FICHE, titre }, photos: [], version: "anonyme" });
  assert.equal(r.status, 1);
  assert.match(String(r.stderr), /^fiche intenable : la couverture ne tient pas.* : raccourcis le titre/);
  // Le constat seul en dernière ligne, sans la consigne à l'agent : c'est ce que le courtier peut lire.
  const { constat } = bilanDe(r);
  assert.match(constat, /^la couverture ne tient pas sur une page \(titre de \d+ lignes, \d+ chiffres\)$/);
});

test("un caractère qu'aucune police n'a prend sa forme simple, ou est retiré : la fiche se compose", async () => {
  // 10.12.2026 : le « 4ᵉ et 5ᵉ » des étages de Greg arrêtait la fiche.
  const { trace, bilan } = await pdfDe({ ...FICHE, description: ["Vue mer 🌊 imprenable."], details: [["Étages", "4ᵉ et 5ᵉ"]] });
  assert.ok(trace.includes("4e et 5e") && bilan.attendus.includes("Étages 4e et 5e"), JSON.stringify(bilan.attendus));
  assert.ok(trace.includes("Vue mer imprenable.") && !trace.some((t) => /🌊|ᵉ/.test(t)));
});

test("les polices : accents, apostrophe typographique, m², CHF, latin étendu et arabe", async () => {
  const description = ["L’été à Genève : « déjà vu », œuvre, 600 m², CHF 1’000’000.", "Łódź, Šibenik, Čakovec.", "فيلا فاخرة مع إطلالة على البحيرة"];
  const { trace } = await pdfDe({ ...FICHE, titre: "Villa de 600 m² à Genève", description });
  for (const t of description) assert.ok(trace.includes(t), t);
  assert.ok(trace.includes("Villa de 600 m² à Genève"));
});

test("le latin étendu reste en Poppins et en Instrument Serif, sans police de repli", async () => {
  const { doc } = await pdfDe({ ...FICHE, titre: "Villa à Łódź, Šibenik", description: ["Łódź, Šibenik, Čakovec, Győr, Brașov."] });
  const polices = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && String(o.get(PDFName.of("Type"))) === "/Font") polices.push(String(o.get(PDFName.of("BaseFont"))));
  }
  assert.ok(polices.length && polices.every((p) => /Poppins|InstrumentSerif/.test(p)), polices.join(" "));
});

test("les textes attendus suivent la version : rien du contact ni du prix dans la fiche partenaire", () => {
  const a = textesAttendus({ ...FICHE, prix: "" }, { marque: false });
  assert.ok(!a.includes("Agent") && !a.includes("CHF 9’500’000"));
  assert.ok(a.includes("Une villa.") && a.includes("Piscine") && a.includes("Étage Rez") && a.includes("CHAMBRES 5"));
});

test("les textes attendus suivent l'ordre de pose : adresse, titre, cases, prix, texte, détails, équipements, contact", async () => {
  const trace = [];
  const bilan = {};
  await composerFiche(FICHE, [], { version: "marque", ressources, trace, bilan, marque: "Agence Exemple" });
  // Chaque texte attendu se retrouve dans ce qui est posé (la trace), dans le même ordre ; une case et une ligne des
  // détails y sont deux ou trois textes qui se suivent.
  const pose = trace.join("\u0000");
  const morceaux = { "CHAMBRES 5": ["CHAMBRES", "5"], "SURFACE HABITABLE 420 m²": ["SURFACE HABITABLE", "420", "m²"], "Étage Rez": ["Étage", "Rez"] };
  let curseur = 0;
  for (const a of bilan.attendus) {
    const i = pose.indexOf((morceaux[a] || [a]).join("\u0000"), curseur);
    assert.ok(i >= 0, a);
    curseur = i + 1;
  }
});

test("des accolades et une expression dans les textes sortent telles quelles, en temps normal", async () => {
  // pdfme évalue les expressions entre accolades dès qu'un schéma est en lecture seule (les pieds de page l'étaient
  // jusqu'au 10.12.2026) : cette expression y prenait plus de 10 secondes. Aucun schéma de la fiche ne l'est plus.
  const piege = "{Array(30000000).fill(1).map((x) => x * 2).length}";
  const fiche = { ...FICHE, titre: `Villa ${piege}`, description: [`Une villa ${piege} {currentPage} {totalPages}.`], details: [["Lac", `200 mètres ${piege}`]] };
  const debut = performance.now();
  const { trace, bilan } = await pdfDe(fiche, [], { version: "marque", marque: "Agence {1+1}" });
  const duree = performance.now() - debut;
  assert.ok(duree < 3000, `${Math.round(duree)} ms`);
  for (const t of [`Villa ${piege}`, `Une villa ${piege} {currentPage} {totalPages}.`, `200 mètres ${piege}`]) assert.ok(trace.includes(t), t);
  // Les pieds aussi : la marque y est posée en texte simple.
  assert.ok(bilan.pieds.length > 1 && bilan.pieds.slice(1).every((p) => p[1] === "AGENCE {1+1}"));
});

test("les caractères invisibles d'un copier-coller sont retirés, les liants gardés dans l'arabe", async () => {
  const invisibles = "​‌‍‎‏‪‫‬‭‮⁠⁡⁢⁣⁤﻿";
  const fiche = { ...FICHE, titre: `﻿Villa${invisibles} avec vue`, description: ["Une​ villa‪ lumineuse‬."], details: [["Lac‎", "200⁠ mètres"]], equipements: ["Piscine‍"] };
  const { trace, bilan } = await pdfDe(fiche);
  for (const t of ["Villa avec vue", "Une villa lumineuse.", "Lac", "200 mètres", "Piscine"]) assert.ok(trace.includes(t), t);
  assert.ok(bilan.attendus.includes("Villa avec vue") && bilan.attendus.includes("Lac 200 mètres"));
  const arabe = "فيلا‌فاخرة";
  const { trace: t2 } = await pdfDe({ ...FICHE, description: [arabe + "‏"] });
  assert.ok(t2.includes(arabe));
});

test("les isolats de direction d'un nom copié de WhatsApp sont retirés ; U+2028 et U+2029 sont des espaces", async () => {
  const fiche = { ...FICHE, titre: "Villa de \u2068Jean Dupont\u2069", accroche: "Face au \u2066lac\u2069, \u2067une villa\u2069.",
    description: ["Ligne un\u2028ligne deux\u2029fin."] };
  const { trace, bilan } = await pdfDe(fiche);
  assert.ok(trace.includes("Villa de Jean Dupont"), JSON.stringify(trace));
  assert.ok(trace.includes("Ligne un ligne deux fin."), JSON.stringify(trace));
  assert.ok(bilan.attendus.includes("Villa de Jean Dupont") && bilan.attendus.includes("Ligne un ligne deux fin."));
  assert.ok(!bilan.attendus.some((t) => /[\u2028\u2029\u2066-\u2069]/.test(t)));
});

test("un texte arabe avec un chiffre et une parenthèse : l'arabe n'est pas prêt, et c'est dit", async () => {
  await assert.rejects(pdfDe({ ...FICHE, description: ["فيلا فاخرة مع 5 غرف (كبيرة)"] }),
    (e) => e instanceof FicheIntenable && /ne sait pas encore composer l'arabe/.test(e.message) && !/mêle/.test(e.message));
});
