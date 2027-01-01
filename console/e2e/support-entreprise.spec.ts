import { expect, type Page, test } from "@playwright/test";
import { clientNeuf, ESPACE } from "./entreprise";
import { FAUX_MESSENGER, gestes, mails, noterMails, SCRIPT } from "./faux-messenger";

// « Contacter le support » dans l'Aide de l'espace d'une entreprise : le même panneau que dans un clone, au nom de chaque membre
// (Julien, 01.01.2027 : pour chaque client). Deux membres de la même entreprise, chacun dans son navigateur ; puis l'accès
// fermé, et le script bloqué. Le script servi est un faux : aucune demande ne part vers Intercom.

test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.158" } });

type Jeton = { user_id: string; email: string; name: string };
const dit = async (page: Page) => JSON.parse(Buffer.from(String((await gestes(page))[0][1]!.intercom_user_jwt).split(".")[1], "base64url").toString()) as Jeton;

test("chaque membre d'une entreprise ouvre le support à son nom ; sa session fermée le ferme ; bloqué, l'e-mail s'ouvre", async ({ browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const inattendues: string[] = [];
  let bloque = false;

  async function membre(courriel: string) {
    const contexte = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.51.100.158" } });
    const page = await contexte.newPage();
    await page.route(/intercom/, (route) => {
      if (route.request().url() !== SCRIPT) {
        inattendues.push(route.request().url());
        return route.abort();
      }
      return bloque ? route.abort() : route.fulfill({ contentType: "text/javascript", body: FAUX_MESSENGER });
    });
    await noterMails(page);
    await clientNeuf(page, courriel, "un-mot-de-passe-du-support-entreprise");
    await page.goto(`${ESPACE}/aide`);
    return page;
  }
  const bouton = (page: Page) => page.getByRole("button", { name: "Écrire, Contacter le support" });
  const panneau = (page: Page) => page.frameLocator('iframe[title="Support"]');

  const suffixe = `${Date.now()}@exemple.fr`;
  const dites: Jeton[] = [];
  const pages: Page[] = [];
  for (const courriel of [`support-un-${suffixe}`, `support-deux-${suffixe}`]) {
    const page = await membre(courriel);
    await bouton(page).click();
    await expect(panneau(page).getByLabel("Message")).toBeVisible();
    dites.push(await dit(page));
    expect(dites.at(-1)).toMatchObject({ email: courriel, name: "Camille Essai", user_id: expect.stringMatching(/^MG-\w{4}-\w{4}$/) });
    pages.push(page);
  }
  expect(dites[0].user_id).not.toBe(dites[1].user_id);

  const [un, deux] = pages;
  await test.step("la croix le ferme, et le focus revient au bouton ; le thème sombre le suit", async () => {
    await panneau(un).getByRole("button", { name: "Fermer" }).click();
    await expect(un.locator("#intercom-container")).toHaveCount(0);
    await expect(bouton(un)).toBeFocused();
    await un.evaluate(() => document.documentElement.setAttribute("data-theme", "douce"));
    await bouton(un).click();
    await expect(panneau(un).getByLabel("Message")).toBeVisible();
    expect(await gestes(un)).toContainEqual(["update", { theme_mode: "dark" }]);
    await panneau(un).getByRole("button", { name: "Fermer" }).click();
  });

  await test.step("la session fermée d'un autre appareil : le panneau rouvert se ferme", async () => {
    await un.context().clearCookies({ name: /session/ });
    await bouton(un).click();
    await expect(un.locator("#intercom-container")).toHaveCount(0);
    expect((await gestes(un)).at(-1)![0]).toBe("shutdown");
  });

  await test.step("le script bloqué : l'e-mail s'ouvre, du même bouton", async () => {
    bloque = true;
    await deux.reload();
    await bouton(deux).click();
    await expect.poll(() => mails(deux)).toEqual(["mailto:support@megga.test"]);
    await expect(deux.getByRole("link", { name: "Écrire, Contacter le support" })).toBeVisible();
  });
  expect(inattendues).toEqual([]);
  for (const p of pages) await p.context().close();
});
