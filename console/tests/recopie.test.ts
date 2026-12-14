import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ouvrirBase } from "@/lib/donnees/base";
import { Apparitions, etatRecopie, refusBase } from "@/lib/donnees/recopie";

// L'option B dans la console (src/lib/donnees/recopie.ts) : la garde de la base, et l'écart de recopie lu sur la socket de
// contrôle de Litestream, ici une fausse socket qui répond comme Litestream 0.5.18 (réponses relevées le 30.11.2026).

const dossiers: string[] = [];
const serveurs: Server[] = [];
afterEach(async () => {
  await Promise.all(serveurs.splice(0).map((s) => new Promise((ok) => s.close(ok))));
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

function dossier(): string {
  const d = mkdtempSync(join(tmpdir(), "console-recopie-"));
  dossiers.push(d);
  return d;
}

type Reponses = { sync: () => Record<string, unknown>; list: () => Record<string, unknown> };

/** Une fausse socket de contrôle : POST /sync et GET /list, comme Litestream. */
async function fausseSocket(reponses: Reponses): Promise<string> {
  const socket = join(dossier(), "ls.sock");
  const s = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const corps = req.method === "POST" && req.url === "/sync" ? reponses.sync() : req.url === "/list" ? reponses.list() : null;
      res.writeHead(corps ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify(corps ?? { error: "not found" }));
    });
  });
  await new Promise<void>((ok) => s.listen(socket, ok));
  serveurs.push(s);
  return socket;
}

