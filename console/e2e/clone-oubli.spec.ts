import { expect, type Page, test } from "@playwright/test";
import { connexion, parEmail } from "./connexion";
import { passerPremiersPas } from "./premiers-pas";

// Le mot de passe oublié d'un clone (docs/clone-agent/24, étape 4), avec la vraie porte (CLONE_DIR) : depuis la connexion,
// « Mot de passe oublié ? », un code par courriel, le nouveau mot de passe ; l'autre navigateur n'est plus connecté, l'ancien
// mot de passe ne sert plus, le nouveau ouvre le clone, et l'activité le montre.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : les demandes de code (5 par heure et par adresse) ne se partagent pas avec les autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.72" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-oubli-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-oubli";
const NOUVEAU = "le-nouveau-mot-de-passe-apres-oubli";

async function recu(voulu: (texte: string) => boolean): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    if (texte && voulu(texte)) return texte;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun courriel reçu");
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

test("mot de passe oublié : un code par courriel, le nouveau mot de passe, tous les appareils déconnectés", async ({ page, browser }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // L'inscription, dans un premier navigateur qui reste connecté.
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

  // Un autre navigateur : le mot de passe oublié, depuis la connexion.
  const oubli = await (await browser.newContext({ locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": "198.51.100.72" } })).newPage();
  oubli.on("pageerror", (e) => erreurs.push(e.message));
  await oubli.goto(`${APP}/connexion`);
  await parEmail(oubli);
  await oubli.getByRole("link", { name: "Mot de passe oublié", exact: true }).click();
  await expect(oubli.getByRole("heading", { name: "Mot de passe oublié" })).toBeVisible();
  // Le retour, à gauche du bouton, mène à la connexion.
  await expect(oubli.getByRole("link", { name: "Retour à la connexion" })).toHaveAttribute("href", "/connexion");
  await oubli.getByLabel("E-mail").fill(COURRIEL);
  await oubli.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(oubli.getByText(`Si ${COURRIEL} a un compte, un code vient d'y partir.`)).toBeVisible();
  // Le deuxième temps a son adresse : Précédent revient à l'e-mail rempli, Suivant au code ; « Renvoyer le code » à gauche.
  await expect(oubli).toHaveURL(`${APP}/connexion/oublie/code`);
  await oubli.goBack();
  await expect(oubli.getByLabel("E-mail")).toHaveValue(COURRIEL);
  await oubli.goForward();
  await expect(oubli.getByRole("button", { name: "Renvoyer le code" })).toBeVisible();
  await expect(oubli.getByRole("link", { name: "Retour à la connexion" })).toHaveCount(0);
  // Le titre lie les petits mots au suivant (espaces insécables, « mot\u00a0de\u00a0passe ») : \s les accepte.
  const code = (await recu((t) => /Changer\sde\smot\sde\spasse/.test(t))).match(/\d{6}/)![0];
  await oubli.getByLabel("Code reçu par e-mail").fill(code);
  await oubli.getByLabel("Nouveau mot de passe").fill(NOUVEAU);
  await oubli.getByLabel("Le nouveau, une seconde fois").fill(NOUVEAU);
  await capture(oubli, "oubli-code");
  await oubli.getByRole("button", { name: "Changer le mot de passe" }).click();
  await expect(oubli.getByText("Mot de passe changé. Tous vos appareils sont déconnectés.")).toBeVisible();
  expect(await recu((t) => t.includes("vient d'être changé"))).toContain("Tous vos appareils sont déconnectés");
  await capture(oubli, "oubli-fait");

  // Le premier navigateur n'est plus connecté.
  await page.goto(`${APP}/clone`);
  await expect(page).toHaveURL(/\/connexion/);

  // L'ancien mot de passe ne sert plus ; le nouveau ouvre le clone, et l'activité montre la réinitialisation.
  await oubli.getByRole("link", { name: "Se connecter" }).click();
  await expect(oubli).toHaveURL(`${APP}/connexion`);
  expect(await connexion(oubli, COURRIEL, MOT_DE_PASSE)).toBe(401);
  expect(await connexion(oubli, COURRIEL, NOUVEAU)).toBe(200);
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(oubli, APP);
  await oubli.goto(`${APP}/clone/securite/activite`);
  await expect(oubli.getByTestId("activite-recente").getByText("Mot de passe réinitialisé par e-mail")).toBeVisible();

  // Fermé ici : laissé ouvert, il fournirait l'image de page d'un échec d'un parcours suivant (Playwright prend le premier).
  await oubli.context().close();
  expect(erreurs).toEqual([]);
});
