// La miniature d'un document, reprise telle quelle de la toile « Logiciel du clone » (Main : apercuDoc) : une page dessinée en
// SVG (80 × 80), la première d'un PDF ou d'un texte, le haut d'un tableau, une diapositive, ou la photo elle-même quand on a le
// fichier (src). Le fichier n'est jamais lu : la page se dessine d'après son nom. Les teintes sont celles du dessin de la toile,
// dans l'image même (une image ne lit pas les variables de la page) : du papier, de l'encre, des gris.

export function apercuDocument(d: { nom: string; src?: string }): string {
  if (d.src) return d.src;
  const nom = String(d.nom || "");
  const n = nom.toLowerCase();
  const e = n.split(".").pop() || "";
  let h = 7;
  for (let i = 0; i < nom.length; i++) h = (h * 31 + nom.charCodeAt(i)) >>> 0;
  const v = (k: number, a: number, b: number) => a + ((h >>> (k * 3)) % (b - a + 1));
  const svg = (c: string) => "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">' + c + "</svg>");
  const L = (x: number, y: number, w: number, t: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${t}" rx="${t / 2}" fill="${c}"/>`;
  const R = (x: number, y: number, w: number, t: number, c: string, r?: number) => `<rect x="${x}" y="${y}" width="${w}" height="${t}" rx="${r || 0}" fill="${c}"/>`;
  const encre = "#2A3140";
  const gris = "#D5DBE4";
  const grisF = "#A9B2C0";
  const papier = "#FFFFFF";
  const TEINTES = ["#D2372D", "#2F6FDE", "#1F945D", "#7C5CFF", "#EA7A12", "#0F766E"];
  const t = TEINTES[h % TEINTES.length];
  const image = ["jpg", "jpeg", "png", "heic", "gif", "webp"].includes(e);
  const feuille = ["xls", "xlsx", "csv", "numbers"].includes(e);
  const diapo = ["ppt", "pptx", "key"].includes(e);
  if (image) {
    if (/logo/.test(n)) return svg(R(0, 0, 80, 80, "#F4F6FA") + `<circle cx="40" cy="40" r="22" fill="${t}"/>` + '<path d="M31 51V29h4l10 14V29h4v22h-4L35 37v14z" fill="#fff"/>');
    if (/ticket|reçu|recu|quittance/.test(n))
      return svg(
        R(0, 0, 80, 80, "#CDBBA4") +
          R(0, 0, 80, 80, "url(#g)") +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E0D2BF"/><stop offset="1" stop-color="#B9A58C"/></linearGradient></defs>' +
          '<path d="M24 6h32v64l-4 4-4-4-4 4-4-4-4 4-4-4-4 4-4-4z" fill="#FCFBF8"/>' +
          L(30, 14, 20, 3, encre) + L(29, 23, 22, 2.4, grisF) + L(29, 29, 16, 2.4, grisF) + L(29, 35, 19, 2.4, grisF) + L(29, 41, 14, 2.4, grisF) +
          R(29, 49, 22, 0.8, grisF) + L(29, 54, 10, 3, encre) + L(43, 54, 8, 3, encre),
      );
    if (/compteur/.test(n))
      return svg(
        R(0, 0, 80, 80, "#8C96A3") +
          R(0, 0, 80, 80, "url(#g)") +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#AEB7C2"/><stop offset="1" stop-color="#6E7884"/></linearGradient></defs>' +
          R(12, 18, 56, 44, "#2F3640", 8) + R(18, 26, 44, 14, "#C9D8B8", 3) +
          [0, 1, 2, 3, 4].map((i) => R(21 + i * 8, 29, 5, 8, "#24302A", 1)).join("") +
          '<circle cx="40" cy="51" r="4" fill="#D2372D"/>',
      );
    return svg(
      '<defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9CC3F0"/><stop offset="1" stop-color="#DCEBFA"/></linearGradient></defs>' +
        R(0, 0, 80, 80, "url(#c)") +
        '<circle cx="58" cy="22" r="8" fill="#FFF4D6"/>' +
        '<path d="M0 58 22 38l14 12 12-10 32 24v16H0z" fill="#6FA58B"/>' +
        '<path d="M0 66 26 52l20 10 34-6v24H0z" fill="#4E8A70"/>',
    );
  }
  if (feuille) {
    let c = R(0, 0, 80, 80, papier) + R(0, 0, 80, 12, "#DDF1E6") + R(0, 12, 14, 68, "#F3F6F9");
    for (let y = 12; y <= 80; y += 9) c += R(0, y, 80, 0.8, "#E1E6ED");
    for (const x of [14, 36, 58]) c += R(x, 0, 0.8, 80, "#E1E6ED");
    c += L(18, 4.5, 12, 3, "#1F945D") + L(40, 4.5, 12, 3, "#1F945D") + L(62, 4.5, 12, 3, "#1F945D");
    for (let r = 0; r < 7; r++) {
      const y = 15.5 + r * 9;
      c += L(17, y, v(r, 9, 15), 2.6, grisF) + L(46 - v(r + 1, 4, 8), y, v(r + 1, 4, 8), 2.6, encre) + L(76 - v(r + 2, 5, 10), y, v(r + 2, 5, 10), 2.6, encre);
    }
    return svg(c);
  }
  if (diapo)
    return svg(
      R(0, 0, 80, 80, "#EEF1F6") + R(6, 16, 68, 48, papier, 4) + R(6, 16, 68, 14, t, 4) + R(6, 26, 68, 4, t) + L(12, 21, 30, 4, "#fff") +
        R(12, 37, 26, 21, "#DCE3EC", 2) + L(44, 39, 24, 3, grisF) + L(44, 46, 20, 3, grisF) + L(44, 53, 22, 3, grisF),
    );
  // une page : facture, devis, relevé, récapitulatif (en-tête et tableau) ; sinon lettre, contrat, attestation (paragraphes)
  let c = R(0, 0, 80, 80, papier);
  if (/facture|devis|relev|notes de frais|récapitulatif|recapitulatif|honoraires|tarif/.test(n)) {
    c += R(10, 10, 12, 12, t, 3) + L(26, 11, v(1, 18, 26), 4, encre) + L(26, 18, v(2, 12, 18), 3, grisF) + L(56, 11, 14, 3, grisF);
    c += R(10, 30, 60, 6, "#EEF1F5", 1.5) + L(12, 31.6, 16, 2.6, grisF) + L(56, 31.6, 12, 2.6, grisF);
    for (let r = 0; r < 4; r++) {
      const y = 40 + r * 7;
      c += L(12, y, v(r + 3, 18, 30), 2.6, gris) + L(68 - v(r, 7, 11), y, v(r, 7, 11), 2.6, grisF);
    }
    c += R(42, 69, 28, 0.8, gris) + L(44, 72, 10, 3.2, grisF) + L(58, 72, 12, 3.2, encre);
    return svg(c);
  }
  if (/déclaration|declaration|formulaire|impôt|impot/.test(n)) {
    c += R(10, 9, 60, 9, t, 2) + L(13, 12, 22, 3, "#fff");
    for (let r = 0; r < 5; r++) {
      const y = 24 + r * 10;
      c +=
        L(10, y + 2, v(r, 16, 24), 2.6, grisF) +
        R(40, y, 30, 7, "#FFFFFF", 1.5) +
        `<rect x="40.4" y="${y + 0.4}" width="29.2" height="6.2" rx="1.4" fill="none" stroke="${gris}" stroke-width="0.8"/>` +
        L(43, y + 2.4, v(r + 2, 8, 18), 2.2, encre);
    }
    c += R(10, 74, 24, 3, gris, 1.5);
    return svg(c);
  }
  if (/brochure|catalogue|flyer|plaquette|affiche/.test(n))
    return svg(
      c +
        `<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t}"/><stop offset="1" stop-color="#1B2433"/></linearGradient></defs>` +
        R(0, 0, 80, 44, "url(#b)") +
        '<circle cx="58" cy="16" r="7" fill="#fff" opacity=".85"/>' +
        '<path d="M0 44 20 28l12 9 14-12 34 19z" fill="#fff" opacity=".25"/>' +
        L(10, 52, v(1, 36, 46), 4.4, encre) + L(10, 60, v(2, 22, 30), 3, grisF) + L(10, 69, 56, 2.6, gris) + L(10, 75, 44, 2.6, gris),
    );
  if (/attestation|certificat|assurance|diplôme|diplome/.test(n))
    c += `<circle cx="62" cy="16" r="7" fill="none" stroke="${t}" stroke-width="2"/><circle cx="62" cy="16" r="3" fill="${t}"/>`;
  else c += R(10, 10, 10, 10, t, 2.5);
  c += L(10, 26, v(1, 34, 48), 4.4, encre) + L(10, 34, v(2, 20, 28), 3, grisF);
  for (let r = 0; r < 6; r++) c += L(10, 44 + r * 6, r === 5 ? v(r, 24, 34) : v(r, 50, 60), 2.6, gris);
  return svg(c);
}
