import { expect, type Page } from "@playwright/test";
import { fenetre } from "./fenetre";

/**
 * Régler la jauge d'un domaine, sur l'écran Autonomie déjà ouvert : le choix s'applique au clic, sans confirmation (règle
 * de Julien du 26.11.2026) ; on attend que la porte l'ait gardé. Déjà réglée ainsi : rien ne part.
 */
export async function reglerJauge(page: Page, domaine: string, niveau: string): Promise<void> {
  const choix = page.getByTestId(`jauge-${domaine}`).getByRole("radio", { name: niveau });
  if ((await choix.getAttribute("aria-checked")) === "true") return;
  const [reponse] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/clone/autonomie" && r.request().method() === "POST"),
    choix.click(),
  ]);
  expect(reponse.ok()).toBe(true);
  await expect(choix).toHaveAttribute("aria-checked", "true");
  await expect(fenetre(page)).toHaveCount(0);
}
