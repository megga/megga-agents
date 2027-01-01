import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { DROITS_EXTERNE } from "../src/lib/admin/droits";
import { TQ } from "../src/lib/admin/textes-equipe";
import { TS } from "../src/lib/admin/textes-securite";
import { TA } from "../src/lib/admin/textes";
import { TV } from "../src/lib/admin/textes-vue";
import { TAG } from "../src/lib/admin/textes-argent";
import { TE } from "../src/lib/admin/textes-entreprises";
import { T } from "../src/lib/textes";
import { TC } from "../src/lib/textes-clone";
import { requetesAilleurs } from "./ailleurs";
import { tenir } from "./appui";
import { CLIENTE_ESSAI, EXTERNE_ESSAI, ORDINAIRE_ESSAI, SUPERADMIN_ESSAI } from "./compte";
import { connexion, parEmail } from "./connexion";
import { APP, poster } from "./entreprise";

// Les parcours de l'admin, joués en série sur la même base (playwright.config.ts) : le superadmin du premier sert aux suivants,
// l'externe du deuxième au quatrième. L'atelier d'essai (agents/atelier_essai.py) fournit les clients.

test.describe.configure({ mode: "serial", timeout: 120_000 });

// Une adresse de client à ces parcours, comme la transmettrait un relais. Sans elle, en production, Better Auth compte les
// connexions de tout le monde ensemble (trois en dix secondes par chemin) : ces parcours épuisaient le compte des suivants,
// joués juste après sur le même serveur.
const ADRESSE = { "x-forwarded-for": "198.51.100.65" };
test.use({ extraHTTPHeaders: ADRESSE });

type Session = Awaited<ReturnType<BrowserContext["storageState"]>>;
/**
 * La session du superadmin, gardée à la fin du premier parcours : les suivants la reprennent au lieu de se reconnecter. En
 * production, Better Auth n'admet que trois connexions en dix secondes d'une même adresse, et le quatrième parcours en fait trois.
 */
let sessionChef: Session | undefined;

/** Un navigateur à part (les réglages de playwright.config.ts), avec une session gardée s'il en faut une. */
const navigateur = (browser: Browser, baseURL: string | undefined, storageState?: Session) =>
  browser.newContext({ baseURL, locale: "fr-FR", viewport: { width: 1440, height: 900 }, storageState, extraHTTPHeaders: ADRESSE });

/** Le superadmin du premier parcours, déjà connecté, sur la vue d'ensemble. */
async function superadmin(browser: Browser, baseURL: string | undefined): Promise<{ contexte: BrowserContext; page: Page }> {
  expect(sessionChef, "la session du premier parcours").toBeDefined();
  const contexte = await navigateur(browser, baseURL, sessionChef);
  const page = await contexte.newPage();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: TA.vueEnsemble, level: 1, exact: true })).toBeVisible();
  return { contexte, page };
}

/** La base de la console des essais (playwright.config.ts), où la commande écrit l'invitation du premier superadmin. */
const BASE_ESSAI = ".donnees/e2e.sqlite";
/** Les clients fictifs de l'atelier d'essai (CLIENTS dans agents/atelier_essai.py). */
const BOULANGERIE = { id: "boulangerie-essai", entreprise: "Boulangerie des Essais" };
const GARAGE = { id: "garage-essai", entreprise: "Garage des Essais" };
const CHALET = { id: "chalet-essai", entreprise: "Chalet des Essais" };
/** Le titre de la page introuvable de la racine (src/app/not-found.tsx) : l'admin s'efface comme une adresse inconnue. */
const INTROUVABLE = T.pageIntrouvable;
/** Le modèle d'essai de l'atelier répond ainsi (ModeleEssai, agents/atelier_essai.py). */
const REPONSE_ESSAI = "Bien reçu";

/**
 * L'entrée de l'équipe, dans la DA de la console (.dossiers) : sans session, /admin y mène. Seule la page affichée compte :
 * Next garde la précédente, cachée, dans le document.
 */
async function entree(page: Page) {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/connexion$/);
  await expect(page.locator(".dossiers:visible")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: T.connexionTitre, level: 1 })).toBeVisible();
}

