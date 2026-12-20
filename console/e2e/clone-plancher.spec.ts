import { expect, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Ce que l'écran fait du plancher, pour un compte sans clé d'accès ni application (décision de Julien du 29.11.2026, Q6 de
// l'audit). La porte locale n'exige pas la preuve et ses cartes ne sont pas au plancher : le refus est simulé, puis le
// plancher des cartes relues. D'abord le « oui » refusé faute de preuve : la fenêtre « Confirmez votre identité » propose le
// code reçu par e-mail ; le code donné, le geste repart seul et la carte part, sans second clic et sans phrase sur la carte.
// Puis une carte au plancher (le cadenas) : le clic ouvre la fenêtre avant tout envoi, la preuve tient lieu de confirmation ;
// pendant 10 minutes, la carte suivante part au clic (la toile, `prouve`). La preuve elle-même (courrielLe, dite à la
// porte) : tests/securite.test.ts et tests/preuve.test.ts. Le clone tourne en local avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Une adresse à lui : ses trois codes par e-mail ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.74" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-plancher-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-plancher";

/** Le dernier code reçu par e-mail, lu dans la boîte du faux courriel ; autre que `sauf` (un code déjà lu). */
async function codeRecu(sauf?: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code && code !== sauf) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  // La réponse arrivée, le bouton revient (le champ vide le retire : un signe y est posé le temps de le voir).
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

test("sans clé ni application : le refus faute de preuve ouvre la fenêtre, le code reçu par e-mail, puis le geste repart seul", async ({ page }) => {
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
  await page.getByRole("option", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const inscription = await codeRecu();
  await page.getByLabel("Code reçu par e-mail").fill(inscription);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // Un mail préparé, à valider.
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "julie.martin@atelier-martin.fr", sujet: "Le devis", corps: "Bonjour Julie,\n\nC'est signé.\n\nBelle journée" })}`);
  await page.goto(`${APP}/clone/a-valider`);
  const carte = page.locator('[data-testid^="carte-"]:visible');
  await expect(carte).toHaveCount(1);

  // Le plancher, simulé à l'écran la première fois : la porte attend une preuve, et dit les facteurs du compte.
  const envois: string[] = [];
  let premiere = true;
  await page.route("**/api/clone/a-valider", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    envois.push(route.request().postData() ?? "");
    if (!premiere) return route.fallback();
    premiere = false;
    await route.fulfill({ status: 403, json: { erreur: "Confirmez votre identité pour valider cet engagement.", preuve: true, facteurs: { cle: false, code: false } } });
  });
  await carte.getByRole("button", { name: "Envoyer" }).click();
  const ouverte = fenetre(page);
  await expect(ouverte).toContainText("Confirmez votre identité");
  // La fenêtre dit déjà ce qu'elle attend : rien sur la carte.
  await expect(carte).not.toContainText("Confirmez votre identité");
  // Le code part dès l'ouverture, l'adresse masquée (la toile) ; un mauvais code fait trembler le champ, sans phrase.
  await expect(ouverte).toContainText(`Code envoyé à p•••••${COURRIEL.split("@")[0].slice(-1)}@exemple.fr`);
  await ouverte.getByLabel("Code reçu").fill("000000");
  await ouverte.getByRole("button", { name: "Valider" }).click();
  await expect(ouverte.getByLabel("Code reçu")).toHaveAttribute("aria-invalid", "true");
  // La raison n'est dite qu'aux lecteurs d'écran ; le mouvement réduit, la secousse s'efface et le trait rouge reste (la toile).
  const raison = ouverte.getByText("Code incorrect.");
  await expect(raison).toHaveCSS("position", "absolute");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(raison).toHaveCSS("position", "absolute");
  await page.emulateMedia({ reducedMotion: null });
  const premierCode = await codeRecu(inscription);
  await ouverte.getByLabel("Code reçu").fill(premierCode);
  await ouverte.getByRole("button", { name: "Valider" }).click();
  await expect(ouverte).toHaveCount(0);

  // Le geste repart seul : la carte part, sans second clic ; deux envois en tout.
  await expect(carte).toHaveCount(0);
  expect(envois).toHaveLength(2);
  await page.unroute("**/api/clone/a-valider");

  // Trois mails de plus ; la page rechargée oublie la preuve donnée (sa mémoire ne vit que dans la page).
  await page.goto(`${APP}/clone`);
  for (const sujet of ["Le planning", "La facture", "Le contrat"])
    await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "julie.martin@atelier-martin.fr", sujet, corps: "Bonjour Julie,\n\nVoici.\n\nBelle journée" })}`);
  await page.goto(`${APP}/clone/a-valider`);
  // La liste, dans l'ordre où le clone les a préparées ; le détail de la carte choisie (la première, à l'arrivée).
  const lignes = page.locator('[data-testid^="ligne-"]:visible');
  const detail = page.locator('[data-testid^="carte-"]:visible');
  await expect(lignes).toHaveCount(3);
  // Les cartes relues sont au plancher (simulé) ; les « oui » sont comptés.
  const oui: string[] = [];
  await page.route("**/api/clone/a-valider", async (route) => {
    if (route.request().method() === "GET") {
      const r = await route.fetch();
      return route.fulfill({ response: r, json: ((await r.json()) as Record<string, unknown>[]).map((c) => ({ ...c, plancher: true })) });
    }
    if ((JSON.parse(route.request().postData() ?? "{}") as { geste?: string }).geste === "oui") oui.push("oui");
    return route.fallback();
  });
  // Écarter une carte relit la file : les deux autres prennent le cadenas, celle qui prend sa place (la dernière qui reste) est choisie.
  await lignes.nth(2).click();
  await expect(detail).toContainText("Le contrat");
  await detail.getByRole("button", { name: "Écarter" }).click();
  await expect(lignes).toHaveCount(2);
  await expect(detail).toContainText("La facture");
  await expect(detail.getByRole("button", { name: "Envoyer" }).locator("svg")).toHaveCount(1);
  // Une carte qui vient de prendre la place d'une autre attend un instant avant d'accepter un clic.
  await page.waitForTimeout(700);

  // Au plancher, le clic ouvre la fenêtre avant tout envoi : la preuve tient lieu de confirmation.
  await detail.getByRole("button", { name: "Envoyer" }).click();
  const fenetrePlancher = fenetre(page);
  await expect(fenetrePlancher).toContainText("Confirmez votre identité");
  await expect(fenetrePlancher).toContainText("Code envoyé à");
  expect(oui).toEqual([]);
  await capture(page, "plancher-au-clic");
  await fenetrePlancher.getByLabel("Code reçu").fill(await codeRecu(premierCode));
  await fenetrePlancher.getByRole("button", { name: "Valider" }).click();
  await expect(fenetrePlancher).toHaveCount(0);
  await expect(lignes).toHaveCount(1);
  expect(oui).toEqual(["oui"]);

  // Pendant 10 minutes, la carte suivante au plancher part au clic, sans fenêtre (la toile).
  await page.waitForTimeout(700);
  await expect(detail).toContainText("Le planning");
  await detail.getByRole("button", { name: "Envoyer" }).click();
  await expect(lignes).toHaveCount(0);
  await expect(fenetre(page)).toHaveCount(0);
  expect(oui).toEqual(["oui", "oui"]);
  expect(erreurs).toEqual([]);
});
