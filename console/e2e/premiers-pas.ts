import { expect, type Page } from "@playwright/test";

/**
 * L'onboarding traversé au plus court (lot 6 de l'audit), comme le ferait un titulaire pressé : le clone coché d'avance, une
 * réponse à la question 2 si le parcours en a besoin (le métier), « Passer » aux autres (les limites sûres restent), puis la
 * construction et « Entrer ». Il faut à la porte du clone les routes de l'onboarding (contrat du 30.11.2026).
 */
export async function passerPremiersPas(page: Page, app: string, travail?: string): Promise<void> {
  await expect(page).toHaveURL(`${app}/clone/premiers-pas?etape=1`);
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("progressbar")).toHaveAccessibleName("Question 2 sur 6");
  if (travail) {
    await page.getByLabel("Votre travail").fill(travail);
    await page.getByRole("button", { name: "Continuer" }).click();
  }
  for (let n = travail ? 3 : 2; n <= 6; n++) {
    await expect(page.getByRole("progressbar")).toHaveAccessibleName(`Question ${n} sur 6`);
    await page.getByRole("button", { name: "Passer" }).click();
  }
  await page.getByRole("button", { name: "Entrer" }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(`${app}/clone`);
}
