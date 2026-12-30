import { expect, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// La question à choix : le clone, ou un agent, s'arrête sur une question (le faux modèle appelle l'outil de la liste, « SUITE
// [["demander_choix", {…}], "FIN"] »), sa carte arrive dans la conversation ; le choix part à la souris ou au clavier, la carte se
// dit répondue, et la suite de la demande arrive d'elle-même. Un message écrit à la place ferme la question. Le clone tourne en
// local avec un faux modèle (CLONE_DIR). E2E_CAPTURES nomme un dossier où garder une image de chaque état.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.171" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-choix-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-choix";

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

// Next garde l'écran quitté, caché : tout se cherche parmi ce qui se voit.
const champ = (page: Page) => page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true });
const question = (page: Page, texte: string) => page.getByRole("group", { name: texte }).filter({ visible: true });
const demander = (question: string, options: string[]) => `SUITE ${JSON.stringify([["demander_choix", { question, options }], "FIN"])}`;

async function dire(page: Page, texte: string) {
  await champ(page).fill(texte);
  // La conversation pas encore lue (un agent qui vient de naître), Entrée n'envoie rien.
  await expect(page.getByRole("button", { name: "Envoyer" }).filter({ visible: true })).toBeEnabled({ timeout: 30_000 });
  await champ(page).press("Enter");
  await expect(champ(page)).toHaveValue("");
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}

test("une question à choix, répondue à la souris et au clavier, ou fermée par un message", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // À la souris : la question, ses deux options ; le choix fait, la carte le dit et la suite arrive sans rien écrire.
  await dire(page, demander("Quel devis envoyer à Julie ?", ["Le devis de mars", "Le devis d'avril, avec la remise de fin d'année et la livraison"]));
  const devis = question(page, "Quel devis envoyer à Julie ?");
  await expect(devis.getByRole("button")).toHaveCount(2, { timeout: 60_000 });
  await capture(page, "choix-1-ouverte-clair");
  await expect(page.locator(".bulle:visible", { hasText: "Fini." })).toHaveCount(0);
  await devis.getByRole("button", { name: "Le devis de mars" }).click();
  await expect(devis).toContainText("Répondu");
  await expect(devis).toContainText("Votre choix");
  await expect(devis.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".bulle:visible", { hasText: "Fini." })).toHaveCount(1, { timeout: 30_000 });
  await capture(page, "choix-2-repondue-clair");

  // Relue à la porte après un rechargement : répondue, avec la même option.
  await page.reload();
  await expect(devis).toContainText("Répondu");
  await expect(page.locator(".bulle:visible", { hasText: "Fini." })).toHaveCount(1);

  // Au clavier : Tab jusqu'à la seconde option, Entrée ; le focus revient à la saisie quand les boutons s'en vont.
  await dire(page, demander("Quel jour pour l'appel ?", ["Mardi", "Jeudi", "Vendredi"]));
  const jour = question(page, "Quel jour pour l'appel ?");
  await expect(jour.getByRole("button")).toHaveCount(3, { timeout: 60_000 });
  await champ(page).focus();
  for (let i = 0; i < 12 && !(await jour.getByRole("button", { name: "Jeudi" }).evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press("Shift+Tab");
  await expect(jour.getByRole("button", { name: "Jeudi" })).toBeFocused();
  await capture(page, "choix-3-clavier-clair");
  await page.keyboard.press("Enter");
  await expect(jour).toContainText("Répondu");
  await expect(champ(page)).toBeFocused();
  await expect(page.locator(".bulle:visible", { hasText: "Fini." })).toHaveCount(2, { timeout: 30_000 });

  // Un message écrit à la place : la question se ferme sans rechargement, et rien ne s'y choisit plus.
  await dire(page, demander("Quelle couleur pour le logo ?", ["Bleu", "Vert"]));
  const couleur = question(page, "Quelle couleur pour le logo ?");
  await expect(couleur.getByRole("button")).toHaveCount(2, { timeout: 60_000 });
  await dire(page, "Ni l'un ni l'autre, laisse le logo comme il est.");
  await expect(couleur).toContainText("Question fermée", { timeout: 60_000 });
  await expect(couleur.getByRole("button")).toHaveCount(0);
  await capture(page, "choix-4-fermee-clair");

  // Répondue ailleurs pendant que l'écran la montre encore : la carte prend l'état de la porte, jamais une erreur.
  await dire(page, demander("Quel format ?", ["PDF", "Word"]));
  const format = question(page, "Quel format ?");
  await expect(format.getByRole("button")).toHaveCount(2, { timeout: 60_000 });
  const [tache, rang] = await page.evaluate(async () => {
    const r = await fetch("/api/clone/conversation");
    const { echanges } = (await r.json()) as { echanges: { cartes?: { genre: string; etat: string; tache: string; rang: number }[] }[] };
    const c = echanges.flatMap((e) => e.cartes ?? []).find((x) => x.genre === "choix" && x.etat === "attend");
    return [c!.tache, c!.rang] as const;
  });
  expect(await page.evaluate(async (corps) => (await fetch("/api/clone/taches/choisir", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) })).status, { tache, rang, option: 2 })).toBe(200);
  await format.getByRole("button", { name: "PDF" }).click();
  await expect(format).toContainText("Répondu");
  await expect(format).toContainText("Votre choix\u00A0: Word");

  // Chez un agent : la même carte, dans sa conversation.
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  await barre.getByRole("button", { name: "Nouvel agent" }).click();
  await page.getByLabel("Son prénom").fill("Lea");
  await page.getByLabel("Son métier").fill("Comptable");
  await page.getByRole("option", { name: /^Comptable/ }).first().click();
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
  await dire(page, demander("Quelle facture relancer d'abord ?", ["Rossi", "Martin", "Les deux", "Aucune"]));
  const facture = question(page, "Quelle facture relancer d'abord ?");
  await expect(facture.getByRole("button")).toHaveCount(4, { timeout: 60_000 });
  // Le téléphone et le thème sombre, sur la question ouverte, puis répondue.
  await page.setViewportSize({ width: 375, height: 812 });
  await capture(page, "choix-5-agent-telephone-clair");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.evaluate(() => localStorage.setItem("clone-theme", "sombre"));
  await page.reload();
  await expect(facture.getByRole("button")).toHaveCount(4);
  await capture(page, "choix-6-agent-telephone-sombre");
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture(page, "choix-7-agent-ouverte-sombre");
  await facture.getByRole("button", { name: "Les deux" }).click();
  await expect(facture).toContainText("Répondu");
  await expect(page.locator(".bulle:visible", { hasText: "Fini." })).toHaveCount(1, { timeout: 30_000 });
  await capture(page, "choix-8-agent-repondue-sombre");
  expect(erreurs).toEqual([]);
});
