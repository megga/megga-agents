import { type Browser, type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// Toucher à côté de la fiche d'un agent la referme (src/components/clone/toucher-a-cote.ts), à la souris et au doigt, pour un
// agent et pour le clone. Dans l'écran, ce toucher ne fait rien d'autre ; dans les deux barres, il garde son action. La
// conversation défile derrière la fiche ouverte ; une fenêtre, le choix d'un fichier et une jauge relâchée dehors la laissent là.
// Au doigt, ce sont de vrais événements de toucher : le navigateur en tire lui-même le défilement, l'appui long et le clic.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `verif-a-cote-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-verification-a-cote";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

type Taille = { width: number; height: number };
type Point = { x: number; y: number };
type Ecran = { nom: string; taille: Taille; doigt: boolean };
const ORDINATEUR: Ecran = { nom: "1440×900 à la souris", taille: { width: 1440, height: 900 }, doigt: false };
const TELEPHONE: Ecran = { nom: "402×691 au doigt", taille: { width: 402, height: 691 }, doigt: true };
const PETIT: Ecran = { nom: "320×568 au doigt", taille: { width: 320, height: 568 }, doigt: true };
/** Assez large pour que les bulles dépassent de la fiche. */
const TABLETTE: Ecran = { nom: "1180×820 au doigt", taille: { width: 1180, height: 820 }, doigt: true };

let session: Awaited<ReturnType<BrowserContext["storageState"]>>;
let adresseAgent = "";
const QUI = ["agent", "clone"] as const;
type Qui = (typeof QUI)[number];
const adresseDe = (qui: Qui) => (qui === "agent" ? adresseAgent : `${APP}/clone`);
const pastilleDe = (page: Page, qui: Qui) => page.locator(`header button[data-pastille-${qui}]`).filter({ visible: true });
const saisieDe = (page: Page) => page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true });
const ficheDe = (page: Page) => page.locator(".ag-fiche");

