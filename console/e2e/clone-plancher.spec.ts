import { expect, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Ce que l'écran fait du refus du plancher, pour un compte sans clé d'accès ni application (décision de Julien du
// 29.11.2026, Q6 de l'audit) : le « oui » refusé faute de preuve (le refus est simulé, avec les facteurs lus à l'instant : la
// porte locale n'exige pas la preuve, et sa carte n'est pas au plancher), la fenêtre « Confirmez votre identité » propose le
// code reçu par e-mail ; le code donné, le geste repart seul et la carte part, sans second clic et sans phrase sur la carte.
// La preuve elle-même (courrielLe, dit à la porte) : tests/securite.test.ts et tests/preuve.test.ts. Le clone tourne en local
// avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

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
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Écrire à votre clone" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  // La réponse arrivée, le bouton revient (le champ vide le grise : un signe y est posé le temps de le voir).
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
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je connecterai").click();
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const inscription = await codeRecu();
  await page.getByLabel("Code reçu par e-mail").fill(inscription);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // Un mail préparé, à valider.
  await page.goto(`${APP}/clone/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  await dire(page, `OUTIL envoyer_mail ${JSON.stringify({ a: "julie.martin@atelier-martin.fr", sujet: "Le devis", corps: "Bonjour Julie,\n\nC'est signé.\n\nBelle journée" })}`);
  await page.goto(`${APP}/clone/a-valider`);
  const carte = page.locator('[data-testid^="carte-"]');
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
  // La raison n'est dite qu'aux lecteurs d'écran ; écrite quand le mouvement est réduit (pas de secousse).
  const raison = ouverte.getByText("Code incorrect.");
  await expect(raison).toHaveCSS("position", "absolute");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(raison).toHaveCSS("position", "static");
  await capture(page, "plancher-code-incorrect-mouvement-reduit");
  await page.emulateMedia({ reducedMotion: null });
  await ouverte.getByLabel("Code reçu").fill(await codeRecu(inscription));
  await ouverte.getByRole("button", { name: "Valider" }).click();
  await expect(ouverte).toHaveCount(0);

  // Le geste repart seul : la carte part, sans second clic ; deux envois en tout.
  await expect(carte).toHaveCount(0);
  expect(envois).toHaveLength(2);
  expect(erreurs).toEqual([]);
});
