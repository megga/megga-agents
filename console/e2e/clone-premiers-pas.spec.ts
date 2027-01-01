import { expect, type Page, test } from "@playwright/test";

// L'onboarding du clone (onboarding K, pré-production du 20.12.2026) : votre métier, vos outils parmi tout le catalogue, votre
// clone (ou un avatar importé avec un prénom), ses limites, puis le portrait et la construction. Chaque écran a
// son adresse ; les réponses sont gardées dans le navigateur à chaque geste : un rechargement reprend au même écran, le bouton
// Précédent du navigateur revient en arrière sans rien perdre. Sur ordinateur et sur téléphone. Le clone tourne en local
// (CLONE_DIR) : l'inscription y crée un vrai compte.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.152" } });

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

/** La liste des étapes, pour les lecteurs d'écran seulement : un point qui coupe tout ce qui dépasse, et aucun bouton. */
async function listeCachee(page: Page) {
  const liste = etapes(page).locator("ol");
  const place = (await liste.boundingBox())!;
  expect(Math.max(place.width, place.height)).toBeLessThanOrEqual(1);
  await expect(liste).toHaveCSS("overflow", "hidden");
  await expect(etapes(page).getByRole("button")).toHaveCount(0);
}

/** L'écran arrivé : son adresse, son étape dans la liste, le nom de l'onglet, et son titre qui a pris le focus. */
async function arrive(page: Page, adresse: string, etape: string, texte: string | RegExp) {
  await expect(page).toHaveURL(`${PP}/${adresse}`);
  await expect(ici(page)).toHaveText(etape);
  await expect(page).toHaveTitle(`${etape} | MEGGA`);
  await expect(titre(page)).toHaveText(texte);
  await expect(titre(page)).toBeFocused();
}

/** Ce que la présentation mesure : la carte, le dégradé, le bout de la pointe et les yeux de Nilo. Sa toile fait 0,848 de sa
 * hauteur, et ses yeux sont à 0,498 de celle-ci au-dessus du bord (nilo/scenes.ts, nilo/vivant.ts). */
async function bulle(page: Page) {
  await expect(page.locator(".ob-nilo[data-la]")).toBeVisible();
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const boite = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const [carte, degrade, toile, contenu] = [boite(".ob-carte"), boite(".ob-panneau"), boite(".ob-nilo"), document.querySelector(".ob-contenu")!];
    const pointe = getComputedStyle(document.querySelector(".ob-carte")!, "::before");
    return {
      carte: { haut: carte.top, bas: carte.bottom },
      degrade: { haut: degrade.top, bas: degrade.bottom },
      pointe: pointe.content === "none" ? null : carte.top + parseFloat(pointe.top) + 28,
      yeux: degrade.bottom - (0.498 / 0.848) * toile.height,
      defile: contenu.scrollHeight > contenu.clientHeight || document.documentElement.scrollHeight > innerHeight,
    };
  });
}

