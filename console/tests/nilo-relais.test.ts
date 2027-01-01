import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detourne, sceneDe, tenir } from "@/components/nilo/scenes";
import { MASCOTTES, type Mascotte } from "@/lib/clone-premiers-pas";

// Le relais des mascottes (vivant.ts) devant un moteur imité : le dernier choix gagne toujours, la toile garde une image, et rien
// ne reste ouvert, y compris quand le réseau ou la carte graphique manque. Le vrai moteur est essayé dans nilo.test.ts.

type Carte = { nom: Mascotte; perdue: boolean };
/** Ce qui manque, combien de temps prend chaque arrivée (ms), les cartes graphiques ouvertes, ce qui est joué, et la dernière image peinte. */
const monde = vi.hoisted(() => ({
  cartes: new Set<unknown>(),
  atlas: new Map<string, number>(),
  sansCode: new Set<string>(),
  sansAtlas: new Set<string>(),
  sansSecours: false,
  sansWebgl: false,
  reprises: 0,
  ouvertures: 0,
  joues: [] as string[],
  dessins: 0,
  vu: "",
  presence: 0,
}));
const moteurs = vi.hoisted(() => ({}) as Record<string, ReturnType<typeof imiter>>);
const attendre = (n: number) => new Promise<void>((ok) => setTimeout(ok, n));

function imiter(nom: Mascotte) {
  let carte: Carte | null = null;
  let image = false;
  let secours = false;
  let venue = 0;
  let couper: (() => void) | undefined;
  const rendre = (c: Carte) => monde.cartes.delete(c);
  const ouvert = () => !!carte && !carte.perdue;
  return {
    async charger() {
      const ici = venue;
      await Promise.race([attendre(monde.atlas.get(nom) ?? 200), new Promise((_, non) => (couper = () => non(new Error("arrêtée"))))]);
      if (monde.sansAtlas.has(nom)) throw new Error("atlas");
      if (ici !== venue) return;
      if (carte) rendre(carte);
      carte = null;
      image = true;
    },
    async preparer() {
      if (carte || !image) return !!carte;
      const ici = venue;
      image = false;
      if (monde.sansWebgl) return false;
      monde.ouvertures++;
      const c: Carte = { nom, perdue: false };
      monde.cartes.add(c);
      for (let i = 0; i < 5 && ici === venue; i++) await attendre(20);
      if (monde.reprises > 0 && monde.reprises--) c.perdue = true;
      if (ici !== venue || c.perdue) rendre(c);
      if (ici !== venue) return false;
      if (c.perdue) throw new Error("reprise");
      carte = c;
      return true;
    },
    fermer() {
      venue++;
      couper?.();
      image = false;
      if (carte) rendre(carte);
      carte = null;
    },
    ouvert,
    dessiner(ctx: { globalAlpha: number }) {
      if (!ouvert() && !secours) return false;
      monde.vu = nom + (ouvert() ? "" : " fixe");
      monde.presence = ctx.globalAlpha;
      monde.dessins++;
      return ouvert();
    },
    esprit: () => ({ jouer: ({ jeu }: { jeu: unknown }) => void monde.joues.push(JSON.stringify(jeu)), toucher() {}, avance: () => ({ ouvG: 1, ouvD: 1, lacet: 0, tangage: 0, roulis: 0, brasG: [], brasD: [] }) }),
    set secours(_: unknown) {
      secours = true;
    },
    /** Le navigateur reprend la carte graphique. */
    perdre() {
      if (!carte) return;
      carte.perdue = true;
      rendre(carte);
    },
  };
}

vi.mock("@/components/nilo/mascottes", () => {
  const FICHES = Object.fromEntries(
    ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"].map((nom) => [
      nom,
      {
        nom, taille: 1, axe: 0, pied: 0, hauteur: 1000, yeux: 700, touche: () => null, depart: {}, arrivee: { jeu: [[0, {}]], duree: 2 }, repos: {}, atlas: nom, secours: nom,
        moteur: async () => {
          await new Promise((ok) => setTimeout(ok, 5));
          if (monde.sansCode.has(nom)) throw new Error("code");
          return moteurs[nom];
        },
      },
    ]),
  );
  return { FICHES, NILO: FICHES.Nilo };
});

