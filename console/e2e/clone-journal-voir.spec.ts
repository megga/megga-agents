import { expect, type Page, test } from "@playwright/test";
import { reglerJauge } from "./autonomie";
import { passerPremiersPas } from "./premiers-pas";

// « Voir » d'une routine, dans le Journal (toile, Journal : la fonction `voir` d'une routine) : une routine qui attend dans
// À valider y mène ; une autre, dont la dernière tâche a des lignes dans « Fait », bascule sur « Fait », ouvre ces lignes,
// referme les autres et leur donne le focus ; sans ligne, pas de « Voir ». Les lignes sont de vraies propositions écartées
// (le faux modèle appelle l'outil demandé) ; les routines sont posées en interceptant leur lecture par l'écran, faute de
// pouvoir faire tourner une routine à la demande. Le clone tourne en local (CLONE_DIR).

test.skip(
  !process.env.CLONE_DIR,
  "CLONE_DIR : une copie du clone, pour sa porte en local",
);
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.151" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-voir-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-voir";

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(
      `${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`,
    );
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}
async function dire(page: Page, texte: string) {
  const champ = page.getByRole("textbox", { name: "Votre message" });
  await champ.fill(texte);
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({
    timeout: 30_000,
  });
  await champ.press("Enter");
  await expect(champ).toHaveValue("");
  await champ.fill(".");
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeEnabled({
    timeout: 60_000,
  });
  await champ.fill("");
}

test("« Voir » d'une routine : À valider, ou les lignes de « Fait »", async ({
  page,
}) => {
  test.setTimeout(8 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on(
    "console",
    (m) =>
      m.type() === "error" &&
      /hydrat/i.test(m.text()) &&
      erreurs.push(m.text()),
  );
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(`${APP}/clone/inscription`);
  // Un seul écran (lot O2) : prénom, e-mail, mot de passe, pays (la liste est ouverte), puis les accords.
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page
    .getByLabel("J'accepte les conditions d'utilisation")
    .check({ force: true });
  await page
    .getByLabel("J'ai lu la politique de confidentialité")
    .check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);

  // Deux propositions, de deux demandes, écartées : deux lignes au journal, chacune sous sa tâche.
  await page.goto(`${APP}/clone/reglages/autonomie`);
  await reglerJauge(page, "mails", "Proposer");
  await page.goto(`${APP}/clone`);
  await dire(
    page,
    `OUTIL envoyer_mail ${JSON.stringify({ a: "julie@exemple.fr", sujet: "Relance", corps: "Bonjour Julie" })}`,
  );
  await dire(
    page,
    `OUTIL envoyer_mail ${JSON.stringify({ a: "paul@exemple.fr", sujet: "Devis", corps: "Bonjour Paul" })}`,
  );
  await page.goto(`${APP}/clone/a-valider`);
  const detail = page.locator('[data-testid^="carte-"]:visible');
  await detail.getByRole("button", { name: "Écarter" }).click();
  await expect(page.locator('[data-testid^="ligne-"]:visible')).toHaveCount(1);
  // La carte suivante, venue sans clic, ne se tranche qu'après son temps d'attente (À valider, 600 ms).
  await page.waitForTimeout(1000);
  await detail.getByRole("button", { name: "Écarter" }).click();
  await expect(
    page.getByRole("heading", { name: "Rien à valider" }),
  ).toBeVisible();

  await page.goto(`${APP}/clone/journal`);
  const lignes = page.locator('[data-testid^="journal-"]:visible');
  await expect(lignes).toHaveCount(2);
  const taches = await lignes.evaluateAll((l) =>
    l.map((x) => (x as HTMLElement).dataset.tache ?? ""),
  );
  expect(taches.every((t) => /^[\w-]{1,100}$/.test(t))).toBe(true);
  expect(taches[0]).not.toBe(taches[1]);
  const [autre, cible] = taches;

  const maintenant = Date.now();
  const routine = (id: number, titre: string, etat: string, tache: string) => ({
    id,
    agent: 1,
    titre,
    consigne: `${titre}.`,
    frequence: { jour: "09:00" },
    active: true,
    prochaine: maintenant + 3600_000,
    derniere: maintenant - 600_000,
    etat,
    reponse: null,
    tache,
  });
  await page.route("**/api/clone/routines", (r) =>
    r.request().method() === "GET"
      ? r.fulfill({
          json: [
            routine(3, "Ranger les factures", "faite", cible),
            routine(2, "Relancer les devis", "a_valider", autre),
            routine(1, "Trier les mails", "faite", "absente-du-journal"),
          ],
        })
      : r.continue(),
  );

  // L'autre ligne ouverte à la main : « Voir » la refermera.
  const ligneAutre = page.locator(`[data-tache="${autre}"]:visible`);
  const ligneCible = page.locator(`[data-tache="${cible}"]:visible`);
  await ligneAutre.locator("button[aria-expanded]").click();
  await expect(ligneAutre.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", "true");

  await page.getByRole("tab", { name: "Prévu" }).click();
  // À valider : le lien, même si « Fait » a une ligne de cette tâche.
  await page.getByRole("button", { name: /Relancer les devis/ }).click();
  await expect(
    page
      .getByTestId("routine-2")
      .getByRole("link", { name: "Voir : Relancer les devis" }),
  ).toHaveAttribute("href", "/clone/a-valider");
  await expect(
    page.getByTestId("routine-2").getByRole("button", { name: /^Voir/ }),
  ).toHaveCount(0);
  // Faite, sans ligne dans « Fait » : pas de « Voir ».
  await page.getByRole("button", { name: /Trier les mails/ }).click();
  await expect(
    page.getByTestId("routine-1").getByText("Voir", { exact: true }),
  ).toHaveCount(0);
  // Faite, avec sa ligne : « Fait », la ligne ouverte et visée, l'autre refermée.
  await page.getByRole("button", { name: /Ranger les factures/ }).click();
  await page
    .getByTestId("routine-3")
    .getByRole("button", { name: "Voir : Ranger les factures" })
    .click();
  await expect(page.getByRole("tab", { name: "Fait" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(ligneCible.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", "true");
  await expect(ligneCible.locator("button[aria-expanded]")).toBeFocused();
  await expect(ligneAutre.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", "false");

  // Refermée, puis « Voir » encore : elle se rouvre.
  await ligneCible.locator("button[aria-expanded]").click();
  await expect(ligneCible.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("tab", { name: "Prévu" }).click();
  await page
    .getByTestId("routine-3")
    .getByRole("button", { name: "Voir : Ranger les factures" })
    .click();
  await expect(ligneCible.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", "true");
  await expect(ligneCible.locator("button[aria-expanded]")).toBeFocused();

  expect(erreurs).toEqual([]);
});
