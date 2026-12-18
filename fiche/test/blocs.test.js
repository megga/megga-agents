// Les blocs de la description du 16.12.2026 (décision de Julien) : ["saut"], un saut de page ; ["details"] et
// ["equipements"], la place du tableau des détails et celle des équipements. Typst les dessine dans l'ordre de la
// description et les note dans la carte des pages ; pdfme (l'arabe, MEGGA_FICHE_MOTEUR=pdfme) dans le même ordre.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { PDFDocument } from "@pdfme/pdf-lib";
import { composerFiche, textesAttendus as attendusPdfme } from "../src/pdf.js";
import { FLUX_MAX, FicheIntenable, composerFicheTypst, textesAttendus } from "../src/typst/pdf.mjs";

const ressources = await import("../modeles/four-seasons-properties/ressources.js");

const FICHE = {
  langue: "fr", titre: "Villa contemporaine avec vue sur le lac", adresse: "1223 Cologny", confidentiel: null, prix: "CHF 9’500’000",
  accroche: "", description: ["Une villa.", ["titre", "Les extérieurs"], ["liste", ["Piscine", "Jardin"]], "La suite."],
  chiffres: [{ libelle: "Chambres", valeur: "5" }],
  details: [["Étage", "Rez"], ["Vue", "Lac"]], equipements: ["Piscine", "Cave", "Spa", "Sauna"], reference: null, photos: [],
  contact: { nom: "Agent", fonction: "Courtier", email: "agent@exemple.ch", telephone: "+41 22 000 00 00", site: "exemple.ch" },
};
const avec = (description, autre = {}) => ({ ...FICHE, description, ...autre });

const SERVICE = new URL("../src/composer.mjs", import.meta.url).pathname;
const service = (moteur) => (fiche, version = "anonyme") => {
  const env = { ...process.env };
  delete env.MEGGA_FICHE_MOTEUR;
  if (moteur) env.MEGGA_FICHE_MOTEUR = moteur;
  return spawnSync("node", [SERVICE], { input: JSON.stringify({ modele: "four-seasons-properties", fiche, photos: [], version }), env });
};
const typst = service(null);
const pdfme = service("pdfme");
const bilanDe = (r) => JSON.parse(String(r.stderr).split("\n").filter((l) => l.trim()).at(-1));
const pages = async (octets) => (await PDFDocument.load(octets)).getPageCount();
const composer = async (fiche, version = "anonyme") => {
  const bilan = {};
  const octets = await composerFicheTypst(fiche, [], { version, ressources, bilan });
  return { octets, bilan, pages: await pages(octets), texte: bilan.carte.filter((p) => p.genre === "texte") };
};
// Les blocs d'une page de la carte, en court : « d0 » (description), « t0 » (détail), « e » (tête des équipements),
// « q0 » (équipement), « s1 » (saut), « c » (contact).
const court = (p) => p.blocs.map((b) => ({ description: `d${b.indice}${b.element !== undefined ? `.${b.element}` : ""}`, detail: `t${b.indice}`,
  equipements: "e", equipement: `q${b.indice}`, saut: `s${b.indice}`, contact: "c", accroche: "a" })[b.genre]);

test("sans les nouveaux blocs, rien ne change : les détails puis les équipements après le texte, sans saut", async () => {
  const t = await composer(FICHE, "marque");
  assert.equal(t.texte.length, 1);
  assert.deepEqual(court(t.texte[0]), ["d0", "d1", "d2.0", "d2.1", "d3", "t0", "t1", "e", "q0", "q1", "q2", "q3", "c"]);
  assert.equal(t.bilan.sauts, undefined);
  assert.ok(!("saut" in t.texte[0]));
});

