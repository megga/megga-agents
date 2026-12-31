// Le chiffrement par titulaire (docs/clone-agent/13, « La sécurité, couche par couche »).
//
// Chaque titulaire a une clé de données (AES-256-GCM), tirée à son inscription. Elle est gardée dans sa propre
// instance, enveloppée par la clé de sa zone (un secret du Worker, jamais dans la base). Chaque champ chiffré porte
// en données associées l'identifiant du titulaire et l'endroit où il est rangé : une valeur recopiée ailleurs, ou
// chez un autre titulaire, ne se déchiffre pas. Effacer le titulaire détruit la clé enveloppée avec ses données.

const enc = new TextEncoder();
const octets = (s: string) => new Uint8Array(enc.encode(s));
// Le texte ressort tel qu'il est entré : sans ignoreBOM, une marque U+FEFF en tête disparaîtrait.
const dec = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });

function b64(o: Uint8Array): string {
  // Par tranches : un fil de tâche chiffré peut peser des centaines de kilo-octets.
  let bin = "";
  for (let i = 0; i < o.length; i += 0x8000) bin += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function deB64(s: string): Uint8Array<ArrayBuffer> {
  const n = s.replaceAll("-", "+").replaceAll("_", "/");
  const bin = atob(n + "=".repeat((4 - (n.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function cleAes(brute: Uint8Array<ArrayBuffer>, usages: ("encrypt" | "decrypt")[]): Promise<CryptoKey> {
  if (brute.length !== 32) throw new Error("une clé AES-256 fait 32 octets");
  return crypto.subtle.importKey("raw", brute, "AES-GCM", false, usages);
}

async function scellerAvec(cle: CryptoKey, clair: Uint8Array<ArrayBuffer>, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, cle, clair));
  const tout = new Uint8Array(12 + ct.length);
  tout.set(iv);
  tout.set(ct, 12);
  return "c1." + b64(tout);
}

async function ouvrirAvec(cle: CryptoKey, scelle: string, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!scelle.startsWith("c1.")) throw new Error("format chiffré inconnu");
  const tout = deB64(scelle.slice(3));
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: tout.slice(0, 12), additionalData: enc.encode(aad) }, cle, tout.slice(12)));
}

/**
 * La variante binaire (lot D, les fichiers des documents) : l'octet de version 1, le vecteur d'initialisation, puis le
 * chiffré ; les mêmes données associées que le texte, sans passer par le base64 (un tiers de place en moins).
 */
async function scellerOctets(cle: CryptoKey, clair: Uint8Array<ArrayBuffer>, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, cle, clair));
  const tout = new Uint8Array(13 + ct.length);
  tout[0] = 1;
  tout.set(iv, 1);
  tout.set(ct, 13);
  return tout;
}

async function ouvrirOctets(cle: CryptoKey, scelle: Uint8Array, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  if (scelle[0] !== 1 || scelle.length < 13) throw new Error("format chiffré inconnu");
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: scelle.slice(1, 13), additionalData: enc.encode(aad) }, cle, scelle.slice(13)));
}

/** Une nouvelle clé de données, enveloppée par la clé de la zone (base64url de 32 octets). */
export async function nouvelleCleEnveloppee(cleZone: string, titulaire: string): Promise<string> {
  const dek = crypto.getRandomValues(new Uint8Array(32));
  const kek = await cleAes(deB64(cleZone), ["encrypt"]);
  return scellerAvec(kek, dek, `cle:${titulaire}`);
}

/**
 * Réenvelopper la clé de données d'un titulaire avec une nouvelle clé de zone (rotation) : les données ne changent pas,
 * seule l'enveloppe de leur clé.
 */
export async function reenvelopper(ancienneZone: string, nouvelleZone: string, enveloppe: string, titulaire: string): Promise<string> {
  const dek = await ouvrirAvec(await cleAes(deB64(ancienneZone), ["decrypt"]), enveloppe, `cle:${titulaire}`);
  return scellerAvec(await cleAes(deB64(nouvelleZone), ["encrypt"]), dek, `cle:${titulaire}`);
}

/**
 * Les clés d'une zone, lues dans son secret : « v2:…,v1:… », la première étant la courante ; une clé seule, sans
 * version, est la v1. Une rotation ajoute la nouvelle clé en tête et garde l'ancienne jusqu'à ce que chaque instance ait
 * réenveloppé sa clé (docs/clone-agent/15-deploiement.md).
 */
export function clesDeZone(brut: string | undefined): { courante: string; cles: Record<string, string> } | null {
  const entrees = (brut ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!entrees.length) return null;
  const cles: Record<string, string> = {};
  const versions: string[] = [];
  for (const e of entrees) {
    const [v, cle] = e.includes(":") ? (e.split(":", 2) as [string, string]) : ["v1", e];
    // Une clé mal formée (vide, tronquée) est écartée : elle ne doit jamais devenir la courante.
    let valide = false;
    try {
      valide = /^v\d+$/.test(v) && deB64(cle).length === 32;
    } catch {
      valide = false;
    }
    if (!valide) {
      // Saisie à l'envers (« <clé>:v2 »), la version serait la clé : seule une vraie version va au journal.
      console.log(JSON.stringify({ porte: "cle-de-zone-ecartee", version: /^v\d+$/.test(v) ? v : "illisible" }));
      continue;
    }
    cles[v] = cle;
    versions.push(v);
  }
  return versions.length ? { courante: versions[0], cles } : null;
}

/** Les opérations de chiffrement d'un titulaire, sa clé ouverte en mémoire seulement. */
export class Coffre {
  private constructor(
    private readonly cle: CryptoKey,
    private readonly titulaire: string,
  ) {}

  static async ouvrir(cleZone: string, enveloppe: string, titulaire: string): Promise<Coffre> {
    const kek = await cleAes(deB64(cleZone), ["decrypt"]);
    const dek = await ouvrirAvec(kek, enveloppe, `cle:${titulaire}`);
    return new Coffre(await cleAes(dek, ["encrypt", "decrypt"]), titulaire);
  }

  chiffrer(texte: string, ou: string): Promise<string> {
    return scellerAvec(this.cle, octets(texte), `${this.titulaire}|${ou}`);
  }

  async dechiffrer(scelle: string, ou: string): Promise<string> {
    return dec.decode(await ouvrirAvec(this.cle, scelle, `${this.titulaire}|${ou}`));
  }

  chiffrerOctets(clair: Uint8Array<ArrayBuffer>, ou: string): Promise<Uint8Array<ArrayBuffer>> {
    return scellerOctets(this.cle, clair, `${this.titulaire}|${ou}`);
  }

  dechiffrerOctets(scelle: Uint8Array, ou: string): Promise<Uint8Array<ArrayBuffer>> {
    return ouvrirOctets(this.cle, scelle, `${this.titulaire}|${ou}`);
  }
}

/** HMAC-SHA256 en hexadécimal (adresse des instances, empreinte des courriels, signatures). */
export async function hmac(cle: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
  return [...sig].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Comparaison à temps constant de deux chaînes hexadécimales. */
export function egal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export { b64, deB64 };
