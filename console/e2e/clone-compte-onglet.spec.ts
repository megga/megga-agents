import { expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// Le compte de l'onglet sur les routes du compte (components/clone/compte-onglet.ts ; lib/clone-session.ts, sessionDuCompte ;
// chez Better Auth, lib/auth.ts, CHEMINS_DU_COMPTE), avec la vraie porte (CLONE_DIR). Un navigateur n'a qu'un cookie pour tous
// ses onglets : quatre onglets sont ouverts sur Ondine, Camille se connecte dans un cinquième, et le cookie devient le sien ;
// sa session vient d'être prouvée par un code reçu par e-mail. Depuis les onglets restés sur Ondine, « Supprimer le compte »,
// « Ajouter une clé d'accès » (Sécurité), la clé d'accès de « Sécurisez votre compte » (hors du logiciel) et un message au
// clone ne touchent jamais au compte de Camille : refusés comme sans session, aucune fenêtre de preuve ne s'ouvre, aucun code
// ne part à l'adresse de Camille, son compte reste tel quel, et le message refusé ne revient jamais dans son champ ; dans le
// logiciel, l'onglet dit « Session expirée ». Les routes une à une : tests/compte-onglet.test.ts ; les écrans, dans la CI :
// tests/compte-onglet-ecrans.test.ts.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : ses trois codes par e-mail ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.76" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const ONDINE = `parcours-onglet-ondine-${Date.now()}@exemple.fr`;
const CAMILLE = `parcours-onglet-camille-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-onglet";

/** Le dernier courriel reçu à cette adresse, lu dans la boîte du faux courriel (null s'il n'y en a pas). */
async function dernier(a: string): Promise<string | null> {
  const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(a)}`);
  return ((await r.json()) as { texte: string | null }).texte;
}

/** Le dernier code reçu à cette adresse, dans un courriel qui répond à `voulu`. */
async function codeRecu(a: string, voulu: (texte: string) => boolean = () => true): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const texte = await dernier(a);
    const code = texte && voulu(texte) ? texte.match(/\d{6}/)?.[0] : undefined;
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** Un compte de clone, inscrit par l'écran, la double authentification et l'onboarding passés : il arrive au logiciel. */
async function inscrire(page: Page, courriel: string, prenom: string): Promise<void> {
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(courriel);
  await page.getByLabel("Mot de passe").fill(MOT_DE_PASSE);
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill(prenom);
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu(courriel));
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(`${APP}/clone/securite/premiere`);
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);
}

/** Une clé d'accès virtuelle (Chromium) : sans la garde, la clé se poserait sans attendre personne. */
async function cleVirtuelle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

/** L'onglet resté sur Ondine : la route a refusé comme sans session, « Session expirée », et la preuve n'est jamais demandée. */
async function refuse(page: Page) {
  await expect(page.getByRole("dialog", { name: "Session expirée" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Se reconnecter" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Confirmez votre identité" })).toHaveCount(0);
}

