// Le plan de chaque requête du tableau des index (plan 26.E, section 6), figé : requetes.json est ce tableau, chaque ligne avec
// son usage, sa requête et le plan attendu. Une requête qui perd son index tombe ici.

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import REQUETES from "./requetes.json";

const params = (requete: string) => {
  const numeros = [...requete.matchAll(/\?(\d+)/g)].map((m) => Number(m[1]));
  return Array<null>(numeros.length ? Math.max(...numeros) : requete.split("?").length - 1).fill(null);
};

const enD1 = async (requete: string) =>
  (await env.ROUTAGE_ESSAI.prepare(`EXPLAIN QUERY PLAN ${requete}`).bind(...params(requete)).all<{ detail: string }>()).results.map((l) => l.detail);
const enInstance = async (requete: string) => {
  const r = await env.INSTANCES_ENTREPRISES_ESSAI.getByName("plans").essaiSql(`EXPLAIN QUERY PLAN ${requete}`, ...params(requete));
  if ("erreur" in r) throw new Error(`${r.erreur} : ${requete}`);
  return r.lignes.map((l) => String(l.detail));
};

describe("le plan de chaque requête du tableau", () => {
  it.each([
    ["routage", 32, enD1],
    ["instance", 198, enInstance],
  ] as const)("%s", async (base, combien, lire) => {
    const siennes = REQUETES.filter((r) => r.base === base);
    expect(siennes).toHaveLength(combien);
    const ecarts = [];
    for (const { usage, requete, plan } of siennes) {
      // Une insertion de valeurs ne lit rien : son plan est vide, et le tableau le dit en toutes lettres.
      const attendu = plan.startsWith("aucune lecture") ? "" : plan;
      const obtenu = (await lire(requete)).join(" ; ");
      if (obtenu !== attendu) ecarts.push({ usage, requete, attendu, obtenu });
    }
    expect(ecarts).toEqual([]);
  });
});

describe("les requêtes du tour et des appels signés", () => {
  it("sont toutes dans le tableau, au signe près", () => {
    // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
    const SOURCES = import.meta.glob("../../entreprises/src/{canaux/site,entreprise/{alarme,appels,arrivee,envoi,enveloppe,export,gestes,lectures,main,mesures,personne,plafonds,signaux,tour}}.ts", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
    expect(Object.keys(SOURCES)).toHaveLength(15);
    const connues = new Set(REQUETES.map((r) => r.requete));
    for (const [fichier, source] of Object.entries(SOURCES)) {
      const jouees = [...source.matchAll(/["`]((?:SELECT|INSERT|UPDATE|DELETE|WITH) [^"`]+)["`]/g)].map((m) => m[1]);
      expect(jouees.filter((q) => !connues.has(q)), fichier).toEqual([]);
    }
  });
});

describe("les requêtes des purges", () => {
  it("sont toutes dans le tableau, au signe près, et aucune purge du tableau ne manque au code", () => {
    // @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
    const SOURCE = Object.values(import.meta.glob("../../entreprises/src/entreprise/purges.ts", { eager: true, query: "?raw", import: "default" }))[0] as string;
    const jouees = [...SOURCE.matchAll(/["`]((?:SELECT|INSERT|UPDATE|DELETE|WITH) [^"`]+)["`]/g)].map((m) => m[1]).filter((q) => q !== "SELECT changes() AS n");
    const connues = new Set(REQUETES.map((r) => r.requete));
    expect(jouees.filter((q) => !connues.has(q))).toEqual([]);
    const purges = REQUETES.filter((r) => /\bpurg/i.test(r.usage)).map((r) => r.requete);
    expect(purges.filter((q) => !jouees.includes(q))).toEqual([]);
    expect(purges).toHaveLength(16);
  });
});
