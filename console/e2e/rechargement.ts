import { expect, type Page, type Request } from "@playwright/test";

const PRET = "megga-e2e-precedent";

/** À poser avant d'ouvrir la page : `rechargerPuisPrecedent` y fait partir Précédent au bon instant. */
export async function preparerPrecedent(page: Page) {
  await page.addInitScript((cle) => {
    const ecouter = window.addEventListener.bind(window) as (...a: unknown[]) => void;
    window.addEventListener = ((type: string, ...reste: unknown[]) => {
      ecouter(type, ...reste);
      if (type !== "popstate" || !sessionStorage.getItem(cle)) return;
      sessionStorage.removeItem(cle);
      window.history.back();
    }) as typeof window.addEventListener;
  }, PRET);
}

/**
 * Recharge la page, et Précédent part à l'instant où elle commence à écouter l'historique, l'hydratation en cours : un appui
 * tout de suite après le rechargement, au même instant à chaque passage.
 */
export async function rechargerPuisPrecedent(page: Page) {
  await page.evaluate((cle) => sessionStorage.setItem(cle, "1"), PRET);
  await page.reload();
  await expect.poll(() => page.evaluate((cle) => sessionStorage.getItem(cle), PRET)).toBeNull();
}

/**
 * Joue un geste de l'historique et vérifie que Next n'a rien redemandé au serveur : ni l'écran, ni la page entière.
 * `voulues` : les pages entières que le geste charge lui-même (un rechargement).
 */
export async function sansRienRedemander(page: Page, voulues: number, geste: () => Promise<void>) {
  const pages: string[] = [];
  const ecrans: string[] = [];
  const noter = (r: Request) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) pages.push(r.url());
    else if (r.url().includes("_rsc=")) ecrans.push(r.url());
  };
  page.on("request", noter);
  await geste();
  page.off("request", noter);
  expect(ecrans).toEqual([]);
  expect(pages).toHaveLength(voulues);
}
