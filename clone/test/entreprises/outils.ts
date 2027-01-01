// Ce que les essais des entreprises partagent : la porte et l'administration appelées en direct, face à la vraie base de routage
// et aux vraies instances, avec des limites de débit et des pannes choisies par l'essai.

import { env } from "cloudflare:test";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import type { Env } from "../../entreprises/src/env";
import { administrer } from "../../entreprises/src/porte/administration";
import { type Memoire, recevoir, type Route } from "../../entreprises/src/porte/entree";
import { instanceDe, sha256 } from "../../entreprises/src/porte/routage";
import { CLES_OPERATEURS, ENTREPRISES_ESSAI } from "./reglages";

export type Json = Record<string, any>;

/** Une limite de débit qui compte pour de bon, et note chaque clé qu'elle a comptée. */
export class FauxDebit {
  readonly cles: string[] = [];
  constructor(readonly limite = Infinity) {}
  async limit({ key }: { key: string }) {
    this.cles.push(key);
    return { success: this.cles.filter((k) => k === key).length <= this.limite };
  }
}

export const HEURE = Date.parse("2026-12-31T10:00:00Z");
export const MINUTE = 60_000;

/** L'environnement du Worker, l'administration ouverte, avec ce que l'essai remplace. */
export async function environnement(plus: Partial<Env> = {}): Promise<Env> {
  const cles = await Promise.all(Object.entries(CLES_OPERATEURS).map(async ([id, cle]) => `${id}:${await sha256(cle)}`));
  return {
    ...ENTREPRISES_ESSAI,
    ADMINISTRATION: "2026-12-31T11:00:00Z",
    CLES_ADMIN_ENTREPRISES: cles.join(","),
    ENTREPRISES: env.INSTANCES_ENTREPRISES_ESSAI as unknown as Env["ENTREPRISES"],
    ROUTAGE: env.ROUTAGE_ESSAI,
    // La porte n'appelle jamais la passerelle : l'instance seule, par sa propre liaison (vitest.config.ts).
    PASSERELLE: { generer: () => Promise.reject(new Error("la porte n'appelle pas la passerelle")) },
    // Le relais non plus : l'instance seule.
    RELAIS: new Proxy({}, { get: () => () => Promise.reject(new Error("la porte n'appelle pas le relais")) }) as unknown as Env["RELAIS"],
    DEBIT_REFUS: new FauxDebit(),
    DEBIT_ENTREPRISE: new FauxDebit(),
    DEBIT_ADMIN: new FauxDebit(),
    ...plus,
  };
}

