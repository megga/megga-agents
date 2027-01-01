import { expect, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// « Contacter le support » (Réglages, Aide ; Julien, 01.01.2027) : d'un clic, le panneau du support s'ouvre par-dessus les
// Réglages, qui restent ouverts ; on y écrit sans qu'ils reprennent le focus ; sa croix le ferme et le focus revient au
// bouton ; il reste ouvert quand on ferme les Réglages, et part avec le compte ou la session. Le script bloqué, le même bouton ouvre
// l'e-mail. Le script servi ici est un faux, posé comme le vrai (un cadre dans la page, hors des Réglages) : aucune demande ne
// part vers Intercom, et une seule qui partirait ferait échouer le parcours. Le clone tourne en local (CLONE_DIR).

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.157" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-support-${Date.now()}@exemple.fr`;
const SCRIPT = "https://widget.intercom.io/widget/essai123";

/**
 * Le faux Messenger : les gestes reçus dans window.gestesSupport, un cadre au même endroit et au même étage que le vrai. Comme
 * lui (vu le 01.01.2027), il annonce ses messages (aria-live), sans quoi une fenêtre qui s'ouvre le cacherait aux lecteurs
 * d'écran, et il réécrit dans l'onglet, après son arrêt, le message commencé.
 */
const FAUX_MESSENGER = `(() => {
  const rappels = { onShow: [], onHide: [] };
  window.gestesSupport = [];
  const fermer = () => { document.getElementById("intercom-container")?.remove(); rappels.onHide.forEach((f) => f()); };
  const montrer = () => {
    if (document.getElementById("intercom-container")) return;
    const c = document.createElement("div");
    c.id = "intercom-container";
    c.innerHTML = '<div aria-live="polite"></div>';
    const petit = innerWidth <= 450;
    const cadre = document.createElement("iframe");
    cadre.title = "Support";
    cadre.style.cssText = "position:fixed;z-index:2147483002;border:0;background:#fff;" + (petit ? "inset:0;width:100%;height:100%" : "right:20px;bottom:20px;width:400px;height:min(704px,calc(100% - 40px))");
    cadre.srcdoc = '<button aria-label="Fermer">x</button><textarea aria-label="Message"></textarea>';
    cadre.onload = () => { cadre.contentDocument.querySelector("button").onclick = fermer; rappels.onShow.forEach((f) => f()); };
    c.firstChild.append(cadre);
    document.body.append(c);
  };
  window.Intercom = (geste, x) => {
    window.gestesSupport.push([geste, typeof x === "function" ? null : x]);
    if (geste === "boot") document.cookie = "intercom-session-essai123=essai; path=/";
    if (geste === "onShow" || geste === "onHide") rappels[geste].push(x);
    if (geste === "show") montrer();
    if (geste === "shutdown") {
      document.getElementById("intercom-container")?.remove();
      setTimeout(() => sessionStorage.setItem("intercom.draft", "Bonjour"));
    }
  };
})();`;

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const code = ((await r.json()) as { texte: string | null }).texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

const gestes = (page: Page) => page.evaluate(() => (window as unknown as { gestesSupport: [string, Record<string, unknown> | null][] }).gestesSupport);
const mails = (page: Page) => page.evaluate(() => (window as unknown as { mails: string[] }).mails);

test("le support depuis l'Aide : le panneau par-dessus les Réglages, sa croix, le téléphone, l'e-mail quand il est bloqué, le départ", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  let bloque = false;
  let scripts = 0;
  await page.route(/intercom/, (route) => {
    if (route.request().url() !== SCRIPT) {
      erreurs.push(`demande inattendue : ${route.request().url()}`);
      return route.abort();
    }
    scripts += 1;
    return bloque ? route.abort() : route.fulfill({ contentType: "text/javascript", body: FAUX_MESSENGER });
  });
  // Les liens d'e-mail cliqués sont notés, jamais ouverts : la machine lancerait son logiciel de courrier.
  await page.addInitScript(() => {
    const mails = ((window as unknown as { mails: string[] }).mails = []) as string[];
    window.addEventListener(
      "click",
      (e) => {
        const a = e.target instanceof Element && e.target.closest("a");
        if (a && a.protocol === "mailto:") {
          e.preventDefault();
          mails.push(a.href);
        }
      },
      true,
    );
  });

  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe-du-parcours-support");
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  const reglages = page.getByRole("dialog");
  const contacter = page.getByRole("button", { name: "Contacter le support" });
  const panneau = page.locator("#intercom-container");
  const message = page.frameLocator('iframe[title="Support"]').getByLabel("Message");
  const croix = page.frameLocator('iframe[title="Support"]').getByRole("button", { name: "Fermer" });

  await test.step("un clic ouvre le panneau ; on y écrit, les Réglages restent ouverts", async () => {
    await page.getByRole("link", { name: "Camille, Réglages" }).click();
    await reglages.getByRole("link", { name: "Aide" }).click();
    await expect(contacter).toBeVisible();
    expect(scripts).toBe(0);
    const largeur = await contacter.evaluate((b: HTMLElement) => b.offsetWidth);
    // Le script retenu : le bouton est éteint sans changer de largeur, et un second clic ne fait rien.
    let lacher = () => {};
    const lache = new Promise<void>((f) => (lacher = f));
    await page.route(SCRIPT, (route) => lache.then(() => route.fallback()), { times: 1 });
    await contacter.click();
    await expect(contacter).toHaveAttribute("aria-busy", "true");
    expect(await contacter.evaluate((b: HTMLElement) => b.offsetWidth)).toBe(largeur);
    await contacter.click({ force: true });
    lacher();
    await expect(message).toBeVisible();
    await expect(contacter).not.toHaveAttribute("aria-busy");
    await message.click();
    await page.keyboard.type("Bonjour");
    await expect(message).toHaveValue("Bonjour");
    await expect(reglages).toBeVisible();
    expect(scripts).toBe(1);
  });

  await test.step("le titulaire n'est dit que par son jeton", async () => {
    const [boot, ...suite] = await gestes(page);
    expect(boot[0]).toBe("boot");
    expect(Object.keys(boot[1]!).sort()).toEqual(["api_base", "app_id", "hide_default_launcher", "intercom_user_jwt", "language_override", "page_title", "session_duration", "theme_mode"]);
    expect(boot[1]).toMatchObject({ app_id: "essai123", theme_mode: "light", language_override: "fr", hide_default_launcher: true, page_title: "MEGGA" });
    expect(suite.map(([g]) => g)).toEqual(["onShow", "onHide", "show"]);
    const charge = JSON.parse(Buffer.from(String(boot[1]!.intercom_user_jwt).split(".")[1], "base64url").toString()) as Record<string, unknown>;
    expect(charge).toMatchObject({ name: "Camille", email: COURRIEL, user_id: await page.getByText(/^MG-/).innerText() });
  });

  await test.step("la croix le ferme, le focus revient au bouton, les Réglages se ferment comme avant", async () => {
    await croix.click();
    await expect(panneau).toHaveCount(0);
    await expect(contacter).toBeFocused();
    await expect(reglages).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reglages).toHaveCount(0);
    await expect(page).toHaveURL(`${APP}/clone`);
  });

  await test.step("les Réglages fermés puis rouverts sous le panneau : il reste ouvert, et on y écrit toujours", async () => {
    await page.getByRole("link", { name: "Camille, Réglages" }).click();
    await reglages.getByRole("link", { name: "Aide" }).click();
    await contacter.click();
    await message.fill("Un écran");
    await reglages.getByRole("button", { name: "Fermer les réglages" }).click();
    await expect(reglages).toHaveCount(0);
    await expect(message).toHaveValue("Un écran");
    await page.getByRole("link", { name: "Camille, Réglages" }).click();
    await expect(reglages).toBeVisible();
    await message.click();
    await page.keyboard.type(" de plus");
    await expect(message).toHaveValue("Un écran de plus");
    await expect(reglages).toBeVisible();
    // Une fenêtre qui s'ouvre cache le reste de la page aux lecteurs d'écran : pas le panneau.
    expect(await panneau.evaluate((e) => !!e.closest("[aria-hidden=true], [inert]"))).toBe(false);
    await croix.click();
    expect(scripts).toBe(1);
  });

  await test.step("au téléphone : les deux boutons sous le texte, à droite, et le panneau prend l'écran", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${APP}/clone/reglages/aide`);
    // Les Réglages grandissent à l'ouverture : la mise en page se lit une fois posée.
    await expect(async () => {
      const texte = (await page.getByText("Identifiant de support").boundingBox())!;
      const copier = (await page.getByRole("button", { name: "Copier" }).boundingBox())!;
      const bouton = (await contacter.boundingBox())!;
      const carte = (await page.getByTestId("aide-support").boundingBox())!;
      expect(texte.width).toBeGreaterThan(250);
      expect(copier.y).toBeGreaterThanOrEqual(texte.y + texte.height);
      expect(bouton.y).toBe(copier.y);
      expect(bouton.x).toBeGreaterThan(copier.x + copier.width);
      expect(carte.x + carte.width - (bouton.x + bouton.width)).toBeCloseTo(16, 0);
    }).toPass({ timeout: 10_000 });
    await contacter.click();
    await message.fill("Depuis le téléphone");
    expect((await page.locator('iframe[title="Support"]').boundingBox())!.width).toBe(375);
    await croix.click();
    await expect(contacter).toBeFocused();
  });

  await test.step("la session fermée d'un autre appareil : « Session expirée », et le support se ferme, sans ouvrir d'e-mail", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${APP}/clone/reglages/aide`);
    await contacter.click();
    await expect(message).toBeVisible();
    await croix.click();
    await page.route("**/api/clone/support", (route) => route.fulfill({ status: 401, json: { erreur: "" } }), { times: 1 });
    await contacter.click();
    await expect(page.getByRole("dialog", { name: "Session expirée" })).toBeVisible();
    await expect(panneau).toHaveCount(0);
    expect((await gestes(page)).at(-1)![0]).toBe("shutdown");
    expect(await mails(page)).toEqual([]);
  });

  await test.step("le script bloqué : l'e-mail s'ouvre, et le bouton est son lien", async () => {
    bloque = true;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${APP}/clone/reglages/aide`);
    await contacter.click();
    const lien = page.getByRole("link", { name: "Contacter le support" });
    await expect(lien).toBeFocused();
    await expect(contacter).toHaveCount(0);
    expect(await mails(page)).toEqual(["mailto:support@megga.test"]);
    await lien.click();
    expect(await mails(page)).toHaveLength(2);
    bloque = false;
  });

  await test.step("se déconnecter : le panneau part avec le compte, et ne laisse ni cookie ni message commencé", async () => {
    // Par les liens : ouverts par leur adresse, les Réglages rechargent la page d'une section à l'autre, et le panneau avec.
    await page.goto(`${APP}/clone`);
    await page.getByRole("link", { name: "Camille, Réglages" }).click();
    await reglages.getByRole("link", { name: "Aide" }).click();
    await contacter.click();
    await expect(message).toBeVisible();
    await croix.click();
    const cookies = async () => (await page.context().cookies()).filter((c) => c.name.startsWith("intercom-")).length;
    expect(await cookies()).toBe(1);
    await reglages.getByRole("link", { name: "Général" }).click();
    // La page n'a pas été rechargée : le script y est encore, c'est lui qu'il faut arrêter.
    expect((await gestes(page)).at(-1)![0]).toBe("show");
    await reglages.getByRole("button", { name: "Se déconnecter" }).click();
    const confirmation = page.getByRole("dialog", { name: "Vous déconnecter ?" });
    await confirmation.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(page).toHaveURL(`${APP}/clone/a-bientot`);
    await expect(page.getByRole("link", { name: "Se reconnecter" })).toBeVisible();
    expect(await cookies()).toBe(0);
    expect(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((c) => c.startsWith("intercom")))).toEqual([]);
  });
  expect(erreurs).toEqual([]);
});
