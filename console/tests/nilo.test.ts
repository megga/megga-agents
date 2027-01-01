import { afterEach, describe, expect, it, vi } from "vitest";
import { FICHES } from "@/components/nilo/mascottes";
import { type Bras, type Esprit, type Etat, type Jeu, type Moteur, type NomBras, type Pose } from "@/components/nilo/moteur.js";
import { cadrer, type Cote, detourne, gesteDe, type Gestes, type NomGeste, type NomScene, sceneDe, tenir, vers } from "@/components/nilo/scenes";

// Les scènes de chaque mascotte jouées par son vrai moteur, sans l'écran : elles tiennent dans le temps permis, finissent posées,
// et ne demandent à chaque bras que ce qui est dessiné pour lui. Une mascotte de plus dans FICHES passe par les mêmes essais ;
// il ne lui manque qu'une ligne dans BRAS_DE.

const SCENES: NomScene[] = ["compte", "accords", "code", "securite", "secret", "presentation", "metier", "outils", "clone", "avatar", "limites", "portrait", "construction", "essai"];
/** Avant le choix du clone, seul Nilo est là : l'inscription et la sécurité. */
const AVANT: NomScene[] = ["compte", "accords", "code", "securite", "secret"];
/** Après le choix du clone : elle y joue à sa façon. */
const SUITE: NomScene[] = ["avatar", "limites", "portrait", "construction", "essai"];
const GESTES: NomGeste[] = ["oui", "lit", "trouve", "desole", "etape"];
const COTES: Cote[] = ["droite", "dessous"];

/** Les poses de bras de chacune : des deux côtés, à gauche de l'écran, à droite. */
const BRAS_DE: Record<string, { deux: NomBras[]; G: NomBras[]; D: NomBras[] }> = {
  Nilo: { deux: ["long", "ventre", "paumes", "T"], G: ["coucou"], D: ["presente", "menton"] },
  Kumo: { deux: ["ouvert", "T", "long", "paumes", "paumesbas", "sousmenton", "serre"], G: ["coucou", "ouverte"], D: ["presente", "menton"] },
  Lumo: { deux: ["long", "T", "paumes", "leves", "croise", "hanches", "applaudit"], G: ["coucou"], D: ["presente", "menton", "doigt", "pouce", "coeur"] },
  Mimo: { deux: ["coeur", "long", "T", "paumes", "joues", "jointes", "conque", "tenues", "leves"], G: ["coucou", "oreille", "couvre"], D: ["presente", "menton", "porte"] },
  Ouma: { deux: ["long", "ouvert", "T", "paumes", "ventre", "gros"], G: ["coucou", "gratte", "voix", "reverence"], D: ["presente", "menton", "poing"] },
  Tilo: { deux: ["long", "paumes", "T", "joint", "dos", "leves"], G: ["presente", "menton", "hanche", "demi"], D: ["coucou", "balaie", "meche", "vague"] },
  Zephi: { deux: ["long", "paumes", "T", "leves", "hanches", "ballants", "nuque", "poings", "demi"], G: ["presente", "menton"], D: ["coucou", "approche"] },
  Brio: { deux: ["long", "mi", "T", "paumes", "ventre"], G: ["coucou", "frottehaut"], D: ["presente", "menton", "pouce", "poitrine", "salut", "poing", "frottebas"] },
};

const ouvrir = (m: Moteur, hasard = 0.5): Esprit => {
  const e = m.esprit({ eveil: false, hasard: () => hasard });
  passer(e, 1.5);
  return e;
};
function passer(e: Esprit, s: number): Etat {
  let p = e.avance(0);
  for (let a = 0; a < s; a += 1 / 60) p = e.avance(1 / 60);
  return p;
}
const poses = (jeu: Jeu) => jeu.flatMap(([, p]) => (p ? [p] : []));
const nom = (b?: Bras) => (typeof b === "string" || !b ? b : b[0]);