describe("la garde de la base", () => {
  it("hors de l'option B : dans l'image, un fichier nommé exprès ; ailleurs, rien ne change", () => {
    const image = { NODE_ENV: "production", CONSOLE_IMAGE: "1" };
    expect(refusBase(image)).toMatch(/SQLite en production sans recopie/);
    expect(refusBase({ ...image, CONSOLE_BASE: "/console/.donnees/console.sqlite" })).toBeNull();
    // Hors de l'image : le poste (next dev, next start), les essais, et next build, qui ouvre la base pour pré-rendre
    // des routes (mesuré : la garde fondée sur NODE_ENV faisait échouer la construction de l'image).
    expect(refusBase({})).toBeNull();
    expect(refusBase({ NODE_ENV: "development" })).toBeNull();
    expect(refusBase({ NODE_ENV: "test" })).toBeNull();
    expect(refusBase({ NODE_ENV: "production" })).toBeNull();
    expect(refusBase({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).toBeNull();
  });

  it("sous l'option B : le fichier que Litestream recopie, rien d'autre", () => {
    expect(refusBase({ CONSOLE_IMAGE: "1", MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db" })).toBeNull();
    expect(refusBase({ CONSOLE_IMAGE: "1", MEGGA_RECOPIE: "1" })).toMatch(/aucune base nommée/);
    expect(refusBase({ MEGGA_RECOPIE: "1" })).toMatch(/aucune base nommée/);
  });

  it("Neon retiré : une adresse Postgres est refusée partout, dans l'image ou non, sous l'option B ou non", () => {
    const url = "postgres://hote.invalid/console";
    for (const env of [{}, { NODE_ENV: "production", CONSOLE_IMAGE: "1" }, { CONSOLE_BASE: "/x.sqlite" }, { MEGGA_RECOPIE: "1", CONSOLE_BASE: "/data/base.db" }])
      expect(refusBase({ ...env, CONSOLE_BASE_URL: url }), JSON.stringify(env)).toMatch(/CONSOLE_BASE_URL posée : Neon est retiré/);
  });

  it("ouvrirBase refuse avant d'ouvrir quoi que ce soit, et ouvre le fichier nommé", async () => {
    expect(() => ouvrirBase({ CONSOLE_IMAGE: "1" })).toThrow(/base refusée : SQLite en production sans recopie/);
    expect(() => ouvrirBase({ MEGGA_RECOPIE: "1" })).toThrow(/aucune base nommée/);
    const b = ouvrirBase({ CONSOLE_IMAGE: "1", CONSOLE_BASE: join(dossier(), "c.sqlite") });
    expect(await b.un("SELECT 1 AS n")).toEqual({ n: 1 });
    await b.fermer();
  });
});

// test_l_ecart_est_l_age_de_la_plus_vieille_ecriture_non_recopiee (tests/test_amorce.py), pour le calcul de la console
describe("l'écart de recopie", () => {
  it("est l'âge de la plus vieille écriture pas encore recopiée", async () => {
    const a = new Apparitions();
    const maintenant = 1_800_000_000;
    const mono = 50_000;
    for (const [txid, ilYa] of [
      [3, 20],
      [4, 8],
      [5, 6],
      [9, 2],
    ])
      a.noter(txid, mono - ilYa);
    const derniere = { t: maintenant - 0.5 };
    let sync = { status: "synced", path: "/data/base.db", txid: 12, replicated_txid: 3 };
    const socket = await fausseSocket({
      sync: () => sync,
      list: () => ({ databases: [{ path: "/data/base.db", status: "replicating", last_sync_at: new Date(derniere.t * 1000).toISOString() }] }),
    });
    const env = { MEGGA_LITESTREAM_SOCKET: socket, CONSOLE_BASE: "/data/base.db" };
    const ecart = (x: Apparitions = a) => etatRecopie(env, maintenant, mono, x);
    // La dernière recopie réussie date d'une demi-seconde, mais le premier TXID pas encore recopié est apparu il y a 8 s.
    expect(await ecart()).toEqual({ txid: 12, txid_recopie: 3, ecart_txid: 9, ecart_s: 8 });
    // Une notation en retard (le TXID 7, après le 12) ne touche pas l'historique.
    a.noter(7, mono);
    expect((await ecart()).ecart_s).toBe(8);
    // R2 en panne : Litestream perd sa position et rend 0 ; la référence reste le TXID 3, l'écart l'âge du 4.
    sync = { ...sync, txid: 13, replicated_txid: 0 };
    expect(await ecart()).toEqual({ txid: 13, txid_recopie: 3, ecart_txid: 10, ecart_s: 8 });
    // Aucune apparition au-dessus du recopié (une console qui vient de démarrer) : le temps depuis la dernière recopie.
    const b = new Apparitions();
    derniere.t = maintenant - 6;
    sync = { ...sync, txid: 20, replicated_txid: 18 };
    expect((await ecart(b)).ecart_s).toBe(6);
    sync = { ...sync, txid: 20, replicated_txid: 20 };
    expect((await ecart(b)).ecart_s).toBe(0);
    // L'heure de Litestream porte son fuseau et des microsecondes (relevé : « 2026-11-30T19:24:38.513208+01:00 »).
    derniere.t = maintenant - 2;
    sync = { ...sync, txid: 21, replicated_txid: 20 };
    const c = new Apparitions();
    const avecFuseau = await fausseSocket({
      sync: () => sync,
      list: () => ({ databases: [{ path: "/data/base.db", last_sync_at: "2027-01-15T09:59:58.000000+01:00" }] }),
    });
    expect((await etatRecopie({ ...env, MEGGA_LITESTREAM_SOCKET: avecFuseau }, Date.parse("2027-01-15T09:00:00Z") / 1000, mono, c)).ecart_s).toBe(2);
    for (let txid = 1; txid < Apparitions.GARDER + 100; txid++) b.noter(txid, mono);
    expect(b.vus.length).toBe(Apparitions.GARDER);
  });

  it("refuse sans socket ni base, et dit une socket muette", async () => {
    await expect(etatRecopie({})).rejects.toThrow(/sans socket/);
    await expect(etatRecopie({ MEGGA_LITESTREAM_SOCKET: join(dossier(), "absente.sock"), CONSOLE_BASE: "/data/base.db" })).rejects.toMatchObject({ code: "ENOENT" });
    const socket = await fausseSocket({ sync: () => ({}), list: () => ({}) });
    await expect(etatRecopie({ MEGGA_LITESTREAM_SOCKET: socket, CONSOLE_BASE: "/data/autre.db" })).resolves.toEqual({ txid: 0, txid_recopie: 0, ecart_txid: 0, ecart_s: 0 });
  });
});
