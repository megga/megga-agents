import { type Browser, type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// Toucher à côté de la fiche d'un agent la referme, à la souris et au doigt, pour un agent et pour le clone. Son voile couvre
// tout le logiciel, les deux barres comprises (fiche-agent.tsx, globals.css), et ce qui est derrière est inerte tant qu'il est là
// (garde-fiche.ts) : le premier toucher referme, et rien d'autre. Les annonces, elles, restent lues. Une fenêtre, le choix d'un
// fichier et une jauge relâchée dehors laissent la fiche ouverte.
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
const voileDe = (page: Page) => page.locator(".ag-voile");
const barreAgents = (page: Page) => page.getByRole("navigation", { name: "Vos agents", exact: true });

/** Une page de la même session, à sa taille ; `theme` : le choix de l'appareil, clair sinon. Son adresse à elle : l'inscription compte ses codes par adresse IP. */
async function ouvrirPage(browser: Browser, { taille, doigt }: Ecran, plus: { reducedMotion?: "reduce"; neuve?: boolean; theme?: "sombre" | "systeme" } = {}): Promise<Page> {
  const contexte = await browser.newContext({
    storageState: plus.neuve ? undefined : session,
    viewport: taille,
    hasTouch: doigt,
    reducedMotion: plus.reducedMotion,
    colorScheme: plus.theme === "systeme" ? "dark" : "light",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${200 + (test.info().workerIndex % 50)}` },
  });
  if (plus.theme) await contexte.addInitScript((t) => localStorage.setItem("clone-theme", t), plus.theme);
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

/** Un comptable, créé par la fenêtre « Nouvel agent ». Rend l'adresse de sa conversation. */
async function creer(page: Page, prenom: string): Promise<string> {
  await barreAgents(page).getByRole("button", { name: "Nouvel agent" }).click();
  await page.getByLabel("Son prénom").fill(prenom);
  await page.getByLabel("Son métier").fill("Comptable");
  await page.getByRole("option", { name: /^Comptable/ }).first().click();
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page).toHaveURL(/\/clone\/agents\/\d+$/);
  return page.url();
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
  adresseAgent = await creer(page, "Lea");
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

/**
 * Le doigt posé, déplacé, relevé. `arreter` : il s'immobilise avant de se relever, et la page défile sans élan. Sous Linux, un
 * toucher qui arrête un élan ne fait que l'arrêter : le suivant n'ouvrirait rien.
 */
async function glisser(page: Page, de: Point, vers: Point, { tenir = 0, arreter = 0 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const doigt = (type: "touchStart" | "touchMove" | "touchEnd", p?: Point) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  await doigt("touchStart", de);
  await page.waitForTimeout(tenir);
  if (vers !== de)
    for (let i = 1; i <= 12; i++) {
      await doigt("touchMove", { x: de.x + ((vers.x - de.x) * i) / 12, y: de.y + ((vers.y - de.y) * i) / 12 });
      await page.waitForTimeout(16);
    }
  await page.waitForTimeout(arreter);
  await doigt("touchEnd");
  await cdp.detach();
}

/** La conversation affichée, et où en est son défilement. */
const filDe = (page: Page) => page.locator("[data-zone-ecran] > .overflow-y-auto:has(.msg-moi)").filter({ visible: true });
const hautDe = (page: Page) => filDe(page).evaluate((fil) => fil.scrollTop);
/**
 * Un point de la conversation à côté de la fiche ouverte, sur la gauche, ou sous elle au téléphone. Pas à moins de 10 px d'elle :
 * Chrome y donne le toucher à la fiche, sa tolérance pour le doigt. Le voile y est.
 */
const aCote = (page: Page) =>
  filDe(page).evaluate((fil) => {
    const r = fil.getBoundingClientRect();
    const f = document.querySelector(".ag-fiche")!.getBoundingClientRect();
    const p = f.left - r.left > 20 ? { x: r.left + 3, y: Math.round(r.top + r.height / 2) } : { x: f.left + 60, y: Math.round(f.bottom) + 10 };
    if (p.y >= r.bottom) throw new Error("la fiche couvre toute la conversation");
    if (!document.elementFromPoint(p.x, p.y)?.matches(".ag-voile")) throw new Error("le voile n'est pas sur la conversation");
    return p;
  });

/** Ce qui se touche ou prend le focus derrière la fiche, par son nom ; et les annonces qu'un lecteur d'écran ne dirait plus. */
const derriere = (page: Page) =>
  page.evaluate(() => {
    const vus = [...document.querySelectorAll('.logiciel-clone :is(a, button, input, select, textarea, [tabindex="0"])')].filter((e) => e.getClientRects().length);
    return {
      actifs: vus.filter((e) => !e.closest(".ag-zone, .ag-voile, [inert]")).map((e) => e.getAttribute("aria-label") || (e.textContent ?? "").trim() || e.tagName),
      muettes: [...document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')].filter((e) => e.closest("[inert]")).map((e) => e.outerHTML.slice(0, 160)),
      inertes: document.querySelectorAll("[inert]").length,
      // Ce qu'une fenêtre ouverte par-dessus aurait laissé derrière elle.
      restes: document.querySelectorAll("[data-base-ui-inert], main[aria-hidden], nav[aria-hidden], [data-zone-ecran][aria-hidden]").length,
      cadres: document.querySelectorAll('[data-zone-ecran] div[tabindex="-1"]').length,
    };
  });
const RIEN = { actifs: [], muettes: [], restes: 0 };

/** À partir du geste qui referme : l'état à la première image, puis quand le focus revient à la pastille. */
async function suivreFermeture(page: Page): Promise<() => Promise<{ quand: string; fiche: boolean; voile: boolean; inertes: number }[]>> {
  await page.evaluate(() => {
    const f = window as unknown as { fermeture: { quand: string; fiche: boolean; voile: boolean; inertes: number }[] };
    f.fermeture = [];
    const noter = (quand: string) => f.fermeture.push({ quand, fiche: !!document.querySelector(".ag-fiche"), voile: !!document.querySelector(".ag-voile"), inertes: document.querySelectorAll("[inert]").length });
    addEventListener("click", () => requestAnimationFrame(() => noter("première image")), { capture: true, once: true });
    const revenu = (e: FocusEvent) => {
      if (!(e.target as Element).matches("[data-pastille-clone], [data-pastille-agent]")) return;
      removeEventListener("focusin", revenu, true);
      noter("focus rendu");
    };
    addEventListener("focusin", revenu, true);
  });
  return () => page.evaluate(() => (window as unknown as { fermeture: { quand: string; fiche: boolean; voile: boolean; inertes: number }[] }).fermeture);
}

/** Ce que l'écran derrière la fiche reçoit à partir de maintenant. */
async function guetter(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const f = window as unknown as { recus?: string[] };
    const neuf = !f.recus;
    f.recus = [];
    if (!neuf) return;
    for (const type of ["pointerdown", "mousedown", "touchend", "contextmenu", "click"])
      document.querySelector("[data-zone-ecran]")!.addEventListener(type, (e) => !(e.target as Element).closest(".ag-fiche, .ag-voile") && f.recus!.push(type), true);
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
      const barre = ecran.doigt ? page.getByRole("navigation", { name: "Navigation", exact: true }) : barreAgents(page);
      const journal = await milieu(barre.getByRole("link", { name: "Journal", exact: true }));
      const saisie = await milieu(saisieDe(page));

      await test.step("le voile couvre tout le logiciel, les deux barres comprises, et ce qui est derrière est inerte", async () => {
        const avant = await derriere(page);
        expect(avant.inertes).toBe(0);
        await ouvrir(page, ecran, qui);
        await expect(voileDe(page)).toHaveCSS("background-color", "rgba(1, 7, 20, 0.48)");
        expect(await voileDe(page).boundingBox()).toEqual({ x: 0, y: 0, ...ecran.taille });
        const barres = await page.evaluate(() =>
          [...document.querySelectorAll("nav :is(a, button)")].flatMap((e) => {
            const r = e.getBoundingClientRect();
            const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
            return r.width && y < innerHeight ? [document.elementFromPoint(x, y)?.className] : [];
          }),
        );
        expect(barres.length).toBeGreaterThan(3);
        expect(new Set(barres)).toEqual(new Set(["ag-voile"]));
        // Au-dessus du voile, l'en-tête du clone seulement, sur sa fiche : sa pastille et, au téléphone, le retour vers la liste.
        const { actifs, muettes } = await derriere(page);
        expect(muettes).toEqual([]);
        if (qui === "agent") expect(actifs).toEqual([]);
        else {
          expect(actifs.at(-1)).toContain("Votre clone");
          expect(actifs.slice(0, -1)).toEqual(ecran.doigt ? ["Toutes les conversations"] : []);
        }
      });

      await test.step("la conversation ne défile plus, la fiche reste ; un toucher la referme", async () => {
        const p = await aCote(page);
        const haut = await hautDe(page);
        const defiler = async () => {
          if (ecran.doigt) return glisser(page, p, { x: p.x, y: p.y + 160 }, { arreter: 120 });
          await page.mouse.move(p.x, p.y);
          await page.mouse.wheel(0, -160);
        };
        await defiler();
        await page.waitForTimeout(700);
        await expect(fiche).toHaveCount(1);
        expect(await hautDe(page)).toBe(haut);
        const recus = await guetter(page);
        const fermeture = await suivreFermeture(page);
        await toucher(page, ecran, p);
        await expect(fiche).toHaveCount(0);
        expect(await recus()).toEqual([]);
        await expect(pastilleDe(page, qui)).toBeFocused();
        // Tout redevient actif dès que la fermeture commence, avant le retour du focus.
        expect(await fermeture()).toMatchObject([
          { quand: "première image", fiche: true, voile: false, inertes: 0 },
          { quand: "focus rendu", voile: false, inertes: 0 },
        ]);
        // Le même geste, sans la fiche, la fait défiler.
        await defiler();
        await expect.poll(() => hautDe(page)).toBeLessThan(haut - 60);
      });

      await test.step("la saisie ne prend pas le focus ; la fiche refermée, elle le prend", async () => {
        await ouvrir(page, ecran, qui);
        const recus = await guetter(page);
        await toucher(page, ecran, saisie);
        await expect(fiche).toHaveCount(0);
        expect(await recus()).toEqual([]);
        await expect(saisieDe(page)).not.toBeFocused();
        await expect(pastilleDe(page, qui)).toBeFocused();
        await toucher(page, ecran, saisie);
        await expect(saisieDe(page)).toBeFocused();
        expect(await recus()).toContain("click");
      });

      await test.step("pendant qu'elle se referme, un toucher va à ce qui est derrière", async () => {
        await ouvrir(page, ecran, qui);
        await toucher(page, ecran, await aCote(page));
        await toucher(page, ecran, saisie);
        await expect(saisieDe(page)).toBeFocused();
        await expect(fiche).toHaveCount(0);
        await expect(saisieDe(page)).toBeFocused();
      });

      if (qui === "clone")
        await test.step("sa pastille la referme sans la rouvrir, touchée deux fois ou par Entrée", async () => {
          for (const geste of ["toucher", "Entrée"]) {
            await ouvrir(page, ecran, qui);
            const p = await milieu(pastilleDe(page, qui));
            // Combien de temps la fiche met à partir : un second geste ne coupe pas son animation.
            const parti = page.evaluate(
              () =>
                new Promise<number>((ok) => {
                  let debut = 0;
                  addEventListener("click", () => (debut ||= performance.now()), true);
                  const voir = () => (document.querySelector(".ag-fiche") && !(debut && performance.now() > debut + 3000) ? requestAnimationFrame(voir) : ok(performance.now() - debut));
                  voir();
                }),
            );
            if (geste === "Entrée") await pastilleDe(page, qui).focus();
            for (let i = 0; i < 2; i++) await (geste === "Entrée" ? page.keyboard.press("Enter") : toucher(page, ecran, p));
            expect(await parti).toBeGreaterThan(400);
            await page.waitForTimeout(800);
            await expect(fiche).toHaveCount(0);
          }
        });

      if (qui === "clone" && ecran.doigt)
        await test.step("le retour vers la liste la referme ; un second toucher ouvre la liste", async () => {
          await ouvrir(page, ecran, qui);
          const p = await milieu(page.getByRole("button", { name: "Toutes les conversations" }));
          await toucher(page, ecran, p);
          await expect(fiche).toHaveCount(0);
          await expect(page.locator("main")).toBeVisible();
          await toucher(page, ecran, p);
          await expect(page.locator("main")).toBeHidden();
          await barreAgents(page).getByRole("link", { name: /Votre clone/ }).tap();
          await expect(page.locator("main")).toBeVisible();
        });

      await test.step("un lien d'une barre : le premier toucher referme, le second mène à son écran", async () => {
        await ouvrir(page, ecran, qui);
        await toucher(page, ecran, journal);
        await expect(fiche).toHaveCount(0);
        await page.waitForTimeout(500);
        await expect(page).toHaveURL(adresseDe(qui));
        await toucher(page, ecran, journal);
        await expect(page).toHaveURL(`${APP}/clone/journal`);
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

    const avant = await derriere(page);
    expect(avant).toMatchObject(RIEN);
    await bouton("Supprimer");
    const fenetre = page.getByRole("dialog");
    await expect(fenetre).toBeVisible();
    await page.waitForTimeout(400);
    await toucher(page, ecran, await milieu(fenetre.getByRole("button", { name: "Annuler" })));
    await expect(fenetre).toHaveCount(0);
    await reste();
    // La fenêtre pose sa propre garde derrière elle et la retire : celle de la fiche est restée telle quelle.
    expect(await derriere(page)).toEqual(avant);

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

test("une autre fiche depuis la barre, puis un onglet du Journal : le premier toucher referme", async ({ browser }) => {
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "clone");
  const ligne = barreAgents(page).getByRole("link", { name: "Lea" });
  const surLigne = await milieu(ligne);
  const parLeMenu = async () => {
    await page.mouse.click(surLigne.x, surLigne.y, { button: "right" });
    await page.getByRole("menuitem", { name: "Ouvrir la fiche" }).click();
    await expect(ficheDe(page)).toHaveAttribute("aria-label", "Lea");
    await page.waitForTimeout(1000);
  };
  // La fiche du clone ouverte, le clic droit sur Lea la referme, sans menu ; le suivant ouvre le sien.
  await ouvrir(page, ORDINATEUR, "clone");
  await page.mouse.click(surLigne.x, surLigne.y, { button: "right" });
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await parLeMenu();
  // Une fiche d'agent sur la conversation du clone : l'en-tête du clone est derrière elle, inerte aussi.
  expect(await derriere(page)).toMatchObject(RIEN);
  await page.mouse.click(300, 450);
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(ligne).toBeFocused();

  await barreAgents(page).getByRole("link", { name: "Journal", exact: true }).click();
  const prevu = page.getByRole("tab", { name: "Prévu" });
  await expect(prevu).toHaveAttribute("aria-selected", "false");
  const p = await milieu(prevu);
  await parLeMenu();
  expect(await derriere(page)).toMatchObject(RIEN);
  const recus = await guetter(page);
  await page.mouse.click(p.x, p.y);
  await expect(ficheDe(page)).toHaveCount(0);
  expect(await recus()).toEqual([]);
  await expect(prevu).toHaveAttribute("aria-selected", "false");
  await expect(ligne).toBeFocused();
  await page.mouse.click(p.x, p.y);
  await expect(prevu).toHaveAttribute("aria-selected", "true");
  await page.context().close();
});

for (const theme of ["sombre", "systeme"] as const)
  test(`le voile en ${theme === "sombre" ? "sombre" : "sombre par l'appareil"}`, async ({ browser }) => {
    const page = await ouvrirPage(browser, ORDINATEUR, { theme });
    await arriver(page, "agent");
    await ouvrir(page, ORDINATEUR, "agent", 0);
    await expect(voileDe(page)).toHaveCSS("background-color", "rgba(8, 9, 11, 0.68)");
    // Ni flou, ni animation.
    expect(await voileDe(page).evaluate((e) => [getComputedStyle(e).backdropFilter, e.getAnimations().length])).toEqual(["none", 0]);
    await page.context().close();
  });

test("les annonces restent lues derrière la fiche : « Hors ligne », un message refusé, un avis avec un bouton", async ({ browser }) => {
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "clone");
  let refuser = () => {};
  const attendre = new Promise<void>((ok) => (refuser = ok));
  await page.route("**/api/clone/messages", async (r) => {
    await attendre;
    await r.fulfill({ status: 429, json: { erreur: "Trop de messages" } });
  });
  await saisieDe(page).fill("Bonjour");
  await saisieDe(page).press("Enter");
  await ouvrir(page, ORDINATEUR, "clone");
  const pastille = await derriere(page);
  expect(pastille.muettes).toEqual([]);
  expect(pastille.actifs).toHaveLength(1);

  // Chacune paraît une fois la fiche ouverte.
  refuser();
  const alerte = page.getByRole("alert").filter({ hasText: "Trop de messages" });
  await expect(alerte).toHaveCount(1);
  expect(await derriere(page)).toMatchObject({ ...RIEN, actifs: pastille.actifs });
  await page.context().setOffline(true);
  const horsLigne = page.getByRole("status").filter({ hasText: /^Hors ligne$/ });
  await expect(horsLigne).toHaveCount(1);
  expect(await derriere(page)).toMatchObject({ ...RIEN, actifs: pastille.actifs });
  await page.context().setOffline(false);
  await expect(horsLigne).toHaveCount(0);
  await page.evaluate(() => {
    const avis = document.createElement("div");
    avis.id = "essai-avis";
    avis.innerHTML = '<section><p role="status">Un avis <button type="button">Agir</button></p></section><button type="button">À côté</button>';
    document.querySelector("[data-zone-ecran]")!.append(avis);
  });
  expect(await derriere(page)).toMatchObject({ ...RIEN, actifs: pastille.actifs });

  // Au clavier, rien derrière ne prend le focus.
  const pris = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    pris.add(await page.evaluate(() => {
      const e = document.activeElement!;
      return e === document.body ? "" : e.closest(".ag-fiche") ? "la fiche" : (e.closest("[data-pastille-clone]") && "la pastille") || e.outerHTML.slice(0, 160);
    }));
  }
  pris.delete("");
  expect(pris).toEqual(new Set(["la fiche", "la pastille"]));

  await page.keyboard.press("Escape");
  await expect(voileDe(page)).toHaveCount(0);
  expect(await derriere(page)).toMatchObject({ inertes: 0, cadres: 0 });
  await page.evaluate(() => document.querySelector("#essai-avis")!.remove());
  await page.context().close();
});

test("la session expirée, fiche ouverte : sa fenêtre paraît, et son lien prend le focus", async ({ browser }) => {
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "agent");
  await ouvrir(page, ORDINATEUR, "agent");
  await page.route(/\/api\/clone\/agents\/\d+$/, (r) => r.fulfill({ status: 401, json: {} }));
  await ficheDe(page).getByRole("button", { name: /^Couleur/ }).click();
  await ficheDe(page).getByRole("radio", { checked: false }).first().click();
  const fenetre = page.getByRole("dialog", { name: "Session expirée" });
  await expect(fenetre).toBeVisible();
  const lien = fenetre.getByRole("link", { name: "Se reconnecter" });
  await lien.focus();
  await expect(lien).toBeFocused();
  await milieu(lien);
  await page.context().close();
});

test("un agent supprimé depuis sa fiche : plus rien n'est inerte", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "clone");
  await creer(page, "Noa");
  await ouvrir(page, ORDINATEUR, "agent");
  expect((await derriere(page)).inertes).toBeGreaterThan(0);
  await ficheDe(page).getByRole("button", { name: "Supprimer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await derriere(page)).toMatchObject({ inertes: 0, restes: 0 });
  await barreAgents(page).getByRole("link", { name: "Journal", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone/journal`);
  await page.context().close();
});

test("le retour du navigateur, fiche ouverte : elle reste, et le nouvel écran est inerte aussi", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "clone");
  // Quatre écrans avant celui de Lea : Next en garde moins, la conversation du clone sera refaite au retour.
  for (const nom of ["À valider", "Apprendre", "Marketplace", "Journal"]) {
    await barreAgents(page).getByRole("link", { name: nom, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: nom }).filter({ visible: true })).toBeVisible();
  }
  const titre = page.getByRole("heading", { level: 1, name: "Journal" }).filter({ visible: true });
  const prevu = page.getByRole("tab", { name: "Prévu" });
  const p = await milieu(prevu);
  await barreAgents(page).getByRole("link", { name: "Lea" }).click();
  await expect(page).toHaveURL(adresseAgent);
  await ouvrir(page, ORDINATEUR, "agent");

  await page.goBack();
  await expect(titre).toBeVisible();
  await page.waitForTimeout(500);
  await expect(ficheDe(page)).toHaveAttribute("aria-label", "Lea");
  await expect(voileDe(page)).toHaveCount(1);
  expect(await derriere(page)).toMatchObject(RIEN);

  // Plus loin en arrière : la conversation du clone, neuve, dont la saisie prend le focus en arrivant. Il revient à la fiche.
  await page.evaluate(() => history.go(-4));
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(saisieDe(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await derriere(page)).toMatchObject(RIEN);
  await expect(saisieDe(page)).not.toBeFocused();
  expect(await ficheDe(page).evaluate((f) => f.contains(document.activeElement))).toBe(true);

  await page.evaluate(() => history.go(4));
  await expect(titre).toBeVisible();
  await page.mouse.click(300, 450);
  await expect(ficheDe(page)).toHaveCount(0);
  expect((await derriere(page)).inertes).toBe(0);
  await page.mouse.click(p.x, p.y);
  await expect(prevu).toHaveAttribute("aria-selected", "true");
  await page.context().close();
});

