import { generateKeyPairSync, randomBytes } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { type APIResponse, expect, type Page, test } from "@playwright/test";
import { connexion, parEmail } from "./connexion";

// Les écrans de la connexion (maquette du 22.12.2026) : une adresse par écran, Précédent et Suivant du navigateur, le focus, et
// chaque erreur à sa place. Les refus et les coupures du réseau sont simulés à l'écran ; les connexions qui aboutissent se font
// sur l'adresse de la console, où l'inscription d'une entreprise est ouverte (celles d'un clone : clone-securite, clone-oubli).

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const SITE = `http://localhost:${process.env.E2E_PORT || 3311}`;
const MOT_DE_PASSE = "un-mot-de-passe-des-ecrans";
// Une adresse par essai : la limite de débit de la connexion (quelques-unes par 10 secondes et par adresse) ne se partage pas.
test.use({
  extraHTTPHeaders: async ({}, donner, essai) => {
    await donner({ "x-forwarded-for": `198.51.100.${100 + (essai.line % 100)}` });
  },
});

const refuser = (page: Page, chemin: string, code: string, status = 401) => page.route(`**${chemin}`, (route) => route.fulfill({ status, json: { code, message: code } }));
const titre = (page: Page, nom: string) => page.getByRole("heading", { level: 1, name: nom });

test("par e-mail : son adresse, le retour demandé gardé, l'erreur sous son champ puis effacée par Précédent", async ({ page }) => {
  await refuser(page, "/api/auth/sign-in/email", "INVALID_EMAIL_OR_PASSWORD");
  await page.goto(`${APP}/connexion?retour=/admin/invitation`);
  await expect(titre(page, "Se connecter")).toBeVisible();
  await expect(page.locator("input")).toHaveCount(0);
  await parEmail(page);
  await expect(page).toHaveURL(`${APP}/connexion/email?retour=%2Fadmin%2Finvitation`);
  await expect(page).toHaveTitle("Se connecter | MEGGA");
  await expect(titre(page, "Se connecter")).toBeFocused();

  // L'ordre de Tab : l'e-mail, le mot de passe, son œil, puis le pied.
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("E-mail")).toBeFocused();
  await page.getByLabel("E-mail").fill("camille@exemple.fr");
  const motDePasse = page.getByLabel("Mot de passe", { exact: true });
  await motDePasse.fill("pas-le-bon-mot");
  await motDePasse.press("Enter");
  const erreur = page.getByRole("alert").filter({ hasText: "E-mail ou mot de passe incorrect." });
  await expect(erreur).toBeVisible();
  await expect(motDePasse).toBeFocused();
  await expect(motDePasse).toHaveAttribute("aria-invalid", "true");
  await expect(motDePasse).toHaveAccessibleDescription("E-mail ou mot de passe incorrect.");

  await page.goBack();
  await expect(page.getByRole("button", { name: "Clé d'accès", exact: true })).toBeVisible();
  await expect(erreur).toHaveCount(0);
  await page.goForward();
  await expect(page.getByLabel("E-mail")).toHaveValue("camille@exemple.fr");
  await expect(erreur).toHaveCount(0);
});

test("l'adresse ouverte directement montre son écran ; un compte suspendu n'a plus « Mot de passe oublié »", async ({ page }) => {
  await refuser(page, "/api/auth/sign-in/email", "BANNED_USER", 403);
  await page.goto(`${APP}/connexion/email`);
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill("camille@exemple.fr");
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe");
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Compte suspendu." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mot de passe oublié" })).toHaveCount(0);
});

test("une clé d'accès refusée se dit sous son bouton", async ({ page }) => {
  await page.route("**/api/auth/passkey/generate-authenticate-options**", (route) => route.fulfill({ status: 500, json: { message: "panne" } }));
  await page.goto(`${APP}/connexion`);
  await page.waitForLoadState("networkidle");
  const cle = page.getByRole("button", { name: "Clé d'accès", exact: true });
  await cle.click();
  await expect(page.getByRole("alert").filter({ hasText: "Clé d'accès refusée." })).toBeVisible();
  await expect(cle).toHaveClass(/ob-err/);
});

