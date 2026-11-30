import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";

// Le parcours de bout en bout du clone (lot C2.5, docs/clone-agent/08) : une personne qui n'a jamais vu le produit
// s'inscrit, fait connaissance avec l'agent d'accueil, accepte une mission, branche Gmail elle-même (le faux Google),
// relit et corrige son portrait, règle son autonomie, ferme l'onglet et reprend, et ne voit jamais un mot de passe gardé.
// Le clone tourne en local avec un faux modèle (clone/e2e/demarrer.sh, CLONE_DIR) ; sans lui, ce parcours passe.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const COURRIEL = `parcours-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours";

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
  const champ = page.getByRole("textbox", { name: "Écrire à votre clone" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
}

/** Une capture, seulement quand E2E_CAPTURES nomme un dossier (pour relire les écrans). */
async function capture(page: Page, nom: string) {
  if (process.env.E2E_CAPTURES) await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: false });
}

async function confirmer(page: Page, action: string) {
  await fenetre(page).getByRole("button", { name: action }).click();
}

test("de l'inscription au portrait et au premier compte branché, sans aide, en moins de 15 minutes", async ({ page }) => {
  // 20 minutes avant que Playwright ne coupe : au-delà de 15, c'est bien la mesure qui échoue, pas le délai du parcours.
  test.setTimeout(20 * 60_000);
  const debut = Date.now();

  // L'inscription : le compte, le code reçu par courriel, puis la double authentification, passée.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  // Deux temps (29.11.2026) : l'e-mail et le mot de passe, puis « Presque fini ».
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je connecterai").click();
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await confirmer(page, "Créer mon clone");
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // L'agent d'accueil parle le premier.
  const fil = page.getByTestId("fil-accueil-clone");
  await expect(fil).toContainText("Bonjour Camille. Je suis votre clone");

  // Les corvées : une mission proposée, acceptée d'un geste confirmé.
  await dire(page, "Je déteste relancer les factures impayées. Mon associé s'appelle Marc Dupont, je le tutoie.");
  const mission = fil.locator('[data-testid^="carte-mission-"]');
  await expect(mission).toContainText("relancer les factures");
  await mission.getByRole("button", { name: "Accepter" }).click();
  await confirmer(page, "Accepter");
  await expect(mission).toContainText("Acceptée");
  await capture(page, "1-mission");

  // Le premier compte : branché par la personne elle-même, par l'écran de Google (ici, le faux), puis de retour.
  await dire(page, "Mes factures partent de mon Gmail.");
  const compte = fil.getByTestId("carte-compte-gmail");
  await compte.getByRole("button", { name: "Connecter Gmail" }).click();
  await confirmer(page, "Connecter Gmail");
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(fil.getByTestId("carte-compte-gmail")).toContainText("Gmail connecté");
  await expect(fil.getByTestId("carte-compte-gmail")).toContainText("camille@gmail.example");
  await capture(page, "2-gmail");

  // Un mot de passe donné quand même : jamais gardé, et le fil le montre retiré.
  await dire(page, "Mon mot de passe Gmail est Tournesol-8841-Brume.");
  await expect(fil).toContainText("[Message retiré : il contenait un secret.]");
  await expect(fil).not.toContainText("Tournesol");

  // Abandon et reprise : l'onglet fermé puis rouvert, tout le fil est là, relu à la porte.
  await page.close();
  const reprise = await page.context().newPage();
  await reprise.goto(`${APP}/clone`);
  const filRepris = reprise.getByTestId("fil-accueil-clone");
  await expect(filRepris).toContainText("Je déteste relancer les factures impayées.");
  await expect(filRepris.locator('[data-testid^="carte-mission-"]')).toContainText("Acceptée");
  await expect(filRepris.getByTestId("carte-compte-gmail")).toContainText("Gmail connecté");
  await expect(filRepris).not.toContainText("Tournesol");

  // Le portrait, montré puis corrigé en parlant.
  await dire(reprise, "Montre-moi mon portrait.");
  const portrait = filRepris.getByTestId("portrait");
  await expect(portrait).toContainText("Marc Dupont, associé");
  await dire(reprise, "Non, Marc c'est mon frère.");
  await expect(portrait).toContainText("Marc Dupont, frère");
  await capture(reprise, "3-portrait");

  // Le portrait et le premier compte branché : le but de C2, chronométré.
  const duree = (Date.now() - debut) / 60_000;
  expect(duree).toBeLessThan(15);

  // L'autonomie : la jauge des mails, réglée et enregistrée après confirmation.
  await dire(reprise, "Réglons l'autonomie.");
  const jauge = filRepris.getByTestId("jauge-mails");
  await jauge.getByRole("radio", { name: "Agir et rendre compte" }).click();
  await jauge.getByRole("button", { name: "Enregistrer" }).click();
  await confirmer(reprise, "Enregistrer");
  await expect(jauge.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  await capture(reprise, "4-autonomie");

  // La fin de l'accueil : l'espace passe à la conversation avec le clone.
  await dire(reprise, "C'est tout.");
  await expect(reprise.getByRole("textbox", { name: "Écrire à votre clone" })).toBeVisible();
  await expect(reprise.getByTestId("fil-accueil-clone")).toHaveCount(0);

  // Les écrans du menu : le portrait, les comptes, l'autonomie, qui disent la même chose que l'accueil.
  await reprise.goto(`${APP}/clone/portrait`);
  await expect(reprise.getByTestId("portrait")).toContainText("Marc Dupont, frère");
  await expect(reprise.locator("body")).not.toContainText("Tournesol");
  await expect(reprise.getByTestId("portrait")).toContainText("relancer les factures");
  await reprise.goto(`${APP}/clone/comptes`);
  await expect(reprise.getByTestId("compte-google")).toContainText("camille@gmail.example");
  await capture(reprise, "5-comptes");
  await reprise.goto(`${APP}/clone/autonomie`);
  await expect(reprise.getByTestId("jauge-mails").getByRole("radio", { name: "Agir et rendre compte" })).toHaveAttribute("aria-checked", "true");
});
