import { expect, type Page, test } from "@playwright/test";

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

async function dire(page: Page, texte: string, attendre = true) {
  const champ = page.getByRole("textbox", { name: "Écrire à votre clone" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  if (!attendre) return;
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
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("Courriel").fill(COURRIEL);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je brancherai").click();
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Créer mon clone", exact: true }).click();
  await page.getByLabel("Code reçu par courriel").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  // La fin de l'accueil : la conversation.
  await dire(page, "C'est tout.", false);
  await expect(page.getByTestId("fil-accueil-clone")).toHaveCount(0, { timeout: 30_000 });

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

  // Connecter : la fenêtre, puis l'écran du service. En local, le clone ne joint aucun service : le refus se dit sous la carte.
  await essai.getByRole("button", { name: "Connecter" }).click();
  const fenetre = page.getByRole("dialog");
  await expect(fenetre.getByText("Se connecter à Notes d'essai")).toBeVisible();
  await capture(page, "connexion-fenetre-clair");
  await fenetre.getByRole("button", { name: "Continuer" }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(essai).toContainText("Branchement impossible.");
  await capture(page, "connexion-souci-clair");

  // Branché (le service simulé du côté de la console) : la carte le dit, sans autre texte ; une connexion à refaire aussi.
  await page.route("**/api/clone/outils/geste", (r) => r.fulfill({ json: { outils: 2 } }));
  await page.route("**/api/clone/outils/liste", (r) =>
    r.fulfill({ json: [{ id: "essai", nom: "Notes d'essai", etat: "actif", outils: 2 }, { id: "notion", nom: "Notion", etat: "a_rebrancher", outils: 0 }] }),
  );
  await essai.getByRole("button", { name: "Connecter" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continuer" }).click();
  await expect(essai).toContainText("Connectée");
  await expect(essai).not.toContainText("Branchement impossible.");
  await expect(essai.getByRole("link", { name: "Gérer" })).toHaveAttribute("href", "/clone/comptes");
  await expect(essai.getByRole("button", { name: "Connecter" })).toHaveCount(0);
  await expect(notion).toContainText("Connexion à refaire.");
  await expect(notion.getByRole("button", { name: "Reconnecter" })).toBeVisible();

  // Relue à la porte après un rechargement : les cartes restent avec leur réponse, chacune avec son état.
  await page.reload();
  await expect(page.getByTestId("carte-essai")).toContainText("Connectée");
  await expect(page.getByTestId("carte-notion").getByRole("button", { name: "Reconnecter" })).toBeVisible();
  await capture(page, "connexion-etats-clair");

  // En sombre, et sur un téléphone.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByTestId("carte-notion")).toBeVisible();
  await capture(page, "connexion-carte-sombre");
  await page.getByTestId("carte-notion").getByRole("button", { name: "Reconnecter" }).click();
  await capture(page, "connexion-fenetre-sombre");
  await page.getByRole("dialog").getByRole("button", { name: "Annuler" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(page.getByTestId("carte-notion")).toBeVisible();
  await capture(page, "connexion-carte-telephone");
  expect(erreurs).toEqual([]);
});