describe.each(Object.values(FICHES))("les scènes de $nom", (fiche) => {
  const siennes = fiche.nom === "Nilo" ? SCENES : SCENES.filter((n) => !AVANT.includes(n));
  const scene = (n: NomScene, cote: Cote) => sceneDe(n, cote, fiche.jeu);
  const gestes = (n: NomGeste, cote: Cote) => [0, 1].flatMap((rang) => gesteDe(n, cote, fiche.jeu, rang) ?? []);

  it.each(COTES)("tiennent en cinq secondes, le retour au calme compris (%s)", (cote) => {
    for (const n of siennes) {
      const s = scene(n, cote);
      // vivant.ts : 1,15 s pour se poser, 0,7 s de ralenti ; 0,3 s de plus si un clignement tombe à la fin.
      expect(s.duree + 2.15, n).toBeLessThanOrEqual(5);
      expect(s.jeu.every(([t], i) => t < s.duree && (i === 0 ? t === 0 : t > s.jeu[i - 1][0])), n).toBe(true);
      if (s.image !== undefined) expect(s.image, n).toBeLessThan(s.duree);
      // La posture se relâche avant la fin, et ne monte jamais la tête.
      const posture = s.corps ?? [];
      if (posture.length) expect(posture[posture.length - 1], n).toHaveLength(1);
      expect(posture.every(([t, p]) => t < s.duree && p !== "hausse"), n).toBe(true);
    }
    for (const g of GESTES.flatMap((n) => gestes(n, cote))) expect(g.duree + 2.15).toBeLessThanOrEqual(5);
  });

  it.each(COTES)("ne demandent à chaque bras que ses gestes à lui (%s)", (cote) => {
    const { deux, G, D } = BRAS_DE[fiche.nom];
    const toutes: Pose[] = [
      detourne(cote), fiche.depart, fiche.repos, ...poses(fiche.arrivee.jeu),
      ...siennes.flatMap((n) => [scene(n, cote).repos, ...poses(scene(n, cote).jeu)]),
      ...GESTES.flatMap((n) => gestes(n, cote)).flatMap((g) => [...poses(g.jeu), ...(g.repos ? [g.repos] : [])]),
    ];
    for (const p of toutes) {
      if (p.G) expect([...deux, ...G]).toContain(nom(p.G));
      if (p.D) expect([...deux, ...D]).toContain(nom(p.D));
    }
  });

  it("devant le prix et les conditions, personne n'approuve", () => {
    for (const cote of COTES) for (const n of ["essai", "accords"] as const) expect(poses(scene(n, cote).jeu).some((p) => p.oui || nom(p.D) === "pouce")).toBe(false);
  });

  it.each(COTES)("finissent posées : les yeux ouverts, sauf quand elle se détourne (%s)", async (cote) => {
    const moteur = await fiche.moteur();
    for (const n of siennes)
      for (const hasard of [0.1, 0.5, 0.9]) {
        const e = ouvrir(moteur, hasard);
        const s = scene(n, cote);
        if (s.duree) {
          e.jouer({ jeu: tenir(s.jeu), corps: s.corps, avant: 0 });
          passer(e, s.duree);
        }
        e.jouer({ jeu: tenir([[0, s.repos]]), avant: 0 });
        passer(e, 1.15);
        const avant = passer(e, 0.3);
        const apres = passer(e, 0.3);
        // Il ne reste que le souffle.
        expect(Math.abs(apres.lacet - avant.lacet), `${n} ${hasard}`).toBeLessThan(0.02);
        expect(Math.max(...apres.brasD.map((q, i) => Math.abs(q - avant.brasD[i]))), n).toBeLessThan(1.5);
        if (n === "secret") expect(apres.ouvG + apres.ouvD).toBeLessThan(0.05);
      }
  });

  it("l'image d'un écran, sans mouvement, a les yeux ouverts", async () => {
    const moteur = await fiche.moteur();
    for (const cote of COTES)
      for (const n of siennes.filter((x) => x !== "secret")) {
        const s = scene(n, cote);
        const e = ouvrir(moteur);
        e.jouer({ jeu: tenir(s.image ? s.jeu : [[0, s.repos]]), avant: 0 });
        const p = passer(e, s.image ?? 1.5);
        expect(Math.min(p.ouvG, p.ouvD), `${n} ${cote}`).toBeGreaterThan(0.9);
      }
  });
});

