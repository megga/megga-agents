import { expect, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { connecterDepuisApplications, continuer, pageConnectee } from "./applications";
import { fenetre } from "./fenetre";

// Le parcours de bout en bout du clone (lot C2.5, docs/clone-agent/08 ; l'onboarding du lot 6 de l'audit à la place de
// l'accueil conversationnel) : une personne qui n'a jamais vu le produit s'inscrit, répond à l'onboarding (son avatar et son
// prénom, son travail, une corvée, ses outils, ses règles), ferme l'onglet au milieu et reprend à la même question, voit son
// clone se construire et ce qu'il fera, entre dans le logiciel sous le nom choisi, connecte Gmail elle-même (le faux Google),
// relit son portrait, règle son autonomie, et ne voit jamais un mot de passe gardé.
// Le clone tourne en local avec un faux modèle (clone/e2e/demarrer.sh, CLONE_DIR) ; sans lui, ce parcours passe. Il faut à
// sa porte les routes de l'onboarding (contrat du 30.11.2026).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const COURRIEL = `parcours-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours";
/** Une image PNG d'un point : l'avatar importé. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** Le code d'inscription, lu dans la boîte du faux courriel. */
async function codeRecu(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`http://127.0.0.1:8788/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** Écrire un message, comme une personne : une fois le tour précédent fini (le bouton d'envoi redevient actif). */
async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
}

/** Une capture, seulement quand E2E_CAPTURES nomme un dossier (pour relire les écrans). */
async function capture(page: Page, nom: string) {
  if (process.env.E2E_CAPTURES) await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: false });
}

const titre = (page: Page) => page.getByRole("heading", { level: 1 });

test("de l'inscription au clone choisi, au portrait et au premier compte branché, sans aide, en moins de 15 minutes", async ({ page }) => {
  // 20 minutes avant que Playwright ne coupe : au-delà de 15, c'est bien la mesure qui échoue, pas le délai du parcours.
  test.setTimeout(20 * 60_000);
  const debut = Date.now();

  // L'inscription : le compte, le code reçu par courriel, puis la double authentification, passée.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  // Deux temps (29.11.2026) : l'e-mail et le mot de passe, puis « Presque fini ».
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("option", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();

  // L'onboarding, avant le logiciel : un avatar et son prénom plutôt qu'une mascotte.
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1`);
  await expect(titre(page)).toHaveText("Camille, choisissez votre clone");
  await page.getByRole("button", { name: "Importer un avatar" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: PNG });
  await page.getByPlaceholder("Son prénom").fill("Lou");
  await page.getByRole("button", { name: "Continuer" }).click();
  // Le clone d'un avatar : aucune scène de mascotte au-dessus de la carte (les écrans d'entrée, gardés cachés par Next, ont
  // les leurs : seul l'onboarding compte).
  await expect(page.locator("[data-premiers-pas] img")).toHaveCount(0);
  await page.getByLabel("Votre travail").fill("Graphiste indépendante à Lausanne.");
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: "Relancer les factures" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=4`);
  // Les quatre outils de la toile cochés d'avance ; Stripe décoché avant l'abandon.
  await expect(page.getByText(/^4\s+choisis$/)).toBeVisible();
  await page.getByRole("button", { name: "Stripe", exact: true }).click();
  await expect(page.getByText(/^3\s+choisis$/)).toBeVisible();

  // Abandon et reprise : l'onglet fermé puis rouvert sur le logiciel, l'onboarding reprend à la même question, rien d'oublié.
  await page.close();
  const reprise = await page.context().newPage();
  // Décidée par la mise en page, avant la page : la réponse ne porte que la redirection vers l'onboarding, rien du logiciel
  // (ni sa barre, ni la conversation) ne s'affiche avant lui.
  const entree = await reprise.request.get(`${APP}/clone`, { maxRedirects: 0 });
  const corps = await entree.text();
  expect(entree.status() === 307 || corps.includes("NEXT_REDIRECT;replace;/clone/premiers-pas;")).toBe(true);
  expect(corps).not.toContain('aria-label="Vos agents"');
  expect(corps).not.toContain('aria-label="Votre message"');
  await reprise.goto(`${APP}/clone`);
  await expect(reprise).toHaveURL(`${APP}/clone/premiers-pas?etape=4`);
  await expect(titre(reprise)).toHaveText(/Quels outils utilisez-vous/);
  await reprise.getByRole("button", { name: "Retour" }).click();
  await expect(reprise.getByRole("button", { name: "Relancer les factures" })).toHaveAttribute("aria-pressed", "true");
  await reprise.getByRole("button", { name: "Continuer" }).click();
  // À la reprise, Stripe reste décoché : un choix gardé n'est jamais rempli de nouveau.
  await expect(reprise.getByText(/^3\s+choisis$/)).toBeVisible();
  await expect(reprise.getByRole("button", { name: "Stripe", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(reprise.getByRole("button", { name: "Gmail", exact: true })).toHaveAttribute("aria-pressed", "true");
  await reprise.getByRole("button", { name: "Continuer" }).click();
  await reprise.getByRole("button", { name: "Continuer" }).click();
  await reprise.getByLabel("Autre règle").fill("Jamais après 20 heures");
  await reprise.getByRole("button", { name: "Créer mon clone" }).click();

  // Le clone se construit, puis dit ce qu'il fera ; « Entrer » mène au logiciel, sous le nom choisi.
  await expect(titre(reprise)).toHaveText("Lou se construit");
  await expect(reprise).toHaveURL(`${APP}/clone/premiers-pas?etape=8`, { timeout: 30_000 });
  await expect(titre(reprise)).toHaveText("Camille, voici Lou, votre clone");
  await expect(reprise.getByRole("img", { name: "Gmail" })).toBeVisible();
  await capture(reprise, "1-pret");
  await reprise.getByRole("button", { name: "Entrer" }).click();
  await expect(reprise).toHaveURL(`${APP}/clone`);
  await expect(reprise.getByRole("heading", { name: "Lou" })).toBeVisible();
  const avatar = reprise.locator('img[src="/api/clone/avatar"]').first();
  await expect(avatar).toBeVisible();
  expect(await avatar.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await capture(reprise, "2-logiciel");

  // Le premier compte : branché par la personne elle-même, depuis Applications, par l'écran de Google (ici, le faux).
  // Applications (la toile) : la ligne de Gmail, la fenêtre « Se connecter à Gmail » et l'accord exprès d'une boîte mail
  // (lot 1 de l'audit), que « Continuer » attend.
  await connecterDepuisApplications(reprise, APP, "gmail", "Gmail", true);
  await continuer(reprise, APP);
  await expect(await pageConnectee(reprise, APP, "gmail", "Gmail")).toContainText("camille@gmail.example");
  await capture(reprise, "3-comptes");

  // Une ancienne adresse (un favori d'avant N1) : la page introuvable du logiciel, sous sa coquille, et non celle de la console.
  await reprise.goto(`${APP}/clone/portrait`);
  await expect(reprise.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  await expect(reprise.getByRole("navigation", { name: "Vos agents" })).toBeVisible();
  await expect(reprise.getByRole("link", { name: "Retour à l'accueil" })).toHaveAttribute("href", "/clone");
  await capture(reprise, "2b-introuvable");

  // Le portrait : le travail dit à l'onboarding.
  await reprise.goto(`${APP}/clone/reglages/portrait`);
  await expect(reprise.getByTestId("portrait")).toContainText("Graphiste indépendante à Lausanne.");

  // Le portrait et le premier compte branché : le but de C2, chronométré.
  const duree = (Date.now() - debut) / 60_000;
  expect(duree).toBeLessThan(15);

  // Une ligne du portrait corrigée : enregistrée au clic, sans fenêtre (comme la toile), et gardée.
  const portrait = reprise.getByTestId("portrait");
  await portrait.locator("div.group", { hasText: "Graphiste indépendante à Lausanne." }).getByRole("button", { name: "Corriger" }).click();
  await portrait.getByRole("textbox").fill("Graphiste indépendante à Genève.");
  await portrait.getByRole("button", { name: "Enregistrer" }).click();
  await expect(portrait.getByRole("textbox")).toHaveCount(0);
  await expect(fenetre(reprise)).toHaveCount(0);
  await expect(portrait).toContainText("Graphiste indépendante à Genève.");
  await reprise.reload();
  await expect(reprise.getByTestId("portrait")).toContainText("Graphiste indépendante à Genève.");

  // Un mot de passe donné quand même dans la conversation : jamais gardé, le clone le dit, et le fil relu ne l'a plus.
  await reprise.goto(`${APP}/clone`);
  await dire(reprise, "Mon mot de passe Gmail est Tournesol-8841-Brume.");
  await expect(reprise.locator("main")).toContainText("Je ne garde jamais un secret", { timeout: 30_000 });
  await reprise.reload();
  await expect(reprise.locator("main")).toContainText("Je ne garde jamais un secret");
  await expect(reprise.locator("body")).not.toContainText("Tournesol");

  // L'autonomie : la jauge des mails, réglée au clic, sans confirmation (règle de Julien du 26.11.2026), gardée.
  await reprise.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(reprise, "mails", "Agir et rendre compte");
  await reprise.reload();
  await expect(reprise.getByTestId("jauge-mails").getByRole("radio", { name: "Agir et rendre compte" })).toHaveAttribute("aria-checked", "true");
  await capture(reprise, "4-autonomie");
});
