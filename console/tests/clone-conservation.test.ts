import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lire, POST as poser } from "@/app/api/clone/conservation/route";
import { ReglagesConfidentialite } from "@/app/clone/(logiciel)/reglages/confidentialite";
import { suiteConservation } from "@/app/clone/(logiciel)/reglages/conservation";
import { ContenuReglages } from "@/app/clone/(logiciel)/reglages/contenu";
import { oublierSessions } from "@/lib/clone";
import { type Conservation, CONSERVATIONS, estConservation } from "@/lib/clone-conservation";
import { TC } from "@/lib/textes-clone";

// « Garder vos conversations » (Réglages, Confidentialité) : la route du titulaire, la ligne telle que la page la lit et la
// rend, et les envois d'un choix au clic. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));
vi.mock("@/lib/clone-garde", async (original) => ({
  ...(await original<typeof import("@/lib/clone-garde")>()),
  gardeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Ondine", lien: { titulaire: "t_essai", zone: "europe" }, deuxFacteurs: false }),
}));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => ({ un: async () => undefined }) }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), facteursDe: async () => ({ cle: false, code: true }) }));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown, muette: false };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  porte.muette = false;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      if (u.pathname !== "/reglages/conversations") return Response.json({ erreur: "inconnu" }, { status: 404 });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      if (porte.muette) return new Promise<Response>(() => {});
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ADRESSE = "https://app.megga.ai/api/clone/conservation";
const lecture = () => lire(new Request(ADRESSE));
const ecriture = (corps: unknown, origine = "https://app.megga.ai") =>
  poser(new Request(ADRESSE, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) }));

describe("les durées de garde", () => {
  it("30 jours, 1 an ou toujours, rien d'autre", () => {
    for (const v of ["30_jours", "1_an", "toujours"]) expect(estConservation(v)).toBe(true);
    for (const v of ["", "1 an", "Toujours", "90_jours", null, undefined, 30, ["1_an"], { garde: "1_an" }]) expect(estConservation(v)).toBe(false);
  });
});

