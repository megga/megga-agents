import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, type Page, test } from "@playwright/test";
import { connexion } from "./connexion";
import { fenetre } from "./fenetre";
import { passerPremiersPas } from "./premiers-pas";

// La page Sécurité d'un clone (docs/clone-agent/24, étape 1), avec la vraie porte (CLONE_DIR) : un compte sans clé ni
// application, reconnecté par son mot de passe, change son prénom après la preuve d'identité par un code reçu au courriel ;
// change son mot de passe sans déconnecter les autres appareils ; déconnecte un autre navigateur depuis Activité et appareils ;
// pose une clé d'accès et la renomme ; pose la double authentification et voit ses codes de secours. L'activité montre
// chaque modification, et un courriel d'alerte part. Le navigateur a une clé d'accès virtuelle (Chromium).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : les demandes de code (5 par heure et par adresse) ne se partagent pas avec les autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.71" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-page-securite-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-la-page-securite";
const NOUVEAU = "le-nouveau-mot-de-passe-de-la-page";

async function recu(voulu: (texte: string) => boolean): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    if (texte && voulu(texte)) return texte;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun courriel reçu");
}

async function confirmer(page: Page, action: string) {
  const d = fenetre(page);
  await d.getByRole("button", { name: action, exact: true }).click();
  await expect(d).toHaveCount(0);
}

