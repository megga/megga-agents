import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";

// La dictée de l'écran 3, « Que faites-vous dans la vie ? » (lot O4), sans aucun appel réel : un micro simulé (getUserMedia
// remplacé dans la page par un son de synthèse, ou du silence, ou un refus), la route du jeton interceptée, et la socket de la
// transcription remplacée (routeWebSocket) qui rend du provisoire puis du final. Le clone tourne en local (CLONE_DIR) pour
// l'inscription, comme clone-premiers-pas.spec.ts.

test.skip(!process.env.CLONE_DIR, "CLONE_DIR : une copie du clone, pour sa porte en local");

const APP = `http://app.localhost:${process.env.E2E_PORT || 3311}`;
const FAUX = "http://127.0.0.1:8788";
const COURRIEL = `parcours-dictee-${Date.now()}@exemple.fr`;
const MOT_DE_PASSE = "un-mot-de-passe-du-parcours-dictee";
const JETON = "jeton_du_parcours_e2e";
const ADRESSE = `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&audio_format=pcm_16000&commit_strategy=vad&token=${JETON}`;
const ENCRE = "rgb(1, 7, 20)";
const GRIS = "rgb(108, 107, 107)";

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

/**
 * Le micro de la page : `window.__micro` vaut "voix" (un son de 220 Hz, assez fort pour être entendu), "silence" ou "refuse"
 * (NotAllowedError). Chaque piste donnée est gardée dans `window.__pistes`, pour vérifier qu'elle est coupée.
 */
function microSimule() {
  const w = window as unknown as { __micro: string; __pistes: MediaStreamTrack[] };
  w.__micro = localStorage.getItem("e2e-micro") ?? "voix";
  w.__pistes = [];
  const permissions = navigator.permissions;
  if (permissions) {
    const query = permissions.query.bind(permissions);
    permissions.query = (d: PermissionDescriptor) =>
      d.name === ("microphone" as PermissionName) ? Promise.resolve({ state: w.__micro === "refuse" ? "denied" : "prompt", onchange: null } as PermissionStatus) : query(d);
  }
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
    configurable: true,
    value: async () => {
      if (w.__micro === "refuse") throw new DOMException("refusé", "NotAllowedError");
      const c = new AudioContext();
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = 220;
      g.gain.value = w.__micro === "silence" ? 0 : 0.6;
      const d = c.createMediaStreamDestination();
      o.connect(g).connect(d);
      o.start();
      await c.resume();
      w.__pistes.push(...d.stream.getAudioTracks());
      return d.stream;
    },
  });
}

/** Ce que la fausse socket a reçu, et ce qu'elle rend : une liste de messages par connexion, envoyés au premier morceau de son. */
type Socket = { routes: WebSocketRoute[]; recus: unknown[][]; fermees: number; scenario: ((ws: WebSocketRoute, i: number) => void)[] };

async function fausseTranscription(page: Page): Promise<Socket> {
  const s: Socket = { routes: [], recus: [], fermees: 0, scenario: [] };
  await page.routeWebSocket(/speech-to-text\/realtime/, (ws) => {
    const i = s.routes.length;
    s.routes.push(ws);
    s.recus.push([]);
    let premier = true;
    ws.onMessage((m) => {
      const x = JSON.parse(String(m));
      s.recus[i].push(x);
      if (premier && x.audio_base_64) {
        premier = false;
        s.scenario[i]?.(ws, i);
      }
    });
    ws.onClose(() => s.fermees++);
  });
  return s;
}
const partiel = (text: string) => JSON.stringify({ message_type: "partial_transcript", text });
const valide = (text: string) => JSON.stringify({ message_type: "committed_transcript", text });

/** La route du jeton : une session (le nombre de demandes compté), ou un refus. */
async function jetons(page: Page, reponse: () => { status: number; json: unknown } = () => ({ status: 200, json: { adresse: ADRESSE, secondes: 60 } })) {
  const n = { demandes: 0 };
  await page.route("**/api/clone/premiers-pas/dictee", (route) => {
    n.demandes++;
    const r = reponse();
    return route.fulfill({ status: r.status, json: r.json, headers: { "cache-control": "no-store" } });
  });
  return n;
}

/** Une capture de l'écran, avec E2E_CAPTURES (un dossier) seulement. */
async function capture(nom: string) {
  if (process.env.E2E_CAPTURES) await page.screenshot({ path: `${process.env.E2E_CAPTURES}/${nom}.png` });
}

