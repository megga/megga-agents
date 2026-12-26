// Sous Node (le moteur des Workers ne lit pas le disque) : chaque image que les e-mails demandent existe dans
// site/public/courriels/, publié tel quel sur https://megga.ai/courriels/ ; l'aperçu écrit bien tous les e-mails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ADRESSE_IMAGES, MASCOTTES, rendreCourriel } from "../commun/courriels.ts";
import { EXEMPLES } from "../test/courriels-exemples.ts";

const ici = dirname(fileURLToPath(import.meta.url));
const IMAGES = resolve(ici, "../../site/public/courriels");

test("chaque image demandée par un e-mail existe dans site/public/courriels", () => {
  const demandees = new Set();
  const tailles = new Map();
  const scenes = MASCOTTES.flatMap((mascotte) => ["n-bienvenue", "a-pause"].map((id) => ({ ...EXEMPLES.find((d) => d.id === id), agent: { prenom: mascotte, mascotte } })));
  const connexion = EXEMPLES.find((d) => d.id === "s-connexion");
  const appareils = ["Safari sur iPhone", "Safari sur Mac"].flatMap((appareil) => ["s-connexion", "s-pasmoi"].map((id) => ({ ...connexion, ...EXEMPLES.find((d) => d.id === id), appareil })));
  for (const d of [...EXEMPLES, ...scenes, ...appareils]) {
    for (const theme of ["clair", "sombre", "systeme"]) {
      for (const [, url, l, h] of rendreCourriel(d, { theme }).html.matchAll(/<img [^>]*src="([^"]+)" width="(\d+)" height="(\d+)"/g)) {
        assert.ok(url.startsWith(`${ADRESSE_IMAGES}/`), url);
        demandees.add(url.slice(ADRESSE_IMAGES.length + 1));
        tailles.set(url.slice(ADRESSE_IMAGES.length + 1), [Number(l), Number(h)]);
      }
    }
  }
  const manquantes = [...demandees].filter((f) => !existsSync(join(IMAGES, f)));
  assert.deepEqual(manquantes, []);
  // Rien de publié pour les bandeaux ne reste sans e-mail qui le demande.
  assert.deepEqual([...demandees].sort(), readdirSync(IMAGES).filter((f) => /^(bandeau-|logo-bandeau|ticket-)/.test(f)).sort());
  for (const f of demandees) {
    const octets = readFileSync(join(IMAGES, f));
    // PNG RGBA (type de couleur 6) ou à palette transparente (type 3 et bloc tRNS) : l'image se pose sur le dégradé, sans rectangle.
    assert.ok(octets[25] === 6 || (octets[25] === 3 && octets.includes("tRNS")), `${f} : sans transparence`);
    assert.ok(octets.length < 210 * 1024, `${f} : ${octets.length} octets`);
    // Le double de la taille affichée : net sur un écran de téléphone.
    const [l, h] = [octets.readUInt32BE(16), octets.readUInt32BE(20)];
    const [affichee, haute] = tailles.get(f);
    assert.ok(l >= 2 * affichee, `${f} : ${l} px pour ${affichee} affichés`);
    assert.ok(Math.abs(h / l - haute / affichee) < 0.02, `${f} : déformée`);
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
