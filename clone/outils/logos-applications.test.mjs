// Les essais de outils/logos-applications.mjs (sous-lot 26.1) : seule une image sûre est gardée, et les fichiers copiés le
// sont tous. Lancés par `npm test` (node --test outils/*.test.mjs).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { image, nomsLogoDe, svgGarde, svgPropre, svgSur } from "./logos-applications.mjs";

const svg = (t) => new TextEncoder().encode(t);
const ICI = new URL("../../console/public/logos/", import.meta.url);

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const dans = (corps, attributs = "") => `<svg ${NS}${attributs}>${corps}</svg>`;

test("un SVG simple est gardé : dégradés, masques, filtres, style interne, titre, image PNG intégrée", () => {
  for (const t of [
    dans('<path d="M0 0"/>'),
    dans('<defs><linearGradient id="a"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path fill="url(#a)" style="fill:url( \'#a\' )"/>'),
    dans('<image href="data:image/png;base64,AAAA"/>'),
    dans('<image xlink:href="data:image/png;base64,AA==" />', ' xmlns:xlink="http://www.w3.org/1999/xlink"'),
    dans('<style type="text/css">.st0{fill:#236EB4;opacity:0.9}</style><g class="st0"><rect width="1" height="1"/></g>'),
    dans('<title id="t">Meta</title><filter id="f"><feGaussianBlur stdDeviation="2"/><feBlend in="SourceGraphic" in2="b" mode="normal"/></filter>', ' role="img" aria-labelledby="t"'),
    `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${dans("<g/>")}`,
  ])
    assert.equal(svgSur(t), true, t);
});

// Les pièges des relectures du sous-lot 26.1 : chacun passait le contrôle par expressions de l'ancien svgSur.
test("refusés : un élément hors liste, même préfixé, une animation, un lien, une entité, une barre oblique inverse, une adresse externe", () => {
  for (const t of [
    dans("<script>alert(1)</script>"),
    dans("<script/>"),
    dans('<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>'),
    dans('<h:iframe xmlns:h="http://www.w3.org/1999/xhtml" src="javascript:alert(1)"/>'),
    dans('<h:meta xmlns:h="http://www.w3.org/1999/xhtml" http-equiv="refresh" content="0;url=https://ailleurs.example"/>'),
    dans('<set attributeName="href" to="javascript:alert(1)"/>'),
    dans('<animate attributeName="href" values="javascript:alert(1)"/>'),
    dans('<animateTransform attributeName="transform" type="scale"/>'),
    dans('<a href="#x"><path d="M0 0"/></a>'),
    dans('<use href="#a"/>'),
    dans('<feImage href="https://ailleurs.example/x.png"/>'),
    dans("<foreignObject><div/></foreignObject>"),
    dans('<path style="fill:u&#x72;l(https://ailleurs.example/x)"/>'),
    dans('<path fill="&amp;"/>'),
    dans('<path style="fill:u\\72 l(https://ailleurs.example/x)"/>'),
    dans('<path style="background:image-set(\'https://ailleurs.example/x.png\' 1x)"/>'),
    dans('<path style="fill:url(https://ailleurs.example/x)"/>'),
    dans('<path mask="url( \'https://ailleurs.example/x\' )"/>'),
    dans("<style>@import url(https://ailleurs.example/x.css);</style>"),
    dans("<style>path{fill:url(https://ailleurs.example/x)}</style>"),
    dans("<style><![CDATA[path{fill:red}]]></style>"),
    dans('<image href="data:image/svg+xml;base64,AAAA"/>'),
    dans('<image href="data:image/jpeg;base64,AAAA"/>'),
    dans('<image href="https://ailleurs.example/x.png"/>'),
    dans("<image/>"),
    dans('<path d="M0 0" onload="alert(1)"/>'),
    dans('<path d="M0 0" ONLOAD="alert(1)"/>'),
    dans('<path h:onclick="alert(1)" xmlns:h="http://www.w3.org/1999/xhtml"/>'),
    dans('<path d="M0 0" d="M1 1"/>'),
    dans('<path d="M0 0"></g>'),
    dans("bonjour"),
    `<?xml-stylesheet href="https://ailleurs.example/x.css"?>${dans("<g/>")}`,
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"></svg>',
    '<svg xmlns="http://www.w3.org/1999/xhtml"><path d="M0 0"/></svg>',
    "<svg><path d=\"M0 0\"/></svg>",
    `${dans("<g/>")}${dans("<g/>")}`,
    `<html>${dans("<g/>")}</html>`,
  ])
    assert.equal(svgSur(t), false, t);
});

