import { request } from "node:http";

// L'option B dans la console (docs/base-cloudflare/phase-6.md, section 3.3) : la garde de la base, et l'état de la recopie
// lu sur la socket de contrôle de Litestream. Rien ici n'ouvre la base ni n'importe un moteur : /api/sante s'en sert.
//
// Sous l'option B, l'amorce (amorce/amorce.mjs) lance la console sous Litestream avec MEGGA_RECOPIE=1, CONSOLE_BASE (le
// fichier SQLite que Litestream recopie, dans /data) et MEGGA_LITESTREAM_SOCKET (la socket de contrôle).

type Env = Record<string, string | undefined>;

/** La console tourne sous Litestream : l'objet de la porte a posé MEGGA_RECOPIE=1, et l'amorce l'a lancée. */
export const sousRecopie = (env: Env = process.env) => env.MEGGA_RECOPIE === "1";

/**
 * La garde : jamais un fichier SQLite perdu. Rend la raison d'un refus, ou null.
 * - Hors de l'option B, dans l'image de la production (CONSOLE_IMAGE=1, posée par le Dockerfile), la base est Postgres
 *   (CONSOLE_BASE_URL). Sans elle, la console écrirait dans un fichier SQLite du conteneur, perdu au premier arrêt :
 *   refus. Aujourd'hui, le Worker refuse déjà de démarrer sans CONSOLE_BASE_URL ; la garde le dit aussi depuis la console.
 *   Un fichier nommé exprès (CONSOLE_BASE) reste permis : un essai de l'image. Hors de l'image (le poste, les essais, les
 *   parcours, et next build, qui ouvre la base pour pré-rendre des routes), rien ne change.
 * - Sous l'option B, la base est le fichier que Litestream recopie (CONSOLE_BASE, nommé par l'amorce) : une adresse
 *   Postgres, ou aucun fichier nommé, feraient écrire la console hors de la recopie : refus.
 */
export function refusBase(env: Env = process.env): string | null {
  if (sousRecopie(env)) {
    if (env.CONSOLE_BASE_URL) return "CONSOLE_BASE_URL posée sous l'option B : la console écrirait hors de la recopie";
    if (!env.CONSOLE_BASE) return "sous l'option B, aucune base nommée (CONSOLE_BASE) : la console écrirait hors de la recopie";
    return null;
  }
  if (env.CONSOLE_BASE_URL || env.CONSOLE_BASE || env.CONSOLE_IMAGE !== "1") return null;
  return "SQLite en production sans recopie (MEGGA_RECOPIE=1) : la base serait perdue au premier arrêt";
}

/** Une requête à la socket de contrôle de Litestream (HTTP sur une socket Unix). */
function litestream(socket: string, methode: "GET" | "POST", route: string, corps?: unknown, delaiMs = 3000): Promise<Record<string, unknown>> {
  return new Promise((ok, echec) => {
    const texte = corps === undefined ? undefined : JSON.stringify(corps);
    const req = request(
      { socketPath: socket, method: methode, path: route, timeout: delaiMs, headers: texte ? { "content-type": "application/json", "content-length": Buffer.byteLength(texte) } : {} },
      (res) => {
        const morceaux: Buffer[] = [];
        res.on("data", (m: Buffer) => morceaux.push(m));
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 400) return echec(new Error(`litestream ${res.statusCode}`));
          try {
            ok(JSON.parse(Buffer.concat(morceaux).toString("utf8") || "{}") as Record<string, unknown>);
          } catch (e) {
            echec(e);
          }
        });
        res.on("error", echec);
      },
    );
    req.on("timeout", () => req.destroy(new Error("litestream muet")));
    req.on("error", echec);
    req.end(texte);
  });
}

const entier = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x > 0 ? x : 0);

