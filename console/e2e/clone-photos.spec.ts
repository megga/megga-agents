import { expect, type Page, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// Les photos d'une annonce : chacune part seule dès qu'elle est jointe, le message porte leurs identifiants et les remontre à la
// relecture ; puis leur carte d'À valider, réordonnée au clavier, envoyée, et la croix qui écarte. Les photos passent par le
// vrai clone ; le système de l'agence et la file sont simulés.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
// Son adresse à lui : l'inscription compte ses codes par adresse IP.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.171" } });

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-photos-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-photos";

async function codeRecu(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(COURRIEL)}`);
    const { texte } = (await r.json()) as { texte: string | null };
    const code = texte?.match(/\d{6}/)?.[0];
    if (code) return code;
    await new Promise((f) => setTimeout(f, 250));
  }
  throw new Error("aucun code reçu");
}

/** Une image unie, dessinée par le navigateur. */
async function image(page: Page, nom: string, type: string, teinte: number) {
  const base64 = await page.evaluate(
    ([t, h]) => {
      const toile = document.createElement("canvas");
      [toile.width, toile.height] = [1200, 900];
      const d = toile.getContext("2d")!;
      d.fillStyle = `hsl(${h} 60% 50%)`;
      d.fillRect(0, 0, 1200, 900);
      return toile.toDataURL(t as string, 0.9).split(",")[1];
    },
    [type, teinte],
  );
  return { name: nom, mimeType: type, buffer: Buffer.from(base64, "base64") };
}

test("Photos d'une annonce : jointes, envoyées, réordonnées, puis écartées", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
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
  await passerPremiersPas(page, APP);

  await page.route("**/api/clone/outils/liste", (route) => route.fulfill({ json: [{ id: "k-agence", nom: "Agence", etat: "actif", outils: [] }] }));
  // Le premier dépôt ne passe pas : la photo repart d'elle-même.
  let depots = 0;
  const recus: string[] = [];
  await page.route("**/api/clone/agents/*/photos", async (route) => {
    if (depots++ === 0) return route.abort("connectionreset");
    const reponse = await route.fetch();
    recus.push(((await reponse.json()) as { photo: { id: string } }).photo.id);
    return route.fulfill({ response: reponse });
  });
  await page.goto(`${APP}/clone`);
  const plateau = page.locator(".ph-attente .ph");
  const envoyer = page.getByRole("button", { name: "Envoyer" });
  await page.locator('input[type="file"]').first().setInputFiles([
    await image(page, "un.jpg", "image/jpeg", 10),
    await image(page, "deux.jpg", "image/jpeg", 120),
    await image(page, "trois.jpg", "image/jpeg", 240),
    await image(page, "quatre.webp", "image/webp", 300),
  ]);
  await expect(plateau).toHaveCount(3);
  await expect(page.getByText("Type non pris en charge")).toBeVisible();
  await expect.poll(() => recus.length, { timeout: 30_000 }).toBe(3);
  expect(depots).toBe(4);

  // Retirée avant l'envoi : le clone l'oublie aussi.
  const oubli = page.waitForRequest((r) => r.method() === "DELETE" && /\/api\/clone\/photos\/ph/.test(r.url()));
  await plateau.nth(1).hover();
  await plateau.nth(1).getByRole("button", { name: /^Retirer/ }).click();
  const retiree = new URL((await oubli).url()).pathname.split("/").pop()!;
  await expect(plateau).toHaveCount(2);
  const gardees = recus.filter((id) => id !== retiree);
  expect(gardees).toHaveLength(2);

  const message = page.waitForResponse((r) => r.request().method() === "POST" && /\/messages$/.test(new URL(r.url()).pathname));
  await page.getByRole("textbox", { name: "Votre message" }).fill("Mets ces photos sur l'annonce.");
  await expect(envoyer).toBeEnabled();
  await envoyer.click();
  const reponse = await message;
  expect(reponse.ok()).toBe(true);
  const corps = reponse.request().postData() ?? "";
  for (const id of gardees) expect(corps).toContain(id);
  expect(corps).not.toContain(retiree);
  // La réponse du clone arrivée : le message est chez lui.
  await reponse.finished();
  await expect(plateau).toHaveCount(0);
  const bulle = page.locator(".ph-groupe .ph img");
  await expect(bulle).toHaveCount(2);

  // À la relecture, les photos viennent du clone, et le navigateur n'en garde rien.
  const lue = page.waitForResponse((r) => r.url().endsWith(`/vignette`));
  await page.reload();
  expect((await lue).headers()["cache-control"]).toContain("no-store");
  await expect(bulle).toHaveCount(2);
  await expect.poll(() => bulle.evaluateAll((l) => l.every((i) => (i as HTMLImageElement).naturalWidth === 640))).toBe(true);
  await page.locator(".ph-groupe button").first().click();
  await expect(page.getByRole("dialog")).toContainText("Photo 1 sur 2");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Une première visite : sa liste vient du serveur, celles d'après sont relues par la page.
  const barre = page.getByRole("navigation", { name: "Vos agents" });
  const aValider = barre.getByRole("link", { name: "À valider" });
  await aValider.click();
  await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
  await barre.getByRole("link", { name: /Votre clone/ }).click();
  await expect(page).toHaveURL(`${APP}/clone`);

  // À valider : la file simulée, deux propositions sur les mêmes photos.
  const carte = (id: number, reference: string) => ({
    id,
    domaine: "outils",
    genre: "agir",
    outil: "utiliser_outil",
    apercu: { outil: "utiliser_outil", serveur: "Agence", nom: "ajouter_photos", arguments: {} },
    cause: { genre: "demande", texte: "Mets ces photos sur l'annonce." },
    motif: "contenu",
    lot: false,
    cree: new Date().toISOString(),
    expire: new Date(Date.now() + 40 * 3_600_000).toISOString(),
    photos: { reference, liste: gardees.map((p) => ({ id: p, largeur: 1200, hauteur: 900 })), deja: 0, envoi: null as null | { etat: string; faites: number; total: number } },
  });
  let file = [carte(701, "REF-1"), carte(702, "REF-2")];
  const decisions: unknown[] = [];
  let faites = 0;
  await page.route("**/api/clone/a-valider", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: file });
    const recu = route.request().postDataJSON() as { geste: string; id: number };
    decisions.push(recu);
    if (recu.geste === "non") {
      file = file.filter((c) => c.id !== recu.id);
      return route.fulfill({ json: { etat: "refuse" } });
    }
    file[0].photos.envoi = { etat: "en_route", faites: 0, total: 2 };
    return route.fulfill({ json: { etat: "en_route" } });
  });
  await page.route("**/api/clone/a-valider/701/photos", (route) => {
    faites++;
    if (faites >= 3) file = file.filter((c) => c.id !== 701);
    return route.fulfill({ json: { envoi: { etat: faites >= 3 ? "ajoutees" : "en_route", faites: Math.min(faites, 2), total: 2 } } });
  });
  const lignes = page.locator('[data-testid^="ligne-70"]').filter({ visible: true });
  const detail = page.locator('[data-testid^="carte-70"]').filter({ visible: true });
  const croix = detail.getByRole("button", { name: "Écarter" });
  await aValider.click();
  await expect(lignes).toHaveCount(2);
  await lignes.first().click();
  await expect(detail).toContainText("Photos pour REF-1");
  await expect(croix).toHaveAttribute("title", "Écarter");

  // Au clavier : la première passe après l'autre ; pas de croix pendant la modification.
  await detail.getByRole("button", { name: "Modifier" }).click();
  await expect(croix).toHaveCount(0);
  await detail.locator(".ph-ordre li button").first().focus();
  await page.keyboard.press("Alt+ArrowRight");
  const voulu = [gardees[1], gardees[0]];
  await expect.poll(() => detail.locator(".ph-ordre li").evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.photo))).toEqual(voulu);
  // Une carte venue d'arriver à sa place n'accepte pas encore le geste.
  await page.waitForTimeout(700);
  await detail.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(detail.getByRole("progressbar")).toBeVisible();
  await expect(croix).toHaveCount(0);
  expect(decisions).toEqual([{ geste: "modifier", id: 701, photos: voulu }]);
  await expect(page.getByText("2 photos ajoutées à REF-1").first()).toBeVisible({ timeout: 30_000 });
  await expect(lignes).toHaveCount(1);

  // La croix : un clic, et c'est écarté.
  await lignes.first().click();
  await page.waitForTimeout(700);
  await croix.click();
  await expect(lignes).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(decisions[1]).toEqual({ geste: "non", id: 702 });
  expect(erreurs).toEqual([]);
});