type Vivant = typeof import("@/components/nilo/vivant");
let v: Vivant;
let moins = false;
let telephone = false;
/** L'écran imité : ses images par seconde, et la part qu'il en perd. */
let ecran = { hz: 60, perd: 0 };
/** Ce que la page écoute : le champ qui prend la main, et la préférence de mouvement. */
let ecoute: Record<string, () => void> = {};
const passer = (n: number) => vi.advanceTimersByTimeAsync(n);

function toile() {
  const peintes: number[] = [];
  const ctx = { globalAlpha: 1, drawImage: () => peintes.push(1) };
  const panneau = { clientWidth: 1400, clientHeight: 860, getBoundingClientRect: () => ({ top: 0, left: 0 }), parentElement: { contains: () => false } };
  const noeud = { dataset: {}, style: {}, width: 300, height: 150, parentElement: panneau, addEventListener() {}, removeEventListener() {}, getContext: () => ctx };
  return { noeud: noeud as unknown as HTMLCanvasElement, panneau, peintes };
}
/** L'écran du choix, Nilo posé. */
async function ouvrir() {
  const t = toile();
  const oter = v.poser(t.noeud);
  v.choisir(null);
  v.entrer("clone");
  await passer(2500);
  return { ...t, oter };
}
async function choisir(nom: Mascotte, puis: number) {
  v.choisir(nom);
  await passer(puis);
}

let tailles: (() => void)[] = [];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
  let graine = 7;
  const hasard = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
  vi.stubGlobal("requestAnimationFrame", (f: (n: number) => void) => {
    const une = 1000 / ecran.hz;
    let n = (Math.floor(performance.now() / une + 1e-6) + 1) * une;
    while (hasard() < ecran.perd) n += une;
    return setTimeout(() => f(n), Math.ceil(n - performance.now()));
  });
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("window", { matchMedia: (q: string) => ({ matches: q.includes("reduced") ? moins : telephone, addEventListener: (_: string, f: () => void) => void (ecoute.mouvement = f), removeEventListener() {} }), devicePixelRatio: 2 });
  tailles = [];
  vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { tailles.push(f); } observe() {} disconnect() {} });
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("document", { activeElement: null, addEventListener: (n: string, f: () => void) => void (ecoute[n] = f), removeEventListener() {}, createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }) }) });
  vi.stubGlobal("Image", class { src = ""; async decode() { await attendre(50); if (monde.sansSecours) throw new Error("secours"); } });
  await neuf();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function neuf() {
  moins = telephone = false;
  ecran = { hz: 60, perd: 0 };
  ecoute = {};
  monde.joues.length = 0;
  monde.cartes.clear();
  monde.atlas.clear();
  monde.sansCode.clear();
  monde.sansAtlas.clear();
  Object.assign(monde, { sansSecours: false, sansWebgl: false, reprises: 0, ouvertures: 0, dessins: 0, vu: "", presence: 0 });
  for (const m of MASCOTTES) moteurs[m] = imiter(m);
  vi.resetModules();
  v = await import("@/components/nilo/vivant");
}

