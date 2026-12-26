import { expect, type Page, test } from "@playwright/test";
import { TC } from "../src/lib/textes-clone";
import { passerPremiersPas } from "./premiers-pas";

// L'essai à la fin du parcours (onboarding K, lot O6) avec la vraie porte (CLONE_DIR). Paiement coupé (la porte locale) :
// l'onboarding mène droit au logiciel, « Votre essai » n'est jamais vu. Paiement en mode test, simulé par le relais
// e2e/faux-paiement.mjs (aucun appel à Stripe, aucune clé) : « Votre essai » vient après le Portrait, la page de Stripe est
// interceptée dans ce navigateur et rend la main comme Stripe le ferait (?session=cs_…), puis le logiciel. L'écran 8 change de
// forme : seuls son titre et le bouton plein du pied sont visés. Toutes les combinaisons : tests/clone-place.test.ts.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Sa propre adresse : ses codes par e-mail ne prennent rien à la limite d'envois des autres parcours.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.83" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const RELAIS = "http://127.0.0.1:8786";
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-essai-fin";

async function codeRecu(a: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(a)}`);
    const code = ((await r.json()) as { texte: string | null }).texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** L'inscription par l'écran, le code et la première protection passée : l'onboarding s'ouvre. */
async function inscrire(page: Page, courriel: string): Promise<void> {
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(courriel);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu(courriel));
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(`${APP}/clone/securite/premiere`);
  await page.getByRole("button", { name: "Passer" }).click();
}

/** Les adresses ouvertes par l'onglet, dans l'ordre. */
function adresses(page: Page): string[] {
  const vues: string[] = [];
  page.on("framenavigated", (f) => f === page.mainFrame() && vues.push(f.url()));
  return vues;
}

test("paiement coupé : l'onboarding mène au logiciel, « Votre essai » jamais vu", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  const vues = adresses(page);
  await inscrire(page, `parcours-essai-coupe-${Date.now()}@exemple.fr`);
  await passerPremiersPas(page, APP);
  expect(vues.some((u) => new URL(u).pathname.startsWith("/clone/essai"))).toBe(false);
  // Le logiciel, et il y reste : l'essai demandé à la main y renvoie.
  await page.goto(`${APP}/clone/essai`);
  await expect(page).toHaveURL(`${APP}/clone`);
});

test("paiement en mode test : « Votre essai » après le Portrait, puis Stripe simulé, puis le logiciel", async ({ page, context }) => {
  test.setTimeout(4 * 60_000);
  const courriel = `parcours-essai-test-${Date.now()}@exemple.fr`;
  // Le titulaire de cette adresse passe par le paiement de test du relais.
  expect((await fetch(`${RELAIS}/__paiement/testeur`, { method: "POST", body: JSON.stringify({ courriel }) })).ok).toBe(true);
  // Rien ne part chez Stripe : la page de paiement rend la main comme Stripe (?session=cs_…), toute autre adresse est coupée.
  const stripe: string[] = [];
  await context.route(/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//, async (route) => {
    const u = new URL(route.request().url());
    stripe.push(u.toString());
    const session = /\/(cs_test_e2e_\d+)$/.exec(u.pathname)?.[1];
    if (u.hostname === "checkout.stripe.com" && session) await route.fulfill({ status: 303, headers: { location: `${APP}/clone/essai?session=${session}` } });
    else await route.abort();
  });

  await inscrire(page, courriel);
  // L'onboarding d'abord (l'essai n'est plus avant lui), puis l'écran 8 une fois la construction finie.
  await passerPremiersPas(page, APP, undefined, "/clone/essai");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(TC.essai.titre);
  // Le logiciel renvoie à l'écran 8 tant que rien n'est choisi ; l'onboarding fini aussi.
  await page.goto(`${APP}/clone`);
  await expect(page).toHaveURL(`${APP}/clone/essai`);
  await page.goto(`${APP}/clone/premiers-pas`);
  await expect(page).toHaveURL(`${APP}/clone/essai`);

  // Les dates viennent de la porte (le relais les fixe au 15.03.2031), jamais de l'horloge du navigateur.
  await expect(page.getByText("15.03.2031", { exact: true })).toBeVisible();
  await expect(page.getByText(TC.essai.rappel("12.03"), { exact: true })).toBeVisible();
  // À l'année : le prix par mois, et le total de l'année dessous.
  await page.getByRole("button", { name: "À l’année" }).click();
  await expect(page.getByText(TC.essai.parAn("990 €"), { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Au mois" }).click();
  const essayer = page.getByRole("button", { name: TC.essai.essayer(TC.essai.noms.pro) });
  await expect(essayer).toBeEnabled();
  await essayer.click();
  await expect.poll(() => stripe.length).toBe(1);
  await expect(page).toHaveURL(`${APP}/clone`, { timeout: 20_000 });
  expect(stripe).toHaveLength(1);
  expect(new URL(stripe[0]).hostname).toBe("checkout.stripe.com");
  const etat = (await (await fetch(`${RELAIS}/__paiement/etat?courriel=${encodeURIComponent(courriel)}`)).json()) as { etat: string; retours: number };
  expect(etat).toEqual({ etat: "essai", retours: 1 });
  // L'essai ouvert : l'écran 8 n'est plus jamais montré.
  await page.goto(`${APP}/clone/essai`);
  await expect(page).toHaveURL(`${APP}/clone`);
});
