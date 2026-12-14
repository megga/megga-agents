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
 * La garde : jamais un fichier SQLite perdu, jamais une base hors de la console. Rend la raison d'un refus, ou null.
 * - Neon est retiré depuis le 14.12.2026 (docs/base-cloudflare/README.md, 6.6) : la console n'a qu'un moteur, SQLite. Une
 *   adresse Postgres (CONSOLE_BASE_URL), où qu'elle reste posée, est refusée : la console écrirait hors de sa base.
 * - Sous l'option B, la base est le fichier que Litestream recopie (CONSOLE_BASE, nommé par l'amorce) : sans fichier
 *   nommé, la console écrirait hors de la recopie : refus.
 * - Hors de l'option B, dans l'image de la production (CONSOLE_IMAGE=1, posée par le Dockerfile), un fichier SQLite que
 *   rien ne recopie serait perdu au premier arrêt : refus. Un fichier nommé exprès (CONSOLE_BASE) reste permis : un essai
 *   de l'image. Hors de l'image (le poste, les essais, les parcours, et next build, qui ouvre la base pour pré-rendre des
 *   routes), rien ne change.
 */
export function refusBase(env: Env = process.env): string | null {
  if (env.CONSOLE_BASE_URL) return "CONSOLE_BASE_URL posée : Neon est retiré, la base de la console est SQLite";
  if (sousRecopie(env)) {
    if (!env.CONSOLE_BASE) return "sous l'option B, aucune base nommée (CONSOLE_BASE) : la console écrirait hors de la recopie";
    return null;
  }
  if (env.CONSOLE_BASE || env.CONSOLE_IMAGE !== "1") return null;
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

/** Le nom d'une erreur, jamais son message (il pourrait citer un chemin ou une adresse). */
const nomErreur = (e: unknown) => {
  const x = e as { cause?: { code?: unknown }; code?: unknown; name?: unknown } | null;
  const code = x?.cause?.code ?? x?.code;
  return typeof code === "string" ? code : typeof x?.name === "string" ? x.name : "erreur";
};

/** Une écriture de sécurité que la recopie n'a pas confirmée : le geste n'est pas acquitté (503), la personne recommence. */
export class RecopieNonConfirmee extends Error {}

/** Le délai d'une confirmation, tout compris (phase-6.md, section 6 : 10 s au plus). */
export const CONFIRMATION_MS = 10_000;

/**
 * Les bornes hautes, en ms, des seaux du relevé des confirmations : un seau compte les temps au-dessus de la borne d'avant
 * et jusqu'à la sienne ; le dernier, tout ce qui passe 10 s. Une borne tombe juste sur 1000 ms, le seuil de la décision 3 :
 * « au 95e centile, une seconde au plus » se lit sans arrondi. Les mêmes bornes dans l'objet (console/hebergement,
 * BORNES_CONFIRMATION_MS) : un essai les compare.
 */
export const BORNES_CONFIRMATION_MS = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1250, 1500, 2000, 3000, 5000, 7500, 10_000] as const;

/** Le relevé d'un jour UTC : des nombres seulement, jamais un compte, un chemin ou un TXID. */
export interface JourConfirmations {
  jour: string;
  /** Les confirmations réussies, et leur temps rangé par seau (BORNES_CONFIRMATION_MS, plus un seau au-delà). */
  n: number;
  seaux: number[];
  max_ms: number | null;
  /** Les confirmations ratées (RecopieNonConfirmee : le geste a reçu 503). */
  ratees: number;
}

export interface ReleveConfirmations {
  /** Tiré au hasard au démarrage du processus : l'objet sait ainsi qu'un relevé neuf n'est pas la suite du précédent. */
  instance: string;
  jours: JourConfirmations[];
}

const seauDe = (ms: number) => {
  const i = BORNES_CONFIRMATION_MS.findIndex((b) => ms <= b);
  return i < 0 ? BORNES_CONFIRMATION_MS.length : i;
};