test("le code refusé : sous le champ, où le curseur revient ; le code de secours repart de rien", async ({ page }) => {
  await refuser(page, "/api/auth/two-factor/verify-totp", "INVALID_CODE");
  await page.goto(`${APP}/connexion/code`);
  await page.waitForLoadState("networkidle");
  const champ = page.getByLabel("Le code de votre application");
  await expect(champ).toBeFocused();
  await champ.fill("123456");
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(champ).toHaveAccessibleDescription("Code incorrect.");
  await expect(champ).toBeFocused();
  await expect(page.getByRole("link", { name: "Retour à la connexion" })).toHaveAttribute("href", "/connexion");
  await page.getByRole("button", { name: "Utiliser un code de secours" }).click();
  await expect(page).toHaveURL(`${APP}/connexion/code/secours`);
  await expect(page.getByLabel("Code de secours")).toBeFocused();
  await expect(page.getByLabel("Code de secours")).toHaveValue("");
  await expect(page.getByText("Code incorrect.")).toHaveCount(0);
});

test("le mot de passe oublié : l'adresse du code sans demande revient à l'e-mail ; chaque refus sous son champ", async ({ page }) => {
  let refus: string | null = null;
  await page.route("**/api/clone/mot-de-passe-oublie", (route) => (refus ? route.fulfill({ status: 400, json: { erreur: refus } }) : route.fulfill({ json: { ok: true } })));
  await page.goto(`${APP}/connexion/oublie/code`);
  await expect(page).toHaveURL(`${APP}/connexion/oublie`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("E-mail")).toBeFocused();
  await page.getByLabel("E-mail").fill("camille@exemple.fr");
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page).toHaveURL(`${APP}/connexion/oublie/code`);
  const code = page.getByLabel("Code reçu par e-mail");
  await expect(code).toBeFocused();
  await code.fill("123456");
  const nouveau = page.getByLabel("Nouveau mot de passe");
  const confirmation = page.getByLabel("Le nouveau, une seconde fois");
  await nouveau.fill("un-nouveau-mot-de-passe");
  await confirmation.fill("un-autre-mot-de-passe");
  await confirmation.press("Enter");
  await expect(confirmation).toHaveAccessibleDescription("Les deux nouveaux mots de passe ne sont pas les mêmes.");
  await expect(confirmation).toBeFocused();
  await confirmation.fill("un-nouveau-mot-de-passe");
  refus = "Code incorrect.";
  await page.getByRole("button", { name: "Changer le mot de passe" }).click();
  await expect(code).toHaveAccessibleDescription("Code incorrect.");
  await expect(code).toBeFocused();
});

/** Un geste direct à Better Auth, avec les cookies de la page ; la limite de débit attend son délai. */
async function poster(page: Page, chemin: string, data: Record<string, unknown>): Promise<APIResponse> {
  for (let i = 0; i < 4; i++) {
    const r = await page.request.post(`${SITE}/api/auth${chemin}`, { data, headers: { origin: SITE } });
    if (r.status() !== 429) {
      expect(r.ok(), `${chemin} : ${r.status()} ${await r.text()}`).toBe(true);
      return r;
    }
    await page.waitForTimeout((Number(r.headers()["x-retry-after"] ?? 10) + 1) * 1000);
  }
  throw new Error("toujours limité");
}

const adresse = (nom: string) => `ecrans-${nom}-${Date.now()}@megga.test`;

/** Un compte d'entreprise tout neuf, déconnecté ; `double` : avec la double authentification, sa clé et ses codes de secours. */
async function compteNeuf(page: Page, nom: string, double = false) {
  const courriel = adresse(nom);
  await poster(page, "/sign-up/email", { name: "Atelier des écrans", email: courriel, password: MOT_DE_PASSE });
  let code = async () => "";
  let secours: string[] = [];
  if (double) {
    const { totpURI, backupCodes } = (await (await poster(page, "/two-factor/enable", { password: MOT_DE_PASSE })).json()) as { totpURI: string; backupCodes: string[] };
    const cle = new TextDecoder().decode(base32.decode(new URL(totpURI).searchParams.get("secret")!));
    code = () => createOTP(cle).totp();
    secours = backupCodes;
    await poster(page, "/two-factor/verify-totp", { code: await code() });
  }
  await page.context().clearCookies();
  return { courriel, code, secours };
}

/** L'espace d'une entreprise sans agent. */
async function dansLEspace(page: Page) {
  await expect(page).toHaveURL(`${SITE}/`);
  await expect(page.getByRole("button", { name: "Créer un agent" })).toBeVisible();
}

/** La page sortie du cache du navigateur : Playwright l'éteint, son événement est rejoué. */
const sortieDuCache = (page: Page) => page.evaluate(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));