async function capture(page: Page, nom: string) {
  if (!process.env.E2E_CAPTURES) return;
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png`, fullPage: true });
}

async function cleVirtuelle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

const codeDe = (cle: string) => createOTP(new TextDecoder().decode(base32.decode(cle.replace(/\s/g, "")))).totp();

test("la page Sécurité : prénom, mot de passe, appareils, clé renommée, codes de secours", async ({ page, browser }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await cleVirtuelle(page);

  // L'inscription, puis « Passer » : ni clé ni application.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  // Deux temps (29.11.2026) : l'e-mail et le mot de passe, puis « Presque fini ».
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByRole("button", { name: /Pays/ }).click();
  await page.getByRole("menuitem", { name: "France" }).click();
  // Les deux cases de « Presque fini » (lot 1 de l'audit) ; leur libellé porte un lien vers megga.ai, on coche la case seule.
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill((await recu((t) => /\d{6}/.test(t))).match(/\d{6}/)![0]);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(`${APP}/clone/securite/premiere`);
  await page.getByRole("button", { name: "Passer" }).click();
  // L'onboarding avant le logiciel (lot 6).
  await passerPremiersPas(page, APP);

  // Reconnecté par le mot de passe : la session n'a plus de preuve.
  await page.context().clearCookies({ name: /session/ });
  await page.goto(`${APP}/connexion`);
  expect(await connexion(page, COURRIEL, MOT_DE_PASSE)).toBe(200);
  await expect(page).toHaveURL(`${APP}/clone`);

  // Le prénom : la confirmation, puis la preuve par un code reçu au courriel.
  await page.goto(`${APP}/clone/securite`);
  await expect(page.getByRole("region", { name: "Compte et sécurité" })).toBeVisible();
  await capture(page, "page-securite");
  const prenom = page.getByTestId("prenom");
  await prenom.getByLabel("Votre prénom").fill("Camille-Rose");
  await prenom.getByRole("button", { name: "Enregistrer" }).click();
  await fenetre(page).getByRole("button", { name: "Enregistrer", exact: true }).click();
  const preuve = fenetre(page);
  await expect(preuve).toContainText("Confirmez votre identité");
  // Le code part dès l'ouverture (la toile), l'adresse masquée.
  await expect(preuve).toContainText("Code envoyé à");
  await preuve.getByLabel("Code reçu").fill((await recu((t) => t.includes("Confirmer votre identité"))).match(/\d{6}/)![0]);
  await capture(page, "page-securite-preuve");
  await preuve.getByRole("button", { name: "Valider" }).click();
  await expect(prenom.getByText("Prénom changé.")).toBeVisible();
  expect(await recu((t) => t.includes("Prénom changé"))).toContain("Ce n'était pas moi");

  // Un second navigateur, connecté.
  const autre = await (await browser.newContext({
      locale: "fr-FR",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
      extraHTTPHeaders: { "x-forwarded-for": "198.51.100.71" },
    })).newPage();
  await autre.goto(`${APP}/connexion`);
  expect(await connexion(autre, COURRIEL, MOT_DE_PASSE)).toBe(200);
  await expect(autre).toHaveURL(`${APP}/clone`);

  // Le mot de passe, sans déconnecter les autres appareils : la preuve vaut encore, rien à redonner.
  const mdp = page.getByTestId("mot-de-passe");
  await mdp.getByLabel("Mot de passe actuel").fill(MOT_DE_PASSE);
  await mdp.getByLabel("Nouveau mot de passe").fill(NOUVEAU);
  await mdp.getByLabel("Le nouveau, une seconde fois").fill(NOUVEAU);
  await mdp.getByLabel("Déconnecter les autres appareils").uncheck();
  await mdp.getByRole("button", { name: "Changer le mot de passe" }).click();
  await confirmer(page, "Changer le mot de passe");
  await expect(mdp.getByText("Mot de passe changé.", { exact: true })).toBeVisible();
  await autre.goto(`${APP}/clone`);
  await expect(autre).toHaveURL(`${APP}/clone`);

  // Activité et appareils : le second navigateur se déconnecte d'ici.
  await page.getByRole("link", { name: "Activité et appareils" }).click();
  const ligne = page.getByTestId("appareils").getByRole("listitem").filter({ hasText: "Firefox sur Windows" });
  await ligne.getByRole("button", { name: "Déconnecter", exact: true }).click();
  await confirmer(page, "Déconnecter");
  await expect(page.getByText("Appareil déconnecté.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("appareils").getByText("Firefox sur Windows")).toHaveCount(0);
  await autre.goto(`${APP}/clone`);
  await expect(autre).toHaveURL(/\/connexion/);

  // Une clé d'accès, puis son nouveau nom.
  await page.goto(`${APP}/clone/securite`);
  const cles = page.getByTestId("cles-acces");
  await cles.getByRole("button", { name: "Ajouter une clé d'accès" }).click();
  await expect(cles.getByRole("listitem")).toHaveCount(1);
  await cles.getByRole("button", { name: "Renommer" }).click();
  await cles.getByLabel("Nom de la clé").fill("Mon Mac");
  await cles.locator("form").getByRole("button", { name: "Renommer" }).click();
  await confirmer(page, "Renommer");
  await expect(cles.getByText("Mon Mac")).toBeVisible();

  // La double authentification, puis les codes de secours.
  await page.getByLabel("Votre mot de passe").fill(NOUVEAU);
  await page.getByRole("button", { name: "Activer" }).click();
  await confirmer(page, "Activer");
  const cle = await page.locator("code").first().innerText();
  await page.getByLabel("Code à 6 chiffres").fill(await codeDe(cle));
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "J'ai noté mes codes" }).click();
  await confirmer(page, "J'ai noté mes codes");
  await expect(page.getByText("Double authentification activée.")).toBeVisible();
  const secours = page.getByTestId("codes-secours");
  await secours.getByRole("button", { name: "Voir les codes" }).click();
  await expect(secours.getByText("10 codes encore valables")).toBeVisible();
  await expect(secours.getByRole("listitem")).toHaveCount(10);
  await capture(page, "page-securite-codes");

  // L'activité montre chaque modification.
  await page.goto(`${APP}/clone/securite/activite`);
  const activite = page.getByTestId("activite-recente");
  for (const t of ["Prénom changé", "Mot de passe changé", "Appareil déconnecté", "Clé d'accès renommée", "Double authentification activée", "Codes de secours affichés"])
    await expect(activite.getByText(t, { exact: true }).first()).toBeVisible();

  expect(erreurs).toEqual([]);
});
