import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { type Browser, type BrowserContext, expect, type Page, type Route, test } from "@playwright/test";
import { tenir, tenirTouche } from "./appui";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le client d'une entreprise ouvre son clone depuis son espace, puis le supprime seul, avec la vraie porte (CLONE_DIR) et
// l'atelier d'essai : « Presque fini » et son code, l'étape de sécurité obligatoire (ni « Passer », ni /clone sans elle), une
// session neuve qui ouvre l'espace mais pas le clone, « Supprimer le clone » prouvé par le facteur, le retour connecté dans
// l'espace, puis un clone rouvert. Une fois avec une clé d'accès (celle, virtuelle, de Chromium), une fois avec l'application.
// Puis la clé perdue, de bout en bout, et l'étape elle-même : une adresse par temps, le bouton Précédent du navigateur, une
// adresse ouverte sans ce qu'il lui faut, et la suppression menée au bout sans jamais poser de facteur.
// La place du client s'écrit dans la base d'essai (l'invitation a son parcours : admin.spec.ts).

test.skip(!process.env.CLONE_DIR || !!process.env.E2E_CLONE_SEUL, "CLONE_DIR, et l'atelier d'essai (sans E2E_CLONE_SEUL)");

const PORT = process.env.E2E_PORT || 3311;
const APP = `http://app.localhost:${PORT}`;
const FAUX = "http://127.0.0.1:8788";
const ESPACE = `${APP}/accueil/boulangerie-essai`;
const ETAPE = `${APP}/clone/securite/premiere`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-entreprise";

/** Une écriture dans la base de la console des essais (playwright.config.ts). */
function ecrire(sql: string, ...valeurs: string[]) {
  const b = new DatabaseSync(join(__dirname, "../.donnees/e2e.sqlite"), { timeout: 5_000 });
  try {
    expect(b.prepare(sql).run(...valeurs).changes).toBeGreaterThan(0);
  } finally {
    b.close();
  }
}

const dernier = async (courriel: string) => ((await (await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(courriel)}`)).json()) as { texte: string | null }).texte ?? "";

/** Le code du dernier e-mail « Confirmer votre identité », autre que `sauf` (un code déjà lu). */
async function codeRecu(courriel: string, sauf = ""): Promise<string> {
  let code = "";
  await expect
    .poll(async () => {
      const texte = await dernier(courriel);
      code = (texte.includes("Confirmer votre identité") && texte.match(/\d{6}/)?.[0]) || "";
      return code !== "" && code !== sauf;
    })
    .toBe(true);
  return code;
}

/** Les clés d'accès du compte dans la base, de la plus ancienne à la plus récente. */
function clesDe(utilisateur: string): string[] {
  const b = new DatabaseSync(join(__dirname, "../.donnees/e2e.sqlite"), { timeout: 5_000 });
  try {
    return b.prepare('SELECT id FROM passkey WHERE "userId" = ? ORDER BY "createdAt"').all(utilisateur).map((l) => String(l.id));
  } finally {
    b.close();
  }
}

/** L'écran à 1440 et à 375 px (E2E_CAPTURES : le dossier). */
async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  for (const [width, height] of [[375, 812], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}-${width}.png` });
  }
}

const codeDe = (cle: string) => createOTP(new TextDecoder().decode(base32.decode(cle.replace(/\s/g, "")))).totp();

/** Le menu du compte, dans l'espace de l'entreprise, jusqu'à « Votre clone ». */
async function versSonClone(page: Page) {
  await page.getByRole("button", { name: "Compte et réglages" }).click();
  await page.getByRole("menuitem", { name: "Votre clone", exact: true }).click();
}

/** « Presque fini », puis le code reçu à l'adresse du compte ; le code. */
async function ouvrirSonClone(page: Page, courriel: string, sauf?: string): Promise<string> {
  await versSonClone(page);
  await expect(page.getByRole("heading", { name: "Presque fini" })).toBeVisible();
  await expect(page).toHaveURL(`${APP}/clone/inscription/accords`);
  await expect(page.getByLabel("Prénom")).toHaveValue("Camille");
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const code = await codeRecu(courriel, sauf);
  await page.getByLabel("Code reçu par e-mail").fill(code);
  await page.getByRole("button", { name: "Vérifier" }).click();
  return code;
}

