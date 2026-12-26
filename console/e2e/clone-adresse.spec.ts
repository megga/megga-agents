import { expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Changer le courriel d'un clone (docs/clone-agent/24) : un compte sans clé ni application, depuis Sécurité. Un code à
// l'adresse actuelle, la nouvelle adresse, son code, la confirmation ; la vraie porte change l'annuaire et l'instance. Puis la
// connexion se fait avec la nouvelle adresse, et l'ancienne a reçu l'alerte. Le clone tourne en local (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.142" } });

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
  const d = fenetre(page);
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
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(AVANT);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  // Les deux accords (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const codeInscription = await codeA(AVANT);
  await page.getByLabel("Code reçu par e-mail").fill(codeInscription);
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page.getByRole("heading", { name: "Sécurisez votre compte" })).toBeVisible();

  // Changer de courriel, depuis Sécurité.
  await page.goto(`${APP}/clone/securite`);
  await page.getByRole("link", { name: "Changer d'e-mail" }).click();
  await expect(page.getByRole("heading", { name: "Changer d'e-mail" })).toBeVisible();
  await expect(page.getByText(`Un code part d'abord à ${AVANT}.`)).toBeVisible();
  await capture(page, "adresse-debut");
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await page.getByLabel(`Le code reçu à ${AVANT}`).fill(await codeA(AVANT, codeInscription));
  await capture(page, "adresse-code-actuelle");
  await page.getByRole("button", { name: "Continuer" }).click();

  await page.getByLabel("Nouvel e-mail").fill(APRES);
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByLabel(`Le code reçu à ${APRES}`).fill(await codeA(APRES));
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByText(`Remplacer ${AVANT} par ${APRES} ?`)).toBeVisible();
  await capture(page, "adresse-confirmer");
  await page.getByRole("button", { name: "Remplacer" }).click();
  await expect(page.getByText("E-mail changé. Vos autres appareils sont déconnectés.")).toBeVisible();
  await capture(page, "adresse-faite");

  // L'ancienne adresse est prévenue.
  expect(await recu(AVANT, (t) => t.includes("Votre e-mail a changé"))).toContain("n***@exemple.ch");

  // Sécurité montre la nouvelle adresse ; la connexion se fait avec elle, plus avec l'ancienne.
  await page.getByRole("region", { name: "Changer d'e-mail" }).getByRole("link", { name: "Compte et sécurité" }).click();
  await expect(page.getByText(APRES)).toBeVisible();
  await page.goto(`${APP}/clone`);
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(page, APP);
  await page.getByRole("link", { name: "Réglages" }).click();
  await page.getByRole("dialog", { name: "Réglages" }).getByRole("button", { name: "Se déconnecter" }).click();
  await confirmer(page, "Se déconnecter");
  // « À bientôt » (la toile), puis « Se reconnecter » mène à la connexion.
  await expect(page).toHaveURL(/\/clone\/a-bientot$/);
  await expect(page.getByRole("heading", { level: 1, name: /^À bientôt, / })).toBeVisible();
  await page.getByRole("link", { name: "Se reconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  expect(await connexion(page, AVANT, MOT_DE_PASSE)).toBe(401);
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  expect(await connexion(page, APRES, MOT_DE_PASSE)).toBe(200);
  await expect(page).toHaveURL(`${APP}/clone`);
  // Le clone répond toujours : la porte a gardé le titulaire.
  await expect(page.getByRole("textbox", { name: "Votre message" })).toBeVisible({ timeout: 30_000 });

  expect(erreurs).toEqual([]);
});
