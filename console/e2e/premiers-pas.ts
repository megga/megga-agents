import { expect, type Page } from "@playwright/test";

/**
 * L'onboarding traversé au plus court (onboarding K), comme le ferait un titulaire pressé : « Commencer » à la présentation du clone, une réponse à « Votre métier » si
 * le parcours en a besoin, « Passer » sinon ; « Passer » aux outils ; Nilo, sans prénom ; « Passer » aux limites (les trois
 * protections restent) ; « Continuer » au Portrait (lot O5b), sans rien cocher ; puis la construction, qui termine
 * l'onboarding. Il faut à la porte du clone les routes de l'onboarding (forme K du contrat O3). La construction finie mène au
 * logiciel, ou à « Votre essai » (vers) quand le paiement est ouvert (lot O6).
 */
export async function passerPremiersPas(page: Page, app: string, travail?: string, vers = "/clone"): Promise<void> {
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/presentation`);
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/metier`);
  if (travail) {
    await page.getByLabel("Votre travail").fill(travail);
    await page.getByRole("button", { name: "Continuer" }).click();
  } else await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/outils`);
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/clone`);
  await page.getByRole("radio", { name: "Nilo" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/limites`);
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${app}/clone/premiers-pas/portrait`);
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(`${app}${vers}`, { timeout: 30_000 });
}