describe("la mascotte choisie mène la suite", () => {
  const autres = Object.values(FICHES).filter((f) => f.nom !== "Nilo");

  it("avec son propre jeu à chaque écran, jamais celui de Nilo ni d'une autre", () => {
    for (const cote of COTES)
      for (const n of SUITE) {
        const jeux = Object.values(FICHES).map((f) => JSON.stringify(sceneDe(n, cote, f.jeu).jeu));
        expect(new Set(jeux).size, `${n} ${cote}`).toBe(jeux.length);
      }
  });

  it("tient son geste de fin jusqu'au changement d'écran : 1,5 s à la construction, puis la réponse de la porte", () => {
    for (const cote of COTES) for (const f of Object.values(FICHES)) expect(gesteDe("trouve", cote, f.jeu)?.duree, f.nom).toBe(2);
  });

  it("donne le départ de chaque étape, en variant ; Nilo n'y répond pas encore", () => {
    for (const cote of COTES) {
      expect(gesteDe("etape", cote)).toBeNull();
      for (const f of autres) {
        const [un, deux, trois] = [0, 1, 2].map((rang) => gesteDe("etape", cote, f.jeu, rang));
        expect(un, f.nom).not.toBeNull();
        expect(deux, f.nom).not.toEqual(un);
        expect(trois, f.nom).toEqual(un);
      }
    }
  });
});

describe("la présentation du clone", () => {
  it("Nilo regarde la personne, sourit, cligne une fois, puis regarde sa bulle, sans un bras ni un pas de côté", () => {
    for (const cote of COTES) {
      const s = sceneDe("presentation", cote);
      const jeu = poses(s.jeu);
      expect(jeu.every((p) => p.rx === 0 && p.ry === 0 && (p.sourire ?? 0) > 0.5)).toBe(true);
      expect(jeu.filter((p) => p.cligne)).toHaveLength(1);
      expect([...jeu, s.repos].some((p) => p.G || p.D)).toBe(false);
      expect(s.repos).toMatchObject({ rx: vers(cote).rx, ry: vers(cote).ry });
      expect(s.pas ?? 0).toBe(0);
      expect(s.duree).toBeLessThanOrEqual(2.8);
    }
  });

  it("une autre, déjà choisie, s'y montre comme à « Vos outils »", () => {
    for (const f of Object.values(FICHES).filter((x) => x.nom !== "Nilo"))
      for (const cote of COTES) expect(sceneDe("presentation", cote, f.jeu), f.nom).toEqual(sceneDe("outils", cote, f.jeu));
  });

  /** Jusqu'où vont ses bras pendant sa scène, de son axe au bout de leur fourrure, en parts de la hauteur du cadre : la maille que
   * le moteur dessine (hors de son contrat, moteur.d.ts), avec le buste qui penche et le bassin qui glisse. */
  async function portee(f: (typeof FICHES)["Nilo"]) {
    const moteur = await f.moteur();
    const { maille } = moteur as unknown as { maille: { V: Float32Array; tisser(q: unknown, plus: unknown, cote: "G" | "D", poids: unknown, autre: number, p: unknown): void } };
    const s = sceneDe("presentation", "dessous", f.jeu);
    const e = ouvrir(moteur);
    let loin = 0;
    const jouer = (jeu: Jeu, duree: number) => {
      e.jouer({ jeu: tenir(jeu as Gestes["jeu"]), avant: 0 });
      for (let a = 0; a < duree; a += 1 / 60) {
        const p = e.avance(1 / 60) as Etat & Record<string, unknown>;
        for (const c of ["G", "D"] as const) {
          maille.tisser(p[`bras${c}`], p[`plus${c}`], c, p[`poids${c}`], 0, p);
          const V = c === "G" ? maille.V.subarray(0, maille.V.length / 2) : maille.V.subarray(maille.V.length / 2);
          for (let i = 0; i < V.length; i += 2) loin = Math.max(loin, V[i] - f.axe + Math.abs(Number(p.bassin ?? 0)) + 1500 * Math.abs(Number(p.torse ?? 0)));
        }
      }
    };
    jouer(s.jeu, s.duree);
    jouer([[0, s.repos]], 1.5);
    return (loin * f.taille) / f.hauteur;
  }

  it.each(Object.values(FICHES))("sur un téléphone, $nom tient dans la largeur, geste compris", async (f) => {
    const p = await portee(f);
    // Les bras sont bien mesurés : le corps seul en fait le quart au moins.
    expect(p).toBeGreaterThan(0.25);
    for (const l of [320, 359, 390, 430, 600, 768, 959])
      for (const h of [202, 270, 438, 735, 1000]) {
        const c = cadrer(l - 20, h, true, true);
        expect(c.cx - p * c.haut).toBeGreaterThan(0);
        expect(c.cx + p * c.haut).toBeLessThan(l - 20);
      }
  });
});