test("la recherche passe par-dessus la fiche ; refermée, rien n'a changé derrière ; un résultat mène à son écran, sans la fiche", async ({ browser }) => {
  const page = await ouvrirPage(browser, ORDINATEUR);
  await arriver(page, "agent");
  await ouvrir(page, ORDINATEUR, "agent");
  const avant = await derriere(page);
  await page.keyboard.press("ControlOrMeta+k");
  const champ = page.getByRole("dialog").getByRole("combobox");
  await expect(champ).toBeFocused();
  await milieu(champ);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ficheDe(page)).toHaveCount(1);
  expect(await derriere(page)).toEqual(avant);
  await page.mouse.click(300, 450);
  await expect(ficheDe(page)).toHaveCount(0);
  expect((await derriere(page)).inertes).toBe(0);

  // Le nom du clone, tel que la barre l'écrit : son résultat mène à sa conversation.
  const nom = (await barreAgents(page).getByRole("link", { name: /Votre clone/ }).innerText()).split("\n")[0]!.trim();
  await ouvrir(page, ORDINATEUR, "agent");
  await page.keyboard.press("ControlOrMeta+k");
  await champ.fill(nom);
  await page.getByRole("option", { name: /Votre clone/ }).click();
  await expect(page).toHaveURL(`${APP}/clone`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ficheDe(page)).toHaveCount(0);
  await expect(pastilleDe(page, "clone")).toBeVisible();
  expect((await derriere(page)).inertes).toBe(0);
  const p = await milieu(saisieDe(page));
  await page.mouse.click(p.x, p.y);
  await expect(saisieDe(page)).toBeFocused();
  await page.context().close();
});

