// Le client du système de l'agence : le seul endroit de l'intégration qui appelle `fetch`. Une seule adresse, celle de la clé
// du titulaire, suivie de « /courtier » ; la clé en « Bearer », jamais dans l'adresse. Il passe par le `fetch` filtré du Worker
// (applications/src/creer.ts). Le service parle le JSON-RPC du protocole MCP : `tools/list`, `tools/call`. Un fichier a sa propre
// adresse, « /courtier/fichiers », et part seul.

import type { IssueDepot, RefusDepot } from "../../../../commun/applications";
import { Injoignable, RienEnvoye } from "../../../src/moteur";

/** La clé du titulaire : l'adresse du service et le secret du courtier. */
export type Cle = { adresse: string; cle: string };
export type Objet = Record<string, unknown>;

/**
 * Le délai d'une requête : au-dessus des quinze secondes pendant lesquelles le service attend ses dossiers, et tel que deux
 * requêtes tiennent dans celui de l'action (applications/src/moteur.ts, DELAI_ACTION, 60 s).
 */
const DELAI = 25_000;
/** Celui d'un fichier de quinze mégaoctets : plus long, et toujours sous celui de l'action. */
const DELAI_FICHIER = 50_000;
/** Ce qu'un refus du service dit du fichier : ses octets, son poids, son type. */
const REFUS_FICHIER: Readonly<Record<number, RefusDepot>> = { 400: "illisible", 413: "poids", 415: "type" };
/** Le texte d'une erreur du service rendu au plus long. */
const ERREUR_MAX = 300;
/** L'en-tête d'une écriture : l'identifiant du « oui » du titulaire (commun/applications.ts, exigeOui). */
const ENTETE_OUI = "megga-accord";

export const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objet) : {});

/** Une requête et son statut ; `json` absent si le corps n'en est pas. Sans réponse, l'erreur remonte telle quelle. */
async function requete(cle: Cle, methode: "tools/list" | "tools/call", params: Objet, oui?: string): Promise<{ statut: number; json?: unknown }> {
  const r = await fetch(`${cle.adresse.replace(/\/+$/, "")}/courtier`, {
    method: "POST",
    headers: { authorization: `Bearer ${cle.cle}`, "content-type": "application/json", accept: "application/json", ...(oui === undefined ? {} : { [ENTETE_OUI]: oui }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: methode, params }),
    signal: AbortSignal.timeout(DELAI),
  });
  const texte = await r.text();
  try {
    return { statut: r.status, json: JSON.parse(texte) as unknown };
  } catch {
    return { statut: r.status };
  }
}

/** La clé est-elle acceptée ? La liste des gestes : 401, non ; tout ce qui n'est ni elle ni un 401 ne dit rien de la clé. */
export async function accepte(cle: Cle): Promise<boolean> {
  const r = await requete(cle, "tools/list", {}).catch(() => {
    throw new Injoignable(0);
  });
  if (r.statut === 401) return false;
  if (r.statut === 200 && Array.isArray(objet(objet(r.json).result).tools)) return true;
  throw new Injoignable(r.statut);
}

/**
 * Ce qu'un appel a donné : `rendu`, la réponse du geste ; `refuse`, ses arguments hors du contrat ; `statut`, un refus certain
 * (rien n'est fait) ; `perdu`, aucune réponse sûre : une écriture a pu se faire.
 */
type Issue = { genre: "rendu"; rendu: Objet } | { genre: "refuse"; message: string } | { genre: "statut"; statut: number } | { genre: "perdu"; statut?: number };

async function essayer(cle: Cle, geste: string, args: Objet, oui?: string): Promise<Issue> {
  const r = await requete(cle, "tools/call", { name: geste, arguments: args }, oui).catch(() => null);
  if (!r) return { genre: "perdu" };
  // 503 : le service est fermé ou mal réglé, rien n'est lu ni écrit. Un autre 5xx, ou un 408 : on ne sait pas.
  if (r.statut !== 200) return (r.statut >= 500 && r.statut !== 503) || r.statut === 408 ? { genre: "perdu", statut: r.statut } : { genre: "statut", statut: r.statut };
  const { error, result } = objet(r.json);
  if (objet(error).code === -32602) {
    const m = objet(error).message;
    return { genre: "refuse", message: typeof m === "string" ? m.replace(/\s+/g, " ").trim().slice(0, ERREUR_MAX) : "" };
  }
  const rendu = objet(result).structuredContent;
  // `isError` : les dossiers de l'agence n'ont pas répondu.
  if (objet(result).isError === true || !rendu || typeof rendu !== "object" || Array.isArray(rendu)) return { genre: "perdu", statut: 200 };
  return { genre: "rendu", rendu: rendu as Objet };
}

