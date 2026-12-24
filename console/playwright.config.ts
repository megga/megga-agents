import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";

// Bout en bout : la console, le serveur d'agents (modèle d'essai, sans réseau) et l'atelier d'essai (le vrai atelier sur une
// porte simulée, pour l'admin), chacun sur une base jetable et sur ses propres ports (ni 8100 ni 8198 du développement).
// La console prend un fichier SQLite neuf (Postgres est retiré avec Neon le 14.12.2026).
const PYTHON = process.env.AGENTS_PYTHON || "../.venv/bin/python";
const JETON = "jeton-des-essais-e2e";
const JETON_ATELIER = "jeton-atelier-e2e";
const PORT = Number(process.env.E2E_PORT || 3311);
const PORT_ATELIER = 8197;

// Les parcours inscrivent des comptes et invitent un superadmin au mot de passe écrit dans e2e/compte.ts : jamais sur une
// base qui n'est pas locale. Une CONSOLE_BASE_URL restée exportée dans le terminal (l'ancienne adresse Neon) arrête tout :
// la console la refuserait de toute façon.
if (process.env.CONSOLE_BASE_URL) {
  throw new Error("CONSOLE_BASE_URL posée : Neon est retiré, les parcours jouent sur un fichier SQLite neuf. Retirez-la (unset CONSOLE_BASE_URL).");
}

// Le clone (lot C2.5) : sa porte en local, avec le faux Claude, le faux Google et le courriel (clone/e2e/demarrer.sh). La
// branche de la console n'a pas le dossier clone/ : CLONE_DIR nomme une copie du clone ; sans lui, le parcours du clone passe.
const CLONE_DIR = process.env.CLONE_DIR;
const CLONE_JETON = "jeton-de-la-console-du-parcours-e2e-32-caracteres";
// La console passe par un relais (e2e/faux-paiement.mjs, port 8786) qui laisse tout aller à la porte, sauf le paiement des
// titulaires qu'un parcours désigne : le paiement en mode test simulé, sans Stripe ni clé (lot O6).
const CLONE: Record<string, string> = CLONE_DIR
  ? {
      CLONE_URL: "http://127.0.0.1:8786",
      CLONE_JETON,
      COURRIEL_URL: "http://127.0.0.1:8788/courriel/envoyer",
      GOOGLE_COMPTES_URL: "http://127.0.0.1:8788/o/oauth2/v2/auth",
      MICROSOFT_COMPTES_URL: "http://127.0.0.1:8788/common/oauth2/v2.0/authorize",
    }
  : {};

/**
 * Sans le clone, un faux service d'e-mails (e2e/faux-courriel.mjs) : le code reçu par e-mail de l'équipe (api/equipe/code-mail)
 * s'y lit. Avec le clone, celui du clone (port 8788) sert à tout.
 */
const FAUX_COURRIEL = { command: "node e2e/faux-courriel.mjs", url: "http://127.0.0.1:8789/sante", reuseExistingServer: false, timeout: 30_000 };
const COURRIEL: Record<string, string> = CLONE_DIR ? {} : { COURRIEL_URL: "http://127.0.0.1:8789/courriel/envoyer" };

/** Le serveur d'agents et l'atelier d'essai (Python) : pour les parcours des entreprises et de l'admin. */
const AGENTS: Extract<PlaywrightTestConfig["webServer"], unknown[]> = [
  {
      command: `rm -rf .donnees/e2e-agents && ${PYTHON} -m uvicorn serveur:app --app-dir agents --host 127.0.0.1 --port 8199`,
      url: "http://127.0.0.1:8199/sante",
      env: { AGENTS_JETON: JETON, AGENTS_DONNEES: ".donnees/e2e-agents", ANTHROPIC_API_KEY: "" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `rm -rf .donnees/e2e-atelier && ${PYTHON} -m uvicorn atelier_essai:app --app-dir agents --host 127.0.0.1 --port ${PORT_ATELIER}`,
      url: `http://127.0.0.1:${PORT_ATELIER}/sante`,
      env: { ATELIER_JETON: JETON_ATELIER, ATELIER_DONNEES: ".donnees/e2e-atelier", ANTHROPIC_API_KEY: "", DEEPSEEK_API_KEY: "" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
];

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  // Le fuseau d'un titulaire en France : les heures se lisent dans celui du navigateur, et la CI est en UTC.
  use: { baseURL: `http://localhost:${PORT}`, locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 1440, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    ...(CLONE_DIR
      ? [
          { command: `${CLONE_DIR}/e2e/demarrer.sh`, url: "http://127.0.0.1:8787/moi", reuseExistingServer: false, timeout: 120_000 },
          { command: "node e2e/faux-paiement.mjs", url: "http://127.0.0.1:8786/__paiement/sante", reuseExistingServer: false, timeout: 30_000 },
        ]
      : [FAUX_COURRIEL]),
    // E2E_CLONE_SEUL : le parcours du clone seul (npx playwright test e2e/clone.spec.ts), sans le serveur d'agents ni l'atelier.
    ...(process.env.E2E_CLONE_SEUL ? [] : AGENTS),
    {
      command: `rm -f .donnees/e2e.sqlite* && npx next build && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}/connexion`,
      env: {
        CONSOLE_BASE: ".donnees/e2e.sqlite",
        BETTER_AUTH_SECRET: "secret-des-essais-e2e-qui-ne-sert-qu-ici",
        BETTER_AUTH_URL: `http://localhost:${PORT}`,
        // La partie client sur sa propre adresse, comme app.megga.ai en ligne (src/lib/hotes.ts) : *.localhost revient à cette machine.
        APP_URL: `http://app.localhost:${PORT}`,
        CONSOLE_INSCRIPTION: "ouverte",
        AGENTS_URL: "http://127.0.0.1:8199",
        AGENTS_JETON: JETON,
        ATELIER_URL: `http://127.0.0.1:${PORT_ATELIER}`,
        ATELIER_JETON: JETON_ATELIER,
        NEXT_DIST_DIR: ".next-e2e",
        ...CLONE,
        ...COURRIEL,
      },
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});
