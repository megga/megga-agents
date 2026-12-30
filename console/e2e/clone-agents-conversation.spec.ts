import { expect, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// Le clone et les autres agents (docs/clones-et-agents.md, lot 2). Le clone est un agent, celui qui a appris du titulaire ; les
// autres ont appris un métier. Chacun a sa conversation : celle du clone à /clone, celle d'un autre agent à
// /clone/agents/<id>, sous sa pastille, avec son visage. Leurs fiches disent ce que chacun a appris.
//
// Le parcours crée un agent, lui parle, lit sa fiche puis celle du clone, et vérifie que les deux conversations ne se mêlent
// pas. CAPTURES nomme un dossier où garder une image de chaque écran.
//
// Next garde dans la page l'écran qu'on vient de quitter, caché : un texte se cherche donc parmi ce qui se voit (toBeVisible,
// toBeHidden), jamais dans tout le contenu de `main`.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.143" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `verif-agents-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-verification-agents";
const CAPTURES = process.env.CAPTURES;

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

// Au chargement, l'en-tête existe un instant en double, l'un caché : seul celui qui se voit compte.
const pastilleVue = (page: Page) => page.locator("header button[data-pastille-clone]").filter({ visible: true });

test("un agent a sa conversation et sa fiche, à part de celles du clone", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const image = async (nom: string) => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png` });
  };

  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP, "Je suis graphiste.");
  await expect(page).toHaveURL(`${APP}/clone`);

  // Le premier message du clone est déjà là. Sa réponse est donc la deuxième bulle ; ses trois points (il écrit) n'en sont pas une.
  const bulles = page.locator(".bulle:visible").filter({ hasNot: page.locator(".points") });
  await expect(bulles).toHaveCount(1);
  await expect(bulles.first()).toContainText("Bonjour Camille.");
  await image("0-premier-message");

  // Un message au clone : il reste dans sa conversation.
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill("Bonjour, ceci est pour mon clone.");
  await page.getByRole("button", { name: "Envoyer" }).click();
  await expect(bulles).toHaveCount(2, { timeout: 60_000 });

  // La barre : le clone d'abord, « Votre clone » là où les autres diront leur métier.
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  await expect(barre.getByRole("link", { name: /Votre clone/ })).toBeVisible();

  // Un nouvel agent : son prénom, son métier, puis sa conversation.
  await barre.getByRole("button", { name: "Nouvel agent" }).click();
  await page.getByLabel("Son prénom").fill("Lea");
  await page.getByLabel("Son métier").fill("Comptable");
  await page.getByRole("option", { name: /^Comptable/ }).first().click();
  await image("1-nouvel-agent");
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
  const adresseAgent = page.url();

  // Sa pastille : son prénom et son métier ; la conversation est vide, celle du clone n'y est pas.
  const pastille = page.locator("header button[data-pastille-agent]");
  await expect(pastille).toContainText("Lea");
  await expect(pastille).toContainText("Comptable");
  await expect(page.getByText("ceci est pour mon clone")).toBeHidden();
  await expect(page.locator(".bulle:visible")).toHaveCount(0);
  await expect(barre.getByRole("link", { name: "Lea" })).toHaveAttribute("aria-current", "page");
  await image("2-conversation-agent-vide");

  // Un message à l'agent : il répond dans sa conversation, sous son visage.
  await page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true }).fill("Bonjour, ceci est pour ma comptable.");
  await page.getByRole("button", { name: "Envoyer" }).filter({ visible: true }).click();
  await expect(page.locator(".bulle:visible").first()).toBeVisible({ timeout: 60_000 });
  await image("3-conversation-agent");

  // Sa fiche, depuis sa pastille : ce qu'il a appris.
  await pastille.click();
  const fiche = page.locator(".ag-fiche");
  await expect(fiche).toContainText("Il connaît son métier, et ce que votre clone sait de vous.");
  await page.waitForTimeout(900);
  await image("4-fiche-agent");
  await page.keyboard.press("Escape");

  // Un message commencé pour l'agent reste le sien : il ne passe pas dans la saisie du clone, et l'attend à son retour.
  const saisieVue = () => page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true });
  await saisieVue().fill("Brouillon pour Lea");
  // D'abord sans recharger : Next garde l'écran quitté, caché, et le remontre tel quel.
  await barre.getByRole("link", { name: /Votre clone/ }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(pastilleVue(page)).toBeVisible();
  await expect(saisieVue()).toHaveValue("");
  await barre.getByRole("link", { name: "Lea" }).click();
  await expect(page).toHaveURL(adresseAgent);
  await expect(saisieVue()).toHaveValue("Brouillon pour Lea");
  // Puis rechargé : le brouillon est gardé dans l'onglet, sous la clé de cette conversation.
  await page.goto(`${APP}/clone`);
  await expect(pastilleVue(page)).toBeVisible();
  await expect(saisieVue()).toHaveValue("");
  await page.goto(adresseAgent);
  await expect(saisieVue()).toHaveValue("Brouillon pour Lea");
  await saisieVue().fill("");
  await expect(page.locator(".bulle:visible").first()).toBeVisible();

  // Sa réponse remise au clone : elle arrive dans la saisie du clone, où elle attend d'être relue ; rien n'est envoyé.
  await page.locator(".bulle:visible").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Transmettre à Nilo" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  const saisie = page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true });
  await expect(saisie).toHaveValue(/^Lea a répondu\u00A0:\n\n/);
  // Dans la saisie seulement : aucune bulle ne le porte, rien n'est parti.
  await expect(page.locator(".bulle:visible, .msg-moi:visible").filter({ hasText: "Lea a répondu" })).toHaveCount(0);
  await image("6-transmis-au-clone");

  // Ce que le message en déclare à la porte (lib/clone-transmis.ts) : le texte posé tant qu'il est intact, tout le message dès
  // qu'il est retouché, rien une fois le champ vidé.
  const pose = await saisie.inputValue();
  const envoyer = async () => {
    const [demande] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/clone/messages")),
      page.getByRole("button", { name: "Envoyer" }).filter({ visible: true }).click(),
    ]);
    await (await demande.response())?.finished();
    return demande.postDataJSON() as { texte: string; transmis?: string[] };
  };
  // Un texte remis à la saisie, son curseur est posé à la fin à l'image suivante : une sélection faite avant serait défaite.
  const curseurPose = () => page.evaluate(() => new Promise<void>((fini) => requestAnimationFrame(() => requestAnimationFrame(() => fini()))));
  const transmettre = async () => {
    await barre.getByRole("link", { name: "Lea" }).click();
    await expect(page).toHaveURL(adresseAgent);
    await page.locator(".bulle:visible").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Transmettre à Nilo" }).click();
    await expect(page).toHaveURL(`${APP}/clone`);
  };
  // Rechargé, il revient avec ce qu'il déclare ; les mots ajoutés autour n'y changent rien.
  // Il est gardé dans l'onglet une fois la conversation lue : sans l'attendre, le rechargement passe avant.
  await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith("clone-transmis:")))).toBe(true);
  await page.reload();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.fill(`${pose}\n\nQu'en penses-tu ?`);
  expect(await envoyer()).toEqual({ texte: `${pose}\n\nQu'en penses-tu ?`, transmis: [pose] });
  await expect(saisie).toHaveValue("");

  // Transmis deux fois, refusé une fois (le message revient au champ), puis une copie retouchée : tout est déclaré.
  await transmettre();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.fill(`${pose}\n\nMes mots.`);
  await transmettre();
  const double = `${pose}\n\n${pose}\n\nMes mots.`;
  await expect(saisie).toHaveValue(double);
  await curseurPose();
  await page.route("**/api/clone/messages", (r) => r.fulfill({ status: 429, json: { erreur: "Refus d'essai" } }), { times: 1 });
  expect((await envoyer()).transmis).toEqual([pose]);
  await expect(saisie).toHaveValue(double);
  await curseurPose();
  const retouche = double.replace("Mes mots.", "Mes mots à moi.").replace("a répondu", "répond");
  await saisie.fill(retouche);
  expect(await envoyer()).toEqual({ texte: retouche, transmis: [retouche] });
  await expect(saisie).toHaveValue("");

  // Vidé, puis annulé : le texte revient, et sa déclaration avec lui.
  await transmettre();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.press("ControlOrMeta+a");
  await saisie.press("Backspace");
  await expect(saisie).toHaveValue("");
  await saisie.press("ControlOrMeta+z");
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  expect((await envoyer()).transmis).toEqual([pose]);
  await expect(saisie).toHaveValue("");

  // Retouché, vidé, puis annulé : tout ce qui revient est déclaré.
  await transmettre();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.press("ControlOrMeta+a");
  await saisie.press("ArrowRight");
  await saisie.pressSequentially(" retouche");
  await saisie.press("ArrowLeft");
  await saisie.press("ControlOrMeta+a");
  await saisie.press("ArrowLeft");
  await saisie.press("Delete");
  const altere = await saisie.inputValue();
  expect(altere).not.toContain(pose);
  await saisie.press("ControlOrMeta+a");
  await saisie.press("Backspace");
  await saisie.press("ControlOrMeta+z");
  await expect(saisie).toHaveValue(altere);
  expect(await envoyer()).toEqual({ texte: altere, transmis: [altere] });
  await expect(saisie).toHaveValue("");

  // Tout sélectionné, puis ses mots tapés par-dessus : le message part sans rien déclarer.
  await transmettre();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.press("ControlOrMeta+a");
  await saisie.pressSequentially("Mes mots par-dessus.");
  expect(await envoyer()).toEqual({ texte: "Mes mots par-dessus." });
  await expect(saisie).toHaveValue("");

  // Vidé, puis ses propres mots : le message part sans rien déclarer.
  await transmettre();
  await expect(saisie).toHaveValue(pose);
  await curseurPose();
  await saisie.press("ControlOrMeta+a");
  await saisie.press("Backspace");
  await saisie.pressSequentially("Mes mots seuls.");
  expect(await envoyer()).toEqual({ texte: "Mes mots seuls." });
  await expect(saisie).toHaveValue("");
  await page.goto(adresseAgent);

  // Relue après un rechargement : la conversation est gardée, à son adresse.
  await page.reload();
  await expect(page.getByText("ceci est pour ma comptable")).toBeVisible();

  // Le clone : sa conversation n'a pas le message de l'agent, et sa fiche dit ce qu'il a appris.
  await barre.getByRole("link", { name: /Votre clone/ }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(page.getByText("ceci est pour mon clone")).toBeVisible();
  await expect(page.getByText("ceci est pour ma comptable")).toBeHidden();
  await pastilleVue(page).click();
  await expect(page.locator(".ag-fiche")).toContainText("Il a appris de vous.");
  await page.waitForTimeout(900);
  await image("5-fiche-clone");
  await page.keyboard.press("Escape");

  // Le premier rang n'est pas un « autre agent » : son adresse d'agent renvoie à sa conversation.
  await page.goto(adresseAgent.replace(/\d+$/, "1"));
  await expect(page).toHaveURL(`${APP}/clone`);
  // Un agent qui n'existe pas : l'écran le dit.
  await page.goto(adresseAgent.replace(/\d+$/, "987654"));
  await expect(page.getByText("Cet agent n’existe plus.")).toBeVisible();

  // Supprimé depuis sa propre conversation : retour à celle du clone, la barre ne le montre plus.
  await page.goto(adresseAgent);
  await page.locator("header button[data-pastille-agent]").click();
  await page.locator(".ag-fiche").getByRole("button", { name: "Supprimer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Supprimer" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(barre.getByRole("link", { name: "Lea" })).toHaveCount(0);
  await expect(page.getByText("ceci est pour mon clone")).toBeVisible();
});