test("les onglets restés sur Ondine, Camille connectée et prouvée ailleurs : ni suppression ni clé d'accès sur son compte", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));

  // Deux comptes de clone : Camille, puis Ondine, dans ce navigateur.
  await inscrire(page, CAMILLE, "Camille");
  await page.context().clearCookies({ name: /session/ });
  await inscrire(page, ONDINE, "Ondine");

  // Deux onglets sur Ondine : Réglages, Confidentialité ; et Sécurité, ses clés d'accès.
  // Chaque onglet charge tout avant que le cookie change : une lecture encore en route, partie sans session, ouvrirait
  // « Session expirée » avant le geste éprouvé.
  await page.goto(`${APP}/clone/reglages/confidentialite`);
  await expect(page.getByText("Supprimer le compte", { exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const cles = await page.context().newPage();
  cles.on("pageerror", (e) => erreurs.push(e.message));
  await cleVirtuelle(cles);
  await cles.goto(`${APP}/clone/securite`);
  await expect(cles.getByTestId("cles-acces").getByRole("button", { name: "Ajouter une clé d'accès" })).toBeVisible();
  await cles.waitForLoadState("networkidle");
  // Et « Sécurisez votre compte », hors du logiciel : l'écran dit lui-même le compte de l'onglet.
  const premiere = await page.context().newPage();
  premiere.on("pageerror", (e) => erreurs.push(e.message));
  await cleVirtuelle(premiere);
  await premiere.goto(`${APP}/clone/securite/premiere`);
  await expect(premiere.getByRole("button", { name: /^Clé d'accès/ })).toBeVisible();
  await premiere.waitForLoadState("networkidle");
  // Et sa conversation.
  const conversation = await page.context().newPage();
  conversation.on("pageerror", (e) => erreurs.push(e.message));
  await conversation.goto(`${APP}/clone`);
  const champ = conversation.getByRole("textbox", { name: "Écrire à votre clone" });
  await expect(champ).toBeVisible();
  await conversation.waitForLoadState("networkidle");

  // Camille se connecte dans un cinquième onglet : le cookie devient le sien, pour tous les onglets. Puis elle prouve son
  // identité par un code reçu par e-mail : sans la garde, rien ne retiendrait plus un geste sur son compte.
  await page.context().clearCookies({ name: /session/ });
  const autre = await page.context().newPage();
  autre.on("pageerror", (e) => erreurs.push(e.message));
  await autre.goto(`${APP}/connexion`);
  expect(await connexion(autre, CAMILLE, MOT_DE_PASSE)).toBe(200);
  await expect(autre).toHaveURL(`${APP}/clone`);
  const envoi = await autre.request.post(`${APP}/api/clone/preuve`, { headers: { origin: APP }, data: { geste: "envoyer" } });
  expect(envoi.status()).toBe(200);
  const code = await codeRecu(CAMILLE, (t) => /confirmer votre identité/.test(t));
  expect((await autre.request.post(`${APP}/api/clone/preuve`, { headers: { origin: APP }, data: { geste: "verifier", code } })).status()).toBe(204);
  const avant = await dernier(CAMILLE);

  // Dans le premier onglet d'Ondine : Supprimer, une raison, la confirmation.
  await page.bringToFront();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await fenetre(page).getByRole("radio", { name: "Trop cher" }).click();
  await fenetre(page).getByRole("button", { name: "Continuer", exact: true }).click();
  const [effacer] = await Promise.all([
    page.waitForResponse((x) => new URL(x.url()).pathname === "/api/clone/effacer"),
    fenetre(page).getByRole("button", { name: "Supprimer définitivement", exact: true }).click(),
  ]);
  expect(effacer.status()).toBe(401);
  await refuse(page);

  // Dans le second : Ajouter une clé d'accès (Better Auth).
  await cles.bringToFront();
  const [options] = await Promise.all([
    cles.waitForResponse((x) => new URL(x.url()).pathname === "/api/auth/passkey/generate-register-options"),
    cles.getByTestId("cles-acces").getByRole("button", { name: "Ajouter une clé d'accès" }).click(),
  ]);
  expect(options.status()).toBe(401);
  await refuse(cles);

  // Dans le troisième : la clé d'accès de « Sécurisez votre compte ». Hors du logiciel, pas de « Session expirée » : l'écran
  // dit sa propre erreur ; la preuve n'est pas demandée.
  await premiere.bringToFront();
  const [optionsPremiere] = await Promise.all([
    premiere.waitForResponse((x) => new URL(x.url()).pathname === "/api/auth/passkey/generate-register-options"),
    premiere.getByRole("button", { name: /^Clé d'accès/ }).click(),
  ]);
  expect(optionsPremiere.status()).toBe(401);
  await expect(premiere.getByRole("dialog", { name: "Confirmez votre identité" })).toHaveCount(0);

  // Dans le quatrième : un message au clone. Refusé, il revient au champ et se garde dans l'onglet ; « Se reconnecter » ouvre
  // la conversation de Camille dans ce même onglet, qui ne le reprend jamais : le message gardé dit son compte.
  await conversation.bringToFront();
  await champ.fill("Un message d'Ondine");
  const [message] = await Promise.all([
    conversation.waitForResponse((x) => new URL(x.url()).pathname === "/api/clone/messages"),
    champ.press("Enter"),
  ]);
  expect(message.status()).toBe(401);
  await refuse(conversation);
  // Rien n'est parti : le message est revenu au champ d'Ondine (sous la fenêtre, d'où la balise plutôt que son rôle).
  await expect(conversation.locator('textarea[aria-label="Écrire à votre clone"]')).toHaveValue("Un message d'Ondine");
  const [relue] = await Promise.all([
    conversation.waitForResponse((x) => new URL(x.url()).pathname === "/api/clone/conversation"),
    conversation.getByRole("link", { name: "Se reconnecter" }).click(),
  ]);
  expect(relue.status()).toBe(200);
  await expect(conversation).toHaveURL(`${APP}/clone`);
  // La conversation chargée, le message gardé relu : le champ de Camille reste vide.
  await conversation.waitForTimeout(1_000);
  await expect(conversation.getByRole("textbox", { name: "Écrire à votre clone" })).toHaveValue("");

  // Le compte de Camille reste tel quel : son logiciel s'ouvre, sans clé d'accès, et aucun code ne lui est reparti.
  await autre.goto(`${APP}/clone/securite`);
  await expect(autre.getByTestId("cles-acces").getByRole("button", { name: "Ajouter une clé d'accès" })).toBeVisible();
  await expect(autre.getByTestId("cles-acces").getByRole("listitem")).toHaveCount(0);
  expect(await dernier(CAMILLE)).toBe(avant);
  expect(erreurs).toEqual([]);
});
