import { expect, type Locator, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le menu d'une carte d'À valider (la toile, menuCarte ; issue 457) : au clic droit et à l'appui long, le geste (sur la carte
// montrée seulement), Modifier, Écarter ; choisi, il passe par le détail de la carte, comme ses boutons.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-menu-valider-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-menu";

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}
const outil = (page: Page, nom: string, entree: unknown) => dire(page, `OUTIL ${nom} ${JSON.stringify(entree)}`);
const lignesDuMenu = (page: Page) => page.getByRole("menu").locator(":scope > button, :scope > hr").evaluateAll((l) => l.map((x) => (x.tagName === "HR" ? "—" : x.textContent)));

/** L'appui long au doigt : 700 ms sans bouger, puis le lâcher ; le clic qui suit de moins de 80 ms est mangé (voulu). */
async function appuiLong(page: Page, el: Locator) {
  const b = (await el.boundingBox())!;
  const [x, y] = [b.x + 40, b.y + b.height / 2];
  await el.evaluate((e, [x, y]) => e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", button: 0, clientX: x, clientY: y, isPrimary: true })), [x, y]);
  await page.waitForTimeout(700);
  await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch", button: 0, clientX: x, clientY: y })), [x, y]);
  await page.waitForTimeout(200);
}

test("À valider : le menu d'une carte", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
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
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  await page.goto(`${APP}/clone/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  const julie = "Julie Martin <julie.martin@atelier-martin.fr>";
  for (let i = 0; i < 3; i++) await outil(page, "envoyer_mail", { a: julie, sujet: `Point ${i}`, corps: `Bonjour Julie,\n\nVoici le point ${i}.\n\nBelle journée` });
  await outil(page, "creer_evenement", { titre: "Point budget", debut: "2026-12-21T14:00", fin: "2026-12-21T15:00", avec: ["Paul <paul@cabinet-exemple.fr>"] });

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${APP}/clone/a-valider`);
  const file = page.locator('[data-testid^="ligne-"]');
  const detail = page.locator('[data-testid^="carte-"]');
  await expect(file).toHaveCount(4);
  await page.waitForTimeout(800);

  // La carte montrée : son geste, Modifier, un trait, Écarter ; une autre carte, sans le geste.
  await file.nth(0).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveAttribute("aria-label", "Écrire à julie.martin@atelier-martin.fr");
  expect(await lignesDuMenu(page)).toEqual(["Envoyer", "Modifier", "—", "Écarter"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await file.nth(1).click({ button: "right" });
  expect(await lignesDuMenu(page)).toEqual(["Modifier", "—", "Écarter"]);

  // Modifier : la carte est montrée, en édition, le texte a le focus ; en édition, le menu n'offre rien.
  await page.getByRole("menuitem", { name: "Modifier" }).click();
  await expect(file.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(detail.getByRole("textbox", { name: "Le texte" })).toBeFocused();
  await file.nth(1).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await detail.getByRole("button", { name: "Annuler" }).click();

  // Écarter l'invitation depuis sa ligne : elle part (elle seule), sans fenêtre ; le focus revient à la ligne montrée.
  await file.nth(3).click({ button: "right" });
  expect(await lignesDuMenu(page)).toEqual(["Écarter"]);
  await page.getByRole("menuitem", { name: "Écarter" }).click();
  await expect(file).toHaveCount(3);
  await expect(page.getByText("Point budget")).toHaveCount(0);
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('[data-ligne][aria-pressed="true"]')).toBeFocused();

  // Juste après un changement de la liste, le menu de la page attend.
  await file.nth(0).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Le geste de la carte montrée, depuis sa ligne : elle part.
  await file.nth(0).click();
  await page.waitForTimeout(800);
  await file.nth(0).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Envoyer" }).click();
  await expect(file).toHaveCount(2);
  await expect(fenetre(page)).toHaveCount(0);

  // Au clavier : le menu s'ouvre sur sa première ligne, une lettre sans accent va à « Écarter », Échap rend le focus.
  await page.waitForTimeout(800);
  await file.nth(0).focus();
  await page.waitForTimeout(1600);
  await file.nth(0).evaluate((e) => e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 0, clientY: 0 })));
  await expect(page.getByRole("menuitem", { name: "Envoyer" })).toBeFocused();
  await page.keyboard.press("e");
  await expect(page.getByRole("menuitem", { name: "Écarter" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(file.nth(0)).toBeFocused();

  // Au téléphone : l'appui long ouvre le menu (sans le geste, le détail est caché) ; Modifier ouvre le détail en édition.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(file).toHaveCount(2);
  await page.waitForTimeout(800);
  await appuiLong(page, file.nth(1));
  expect(await lignesDuMenu(page)).toEqual(["Modifier", "—", "Écarter"]);
  await page.getByRole("menuitem", { name: "Modifier" }).click();
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("textbox", { name: "Le texte" })).toBeFocused();
  expect(erreurs).toEqual([]);
});
