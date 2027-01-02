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

async function codeRecu(courriel: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FAUX}/courriel/dernier?a=${encodeURIComponent(courriel)}`);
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

async function inscrire(page: Page, courriel: string) {
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(courriel);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu(courriel));
  await page.getByRole("button", { name: "Vérifier" }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await passerPremiersPas(page, APP);
}

test("Photos d'une annonce : jointes, envoyées, réordonnées, puis écartées", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && erreurs.push(m.text()));
  await inscrire(page, COURRIEL);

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

test.describe("Photos d'une annonce, les cas limites", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await inscrire(page, `parcours-photos-limites-${Date.now()}@exemple.fr`);
  });
  test.beforeEach(async () => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${APP}/clone`);
    const octets = (await image(page, "x", "image/jpeg", 200)).buffer;
    await page.route(/\/api\/clone\/photos\/ph\w+(\/vignette)?$/, (route) => route.fulfill({ contentType: "image/jpeg", body: octets }));
  });
  test.afterAll(() => page.close());

  const LETTRES = "bcdfghjklmnpqrstvwxz";
  const photo = (n: number) => ({ id: `ph${LETTRES[n]}${"b".repeat(23)}`, largeur: 1200, hauteur: 900 });
  const suite = (n: number) => Array.from({ length: n }, (_, i) => photo(i));
  type Envoi = { etat: string; faites: number; total: number; photo?: string; raison?: string };
  /** La carte d'une annonce, seule dans la file, ouverte ; `repondre` : ce que la porte dit au geste. */
  async function ouvrir(liste: ReturnType<typeof photo>[], envoi: Envoi | null = null, repondre: (corps: { photos?: string[] }) => { status?: number; json: unknown } = () => ({ json: {} })) {
    const carte = {
      id: 801,
      domaine: "outils",
      genre: "agir",
      outil: "utiliser_outil",
      apercu: { outil: "utiliser_outil", serveur: "Agence", nom: "ajouter_photos", arguments: {} },
      cause: { genre: "demande", texte: "Mets ces photos sur l'annonce." },
      motif: "contenu",
      lot: false,
      cree: new Date().toISOString(),
      expire: new Date(Date.now() + 40 * 3_600_000).toISOString(),
      photos: { reference: "REF-1", liste, deja: 0, envoi },
    };
    await page.route("**/api/clone/a-valider", (route) => route.fulfill(route.request().method() === "GET" ? { json: [carte] } : repondre(route.request().postDataJSON())));
    // Une première visite a la liste du serveur, vide ; celle d'après est relue par la page.
    const barre = page.getByRole("navigation", { name: "Vos agents" });
    await barre.getByRole("link", { name: "À valider" }).click();
    await expect(page.getByRole("heading", { name: "Rien à valider" })).toBeVisible();
    await barre.getByRole("link", { name: /Votre clone/ }).click();
    await expect(page).toHaveURL(`${APP}/clone`);
    await barre.getByRole("link", { name: "À valider" }).click();
    await page.locator('[data-testid="ligne-801"]').filter({ visible: true }).click();
    const detail = page.locator('[data-testid="carte-801"]').filter({ visible: true });
    await expect(detail).toContainText("Photos pour REF-1");
    // Une carte venue d'arriver à sa place n'accepte pas encore le geste.
    await page.waitForTimeout(700);
    return { carte, detail };
  }

  test("la modification tient dans sa carte à toutes les largeurs, et ne bouge pas où tout tenait", async () => {
    const { detail } = await ouvrir(suite(20));
    await detail.getByRole("button", { name: "Modifier" }).click();
    await detail.locator(".ph-ordre li button").first().focus();
    for (const largeur of [1024, 1060, 1100, 1130, 1180, 1440]) {
      await page.setViewportSize({ width: largeur, height: 768 });
      await page.waitForTimeout(300);
      const m = await detail.evaluate((carte) => {
        const droite = (e: Element) => e.getBoundingClientRect().right;
        const pied = [...carte.querySelectorAll(".ph-pied button")];
        const grille = carte.querySelector(".ph-ordre")!;
        return {
          // Le bord utile de la carte est celui de la grille.
          depasse: Math.max(...pied.map(droite)) - droite(grille),
          ajouter: droite(grille) - droite(pied.at(-1)!),
          rangees: new Set(pied.map((b) => Math.round(b.getBoundingClientRect().top))).size,
          // Le mot, et non sa pastille : c'est lui qui déborde.
          mot: (() => {
            const e = grille.querySelector(".ph-mot")!;
            const texte = document.createRange();
            texte.selectNodeContents(e);
            return texte.getBoundingClientRect().right + 8 - droite(e.closest("li")!);
          })(),
          colonnes: getComputedStyle(grille).gridTemplateColumns.split(" ").length,
        };
      });
      expect(m.depasse, `${largeur}`).toBeLessThan(1);
      expect(Math.abs(m.ajouter), `${largeur}`).toBeLessThan(1);
      expect(m.mot, `${largeur}`).toBeLessThanOrEqual(0);
      if (largeur >= 1180) expect([m.rangees, m.colonnes], `${largeur}`).toEqual([1, 6]);
    }
  });

  test("une photo dont l'image manque garde son emplacement, ouverte en entier aussi, et se redemande", async () => {
    let refus = 0;
    await page.route(/\/api\/clone\/photos\/ph\w+$/, (route) => route.fulfill({ status: 503, json: {} }));
    await page.route(`**/api/clone/photos/${photo(1).id}/vignette`, (route) => (++refus, route.fulfill({ status: 503, json: {} })));
    await page.route(`**/api/clone/photos/${photo(0).id}/vignette`, (route) => (refus++ < 1 ? route.fulfill({ status: 503, json: {} }) : route.fallback()));
    const { detail } = await ouvrir(suite(3));
    await detail.getByRole("button", { name: /^Photo 2/ }).click();
    const dialogue = page.getByRole("dialog");
    await expect(dialogue).toContainText("Photo 2 sur 3");
    await page.waitForTimeout(500);
    await expect(dialogue.locator("img").filter({ visible: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect.poll(() => detail.getByRole("button", { name: /^Photo 1/ }).locator("img").evaluateAll((l) => l.map((i) => (i as HTMLImageElement).naturalWidth)), { timeout: 15_000 }).toEqual([1200]);
  });

  test("« oui » porte les photos vues ; changées ailleurs, la carte montre les nouvelles, prête pour un nouveau « oui »", async () => {
    const recus: unknown[] = [];
    const ouverte = await ouvrir(suite(3), null, (corps) => {
      recus.push(corps);
      if (recus.length > 1) {
        ouverte.carte.photos.envoi = { etat: "en_route", faites: 0, total: 2 };
        return { json: { etat: "en_route" } };
      }
      ouverte.carte.photos.liste = [photo(2), photo(0)];
      return { status: 409, json: { erreur: "Cela n'a pas marché.", changees: true } };
    });
    const { detail } = ouverte;
    await page.route("**/api/clone/a-valider/801/photos", (route) => route.fulfill({ json: { envoi: ouverte.carte.photos.envoi } }));
    const ajouter = detail.getByRole("button", { name: "Ajouter", exact: true });
    await ajouter.click();
    await expect(detail.locator(".ph-ordre li")).toHaveCount(2);
    await expect(page.getByText("Cela n'a pas marché.")).toHaveCount(0);
    await expect(ajouter).toBeEnabled();
    await page.waitForTimeout(700);
    await ajouter.click();
    await expect(detail.getByRole("progressbar")).toBeVisible();
    expect(recus).toEqual([
      { geste: "oui", id: 801, photos: suite(3).map((p) => p.id) },
      { geste: "oui", id: 801, photos: [photo(2).id, photo(0).id] },
    ]);
  });

  test("au téléphone : la barre d'envoi a la hauteur des boutons qu'elle remplace", async () => {
    await page.route("**/api/clone/a-valider/801/photos", (route) => route.fulfill({ status: 503, json: {} }));
    const { detail } = await ouvrir(suite(8), { etat: "en_route", faites: 3, total: 8 });
    expect((await detail.locator(".ph-avance").boundingBox())!.height).toBe(36);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await detail.locator(".ph-avance").boundingBox())?.height).toBe(44);
  });

  test("le suivi s'espace quand la porte refuse, et s'arrête avec la session", async () => {
    let lectures = 0;
    let statut = 503;
    await page.route("**/api/clone/a-valider/801/photos", (route) => (lectures++, route.fulfill({ status: statut, json: {} })));
    await ouvrir(suite(3), { etat: "en_route", faites: 0, total: 3 });
    await page.waitForTimeout(10_000);
    expect(lectures).toBeGreaterThan(0);
    expect(lectures).toBeLessThanOrEqual(3);
    statut = 401;
    await expect.poll(async () => page.getByRole("dialog").count(), { timeout: 30_000 }).toBe(1);
    lectures = 0;
    await page.waitForTimeout(5000);
    expect(lectures).toBe(0);
  });

  test("jointes avant que l'état des applications soit lu, elles attendent leur tri ; la dernière retirée rend le champ", async () => {
    await page.route("**/api/clone/outils/liste", async (route) => {
      await new Promise((f) => setTimeout(f, 3000));
      await route.fulfill({ json: [{ id: "k-agence", nom: "Agence", etat: "actif", outils: [] }] });
    });
    let n = 0;
    await page.route("**/api/clone/agents/*/photos", (route) => route.fulfill({ status: 201, json: { photo: photo(n++) } }));
    await page.route(/\/api\/clone\/photos\/ph\w+$/, (route) => route.fulfill({ status: 204 }));
    const images = [await image(page, "un.jpg", "image/jpeg", 10), await image(page, "deux.jpg", "image/jpeg", 120)];
    const lecture = page.waitForRequest("**/api/clone/outils/liste");
    await page.reload();
    await lecture;
    const choix = page.locator('input[type="file"]').first();
    await choix.setInputFiles([images[0]]);
    await choix.setInputFiles([{ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") }, images[1]]);
    const plateau = page.locator(".ph-attente .ph");
    await expect(plateau).toHaveCount(2, { timeout: 10_000 });
    await expect(page.locator(".pj")).toHaveCount(1);
    await expect.poll(() => n).toBe(2);
    await page.locator(".pj-x").click();
    for (const reste of [1, 0]) {
      await plateau.first().hover();
      await plateau.first().getByRole("button", { name: /^Retirer/ }).click();
      await expect(plateau).toHaveCount(reste);
    }
    await expect(page.getByRole("textbox", { name: "Votre message" })).toBeFocused();
  });
});
