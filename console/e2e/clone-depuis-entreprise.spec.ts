import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le client d'une entreprise ouvre son clone depuis son espace, puis le supprime seul, avec la vraie porte (CLONE_DIR) et
// l'atelier d'essai : « Presque fini » et son code, l'étape de sécurité obligatoire (ni « Passer », ni /clone sans elle), une
// session neuve qui ouvre l'espace mais pas le clone, « Supprimer le clone » prouvé par le facteur, le retour connecté dans
// l'espace, puis un clone rouvert. Une fois avec une clé d'accès (celle, virtuelle, de Chromium), une fois avec l'application.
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

/** Les codes de secours, notés : la page du facteur posé mène au clone. */
async function noterLesCodes(page: Page): Promise<string[]> {
  const bouton = page.getByRole("button", { name: "J'ai noté mes codes" });
  await expect(bouton).toBeVisible();
  const codes = await page.getByRole("listitem").allInnerTexts();
  expect(codes).toHaveLength(10);
  await bouton.click();
  await fenetre(page).getByRole("button", { name: "J'ai noté mes codes" }).click();
  return codes;
}

for (const facteur of ["cle", "application"] as const)
  test(`ouvrir son clone depuis son entreprise, puis le supprimer seul : ${facteur === "cle" ? "une clé d'accès" : "l'application"}`, async ({ browser }, info) => {
    test.setTimeout(5 * 60_000);
    const courriel = `parcours-entreprise-${facteur}-${Date.now()}@exemple.fr`;
    // Son adresse à lui, une par répétition : trois codes par parcours, cinq par heure et par adresse (lib/clone-code.ts).
    const contexte = await browser.newContext({
      locale: "fr-FR",
      viewport: { width: 1440, height: 900 },
      extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${(facteur === "cle" ? 91 : 101) + info.repeatEachIndex}` },
    });
    const page = await contexte.newPage();
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(e.message));
    page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
    if (facteur === "cle") {
      const cdp = await contexte.newCDPSession(page);
      await cdp.send("WebAuthn.enable");
      await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
      });
    }

    // Un client externe d'une seule entreprise, connecté : son espace.
    const inscription = await page.request.post(`${APP}/api/auth/sign-up/email`, { headers: { origin: APP }, data: { name: "Camille Essai", email: courriel, password: MOT_DE_PASSE } });
    expect(inscription.status()).toBe(200);
    const { user } = (await inscription.json()) as { user: { id: string } };
    ecrire("INSERT INTO admin_membre (utilisateur, role, externe, perimetre, ajoute_le) VALUES (?, 'administration', 1, '[\"boulangerie-essai\"]', ?)", user.id, new Date().toISOString());
    await page.goto(APP);
    await expect(page).toHaveURL(ESPACE);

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

    // « Supprimer le clone » est déjà là, prouvé par un code reçu par e-mail ; fermée, la fenêtre rend le focus à son bouton.
    if (facteur === "cle") {
      const supprimer = page.getByRole("button", { name: "Supprimer le clone", exact: true });
      await supprimer.click();
      await expect(fenetre(page)).toContainText("Pourquoi supprimez-vous votre clone ?");
      await capture(page, "etape-suppression-raison");
      await fenetre(page).getByRole("radio", { name: "Trop cher" }).click();
      await fenetre(page).getByRole("button", { name: "Continuer", exact: true }).click();
      await expect(fenetre(page)).toContainText("Supprimer définitivement votre clone ?");
      await capture(page, "etape-suppression-confirmer");
      await fenetre(page).getByRole("button", { name: "Supprimer définitivement", exact: true }).click();
      await expect(fenetre(page)).toContainText("Confirmez votre identité");
      await expect(fenetre(page)).toContainText("Code envoyé à");
      await capture(page, "etape-suppression-preuve");
      await page.keyboard.press("Escape");
      await expect(fenetre(page)).toContainText("Supprimer définitivement votre clone ?");
      await page.keyboard.press("Escape");
      await expect(fenetre(page)).toHaveCount(0);
      await expect(supprimer).toBeFocused();
    }

    // Le facteur posé ouvre la suite.
    let cle = "";
    if (facteur === "cle") await page.getByRole("button", { name: /^Clé d'accès/ }).click();
    else {
      await page.getByRole("button", { name: "Application d'authentification", exact: true }).click();
      await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
      await capture(page, "etape-application-mot-de-passe");
      await page.locator("#mot-de-passe").fill(MOT_DE_PASSE);
      await page.getByRole("button", { name: "Continuer", exact: true }).click();
      cle = await page.locator("code").first().innerText();
      await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
      await page.getByLabel("Code à 6 chiffres").fill(await codeDe(cle));
      await capture(page, "etape-application-code");
      await page.getByRole("button", { name: "Vérifier" }).click();
    }
    const codes = await noterLesCodes(page);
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
      const continuer = page.getByRole("button", { name: "Continuer", exact: true });
      await continuer.click();
      await expect(fenetre(page).getByRole("button", { name: /^Clé d'accès/ })).toBeVisible();
      await capture(page, "confirmez-votre-identite-fenetre");
      await page.keyboard.press("Escape");
      await expect(continuer).toBeFocused();
      await continuer.click();
      // Sans la clé : un code de secours.
      await fenetre(page).getByRole("button", { name: /^Code de secours/ }).click();
      await fenetre(page).getByRole("textbox").fill(codes[0]);
      await capture(page, "confirmez-votre-identite-code-de-secours");
      await fenetre(page).getByRole("button", { name: "Valider" }).click();
      await expect.poll(() => dernier(courriel)).toContain("Code de secours utilisé");
    } else {
      await expect(page).toHaveURL(/\/connexion\/code$/);
      await page.getByLabel("Le code de votre application").fill(await codeDe(cle));
      await page.getByRole("button", { name: "Vérifier" }).click();
    }
    await expect(page).toHaveURL(`${APP}/clone`);

    // Réglages, Confidentialité : le clone seul se supprime, prouvé par le facteur (la preuve d'avant a vieilli de 11 minutes).
    const ancienne = new Date(Date.now() - 11 * 60_000).toISOString();
    ecrire('UPDATE session SET "forteLe" = ?, "preuveLe" = ? WHERE "userId" = ?', ancienne, ancienne, user.id);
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
    if (facteur === "cle") await noterLesCodes(page);
    await expect(page).toHaveURL(`${APP}/clone/premiers-pas/metier`);

    expect(erreurs).toEqual([]);
    await contexte.close();
  });