export const requeteAdmin = (route: string, corps?: unknown, cle: string | null = CLES_OPERATEURS["op-1"], entetes: Record<string, string> = {}) =>
  new Request(`https://entreprises.exemple/interne/admin/${route}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", ...(cle ? { authorization: `Bearer ${cle}` } : {}), ...entetes },
    body: corps === undefined ? undefined : typeof corps === "string" ? corps : JSON.stringify(corps),
  });

/** Un geste de l'administration, à l'heure de l'essai. */
export async function admin(e: Env, route: string, corps?: unknown, o: { cle?: string | null; heure?: number | (() => number) } = {}) {
  const heure = o.heure ?? HEURE;
  const r = await administrer(e, requeteAdmin(route, corps, o.cle), typeof heure === "function" ? heure : () => heure);
  return { statut: r.status, corps: (await r.json()) as Json };
}

let suivant = 0;
/** Un identifiant neuf : la base de routage est commune aux essais d'un fichier. */
export const neuf = (nom = "acme") => `${nom}-${++suivant}`;

export const CONFIG: ConfigEntreprise = {
  version: 1,
  metier: "academic-historian",
  consignes: "Répondre aux clients de l'atelier.",
  roles: { visiteur: ["lire_horaires"] },
  coordonnees: { sites: ["https://atelier.exemple"], adresses: ["1 rue de l'Essai, 75001 Paris"], telephones: ["+33100000000"], courriels: ["contact@atelier.exemple"], ibans: ["FR7630006000011234567890189"] },
  noms: { entreprise: "Atelier Essai", enseignes: [], praticiens: [], equipe: ["Camille"] },
  mots: { alerte: ["urgence"], interdits: [] },
  textes: {},
  plafonds: {},
  durees: { conversations_jours: 365, fermeture_jours: 30, reprise_heures: 24, repli_heures: 2 },
};

/** Une entreprise créée ; ouverte, si l'essai le demande. */
export async function creee(e: Env, o: { ouverte?: boolean; id?: string; config?: ConfigEntreprise } = {}) {
  const id = o.id ?? neuf();
  const c = await admin(e, "creer", { entreprise: id, zone: "europe", config: o.config ?? CONFIG });
  if (c.statut !== 200) throw new Error(`création : ${JSON.stringify(c)}`);
  if (o.ouverte) await admin(e, "ouvrir", { entreprise: id });
  return id;
}

type Instance = DurableObjectStub<import("./worker-essai").Entreprise>;
export const instance = async (e: Env, id: string, zone = "europe") =>
  (await instanceDe({ ...e, ENTREPRISES: env.INSTANCES_ENTREPRISES_ESSAI as unknown as Env["ENTREPRISES"] }, id, zone)) as unknown as Instance;

export async function dansInstance(e: Env, id: string, requete: string, ...p: (string | number | null)[]) {
  const r = (await (await instance(e, id)).essaiSql(requete, ...p)) as { lignes: Json[] } | { erreur: string };
  if ("erreur" in r) throw new Error(r.erreur);
  return r.lignes;
}

export const enRoutage = async (requete: string, ...p: (string | number | null)[]) => (await env.ROUTAGE_ESSAI.prepare(requete).bind(...p).all<Json>()).results;
export const etatDe = async (id: string) => (await enRoutage("SELECT etat, avant, efface_etape FROM entreprises WHERE id = ?", id))[0];
export const actesDe = async (id: string) => (await enRoutage("SELECT acte, operateur, portee FROM actes WHERE entreprise = ? ORDER BY id", id)).map((a) => [a.acte, a.operateur, a.portee].filter((x) => x !== null).join(" "));

/** La base de routage, dont le prochain appel qui contient `motif` passe par `autour` ; puis elle redevient la vraie. */
export function baseAutour(motif: string, autour: (appeler: () => Promise<unknown>) => Promise<unknown>): D1Database {
  let reste = 1;
  const vrai = env.ROUTAGE_ESSAI;
  const requetes = new WeakMap<object, string>();
  const passer = <T>(textes: string[], f: () => Promise<T>): Promise<T> => (textes.some((t) => t.includes(motif)) && reste-- > 0 ? (autour(f) as Promise<T>) : f());
  const suivre = (s: D1PreparedStatement, q: string): D1PreparedStatement => {
    const p = {
      bind: (...v: unknown[]) => suivre(s.bind(...v), q),
      first: () => passer([q], () => s.first()),
      run: () => passer([q], () => s.run()),
      all: () => passer([q], () => s.all()),
      vrai: s,
    };
    requetes.set(p, q);
    return p as unknown as D1PreparedStatement;
  };
  return {
    prepare: (q: string) => suivre(vrai.prepare(q), q),
    batch: (l: D1PreparedStatement[]) => passer(l.map((x) => requetes.get(x) ?? ""), () => vrai.batch(l.map((x) => (x as unknown as { vrai: D1PreparedStatement }).vrai))),
  } as unknown as D1Database;
}

/** La base de routage, dont le prochain appel qui contient `motif` se casse, avant ou après avoir eu lieu. */
export const baseCassee = (motif: string, quand: "avant" | "apres" = "avant") =>
  baseAutour(motif, async (appeler) => {
    if (quand === "apres") await appeler();
    throw new Error("base coupée par l'essai");
  });

/** Les instances, dont le prochain appel à `methode` passe par `autour` ; puis elles redeviennent les vraies. */
export function instancesAutour(methode: string, autour: (appeler: () => Promise<unknown>) => Promise<unknown>): Env["ENTREPRISES"] {
  let reste = 1;
  return {
    jurisdiction() {
      throw new Error("not implemented");
    },
    getByName: (nom: string) =>
      new Proxy(env.INSTANCES_ENTREPRISES_ESSAI.getByName(nom), {
        get: (vrai, cle) =>
          // Le stub se rend par une promesse, qui lui cherche un « then » : il n'en a pas.
          cle === "then"
            ? undefined
            : async (...a: unknown[]) => {
                const suite = () => (vrai as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[cle as string](...a);
                return cle === methode && reste-- > 0 ? autour(suite) : suite();
              },
      }),
  } as unknown as Env["ENTREPRISES"];
}

/** Les instances, dont le prochain appel à `methode` se casse, avant ou après avoir eu lieu. */
export const instancesCassees = (methode: string, quand: "avant" | "apres" = "avant") =>
  instancesAutour(methode, async (appeler) => {
    if (quand === "apres") await appeler();
    throw new Error("instance coupée par l'essai");
  });

/** Un contexte dont l'essai peut attendre les écritures d'après la réponse. */
export function contexte() {
  const attendus: Promise<unknown>[] = [];
  return { ctx: { waitUntil: (p: Promise<unknown>) => void attendus.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext, finir: () => Promise.all(attendus) };
}

export function appeler(e: Env, routes: readonly Route[], memoire: Memoire, o: { cle?: string; chemin?: string; methode?: string; corps?: BodyInit; entetes?: Record<string, string>; heure?: () => number; ctx?: ExecutionContext } = {}) {
  const r = new Request(`https://entreprises.exemple${o.chemin ?? "/essai"}`, {
    method: o.methode ?? "POST",
    headers: { "cf-connecting-ip": "198.51.100.4", ...(o.cle ? { authorization: `Bearer ${o.cle}` } : {}), ...o.entetes },
    body: o.methode === "GET" ? undefined : (o.corps ?? "{}"),
  });
  return recevoir(e, o.ctx ?? contexte().ctx, r, routes, memoire, o.heure ?? (() => HEURE));
}
