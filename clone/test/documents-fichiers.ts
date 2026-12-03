// Les fichiers des essais des documents (lot D, test/documents.test.ts) : un vrai petit PDF à couche texte, écrit à la main
// (une page ou plus, une police standard, un flux de texte par page, sa table de renvois ; son flux compressé ou non), et un
// vrai petit docx (un zip, son XML compressé par deflate-raw). Rien n'est lu sur le disque : les octets sont construits ici.

const enc = new TextEncoder();

/** Un PDF d'une page dont chaque ligne est un texte (ASCII seulement : la police standard, sans table d'encodage). */
export function pdf(lignes: string[]): Uint8Array {
  return pdfPages([lignes]);
}

/** Un PDF de plusieurs pages, chacune avec ses lignes ; une seule police pour toutes. */
export function pdfPages(pages: string[][]): Uint8Array {
  const echapper = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const flux = (lignes: string[]) => `BT /F1 12 Tf 72 720 Td 14 TL\n${lignes.map((l) => `(${echapper(l)}) Tj T*`).join("\n")}\nET`;
  // 1 : le catalogue, 2 : les pages, 3 : la police, puis chaque page et son flux.
  const objets = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ...pages.flatMap((l, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${enc.encode(flux(l)).length} >>\nstream\n${flux(l)}\nendstream`,
    ]),
  ];
  let corps = "%PDF-1.4\n";
  const positions: number[] = [];
  objets.forEach((o, i) => {
    positions.push(enc.encode(corps).length);
    corps += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = enc.encode(corps).length;
  corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  corps += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(corps);
}

/**
 * Un PDF d'une page dont le flux de contenu a le dictionnaire `dict` (sans /Length, ajouté ici) et les octets `donnees`, tels
 * quels : compressés ou non par l'essai.
 */
export function pdfFlux(dict: string, donnees: Uint8Array): Uint8Array {
  const avant = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
  ];
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  const positions: number[] = [];
  const ajouter = (o: Uint8Array | string) => {
    const x = typeof o === "string" ? enc.encode(o) : o;
    morceaux.push(x);
    taille += x.length;
  };
  ajouter("%PDF-1.4\n");
  avant.forEach((o, i) => {
    positions.push(taille);
    ajouter(`${i + 1} 0 obj\n${o}\nendobj\n`);
  });
  positions.push(taille);
  ajouter(`5 0 obj\n<< ${dict} /Length ${donnees.length} >>\nstream\n`);
  ajouter(donnees);
  ajouter("\nendstream\nendobj\n");
  const xref = taille;
  ajouter(`xref\n0 6\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`);
  ajouter(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const tout = new Uint8Array(taille);
  let i = 0;
  for (const x of morceaux) {
    tout.set(x, i);
    i += x.length;
  }
  return tout;
}

/** Des octets compressés en zlib (« deflate »), comme un flux /FlateDecode. */
export async function zlib(o: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([o]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

/** `mo` mégaoctets de zéros compressés en zlib, sans jamais les tenir en mémoire d'un coup. */
export async function zlibZeros(mo: number): Promise<Uint8Array> {
  let restants = mo;
  const zeros = new ReadableStream<Uint8Array>({
    pull(c) {
      if (restants-- <= 0) return c.close();
      c.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  return new Uint8Array(await new Response(zeros.pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

const TABLE_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(o: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of o) c = TABLE_CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(o: Uint8Array): Promise<Uint8Array> {
  const flux = new Blob([o]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

/** Un zip, chaque entrée compressée (deflate-raw) ; `annonce` remplace la taille décompressée déclarée (un en-tête menteur). */
export async function zip(entrees: { nom: string; octets: Uint8Array; annonce?: number }[]): Promise<Uint8Array> {
  const locaux: Uint8Array[] = [];
  const centraux: Uint8Array[] = [];
  let decalage = 0;
  for (const e of entrees) {
    const nom = enc.encode(e.nom);
    const comp = await deflate(e.octets);
    const crc = crc32(e.octets);
    const brut = e.annonce ?? e.octets.length;
    const local = new Uint8Array(30 + nom.length + comp.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(8, 8, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, comp.length, true);
    l.setUint32(22, brut, true);
    l.setUint16(26, nom.length, true);
    local.set(nom, 30);
    local.set(comp, 30 + nom.length);
    const central = new Uint8Array(46 + nom.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(10, 8, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, comp.length, true);
    c.setUint32(24, brut, true);
    c.setUint16(28, nom.length, true);
    c.setUint32(42, decalage, true);
    central.set(nom, 46);
    locaux.push(local);
    centraux.push(central);
    decalage += local.length;
  }
  const tailleCentrale = centraux.reduce((s, x) => s + x.length, 0);
  const fin = new Uint8Array(22);
  const f = new DataView(fin.buffer);
  f.setUint32(0, 0x06054b50, true);
  f.setUint16(8, entrees.length, true);
  f.setUint16(10, entrees.length, true);
  f.setUint32(12, tailleCentrale, true);
  f.setUint32(16, decalage, true);
  const tout = new Uint8Array(decalage + tailleCentrale + 22);
  let i = 0;
  for (const x of [...locaux, ...centraux, fin]) {
    tout.set(x, i);
    i += x.length;
  }
  return tout;
}

const xmlEchappe = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Un docx dont chaque paragraphe est un texte. */
export function docx(paragraphes: string[]): Promise<Uint8Array> {
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paragraphes.map((p) => `<w:p><w:r><w:t xml:space="preserve">${xmlEchappe(p)}</w:t></w:r></w:p>`).join("") +
    "</w:body></w:document>";
  return zip([
    { nom: "[Content_Types].xml", octets: enc.encode('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    { nom: "word/document.xml", octets: enc.encode(xml) },
  ]);
}

/** Une bombe : un docx dont le XML fait `mo` mégaoctets d'un seul caractère, compressé à quelques kilo-octets. */
export function bombe(mo = 20, annonce?: number): Promise<Uint8Array> {
  return zip([{ nom: "word/document.xml", octets: new Uint8Array(mo * 1024 * 1024).fill(0x61), annonce }]);
}