/** Une page de la même session, à sa taille. Son adresse à elle : l'inscription compte ses codes par adresse IP. */
async function ouvrirPage(browser: Browser, { taille, doigt }: Ecran, plus: { reducedMotion?: "reduce"; neuve?: boolean } = {}): Promise<Page> {
  const contexte = await browser.newContext({
    storageState: plus.neuve ? undefined : session,
    viewport: taille,
    hasTouch: doigt,
    reducedMotion: plus.reducedMotion,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${200 + (test.info().workerIndex % 50)}` },
  });
  return contexte.newPage();
}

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

/** Un message de soixante lignes, et sa réponse : la conversation a de quoi défiler. */
async function allonger(page: Page) {
  const champ = saisieDe(page);
  await champ.fill(Array.from({ length: 60 }, (_, i) => `Ligne ${i + 1}`).join("\n"));
  const envoyer = page.getByRole("button", { name: "Envoyer" }).filter({ visible: true });
  await expect(envoyer).toBeEnabled({ timeout: 30_000 });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(envoyer).toBeEnabled({ timeout: 60_000 });
  await champ.fill("");
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(5 * 60_000);
  const page = await ouvrirPage(browser, ORDINATEUR, { neuve: true });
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
  await allonger(page);
  await page.getByRole("navigation", { name: "Vos agents" }).getByRole("button", { name: "Nouvel agent" }).click();
  await page.getByLabel("Son prénom").fill("Lea");
  await page.getByLabel("Son métier").fill("Comptable");
  await page.getByRole("option", { name: /^Comptable/ }).first().click();
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
  adresseAgent = page.url();
  await allonger(page);
  session = await page.context().storageState();
  await page.context().close();
});

/** Le milieu d'un élément, s'il est bien ce qu'on y touche. */
async function milieu(el: Locator): Promise<Point> {
  const b = (await el.boundingBox())!;
  const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  expect(await el.evaluate((e, { x, y }) => e.contains(document.elementFromPoint(x, y)), p)).toBe(true);
  return p;
}
const toucher = (page: Page, { doigt }: Ecran, { x, y }: Point) => (doigt ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

/** Le doigt posé, déplacé, relevé. */
async function glisser(page: Page, de: Point, vers: Point, { tenir = 0 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const doigt = (type: "touchStart" | "touchMove" | "touchEnd", p?: Point) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  await doigt("touchStart", de);
  await page.waitForTimeout(tenir);
  if (vers !== de)
    for (let i = 1; i <= 12; i++) {
      await doigt("touchMove", { x: de.x + ((vers.x - de.x) * i) / 12, y: de.y + ((vers.y - de.y) * i) / 12 });
      await page.waitForTimeout(16);
    }
  await doigt("touchEnd");
  await cdp.detach();
}

/**
 * La conversation : son défilement, et un point d'elle à côté de la fiche ouverte, sur la gauche, ou sous elle au téléphone.
 * Pas à moins de 10 px d'elle : Chrome y donne le toucher à la fiche, sa tolérance pour le doigt.
 */
const conversation = (page: Page) =>
  page.evaluate(() => {
    let fil = [...document.querySelectorAll(".msg-moi")].find((e) => e.getClientRects().length)?.parentElement;
    while (fil && !(fil.scrollHeight > fil.clientHeight + 100 && getComputedStyle(fil).overflowY === "auto")) fil = fil.parentElement;
    if (!fil) throw new Error("la conversation ne défile pas");
    const r = fil.getBoundingClientRect();
    const f = document.querySelector(".ag-fiche")!.getBoundingClientRect();
    const p = f.left - r.left > 20 ? { x: r.left + 3, y: Math.round(r.top + r.height / 2) } : { x: f.left + 60, y: Math.round(f.bottom) + 10 };
    if (!fil.contains(document.elementFromPoint(p.x, p.y))) throw new Error("la fiche couvre toute la conversation");
    return { p, haut: fil.scrollTop };
  });

/** Ce que l'écran derrière la fiche reçoit à partir de maintenant. */
async function guetter(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const f = window as unknown as { recus?: string[] };
    const neuf = !f.recus;
    f.recus = [];
    if (!neuf) return;
    for (const type of ["pointerdown", "mousedown", "touchend", "contextmenu", "click"])
      document.querySelector("[data-zone-ecran]")!.addEventListener(type, (e) => !(e.target as Element).closest(".ag-fiche") && f.recus!.push(type), true);
  });
  return () => page.evaluate(() => (window as unknown as { recus: string[] }).recus);
}

async function ouvrir(page: Page, ecran: Ecran, qui: Qui, attendre = 900) {
  await toucher(page, ecran, await milieu(pastilleDe(page, qui)));
  await expect(ficheDe(page)).toBeVisible();
  await page.waitForTimeout(attendre);
}
async function arriver(page: Page, qui: Qui) {
  await page.goto(adresseDe(qui));
  await expect(page.locator(".msg-moi:visible").first()).toBeVisible();
  await expect(pastilleDe(page, qui)).toHaveAttribute("aria-expanded", "false");
  await page.waitForTimeout(500);
}

for (const ecran of [ORDINATEUR, TELEPHONE, PETIT])
  for (const qui of QUI)
    test(`la fiche ${qui === "agent" ? "d'un agent" : "du clone"} : à côté, elle se referme, et rien d'autre (${ecran.nom})`, async ({ browser }) => {
      test.setTimeout(90_000);
      const page = await ouvrirPage(browser, ecran);
      await arriver(page, qui);
      const fiche = ficheDe(page);

      await test.step("la conversation défile, la fiche reste ; un toucher la referme", async () => {
        await ouvrir(page, ecran, qui);
        const { p, haut } = await conversation(page);
        if (ecran.doigt) await glisser(page, p, { x: p.x, y: p.y + 160 });
        else {
          await page.mouse.move(p.x, p.y);
          await page.mouse.wheel(0, -160);
        }
        await expect.poll(async () => (await conversation(page)).haut).toBeLessThan(haut - 60);
        await page.waitForTimeout(700);
        await expect(fiche).toHaveCount(1);
        const recus = await guetter(page);
        await toucher(page, ecran, p);
        await expect(fiche).toHaveCount(0);
        expect(await recus()).toEqual([]);
        await expect(pastilleDe(page, qui)).toBeFocused();
      });

      await test.step("la saisie ne prend pas le focus ; la fiche refermée, elle le prend", async () => {
        await ouvrir(page, ecran, qui);
        const recus = await guetter(page);
        const p = await milieu(saisieDe(page));
        await toucher(page, ecran, p);
        await expect(fiche).toHaveCount(0);
        expect(await recus()).toEqual([]);
        await expect(saisieDe(page)).not.toBeFocused();
        await expect(pastilleDe(page, qui)).toBeFocused();
        await toucher(page, ecran, p);
        await expect(saisieDe(page)).toBeFocused();
        expect(await recus()).toContain("click");
      });

      await test.step("pendant qu'elle se referme, un toucher va à ce qui est derrière", async () => {
        await ouvrir(page, ecran, qui);
        const p = await milieu(saisieDe(page));
        await toucher(page, ecran, (await conversation(page)).p);
        await toucher(page, ecran, p);
        await expect(saisieDe(page)).toBeFocused();
        await expect(fiche).toHaveCount(0);
        await expect(saisieDe(page)).toBeFocused();
      });

      if (qui === "clone")
        await test.step("sa pastille la referme sans la rouvrir, même touchée deux fois", async () => {
          await ouvrir(page, ecran, qui);
          const p = await milieu(pastilleDe(page, qui));
          // Combien de temps la fiche met à partir : un second toucher ne coupe pas son animation.
          const parti = page.evaluate(
            () =>
              new Promise<number>((ok) => {
                let debut = 0;
                addEventListener("pointerup", () => (debut ||= performance.now()), true);
                const voir = () => (document.querySelector(".ag-fiche") ? requestAnimationFrame(voir) : ok(performance.now() - debut));
                voir();
              }),
          );
          await toucher(page, ecran, p);
          await toucher(page, ecran, p);
          expect(await parti).toBeGreaterThan(400);
          await page.waitForTimeout(800);
          await expect(fiche).toHaveCount(0);
        });

      await test.step("un lien d'une barre mène à son écran, et la fiche se referme", async () => {
        await ouvrir(page, ecran, qui);
        const barre = page.getByRole("navigation", { name: ecran.doigt ? "Navigation" : "Vos agents", exact: true });
        await toucher(page, ecran, await milieu(barre.getByRole("link", { name: "Journal", exact: true })));
        await expect(page).toHaveURL(`${APP}/clone/journal`);
        await expect(fiche).toHaveCount(0);
      });
      await page.context().close();
    });

for (const ecran of [ORDINATEUR, TELEPHONE])
  test(`ce qui ne referme pas la fiche : une fenêtre, un fichier, une jauge relâchée dehors (${ecran.nom})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await ouvrirPage(browser, ecran);
    await arriver(page, "agent");
    await ouvrir(page, ecran, "agent");
    const fiche = ficheDe(page);
    const reste = async () => {
      await page.waitForTimeout(700);
      await expect(fiche).toHaveCount(1);
    };
    const bouton = async (nom: string | RegExp) => {
      const b = fiche.getByRole("button", { name: nom });
      await b.scrollIntoViewIfNeeded();
      await toucher(page, ecran, await milieu(b));
    };

    await bouton("Supprimer");
    const fenetre = page.getByRole("dialog");
    await expect(fenetre).toBeVisible();
    await page.waitForTimeout(400);
    await toucher(page, ecran, await milieu(fenetre.getByRole("button", { name: "Annuler" })));
    await expect(fenetre).toHaveCount(0);
    await reste();

    await bouton("Image");
    const choix = page.waitForEvent("filechooser");
    await bouton("Votre galerie");
    const envoi = page.waitForResponse((r) => r.request().method() === "PUT" && /\/api\/clone\/agents\/\d+$/.test(r.url()));
    await (await choix).setFiles({ name: "photo.png", mimeType: "image/png", buffer: PIXEL });
    expect((await envoi).status()).toBe(200);
    await reste();

    await bouton(/^Voix/);
    const vitesse = fiche.getByRole("slider", { name: "Vitesse" });
    await vitesse.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await vitesse.scrollIntoViewIfNeeded();
    const de = await milieu(vitesse);
    const dehors = { x: (await page.locator("main").boundingBox())!.x + 1, y: de.y };
    expect(await fiche.evaluate((e, { x, y }) => e.contains(document.elementFromPoint(x, y)), dehors)).toBe(false);
    if (ecran.doigt) await glisser(page, de, dehors);
    else {
      await page.mouse.move(de.x, de.y);
      await page.mouse.down();
      await page.mouse.move(dehors.x, dehors.y, { steps: 6 });
      await page.mouse.up();
    }
    await expect(vitesse).toHaveAttribute("aria-valuetext", "×0,75");
    await reste();
    await page.context().close();
  });

test("sur un autre écran : la fiche ouverte par le menu de la barre, puis un toucher sur un onglet", async ({ browser }) => {
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "clone");
  await ouvrir(page, ORDINATEUR, "clone");
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  const ligne = barre.getByRole("link", { name: "Lea" });
  const parLeMenu = async () => {
    await ligne.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Ouvrir la fiche" }).click();
    await expect(page.locator('.ag-fiche[aria-label="Lea"]')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(ficheDe(page)).toHaveCount(1);
    await expect(ficheDe(page)).toHaveAttribute("aria-label", "Lea");
  };
  // La fiche du clone ouverte, celle de Lea la remplace du premier coup.
  await parLeMenu();
  await page.mouse.click(300, 450);
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(pastilleDe(page, "clone")).toBeFocused();

  await barre.getByRole("link", { name: "Journal", exact: true }).click();
  const prevu = page.getByRole("tab", { name: "Prévu" });
  await expect(prevu).toHaveAttribute("aria-selected", "false");
  await parLeMenu();
  const recus = await guetter(page);
  const p = await milieu(prevu);
  await page.mouse.click(p.x, p.y);
  await expect(ficheDe(page)).toHaveCount(0);
  expect(await recus()).toEqual([]);
  await expect(prevu).toHaveAttribute("aria-selected", "false");
  await expect(ligne).toBeFocused();
  await page.mouse.click(p.x, p.y);
  await expect(prevu).toHaveAttribute("aria-selected", "true");
  await page.context().close();
});

test(`l'appui long sur un message, et un toucher qui bouge un peu, referment la fiche et rien d'autre (${TABLETTE.nom})`, async ({ browser }) => {
  const page = await ouvrirPage(browser, TABLETTE);
  await arriver(page, "clone");
  await ouvrir(page, TABLETTE, "clone");
  const bulle = page.locator(".msg-moi:visible").last();
  const b = (await bulle.boundingBox())!;
  const p = { x: b.x + b.width - 12, y: 400 };
  expect(await bulle.evaluate((e, { x, y }) => e.contains(document.elementFromPoint(x, y)), p)).toBe(true);
  await glisser(page, p, p, { tenir: 800 });
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  // Un toucher qui bouge un peu reste un toucher, pour Chrome aussi : le message n'en reçoit rien.
  await ouvrir(page, TABLETTE, "clone");
  const recus = await guetter(page);
  await glisser(page, p, { x: p.x - 13, y: p.y });
  await expect(ficheDe(page)).toHaveCount(0);
  expect(await recus()).toEqual([]);
  // Sans la fiche, le même appui l'ouvre.
  await glisser(page, p, p, { tenir: 800 });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.context().close();
});

test("mouvements réduits : un toucher à côté referme la fiche", async ({ browser }) => {
  const page = await ouvrirPage(browser, TELEPHONE, { reducedMotion: "reduce" });
  await arriver(page, "agent");
  await ouvrir(page, TELEPHONE, "agent", 50);
  await toucher(page, TELEPHONE, (await conversation(page)).p);
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(pastilleDe(page, "agent")).toBeFocused();
  await page.context().close();
});

for (const ecran of [ORDINATEUR, TELEPHONE])
  test(`refermée pendant qu'elle s'ouvre, la fiche rentre d'où elle en est (${ecran.nom})`, async ({ browser }) => {
    const page = await ouvrirPage(browser, ecran);
    await arriver(page, "agent");
    await ouvrir(page, ecran, "agent");
    const { p } = await conversation(page);
    await page.keyboard.press("Escape");
    await expect(ficheDe(page)).toHaveCount(0);
    for (const [geste, apres] of [["toucher", 60], ["toucher", 200], ["Échap", 200]] as const) {
      // La surface visible de la fiche à chaque image, et l'instant du geste.
      const releve = page.evaluate(
        () =>
          new Promise<{ geste: number; vues: { t: number; surface: number }[] }>((ok) => {
            const vues: { t: number; surface: number }[] = [];
            let geste = 0;
            const noter = () => {
              if (document.querySelector(".ag-fiche")) geste ||= performance.now();
            };
            addEventListener("pointerup", noter, true);
            addEventListener("keydown", noter, true);
            const mesure = (l: string, base: number) => {
              const pc = /(-?[\d.]+)%/.exec(l);
              const px = /([+-]?) ?([\d.]+)px/.exec(l);
              return ((pc ? Number(pc[1]) : 0) / 100) * base + (px ? (px[1] === "-" ? -1 : 1) * Number(px[2]) : 0);
            };
            const voir = () => {
              const f = document.querySelector<HTMLElement>(".ag-fiche");
              if (!f && geste) {
                removeEventListener("pointerup", noter, true);
                removeEventListener("keydown", noter, true);
                return ok({ geste, vues });
              }
              if (f) {
                // inset(haut droite bas gauche round …) : les valeurs qui manquent reprennent celle d'en face.
                const l: string[] = getComputedStyle(f).clipPath.replace(/^inset\(/, "").split(" round ")[0].match(/calc\([^)]*\)|[^\s)]+/g) ?? [];
                const [h, d = h, b = h, g = d] = l;
                const [L, H] = [f.offsetWidth, f.offsetHeight];
                vues.push({ t: performance.now(), surface: ((L - mesure(d, L) - mesure(g, L)) * (H - mesure(h, H) - mesure(b, H))) / (L * H) });
              }
              requestAnimationFrame(voir);
            };
            voir();
          }),
      );
      await ouvrir(page, ecran, "agent", apres);
      if (geste === "toucher") await toucher(page, ecran, p);
      else await page.keyboard.press("Escape");
      const { geste: t0, vues } = await releve;
      const avant = vues.filter((v) => v.t <= t0).at(-1)!;
      const suite = vues.filter((v) => v.t > t0);
      expect(avant.surface, "la fiche s'ouvrait encore").toBeLessThan(0.99);
      for (const [i, v] of suite.entries()) expect(v.surface, "la surface visible ne grandit jamais après le geste").toBeLessThanOrEqual((suite[i - 1] ?? avant).surface + 0.001);
      expect(vues.at(-1)!.t - t0).toBeLessThan(700);
      await page.waitForTimeout(200);
    }
    await page.context().close();
  });
