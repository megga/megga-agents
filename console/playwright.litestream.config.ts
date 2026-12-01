import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Les parcours contre la vraie console sous le vrai Litestream, dans son image (amorce/test/image/console-e2e.mjs, phase 6,
// lot 7), publiée sur le port des parcours (3311). Seule la porte du clone se lance ici (CLONE_DIR) : jamais une console du
// poste. Un fichier à la fois, un conteneur neuf pour chacun : la limite de 5 codes par heure et par adresse (clone-code.ts).
const CLONE_DIR = process.env.CLONE_DIR;
if (!CLONE_DIR) throw new Error("CLONE_DIR : une copie du clone, pour sa porte en local");
// La console sous Litestream est publiée sur 3311 seulement : un autre port viserait une console du poste, sans Litestream.
if ((process.env.E2E_PORT ?? "3311") !== "3311") throw new Error("E2E_PORT : 3311 seulement, le port de la console sous Litestream");

export default defineConfig({
  ...base,
  webServer: [{ command: `${CLONE_DIR}/e2e/demarrer.sh`, url: "http://127.0.0.1:8787/moi", reuseExistingServer: false, timeout: 120_000 }],
});