describe("le cadre de Nilo", () => {
  it("est celui choisi à 1440 × 900 : 860 points de haut, coupé par le bas, au plus près de la carte", () => {
    const c = cadrer(1400, 860, false);
    expect(c.haut).toBeCloseTo(860, -0.5);
    expect(c.cx + 20).toBeCloseTo(440, -0.5);
    expect(c.bas + 20).toBeCloseTo(1071, -0.5);
  });
  it("ne passe jamais sous la carte et reste coupé par le bas, à toute taille", () => {
    for (const l of [960, 1024, 1280, 1366, 1440, 1536, 1920, 2560])
      for (const h of [600, 768, 900, 1080, 1440]) {
        const c = cadrer(l - 40, h - 40, false);
        expect(c.haut).toBeGreaterThan(250);
        expect(c.cx + 0.488 * c.haut).toBeLessThanOrEqual(l - 40 - 560 + 0.001);
        expect(c.bas).toBeGreaterThan(h - 40);
        // La tête et ses antennes tiennent dans le panneau.
        expect(c.bas - c.haut).toBeGreaterThan(0);
      }
  });
  it("tient dans la bande d'un téléphone : sous le titre, ou à côté", () => {
    for (const l of [320, 360, 390, 430, 600, 700, 768, 844, 959]) {
      const c = cadrer(l - 20, 270, true);
      expect(c.cote).toBe("dessous");
      expect(c.cx + 0.5 * c.haut).toBeLessThanOrEqual(l - 20);
      // Le titre : des lignes de 34,5 px à 62 px du haut, trois à 320 px, deux ensuite ; sur une seule, large de 594 px au plus.
      const sous = c.bas - c.haut >= 62 + 34.5 * (l < 360 ? 3 : 2) + 8;
      const aCote = c.cx - 0.3 * c.haut > 594 && c.bas - c.haut > 0;
      expect(sous || aCote).toBe(true);
    }
    expect(cadrer(370, 270, true)).toEqual({ cx: 370 - 0.58 * 162, bas: 270 + 0.2 * 162, haut: 162, cote: "dessous" });
  });
  it("à la présentation, sur un téléphone, est au milieu, sous le titre d'une ligne, et grandit avec le dégradé", () => {
    for (const l of [320, 359, 390, 430, 600, 768, 959])
      for (const h of [202, 270, 438, 735, 1000]) {
        const c = cadrer(l - 20, h, true, true);
        expect(c.cote).toBe("dessous");
        expect(c.cx).toBe((l - 20) / 2);
        expect(c.bas).toBeGreaterThan(h);
        // Le titre finit à 62 + 34,5 px du haut.
        expect(c.bas - c.haut).toBeGreaterThan(62 + 34.5);
        expect(cadrer(l - 20, h + 40, true, true).haut).toBeGreaterThanOrEqual(c.haut);
      }
    // L'écran validé, 390 × 797.
    expect(cadrer(370, 438, true, true).haut).toBeCloseTo(377.4, 1);
    expect(cadrer(1400, 860, false, true)).toEqual(cadrer(1400, 860, false));
  });
});