const dicter = (page: Page) => page.getByRole("button", { name: "Dicter" });
const continuer = (page: Page) => page.getByRole("button", { name: "Continuer" });
const champ = (page: Page) => page.getByRole("textbox", { name: "Votre travail" });

test.describe.configure({ mode: "serial" });

let page: Page;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(3 * 60_000);
  page = await browser.newPage();
  await page.addInitScript(microSimule);
  // L'inscription par e-mail (le repli), puis la double authentification passée : l'écran 3.
  await page.goto(`${APP}/clone/inscription`);
  await page.getByLabel("Votre prénom").fill("Camille");
  await page.getByLabel("E-mail").fill(COURRIEL);
  await page.getByLabel("Mot de passe", { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole("option", { name: "France" }).click();
  await page.getByLabel("J'accepte les conditions d'utilisation").check({ force: true });
  await page.getByLabel("J'ai lu la politique de confidentialité").check({ force: true });
  await page.getByRole("button", { name: "Continuer", exact: true }).click();
  await expect(page).toHaveURL(`${APP}/clone/inscription/code`);
  await page.getByLabel("Code reçu par e-mail").fill(await codeRecu());
  await page.getByRole("button", { name: "Vérifier" }).click();
  await expect(page).toHaveURL(/\/clone\/securite\/premiere/);
  await page.getByRole("button", { name: "Passer" }).click();
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/metier`);
});
test.afterAll(async () => {
  await page.close();
});

/** L'écran 3 de nouveau, neuf : le champ vidé, le micro choisi, la page rechargée (les routes de l'essai d'avant retirées). */
async function ecranNeuf(micro: "voix" | "silence" | "refuse" = "voix") {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate((m) => localStorage.setItem("e2e-micro", m), micro);
  await page.goto(`${APP}/clone/premiers-pas/metier`);
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/metier`);
  await champ(page).fill("");
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
}

test("le provisoire en gris puis le final à l'encre, la tranche renouvelée, l'arrêt et la main rendue au champ", async () => {
  await ecranNeuf();
  const s = await fausseTranscription(page);
  const n = await jetons(page);
  s.scenario[0] = (ws) => {
    ws.send(JSON.stringify({ message_type: "session_started", session_id: "s1" }));
    ws.send(partiel("Je suis"));
    setTimeout(() => ws.send(partiel("Je suis graphiste")), 300);
    setTimeout(() => ws.send(valide("Je suis graphiste.")), 1_200);
    // La fin de la tranche, par le service : la personne parle encore (le son), une autre s'ouvre.
    setTimeout(() => ws.close(), 1_800);
  };
  s.scenario[1] = (ws) => {
    ws.send(partiel("à Lausanne"));
  };
  // Le bouton : blanc, l'icône du micro ; « Continuer » éteint (rien d'écrit).
  await expect(dicter(page).locator("b")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(continuer(page)).toHaveAttribute("aria-disabled", "true");
  await dicter(page).click();
  // Pendant l'écoute : bleu plein, les quatre barres, « Continuer » éteint, la zone en lecture seule annoncée poliment.
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "true");
  await expect(dicter(page).locator("b")).toHaveCSS("background-color", "rgb(8, 102, 255)");
  await expect(dicter(page).locator(".ob-vx-barres")).toBeVisible();
  await expect(dicter(page).locator(".ob-vx-icone")).toBeHidden();
  await expect(continuer(page)).toHaveAttribute("aria-disabled", "true");
  const zone = page.getByRole("textbox", { name: "Votre travail" });
  await expect(zone).toHaveAttribute("aria-readonly", "true");
  // Muette pendant l'écoute (choix de Julien, 20.12.2026) : le texte fini se lit au retour dans le champ.
  await expect(zone).not.toHaveAttribute("aria-live");
  // Le provisoire, en gris.
  const prov = zone.locator(".ob-prov");
  await expect(prov).toHaveText("Je suis graphiste");
  await expect(prov).toHaveCSS("color", GRIS);
  await capture("dictee-transcription");
  // Le final, à l'encre : plus de gris.
  await expect(zone).toHaveText("Je suis graphiste.");
  await expect(prov).toHaveCount(0);
  await expect(zone).toHaveCSS("color", ENCRE);
  // Un mot écrit : « Continuer » rallumé pendant l'écoute, et le champ gris sans trait bleu, comme la pré-production.
  await expect(continuer(page)).not.toHaveAttribute("aria-disabled");
  await expect(page.locator(".ob-zone")).toHaveCSS("box-shadow", "none");
  // L'égaliseur suit le son du micro : les barres ont leur hauteur mesurée.
  await expect.poll(() => dicter(page).locator(".ob-vx-barres i").first().evaluate((i) => (i as HTMLElement).style.transform)).toMatch(/^scaleY\(/);
  // La tranche renouvelée : un deuxième jeton, une deuxième socket, le micro jamais coupé, le texte gardé.
  await expect.poll(() => n.demandes).toBe(2);
  await expect(zone.locator(".ob-prov")).toHaveText("à Lausanne");
  await expect(zone).toHaveText("Je suis graphiste. à Lausanne");
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.map((p) => p.readyState))).toEqual(["live"]);
  // Le son part en PCM 16 kHz, en base64, à la nouvelle socket aussi.
  expect(s.recus[1].some((m) => (m as { sample_rate?: number; audio_base_64?: string }).sample_rate === 16000 && !!(m as { audio_base_64: string }).audio_base_64)).toBe(true);
  // L'arrêt au bouton : la phrase en cours close (commit), sa version finie la remplace ; le micro coupé.
  s.routes[1].onMessage((m) => {
    const x = JSON.parse(String(m));
    s.recus[1].push(x);
    if (x.commit === true) s.routes[1].send(valide("À Lausanne."));
  });
  await dicter(page).click();
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
  await expect(champ(page)).toHaveValue("Je suis graphiste. À Lausanne.");
  expect(s.recus[1].some((m) => (m as { commit?: boolean }).commit === true)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.map((p) => p.readyState))).toEqual(["ended"]);
  // La main au champ, en fin de texte ; il se corrige au clavier ; « Continuer » rallumé.
  await expect(champ(page)).toBeFocused();
  await capture("dictee-corrige");
  expect(await champ(page).evaluate((t) => [(t as HTMLTextAreaElement).selectionStart, (t as HTMLTextAreaElement).value.length])).toEqual([30, 30]);
  await page.keyboard.type(" Indépendante.");
  await expect(champ(page)).toHaveValue("Je suis graphiste. À Lausanne. Indépendante.");
  await expect(continuer(page)).not.toHaveAttribute("aria-disabled");
  await expect.poll(() => s.fermees).toBe(2);
  // Gardé dans le navigateur : un rechargement le retrouve.
  await page.reload();
  await expect(champ(page)).toHaveValue("Je suis graphiste. À Lausanne. Indépendante.");
});

