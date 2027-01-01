import { expect, type Locator, test } from "@playwright/test";
import { TA } from "../src/lib/admin/textes";
import { TS } from "../src/lib/admin/textes-securite";
import { T } from "../src/lib/textes";
import { requetesAilleurs } from "./ailleurs";
import { connexion } from "./connexion";
import { APP, clientNeuf, dansLEspace, ESPACE, lienDuCompte } from "./entreprise";

// L'espace d'une entreprise, vu par son client : la connexion, la conversation avec l'agent d'accueil (le modèle d'essai de
// l'atelier, agents/atelier_essai.py), la déconnexion. La création du compte par l'écran est dans connexion-ecrans.spec.ts.

// Une adresse à ces parcours : la limite de débit de la connexion (quelques-unes par 10 secondes et par adresse) ne se partage pas.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.68" } });

test("le client d'une entreprise : sa connexion, la conversation avec l'accueil, sa déconnexion", async ({ page }) => {
  // La page ne parle qu'à la console : ni télémétrie de CopilotKit, ni polices ou scripts d'ailleurs.
  const ailleurs = requetesAilleurs(page);
  const courriel = `espace-${Date.now()}@megga.test`;
  const motDePasse = "essai-espace-2026";
  await clientNeuf(page, courriel, motDePasse);
  await page.context().clearCookies();

  // Sans session, la racine mène à la connexion ; sans clés, ni Google, ni Microsoft, ni Apple.
  await page.goto(`${APP}/`);
  await expect(page).toHaveURL(`${APP}/connexion`);
  await expect(page.getByRole("button", { name: "E-mail", exact: true })).toBeVisible();
  for (const nom of ["Google", "Microsoft", "Apple"]) await expect(page.getByRole("button", { name: nom, exact: true })).toHaveCount(0);

  // Un mauvais mot de passe est refusé par le serveur, le bon ouvre l'espace.
  expect(await connexion(page, courriel, "pas-le-bon-mot")).toBe(401);
  await expect(page.getByRole("alert").filter({ hasText: "E-mail" })).toHaveText("E-mail ou mot de passe incorrect.");
  expect(await connexion(page, courriel, motDePasse)).toBe(200);
  await dansLEspace(page);

  // L'accueil répond, et se souvient de la conversation.
  const fil = page.getByTestId("fil-accueil");
  const dire = async (texte: string) => {
    await page.getByLabel(T.racontez).fill(texte);
    // Le bouton, actif seulement quand l'agent est libre, dit quand le message part vraiment.
    await expect(page.getByRole("button", { name: T.envoyer, exact: true })).toBeEnabled();
    await page.getByLabel(T.racontez).press("Enter");
  };
  await dire("Nous faisons du pain au levain.");
  await expect(fil.getByText(/Bien reçu.*pain au levain/)).toBeVisible();
  await dire("Et des brioches le dimanche.");
  await expect(fil.getByText(/brioches le dimanche.*C'est votre 2e message\./)).toBeVisible();
  // Une panne du modèle se dit, sans rester muette.
  await dire("ESSAI-PANNE");
  await expect(fil.getByText(T.sansReponse, { exact: true })).toBeVisible();
  // Un autre écran, puis l'accueil : le fil est toujours là.
  await page.getByRole("link", { name: T.menuReglages, exact: true }).click();
  await expect(page).toHaveURL(`${ESPACE}/reglages`);
  await page.getByRole("link", { name: T.menuAccueil, exact: true }).click();
  await dansLEspace(page);
  await expect(fil.getByText(/Bien reçu.*pain au levain/)).toBeVisible();

  // Son nom mène à Mon compte, sans menu : rien n'y mène à l'admin.
  await lienDuCompte(page).click();
  await expect(page).toHaveURL(`${ESPACE}/compte`);
  const titre = (nom: string) => page.getByRole("heading", { level: 1, name: nom, exact: true });
  await expect(titre(T.monCompte)).toBeVisible();
  await expect(lienDuCompte(page)).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: TA.administration })).toHaveCount(0);

  // Chaque ligne ouvre son formulaire, et revient.
  const parties: [string, string, Locator][] = [
    [TA.motDePasse, TA.motDePasse, page.getByLabel(TA.nouveauMotDePasse, { exact: true })],
    [TS.cles, TS.cles, page.getByRole("button", { name: TS.ajouterCle })],
    [TS.titre, TS.titre, page.getByRole("button", { name: TS.activer, exact: true })],
    [TA.appareilsConnectes, TA.appareilsConnectes, page.getByText(TA.cetAppareil, { exact: true })],
    [T.modifier, TA.profil, page.getByLabel(TA.nomAffiche)],
  ];
  for (const [lien, nom, contenu] of parties) {
    await page.getByRole("main").filter({ visible: true }).getByRole("link", { name: lien }).click();
    await expect(titre(nom)).toBeVisible();
    await expect(contenu.filter({ visible: true })).toBeVisible();
    if (nom !== TA.profil) await page.getByRole("link", { name: T.monCompte, exact: true }).click();
    if (nom !== TA.profil) await expect(titre(T.monCompte)).toBeVisible();
  }
  // Le nom changé se lit aussitôt dans la barre.
  await page.getByLabel(TA.nomAffiche).fill("Camille Nouveau");
  await page.getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: TA.enregistrer, exact: true }).click();
  await page.getByRole("link", { name: "Camille Nouveau Mon compte", exact: true }).click();
  await expect(titre(T.monCompte)).toBeVisible();

  // Le thème, à la souris et au clavier, gardé après un rechargement.
  await page.getByText(T.themeSombre, { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "douce");
  await page.reload();
  await expect(page.getByRole("radio", { name: T.themeSombre })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "douce");
  await page.getByRole("radio", { name: T.themeSombre }).press("ArrowLeft");
  await expect(page.getByRole("radio", { name: T.themeClair })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // La déconnexion se confirme, puis l'espace est fermé.
  await page.getByRole("button", { name: T.seDeconnecter, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: T.seDeconnecter, exact: true }).click();
  await expect(page).toHaveURL(`${APP}/connexion`);
  await page.goto(ESPACE);
  await expect(page).toHaveURL(new RegExp(`^${APP}/connexion`));
  expect(ailleurs).toEqual([]);
});
