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
 * L'autorisation d'agir d'un compte direct (lot C4.2), donnée par le titulaire sur la page de l'application : « Autoriser les
 * actions », à droite de « Déconnecter ». Une boîte mail est rouverte chez Google : la case de l'accord exprès aussi, que le
 * geste attend. Puis le faux Google, le retour, et la page relue, qui ne le propose plus.
 */
export async function autoriserActions(page: Page, app: string, id: string, nom: string, boite: boolean) {
  const p = await pageConnectee(page, app, id, nom);
  await p.getByRole("button", { name: "Autoriser les actions" }).click();
  const f = fenetre(page);
  await expect(f).toContainText(`Autoriser votre clone à agir dans ${nom}\u00a0?`);
  if (boite) {
    await expect(f.getByRole("button", { name: "Autoriser les actions" })).toBeDisabled();
    await f.getByLabel(ACCORD).dispatchEvent("click");
    await expect(f.getByLabel(ACCORD)).toBeChecked();
  }
  await f.getByRole("button", { name: "Autoriser les actions" }).click();
  await page.waitForURL(new RegExp(`^${app}/clone/reglages/applications\\?compte=branche`), { waitUntil: "commit" });
  // La page relue le dit une fois, à la place du bouton.
  const p2 = await pageConnectee(page, app, id, nom);
  await expect(p2.getByText(`${nom} connecté, actions autorisées`, { exact: true })).toHaveCount(1);
  await expect(p2.getByRole("button", { name: "Autoriser les actions" })).toHaveCount(0);
}