/**
 * L'heure (monotone, en secondes) où chaque TXID local de Litestream a été vu pour la première fois, à chaque relevé de la
 * santé, et le plus haut TXID recopié vu : le calcul du noyau (noyau/base_locale.py, Apparitions ; relecture de la phase
 * 4, R44). Un TXID plus petit que le dernier noté est une notation en retard, ignorée ; l'historique est borné.
 */
export class Apparitions {
  static GARDER = 4096;
  vus: [number, number][] = [];
  recopieMax = 0;

  noter(txid: number, quand: number): void {
    if (txid <= 0) return;
    if (!this.vus.length || txid > this.vus[this.vus.length - 1][0]) {
      this.vus.push([txid, quand]);
      if (this.vus.length > Apparitions.GARDER) this.vus.splice(0, this.vus.length - Apparitions.GARDER);
    }
  }

  /** Le plus haut TXID recopié vu, `recopie` compris : pendant une panne de R2, Litestream rend 0. */
  recopie(recopie: number): number {
    this.recopieMax = Math.max(this.recopieMax, recopie);
    return this.recopieMax;
  }

  /** Le temps depuis l'apparition du premier TXID au-dessus de `recopie`, ou null s'il n'a pas été vu. */
  age(recopie: number, maintenant: number): number | null {
    for (const [txid, quand] of this.vus) if (txid > recopie) return Math.max(0, maintenant - quand);
    return null;
  }
}

const globale = globalThis as unknown as { apparitionsConsole?: Apparitions };

export interface EtatRecopie {
  txid: number;
  txid_recopie: number;
  ecart_txid: number;
  /** L'âge, en secondes, de la plus vieille écriture validée qui n'est peut-être pas encore dans R2 ; null s'il ne se lit pas. */
  ecart_s: number | null;
}

/**
 * L'écart de recopie (plan, 2.2) : en TXID (le local contre le dernier recopié), et en secondes. Nul quand tout est
 * recopié ; sinon le plus grand de deux temps : depuis la dernière recopie réussie (Litestream la note), et depuis
 * l'apparition du premier TXID pas encore recopié. La console n'a pas l'observateur du noyau, qui note le TXID chaque
 * seconde : elle le note à chaque relevé de la santé, une borne basse à la période des relevés près.
 * `maintenant` : l'heure murale, en secondes ; `monotone` : l'heure monotone, en secondes.
 */
export async function etatRecopie(
  env: Env = process.env,
  maintenant = Date.now() / 1000,
  monotone = performance.now() / 1000,
  apparitions: Apparitions = (globale.apparitionsConsole ??= new Apparitions()),
): Promise<EtatRecopie> {
  const socket = env.MEGGA_LITESTREAM_SOCKET;
  const chemin = env.CONSOLE_BASE;
  if (!socket || !chemin) throw new Error("recopie sans socket de contrôle ou sans base");
  // Une recopie demandée sans attendre : Litestream rend son TXID local (le WAL relu) et le dernier recopié.
  const r = await litestream(socket, "POST", "/sync", { path: chemin, wait: false, timeout: 2 });
  const local = entier(r.txid);
  const recopie = apparitions.recopie(entier(r.replicated_txid));
  apparitions.noter(local, monotone);
  const d: EtatRecopie = { txid: local, txid_recopie: recopie, ecart_txid: Math.max(0, local - recopie), ecart_s: 0 };
  if (local > recopie) {
    let derniere: number | null = null;
    const liste = (await litestream(socket, "GET", "/list")).databases;
    for (const b of Array.isArray(liste) ? (liste as Record<string, unknown>[]) : []) {
      if (b?.path !== chemin || typeof b.last_sync_at !== "string") continue;
      const t = Date.parse(b.last_sync_at);
      if (Number.isFinite(t)) derniere = t / 1000;
    }
    const mesures = [derniere === null ? null : maintenant - derniere, apparitions.age(recopie, monotone)].filter((x): x is number => x !== null);
    d.ecart_s = mesures.length ? Math.round(Math.max(0, ...mesures) * 10) / 10 : null;
  }
  return d;
}
