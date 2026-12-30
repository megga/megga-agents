import { expect, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Trois gestes que le moteur savait déjà faire : voir ce qu'un mail emporte avant de l'envoyer (À valider), une pièce supprimée
// depuis comprise ; mettre le clone en pause et le reprendre (Réglages, Général) ; ajouter, confirmer, corriger et retirer une
// règle (Portrait). Et la coupure par MEGGA, que le titulaire ne lève pas. Le clone tourne en local avec un faux modèle
// (CLONE_DIR). E2E_CAPTURES nomme un dossier où garder une image de chaque état.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.188" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const PORTE = "http://127.0.0.1:8787";
/** La clé d'administration du banc local (clone/e2e/porte.jsonc). */
const ADMIN = { "content-type": "application/json", authorization: "Bearer admin-e2e" };
/** La clé de la console du banc local (playwright.config.ts). */
const CONSOLE = "jeton-de-la-console-du-parcours-e2e-32-caracteres";
const COURRIEL = `parcours-gestes-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-gestes";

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

const champ = (page: Page) => page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true });
async function dire(page: Page, texte: string) {
  await champ(page).fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ(page).press("Enter");
  await expect(champ(page)).toHaveValue("");
  await champ(page).fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ(page).fill("");
}

/** Le titulaire de ce parcours : la grille va de la dernière inscription à la première, la première ligne est la sienne. */
async function titulaire(): Promise<string> {
  const { lignes } = (await (await fetch(`${PORTE}/interne/admin/titulaires`, { method: "POST", headers: ADMIN, body: "{}" })).json()) as { lignes: { titulaire: string }[] };
  expect(lignes.length).toBeGreaterThan(0);
  return lignes[0].titulaire;
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}
const theme = async (page: Page, nom: "clair" | "sombre") => {
  await page.evaluate((t) => localStorage.setItem("clone-theme", t), nom);
  await page.reload();
};
/** Le même écran au téléphone, en clair puis en sombre, sans rien qui déborde. */
async function auTelephone(page: Page, nom: string, vu: () => Promise<void>) {
  await page.setViewportSize({ width: 375, height: 812 });
  await vu();
  await capture(page, `${nom}-telephone-clair`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await theme(page, "sombre");
  await vu();
  await capture(page, `${nom}-telephone-sombre`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture(page, `${nom}-sombre`);
  await theme(page, "clair");
}

test("les pièces d'un mail avant l'envoi, la pause et la reprise, les règles", async ({ page }) => {
  test.setTimeout(12 * 60_000);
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

  await test.step("les pièces jointes d'un mail à valider", async () => {
    await page.goto(`${APP}/clone/reglages/autonomie`);
    await reglerJauge(page, "mails", "Proposer");
    await page.goto(`${APP}/clone`);
    // La page écoute (le bouton suit la saisie) avant de recevoir le fichier, et le montre avant l'envoi.
    await champ(page).fill("Voici le devis.");
    await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
    await page.locator('input[type="file"]').first().setInputFiles({ name: "devis-atelier-martin.csv", mimeType: "text/csv", buffer: Buffer.from("poste,prix\nAffiche,480\nLivret,920\n") });
    await expect(page.getByRole("list", { name: "Pièces jointes" }).getByRole("listitem")).toHaveCount(1);
    await dire(page, "Voici le devis.");
    await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "Julie Martin <julie.martin@atelier-martin.fr>", sujet: "Votre devis", corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée", pieces: [1] })}`);
    await page.goto(`${APP}/clone/a-valider`);
    const piece = page.getByTestId("piece-du-mail").filter({ visible: true });
    await expect(piece).toHaveCount(1);
    await expect(piece).toContainText("devis-atelier-martin.csv");
    await expect(piece).toContainText("CSV");
    await capture(page, "pieces-1-clair");
    await auTelephone(page, "pieces-2", async () => {
      // Au téléphone, la carte s'ouvre depuis sa ligne.
      if (!(await piece.count())) await page.locator('[data-testid^="ligne-"]').first().click();
      await expect(piece).toHaveCount(1);
    });
  });

  const ligne = page.getByTestId("pause-clone").filter({ visible: true });
  const avis = page.getByTestId("avis-pause").filter({ visible: true });
  await test.step("la pause et la reprise", async () => {
    await page.goto(`${APP}/clone/reglages/general`);
    await expect(ligne).toHaveAttribute("data-etat", "marche");
    // Ce que la pause arrête et fait perdre se lit avant le geste, sur la ligne : il n'y a pas de confirmation.
    const dit = async () => {
      for (const t of ["Ce qui s'arrête", "Ce qui est perdu", "au bout de 48 heures", "Ce qui continue"]) await expect(page.getByText(t).filter({ visible: true })).toHaveCount(1);
    };
    await dit();
    await capture(page, "pause-1-marche-clair");
    await auTelephone(page, "pause-2-marche", dit);
    await ligne.getByRole("button", { name: "Mettre en pause" }).click();
    await expect(ligne).toHaveAttribute("data-etat", "pause");
    await expect(fenetre(page)).toHaveCount(0);
    // La barre le dit aussitôt.
    await expect(page.getByText("En pause", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await dit();
    await capture(page, "pause-4-en-pause-clair");

    // Dans la conversation : le bandeau, la barre ; le clone répond encore.
    await page.goto(`${APP}/clone`);
    await expect(avis).toContainText("en pause");
    await expect(page.getByText("En pause", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await dire(page, "Bonjour, tu es là ?");
    await expect(page.locator(".bulle:visible").last()).not.toBeEmpty();
    await capture(page, "pause-5-conversation-clair");
    await auTelephone(page, "pause-6-conversation", async () => await expect(avis).toBeVisible());
    // Valider est refusé, avec ses mots.
    await page.goto(`${APP}/clone/a-valider`);
    await page.getByRole("button", { name: "Envoyer", exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByText("Votre clone est en pause.").filter({ visible: true }).first()).toBeVisible();
    await capture(page, "pause-7-a-valider-clair");
    // Reprendre, depuis le bandeau : au clic.
    await page.goto(`${APP}/clone`);
    await avis.getByRole("button", { name: "Reprendre" }).click();
    await expect(avis).toHaveCount(0);
    await page.goto(`${APP}/clone/reglages/general`);
    await expect(ligne).toHaveAttribute("data-etat", "marche");
  });

  await test.step("une coupure par MEGGA ne se lève pas d'ici", async () => {
    const t = await titulaire();
    const geste = (nom: "couper" | "relancer") => fetch(`${PORTE}/interne/admin/${nom}`, { method: "POST", headers: ADMIN, body: JSON.stringify({ titulaire: t }) });
    // Les Réglages restés ouverts : le geste est refusé, et l'écran se met à jour.
    expect((await geste("couper")).status).toBe(200);
    await ligne.getByRole("button", { name: "Mettre en pause" }).click();
    await expect(ligne).toHaveAttribute("data-etat", "megga");
    await expect(ligne.getByRole("button")).toHaveCount(0);
    await capture(page, "coupure-1-reglages-clair");
    await page.goto(`${APP}/clone`);
    await expect(avis).toContainText("MEGGA a arrêté votre clone");
    await expect(avis.getByRole("button")).toHaveCount(0);
    // La barre et le bandeau disent la même chose.
    await expect(page.getByText("En pause", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await capture(page, "coupure-2-conversation-clair");
    // Même par la route, sans l'écran.
    expect(await page.evaluate(async () => (await fetch("/api/clone/agents/1/etat", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ pause: false }) })).status)).toBe(409);
    expect((await geste("relancer")).status).toBe(200);
    await page.goto(`${APP}/clone/reglages/general`);
    await expect(ligne).not.toHaveAttribute("data-etat", "megga");
    if (await ligne.getByRole("button", { name: "Reprendre" }).count()) await ligne.getByRole("button", { name: "Reprendre" }).click();
    await expect(ligne).toHaveAttribute("data-etat", "marche");
  });

  await test.step("les règles", async () => {
    await page.goto(`${APP}/clone/reglages/portrait`);
    const portrait = page.getByTestId("portrait").filter({ visible: true });
    await expect(portrait).toBeVisible();
    // En mots : le clone cherche, propose, et la règle attend la réponse (le faux modèle prend les mots entre guillemets).
    await portrait.getByRole("button", { name: "Ajouter une règle" }).click();
    await fenetre(page).getByLabel("Votre règle").fill("N'écris jamais de mail à « banque » ni à « conseiller »");
    await expect(fenetre(page)).toContainText("Vos applications connectées, hors boîte mail et agenda, relèvent d'");
    await capture(page, "regles-1-ajouter-clair");
    await page.setViewportSize({ width: 375, height: 812 });
    await capture(page, "regles-2-ajouter-telephone-clair");
    await page.setViewportSize({ width: 1440, height: 900 });
    await fenetre(page).getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(fenetre(page)).toHaveCount(0);
    const banque = portrait.locator("[data-portrait]", { hasText: "N'écris jamais de mail" });
    await expect(banque.locator('[data-etat="proposee"]')).toBeVisible({ timeout: 40_000 });
    await expect(banque).toContainText("À confirmer");
    await expect(banque).toContainText("Mails");
    await expect(banque).toContainText("Un e-mail qui en contient un attend votre accord.");
    await capture(page, "regles-3-proposee-clair");
    // D'autres mots, puis confirmée : elle bloque.
    await banque.getByRole("button", { name: "Changer les mots" }).click();
    await expect(fenetre(page).getByLabel("Mots à bloquer")).toHaveValue("banque, conseiller");
    await fenetre(page).getByLabel("Mots à bloquer").fill("banque, conseiller, x");
    await fenetre(page).getByRole("button", { name: "Confirmer" }).click();
    await expect(fenetre(page).getByRole("alert")).toContainText("Deux lettres");
    await fenetre(page).getByLabel("Mots à bloquer").fill("banque, conseiller, agence");
    await expect(fenetre(page)).toContainText("Votre clone refusera tout e-mail qui en contient un.");
    await expect(fenetre(page).getByRole("alert")).toBeEmpty();
    await capture(page, "regles-4-mots-clair");
    await fenetre(page).getByRole("button", { name: "Confirmer" }).click();
    await expect(banque.locator('[data-etat="active"]')).toContainText("Votre clone refuse tout e-mail qui contient");
    await expect(banque.locator('[data-etat="active"]')).toContainText("banque, conseiller, agence");
    await expect(banque).not.toContainText("À confirmer");
    // À la main, avec ses mots : elle vaut tout de suite.
    await portrait.getByRole("button", { name: "Ajouter une règle" }).click();
    await fenetre(page).getByLabel("Votre règle").fill("Aucun rendez-vous le soir");
    await fenetre(page).getByLabel("Mots à bloquer, si vous les connaissez").fill("dîner, soirée");
    await fenetre(page).getByRole("radio", { name: "Agenda" }).click();
    await fenetre(page).getByRole("button", { name: "Ajouter", exact: true }).click();
    const soir = portrait.locator("[data-portrait]", { hasText: "Aucun rendez-vous le soir" });
    await expect(soir.locator('[data-etat="active"]')).toContainText("dîner, soirée");
    // Sans interdit : le clone la suit sans rien bloquer.
    await portrait.getByRole("button", { name: "Ajouter une règle" }).click();
    await fenetre(page).getByLabel("Votre règle").fill("Reste toujours poli");
    await fenetre(page).getByRole("button", { name: "Ajouter", exact: true }).click();
    const poli = portrait.locator("[data-portrait]", { hasText: "Reste toujours poli" });
    await expect(poli.locator('[data-etat="consigne"]')).toBeVisible({ timeout: 40_000 });
    await capture(page, "regles-5-trois-etats-clair");
    // Corrigée, une règle confirmée se reprend : ses mots sont à confirmer de nouveau.
    await banque.hover();
    await banque.getByRole("button", { name: "Corriger" }).click();
    const correction = portrait.locator("form[data-portrait]").getByRole("textbox");
    await expect(portrait.locator("form[data-portrait]")).toContainText("Tant qu'il ne les a pas trouvés, cette règle ne bloque rien");
    await capture(page, "regles-7-correction-clair");
    await correction.fill("N'écris jamais de mail à « notaire »");
    await portrait.getByRole("button", { name: "Enregistrer" }).click();
    await expect(banque.locator('[data-etat="proposee"]')).toContainText("notaire", { timeout: 40_000 });
    await auTelephone(page, "regles-6-corrigee", async () => await expect(banque.locator('[data-etat="proposee"]')).toBeVisible());
    // Confirmée d'un clic ; puis retirée, après la confirmation.
    await banque.getByRole("button", { name: "Confirmer" }).click();
    await expect(banque.locator('[data-etat="active"]')).toContainText("notaire");
    await soir.hover();
    await soir.getByRole("button", { name: "Retirer" }).click();
    await fenetre(page).getByRole("button", { name: "Retirer" }).click();
    await expect(soir).toHaveCount(0);

    // Dans le moteur : le mail qui contient un mot confirmé est refusé, jamais proposé.
    await page.goto(`${APP}/clone`);
    await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "Paul Rey <paul.rey@etude-rey.fr>", sujet: "Pour le notaire", corps: "Bonjour" })}`);
    await page.goto(`${APP}/clone/a-valider`);
    await expect(page.getByText("Votre devis").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Pour le notaire")).toHaveCount(0);
  });

  await test.step("une pièce supprimée depuis se dit, dans le mail qui l'emportait", async () => {
    // Aucun écran ne supprime encore un document : le geste passe par la porte, comme la console le ferait.
    const corps = { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${CONSOLE}` }, body: JSON.stringify({ titulaire: await titulaire() }) };
    const { jeton } = (await (await fetch(`${PORTE}/interne/session`, corps)).json()) as { jeton: string };
    expect((await fetch(`${PORTE}/documents/1`, { method: "DELETE", headers: { authorization: `Bearer ${jeton}` } })).status).toBe(200);
    await page.reload();
    const disparue = page.getByTestId("pieces-disparues").filter({ visible: true });
    await expect(disparue).toHaveText("Une pièce jointe de ce mail n'existe plus. Écartez-le, puis redemandez-le.");
    await expect(page.getByTestId("piece-du-mail").filter({ visible: true })).toHaveCount(0);
    await capture(page, "pieces-3-disparue-clair");
    await auTelephone(page, "pieces-4-disparue", async () => {
      if (!(await disparue.count())) await page.locator('[data-testid^="ligne-"]').first().click();
      await expect(disparue).toHaveCount(1);
    });
  });
  expect(erreurs).toEqual([]);
});
