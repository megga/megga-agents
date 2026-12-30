import { expect, type Locator, test } from "@playwright/test";
import { passerPremiersPas } from "./premiers-pas";

// Les visages animés du logiciel (src/components/clone/visages/), dessinés pour de vrai : les huit mascottes, à chaque place où
// un visage vit (la barre, l'en-tête, le milieu d'une page vide, la dernière bulle, la fiche d'un agent), et à la taille de
// l'image qu'ils remplacent. En pause, ceux des bulles d'avant aussi. Avec le mouvement réduit, l'image fixe.
//
// Le navigateur de la CI n'a qu'une carte graphique imitée par le processeur, trop lente pour un titulaire : le moteur la refuse,
// et les autres parcours passent avec les images fixes. Celui-ci la lui fait accepter. C'est le seul essai où les programmes des
// huit mascottes passent par un vrai compilateur.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");
test.use({
  // Son adresse à lui : l'inscription compte ses codes par adresse IP.
  extraHTTPHeaders: { "x-forwarded-for": "198.51.100.156" },
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `verif-visages-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-de-verification-visages";
/** Le clone est Nilo ; chaque autre mascotte a son agent. */
const AGENTS = ["Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"];
/** Une photo d'un point, au format PNG. */
const PHOTO = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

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

/** Dans la page : la carte graphique imitée est rendue sans condition, et sous un autre nom. */
function accepterLaCarte() {
  const demander = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: object) => RenderingContext | null;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
    if (type !== "webgl2") return demander.call(this, type, options);
    const carte = demander.call(this, type, { ...options, failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null;
    if (!carte) return null;
    const lire = carte.getParameter.bind(carte);
    carte.getParameter = (nom: number) => (nom === carte.RENDERER ? "carte d'essai" : lire(nom));
    return carte;
  } as typeof HTMLCanvasElement.prototype.getContext;
}

/** Les visages qu'on voit dans cette partie de la page, leur largeur, et ce qu'ils montrent : le dessin, un dessin vide, ou l'image fixe. */
const visages = (zone: Locator) =>
  zone.locator("[data-visage]:visible").evaluateAll((boites) =>
    boites.map((boite) => {
      const largeur = Math.round(boite.getBoundingClientRect().width);
      const toile = boite.querySelector("canvas");
      if (!toile || boite.querySelector("img")?.style.visibility !== "hidden") return `${largeur} fixe`;
      const { data } = toile.getContext("2d")!.getImageData(0, 0, toile.width, toile.height);
      let pleins = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 200) pleins++;
      return `${largeur} ${pleins > data.length / 16 ? "dessiné" : "vide"}`;
    }),
  );

test("à chaque place où un visage vit, sa mascotte est dessinée", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const soucis: string[] = [];
  page.on("pageerror", (e) => soucis.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("status of 404")) soucis.push(m.text());
  });
  await page.addInitScript(accepterLaCarte);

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
  const mimo = await page.evaluate(async (noms) => {
    const ids: number[] = [];
    for (const nom of noms) {
      const corps = JSON.stringify({ prenom: nom, specialite: { libre: "Comptable" }, image: { mascotte: nom } });
      const r = await fetch("/api/clone/agents", { method: "POST", headers: { "content-type": "application/json" }, body: corps });
      ids.push(((await r.json()) as { id: number }).id);
    }
    return ids[0];
  }, AGENTS);

  const barre = page.getByRole("navigation", { name: "Vos agents" });
  const ecran = page.locator("main");
  /** Ce qu'une partie de la page finit par montrer. */
  const montre = (zone: Locator, attendus: string[]) => expect.poll(() => visages(zone), { timeout: 30_000 }).toEqual(attendus);
  /** La grande tête du milieu ne monte ni ne descend. */
  const posee = () => expect(ecran.locator(".flotte:visible")).toHaveCSS("animation-name", "none");

  // La conversation vide d'un agent.
  await page.goto(`${APP}/clone/agents/${mimo}`);
  await montre(barre, ["36 dessiné", ...AGENTS.map(() => "40 dessiné")]);
  // Une seule tête, celle de la barre du haut : le milieu reste vide.
  await montre(ecran, ["36 dessiné"]);

  // Sa fiche, ouverte depuis l'en-tête. Une photo, puis de nouveau sa mascotte : la tête change sur place, sans disparaître
  // pendant que la photo arrive ni rejouer l'entrée de la fiche.
  await page.locator("header button[data-pastille-agent]:visible").click();
  const fiche = page.locator(".ag-fiche");
  await montre(fiche, ["36 dessiné", "128 dessiné"]);
  // La boîte de la tête reste la même : neuve, elle rejouerait l'entrée.
  const tete = fiche.locator(".ag-tete");
  await tete.evaluate((e) => e.setAttribute("data-suivie", ""));
  let teteGardee: boolean | undefined;
  await page.route(`**/api/clone/agents/${mimo}/image*`, async (r) => {
    teteGardee ??= await tete.locator("[data-visage]").isVisible();
    await r.continue();
  });
  await fiche.getByRole("button", { name: "Image", exact: true }).click();
  await fiche.locator('input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(PHOTO, "base64") });
  await expect(tete.locator("img")).toHaveAttribute("src", /^\/api\/clone\/agents\//);
  expect(teteGardee).toBe(true);
  await fiche.getByRole("button", { name: "Image", exact: true }).click();
  await fiche.getByRole("button", { name: "Mimo", exact: true }).click();
  await montre(fiche, ["36 dessiné", "128 dessiné"]);
  await expect(tete).toHaveAttribute("data-suivie");

  // Les pages vides.
  await page.goto(`${APP}/clone/a-valider`);
  await montre(ecran, ["96 dessiné"]);
  await page.goto(`${APP}/clone/journal`);
  await montre(ecran, ["96 dessiné"]);
  await page.getByRole("tab", { name: "Prévu" }).click();
  await expect(page.getByText("Aucune routine")).toBeVisible();
  await montre(ecran, ["96 dessiné"]);
  await page.goto(`${APP}/clone/une-page-qui-n-existe-pas`);
  await montre(ecran, ["96 dessiné"]);
  await posee();

  // La conversation du clone, son premier message, puis le vôtre : le visage est à côté de la bulle qui s'écrit, puis de la
  // réponse. Celle d'avant reprend l'image fixe.
  await page.goto(`${APP}/clone`);
  await montre(ecran, ["36 dessiné", "32 dessiné"]);
  let laisser = () => {};
  const vue = new Promise<void>((f) => (laisser = f));
  await page.route("**/api/clone/messages", async (r) => {
    if (r.request().method() === "POST") await vue;
    await r.continue();
  });
  await page.getByRole("textbox", { name: "Votre message" }).filter({ visible: true }).fill("Bonjour.");
  await page.getByRole("button", { name: "Envoyer" }).filter({ visible: true }).click();
  await expect(page.locator(".points:visible")).toBeVisible();
  const deuxBulles = ["36 dessiné", "32 fixe", "32 dessiné"];
  await montre(ecran, deuxBulles);
  laisser();
  await expect(page.locator(".points:visible")).toHaveCount(0, { timeout: 60_000 });
  await montre(ecran, deuxBulles);

  // En pause, il dort partout, dans les bulles d'avant aussi.
  await page.evaluate(() => fetch("/api/clone/agents/1/etat", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ pause: true }) }));
  await page.goto(`${APP}/clone`);
  await montre(ecran, ["36 dessiné", "32 dessiné", "32 dessiné"]);
  await page.getByTestId("avis-pause").getByRole("button", { name: "Reprendre" }).click();
  await montre(ecran, deuxBulles);

  // Le mouvement réduit, demandé en cours de route.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await montre(ecran, ["36 fixe", "32 fixe", "32 fixe"]);
  await montre(barre, ["36 fixe", ...AGENTS.map(() => "40 fixe")]);
  expect(soucis).toEqual([]);
});
