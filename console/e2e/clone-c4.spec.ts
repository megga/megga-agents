import { expect, type Page, test } from "@playwright/test";

// Le parcours des écrans de C4.1 (docs/clone-agent/18-plan-c4.md) : le clone prépare des actions (le faux modèle appelle
// l'outil demandé, « OUTIL nom {…} »), le titulaire les lit dans « À valider » (l'action en mots, ce qui l'a provoquée,
// l'aperçu exact), en envoie une après l'avoir corrigée, en refuse une, en valide cinq d'un même genre, puis valide le reste
// en lot ; le journal dit tout. Chaque geste passe par sa confirmation. Le clone tourne en local avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-c4-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-c4";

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
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

test("À valider et le journal : oui, modifier, non, puis le lot", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  // Aucune erreur de la page (une hydratation ratée, une exception) pendant tout le parcours.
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

  // Rien à valider encore ; puis la fin de l'accueil, et les mails en « Proposer ».
  await page.goto(`${APP}/clone/a-valider`);
  await expect(page.getByText("Rien à valider.")).toBeVisible();
  await page.goto(`${APP}/clone`);
  await dire(page, "C'est tout.", false);
  await expect(page.getByTestId("fil-accueil-clone")).toHaveCount(0, { timeout: 30_000 });
  await page.goto(`${APP}/clone/autonomie`);
  const jauge = page.getByTestId("jauge-mails");
  await jauge.getByRole("radio", { name: "Proposer" }).click();
  if (await jauge.getByRole("button", { name: "Enregistrer" }).count()) {
    await jauge.getByRole("button", { name: "Enregistrer" }).click();
    await confirmer(page, "Enregistrer");
  }

  // Le clone prépare une réponse à Julie et une invitation.
  await page.goto(`${APP}/clone`);
  const julie = "Julie Martin <julie.martin@atelier-martin.fr>";
  const corps = "Bonjour Julie,\n\nC'est d'accord pour jeudi à 10 h.\n\nBelle journée";
  await outil(page, "envoyer_mail", { a: julie, sujet: "Re: Rendez-vous de jeudi", corps });
  await outil(page, "creer_evenement", { titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:00", avec: ["Paul <paul@cabinet-exemple.fr>"] });

  // Le menu mène à la file.
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("menuitem", { name: "À valider" }).click();
  await expect(page).toHaveURL(`${APP}/clone/a-valider`);
  const cartes = page.locator('[data-testid^="carte-"]');
  await expect(cartes).toHaveCount(2);
  // Chaque carte : l'action en mots (l'adresse : le nom écrit dans le champ n'est jamais repris), ce qui l'a provoquée,
  // l'aperçu exact ; aucun délai.
  const mail = cartes.nth(0);
  await expect(mail.getByText("Écrire à julie.martin@atelier-martin.fr")).toBeVisible();
  await expect(mail.getByTestId("cause")).toContainText("Votre demande");
  // L'adresse une seule fois : dans l'action, sans ligne « À » (pas de nom confirmé).
  await expect(mail.getByText("julie.martin@atelier-martin.fr", { exact: true })).toHaveCount(0);
  await expect(mail.getByText("À", { exact: true })).toHaveCount(0);
  await expect(mail.getByText("Re: Rendez-vous de jeudi", { exact: true })).toBeVisible();
  await expect(mail.getByRole("textbox")).toHaveValue(corps);
  await expect(page.getByText(/Expire/)).toHaveCount(0);
  const evenement = cartes.nth(1);
  await expect(evenement.getByText("Créer « Point budget »")).toBeVisible();
  await expect(evenement.getByText("paul@cabinet-exemple.fr", { exact: true })).toBeVisible();
  await expect(evenement.getByRole("button", { name: "Inviter" })).toBeVisible();
  await expect(page.locator('[data-testid^="lot-"]')).toHaveCount(0);
  await capture(page, "c4-1-a-valider");

  // Modifier : le texte corrigé sur place, envoyé après confirmation.
  await mail.getByRole("textbox").fill("Bonjour Julie,\n\nParfait pour jeudi à 10 h.\n\nBelle journée");
  await mail.getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByRole("dialog")).toContainText("Envoyer votre version ?");
  await confirmer(page, "Envoyer");
  await expect(cartes).toHaveCount(1);

  // Non : l'invitation est refusée.
  await cartes.nth(0).getByRole("button", { name: "Écarter" }).click();
  await expect(page.getByRole("dialog")).toContainText("Écarter cette action ?");
  await confirmer(page, "Écarter");
  await expect(page.getByText("Rien à valider.")).toBeVisible();

  // Huit autres mails à Julie : un refusé, puis cinq « oui » un à un rendent l'envoi sûr, les deux derniers se valident en lot.
  await page.goto(`${APP}/clone`);
  for (let i = 0; i <= 7; i++) await outil(page, "envoyer_mail", { a: julie, sujet: `Point ${i}`, corps: `Bonjour Julie,\n\nVoici le point ${i}.\n\nBelle journée` });
  await page.goto(`${APP}/clone/a-valider`);
  await expect(cartes).toHaveCount(8);
  await cartes.nth(0).getByRole("button", { name: "Écarter" }).click();
  await confirmer(page, "Écarter");
  await expect(cartes).toHaveCount(7);
  for (let i = 0; i < 5; i++) {
    await expect(page.locator('[data-testid^="lot-"]')).toHaveCount(0);
    await cartes.nth(0).getByRole("button", { name: "Envoyer" }).click();
    await expect(page.getByRole("dialog")).toContainText("Envoyer ce mail ?");
    await confirmer(page, "Envoyer");
    await expect(cartes).toHaveCount(6 - i);
  }
  const lot = page.getByTestId("lot-mails:envoyer");
  await expect(lot).toContainText("Mails à envoyer");
  // Une correction en cours bloque le lot : elle ne serait pas envoyée.
  const derniere = cartes.nth(0).getByRole("textbox");
  const avant = await derniere.inputValue();
  await derniere.fill(`${avant}\n`);
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeDisabled();
  await derniere.fill(avant);
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeEnabled();
  await capture(page, "c4-2-lot");
  // Sur un téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "c4-5-a-valider-telephone");
  await page.setViewportSize({ width: 1280, height: 720 });
  await lot.getByRole("button", { name: "Tout valider (2)" }).click();
  await expect(page.getByRole("dialog")).toContainText("Valider 2 mails à envoyer ?");
  await confirmer(page, "Valider");
  await expect(page.getByText("Rien à valider.")).toBeVisible();
  await expect(lot).toHaveCount(0);

  // Le journal : chaque geste, avec son résultat ; ouvert, ce qui est parti.
  await page.goto(`${APP}/clone`);
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("menuitem", { name: "Journal" }).click();
  await expect(page).toHaveURL(`${APP}/clone/journal`);
  const lignes = page.locator('[data-testid^="journal-"]');
  await expect(lignes).toHaveCount(10);
  await expect(lignes.filter({ hasText: "Validé avec vos retouches" })).toHaveCount(1);
  await expect(lignes.filter({ hasText: "Écarté" })).toHaveCount(2);
  await expect(lignes.filter({ hasText: "Validé en lot" })).toHaveCount(2);
  const retouche = lignes.filter({ hasText: "Validé avec vos retouches" });
  await retouche.locator("summary").click();
  await expect(retouche.getByText(/Parfait pour jeudi/)).toBeVisible();
  await expect(retouche).toContainText("Votre demande");
  // Écartés : à qui et quoi, jamais le texte.
  const invitation = lignes.filter({ hasText: "Créer « Point budget »" });
  await invitation.locator("summary").click();
  await expect(invitation).toContainText("paul@cabinet-exemple.fr");
  const refuse = lignes.filter({ hasText: "Écarté" }).filter({ hasText: "Écrire à julie.martin@atelier-martin.fr" });
  await refuse.locator("summary").click();
  await expect(refuse).toContainText("Point 0");
  // (la demande de l'essai contient le texte, d'où la cause : seul le texte envoyé est cherché, un paragraphe à part)
  await expect(refuse.locator("p")).toHaveCount(0);
  await expect(retouche.locator("p")).toHaveCount(1);
  await capture(page, "c4-3-journal");

  // Sur un téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "c4-4-journal-telephone");
  expect(erreurs).toEqual([]);
});