test("une tranche finie dans le silence ne se renouvelle pas ; le double clic ne lance qu'une écoute", async () => {
  await ecranNeuf("silence");
  const s = await fausseTranscription(page);
  const n = await jetons(page);
  s.scenario[0] = (ws) => {
    ws.send(valide("Boulangère."));
    setTimeout(() => ws.close(), 400);
  };
  await dicter(page).dblclick();
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "true");
  // La tranche fermée dans le silence : l'écoute s'arrête (le champ revient), sans nouveau jeton.
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
  await expect(champ(page)).toHaveValue("Boulangère.");
  expect(n.demandes).toBe(1);
  expect(s.routes).toHaveLength(1);
});

test("quitter l'écran pendant l'écoute coupe le micro et ferme la socket", async () => {
  await ecranNeuf();
  const s = await fausseTranscription(page);
  await jetons(page);
  s.scenario[0] = (ws) => ws.send(partiel("Plombier"));
  await dicter(page).click();
  await expect(page.locator(".ob-prov")).toHaveText("Plombier");
  await page.getByRole("button", { name: "Passer" }).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/outils`);
  await expect.poll(() => s.fermees).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.map((p) => p.readyState))).toEqual(["ended"]);
  // Précédent du navigateur : l'écran 3 revient, prêt.
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/metier`);
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
});

