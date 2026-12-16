import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le parcours des écrans de C3 (lot C3.6, docs/clone-agent/17-essais-c3.md) : un titulaire branche Gmail sur une boîte
// synthétique (le faux Google de clone/e2e/, boîte « camille » : fr, en, de ; pro, proche), fait lire ses mails envoyés et
// reçus dans Mes sources, répond à une question du clone, garde et écarte des brouillons. Connecter se confirme ; lire,
// répondre, préparer, garder et écarter s'appliquent au clic. « Qui a écrit ça ? » se joue dans Apprendre (e2e/clone-apprendre.spec.ts). Le clone tourne en local avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-c3-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-c3";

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

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  // Les mouvements (une barre qui avance) finissent avant la capture.
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

/** Les tiers de la boîte « camille » : l'expéditeur se montre par l'un de ces noms, jamais par son adresse. */
const TIERS = /^(Paul Durand|Anna Weber|John Carter|Maman|Tom Baker|Free)$/;

async function confirmer(page: Page, action: string) {
  const d = fenetre(page);
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

test("Mes sources, Questions et Brouillons, sur une boîte synthétique", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  // Le prochain branchement de Gmail ouvre la boîte synthétique « camille ».
  // (une seule fois : le faux Google l'oublie après ce branchement, les autres parcours retrouvent leur Gmail d'essai)
  const boite = await fetch(`${FAUX}/__boite`, { method: "POST", body: JSON.stringify({ nom: "camille" }) });
  expect(((await boite.json()) as { boite: string | null }).boite).toBe("camille");

  // L'inscription, comme le parcours de C2.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  // Deux temps (29.11.2026) : l'e-mail et le mot de passe, puis « Presque fini ».
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  // L'onboarding avant le logiciel (lot 6) : un métier dit, qui deviendra une question quand un mail dira autre chose.
  await passerPremiersPas(page, APP, "Je suis graphiste.");

  // Mes sources, avant tout compte (Q12 de l'audit : sur la page de leur application, l'adresse d'avant y mène) : un seul
  // lien par service à brancher, même quand deux cartes en dépendent (Gmail).
  await page.goto(`${APP}/clone/sources`);
  await expect(page).toHaveURL(`${APP}/clone/reglages/applications/gmail`);
  await expect(page.getByRole("link", { name: "Connecter Gmail" })).toHaveCount(1);
  await capture(page, "c3-0-sources-sans-compte");
  await page.goto(`${APP}/clone/reglages/applications/google_agenda`);
  await expect(page.getByRole("link", { name: "Connecter Agenda Google" })).toHaveCount(1);

  // Gmail, connecté depuis Mes comptes (l'accueil conversationnel n'est plus, lot 6).
  await page.goto(`${APP}/clone/comptes`);
  await page.getByTestId("brancher-gmail").getByRole("button", { name: "Connecter Gmail" }).click();
  // L'accord exprès d'une boîte mail (lot 1 de l'audit) : le geste attend la case, et son lien mène à la politique du site.
  await expect(fenetre(page).getByRole("button", { name: "Connecter Gmail" })).toBeDisabled();
  await expect(fenetre(page).getByRole("link", { name: "politique de confidentialité" })).toHaveAttribute("href", "https://megga-ai.api-963.workers.dev/confidentialite/");
  await fenetre(page).getByLabel(/J'accepte que mon clone lise mes e-mails/).check({ force: true });
  await expect(fenetre(page).getByRole("button", { name: "Connecter Gmail" })).toBeEnabled();
  await confirmer(page, "Connecter Gmail");
  await expect(page.getByTestId("lecture-gmail")).toContainText("Gmail connecté");
  await expect(page.getByTestId("compte-google")).toContainText("camille@boite.example");

  // L'agenda n'est pas branché : sa carte mène à Applications, et ne le dit qu'une fois.
  await page.goto(`${APP}/clone/reglages/applications/google_agenda`);
  await expect(page.getByTestId("source-agenda").getByRole("link", { name: "Connecter Agenda Google" })).toHaveAttribute("href", "/clone/reglages/applications");
  await expect(page.getByText("n'est pas branché")).toHaveCount(0);
  // Mes sources de Gmail, depuis sa ligne dans Applications : les envoyés, puis les reçus, lus jusqu'au bout ; la progression
  // se suit sans recharger.
  await page.goto(`${APP}/clone/reglages/applications`);
  await page.getByRole("link", { name: "Mes sources, Gmail" }).click();
  await expect(page).toHaveURL(`${APP}/clone/reglages/applications/gmail`);
  await capture(page, "c3-1-sources");
  const envoyes = page.getByTestId("source-gmail_envoyes");
  // Gmail branché : ses cartes n'ont plus de lien vers Mes comptes.
  await expect(envoyes.getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("source-gmail_recus").getByRole("link")).toHaveCount(0);
  await envoyes.getByRole("button", { name: "Lire", exact: true }).click();
  await expect(fenetre(page)).toHaveCount(0);
  // Lue, et pas seulement à 100 % (l'extraction du dernier lot peut rester à faire).
  await expect(envoyes.getByText("Lue", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(envoyes.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  const recus = page.getByTestId("source-gmail_recus");
  await recus.getByRole("button", { name: "Lire", exact: true }).click();
  await expect(recus.getByText("Lue", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(recus.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByTestId("appris")).toBeVisible();
  await capture(page, "c3-2-sources-lues");

  // Questions, dans Apprendre : le métier dit et celui des mails se contredisent ; le titulaire tranche.
  await page.goto(`${APP}/clone/apprendre`);
  const question = page.locator('[data-testid^="question-"]').first();
  await expect(question).toContainText("graphic designer");
  await capture(page, "c3-3-questions");
  await question.getByRole("button", { name: "Non", exact: true }).click();
  await expect(page.locator('[data-testid^="question-"]')).toHaveCount(0);
  await expect(fenetre(page)).toHaveCount(0);

  // Brouillons, dans À valider : préparés, puis un gardé après correction, un autre écarté.
  await page.goto(`${APP}/clone/a-valider`);
  await page.getByTestId("preparer").getByRole("button", { name: "Préparer" }).click();
  const cartes = page.locator('[data-testid^="brouillon-"]');
  await expect(cartes.first()).toBeVisible({ timeout: 60_000 });
  const avant = await cartes.count();
  expect(avant).toBeGreaterThanOrEqual(2);
  // Chaque expéditeur par son nom, sans son adresse.
  for (const e of await page.getByTestId("expediteur").all()) await expect(e).toHaveText(TIERS);
  await capture(page, "c3-4-brouillons");
  // Deux brouillons nommés : l'un gardé après correction, l'autre écarté.
  const [idGarde, idEcarte] = await Promise.all([cartes.nth(0).getAttribute("data-testid"), cartes.nth(1).getAttribute("data-testid")]);
  const garde = page.getByTestId(idGarde!);
  await garde.getByRole("textbox").fill("Bonjour Paul,\n\nJe vous envoie le devis demain matin, sans faute.\n\nCordialement,\nCamille");
  await garde.getByRole("button", { name: "Garder" }).click();
  await expect(garde.getByText("Gardé", { exact: true })).toBeVisible();
  await expect(garde.getByRole("textbox")).toHaveValue(/sans faute/);
  await page.getByTestId(idEcarte!).getByRole("button", { name: "Écarter" }).click();
  await expect(page.getByTestId(idEcarte!)).toHaveCount(0);
  await expect(cartes).toHaveCount(avant - 1);
  await expect(garde).toBeVisible();
  await capture(page, "c3-5-brouillons-gardes");
  // Le jeu « Qui a écrit ça ? » se joue maintenant dans Apprendre : son parcours est e2e/clone-apprendre.spec.ts.
});
