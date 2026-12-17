import { expect, type Page } from "@playwright/test";
import { fenetre } from "./fenetre";

// L'écran Applications des Réglages (la toile, Applications.dc.html ; PR #613) : connecter un compte direct depuis sa ligne,
// par la fenêtre « Se connecter à … » ; ouvrir la page d'une application connectée, depuis « N connectée(s) ».

const ACCORD = /J'accepte que mon clone lise mes e-mails/;

/**
 * Connecter un compte direct (Gmail, Agenda Google…) depuis sa ligne du catalogue. Une boîte mail porte l'accord exprès :
 * « Continuer » l'attend. Rend la fenêtre, avant le départ chez le fournisseur.
 */
export async function connecterDepuisApplications(page: Page, app: string, id: string, nom: string, boite: boolean) {
  await page.goto(`${app}/clone/reglages/applications`);
  // L'action d'une ligne paraît au survol : le survol d'abord, comme une personne.
  const ligne = page.getByTestId(`appli-${id}`);
  await ligne.hover();
  await ligne.getByRole("button", { name: "Connecter", exact: true }).click();
  const f = fenetre(page);
  await expect(f.getByRole("heading", { name: `Se connecter à ${nom}` })).toBeVisible();
  if (boite) {
    await expect(f.getByRole("button", { name: "Continuer" })).toBeDisabled();
    // La case est cachée à l'œil (sr-only) : check() la tient pour hors de l'écran ; le clic se donne à l'élément.
    await f.getByLabel(ACCORD).dispatchEvent("click");
    await expect(f.getByLabel(ACCORD)).toBeChecked();
  }
  return f;
}

/** Continuer dans la fenêtre « Se connecter à … » : le fournisseur (ici, le faux), puis le retour aux Applications. */
export async function continuer(page: Page, app: string) {
  await fenetre(page).getByRole("button", { name: "Continuer" }).click();
  // Déjà sur les Applications : attendre le retour du fournisseur lui-même (?compte=…), pas l'adresse de départ.
  await page.waitForURL(new RegExp(`^${app}/clone/reglages/applications\\?(compte|outils)=`), { waitUntil: "commit" });
  await expect(page).toHaveURL(new RegExp(`^${app}/clone/reglages/applications$`));
}

/** La page d'une application connectée : « N connectée(s) », puis sa ligne. */
export async function pageConnectee(page: Page, app: string, id: string, nom: string) {
  await page.goto(`${app}/clone/reglages/applications`);
  await page.getByRole("button", { name: /\d+ connectées?/ }).click();
  await page.getByTestId(`appli-${id}`).getByRole("button", { name: nom, exact: true }).click();
  const p = page.getByTestId(`page-${id}`);
  await expect(p).toBeVisible();
  return p;
}

export { ACCORD };

/**
 * L'autorisation d'agir d'un compte direct (lot C4.2). L'écran Applications ne la propose plus (décision de Julien, revue de
 * finition de la PR #613) : le parcours la demande à la route de la console, comme le faisait le bouton, puis suit le faux
 * Google jusqu'au retour.
 */
export async function autoriserActions(page: Page, app: string, service: string, boite: boolean) {
  const url = await page.evaluate(
    async ({ service, boite }) => {
      const r = await fetch("/api/clone/comptes/lien", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ service, ecriture: true, ...(boite ? { accord: true } : {}) }) });
      return ((await r.json()) as { url?: string }).url ?? null;
    },
    { service, boite },
  );
  expect(url).toBeTruthy();
  // Le faux Google rend la main tout de suite : la réponse finale de la navigation dit le retour (l'écran efface ensuite
  // ?compte= de l'adresse, d'où la lecture sur la réponse et non sur l'adresse).
  const r = await page.goto(url!);
  expect(r?.url()).toMatch(new RegExp(`^${app}/clone/reglages/applications\\?compte=branche`));
}