describe("le relais des mascottes", () => {
  it("la choisie prend la place, deux restent ouvertes au choix, une seule ensuite, aucune une fois l'écran quitté", async () => {
    const { oter } = await ouvrir();
    expect(monde.vu).toBe("Nilo");
    await choisir("Kumo", 3000);
    await choisir("Brio", 3000);
    expect([monde.vu, monde.presence, monde.cartes.size]).toEqual(["Brio", 1, 2]);
    v.entrer("limites");
    await passer(3000);
    expect([monde.vu, monde.cartes.size]).toEqual(["Brio", 1]);
    oter();
    await passer(6000);
    expect(monde.cartes.size).toBe(0);
  });

  it("deux images qui n'arrivent pas ne retiennent pas la suivante", async () => {
    await ouvrir();
    monde.atlas.set("Kumo", 60_000).set("Brio", 60_000);
    await choisir("Kumo", 200);
    await choisir("Brio", 200);
    await choisir("Lumo", 1500);
    expect(monde.vu).toBe("Lumo");
  });

  it("carte graphique reprise : le choix fait pendant qu'elle se rouvre arrive", async () => {
    await ouvrir();
    await choisir("Brio", 3000);
    await choisir("Kumo", 3000);
    moteurs.Kumo.perdre();
    await passer(40);
    expect(monde.vu).toBe("Kumo");
    await choisir("Brio", 150);
    await choisir("Kumo", 3000);
    expect([monde.vu, monde.presence]).toEqual(["Kumo", 1]);
  });

  it("carte graphique reprise pendant l'ouverture : une fois, elle recommence ; à chaque fois, l'image fixe, et un essai à l'écran suivant", async () => {
    await ouvrir();
    monde.reprises = 1;
    await choisir("Kumo", 3000);
    expect(monde.vu).toBe("Kumo");
    monde.ouvertures = 0;
    monde.reprises = 1000;
    await choisir("Brio", 20_000);
    expect([monde.vu, monde.ouvertures]).toEqual(["Brio fixe", 2]);
    monde.reprises = 0;
    v.entrer("limites");
    await passer(3000);
    expect(monde.vu).toBe("Brio");
  });

  it("sans carte graphique, l'image fixe pour de bon", async () => {
    monde.sansWebgl = true;
    await ouvrir();
    await choisir("Kumo", 3000);
    expect(monde.vu).toBe("Kumo fixe");
    monde.sansWebgl = false;
    v.entrer("limites");
    await passer(3000);
    expect([monde.vu, monde.ouvertures]).toEqual(["Kumo fixe", 0]);
  });

  it("une panne du réseau ne dure que le temps de la panne", async () => {
    await ouvrir();
    monde.sansAtlas.add("Kumo");
    monde.sansCode.add("Brio");
    await choisir("Kumo", 3000);
    expect(monde.vu).toBe("Kumo fixe");
    monde.sansSecours = true;
    v.entrer("avatar");
    await passer(3000);
    expect(monde.vu).toBe("Kumo fixe");
    monde.sansAtlas.clear();
    v.entrer("limites");
    await passer(3000);
    expect(monde.vu).toBe("Kumo");
    v.entrer("clone");
    await choisir("Brio", 3000);
    expect(monde.vu).toBe("Nilo");
    monde.sansCode.clear();
    v.entrer("limites");
    await passer(3000);
    expect(monde.vu).toBe("Brio");
  });

  it("sans carte ni image fixe, la dernière image reste quand la fenêtre change de taille", async () => {
    const { panneau, noeud, peintes } = await ouvrir();
    await choisir("Kumo", 3000);
    monde.sansWebgl = monde.sansSecours = true;
    moteurs.Kumo.perdre();
    await passer(3000);
    const avant = noeud.height;
    panneau.clientHeight = 700;
    tailles.forEach((f) => f());
    expect(noeud.height).not.toBe(avant);
    expect(peintes.length).toBe(1);
  });

  it("un mot de passe déjà sous la main quand elle arrive : elle se détourne", async () => {
    class Champ {
      dataset = {};
      matches = (q: string) => q.includes("password") || q.startsWith("input");
      getBoundingClientRect = () => ({ top: 400, height: 44 });
    }
    vi.stubGlobal("HTMLElement", Champ);
    const { noeud, panneau } = toile();
    panneau.parentElement.contains = () => true;
    monde.atlas.set("Nilo", 1500);
    v.poser(noeud);
    v.entrer("securite");
    await passer(500);
    Object.assign(document, { activeElement: new Champ() });
    ecoute.focusin();
    await passer(3000);
    expect([monde.vu, monde.joues.at(-1)]).toEqual(["Nilo", JSON.stringify(tenir([[0, detourne("droite")]]))]);
  });

  it("« Continuer » aussitôt après un choix qui n'arrive pas : celle qui est là joue l'écran", async () => {
    await ouvrir();
    monde.sansCode.add("Kumo");
    v.choisir("Kumo");
    v.entrer("limites");
    monde.joues.length = 0;
    await passer(1000);
    expect([monde.vu, monde.joues]).toEqual(["Nilo", [JSON.stringify(tenir(sceneDe("limites", "droite").jeu))]]);
  });

  it.each([[false], [true]])("sur un téléphone, elle reparaît en fondu à la présentation et en la quittant, nulle part ailleurs (moins de mouvement : %s)", async (calme) => {
    telephone = true;
    moins = calme;
    const { noeud, panneau } = toile();
    /** À chaque lecture du style : l'image est-elle montrée ? */
    const montree: boolean[] = [];
    vi.stubGlobal("getComputedStyle", () => (montree.push("la" in noeud.dataset), { opacity: "0" }));
    const aller = (nom: Parameters<Vivant["entrer"]>[0], h: number) => {
      panneau.clientHeight = h;
      v.entrer(nom);
      return [noeud.style.left, noeud.style.top, "la" in noeud.dataset, montree.length];
    };
    Object.assign(panneau, { clientWidth: 370 });
    v.poser(noeud);
    v.choisir(null);
    aller("presentation", 435);
    await passer(3000);
    // La première venue paraît comme partout, sans être effacée.
    expect([monde.vu, "la" in noeud.dataset, montree.length]).toEqual(["Nilo", true, 0]);
    const grande = [noeud.style.left, noeud.style.top];
    const petite = aller("metier", 270);
    expect(petite.slice(2)).toEqual([true, 1]);
    expect(petite.slice(0, 2)).not.toEqual(grande);
    await passer(3000);
    expect(aller("outils", 270)).toEqual(petite);
    await passer(3000);
    expect(aller("presentation", 435)).toEqual([...grande, true, 2]);
    // Interrompue aussitôt : elle repart de sa nouvelle place.
    expect(aller("metier", 270)).toEqual([...petite.slice(0, 3), 3]);
    expect(montree).toEqual([false, false, false]);
  });

  it("sur un téléphone, carte graphique reprise en quittant la présentation : elle reste effacée le temps de la rouvrir, puis paraît", async () => {
    telephone = true;
    const { noeud, panneau } = toile();
    vi.stubGlobal("getComputedStyle", () => ({ opacity: "0" }));
    Object.assign(panneau, { clientWidth: 370, clientHeight: 435 });
    v.poser(noeud);
    v.choisir(null);
    v.entrer("presentation");
    await passer(3000);
    moteurs.Nilo.perdre();
    panneau.clientHeight = 270;
    monde.dessins = 0;
    v.entrer("metier");
    expect(["la" in noeud.dataset, monde.dessins]).toEqual([false, 0]);
    await passer(3000);
    expect(["la" in noeud.dataset, monde.vu, monde.cartes.size]).toEqual([true, "Nilo", 1]);
  });

  it("sur un ordinateur, la présentation a le cadrage des autres écrans : rien ne s'efface", async () => {
    const { noeud } = toile();
    const lu = vi.fn();
    vi.stubGlobal("getComputedStyle", lu);
    v.poser(noeud);
    v.choisir(null);
    v.entrer("presentation");
    await passer(3000);
    const ici = { ...noeud.style };
    v.entrer("metier");
    await passer(3000);
    expect(noeud.style).toEqual(ici);
    expect(lu).not.toHaveBeenCalled();
  });

  it("moins de mouvement demandé pendant le relais : la choisie est là tout de suite", async () => {
    await ouvrir();
    v.choisir("Kumo");
    while (monde.presence === 1) await passer(1);
    expect(monde.vu).toBe("Nilo");
    moins = true;
    ecoute.mouvement();
    expect([monde.vu, monde.presence]).toEqual(["Kumo", 1]);
  });

  it.each([[120, 0], [90, 0], [70, 0], [60, 0], [48, 0], [45, 0], [40, 0], [30, 0], [60, 0.15], [60, 0.3]])("à %d images par seconde, dont %d perdues, la choisie reste nette et vivante", async (hz, perd) => {
    ecran = { hz, perd };
    const { noeud } = await ouvrir();
    const large = noeud.width;
    await choisir("Kumo", 60_000);
    monde.dessins = 0;
    await passer(1000);
    expect(noeud.width).toBe(large);
    expect(monde.dessins).toBeGreaterThan(18);
  });

  it("un appareil trop lent dessine moins fin, puis s'arrête sur une image", async () => {
    const { noeud } = await ouvrir();
    const large = noeud.width;
    await choisir("Kumo", 3000);
    ecran = { hz: 18, perd: 0 };
    await passer(900);
    expect(noeud.width).toBeLessThan(large);
    await passer(5000);
    monde.dessins = 0;
    await passer(3000);
    expect([monde.vu, monde.dessins, noeud.width]).toEqual(["Kumo", 0, large]);
  });

  // Des suites au hasard, les mêmes à chaque fois. RELAIS=5000 en joue plus.
  it.each<[string, { pertes?: true; pannes?: true; calme?: true }]>([
    ["des choix, des écrans, des départs", {}],
    ["et des cartes graphiques reprises", { pertes: true }],
    ["et des pannes", { pertes: true, pannes: true }],
    ["avec moins de mouvement", { pertes: true, calme: true }],
  ])("%s : le dernier choix gagne, rien ne reste ouvert", async (_, o) => {
    const rates: string[] = [];
    for (let n = 1; n <= Number(process.env.RELAIS ?? 60); n++) {
      await neuf();
      let graine = n * 7919;
      const hasard = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
      moins = !!o.calme;
      for (const m of MASCOTTES) monde.atlas.set(m, 50 + hasard() * 500);
      let oter = v.poser(toile().noeud);
      let choix: Mascotte | null = null;
      let page: "clone" | "limites" = "clone";
      const suite: string[] = [];
      v.choisir(choix);
      v.entrer(page);
      await passer(hasard() * 2500);
      for (let i = 0; i < 8; i++) {
        const x = hasard();
        if (o.pertes && x < 0.2) {
          for (const c of [...monde.cartes] as Carte[]) if (hasard() < 0.6) moteurs[c.nom].perdre();
          if (hasard() < 0.4) monde.reprises = 1;
          suite.push("pertes");
        } else if (o.pannes && x < 0.35) {
          const m = MASCOTTES[Math.floor(hasard() * 8)];
          (m !== "Nilo" && hasard() < 0.5 ? monde.sansCode : monde.sansAtlas).add(m);
          suite.push(`panne ${m}`);
        } else if (x < 0.45) {
          page = page === "clone" ? "limites" : "clone";
          v.entrer(page);
          suite.push(page);
        } else if (x < 0.52) {
          oter();
          await passer(hasard() < 0.5 ? 0 : hasard() * 6000);
          oter = v.poser(toile().noeud);
          v.choisir(choix);
          v.entrer(page);
          suite.push("remontée");
        } else {
          choix = MASCOTTES[Math.floor(hasard() * 8)];
          v.choisir(choix);
          suite.push(choix);
        }
        const d = hasard() * (hasard() < 0.6 ? 150 : 900);
        await passer(d);
        suite.push(`${Math.round(d)} ms`);
      }
      // Le réseau revient ; l'écran d'après la redemande.
      monde.sansCode.clear();
      monde.sansAtlas.clear();
      monde.reprises = 0;
      await passer(4000);
      v.entrer(page === "clone" ? "limites" : "clone");
      await passer(8000);
      const fin = [monde.vu, monde.presence, monde.cartes.size <= (page === "clone" ? 1 : 2)];
      oter();
      await passer(12_000);
      if (`${fin}` !== `${[choix ?? "Nilo", 1, true]}` || monde.cartes.size) rates.push(`${n} : ${fin}, reste ${monde.cartes.size} ; ${suite.join(", ")}`);
    }
    expect(rates.slice(0, 3)).toEqual([]);
  });
});
