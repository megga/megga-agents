import { expect, type Page, test } from "@playwright/test";
import { preparerPrecedent, rechargerPuisPrecedent } from "./rechargement";

// Un écran rechargé, puis Précédent aussitôt : l'écran d'avant se montre, jamais une page vide (src/proxy.ts), à l'inscription
// et à l'étape de sécurité. L'onboarding a son parcours (clone-premiers-pas.spec.ts).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : ses codes par e-mail ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.77" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-rechargement-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-rechargement";

const PARRAIN = "?parrain=ZZZZ2345";
const PREMIERE = `${APP}/clone/securite/premiere`;

const titre = (page: Page) => page.getByRole("heading", { level: 1 });

/** Le dernier code reçu par e-mail, dans la boîte du faux courriel. */
async function codeRecu(): Promise<string> {
  let code = "";
  await expect
    .poll(async () => {
      const { texte } = (await (await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`)).json()) as { texte: string | null };
      return (code = texte?.match(/\d{6}/)?.[0] ?? "");
    })
    .not.toBe("");
  return code;
}

async function demanderLeCode(page: Page) {
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone/inscription/code${PARRAIN}`);
}

test("un écran rechargé puis Précédent aussitôt : l'écran d'avant, jamais une page vide", async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await preparerPrecedent(page);

  // L'inscription, venue du lien d'un parrain que la porte ne connaît pas : le code, rechargé, n'est plus demandé ; Précédent
  // rend le formulaire.
  await page.goto(`${APP}/clone/inscription${PARRAIN}`);
  await demanderLeCode(page);
  await rechargerPuisPrecedent(page);
  await expect(page).toHaveURL(`${APP}/clone/inscription/email${PARRAIN}`);
  await expect(titre(page)).toHaveText("Créer mon compte");
  await expect(titre(page)).toBeVisible();

  // L'étape de sécurité : le mot de passe de l'application, puis Précédent.
  await demanderLeCode(page);
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(`${PREMIERE}?parrainage=ignore`);
  // La phrase du code de parrainage vient de l'adresse, au rendu du serveur comme dans le navigateur.
  await page.reload();
  await expect(page.getByText("Le code de parrainage n'a pas été reconnu.")).toBeVisible();
  await page.getByRole("button", { name: "Application d'authentification" }).click();
  await expect(page).toHaveURL(`${PREMIERE}/application`);
  await expect(titre(page)).toHaveText("Application d'authentification");
  await rechargerPuisPrecedent(page);
  await expect(page).toHaveURL(`${PREMIERE}?parrainage=ignore`);
  await expect(titre(page)).toHaveText("Sécurisez votre compte");
  await expect(titre(page)).toBeVisible();
  // Suivant rend l'écran quitté.
  await page.goForward();
  await expect(page).toHaveURL(`${PREMIERE}/application`);
  await expect(titre(page)).toHaveText("Application d'authentification");
  await expect(titre(page)).toBeVisible();
  expect(erreurs).toEqual([]);
});
