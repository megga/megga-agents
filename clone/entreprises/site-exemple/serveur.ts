// Le serveur du site d'une entreprise, entre le navigateur d'un visiteur et la plateforme (contrat : docs/clone-agent/34-contrat-site.md).
//
// Un appel de la conversation passe, dans l'ordre : l'origine, le type, l'adresse et sa part, le cookie, la part du visiteur, le corps, puis
// la part de l'ensemble, prise juste avant de partir. Une vague s'arrête donc à son adresse, et n'atteint l'ensemble qu'avec un cookie signé.
//
// Chaque refus porte le moyen de joindre l'entreprise. Seul un 200 dit qu'un message est gardé : tout le reste veut dire qu'on ne le sait pas.

import { ENTETE_ENVELOPPE, ENTETE_SIGNATURE, signer } from "../../commun/enveloppe";
import { adresseDe } from "./adresse";
import { absente, type Biens } from "./biens";
import { type Config, LIMITES, MINUTE, RECENT_MS } from "./config";
import type { Verification } from "./preuve";
import { cookieDe, lireVisiteur, tirerVisiteur, type Visiteur } from "./visiteur";

/** Le plus grand message que la plateforme garde, et le plus grand corps d'une route du site (contrat 33). */
export const TEXTE_MAX = 4_000;
export const CORPS_MAX = 32 * 1024;
const PREUVE_MAX = 4_096;
/** Ce qu'une preuve reste marquée servie après son échéance : les horloges de deux serveurs ne sont pas la même. */
const MARGE_PREUVE_MS = 5 * MINUTE;

/** La plateforme attend 20 secondes au plus avant de répondre. */
const DELAIS = { plateforme: 30_000, preuve: 5_000 };
export type Delais = typeof DELAIS;

/** Ce que le serveur emploie des objets durables (compteur.ts). */
export interface Comptes {
  getByName(nom: string): { compter(maxima: Record<string, number>, maintenant: number, fin: number): Promise<boolean> };
}

export interface Dependances {
  config: Config;
  biens: Biens;
  preuve: Verification;
  comptes: Comptes;
  appeler?: (r: Request) => Promise<Response>;
  horloge?: () => number;
  delais?: Partial<Delais>;
}

type Json = Record<string, unknown>;

const STATUTS = {
  origine: 403, type: 415, adresse: 403, visiteur: 401, preuve: 403, corps: 400, texte: 400, trop_grand: 413, message: 409, refuse: 403, trop_vite: 429,
  preuve_indisponible: 503, indisponible: 503,
} as const;

class Refus extends Error {
  constructor(
    readonly motif: keyof typeof STATUTS,
    /** Pour `trop_vite` : les secondes à attendre. */
    readonly attendre?: number,
    /** Pour le journal seulement : jamais un texte, une adresse, un identifiant ni une clé. */
    readonly journal?: string,
  ) {
    super(motif);
  }
}

const json = (corps: Json, statut: number, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...entetes } });

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (o) => o.toString(16).padStart(2, "0")).join("");
async function empreinte(secret: string, quoi: string): Promise<string> {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(quoi)));
}

async function avantDelai<T>(p: Promise<T>, ms: number): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, rejeter) => (minuterie = setTimeout(() => rejeter(new Error("délai dépassé")), ms)))]);
  } finally {
    clearTimeout(minuterie);
  }
}

// ---------- Ce que le navigateur envoie ----------

/** Le corps, lu jusqu'à sa borne : la longueur annoncée ne compte pas. Un objet JSON, sans autre champ que les siens. */
async function lireCorps(requete: Request, champs: readonly string[]): Promise<Json> {
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  const lecteur = requete.body?.getReader();
  for (let lu = await lecteur?.read(); lu && !lu.done; lu = await lecteur!.read()) {
    taille += lu.value.byteLength;
    if (taille > CORPS_MAX) {
      await lecteur!.cancel();
      throw new Refus("trop_grand");
    }
    morceaux.push(lu.value);
  }
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await new Blob(morceaux as Uint8Array<ArrayBuffer>[]).arrayBuffer()));
  } catch {
    throw new Refus("corps");
  }
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.keys(v).some((k) => !champs.includes(k))) throw new Refus("corps");
  return v as Json;
}

const estRang = (v: unknown): v is { epoque: number; numero: number } => {
  const { epoque, numero, ...plus } = (v ?? {}) as Json;
  return [epoque, numero].every((n) => Number.isSafeInteger(n) && (n as number) >= 0) && !Object.keys(plus).length;
};
/** Le dernier rang lu, à rendre tel quel à la plateforme, ou rien. */
function depuisDe(v: unknown): { depuis?: unknown } {
  if (v === undefined || v === null) return {};
  if (!estRang(v)) throw new Refus("corps");
  return { depuis: v };
}

