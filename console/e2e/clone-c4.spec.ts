import { expect, type Page, type Request, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le parcours des écrans de C4.1 (docs/clone-agent/18-plan-c4.md) : le clone prépare des actions (le faux modèle appelle
// l'outil demandé, « OUTIL nom {…} »), le titulaire les lit dans « À valider » (l'action en mots, ce qui l'a provoquée,
// l'aperçu exact), en envoie une après l'avoir corrigée, en refuse une, en valide cinq d'un même genre, puis valide le reste
// en lot ; le journal dit tout. Chaque geste part au clic, sans fenêtre (règle de Julien du 26.11.2026). Le clone tourne en
// local avec un faux modèle (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.146" } });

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

/** Le nombre à côté d'« À valider », dans la barre qui se voit (à gauche ; en bas au téléphone, où il précède le mot). 0 : rien n'est écrit. */
const nombreAValider = (page: Page, n: number) =>
  expect(page.getByRole("navigation").getByRole("link", { name: "À valider" })).toHaveText(n ? new RegExp(`^(À valider${n}|${n}À valider)$`) : "À valider");
const lectureDeLaFile = (r: Request) => r.method() === "GET" && new URL(r.url()).pathname === "/api/clone/a-valider";

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

test("À valider et le journal : oui, modifier, non, puis le lot", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  // Aucune erreur de la page (une hydratation ratée, une exception) pendant tout le parcours.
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

  // Rien à valider encore ; puis les mails en « Proposer ».
  await page.goto(`${APP}/clone/a-valider`);
  await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");

  // Le clone prépare une réponse à Julie et une invitation.
  await page.goto(`${APP}/clone`);
  const julie = "Julie Martin <julie.martin@atelier-martin.fr>";
  const corps = "Bonjour Julie,\n\nC'est d'accord pour jeudi à 10 h.\n\nBelle journée";
  await outil(page, "envoyer_mail", { a: julie, sujet: "Re: Rendez-vous de jeudi", corps });
  await outil(page, "creer_evenement", { titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:00", avec: ["Paul <paul@cabinet-exemple.fr>"] });

  // La barre mène à la file (son raccourci).
  await page.getByRole("navigation", { name: "Vos agents" }).getByRole("link", { name: "À valider" }).click();
  await expect(page).toHaveURL(`${APP}/clone/a-valider`);
  // La toile : la liste des cartes à gauche, le détail de la carte choisie à droite (la première, à l'arrivée).
  const file = page.locator('[data-testid^="ligne-"]');
  const detail = page.locator('[data-testid^="carte-"]');
  await expect(file).toHaveCount(2);
  await expect(detail).toHaveCount(1);
  await nombreAValider(page, 2);
  // Chaque carte : l'action en mots (l'adresse : le nom écrit dans le champ n'est jamais repris), ce qui l'a provoquée,
  // l'aperçu exact ; aucun délai (la carte a plus de 12 heures devant elle).
  await expect(file.nth(0)).toContainText("Écrire à julie.martin@atelier-martin.fr");
  await expect(file.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(detail).toHaveAttribute("aria-label", "Écrire à julie.martin@atelier-martin.fr");
  await expect(detail.getByTestId("cause")).toContainText("Votre demande");
  // L'adresse une seule fois : dans l'action, sans ligne « À » (pas de nom confirmé).
  await expect(detail.getByText("julie.martin@atelier-martin.fr", { exact: true })).toHaveCount(0);
  await expect(detail.getByText("À", { exact: true })).toHaveCount(0);
  await expect(detail.getByText("Re: Rendez-vous de jeudi", { exact: true })).toBeVisible();
  // Le texte se lit d'abord ; « Modifier » ouvre l'édition.
  await expect(detail.locator("p").first()).toHaveText(corps);
  await expect(detail.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByText(/Expire|Plus que/)).toHaveCount(0);
  await file.nth(1).click();
  await expect(file.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(detail).toHaveAttribute("aria-label", /^Créer .*Point budget/);
  await expect(detail.getByText("paul@cabinet-exemple.fr", { exact: true })).toBeVisible();
  // Rien à modifier dans une invitation : Écarter et Inviter.
  await expect(detail.getByRole("button", { name: "Modifier" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Inviter" })).toBeVisible();
  await expect(page.locator('[data-testid^="lot-"]')).toHaveCount(0);
  await capture(page, "c4-1-a-valider");

  // Modifier : le texte corrigé sur place, envoyé au clic (le bouton poussé est la réponse : aucune fenêtre).
  await file.nth(0).click();
  await detail.getByRole("button", { name: "Modifier" }).click();
  await expect(detail.getByRole("textbox", { name: "Le texte" })).toHaveValue(corps);
  const corrige = "Bonjour Julie,\n\nParfait pour jeudi à 10 h.\n\nBelle journée";
  await detail.getByRole("textbox").fill(corrige);
  // Le texte corrigé reste à la carte quand une autre est regardée.
  await file.nth(1).click();
  await file.nth(0).click();
  await expect(detail.getByRole("textbox", { name: "Le texte" })).toHaveValue(corrige);
  await detail.getByRole("button", { name: "Envoyer" }).click();
  await expect(file).toHaveCount(1);
  await expect(fenetre(page)).toHaveCount(0);
  // Le nombre de la barre suit la file après chaque décision, sans changer d'écran.
  await nombreAValider(page, 1);

  // Non : l'invitation est écartée, au clic aussi (après l'instant où la carte venue à la place de l'autre attend).
  await page.waitForTimeout(700);
  await detail.getByRole("button", { name: "Écarter" }).click();
  await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
  await expect(fenetre(page)).toHaveCount(0);
  await nombreAValider(page, 0);

  // Huit autres mails à Julie : un refusé, puis cinq « oui » un à un rendent l'envoi sûr, les deux derniers se valident en lot.
  await page.goto(`${APP}/clone`);
  for (let i = 0; i <= 7; i++) await outil(page, "envoyer_mail", { a: julie, sujet: `Point ${i}`, corps: `Bonjour Julie,\n\nVoici le point ${i}.\n\nBelle journée` });
  // La lecture de la barre, partie à l'arrivée, n'aboutit qu'après la première décision : elle ne ramène pas le nombre d'avant.
  let lacher = () => {};
  const tenue = new Promise<void>((suite) => (lacher = suite));
  await page.route(
    "**/api/clone/a-valider",
    async (route) => {
      const response = await route.fetch();
      await tenue;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const lectures: Request[] = [];
  page.on("request", (r) => lectureDeLaFile(r) && lectures.push(r));
  await page.goto(`${APP}/clone/a-valider`);
  await expect(file).toHaveCount(8);
  await nombreAValider(page, 0);
  await detail.getByRole("button", { name: "Écarter" }).click();
  await expect(file).toHaveCount(7);
  await nombreAValider(page, 7);
  lacher();
  await (await lectures[0].response())!.finished();
  for (let i = 0; i < 5; i++) {
    await expect(page.locator('[data-testid^="lot-"]')).toHaveCount(0);
    // La carte qui vient de prendre la place de la précédente attend un instant avant d'accepter un clic.
    await page.waitForTimeout(700);
    await nombreAValider(page, 7 - i);
    await detail.getByRole("button", { name: "Envoyer" }).click();
    await expect(file).toHaveCount(6 - i);
  }
  await nombreAValider(page, 2);
  // Une lecture à l'arrivée, puis une seule par décision, pour la barre et pour l'écran.
  expect(lectures).toHaveLength(1 + 6);
  const lot = page.getByTestId("lot-mails:envoyer");
  await expect(lot).toContainText("Mails à envoyer");
  // Le lot attend que chaque carte ait été montrée : la seconde n'a pas encore été ouverte.
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeDisabled();
  await file.nth(1).click();
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeEnabled();
  // Une correction en cours bloque le lot (elle ne serait pas envoyée), même quand une autre carte est regardée.
  await file.nth(0).click();
  await detail.getByRole("button", { name: "Modifier" }).click();
  const derniere = detail.getByRole("textbox");
  const avant = await derniere.inputValue();
  await derniere.fill(`${avant}\n`);
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeDisabled();
  await file.nth(1).click();
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeDisabled();
  await file.nth(0).click();
  await derniere.fill(avant);
  await expect(lot.getByRole("button", { name: "Tout valider (2)" })).toBeEnabled();
  // « Annuler » rend la lecture, et le lot reste libre.
  await detail.getByRole("button", { name: "Annuler" }).click();
  await expect(detail.getByRole("textbox")).toHaveCount(0);
  await capture(page, "c4-2-lot");
  // Sur un téléphone : le détail ouvert reste ouvert, à la place de la liste ; son retour ramène la liste.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detail).toBeVisible();
  await expect(file.nth(0)).toBeHidden();
  await detail.getByRole("button", { name: "À valider" }).click();
  await expect(detail).toBeHidden();
  await expect(file.nth(0)).toBeVisible();
  await expect(file.nth(0)).toBeFocused();
  await nombreAValider(page, 2);
  await capture(page, "c4-5-a-valider-telephone");
  await file.nth(0).click();
  await expect(detail).toBeVisible();
  await expect(detail).toBeFocused();
  await detail.getByRole("button", { name: "À valider" }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await lot.getByRole("button", { name: "Tout valider (2)" }).click();
  await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(lot).toHaveCount(0);
  await nombreAValider(page, 0);
  expect(lectures).toHaveLength(1 + 7);

  // Le journal : une ligne par tâche ; ouverte, chaque geste sous son étape, avec son résultat et ce qui est parti.
  await page.goto(`${APP}/clone`);
  await page.getByRole("navigation", { name: "Vos agents" }).getByRole("link", { name: "Journal" }).click();
  await expect(page).toHaveURL(`${APP}/clone/journal`);
  // Sans la tâche qui tourne : validé, le dernier mail la fait reprendre, et sa ligne « En cours » peut encore être là. Sa
  // ligne ne rejoint les autres qu'une fois la tâche finie et le Journal relu (toutes les 15 s tant qu'une tâche tourne).
  const lignes = page.locator('[data-testid^="journal-"]:not([data-testid="journal-en-cours"])');
  await expect(lignes).toHaveCount(10, { timeout: 60_000 });
  // Chaque demande de l'essai est une tâche d'une seule action. Fermée, une ligne ne dit son état que s'il n'est pas une
  // réussite ; ouverte, l'étape dit qui a décidé de l'action : toutes s'ouvrent.
  const fermees = lignes.locator('button[aria-expanded="false"]');
  while (await fermees.count()) await fermees.first().click();
  await expect(lignes.locator('button[aria-expanded="true"]')).toHaveCount(10);
  await expect(lignes.filter({ hasText: "Validé avec vos retouches" })).toHaveCount(1);
  await expect(lignes.filter({ hasText: "Écarté" })).toHaveCount(2);
  await expect(lignes.filter({ hasText: "Validé en lot" })).toHaveCount(2);
  const retouche = lignes.filter({ hasText: "Validé avec vos retouches" });
  await expect(retouche.getByText(/Parfait pour jeudi/)).toBeVisible();
  // La demande, que le titre de la ligne coupe, est dite en entier sous l'action.
  await expect(retouche).toContainText("Votre demande");
  // Écartés : à qui et quoi, jamais le texte.
  const invitation = lignes.filter({ hasText: "Créer « Point budget »" });
  await expect(invitation).toContainText("paul@cabinet-exemple.fr");
  const refuse = lignes.filter({ hasText: "Écarté" }).filter({ hasText: "Écrire à julie.martin@atelier-martin.fr" });
  await expect(refuse).toContainText("Point 0");
  // (la demande de l'essai contient le texte, d'où la cause : seul le texte envoyé est cherché, dans son paragraphe à lui ;
  // la ligne de confidentialité est un autre paragraphe)
  await expect(refuse.getByTestId("texte-parti")).toHaveCount(0);
  await expect(retouche.getByTestId("texte-parti")).toHaveCount(1);
  await capture(page, "c4-3-journal");

  // Sur un téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "c4-4-journal-telephone");
  expect(erreurs).toEqual([]);
});
