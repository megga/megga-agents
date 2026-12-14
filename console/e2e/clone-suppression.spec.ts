import { expect, request, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// La suppression d'un compte de clone, de bout en bout, avec la vraie porte (CLONE_DIR) : l'inscription, la preuve par le code
// reçu par e-mail (un compte sans clé ni application), « Supprimer le compte », une raison, « Supprimer définitivement » ; le
// clone est effacé à la porte, puis le compte ici (api/clone/effacer, lib/clone.ts, effacerCompte). Ensuite, le mot de passe
// ne connecte plus personne. Sous l'option B (phase 6, lot 7 : playwright.litestream.config.ts), la suppression passe d'abord
// par le registre d'effacements de l'objet, puis la recopie la confirme ; le lanceur de l'image le relève (console-e2e.mjs).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : ses codes par e-mail ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.79" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-suppression-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-suppression";

/** Le dernier code reçu par e-mail, lu dans la boîte du faux service d'e-mails ; autre que `sauf` (un code déjà lu). */
async function codeRecu(sauf?: string, filtre: RegExp = /./): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte && filtre.test(texte) ? texte.match(/\d{6}/)?.[0] : undefined;
    if (code && code !== sauf) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

test("supprimer son compte : la preuve par e-mail, la suppression définitive, puis plus aucune connexion", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // L'inscription, la double authentification passée : un compte sans clé ni application.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const inscription = await codeRecu();
  await page.getByLabel("Code reçu par e-mail").fill(inscription);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // La preuve d'identité de moins de 10 minutes : le code reçu par e-mail (api/clone/preuve).
  // Le témoin : ce mot de passe ouvre une session avant la suppression (dans un contexte à part, la même adresse).
  const apart = await request.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.79", origin: APP } });
  expect((await apart.post(`${APP}/api/auth/sign-in/email`, { data: { email: COURRIEL, password: MOT_DE_PASSE } })).status()).toBe(200);
  await apart.dispose();

  const envoi = await page.request.post(`${APP}/api/clone/preuve`, { headers: { origin: APP }, data: { geste: "envoyer" } });
  expect(envoi.status()).toBe(200);
  expect(((await envoi.json()) as { deja?: unknown }).deja).toBeUndefined();
  const code = await codeRecu(inscription, /Confirmer votre identité/);
  expect((await page.request.post(`${APP}/api/clone/preuve`, { headers: { origin: APP }, data: { geste: "verifier", code } })).status()).toBe(204);

  // Supprimer : une raison, puis la confirmation.
  await page.goto(`${APP}/clone/reglages/confidentialite`);
  await expect(page.getByText("Supprimer le compte", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await fenetre(page).getByRole("radio", { name: "Trop cher" }).click();
  await fenetre(page).getByRole("button", { name: "Continuer", exact: true }).click();
  const [effacer] = await Promise.all([
    page.waitForResponse((x) => new URL(x.url()).pathname === "/api/clone/effacer"),
    fenetre(page).getByRole("button", { name: "Supprimer définitivement", exact: true }).click(),
  ]);
  expect(effacer.status()).toBe(204);

  // La page part d'elle-même vers « À bientôt » (le 204 a fermé la session, la toile) ; puis le mot de passe ne connecte personne.
  await page.waitForURL(`${APP}/clone/a-bientot`);
  await expect(page.getByRole("heading", { level: 1, name: /^À bientôt, / })).toBeVisible();
  await page.getByRole("link", { name: "Se reconnecter" }).click();
  await page.waitForURL(`${APP}/connexion`);
  expect(await connexion(page, COURRIEL, MOT_DE_PASSE)).toBe(401);
  // « Votre compte est supprimé » est arrivé à l'adresse du compte.
  await expect.poll(async () => ((await (await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`)).json()) as { texte: string | null }).texte).toContain("Votre compte est supprimé");
  expect(erreurs).toEqual([]);
});
