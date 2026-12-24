import { expect, type Locator, type Page } from "@playwright/test";

/** Tient un bouton à la souris, puis le relâche. L'appui de confirmation dure 3 s (src/lib/appui-long.ts). */
export async function tenir(page: Page, bouton: Locator, ms = 3_200) {
  await expect(bouton).toBeEnabled();
  await bouton.hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** Tient une touche sur un bouton, avec les répétitions d'un vrai clavier, puis la relâche. */
export async function tenirTouche(page: Page, bouton: Locator, touche: "Enter" | "Space", ms = 3_200) {
  await expect(bouton).toBeEnabled();
  await bouton.focus();
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    await page.keyboard.down(touche);
    await page.waitForTimeout(50);
  }
  await page.keyboard.up(touche);
}
