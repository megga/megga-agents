import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BORNES_CONFIRMATION_MS, confirmations, Confirmations, confirmer, RecopieNonConfirmee, releveConfirmations } from "@/lib/donnees/recopie";

// Le relevé des confirmations de D3 (décision 3 de Julien : une seconde au 95e centile, et les confirmations ratées) : en
// mémoire dans la console, par jour UTC, lu par l'objet sur /api/sante avec le jeton interne (le journal des conteneurs
// n'arrive pas chez Cloudflare). Il ne change jamais l'issue d'un geste.

const globale = globalThis as unknown as { confirmationsConsole?: Confirmations };
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  delete globale.confirmationsConsole;
  const ouverts = serveurs.splice(0);
  for (const s of ouverts) s.closeAllConnections?.();
  await Promise.all(ouverts.map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Une fausse socket de contrôle de Litestream qui rend toujours `reponse` à POST /sync. */
async function socket(reponse: Record<string, unknown>): Promise<string> {
  const d = mkdtempSync(join(tmpdir(), "console-releve-"));
  dossiers.push(d);
  const chemin = join(d, "ls.sock");
  const s = createServer((req, res) => {
    req.resume();
    req.on("end", () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reponse)));
  });
  await new Promise<void>((ok) => s.listen(chemin, ok));
  serveurs.push(s);
  return chemin;
}

const env = (s: string) => ({ MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db", MEGGA_LITESTREAM_SOCKET: s });
const MIDI = Date.UTC(2026, 11, 2, 12);
const JOUR = 86_400_000;

describe("le relevé des confirmations", () => {
  it("range chaque temps dans son seau, compte les ratées, par jour UTC ; des nombres seulement", () => {
    const c = new Confirmations("essai");
    for (const ms of [12, 25, 26, 999.6, 1000, 1001, 60_000]) c.noter(ms, MIDI);
    c.rater(MIDI);
    const r = c.lire();
    expect(r.instance).toBe("essai");
    expect(r.jours).toHaveLength(1);
    const j = r.jours[0];
    expect(j).toMatchObject({ jour: "2026-12-02", n: 7, max_ms: 60_000, ratees: 1 });
    expect(j.seaux).toHaveLength(BORNES_CONFIRMATION_MS.length + 1);
    const seau = (borne: number) => j.seaux[BORNES_CONFIRMATION_MS.indexOf(borne as (typeof BORNES_CONFIRMATION_MS)[number])];
    expect(seau(25)).toBe(2); // 12 et 25 : une borne est comprise dans son seau
    expect(seau(50)).toBe(1);
    expect(seau(1000)).toBe(2); // 999,6 arrondi à 1000, et 1000
    expect(seau(1250)).toBe(1);
    expect(j.seaux.at(-1)).toBe(1); // au-delà de 10 s
    expect(j.seaux.reduce((a, b) => a + b, 0)).toBe(j.n);
    // Une copie : la lire ne la change pas.
    j.seaux[0] = 99;
    expect(c.lire().jours[0].seaux[0]).toBe(2);
    expect(Object.keys(r).sort()).toEqual(["instance", "jours"]);
    expect(Object.keys(j).sort()).toEqual(["jour", "max_ms", "n", "ratees", "seaux"]);
  });

  it("garde deux jours au plus : la mémoire ne grandit jamais", () => {
    const c = new Confirmations("essai");
    c.noter(10, MIDI - JOUR);
    c.noter(20, MIDI);
    c.rater(MIDI + JOUR);
    expect(c.lire().jours.map((j) => j.jour)).toEqual(["2026-12-02", "2026-12-03"]);
    // Une heure qui recule vers un jour déjà oublié : rien ne revient.
    c.noter(30, MIDI - 3 * JOUR);
    expect(c.lire().jours.map((j) => j.jour)).toEqual(["2026-12-02", "2026-12-03"]);
  });

  it("un identifiant tiré au hasard à chaque processus, sans rien d'une personne", () => {
    expect(new Confirmations().instance).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Confirmations().instance).not.toBe(new Confirmations().instance);
    expect(confirmations()).toBe(confirmations());
  });
});

describe("confirmer nourrit le relevé, sans jamais en dépendre", () => {
  it("une confirmation compte avec son temps ; une ratée compte à part ; hors de l'option B, rien", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const ok = await socket({ status: "synced", txid: 7, replicated_txid: 7 });
    const r = await confirmer(env(ok));
    let j = releveConfirmations()!.jours.at(-1)!;
    expect(j.n).toBe(1);
    expect(j.max_ms).toBe(r!.ms);
    expect(j.ratees).toBe(0);
    const retard = await socket({ status: "synced", txid: 7, replicated_txid: 6 });
    await expect(confirmer(env(retard))).rejects.toThrow(RecopieNonConfirmee);
    await expect(confirmer({ MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db" })).rejects.toThrow(RecopieNonConfirmee);
    j = releveConfirmations()!.jours.at(-1)!;
    expect(j).toMatchObject({ n: 1, ratees: 2 });
    expect(await confirmer({})).toBeNull();
    expect(releveConfirmations()!.jours.at(-1)).toMatchObject({ n: 1, ratees: 2 });
  });

  it("un relevé en panne ne change pas l'issue du geste", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const panne = new Confirmations("panne");
    const casse = (): never => {
      throw new Error("relevé en panne");
    };
    panne.noter = casse;
    panne.rater = casse;
    panne.lire = casse;
    globale.confirmationsConsole = panne;
    const ok = await socket({ status: "synced", txid: 7, replicated_txid: 7 });
    expect(await confirmer(env(ok))).toMatchObject({ txid: 7 });
    const retard = await socket({ status: "synced", txid: 7, replicated_txid: 6 });
    await expect(confirmer(env(retard))).rejects.toThrow(RecopieNonConfirmee);
    expect(releveConfirmations()).toBeNull();
  });
});
