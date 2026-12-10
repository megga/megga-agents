import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireTheme, POST as poserTheme } from "@/app/api/clone/theme/route";
import { oublierSessions, themeCourrielDuCompte, themeCourrielDuTitulaire } from "@/lib/clone";
import { estTheme } from "@/lib/clone-theme";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";

// Le thème du logiciel, gardé au compte (dans le clone) pour que les e-mails le suivent : la route du titulaire, la lecture
// pour les e-mails de la console, et ce que le logiciel envoie. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = {
  appels: [] as { methode: string; chemin: string; corps?: unknown; signal?: AbortSignal | null }[],
  statut: 200,
  reponse: {} as unknown,
};

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined, signal: init.signal });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ecrit = (corps: unknown, origine = "https://app.megga.ai") =>
  new Request("https://app.megga.ai/api/clone/theme", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("les valeurs du thème", () => {
  it("clair, sombre ou systeme, rien d'autre", () => {
    for (const v of ["clair", "sombre", "systeme"]) expect(estTheme(v)).toBe(true);
    for (const v of ["", "Sombre", "dark", "sombre ", null, undefined, 0, ["clair"], { theme: "clair" }]) expect(estTheme(v)).toBe(false);
  });
});

describe("api/clone/theme", () => {
  it("un thème connu part au clone, par la session du titulaire", async () => {
    porte.reponse = { theme: "sombre" };
    const r = await poserTheme(ecrit({ theme: "sombre" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ theme: "sombre" });
    expect(porte.appels).toEqual([expect.objectContaining({ methode: "PUT", chemin: "/reglages/theme", corps: { theme: "sombre" } })]);
  });

  it("une valeur inconnue : 400, rien ne part", async () => {
    for (const theme of ["dark", "", "SOMBRE", null, 3, ["clair"]]) {
      const r = await poserTheme(ecrit({ theme }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ erreur: TC.erreurChamps });
    }
    expect((await poserTheme(ecrit("sombre"))).status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("sans titulaire : 401 ; d'une autre origine : 403 ; rien ne part", async () => {
    expect((await poserTheme(ecrit({ theme: "sombre" }, "https://ailleurs.example"))).status).toBe(403);
    etat.titulaire = null;
    expect((await poserTheme(ecrit({ theme: "sombre" }))).status).toBe(401);
    expect((await lireTheme(new Request("https://app.megga.ai/api/clone/theme"))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("une panne du clone : 503 ; un refus de valeur du clone : 400", async () => {
    porte.statut = 503;
    expect((await poserTheme(ecrit({ theme: "clair" }))).status).toBe(503);
    expect((await lireTheme(new Request("https://app.megga.ai/api/clone/theme"))).status).toBe(503);
    porte.statut = 400;
    expect((await poserTheme(ecrit({ theme: "clair" }))).status).toBe(400);
  });

  it("la lecture rend le thème du compte, clair s'il est illisible", async () => {
    porte.reponse = { theme: "systeme" };
    expect(await (await lireTheme(new Request("https://app.megga.ai/api/clone/theme"))).json()).toEqual({ theme: "systeme" });
    porte.reponse = { theme: "graphite" };
    expect(await (await lireTheme(new Request("https://app.megga.ai/api/clone/theme"))).json()).toEqual({ theme: "clair" });
    expect(porte.appels.at(-1)).toMatchObject({ methode: "GET", chemin: "/reglages/theme" });
  });
});

describe("le thème des e-mails de la console", () => {
  it("lu à la porte par la console seule, borné dans le temps", async () => {
    porte.reponse = { theme: "sombre" };
    expect(await themeCourrielDuTitulaire("t_essai")).toBe("sombre");
    expect(porte.appels).toEqual([expect.objectContaining({ methode: "POST", chemin: "/interne/theme", corps: { titulaire: "t_essai" } })]);
    expect(porte.appels[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("systeme passe tel quel ; clair sur tout le reste : une valeur inconnue, une panne, un refus, une porte non branchée", async () => {
    porte.reponse = { theme: "systeme" };
    expect(await themeCourrielDuTitulaire("t_essai")).toBe("systeme");
    for (const reponse of [{ theme: "clair" }, { theme: "graphite" }, {}]) {
      porte.reponse = reponse;
      expect(await themeCourrielDuTitulaire("t_essai")).toBe("clair");
    }
    for (const statut of [404, 401, 503]) {
      porte.statut = statut;
      porte.reponse = { theme: "sombre" };
      expect(await themeCourrielDuTitulaire("t_essai")).toBe("clair");
    }
    vi.mocked(fetch).mockRejectedValueOnce(new Error("délai dépassé"));
    expect(await themeCourrielDuTitulaire("t_essai")).toBe("clair");
    vi.stubEnv("CLONE_URL", "");
    porte.appels.length = 0;
    expect(await themeCourrielDuTitulaire("t_essai")).toBe("clair");
    expect(porte.appels).toEqual([]);
  });

  it("un compte sans clone (le code de l'inscription) : clair, sans appeler la porte", async () => {
    porte.reponse = { theme: "sombre" };
    const sans = { un: async () => undefined } as unknown as Base;
    expect(await themeCourrielDuCompte(sans, "u1")).toBe("clair");
    const enPanne = { un: async () => Promise.reject(new Error("base")) } as unknown as Base;
    expect(await themeCourrielDuCompte(enPanne, "u1")).toBe("clair");
    expect(porte.appels).toEqual([]);
    const avec = { un: async () => ({ titulaire: "t_lie", zone: "europe" }) } as unknown as Base;
    expect(await themeCourrielDuCompte(avec, "u1")).toBe("sombre");
    expect(porte.appels).toEqual([expect.objectContaining({ chemin: "/interne/theme", corps: { titulaire: "t_lie" } })]);
  });
});

describe("le logiciel dit le thème au compte", () => {
  const stockage = new Map<string, string>();
  const envois: { methode: string; corps?: unknown }[] = [];
  let compte: unknown = "clair";
  let enPanne = false;
  /** Une requête qui ne revient jamais : ce que la file doit savoir dépasser. */
  let bloque = false;
  /** Le thème dont le POST traîne : le compte prend sa valeur à l'arrivée, donc l'ordre d'arrivée compte. */
  let lentPour: string | null = null;
  // Les préférences gardent leurs choix en mémoire de la page : un module neuf à chaque essai, comme une page rouverte.
  let changerTheme: (t: "clair" | "sombre" | "systeme") => void;
  let reprendreThemeAuCompte: (utilisateur: string) => Promise<void>;

  beforeEach(async () => {
    vi.resetModules();
    ({ changerTheme, reprendreThemeAuCompte } = await import("@/components/clone/preferences"));
    stockage.clear();
    envois.length = 0;
    compte = "clair";
    enPanne = false;
    bloque = false;
    lentPour = null;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => stockage.get(k) ?? null,
      setItem: (k: string, v: string) => void stockage.set(k, v),
      removeItem: (k: string) => void stockage.delete(k),
    });
    vi.stubGlobal("document", { documentElement: { setAttribute: vi.fn() } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        expect(url).toBe("/api/clone/theme");
        const methode = init.method ?? "GET";
        envois.push({ methode, corps: init.body ? JSON.parse(String(init.body)) : undefined });
        if (enPanne) throw new Error("hors ligne");
        if (bloque) return new Promise<Response>(() => {});
        if (methode === "POST") {
          const pose = (JSON.parse(String(init.body)) as { theme: unknown }).theme;
          if (pose === lentPour) await new Promise((ok) => setTimeout(ok, 50));
          compte = pose;
        }
        return Response.json({ theme: compte });
      }),
    );
  });

  it("changer de thème l'envoie au compte, et une panne ne casse rien", async () => {
    changerTheme("sombre");
    await vi.waitFor(() => expect(envois).toEqual([{ methode: "POST", corps: { theme: "sombre" } }]));
    expect(stockage.get("clone-theme")).toBe("sombre");
    enPanne = true;
    expect(() => changerTheme("systeme")).not.toThrow();
    await vi.waitFor(() => expect(envois).toHaveLength(2));
    expect(stockage.get("clone-theme")).toBe("systeme");
  });

  it("une requête qui ne revient jamais : la bascule suivante part quand même, le délai écoulé", async () => {
    vi.useFakeTimers();
    try {
      bloque = true;
      changerTheme("sombre");
      await vi.advanceTimersByTimeAsync(0);
      expect(envois).toHaveLength(1);
      bloque = false;
      changerTheme("clair");
      // La file attend la première, mais pas plus que son délai.
      await vi.advanceTimersByTimeAsync(19_000);
      expect(envois).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(envois).toHaveLength(2);
      expect(envois[1]).toEqual({ methode: "POST", corps: { theme: "clair" } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("une bascule dans cet onglet fait taire la reprise d'ouverture", async () => {
    stockage.set("clone-theme", "sombre");
    changerTheme("clair");
    await vi.waitFor(() => expect(envois).toHaveLength(1));
    await reprendreThemeAuCompte("u1");
    // Ni GET ni POST : elle n'a rien à demander ni à dire.
    expect(envois).toEqual([{ methode: "POST", corps: { theme: "clair" } }]);
  });

  it("une bascule pendant l'envoi de la reprise : le compte finit sur le thème basculé, jamais sur le périmé", async () => {
    // Les deux chemins traversent la file : la reprise poste d'abord, lentement, et la bascule arrive pendant cet envoi.
    // Sans file commune, le POST périmé rendrait la main en dernier et le compte garderait « sombre ».
    stockage.set("clone-theme", "sombre");
    lentPour = "sombre";
    const reprise = reprendreThemeAuCompte("u1");
    // Le temps que le GET passe et que le POST de la reprise soit parti.
    await new Promise((ok) => setTimeout(ok, 5));
    changerTheme("clair");
    await reprise;
    await vi.waitFor(() => expect(compte).toBe("clair"), { timeout: 2000 });
    const poses = envois.filter((e) => e.methode === "POST").map((e) => (e.corps as { theme: string }).theme);
    expect(poses.at(-1)).toBe("clair");
  });

  it("à l'ouverture, le thème de l'appareil passe au compte une fois s'il en diffère", async () => {
    stockage.set("clone-theme", "sombre");
    await reprendreThemeAuCompte("u1");
    expect(envois).toEqual([{ methode: "GET", corps: undefined }, { methode: "POST", corps: { theme: "sombre" } }]);
    expect(compte).toBe("sombre");
    // Une fois : la prochaine ouverture ne demande plus rien.
    await reprendreThemeAuCompte("u1");
    expect(envois).toHaveLength(2);
    // Un autre compte sur le même appareil : sa propre reprise.
    compte = "clair";
    await reprendreThemeAuCompte("u2");
    expect(envois).toHaveLength(4);
    expect(compte).toBe("sombre");
  });

  it("le même thème des deux côtés, ou rien de choisi sur l'appareil : rien n'est envoyé", async () => {
    stockage.set("clone-theme", "clair");
    await reprendreThemeAuCompte("u1");
    expect(envois).toEqual([{ methode: "GET", corps: undefined }]);
    stockage.clear();
    envois.length = 0;
    compte = "sombre";
    await reprendreThemeAuCompte("u1");
    expect(envois).toEqual([]);
    expect(compte).toBe("sombre");
  });

  it("une panne : rien n'est marqué, la reprise se refait à la prochaine ouverture", async () => {
    stockage.set("clone-theme", "sombre");
    enPanne = true;
    await expect(reprendreThemeAuCompte("u1")).resolves.toBeUndefined();
    expect(stockage.has("clone-theme-compte")).toBe(false);
    enPanne = false;
    await reprendreThemeAuCompte("u1");
    expect(compte).toBe("sombre");
    expect(stockage.get("clone-theme-compte")).toBe("u1");
  });
});
