import { expect, type Page, test } from "@playwright/test";
import { parEmail } from "./connexion";

// Les écrans de la connexion (maquette du 22.12.2026) : une adresse par écran, Précédent et Suivant du navigateur, le focus, et
// chaque erreur à sa place. Les refus sont simulés à l'écran ; les vraies connexions sont dans clone-securite et clone-oubli.

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.91" } });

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