test("connecté par mot de passe : Précédent puis Suivant ramènent à l'espace ; le mot de passe a quitté la page", async ({ page }) => {
  const { courriel } = await compteNeuf(page, "precedent");
  await page.goto(`${SITE}/connexion`);
  // La page d'après retenue : l'écran « Connecté » se regarde.
  let laisser = () => {};
  const attente = new Promise<void>((f) => (laisser = f));
  await page.route((u) => u.origin === SITE && u.pathname === "/", async (route) => {
    await attente;
    await route.fallback();
  });
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await expect(page.getByRole("button", { name: "Connecté" })).toBeVisible();
  await expect(page.locator("#mot-de-passe")).toHaveValue("");
  laisser();
  await dansLEspace(page);
  await page.goBack();
  await dansLEspace(page);
  await page.goForward();
  await dansLEspace(page);

  // La session fermée depuis : la page gardée laisse se reconnecter, sans renvoyer à l'espace sans fin.
  await page.goto(`${SITE}/connexion`);
  await dansLEspace(page);
  await page.context().clearCookies();
  await page.goto(`${SITE}/connexion`);
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await dansLEspace(page);
  await page.context().clearCookies();
  await page.goBack();
  await expect(page.getByRole("button", { name: "E-mail", exact: true })).toBeVisible();
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await dansLEspace(page);
});

test("le compte créé : Précédent ramène à l'espace", async ({ page }) => {
  await page.goto(`${SITE}/connexion`);
  await expect(async () => {
    if (new URL(page.url()).pathname === "/connexion") await page.getByRole("button", { name: "Pas encore de compte ?" }).click({ timeout: 2_000 });
    await expect(page).toHaveURL(`${SITE}/connexion/inscription`, { timeout: 2_000 });
  }).toPass();
  await page.getByLabel("Nom de votre entreprise").fill("Atelier des écrans");
  await page.getByLabel("E-mail").fill(adresse("creation"));
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await dansLEspace(page);
  await page.goBack();
  await dansLEspace(page);
});

/**
 * Une clé d'accès déjà posée dans le navigateur : elle répond seule. Les clés sont attachées à l'espace client (auth.ts, rpIdDe) :
 * la demande et la vérification sont simulées ici, la session est vraie.
 */
