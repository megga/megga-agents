import { expect, type Page } from "@playwright/test";

/**
 * La fenêtre au premier plan (une confirmation, la preuve d'identité) : toute fenêtre sauf le bento des Réglages, qui en est
 * une aussi et reste ouvert derrière elle (lot 5 de l'audit). Son titre compte même caché (le menu, sur un téléphone).
 */
export const fenetre = (page: Page) => page.getByRole("dialog").filter({ hasNot: page.getByRole("heading", { name: "Réglages", exact: true, includeHidden: true }) });

/**
 * Cocher la case d'un accord dans la fenêtre au premier plan (l'accord exprès d'une boîte mail), comme une personne : par
 * son carré, le premier élément visible de son libellé (le libellé porte aussi un lien). La case elle-même est cachée (un
 * pixel) : forcée juste après l'ouverture, pendant que la fenêtre s'agrandit de 95 à 100 %, elle mesurait moins d'un pixel
 * et Playwright la disait hors de l'écran (mesuré le 01.12.2026, la trace de clone.spec.ts). Le clic sur le carré attend
 * que la fenêtre soit posée.
 */
export async function cocherAccord(page: Page, libelle: RegExp): Promise<void> {
  await fenetre(page).locator("label").filter({ hasText: libelle }).locator("span").first().click();
  await expect(fenetre(page).getByLabel(libelle)).toBeChecked();
}
