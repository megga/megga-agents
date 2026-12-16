// Les documents du banc des moteurs PDF, composés par pdfme 6.2.8 (gabarits et greffons de @pdfme/schemas). La même
// demande que typst.mjs :
//   { "doc": {…}, "images": ["<base64 JPEG>", …], "fond": "<base64 PDF>" | null, "cjk": "<chemin d'une police>" | null }
// Le PDF sur la sortie ; sur la sortie d'erreur, en dernière ligne, { "pages": n, "contournements": […] } ou { "erreur" }.
//
// pdfme pose des éléments à des coordonnées et pousse vers la page suivante ce qui ne tient pas (gabarit dynamique) :
// le texte courant se coupe ligne par ligne, un tableau rang par rang (en-tête répété), tout autre élément reste entier.
// Ce qu'il ne fait pas se construit ici, et chaque contournement est noté dans le bilan (« contournements »).
import { generate } from "@pdfme/generator";
import { PDFDocument, rgb } from "@pdfme/pdf-lib";
import { getDynamicTemplate } from "@pdfme/common";
import { image, line, rectangle, table, text } from "@pdfme/schemas";
import { getDynamicLayoutForSchema } from "@pdfme/schemas/dynamicLayout";
import { measureTextHeight } from "@pdfme/schemas/utils";
import * as fontkit from "fontkit";
import { readFileSync } from "node:fs";

const MM = 25.4 / 72;
const mm = (pt) => pt * MM;
const W = 595.28;
const H = 841.89;
const HAUT = 56;
const BAS = 64;
const X = 56;
const LARG = W - 2 * X;
const NUIT = "#0c1836";
const GRIS = "#8a8a96";
const FILET = "#d9d4cc";
const TEXTE = "#2a2a33";

const morceaux = [];
for await (const m of process.stdin) morceaux.push(m);
const q = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
const d = q.doc;
const contournements = new Set();

// ── commun : les polices ──
// pdfme prend une police par texte, sans repli caractère par caractère : un texte qui a de l'arabe passe en Noto Sans
// Arabic (qui n'a pas l'alphabet latin), un texte qui a du japonais dans la police CJK.
const { POLICES } = await import(new URL("../../modeles/four-seasons-properties/ressources.js", import.meta.url));
const donnees = {
  texte: Buffer.from(POLICES.texte, "base64"),
  moyen: Buffer.from(POLICES.texteMoyen, "base64"),
  titre: Buffer.from(POLICES.instrument, "base64"),
  arabe: readFileSync(new URL("../../src/polices/NotoSansArabic-Regular.ttf", import.meta.url)),
  ...(q.cjk ? { cjk: readFileSync(q.cjk) } : {}),
};
const font = Object.fromEntries(Object.entries(donnees).map(([n, o]) => [n, { data: o, fallback: n === "texte", subset: true }]));
const ARABE = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const CJK = /[぀-ヿ㐀-鿿＀-￯]/;
const police = (t, voulue = "texte") => (ARABE.test(t) ? "arabe" : CJK.test(t) && donnees.cjk ? "cjk" : voulue);
if (d.police === "arabe" && d.blocs.some((b) => b.k === "p" && b.segments.some((s) => s.t && ARABE.test(s.t) && /[A-Za-z]/.test(s.t)))) {
  contournements.add("pas de repli de police par caractère : un paragraphe qui mêle latin et arabe n'a qu'une police");
}

// ── commun : un bloc insécable (ses éléments posés ensemble, jamais coupés), comme fiche/src/pdf.js ──
const RENDUS = { text: text.pdf, rectangle: rectangle.pdf, image: image.pdf, line: line.pdf };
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
const GREFFONS = { text, image, rectangle, line, table, bloc };
const options = { font };
const _cache = new Map();

