// Le visiteur : un identifiant tiré au hasard, dans un cookie que le serveur signe et date. Qui connaît l'identifiant lit la conversation :
// il ne sort que dans ce cookie, que la page ne sait pas lire. Un navigateur peut écrire un cookie, pas le signer : sans preuve, il ne se
// donne pas d'identité neuve.

const NOM = "__Host-visiteur";
const DUREE_MS = 30 * 24 * 3_600_000;
/** De combien l'horloge d'une autre instance peut avancer. */
const AVANCE_MS = 60_000;
/** La version du secret, l'état, l'heure, l'identifiant, la signature. */
const FORME = /^(([1-9]\d{0,8})\.([nc])\.(\d{1,15})\.([A-Za-z0-9_-]{43}))\.([A-Za-z0-9_-]{43})$/;

export interface Visiteur {
  id: string;
  /** La plateforme a gardé un message de lui. */
  connu: boolean;
  /** L'heure de son premier message ; avant lui, celle de l'ouverture. */
  le: number;
}

const octets = (t: string) => new TextEncoder().encode(t);
const enB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const cleDe = (secret: string, usage: "sign" | "verify") => crypto.subtle.importKey("raw", octets(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
const aSigner = (charge: string) => octets(`megga-site-visiteur-v1\n${charge}`);

/** Un visiteur neuf : 256 bits tirés au hasard. */
export const tirerVisiteur = (maintenant: number): Visiteur => ({ id: enB64(crypto.getRandomValues(new Uint8Array(32))), connu: false, le: maintenant });

/** L'en-tête qui pose son cookie, signé par le secret le plus récent. */
export async function cookieDe(v: Visiteur, secrets: ReadonlyMap<number, string>): Promise<string> {
  const version = Math.max(...secrets.keys());
  const charge = `${version}.${v.connu ? "c" : "n"}.${v.le}.${v.id}`;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await cleDe(secrets.get(version)!, "sign"), aSigner(charge)));
  return `${NOM}=${charge}.${enB64(signature)}; Path=/; Max-Age=${DUREE_MS / 1_000}; Secure; HttpOnly; SameSite=Strict`;
}

/** Le visiteur du cookie, si ce serveur l'a signé et que sa date vaut encore. Deux cookies du même nom n'en désignent aucun. */
export async function lireVisiteur(entete: string | null, secrets: ReadonlyMap<number, string>, maintenant: number): Promise<Visiteur | null> {
  const siens = (entete ?? "").split(";").map((c) => c.trim()).filter((c) => c.startsWith(`${NOM}=`));
  const lu = siens.length === 1 ? FORME.exec(siens[0].slice(NOM.length + 1)) : null;
  if (!lu) return null;
  const [, charge, version, etat, heure, id, signature] = lu;
  const secret = secrets.get(Number(version));
  if (!secret || !(await crypto.subtle.verify("HMAC", await cleDe(secret, "verify"), deB64(signature), aSigner(charge)))) return null;
  const le = Number(heure);
  if (le > maintenant + AVANCE_MS || maintenant >= le + DUREE_MS) return null;
  return { id, connu: etat === "c", le };
}
