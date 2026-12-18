// Les documents du banc des moteurs PDF, composés par Typst (document.typ). La même demande que pdfme.mjs :
//   { "doc": {…}, "images": ["<base64 JPEG>", …], "fond": "<base64 PDF>" | null, "cjk": "<chemin d'une police>" | null,
//     "standard": null | "a-2b" | "ua-1", "balises": true | false }  (Typst 0.14 balise le PDF par défaut)
// Le PDF sur la sortie ; sur la sortie d'erreur, en dernière ligne, { "pages": n } ou { "erreur": … }.
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { readFileSync } from "node:fs";

const GABARIT = readFileSync(new URL("./document.typ", import.meta.url), "utf8");
const RACINE = "/doc";

const morceaux = [];
for await (const m of process.stdin) morceaux.push(m);
const q = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
const { POLICES } = await import(new URL("../../modeles/four-seasons-properties/ressources.js", import.meta.url));
const polices = [POLICES.texte, POLICES.texteMoyen, POLICES.instrument, POLICES.instrumentItalique].map((b) => Buffer.from(b, "base64"));
polices.push(readFileSync(new URL("../../src/polices/NotoSansArabic-Regular.ttf", import.meta.url)));
if (q.cjk) polices.push(readFileSync(q.cjk));

try {
  const c = NodeCompiler.create({ workspace: RACINE, fontArgs: [{ fontBlobs: polices }] });
  c.mapShadow(`${RACINE}/doc.json`, Buffer.from(JSON.stringify(q.doc)));
  (q.images || []).forEach((b, i) => c.mapShadow(`${RACINE}/images/${i}.jpg`, Buffer.from(b, "base64")));
  if (q.fond) c.mapShadow(`${RACINE}/fond.pdf`, Buffer.from(q.fond, "base64"));
  const r = c.compile({ mainFileContent: GABARIT });
  const e = r.takeError();
  if (e || !r.result) throw new Error((e ? c.fetchDiagnostics(e) : []).map((x) => x.message).join(" ; ") || "composition impossible");
  const avertissements = r.takeWarnings();
  const pdf = c.pdf(r.result, q.standard ? { pdfStandard: q.standard } : q.balises === false ? { pdfTags: false } : {});
  process.stdout.write(pdf);
  const av = avertissements ? c.fetchDiagnostics(avertissements).map((x) => x.message) : [];
  process.stderr.write(`\n${JSON.stringify({ pages: r.result.numOfPages, avertissements: [...new Set(av)].slice(0, 5) })}\n`);
} catch (e) {
  process.stderr.write(`\n${JSON.stringify({ erreur: String(e?.message ?? e).slice(0, 400) })}\n`);
  process.exitCode = 1;
}