let numero = 0;
const texte = (valeur, { x = 0, y = 0, largeur = LARG, voulue = "texte", taille = 10, interligne = 15, couleur = TEXTE, alignement = "left", expand = false }) => ({
  name: `t${numero++}`, type: "text", valeur, fontName: police(valeur, voulue), position: { x: mm(x), y: mm(y) }, width: mm(largeur),
  height: mm(interligne), fontSize: taille, lineHeight: interligne / taille, characterSpacing: 0, fontColor: couleur,
  alignment: d.dir === "rtl" || (ARABE.test(valeur) && !/[A-Za-z]/.test(valeur)) ? (alignement === "left" ? "right" : alignement) : alignement,
  verticalAlignment: "top", ...(expand ? { overflow: "expand" } : {}),
});
const hauteur = async (s) => (await measureTextHeight({ value: s.valeur, schema: s, font, _cache })) / MM;
const rect = (x, y, l, h, couleur) => ({ name: `r${numero++}`, type: "rectangle", position: { x: mm(x), y: mm(y) }, width: mm(l), height: mm(h), color: couleur, borderWidth: 0, borderColor: couleur });
const enBloc = (y, h, elements, nom = `b${numero++}`) => ({ name: nom, type: "bloc", position: { x: mm(X), y: mm(HAUT + y) }, width: mm(LARG), height: mm(h), elements });

const composer = async (pages, padding) => {
  const inputs = {};
  const sans = (s) => {
    const { valeur, ...reste } = s;
    if (valeur !== undefined) inputs[s.name] = valeur;
    return reste;
  };
  const template = { basePdf: { width: mm(W), height: mm(H), padding: padding.map(mm) }, schemas: pages.map((p) => p.map(sans)) };
  return { template, inputs, octets: await generate({ template, inputs: [inputs], plugins: GREFFONS, options }) };
};

// ── commun : le corps, qui coule ──
// `y` : le haut du prochain élément, depuis le haut de la zone de texte de la première page.
const corps = [];
let y = 0;
const notes = [];
const titres = [];
const compteurs = [0, 0, 0];
let annexe = 0;
let dansAnnexes = false;
const numeros = {};
const ajouter = (s, h, ecart) => {
  s.position = { x: s.position.x + mm(X), y: mm(HAUT + y) };
  corps.push(s);
  y += h + ecart;
};

// La numérotation des titres et des articles : pdfme n'en a pas, elle se calcule ici (et les renvois avec).
for (const b of d.blocs) {
  if (b.k !== "titre") continue;
  if (b.annexe) {
    if (b.niveau === 1) { dansAnnexes = true; numeros[b.id] = ""; continue; }
    numeros[b.id] = `${String.fromCharCode(65 + annexe++)}.`;
  } else if (b.article) {
    compteurs[0] += 1;
    numeros[b.id] = `Article ${compteurs[0]}`;
  } else if (["rapport", "proposition"].includes(d.type)) {
    compteurs[b.niveau - 1] += 1;
    for (let i = b.niveau; i < 3; i++) compteurs[i] = 0;
    numeros[b.id] = compteurs.slice(0, b.niveau).join(".");
  } else numeros[b.id] = "";
}
if (d.blocs.some((b) => b.k === "titre" && (b.article || ["rapport", "proposition"].includes(d.type)))) contournements.add("numérotation des titres et renvois calculés à part (pas de compteurs)");

