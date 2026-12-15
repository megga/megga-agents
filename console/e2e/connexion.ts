import type { Page } from "@playwright/test";

/**
 * Se connecter par le formulaire (la page de connexion déjà ouverte) ; le statut de la réponse. La limite de débit de Better
 * Auth (quelques connexions par 10 secondes et par adresse) est partagée par les parcours, tous joués depuis cette machine :
 * sur un 429, attendre le délai qu'elle donne, puis réessayer.
 */
export async function connexion(page: Page, courriel: string, motDePasse: string): Promise<number> {
  for (let i = 0; i < 4; i++) {
    await page.getByLabel("E-mail").fill(courriel);
    await page.getByLabel("Mot de passe", { exact: true }).fill(motDePasse);
    const [r] = await Promise.all([
      page.waitForResponse((x) => x.url().includes("/sign-in/email")),
      page.getByRole("button", { name: "Se connecter", exact: true }).click(),
    ]);
    if (r.status() !== 429) return r.status();
    await page.waitForTimeout((Number(r.headers()["x-retry-after"] ?? 10) + 1) * 1000);
  }
  throw new Error("connexion toujours limitée");
}
