import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";

// Le parcours des mains Google (lot C4.2) : le titulaire branche Gmail, autorise les actions dans Mes comptes, valide un
// mail (signé, avec sa signature à l'aperçu), l'annule dans sa fenêtre, en valide un autre qui part vraiment chez le faux
// Gmail ; le journal dit Annulé, puis Validé avec le lien vers le fil. Chaque geste passe par sa confirmation. Le clone tourne
// en local avec un faux modèle et un faux Google (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-c42-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-c42";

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

test("Mes comptes, l'autorisation d'agir, un envoi annulé, un envoi parti", async ({ page }) => {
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

  // Mes comptes : Gmail branché en lecture, puis l'autorisation d'agir, donnée par le titulaire lui-même.
  await page.goto(`${APP}/clone/comptes`);
  await page.getByTestId("brancher-gmail").getByRole("button", { name: "Connecter Gmail" }).click();
  await confirmer(page, "Connecter Gmail");
  await expect(page).toHaveURL(new RegExp(`^${APP}/clone/reglages/applications(\\?|$)`));
  const lecture = page.getByTestId("lecture-gmail");
  await expect(lecture).toContainText("Gmail connecté");
  await capture(page, "c42-1-comptes-lecture");
  await lecture.getByRole("button", { name: "Autoriser les actions" }).click();
  await expect(fenetre(page)).toContainText("Autoriser votre clone à agir dans Gmail ?");
  await confirmer(page, "Autoriser les actions");
  await expect(page).toHaveURL(new RegExp(`^${APP}/clone/reglages/applications(\\?|$)`));
  await expect(page.getByTestId("agir-gmail")).toHaveText("Gmail connecté, actions autorisées");
  await expect(page.getByRole("button", { name: "Autoriser les actions" })).toHaveCount(0);
  await capture(page, "c42-2-comptes-agir");

  // Trois mails préparés par le clone.
  await page.goto(`${APP}/clone`);
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis été", corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée" });
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relance", corps: "Bonjour Julie,\n\nPetite relance.\n\nBelle journée" });
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Facture", corps: "Bonjour Julie,\n\nVoici la facture.\n\nBelle journée" });
  await page.goto(`${APP}/clone/a-valider`);
  const cartes = page.locator('[data-testid^="carte-"]');
  await expect(cartes).toHaveCount(3);
  // La signature qui partira avec le texte, à l'aperçu.
  await expect(cartes.nth(0)).toContainText("SignatureRédigé avec mon assistant");
  await capture(page, "c42-3-a-valider-signature");

  // Le premier : envoyé, puis annulé dans sa fenêtre, depuis l'écran.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await confirmer(page, "Envoyer");
  await expect(page.getByText("Envoi en cours")).toBeVisible();
  await capture(page, "c42-4-envoi-en-cours");
  await page.getByTestId("annuler-envoi").click();
  await expect(fenetre(page)).toContainText("Annuler l'envoi de ce mail ?");
  // Renoncer se dit « Laisser partir » : jamais deux « Annuler » dans la même fenêtre.
  await expect(fenetre(page).getByRole("button", { name: "Laisser partir" })).toBeVisible();
  await confirmer(page, "Annuler l'envoi");
  await expect(page.getByText("Envoi annulé.")).toBeVisible();

  // Le deuxième : envoyé, puis annulé depuis le journal.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await confirmer(page, "Envoyer");
  await page.goto(`${APP}/clone/journal`);
  await page.getByRole("button", { name: /^Annuler l'envoi/ }).click();
  await confirmer(page, "Annuler l'envoi");
  await expect(page.getByText("Envoi annulé.")).toBeVisible();
  await page.goto(`${APP}/clone/a-valider`);

  // Le second part vraiment, après sa fenêtre.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await confirmer(page, "Envoyer");
  await expect(page.getByText("Envoi en cours")).toBeVisible();
  await page.goto(`${APP}/clone/journal`);
  const lignes = page.locator('[data-testid^="journal-"]');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.filter({ hasText: "Annulé" })).toHaveCount(2);
  // La fenêtre passée, le journal se relit seul et dit Validé, avec le lien vers le fil chez Gmail.
  await expect(lignes.filter({ hasText: "Validé" })).toHaveCount(1, { timeout: 60_000 });
  const parti = lignes.filter({ hasText: "Validé" });
  await parti.locator("summary").click();
  await expect(parti.getByRole("link", { name: "Ouvrir" })).toHaveAttribute("href", /^https:\/\/mail\.google\.com\/mail\/\?authuser=/);
  await expect(parti.locator("p")).toContainText("Voici la facture.");
  await expect(parti.locator("p")).toContainText("Rédigé avec mon assistant");
  const annule = lignes.filter({ hasText: "Annulé" }).first();
  await annule.locator("summary").click();
  await expect(annule.locator("p")).toHaveCount(0);
  await capture(page, "c42-5-journal");
  expect(erreurs).toEqual([]);
});
