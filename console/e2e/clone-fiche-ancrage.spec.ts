import { expect, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// L'ancrage de la fiche du clone (toile, Main : .tete-conv au-dessus de .fiche-zone).
//
// La fiche est placée en absolu et son origine verticale, `--by`, est mesurée une seule fois, au clic sur la pastille.
// Le bandeau « Hors ligne » paraît et s'efface au gré du réseau. Sur la conversation, il est le bandeau unique de la
// toile, posé APRÈS l'en-tête (issue #457) : il ne doit déplacer ni la pastille ni la fiche. Si l'en-tête et la fiche
// ne bougeaient pas ensemble, la pastille se poserait au milieu de la fiche, et la bande que celle-ci réserve en haut
// resterait vide (la pastille passe au-dessus de la fiche, z-index 7, comme la toile).
//
// L'essai ouvre la fiche, coupe le réseau, et vérifie que le bandeau paraît sous l'en-tête et que l'écart ne change pas.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.150" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `verif-ancrage-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-verification-ancrage";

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

test("la pastille reste dans la bande de la fiche quand le bandeau paraît", async ({ page, context }) => {
  test.setTimeout(8 * 60_000);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto(`${APP}/clone/inscription`);
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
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
  // Le Journal d'abord, pour que le retour du navigateur y mène, plus bas.
  const barre = page.getByRole("navigation", { name: "Vos agents", exact: true });
  await barre.getByRole("link", { name: "Journal", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
  await barre.getByRole("link", { name: "Votre clone" }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  const pastille = page.locator("header button[aria-expanded]");
  const nomDuClone = ((await pastille.innerText()).split("\n")[0] || "").trim();
  expect(nomDuClone.length).toBeGreaterThan(0);
  await pastille.click();
  await page.waitForTimeout(900);

  const mesurer = () =>
    page.evaluate(() => {
      const p = document.querySelector("header button[aria-expanded]") as HTMLElement;
      const f = document.querySelector(".ag-fiche") as HTMLElement;
      const b = p.getBoundingClientRect();
      const r = f.getBoundingClientRect();
      const dessus = document.elementsFromPoint(Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2));
      const zone = document.querySelector("[data-zone-ecran]") as HTMLElement | null;
      const principal = document.querySelector("main") as HTMLElement;
      const premier = principal.firstElementChild as HTMLElement;
      return {
        pastilleHaut: Math.round(b.y),
        ficheHaut: Math.round(r.y),
        ecart: Math.round(b.y - r.y),
        bandeReservee: Math.round(parseFloat(getComputedStyle(f).paddingTop)),
        auDessus: dessus[0]?.tagName + "." + String(dessus[0]?.className).split(" ")[0],
        // Le bandeau est-il vraiment là, et de quelle hauteur ?
        premierDeMain: premier.tagName + "." + String(premier.className).split(" ")[0],
        hauteurPremier: Math.round(premier.getBoundingClientRect().height),
        zoneHaut: zone ? Math.round(zone.getBoundingClientRect().y) : null,
      };
    });

  // Sur la conversation, la pastille porte le nom : la fiche ne doit pas en dessiner une seconde dans sa bande.
  expect(await page.locator(".ag-qui").count()).toBe(0);

  const avant = await mesurer();
  // Le bandeau « Hors ligne » paraît, un seul, après l'en-tête de la conversation.
  await context.setOffline(true);
  const bandeau = page.getByRole("status").filter({ hasText: /^Hors ligne$/ });
  await expect(bandeau).toHaveCount(1, { timeout: 5000 });
  await expect(bandeau).toBeVisible();
  await page.waitForTimeout(400);
  const apres = await mesurer();
  // Le bandeau est sous l'en-tête : la pastille n'a pas bougé.
  const sous = await page.evaluate(() => {
    const t = document.querySelector("header button[aria-expanded]")?.getBoundingClientRect();
    const b = [...document.querySelectorAll('[role="status"]')].find((e) => e.textContent?.trim() === "Hors ligne")?.getBoundingClientRect();
    return t && b ? Math.round(b.top - t.bottom) : null;
  });
  await context.setOffline(false);

  expect(sous).not.toBeNull();
  expect(sous).toBeGreaterThanOrEqual(0);
  expect(apres.pastilleHaut).toBe(avant.pastilleHaut);

  // La pastille est au-dessus de la fiche, dans les deux cas.
  expect(avant.auDessus).not.toContain("ag-fiche");
  expect(apres.auDessus).not.toContain("ag-fiche");
  // Et elle reste dans la bande que la fiche réserve : la fiche a suivi le même décalage.
  expect(apres.ecart).toBe(avant.ecart);
  expect(apres.ecart).toBeGreaterThanOrEqual(0);
  expect(apres.ecart).toBeLessThan(apres.bandeReservee);

  // Le retour du navigateur change d'écran sans refermer la fiche (la barre, elle, est inerte derrière, clone-fiche-a-cote.spec.ts),
  // et le Journal n'a pas de pastille : la fiche doit alors écrire son nom elle-même, sinon la bande qu'elle réserve en haut
  // reste vide et la carte n'est plus nommée.
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/journal`);
  // L'adresse change avant l'écran : on attend son titre, sinon on mesure encore la conversation.
  await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
  const ailleurs = await page.evaluate(() => {
    const f = document.querySelector(".ag-fiche");
    const q = document.querySelector(".ag-qui");
    return {
      ficheOuverte: !!f,
      nomDansLaFiche: q ? (q.textContent || "").trim() : null,
    };
  });
  expect(ailleurs.ficheOuverte).toBe(true);
  expect(ailleurs.nomDansLaFiche).toContain(nomDuClone);
  // La ligne sous le nom aussi : « Votre clone », comme la pastille l'écrit.
  expect(ailleurs.nomDansLaFiche).toContain("Votre clone");

  // Sur le Journal, « Hors ligne » est posé par la coquille AU-DESSUS de l'écran : la fiche, dans le même cadre que
  // l'écran, descend avec lui de la hauteur du bandeau (sans ce cadre, elle resterait en place sous un écran poussé).
  const hautFiche = () => page.evaluate(() => Math.round((document.querySelector(".ag-fiche") as HTMLElement).getBoundingClientRect().y));
  const ficheAvant = await hautFiche();
  await context.setOffline(true);
  const enTete = page.getByRole("status").filter({ hasText: /^Hors ligne$/ });
  await expect(enTete).toHaveCount(1, { timeout: 5000 });
  await page.waitForTimeout(400);
  const ficheApres = await hautFiche();
  await context.setOffline(false);
  expect(ficheApres - ficheAvant).toBeGreaterThan(30);
});
