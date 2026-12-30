import { expect, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// La routine à relais (docs/clones-et-agents.md, levier 5), jouée pour de vrai : un agent, une routine créée dans le Journal
// avec « Passer le relais », lancée ; l'agent rend son travail, le clone propose le mail, la personne le trouve dans À valider
// et rien n'est parti. Le faux modèle du clone obéit à la remise (« CLONE [[outil, {…}]] », clone/test/faux-modeles.js).
// CAPTURES nomme un dossier où garder une image de chaque écran.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.152" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `relais-${Date.now()}@exemple.fr`;
const CAPTURES = process.env.CAPTURES;

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const { texte } = (await (await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`)).json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

test("un agent prépare, le clone propose, la personne valide", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  const image = async (nom: string) => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png` });
  };
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe-du-relais");
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  const cree = await page.evaluate(async () => {
    const r = await fetch("/api/clone/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prenom: "Margaux", specialite: { libre: "Comptabilité" }, image: { mascotte: "Mimo" } }),
    });
    return [r.status, await r.text()];
  });
  expect(cree[0], String(cree[1])).toBe(201);

  await page.goto(`${APP}/clone/journal`);
  await page.getByRole("tab", { name: "Prévu" }).click();
  await page.getByRole("button", { name: "Nouvelle routine" }).first().click();
  const fenetre = page.getByRole("dialog");
  const relais = fenetre.getByRole("switch", { name: "Passer le relais à\u00A0Nilo" });
  // Le clone ne se passe pas le relais à lui-même : l'option vient avec l'agent.
  await expect(fenetre).toBeVisible();
  await expect(relais).toHaveCount(0);
  await fenetre.getByRole("radio", { name: /Margaux/ }).click();
  await expect(relais).toHaveAttribute("aria-checked", "false");
  await relais.click();
  await expect(relais).toHaveAttribute("aria-checked", "true");
  const remise = `Facture 12 en retard. CLONE ${JSON.stringify([["envoyer_mail", { a: "julie@exemple.fr", sujet: "Relance", corps: "Bonjour Julie, où en est la facture 12 ?" }]])}`;
  await fenetre.getByRole("textbox").first().fill(`SUITE ${JSON.stringify([{ dit: remise }]).replaceAll("@", "\\u0040")}`);
  await page.waitForTimeout(500);
  await image("fenetre");
  await fenetre.getByRole("button", { name: "Créer", exact: false }).click();
  await expect(fenetre).toHaveCount(0);

  const ligne = page.locator('[data-testid^="routine-"]').first();
  const lancer = ligne.getByRole("button", { name: /Lancer maintenant/ });
  if (!(await lancer.isVisible())) await ligne.getByRole("button").first().click();
  await lancer.click();
  await expect(ligne.getByText("Nilo, à valider")).toBeVisible({ timeout: 90_000 });
  await expect(ligne.getByText("Fini.")).toBeVisible();
  await image("prevu");
  await ligne.getByRole("link", { name: /^Voir/ }).click();
  await expect(page).toHaveURL(`${APP}/clone/a-valider`);
  const carte = page.locator('[data-testid^="carte-"]:visible');
  await expect(carte).toContainText("Relance");
  // La personne sait d'où vient l'action, et ce qu'elle doit vérifier.
  await expect(carte.getByTestId("par")).toHaveText("Préparé par Nilo, d'après le travail de\u00A0Margaux");
  await expect(carte).toContainText("Vérifiez le destinataire");
  await expect(carte.getByTestId("signal-inconnu")).toBeVisible();
  await page.waitForTimeout(800);
  await image("a-valider");

  // Rouverte, la fenêtre garde le relais ; passée au clone, la routine le perd.
  await page.goto(`${APP}/clone/journal`);
  await page.getByRole("tab", { name: "Prévu" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await ligne.getByRole("button").first().click();
  await image("prevu-telephone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(erreurs).toEqual([]);
});