describe("api/clone/conservation", () => {
  it("un choix connu part au clone, par la session du titulaire ; la route rend la valeur que la porte garde", async () => {
    porte.reponse = { garde: "30_jours" };
    const r = await ecriture({ garde: "30_jours" });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ garde: "30_jours" });
    expect(porte.appels).toEqual([{ methode: "PUT", chemin: "/reglages/conversations", corps: { garde: "30_jours" } }]);
  });

  it("une valeur inconnue : 400, rien ne part", async () => {
    for (const garde of ["1 an", "", "TOUJOURS", null, 30, ["1_an"]]) {
      const r = await ecriture({ garde });
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ erreur: TC.erreurChamps });
    }
    expect((await ecriture("1_an")).status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("sans titulaire : 401 ; d'une autre origine : 403 ; rien ne part", async () => {
    expect((await ecriture({ garde: "1_an" }, "https://ailleurs.example")).status).toBe(403);
    etat.titulaire = null;
    expect((await ecriture({ garde: "1_an" })).status).toBe(401);
    expect((await lecture()).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("la lecture rend ce que la porte garde", async () => {
    for (const garde of CONSERVATIONS) {
      porte.reponse = { garde };
      const r = await lecture();
      expect([r.status, await r.json()]).toEqual([200, { garde }]);
    }
    expect(porte.appels[0]).toMatchObject({ methode: "GET", chemin: "/reglages/conversations" });
  });

  it("une panne, une porte d'avant ce réglage (404), une réponse illisible : 503, jamais une valeur de repli", async () => {
    for (const statut of [503, 404]) {
      porte.statut = statut;
      for (const r of [await lecture(), await ecriture({ garde: "1_an" })]) {
        expect(r.status).toBe(503);
        expect(await r.json()).toEqual({ erreur: TC.erreurGenerale });
      }
    }
    porte.statut = 200;
    for (const reponse of [{}, { garde: "90_jours" }, { garde: null }]) {
      porte.reponse = reponse;
      expect((await lecture()).status).toBe(503);
      expect((await ecriture({ garde: "1_an" })).status).toBe(503);
    }
    porte.statut = 400;
    expect((await ecriture({ garde: "1_an" })).status).toBe(400);
  });
});

describe("la ligne dans Confidentialité", () => {
  type Bento = ReactElement<{ children: ReactElement<{ garde: Conservation | null }> }>;
  const lueParLaPage = async () => ((await ContenuReglages({ chemin: ["confidentialite"], recherche: {}, pleinePage: true })) as Bento).props.children.props.garde;
  const rendre = (garde: Conservation | null) => renderToStaticMarkup(createElement(ReglagesConfidentialite, { facteurs: { cle: false, code: true }, garde }));

  it("la page lit la durée gardée avant de s'afficher", async () => {
    porte.reponse = { garde: "toujours" };
    expect(await lueParLaPage()).toBe("toujours");
  });

  it("inconnue (une panne, un 404, une réponse illisible) : la page ne la devine pas", async () => {
    porte.reponse = { garde: "1_an" };
    for (const statut of [404, 503]) {
      porte.statut = statut;
      expect(await lueParLaPage()).toBeNull();
    }
    porte.statut = 200;
    porte.reponse = { garde: "90_jours" };
    expect(await lueParLaPage()).toBeNull();
  });

  it("une porte muette ne retient pas la page", async () => {
    vi.useFakeTimers();
    try {
      porte.muette = true;
      const page = lueParLaPage();
      await vi.advanceTimersByTimeAsync(3_600);
      expect(await page).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("au-dessus de « Toutes vos données », aux mots de la toile, un groupe nommé et un seul arrêt de tabulation", () => {
    const html = rendre("1_an");
    const places = ["Garder vos conversations", "30 jours", "1 an", "Toujours", "Toutes vos données", "Supprimer le compte"].map((t) => html.indexOf(`>${t}<`));
    expect(places.every((p) => p > 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(html).toContain('role="radiogroup" aria-label="Garder vos conversations"');
    const choix = [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map(([b]) => [/aria-checked="(\w+)"/.exec(b)?.[1], /tabindex="(-?\d)"/i.exec(b)?.[1]]);
    expect(choix).toEqual([["false", "-1"], ["true", "0"], ["false", "-1"]]);
  });

  it("une durée inconnue : la ligne n'est pas là, les deux autres restent", () => {
    const html = rendre(null);
    expect(html).not.toContain("Garder vos conversations");
    expect(html).not.toContain("radiogroup");
    expect(html).toContain("Toutes vos données");
    expect(html).toContain("Supprimer le compte");
  });
});

describe("un choix au clic", () => {
  /** Ce que la porte garde ; et ce que chaque envoi attend avant de répondre (lâché par l'essai). */
  let gardee: Conservation;
  let enPanne: boolean;
  let lectureEnPanne: boolean;
  const envois: unknown[] = [];
  const attentes: (() => void)[] = [];
  const montrees: [Conservation, boolean][] = [];
  const montrer = (garde: Conservation, echec: boolean) => void montrees.push([garde, echec]);
  /** Laisser passer les suites en attente. */
  const souffler = () => new Promise((ok) => setTimeout(ok, 0));

  beforeEach(() => {
    gardee = "1_an";
    enPanne = false;
    lectureEnPanne = false;
    envois.length = 0;
    attentes.length = 0;
    montrees.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        expect(url).toBe("/api/clone/conservation");
        if (init.method !== "POST") {
          envois.push("lecture");
          return lectureEnPanne ? Response.json({}, { status: 503 }) : Response.json({ garde: gardee });
        }
        const { garde } = JSON.parse(String(init.body)) as { garde: Conservation };
        envois.push(garde);
        await new Promise<void>((ok) => attentes.push(ok));
        if (enPanne) throw new Error("hors ligne");
        gardee = garde;
        return Response.json({ garde });
      }),
    );
  });

  it("part aussitôt, et montre ce que la porte garde", async () => {
    suiteConservation("1_an", montrer).poser("toujours");
    expect(envois).toEqual(["toujours"]);
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toEqual([["toujours", false]]));
    expect(gardee).toBe("toujours");
  });

  it("deux clics rapides : un seul envoi à la fois, le dernier gagne, et le premier ne se montre jamais", async () => {
    const suite = suiteConservation("1_an", montrer);
    suite.poser("30_jours");
    suite.poser("toujours");
    expect(envois).toEqual(["30_jours"]);
    attentes.shift()!();
    await vi.waitFor(() => expect(envois).toEqual(["30_jours", "toujours"]));
    expect(montrees).toEqual([]);
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toEqual([["toujours", false]]));
    expect(gardee).toBe("toujours");
  });

  it("une rafale : seul le dernier choix part à la suite de l'envoi en route", async () => {
    const suite = suiteConservation("1_an", montrer);
    suite.poser("30_jours");
    suite.poser("toujours");
    suite.poser("30_jours");
    suite.poser("1_an");
    attentes.shift()!();
    await vi.waitFor(() => expect(envois).toEqual(["30_jours", "1_an"]));
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toEqual([["1_an", false]]));
  });

  it("un échec ramène à la valeur que la porte garde, relue", async () => {
    enPanne = true;
    // Un autre appareil l'a changée depuis : la relecture le dit.
    gardee = "toujours";
    suiteConservation("1_an", montrer).poser("30_jours");
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toEqual([["toujours", true]]));
    expect(envois).toEqual(["30_jours", "lecture"]);
  });

  it("un échec et une relecture en panne : la dernière valeur que la porte a dite", async () => {
    const suite = suiteConservation("1_an", montrer);
    suite.poser("toujours");
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toHaveLength(1));
    enPanne = true;
    lectureEnPanne = true;
    suite.poser("30_jours");
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees.at(-1)).toEqual(["toujours", true]));
  });

  it("le premier choix refusé, le second gardé : aucun retour en arrière entre les deux", async () => {
    const suite = suiteConservation("1_an", montrer);
    suite.poser("30_jours");
    suite.poser("toujours");
    enPanne = true;
    attentes.shift()!();
    await vi.waitFor(() => expect(envois).toHaveLength(2));
    enPanne = false;
    attentes.shift()!();
    await vi.waitFor(() => expect(montrees).toEqual([["toujours", false]]));
    await souffler();
    expect(envois).toEqual(["30_jours", "toujours"]);
  });
});