/** Le texte tel qu'il part : sans moitié de caractère, et coupé entre deux signes s'il est trop long. */
function preparer(v: unknown): { texte: string; coupe: boolean } {
  if (typeof v !== "string" || !v.trim()) throw new Refus("texte");
  const texte = v.toWellFormed();
  if (texte.length <= TEXTE_MAX) return { texte, coupe: false };
  const signe = new Intl.Segmenter("fr", { granularity: "grapheme" }).segment(texte).containing(TEXTE_MAX)!.index;
  // Un signe qui n'en finit pas emporterait tout le message : il se coupe entre deux caractères.
  const fin = signe > TEXTE_MAX - 100 ? signe : TEXTE_MAX;
  return { texte: texte.slice(0, fin).replace(/[\ud800-\udbff]$/, ""), coupe: true };
}

// ---------- Ce que la plateforme répond ----------

interface Lecture {
  messages: { rang: unknown; auteur: string; texte: string | null; le: number }[];
  rang: unknown;
  en_cours: boolean;
}
const estLecture = (v: unknown): v is Lecture => {
  const l = v as Lecture | null;
  return !!l && typeof l.en_cours === "boolean" && estRang(l.rang) && Array.isArray(l.messages) &&
    l.messages.every((m) => !!m && estRang(m.rang) && typeof m.auteur === "string" && typeof m.le === "number" && (m.texte === null || typeof m.texte === "string"));
};

/** Ce qu'un refus de la plateforme devient. Ce que le visiteur ne peut pas changer est une indisponibilité. */
function traduire(r: Response, motif: unknown): Refus {
  if (r.status === 429) {
    const s = r.headers.get("retry-after") ?? "";
    return new Refus("trop_vite", /^[1-9]\d{0,5}$/.test(s) ? Number(s) : 60);
  }
  if (r.status === 400 && motif === "texte") return new Refus("texte");
  if (r.status === 409 && motif === "rejeu_different") return new Refus("message");
  if (r.status === 409 && motif === "personne_bloquee") return new Refus("refuse");
  return new Refus("indisponible", undefined, `plateforme ${r.status}`);
}

// ---------- Le serveur ----------

const ROUTES: Record<string, { geste: "ouvrir" | "ecrire" | "lire"; champs: readonly string[] }> = {
  "/conversation/ouvrir": { geste: "ouvrir", champs: ["preuve"] },
  "/conversation/ecrire": { geste: "ecrire", champs: ["message", "texte", "depuis"] },
  "/conversation/lire": { geste: "lire", champs: ["depuis"] },
};