/** Des arguments hors du contrat : rien n'est fait. */
export class Refuses extends RienEnvoye {}

/**
 * L'erreur d'un refus certain. Un 401 dit une clé refusée, mais aussi un corps trop long ou trop lent : la clé est relue, seule
 * une clé refusée rend « à rebrancher ». Sinon l'erreur porte un 400 : sans statut à elle, le moteur reprendrait le 401 vu par la
 * sortie (applications/src/moteur.ts, executer). 403 : ce courtier n'a pas ce geste.
 */
async function certaine(cle: Cle, r: Exclude<Issue, { genre: "rendu" | "perdu" }>): Promise<Error> {
  if (r.genre === "refuse") return new Refuses(`The agency system refused the arguments, nothing was done${r.message ? `: ${r.message}` : "."}`);
  if (r.statut === 401 && (await accepte(cle).catch(() => true))) return new RienEnvoye("The agency system refused the request (too long or too slow). Nothing was done.", 400);
  if (r.statut === 401 || r.statut === 403) return Object.assign(new Error(`Agency system error ${r.statut}`), { status: r.statut });
  return new RienEnvoye(r.statut === 503 ? "The agency system is closed for now. Nothing was done." : `Agency system error ${r.statut}. Nothing was done.`);
}

/** Une lecture : la réponse du geste. « Introuvable » (`trouve: false`) est une réponse. */
export async function lire(cle: Cle, geste: string, args: Objet): Promise<Objet> {
  const r = await essayer(cle, geste, args);
  if (r.genre === "rendu") return r.rendu;
  if (r.genre !== "perdu") throw await certaine(cle, r);
  throw new RienEnvoye("The agency system did not answer. Nothing was read.");
}

/**
 * Une écriture, avec l'identifiant du « oui ». Le service n'écrit qu'une fois par identifiant, et rend sa première réponse à la
 * même demande : sans réponse sûre, elle est redemandée une fois, à l'identique. `fait: false` : rien n'est écrit, et
 * l'identifiant n'a pas servi ; l'erreur dit le motif. Toujours sans réponse sûre : l'erreur d'un 504, que le moteur dit
 * incertaine.
 */
export async function ecrire(cle: Cle, oui: unknown, geste: string, args: Objet): Promise<Objet> {
  if (typeof oui !== "string") throw new RienEnvoye("No approval: nothing was sent.");
  let r = await essayer(cle, geste, args, oui);
  if (r.genre === "perdu") {
    r = await essayer(cle, geste, args, oui);
    if (r.genre === "statut") r = { genre: "perdu" };
  }
  if (r.genre === "perdu" || (r.genre === "rendu" && typeof r.rendu.fait !== "boolean")) throw Object.assign(new Error("The agency system did not answer"), { status: 504 });
  if (r.genre !== "rendu") throw await certaine(cle, r);
  if (r.rendu.fait === true) return r.rendu;
  const motif = typeof r.rendu.motif === "string" && /^[a-z_]{1,60}$/.test(r.rendu.motif) ? r.rendu.motif : "unknown";
  throw new RienEnvoye(`Refused by the agency system, nothing was changed. Reason: ${motif}`);
}

/**
 * Un fichier déposé, rattaché à rien : le corps est le fichier seul, et sa longueur part avec lui (un corps en octets, jamais un
 * flux). Le service l'efface s'il n'est pas rattaché dans les vingt-quatre heures ; il se redépose sans risque. Un 401 qui ne
 * vient pas de la clé (un corps trop lent) est relu comme pour une écriture.
 */
export async function deposer(cle: Cle, type: string, octets: Uint8Array): Promise<IssueDepot> {
  const r = await fetch(`${cle.adresse.replace(/\/+$/, "")}/courtier/fichiers`, {
    method: "POST",
    headers: { authorization: `Bearer ${cle.cle}`, "content-type": type, accept: "application/json" },
    body: octets as Uint8Array<ArrayBuffer>,
    signal: AbortSignal.timeout(DELAI_FICHIER),
  });
  if (r.status === 201) {
    const fichier = objet(await r.json().catch(() => null)).fichier;
    if (typeof fichier === "string") return { fichier };
    throw new Error("The agency system did not answer");
  }
  if (Object.hasOwn(REFUS_FICHIER, r.status)) return { refus: REFUS_FICHIER[r.status] };
  if (r.status === 401 && (await accepte(cle).catch(() => true))) throw new Error("The agency system did not answer");
  throw Object.assign(new Error(`Agency system error ${r.status}`), { status: r.status });
}
