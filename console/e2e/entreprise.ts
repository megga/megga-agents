import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type APIResponse, expect, type Page } from "@playwright/test";

// Le client d'une entreprise sur l'espace client (app.localhost, comme app.megga.ai en ligne) : son compte, sa place, son
// espace. L'entreprise est une des fictives de l'atelier d'essai (CLIENTS dans agents/atelier_essai.py).

export const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const ENTREPRISE = "boulangerie-essai";
export const ESPACE = `${APP}/accueil/${ENTREPRISE}`;

/** Un geste direct à Better Auth, avec les cookies de la page ; la limite de débit attend son délai. */
export async function poster(page: Page, chemin: string, data: Record<string, unknown>): Promise<APIResponse> {
  for (let i = 0; i < 4; i++) {
    const r = await page.request.post(`${APP}/api/auth${chemin}`, { data, headers: { origin: APP } });
    if (r.status() !== 429) {
      expect(r.ok(), `${chemin} : ${r.status()} ${await r.text()}`).toBe(true);
      return r;
    }
    await page.waitForTimeout((Number(r.headers()["x-retry-after"] ?? 10) + 1) * 1000);
  }
  throw new Error("toujours limité");
}

/**
 * La place d'un compte neuf (la réponse de son inscription) chez son entreprise, écrite dans la base des essais
 * (playwright.config.ts) comme l'écrit une invitation acceptée : l'invitation a son parcours, admin.spec.ts.
 */
export async function donnerPlace(inscription: APIResponse): Promise<void> {
  const { user } = (await inscription.json()) as { user: { id: string } };
  const base = new DatabaseSync(join(__dirname, "../.donnees/e2e.sqlite"), { timeout: 5_000 });
  try {
    base
      .prepare("INSERT INTO admin_membre (utilisateur, role, externe, perimetre, ajoute_le) VALUES (?, 'exploitation', 1, ?, ?)")
      .run(user.id, JSON.stringify([ENTREPRISE]), new Date().toISOString());
  } finally {
    base.close();
  }
}

/** Un client tout neuf de l'entreprise, connecté dans ce navigateur. */
export async function clientNeuf(page: Page, courriel: string, motDePasse: string): Promise<void> {
  await donnerPlace(await poster(page, "/sign-up/email", { name: "Camille Essai", email: courriel, password: motDePasse }));
}

/** Le nom du membre, en bas de la barre : il mène à Mon compte. */
export const lienDuCompte = (page: Page, nom = "Camille Essai") => page.getByRole("link", { name: `${nom} Mon compte`, exact: true });

/**
 * Dans l'espace de son entreprise : son adresse, et son nom en bas de la barre. La racine y renvoie par le navigateur, qui garde son
 * adresse et une page vide tant que l'espace n'est pas rendu (il interroge l'atelier) : plus de cinq secondes sur un poste chargé.
 */
export async function dansLEspace(page: Page, nom?: string): Promise<void> {
  await expect(page).toHaveURL(ESPACE, { timeout: 30_000 });
  await expect(lienDuCompte(page, nom)).toBeVisible();
}