/**
 * D3, décision 3 de Julien (01.12.2026) : le temps de chaque confirmation, et les confirmations ratées, comptés en mémoire
 * par jour UTC, depuis le démarrage du processus. Le journal des conteneurs n'arrive pas chez Cloudflare (mesuré le
 * 02.12.2026) : l'objet de la console lit ce relevé sur /api/sante, avec le jeton interne, à chaque passage de sa veille, et
 * le cumule. Borné : deux jours, un seau par borne ; la mémoire ne grandit jamais.
 */
export class Confirmations {
  static JOURS = 2;
  readonly instance: string;
  private jours = new Map<string, JourConfirmations>();

  constructor(instance: string = globalThis.crypto.randomUUID()) {
    this.instance = instance;
  }

  private du(maintenant: number): JourConfirmations {
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    let j = this.jours.get(jour);
    if (!j) {
      j = { jour, n: 0, seaux: new Array<number>(BORNES_CONFIRMATION_MS.length + 1).fill(0), max_ms: null, ratees: 0 };
      this.jours.set(jour, j);
      for (const vieux of [...this.jours.keys()].sort().slice(0, -Confirmations.JOURS)) this.jours.delete(vieux);
    }
    return j;
  }

  noter(ms: number, maintenant = Date.now()): void {
    const v = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
    const j = this.du(maintenant);
    j.n++;
    j.seaux[seauDe(v)]++;
    j.max_ms = Math.max(j.max_ms ?? 0, v);
  }

  rater(maintenant = Date.now()): void {
    this.du(maintenant).ratees++;
  }

  lire(): ReleveConfirmations {
    const jours = [...this.jours.values()].sort((a, b) => a.jour.localeCompare(b.jour)).map((j) => ({ ...j, seaux: [...j.seaux] }));
    return { instance: this.instance, jours };
  }
}

// Un seul relevé par processus : Next peut charger ce module dans plusieurs morceaux (les routes, Better Auth), comme les
// apparitions plus haut.
const globaleConfirmations = globalThis as unknown as { confirmationsConsole?: Confirmations };
export const confirmations = (): Confirmations => (globaleConfirmations.confirmationsConsole ??= new Confirmations());

/** Le relevé pour /api/sante, ou null : sa lecture ne fait jamais échouer la santé. */
export function releveConfirmations(): ReleveConfirmations | null {
  try {
    return confirmations().lire();
  } catch {
    return null;
  }
}

/** Le relevé ne fait jamais échouer un geste : une erreur ici est ignorée. */
function noterAuReleve(f: (c: Confirmations) => void): void {
  try {
    f(confirmations());
  } catch {
    // un relevé perdu, jamais un geste refusé
  }
}

/**
 * D3 (phase 6, lot 4 ; phase-6.md, section 6, option 1) : une écriture de sécurité de la console n'est acquittée que
 * recopiée dans R2. POST /sync avec wait sur la socket de contrôle de Litestream : la recopie locale, puis l'envoi ; le
 * TXID recopié doit atteindre le TXID local de l'appel, donc l'écriture qui le précède. 10 s au plus, la socket comprise
 * (Litestream reçoit une seconde de moins, pour que sa propre réponse arrive avant la coupure). Hors de l'option B (Neon, le
 * poste, les essais, les parcours), le commit suffit : null, rien ne change. Rend { txid, ms } ; lève RecopieNonConfirmee.
 * Comme noyau/base_locale.py (confirmer), en plus strict : une réponse sans TXID local est un refus. Chaque issue entre au
 * relevé des confirmations (Confirmations), qui ne change jamais l'issue.
 */
export async function confirmer(env: Env = process.env, delaiMs = CONFIRMATION_MS): Promise<{ txid: number; ms: number } | null> {
  if (!sousRecopie(env)) return null;
  let r: { txid: number; ms: number };
  try {
    r = await confirmerParLitestream(env, delaiMs);
  } catch (e) {
    if (e instanceof RecopieNonConfirmee) noterAuReleve((c) => c.rater());
    throw e;
  }
  noterAuReleve((c) => c.noter(r.ms));
  return r;
}

