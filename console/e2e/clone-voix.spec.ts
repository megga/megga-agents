import { expect, type Locator, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// La voix d'un agent (la toile, Main : .f-voix) : la ligne Voix de sa fiche et de celle du clone, sur la vraie porte. La voix, la
// vitesse et la langue se règlent au clic et au clavier, se retrouvent après un rechargement et survivent à un changement
// d'image ; sans choix, la voix change avec la mascotte ; un refus de la porte ramène la voix d'avant. Les voix viennent de la
// porte : aucun nom n'est écrit ici.
//
// CAPTURES nomme un dossier où garder une image de chaque écran.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.156" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `verif-voix-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-verification-voix";
const CAPTURES = process.env.CAPTURES;
const ORDINATEUR = { width: 1280, height: 900 };
const TELEPHONE = { width: 402, height: 691 };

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

const estReglage = (methode: string, url: string) => methode === "PUT" && /\/api\/clone\/agents\/\d+$/.test(url);
/** Un geste, et la réponse de la porte à son réglage. */
async function regler(page: Page, geste: () => Promise<unknown>, statut = 200): Promise<void> {
  const reponse = page.waitForResponse((r) => estReglage(r.request().method(), r.url()));
  await geste();
  expect((await reponse).status()).toBe(statut);
}

/** La fiche ouverte depuis sa pastille, et sa ligne Voix. */
async function ouvrirFiche(page: Page, pastille: Locator) {
  await expect(pastille).toBeVisible();
  await pastille.click();
  const fiche = page.locator(".ag-fiche");
  const ligne = fiche.getByRole("button", { name: /^Voix/ });
  await expect(ligne).toBeVisible();
  await page.waitForTimeout(900); // la fiche s'ouvre
  return {
    fiche,
    ligne,
    voix: fiche.getByRole("radiogroup", { name: "Voix" }),
    vitesse: fiche.getByRole("slider", { name: "Vitesse" }),
    langue: fiche.getByRole("button", { name: /^Langue/ }),
    langues: fiche.getByRole("radiogroup", { name: "Langue" }),
  };
}
const nommee = (voix: Locator, nom: string) => voix.getByRole("radio").filter({ has: voix.page().getByText(nom, { exact: true }) });
/** Le rang de la voix cochée dans la liste. */
const rangCoche = (voix: Locator) => voix.getByRole("radio").evaluateAll((l) => l.findIndex((b) => b.getAttribute("aria-checked") === "true"));

/**
 * Un refus de la porte, sur ordinateur puis au téléphone, où l'écran reste : elle reçoit une voix qu'elle ne connaît pas. Le
 * choix se voit, la voix d'avant revient, et la fiche le dit sans qu'on la fasse défiler.
 */
async function refuser(page: Page, f: Awaited<ReturnType<typeof ouvrirFiche>>, refusee: string, avant: string) {
  for (const taille of [ORDINATEUR, TELEPHONE]) {
    await page.setViewportSize(taille);
    let laisser = () => {};
    const retenue = new Promise<void>((ok) => (laisser = ok));
    await page.route(/\/api\/clone\/agents\/\d+$/, async (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      await retenue;
      await route.continue({ postData: JSON.stringify({ voix: { cle: "inconnue" } }) });
    });
    await regler(
      page,
      async () => {
        await nommee(f.voix, refusee).click();
        await expect(f.ligne).toContainText(refusee);
        laisser();
      },
      400,
    );
    await expect(f.ligne).toContainText(avant);
    const souci = f.fiche.locator(".ag-souci");
    await expect(souci).toHaveText("Un souci est survenu. Réessayez.");
    await page.unroute(/\/api\/clone\/agents\/\d+$/);
    // La fiche a encore de quoi défiler : le message n'y est en entier que s'il tient à son bas visible.
    expect(await f.fiche.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)).toBeGreaterThan(20);
    const [m, c] = [(await souci.boundingBox())!, (await f.fiche.boundingBox())!];
    expect(m.x).toBeGreaterThanOrEqual(c.x - 0.5);
    expect(m.x + m.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(m.y).toBeGreaterThanOrEqual(c.y);
    expect(m.y + m.height).toBeLessThanOrEqual(c.y + c.height + 0.5);
  }
}

test("la voix d'un agent et celle du clone, de la fiche à la porte", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize(ORDINATEUR);
  const image = async (nom: string) => {
    if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/${nom}.png` });
  };
  // Les voix que la porte propose, et les réglages partis.
  let noms: string[] = [];
  let cles: string[] = [];
  const partis: unknown[] = [];
  page.on("response", async (r) => {
    if (!r.url().endsWith("/api/clone/voix") || r.status() !== 200) return;
    const l = (await r.json().catch(() => null)) as { voix: { cle: string; nom: string }[] } | null;
    if (!l) return;
    noms = l.voix.map((v) => v.nom);
    cles = l.voix.map((v) => v.cle);
  });
  page.on("request", (r) => {
    if (estReglage(r.method(), r.url())) partis.push(r.postDataJSON());
  });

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

  // Un agent, et sa fiche.
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  await barre.getByRole("button", { name: "Nouvel agent" }).click();
  await page.getByLabel("Son prénom").fill("Lea");
  await page.getByLabel("Son métier").fill("Comptable");
  await page.getByRole("option", { name: /^Comptable/ }).first().click();
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
  const adresseAgent = page.url();
  const pastilleAgent = page.locator("header button[data-pastille-agent]").filter({ visible: true });
  let f = await ouvrirFiche(page, pastilleAgent);
  await expect.poll(() => noms.length).toBeGreaterThan(2);

  // Sans voix choisie, une autre mascotte change la voix ; la ligne ouverte pendant que l'image part le reste. Un clic sur la
  // voix montrée la garde : sa clé part, et l'image suivante ne la change plus.
  const autreImage = async () => {
    await f.fiche.getByRole("button", { name: "Image", exact: true }).click();
    await regler(page, () => f.fiche.locator('.ag-images button[aria-pressed="false"]').first().click());
    await expect(f.fiche.locator(".ag-images")).toHaveCount(0);
  };
  const montree = f.ligne.locator(".val");
  const deDepart = await montree.innerText();
  let relacher = () => {};
  const retenu = new Promise<void>((ok) => (relacher = ok));
  await page.route(/\/api\/clone\/agents\/\d+$/, async (route) => {
    if (route.request().method() === "PUT") await retenu;
    await route.fallback();
  });
  await f.fiche.getByRole("button", { name: "Image", exact: true }).click();
  await regler(page, async () => {
    await f.fiche.locator('.ag-images button[aria-pressed="false"]').first().click();
    await f.ligne.click();
    await expect(f.ligne).toHaveAttribute("aria-expanded", "true");
    await expect(montree).toHaveText(deDepart);
    relacher();
  });
  await page.unroute(/\/api\/clone\/agents\/\d+$/);
  await expect(montree).not.toHaveText(deDepart);
  await expect(f.ligne).toHaveAttribute("aria-expanded", "true");
  const gardee = await montree.innerText();
  partis.length = 0;
  await regler(page, () => nommee(f.voix, gardee).click());
  expect(partis).toEqual([{ voix: { cle: cles[noms.indexOf(gardee)] } }]);
  await autreImage();
  await expect(montree).toHaveText(gardee);

  // La ligne s'ouvre sur les voix, la vitesse et la langue ; rien n'est parti.
  partis.length = 0;
  await expect(f.ligne).toHaveAttribute("aria-expanded", "false");
  await f.ligne.click();
  await expect(f.ligne).toHaveAttribute("aria-expanded", "true");
  await expect(f.voix.getByRole("radio")).toHaveCount(noms.length);
  await expect(f.voix.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "Normale");
  await expect(f.langue).toContainText("Automatique");
  await page.waitForTimeout(500); // la fiche défile jusqu'au panneau
  await image("1-voix-ouverte");

  // Les flèches passent d'une voix à l'autre sans rien envoyer ; Entrée choisit, et la ligne le dit.
  const depart = await rangCoche(f.voix);
  const choisie = noms[(depart + 2) % noms.length];
  await f.voix.getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(nommee(f.voix, choisie)).toBeFocused();
  expect(partis).toEqual([]);
  await regler(page, () => page.keyboard.press("Enter"));
  await expect(f.ligne).toContainText(choisie);
  await expect(nommee(f.voix, choisie)).toHaveAttribute("aria-checked", "true");

  // La vitesse au clavier : Fin, puis trois crans en arrière, envoyés en une fois après la pause.
  partis.length = 0;
  await f.vitesse.focus();
  await regler(page, async () => {
    await page.keyboard.press("End");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  });
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "×1,05");
  expect(partis).toEqual([{ voix: { vitesse: 1.05 } }]);

  // À la souris : rien ne part avant le relâchement ; près de la normale, elle s'y aimante. Échap annule le glissement, et la
  // fiche reste ouverte.
  partis.length = 0;
  await f.vitesse.scrollIntoViewIfNeeded();
  const b = (await f.vitesse.boundingBox())!;
  const [y, a] = [b.y + b.height / 2, (part: number) => b.x + b.width * part];
  await page.mouse.move(a(0.8), y);
  await page.mouse.down();
  await page.mouse.move(a(0.55), y, { steps: 5 });
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "Normale");
  await page.keyboard.press("Escape");
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "×1,05");
  await page.mouse.up();
  await expect(f.fiche).toBeVisible();
  expect(partis).toEqual([]);
  await regler(page, async () => {
    await page.mouse.move(a(0.8), y);
    await page.mouse.down();
    await page.mouse.move(b.x - 200, y, { steps: 5 });
    await image("2-jauge-etiree");
    expect(partis).toEqual([]);
    await page.mouse.up();
  });
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "×0,75");

  // La langue : la liste se referme au choix, et le focus revient à sa ligne.
  await f.langue.click();
  await expect(f.langue).toHaveAttribute("aria-expanded", "true");
  await expect(f.langues.getByRole("radio", { checked: true })).toHaveText("Automatique");
  await expect(f.langues.getByRole("radio", { name: "Portugais" })).toHaveCount(0);
  await page.waitForTimeout(500);
  await image("3-langues");
  await f.langues.getByRole("radio", { name: "Italien" }).focus();
  await regler(page, () => page.keyboard.press("Enter"));
  await expect(f.langues).toHaveCount(0);
  await expect(f.langue).toContainText("Italien");
  await expect(f.langue).toBeFocused();

  // Rechargée : tout est là.
  await page.reload();
  f = await ouvrirFiche(page, pastilleAgent);
  await expect(f.ligne).toContainText(choisie);
  await f.ligne.click();
  await expect(nommee(f.voix, choisie)).toHaveAttribute("aria-checked", "true");
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "×0,75");
  await expect(f.langue).toContainText("Italien");

  // Une autre image : la voix choisie reste.
  await autreImage();
  await expect(f.ligne).toContainText(choisie);

  // La vitesse réglée au clavier part même si la fiche se ferme avant la pause.
  await f.ligne.click();
  await f.vitesse.focus();
  await regler(page, async () => {
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
  });
  await expect(f.fiche).toHaveCount(0);
  f = await ouvrirFiche(page, pastilleAgent);
  await f.ligne.click();
  await expect(f.vitesse).toHaveAttribute("aria-valuetext", "×0,8");

  // Un refus de la porte : la première voix de la liste qui n'est pas la sienne, visible sans défiler.
  await refuser(page, f, noms.find((n) => n !== choisie)!, choisie);
  await page.setViewportSize(ORDINATEUR);
  await page.keyboard.press("Escape");
  await expect(f.fiche).toHaveCount(0);

  // Le clone a sa ligne aussi ; sa voix est la sienne, et celle de l'agent n'a pas bougé.
  await page.goto(`${APP}/clone`);
  const pastilleClone = page.locator("header button[data-pastille-clone]").filter({ visible: true });
  f = await ouvrirFiche(page, pastilleClone);
  await f.ligne.click();
  await page.waitForTimeout(500);
  await image("4-voix-du-clone");
  await expect(f.voix.getByRole("radio", { checked: true })).toHaveCount(1);
  const cochee = noms[await rangCoche(f.voix)];
  await refuser(page, f, noms.find((n) => n !== cochee)!, cochee);
  // Au clavier, sur ce téléphone : en remontant la liste, la voix visée ne passe jamais sous le bandeau, où est la pastille.
  await f.voix.getByRole("radio").last().focus();
  for (const nom of [...noms].reverse().slice(1)) {
    await page.keyboard.press("ArrowUp");
    await expect(nommee(f.voix, nom)).toBeFocused();
    const sousLeBandeau = await f.fiche.evaluate((e) => document.activeElement!.getBoundingClientRect().top - e.getBoundingClientRect().top - parseFloat(getComputedStyle(e, "::before").height));
    expect(sousLeBandeau).toBeGreaterThanOrEqual(-0.5);
  }
  await page.setViewportSize(ORDINATEUR);
  const duClone = noms.find((n) => n !== cochee && n !== choisie)!;
  await regler(page, () => nommee(f.voix, duClone).click());
  await page.reload();
  f = await ouvrirFiche(page, pastilleClone);
  await expect(f.ligne).toContainText(duClone);
  await page.goto(adresseAgent);
  f = await ouvrirFiche(page, pastilleAgent);
  await expect(f.ligne).toContainText(choisie);

  // Sur un téléphone, mouvements réduits : le panneau s'ouvre, et la page ne défile pas de côté.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await f.ligne.click();
  await expect(f.voix).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await image("5-telephone");
});
