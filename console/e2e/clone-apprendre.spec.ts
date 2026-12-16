import { expect, type Page, test } from "@playwright/test";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Apprendre (docs/clone-agent/20-learning.md) : l'écran du mode Learning, d'après la toile du logiciel. Un titulaire branche
// Gmail sur la boîte synthétique « camille », ouvre Apprendre, répond à une séance de questions (une réponse trop courte, un
// mot de passe refusé, un retour après chaque réponse, la fin et son score), puis joue une partie entière de « Qui a écrit
// ça ? » (le verdict, ce qui cloche dans l'autre, la fin). Ni confirmation pour un choix, ni phrase d'aide. Le clone tourne
// en local avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-apprendre-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-apprendre";
/** Les tiers de la boîte « camille » : l'expéditeur se montre par l'un de ces noms, jamais par son adresse. */
const TIERS = /^(Paul Durand|Anna Weber|John Carter|Maman|Tom Baker|Free)$/;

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
  // Les mouvements (une barre qui avance, un score qui compte) finissent avant la capture.
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}

async function confirmer(page: Page, action: string) {
  const d = fenetre(page);
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

const score = async (page: Page) => Number((await page.getByTestId("score").first().textContent())!.replace(/[^\d,]/g, "").replace(",", "."));

test("Apprendre : une séance de questions, puis une partie de « Qui a écrit ça ? », du début à la fin", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const boite = await fetch(`${FAUX}/__boite`, { method: "POST", body: JSON.stringify({ nom: "camille" }) });
  expect(((await boite.json()) as { boite: string | null }).boite).toBe("camille");

  // L'inscription, comme les autres parcours du clone.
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
  // L'onboarding avant le logiciel (lot 6), un métier dit.
  await passerPremiersPas(page, APP, "Je suis graphiste.");

  // Gmail, connecté depuis Mes comptes : le jeu lira la boîte synthétique.
  await page.goto(`${APP}/clone/comptes`);
  await page.getByTestId("brancher-gmail").getByRole("button", { name: "Connecter Gmail" }).click();
  // L'accord exprès d'une boîte mail (lot 1 de l'audit) : le geste attend la case.
  // La case est hors de vue (sr-only) : check() la refuse même forcé, le clic lui est donc envoyé.
  await fenetre(page).getByLabel(/J'accepte que mon clone lise mes e-mails/).dispatchEvent("click");
  await expect(fenetre(page).getByLabel(/J'accepte que mon clone lise mes e-mails/)).toBeChecked();
  await confirmer(page, "Connecter Gmail");
  await expect(page.getByTestId("compte-google")).toContainText("camille@boite.example");

  // Apprendre est un raccourci de la barre (le logiciel, hors des Réglages) ; l'ancienne adresse du jeu y mène.
  await page.goto(`${APP}/clone`);
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  await expect(barre.getByRole("link", { name: "Apprendre" })).toBeVisible();
  await expect(barre.getByRole("link", { name: "Qui a écrit ça ?" })).toHaveCount(0);
  await page.goto(`${APP}/clone/jeu`);
  await expect(page).toHaveURL(`${APP}/clone/apprendre`);
  const ecran = page.getByTestId("apprendre");
  await expect(ecran.getByRole("switch", { name: "Mode Learning" })).toHaveAttribute("aria-checked", "false");
  // L'écran arrive en deux temps (le rendu du serveur, puis sa reprise) : un instant, le texte peut s'y trouver deux fois.
  await expect(ecran.getByText("Éteint").first()).toBeVisible();
  await capture(page, "apprendre-1-clair");

  // Le mode Learning s'allume d'un geste, sans confirmation.
  await ecran.getByRole("switch", { name: "Mode Learning" }).click();
  await expect(ecran.getByRole("switch", { name: "Mode Learning" })).toHaveAttribute("aria-checked", "true");
  await expect(fenetre(page)).toHaveCount(0);

  // Une séance de questions.
  const avant = await score(page);
  await ecran.getByRole("button", { name: /^Répondre à \d+ questions?$/ }).first().click();
  const seance = page.getByTestId("seance");
  await expect(seance).toBeVisible();
  for (let n = 1; n <= 5; n++) {
    const champ = seance.getByRole("textbox", { name: "Votre réponse" });
    await expect(champ).toBeVisible({ timeout: 15_000 });
    if (n === 1) {
      await capture(page, "apprendre-2-question");
      // Trop courte : rien ne part. Un mot de passe : refusé, dit en clair.
      await champ.fill("ok");
      await seance.getByRole("button", { name: "Envoyer" }).click();
      await expect(champ).toBeVisible();
      await champ.fill("Mon mot de passe : Lyon2024!");
      await seance.getByRole("button", { name: "Envoyer" }).click();
      await expect(seance.getByRole("alert")).toHaveText("Réponse refusée : mot de passe, code ou clé.");
    }
    if (n === 2) {
      // Passée : elle reviendra plus tard ; la suivante arrive.
      await seance.getByRole("button", { name: "Passer" }).click();
      continue;
    }
    await champ.fill("Bonjour Julie, je vous propose jeudi à 10 h à l'atelier. Belle journée, Camille");
    await champ.press("Meta+Enter");
    await expect(seance.getByRole("status")).toBeVisible();
    if (n === 1) await capture(page, "apprendre-3-retour");
  }
  await expect(seance.getByTestId("fin")).toBeVisible({ timeout: 15_000 });
  await capture(page, "apprendre-4-fin-seance");
  await seance.getByRole("button", { name: "Terminer" }).click();
  await expect(seance).toHaveCount(0);
  expect(await score(page)).toBeGreaterThan(avant);

  // Une partie entière de « Qui a écrit ça ? » : le titulaire reconnaît sa réponse à chaque tour, sans confirmation.
  await ecran.getByRole("button", { name: "Jouer une partie" }).first().click();
  const partie = page.getByTestId("partie");
  for (let n = 1; n <= 5; n++) {
    const tour = partie.getByTestId(`tour-${n}`);
    await expect(tour).toBeVisible({ timeout: 90_000 });
    await expect(tour.getByTestId("expediteur")).toHaveText(TIERS);
    if (n === 1) await capture(page, "apprendre-5-tour");
    // La réponse du clone (le faux modèle) dit « je vous réponds demain » ; l'autre est la sienne.
    const sienne = (await tour.getByTestId("reponse-a").textContent())?.includes("je vous réponds demain") ? "b" : "a";
    await tour.getByTestId(`reponse-${sienne}`).getByRole("button", { name: "C’est la mienne" }).click();
    await expect(tour.getByText("Bien vu.")).toBeVisible();
    await expect(tour.getByTestId(`reponse-${sienne}`)).toContainText(", la vôtre");
    if (n === 1) {
      await tour.getByRole("textbox", { name: "Ce qui cloche dans l’autre" }).fill("Je ne dis jamais « je vous réponds demain ».");
      await capture(page, "apprendre-6-bien-vu");
    }
    await tour.getByRole("button", { name: n === 5 ? "Voir le résultat" : "Tour suivant" }).click();
  }
  await expect(partie.getByTestId("fin")).toContainText("Vous avez reconnu vos 5 réponses.");
  await capture(page, "apprendre-7-fin-partie");
  // Rejouer : une seule partie de plus (la troisième, sur téléphone, doit encore s'ouvrir plus bas).
  await partie.getByRole("button", { name: "Rejouer" }).click();
  await expect(partie.getByTestId("tour-1")).toBeVisible({ timeout: 90_000 });
  await partie.getByRole("button", { name: "Fermer" }).click();
  await expect(partie).toHaveCount(0);

  // En sombre (Nuit douce), puis sur téléphone.
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "douce"));
  await capture(page, "apprendre-8-sombre");
  await ecran.getByRole("button", { name: /^Répondre à \d+ questions?$/ }).first().click();
  await expect(seance.getByRole("textbox", { name: "Votre réponse" })).toBeVisible({ timeout: 15_000 });
  await capture(page, "apprendre-9-sombre-question");
  await seance.getByRole("button", { name: "Fermer" }).click();
  await expect(seance).toHaveCount(0);
  await page.evaluate(() => document.documentElement.removeAttribute("data-theme"));
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "apprendre-10-telephone");
  await ecran.getByRole("button", { name: "Jouer une partie" }).first().click();
  await expect(partie.getByTestId("tour-1")).toBeVisible({ timeout: 90_000 });
  await capture(page, "apprendre-11-telephone-tour");
});
