import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";

// Le parcours de C4.2c : le titulaire branche l'agenda, autorise les actions, puis valide une modification d'événement (avant
// et après à l'aperçu) et une réponse à une invitation ; le journal dit les deux, avec le lien vers l'événement. Chaque geste
// passe par sa confirmation. Le clone tourne en local avec un faux modèle et un faux Google (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-c42c-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-c42c";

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
  // La réponse arrivée, le bouton revient (le champ vide le grise : un signe y est posé le temps de le voir).
  if (!attendre) return;
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

const outil = (page: Page, nom: string, entree: unknown) => dire(page, `OUTIL ${nom} ${JSON.stringify(entree)}`);

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

async function confirmer(page: Page, action: string) {
  const d = fenetre(page);
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

test("modifier un événement et répondre à une invitation, depuis À valider", async ({ page }) => {
  test.setTimeout(5 * 60_000);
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
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je connecterai").click();
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await confirmer(page, "Créer mon clone");
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await dire(page, "C'est tout.", false);
  await expect(page.getByTestId("fil-accueil-clone")).toHaveCount(0, { timeout: 30_000 });

  // L'agenda branché, puis les actions autorisées.
  await page.goto(`${APP}/clone/comptes`);
  await page.getByTestId("brancher-google_agenda").getByRole("button", { name: "Connecter Agenda Google" }).click();
  await confirmer(page, "Connecter Agenda Google");
  await page.getByTestId("lecture-google_agenda").getByRole("button", { name: "Autoriser les actions" }).click();
  await confirmer(page, "Autoriser les actions");
  await expect(page.getByTestId("agir-google_agenda")).toBeVisible();

  // Le clone lit l'agenda, puis prépare une modification et une réponse (les numéros : l'ordre de lecture, 1 et 2).
  await page.goto(`${APP}/clone`);
  await outil(page, "voir_agenda", { du: "2026-11-01T00:00:00Z", au: "2027-01-31T00:00:00Z" });
  await outil(page, "modifier_evenement", { id: 1, debut: "2026-12-01T11:00:00", fin: "2026-12-01T12:00:00" });
  await outil(page, "repondre_invitation", { id: 1, reponse: "declined" });
  await page.goto(`${APP}/clone/a-valider`);
  const cartes = page.locator('[data-testid^="carte-"]');
  await expect(cartes).toHaveCount(2);
  const modif = cartes.nth(0);
  await expect(modif.getByText("Modifier « Rendez-vous avec Julie »")).toBeVisible();
  // Avant et après, chacun avec son heure.
  await expect(modif).toContainText("Avantmar. 1 déc., 9 h à 10 h");
  await expect(modif).toContainText("Aprèsmar. 1 déc., 11 h à 12 h");
  await expect(modif).toContainText("julie@exemple.fr");
  const reponse = cartes.nth(1);
  await expect(reponse.getByText("Décliner « Rendez-vous avec Julie »")).toBeVisible();
  // Modifier et répondre à une invitation ne se valident jamais en lot : aucun bouton du lot.
  await expect(page.locator('[data-testid^="lot-"]')).toHaveCount(0);
  await capture(page, "c42c-1-a-valider");

  await modif.getByRole("button", { name: "Modifier" }).click();
  await expect(fenetre(page)).toContainText("Modifier cet événement ?");
  await confirmer(page, "Modifier");
  await expect(cartes).toHaveCount(1);
  await cartes.nth(0).getByRole("button", { name: "Envoyer la réponse" }).click();
  await expect(fenetre(page)).toContainText("Envoyer cette réponse ?");
  await confirmer(page, "Envoyer la réponse");
  await expect(page.getByText("Rien à valider.")).toBeVisible();

  // Le journal : les deux, validés, avec le lien vers l'événement.
  await page.goto(`${APP}/clone/journal`);
  const lignes = page.locator('[data-testid^="journal-"]');
  await expect(lignes).toHaveCount(2);
  // Le journal garde l'heure d'avant, figée à la proposition.
  await expect(lignes.filter({ hasText: "Modifier « Rendez-vous avec Julie »" })).toBeVisible();
  for (const nom of ["Modifier « Rendez-vous avec Julie »", "Décliner « Rendez-vous avec Julie »"]) {
    const l = lignes.filter({ hasText: nom });
    await expect(l).toContainText("Validé");
    await l.locator("summary").click();
    await expect(l.getByRole("link", { name: /^Ouvrir/ })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/calendar\//);
  }
  await expect(lignes.filter({ hasText: "Modifier" })).toContainText("Avantmar. 1 déc., 9 h à 10 h");
  await capture(page, "c42c-2-journal");
  expect(erreurs).toEqual([]);
});
