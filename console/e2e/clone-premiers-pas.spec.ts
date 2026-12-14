import { expect, type Page, test } from "@playwright/test";

// L'onboarding du clone (lot 6 de l'audit), les six questions : choisir son clone (ou importer un avatar avec un prénom), son
// travail, ses corvées, ses outils parmi tout le catalogue, sa façon d'écrire, ses règles. Les réponses sont gardées dans le navigateur à chaque geste : un rechargement reprend à la même
// question, la flèche de la carte et le bouton Précédent du navigateur reviennent en arrière sans rien perdre. Sur ordinateur
// et sur téléphone. Le clone tourne en local (CLONE_DIR) : l'inscription y crée un vrai compte.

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
const barre = (page: Page) => page.getByRole("progressbar");

test("les six questions, gardées d'un écran à l'autre", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));

  // L'inscription, sans fenêtre « Créer votre clone ? » : « Créer mon compte » (toile v272).
  await page.goto(`${APP}/clone/inscription`);
  await expect(page.getByRole("heading", { name: "Créer mon compte" })).toBeVisible();
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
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
  // Le logiciel mène d'abord à l'onboarding, tant qu'il n'est pas fini.
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1`);

  // 1. Choisir son clone : Nilo coché d'avance, les flèches passent d'un visage à l'autre.
  await page.goto(`${APP}/clone/premiers-pas`);
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1`);
  await expect(titre(page)).toHaveText("Camille, choisissez votre clone");
  await expect(barre(page)).toHaveAccessibleName("Question 1 sur 6");
  await expect(page.getByRole("radio", { name: "Nilo" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Nilo" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Mimo" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Mimo" })).toBeFocused();
  await page.getByRole("radio", { name: "Zephi" }).click();
  await capture(page, "premiers-pas-1");

  // 1 bis. L'avatar : un fichier qui n'est pas une image est refusé ; « Continuer » attend l'image et son prénom.
  await page.getByRole("button", { name: "Importer un avatar" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1b`);
  // Revenu plus tard, sans adresse d'écran : on reprend où l'on était (toile : « etape » 1b).
  await page.goto(`${APP}/clone/premiers-pas`);
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1b`);
  await expect(titre(page)).toHaveText("Votre avatar");
  await expect(page.getByRole("button", { name: "Continuer" })).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("bonjour") });
  await expect(page.locator("main").getByRole("alert")).toHaveText("Format non pris en charge");
  await page.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("button", { name: "Changer d'image" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuer" })).toBeDisabled();
  await page.getByPlaceholder("Son prénom").fill("Lou");
  await capture(page, "premiers-pas-1b");
  // Une autre image refusée : celle d'avant reste, le refus se dit.
  await page.locator('input[type="file"]').setInputFiles({ name: "note.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await expect(page.locator("main").getByRole("alert")).toHaveText("Format non pris en charge");
  await expect(page.getByRole("img", { name: "Votre avatar" })).toBeVisible();
  // Revenir au choix : la mascotte reste celle d'avant, rien de l'avatar n'est pris tant qu'on n'a pas continué.
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Continuer" }).click();

  // 2. Le travail, gardé à chaque lettre : un rechargement reprend à la même question.
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=2`);
  await expect(titre(page)).toHaveText(/Que faites-vous dans la vie/);
  await expect(barre(page)).toHaveAccessibleName("Question 2 sur 6");
  await expect(titre(page)).toBeFocused();
  await page.getByLabel("Votre travail").fill("Graphiste indépendante à Lausanne.");
  await capture(page, "premiers-pas-2");
  await page.goto(`${APP}/clone/premiers-pas`);
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=2`);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");

  // La flèche revient en arrière comme Précédent du navigateur, sans ajouter d'écran à l'historique.
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=3`);
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=2`);
  await page.goForward();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=3`);
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=2`);
  // Repris à la question 2 (rien avant elle dans l'historique) : la flèche la remplace par le choix du clone.
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=1`);
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=2`);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await page.getByRole("button", { name: "Continuer" }).click();

  // 3. Les corvées : rien de coché d'avance ; une puce se choisit, autre chose s'écrit.
  await expect(titre(page)).toHaveText(/Qu'aimeriez-vous ne plus faire/);
  await expect(page.getByRole("button", { pressed: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Envoyer les devis" }).click();
  await expect(page.getByRole("button", { name: "Envoyer les devis" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Autre chose").fill("Préparer mes notes de frais");
  await capture(page, "premiers-pas-3");

  // Sur téléphone : la même question, la carte à la largeur de l'écran.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Envoyer les devis" })).toHaveAttribute("aria-pressed", "true");
  await capture(page, "premiers-pas-3-tel");
  await page.getByRole("button", { name: "Retour" }).click();
  await capture(page, "premiers-pas-2-tel");
  await page.goForward();
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByRole("button", { name: "Continuer" }).click();

  // 4. Les outils : tout le catalogue, une recherche, des familles ; « Pour vous » part des corvées (les devis : QuickBooks) ;
  // les quatre outils de la toile cochés d'avance.
  await expect(titre(page)).toHaveText(/Quels outils utilisez-vous/);
  await expect(page.getByText(/^4\s+choisis$/)).toBeVisible();
  for (const nom of ["Gmail", "Google Calendar", "Notion", "Stripe"]) await expect(page.getByRole("button", { name: nom, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(barre(page)).toHaveAccessibleName("Question 4 sur 6");
  await expect(page.getByRole("radio", { name: "Pour vous" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "QuickBooks" })).toBeVisible();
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
  await expect(page.getByRole("button", { name: "QuickBooks", exact: true })).toHaveAttribute("tabindex", "-1");
  await page.getByRole("button", { name: "Stripe", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: "QuickBooks", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "QuickBooks", exact: true })).toHaveAttribute("tabindex", "0");
  await expect(page.getByText(/^2\s+choisis$/)).toBeVisible();
  await capture(page, "premiers-pas-4");
  await page.getByRole("button", { name: "Continuer" }).click();

  // 5. La façon d'écrire : « Courts » et « Selon la personne » cochés d'avance, comme la toile.
  await expect(titre(page)).toHaveText(/Comment écrivez-vous/);
  await expect(page.getByRole("radio", { name: "Courts" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Selon la personne" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Vous", exact: true }).click();
  // L'exemple de la toile, écrit d'avance dans le champ.
  await expect(page.getByLabel("Un message que vous avez envoyé")).toHaveValue("Bonjour Julie,\nAvec plaisir\u00A0! Je vous envoie le devis d'ici demain. Fin juin, c'est jouable.\nBelle journée,\nCamille");
  await capture(page, "premiers-pas-5-exemple");
  await page.getByLabel("Un message que vous avez envoyé").fill("Bonjour Julie,\nAvec plaisir !\nCamille");
  await capture(page, "premiers-pas-5");
  await page.getByRole("button", { name: "Continuer" }).click();

  // 6. Les règles : les trois limites sûres cochées d'avance, six puces, et « Créer mon clone ».
  await expect(titre(page)).toHaveText(/Que ne doit-il jamais faire seul/);
  await expect(barre(page)).toHaveAccessibleName("Question 6 sur 6");
  for (const l of ["Envoyer un message", "Payer", "Supprimer"]) await expect(page.getByRole("button", { name: l })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Accepter un rendez-vous" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Prendre un rendez-vous le mercredi")).toHaveCount(0);
  await page.getByRole("button", { name: "Répondre le week-end" }).click();
  await page.getByLabel("Autre règle").fill("Jamais après 20 heures");
  await expect(page.getByRole("button", { name: "Créer mon clone" })).toBeVisible();
  await capture(page, "premiers-pas-6");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "premiers-pas-6-tel");
  await page.getByRole("button", { name: "Retour" }).click();
  await page.getByRole("button", { name: "Retour" }).click();
  await capture(page, "premiers-pas-4-tel");
  await page.goForward();
  await page.goForward();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Les réponses, telles que le navigateur les garde pour « Créer mon clone ».
  const lire = () =>
    page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        if (k.startsWith("megga-premiers-pas:")) return JSON.parse(localStorage.getItem(k)!);
      }
      return null;
    });
  expect(await lire()).toEqual({
    etape: "6",
    le: expect.any(Number),
    clone: { mascotte: "Zephi" },
    nomAvatar: "",
    travail: "Graphiste indépendante à Lausanne.",
    corvees: ["envoyer_devis"],
    corveeAutre: "Préparer mes notes de frais",
    outils: ["notion", "stripe"],
    longueur: "courts",
    adresse: "vous",
    exemple: "Bonjour Julie,\nAvec plaisir !\nCamille",
    regles: ["envoyer_message", "payer", "supprimer", "repondre_week_end"],
    regleAutre: "Jamais après 20 heures",
    passees: [],
    envoye: false,
  });
  // 7. Le clone se construit. Les réponses partent vraiment à la porte (routes du contrat écrit pour Thomas, 30.11.2026) ; les
  // étapes de la construction, son échec et sa reprise sont joués ici, du côté du navigateur, pour les voir tous.
  const envoyees: unknown[] = [];
  const statutsPorte: number[] = [];
  let lectures = 0;
  let repris = false;
  const fait = (cle: string, x = {}) => ({ cle, etat: "fait", ...x });
  const etat = () => {
    lectures++;
    // La forme que la console rend au navigateur (api/clone/premiers-pas : la construction relue, avec son échec).
    if (!repris && lectures < 3) return { etapes: [fait("reponses", { nombre: 5, sur: 6 }), { cle: "outils", etat: "en_cours", nombre: 1, sur: 2 }, { cle: "missions", etat: "attente" }], finie: false, echec: false };
    if (!repris) return { etapes: [fait("reponses", { nombre: 5, sur: 6 }), { cle: "outils", etat: "echec" }, { cle: "missions", etat: "attente" }], finie: false, echec: true };
    return { etapes: [fait("reponses", { nombre: 5, sur: 6 }), fait("outils", { nombre: 2 }), fait("missions")], finie: true, echec: false };
  };
  const missions = [
    { id: 11, description: "Préparer et envoyer les devis demandés", avecAccord: true },
    { id: 12, description: "Préparer mes notes de frais", avecAccord: false },
  ];
  await page.route("**/api/clone/premiers-pas", async (route) => {
    if (route.request().method() === "POST") {
      envoyees.push(route.request().postDataJSON());
      // Le premier envoi, refusé par le clone (un secret dans le message de la question 5) ; le second part vraiment à la porte.
      if (envoyees.length === 1) return route.fulfill({ status: 400, json: { erreur: "Jamais de mot de passe ni de code.", etape: "5" } });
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

  // Un refus du clone se dit sur l'écran 7, et la flèche ramène à la question en cause.
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=7`);
  await expect(page.locator("main").getByRole("alert")).toHaveText("Jamais de mot de passe ni de code.");
  await capture(page, "premiers-pas-7-refus");
  await page.getByRole("button", { name: "Retour" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=5`);
  await expect(titre(page)).toHaveText(/Comment écrivez-vous/);
  await page.getByRole("button", { name: "Continuer" }).click();

  // « Passer » la question 6 garde les limites sûres, sans fenêtre, et le clone se construit.
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=7`);
  await expect(titre(page)).toHaveText("Zephi se construit");
  await expect(barre(page)).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Vos réponses" })).toContainText("5 sur 6");
  await capture(page, "premiers-pas-7");
  // 7 bis. L'échec se dit sur sa ligne ; « Réessayer » reprend.
  await expect(page.getByRole("listitem").filter({ hasText: "Ses outils" })).toContainText("Échec");
  await expect(page.getByText("Ses compétences")).toHaveCount(0);
  await capture(page, "premiers-pas-7b");
  await page.getByRole("button", { name: "Réessayer" }).click();
  // Les réponses sont parties une fois après le refus, telles que le navigateur les donne à la console.
  expect(envoyees).toHaveLength(2);
  expect(envoyees[1]).toMatchObject({ reponses: { clone: { mascotte: "Zephi" }, regles: ["envoyer_message", "payer", "supprimer"], regleAutre: "Jamais après 20 heures", passees: [6] } });

  // 8. Votre clone est prêt : les missions écrites par le clone, « Avec votre accord », les outils choisis, « Entrer ».
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas?etape=8`, { timeout: 10_000 });
  await expect(titre(page)).toHaveText("Camille, voici Zephi, votre clone");
  await expect(page.getByText("Avec votre accord")).toBeVisible();
  await expect(page.getByRole("img", { name: "Notion" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Stripe" })).toBeVisible();
  await capture(page, "premiers-pas-8");
  // Les réponses parties, Précédent ne rouvre plus les questions.
  await page.goBack();
  await expect(titre(page)).not.toHaveText(/Que ne doit-il jamais faire seul/);
  await page.goto(`${APP}/clone/premiers-pas?etape=3`);
  await expect(titre(page)).toHaveText("Camille, voici Zephi, votre clone");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "premiers-pas-8-tel");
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
  await page.goto(`${APP}/clone/premiers-pas?etape=1b`);
  await expect(page).toHaveURL(`${APP}/clone`);

  expect(erreurs).toEqual([]);
});