const TAILLES = { 1: 20, 2: 15, 3: 12 };
for (const b of d.blocs) {
  if (b.k === "titre") {
    const t = `${numeros[b.id] ? `${numeros[b.id]} ` : ""}${b.texte}`;
    const s = texte(t, { voulue: "titre", taille: TAILLES[b.niveau], interligne: TAILLES[b.niveau] * 1.2, couleur: NUIT });
    const h = await hauteur(s);
    y += 10;
    // Le titre ne reste pas seul en bas d'une page : son bloc réserve deux lignes de texte après lui.
    const nom = `h-${b.id}`;
    corps.push(enBloc(y, h + 30, [{ ...s, position: { x: 0, y: 0 } }], nom));
    titres.push({ nom, texte: t, niveau: b.niveau });
    y += h + 8;
    contournements.add("titre gardé avec la suite par un bloc qui réserve deux lignes (pas de « garder avec le suivant »)");
  } else if (b.k === "p") {
    let t = "";
    for (const s of b.segments) {
      if (s.t) t += s.t;
      else if (s.ref) t += numeros[s.ref] || "?";
      else if (s.note) {
        notes.push(s.note);
        t += ` [${notes.length}]`;
        contournements.add("pas de note de bas de page : les notes passent en fin de document");
      }
    }
    if (b.segments.some((s) => s.ref)) contournements.add("renvois écrits en texte, sans lien ni numéro de page");
    ajouter(texte(t, { expand: true, alignement: b.dir === "rtl" ? "right" : "left" }), 15, 9);
  } else if (b.k === "liste") {
    b.items.forEach((it, i) => ajouter(texte(`•  ${it}`, { expand: true }), 15, i === b.items.length - 1 ? 9 : 3));
    contournements.add("listes écrites avec une puce dans le texte (pas de retrait suspendu)");
  } else if (b.k === "image") {
    const l = LARG * 0.7;
    const hi = l * 500 / 800;
    const leg = texte(b.legende, { x: 0, y: hi + 6, taille: 8.5, interligne: 12, couleur: GRIS, alignement: "center" });
    const hl = await hauteur(leg);
    const img = { name: `i${numero++}`, type: "image", valeur: `data:image/jpeg;base64,${q.images[b.image]}`, position: { x: mm((LARG - l) / 2), y: 0 }, width: mm(l), height: mm(hi) };
    y += 6;
    corps.push(enBloc(y, hi + 6 + hl, [img, { ...leg, position: { x: 0, y: mm(hi + 6) } }]));
    y += hi + 6 + hl + 12;
  } else if (b.k === "table") {
    const s = {
      name: `tab${numero++}`, type: "table", valeur: JSON.stringify(b.lignes), position: { x: 0, y: 0 }, width: mm(LARG), height: mm(40),
      showHead: true, repeatHead: true, head: b.entetes, headWidthPercentages: b.largeurs,
      tableStyles: { borderColor: FILET, borderWidth: 0.3 },
      headStyles: { fontName: "moyen", alignment: "left", verticalAlignment: "middle", fontSize: 8.5, lineHeight: 1.2, characterSpacing: 0, fontColor: TEXTE, backgroundColor: "#e8eaf0", borderColor: FILET, borderWidth: { top: 0, right: 0, bottom: 0.3, left: 0 }, padding: { top: 1.5, right: 1.8, bottom: 1.5, left: 1.8 } },
      bodyStyles: { fontName: "texte", alignment: "left", verticalAlignment: "middle", fontSize: 8.5, lineHeight: 1.2, characterSpacing: 0, fontColor: TEXTE, backgroundColor: "", alternateBackgroundColor: "", borderColor: FILET, borderWidth: { top: 0, right: 0, bottom: 0.3, left: 0 }, padding: { top: 1.4, right: 1.8, bottom: 1.4, left: 1.8 } },
      columnStyles: { alignment: Object.fromEntries(b.alignements.map((a, i) => [i, a])) },
    };
    ajouter(s, 40, 12);
    if ((b.fortes || []).length) contournements.add("pas de style par rang dans un tableau : les sous-totaux ne sont pas en gras");
  } else if (b.k === "totaux") {
    const el = b.lignes.flatMap(([l, v], i) => [
      texte(l, { x: LARG - 260, y: i * 18, largeur: 150, voulue: i === b.lignes.length - 1 ? "moyen" : "texte", alignement: "right" }),
      texte(v, { x: LARG - 100, y: i * 18, largeur: 100, voulue: i === b.lignes.length - 1 ? "moyen" : "texte", alignement: "right" }),
    ]).map((s) => ({ ...s, position: { ...s.position } }));
    corps.push(enBloc(y, b.lignes.length * 18, el));
    y += b.lignes.length * 18 + 12;
  } else if (b.k === "signature") {
    const col = (LARG - 24) / 2;
    const el = b.parties.flatMap(([a, c], i) => [
      texte(a, { x: i * (col + 24), y: 0, largeur: col, voulue: "moyen" }),
      texte(c, { x: i * (col + 24), y: 16, largeur: col, taille: 9, couleur: GRIS }),
      rect(i * (col + 24), 86, col, 0.5, GRIS),
    ]);
    y += 20;
    corps.push(enBloc(y, 90, el));
    y += 100;
  } else if (b.k === "saut") {
    contournements.add("pas de saut de page dans un gabarit dynamique");
  }
}
if (notes.length) {
  y += 10;
  const s = texte("Notes", { voulue: "titre", taille: 15, interligne: 18, couleur: NUIT });
  corps.push(enBloc(y, 18 + 30, [{ ...s, position: { x: 0, y: 0 } }]));
  y += 26;
  notes.forEach((n, i) => ajouter(texte(`[${i + 1}] ${n}`, { taille: 8.5, interligne: 12, expand: true }), 12, 3));
}

