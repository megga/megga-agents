// L'alerte de service (src/porte/alerte-service.ts) : une caisse de la passerelle proche de son plafond du jour, ou une
// passerelle qui ne répond pas ; une fois par jour et par signal, par le journal et l'e-mail interne, avec des nombres seulement.

import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DepenseDuJour } from "../commun/modele";
import type { Env } from "../src/env";
import porte from "../src/index";
import { CRON_ALERTES, passage } from "../src/porte/alerte-service";

type Json = Record<string, unknown>;
const JOUR = Date.UTC(2027, 0, 7);
const MATIN = JOUR + 9 * 3_600_000;
const caisse = (x: Partial<DepenseDuJour> = {}): DepenseDuJour => ({ fournisseur: "maison", gratuit: true, depense: 0, reserve: 0, plafond: 6_000_000, ...x });

/** L'environnement de l'essai : une passerelle qui rend ces caisses (ou lève), et les courriels gardés en mémoire. */
function monde(depenses: (() => Promise<DepenseDuJour[]>) | undefined, x: Json = {}) {
  const courriels: Json[] = [];
  const COURRIEL = { send: async (c: Json) => void courriels.push(c) };
  return { courriels, env: { ...env, PASSERELLE: { depenses }, COURRIEL, COURRIEL_COMPTE_DE: "compte@notifications.megga.ai", ALERTES_A: "alertes@megga.ai", ...x } as unknown as Env };
}
const lignes = async () => (await (env as unknown as Env).ANNUAIRE.prepare("SELECT jour, zone, application FROM alertes_envoyees ORDER BY application").all()).results;

beforeEach(async () => {
  await (env as unknown as Env).ANNUAIRE.prepare("DELETE FROM alertes_envoyees").run();
});

describe("l'alerte de service du clone", () => {
  it("sous 80 % du plafond, rien ; à 80 %, une alerte, une seule fois dans la journée", async () => {
    let depense = 4_799_999;
    const m = monde(async () => [caisse({ depense })]);
    expect(await passage(m.env, MATIN)).toBe(0);
    expect(await lignes()).toEqual([]);
    depense = 4_800_000;
    expect(await passage(m.env, MATIN)).toBe(1);
    expect(await passage(m.env, MATIN + 300_000)).toBe(0);
    expect(await lignes()).toEqual([{ jour: JOUR, zone: "service", application: "depense-maison-gratuit" }]);
    expect(m.courriels).toEqual([
      {
        to: "alertes@megga.ai",
        from: { email: "compte@notifications.megga.ai", name: "MEGGA" },
        subject: "alerte clone, dépense du jour à 80 % du plafond (maison, part des comptes gratuits), 2027-01-07",
        text: "jour : 2027-01-07\ncaisse : maison, part des comptes gratuits\ndépensé : 4.80 $\nréservé : 0.00 $\nplafond du jour : 6.00 $",
      },
    ]);
    // Le lendemain, elle peut sonner de nouveau.
    expect(await passage(m.env, MATIN + 86_400_000)).toBe(1);
  });

  it("les réservations en cours comptent, chaque caisse a son alerte, un plafond à zéro n'en a pas", async () => {
    const m = monde(async () => [caisse({ depense: 1_000_000, reserve: 4_000_000 }), caisse({ fournisseur: "anthropic", gratuit: false, depense: 49_000_000, plafond: 50_000_000 }), caisse({ fournisseur: "google", plafond: 0 })]);
    expect(await passage(m.env, MATIN)).toBe(2);
    expect((await lignes()).map((l) => l.application)).toEqual(["depense-anthropic", "depense-maison-gratuit"]);
  });

  it("la passerelle ne répond pas trois fois de suite : une alerte ; un seul échec : rien", async () => {
    let echecs = 1;
    const lecture = vi.fn(async () => {
      if (echecs-- > 0) throw new Error("coupure chez jean@exemple.fr");
      return [caisse()];
    });
    const m = monde(lecture);
    expect(await passage(m.env, MATIN, 1)).toBe(0);
    expect(lecture).toHaveBeenCalledTimes(2);
    echecs = 3;
    expect(await passage(m.env, MATIN, 1)).toBe(1);
    expect(await lignes()).toEqual([{ jour: JOUR, zone: "service", application: "passerelle-injoignable" }]);
    // Le texte de l'erreur ne part pas.
    expect(JSON.stringify(m.courriels)).not.toContain("exemple.fr");
  });

  it("une passerelle d'avant, sans cette lecture, ne sonne pas", async () => {
    expect(await passage(monde(undefined).env, MATIN, 1)).toBe(0);
    const absente = async () => {
      throw new TypeError('The RPC receiver does not implement the method "depenses".');
    };
    expect(await passage(monde(absente).env, MATIN, 1)).toBe(0);
    expect(await lignes()).toEqual([]);
  });

  it("sans ALERTES_A : la ligne de journal seule ; un envoi en échec ne casse pas le passage", async () => {
    const journal = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const m = monde(async () => [caisse({ depense: 5_000_000 })], { ALERTES_A: undefined });
      expect(await passage(m.env, MATIN)).toBe(1);
      expect(m.courriels).toEqual([]);
      expect(journal.mock.calls.map((c) => JSON.parse(String(c[0])))).toEqual([{ porte: "alerte", signal: "depense-maison-gratuit", part: 83, depense: 5_000_000, reserve: 0, plafond: 6_000_000 }]);
      const panne = monde(async () => [caisse({ fournisseur: "google", depense: 6_000_000 })], { COURRIEL: { send: async () => Promise.reject(new Error("refus")) } });
      expect(await passage(panne.env, MATIN)).toBe(1);
    } finally {
      journal.mockRestore();
    }
  });

  it("la vraie passerelle rend ses six caisses, sans titulaire, et le cron les lit", async () => {
    const e = env as unknown as Env;
    const caisses = (await e.PASSERELLE.depenses!()).map((c) => ({ ...c }));
    expect(caisses.map((c) => [c.fournisseur, c.gratuit, c.plafond])).toEqual([
      ["anthropic", false, 50_000_000],
      ["anthropic", true, 15_000_000],
      ["google", false, 50_000_000],
      ["google", true, 15_000_000],
      ["maison", false, 20_000_000],
      ["maison", true, 6_000_000],
    ]);
    for (const c of caisses) expect(Object.keys(c).sort()).toEqual(["depense", "fournisseur", "gratuit", "plafond", "reserve"]);
    const m = monde(async () => [caisse({ depense: 6_000_000 })]);
    const ctx = createExecutionContext();
    await porte.scheduled({ cron: CRON_ALERTES, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, m.env, ctx);
    await waitOnExecutionContext(ctx);
    expect(m.courriels).toHaveLength(1);
  });
});