test("un saut au milieu du texte ouvre une page, que la carte marque", async () => {
  const t = await composer(avec(["Une villa.", ["saut"], ["titre", "Les extérieurs"], "La suite."]));
  assert.equal(t.texte.length, 2);
  assert.deepEqual(court(t.texte[0]), ["d0"]);
  assert.deepEqual(court(t.texte[1]), ["s1", "d2", "d3", "t0", "t1", "e", "q0", "q1", "q2", "q3"]);
  assert.equal(t.texte[1].saut, true);
  assert.equal(t.texte[1].ecart_avant, null);
  assert.ok(!("saut" in t.texte[0]));
  assert.deepEqual(t.bilan.sauts, [{ indice: 1, avant: { genre: "texte", texte: "Les extérieurs" } }]);
});

test("un saut juste avant les détails : les détails ouvrent la page, sans page vide", async () => {
  for (const description of [["Une villa.", ["saut"]], ["Une villa.", ["saut"], ["details"]]]) {
    const t = await composer(avec(description), "marque");
    assert.equal(t.texte.length, 2, JSON.stringify(description));
    assert.deepEqual(court(t.texte[1]), ["s1", "t0", "t1", "e", "q0", "q1", "q2", "q3", "c"]);
    assert.equal(t.texte[1].saut, true);
  }
});

test("les détails placés avant un intertitre, les équipements avant les détails", async () => {
  const t = await composer(avec(["Une villa.", ["details"], ["titre", "Les extérieurs"], "La suite."]));
  assert.deepEqual(court(t.texte[0]), ["d0", "t0", "t1", "d2", "d3", "e", "q0", "q1", "q2", "q3"]);
  const u = await composer(avec(["Une villa.", ["equipements"], ["details"], "La suite."]), "marque");
  assert.deepEqual(court(u.texte[0]), ["d0", "e", "q0", "q1", "q2", "q3", "t0", "t1", "d3", "c"]);
  // Les équipements placés, les détails non : les détails restent après le texte.
  const v = await composer(avec(["Une villa.", ["equipements"], "La suite."]));
  assert.deepEqual(court(v.texte[0]), ["d0", "e", "q0", "q1", "q2", "q3", "d2", "t0", "t1"]);
  // Les textes attendus suivent cet ordre, les mêmes pour les deux moteurs.
  assert.deepEqual(textesAttendus(avec(["Une villa.", ["equipements"], ["details"], "La suite."]), { marque: false }).slice(-8),
    ["ÉQUIPEMENTS ET PRESTATIONS", "Piscine", "Cave", "Spa", "Sauna", "Étage Rez", "Vue Lac", "La suite."]);
});

test("deux sauts de suite n'en font qu'un ; un saut en tête du texte, ou sans rien après lui, aucun", async () => {
  const simple = await composer(avec(["Une villa.", ["saut"], "La suite."]));
  const double = await composer(avec(["Une villa.", ["saut"], ["saut"], "La suite."]));
  assert.equal(double.pages, simple.pages);
  assert.deepEqual(double.bilan.sauts.map((s) => s.indice), [1]);
  assert.deepEqual(court(double.texte[1]).slice(0, 2), ["s1", "d3"]);
  const tete = await composer(avec([["saut"], "Une villa.", "La suite."]));
  const sans = await composer(avec(["Une villa.", "La suite."]));
  assert.equal(tete.pages, sans.pages);
  assert.equal(tete.bilan.sauts, undefined);
  assert.ok(!court(tete.texte[0]).some((b) => b.startsWith("s")));
  // L'accroche ouvre le texte : un saut en tête de la description vient après elle, et ouvre une page.
  const accroche = await composer(avec([["saut"], "Une villa."], { accroche: "Face au lac." }));
  assert.deepEqual(court(accroche.texte[1]).slice(0, 2), ["s0", "d1"]);
  // En version anonyme, rien ne suit un saut en fin de texte s'il n'y a ni détails ni équipements.
  const fin = await composer(avec(["Une villa.", ["saut"]], { details: [], equipements: [] }));
  assert.equal(fin.texte.length, 1);
  assert.equal(fin.bilan.sauts, undefined);
  // En version de marque, le contact le suit : il ouvre la page du contact.
  const contact = await composer(avec(["Une villa.", ["saut"]], { details: [], equipements: [] }), "marque");
  assert.deepEqual(court(contact.texte[1]), ["s1", "c"]);
});

