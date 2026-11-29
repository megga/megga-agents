import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { ENTETES_SECURITE } from "./src/lib/entetes-securite";

// La console est un projet à part : le dépôt a aussi un package-lock.json à sa racine.
const ici = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Rien de la technique ne se montre : pas d'en-tête « x-powered-by: Next.js ».
  poweredByHeader: false,
  // Les en-têtes de sécurité sur toute réponse, pages et routes (src/lib/entetes-securite.ts).
  async headers() {
    return [{ source: "/:chemin*", headers: [...ENTETES_SECURITE] }];
  },
  // Un dossier de construction à part pour les essais de bout en bout (playwright.config.ts).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // L'image (Dockerfile) : .next/standalone porte server.js et seulement les dépendances dont il a besoin.
  output: "standalone",
  // Pas de pastille de Next.js sur l'écran, même en local.
  devIndicators: false,
  outputFileTracingRoot: ici,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: ici,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
