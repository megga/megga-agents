// Sous Node (le moteur des Workers ne lit pas le disque) : chaque image que les e-mails demandent existe dans
// site/public/courriels/, publié tel quel sur https://megga.ai/courriels/ ; l'aperçu écrit bien tous les e-mails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ADRESSE_IMAGES, rendreCourriel } from "../commun/courriels.ts";
import { EXEMPLES } from "../test/courriels-exemples.ts";

const ici = dirname(fileURLToPath(import.meta.url));
const IMAGES = resolve(ici, "../../site/public/courriels");

test("chaque image demandée par un e-mail existe dans site/public/courriels", () => {
  const demandees = new Set();
  for (const d of EXEMPLES) {
    for (const theme of ["clair", "sombre", "systeme"]) {
      for (const [, url] of rendreCourriel(d, { theme }).html.matchAll(/src="([^"]+)"/g)) {
        assert.ok(url.startsWith(`${ADRESSE_IMAGES}/`), url);
        demandees.add(url.slice(ADRESSE_IMAGES.length + 1));
      }
    }
  }
  const manquantes = [...demandees].filter((f) => !existsSync(join(IMAGES, f)));
  assert.deepEqual(manquantes, []);
  // Depuis que les e-mails suivent la toile, sans mascotte, seul le logo sert. Les scènes et les visages restent publiés
  // pour l'instant (décision de Julien, décembre 2026) : ce test ne les exige plus. Les e-mails de la nouvelle mise en
  // page (lot 1, 20.12.2026) ont leurs deux logos, dans la carte et au pied.
  assert.deepEqual([...demandees].sort(), ["logo-carte-clair.png", "logo-carte-sombre.png", "logo-clair.png", "logo-pied-clair.png", "logo-pied-sombre.png", "logo-sombre.png"]);
  // Le logo a un fond transparent (PNG RGBA, type de couleur 6) : aucun rectangle autour de lui sur le fond de l'e-mail.
  // Il est rendu trois fois sa taille d'affichage : net sur un écran 3x. Ancien logo : 249 × 54 (83 × 18) ; nouveau logo de
  // la carte : 351 × 84 (117 × 28) ; logo du pied : 243 × 63 (81 × 21).
  const TAILLES = { "logo-carte-clair.png": [351, 84], "logo-carte-sombre.png": [351, 84], "logo-pied-clair.png": [243, 63], "logo-pied-sombre.png": [243, 63] };
  for (const f of demandees) {
    const octets = readFileSync(join(IMAGES, f));
    assert.equal(octets[25], 6, `${f} : sans transparence`);
    const [l, h] = TAILLES[f] ?? [249, 54];
    assert.deepEqual([octets.readUInt32BE(16), octets.readUInt32BE(20)], [l, h], `${f} : pas à ${l} × ${h}`);
  }
});

test("l'aperçu écrit les e-mails dans les deux thèmes", () => {
  const dossier = mkdtempSync(join(tmpdir(), "courriels-"));
  try {
    execFileSync(process.execPath, [join(ici, "apercu-courriels.mjs"), dossier, "--local"]);
    const fichiers = readdirSync(dossier);
    for (const d of EXEMPLES) for (const t of ["clair", "sombre", "systeme"]) assert.ok(fichiers.includes(`${d.id}-${t}.html`), `${d.id}-${t}`);
    assert.ok(fichiers.includes("index.html"));
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});