/**
 * Les codes de secours, notés : l'étape mène au clone. Un clic court ou un appui relâché à 2 s n'y mène pas ; tenu 3 s, à la
 * souris ou au clavier, si ; un clic sans appui (un lecteur d'écran) passe par la question.
 */
async function noterLesCodes(page: Page, par: "souris" | "Enter" | "Space" | "clic simulé" = "souris"): Promise<string[]> {
  await expect(page).toHaveURL(`${ETAPE}/codes`);
  const bouton = page.getByRole("button", { name: "J'ai noté mes codes" });
  await expect(bouton).toBeEnabled();
  const codes = await page.getByRole("list").getByRole("listitem").filter({ hasText: /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/ }).allInnerTexts();
  expect(codes).toHaveLength(10);
  if (par === "clic simulé") {
    await bouton.evaluate((b: HTMLElement) => b.click());
    await expect(page).toHaveURL(`${ETAPE}/codes/notes`);
    await expect(titre(page)).toContainText("Avez-vous noté");
    await expect(page.getByText(codes[0])).toHaveCount(0);
    await bouton.click();
    return codes;
  }
  if (par === "souris") {
    await bouton.click();
    await tenir(page, bouton, 2_000);
  } else {
    await bouton.press(par);
    await tenirTouche(page, bouton, par, 2_000);
  }
  await page.waitForTimeout(1_500);
  await expect(page).toHaveURL(`${ETAPE}/codes`);
  await expect(page.getByText(codes[0])).toBeVisible();
  await (par === "souris" ? tenir(page, bouton) : tenirTouche(page, bouton, par));
  return codes;
}

const titre = (page: Page) => page.getByRole("heading", { level: 1 });
/** Un temps de l'étape : son adresse, son titre (qui a le focus, ou le champ donné), et aucune fenêtre. */
async function temps(page: Page, chemin: string, nom: string | RegExp, champ?: string) {
  await expect(page).toHaveURL(`${ETAPE}${chemin}`);
  await expect(titre(page)).toHaveText(nom);
  await expect(champ ? page.locator(champ) : titre(page)).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Une clé d'accès, virtuelle, dans ce navigateur ; la fonction rendue la retire (l'appareil perdu). */
async function poserAuthentificateur(contexte: BrowserContext, page: Page): Promise<() => Promise<void>> {
  const cdp = await contexte.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return async () => void (await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }));
}

/**
 * Un client externe d'une seule entreprise, connecté, dans son espace. Son adresse à lui, une par parcours et par répétition :
 * cinq codes par heure et par adresse (lib/clone-code.ts).
 */