/** Le dernier code reçu par e-mail à cette adresse (le faux service d'e-mails des parcours, playwright.config.ts). */
async function codeRecu(courriel: string, sauf?: string): Promise<string> {
  const faux = process.env.CLONE_DIR ? "http://127.0.0.1:8788" : "http://127.0.0.1:8789";
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${faux}/courriel/dernier?a=${encodeURIComponent(courriel)}`);
    const code = ((await r.json()) as { texte: string | null }).texte?.match(/\d{6}/)?.[0];
    // sauf : le code d'un e-mail d'avant (une preuve d'identité), pas encore remplacé par le nouveau.
    if (code && code !== sauf) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** Le code du moment, comme l'application le montrerait, d'après la clé affichée (par groupes de quatre). */
const codeDe = (cle: string) => createOTP(new TextDecoder().decode(base32.decode(cle.replace(/\s/g, "")))).totp();

/**
 * Ouvre un lien d'invitation, crée le compte (le courriel est celui de l'invitation) et rejoint l'admin. Un membre de l'équipe
 * (sans `arrivee`) prouve d'abord son adresse : sa session attend le code reçu par e-mail. Un client d'entreprise arrive tout
 * droit dans son espace (`arrivee`), sous le titre qui nomme son entreprise (`titreAttendu`).
 */
async function rejoindre(page: Page, lien: string, compte: { nom: string; courriel: string; motDePasse: string }, arrivee?: RegExp, titreAttendu: string = TA.invitationTitre) {
  await page.goto(lien);
  await expect(page.getByRole("heading", { name: titreAttendu })).toBeVisible();
  await expect(page.getByText(TA.invitationPour(compte.courriel))).toBeVisible();
  await page.getByLabel(TA.votreNom).fill(compte.nom);
  await page.getByLabel(TA.motDePasse, { exact: true }).fill(compte.motDePasse);
  await page.getByRole("button", { name: TA.creerEtRejoindre }).click();
  if (arrivee) {
    await expect(page).toHaveURL(arrivee);
    return;
  }
  await expect(page).toHaveURL(/\/admin\/connexion\/code-mail$/);
  await page.getByLabel(TA.codeMailChamp, { exact: true }).fill(await codeRecu(compte.courriel));
  await page.getByRole("button", { name: TC.verifier, exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** La barre de la console (toile Console MEGGA, K-Rail) : à gauche sur un grand cadre, en haut au téléphone (64 px). */
const rail = (page: Page) => page.getByRole("navigation", { name: TA.railConsole });
/** Le lien d'une section de la barre ; au téléphone, les sections sont derrière le bouton du menu, qu'on ouvre d'abord. */
async function section(page: Page, nom: string) {
  const menu = rail(page).getByRole("button", { name: TA.menu, exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
  // Réglages : le compte en bas de la barre, nommé par le prénom du membre (son nom n'est « Réglages » que barre repliée).
  return nom === TA.reglages ? rail(page).locator('a[href="/admin/reglages"]') : rail(page).getByRole("link", { name: nom, exact: true });
}
/** Une carte du bento de la Vue d'ensemble, par son étiquette. */
const carte = (page: Page, nom: string) => page.getByRole("region", { name: nom, exact: true });
/** Le titre d'une page, que précède le nombre de ses éléments quand elle en a (« 6 Entreprises »). */
const titre = (page: Page, nom: string) =>
  page.getByRole("heading", { name: new RegExp(`^(?:[\\d']+ )?${nom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), level: 1 });
/** Le nom d'une entreprise en tête de son dossier, qui s'ouvre au-dessus de la liste (son titre, « Entreprises », reste le h1). */
const dossierDe = (page: Page, nom: string) => page.getByRole("heading", { name: nom, level: 2, exact: true });
/** La carte d'une entreprise dans la liste : un lien qui la couvre, nommé par l'entreprise (le badge d'un souci passe dessus). */
const carteDe = (page: Page, nom: string) => page.locator(".ken-carte").filter({ has: page.getByText(nom, { exact: true }) }).getByRole("link", { name: nom, exact: true });

/** La page ne défile pas de côté : ni le document, ni la zone de la page à droite du rail. */
const deborde = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth ||
      [...document.querySelectorAll("main")].some((m) => m.scrollWidth > m.clientWidth),
  );

/** Les tableaux qui défilent de côté dans leur cadre (components/admin/tableau.tsx), par leurs en-têtes : à 800 px, aucun. */
const tableauxQuiDefilent = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main .overflow-x-auto")]
      .filter((cadre) => cadre.querySelector("table") && cadre.scrollWidth > cadre.clientWidth + 1)
      .map((cadre) => [...cadre.querySelectorAll("th")].map((th) => th.textContent).join(" / ")),
  );

test("un superadmin invité par la commande pilote un client et le retrouve au journal", async ({ page, baseURL }) => {
  const ailleurs = requetesAilleurs(page);
  // La commande, lancée sur le serveur de la console, imprime le lien d'invitation superadmin.
  const env: NodeJS.ProcessEnv = { ...process.env, CONSOLE_BASE: BASE_ESSAI, BETTER_AUTH_URL: baseURL };
  delete env.NODE_OPTIONS; // rien du chargeur des essais dans la commande, lancée comme sur le serveur
  const sortie = execFileSync("npm", ["run", "-s", "admin:inviter", "--", SUPERADMIN_ESSAI.courriel], {
    cwd: join(__dirname, ".."),
    env,
    encoding: "utf8",
  });
  const lien = sortie.trim().split("\n").at(-1) ?? "";
  expect(lien.startsWith(`${baseURL}/admin/invitation/`)).toBe(true);
  // L'invitation d'un membre de MEGGA, sur l'admin : la DA de la console ; « Se connecter » mène à l'entrée de l'équipe.
  await page.goto(lien);
  await expect(page.locator(".dossiers:visible")).toHaveCount(1);
  await expect(page.getByRole("link", { name: TA.seConnecter, exact: true })).toHaveAttribute("href", "/admin/connexion?retour=/admin/invitation");
  await page.screenshot({ path: "captures/admin-invitation.png", fullPage: true });
  await rejoindre(page, lien, SUPERADMIN_ESSAI);

  // La vue d'ensemble (toile, Vue.dc.html), d'après le relevé chiffré : la santé, dont les clients à surveiller mènent à Santé ;
  // ni la carte Console, ni l'argent.
  await expect(titre(page, TA.vueEnsemble)).toBeVisible();
  const sante = carte(page, TV.sante);
  await expect(sante).toBeVisible({ timeout: 15_000 });
  await expect(sante.getByRole("link").filter({ hasText: TA.etatsVue.panne() })).toHaveAttribute("href", "/admin/sante"); // une panne de transmission dure
  await expect(sante.getByRole("link").filter({ hasText: TA.etatsVue.silencieux() })).toBeVisible();
  await expect(carte(page, TV.conversations)).toBeVisible();
  await expect(carte(page, TA.console)).toHaveCount(0);
  await expect(page.getByText(TA.cout, { exact: true })).toHaveCount(0);
  await page.screenshot({ path: "captures/admin-vue.png", fullPage: true });

  // « Tout voir » des outils : la liste entière, sa recherche, le retour à la vue.
  const outils = carte(page, TV.outilsAppeles).getByRole("link", { name: TV.toutVoir, exact: true });
  if (await outils.count()) {
    await outils.click();
    await expect(page.getByRole("list", { name: TV.outilsAppelesTitre, exact: true })).toBeVisible();
    await page.getByRole("searchbox", { name: TV.chercherOutil }).fill("zzzz");
    await expect(page.getByText(TV.aucunResultat, { exact: true })).toBeVisible();
    await page.getByRole("link", { name: TV.retourVue, exact: true }).click();
    await expect(carte(page, TV.sante)).toBeVisible();
  }

  // Santé : la panne mène à sa page, dans la barre ; les entreprises s'ouvrent d'office, la plus mal en point d'abord.
  await sante.getByRole("link").filter({ hasText: TA.etatsVue.panne() }).click();
  await expect(titre(page, TV.sante)).toBeVisible();
  await expect(rail(page).getByRole("link", { name: TA.sante, exact: true })).toHaveAttribute("aria-current", "page");
  const entreprises = page.getByRole("button").filter({ hasText: TV.briques.entreprises });
  await expect(entreprises).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button").filter({ hasText: TV.gravites.panne }).first()).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: TV.reglesAlertes, exact: true })).toHaveAttribute("href", "/admin/reglages/alertes");
  // Les soldes des fournisseurs, sous la phrase : un anneau par fournisseur, chacun avec son nom ; l'essai ne branche aucune de
  // leurs sources, ils s'y disent Indisponibles.
  const soldes = page.getByRole("region", { name: TV.soldes.titre, exact: true });
  await expect(soldes).toBeVisible();
  for (const nom of Object.values(TV.soldes.noms)) await expect(soldes.getByRole("img", { name: new RegExp(`^${nom}`) })).toBeVisible();
  await page.screenshot({ path: "captures/admin-sante.png", fullPage: true });
  await (await section(page, TA.vueEnsemble)).click();
  await expect(carte(page, TV.sante)).toBeVisible();

  // Le coût, dans Argent (toile Argent.dc.html) : la carte de tête du mois en cours ; il se lit en entier, devise comprise.
  await (await section(page, TA.argent)).click();
  await expect(titre(page, TA.argent)).toBeVisible();
  const valeurCout = page.locator(".ag-hb").getByText(TA.cout, { exact: true }).locator("xpath=following-sibling::b[1]");
  await expect(valeurCout).toContainText(/\d/);
  expect(await valeurCout.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
  await page.screenshot({ path: "captures/admin-argent.png", fullPage: true });

  // La boulangerie : sa fiche, puis ses versions.
  await (await section(page, TA.entreprises)).click();
  await expect(titre(page, TA.entreprises)).toBeVisible();
  await carteDe(page, BOULANGERIE.entreprise).click();
  await expect(dossierDe(page, BOULANGERIE.entreprise)).toBeVisible();
  await page.screenshot({ path: "captures/admin-client.png", fullPage: true });
  // La croix de la toile ferme le dossier (retour à la liste).
  await expect(page.getByRole("region", { name: BOULANGERIE.entreprise }).getByRole("link", { name: TA.fermerDossier, exact: true })).toHaveAttribute("href", "/admin/entreprises");
  await page.getByRole("link", { name: TA.versions, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/entreprises/${BOULANGERIE.id}/versions$`));

  // Un brouillon d'après la version en service : valider montre ce qui changerait, puis le créer l'ouvre.
  await expect(page.getByText(TA.dApresEnService(1))).toBeVisible();
  await page.getByLabel(TA.changements, { exact: true }).fill(TA.exempleChangements);
  await page.getByRole("button", { name: TA.valider, exact: true }).click();
  await expect(page.getByText(TA.resultatValide(1))).toBeVisible();
  await page.getByRole("button", { name: TA.creerBrouillon }).click();
  await page.getByRole("dialog").getByRole("button", { name: TA.creerBrouillon, exact: true }).click(); // chaque geste se confirme
  await expect(page).toHaveURL(/\/versions\?v=2$/);

  // Jamais essayé, il ne se met en service qu'en forçant ; un essai, et « Mettre en service » vient.
  await expect(page.getByRole("button", { name: TA.forcer })).toBeVisible();
  await expect(page.getByText(TA.essaiConsomme)).toBeVisible();
  await page.getByLabel(TA.votreMessage).fill("Bonjour, vous livrez le dimanche ?");
  await page.getByRole("button", { name: TA.envoyer, exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: TA.envoye })).toContainText(REPONSE_ESSAI, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: TA.forcer })).toHaveCount(0);
  await page.screenshot({ path: "captures/admin-versions.png", fullPage: true });

  // Mettre en service : une confirmation qui dit son effet (le conteneur redémarre).
  await page.getByRole("button", { name: TA.mettreEnService, exact: true }).click();
  const confirmation = page.getByRole("dialog");
  await expect(confirmation).toContainText(TA.mettreEnServiceTitre(2));
  await expect(confirmation).toContainText(TA.effetActiver(2));
  await page.screenshot({ path: "captures/admin-confirmation.png" });
  await confirmation.getByRole("button", { name: TA.mettreEnService, exact: true }).click();
  await expect(page.getByText(TA.enServiceFait(2))).toBeVisible({ timeout: 30_000 });
  const ligne = (n: number) => page.getByRole("row").filter({ has: page.getByRole("link", { name: TA.versionNumero(n), exact: true }) });
  await expect(ligne(2)).toContainText(TA.enService);
  await expect(ligne(1)).not.toContainText(TA.enService);

  // Le journal garde la mise en service sur la boulangerie, faite par le superadmin ; réussie, son dossier ne dit pas de résultat
  // (toile : seulement pour un refus) et sa carte mène au client.
  await (await section(page, TA.journal)).click();
  await expect(titre(page, TA.journal)).toBeVisible();
  const trace = page.getByRole("link").filter({ hasText: TA.actionsJournal["clients.activer"] });
  await expect(trace).toHaveCount(1);
  await trace.click();
  await expect(titre(page, TA.actionsJournal["clients.activer"])).toBeVisible();
  const geste = page.getByRole("article", { name: TA.actionsJournal["clients.activer"] });
  await expect(geste).not.toContainText(TA.reussi);
  await expect(geste.getByRole("link", { name: new RegExp(BOULANGERIE.entreprise) })).toHaveAttribute("href", `/admin/entreprises/${BOULANGERIE.id}`);
  // Refusé seul, dans les Filtres : la mise en service, réussie, quitte la liste.
  await page.getByRole("button", { name: TA.filtres }).click();
  await page.getByRole("dialog", { name: TA.filtres }).getByRole("button", { name: TA.refuseCourt, exact: true }).click();
  await page.getByRole("dialog", { name: TA.filtres }).getByRole("button", { name: TA.appliquer, exact: true }).click();
  await expect(page).toHaveURL(/res=refuse/);
  await expect(trace).toHaveCount(0);
  await page.goto("/admin/journal");
  // La recherche passe par l'adresse ; un mot sans geste vide la liste.
  await page.getByRole("searchbox", { name: TA.chercherGeste }).fill("aucun-geste-ainsi");
  await expect(page.getByText(TA.aucunGesteTrouve)).toBeVisible();
  await page.getByRole("searchbox", { name: TA.chercherGeste }).fill("");
  await expect(trace).toHaveCount(1);
  await page.screenshot({ path: "captures/admin-journal.png", fullPage: true });

  // L'admin n'a plus de menu du compte (lot D5 : Mon compte et Se déconnecter sont dans les Réglages).
  await expect(page.getByRole("button", { name: T.compteEtReglages })).toHaveCount(0);
  // Sur l'adresse de l'équipe, la racine et la page de connexion des clients mènent à l'admin.
  for (const adresse of ["/", "/connexion"]) {
    await page.goto(adresse);
    await expect(page, adresse).toHaveURL(/\/admin$/);
    await expect(titre(page, TA.vueEnsemble)).toBeVisible();
  }
  expect(ailleurs).toEqual([]);
  sessionChef = await page.context().storageState();
});

test("un externe ne voit que son client", async ({ browser, baseURL }) => {
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  const ailleurs = requetesAilleurs(page);
  await (await section(page, TA.equipe)).click();
  await expect(titre(page, TA.equipe)).toBeVisible();
  // Sans invitation, pas d'onglet Invitations, même demandé par l'adresse.
  await page.goto("/admin/equipe?vue=invitations");
  await expect(page.getByRole("tab", { name: TA.invitations })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: TA.membres })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: TA.inviter, exact: true }).click();
  const fenetre = page.getByRole("dialog");

  // Le rôle proposé d'abord est le plus étroit. Coché « Externe », il ne reste que les rôles qui ouvrent un espace, le plus
  // étroit d'abord : Exploitation. L'externe est limité au garage.
  await expect(fenetre.getByRole("radio", { name: TA.roleLecture, exact: true })).toHaveAttribute("aria-checked", "true");
  await fenetre.getByLabel(TA.courriel, { exact: true }).fill(EXTERNE_ESSAI.courriel);
  await fenetre.getByRole("checkbox", { name: TA.externeCase }).click();
  await expect(fenetre.getByRole("radio", { name: TA.roleLecture, exact: true })).toHaveCount(0);
  await expect(fenetre.getByRole("radio", { name: TA.roleExploitation, exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(fenetre.getByText(TA.externeGarde)).toBeVisible();
  for (const d of DROITS_EXTERNE) await expect(fenetre).toContainText(TA.nomsDroits[d]);
  await expect(fenetre.getByRole("radio", { name: TA.tousLesClients })).toBeDisabled();
  await fenetre.getByRole("textbox", { name: TA.uneListe }).fill(GARAGE.id);
  await page.screenshot({ path: "captures/admin-equipe.png", fullPage: true });
  await fenetre.getByRole("button", { name: TA.inviter, exact: true }).click();

  // Le lien, montré une fois : ni Échap ni un clic au-dehors ne le ferment, seulement « Fermer » ; ensuite il n'est plus nulle part.
  const secret = page.getByRole("dialog");
  await expect(secret).toContainText(TA.secretTitre);
  const lien = (await secret.getByText(/\/admin\/invitation\/\S+/).innerText()).trim();
  // Le lien d'un client mène à l'espace client (app.localhost), vérifié plus bas.
  await page.keyboard.press("Escape");
  await expect(secret).toBeVisible();
  await secret.getByRole("button", { name: TA.fermer, exact: true }).click();
  await expect(secret).toBeHidden();
  await expect(page.getByText(lien)).toHaveCount(0);
  // L'invitation en attente, dans l'onglet Invitations puis en fiche glissée : son rôle, son état.
  await page.getByRole("tab", { name: TA.invitations }).click();
  await page.getByRole("link").filter({ hasText: EXTERNE_ESSAI.courriel }).click();
  const enAttente = page.getByRole("dialog", { name: TQ.invitation });
  await expect(enAttente).toContainText(TA.invitationEnAttente);
  await expect(enAttente).toContainText(TA.roleExploitation);
  // Au téléphone, la fiche prend tout l'écran, sans défilement de côté ; son retour ramène le tableau, l'onglet gardé.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await deborde(page)).toBe(false);
  await enAttente.getByRole("link", { name: TA.retourEquipe, exact: true }).click();
  await expect(enAttente).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/equipe\?vue=invitations$/);
  await page.setViewportSize({ width: 1440, height: 900 });

  // L'externe, dans son propre navigateur : il rejoint par le lien, qui mène à l'espace client (app.localhost, comme
  // app.megga.ai en ligne), et il y reste connecté.
  const APP = new URL(baseURL!).origin.replace("//localhost", "//app.localhost");
  expect(lien.startsWith(`${APP}/admin/invitation/`), lien).toBe(true);
  const contexte = await navigateur(browser, baseURL);
  const externe = await contexte.newPage();
  const ailleursExterne = requetesAilleurs(externe);
  // Son invitation garde la DA de l'espace client ; « Se connecter » mène à la connexion des clients.
  await externe.goto(lien);
  await expect(externe.getByRole("heading", { name: TA.invitationTitreClient(GARAGE.entreprise), exact: true })).toBeVisible();
  await expect(externe.locator(".dossiers")).toHaveCount(0);
  await expect(externe.getByRole("link", { name: TA.seConnecter, exact: true })).toHaveAttribute("href", "/connexion?retour=/admin/invitation");
  // Un client d'une seule entreprise arrive dans l'espace de celle-ci, jamais dans la vue d'ensemble ; /admin l'y renvoie aussi.
  await rejoindre(externe, lien, EXTERNE_ESSAI, new RegExp(`^${APP}/accueil/${GARAGE.id}$`), TA.invitationTitreClient(GARAGE.entreprise));
  await externe.goto(`${APP}/admin`);
  await expect(externe).toHaveURL(new RegExp(`^${APP}/accueil/${GARAGE.id}$`));
  // L'adresse de l'admin (sans session ici) ne lui ouvre rien : l'entrée de l'équipe.
  await externe.goto("/admin/entreprises");
  await expect(externe).toHaveURL(/\/admin\/connexion$/);
  // L'entrée de l'équipe ne vit pas sur l'espace client : l'adresse de l'admin.
  await externe.goto(`${APP}/admin/connexion`);
  await expect(externe).toHaveURL(new RegExp(`^${new URL(baseURL!).origin}/admin/connexion$`));

  // L'admin lui est fermée : chaque page le renvoie à son espace, sans jamais dessiner le rail de l'admin ni rien d'un autre client.
  for (const adresse of ["/admin/entreprises", `/admin/entreprises/${BOULANGERIE.id}/argent`, `/admin/entreprises/${GARAGE.id}`, `/admin/entreprises/${BOULANGERIE.id}`, "/admin/equipe", "/admin/reglages/compte"]) {
    await externe.goto(`${APP}${adresse}`);
    await expect(externe, adresse).toHaveURL(new RegExp(`^${APP}/accueil/${GARAGE.id}$`));
    await expect(rail(externe)).toHaveCount(0);
    await expect(externe.getByText(BOULANGERIE.entreprise)).toHaveCount(0);
  }
  // Son compte est dans son espace (« Mon compte » du menu) : essayé par tests/espace.test.ts et tests/arrivee.test.ts.
  // Seule l'adresse de renvoi est vérifiée ici : l'espace s'essaie dans espace.spec.ts, et, ouvert par l'invitation du dossier, dans
  // le parcours suivant.

  // Par la route elle-même, avec la bonne origine : 403, faute du droit.
  // Depuis le navigateur, sur l'espace client : la résolution de app.localhost est celle de Chromium, pas celle du système.
  const refus = await externe.evaluate(async (url) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    return { statut: r.status, corps: await r.json() };
  }, `${APP}/api/admin/clients/${GARAGE.id}/versions/1/activer`);
  expect(refus.statut).toBe(403);
  expect(refus.corps.erreur).toBe(TA.sansDroit);
  expect(ailleursExterne).toEqual([]);
  expect(ailleurs).toEqual([]);
  await contexte.close();
  await chef.close();
});

test("une entreprise invitée depuis son dossier ouvre son espace, l'aide, les applications et ses clés", async ({ browser, baseURL }) => {
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  await page.goto(`/admin/entreprises/${BOULANGERIE.id}/acces`);
  const dossier = page.getByRole("region", { name: BOULANGERIE.entreprise });
  await dossier.getByRole("button", { name: TA.inviterEntreprise, exact: true }).click();
  const fenetre = page.getByRole("dialog");
  await expect(fenetre).toContainText(TA.inviterEntrepriseSous(BOULANGERIE.entreprise));
  await fenetre.getByLabel(TA.courriel, { exact: true }).fill(CLIENTE_ESSAI.courriel);
  await fenetre.getByRole("button", { name: TA.inviter, exact: true }).click();
  const lien = (await page.getByRole("dialog").getByText(/\/admin\/invitation\/\S+/).innerText()).trim();
  expect(lien.startsWith(`${APP}/admin/invitation/`), lien).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: TA.fermer, exact: true }).click();

  const contexte = await navigateur(browser, baseURL);
  const cliente = await contexte.newPage();
  const ailleurs = requetesAilleurs(cliente);
  await rejoindre(cliente, lien, CLIENTE_ESSAI, new RegExp(`^${APP}/accueil/${BOULANGERIE.id}$`), TA.invitationTitreClient(BOULANGERIE.entreprise));

  // Rien n'est encore proposé par MEGGA : la page le dit.
  await cliente.getByRole("link", { name: T.menuApplications, exact: true }).click();
  await expect(cliente.getByText(T.aucuneApplicationProposee)).toBeVisible();

  // Une clé : montrée une fois, puis dans la liste sans sa valeur ; retirée, elle n'y est plus.
  await cliente.getByRole("link", { name: T.menuCles, exact: true }).click();
  await cliente.getByLabel(T.nomDuLogiciel).fill("Site Web");
  await cliente.getByRole("button", { name: T.creerCle, exact: true }).click();
  await cliente.getByRole("dialog").getByRole("button", { name: T.creerCle, exact: true }).click();
  const secret = cliente.getByRole("dialog").filter({ hasText: T.cleUneFois });
  const cle = (await secret.getByText(/^mga_\S+$/).innerText()).trim();
  await secret.getByRole("button", { name: TA.fermer, exact: true }).click();
  await expect(cliente.getByText("site-web", { exact: true })).toBeVisible();
  await expect(cliente.getByText(cle)).toHaveCount(0);
  await cliente.getByRole("button", { name: T.retirerCle, exact: true }).last().click();
  await expect(cliente.getByRole("dialog")).toContainText(T.retirerCleQuestion("site-web"));
  await cliente.getByRole("dialog").getByRole("button", { name: T.retirerCle, exact: true }).click();
  await expect(cliente.getByText("site-web", { exact: true })).toHaveCount(0);

  // L'aide est dans le menu du compte ; l'espace d'une autre entreprise reste introuvable.
  await cliente.goto(`${APP}/accueil/${BOULANGERIE.id}/aide`);
  await expect(cliente.getByRole("heading", { name: T.aide, level: 1, exact: true })).toBeVisible();
  await cliente.goto(`${APP}/accueil/${GARAGE.id}/cles`);
  await expect(titre(cliente, INTROUVABLE)).toBeVisible();
  expect(ailleurs).toEqual([]);
  await contexte.close();
  await chef.close();
});

test("l'entreprise demande un forfait depuis son espace ; MEGGA le voit et y répond", async ({ browser, baseURL }) => {
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  const espace = new URL(baseURL!).origin.replace("//localhost", "//app.localhost");
  const contexte = await navigateur(browser, baseURL);
  // Sa propre adresse, comme plus bas : trois connexions en dix secondes au plus par adresse.
  await contexte.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.67" });
  const externe = await contexte.newPage();
  await externe.goto(`${espace}/connexion`);
  await parEmail(externe);
  await externe.getByLabel(T.courriel).fill(EXTERNE_ESSAI.courriel);
  await externe.getByLabel(T.motDePasse, { exact: true }).fill(EXTERNE_ESSAI.motDePasse);
  await externe.getByRole("button", { name: TC.continuer, exact: true }).click();
  await expect(externe).toHaveURL(new RegExp(`^${espace}/accueil/${GARAGE.id}$`));
  await externe.goto(`${espace}/accueil/${GARAGE.id}/abonnement`);
  const offres = externe.getByTestId("offres");
  await offres.getByLabel(T.offresRythmes.annuel).check();
  const demander = offres.getByRole("button", { name: /^Demander le forfait / }).last();
  const nom = (await demander.getAttribute("aria-label"))!.replace("Demander le forfait ", "");
  await externe.screenshot({ path: "captures/espace-offres.png", fullPage: true });
  await demander.click();
  await expect(offres.getByRole("status")).toContainText(`Vous avez demandé le forfait ${nom}, annuel, le `);
  await expect(offres.getByRole("status")).toBeFocused(); // le bouton cliqué a disparu
  await externe.setViewportSize({ width: 390, height: 844 });
  expect(await deborde(externe)).toBe(false);
  await externe.screenshot({ path: "captures/espace-offres-390.png", fullPage: true });

  // MEGGA : dans les forfaits, puis dans le dossier de l'entreprise, où la demande s'écarte.
  await page.goto("/admin/argent/forfaits");
  await expect(page.getByTestId("demandes-forfait")).toContainText(`${GARAGE.entreprise}, ${nom}, `);
  await page.screenshot({ path: "captures/admin-demandes.png", fullPage: true });
  // Le catalogue dit lesquels les entreprises voient, et se règle là.
  await page.getByRole("button", { name: TA.ajouterForfait, exact: true }).click();
  await expect(page.getByRole("checkbox", { name: TA.forfaitPropose }).first()).toBeChecked();
  await page.screenshot({ path: "captures/admin-catalogue.png", fullPage: true });
  await page.getByRole("button", { name: TA.annuler, exact: true }).first().click();
  await page.getByTestId("demandes-forfait").getByRole("link", { name: GARAGE.entreprise }).click();
  const demande = page.getByTestId("demande-forfait");
  await expect(demande).toContainText(nom);
  await page.screenshot({ path: "captures/admin-demande.png", fullPage: true });
  await demande.getByRole("button", { name: TE.ecarterDemande, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: TE.ecarterDemande, exact: true }).click();
  await expect(demande).toHaveCount(0);
  await externe.reload();
  await expect(offres.getByRole("status")).toBeEmpty();
  await contexte.close();
  await chef.close();
});

test("une entreprise sous contrat, payée sur facture : MEGGA l'ouvre, le client lit sa facture, le virement se note", async ({ browser, baseURL }) => {
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  const ailleurs = requetesAilleurs(page);
  // L'adresse où part la facture, dans la fiche.
  const fiche = await page.evaluate(
    async (url) => (await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ responsable_email: "compta@garage.test" }) })).status,
    `/api/admin/clients/${GARAGE.id}/fiche`,
  );
  expect(fiche).toBe(200);

  await page.goto(`/admin/entreprises/${GARAGE.id}/argent`);
  await page.getByRole("button", { name: TE.etablirContrat, exact: true }).click();
  const contrat = page.getByRole("dialog", { name: TE.contrat });
  await contrat.getByLabel(/^Prix par mois/).fill("3500");
  await contrat.getByLabel(TE.conversationsMois).fill("5000");
  await contrat.getByLabel(/^Mise en service/).fill("2500");
  await contrat.getByLabel(TE.echeanceJours).fill("45");
  await contrat.getByLabel(TE.bonDeCommande).fill("PO-2027-014");
  await page.screenshot({ path: "captures/admin-contrat.png", animations: "disabled" });
  await contrat.getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(contrat).toBeHidden();
  await expect(page.getByRole("button", { name: TE.modifierContrat, exact: true })).toBeVisible();
  await expect(page.getByText("PO-2027-014", { exact: true })).toBeVisible();

  // Payé sur facture : la fenêtre montre ce qui partira, à qui et l'échéance du contrat ; la première facture porte aussi la
  // mise en service.
  await page.getByRole("button", { name: TE.payerSurFacture, exact: true }).click();
  const facturer = page.getByRole("dialog", { name: TE.payerSurFacture });
  for (const vu of [/3.500,00 USD par mois/, /2.500,00/, /6.000,00/, "compta@garage.test", TE.joursN(45)]) await expect(facturer).toContainText(vu);
  await page.screenshot({ path: "captures/admin-facturer.png", animations: "disabled" });
  await facturer.getByRole("button", { name: TE.envoyerFacture, exact: true }).click();
  await expect(facturer).toBeHidden();
  await expect(page.getByText("ESSAI-0001", { exact: false })).toContainText(/6.000,00/);
  await expect(page.getByText(TE.encaissements.facture, { exact: true })).toBeVisible();
  await page.screenshot({ path: "captures/admin-factures.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await deborde(page)).toBe(false);
  await page.screenshot({ path: "captures/admin-factures-390.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Le client, dans son espace : sa facture à régler, sans carte à saisir.
  const APP = new URL(baseURL!).origin.replace("//localhost", "//app.localhost");
  const contexte = await navigateur(browser, baseURL);
  // Sa propre adresse : le parcours de la suspension, plus bas, compte ses trois connexions en dix secondes sur ADRESSE.
  await contexte.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.66" });
  const externe = await contexte.newPage();
  await externe.goto(`${APP}/connexion`);
  await parEmail(externe);
  await externe.getByLabel(T.courriel).fill(EXTERNE_ESSAI.courriel);
  await externe.getByLabel(T.motDePasse, { exact: true }).fill(EXTERNE_ESSAI.motDePasse);
  await externe.getByRole("button", { name: TC.continuer, exact: true }).click();
  await expect(externe).toHaveURL(new RegExp(`^${APP}/accueil/${GARAGE.id}$`));
  await externe.goto(`${APP}/accueil/${GARAGE.id}/abonnement`);
  await expect(externe.getByRole("heading", { name: T.facturesTitre })).toBeVisible();
  await expect(externe.getByRole("link", { name: /^Régler ESSAI-0001/ })).toHaveAttribute("href", "https://invoice.stripe.com/i/essai");
  await expect(externe.getByText(T.parFacture)).toBeVisible();
  await externe.screenshot({ path: "captures/espace-abonnement-factures.png", fullPage: true });
  await externe.setViewportSize({ width: 390, height: 844 });
  expect(await deborde(externe)).toBe(false);
  await externe.screenshot({ path: "captures/espace-abonnement-factures-390.png", fullPage: true });
  await contexte.close();

  // Un nouveau prix : la fenêtre dit ce que Stripe encaissera avant d'enregistrer ; la mise en service ne se refacture pas.
  await page.getByRole("button", { name: TE.modifierContrat, exact: true }).click();
  await contrat.getByLabel(/^Prix par mois/).fill("4200");
  await expect(contrat.getByRole("status")).toContainText(/4.200,00 USD par mois/);
  await expect(contrat.getByRole("status")).not.toContainText("mise en service");
  await page.screenshot({ path: "captures/admin-contrat-prix.png", animations: "disabled" });
  await contrat.getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(contrat).toBeHidden();
  await expect(page.getByText(/4.200,00/).first()).toBeVisible();

  // Le virement arrivé, puis la fin prévue et son annulation.
  await page.getByRole("button", { name: TE.paiementRecu, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: TE.paiementRecu, exact: true }).click();
  await expect(page.getByText(TE.statutsFacture.payee, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: TE.paiementRecu, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: TE.resilier, exact: true }).click();
  const resilier = page.getByRole("dialog", { name: TE.resilierTitre });
  await expect(resilier).toContainText(TE.agentContinue);
  await page.screenshot({ path: "captures/admin-resilier.png", animations: "disabled" });
  await resilier.getByRole("button", { name: TE.resilier, exact: true }).click();
  await expect(page.getByText(TE.finPrevue, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: TE.annulerResiliation, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: TE.annulerResiliation, exact: true }).click();
  await expect(page.getByRole("button", { name: TE.resilier, exact: true })).toBeVisible();
  await expect(page.getByText(TE.finPrevue, { exact: true })).toHaveCount(0);
  expect(ailleurs).toEqual([]);
  await chef.close();
});

test("un compte ordinaire reçoit la page introuvable sur /admin", async ({ page, baseURL }) => {
  // Une adresse à lui : le parcours suivant fait trois connexions de l'adresse commune (ADRESSE), et Better Auth n'en admet pas
  // une quatrième dans les dix secondes.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.67" });
  const ailleurs = requetesAilleurs(page);
  // Un compte sans clone ni entreprise, créé sur l'espace client : la racine l'envoie à l'admin, où sa session n'existe pas.
  await poster(page, "/sign-up/email", { name: ORDINAIRE_ESSAI.entreprise, email: ORDINAIRE_ESSAI.courriel, password: ORDINAIRE_ESSAI.motDePasse });
  await page.goto(`${APP}/`);
  await expect(page).toHaveURL(`${new URL(baseURL!).origin}/admin/connexion`);

  // Connecté par l'entrée de l'équipe, /admin reste la page introuvable (en production, son statut peut être 200 : c'est le
  // contenu qui compte).
  expect(await connexion(page, ORDINAIRE_ESSAI.courriel, ORDINAIRE_ESSAI.motDePasse)).toBe(200);
  await expect(titre(page, INTROUVABLE)).toBeVisible();
  await page.goto("/admin");
  await expect(titre(page, INTROUVABLE)).toBeVisible();
  await expect(rail(page)).toHaveCount(0);
  await expect(titre(page, TA.vueEnsemble)).toHaveCount(0);
  expect(ailleurs).toEqual([]);
});

test("le compte d'un client, suspendu depuis l'onglet Accès, ne se connecte plus", async ({ browser, baseURL }) => {
  const motif = "Essai de suspension";
  // Le compte d'un client (l'externe du garage, du parcours d'avant), connecté dans son propre navigateur, sur l'espace client.
  const APP = new URL(baseURL!).origin.replace("//localhost", "//app.localhost");
  const contexte = await navigateur(browser, baseURL);
  const externe = await contexte.newPage();
  const seConnecter = async () => {
    await externe.goto(`${APP}/connexion`);
    await parEmail(externe);
    await externe.getByLabel(T.courriel).fill(EXTERNE_ESSAI.courriel);
    await externe.getByLabel(T.motDePasse, { exact: true }).fill(EXTERNE_ESSAI.motDePasse);
    await externe.getByRole("button", { name: TC.continuer, exact: true }).click();
  };
  const session = async () => (await externe.request.get(`${APP}/api/auth/get-session`)).json();
  await seConnecter();
  await expect(externe).toHaveURL(new RegExp(`^${APP}/accueil/${GARAGE.id}$`));
  expect(await session()).toMatchObject({ user: { email: EXTERNE_ESSAI.courriel } });

  // Le superadmin le trouve dans l'onglet Accès du garage (Comptes fondus dans le dossier du client, lot D5) : son e-mail, sa
  // double authentification, sa dernière connexion ; il le suspend par le « … » de sa ligne, avec un motif.
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  await page.goto("/admin/entreprises");
  await carteDe(page, GARAGE.entreprise).click();
  await page.getByRole("main").getByRole("link", { name: TA.acces, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/entreprises/${GARAGE.id}/acces$`));
  const dossier = page.getByRole("region", { name: GARAGE.entreprise });
  await expect(dossier).toContainText(TA.compteEtat(EXTERNE_ESSAI.courriel, TA.sansDoubleAuthentification));
  await page.screenshot({ path: "captures/admin-acces.png", fullPage: true });
  await dossier.getByRole("button", { name: TA.gestesPour(EXTERNE_ESSAI.nom) }).click();
  await page.getByRole("menuitem", { name: TA.suspendre, exact: true }).click();
  const fenetre = page.getByRole("dialog");
  await expect(fenetre).toContainText(TA.suspendreTitre(EXTERNE_ESSAI.nom));
  await fenetre.getByLabel(TA.motif, { exact: true }).fill(motif);
  await fenetre.getByRole("button", { name: TA.suspendre, exact: true }).click();
  await expect(dossier).toContainText(TA.compteEtat(EXTERNE_ESSAI.courriel, TA.suspenduMinuscule));

  // Ses sessions sont fermées tout de suite ; il ne se reconnecte pas, et lit pourquoi.
  expect(await session()).toBeNull();
  await seConnecter();
  await expect(externe.getByText(T.compteSuspendu)).toBeVisible();

  // Réactivé (la question, puis Réactiver), il se reconnecte.
  await dossier.getByRole("button", { name: TA.gestesPour(EXTERNE_ESSAI.nom) }).click();
  await page.getByRole("menuitem", { name: TA.reactiver, exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(TA.reactiverTitre(EXTERNE_ESSAI.nom));
  await page.getByRole("dialog").getByRole("button", { name: TA.reactiver, exact: true }).click();
  await expect(dossier).toContainText(TA.compteEtat(EXTERNE_ESSAI.courriel, TA.sansDoubleAuthentification));
  await seConnecter();
  await expect(externe).toHaveURL(new RegExp(`^${APP}/accueil/${GARAGE.id}$`));

  // Le pays du garage se change dans l'onglet Identité (toile, Entreprises, E-Identite, .ke-nv-rech) : on tape le début du nom,
  // Entrée prend la Suisse, la barre monte, Enregistrer part, le toast le dit ; la puce de l'en-tête ne fait que le lire.
  await dossier.getByRole("link", { name: TE.identite, exact: true }).click();
  const pays = dossier.getByLabel(TE.pays, { exact: true });
  await pays.click();
  await pays.fill("Suis");
  await pays.press("Enter");
  await dossier.getByRole("button", { name: TE.enregistrer, exact: true }).click();
  await expect(page.getByText(TE.enregistre, { exact: true })).toBeVisible();
  await expect(pays).toHaveValue("Suisse");
  await expect(dossier.getByText("France", { exact: true })).toHaveCount(0);
  await contexte.close();
  await chef.close();
});

test("à 390 et à 800 px, en clair et en Nuit douce", async ({ browser, baseURL }) => {
  const { contexte: chef, page } = await superadmin(browser, baseURL);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(carte(page, TA.sante)).toBeVisible({ timeout: 15_000 });
  // Sur un téléphone, la barre passe en haut, de toute la largeur, sur 64 px (toile Console MEGGA) ; ses sections sont derrière
  // le bouton du menu.
  // La barre passe de 256 à toute la largeur par sa transition (0,2 s, comme la toile) : mesurée une fois arrivée.
  await expect.poll(async () => Math.round((await rail(page).boundingBox())?.width ?? 0)).toBe(390);
  const barre = await rail(page).boundingBox();
  expect(barre?.y).toBeCloseTo(0, 0);
  expect(barre?.height).toBeCloseTo(64, 0);
  expect(await deborde(page)).toBe(false);
  // Les sections de la barre, chacune vers sa page.
  const sections: [string, string][] = [
    [TA.entreprises, TA.entreprises],
    [TA.vueEnsemble, TA.vueEnsemble],
    [TA.argent, TA.argent],
    [TA.journal, TA.journal],
    [TA.equipe, TA.equipe],
    [TA.reglages, TA.reglages],
  ];
  for (const [nom] of sections) await expect(await section(page, nom), nom).toHaveCount(1);
  await expect(page.getByRole("button", { name: T.compteEtReglages })).toHaveCount(0);

  for (const largeur of [390, 800]) {
    await page.setViewportSize({ width: largeur, height: 844 });
    /** La page ne défile pas de côté ; à 800 px, aucun tableau non plus (ses colonnes secondaires se replient). */
    const sansDefilement = async (ou: string) => {
      expect(await deborde(page), `${ou}, ${largeur} px`).toBe(false);
      if (largeur === 800) expect(await tableauxQuiDefilent(page), `${ou}, ${largeur} px`).toEqual([]);
    };

    // Chaque section de la barre mène à sa page ; au téléphone, le menu se referme sur la page ouverte.
    for (const [nom, page1] of sections) {
      await (await section(page, nom)).click();
      await expect(titre(page, page1)).toBeVisible({ timeout: 15_000 });
      // (à 800 px, la barre est celle de l'ordinateur, sans bouton du menu : la toile ne le montre que sous 700.)
      await expect(rail(page).getByRole("button", { name: TA.menu, exact: true, expanded: true }).filter({ visible: true })).toHaveCount(0);
      await sansDefilement(page1);
    }

    // Les vues d'Argent (toile Argent.dc.html) : le mois en cours ; les forfaits (le catalogue, l'abonnement
    // d'un client et la recharge se règlent sans défiler de côté) ; les tarifs ; le parrainage.
    await page.goto("/admin/argent");
    await expect(page.getByRole("heading", { level: 2 }).filter({ hasText: /^\S+ \d{4}$/ })).toBeVisible({ timeout: 15_000 }); // « Novembre 2026 »
    await sansDefilement(TA.mois);
    await page.goto("/admin/argent/forfaits");
    await expect(page.getByRole("heading", { name: TA.abonnerClient })).toBeVisible({ timeout: 15_000 });
    await sansDefilement(TA.forfaits);
    await page.goto("/admin/argent/tarifs");
    await expect(page.getByRole("heading", { name: TA.tarifs, level: 2, exact: true })).toBeVisible({ timeout: 15_000 });
    await sansDefilement(TA.tarifs);
    await page.goto("/admin/argent/parrainage");
    await expect(page.getByRole("heading", { name: TAG.parrainage, level: 2, exact: true })).toBeVisible({ timeout: 15_000 });
    await sansDefilement(TAG.parrainage);

    // Chaque onglet du dossier d'une entreprise installée hors Cloudflare mène à sa page. Trop nombreux pour un téléphone, ils
    // restent sur une seule ligne qui défile du doigt (toile ; choix de Julien, lot D6), sans faire défiler la page de côté.
    await page.goto(`/admin/entreprises/${CHALET.id}`);
    await expect(dossierDe(page, CHALET.entreprise)).toBeVisible();
    const onglets = page.getByRole("main").getByRole("navigation").filter({ has: page.getByRole("link", { name: TA.installation, exact: true }) });
    expect((await onglets.boundingBox())?.height).toBeLessThan(50);
    for (const onglet of [TA.suivi, TE.agent, TA.versions, TA.acces, TE.applications, TA.argent, TA.installation]) {
      const lien = page.getByRole("main").getByRole("link", { name: onglet, exact: true });
      await lien.scrollIntoViewIfNeeded();
      await expect(lien).toBeInViewport();
      await lien.click();
      await expect(lien).toHaveAttribute("aria-current", "page");
      await expect(dossierDe(page, CHALET.entreprise)).toBeVisible();
      await sansDefilement(onglet);
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });

  // La vue d'ensemble à 390 px, en clair puis en Nuit douce : le thème se choisit dans Réglages, Apparence (lot D5).
  await (await section(page, TA.vueEnsemble)).click();
  await expect(carte(page, TA.sante)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const fond = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const clair = await fond();
  await page.screenshot({ path: "captures/admin-telephone.png", fullPage: true });
  await (await section(page, TA.reglages)).click();
  await page.getByRole("link").filter({ hasText: TA.apparence }).click();
  await expect(titre(page, TA.apparence)).toBeVisible();
  await page.getByRole("radio", { name: T.themeSombre, exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "douce");
  expect(await fond()).not.toBe(clair);
  expect(await deborde(page)).toBe(false);
  await (await section(page, TA.vueEnsemble)).click();
  await expect(carte(page, TA.sante)).toBeVisible();
  expect(await deborde(page)).toBe(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: "captures/admin-sombre.png", fullPage: true });
  await chef.close();
});

/** Un PNG fabriqué ici : largeur × hauteur pixels, un dégradé (en paysage, pour que le recadrage au centre ait à faire). */
function png(largeur: number, hauteur: number): Buffer {
  const morceau = (type: string, donnees: Buffer) => {
    const longueur = Buffer.alloc(4);
    longueur.writeUInt32BE(donnees.length);
    const corps = Buffer.concat([Buffer.from(type, "ascii"), donnees]);
    const somme = Buffer.alloc(4);
    somme.writeUInt32BE(crc32(corps));
    return Buffer.concat([longueur, corps, somme]);
  };
  const entete = Buffer.alloc(13);
  entete.writeUInt32BE(largeur, 0);
  entete.writeUInt32BE(hauteur, 4);
  entete.set([8, 2, 0, 0, 0], 8); // 8 bits, RVB
  const lignes = Buffer.alloc((largeur * 3 + 1) * hauteur);
  for (let y = 0; y < hauteur; y++) {
    for (let x = 0; x < largeur; x++) lignes.set([Math.round((255 * x) / largeur), 120, Math.round((255 * y) / hauteur)], y * (largeur * 3 + 1) + 1 + x * 3);
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, morceau("IHDR", entete), morceau("IDAT", deflateSync(lignes)), morceau("IEND", Buffer.alloc(0))]);
}

// Le dernier parcours : il change le mot de passe du superadmin, ferme sa session et pose sa double authentification ; aucun ne
// reprend sessionChef après lui.
test("le superadmin règle son compte dans les Réglages : nom, photo, mot de passe, double authentification ; l'entrée de l'équipe", async ({ browser, baseURL }) => {
  // Une adresse à lui : le parcours d'un compte suspendu vient de faire trois connexions de l'adresse commune (ADRESSE), et
  // Better Auth n'en admet pas une quatrième dans les dix secondes.
  expect(sessionChef, "la session du premier parcours").toBeDefined();
  const autreAdresse = { "x-forwarded-for": "198.51.100.66" };
  const chef = await browser.newContext({ baseURL, locale: "fr-FR", viewport: { width: 1440, height: 900 }, storageState: sessionChef, extraHTTPHeaders: autreAdresse });
  const page = await chef.newPage();
  await page.goto("/admin");
  await expect(titre(page, TA.vueEnsemble)).toBeVisible();
  const ailleurs = requetesAilleurs(page);
  /** La question qui suit un geste (une seconde fenêtre, par-dessus la sienne) : son bouton. */
  const question = (texte: string, bouton: string) => page.getByRole("dialog").filter({ hasText: texte }).getByRole("button", { name: bouton, exact: true });

  // L'engrenage du rail ouvre les Réglages ; sur un grand cadre, Mon compte s'ouvre à côté de la liste.
  await (await section(page, TA.reglages)).click();
  await expect(titre(page, TA.reglages)).toBeVisible();
  const reglages = page.getByRole("region", { name: TA.reglages });
  for (const ligne of [T.monCompte, TA.apparence, TA.alertes, TA.destinations]) await expect(reglages.getByRole("link").filter({ hasText: ligne })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: SUPERADMIN_ESSAI.nom, level: 2 })).toBeVisible();
  await page.goto("/admin/reglages/compte");
  await expect(titre(page, SUPERADMIN_ESSAI.nom)).toBeVisible();
  await expect(page.getByText(SUPERADMIN_ESSAI.courriel, { exact: true })).toBeVisible();
  await expect(page.getByText(TA.maintenantCetAppareil)).toBeVisible();

  /**
   * La preuve d'identité, si elle s'ouvre (la dernière a plus de 10 minutes) : sans clé ni application, le code reçu par
   * e-mail, lu une fois la ligne « Code envoyé à » écrite ; puis la fenêtre du geste (attendu) s'ouvre d'elle-même.
   */
  const prouverSiDemande = async (geste: () => Promise<void>, attendu: ReturnType<Page["getByRole"]>) => {
    const avant = await codeRecu(SUPERADMIN_ESSAI.courriel).catch(() => undefined); // le code d'un e-mail d'avant
    await geste();
    const preuve = page.getByRole("dialog").filter({ hasText: TS.preuveTitre });
    await expect(preuve.or(attendu).first()).toBeVisible();
    if (await preuve.isVisible()) {
      await expect(preuve.getByText(TC.codeEnvoyeA, { exact: false })).toBeVisible();
      await preuve.getByLabel(TS.codeRecu, { exact: true }).fill(await codeRecu(SUPERADMIN_ESSAI.courriel, avant));
      await preuve.getByRole("button", { name: TC.valider, exact: true }).click();
    }
    await expect(attendu).toBeVisible();
  };
  /** Les fenêtres finissent d'entrer ou de sortir avant une capture. */
  const calme = () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  /** Le toast d'après un geste. */
  const toast = (texte: string) => page.getByRole("status").filter({ hasText: texte });

  // Le nom, dans sa fenêtre (après la preuve) : sans question, le toast, puis la tête du dossier le montre.
  await prouverSiDemande(() => page.getByRole("button", { name: TA.changerNom }).click(), page.getByRole("dialog").filter({ hasText: TA.nom }).getByLabel(TA.nom, { exact: true }));
  await page.getByRole("dialog").getByLabel(TA.nom, { exact: true }).fill("Chef Renommé");
  await page.getByRole("dialog").getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(toast(TA.nomEnregistre)).toBeVisible();
  await expect(titre(page, "Chef Renommé")).toBeVisible();

  // La photo : dans le rond, agrandie à la jauge, déplacée aux flèches ; le cadre vu, réduit dans le navigateur, puis en tête du
  // dossier et dans la liste de l'équipe. La preuve vaut encore : la fenêtre s'ouvre tout de suite.
  await page.getByRole("button", { name: TA.changerPhoto }).click();
  await expect(page.getByRole("dialog").getByRole("slider", { name: TA.zoom })).toBeDisabled();
  await page.locator("#compte-photo").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png(640, 400) });
  await page.getByRole("dialog").getByRole("slider", { name: TA.zoom }).fill("200");
  await page.getByRole("dialog").getByRole("group", { name: TA.photo }).press("ArrowLeft");
  await calme();
  await page.screenshot({ path: "captures/admin-photo-recadrer.png" });
  await page.getByRole("dialog").getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(toast(TA.photoEnregistree)).toBeVisible();
  const photo = page.getByRole("article").locator("header img");
  await expect(photo).toHaveAttribute("src", /^\/api\/compte\/photo\/[^/?]+\?v=[0-9a-f]{12}$/);
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(256);
  const adresse = (await photo.getAttribute("src")) ?? "";
  await page.screenshot({ path: "captures/admin-mon-compte.png", fullPage: true });
  // Sans session, la photo ne se sert pas.
  const anonyme = await browser.newContext({ baseURL, extraHTTPHeaders: autreAdresse });
  expect((await anonyme.request.get(adresse)).status()).toBe(401);
  await anonyme.close();
  await (await section(page, TA.equipe)).click();
  await expect(titre(page, TA.equipe)).toBeVisible();
  // Le tableau le nomme par son initiale (toile, Equipe.dc.html : pas de photo dans l'Équipe) ; sa fiche dit « Vous ».
  await page.getByRole("link").filter({ hasText: "Chef Renommé" }).click();
  await expect(page.getByRole("dialog", { name: "Chef Renommé" })).toContainText(TA.vous);

  // Le téléphone, en clair : le dossier en plein écran, la page ne défile pas de côté ; le compte, dans le menu de la barre, mène aux Réglages.
  await page.goto("/admin/reglages/compte");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(titre(page, "Chef Renommé")).toBeVisible();
  expect(await deborde(page)).toBe(false);
  await page.screenshot({ path: "captures/admin-mon-compte-telephone.png", fullPage: true });
  await page.goto("/admin/journal");
  await (await section(page, TA.reglages)).click();
  await expect(titre(page, TA.reglages)).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Les alertes : une règle neuve dans sa fenêtre (la mesure sur toute la largeur), enregistrée sans question, le toast.
  await page.goto("/admin/reglages/alertes");
  await expect(titre(page, TA.alertes)).toBeVisible();
  await page.getByRole("button", { name: TA.ajouterRegle, exact: true }).click();
  const regle = page.getByRole("dialog").filter({ hasText: TA.nouvelleRegle });
  await expect(regle.getByRole("combobox", { name: TA.mesure })).toBeVisible();
  await calme();
  await page.screenshot({ path: "captures/admin-regle.png" });
  await regle.getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(toast(TA.reglesEnregistrees)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Les destinations : un e-mail ajouté sans question (le toast) ; une adresse web, et sa clé de signature montrée une fois ;
  // puis l'e-mail retiré par le « … » de sa ligne, après la question.
  await page.goto("/admin/reglages/destinations");
  await expect(titre(page, TA.destinations)).toBeVisible();
  const nouvelle = page.getByRole("dialog").filter({ hasText: TA.nouvelleDestination });
  await page.getByRole("button", { name: TA.ajouter, exact: true }).click();
  await nouvelle.getByLabel(TA.adresse, { exact: true }).fill("veille@megga.test");
  await nouvelle.getByRole("button", { name: TA.ajouterDestination, exact: true }).click();
  await expect(toast(TA.destinationAjoutee)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("veille@megga.test")).toBeVisible();
  await page.getByRole("button", { name: TA.ajouter, exact: true }).click();
  await nouvelle.getByRole("combobox", { name: TA.genre }).click();
  await page.getByRole("option", { name: TA.genresDestination.web, exact: true }).click();
  await nouvelle.getByLabel(TA.adresse, { exact: true }).fill("https://veille.megga.test/alertes");
  await nouvelle.getByRole("button", { name: TA.ajouterDestination, exact: true }).click();
  const secret = page.getByRole("dialog").filter({ hasText: TA.secretTitre });
  await expect(secret.getByText(TA.cleSignatureCourte, { exact: true })).toBeVisible();
  await expect(secret.getByText(TA.secretUneFois)).toHaveCount(0);
  await calme();
  await page.screenshot({ path: "captures/admin-destination-secret.png" });
  await secret.getByRole("button", { name: TA.fermer, exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: TA.gestesPour("E-mail, veille@megga.test"), exact: true }).click();
  await page.getByRole("menuitem", { name: TA.retirer, exact: true }).click();
  await question("veille@megga.test", TA.retirer).click();
  await expect(toast(TA.destinationRetiree)).toBeVisible();
  await expect(page.getByText("veille@megga.test")).toHaveCount(0);

  // En Graphite et au téléphone : la fenêtre d'une destination, puis celle d'une règle ; le clair revient ensuite.
  await page.goto("/admin/reglages/apparence");
  await page.getByRole("radio", { name: T.themeSombre, exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "douce");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/reglages/destinations");
  await page.getByRole("button", { name: TA.ajouter, exact: true }).click();
  await expect(nouvelle).toBeVisible();
  expect(await deborde(page)).toBe(false);
  await calme();
  await page.screenshot({ path: "captures/admin-destination-telephone-sombre.png" });
  await nouvelle.getByRole("button", { name: TA.annuler, exact: true }).click();
  await page.goto("/admin/reglages/alertes");
  await page.getByRole("button", { name: TA.ajouterRegle, exact: true }).click();
  await expect(regle).toBeVisible();
  await calme();
  await page.screenshot({ path: "captures/admin-regle-telephone-sombre.png" });
  await regle.getByRole("button", { name: TA.annuler, exact: true }).click();
  await page.goto("/admin/reglages/compte");
  await page.getByRole("button", { name: TA.changerPhoto }).click();
  await expect(page.getByRole("dialog").getByRole("slider", { name: TA.zoom })).toBeVisible();
  await calme();
  await page.screenshot({ path: "captures/admin-photo-telephone-sombre.png" });
  await page.getByRole("dialog").getByRole("button", { name: TA.annuler, exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await calme();
  await page.screenshot({ path: "captures/admin-mon-compte-sombre.png" });
  await page.goto("/admin/reglages/apparence");
  await page.getByRole("radio", { name: T.themeClair, exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto("/admin/reglages/compte");

  // Le mot de passe, dans sa fenêtre : l'ancien exigé ; puis se déconnecter (en bas des Réglages) et revenir avec le nouveau.
  const nouveau = "essai-admin-2026-nouveau";
  await page.getByRole("button", { name: TA.changerMotDePasse }).click();
  const fenetre = page.getByRole("dialog");
  await fenetre.getByLabel(TA.motDePasseActuel).fill(SUPERADMIN_ESSAI.motDePasse);
  await fenetre.getByLabel(TA.nouveauMotDePasse).fill(nouveau);
  await fenetre.getByLabel(TA.confirmerMotDePasse).fill(nouveau);
  await fenetre.getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await expect(toast(TA.motDePasseChange)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: T.seDeconnecter, exact: true }).click();
  await question(T.confirmerDeconnexion, T.seDeconnecter).click(); // chaque geste se confirme
  await expect(page).toHaveURL(/\/admin\/connexion$/);

  // L'entrée de l'équipe, puis tout droit à l'admin.
  await entree(page);
  await page.screenshot({ path: "captures/admin-entree.png" });
  const codePreuve = await codeRecu(SUPERADMIN_ESSAI.courriel); // celui de la preuve d'identité, plus haut
  expect(await connexion(page, SUPERADMIN_ESSAI.courriel, nouveau)).toBe(200);
  // Sans clé d'accès ni application : le code reçu par e-mail, puis l'admin (décision de Julien du 29.11.2026).
  await expect(page).toHaveURL(/\/admin\/connexion\/code-mail$/);
  await expect(page.getByRole("heading", { name: TA.codeMailTitre, level: 1 })).toBeVisible();
  await page.getByLabel(TA.codeMailChamp, { exact: true }).fill(await codeRecu(SUPERADMIN_ESSAI.courriel, codePreuve));
  await page.getByRole("button", { name: TC.verifier, exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(titre(page, TA.vueEnsemble)).toBeVisible();
  await page.goto("/admin/reglages/compte");
  await expect(titre(page, "Chef Renommé")).toBeVisible();

  // La double authentification, posée depuis Mon compte : le mot de passe, le code, les codes de secours ; « Active » ensuite.
  // L'entrée de l'équipe finit alors sur son code, puis l'admin.
  // Une session neuve : la preuve d'abord, comme sur les autres lignes, puis le mot de passe et le code QR.
  await prouverSiDemande(() => page.getByRole("button", { name: TS.activer, exact: true }).click(), page.getByRole("dialog").getByLabel(TS.motDePasse, { exact: true }));
  await page.getByRole("dialog").getByLabel(TS.motDePasse, { exact: true }).fill(nouveau);
  await page.getByRole("dialog").getByRole("button", { name: TS.activer, exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel(TS.code, { exact: true })).toBeVisible();
  const cle = await page.getByRole("dialog").locator("code").first().innerText();
  await page.getByRole("dialog").getByLabel(TS.code, { exact: true }).fill(await codeDe(cle));
  await page.getByRole("dialog").getByRole("button", { name: TS.verifier, exact: true }).click();
  // Un clic court ne fait rien ; tenu 3 s, le bouton finit.
  const note = page.getByRole("dialog").getByRole("button", { name: TS.codesNotes, exact: true });
  await note.click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(note).toBeVisible();
  await tenir(page, note);
  await expect(toast(TS.activee)).toBeVisible();
  // « Active » en badge plein sur la ligne, devant « Retirer ».
  await expect(page.getByText(TA.active, { exact: true }).filter({ visible: true })).toHaveCount(1);
  await (await section(page, TA.reglages)).click();
  await page.getByRole("button", { name: T.seDeconnecter, exact: true }).click();
  await question(T.confirmerDeconnexion, T.seDeconnecter).click();
  await expect(page).toHaveURL(/\/admin\/connexion$/);
  await entree(page);
  expect(await connexion(page, SUPERADMIN_ESSAI.courriel, nouveau)).toBe(200);
  await expect(page).toHaveURL(/\/admin\/connexion\/code$/);
  await expect(page.locator(".dossiers:visible")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: TC.codeTitre, level: 1 })).toBeVisible();
  await page.screenshot({ path: "captures/admin-entree-code.png" });
  await page.getByLabel(TC.codeAppli, { exact: true }).fill(await codeDe(cle));
  await page.getByRole("button", { name: TC.verifier, exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(titre(page, TA.vueEnsemble)).toBeVisible();
  // L'aperçu de la photo est une adresse blob: du navigateur lui-même, jamais une requête hors de la console.
  expect(ailleurs.filter((url) => !url.startsWith(`blob:${baseURL}/`))).toEqual([]);
  await chef.close();

  // L'entrée, vue d'un navigateur sans session : le clair du site vitrine et le Graphite du logiciel, sur téléphone aussi.
  const sansSession = await browser.newContext({ baseURL, locale: "fr-FR", viewport: { width: 390, height: 844 }, extraHTTPHeaders: autreAdresse });
  const vue = await sansSession.newPage();
  const fond = () => vue.locator(".dossiers:visible").evaluate((m) => getComputedStyle(m).backgroundColor);
  await entree(vue);
  expect(await fond()).toBe("rgb(247, 250, 254)");
  expect(await deborde(vue)).toBe(false);
  await vue.screenshot({ path: "captures/admin-entree-telephone.png" });
  // Rien de choisi : clair, même quand l'appareil est en sombre ; « Comme l'appareil » le suit, et un choix fait se garde.
  await vue.emulateMedia({ colorScheme: "dark" });
  await vue.reload();
  await expect(vue.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await fond()).toBe("rgb(247, 250, 254)");
  await vue.evaluate(() => localStorage.setItem("theme", "sombre"));
  await vue.emulateMedia({ colorScheme: "light" });
  await vue.reload();
  await expect(vue.locator("html")).toHaveAttribute("data-theme", "douce");
  await vue.evaluate(() => localStorage.setItem("theme", "appareil"));
  await vue.reload();
  await expect(vue.locator("html")).toHaveAttribute("data-theme", "light");
  await vue.emulateMedia({ colorScheme: "dark" });
  await vue.reload();
  await expect(vue.locator("html")).toHaveAttribute("data-theme", "douce");
  expect(await fond()).toBe("rgb(18, 20, 22)"); // Graphite, #121416 (toile)
  expect(await deborde(vue)).toBe(false);
  await vue.screenshot({ path: "captures/admin-entree-telephone-sombre.png" });
  await vue.setViewportSize({ width: 1440, height: 900 });
  await vue.screenshot({ path: "captures/admin-entree-sombre.png" });
  await sansSession.close();
});
