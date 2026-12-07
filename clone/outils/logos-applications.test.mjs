// Les essais de outils/logos-applications.mjs (sous-lot 26.1) : seule une image sûre est gardée, et les fichiers copiés le
// sont tous. Lancés par `npm test` (node --test outils/*.test.mjs).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { image, nomsLogoDe, svgGarde, svgSur } from "./logos-applications.mjs";

const svg = (t) => new TextEncoder().encode(t);
const ICI = new URL("../../console/public/logos/", import.meta.url);

test("un SVG simple est gardé ; un script, un gestionnaire, un lien externe, une ressource externe ne le sont pas", () => {
  assert.equal(svgSur('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'), true);
  assert.equal(svgSur('<svg><defs><linearGradient id="a"/></defs><path fill="url(#a)"/><use href="#a"/></svg>'), true);
  assert.equal(svgSur('<svg><image href="data:image/png;base64,AAAA"/></svg>'), true);
  for (const t of [
    "<svg><script>alert(1)</script></svg>",
    "<svg><script/></svg>",
    '<svg onload="alert(1)"></svg>',
    '<svg><a href="https://ailleurs.example">x</a></svg>',
    '<svg><use xlink:href="https://ailleurs.example/x.svg#a"/></svg>',
    '<svg><image href="data:image/svg+xml;base64,AAAA"/></svg>',
    '<svg><path style="fill:url(https://ailleurs.example/x)"/></svg>',
    "<svg><foreignObject><div/></foreignObject></svg>",
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>',
    "<html><svg></svg></html>",
  ])
    assert.equal(svgSur(t), false, t);
});

test("la déclaration standard du SVG 1.1 et les commentaires sont retirés ; une autre déclaration fait refuser", () => {
  const avec = '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- fait ailleurs --><svg></svg>';
  assert.equal(svgGarde(avec).includes("DOCTYPE"), false);
  assert.equal(svgGarde(avec).includes("ailleurs"), false);
  assert.equal(image(svg(avec), "image/svg+xml")?.ext, "svg");
  assert.equal(image(svg('<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>'), "image/svg+xml"), null);
});

test("le nom du fournisseur dans le fichier, un type qui ne correspond pas aux octets : refusés", () => {
  assert.equal(image(svg('<svg><pattern id="composio-fallback-grid"/></svg>'), "image/svg+xml"), null);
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
