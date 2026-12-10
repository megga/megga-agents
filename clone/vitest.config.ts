// Les essais tournent dans le vrai moteur des Workers (workerd), avec trois Workers à côté de la porte :
// la passerelle des modèles (construite d'avance dans .essai/), le faux fournisseur de modèles, et une garde qui
// reçoit toute sortie réseau de la porte et des instances (il ne doit y en avoir aucune).
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

const COMPAT = { compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"] };
// L'essai de charge (charge/, `npm run charge`) : à part, hors de la CI, sans valve du gratuit.
const CHARGE = process.env.CHARGE === "1";
// Les essais du paiement (lot 3 de l'audit, test/paiement/) : la porte en paiement ouvert, face à un faux Stripe
// (test/faux-stripe.js). Ils tournent à part (`PAIEMENT_ESSAI=1 vitest run`), le reste garde le paiement coupé d'avant.
const PAIEMENT = process.env.PAIEMENT_ESSAI === "1";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          MODE: "essai",
          COMPOSIO: "ouvert",
          APPLICATIONS_CLE: "ouvert",
          // Rien de fermé : les essais de l'interrupteur par application (applications-fermees.test.ts) la posent eux-mêmes.
          APPLICATIONS_FERMEES: "",
          PLACES_GRATUITES: CHARGE ? "10000000" : "50",
          CLE_SESSION: "cle-de-session-essai",
          // Le plancher exige une preuve d'identité récente au « oui » d'un engagement (l'inscription d'essai en vaut une).
          PLANCHER_PREUVE: "1",
          // La production pose le contact et la politique du signalement (wrangler.jsonc) ; les essais partent sans, et les
          // posent eux-mêmes.
          SECURITE_CONTACT: "",
          SECURITE_POLITIQUE: "",
          CLE_ANNUAIRE: "cle-annuaire-essai",
          // 32 octets en base64url.
          CLE_ZONE_EUROPE: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
          CLE_ZONE_ETATS_UNIS: "HxwdHhsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA",
          STRIPE_SIGNATURE: "whsec_essai",
          CLE_ADMIN: "admin-essai",
          CLE_CONSOLE: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          ...(CHARGE ? { CHARGE_N: process.env.CHARGE_N ?? "1000", CHARGE_PARALLELE: process.env.CHARGE_PARALLELE ?? "100", CHARGE_ECHANTILLON: process.env.CHARGE_ECHANTILLON ?? "200" } : {}),
          // L'expéditeur des courriels du parrainage ; la liaison COURRIEL est le faux envoi (test/faux-modeles.js, FauxCourriel).
          COURRIEL_DE: "parrainage@notifications.megga.ai",
          COURRIEL_COMPTE_DE: "compte@notifications.megga.ai",
          ADRESSE_CONSOLE: "https://app.megga.ai",
          // La veille des boîtes (lot 7) : le push allumé, Gmail et Outlook (test/veille-boite.test.ts).
          GMAIL_PUSH_SUJET: "projects/megga-clone-essai/topics/boites",
          GMAIL_PUSH_AUDIENCE: "https://clone.megga.ai/entrant/gmail",
          GMAIL_PUSH_COMPTE: "pubsub-push@megga-clone-essai.iam.gserviceaccount.com",
          MICROSOFT_PUSH_URL: "https://clone.megga.ai/entrant/microsoft",
          // Le paiement réel, simulé : le chemin de la production une fois ouverte (le faux Stripe accepte une clé « live »).
          ...(PAIEMENT ? { PAIEMENT: "reel", STRIPE_CLE: "rk_live_cle-des-essais" } : {}),
        },
        serviceBindings: {
          FAUX: "faux-modeles",
          GARDE: "garde-sortie",
          COURRIEL: { name: "faux-modeles", entrypoint: "FauxCourriel" },
          // Pour les essais seulement : le Worker d'applications à clé, joint en direct (ses avis de licence).
          APPLICATIONS_ESSAI: { name: "megga-clone-applications-a", entrypoint: "Applications" },
          APPLICATIONS_ESSAI_B: { name: "megga-clone-applications-b", entrypoint: "Applications" },
          // Un Worker bâti comme la famille « b », avec une fausse intégration qui tente de sortir hors du filtre (test/applications-sortie.ts).
          APPLICATIONS_ESSAI_SORTIE: { name: "megga-clone-applications-sortie", entrypoint: "Applications" },
          // Le même, bâti comme la famille « a », avec la fausse intégration à la place de Notion.
          APPLICATIONS_ESSAI_SORTIE_A: { name: "megga-clone-applications-sortie", entrypoint: "ApplicationsA" },
          ...(PAIEMENT ? { STRIPE_API: "faux-stripe" } : {}),
        },
        // La liaison send_email de wrangler.jsonc est remplacée par le faux envoi ci-dessus, qui note ce qui partirait.
        email: { send_email: [] },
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
              MODELE_LEGER: "claude-haiku-5-5",
              MODELE_STANDARD: "claude-sonnet-5-5",
              MODELE_DIFFICILE: "claude-opus-5-5",
              GOOGLE_API_KEY: "cle-google-essai",
              MODELE_GOOGLE_LEGER: "gemini-3.5-flash-lite",
              MODELE_GOOGLE_STANDARD: "gemini-4-hydrogen",
              MODELE_GOOGLE_DIFFICILE: "gemini-4-carbon",
              FOURNISSEUR: "anthropic",
              REFLEXION: "moyen,moyen,moyen",
              // Les titulaires d'essai passés chez Google, ou à une autre réflexion (test/google.test.ts).
              MOTEURS_TITULAIRES: JSON.stringify({
                t_essai_google: { fournisseur: "google" },
                t_essai_google_reflexion: { fournisseur: "google", reflexion: "bas,haut,haut" },
                t_essai_claude_reflexion: { reflexion: "haut" },
              }),
              MAISON_URL: "https://maison.exemple/maison/v1",
              MAISON_MODELE_PETIT: "petit",
              MAISON_MODELE_GRAND: "grand",
              MAISON_MODELE_VISION: "vision",
              PRIX_MAISON_VISION: "0.45,3.2,0.05",
              PRIX_LEGER: "0.1,0.5,0.01",
              PRIX_LEGER_LONG: "0.5,2.5,0.05",
              PRIX_STANDARD: "2,10,0.1",
              PRIX_DIFFICILE: "4,20,0.2",
              PRIX_GOOGLE_LEGER: "0.3,2.5,0.03",
              PRIX_GOOGLE_STANDARD: "1.5,7.5,0.075",
              PRIX_GOOGLE_DIFFICILE: "4,20,0.2",
              PRIX_MAISON_PETIT: "0.2,0.3,0",
              PRIX_MAISON_GRAND: "0.35,0.75,0",
              PLAFOND_JOUR_ANTHROPIC: "50",
              PLAFOND_JOUR_GOOGLE: "50",
              PLAFOND_JOUR_MAISON: "20",
            },
            durableObjects: { TRESORERIE: "Tresorerie" },
            outboundService: "faux-modeles",
          },
          {
            // Le relais des connecteurs (lot C2.2), construit d'avance dans .essai/ ; Google est le faux fournisseur.
            name: "megga-clone-relais",
            modules: true,
            scriptPath: "./.essai/relais/index.js",
            ...COMPAT,
            bindings: {
              GOOGLE_CLIENT_ID: "client-essai.apps.googleusercontent.com",
              GOOGLE_CLIENT_SECRET: "secret-client-essai",
              GOOGLE_RETOUR: "https://app.megga.ai/api/clone/google",
              OUTILS_RETOUR: "https://app.megga.ai/api/clone/outils",
              COMPOSIO_API_KEY: "cle-composio-essai",
              COMPOSIO_URL: "https://composio.example/api/v3.1",
              GOOGLE_COMPTES_URL: "https://accounts.google.example/o/oauth2/v2/auth",
              GOOGLE_JETONS_URL: "https://oauth2.google.example/token",
              GOOGLE_GMAIL_URL: "https://gmail.google.example",
              GOOGLE_AGENDA_URL: "https://agenda.google.example",
              GOOGLE_CLES_URL: "https://cles.google.example/oauth2/v3/certs",
              MICROSOFT_CLIENT_ID: "client-essai-microsoft",
              MICROSOFT_CLIENT_SECRET: "secret-client-microsoft",
              MICROSOFT_RETOUR: "https://app.megga.ai/api/clone/microsoft",
              MICROSOFT_COMPTES_URL: "https://login.microsoft.example/common/oauth2/v2.0/authorize",
              MICROSOFT_JETONS_URL: "https://login.microsoft.example/common/oauth2/v2.0/token",
              MICROSOFT_GRAPH_URL: "https://graph.microsoft.example",
            },
            // Les applications à clé (sous-lot 26.4) : les Workers des familles « a » et « b », joints par le relais seul.
            serviceBindings: {
              APPLICATIONS_A: { name: "megga-clone-applications-a", entrypoint: "Applications" },
              APPLICATIONS_B: { name: "megga-clone-applications-b", entrypoint: "Applications" },
            },
            outboundService: "faux-modeles",
          },
          {
            // Le Worker d'applications à clé de la famille « a » (Stripe, Notion et les autres), construit d'avance par wrangler dans
            // .essai/ ; Stripe et Notion sont le faux fournisseur.
            name: "megga-clone-applications-a",
            modules: true,
            scriptPath: "./.essai/applications-a/a.js",
            ...COMPAT,
            outboundService: "faux-modeles",
          },
          {
            // La famille « b » (Invoice Ninja, Odoo, WooCommerce) : l'hôte de chaque appel vient de la clé. Les serveurs des
            // titulaires d'essai sont le faux fournisseur.
            name: "megga-clone-applications-b",
            modules: true,
            scriptPath: "./.essai/applications-b/b.js",
            ...COMPAT,
            outboundService: "faux-modeles",
          },
          {
            // Le même filtre de sortie que la famille « b », face à une fausse intégration (test/applications-sortie.ts).
            name: "megga-clone-applications-sortie",
            modules: true,
            scriptPath: "./.essai/applications-sortie/index.js",
            ...COMPAT,
            outboundService: "faux-modeles",
          },
          { name: "faux-modeles", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "faux-modeles" } },
          { name: "garde-sortie", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "garde-sortie" } },
          { name: "faux-stripe", modules: true, scriptPath: "./test/faux-stripe.js", ...COMPAT },
        ],
      },
    }),
  ],
  // outils/ : les essais des scripts, sous Node (node --test), pas dans le moteur des Workers.
  test: {
    setupFiles: ["./test/preparer.ts"],
    include: CHARGE ? ["charge/**/*.test.ts"] : PAIEMENT ? ["test/paiement/**/*.test.ts"] : ["test/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...(PAIEMENT || CHARGE ? [] : ["test/paiement/**"])],
    ...(CHARGE ? { testTimeout: 0, hookTimeout: 0 } : {}),
  },
}));