async function confirmerParLitestream(env: Env, delaiMs: number): Promise<{ txid: number; ms: number }> {
  const socket = env.MEGGA_LITESTREAM_SOCKET;
  const chemin = env.CONSOLE_BASE;
  if (!socket || !chemin) throw new RecopieNonConfirmee("recopie sans socket de contrôle ou sans base");
  const debut = performance.now();
  let r: Record<string, unknown>;
  try {
    r = await litestream(socket, "POST", "/sync", { path: chemin, wait: true, timeout: Math.max(1, Math.floor(delaiMs / 1000) - 1) }, delaiMs);
  } catch (e) {
    throw new RecopieNonConfirmee(`recopie non confirmée (${nomErreur(e)})`);
  }
  const local = entier(r.txid);
  const recopie = entier(r.replicated_txid);
  if (!local) throw new RecopieNonConfirmee("recopie non confirmée (réponse sans TXID)");
  if (recopie < local) throw new RecopieNonConfirmee(`recopie en retard (${recopie} < ${local})`);
  const ms = Math.round(performance.now() - debut);
  console.log(JSON.stringify({ evt: "recopie_confirmee", txid: local, ms }));
  return { txid: local, ms };
}

/** Pour une route : vrai si le geste est confirmé (ou hors de l'option B) ; faux, et la raison au journal, sinon. */
export async function confirme(env: Env = process.env): Promise<boolean> {
  try {
    await confirmer(env);
    return true;
  } catch (e) {
    if (!(e instanceof RecopieNonConfirmee)) throw e;
    console.error(JSON.stringify({ evt: "recopie_non_confirmee", raison: e.message }));
    return false;
  }
}

/** Le registre d'effacements n'a pas inscrit la personne : rien n'est effacé. */
export class RegistreInjoignable extends Error {}

/**
 * Un refus de l'option B (le registre ou la recopie) : la route répond 503, la personne recommence. Toute autre erreur
 * reste une panne (500), avec sa trace.
 */
export const refusDeLOptionB = (e: unknown): boolean => e instanceof RegistreInjoignable || e instanceof RecopieNonConfirmee;

/** L'adresse que le conteneur appelle pour inscrire un effacement : elle n'existe que pour lui (l'objet l'intercepte). */
const EFFACEMENTS_URL = "http://effacements.megga.internal";

/**
 * D6 (phase 6, lot 4) : avant d'effacer un compte, sa demande entre au registre d'effacements de l'objet
 * (porte/src/effacements.js : une empreinte HMAC à clé de « compte:<identifiant> », jamais l'identifiant ni une adresse),
 * comme AgentClient.effacerPersonne pour un client du noyau. Chaque restauration rejoue le registre (amorce/effacements.mjs) :
 * le compte ne revient jamais. L'objet n'inscrit que pour le bail en service. Hors de l'option B, rien : la base Neon fait
 * foi. Lève RegistreInjoignable si l'objet n'a pas inscrit.
 */
export async function inscrireEffacement(utilisateur: string, env: Env = process.env, delaiMs = CONFIRMATION_MS): Promise<void> {
  if (!sousRecopie(env)) return;
  let r: Response;
  try {
    r = await fetch(`${env.MEGGA_EFFACEMENTS_URL ?? EFFACEMENTS_URL}/inscrire`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ personne: `compte:${utilisateur}` }),
      signal: AbortSignal.timeout(delaiMs),
      cache: "no-store",
    });
  } catch (e) {
    throw new RegistreInjoignable(`registre d'effacements injoignable (${nomErreur(e)})`);
  }
  await r.body?.cancel().catch(() => undefined);
  if (!r.ok) throw new RegistreInjoignable(`registre d'effacements : refus ${r.status}`);
}