test("« Continuer » pendant l'écoute garde la phrase en cours", async () => {
  await ecranNeuf();
  const s = await fausseTranscription(page);
  await jetons(page);
  s.scenario[0] = (ws) => {
    ws.send(valide("Je suis graphiste."));
    setTimeout(() => ws.send(partiel("à Lausanne")), 200);
  };
  await dicter(page).click();
  await expect(page.locator(".ob-prov")).toHaveText("à Lausanne");
  await continuer(page).click();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/outils`);
  await expect.poll(() => s.fermees).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(`${APP}/clone/premiers-pas/metier`);
  await expect(champ(page)).toHaveValue("Je suis graphiste. à Lausanne");
});

for (const [nom, status, refus, ligne] of [
  ["plafond du compte", 429, "compte", "Limite de dictée atteinte"],
  ["plafond de l'adresse", 429, "adresse", "Limite de dictée atteinte sur ce réseau"],
  ["dictée indisponible", 503, "indisponible", "Dictée indisponible"],
] as const) {
  test(`refus de la porte : ${nom}, le bouton éteint, une ligne sous le champ, le clavier reste`, async () => {
    await ecranNeuf();
    await jetons(page, () => ({ status, json: { refus } }));
    await dicter(page).click();
    await expect(dicter(page)).toHaveAttribute("aria-disabled", "true");
    await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#premiers-pas-dictee-refus")).toHaveText(ligne);
    await expect(page.locator("#premiers-pas-dictee-refus")).toHaveAttribute("role", "status");
    await expect(dicter(page)).toHaveAccessibleDescription(ligne);
    // L'icône du micro, grisée (pas barrée).
    await expect(dicter(page).locator("svg")).toHaveAttribute("viewBox", "0 0 384 512");
    await expect(dicter(page).locator("b")).toHaveCSS("color", GRIS);
    await capture(`dictee-refus-${refus}`);
    // Le micro coupé tout de suite.
    expect(await page.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.map((p) => p.readyState))).toEqual(["ended"]);
    // Un clic sur le bouton éteint (aria-disabled : Playwright ne clique qu'en forçant) ne relance rien.
    await dicter(page).click({ force: true });
    await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
    await champ(page).fill("Menuisier");
    await expect(continuer(page)).not.toHaveAttribute("aria-disabled");
  });
}

test("le micro refusé : l'icône barrée, le bouton éteint dès l'arrivée, sans ligne ; le clavier reste", async () => {
  await ecranNeuf("refuse");
  const n = await jetons(page);
  await expect(dicter(page)).toHaveAttribute("aria-disabled", "true");
  await expect(dicter(page).locator("svg")).toHaveAttribute("viewBox", "0 0 640 512");
  await expect(page.locator("#premiers-pas-dictee-refus")).toBeEmpty();
  await expect(dicter(page)).toHaveAttribute("aria-describedby", "premiers-pas-dictee-micro");
  await expect(page.locator("#premiers-pas-dictee-micro")).toHaveText("Micro refusé ou introuvable");
  await capture("dictee-micro-refuse");
  await dicter(page).click({ force: true });
  await expect(dicter(page)).toHaveAttribute("aria-pressed", "false");
  expect(n.demandes).toBe(0);
  await champ(page).fill("Infirmière");
  await expect(continuer(page)).not.toHaveAttribute("aria-disabled");
});

test("le micro refusé à la demande : aucun jeton demandé", async () => {
  await ecranNeuf();
  const n = await jetons(page);
  // Refusé seulement au moment de la demande (la permission disait « prompt »).
  await page.evaluate(() => ((window as unknown as { __micro: string }).__micro = "refuse"));
  await dicter(page).click();
  await expect(dicter(page)).toHaveAttribute("aria-disabled", "true");
  await expect(dicter(page).locator("svg")).toHaveAttribute("viewBox", "0 0 640 512");
  expect(n.demandes).toBe(0);
});

test("le mouvement réduit : les barres restent fixes", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ecranNeuf();
  const s = await fausseTranscription(page);
  await jetons(page);
  s.scenario[0] = (ws) => ws.send(partiel("Avocate"));
  await dicter(page).click();
  await expect(page.locator(".ob-prov")).toHaveText("Avocate");
  await page.waitForTimeout(300);
  const barres = dicter(page).locator(".ob-vx-barres i");
  expect(await barres.evaluateAll((l) => l.map((i) => (i as HTMLElement).style.transform))).toEqual(["", "", "", ""]);
  expect(await barres.evaluateAll((l) => l.map((i) => getComputedStyle(i).transform))).toEqual([
    "matrix(1, 0, 0, 0.5, 0, 0)",
    "matrix(1, 0, 0, 1, 0, 0)",
    "matrix(1, 0, 0, 0.7, 0, 0)",
    "matrix(1, 0, 0, 0.35, 0, 0)",
  ]);
  // Pas de mise à l'échelle au clic.
  await expect(dicter(page).locator("b")).toHaveCSS("transition-property", "background-color, color");
  await dicter(page).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("sur téléphone, la cible fait 44 px autour du rond de 36 px", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ecranNeuf();
  const cible = await dicter(page).boundingBox();
  const rond = await dicter(page).locator("b").boundingBox();
  expect([cible?.width, cible?.height]).toEqual([44, 44]);
  expect([rond?.width, rond?.height]).toEqual([36, 36]);
  await capture("dictee-telephone");
  await page.setViewportSize({ width: 1440, height: 900 });
});