describe("la carte graphique", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Ce que Nilo fait d'une carte de ce nom : ses programmes lancés, la carte rendue. */
  async function essayer(nom: string, cache: boolean) {
    const vu = { programmes: 0, rendue: 0, images: 0 };
    const carte: Record<string, unknown> = {
      RENDERER: 1,
      getParameter: (p: number) => (p === 1 && cache ? "WebKit WebGL" : nom),
      getExtension: (e: string) => (e === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 2 } : e === "WEBGL_lose_context" ? { loseContext: () => vu.rendue++ } : null),
      createProgram: () => ++vu.programmes,
      isContextLost: () => true,
    };
    const g = new Proxy(carte, { get: (o, k) => (k in o ? o[k as string] : () => null) });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => g }) });
    vi.stubGlobal("fetch", async () => new Response("atlas"));
    vi.stubGlobal("createImageBitmap", async () => (vu.images++, { close: () => vu.images-- }));
    const moteur = await FICHES.Nilo!.moteur();
    await moteur.charger("atlas");
    // La carte imitée est perdue dès l'ouverture : seuls comptent les programmes lancés.
    await moteur.preparer().catch(() => {});
    return vu;
  }

  it.each([
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)", true],
    ["ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)", true],
    ["llvmpipe (LLVM 15.0.7, 256 bits)", false],
  ])("imitée par le processeur, elle est rendue sans rien compiler : l'image fixe (%s)", async (nom, cache) => {
    expect(await essayer(nom, cache)).toEqual({ programmes: 0, rendue: 1, images: 0 });
  });

  it.each([
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)", true],
    ["ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", true],
    ["Apple GPU", true],
    ["Mali-G78, or similar", false],
  ])("vraie, elle lance ses programmes (%s)", async (nom, cache) => {
    const vu = await essayer(nom, cache);
    expect(vu.programmes).toBeGreaterThan(1);
    expect(vu.images).toBe(0);
  });

  /** Une vraie carte, dont les programmes se compilent en deux tours ; ce qui y reste ouvert. */
  function carte({ perdueA = Infinity, posee = undefined as ((rang: number) => void) | undefined } = {}) {
    const vu = { textures: 0, posees: 0, contextes: 0, images: 0, tours: 0 };
    const g = new Proxy<Record<string, unknown>>(
      {
        RENDERER: 1,
        LINK_STATUS: 2,
        COMPLETION_STATUS_KHR: 3,
        getParameter: () => "Apple GPU",
        getExtension: (e: string) => (e === "WEBGL_lose_context" ? { loseContext: () => vu.contextes-- } : e === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR: 3 } : null),
        createProgram: () => ({}),
        getProgramParameter: (_: unknown, quoi: number) => quoi !== 3 || ++vu.tours > 8,
        createTexture: () => (vu.textures++, vu.posees++, posee?.(vu.posees), {}),
        deleteTexture: () => vu.textures--,
        isContextLost: () => vu.posees >= perdueA,
      },
      { get: (o, k) => (k in o ? o[k as string] : () => null) },
    );
    const feuille = new Proxy<Record<string, unknown>>(
      { getImageData: (_x: number, _y: number, l: number, h: number) => ({ data: new Uint8ClampedArray(l * h * 4) }) },
      { get: (o, k) => (k in o ? o[k as string] : () => null) },
    );
    vi.stubGlobal("document", { createElement: () => ({ addEventListener: () => {}, getContext: (t: string) => (t === "webgl2" ? (vu.contextes++, g) : feuille) }) });
    vi.stubGlobal("fetch", async (_: string, { signal }: { signal: AbortSignal }) => {
      await new Promise((ok) => setTimeout(ok, 2));
      signal.throwIfAborted();
      return new Response("atlas");
    });
    vi.stubGlobal("createImageBitmap", async () => (vu.images++, { close: () => vu.images-- }));
    return vu;
  }

  it("fermée, elle rend ses textures et son contexte ; prête, l'image ouverte est déjà rendue", async () => {
    const moteur = await FICHES.Nilo!.moteur();
    const vu = carte();
    await moteur.charger("atlas");
    expect(moteur.ouvert()).toBe(false);
    expect(await moteur.preparer()).toBe(true);
    expect(moteur.ouvert()).toBe(true);
    expect(vu.textures).toBeGreaterThan(7);
    expect(vu.images).toBe(0);
    moteur.fermer();
    expect(moteur.ouvert()).toBe(false);
    expect([vu.textures, vu.contextes]).toEqual([0, 0]);
  });

  it("fermée en chemin, à chaque texture, elle s'arrête là et rend tout ; elle peut revenir ensuite", async () => {
    const moteur = await FICHES.Nilo!.moteur();
    for (let n = 0; n < 9; n++) {
      const vu = carte({ posee: (rang) => rang === n && moteur.fermer() });
      await moteur.charger("atlas");
      const ouverture = moteur.preparer();
      if (!n) moteur.fermer();
      expect(await ouverture).toBe(false);
      expect(vu).toMatchObject({ textures: 0, contextes: 0, images: 0 });
      expect(vu.posees).toBeLessThan(n + 3);
    }
    carte();
    await moteur.charger("atlas");
    expect(await moteur.preparer()).toBe(true);
    moteur.fermer();
  });

  it("fermée pendant que son image arrive, elle ne l'attend pas", async () => {
    const moteur = await FICHES.Nilo!.moteur();
    const vu = carte();
    const image = moteur.charger("atlas");
    moteur.fermer();
    await expect(image).rejects.toThrow();
    expect(vu.images).toBe(0);
    expect(await moteur.preparer()).toBe(false);
  });

  it("reprise par le navigateur pendant l'ouverture, elle le dit et rend tout", async () => {
    const moteur = await FICHES.Nilo!.moteur();
    const vu = carte({ perdueA: 4 });
    await moteur.charger("atlas");
    await expect(moteur.preparer()).rejects.toThrow("reprise");
    expect(moteur.ouvert()).toBe(false);
    expect([vu.textures, vu.contextes, vu.images]).toEqual([0, 0, 0]);
  });
});
