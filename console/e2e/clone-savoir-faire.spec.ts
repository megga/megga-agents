import { expect, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { passerPremiersPas } from "./premiers-pas";

// Ce qu'un agent sait faire (docs/clone-agent/30-workflows-a-l-ecran.md) : la partie de sa fiche, avec le prix de chacun ; un
// clic pose le début de la demande dans sa conversation sans rien envoyer. Puis la validation groupée d'un même lancement :
// le bouton attend que chaque carte ait été ouverte. CAPTURES nomme un dossier où garder une image de chaque écran.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.151" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `savoir-faire-${Date.now()}@exemple.fr`;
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

test("ce que le clone sait faire, son prix, et valider un lancement d'un coup", async ({ page }) => {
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
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe-du-savoir-faire");
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // La fiche du clone : ce qu'il sait faire, quatre d'abord, puis tout.
  await page.goto(`${APP}/clone`);
  await page.locator("header button[aria-expanded]").click();
  const partie = page.getByTestId("savoir-faire");
  await expect(partie).toBeVisible();
  const lignes = partie.locator('[data-testid^="savoir-"]');
  await expect(lignes).toHaveCount(4);
  await expect(partie.getByTestId("savoir-relance-facture")).toContainText("3\u00A0crédits");
  await page.waitForTimeout(900);
  await image("fiche");
  await partie.getByRole("button", { name: "Tout voir" }).click();
  expect(await lignes.count()).toBeGreaterThanOrEqual(9);
  await image("fiche-tout");

  // Un clic : la saisie porte le début de la demande, rien n'est parti.
  const bulles = page.locator(".msg-moi:visible");
  const avant = await bulles.count();
  await partie.getByTestId("savoir-fixer-rendez-vous").click();
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await expect(champ).toHaveValue("Fixer un rendez-vous\u00A0: ");
  await expect(champ).toBeFocused();
  await expect(page.locator(".ag-fiche")).toHaveCount(0);
  await expect(bulles).toHaveCount(avant);
  await expect(champ).toBeFocused(); // la fiche refermée ne reprend pas le focus
  await image("saisie");
  // Une demande laissée telle quelle se remplace ; un message en cours reste, et l'écran le dit.
  const choisir = async (nom: string) => {
    await page.locator("header button[aria-expanded]").click();
    await partie.getByRole("button", { name: "Tout voir" }).click();
    await expect(partie.locator("li > button").nth(4)).toBeFocused();
    await partie.getByTestId(`savoir-${nom}`).click();
    await expect(page.locator(".ag-fiche")).toHaveCount(0);
  };
  await choisir("relance-facture");
  await expect(champ).toHaveValue("Relancer une facture impayée\u00A0: ");
  await champ.fill("Un message à moi");
  await choisir("fixer-rendez-vous");
  await expect(champ).toHaveValue("Un message à moi");
  await expect(page.getByText("Votre message en cours est resté dans la saisie.", { exact: false }).first()).toBeVisible();
  await champ.fill("");

  // Trois mails proposés ; la porte dit que deux viennent d'un même lancement (le moteur : clone/test/savoir-faire.test.ts).
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  for (let i = 0; i < 3; i++) {
    await champ.fill(`OUTIL envoyer_mail ${JSON.stringify({ a: "Julie Martin <julie.martin@atelier-martin.fr>", sujet: `Point ${i}`, corps: `Bonjour Julie,\n\nVoici le point ${i}.` })}`);
    await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
    await champ.press("Enter");
    await expect(champ).toHaveValue("");
    await champ.fill(".");
    await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
    await champ.fill("");
  }
  const envoyes: unknown[] = [];
  await page.route("**/api/clone/a-valider", async (route) => {
    const r = route.request();
    if (r.method() === "GET") {
      const reponse = await route.fetch();
      const l = (await reponse.json()) as Record<string, unknown>[];
      return route.fulfill({ response: reponse, json: envoyes.length ? [] : l.map((c) => ({ ...c, lancement: { id: "essai-1", titre: "Rappeler les rendez-vous de demain" } })) });
    }
    const corps = r.postDataJSON() as { geste: string; ids?: number[] };
    if (corps.geste !== "lancement") return route.continue();
    envoyes.push(corps);
    return route.fulfill({ json: { valides: corps.ids!.length, ecartes: 0 } });
  });
  await page.goto(`${APP}/clone/a-valider`);
  const file = page.locator('[data-testid^="ligne-"]');
  await expect(file).toHaveCount(3);
  await page.waitForTimeout(800);
  // Écarter la première : la file se relit, avec le lancement des deux autres.
  await page.locator('[data-testid^="carte-"]').getByRole("button", { name: "Écarter" }).click();
  await expect(file).toHaveCount(2);
  const lot = page.getByTestId("lot-essai-1");
  await expect(lot).toContainText("Rappeler les rendez-vous de demain");
  const tout = lot.getByRole("button", { name: /^Tout valider \(2\)/ });
  await expect(tout).toBeDisabled();
  await page.waitForTimeout(900);
  for (const i of [0, 1]) {
    await file.nth(i).click();
    await page.waitForTimeout(700);
  }
  await expect(tout).toBeEnabled();
  await image("a-valider");
  await tout.click();
  await expect(file).toHaveCount(0);
  expect(envoyes).toEqual([{ geste: "lancement", lancement: "essai-1", ids: [expect.any(Number), expect.any(Number)] }]);
  expect(erreurs).toEqual([]);
});
