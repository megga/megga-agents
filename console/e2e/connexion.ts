import { expect, type Locator, type Page, type Response } from "@playwright/test";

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
 * Remplir un champ, de nouveau tant qu'il ne porte pas la valeur : après un refus, la page remet le curseur dans « Mot de passe »,
 * et si cela tombe pendant la saisie de l'e-mail, l'adresse s'écrit dans l'autre champ.
 */
async function remplir(champ: Locator, valeur: string): Promise<void> {
  await expect(async () => {
    await champ.fill(valeur, { timeout: 2_000 });
    await expect(champ).toHaveValue(valeur, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Remplir le formulaire et l'envoyer ; la réponse. Repris tant qu'aucune demande ne part : ce qui est saisi avant que React ait
 * pris la page s'efface à la saisie suivante, et le navigateur retient l'envoi d'un formulaire au champ vide.
 */
async function envoyer(page: Page, courriel: string, motDePasse: string): Promise<Response> {
  let reponse: Response | null = null;
  await expect(async () => {
    await remplir(page.getByLabel("E-mail"), courriel);
    await remplir(page.getByLabel("Mot de passe", { exact: true }), motDePasse);
    const [demande] = await Promise.all([
      page.waitForRequest((x) => x.url().includes("/sign-in/email"), { timeout: 5_000 }),
      page.getByRole("button", { name: /^(Continuer|Se connecter)$/ }).click({ timeout: 5_000 }),
    ]);
    reponse = await demande.response();
  }).toPass({ timeout: 60_000 });
  if (!reponse) throw new Error("la connexion n'a pas eu de réponse");
  return reponse;
}

/**
 * Se connecter par le formulaire (la page de connexion des clients, ou de l'équipe, déjà ouverte) ; le statut de la réponse. La limite de débit de Better
 * Auth (quelques connexions par 10 secondes et par adresse) est partagée par les parcours, tous joués depuis cette machine :
 * sur un 429, attendre le délai qu'elle donne, puis réessayer.
 */
export async function connexion(page: Page, courriel: string, motDePasse: string): Promise<number> {
  await parEmail(page);
  for (let i = 0; i < 4; i++) {
    const r = await envoyer(page, courriel, motDePasse);
    if (r.status() !== 429) return r.status();
    await page.waitForTimeout((Number(r.headers()["x-retry-after"] ?? 10) + 1) * 1000);
  }
  throw new Error("connexion toujours limitée");
}
