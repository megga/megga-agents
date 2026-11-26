import { expect, type Page, test } from "@playwright/test";

// Changer le courriel d'un clone (docs/clone-agent/24) : un compte sans clé ni application, depuis Sécurité. Un code à
// l'adresse actuelle, la nouvelle adresse, son code, la confirmation ; la vraie porte change l'annuaire et l'instance. Puis la
// connexion se fait avec la nouvelle adresse, et l'ancienne a reçu l'alerte. Le clone tourne en local (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const AVANT = `parcours-adresse-${Date.now()}@exemple.fr`;
const APRES = `nouvelle-adresse-${Date.now()}@exemple.ch`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-adresse";

/** Le dernier courriel reçu à cette adresse qui vérifie `voulu`. */
async function recu(a: string, voulu: (texte: string) => boolean): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(a)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    if (texte && voulu(texte)) return texte;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun courriel reçu");
}
/** Le code du dernier courriel reçu à cette adresse, s'il n'est pas `sauf` (un code déjà lu). */
const codeA = async (a: string, sauf?: string) =>
  (await recu(a, (t) => { const c = t.match(/\d{6}/)?.[0]; return !!c && c !== sauf; })).match(/\d{6}/)![0];

async function confirmer(page: Page, action: string) {
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

test("changer de courriel : deux codes, la confirmation, puis la connexion avec la nouvelle adresse", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // L'inscription : la carte de la première fois, sans clé ni application.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("Courriel").fill(AVANT);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je brancherai").click();
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await confirmer(page, "Créer mon clone");
  const codeInscription = await codeA(AVANT);
  await page.getByLabel("Code reçu par courriel").fill(codeInscription);
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await expect(page.getByRole("heading", { name: "Sécurité" })).toBeVisible();

  // Changer de courriel, depuis la carte.
  await page.getByRole("link", { name: "Changer de courriel" }).click();
  await expect(page.getByRole("heading", { name: "Changer de courriel" })).toBeVisible();
  await expect(page.getByText(`Un code part d'abord à ${AVANT}.`)).toBeVisible();
  await capture(page, "adresse-debut");
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await page.getByLabel(`Le code reçu à ${AVANT}`).fill(await codeA(AVANT, codeInscription));
  await capture(page, "adresse-code-actuelle");
  await page.getByRole("button", { name: "Continuer" }).click();

  await page.getByLabel("Nouveau courriel").fill(APRES);
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByLabel(`Le code reçu à ${APRES}`).fill(await codeA(APRES));
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByText(`Remplacer ${AVANT} par ${APRES} ?`)).toBeVisible();
  await capture(page, "adresse-confirmer");
  await page.getByRole("button", { name: "Remplacer" }).click();
  await expect(page.getByText("Courriel changé. Vos autres appareils sont déconnectés.")).toBeVisible();
  await capture(page, "adresse-faite");

  // L'ancienne adresse est prévenue.
  expect(await recu(AVANT, (t) => t.includes("utilise maintenant"))).toContain("n***@exemple.ch");

  // Sécurité montre la nouvelle adresse ; la connexion se fait avec elle, plus avec l'ancienne.
  await page.getByRole("link", { name: "Retour" }).click();
  await expect(page.getByText(APRES)).toBeVisible();
  await page.goto(`${APP}/clone`);
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
  await confirmer(page, "Se déconnecter");
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByLabel("Courriel").fill(AVANT);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Courriel").fill(APRES);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  // Le clone répond toujours : la porte a gardé le titulaire.
  await expect(page.getByRole("textbox", { name: "Écrire à votre clone" })).toBeVisible({ timeout: 30_000 });

  expect(erreurs).toEqual([]);
});