// Les pièges de la relecture de la PR 386 : une feuille de style coupée en morceaux que le navigateur recolle, un encodage
// autre que l'UTF-8, un caractère de contrôle.
test("refusés : une feuille de style coupée par un élément ou un commentaire, src() ou image(), un autre encodage, un contrôle", () => {
  for (const t of [
    dans("<style>a{background:u<title/>rl(https://ailleurs.example/x)}</style>"),
    dans("<style>a{background:u<!-- -->rl(https://ailleurs.example/x)}</style>"),
    `<svg ${NS} xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"><style>a{background:u<sodipodi:namedview/>rl(https://ailleurs.example/x)}</style></svg>`,
    dans('<title>a<sodipodi:namedview xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"/></title>'),
    dans("<desc><g/></desc>"),
    dans('<style>a{background:src("https://ailleurs.example/x")}</style>'),
    dans('<style>a{background:image("https://ailleurs.example/x.png")}</style>'),
    `<?xml version="1.0" encoding="ISO-8859-1"?>${dans("<g/>")}`,
    `<?xml version="1.0" encoding="UTF-16"?>${dans("<g/>")}`,
    `<?xml version="1.0" encoding="UTF-8" encoding="latin1"?>${dans("<g/>")}`,
    dans('<path d="M0 0\x01"/>'),
    dans("<title>a\x00</title>"),
  ])
    assert.equal(svgSur(t), false, t);
  for (const t of [`<?xml version="1.0" encoding="utf-8"?>${dans("<g/>")}`, `<?xml version="1.0"?>${dans("<style>\n\t.a{fill:red}\r\n</style>")}`])
    assert.equal(svgSur(t), true, t);
});

test("ce qu'un éditeur ajoute (sodipodi:, inkscape:) est retiré, le reste du fichier tel quel", () => {
  const t = `<svg ${NS} id="s" sodipodi:docname="x.svg" inkscape:version="1.4" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd">\n  <sodipodi:namedview id="n" pagecolor="#505050" inkscape:zoom="1"><inkscape:page x="0"/></sodipodi:namedview>\n  <path d="M0 0"/>\n</svg>`;
  assert.equal(svgPropre(t), `<svg ${NS} id="s">\n  \n  <path d="M0 0"/>\n</svg>`);
  // Un espace d'éditeur sous un autre préfixe que le sien n'est pas reconnu : refusé.
  assert.equal(svgSur(dans('<x:namedview xmlns:x="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"/>')), false);
});

test("la déclaration standard du SVG 1.1 et les commentaires sont retirés ; une autre déclaration fait refuser", () => {
  const avec = '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- fait ailleurs --><svg xmlns="http://www.w3.org/2000/svg"></svg>';
  assert.equal(svgGarde(avec).includes("DOCTYPE"), false);
  assert.equal(svgGarde(avec).includes("ailleurs"), false);
  assert.equal(image(svg(avec), "image/svg+xml")?.ext, "svg");
  assert.equal(image(svg('<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"></svg>'), "image/svg+xml"), null);
});

test("le nom du fournisseur dans le fichier, un type qui ne correspond pas aux octets : refusés", () => {
  assert.equal(image(svg('<svg xmlns="http://www.w3.org/2000/svg"><g id="composio-fallback-grid"/></svg>'), "image/svg+xml"), null);
  assert.equal(image(svg('<svg xmlns="http://www.w3.org/2000/svg"><g id="logo"/></svg>'), "image/svg+xml")?.ext, "svg");
  assert.equal(image(svg("<svg></svg>"), "image/png"), null);
  assert.equal(image(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), "image/png")?.ext, "png");
  assert.equal(image(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), "text/html"), null);
  assert.equal(image(svg("GIF89a......"), "image/gif"), null);
});

test("les noms de LOGO_DE sont lus dans commun/tiers.ts", () => {
  const noms = nomsLogoDe(readFileSync(new URL("../commun/tiers.ts", import.meta.url), "utf8"));
  assert.ok(noms.includes("notion") && noms.includes("cal"));
});

test("le manifeste et le dossier de la console disent la même chose, et chaque fichier copié est sûr", () => {
  const { logos, absents } = JSON.parse(readFileSync(new URL("../commun/logos.json", import.meta.url), "utf8"));
  assert.deepEqual(readdirSync(ICI).sort(), Object.values(logos).sort());
  assert.equal(absents.some((n) => Object.hasOwn(logos, n)), false);
  for (const f of Object.values(logos)) {
    const octets = new Uint8Array(readFileSync(new URL(f, ICI)));
    const ext = f.split(".").pop();
    const type = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg" }[ext];
    assert.equal(image(octets, type)?.ext, ext, f);
  }
});
