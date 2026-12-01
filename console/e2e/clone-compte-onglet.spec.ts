import { expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le compte de l'onglet sur les routes du compte (components/clone/compte-onglet.ts ; lib/clone-session.ts, sessionDuCompte),
// avec la vraie porte (CLONE_DIR). Un navigateur n'a qu'un cookie pour tous ses onglets : Ondine est ouverte dans un onglet,
// Camille se connecte dans un autre, et le cookie devient le sien. « Supprimer le compte », depuis l'onglet resté sur Ondine, ne
// touche jamais au compte de Camille : la route le refuse comme sans session, l'onglet dit « Session expirée », aucune fenêtre
// de preuve ne s'ouvre (aucun code ne part à l'adresse de Camille), et le logiciel de Camille s'ouvre toujours. Les routes une
// à une : tests/compte-onglet.test.ts.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : ses deux codes d'inscription ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.76" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const ONDINE = `parcours-onglet-ondine-${Date.now()}@exemple.fr`;
const CAMILLE = `parcours-onglet-camille-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-onglet";

/** Le dernier courriel reçu à cette adresse, lu dans la boîte du faux courriel (null s'il n'y en a pas). */
async function dernier(a: string): Promise<string | null> {
  const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(a)}`);
  return ((await r.json()) as { texte: string | null }).texte;
}

async function codeRecu(a: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const code = (await dernier(a))?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** Un compte de clone, inscrit par l'écran, la double authentification et l'onboarding passés : il arrive au logiciel. */
async function inscrire(page: Page, courriel: string, prenom: string): Promise<void> {
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(courriel);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill(prenom);
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je connecterai").click();
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu(courriel));
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(`${APP}/clone/securite/premiere`);
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);
}

test("Supprimer le compte depuis l'onglet resté sur Ondine, Camille connectée ailleurs : refusé comme sans session", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // Deux comptes de clone : Camille, puis Ondine, dans ce navigateur.
  await inscrire(page, CAMILLE, "Camille");
  await page.context().clearCookies({ name: /session/ });
  await inscrire(page, ONDINE, "Ondine");

  // L'onglet d'Ondine, sur Réglages, Confidentialité.
  await page.goto(`${APP}/clone/reglages/confidentialite`);
  await expect(page.getByText("Supprimer le compte", { exact: true })).toBeVisible();

  // Camille se connecte dans un autre onglet : le cookie devient le sien, pour tous les onglets.
  await page.context().clearCookies({ name: /session/ });
  const autre = await page.context().newPage();
  autre.on("pageerror", (e) => erreurs.push(e.message));
  await autre.goto(`${APP}/connexion`);
  expect(await connexion(autre, CAMILLE, MOT_DE_PASSE)).toBe(200);
  await expect(autre).toHaveURL(`${APP}/clone`);

  // Dans l'onglet d'Ondine : Supprimer, une raison, la confirmation.
  await page.bringToFront();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await fenetre(page).getByRole("radio", { name: "Trop cher" }).click();
  await fenetre(page).getByRole("button", { name: "Continuer", exact: true }).click();
  const [r] = await Promise.all([
    page.waitForResponse((x) => new URL(x.url()).pathname === "/api/clone/effacer"),
    fenetre(page).getByRole("button", { name: "Supprimer définitivement", exact: true }).click(),
  ]);

  // La route refuse comme sans session : l'onglet dit « Session expirée », et la preuve n'est jamais demandée à Camille.
  expect(r.status()).toBe(401);
  await expect(page.getByRole("dialog", { name: "Session expirée" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Se reconnecter" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Confirmez votre identité" })).toHaveCount(0);
  expect(await dernier(CAMILLE)).not.toMatch(/confirmer votre identité/);

  // Le compte de Camille reste : son logiciel s'ouvre toujours, sous son prénom.
  await autre.reload();
  await expect(autre).toHaveURL(`${APP}/clone`);
  await autre.goto(`${APP}/clone/reglages/confidentialite`);
  await expect(autre.getByText("Supprimer le compte", { exact: true })).toBeVisible();
  expect(erreurs).toEqual([]);
});