test("un marqueur sans détails ni équipements ne dessine rien", async () => {
  const t = await composer(avec(["Une villa.", ["details"], ["equipements"], "La suite."], { details: [], equipements: [] }));
  assert.equal(t.texte.length, 1);
  assert.deepEqual(court(t.texte[0]), ["d0", "d3"]);
});

test("les équipements suivis d'un texte : le texte garde l'écart d'un paragraphe sous eux", async () => {
  const t = await composer(avec(["Une villa.", ["equipements"], "La suite."], { details: [] }));
  const s = await composer(avec(["Une villa.", ["equipements"]], { details: [] }));
  // La page finit 7 points sous la dernière ligne des équipements ; avec le texte, sur sa ligne, 24 points sous elle,
  // comme d'un paragraphe à l'autre (7 sans l'écart : le texte touchait les équipements).
  assert.ok(Math.abs(t.texte[0].hauteur - s.texte[0].hauteur - 17) < 0.5, `${t.texte[0].hauteur} ${s.texte[0].hauteur}`);
});

test("un saut compte pour un élément dans FLUX_MAX, avec les deux moteurs", async () => {
  const sauts = Array.from({ length: FLUX_MAX }, () => ["saut"]);
  await assert.rejects(composer(avec(["Une villa.", ...sauts])), (e) => e instanceof FicheIntenable && /trop de paragraphes/.test(e.constat));
  // pdfme : 1 000 paragraphes arabes suivis d'un saut faisaient 1 002 pages (relecture du 16.12.2026).
  const arabe = avec(Array.from({ length: 1000 }, () => ["فيلا", ["saut"]]).flat(), { details: [], equipements: [] });
  for (const r of [typst(arabe), pdfme(avec(["Une villa.", ...sauts]))]) {
    assert.equal(r.status, 1, String(r.stderr).slice(0, 200));
    assert.match(bilanDe(r).constat, new RegExp(`^la fiche a trop de paragraphes, puces, détails et équipements \\(\\d+, ${FLUX_MAX} au plus\\)$`));
  }
  assert.equal(bilanDe(typst(arabe)).constat, `la fiche a trop de paragraphes, puces, détails et équipements (2000, ${FLUX_MAX} au plus)`);
  // Juste au plafond, pdfme la compose : le même compte que Typst.
  const juste = avec(["Une villa.", ...Array.from({ length: FLUX_MAX - 1 - 2 - 2 }, () => ["saut"])], { equipements: ["Piscine"] });
  assert.equal(pdfme(juste).status, 0);
  assert.equal(pdfme(avec(juste.description.concat([["saut"]]), { equipements: ["Piscine"] })).status, 1);
});

test("un bloc inconnu, ou un marqueur de place en double, est refusé clairement par les deux moteurs", () => {
  const cas = [
    [avec(["Une villa.", ["image", "x"]]), /^un bloc de la description est illisible$/],
    [avec(["Une villa.", null]), /^un bloc de la description est illisible$/],
    [avec(["Une villa.", { saut: true }]), /^un bloc de la description est illisible$/],
    [avec(["Une villa.", ["liste", "Piscine"]]), /^un bloc de la description est illisible$/],
    [avec(["Une villa.", ["saut", "x"]]), /^un bloc de la description est illisible$/],
    [avec([["details"], "Une villa.", ["details"]]), /^la place des détails apparaît deux fois dans la description$/],
    [avec([["equipements"], ["equipements"]]), /^la place des équipements apparaît deux fois dans la description$/],
  ];
  for (const composer of [typst, pdfme]) {
    for (const [fiche, constat] of cas) {
      for (const sansPrix of [false, true]) {
        const r = spawnSync("node", [SERVICE], {
          input: JSON.stringify({ modele: "four-seasons-properties", fiche, photos: [], version: "anonyme", sans_prix: sansPrix }),
          env: { ...process.env, ...(composer === pdfme ? { MEGGA_FICHE_MOTEUR: "pdfme" } : {}) },
        });
        assert.equal(r.status, 1, `${JSON.stringify(fiche.description)} ${String(r.stderr)}`);
        assert.match(String(r.stderr), /^fiche intenable : /);
        assert.match(bilanDe(r).constat, constat);
      }
    }
  }
});

