import { expect, type Page } from "@playwright/test";

/**
 * De la page de connexion des clients à son écran par e-mail. Cliqué de nouveau tant que l'écran n'est pas là : avant que React
 * ait pris la page, un clic se perd.
 */
export async function parEmail(page: Page): Promise<void> {
  if (new URL(page.url()).pathname !== "/connexion") return;
  await expect(async () => {
    if (new URL(page.url()).pathname === "/connexion") await page.getByRole("button", { name: "E-mail", exact: true }).click({ timeout: 2_000 });
    await expect(page).toHaveURL(/\/connexion\/email(\?.*)?$/, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Se connecter par le formulaire (la page de connexion des clients, ou de l'équipe, déjà ouverte) ; le statut de la réponse. La limite de débit de Better
 * Auth (quelques connexions par 10 secondes et par adresse) est partagée par les parcours, tous joués depuis cette machine :
 * sur un 429, attendre le délai qu'elle donne, puis réessayer.
 */
export async function connexion(page: Page, courriel: string, motDePasse: string): Promise<number> {
  await parEmail(page);
  for (let i = 0; i < 4; i++) {
    await page.getByLabel("E-mail").fill(courriel);
    await page.getByLabel("Mot de passe", { exact: true }).fill(motDePasse);
    const [r] = await Promise.all([
      page.waitForResponse((x) => x.url().includes("/sign-in/email")),
      page.getByRole("button", { name: /^(Continuer|Se connecter)$/ }).click(),
    ]);
    if (r.status() !== 429) return r.status();
    await page.waitForTimeout((Number(r.headers()["x-retry-after"] ?? 10) + 1) * 1000);
  }
  throw new Error("connexion toujours limitée");
}
