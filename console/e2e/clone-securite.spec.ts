import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, type Page, test } from "@playwright/test";
import { tenir } from "./appui";
import { reglerJauge } from "./autonomie";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// La sécurité d'un clone (décision de Thomas du 26.11.2026, le plancher) : le titulaire pose une clé d'accès juste après
// l'inscription, se connecte avec elle, pose la double authentification (le code lu dans l'application, calculé ici d'après
// la clé affichée), se connecte avec son mot de passe puis son code, puis avec un code de secours tapé sans son tiret (il est
// remis : lib/preuve.ts, codeSecours). Puis la file « À valider » : la porte attend une preuve
// d'identité (simulée à l'écran, la première fois), le titulaire la donne avec sa clé, et le geste repart seul ; la session
// neuve de la porte porte forte_le. Le navigateur a une clé d'accès virtuelle (Chromium). Le clone tourne en local (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.153" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-securite-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-securite";

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

async function confirmer(page: Page, action: string) {
  const d = fenetre(page);
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

/** Une clé d'accès virtuelle dans le navigateur : elle répond seule, empreinte comprise. */
async function cleVirtuelle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

/** Le code du moment, comme l'application le montrerait, d'après la clé affichée (par groupes de quatre). */
const codeDe = (cle: string) => createOTP(new TextDecoder().decode(base32.decode(cle.replace(/\s/g, "")))).totp();

async function seDeconnecter(page: Page) {
  await page.goto(`${APP}/clone`);
  await page.getByRole("link", { name: "Réglages" }).click();
  await page.getByRole("dialog", { name: "Réglages" }).getByRole("button", { name: "Se déconnecter" }).click();
  await confirmer(page, "Se déconnecter");
  // « À bientôt » (la toile), puis « Se reconnecter » mène à la connexion.
  await expect(page).toHaveURL(/\/clone\/a-bientot$/);
  await expect(page.getByRole("heading", { level: 1, name: /^À bientôt, / })).toBeVisible();
  await page.getByRole("link", { name: "Se reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
}

test("une clé d'accès et la double authentification : les poser, se connecter avec chacune, valider avec la preuve", async ({ page }) => {
  test.setTimeout(6 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await cleVirtuelle(page);

  // L'inscription, puis la sécurité : la clé d'accès d'abord.
  await page.goto(`${APP}/clone/inscription`);
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  // Les deux accords (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page.getByRole("heading", { name: "Sécurisez votre compte" })).toBeVisible();
  await capture(page, "securite-premiere-fois");
  await page.getByRole("button", { name: /^Clé d'accès/ }).click();
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(page, APP);

  // Compte et sécurité, depuis les Réglages : la clé est là.
  await page.getByRole("link", { name: "Réglages" }).click();
  await page.getByRole("link", { name: "Compte et sécurité" }).click();
  await expect(page).toHaveURL(`${APP}/clone/reglages/compte`);
  await expect(page.getByTestId("cles-acces").getByRole("listitem")).toHaveCount(1);

  // La connexion par la clé d'accès, sans mot de passe ni code.
  await seDeconnecter(page);
  await page.getByRole("button", { name: "Clé d'accès", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // La double authentification : le mot de passe, la clé lue à l'écran, le premier code, les codes de secours.
  await page.goto(`${APP}/clone/securite`);
  await page.getByLabel("Votre mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Activer" }).click();
  await confirmer(page, "Activer");
  const cle = await page.locator("code").first().innerText();
  await page.getByLabel("Code à 6 chiffres").fill(await codeDe(cle));
  await page.getByRole("button", { name: "Vérifier" }).click();
  // Un code de secours noté, pour une connexion plus loin.
  const secours = (await page.getByRole("listitem").filter({ hasText: /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/ }).first().innerText()).trim();
  // Un clic court ne fait rien ; tenu 3 s, le bouton finit, sans question.
  const note = page.getByRole("button", { name: "J'ai noté mes codes" });
  await note.click();
  await tenir(page, note, 2_000);
  await expect(note).toBeVisible();
  await expect(fenetre(page)).toHaveCount(0);
  await tenir(page, note);
  await expect(page.getByText("Double authentification activée.")).toBeVisible();
  await capture(page, "securite-gestion");

  // La connexion par le mot de passe, puis le code.
  await seDeconnecter(page);
  expect(await connexion(page, COURRIEL, MOT_DE_PASSE)).toBe(200);
  await expect(page).toHaveURL(/\/connexion\/code$/);
  await page.getByLabel("Le code de votre application").fill(await codeDe(cle));
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // Par un code de secours, tapé sans son tiret : il est remis (Better Auth compare à l'identique).
  await seDeconnecter(page);
  expect(await connexion(page, COURRIEL, MOT_DE_PASSE)).toBe(200);
  await expect(page).toHaveURL(/\/connexion\/code$/);
  await page.getByRole("button", { name: "Utiliser un code de secours" }).click();
  // Le code de secours a son adresse : Précédent revient au code de l'application, Suivant au code de secours.
  await expect(page).toHaveURL(/\/connexion\/code\/secours$/);
  await page.goBack();
  await expect(page.getByLabel("Le code de votre application")).toBeFocused();
  await page.goForward();
  await page.getByLabel("Code de secours").fill(secours.replace("-", ""));
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // Une proposition à valider : les mails en « Proposer », un mail préparé.
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "julie.martin@atelier-martin.fr", sujet: "Le devis", corps: "Bonjour Julie,\n\nC'est signé.\n\nBelle journée" })}`);
  await page.goto(`${APP}/clone/a-valider`);
  const carte = page.locator('[data-testid^="carte-"]:visible');
  await expect(carte).toHaveCount(1);

  // Le plancher, simulé à l'écran la première fois : la porte attend une preuve d'identité récente.
  let premiere = true;
  await page.route("**/api/clone/a-valider", async (route) => {
    if (route.request().method() !== "POST" || !premiere) return route.fallback();
    premiere = false;
    await route.fulfill({ status: 403, json: { erreur: "Confirmez votre identité pour valider cet engagement.", preuve: true } });
  });
  // Envoyer part au clic : la porte refuse, et la preuve d'identité s'ouvre.
  await carte.getByRole("button", { name: "Envoyer" }).click();
  const ouverte = fenetre(page);
  await expect(ouverte).toContainText("Confirmez votre identité");
  // Le choix de la toile : la clé et l'application en lignes (jamais un code de secours au plancher) ; l'action en sous-titre.
  await expect(ouverte).toContainText("Écrire à julie.martin@atelier-martin.fr");
  await expect(ouverte.getByRole("button", { name: /^Application d'authentification/ })).toBeVisible();
  await expect(ouverte.getByRole("button", { name: /^Code de secours/ })).toHaveCount(0);
  // L'application : son code, puis « Autre méthode » ramène au choix.
  await ouverte.getByRole("button", { name: /^Application d'authentification/ }).click();
  await expect(ouverte.getByLabel("Code reçu")).toBeVisible();
  await ouverte.getByRole("button", { name: "Autre méthode" }).click();
  await capture(page, "securite-preuve");
  await ouverte.getByRole("button", { name: /^Clé d'accès/ }).click();
  await expect(ouverte).toHaveCount(0);

  // La preuve faite, le geste repart seul (comme la toile) : la session neuve, forte, part à la porte avec la validation,
  // et le mail part, sans second clic.
  await expect(carte).toHaveCount(0);
  expect(erreurs).toEqual([]);
});