test("les écrans de l'onboarding, gardés d'un écran à l'autre", async ({ page }) => {
  test.setTimeout(6 * 60_000);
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
  // Le logiciel mène d'abord à l'onboarding, tant qu'il n'est pas fini : la présentation du clone, hors de la liste des étapes.
  const presentation = async () => {
    await expect(page).toHaveURL(`${PP}/presentation`);
    await expect(page).toHaveTitle("Présentation | MEGGA");
    await expect(titre(page)).toHaveText("Votre clone");
    await expect(titre(page)).toBeFocused();
    await expect(etapes(page)).toHaveCount(0);
  };
  await presentation();
  await expect(page.locator("main").getByRole("paragraph")).toHaveText(["Il apprend de vous.", "Il ne paie rien sans votre accord.", "Il confie des tâches aux agents."]);
  // La carte est la bulle de Nilo : sa pointe est à la hauteur de ses yeux, même quand la fenêtre le rapetisse ; dans une page
  // étroite et haute, il est sous la carte, et la pointe s'arrête en bas de la carte.
  for (const [width, height] of [[1024, 768], [1024, 1366], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    const b = await bulle(page);
    expect(Math.abs(b.pointe! - Math.min(b.yeux, b.carte.bas - 30))).toBeLessThan(4);
    expect(b.defile).toBe(false);
  }
  await capture(page, "premiers-pas-presentation");
  // Sur téléphone : la carte prend la hauteur de ses phrases, en bas, et le dégradé tout le reste, à 16 px au-dessus d'elle.
  await page.setViewportSize({ width: 390, height: 844 });
  const tel = await bulle(page);
  expect(tel.pointe).not.toBeNull();
  expect([tel.degrade.haut, tel.carte.haut - tel.degrade.bas, tel.carte.bas]).toEqual([10, 16, 834]);
  expect(tel.degrade.bas - tel.degrade.haut).toBeGreaterThan(400);
  expect(tel.defile).toBe(false);
  await capture(page, "premiers-pas-presentation-telephone");
  await page.setViewportSize({ width: 1440, height: 900 });
  // Rechargée, elle reste ; Précédent y revient depuis la première question.
  await page.reload();
  await presentation();
  await page.getByRole("button", { name: "Commencer" }).click();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await page.goBack();
  await presentation();
  // Une question ouverte par son adresse, sans être passé par « Commencer » : ce qu'on y répond la garde comme écran où reprendre.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("megga-premiers-pas")).forEach((k) => localStorage.removeItem(k)));
  await page.goto(`${PP}/metier`);
  await page.getByLabel("Votre travail").fill("Graphiste");
  await page.goto(PP);
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await page.getByLabel("Votre travail").fill("");
  // Le repli : la liste de K, comme pour tout compte (la pré-production) ; elle ne se voit pas.
  await expect(etapes(page).getByRole("listitem")).toHaveText([/Connexion/, /Vos accords/, /Votre métier/, /Vos outils/, /Votre clone/, /Ses limites/, /Portrait/, /Abonnement/]);
  await listeCachee(page);

  // Votre métier : « Continuer » éteint tant que le champ est vide, ou n'a que des espaces ; « Passer » reste.
  const continuer = () => page.getByRole("button", { name: "Continuer" });
  await expect(continuer()).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Votre travail").fill("   ");
  await expect(continuer()).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Passer" })).toBeVisible();
  // Gardé à chaque lettre : un rechargement reprend au même écran, et l'adresse seule aussi.
  await page.getByLabel("Votre travail").fill("Graphiste indépendante à Lausanne.");
  await expect(continuer()).not.toHaveAttribute("aria-disabled");
  await capture(page, "premiers-pas-metier");
  await page.reload();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await continuer().click();

  // Vos outils : rien de coché à l'arrivée ; une recherche, « Effacer », des familles, « Aucun résultat ».
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  const outil = (nom: string) => page.getByRole("checkbox", { name: nom, exact: true });
  const chercher = page.getByRole("searchbox", { name: "Chercher parmi 1\u00a0737 intégrations" });
  await expect(page.getByRole("radio", { name: "Pour vous" })).toHaveAttribute("aria-checked", "true");
  await expect(outil("Gmail")).toBeVisible();
  await expect(page.locator('.ob-outil[aria-checked="true"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Effacer" })).toHaveCount(0);
  await chercher.fill("quick books");
  await expect(outil("QuickBooks")).toBeVisible();
  // Un mot trop long passe à la ligne à la dernière majuscule intérieure qui tient (Julien, 20.12.2026), jamais sous 11 px
  // (10 sur téléphone) : « CentralStation » puis « CRM » sur ordinateur, « Central » puis « StationCRM » sur téléphone.
  await chercher.fill("centralstation");
  const lignes = () =>
    outil("CentralStationCRM").evaluate((b) => {
      const parLigne = new Map<number, string>();
      for (const m of b.querySelectorAll<HTMLElement>(".ob-mot")) {
        const y = Math.round(m.getBoundingClientRect().top);
        parLigne.set(y, (parLigne.get(y) ?? "") + m.textContent);
      }
      return { lignes: [...parLigne.entries()].sort((a, c) => a[0] - c[0]).map(([, t]) => t), taille: parseFloat(getComputedStyle(b.querySelector(".ob-nom")!).fontSize) };
    });
  await expect.poll(lignes).toEqual({ lignes: ["CentralStation", "CRM"], taille: 11 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(lignes).toEqual({ lignes: ["Central", "StationCRM"], taille: 10 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await chercher.fill("gmail");
  await outil("Gmail").click();
  await expect(outil("Gmail")).toHaveAttribute("aria-checked", "true");
  await chercher.fill("google calendar");
  await outil("Google Calendar").click();
  await chercher.fill("zzzz introuvable");
  await expect(page.locator(".ob-vide-res", { hasText: "Aucun résultat" })).toBeVisible();
  // Annoncé par le statut toujours monté, que l'écran ne montre pas.
  await expect(page.getByRole("status").filter({ hasText: "Aucun résultat" })).toHaveCount(1);
  // « Effacer » vide la recherche et rend la main au champ : la famille revient.
  await page.getByRole("button", { name: "Effacer" }).click();
  await expect(chercher).toHaveValue("");
  await expect(chercher).toBeFocused();
  await expect(page.getByRole("radio", { name: "Pour vous" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Compta" }).click();
  // La grille au clavier : un seul arrêt de Tab (la première tuile), les flèches pour circuler.
  await expect(outil("Stripe")).toHaveAttribute("tabindex", "0");
  await outil("Stripe").focus();
  await page.keyboard.press("ArrowRight");
  await expect(outil("QuickBooks")).toBeFocused();
  await outil("Stripe").click();
  await capture(page, "premiers-pas-outils");

  // Précédent mène à l'écran d'avant, Suivant à celui d'où l'on venait ; chacun a gardé ses réponses.
  await page.goBack();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await page.goForward();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await page.getByRole("radio", { name: "Toutes" }).click();
  await expect(page.locator('.ob-outil[aria-checked="true"]')).toHaveCount(3);
  await continuer().click();

  // Votre clone : aucune mascotte cochée d'avance, « Continuer » éteint ; les flèches passent d'un visage à l'autre.
  await arrive(page, "clone", "Votre clone", "Choisissez votre clone");
  await expect(page.locator('[data-mascotte][aria-checked="true"]')).toHaveCount(0);
  await expect(continuer()).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("radio", { name: "Nilo" }).click();
  await expect(continuer()).not.toHaveAttribute("aria-disabled");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Mimo" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Mimo" })).toBeFocused();
  // Le clic donne la main au visage choisi, même là où le navigateur ne la donne pas à un bouton (Safari).
  await page.getByRole("radio", { name: "Zephi" }).dispatchEvent("click");
  await expect(page.getByRole("radio", { name: "Zephi" })).toBeFocused();
  // Son prénom, facultatif pour une mascotte : un prénom refusé se dit sous le champ et éteint « Continuer ».
  await page.getByLabel("Son prénom").fill("R2D2");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(continuer()).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Son prénom").fill("");
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await capture(page, "premiers-pas-clone");

  // L'avatar, sous « Votre clone » : un fichier qui n'est pas une image est refusé ; « Continuer » attend l'image et son prénom.
  await page.getByRole("button", { name: "Importer un avatar" }).click();
  await arrive(page, "clone/avatar", "Votre clone", "Votre avatar");
  // Revenu plus tard, à l'adresse seule : on reprend où l'on était.
  await page.goto(PP);
  await arrive(page, "clone/avatar", "Votre clone", "Votre avatar");
  await expect(continuer()).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("bonjour") });
  await expect(page.locator("main").getByRole("alert")).toHaveText("Format non pris en charge");
  await page.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("button", { name: "Changer d'image" })).toBeVisible();
  await expect(continuer()).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Son prénom").fill("Lou");
  await capture(page, "premiers-pas-avatar");
  // Revenir au choix (Précédent, deux fois : la reprise par l'adresse seule a ajouté une entrée à l'historique) : la mascotte
  // reste celle d'avant, rien de l'avatar n'est pris tant qu'on n'a pas continué ; le prénom, le même champ, est gardé.
  await page.goBack();
  await expect(page).toHaveURL(`${PP}/clone/avatar`);
  await page.goBack();
  await arrive(page, "clone", "Votre clone", "Choisissez votre clone");
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Son prénom")).toHaveValue("Lou");
  // Vide, le clone porte le nom de sa mascotte.
  await page.getByLabel("Son prénom").fill("");
  await continuer().click();

  // Ses limites : les trois protections cochées et fixes, puis ce que les outils cochés rendent possible.
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  for (const l of ["Envoyer un message", "Payer", "Supprimer"]) {
    await expect(page.getByRole("checkbox", { name: l })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: l })).toBeDisabled();
  }
  // Gmail (messages), Google Calendar (agenda) et Stripe (compta) : les trois autres limites. La case dessinée couvre la vraie :
  // on coche par elle (force), comme aux accords.
  for (const l of ["Accepter un rendez-vous", "Parler de mes tarifs", "Répondre le week-end"]) await expect(page.getByRole("checkbox", { name: l })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Accepter un rendez-vous" }).check({ force: true });
  await page.getByRole("checkbox", { name: "Répondre le week-end" }).check({ force: true });
  // Google Calendar décoché : « Accepter un rendez-vous » disparaît, et sort des réponses.
  await page.goBack();
  await arrive(page, "clone", "Votre clone", "Choisissez votre clone");
  await page.goBack();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await chercher.fill("google calendar");
  await outil("Google Calendar").click();
  await expect(outil("Google Calendar")).toHaveAttribute("aria-checked", "false");
  await page.goForward();
  await page.goForward();
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await expect(page.getByRole("checkbox", { name: "Accepter un rendez-vous" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Répondre le week-end" })).toBeChecked();
  // « Autre règle » ouvre le champ de la règle écrite, qui prend la main.
  await expect(page.getByLabel("Autre règle")).toHaveCount(0);
  await page.getByRole("button", { name: "Autre règle" }).click();
  await expect(page.getByLabel("Autre règle")).toBeFocused();
  await page.getByLabel("Autre règle").fill("Jamais après 20 heures");
  await expect(page.getByRole("button", { name: "Créer mon clone" })).toHaveCount(0);
  await capture(page, "premiers-pas-limites");
  // Sur téléphone : la liste cachée aussi ; Précédent garde son rôle.
  await page.setViewportSize({ width: 390, height: 844 });
  await listeCachee(page);
  await expect(ici(page)).toHaveText("Ses limites");
  // Le dégradé des autres écrans garde ses 270 px.
  expect((await page.locator(".ob-panneau").boundingBox())!.height).toBe(270);
  await capture(page, "premiers-pas-limites-tel");
  await page.goBack();
  await capture(page, "premiers-pas-clone-tel");
  await page.goForward();
  // Un écran bas (720 × 450 : zoom, téléphone couché) : la page défile, le titre ne sort pas par le haut, la carte et son
  // bouton restent atteignables.
  await page.setViewportSize({ width: 720, height: 450 });
  await listeCachee(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect((await titre(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await continuer().scrollIntoViewIfNeeded();
  await expect(continuer()).toBeInViewport();
  await capture(page, "premiers-pas-limites-720x450");
  // 1280 × 600 : le titre entier, le bouton dans l'écran.
  await page.setViewportSize({ width: 1280, height: 600 });
  await listeCachee(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect((await titre(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect(continuer()).toBeInViewport();
  await capture(page, "premiers-pas-limites-1280x600");
  await page.setViewportSize({ width: 1440, height: 900 });
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);

  // Les réponses, telles que le navigateur les garde (version 3, l'écran nommé).
  const lire = () =>
    page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        if (k.startsWith("megga-premiers-pas:")) return JSON.parse(localStorage.getItem(k)!);
      }
      return null;
    });
  expect(await lire()).toEqual({
    version: 3,
    etape: "limites",
    le: expect.any(Number),
    clone: { mascotte: "Zephi" },
    nom: "",
    travail: "Graphiste indépendante à Lausanne.",
    outils: ["gmail", "stripe"],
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
  // « Vos réponses » comme la console le rend : la porte compte, dans la forme K, 3 − passées sur 3 (« Ses limites », passée ici).
  const vosReponses = { nombre: 3 - 1, sur: 3 };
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
  // La fin de l'onboarding refusée tant que la vraie construction n'est pas finie (la porte la refuserait aussi) : l'erreur se
  // dit, « Réessayer » la reprend.
  let finPermise = false;
  let termine = false;
  await page.route("**/api/clone/premiers-pas/terminer", async (route) => {
    if (!finPermise) return route.fulfill({ status: 503, json: { erreur: "Un souci est survenu. Réessayez." } });
    termine = true;
    await route.continue();
  });

  // Le Portrait (écran 7, lot O5b) : la porte simulée ici pour jouer chaque état (le calcul, l'échec, le plafond, sans livrable,
  // rien à calculer) ; la dernière fois, la vraie porte calcule, et sa clé part avec les réponses.
  const CLE = `p2_${"a".repeat(64)}`;
  let modePortrait: "calcul" | "echec" | "plafond" | "absent" | "vide" | "relance" | "relancePlafond" | "coupure" | "reel" = "vide";
  let envoisRelance = 0;
  let coupee = true;
  let lecturesPortrait = 0;
  const lances: unknown[] = [];
  const corrections: unknown[] = [];
  const equipe = [
    { specialiste: "design-brand-guardian", tache: "Garder vos visuels cohérents d'un client à l'autre" },
    { specialiste: "finance-bookkeeper-controller", tache: "Ranger vos factures et suivre les paiements" },
    { specialiste: "language-translator", tache: "Traduire vos propositions en allemand" },
  ];
  const taches = [
    { rang: 0, texte: "Relancer les devis" },
    { rang: 1, texte: "Préparer les factures du mois" },
    { rang: 2, texte: "Répondre aux demandes de devis" },
  ];
  const LIVRABLE = "Bonjour Madame Favre,\n\nVoici le devis pour la refonte de votre logo, valable 30 jours.";
  const vue = (livrable: Record<string, unknown>, x: Record<string, unknown> = {}) => ({
    cle: CLE,
    etapes: [fait("analyse"), fait("equipe"), { cle: "livrable", etat: livrable.etat === "fait" || livrable.etat === "plafond" ? "fait" : livrable.etat }],
    equipe,
    taches,
    livrable: { specialistes: ["design-brand-guardian"], texte: "", ...livrable },
    restantes: 1,
    ...x,
  });
  const portrait = () => {
    if (modePortrait === "vide") return { vide: true };
    if (modePortrait === "echec") return vue({ etat: "attente" }, { etapes: [{ cle: "analyse", etat: "echec" }, { cle: "equipe", etat: "attente" }, { cle: "livrable", etat: "attente" }], equipe: [], taches: [] });
    if (modePortrait === "plafond") return vue({ etat: "plafond" }, { restantes: 0 });
    if (modePortrait === "absent") return vue({ etat: "absent", specialistes: [] });
    // « Réessayer » sur un livrable en échec : le même calcul renvoyé ; la porte ne relance que le livrable (en cours, puis
    // fait), ou dit le plafond quand il ne reste rien.
    if (modePortrait === "relance" || modePortrait === "relancePlafond") {
      if (envoisRelance < 2) return vue({ etat: "echec" });
      if (modePortrait === "relancePlafond") return vue({ etat: "plafond" }, { restantes: 0 });
      return envoisRelance === 2 ? vue({ etat: "en_cours" }) : vue({ etat: "fait", texte: LIVRABLE });
    }
    if (modePortrait === "coupure") return coupee ? vue({ etat: "attente" }, { etapes: [{ cle: "analyse", etat: "en_cours" }, { cle: "equipe", etat: "attente" }, { cle: "livrable", etat: "attente" }], equipe: [], taches: [] }) : vue({ etat: "fait", texte: LIVRABLE });
    // Le calcul : l'équipe et les tâches à la deuxième lecture, le livrable à la quatrième.
    lecturesPortrait++;
    if (lecturesPortrait < 3) return vue({ etat: "attente" }, { etapes: [{ cle: "analyse", etat: "en_cours" }, { cle: "equipe", etat: "attente" }, { cle: "livrable", etat: "attente" }], equipe: [], taches: [] });
    if (lecturesPortrait < 5) return vue({ etat: "en_cours" });
    return vue({ etat: "fait", texte: LIVRABLE });
  };
  await page.route("**/api/clone/premiers-pas/portrait", async (route) => {
    if (modePortrait === "reel") return route.continue();
    if (route.request().method() === "POST") lances.push(route.request().postDataJSON());
    // Le premier envoi lance le calcul ; le second est « Réessayer » ; ensuite, les relectures.
    if (modePortrait === "relance" || modePortrait === "relancePlafond") envoisRelance += route.request().method() === "POST" ? 1 : envoisRelance >= 2 ? 1 : 0;
    if (modePortrait === "coupure" && route.request().method() === "GET") return route.fulfill({ status: 502, json: {} });
    await route.fulfill({ json: portrait() });
  });
  await page.route("**/api/clone/premiers-pas/portrait/corriger", async (route) => {
    corrections.push(route.request().postDataJSON());
    // Refaite, la correction a pris le dernier livrable du compte : « Corriger » ne revient pas.
    await route.fulfill({ json: vue({ etat: "fait", texte: `${LIVRABLE}\n\nCordialement.` }, { restantes: 0 }) });
  });

  // Un refus du clone se dit au portrait, et « Retour » ramène à l'écran en cause.
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${PP}/portrait`);
  await expect(ici(page)).toHaveText("Portrait");
  // Rien à calculer (pp-etat-7-vide) : le fait, et « Continuer ».
  await expect(page.locator("main")).toContainText("Métier et outils non renseignés");
  await capture(page, "portrait-vide");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "portrait-vide-tel");
  // L'échec du calcul : « Réessayer » le relance ; « Continuer » reste.
  modePortrait = "echec";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Réessayer" })).toBeVisible();
  await expect(continuer()).toBeEnabled();
  await capture(page, "portrait-echec");
  // La relecture coupée pendant le calcul : l'échec et « Réessayer », jamais les formes d'attente sans fin.
  modePortrait = "coupure";
  await page.reload();
  await expect(page.locator("main")).toContainText("Un souci est survenu.");
  await expect(page.locator(".ob-pt-forme")).toHaveCount(0);
  coupee = false;
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.locator(".ob-pt-texte")).toContainText("Madame Favre");
  await expect(page.locator("#portrait-equipe")).toBeFocused();
  // Le plafond : l'équipe et les tâches, le livrable dit plafond, sans « Corriger ».
  modePortrait = "plafond";
  await page.reload();
  await expect(page.locator("main")).toContainText("Limite atteinte");
  await expect(page.locator(".ob-pt-preuve").getByRole("button", { name: "Corriger" })).toHaveCount(0);
  await capture(page, "portrait-plafond");
  // Sans livrable (pas d'adresse, ou rien à produire) : ni son titre ni sa carte.
  modePortrait = "absent";
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Gardien de marque/ })).toBeVisible();
  await expect(page.locator(".ob-pt-preuve")).toHaveCount(0);
  await capture(page, "portrait-absent");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "portrait-equipe-tel");
  await page.setViewportSize({ width: 1440, height: 900 });
  // Un livrable en échec : « Réessayer » ne relance que lui ; l'équipe et ce qui est coché restent, le livrable arrive.
  modePortrait = "relance";
  envoisRelance = 0;
  await page.reload();
  const preuve = page.locator(".ob-pt-preuve");
  await expect(preuve).toContainText("Un souci est survenu.");
  await page.getByRole("checkbox", { name: /Comptable/ }).check({ force: true });
  await page.getByRole("button", { name: "Préparer les factures du mois" }).click();
  await capture(page, "portrait-livrable-echec");
  await preuve.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.locator(".ob-pt-texte")).toContainText("Madame Favre", { timeout: 15_000 });
  // La main va à l'étiquette du livrable arrivé ; la région de statut dit « prêt ».
  await expect(page.locator("#portrait-livrable")).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "prêt" })).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /Comptable/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "Préparer les factures du mois" })).toHaveAttribute("aria-pressed", "true");
  expect(lances.at(-1)).toEqual(lances.at(-2));
  // Le même, quand il ne reste rien : le plafond, sans « Corriger ».
  modePortrait = "relancePlafond";
  envoisRelance = 0;
  await page.reload();
  await expect(preuve).toContainText("Un souci est survenu.");
  await preuve.getByRole("button", { name: "Réessayer" }).click();
  await expect(preuve).toContainText("Limite atteinte");
  await expect(preuve.getByRole("button")).toHaveCount(0);
  // Le calcul : les formes de la pré-production à la place de l'équipe, des tâches et du livrable ; rien ne bouge à l'arrivée.
  modePortrait = "calcul";
  await page.reload();
  await expect(page.locator(".ob-pt-forme")).toHaveCount(3);
  await capture(page, "portrait-calcul");
  // L'entrée de l'écran (12 px) finie avant de mesurer ; le calcul, lui, dure deux relectures de 1,75 s.
  await page.waitForTimeout(800);
  const haut = (await page.locator(".ob-carte").boundingBox())!.y;
  await expect(page.getByRole("checkbox", { name: /Gardien de marque/ })).toBeVisible({ timeout: 15_000 });
  expect((await page.locator(".ob-carte").boundingBox())!.y).toBe(haut);
  // Le métier repris, et sa correction possible.
  await expect(page.locator(".ob-pt-resume")).toContainText("Graphiste indépendante à Lausanne.");
  expect(lances.at(-1)).toEqual({ travail: "Graphiste indépendante à Lausanne.", outils: ["gmail", "stripe"] });
  // Le clone d'abord, puis les agents, puis l'exemple (docs/clones-et-agents.md).
  await expect(page.locator(".ob-carte").locator("#portrait-taches, #portrait-equipe, #portrait-livrable")).toHaveText(["Pour votre clone", "Vos agents", "Un exemple pour votre métier"]);
  // L'équipe : on coche ; « Ajouter » ouvre les 283, une recherche, et la ligne choisie rejoint l'équipe.
  await page.getByRole("checkbox", { name: /Gardien de marque/ }).check({ force: true });
  await page.getByRole("button", { name: /^Ajouter/ }).click();
  await expect(page.getByRole("searchbox")).toBeFocused();
  await capture(page, "portrait-ajouter");
  await page.getByRole("searchbox").fill("fiscal");
  // Cochée, la ligne quitte la liste et rejoint l'équipe : un spécialiste n'apparaît qu'une fois.
  await page.locator("#portrait-liste").getByRole("checkbox", { name: /Fiscaliste/ }).click({ force: true });
  await expect(page.locator("#portrait-liste").getByRole("checkbox", { name: /Fiscaliste/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Fiscaliste/ })).toHaveAccessibleName("Ajouter Fiscaliste");
  await page.getByRole("searchbox").press("Escape");
  await expect(page.getByRole("button", { name: /^Ajouter/ })).toBeFocused();
  await expect(page.getByRole("checkbox", { name: /Fiscaliste/ })).toBeChecked();
  // Les tâches : des puces à presser ; « Autre chose » ouvre son champ, qui prend la main.
  await page.getByRole("button", { name: "Relancer les devis" }).click();
  await expect(page.getByRole("button", { name: "Relancer les devis" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Préparer les factures du mois" }).click();
  await page.getByRole("button", { name: "Préparer les factures du mois" }).click();
  await page.getByRole("button", { name: "Répondre aux demandes de devis" }).click();
  await page.getByRole("button", { name: "Autre chose" }).click();
  await page.keyboard.type("Les relances du lundi");
  // Le livrable, puis sa correction : une seule.
  await expect(page.locator(".ob-pt-texte")).toContainText("Madame Favre", { timeout: 15_000 });
  await capture(page, "portrait");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "portrait-tel");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".ob-pt-preuve").getByRole("button", { name: "Corriger" }).click();
  await page.keyboard.type("Ajouter une formule de politesse");
  await page.keyboard.press("Enter");
  await expect(page.locator(".ob-pt-texte")).toContainText("Cordialement.");
  await expect(page.locator(".ob-pt-preuve").getByRole("button", { name: "Corriger" })).toHaveCount(0);
  expect(corrections).toEqual([{ correction: "Ajouter une formule de politesse" }]);
  await continuer().click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Jamais de mot de passe ni de code.");
  // Une question passée se lit « passée » ; une question répondue, « fait ».
  await expect(etapes(page).getByRole("listitem").filter({ hasText: "Ses limites" })).toHaveText(/Ses limites\s+passée/);
  await expect(etapes(page).getByRole("listitem").filter({ hasText: "Votre métier" })).toHaveText(/Votre métier\s+fait/);
  await capture(page, "premiers-pas-portrait-refus");
  // Précédent puis Suivant : l'écran gardé est la question en cause ; la construction ne se rouvre pas, rien ne repart.
  await page.goBack();
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await page.goForward();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  expect(envoyees).toHaveLength(1);
  // Les choix du Portrait partent avec les réponses : des spécialistes du catalogue, des rangs, « Autre chose » ; jamais le
  // texte d'une tâche.
  expect((envoyees[0] as { portrait: unknown }).portrait).toEqual({
    cle: CLE,
    specialistes: ["design-brand-guardian", "finance-tax-strategist"],
    taches: [0, 2],
    autre: "Les relances du lundi",
    livrable: true,
  });
  // La présentation, une fois la mascotte choisie : elle ne dirait pas « il » d'elle-même, la carte n'a plus de pointe.
  await page.goto(`${PP}/presentation`);
  await presentation();
  expect((await bulle(page)).pointe).toBeNull();
  // Le deuxième refus : « Retour » ramène à l'écran en cause.
  await page.goto(`${PP}/limites`);
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  await page.getByRole("button", { name: "Passer" }).click();
  await continuer().click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Jamais de mot de passe ni de code.");
  expect(envoyees).toHaveLength(2);
  await page.getByRole("button", { name: "Retour" }).click();
  await arrive(page, "metier", "Votre métier", /Que faites-vous dans la vie/);
  // Les écrans d'après se reprennent, leurs réponses gardées.
  await expect(page.getByLabel("Votre travail")).toHaveValue("Graphiste indépendante à Lausanne.");
  await continuer().click();
  await arrive(page, "outils", "Vos outils", /Quels outils utilisez-vous/);
  await continuer().click();
  await arrive(page, "clone", "Votre clone", "Choisissez votre clone");
  await expect(page.getByRole("radio", { name: "Zephi" })).toHaveAttribute("aria-checked", "true");
  await continuer().click();

  // « Passer » les limites garde les trois protections, sans fenêtre ; le vrai Portrait, « Continuer », et le clone se construit.
  await arrive(page, "limites", "Ses limites", /Que ne doit-il jamais faire seul/);
  modePortrait = "reel";
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${PP}/portrait`);
  await continuer().click();
  await expect(titre(page)).toHaveText("Zephi se construit");
  await expect(page.getByRole("listitem").filter({ hasText: "Vos réponses" })).toContainText("2 sur 3");
  await expect(ici(page)).toHaveText("Portrait");
  await capture(page, "premiers-pas-portrait");
  // L'échec se dit sur sa ligne ; « Réessayer » reprend.
  await expect(page.getByRole("listitem").filter({ hasText: "Ses outils" })).toContainText("Échec");
  await expect(page.getByText("Ses compétences")).toHaveCount(0);
  await capture(page, "premiers-pas-portrait-echec");
  await page.getByRole("button", { name: "Réessayer" }).click();
  // Les réponses sont parties une fois après les refus, telles que le navigateur les garde (version 3) : « Passer » les limites
  // a gardé les trois protections, et la règle écrite.
  expect(envoyees).toHaveLength(3);
  expect(envoyees[2]).toMatchObject({ reponses: { version: 3, clone: { mascotte: "Zephi" }, nom: "", regles: ["envoyer_message", "payer", "supprimer"], regleAutre: "Jamais après 20 heures", passees: [6] } });

  // La construction finie, à la même adresse : l'onboarding se termine. Sa fin refusée se dit, « Réessayer » la reprend.
  await expect(page.locator("main").getByRole("alert")).toHaveText("Un souci est survenu. Réessayez.", { timeout: 10_000 });
  await expect(titre(page)).toHaveText("Zephi se construit");
  await expect(page).toHaveURL(`${PP}/portrait`);
  await capture(page, "premiers-pas-fin-echec");
  // Les réponses parties, Précédent ne rouvre plus les questions, ni l'adresse d'un écran d'avant.
  await page.goBack();
  await expect(titre(page)).not.toHaveText(/Que ne doit-il jamais faire seul/);
  await page.goto(`${PP}/outils`);
  await expect(titre(page)).toHaveText("Zephi se construit");
  await expect(page).toHaveURL(`${PP}/portrait`);
  await expect(page.locator("main").getByRole("alert")).toHaveText("Un souci est survenu. Réessayez.", { timeout: 10_000 });
  // Les réponses sont vraiment parties ; la fin attend la vraie construction finie (la porte refuse la fin avant).
  expect(statutsPorte).toEqual([200]);
  await expect
    .poll(async () => ((await (await page.request.get(`${APP}/api/clone/premiers-pas`)).json()) as { construction?: { finie?: boolean } }).construction?.finie, { timeout: 120_000 })
    .toBe(true);
  finPermise = true;
  await page.getByRole("button", { name: "Réessayer" }).click();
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
