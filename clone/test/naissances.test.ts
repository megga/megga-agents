// Le débit des naissances (src/porte/naissances.ts) : une part par adresse du visiteur, relayée signée par la console, puis une
// part pour toutes les demandes ensemble. Les compteurs sont simulés, avec les bornes de wrangler.jsonc.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import reglages from "../wrangler.jsonc?raw";
import porte from "../src/index";
import { ENTETE_ADRESSE, ENTETE_ADRESSE_LE, ENTETE_SIGNATURE, messageSigne } from "../src/porte/dictee";
import { hmac } from "../src/titulaire/chiffrement";

const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";

const limite = (nom: string) => Number(reglages.match(new RegExp(`"${nom}"[^\\n]*"limit": (\\d+), "period": 60`))![1]);
const PAR_ADRESSE = limite("DEBIT_NAISSANCES_ADRESSE");
const TOUTES = limite("DEBIT_NAISSANCES");

/** Un compteur d'une minute, comme celui de Cloudflare : tant par clé. */
function compteur(max: number) {
  const vus = new Map<string, number>();
  return { vus, limit: async ({ key }: { key: string }) => { vus.set(key, (vus.get(key) ?? 0) + 1); return { success: vus.get(key)! <= max }; } };
}
let adresse: ReturnType<typeof compteur>;
let toutes: ReturnType<typeof compteur>;
beforeEach(() => {
  adresse = compteur(PAR_ADRESSE);
  toutes = compteur(TOUTES);
});

let n = 0;
/** Une naissance demandée par la console depuis cette adresse ; un pays fermé, pour ne rien créer : 403 quand le débit passe. */
async function demander(ip: string | null, o: { mode?: string; cle?: string } = {}): Promise<number> {
  const le = Date.now();
  const entetes: Record<string, string> = ip ? { [ENTETE_ADRESSE]: ip, [ENTETE_ADRESSE_LE]: String(le), [ENTETE_SIGNATURE]: await hmac(o.cle ?? JETON, messageSigne(ip, le)) } : {};
  const r = await porte.fetch(
    new Request("https://clone.megga.ai/interne/titulaires", {
      method: "POST",
      headers: { authorization: `Bearer ${JETON}`, ...entetes },
      body: JSON.stringify({ courriel: `debit${n++}@exemple.jp`, prenom: "Ana", pays: "JP", consentements: { traitement: true, comptes: true } }),
    }),
    { ...env, MODE: o.mode ?? "production", DEBIT_NAISSANCES: toutes as unknown as RateLimit, DEBIT_NAISSANCES_ADRESSE: adresse as unknown as RateLimit },
  );
  return r.status;
}
const enSerie = async (fois: number, ip: (i: number) => string | null, o = {}) => {
  const statuts: number[] = [];
  for (let i = 0; i < fois; i++) statuts.push(await demander(ip(i), o));
  return statuts;
};
const combien = (statuts: number[], statut: number) => statuts.filter((s) => s === statut).length;

describe("le débit des naissances", () => {
  it("une ouverture : trente personnes dans la même minute, chacune à son adresse, passent toutes", async () => {
    expect(combien(await enSerie(30, (i) => `198.51.100.${i + 1}`), 403)).toBe(30);
  });

  it("une même adresse a sa part, et n'use pas celle des autres", async () => {
    const statuts = await enSerie(PAR_ADRESSE + 20, () => "203.0.113.9");
    expect([combien(statuts, 403), combien(statuts, 429)]).toEqual([PAR_ADRESSE, 20]);
    // Les refus de cette adresse ne comptent pas dans la part de tous.
    expect(toutes.vus.get("console")).toBe(PAR_ADRESSE);
    expect(await demander("203.0.113.10")).toBe(403);
  });

  it("les adresses d'un même abonné en IPv6 (/56) ne font qu'une", async () => {
    const statuts = await enSerie(PAR_ADRESSE + 3, (i) => `2001:db8:1:2${i.toString(16).padStart(2, "0")}::1`);
    expect(combien(statuts, 429)).toBe(3);
  });

  it("toutes ensemble, elles ont aussi leur borne", async () => {
    const statuts = await enSerie(TOUTES + 4, (i) => `192.0.2.${i + 1}`);
    expect([combien(statuts, 403), combien(statuts, 429)]).toEqual([TOUTES, 4]);
  });

  it("sans adresse relayée, ou mal signée, les demandes se partagent une seule part", async () => {
    const sans = await enSerie(PAR_ADRESSE, () => null);
    expect(combien(sans, 403)).toBe(PAR_ADRESSE);
    expect(await demander("203.0.113.77", { cle: "une-autre-cle-que-celle-de-la-console-32-car" })).toBe(429);
    expect(await demander(null)).toBe(429);
  });

  it("l'adresse ne paraît dans aucune clé de compteur", async () => {
    await demander("203.0.113.9");
    expect([...adresse.vus.keys()].join()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("en essai, le débit n'est pas compté", async () => {
    expect(combien(await enSerie(PAR_ADRESSE + 5, () => "203.0.113.9", { mode: "essai" }), 429)).toBe(0);
    expect([adresse.vus.size, toutes.vus.size]).toEqual([0, 0]);
  });
});
