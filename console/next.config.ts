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
    return [
      { source: "/:chemin*", headers: [...ENTETES_SECURITE] },
      // Les logos des applications (public/logos/, sous-lot 26.1) : des images seules, même ouvertes à part ; la dernière
      // politique l'emporte sur celle de toute la console.
      { source: "/logos/:fichier", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; sandbox" }, { key: "Cache-Control", value: "public, max-age=86400" }] },
      // Le retour d'une page d'accord (sous-lot 26.8) : son adresse porte un mot de passe d'application, jamais envoyé en
      // référent ni gardé en cache.
      { source: "/clone/accord", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
    ];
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
  // Devant les chemins de src/proxy.ts, Next garde le corps reçu en mémoire (10 Mo par défaut) : aucune route n'y en lit.
  // agentUpgrade : pas de rappel de mise à niveau de Next, ni son bloc que « next dev » ajoute à AGENTS.md ; la version se décide
  // dans une PR.
  experimental: { proxyClientMaxBodySize: 1024, agentUpgrade: false },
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