// ── formulaire : le fond existant, chaque champ à ses coordonnées, le corps réduit pour tenir (dynamicFontSize) ──
async function formulaire() {
  const schemas = d.formulaire.champs.map((c) => {
    const ligne = !c.lignes;
    return {
      name: c.id, type: "text", valeur: c.texte, fontName: police(c.texte), position: { x: mm(c.x), y: mm(c.y + (ligne ? 4 : 2)) },
      width: mm(c.l), height: mm(c.h - (ligne ? 6 : 4)), fontSize: 11, lineHeight: ligne ? 1 : 1.25, characterSpacing: 0, fontColor: "#111111",
      alignment: "left", verticalAlignment: ligne ? "middle" : "top",
      dynamicFontSize: { min: 5, max: 11, fit: ligne ? "horizontal" : "vertical" },
    };
  });
  const inputs = Object.fromEntries(schemas.map((s) => [s.name, s.valeur]));
  const template = { basePdf: Buffer.from(q.fond, "base64"), schemas: [schemas.map(({ valeur, ...r }) => r)] };
  return generate({ template, inputs: [inputs], plugins: GREFFONS, options });
}

try {
  const pdf = await PDFDocument.create();
  const prendre = async (octets) => {
    const doc = await PDFDocument.load(octets);
    (await pdf.copyPages(doc, doc.getPageIndices())).forEach((p) => pdf.addPage(p));
  };
  let debutCorps = 0;
  if (d.formulaire) {
    await prendre(await formulaire());
  } else {
    // ── rapport et proposition : la couverture, un document à part (sans marge) ──
    if (d.couverture) {
      const c = d.couverture;
      await prendre((await composer([[rect(0, 0, W, 360, NUIT), texte(c.titre, { x: X, y: 420, voulue: "titre", taille: 34, interligne: 40, couleur: NUIT }),
        texte(c.sous_titre, { x: X, y: 470, taille: 13, interligne: 18, couleur: GRIS }), texte(c.date, { x: X, y: 500 })]], [0, 0, 0, 0])).octets);
    }
    const marges = [HAUT, X, BAS, X];
    // ── rapport : la table des matières, en deux passes (pdfme ne dit pas où tombe un élément) ──
    let sommaire = null;
    if (d.toc) {
      contournements.add("sommaire en deux passes : la page de chaque titre lue dans le gabarit dynamique, puis le sommaire composé");
      const { template, inputs } = { template: { basePdf: { width: mm(W), height: mm(H), padding: marges.map(mm) }, schemas: [corps.map(({ valeur, ...r }) => r)] }, inputs: Object.fromEntries(corps.filter((s) => s.valeur !== undefined).map((s) => [s.name, s.valeur])) };
      const dyn = await getDynamicTemplate({ template, input: inputs, options, _cache: new Map(), getDynamicHeights: getDynamicLayoutForSchema });
      const page = {};
      dyn.schemas.forEach((p, i) => p.forEach((s) => { if (!(s.name in page)) page[s.name] = i; }));
      const lignesSommaire = (decalage) => {
        const el = [texte("Sommaire", { x: X, y: HAUT, voulue: "titre", taille: 20, interligne: 24, couleur: NUIT })];
        let ys = 34;
        for (const t of titres) {
          const r = (t.niveau - 1) * 14;
          el.push(texte(t.texte, { x: X + r, y: ys, largeur: LARG - r - 40, taille: 9.5, interligne: 14, expand: true }));
          el.push(texte(String((page[t.nom] ?? 0) + decalage), { x: X + LARG - 40, y: ys, largeur: 40, taille: 9.5, interligne: 14, alignement: "right" }));
          ys += 14;
        }
        return el.map((s, i) => (i ? { ...s, position: { x: s.position.x, y: mm(HAUT + (s.position.y / MM)) } } : { ...s, position: { x: s.position.x, y: mm(HAUT) } }));
      };
      // Le nombre de pages du sommaire d'abord (ses numéros n'en changent pas la longueur), puis le sommaire juste.
      const essai = await composer([lignesSommaire(0)], marges);
      const pagesSommaire = (await PDFDocument.load(essai.octets)).getPageCount();
      sommaire = (await composer([lignesSommaire(1 + (d.couverture ? 1 : 0) + pagesSommaire)], marges)).octets;
    }
    if (sommaire) await prendre(sommaire);
    debutCorps = pdf.getPageCount();
    await prendre((await composer([corps], marges)).octets);
  }

  // ── commun : les pieds de page, posés après coup (la numérotation court sur la couverture et le sommaire) ──
  if (d.pied) {
    pdf.registerFontkit(fontkit);
    const p = await pdf.embedFont(ARABE.test(d.pied.gauche) ? donnees.arabe : CJK.test(d.pied.gauche) && donnees.cjk ? donnees.cjk : donnees.texte, { subset: true });
    const chiffres = await pdf.embedFont(donnees.texte, { subset: true });
    const n = pdf.getPageCount();
    pdf.getPages().forEach((page, i) => {
      if (i === 0 && d.couverture) return;
      const g = rgb(0.54, 0.54, 0.59);
      page.drawText(d.pied.gauche, { x: X, y: 30, size: 7, font: p, color: g });
      const num = `${i + 1} / ${n}`;
      page.drawText(num, { x: W - X - chiffres.widthOfTextAtSize(num, 7), y: 30, size: 7, font: chiffres, color: g });
      if (d.pied.paraphes) {
        page.drawText("Paraphes :", { x: W / 2 - 80, y: 30, size: 7, font: chiffres, color: g });
        page.drawLine({ start: { x: W / 2 - 40, y: 29 }, end: { x: W / 2 + 10, y: 29 }, thickness: 0.5, color: g });
        page.drawLine({ start: { x: W / 2 + 18, y: 29 }, end: { x: W / 2 + 68, y: 29 }, thickness: 0.5, color: g });
      }
    });
    contournements.add("pieds de page dessinés après coup avec pdf-lib (numéros sur tout le document, paraphes)");
  }
  pdf.setTitle(d.titre);
  pdf.setAuthor(d.auteur);
  pdf.setLanguage(d.langue);
  pdf.setProducer("pdfme 6.2.8");
  const octets = await pdf.save();
  process.stdout.write(Buffer.from(octets));
  process.stderr.write(`\n${JSON.stringify({ pages: pdf.getPageCount(), debut_corps: debutCorps, contournements: [...contournements] })}\n`);
} catch (e) {
  process.stderr.write(`\n${JSON.stringify({ erreur: String(e?.stack ?? e).slice(0, 400) })}\n`);
  process.exitCode = 1;
}