export function creerServeur({ config, biens, preuve, comptes, appeler = (r) => fetch(r), horloge = Date.now, delais }: Dependances): (requete: Request) => Promise<Response> {
  const { plateforme: p, secretsVisiteur, secretComptes } = config;
  const delai = { ...DELAIS, ...delais };
  const compteur = async (nom: string) => comptes.getByName(await empreinte(secretComptes, nom));

  /** Prendre sa part de la minute pleine en cours, la même que celle de la plateforme. */
  async function prendre(nom: string, maxima: Record<string, number>): Promise<void> {
    const maintenant = horloge();
    const fin = (Math.floor(maintenant / MINUTE) + 1) * MINUTE;
    if (!(await (await compteur(nom)).compter(maxima, maintenant, fin))) throw new Refus("trop_vite", Math.ceil((fin - maintenant) / 1_000));
  }

  async function prouver(v: unknown): Promise<void> {
    if (typeof v !== "string" || !v || v.length > PREUVE_MAX) throw new Refus("preuve");
    const lue = await avantDelai(preuve.verifier(v), delai.preuve).catch(() => {
      throw new Refus("preuve_indisponible", undefined, "service de preuve");
    });
    const maintenant = horloge();
    if (!lue || lue.hote !== new URL(config.origine).host || !(maintenant < lue.jusqua)) throw new Refus("preuve");
    if (!(await (await compteur(`preuve:${lue.id}`)).compter({ usages: 1 }, maintenant, lue.jusqua + MARGE_PREUVE_MS))) throw new Refus("preuve");
  }

  /** Un appel à la plateforme, au nom de ce visiteur, signé de neuf. Null : elle ne le connaît pas. */
  async function demander(route: "ecrire" | "lire", visiteur: Visiteur, corps: Json): Promise<Lecture | null> {
    const chemin = `/v1/site/${route}`;
    const octets = new TextEncoder().encode(JSON.stringify(corps));
    const s = await signer({ v: 1, methode: "POST", chemin, cle: p.version, destinataire: p.entreprise, id: crypto.randomUUID(), heure: horloge(), portee: "site", canal: "site", personne: visiteur.id }, octets, p.secret);
    const requete = new Request(p.adresse + chemin, {
      method: "POST",
      // Une redirection emporterait la clé ailleurs.
      redirect: "manual",
      headers: { authorization: `Bearer ${p.cle}`, "content-type": "application/json", [ENTETE_ENVELOPPE]: s.enveloppe, [ENTETE_SIGNATURE]: s.signature },
      body: octets,
    });
    const { r, lu } = await avantDelai(appeler(requete).then(async (r) => ({ r, lu: (await r.json().catch(() => null)) as Json | null })), delai.plateforme).catch(() => {
      throw new Refus("indisponible", undefined, "plateforme muette");
    });
    if (r.status === 200 && estLecture(lu)) return lu;
    if (r.status === 404 && lu?.motif === "personne_inconnue") return null;
    throw traduire(r, lu?.motif);
  }

  /** Ce que le navigateur reçoit d'une lecture : les champs nommés ici, et aucun autre. */
  const rendre = (l: Lecture): Json => ({
    messages: l.messages.map((m) => ({ rang: m.rang, auteur: m.auteur, le: m.le, morceaux: m.texte === null ? null : biens.morceaux(m.texte) })),
    rang: l.rang,
    en_cours: l.en_cours,
  });

  async function converser(requete: Request, { geste, champs }: (typeof ROUTES)[string]): Promise<Response> {
    if (requete.headers.get("origin") !== config.origine) throw new Refus("origine");
    if ((requete.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") throw new Refus("type");
    const adresse = adresseDe(requete.headers);
    if (!adresse) throw new Refus("adresse");
    const visiteur = await lireVisiteur(requete.headers.get("cookie"), secretsVisiteur, horloge());
    const ecrit = geste === "ecrire";
    // Un visiteur est neuf jusqu'à son premier message : c'est là que la plateforme le compte, et non à l'ouverture.
    const neuf = ecrit && visiteur !== null && !visiteur.connu;
    const part = (m: { appels: number; messages: number }) => ({ appels: m.appels, ...(ecrit && { messages: m.messages }) });
    const { adresse: a, ensemble: e, recents } = LIMITES;
    await prendre(`adresse:${adresse}`, { ...part(a), ...(geste === "ouvrir" && !visiteur && { ouvertures: a.ouvertures }), ...(neuf && { visiteurs: a.visiteurs }) });

    if (geste === "ouvrir") {
      const corps = await lireCorps(requete, champs);
      if (visiteur) return json({ ouvert: true }, 200);
      await prouver(corps.preuve);
      return json({ ouvert: true }, 200, { "set-cookie": await cookieDe(tirerVisiteur(horloge()), secretsVisiteur) });
    }

    if (!visiteur) throw new Refus("visiteur");
    await prendre(`visiteur:${visiteur.id}`, part(LIMITES.visiteur));
    const corps = await lireCorps(requete, champs);
    const depuis = depuisDe(corps.depuis);
    const message = corps.message;
    if (ecrit && (typeof message !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(message))) throw new Refus("corps");
    const texte = ecrit ? preparer(corps.texte) : null;
    const recent = !visiteur.connu || horloge() - visiteur.le < RECENT_MS;
    await prendre("ensemble", { ...part(e), ...(recent && { appels_recents: recents.appels, ...(ecrit && { messages_recents: recents.messages }) }), ...(neuf && { visiteurs: e.visiteurs }) });

    if (!texte) {
      const lu = await demander("lire", visiteur, depuis);
      // Il n'a pas encore écrit, ou l'entreprise l'a effacé : rien à lire.
      return json(lu ? rendre(lu) : { messages: [], rang: null, en_cours: false }, 200);
    }
    const lu = await demander("ecrire", visiteur, { message, texte: texte.texte, ...depuis });
    if (!lu) throw new Refus("indisponible", undefined, "personne inconnue");
    const pose: Record<string, string> = neuf ? { "set-cookie": await cookieDe({ ...visiteur, connu: true, le: horloge() }, secretsVisiteur) } : {};
    return json({ ...rendre(lu), coupe: texte.coupe }, 200, pose);
  }

  return async (requete) => {
    const { pathname } = new URL(requete.url);
    if (requete.method === "GET" && pathname.startsWith("/biens/")) return biens.page(pathname.slice("/biens/".length));
    const route = requete.method === "POST" ? ROUTES[pathname] : undefined;
    if (!route) return absente();
    try {
      return await converser(requete, route);
    } catch (e) {
      // Une erreur inattendue ne donne que son nom : son message peut citer ce qu'elle portait.
      const r = e instanceof Refus ? e : new Refus("indisponible", undefined, `erreur ${(e as Error)?.name ?? "inconnue"}`);
      if (r.journal) console.log(JSON.stringify({ site: r.motif, cause: r.journal }));
      return json({ refus: r.motif, contact: config.contact }, STATUTS[r.motif], r.attendre ? { "retry-after": String(r.attendre) } : {});
    }
  };
}