async function clientConnecte(browser: Browser, nom: string, ip: number) {
  const courriel = `parcours-entreprise-${nom}-${Date.now()}@exemple.fr`;
  const contexte = await browser.newContext({ locale: "fr-FR", viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${ip}` } });
  const page = await contexte.newPage();
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  const inscription = await page.request.post(`${APP}/api/auth/sign-up/email`, { headers: { origin: APP }, data: { name: "Camille Essai", email: courriel, password: MOT_DE_PASSE } });
  expect(inscription.status()).toBe(200);
  const { user } = (await inscription.json()) as { user: { id: string } };
  ecrire("INSERT INTO admin_membre (utilisateur, role, externe, perimetre, ajoute_le) VALUES (?, 'administration', 1, '[\"boulangerie-essai\"]', ?)", user.id, new Date().toISOString());
  await page.goto(APP);
  await expect(page).toHaveURL(ESPACE);
  return { courriel, contexte, page, erreurs, utilisateur: user.id };
}

for (const facteur of ["cle", "application"] as const)
  test(`ouvrir son clone depuis son entreprise, puis le supprimer seul : ${facteur === "cle" ? "une clé d'accès" : "l'application"}`, async ({ browser }, info) => {
    test.setTimeout(5 * 60_000);
    const { courriel, contexte, page, erreurs, utilisateur } = await clientConnecte(browser, facteur, (facteur === "cle" ? 91 : 101) + info.repeatEachIndex);
    if (facteur === "cle") await poserAuthentificateur(contexte, page);

    // Son clone, ouvert : l'étape de sécurité, sans « Passer » ; /clone y ramène ; son espace reste ouvert.
    const premier = await ouvrirSonClone(page, courriel);
    await expect(page).toHaveURL(ETAPE);
    await expect(page.getByRole("heading", { level: 1, name: "Sécurisez votre compte" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
    if (facteur === "cle") await capture(page, "etape-obligatoire");
    await page.goto(`${APP}/clone`);
    await expect(page).toHaveURL(ETAPE);
    await page.getByRole("link", { name: "Votre entreprise", exact: true }).click();
    await expect(page).toHaveURL(ESPACE);
    await versSonClone(page);
    await expect(page).toHaveURL(ETAPE);

    // Le facteur posé ouvre la suite.
    let cle = "";
    if (facteur === "cle") await page.getByRole("button", { name: /^Clé d'accès/ }).click();
    else {
      await page.getByRole("button", { name: "Application d'authentification", exact: true }).click();
      await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
      await capture(page, "etape-application-mot-de-passe");
      // Plus de 10 minutes après l'inscription : la preuve d'abord, dans la carte ; annulée, le mot de passe est encore là ;
      // donnée, le geste repart de lui-même.
      const vieille = new Date(Date.now() - 11 * 60_000).toISOString();
      ecrire('UPDATE session SET "forteLe" = NULL, "preuveLe" = ?, "courrielLe" = NULL WHERE "userId" = ?', vieille, utilisateur);
      const continuer = page.getByRole("button", { name: "Continuer", exact: true });
      await page.locator("#mot-de-passe").fill(MOT_DE_PASSE);
      await continuer.click();
      await temps(page, "/identite", "Confirmez votre identité", "#preuve-code");
      const preuve = await codeRecu(courriel, premier);
      await page.getByRole("button", { name: "Annuler" }).click();
      await temps(page, "/application", "Application d'authentification", "#mot-de-passe");
      await expect(page.locator("#mot-de-passe")).toHaveValue(MOT_DE_PASSE);
      await continuer.click();
      await temps(page, "/identite", "Confirmez votre identité", "#preuve-code");
      await page.getByLabel("Code reçu").fill(preuve);
      await page.getByRole("button", { name: "Valider" }).click();
      await expect(page).toHaveURL(`${ETAPE}/application/code`);
      cle = await page.locator("code").first().innerText();
      await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
      await page.getByLabel("Code à 6 chiffres").fill(await codeDe(cle));
      await capture(page, "etape-application-code");
      await page.getByRole("button", { name: "Vérifier" }).click();
    }
    await noterLesCodes(page, facteur === "cle" ? "souris" : "Enter");
    await passerPremiersPas(page, APP);

    // Une session neuve. Par le mot de passe seul, l'espace s'ouvre et le clone demande la clé ; avec l'application, la connexion
    // a déjà demandé son code.
    await contexte.clearCookies();
    await page.goto(`${APP}/connexion`);
    expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
    if (facteur === "cle") {
      await expect(page).toHaveURL(ETAPE);
      await page.goto(ESPACE);
      await expect(page.getByRole("button", { name: "Compte et réglages" })).toBeVisible();
      await expect(page).toHaveURL(ESPACE);
      await versSonClone(page);
      await expect(page).toHaveURL(ETAPE);
      await expect(page.getByRole("heading", { level: 1, name: "Confirmez votre identité" })).toBeVisible();
      await capture(page, "confirmez-votre-identite");
      await page.getByRole("button", { name: "Clé d'accès" }).click();
    } else {
      await expect(page).toHaveURL(/\/connexion\/code$/);
      await page.getByLabel("Le code de votre application").fill(await codeDe(cle));
      await page.getByRole("button", { name: "Vérifier" }).click();
    }
    await expect(page).toHaveURL(`${APP}/clone`);

    // Réglages, Confidentialité : le clone seul se supprime, prouvé par le facteur (la preuve d'avant a vieilli de 11 minutes).
    const ancienne = new Date(Date.now() - 11 * 60_000).toISOString();
    ecrire('UPDATE session SET "forteLe" = ?, "preuveLe" = ? WHERE "userId" = ?', ancienne, ancienne, utilisateur);
    await page.goto(`${APP}/clone/reglages/confidentialite`);
    await expect(page.getByText("Supprimer le clone", { exact: true })).toBeVisible();
    await expect(page.getByText("Supprimer le compte", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    await expect(fenetre(page)).toContainText("Pourquoi supprimez-vous votre clone ?");
    if (facteur === "cle") await capture(page, "reglages-suppression-raison");
    await fenetre(page).getByRole("radio", { name: "Trop cher" }).click();
    await fenetre(page).getByRole("button", { name: "Continuer", exact: true }).click();
    await expect(fenetre(page)).toContainText("Supprimer définitivement votre clone ?");
    if (facteur === "cle") await capture(page, "reglages-suppression-confirmer");
    await fenetre(page).getByRole("button", { name: "Supprimer définitivement", exact: true }).click();
    await expect(fenetre(page)).toContainText("Confirmez votre identité");
    await capture(page, `reglages-suppression-preuve-${facteur}`);
    const effacer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/clone/effacer");
    if (facteur === "cle") await fenetre(page).getByRole("button", { name: /^Clé d'accès/ }).click();
    else {
      await fenetre(page).getByLabel("Code reçu").fill(await codeDe(cle));
      await fenetre(page).getByRole("button", { name: "Valider" }).click();
    }
    expect((await effacer).status()).toBe(200);

    // Le compte reste connecté, dans l'espace de son entreprise ; l'e-mail le dit ; un clone peut se rouvrir.
    await expect(page).toHaveURL(ESPACE);
    await expect.poll(() => dernier(courriel)).toContain("Votre clone est supprimé");
    await ouvrirSonClone(page, courriel, premier);
    // Le compte a déjà son facteur, donné il y a moins de 10 minutes : une clé sans l'application reçoit ses codes, c'est tout.
    if (facteur === "cle") await noterLesCodes(page, "Space");
    await expect(page).toHaveURL(`${APP}/clone/premiers-pas/presentation`);

    expect(erreurs).toEqual([]);
    await contexte.close();
  });

test("la clé perdue : le mot de passe, un code de secours, une nouvelle clé, l'ancienne retirée", async ({ browser }, info) => {
  test.setTimeout(5 * 60_000);
  const { courriel, contexte, page, erreurs, utilisateur } = await clientConnecte(browser, "cle-perdue", 111 + info.repeatEachIndex);
  const perdre = await poserAuthentificateur(contexte, page);
  await ouvrirSonClone(page, courriel);
  // Les codes de secours refusés une première fois : l'écran le dit, « Continuer » les redemande.
  await page.route("**/api/clone/codes-secours", (route) => route.fulfill({ status: 503, json: { erreur: "Un souci est survenu. Réessayez." } }), { times: 1 });
  await page.getByRole("button", { name: /^Clé d'accès/ }).click();
  await temps(page, "/codes", /^Codes de\ssecours$/);
  await expect(page.getByRole("alert").filter({ hasText: "Un souci est survenu." })).toBeVisible();
  // Précédent : l'étape est passée, les codes restent à noter.
  await page.goBack();
  await temps(page, "/codes", /^Codes de\ssecours$/);
  await expect(page.getByRole("link", { name: "Votre entreprise" })).toBeVisible();
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  const codes = await noterLesCodes(page, "clic simulé");
  await passerPremiersPas(page, APP);

  // La clé perdue, une session neuve : le mot de passe, puis un code de secours. Un mauvais code se dit sous le champ.
  await perdre();
  await contexte.clearCookies();
  await page.goto(`${APP}/connexion`);
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await temps(page, "", "Confirmez votre identité");
  await page.getByRole("button", { name: "Code de secours", exact: true }).click();
  await temps(page, "/identite/secours", "Confirmez votre identité", "#preuve-code");
  await page.goBack();
  await temps(page, "", "Confirmez votre identité");
  await page.goForward();
  const champ = page.getByLabel("Code de secours");
  await champ.fill("AAAAA-AAAAA");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Code incorrect." })).toBeVisible();
  await expect(champ).toHaveAttribute("aria-invalid", "true");
  await expect(champ).toBeFocused();
  await champ.fill(codes[0]);
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect.poll(() => dernier(courriel)).toContain("Code de secours utilisé");

  // Sa nouvelle clé, puis l'ancienne retirée : elle seule reste.
  const [ancienne] = clesDe(utilisateur);
  await poserAuthentificateur(contexte, page);
  await page.goto(`${APP}/clone/securite`);
  const cles = page.getByTestId("cles-acces");
  await cles.getByRole("button", { name: "Ajouter une clé d'accès" }).click();
  await expect(cles.getByRole("listitem")).toHaveCount(2);
  const nouvelle = clesDe(utilisateur).find((id) => id !== ancienne);
  await cles.getByRole("listitem").first().getByRole("button", { name: "Retirer" }).click();
  await fenetre(page).getByRole("button", { name: "Retirer" }).click();
  await expect(cles.getByRole("listitem")).toHaveCount(1);
  expect(clesDe(utilisateur)).toEqual([nouvelle]);

  // La nouvelle clé ouvre le clone d'une session neuve ; le code de secours donné ne sert plus.
  await contexte.clearCookies();
  await page.goto(`${APP}/connexion`);
  expect(await connexion(page, courriel, MOT_DE_PASSE)).toBe(200);
  await temps(page, "", "Confirmez votre identité");
  await page.getByRole("button", { name: "Code de secours", exact: true }).click();
  await page.getByLabel("Code de secours").fill(codes[0]);
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Code incorrect." })).toBeVisible();
  await page.getByRole("button", { name: "Autre méthode" }).click();
  await temps(page, "", "Confirmez votre identité");
  await page.getByRole("button", { name: "Clé d'accès" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  expect(erreurs).toEqual([]);
  await contexte.close();
});

test("l'étape de sécurité : une adresse par temps, Précédent, et la suppression menée au bout", async ({ browser }, info) => {
  test.setTimeout(5 * 60_000);
  const { courriel, contexte, page, erreurs } = await clientConnecte(browser, "precedent", 121 + info.repeatEachIndex);
  const premier = await ouvrirSonClone(page, courriel);
  await temps(page, "", "Sécurisez votre compte");

  // Une adresse ouverte sans ce qu'il lui faut revient au bon temps ; une adresse inconnue n'existe pas.
  for (const [chemin, vrai, nom] of [
    ["/application/code", "/application", "Application d'authentification"],
    ["/codes", "", "Sécurisez votre compte"],
    ["/codes/notes", "", "Sécurisez votre compte"],
    ["/identite/secours", "", "Sécurisez votre compte"],
    ["/supprimer/confirmer", "/supprimer", /^Pourquoi/],
    ["/supprimer/identite", "/supprimer", /^Pourquoi/],
  ] as const) {
    await page.goto(`${ETAPE}${chemin}`);
    await expect(page).toHaveURL(`${ETAPE}${vrai}`);
    await expect(titre(page)).toHaveText(nom);
  }
  await page.goto(`${ETAPE}/autre`);
  await expect(page.getByText("Sécurisez votre compte")).toHaveCount(0);

  // L'application : le mauvais mot de passe, le code QR, et Précédent à chaque temps.
  await page.goto(ETAPE);
  await page.getByRole("button", { name: "Application d'authentification" }).click();
  await temps(page, "/application", "Application d'authentification", "#mot-de-passe");
  const mdp = page.locator("#mot-de-passe");
  await mdp.fill("un-autre-mot-de-passe");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Mot de passe incorrect." })).toBeVisible();
  await expect(mdp).toBeFocused();
  await mdp.fill(MOT_DE_PASSE);
  await page.keyboard.press("Enter");
  await temps(page, "/application/code", "Application d'authentification", "#code");
  await page.getByLabel("Code à 6 chiffres").fill("000000");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Code incorrect." })).toBeVisible();
  await expect(page.locator("#code")).toBeFocused();
  await page.goBack();
  await temps(page, "/application", "Application d'authentification", "#mot-de-passe");
  await expect(mdp).toHaveValue("");
  await page.goBack();
  await temps(page, "", "Sécurisez votre compte");
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(`${ETAPE}/application/code`);
  await page.reload();
  await expect(page).toHaveURL(`${ETAPE}/application`);
  // Précédent deux fois de suite, avant que la page rechargée ait fini : l'écran arrive et reste. Next 16.4.6 le cachait parfois
  // pour de bon (page blanche), une fois le titre vu ; le clic borné le dit. Rarement, la page se recharge en entier pendant le
  // retour, et goBack() le dit annulé (ERR_ABORTED) : la suite vérifie l'arrivée.
  for (let i = 0; i < 2; i++) await page.goBack().catch((e: Error) => expect(e.message).toContain("net::ERR_ABORTED"));
  await temps(page, "", "Sécurisez votre compte");

  // La suppression : la raison au clavier, puis Précédent, qui la garde ; « Annuler » l'oublie et revient à l'étape.
  await page.getByRole("button", { name: "Supprimer le clone", exact: true }).click({ timeout: 15_000 });
  await temps(page, "/supprimer", /^Pourquoi supprimez-vous votre\sclone\s\?$/);
  await expect(page.getByRole("navigation", { name: "Étapes" })).toHaveCount(0);
  const continuer = page.getByRole("button", { name: "Continuer", exact: true });
  await expect(continuer).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Précisions")).toBeFocused();
  await page.getByLabel("Précisions").fill("Un essai");
  await continuer.click();
  await temps(page, "/supprimer/confirmer", /^Supprimer définitivement votre\sclone\s\?$/);
  await page.goBack();
  await temps(page, "/supprimer", /^Pourquoi/);
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await expect(page.getByLabel("Précisions")).toHaveValue("Un essai");
  await continuer.click();
  await page.getByRole("button", { name: "Annuler" }).click();
  await temps(page, "", "Sécurisez votre compte");
  await page.getByRole("button", { name: "Supprimer le clone", exact: true }).click();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByLabel("Précisions")).toHaveValue("");

  // Quittée pendant la vérification du code, par « Annuler » ou par Précédent : rien ne se supprime.
  const effacements: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/clone/effacer" && effacements.push(r.postData() ?? "")));
  for (const par of ["Annuler", "Précédent"]) {
    await page.getByRole("radio", { name: "Trop cher" }).click();
    await continuer.click();
    await page.getByRole("button", { name: "Supprimer définitivement", exact: true }).click();
    await temps(page, "/supprimer/identite", "Confirmez votre identité", "#preuve-code");
    await expect(page.getByRole("status").filter({ hasText: "Code envoyé à" })).toBeVisible();
    // Le premier appel, sans la preuve, est refusé.
    await expect.poll(() => effacements.length).toBe(1);
    effacements.length = 0;
    let repondre = () => {};
    const retenue = new Promise<void>((fini) => (repondre = fini));
    const bonCode = async (route: Route) => {
      await retenue;
      await route.fulfill({ status: 204 });
    };
    await page.route("**/api/clone/preuve", bonCode);
    await page.getByLabel("Code reçu").fill("123456");
    const partie = page.waitForRequest("**/api/clone/preuve");
    const revenue = page.waitForResponse("**/api/clone/preuve");
    await page.getByRole("button", { name: "Valider" }).click();
    await partie;
    if (par === "Annuler") await page.getByRole("button", { name: "Annuler" }).click();
    else await page.goBack();
    await expect(titre(page)).toHaveText(par === "Annuler" ? "Sécurisez votre compte" : /^Supprimer définitivement/);
    repondre();
    await (await revenue).finished();
    // Le temps qu'une suppression parte, s'il en partait une.
    await page.waitForTimeout(500);
    expect(effacements).toEqual([]);
    await page.unroute("**/api/clone/preuve", bonCode);
    if (par !== "Annuler") await page.getByRole("button", { name: "Annuler" }).click();
    await temps(page, "", "Sécurisez votre compte");
    await page.getByRole("button", { name: "Supprimer le clone", exact: true }).click();
  }

  // Menée au bout : le code reçu par e-mail, un mauvais d'abord ; ni la raison ni le code ne sont dans l'adresse.
  await page.getByRole("radio", { name: "Trop cher" }).click();
  await continuer.click();
  await page.getByRole("button", { name: "Supprimer définitivement", exact: true }).click();
  await temps(page, "/supprimer/identite", "Confirmez votre identité", "#preuve-code");
  await expect(page.getByRole("status").filter({ hasText: "Code envoyé à" })).toBeVisible();
  const code = await codeRecu(courriel, premier);
  await page.getByLabel("Code reçu").fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Code incorrect." })).toBeVisible();
  await page.getByLabel("Code reçu").fill(code);
  const effacer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/clone/effacer");
  await page.getByRole("button", { name: "Valider" }).click();
  expect((await effacer).status()).toBe(200);
  await expect(page).toHaveURL(ESPACE);
  await expect(page.getByRole("button", { name: "Compte et réglages" })).toBeVisible();
  await expect.poll(() => dernier(courriel)).toContain("Votre clone est supprimé");
  await versSonClone(page);
  await expect(page).toHaveURL(`${APP}/clone/inscription/accords`);
  expect(erreurs).toEqual([]);
  await contexte.close();
});
