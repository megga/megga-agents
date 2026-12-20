import { expect, type Page, test } from "@playwright/test";

// L'onboarding du clone (onboarding K, pré-production du 20.12.2026) : votre métier, vos outils parmi tout le catalogue, votre
// clone (ou un avatar importé avec un prénom), ses limites, puis le portrait (la construction, le clone prêt). Chaque écran a
// son adresse ; les réponses sont gardées dans le navigateur à chaque geste : un rechargement reprend au même écran, le bouton
// Précédent du navigateur et une étape faite de la liste reviennent en arrière sans rien perdre. Sur ordinateur et sur
// téléphone. Le clone tourne en local (CLONE_DIR) : l'inscription y crée un vrai compte.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-premiers-pas-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-premiers-pas";
/** Une image PNG d'un point : l'avatar importé. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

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
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}

const titre = (page: Page) => page.getByRole("heading", { level: 1 });
const etapes = (page: Page) => page.getByRole("navigation", { name: "Étapes" });
const ici = (page: Page) => etapes(page).locator('[aria-current="step"]');
const PP = `${APP}/clone/premiers-pas`;

/** L'écran arrivé : son adresse, son étape dans la liste, le nom de l'onglet, et son titre qui a pris le focus. */
async function arrive(page: Page, adresse: string, etape: string, texte: string | RegExp) {
  await expect(page).toHaveURL(`${PP}/${adresse}`);
  await expect(ici(page)).toHaveText(etape);
  await expect(page).toHaveTitle(`${etape} | MEGGA`);
  await expect(titre(page)).toHaveText(texte);
  await expect(titre(page)).toBeFocused();
}

