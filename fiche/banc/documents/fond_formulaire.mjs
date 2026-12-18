// Le fond d'un formulaire officiel fictif, « déjà existant » : un PDF dessiné une fois avec pdf-lib (ni pdfme ni Typst),
// ses cases aux coordonnées des champs de donnees.py (en points depuis le haut de la page). Les deux moteurs y posent le
// texte. Polices standard de PDF (Helvetica, non incorporée), comme beaucoup de formulaires administratifs.
//
//   node fiche/banc/documents/fond_formulaire.mjs < champs.json > fond.pdf
import { PDFDocument, StandardFonts, rgb } from "@pdfme/pdf-lib";

const H = 841.89;
const morceaux = [];
for await (const m of process.stdin) morceaux.push(m);
const champs = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
const libelles = {
  nom: "Nom et prénom", naissance: "Date de naissance", avs: "N° AVS", ancienne: "Nouvelle adresse", npa: "NPA",
  localite: "Localité", date: "Date du changement", "case-oui": "Logement principal", remarques: "Remarques", lieu: "Lieu et date",
};
const doc = await PDFDocument.create();
const page = doc.addPage([595.28, H]);
const f = await doc.embedFont(StandardFonts.Helvetica);
const g = await doc.embedFont(StandardFonts.HelveticaBold);
page.drawRectangle({ x: 40, y: H - 110, width: 515, height: 60, color: rgb(0.93, 0.94, 0.96) });
page.drawText("REPUBLIQUE FICTIVE - OFFICE CANTONAL DE LA POPULATION", { x: 52, y: H - 75, size: 9, font: g });
page.drawText("Annonce de changement d'adresse (formulaire fictif, modele 12-B)", { x: 52, y: H - 95, size: 13, font: g });
for (const c of champs) {
  page.drawRectangle({ x: c.x - 4, y: H - c.y - c.h, width: c.l + 8, height: c.h, borderColor: rgb(0.2, 0.2, 0.3), borderWidth: 0.7 });
  const l = (libelles[c.id] || c.id).normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (c.id === "remarques") page.drawText(l, { x: c.x - 4, y: H - c.y + 6, size: 8, font: f });
  else if (c.id === "case-oui") page.drawText(l, { x: c.x + 20, y: H - c.y - 9, size: 8, font: f });
  else page.drawText(l, { x: c.x - 4 - (c.x > 150 ? 60 : 100), y: H - c.y - 14, size: 8, font: f });
}
page.drawText("Signature :", { x: 380, y: H - 640, size: 8, font: f });
page.drawRectangle({ x: 380, y: H - 700, width: 175, height: 50, borderColor: rgb(0.2, 0.2, 0.3), borderWidth: 0.7 });
page.drawText("Office cantonal fictif - formulaire 12-B - page 1/1", { x: 40, y: 30, size: 7, font: f });
process.stdout.write(Buffer.from(await doc.save()));
