// Les essais tournent dans le vrai moteur des Workers (workerd), avec trois Workers à côté de la porte :
// la passerelle des modèles (construite d'avance dans .essai/), le faux fournisseur de modèles, et une garde qui
// reçoit toute sortie réseau de la porte et des instances (il ne doit y en avoir aucune).
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const COMPAT = { compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"] };

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          MODE: "essai",
          PLACES_GRATUITES: "50",
          CLE_SESSION: "cle-de-session-essai",
          CLE_ANNUAIRE: "cle-annuaire-essai",
          // 32 octets en base64url.
          CLE_ZONE_EUROPE: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
          CLE_ZONE_ETATS_UNIS: "HxwdHhsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA",
          STRIPE_SIGNATURE: "whsec_essai",
          CLE_ADMIN: "admin-essai",
          CLE_CONSOLE: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
          // WhatsApp (src/porte/whatsapp.ts) : les envois partent vers la garde, qui les note.
          WHATSAPP_JETON: "jeton-meta-essai",
          WHATSAPP_SECRET: "secret-app-meta-essai",
          WHATSAPP_NUMERO_ID: "1234567890",
          WHATSAPP_VERIFICATION: "verification-essai",
          WHATSAPP_NUMERO: "+41 79 000 00 00",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
        },
        serviceBindings: { FAUX: "faux-modeles", GARDE: "garde-sortie" },
        // Pour les essais seulement : la trésorerie de la passerelle, lue et réglée depuis les essais.
        durableObjects: { TRESORERIE_ESSAI: { className: "Tresorerie", scriptName: "megga-clone-passerelle" } },
        outboundService: "garde-sortie",
        workers: [
          {
            name: "megga-clone-passerelle",
            modules: true,
            scriptPath: "./.essai/passerelle/index.js",
            ...COMPAT,
            bindings: {
              ANTHROPIC_API_KEY: "cle-anthropic-essai",
              MODELE_STANDARD: "claude-sonnet-5-5",
              MODELE_DIFFICILE: "claude-opus-5-5",
              MAISON_URL: "https://maison.exemple/maison/v1",
              MAISON_MODELE_PETIT: "petit",
              MAISON_MODELE_GRAND: "grand",
              PRIX_STANDARD: "2,10,0.1",
              PRIX_DIFFICILE: "4,20,0.2",
              PRIX_MAISON_PETIT: "0.35,0.75,0",
              PRIX_MAISON_GRAND: "0.35,0.75,0",
              PLAFOND_JOUR_ANTHROPIC: "50",
              PLAFOND_JOUR_MAISON: "20",
            },
            durableObjects: { TRESORERIE: "Tresorerie" },
            outboundService: "faux-modeles",
          },
          { name: "faux-modeles", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "faux-modeles" } },
          { name: "garde-sortie", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "garde-sortie" } },
        ],
      },
    }),
  ],
  test: { setupFiles: ["./test/preparer.ts"] },
}));