test("les écrans de l'onboarding, gardés d'un écran à l'autre", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));

  // L'inscription, sans fournisseur allumé : le repli directement, un seul écran (lot O2), puis le code, chacun à son adresse.
  await page.goto(`${APP}/clone/inscription`);
  await expect(page).toHaveURL(`${APP}/clone/inscription/email`);
  await expect(page.getByRole("heading", { name: "Créer mon compte" })).toBeVisible();
  await expect(ici(page)).toHaveText("Connexion");
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill("court");
  // La liste des pays est ouverte en arrivant ; choisir ne la ferme pas.
  await page.getByRole("option", { name: "France" }).click();
  await expect(page.getByRole("button", { name: /Pays/ })).toHaveAttribute("aria-expanded", "true");
  // Les deux accords (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  // Un mot de passe trop court : le champ en erreur, la phrase sous lui, reliée.
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const mdp = page.getByLabel("Mot de passe", { exact: true });
  await expect(mdp).toHaveAttribute("aria-invalid", "true");
  await expect(mdp).toHaveAccessibleDescription("Le mot de passe fait 8 caractères au moins.");
  await mdp.fill(MOT_DE_PASSE);
  await capture(page, "inscription-email");
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone/inscription/code`);
  await expect(titre(page)).toHaveText("Vérification");
  await expect(titre(page)).toBeFocused();
  await expect(ici(page)).toHaveText("Votre e-mail");
  // Précédent revient au formulaire, ses champs remplis ; Suivant revient au code.
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/inscription/email`);
  await expect(page.getByLabel("E-mail")).toHaveValue(COURRIEL);
  await expect(page.getByLabel("Votre prénom")).toHaveValue("Camille");
  await page.goForward();
  await expect(page).toHaveURL(`${APP}/clone/inscription/code`);
  // « Changer d'adresse » revient au formulaire par l'entrée d'avant ; la même adresse rouvre le code, sans renvoi.
  await page.getByRole("button", { name: "Changer d'adresse" }).click();
  await expect(page).toHaveURL(`${APP}/clone/inscription/email`);
  await expect(page.getByLabel("E-mail")).toHaveValue(COURRIEL);
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone/inscription/code`);
  await expect(page.getByText("Code envoyé à")).toBeVisible();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await capture(page, "inscription-code");
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(/\/clone\/securite\/premiere/);
  // Le compte créé, Précédent ne rouvre plus le formulaire : la page repart plus loin, jamais sur « Presque fini ».
  await page.goBack();
  await expect(page).not.toHaveURL(/\/clone\/inscription/);
  await expect(page.getByRole("heading", { name: "Presque fini" })).toHaveCount(0);
  await page.goto(`${APP}/clone/securite/premiere`);
  await page.getByRole("button", { name: "Passer" }).click();
  // Le logiciel mène d'abord à l'onboarding, tant qu'il n'est pas fini : son premier écran.
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  // Le repli : la liste du compte par e-mail ; les deux premières étapes, faites, ne mènent plus nulle part.
  await expect(etapes(page).getByRole("listitem")).toHaveText([/Connexion/, /Votre e-mail/, /Votre métier/, /Vos outils/, /Votre clone/, /Ses limites/, /Portrait/, /Abonnement/]);
  await expect(etapes(page).getByRole("button")).toHaveCount(0);

  // Votre métier, gardé à chaque lettre : un rechargement reprend au même écran, et l'adresse seule aussi.
  await page.getByLabel("Votre travail").fill("Graphiste indépendante à Lausanne.");
  await capture(page, "premiers-pas-metier");
  await page.reload();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await page.getByRole("button", { name: "Continuer" }).click();

  // Vos outils : tout le catalogue, une recherche, des familles ; les quatre outils de la toile cochés d'avance.
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await expect(page.getByText(/^4\s+choisis$/)).toBeVisible();
  for (const nom of ["Gmail", "Google Calendar", "Notion", "Stripe"]) await expect(page.getByRole("button", { name: nom, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("radio", { name: "Pour vous" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByPlaceholder(/Chercher parmi 1\u00a0739 intégrations/)).toBeVisible();
  await page.getByLabel("Chercher une intégration").fill("quick books");
  await expect(page.getByRole("button", { name: "QuickBooks", exact: true })).toBeVisible();
  await page.getByLabel("Chercher une intégration").fill("gmail");
  await page.getByRole("button", { name: "Gmail", exact: true }).click();
  await page.getByLabel("Chercher une intégration").fill("google calendar");
  await page.getByRole("button", { name: "Google Calendar", exact: true }).click();
  await page.getByLabel("Chercher une intégration").fill("zzzz introuvable");
  await expect(page.getByText("Aucune intégration à ce nom.")).toBeVisible();
  await page.getByRole("radio", { name: "Compta" }).click();
  await expect(page.getByLabel("Chercher une intégration")).toHaveValue("");
  // La grille au clavier : un seul arrêt de Tab (la première tuile), les flèches pour circuler.
  await expect(page.getByRole("button", { name: "Stripe", exact: true })).toHaveAttribute("tabindex", "0");
  await page.getByRole("button", { name: "Stripe", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: "QuickBooks", exact: true })).toBeFocused();
  await expect(page.getByText(/^2\s+choisis$/)).toBeVisible();
  await capture(page, "premiers-pas-outils");

  // Une étape faite de la liste mène à son écran, ses réponses gardées ; Précédent revient à l'écran d'où l'on venait.
  await etapes(page).getByRole("button", { name: /Votre métier/ }).click();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await page.goBack();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await expect(page.getByText(/^2\s+choisis$/)).toBeVisible();
  await page.goBack();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await page.goForward();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await page.getByRole("button", { name: "Continuer" }).click();

  // Votre clone : Nilo coché d'avance, les flèches passent d'un visage à l'autre.
  await arrive(page, "clone", "Votre clone", "Camille, choisissez votre clone");
  await expect(page.getByRole("radio", { name: "Nilo" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Nilo" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Mimo" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Mimo" })).toBeFocused();
  await page.getByRole("radio", { name: "Zephi" }).click();
  await capture(page, "premiers-pas-clone");

  // L'avatar, sous « Votre clone » : un fichier qui n'est pas une image est refusé ; « Continuer » attend l'image et son prénom.
  await page.getByRole("button", { name: "Importer un avatar" }).click();
  await arrive(page, "clone/avatar", "Votre clone", "Votre avatar");
  // Revenu plus tard, à l'adresse seule : on reprend où l'on était.
  await page.goto(PP);
  await arrive(page, "clone/avatar", "Votre clone", "Votre avatar");
  await expect(page.getByRole("button", { name: "Continuer" })).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("bonjour") });
  await expect(page.locator("main").getByRole("alert")).toHaveText("Format non pris en charge");
  await page.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("button", { name: "Changer d'image" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuer" })).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Son prénom").fill("Lou");
  await capture(page, "premiers-pas-avatar");
  // Revenir au choix (Précédent, deux fois : la reprise par l'adresse seule a ajouté une entrée à l'historique) : la mascotte
  // reste celle d'avant, rien de l'avatar n'est pris tant qu'on n'a pas continué.
  await page.goBack();
  await expect(page).toHaveURL(`${PP}/clone/avatar`);
  await page.goBack();
  await arrive(page, "clone", "Votre clone", "Camille, choisissez votre clone");
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Continuer" }).click();

  // Ses limites : les trois limites sûres cochées d'avance, et « Créer mon clone ».
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  for (const l of ["Envoyer un message", "Payer", "Supprimer"]) await expect(page.getByRole("button", { name: l })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Accepter un rendez-vous" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Répondre le week-end" }).click();
  await page.getByLabel("Autre règle").fill("Jamais après 20 heures");
  await expect(page.getByRole("button", { name: "Créer mon clone" })).toBeVisible();
  await capture(page, "premiers-pas-limites");
  // Sur téléphone : la liste des étapes reste pour les lecteurs d'écran, sans bouton ; Précédent garde son rôle.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(etapes(page).getByRole("button")).toHaveCount(0);
  await expect(ici(page)).toHaveText("Ses limites");
  await capture(page, "premiers-pas-limites-tel");
  await page.goBack();
  await capture(page, "premiers-pas-clone-tel");
  await page.goForward();
  // Un écran bas (720 × 450 : zoom, téléphone couché) : la page défile, le titre ne sort pas par le haut, la carte et son
  // bouton restent atteignables ; la liste, masquée sous 960 px, n'est recouverte par rien.
  await page.setViewportSize({ width: 720, height: 450 });
  await expect(etapes(page).getByRole("button")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect((await titre(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  const creer = page.getByRole("button", { name: "Créer mon clone" });
  await creer.scrollIntoViewIfNeeded();
  await expect(creer).toBeInViewport();
  await capture(page, "premiers-pas-limites-720x450");
  // 1280 × 600 : la liste et la colonne côte à côte, sans se recouvrir ; le titre entier, le bouton dans l'écran.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const liste = (await etapes(page).locator("ol").boundingBox())!;
  const carte = (await page.locator(".ob-carte").boundingBox())!;
  expect(liste.x + liste.width).toBeLessThanOrEqual(carte.x);
  expect((await titre(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect(creer).toBeInViewport();
  await capture(page, "premiers-pas-limites-1280x600");
  await page.setViewportSize({ width: 1440, height: 900 });
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);

  // Les réponses, telles que le navigateur les garde pour « Créer mon clone » (version 2, l'écran nommé).
  const lire = () =>
    page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        if (k.startsWith("megga-premiers-pas:")) return JSON.parse(localStorage.getItem(k)!);
      }
      return null;
    });
  expect(await lire()).toEqual({
    version: 2,
    etape: "limites",
    le: expect.any(Number),
    clone: { mascotte: "Zephi" },
    nomAvatar: "",
    travail: "Graphiste indépendante à Lausanne.",
    corvees: [],
    corveeAutre: "",
    outils: ["notion", "stripe"],
    longueur: "courts",
    adresse: "selon",
    exemple: null,
    regles: ["envoyer_message", "payer", "supprimer", "repondre_week_end"],
    regleAutre: "Jamais après 20 heures",
    passees: [],
    envoye: false,
  });
  // Le portrait : le clone se construit. Les réponses partent vraiment à la porte (routes du contrat écrit pour Thomas, 30.11.2026) ; les
  // étapes de la construction, son échec et sa reprise sont joués ici, du côté du navigateur, pour les voir tous.
  const envoyees: unknown[] = [];
  const statutsPorte: number[] = [];
  let lectures = 0;
  let repris = false;
  const fait = (cle: string, x = {}) => ({ cle, etat: "fait", ...x });
  // « Vos réponses » comme la console le rend : la porte compte 6 − passées sur 6 (passées : 3 et 5, plus posées, et 6, passée
  // ici) ; la console retire du total les deux questions plus posées.
  const vosReponses = { nombre: 6 - 3, sur: 6 - 2 };
  const etat = () => {
    lectures++;
    // La forme que la console rend au navigateur (api/clone/premiers-pas : la construction relue, avec son échec).
    if (!repris && lectures < 3) return { etapes: [fait("reponses", vosReponses), { cle: "outils", etat: "en_cours", nombre: 1, sur: 2 }, { cle: "missions", etat: "attente" }], finie: false, echec: false };
    if (!repris) return { etapes: [fait("reponses", vosReponses), { cle: "outils", etat: "echec" }, { cle: "missions", etat: "attente" }], finie: false, echec: true };
    return { etapes: [fait("reponses", vosReponses), fait("outils", { nombre: 2 }), fait("missions")], finie: true, echec: false };
  };
  const missions = [
    { id: 11, description: "Préparer et envoyer les devis demandés", avecAccord: true },
    { id: 12, description: "Préparer mes notes de frais", avecAccord: false },
  ];
  await page.route("**/api/clone/premiers-pas", async (route) => {
    if (route.request().method() === "POST") {
      envoyees.push(route.request().postDataJSON());
      // Les deux premiers envois, refusés par le clone (un secret dans le texte du métier) ; le troisième part vraiment à la porte.
      if (envoyees.length <= 2) return route.fulfill({ status: 400, json: { erreur: "Jamais de mot de passe ni de code.", etape: "metier" } });
      // Vérifié plus bas : une attente ici bloquerait la requête au lieu d'échouer.
      statutsPorte.push((await route.fetch()).status());
    }
    await route.fulfill({ json: { termine: false, construction: etat(), missions } });
  });
  await page.route("**/api/clone/premiers-pas/reprendre", async (route) => {
    repris = true;
    await route.fulfill({ json: { ok: true } });
  });
  const retirees: unknown[] = [];
  await page.route("**/api/clone/portrait", async (route) => {
    retirees.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  let termine = false;
  await page.route("**/api/clone/premiers-pas/terminer", async (route) => {
    termine = true;
    await route.continue();
  });

  // Un refus du clone se dit au portrait, et « Retour » ramène à l'écran en cause.
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${PP}/portrait`);
  await expect(ici(page)).toHaveText("Portrait");
  await expect(page.locator("main").getByRole("alert")).toHaveText("Jamais de mot de passe ni de code.");
  // Une question passée se lit « passée », un tiret à la place de la coche ; une question répondue, « fait ».
  await expect(etapes(page).getByRole("listitem").filter({ hasText: "Ses limites" })).toHaveText(/Ses limites\s+passée/);
  await expect(etapes(page).getByRole("listitem").filter({ hasText: "Votre métier" })).toHaveText(/Votre métier\s+fait/);
  await capture(page, "premiers-pas-portrait-refus");
  // Précédent puis Suivant : l'écran gardé est la question en cause ; la construction ne se rouvre pas, rien ne repart.
  await page.goBack();
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await page.goForward();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  expect(envoyees).toHaveLength(1);
  // Le deuxième refus : « Retour » ramène à l'écran en cause.
  await page.goto(`${PP}/limites`);
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Jamais de mot de passe ni de code.");
  expect(envoyees).toHaveLength(2);
  await page.getByRole("button", { name: "Retour" }).click();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  // Les écrans d'après se reprennent, leurs réponses gardées.
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await page.getByRole("button", { name: "Continuer" }).click();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await page.getByRole("button", { name: "Continuer" }).click();
  await arrive(page, "clone", "Votre clone", "Camille, choisissez votre clone");
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Continuer" }).click();

  // « Passer » les limites garde les limites sûres, sans fenêtre, et le clone se construit.
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${PP}/portrait`);
  await expect(titre(page)).toHaveText("Zephi se construit");
  await expect(page.getByRole("listitem").filter({ hasText: "Vos réponses" })).toContainText("3 sur 4");
  // Les réponses parties : les étapes faites ne mènent plus nulle part.
  await expect(etapes(page).getByRole("button")).toHaveCount(0);
  await capture(page, "premiers-pas-portrait");
  // L'échec se dit sur sa ligne ; « Réessayer » reprend.
  await expect(page.getByRole("listitem").filter({ hasText: "Ses outils" })).toContainText("Échec");
  await expect(page.getByText("Ses compétences")).toHaveCount(0);
  await capture(page, "premiers-pas-portrait-echec");
  await page.getByRole("button", { name: "Réessayer" }).click();
  // Les réponses sont parties une fois après les refus, telles que le navigateur les donne à la console : les corvées et
  // l'écriture, qui ne sont plus posées, passées.
  expect(envoyees).toHaveLength(3);
  expect(envoyees[2]).toMatchObject({ reponses: { clone: { mascotte: "Zephi" }, regles: ["envoyer_message", "payer", "supprimer"], regleAutre: "Jamais après 20 heures", passees: [3, 5, 6] } });

  // Votre clone est prêt, à la même adresse : les missions écrites par le clone, « Avec votre accord », les outils, « Entrer ».
  await expect(titre(page)).toHaveText("Camille, voici Zephi, votre clone", { timeout: 10_000 });
  await expect(page).toHaveURL(`${PP}/portrait`);
  await expect(page.getByText("Avec votre accord")).toBeVisible();
  await expect(page.getByRole("img", { name: "Notion" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Stripe" })).toBeVisible();
  await capture(page, "premiers-pas-pret");
  // Les réponses parties, Précédent ne rouvre plus les questions, ni l'adresse d'un écran d'avant.
  await page.goBack();
  await expect(titre(page)).not.toHaveText(/Que ne doit-il jamais faire seul/);
  await page.goto(`${PP}/outils`);
  await expect(titre(page)).toHaveText("Camille, voici Zephi, votre clone");
  await expect(page).toHaveURL(`${PP}/portrait`);
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "premiers-pas-pret-tel");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Retirer « Préparer mes notes de frais »" }).click();
  await expect(page.getByText("Préparer mes notes de frais")).toHaveCount(0);
  expect(retirees).toEqual([{ genre: "mission", id: 12, supprimer: true }]);
  // Les réponses sont vraiment parties ; « Entrer » attend la vraie construction finie (la porte refuse la fin avant).
  expect(statutsPorte).toEqual([200]);
  await expect
    .poll(async () => ((await (await page.request.get(`${APP}/api/clone/premiers-pas`)).json()) as { construction?: { finie?: boolean } }).construction?.finie, { timeout: 120_000 })
    .toBe(true);
  await page.getByRole("button", { name: "Entrer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  expect(termine).toBe(true);
  // Les réponses ont servi : le navigateur n'en garde rien.
  expect(await lire()).toBeNull();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await expect(page.getByRole("textbox", { name: "Votre message" })).toBeVisible();
  // L'onboarding fini ne se rouvre plus : son adresse mène au logiciel.
  await page.goto(`${PP}/clone/avatar`);
  await expect(page).toHaveURL(`${APP}/clone`);

  expect(erreurs).toEqual([]);
});