test(`l'appui long sur un message, et un toucher qui bouge un peu, referment la fiche et rien d'autre (${TABLETTE.nom})`, async ({ browser }) => {
  const page = await ouvrirPage(browser, TABLETTE);
  await arriver(page, "clone");
  const bulle = page.locator(".msg-moi:visible").last();
  const b = (await bulle.boundingBox())!;
  const p = { x: b.x + b.width - 12, y: 400 };
  expect(await bulle.evaluate((e, { x, y }) => e.contains(document.elementFromPoint(x, y)), p)).toBe(true);
  await ouvrir(page, TABLETTE, "clone");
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

test("mouvements réduits : un toucher à côté referme la fiche, sans attendre une animation qui n'a pas lieu", async ({ browser }) => {
  const page = await ouvrirPage(browser, TELEPHONE, { reducedMotion: "reduce" });
  await arriver(page, "agent");
  await ouvrir(page, TELEPHONE, "agent", 50);
  const p = await aCote(page);
  const reste = page.evaluate(
    () =>
      new Promise<number>((ok) => {
        const partir = () => {
          const debut = performance.now();
          const voir = () => (document.querySelector(".ag-fiche") ? requestAnimationFrame(voir) : ok(performance.now() - debut));
          voir();
        };
        addEventListener("click", partir, { capture: true, once: true });
      }),
  );
  await toucher(page, TELEPHONE, p);
  // La fermeture animée tient la fiche 430 ms.
  expect(await reste).toBeLessThan(300);
  await expect(pastilleDe(page, "agent")).toBeFocused();
  expect((await derriere(page)).inertes).toBe(0);
  await page.context().close();
});

for (const ecran of [ORDINATEUR, TELEPHONE])
  test(`le nom et le visage de l'agent restent là, à la place de sa pastille, de l'ouverture à la fin de la fermeture (${ecran.nom})`, async ({ browser }) => {
    const page = await ouvrirPage(browser, ecran);
    await arriver(page, "agent");
    /** À chaque image, tant que la fiche est là : l'opacité de son nom, et son écart avec celui de la pastille. */
    const suivre = () =>
      page.evaluate(
        () =>
          new Promise<{ opacite: string; dx: number; dy: number }[]>((ok) => {
            const vues: { opacite: string; dx: number; dy: number }[] = [];
            const pastille = [...document.querySelectorAll("header [data-pastille-agent]")].find((e) => e.getClientRects().length)!;
            const voir = () => {
              const q = document.querySelector(".ag-fiche .ag-qui");
              if (!q && vues.length) return ok(vues);
              if (q) {
                const [a, b] = [q.querySelector("b")!, pastille.querySelector("span.truncate")!].map((e) => e.getBoundingClientRect());
                vues.push({ opacite: getComputedStyle(q).opacity, dx: Math.abs(a.x - b.x), dy: Math.abs(a.y - b.y) });
              }
              requestAnimationFrame(voir);
            };
            voir();
          }),
      );
    const suivi = suivre();
    await ouvrir(page, ecran, "agent");
    await toucher(page, ecran, await aCote(page));
    const vues = await suivi;
    expect(vues.length).toBeGreaterThan(5);
    expect(vues.filter((v) => v.opacite !== "1" || v.dx > 1 || v.dy > 1)).toEqual([]);
    await expect(ficheDe(page)).toHaveCount(0);
    await page.context().close();
  });

test(`la fiche défilée reprend le nom et le visage dès qu'elle se referme (${TELEPHONE.nom})`, async ({ browser }) => {
  const page = await ouvrirPage(browser, TELEPHONE);
  await arriver(page, "agent");
  await ouvrir(page, TELEPHONE, "agent");
  const fiche = ficheDe(page);
  await fiche.getByRole("button", { name: /^Image/ }).click();
  await fiche.evaluate((f) => f.scrollTo(0, f.scrollHeight));
  expect(await fiche.evaluate((f) => f.scrollTop)).toBeGreaterThan(48);
  const p = await aCote(page);
  /** À chaque image après le toucher : l'opacité du nom, et son écart avec le haut de la fiche. */
  const fin = page.evaluate(
    () =>
      new Promise<{ opacite: string; dy: number }[]>((ok) => {
        const vues: { opacite: string; dy: number }[] = [];
        const voir = () => {
          const f = document.querySelector(".ag-fiche");
          if (!f) return ok(vues);
          const q = f.querySelector(".ag-qui")!;
          vues.push({ opacite: getComputedStyle(q).opacity, dy: Math.abs(q.getBoundingClientRect().y - f.getBoundingClientRect().y) });
          requestAnimationFrame(voir);
        };
        addEventListener("click", () => requestAnimationFrame(voir), { capture: true, once: true });
      }),
  );
  await toucher(page, TELEPHONE, p);
  const vues = await fin;
  expect(vues.length).toBeGreaterThan(5);
  expect(vues.filter((v) => v.opacite !== "1" || v.dy > 1)).toEqual([]);
  await page.context().close();
});

for (const ecran of [ORDINATEUR, TELEPHONE])
  test(`refermée pendant qu'elle s'ouvre, la fiche rentre d'où elle en est (${ecran.nom})`, async ({ browser }) => {
    const page = await ouvrirPage(browser, ecran);
    await arriver(page, "agent");
    await ouvrir(page, ecran, "agent");
    const p = await aCote(page);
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
