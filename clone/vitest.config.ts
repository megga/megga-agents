// Les essais tournent dans le vrai moteur des Workers (workerd), avec trois Workers à côté de la porte :
// la passerelle des modèles (construite d'avance dans .essai/), le faux fournisseur de modèles, et une garde qui
// reçoit toute sortie réseau de la porte et des instances (il ne doit y en avoir aucune).
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { readdirSync, readFileSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";
import { ENTREPRISES_ESSAI, REGLAGES_SITE_EXEMPLE } from "./test/entreprises/reglages.ts";
import { MARQUE_ENTREPRISES } from "./commun/relais.ts";
import { LISTE_ESSAI } from "./test/relais-entreprises-reglages.ts";
import { FAMILLES, liaisonApplications, workerApplications, type FamilleApplications } from "./commun/familles-applications.ts";

// Les outils épinglés des applications du fournisseur de connexions, un fichier par application (test/outils/, lot S3), que
// le faux fournisseur liste et exécute : test/outils-epingles.test.ts les contrôle contre la table des gestes. Lus une fois, au
// chargement de la configuration : sous vitest --watch, relancer vitest après avoir changé un de ces fichiers.
const OUTILS_EPINGLES = Object.fromEntries(
  readdirSync(new URL("./test/outils/", import.meta.url))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const x = JSON.parse(readFileSync(new URL(`./test/outils/${f}`, import.meta.url), "utf8"));
      return [x.application, { version: x.version, outils: x.outils }];
    }),
);
const COMPAT = { compatibilityDate: "2026-11-01", compatibilityFlags: ["nodejs_compat"] };
// L'essai de charge (charge/, `npm run charge`) : à part, hors de la CI, sans valve du gratuit.
const CHARGE = process.env.CHARGE === "1";
// Les essais du paiement (lot 3 de l'audit, test/paiement/) : la porte en paiement ouvert, face à un faux Stripe
// (test/faux-stripe.js). Ils tournent à part (`PAIEMENT_ESSAI=1 vitest run`), le reste garde le paiement coupé d'avant.
const PAIEMENT = process.env.PAIEMENT_ESSAI === "1";
// Les simulations (simulations/, à la main, hors de la CI) : la passerelle et le relais sortent par l'aiguillage, qui donne les
// modèles à DeepSeek et tient des boîtes inventées (simulations/README.md). Sans SIMULATION, rien n'en est chargé.
const SIMULATION = process.env.SIMULATION === "1";
const DEHORS = SIMULATION ? "aiguillage" : "faux-modeles";
const SIMULES = SIMULATION ? await import("./simulations/modele.ts") : undefined;
// Les Workers d'applications à clé, un par famille de FAMILLES (commun/familles-applications.ts), construits d'avance par
// wrangler dans .essai/applications-<famille>/ (`npm run construire-applications`). Les essais les joignent aussi en direct
// (leurs avis de licence), sous APPLICATIONS_ESSAI pour la famille « a » et APPLICATIONS_ESSAI_<FAMILLE> pour les autres.
const liaisonEssai = (f: FamilleApplications) => (f === "a" ? "APPLICATIONS_ESSAI" : `APPLICATIONS_ESSAI_${f.toUpperCase()}`);
const versFamilles = (liaison: (f: FamilleApplications) => string) =>
  Object.fromEntries(FAMILLES.map((f) => [liaison(f), { name: workerApplications(f), entrypoint: "Applications" }]));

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
          // Rien en essai : applications-en-essai.test.ts la pose lui-même.
          APPLICATIONS_EN_ESSAI: "",
          PLACES_GRATUITES: CHARGE || SIMULATION ? "10000000" : "50",
          CLE_SESSION: "cle-de-session-essai",
          // Le plancher exige une preuve d'identité récente au « oui » d'un engagement (l'inscription d'essai en vaut une).
          PLANCHER_PREUVE: "1",
          // La production pose le contact et la politique du signalement, et l'adresse des alertes (wrangler.jsonc) ; les
          // essais partent sans, et les posent eux-mêmes.
          SECURITE_CONTACT: "",
          SECURITE_POLITIQUE: "",
          ALERTES_A: "",
          CLE_ANNUAIRE: "cle-annuaire-essai",
          // 32 octets en base64url.
          CLE_ZONE_EUROPE: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
          CLE_ZONE_ETATS_UNIS: "HxwdHhsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA",
          STRIPE_SIGNATURE: "whsec_essai",
          CLE_ADMIN: "admin-essai",
          CLE_CONSOLE: "jeton-de-la-console-des-essais-32-caracteres-au-moins",
          CLE_PONT: "cle-du-pont-des-essais-32-caracteres-au-moins",
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
          // La base de routage des entreprises (entreprises/, plan 26.E), un second jeu de migrations pour un Worker joint.
          TEST_MIGRATIONS_ENTREPRISES: await readD1Migrations("./entreprises/migrations"),
          ...(CHARGE ? { CHARGE_N: process.env.CHARGE_N ?? "1000", CHARGE_PARALLELE: process.env.CHARGE_PARALLELE ?? "100", CHARGE_ECHANTILLON: process.env.CHARGE_ECHANTILLON ?? "200" } : {}),
          // L'expéditeur des courriels du parrainage ; la liaison COURRIEL est le faux envoi (test/faux-modeles.js, FauxCourriel).
          COURRIEL_DE: "parrainage@notifications.megga.ai",
          COURRIEL_COMPTE_DE: "compte@notifications.megga.ai",
          ADRESSE_CONSOLE: "https://app.megga.ai",
          // Le paiement réel, simulé : le chemin de la production une fois ouverte (le faux Stripe accepte une clé « live »).
          ...(SIMULES ? { EVALUATION: SIMULES.evaluation() } : {}),
          ...(PAIEMENT ? { PAIEMENT: "reel", STRIPE_CLE: "rk_live_cle-des-essais" } : {}),
        },
        serviceBindings: {
          FAUX: "faux-modeles",
          GARDE: "garde-sortie",
          ...(SIMULES ? { SIMULATION: "aiguillage" } : {}),
          COURRIEL: { name: "faux-modeles", entrypoint: "FauxCourriel" },
          // Pour les essais seulement : les Workers d'applications à clé, joints en direct (liaisonEssai).
          ...versFamilles(liaisonEssai),
          // Un Worker bâti comme la famille « b », avec une fausse intégration qui tente de sortir hors du filtre (test/applications-sortie.ts).
          APPLICATIONS_ESSAI_SORTIE: { name: "megga-clone-applications-sortie", entrypoint: "Applications" },
          // Le même, bâti comme la famille « a », avec la fausse intégration à la place de Notion.
          APPLICATIONS_ESSAI_SORTIE_A: { name: "megga-clone-applications-sortie", entrypoint: "ApplicationsA" },
          ...(PAIEMENT ? { STRIPE_API: "faux-stripe" } : {}),
          // Le faux service de la dictée (src/porte/dictee.ts) : la porte n'appelle jamais le vrai en essai.
          DICTEE_API: "faux-dictee",
          // Pour les essais seulement : la porte des entreprises (entreprises/), jointe en direct.
          ENTREPRISES_ESSAI: "megga-clone-entreprises",
          PASSERELLE_ENTREPRISES: "fausse-passerelle",
          FAUX_RELAIS_ENTREPRISES: "faux-relais",
          // Pour les essais seulement : le serveur d'exemple d'un site, joint en direct (test/entreprises/site-exemple.ts).
          SITE_EXEMPLE: "site-exemple",
          // Pour les essais seulement : l'entrée des entreprises du relais, avec sa marque, sans elle et avec une autre.
          RELAIS_ENTREPRISES: { name: "megga-clone-relais", entrypoint: "RelaisEntreprises", props: { appelant: MARQUE_ENTREPRISES } },
          RELAIS_SANS_MARQUE: { name: "megga-clone-relais", entrypoint: "RelaisEntreprises" },
          RELAIS_AUTRE_MARQUE: { name: "megga-clone-relais", entrypoint: "RelaisEntreprises", props: { appelant: "megga-clone" } },
        },
        // Pour les essais seulement : la base de routage des entreprises, la même que celle de leur Worker.
        d1Databases: { ROUTAGE_ESSAI: "routage-entreprises" },
        // La liaison send_email de wrangler.jsonc est remplacée par le faux envoi ci-dessus, qui note ce qui partirait.
        email: { send_email: [] },
        // Pour les essais seulement : la trésorerie de la passerelle, lue et réglée depuis les essais, et les instances des
        // entreprises, et les compteurs du site d'exemple.
        durableObjects: {
          TRESORERIE_ESSAI: { className: "Tresorerie", scriptName: "megga-clone-passerelle" },
          INSTANCES_ENTREPRISES_ESSAI: { className: "Entreprise", scriptName: "megga-clone-entreprises", useSQLite: true },
          COMPTEURS_SITE_ESSAI: { className: "Compteur", scriptName: "site-exemple", useSQLite: true },
        },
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
            outboundService: DEHORS,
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
              ACCORD_RETOUR: "https://app.megga.ai/clone/accord",
              ACCORD_RAPPEL: "https://app.megga.ai/api/clone/accord",
              COMPOSIO_API_KEY: "cle-composio-essai",
              COMPOSIO_URL: "https://composio.example/api/v3.1",
              GOOGLE_COMPTES_URL: "https://accounts.google.example/o/oauth2/v2/auth",
              GOOGLE_JETONS_URL: "https://oauth2.google.example/token",
              GOOGLE_GMAIL_URL: "https://gmail.google.example",
              GOOGLE_AGENDA_URL: "https://agenda.google.example",
              MICROSOFT_CLIENT_ID: "client-essai-microsoft",
              MICROSOFT_CLIENT_SECRET: "secret-client-microsoft",
              MICROSOFT_RETOUR: "https://app.megga.ai/api/clone/microsoft",
              MICROSOFT_COMPTES_URL: "https://login.microsoft.example/common/oauth2/v2.0/authorize",
              MICROSOFT_JETONS_URL: "https://login.microsoft.example/common/oauth2/v2.0/token",
              MICROSOFT_GRAPH_URL: "https://graph.microsoft.example",
              // La liste fermée des entreprises d'essai (plan 26.E, E3).
              ENTREPRISES_RELAIS: JSON.stringify(LISTE_ESSAI),
            },
            // Les applications à clé (sous-lot 26.4) : le Worker de chaque famille, joint par le relais seul (APPLICATIONS_<FAMILLE>).
            serviceBindings: versFamilles(liaisonApplications),
            outboundService: DEHORS,
          },
          // Le Worker d'applications à clé de chaque famille (wrangler nomme le fichier construit d'après familles/<famille>.ts).
          // Les éditeurs de la famille « a » (Stripe, Notion et les autres) et les serveurs des titulaires d'essai de la famille
          // « b » sont le faux fournisseur.
          ...FAMILLES.map((f) => ({
            name: workerApplications(f),
            modules: true,
            scriptPath: `./.essai/applications-${f}/${f}.js`,
            ...COMPAT,
            outboundService: "faux-modeles",
          })),
          {
            // Le même filtre de sortie que la famille « b », face à une fausse intégration (test/applications-sortie.ts).
            name: "megga-clone-applications-sortie",
            modules: true,
            scriptPath: "./.essai/applications-sortie/index.js",
            ...COMPAT,
            outboundService: "faux-modeles",
          },
          {
            // Les entreprises (entreprises/, plan 26.E), construit d'avance dans .essai/ (test/entreprises/worker-essai.ts).
            name: "megga-clone-entreprises",
            modules: true,
            scriptPath: "./.essai/entreprises/index.js",
            ...COMPAT,
            bindings: ENTREPRISES_ESSAI,
            durableObjects: { ENTREPRISES: { className: "Entreprise", useSQLite: true } },
            d1Databases: { ROUTAGE: "routage-entreprises" },
            serviceBindings: { PASSERELLE: { name: SIMULATION ? "megga-clone-passerelle" : "fausse-passerelle", entrypoint: "Passerelle" }, RELAIS: { name: "faux-relais", entrypoint: "RelaisEntreprises" } },
            ratelimits: {
              DEBIT_REFUS: { namespace_id: "2001", simple: { limit: 20, period: 60 } },
              DEBIT_ENTREPRISE: { namespace_id: "2002", simple: { limit: 600, period: 60 } },
              DEBIT_ADMIN: { namespace_id: "2003", simple: { limit: 20, period: 60 } },
            },
            outboundService: "garde-sortie",
          },
          {
            // La passerelle que voient les entreprises : elle répond ce que l'essai demande, ou transmet à la vraie.
            name: "fausse-passerelle",
            modules: true,
            scriptPath: "./test/entreprises/fausse-passerelle.js",
            ...COMPAT,
            serviceBindings: { VRAIE: { name: "megga-clone-passerelle", entrypoint: "Passerelle" } },
            outboundService: "garde-sortie",
          },
          // Le relais que voient les entreprises : l'adresse, les gestes et les réponses que l'essai demande, ou celles du vrai.
          { name: "faux-relais", modules: true, scriptPath: "./test/entreprises/faux-relais.js", ...COMPAT, serviceBindings: { VRAI: { name: "megga-clone-relais", entrypoint: "RelaisEntreprises", props: { appelant: MARQUE_ENTREPRISES } } }, outboundService: "garde-sortie" },
          {
            // Le serveur d'exemple d'un site (entreprises/site-exemple/), construit d'avance avec les entreprises. Aucune configuration de
            // wrangler ne le décrit : il ne se déploie pas d'ici.
            name: "site-exemple",
            modules: true,
            scriptPath: "./.essai/site-exemple/index.js",
            ...COMPAT,
            bindings: REGLAGES_SITE_EXEMPLE,
            durableObjects: { COMPTEURS: { className: "Compteur", useSQLite: true } },
            outboundService: "garde-sortie",
          },
          { name: "faux-modeles", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "faux-modeles", OUTILS_EPINGLES } },
          { name: "garde-sortie", modules: true, scriptPath: "./test/faux-modeles.js", ...COMPAT, bindings: { NOM: "garde-sortie", OUTILS_EPINGLES } },
          ...(SIMULES
            ? [{
                name: "aiguillage", modules: true, scriptPath: "./simulations/aiguillage.js", ...COMPAT,
                serviceBindings: { FAUX: "faux-modeles", MODELE: SIMULES.modele, DIRECT: SIMULES.direct, RELEVE: SIMULES.relever },
              }]
            : []),
          { name: "faux-stripe", modules: true, scriptPath: "./test/faux-stripe.js", ...COMPAT },
          { name: "faux-dictee", modules: true, scriptPath: "./test/faux-dictee.js", ...COMPAT },
        ],
      },
    }),
  ],
  // outils/ : les essais des scripts, sous Node (node --test), pas dans le moteur des Workers.
  test: {
    setupFiles: ["./test/preparer.ts"],
    // Quinze secondes par essai et par crochet. Le défaut de vitest est de cinq secondes par essai et de dix par crochet : les
    // essais traversent plusieurs Workers et les plus longs (c4-plancher, securite, la panne de Google et ses reprises de
    // 300 ms puis 600 ms par palier) prennent 2 à 4 s quand la CI passe, et dépassaient les cinq secondes sur une machine
    // lente (22.12.2026). Un essai qui dépasse son délai n'est pas arrêté pour autant : il continue de tourner une fois
    // abandonné, et laisse derrière lui un journal vidé ou une réservation de trésorerie que les essais suivants lisent, d'où
    // des échecs ailleurs, sur des assertions sans rapport (constat du 17.12.2026). Le crochet compte autant : les beforeEach
    // d'ici appellent le réseau.
    testTimeout: 15_000,
    hookTimeout: 15_000,
    include: SIMULATION ? ["simulations/**/*.sim.ts"] : CHARGE ? ["charge/**/*.test.ts"] : PAIEMENT ? ["test/paiement/**/*.test.ts"] : ["test/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...(PAIEMENT || CHARGE ? [] : ["test/paiement/**"])],
    ...(CHARGE || SIMULATION ? { testTimeout: 0, hookTimeout: 0 } : {}),
  },
}));
