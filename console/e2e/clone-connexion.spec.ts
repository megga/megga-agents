import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Connecter une application depuis la conversation : le clone propose le service dont la demande a besoin (le faux modèle
// appelle l'outil demandé, « OUTIL proposer_connexion {…} »), sa carte arrive avec la réponse, « Connecter » ouvre la
// fenêtre « Se connecter à … », puis l'écran du service ; la carte dit son état, relue après un rechargement. Le clone tourne
// en local avec un faux modèle (CLONE_DIR) et n'y joint aucun service : leur réponse est simulée du côté de la console.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-connexion-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-connexion";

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
  const champ = page.getByRole("textbox", { name: "Écrire à votre clone" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}

test("une application proposée dans la conversation, connectée depuis sa carte", async ({ page }) => {
  test.setTimeout(6 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  // Deux temps (29.11.2026) : l'e-mail et le mot de passe, puis « Presque fini ».
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  // Avant elles, le bouton est éteint (toile, .btn.off) : son clic, comme Entrée dans un champ, ne fait rien et ne dit rien.
  // Le clic est forcé : Playwright attend sinon qu'un bouton aria-disabled s'allume, sans fin ; une personne, elle, clique.
  // Rien ne part : ni le code, ni l'inscription (compté de ce clic jusqu'aux cases cochées).
  const parties: string[] = [];
  const compter = (r: { url(): string }) => {
    const chemin = new URL(r.url()).pathname;
    if (chemin === "/api/clone/code" || chemin === "/api/clone/inscription") parties.push(chemin);
  };
  page.on("request", compter);
  const suite = page.getByRole("button", { name: "Continuer", exact: true });
  await expect(suite).toHaveAttribute("aria-disabled", "true");
  await suite.click({ force: true });
  await page.getByLabel("Votre prénom").press("Enter");
  await expect(page.getByLabel("J'accepte les conditions d'utilisation")).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await page.waitForTimeout(1000);
  page.off("request", compter);
  expect(parties).toEqual([]);
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await expect(suite).not.toHaveAttribute("aria-disabled", "true");
  await suite.click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  // L'onboarding avant le logiciel (lot 6), puis la conversation.
  await passerPremiersPas(page, APP);

  // Deux propositions : un service du catalogue (son logo officiel), un service d'essai (sans logo connu : son initiale).
  await dire(page, 'OUTIL proposer_connexion {"service":"notion"}');
  const notion = page.getByTestId("carte-notion");
  await expect(notion).toBeVisible();
  await expect(notion).toContainText("Laissez votre clone utiliser Notion");
  await expect(notion.getByRole("button", { name: "Connecter" })).toBeVisible();
  await dire(page, 'OUTIL proposer_connexion {"service":"essai"}');
  const essai = page.getByTestId("carte-essai");
  await expect(essai).toContainText("Laissez votre clone utiliser Notes d'essai");
  await capture(page, "connexion-carte-clair");

  // Connecter : la fenêtre (le clone, le trait, l'application ; ce que l'accès permet), puis l'écran du service. En local, le
  // clone ne joint aucun service : le refus se dit sur la carte, en rouge, avec « Réessayer ».
  await essai.getByRole("button", { name: "Connecter" }).click();
  const ouverte = fenetre(page);
  await expect(ouverte.getByText("Se connecter à Notes d'essai")).toBeVisible();
  // Elle grandit depuis le bouton de la carte (maquette : cx-fen), et y repart en se fermant.
  expect(await ouverte.evaluate((e) => [getComputedStyle(e).animationName, e.style.getPropertyValue("--depart")])).toEqual(["cx-ouvre", expect.stringMatching(/^translate\(-?\d+px, -?\d+px\)$/)]);
  await expect(ouverte).toContainText("LectureToujours autorisé");
  await expect(ouverte).toContainText("ÉcritureApprobation nécessaire");
  // Un serveur sans écran de connexion : pas de mot de passe à saisir.
  await expect(ouverte).not.toContainText("Mot de passe");
  await capture(page, "connexion-fenetre-clair");
  await ouverte.getByRole("button", { name: "Continuer" }).click();
  await expect(ouverte).toHaveCount(0);
  await expect(essai).toContainText("Connexion impossible.");
  await expect(essai).not.toContainText("Laissez votre clone");
  await capture(page, "connexion-souci-clair");

  // Branché (le service simulé du côté de la console, qui tarde un peu : « Connexion… » le temps de l'attente) : la carte le
  // dit, sans autre texte ; une connexion expirée aussi.
  await page.route("**/api/clone/outils/geste", async (r) => {
    await new Promise((f) => setTimeout(f, 1200));
    await r.fulfill({ json: { outils: 2 } });
  });
  await page.route("**/api/clone/outils/liste", (r) =>
    r.fulfill({ json: [{ id: "essai", nom: "Notes d'essai", etat: "actif", outils: 2 }, { id: "notion", nom: "Notion", etat: "a_rebrancher", outils: 0 }] }),
  );
  await essai.getByRole("button", { name: "Réessayer" }).click();
  await fenetre(page).getByRole("button", { name: "Continuer" }).click();
  await expect(fenetre(page).getByRole("button", { name: "Connexion…" })).toBeDisabled();
  await capture(page, "connexion-attente-clair");
  await expect(essai).toContainText("Connectée");
  await expect(essai).not.toContainText("Connexion impossible.");
  await expect(essai.getByRole("link", { name: "Gérer" })).toHaveAttribute("href", "/clone/reglages/applications");
  await expect(essai.getByRole("button")).toHaveCount(0);
  await expect(notion).toContainText("Accès expiré");
  await expect(notion.getByRole("button", { name: "Reconnecter" })).toBeVisible();

  // Relue à la porte après un rechargement : les cartes restent avec leur réponse, chacune avec son état.
  await page.reload();
  await expect(page.getByTestId("carte-essai")).toContainText("Connectée");
  await expect(page.getByTestId("carte-notion").getByRole("button", { name: "Reconnecter" })).toBeVisible();
  await capture(page, "connexion-etats-clair");

  // Le retour de l'écran de Notion, sur sa carte : annulée, ou Notion n'a pas répondu ; l'adresse redevient la conversation.
  await page.goto(`${APP}/clone?outils=refuse&service=notion`);
  await expect(page.getByTestId("carte-notion")).toContainText("Connexion annulée");
  await expect(page.getByTestId("carte-notion").getByRole("button", { name: "Réessayer" })).toBeVisible();
  await expect(page).toHaveURL(`${APP}/clone`);
  await capture(page, "connexion-annulee-clair");
  await page.goto(`${APP}/clone?outils=erreur&service=notion`);
  await expect(page.getByTestId("carte-notion")).toContainText("Notion ne répond pas");
  // La fenêtre de Notion : son mot de passe se saisit chez Notion.
  await page.getByTestId("carte-notion").getByRole("button", { name: "Réessayer" }).click();
  await expect(fenetre(page)).toContainText("Mot de passeSaisi chez Notion");
  await fenetre(page).getByRole("button", { name: "Annuler" }).click();
  expect(await fenetre(page).evaluate((e) => getComputedStyle(e).animationName)).toBe("cx-ferme");
  await expect(fenetre(page)).toHaveCount(0);

  // En sombre, et sur un téléphone.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByTestId("carte-notion")).toBeVisible();
  await capture(page, "connexion-carte-sombre");
  await page.getByTestId("carte-notion").getByRole("button", { name: "Reconnecter" }).click();
  await capture(page, "connexion-fenetre-sombre");
  await fenetre(page).getByRole("button", { name: "Annuler" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(page.getByTestId("carte-notion")).toBeVisible();
  await capture(page, "connexion-carte-telephone");
  expect(erreurs).toEqual([]);
});
