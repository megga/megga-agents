import { type Browser, expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// L'activité et les alertes d'un clone (docs/clone-agent/24, étape 3), avec la vraie porte (CLONE_DIR) : la connexion se lit
// dans Activité et appareils ; un second navigateur (un nouvel appareil) déclenche le courriel d'alerte ; depuis le premier,
// « Ce n'était pas moi » le déconnecte, puis le mot de passe se change, après la preuve d'identité par un code reçu au
// courriel ; le second navigateur n'est plus connecté.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.141" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-activite-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-activite";
const NOUVEAU = "le-nouveau-mot-de-passe-du-parcours";

async function recu(voulu: (texte: string) => boolean): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    if (texte && voulu(texte)) return texte;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun courriel reçu");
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

async function seConnecter(page: Page) {
  await page.goto(`${APP}/connexion`);
  expect(await connexion(page, COURRIEL, MOT_DE_PASSE)).toBe(200);
}

/** Un autre navigateur, sans le témoin d'appareil du premier : un nouvel appareil. */
const autreNavigateur = async (browser: Browser) => (await browser.newContext({ locale: "fr-FR", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0" })).newPage();

test("activité, alerte de nouvel appareil, « Ce n'était pas moi » puis le mot de passe", async ({ page, browser }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // L'inscription (le premier appareil), puis une connexion depuis lui.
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
  await page.getByLabel("Code reçu par e-mail").fill((await recu((t) => /\d{6}/.test(t))).match(/\d{6}/)![0]);
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page.getByRole("heading", { name: "Sécurisez votre compte" })).toBeVisible();
  await page.context().clearCookies({ name: /session/ });
  await seConnecter(page);
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(page, APP);

  // Activité et appareils : cet appareil, et la connexion dans l'activité récente.
  await page.goto(`${APP}/clone/securite`);
  await page.getByRole("link", { name: "Activité et appareils" }).click();
  await expect(page.getByRole("heading", { name: "Activité et appareils" })).toBeVisible();
  await expect(page.getByTestId("appareils").getByText("Cet appareil")).toBeVisible();
  await expect(page.getByTestId("activite-recente").getByText("Connexion", { exact: true })).toBeVisible();

  // Un nouvel appareil : le courriel d'alerte part à l'adresse du compte.
  const intrus = await autreNavigateur(browser);
  await seConnecter(intrus);
  await expect(intrus).toHaveURL(`${APP}/clone`);
  expect(await recu((t) => t.includes("nouvel appareil"))).toContain("Firefox sur Windows");

  // Depuis le premier appareil : « Ce n'était pas moi », puis le mot de passe.
  await page.reload();
  const ligne = page.getByTestId("appareils").getByRole("listitem").filter({ hasText: "Firefox sur Windows" });
  await ligne.getByRole("button", { name: "Ce n'était pas moi" }).click();
  await capture(page, "activite-pas-moi");
  await confirmer(page, "Ce n'était pas moi");
  await expect(page.getByTestId("nouveau-mot-de-passe")).toBeVisible();
  await expect(page.getByTestId("appareils").getByText("Firefox sur Windows")).toHaveCount(0);
  await page.getByLabel("Mot de passe actuel").fill(MOT_DE_PASSE);
  await page.getByLabel("Nouveau mot de passe").fill(NOUVEAU);
  await page.getByLabel("Le nouveau, une seconde fois").fill(NOUVEAU);
  await page.getByRole("button", { name: "Changer le mot de passe" }).click();
  await fenetre(page).getByRole("button", { name: "Changer le mot de passe", exact: true }).click();
  // Un compte sans clé ni application : la preuve d'identité par un code reçu au courriel.
  const preuve = fenetre(page);
  await expect(preuve).toContainText("Confirmez votre identité");
  // Le code part dès l'ouverture (la toile), l'adresse masquée.
  await expect(preuve).toContainText("Code envoyé à");
  await preuve.getByLabel("Code reçu").fill((await recu((t) => t.includes("Confirmer votre identité"))).match(/\d{6}/)![0]);
  await preuve.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByText("Mot de passe changé. Vos autres appareils sont déconnectés.")).toBeVisible();
  await expect(page.getByTestId("activite-recente").getByText("Mot de passe changé")).toBeVisible();
  await capture(page, "activite-apres");

  // Le second navigateur n'est plus connecté ; ce navigateur-ci l'est toujours.
  await intrus.goto(`${APP}/clone`);
  await expect(intrus).toHaveURL(/\/connexion/);
  await intrus.context().close();
  await page.goto(`${APP}/clone/securite/activite`);
  await expect(page.getByRole("heading", { name: "Activité et appareils" })).toBeVisible();

  expect(erreurs).toEqual([]);
});
