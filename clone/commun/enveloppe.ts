// L'enveloppe signée des échanges avec le système d'une entreprise (plan 26.E, E3 ; le contrat : docs/clone-agent/32-contrat-gestes.md).
// La même dans les deux sens. Elle voyage en deux en-têtes : l'enveloppe, un JSON en base64url, et sa signature, HMAC-SHA-256 à secret
// partagé sur l'enveloppe telle qu'elle est écrite et sur l'empreinte des octets du corps. Rien n'est remis en forme avant de signer
// ou de vérifier : les deux côtés lisent les mêmes octets. Les cas partagés sont dans enveloppe.cas.json.
//
// Ce fichier ne lit ni base ni secret du Worker, et ne retient pas les appels vus : c'est au receveur.

export const ENTETE_ENVELOPPE = "megga-enveloppe";
export const ENTETE_SIGNATURE = "megga-signature";
/** De combien l'heure d'un appel peut s'écarter de celle du receveur, en retard comme en avance. */
export const FENETRE_MS = 5 * 60_000;
const ENVELOPPE_MAX = 4_000;

export interface Enveloppe {
  v: 1;
  methode: "POST" | "GET";
  chemin: string;
  /** La version du secret qui signe. */
  cle: number;
  /** L'adresse déclarée de l'entreprise quand la plateforme appelle, l'identifiant de l'entreprise dans l'autre sens. */
  destinataire: string;
  /** L'identifiant de l'appel, jamais réemployé : 16 à 64 lettres, chiffres, tirets. */
  id: string;
  /** L'heure du départ, en millisecondes. */
  heure: number;
  /** Vers l'entreprise, le rôle de la personne ; vers la plateforme, la portée de la clé d'entrée. */
  portee: string;
  /** Vides quand l'appel ne concerne aucune personne (la lecture de la liste des gestes). */
  canal: string;
  personne: string;
}

const CHAMPS = ["v", "methode", "chemin", "cle", "destinataire", "id", "heure", "portee", "canal", "personne"] as const;

const octets = (t: string) => new TextEncoder().encode(t);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (o) => o.toString(16).padStart(2, "0")).join("");
const enB64 = (b: Uint8Array) => btoa(Array.from(b, (o) => String.fromCharCode(o)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const aSigner = async (enveloppe: string, corps: Uint8Array) => octets(`megga-enveloppe-v1\n${enveloppe}\n${hex(await crypto.subtle.digest("SHA-256", corps as Uint8Array<ArrayBuffer>))}`);
const cleDe = (secret: string, usage: "sign" | "verify") => crypto.subtle.importKey("raw", octets(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);

/** L'enveloppe et sa signature, prêtes pour les deux en-têtes. */
export async function signer(e: Enveloppe, corps: Uint8Array, secret: string): Promise<{ enveloppe: string; signature: string }> {
  if (!secret) throw new Error("secret absent");
  const enveloppe = enB64(octets(JSON.stringify(Object.fromEntries(CHAMPS.map((k) => [k, e[k]])))));
  if (!lireEnveloppe(enveloppe)) throw new Error("enveloppe invalide");
  return { enveloppe, signature: `v1=${hex(await crypto.subtle.sign("HMAC", await cleDe(secret, "sign"), await aSigner(enveloppe, corps)))}` };
}

/** L'enveloppe lue, si elle a exactement sa forme ; elle n'est pas encore vérifiée. */
export function lireEnveloppe(brut: string): Enveloppe | null {
  if (!brut || brut.length > ENVELOPPE_MAX || !/^[A-Za-z0-9_-]+$/.test(brut)) return null;
  let e: Enveloppe;
  try {
    const lus = Uint8Array.from(atob(brut.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    e = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(lus)) as Enveloppe;
  } catch {
    return null;
  }
  if (!e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).length !== CHAMPS.length || !CHAMPS.every((k) => Object.hasOwn(e, k))) return null;
  const texte = (v: unknown, max: number) => typeof v === "string" && v.length <= max && !/[\p{Cc}]/u.test(v) && v.isWellFormed();
  const bonne =
    e.v === 1 &&
    (e.methode === "POST" || e.methode === "GET") &&
    texte(e.chemin, 500) && e.chemin.startsWith("/") &&
    Number.isSafeInteger(e.cle) && e.cle >= 1 &&
    texte(e.destinataire, 500) && !!e.destinataire &&
    typeof e.id === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(e.id) &&
    Number.isSafeInteger(e.heure) && e.heure > 0 &&
    typeof e.portee === "string" && /^[a-z_]{0,40}$/.test(e.portee) &&
    typeof e.canal === "string" && /^[a-z_]{0,20}$/.test(e.canal) &&
    texte(e.personne, 200) &&
    (e.canal === "") === (e.personne === "");
  return bonne ? e : null;
}

/** Pourquoi un appel est refusé, dans l'ordre où les conditions se lisent. */
export type RefusEnveloppe = "forme" | "cle" | "signature" | "destinataire" | "route" | "heure";

export interface AVerifier {
  enveloppe: string;
  signature: string;
  corps: Uint8Array;
  /** La requête telle qu'elle est arrivée. */
  methode: string;
  chemin: string;
  destinataire: string;
  maintenant: number;
  /** Les secrets tenus, par version : deux pendant une rotation. */
  secrets: ReadonlyMap<number, string>;
}

/** Vérifier un appel reçu. Reste au receveur, juste après : refuser un identifiant déjà vu, et le garder jusqu'à `heure + FENETRE_MS`. */
export async function verifierEnveloppe(a: AVerifier): Promise<{ enveloppe: Enveloppe } | { refus: RefusEnveloppe }> {
  const e = lireEnveloppe(a.enveloppe);
  const s = /^v1=([0-9a-f]{64})$/.exec(a.signature);
  if (!e || !s) return { refus: "forme" };
  const secret = a.secrets.get(e.cle);
  if (!secret) return { refus: "cle" };
  const signature = Uint8Array.from(s[1].match(/../g)!, (x) => parseInt(x, 16));
  if (!(await crypto.subtle.verify("HMAC", await cleDe(secret, "verify"), signature, await aSigner(a.enveloppe, a.corps)))) return { refus: "signature" };
  if (e.destinataire !== a.destinataire) return { refus: "destinataire" };
  if (e.methode !== a.methode || e.chemin !== a.chemin) return { refus: "route" };
  if (Math.abs(a.maintenant - e.heure) > FENETRE_MS) return { refus: "heure" };
  return { enveloppe: e };
}
