import { expect, type Page, type Request, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { passerPremiersPas } from "./premiers-pas";

// Revenir sur À valider sans recharger la page, par la barre ou par le bouton Précédent : Next a gardé l'écran, et la liste
// montre ce que le clone a préparé entre-temps, comme le nombre de la barre. Une seule lecture sert aux deux. Ce que le
// titulaire avait commencé est encore là : la carte choisie, une correction, une préparation de brouillons.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.156" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-retour-valider-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-retour";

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

/** Le clone prépare un mail à cette personne (le faux modèle appelle l'outil demandé) ; la réponse arrivée, « Envoyer » revient. */
async function preparer(page: Page, nom: string) {
  const mail = { a: `${nom}@exemple.fr`, sujet: "Le point", corps: `Bonjour,\n\nLe point pour ${nom}.\n\nBelle journée` };
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(`OUTIL envoyer_mail ${JSON.stringify(mail)}`);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

/** La prochaine lecture de la file, faite aussitôt et rendue à la page quand l'essai la lâche. */
async function retenir(page: Page) {
  const etape = () => {
    let passer = () => {};
    return { passee: new Promise<void>((suite) => (passer = suite)), passer: () => passer() };
  };
  const [faite, lachee, rendue] = [etape(), etape(), etape()];
  let prise = false;
  await page.route("**/api/clone/a-valider", async (route) => {
    if (prise || route.request().method() !== "GET") return route.fallback();
    prise = true;
    const response = await route.fetch();
    faite.passer();
    await lachee.passee;
    await route.fulfill({ response });
    rendue.passer();
  });
  return {
    faite: faite.passee,
    lacher: async () => {
      lachee.passer();
      await rendue.passee;
      // Le temps que la page la reçoive (et que la carte venue à la place d'une autre accepte un clic).
      await page.waitForTimeout(700);
    },
  };
}

test("À valider : la liste est à jour au retour sur l'écran", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await page.goto(`${APP}/clone/inscription`);
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");

  const barre = page.getByRole("navigation", { name: "Vos agents" });
  const aValider = barre.getByRole("link", { name: "À valider" });
  const deLaFile = (r: Request) => r.method() === "GET" && new URL(r.url()).pathname === "/api/clone/a-valider";
  /** Retour à la conversation, sa lecture de la file finie : la suivante est celle de l'écran d'après. */
  const conversation = async () => {
    const lue = page.waitForResponse((r) => deLaFile(r.request()));
    await barre.getByRole("link", { name: /Votre clone/ }).click();
    await expect(page).toHaveURL(`${APP}/clone`);
    await lue;
  };
  // Les écrans gardés par Next restent dans la page, cachés : seul ce qui se voit compte.
  const file = page.locator('[data-testid^="ligne-"]').filter({ visible: true });
  const detail = page.locator('[data-testid^="carte-"]').filter({ visible: true });
  const texte = detail.getByRole("textbox", { name: "Le texte" });
  /** La liste, ligne à ligne. */
  const voirListe = (...noms: string[]) => expect(file).toHaveText(noms.map((n) => new RegExp(`^Écrire à ${n}@exemple\\.fr`)));
  /** La liste, et le nombre de la barre. */
  const voir = async (...noms: string[]) => {
    await voirListe(...noms);
    await expect(aValider).toHaveText(`À valider${noms.length}`);
  };
  const lectures: Request[] = [];
  page.on("request", (r) => deLaFile(r) && lectures.push(r));

  // Une première visite, la file vide ; puis une carte préparée : au retour par la barre, elle est dans la liste, choisie.
  await page.goto(`${APP}/clone`);
  await aValider.click();
  await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
  // Le premier service (simulé : aucune boîte mail n'est connectée) : un brouillon se corrige, une seconde préparation court.
  let finir = () => {};
  let longue: Promise<void> | null = null;
  await page.route("**/api/clone/brouillons", async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: [{ id: 1, de: "paul@exemple.fr", sujet: "Le devis", texte: "Bonjour Paul", etat: "propose", lien: null }] });
    await longue;
    return route.fulfill({ json: { prepares: 1 } });
  });
  const premierService = page.getByTestId("preparer").getByRole("button");
  await premierService.click();
  const brouillon = page.getByTestId("brouillon-1").getByRole("textbox");
  await brouillon.fill("Bonjour Paul, voici le devis.");
  longue = new Promise((suite) => (finir = suite));
  await premierService.click();
  await expect(premierService).toHaveText("Préparation en cours");
  await conversation();
  await preparer(page, "alice");
  await aValider.click();
  await voir("alice");
  await expect(detail).toContainText("Le point pour alice.");
  // La liste venue, le brouillon garde sa correction, et la préparation son bouton éteint jusqu'à sa fin.
  await expect(brouillon).toHaveValue("Bonjour Paul, voici le devis.");
  await expect(premierService).toHaveText("Préparation en cours");
  finir();
  await expect(premierService).toHaveText("Préparer");

  // Le bouton Précédent, où Next ne relit pas la page.
  await conversation();
  await preparer(page, "bruno");
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/a-valider`);
  await voir("alice", "bruno");

  // La carte choisie et sa correction en cours restent là ; une seule lecture par écran, pour la barre et pour la liste.
  await file.nth(1).click();
  await detail.getByRole("button", { name: "Modifier" }).click();
  await texte.fill("Bonjour Bruno");
  const avant = lectures.length;
  await conversation();
  await preparer(page, "chloe");
  await aValider.click();
  await voir("alice", "bruno", "chloe");
  await expect(file.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(texte).toHaveValue("Bonjour Bruno");
  expect(lectures).toHaveLength(avant + 2);

  // La lecture du retour, rendue après une décision : elle ne ramène pas la carte écartée.
  await conversation();
  const retour = await retenir(page);
  await aValider.click();
  await retour.faite;
  await detail.getByRole("button", { name: "Annuler" }).click();
  await detail.getByRole("button", { name: "Écarter" }).click();
  await voir("alice", "chloe");
  await retour.lacher();
  await voir("alice", "chloe");

  // La relecture d'une décision, rendue après celle du retour : elle ne retire pas la carte préparée depuis.
  const decision = await retenir(page);
  await detail.getByRole("button", { name: "Écarter" }).click();
  await decision.faite;
  await conversation();
  await preparer(page, "denis");
  await aValider.click();
  await voir("alice", "denis");
  await decision.lacher();
  await voir("alice", "denis");

  // Une première visite : la lecture de l'écran d'avant, rendue après la page, ne retire pas la carte préparée depuis.
  const ancienne = await retenir(page);
  await page.goto(`${APP}/clone`);
  await ancienne.faite;
  await preparer(page, "emma");
  const arrivee = await retenir(page);
  await aValider.click();
  await arrivee.faite;
  await voirListe("alice", "denis", "emma");
  await ancienne.lacher();
  await voirListe("alice", "denis", "emma");
  await arrivee.lacher();
  await voir("alice", "denis", "emma");
  expect(erreurs).toEqual([]);
});