test("les textes attendus des deux moteurs suivent l'ordre réel", () => {
  const fiches = [
    avec(["Une villa.", ["saut"], ["titre", "Les extérieurs"], "La suite."]),
    avec(["Une villa.", ["details"], ["titre", "Les extérieurs"], "La suite."]),
    avec([["equipements"], "Une villa.", ["saut"], ["details"]], { langue: "en" }),
  ];
  for (const f of fiches) {
    for (const marque of [true, false]) assert.deepEqual(textesAttendus(f, { marque }), attendusPdfme(f, { marque }));
  }
});

test("pdfme honore le saut, garde sa page avant les détails, sans page vide", async () => {
  const pdfmePages = async (fiche) => {
    const bilan = {};
    const octets = await composerFiche(fiche, [], { version: "anonyme", ressources, bilan });
    return pages(octets);
  };
  const sansDetails = { details: [], equipements: [] };
  const base = await pdfmePages(avec(["Une villa.", "La suite."], sansDetails));
  assert.equal(await pdfmePages(avec(["Une villa.", ["saut"], "La suite."], sansDetails)), base + 1);
  assert.equal(await pdfmePages(avec(["Une villa.", ["saut"], ["saut"], "La suite."], sansDetails)), base + 1);
  assert.equal(await pdfmePages(avec([["saut"], "Une villa.", "La suite."], sansDetails)), base);
  // Les détails ouvrent déjà leur page : un saut juste avant n'en ajoute pas.
  const details = await pdfmePages(avec(["Une villa.", "La suite."]));
  assert.equal(await pdfmePages(avec(["Une villa.", "La suite.", ["saut"], ["details"]])), details);
  // Les équipements avant les détails, un texte après eux : la fiche se compose.
  assert.ok(await pdfmePages(avec(["Une villa.", ["equipements"], "Un texte.", ["details"], "La suite."])) >= details);
});

test("une fiche en arabe passe par pdfme, avec son saut de page", async () => {
  const arabe = (description) => avec(description, { details: [], equipements: [] });
  const sans = pdfme(arabe(["فيلا فاخرة مع إطلالة على البحيرة", "حديقة كبيرة"]));
  const r = typst(arabe(["فيلا فاخرة مع إطلالة على البحيرة", ["saut"], "حديقة كبيرة"]));
  assert.equal(r.status, 0, String(r.stderr));
  assert.equal(bilanDe(r).moteur, "pdfme");
  assert.equal(await pages(r.stdout), (await pages(sans.stdout)) + 1);
});

test("sans prix, la carte vise les rangs de la fiche d'origine ; le bilan dit le bloc qui suit chaque saut", async () => {
  const fiche = avec(["Proposée à CHF 9’500’000.", "Une villa.", ["liste", ["Charges 2k par mois", "Piscine"]], ["saut"], ["details"]],
    { details: [["Prix au m²", "CHF 20’000"], ["Étage", "Rez"]], equipements: ["Garage 50’000 CHF", "Spa"] });
  const bilan = {};
  await composerFicheTypst(fiche, [], { version: "anonyme", sansPrix: true, ressources, bilan });
  const texte = bilan.carte.filter((p) => p.genre === "texte");
  assert.deepEqual(texte.map(court), [["d1", "d2.1"], ["s3", "t1", "e", "q1"]]);
  assert.deepEqual(bilan.sauts, [{ indice: 3, avant: { genre: "details" } }]);
  // Une fiche qui n'est pas sans prix ignore un `rangs_origine` qu'elle porterait.
  const t = await composer(avec(["Une villa.", ["saut"], ["titre", "Les extérieurs"]], { rangs_origine: { description: [7, 8, 9] } }));
  assert.deepEqual(t.texte.map(court).flat().slice(0, 3), ["d0", "s1", "d2"]);
  assert.deepEqual(t.bilan.sauts, [{ indice: 1, avant: { genre: "texte", texte: "Les extérieurs" } }]);
});
