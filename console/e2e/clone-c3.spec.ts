import { expect, type Page, test } from "@playwright/test";

// Le parcours des écrans de C3 (lot C3.6, docs/clone-agent/17-essais-c3.md) : un titulaire branche Gmail sur une boîte
// synthétique (le faux Google de clone/e2e/, boîte « camille » : fr, en, de ; pro, proche), fait lire ses mails envoyés et
// reçus dans Mes sources, répond à une question du clone, garde et écarte des brouillons, puis joue une partie entière de
// « Qui a écrit ça ? ». Chaque geste passe par sa confirmation. Le clone tourne en local avec un faux modèle (CLONE_DIR).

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

async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Écrire à votre clone" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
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
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

test("Mes sources, Questions, Brouillons et le jeu, sur une boîte synthétique", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  // Le prochain branchement de Gmail ouvre la boîte synthétique « camille ».
  // (une seule fois : le faux Google l'oublie après ce branchement, les autres parcours retrouvent leur Gmail d'essai)
  const boite = await fetch(`${FAUX}/__boite`, { method: "POST", body: JSON.stringify({ nom: "camille" }) });
  expect(((await boite.json()) as { boite: string | null }).boite).toBe("camille");

  // L'inscription, comme le parcours de C2.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("Courriel").fill(COURRIEL);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  await page.getByText("J'ai 18 ans ou plus").click();
  await page.getByText("J'accepte le traitement de mes données pour créer mon clone").click();
  await page.getByText("J'accepte que mon clone lise les comptes que je connecterai").click();
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await confirmer(page, "Créer mon clone");
  await page.getByLabel("Code reçu par courriel").fill(await codeRecu());
  await page.getByRole("button", { name: "Créer mon clone" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // Mes sources, avant tout compte : un seul lien par service à brancher, même quand deux cartes en dépendent (Gmail).
  await page.goto(`${APP}/clone/sources`);
  await expect(page.getByRole("link", { name: "Connecter Gmail" })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Connecter Agenda Google" })).toHaveCount(1);
  await capture(page, "c3-0-sources-sans-compte");
  await page.goto(`${APP}/clone`);

  // L'accueil : un métier dit (il deviendra une question quand un mail dira autre chose), puis Gmail branché.
  const fil = page.getByTestId("fil-accueil-clone");
  await dire(page, "Je suis graphiste.");
  await dire(page, "Mes factures partent de mon Gmail.");
  await fil.getByTestId("carte-compte-gmail").getByRole("button", { name: "Connecter Gmail" }).click();
  await confirmer(page, "Connecter Gmail");
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(fil.getByTestId("carte-compte-gmail")).toContainText("camille@boite.example");

  // Mes sources : les envoyés, puis les reçus, lus jusqu'au bout ; la progression se suit sans recharger.
  await page.goto(`${APP}/clone/sources`);
  // L'agenda n'est pas branché : sa carte mène à Mes comptes, et ne le dit qu'une fois.
  await expect(page.getByTestId("source-agenda").getByRole("link", { name: "Connecter Agenda Google" })).toHaveAttribute("href", "/clone/comptes");
  await expect(page.getByText("n'est pas branché")).toHaveCount(0);
  await capture(page, "c3-1-sources");
  const envoyes = page.getByTestId("source-gmail_envoyes");
  // Gmail branché : ses cartes n'ont plus de lien vers Mes comptes.
  await expect(envoyes.getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("source-gmail_recus").getByRole("link")).toHaveCount(0);
  await envoyes.getByRole("button", { name: "Lire", exact: true }).click();
  await confirmer(page, "Lire");
  // Lue, et pas seulement à 100 % (l'extraction du dernier lot peut rester à faire).
  await expect(envoyes.getByText("Lue", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(envoyes.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  const recus = page.getByTestId("source-gmail_recus");
  await recus.getByRole("button", { name: "Lire", exact: true }).click();
  await confirmer(page, "Lire");
  await expect(recus.getByText("Lue", { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(recus.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByTestId("appris")).toBeVisible();
  await capture(page, "c3-2-sources-lues");

  // Questions : le métier dit et celui des mails se contredisent ; le titulaire tranche.
  await page.goto(`${APP}/clone/questions`);
  const question = page.locator('[data-testid^="question-"]').first();
  await expect(question).toContainText("graphic designer");
  await capture(page, "c3-3-questions");
  await question.getByRole("button", { name: "Non", exact: true }).click();
  await confirmer(page, "Non");
  await expect(page.locator('[data-testid^="question-"]')).toHaveCount(0);

  // Brouillons : préparés, puis un gardé après correction, un autre écarté.
  await page.goto(`${APP}/clone/brouillons`);
  await page.getByTestId("preparer").getByRole("button", { name: "Préparer" }).click();
  await confirmer(page, "Préparer");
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
  await confirmer(page, "Garder");
  await expect(garde.getByText("Gardé", { exact: true })).toBeVisible();
  await expect(garde.getByRole("textbox")).toHaveValue(/sans faute/);
  await page.getByTestId(idEcarte!).getByRole("button", { name: "Écarter" }).click();
  await confirmer(page, "Écarter");
  await expect(page.getByTestId(idEcarte!)).toHaveCount(0);
  await expect(cartes).toHaveCount(avant - 1);
  await expect(garde).toBeVisible();
  await capture(page, "c3-5-brouillons-gardes");

  // Le jeu : une partie entière ; le titulaire reconnaît sa réponse à chaque tour.
  await page.goto(`${APP}/clone/jeu`);
  await capture(page, "c3-6-jeu");
  await page.getByTestId("jeu-accueil").getByRole("button", { name: "Jouer" }).click();
  await confirmer(page, "Jouer");
  for (let n = 1; n <= 5; n++) {
    const tour = page.getByTestId(`tour-${n}`);
    await expect(tour).toBeVisible({ timeout: 60_000 });
    await expect(tour.getByTestId("expediteur")).toHaveText(TIERS);
    if (n === 1) await capture(page, "c3-7-jeu-tour");
    // La réponse du clone (le faux modèle) dit « je vous réponds demain » ; l'autre est la sienne.
    const sienne = (await page.getByTestId("reponse-a").textContent())?.includes("je vous réponds demain") ? "b" : "a";
    await page.getByTestId(`reponse-${sienne}`).getByRole("button", { name: "C'est la mienne" }).click();
    await confirmer(page, "C'est la mienne");
    await expect(tour.getByText("Bien vu.")).toBeVisible();
    if (n === 1) await capture(page, "c3-8-jeu-bien-vu");
    await tour.getByRole("button", { name: n === 5 ? "Voir le résultat" : "Tour suivant" }).click();
  }
  // La partie finie, son score : les cinq réponses reconnues.
  await expect(page.getByTestId("jeu-accueil")).toContainText("Vous avez reconnu vos 5 réponses.");
  await capture(page, "c3-9-jeu-resultat");
});
