import { expect, type Page, test } from "@playwright/test";
import { autoriserActions, connecterDepuisApplications, continuer } from "./applications";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le parcours des mains Google (lot C4.2) : le titulaire branche Gmail, autorise les actions dans Mes comptes, valide un
// mail (signé, avec sa signature à l'aperçu), l'annule dans sa fenêtre, en valide un autre qui part vraiment chez le faux
// Gmail ; le journal dit Annulé, puis Validé avec le lien vers le fil. Connecter, autoriser et annuler un envoi se
// confirment ; envoyer part au clic. Le clone tourne en local avec un faux modèle et un faux Google (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.147" } });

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
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  // Les deux accords (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(page, APP);

  // Applications : Gmail branché en lecture, puis l'autorisation d'agir, donnée par le titulaire lui-même.
  // Applications (la toile) : la fenêtre « Se connecter à Gmail », avec l'accord exprès d'une boîte mail (lot 1 de l'audit).
  await connecterDepuisApplications(page, APP, "gmail", "Gmail", true);
  await continuer(page, APP);
  await capture(page, "c42-1-comptes-lecture");
  // L'autorisation d'agir, sur la page de l'application, puis le retour de Google.
  await autoriserActions(page, APP, "gmail", "Gmail", true);
  await capture(page, "c42-2-comptes-agir");

  // Trois mails préparés par le clone.
  await page.goto(`${APP}/clone`);
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis été", corps: "Bonjour Julie,\n\nVoici le devis.\n\nBelle journée" });
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Relance", corps: "Bonjour Julie,\n\nPetite relance.\n\nBelle journée" });
  await outil(page, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Facture", corps: "Bonjour Julie,\n\nVoici la facture.\n\nBelle journée" });
  await page.goto(`${APP}/clone/a-valider`);
  // La liste des trois cartes ; le détail de la première, choisie à l'arrivée, puis de celle qui prend sa place.
  const cartes = page.locator('[data-testid^="carte-"]:visible');
  await expect(page.locator('[data-testid^="ligne-"]:visible')).toHaveCount(3);
  // La signature qui partira avec le texte, à l'aperçu.
  await expect(cartes.nth(0)).toContainText("SignatureRédigé avec mon assistant");
  await capture(page, "c42-3-a-valider-signature");

  // Le premier : envoyé, puis annulé dans sa fenêtre, depuis l'écran.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Envoi en cours" })).toBeVisible();
  await capture(page, "c42-4-envoi-en-cours");
  await page.getByTestId("annuler-envoi").click();
  await expect(fenetre(page)).toContainText("Annuler l'envoi de ce mail ?");
  // Renoncer se dit « Laisser partir » : jamais deux « Annuler » dans la même fenêtre.
  await expect(fenetre(page).getByRole("button", { name: "Laisser partir" })).toBeVisible();
  await confirmer(page, "Annuler l'envoi");
  await expect(page.getByRole("status").filter({ hasText: "Envoi annulé." })).toBeVisible();

  // Le deuxième : envoyé (la porte l'a pris : il attend dans sa fenêtre), puis annulé depuis le journal.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Envoi en cours" })).toBeVisible();
  await page.goto(`${APP}/clone/journal`);
  await page.getByRole("button", { name: /^Annuler l'envoi/ }).click();
  await confirmer(page, "Annuler l'envoi");
  await expect(page.getByRole("status").filter({ hasText: "Envoi annulé." })).toBeVisible();
  await page.goto(`${APP}/clone/a-valider`);

  // Le second part vraiment, après sa fenêtre.
  await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Envoi en cours" })).toBeVisible();
  await page.goto(`${APP}/clone/journal`);
  // Une ligne par tâche. Validé, le mail fait reprendre sa tâche : sa ligne ne rejoint les deux autres qu'une fois la tâche finie.
  const lignes = page.locator('[data-testid^="journal-"]:not([data-testid="journal-en-cours"]):visible');
  await expect(lignes).toHaveCount(3, { timeout: 60_000 });
  await expect(lignes.filter({ hasText: "Annulé" })).toHaveCount(2);
  // La fenêtre passée, le journal se relit seul : « Annuler l'envoi » quitte la ligne du mail parti, la seule qui ne soit pas
  // annulée ; ouverte, son étape dit Validé, avec le lien vers le fil chez Gmail.
  const parti = lignes.filter({ hasNotText: "Annulé" });
  await expect(parti).toHaveCount(1);
  await expect(parti.getByRole("button", { name: /^Annuler l'envoi/ })).toHaveCount(0, { timeout: 60_000 });
  await parti.locator("button[aria-expanded]").click();
  await expect(parti).toContainText("Validé");
  await expect(parti.getByRole("link", { name: "Ouvrir" })).toHaveAttribute("href", /^https:\/\/mail\.google\.com\/mail\/\?authuser=/);
  await expect(parti.getByTestId("texte-parti")).toContainText("Voici la facture.");
  await expect(parti.getByTestId("texte-parti")).toContainText("Rédigé avec mon assistant");
  // Annulé : la ligne ouverte (sa ligne de confidentialité est là) ne montre jamais le texte.
  const annule = lignes.filter({ hasText: "Annulé" }).first();
  await annule.locator("button[aria-expanded]").click();
  await expect(annule.getByTestId("confidentialite-journal")).toBeVisible();
  await expect(annule.getByTestId("texte-parti")).toHaveCount(0);
  await capture(page, "c42-5-journal");
  expect(erreurs).toEqual([]);
});