async function clePosee(page: Page) {
  await page.route("**/api/auth/passkey/generate-authenticate-options", (route) =>
    route.fulfill({ json: { challenge: randomBytes(32).toString("base64url"), rpId: "localhost", userVerification: "preferred", timeout: 60_000 } }),
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  await cdp.send("WebAuthn.addCredential", {
    authenticatorId,
    credential: {
      credentialId: randomBytes(16).toString("base64"),
      isResidentCredential: true,
      rpId: "localhost",
      privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
      userHandle: randomBytes(8).toString("base64"),
      signCount: 1,
    },
  });
}

test("connecté par la clé d'accès : revenir à la connexion ramène à l'espace", async ({ page }) => {
  const { courriel } = await compteNeuf(page, "cle");
  await clePosee(page);
  await page.goto(`${SITE}/connexion`);
  // L'écran par e-mail reste devant dans l'historique : Suivant rendra la page gardée.
  await parEmail(page);
  await page.goBack();
  await page.route("**/api/auth/passkey/verify-authentication", async (route) => {
    await poster(page, "/sign-in/email", { email: courriel, password: MOT_DE_PASSE });
    await route.fulfill({ json: { session: {}, user: {} } });
  });
  await page.getByRole("button", { name: "Clé d'accès", exact: true }).click();
  await dansLEspace(page);
  await page.goForward();
  await dansLEspace(page);
});

test("la clé d'accès, réseau coupé : la phrase de panne, et le bouton repart", async ({ page }) => {
  await clePosee(page);
  await page.goto(`${SITE}/connexion`);
  await page.waitForLoadState("networkidle");
  const cle = page.getByRole("button", { name: "Clé d'accès", exact: true });
  // La réponse de la clé qui ne part pas, puis la demande elle-même.
  for (const chemin of ["verify-authentication", "generate-authenticate-options"]) {
    await page.route(`**/api/auth/passkey/${chemin}`, (route) => route.abort());
    await cle.click();
    await expect(page.locator("main").getByRole("alert"), chemin).toHaveText("Un souci est survenu. Réessayez.");
    await expect(cle).not.toHaveAttribute("aria-busy", "true");
    await expect(cle).not.toHaveClass(/ob-err/);
    await page.reload();
    await page.waitForLoadState("networkidle");
  }
});

test("la connexion finie par un code : Précédent ramène à l'espace, le mot de passe a quitté la page dès l'étape du code", async ({ page }) => {
  const { courriel, code, secours } = await compteNeuf(page, "code", true);
  await page.goto(`${SITE}/connexion`);
  // Le départ vers l'écran du code sans suite (204) : la page quittée se regarde, puis on y va.
  await page.route("**/connexion/code", (route) => route.fulfill({ status: 204 }));
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await expect(page.locator("#mot-de-passe")).toHaveValue("");
  await page.unroute("**/connexion/code");
  await page.goto(`${SITE}/connexion/code`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Le code de votre application").fill(await code());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await dansLEspace(page);
  await page.goBack();
  await dansLEspace(page);

  // Par un code de secours : l'écran du code, gardé derrière lui, ramène aussi à l'espace.
  await page.context().clearCookies();
  await page.goto(`${SITE}/connexion`);
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await expect(page).toHaveURL(`${SITE}/connexion/code`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Utiliser un code de secours" }).click();
  await page.getByLabel("Code de secours").fill(secours[0]);
  await page.getByRole("button", { name: "Vérifier" }).click();
  await dansLEspace(page);
  await page.goBack();
  await dansLEspace(page);
});

test("la page sortie du cache du navigateur : sans mot de passe, et à l'espace si la session est ouverte", async ({ page }) => {
  const { courriel } = await compteNeuf(page, "cache");
  await page.goto(`${SITE}/connexion/email`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill(courriel);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await sortieDuCache(page);
  await expect(page.getByLabel("Mot de passe", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("E-mail")).toHaveValue(courriel);
  await expect(page).toHaveURL(`${SITE}/connexion/email`);
  await poster(page, "/sign-in/email", { email: courriel, password: MOT_DE_PASSE });
  await sortieDuCache(page);
  await dansLEspace(page);
});

test("Précédent pendant l'envoi : un refus ne se dit pas sur l'autre écran, une connexion acceptée mène à l'espace", async ({ page }) => {
  const { courriel } = await compteNeuf(page, "pendant");
  let repondre = () => {};
  let accepter = false;
  await page.route("**/api/auth/sign-in/email", async (route) => {
    await new Promise<void>((f) => (repondre = f));
    if (accepter) return route.fallback();
    await route.fulfill({ status: 401, json: { code: "INVALID_EMAIL_OR_PASSWORD", message: "refus" } });
  });
  await page.goto(`${SITE}/connexion`);
  const envoyer = async () => {
    await parEmail(page);
    await page.getByLabel("E-mail").fill(courriel);
    await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
    const demande = page.waitForRequest("**/api/auth/sign-in/email");
    await page.getByRole("button", { name: "Continuer", exact: true }).click();
    await demande;
    await page.goBack();
    await expect(page.getByRole("button", { name: "E-mail", exact: true })).toBeVisible();
  };
  await envoyer();
  const refus = page.waitForResponse("**/api/auth/sign-in/email");
  repondre();
  await (await refus).finished();
  await page.waitForTimeout(500);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

  accepter = true;
  await envoyer();
  const acceptee = page.waitForResponse("**/api/auth/sign-in/email");
  repondre();
  expect((await acceptee).status()).toBe(200);
  await dansLEspace(page);
});

test("Précédent pendant l'envoi d'un code : le refus ne se dit pas sur l'autre écran ; le mot de passe changé se dit", async ({ page }) => {
  let repondre = () => {};
  let statut = 401;
  const retenir = (chemin: string) =>
    page.route(`**${chemin}`, async (route) => {
      if (route.request().postDataJSON()?.geste === "demander") return route.fulfill({ status: 204 });
      await new Promise<void>((f) => (repondre = f));
      await (statut === 204 ? route.fulfill({ status: 204 }) : route.fulfill({ status: statut, json: { code: "INVALID_CODE", erreur: "Code incorrect." } }));
    });
  const alertes = page.locator("main").getByRole("alert");
  /** Envoyer, revenir par Précédent, puis laisser partir la réponse. */
  const quitter = async (chemin: string, bouton: string, retour: string) => {
    const demande = page.waitForRequest(`**${chemin}`);
    const reponse = page.waitForResponse(`**${chemin}`);
    await page.getByRole("button", { name: bouton, exact: true }).click();
    await demande;
    await page.goBack();
    await expect(page).toHaveURL(retour);
    repondre();
    await reponse;
  };

  const secours = "/api/auth/two-factor/verify-backup-code";
  await retenir(secours);
  await page.goto(`${APP}/connexion/code`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Utiliser un code de secours", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/connexion/code/secours`);
  await page.locator("#code").fill("aaaaa-bbbbb");
  await quitter(secours, "Vérifier", `${APP}/connexion/code`);
  await page.waitForTimeout(500);
  await expect(alertes).toHaveCount(0);

  const oubli = "/api/clone/mot-de-passe-oublie";
  await retenir(oubli);
  await page.goto(`${APP}/connexion/oublie`);
  await page.waitForLoadState("networkidle");
  await page.locator("#courriel").fill("camille@exemple.fr");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(`${APP}/connexion/oublie/code`);
  const remplir = async () => {
    await page.locator("#code").fill("123456");
    await page.locator("#nouveau").fill(MOT_DE_PASSE);
    await page.locator("#confirmation").fill(MOT_DE_PASSE);
  };
  const changer = (await page.locator("form button[type=submit]").innerText()).trim();
  await remplir();
  await quitter(oubli, changer, `${APP}/connexion/oublie`);
  await page.waitForTimeout(500);
  await expect(alertes).toHaveCount(0);

  await page.goForward();
  statut = 204;
  await remplir();
  await quitter(oubli, changer, `${APP}/connexion/oublie`);
  await expect(page.locator("main").getByRole("status")).toBeVisible();
  await expect(page.locator("#courriel")).toHaveCount(0);
});

test("un fournisseur en panne : la phrase générale, et le bouton repart", async ({ page }) => {
  await refuser(page, "/api/auth/sign-in/social", "TOO_MANY", 429);
  await page.goto(`${APP}/connexion`);
  await page.waitForLoadState("networkidle");
  const google = page.getByRole("button", { name: /Google/ });
  test.skip((await google.count()) === 0, "aucun fournisseur allumé ici");
  await google.click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Un souci est survenu. Réessayez.");
  await expect(google).not.toHaveAttribute("aria-disabled", "true");
});

test("le réseau coupé : la phrase de panne, et le bouton repart, à la connexion comme au code", async ({ page }) => {
  await page.route("**/api/auth/**", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await page.goto(`${APP}/connexion/email`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill("camille@exemple.fr");
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe");
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Un souci est survenu. Réessayez.");
  await expect(page.getByRole("button", { name: "Continuer", exact: true })).not.toHaveAttribute("aria-disabled", "true");

  await page.goto(`${APP}/connexion/code`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Le code de votre application").fill("123456");
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Un souci est survenu. Réessayez.");
  await expect(page.getByRole("button", { name: "Vérifier" })).not.toHaveAttribute("aria-disabled", "true");
});

test("sur un petit téléphone, la phrase sous le champ refusé se voit entière ; rien ne bouge quand elle se voit déjà", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  let refus: string | null = null;
  await page.route("**/api/clone/mot-de-passe-oublie", (route) => (refus ? route.fulfill({ status: 400, json: { erreur: refus } }) : route.fulfill({ json: { ok: true } })));
  await page.goto(`${APP}/connexion/oublie`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("E-mail").fill("camille@exemple.fr");
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await page.getByLabel("Code reçu par e-mail").fill("123456");
  /** La phrase et son champ, entiers dans la partie visible de la carte. */
  const visible = (id: string) =>
    page.evaluate((id) => {
      const zone = document.querySelector(".ob-contenu")!.getBoundingClientRect();
      const phrase = document.querySelector(".ob-contenu [role=alert]");
      const champ = document.getElementById(id)!;
      return document.activeElement === champ && !!phrase && [champ, phrase].every((e) => e.getBoundingClientRect().top >= zone.top - 0.5 && e.getBoundingClientRect().bottom <= zone.bottom + 0.5);
    }, id);
  const defile = () => page.evaluate(() => document.querySelector(".ob-contenu")!.scrollTop);
  const confirmation = page.getByLabel("Le nouveau, une seconde fois");
  await page.getByLabel("Nouveau mot de passe").fill("un-nouveau-mot-de-passe");
  await confirmation.fill("un-autre-mot-de-passe");
  await confirmation.press("Enter");
  await expect(confirmation).toHaveAccessibleDescription("Les deux nouveaux mots de passe ne sont pas les mêmes.");
  await expect.poll(() => visible("confirmation")).toBe(true);
  if (process.env.E2E_CAPTURES) await page.screenshot({ path: `${process.env.E2E_CAPTURES}/oubli-refus-telephone.png` });
  // Le même refus, la phrase déjà visible : la carte ne bouge pas.
  const avant = await defile();
  await confirmation.press("Enter");
  await expect.poll(() => visible("confirmation")).toBe(true);
  await page.waitForTimeout(200);
  expect(await defile()).toBe(avant);

  await confirmation.fill("un-nouveau-mot-de-passe");
  for (const [phrase, id] of [["Le mot de passe fait 8 caractères au moins.", "nouveau"], ["Code incorrect.", "code"]] as const) {
    refus = phrase;
    await page.getByRole("button", { name: "Changer le mot de passe" }).click();
    await expect(page.locator(`#${id}`)).toHaveAccessibleDescription(phrase);
    await expect.poll(() => visible(id), phrase).toBe(true);
  }
});
