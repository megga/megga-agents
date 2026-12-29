import { expect, test, type Page } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// La Marketplace : « Pour vous » d'après le métier dit à l'onboarding, et l'historique du navigateur. Une famille et une fiche ont
// chacune leur adresse et leur pas en arrière ; fermée, la fiche laisse la liste comme elle était.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.155" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-marketplace-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-marketplace";
const TRAVAIL = "Je tiens un restaurant à Lyon.";
const M = `${APP}/clone/marketplace`;
const FISCALISTE = "finance-tax-strategist";
const PROPOSITIONS = "sales-proposal-strategist";

/** Le dernier code reçu par e-mail, dans la boîte du faux courriel. */
async function codeRecu(): Promise<string> {
  let code = "";
  await expect
    .poll(async () => {
      const { texte } = (await (await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`)).json()) as { texte: string | null };
      return (code = texte?.match(/\d{6}/)?.[0] ?? "");
    })
    .not.toBe("");
  return code;
}

async function ouvrirLeCompte(page: Page) {
  await page.goto(`${APP}/clone/inscription`);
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
  await passerPremiersPas(page, APP, TRAVAIL);
}

test("la Marketplace : « Pour vous », les familles et les fiches dans l'historique, un ajout", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));

  const fiche = page.getByRole("dialog");
  const puces = page.getByRole("group", { name: "Domaines" });
  const pourVous = page.getByRole("region", { name: "Pour vous" });
  const ligne = (nom: string) => page.getByRole("button", { name: `Voir la fiche : ${nom}`, exact: true });
  const toutVoir = (famille: string) => page.getByRole("button", { name: `Tout voir ${famille}`, exact: true });
  /** La hauteur où en est la liste. */
  const hauteur = () =>
    page
      .locator("[data-voir]")
      .first()
      .evaluate((x) => {
        let e = x.parentElement;
        while (e && getComputedStyle(e).overflowY !== "auto") e = e.parentElement;
        return e?.scrollTop;
      });

  await ouvrirLeCompte(page);

  await test.step("« Pour vous » suit le métier dit à l'onboarding ; la phrase écrite ne va pas au navigateur", async () => {
    await page.goto(M);
    await expect(pourVous.locator("b")).toHaveText(["Accueil des clients", "Approvisionnement", "Instagram"]);
    const recu = await (await page.request.get(M)).text();
    expect(recu).toContain("Approvisionnement");
    expect(recu).not.toContain("Je tiens un restaurant");
  });

  await test.step("« Tout voir », puis Précédent : le rayon quitté, et son bouton", async () => {
    await toutVoir("Finance et gestion").click();
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await expect(puces.getByRole("button", { name: "Finance et gestion" })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(M);
    await expect(toutVoir("Finance et gestion")).toBeFocused();
    await expect(puces).toHaveCount(0);
  });

  await test.step("une fiche au clavier : son adresse, puis Échap", async () => {
    await ligne("Fiscaliste").focus();
    await page.keyboard.press("Enter");
    await expect(fiche.getByRole("heading", { name: "Fiscaliste" })).toBeVisible();
    await expect(page).toHaveURL(`${M}?fiche=${FISCALISTE}`);
    await page.keyboard.press("Escape");
    await expect(fiche).toHaveCount(0);
    await expect(page).toHaveURL(M);
    await expect(ligne("Fiscaliste")).toBeFocused();
  });

  await test.step("dans une famille, Précédent rend la liste où elle en était, Suivant rouvre la fiche", async () => {
    const adresse = `${M}?famille=finance-gestion&fiche=testing-workflow-optimizer`;
    await toutVoir("Finance et gestion").click();
    const f = ligne("Optimiseur de processus");
    await f.click();
    await expect(fiche).toBeVisible();
    await expect(page).toHaveURL(adresse);
    const ici = await hauteur();
    expect(ici).toBeGreaterThan(0);
    await page.goBack();
    await expect(fiche).toHaveCount(0);
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await expect(f).toBeFocused();
    expect(await hauteur()).toBe(ici);
    await page.goForward();
    await expect(fiche.getByRole("heading", { name: "Optimiseur de processus" })).toBeVisible();
    await expect(page).toHaveURL(adresse);
    // La croix revient à la liste ; un pas de plus, à « Tous ».
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await page.goBack();
    await expect(page).toHaveURL(M);
    await expect(pourVous).toBeVisible();
  });

  /** La même fiche, par la recherche du logiciel. */
  const chercherFiscaliste = async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("Fiscaliste");
    await page.getByRole("option", { name: "Fiscaliste" }).first().click();
    await expect(fiche.getByRole("heading", { name: "Fiscaliste" })).toBeVisible();
  };

  await test.step("trouvée par la recherche du logiciel, la fiche se ferme sur la liste où elle en était", async () => {
    await toutVoir("Finance et gestion").click();
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await ligne("Optimiseur de processus").scrollIntoViewIfNeeded();
    const ici = await hauteur();
    expect(ici).toBeGreaterThan(0);
    await chercherFiscaliste();
    await expect(page).toHaveURL(`${M}?famille=finance-gestion&fiche=${FISCALISTE}`);
    await fiche.getByRole("button", { name: "Fermer" }).click();
    await expect(fiche).toHaveCount(0);
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await expect(puces.getByRole("button", { name: "Finance et gestion" })).toHaveAttribute("aria-pressed", "true");
    expect(await hauteur()).toBe(ici);
    await page.goBack();
    await expect(page).toHaveURL(M);
  });

  await test.step("depuis un autre écran, elle s'ouvre sur la Marketplace, et Précédent y ramène", async () => {
    await page.goto(`${APP}/clone/journal`);
    await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
    await chercherFiscaliste();
    await expect(page).toHaveURL(`${M}?fiche=${FISCALISTE}`);
    await page.keyboard.press("Escape");
    await expect(fiche).toHaveCount(0);
    await expect(page).toHaveURL(M);
    await expect(pourVous).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(`${APP}/clone/journal`);
    await page.goto(M);
  });

  await test.step("ouverte par son adresse, la fiche se ferme sans quitter la Marketplace", async () => {
    await page.goto(`${M}?famille=finance-gestion&fiche=${FISCALISTE}`);
    await expect(fiche.getByRole("heading", { name: "Fiscaliste" })).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(fiche).toHaveCount(0);
    await expect(page).toHaveURL(`${M}?famille=finance-gestion`);
    await expect(puces).toBeVisible();
    // La liste a pris sa place : Précédent mène à l'écran d'avant.
    await page.goBack();
    await expect(page).toHaveURL(M);
    await page.goto(`${M}?fiche=inconnue`);
    await expect(pourVous).toBeVisible();
    await expect(fiche).toHaveCount(0);
  });

  await test.step("un ajout : un seul envoi, « Ouvrir », et Précédent ramène à la fiche", async () => {
    let envois = 0;
    page.on("request", (r) => void (r.method() === "POST" && r.url().endsWith("/api/clone/agents") && envois++));
    await page.goto(M);
    await ligne("Fiscaliste").click();
    await fiche.getByRole("button", { name: "Ajouter Fiscaliste" }).click();
    await page.getByRole("dialog", { name: "Ajouter fiscaliste à vos agents\u00A0?" }).getByRole("button", { name: "Ajouter", exact: true }).dblclick();
    const ouvrir = fiche.getByRole("link", { name: "Ouvrir Fiscaliste" });
    await expect(ouvrir).toBeFocused();
    await expect(fiche.getByRole("button", { name: "Ajouter Fiscaliste" })).toHaveCount(0);
    expect(envois).toBe(1);
    await ouvrir.click();
    await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
    await expect(fiche).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(`${M}?fiche=${FISCALISTE}`);
    await expect(ouvrir).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(M);
    await expect(ligne("Fiscaliste")).toBeFocused();
  });

  await test.step("au téléphone, la barre du bas referme la feuille et mène à son écran", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ligne("Bras droit").click();
    await expect(fiche.getByRole("heading", { name: "Bras droit" })).toBeVisible();
    // Sous la feuille, la barre se touche encore ; Base UI la cache aux lecteurs d'écran, d'où includeHidden.
    await page.getByRole("link", { name: "Journal", includeHidden: true }).last().click();
    await expect(page).toHaveURL(`${APP}/clone/journal`);
    await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
    await expect(fiche).toHaveCount(0);
    await page.goBack();
    await expect(fiche.getByRole("heading", { name: "Bras droit" })).toBeVisible();
  });

  await test.step("au téléphone, un long nom tient sur une ligne, dans la fiche et dans la question", async () => {
    await page.goto(`${M}?fiche=${PROPOSITIONS}`);
    await expect(fiche.getByRole("heading", { name: "Propositions commerciales" })).toHaveCSS("height", "26px");
    await fiche.getByRole("button", { name: "Ajouter Propositions commerciales" }).click();
    const question = page.getByRole("dialog", { name: "Ajouter propositions commerciales à vos agents\u00A0?" });
    await expect(question.getByText("propositions commerciales", { exact: true })).toHaveCSS("height", "28px");
  });

  expect(erreurs).toEqual([]);
});
