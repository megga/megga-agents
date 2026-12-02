// Sous Node (le moteur des Workers ne lit pas le disque) : chaque image que les e-mails demandent existe dans
// site/public/courriels/, publié tel quel sur https://megga.ai/courriels/ ; l'aperçu écrit bien tous les e-mails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ADRESSE_IMAGES, MASCOTTES, rendreCourriel } from "../commun/courriels.ts";
import { EXEMPLES } from "../test/courriels-exemples.ts";

const ici = dirname(fileURLToPath(import.meta.url));
const IMAGES = resolve(ici, "../../site/public/courriels");

function variantes() {
  const liste = [];
  for (const d of EXEMPLES) {
    liste.push(d);
    if (d.id === "a-pause" || d.id === "n-bienvenue") for (const m of MASCOTTES) liste.push({ ...d, agent: { ...d.agent, mascotte: m } });
    if (d.id === "reponse" || d.id === "valider") for (const m of MASCOTTES) liste.push({ ...d, agent: { ...d.agent, mascotte: m } });
  }
  return liste;
}

test("chaque image demandée par un e-mail existe dans site/public/courriels", () => {
  const demandees = new Set();
  for (const d of variantes()) {
    for (const theme of ["clair", "sombre", "systeme"]) {
      for (const [, url] of rendreCourriel(d, { theme }).html.matchAll(/src="([^"]+)"/g)) {
        assert.ok(url.startsWith(`${ADRESSE_IMAGES}/`), url);
        demandees.add(url.slice(ADRESSE_IMAGES.length + 1));
      }
    }
  }
  const manquantes = [...demandees].filter((f) => !existsSync(join(IMAGES, f)));
  assert.deepEqual(manquantes, []);
  // Et rien d'inutile n'est publié : chaque fichier du dossier sert à un e-mail.
  const inutiles = readdirSync(IMAGES).filter((f) => f.endsWith(".png") && !demandees.has(f));
  assert.deepEqual(inutiles, []);
});

test("l'aperçu écrit les e-mails dans les deux thèmes", () => {
  const dossier = mkdtempSync(join(tmpdir(), "courriels-"));
  try {
    execFileSync(process.execPath, [join(ici, "apercu-courriels.mjs"), dossier, "--local"]);
    const fichiers = readdirSync(dossier);
    for (const d of EXEMPLES) for (const t of ["clair", "sombre", "systeme"]) assert.ok(fichiers.includes(`${d.id}-${t}.html`), `${d.id}-${t}`);
    assert.ok(fichiers.includes("a-pause-zephi-sombre.html"));
    assert.ok(fichiers.includes("index.html"));
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});
