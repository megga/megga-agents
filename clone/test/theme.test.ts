// Le thème des e-mails (titulaire/theme.ts) : choisi dans l'app, gardé dans l'instance, lu par les envois.

import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Magasin } from "../src/titulaire/magasin";
import { estTheme, poserTheme, theme, themeCourriel } from "../src/titulaire/theme";

const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const URL_PORTE = "https://clone.megga.ai";

const interne = (chemin: string, c: unknown, jeton: string | null = JETON) =>
  SELF.fetch(`${URL_PORTE}${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(c),
  });

const naitre = async (courriel: string) =>
  ((await (await interne("/interne/titulaires", { courriel, prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } })).json()) as { titulaire: string }).titulaire;
const session = async (titulaire: string) => ((await (await interne("/interne/session", { titulaire })).json()) as { jeton: string }).jeton;
const lire = (jeton: string) => SELF.fetch(`${URL_PORTE}/reglages/theme`, { headers: { authorization: `Bearer ${jeton}` } });
const poser = (jeton: string | null, t: unknown) =>
  SELF.fetch(`${URL_PORTE}/reglages/theme`, {
    method: "PUT",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify({ theme: t }),
  });
const pourCourriel = async (titulaire: string) => ((await (await interne("/interne/theme", { titulaire })).json()) as { theme: string }).theme;

/** Un magasin réduit à ses réglages, pour les fonctions pures du thème. */
function magasin(reglages: Record<string, string> = {}): Magasin {
  return { brut: (c: string) => reglages[c] ?? null, poser: (c: string, v: string) => void (reglages[c] = v) } as unknown as Magasin;
}

describe("le thème, dans l'instance", () => {
  it("clair par défaut ; sombre et systeme partent tels quels (systeme suit l'appareil)", () => {
    expect(theme(magasin())).toBe("clair");
    expect(themeCourriel(magasin())).toBe("clair");
    expect(themeCourriel(magasin({ theme: "clair" }))).toBe("clair");
    expect(themeCourriel(magasin({ theme: "systeme" }))).toBe("systeme");
    expect(themeCourriel(magasin({ theme: "sombre" }))).toBe("sombre");
    // Une valeur gardée inconnue (jamais posée par poserTheme) vaut le défaut.
    expect(theme(magasin({ theme: "graphite" }))).toBe("clair");
  });

  it("toute autre valeur est refusée, et rien n'est posé", () => {
    for (const v of ["", "Sombre", "dark", " sombre", "systeme ", null, undefined, 1, true, ["sombre"], { theme: "sombre" }]) {
      const r: Record<string, string> = {};
      expect(estTheme(v)).toBe(false);
      expect(() => poserTheme(magasin(r), v)).toThrow();
      expect(r).toEqual({});
    }
    const r: Record<string, string> = {};
    expect(poserTheme(magasin(r), "sombre")).toBe("sombre");
    expect(r).toEqual({ theme: "sombre" });
  });
});

describe("le thème, par la porte", () => {
  it("le titulaire le lit et le change par sa session ; la console le lit pour ses e-mails", async () => {
    const titulaire = await naitre("theme@exemple.fr");
    const jeton = await session(titulaire);
    expect(await (await lire(jeton)).json()).toEqual({ theme: "clair" });
    expect(await pourCourriel(titulaire)).toBe("clair");

    const r = await poser(jeton, "sombre");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ theme: "sombre" });
    expect(await pourCourriel(titulaire)).toBe("sombre");

    expect(await (await poser(jeton, "systeme")).json()).toEqual({ theme: "systeme" });
    expect(await (await lire(jeton)).json()).toEqual({ theme: "systeme" });
    expect(await pourCourriel(titulaire)).toBe("systeme");

    // Le thème part dans l'export, avec les autres réglages.
    const exp = (await (await SELF.fetch(`${URL_PORTE}/export`, { headers: { authorization: `Bearer ${jeton}` } })).json()) as { reglages: { theme: string } };
    expect(exp.reglages.theme).toBe("systeme");
  });

  it("une valeur inconnue ou sans session : refusée, et rien ne change", async () => {
    const titulaire = await naitre("theme-refus@exemple.fr");
    const jeton = await session(titulaire);
    await poser(jeton, "sombre");
    for (const v of ["dark", "", "SOMBRE", null, 3, ["clair"]]) expect((await poser(jeton, v)).status).toBe(400);
    for (const j of [null, "mauvais"]) expect((await poser(j, "clair")).status).toBe(401);
    expect(await pourCourriel(titulaire)).toBe("sombre");
  });

  it("la lecture pour les e-mails : la console seule, un titulaire connu seulement", async () => {
    const titulaire = await naitre("theme-console@exemple.fr");
    for (const j of [null, "mauvais", "admin-essai"]) expect((await interne("/interne/theme", { titulaire }, j)).status).toBe(401);
    expect((await interne("/interne/theme", { titulaire: "t_inconnu" })).status).toBe(404);
    expect((await interne("/interne/theme", {})).status).toBe(400);
    // Une lecture seule : un thème dit à cette route ne change rien.
    await interne("/interne/theme", { titulaire, theme: "sombre" });
    expect(await pourCourriel(titulaire)).toBe("clair");
  });
});
