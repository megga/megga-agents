// Le chiffrement par enveloppe des exports, en Node : le format exact de noyau/sauvegarde.py (ADR-013).
//
// Une clé de données (32 octets) tirée pour chaque export chiffre le contenu en AES-256-GCM, par morceaux de 1 Mio : le
// numéro du morceau et un drapeau « dernier » dans le nonce, l'empreinte SHA-256 de l'en-tête en données associées. Un
// morceau abîmé, enlevé, déplacé ou ajouté se voit. La clé de données est enveloppée pour la clé publique de MEGGA
// (X25519, une clé éphémère par export, HKDF-SHA256, AES-256-GCM).
//
// Ce module ne sait pas ouvrir une enveloppe : la clé privée ne touche jamais la plateforme. Il chiffre avec la clé
// publique seule, et déchiffre avec une clé de données remise (le cas d'une restauration).
//
// Rien ici ne dépend de Next ni d'un paquet : node:crypto seulement.

import { createCipheriv, createDecipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";

export const MAGIE = Buffer.from("MEGGA-SAUVEGARDE\n");
export const FORMAT = 1;
export const ALG = "X25519-HKDF-SHA256-AES256GCM";
export const MORCEAU = 1 << 20;
export const SCEAU = 16;
export const ENTETE_MAX = 16 * 1024;
const INFO_ENVELOPPE = Buffer.from("megga sauvegarde 1 enveloppe");
const AAD_CLE = Buffer.from("megga sauvegarde 1 cle de donnees");
const HEX64 = /^[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Une sauvegarde ou une restauration refusée : le message ne porte ni contenu, ni clé. */
export class ErreurSauvegarde extends Error {
  constructor(message) {
    super(message);
    this.name = "ErreurSauvegarde";
  }
}

function deBase64(texte, longueur) {
  const s = typeof texte === "string" ? texte.trim() : "";
  if (!s || s.length % 4 !== 0 || !BASE64.test(s)) throw new ErreurSauvegarde("base64 invalide");
  const o = Buffer.from(s, "base64");
  if (longueur !== undefined && o.length !== longueur) throw new ErreurSauvegarde("longueur de clé invalide");
  return o;
}

/** La clé publique des sauvegardes : 32 octets X25519 en base64 (MEGGA_SAUVEGARDES_CLE, posée par l'objet). */
export function lirePublique(texte) {
  return deBase64(texte, 32);
}

/** L'identifiant d'une clé publique : les 16 premiers chiffres de son SHA-256. */
export function identifiant(publique) {
  return createHash("sha256").update(publique).digest("hex").slice(0, 16);
}

/** La clé de données remise pour une restauration : 32 octets en hexadécimal. */
export function lireCleDonnees(hexa) {
  const s = typeof hexa === "string" ? hexa.trim() : "";
  if (!HEX64.test(s)) throw new ErreurSauvegarde("clé de données attendue : 32 octets en hexadécimal");
  return Buffer.from(s, "hex");
}

function nonce(n, dernier) {
  const o = Buffer.alloc(12);
  // Le numéro du morceau sur 11 octets, gros-boutiste ; les 5 premiers restent nuls (2^48 morceaux au plus).
  o.writeUIntBE(n, 5, 6);
  o[11] = dernier ? 1 : 0;
  return o;
}

function sceller(cle, iv, clair, aad) {
  const c = createCipheriv("aes-256-gcm", cle, iv);
  c.setAAD(aad);
  return Buffer.concat([c.update(clair), c.final(), c.getAuthTag()]);
}

function ouvrir(cle, iv, chiffre, aad) {
  if (chiffre.length < SCEAU) throw new Error("trop court");
  const d = createDecipheriv("aes-256-gcm", cle, iv, { authTagLength: SCEAU });
  d.setAAD(aad);
  d.setAuthTag(chiffre.subarray(chiffre.length - SCEAU));
  return Buffer.concat([d.update(chiffre.subarray(0, chiffre.length - SCEAU)), d.final()]);
}

/** Le JSON de l'en-tête comme Python l'écrit (clés triées, sans espace, ASCII seul). */
function jsonTrie(objet) {
  const cles = Object.keys(objet).sort();
  const texte = `{${cles.map((k) => `${JSON.stringify(k)}:${JSON.stringify(objet[k])}`).join(",")}}`;
  if (!/^[\x20-\x7e]*$/.test(texte)) throw new ErreurSauvegarde("en-tête : ASCII seulement");
  return texte;
}

/**
 * Le chiffrement d'un export : `entete` (à écrire d'abord), puis ecrire() et finir(), qui rendent les octets chiffrés.
 * La clé de données ne sort jamais de l'objet.
 */
export class Chiffrement {
  #cle;
  #aad;
  #n = 0;
  #tampon = [];
  #taille = 0;
  #fini = false;

  constructor(publique, meta = {}) {
    if (!Buffer.isBuffer(publique) || publique.length !== 32) throw new ErreurSauvegarde("longueur de clé invalide");
    for (const [k, v] of Object.entries(meta)) if (typeof v !== "string" && typeof v !== "number") throw new ErreurSauvegarde(`en-tête : ${k} invalide`);
    const destinataire = createPublicKey({ key: { kty: "OKP", crv: "X25519", x: publique.toString("base64url") }, format: "jwk" });
    const ephemere = generateKeyPairSync("x25519");
    const eph = Buffer.from(ephemere.publicKey.export({ format: "jwk" }).x, "base64url");
    let partage;
    try {
      partage = diffieHellman({ privateKey: ephemere.privateKey, publicKey: destinataire });
    } catch {
      throw new ErreurSauvegarde("clé publique refusée");
    }
    // Un point d'ordre faible donne un secret nul : refusé, comme le fait `cryptography`.
    if (partage.every((o) => o === 0)) throw new ErreurSauvegarde("clé publique refusée");
    const kek = Buffer.from(hkdfSync("sha256", partage, Buffer.concat([eph, publique]), INFO_ENVELOPPE, 32));
    this.#cle = randomBytes(32);
    const iv = randomBytes(12);
    const enveloppe = Buffer.concat([iv, sceller(kek, iv, this.#cle, AAD_CLE)]);
    const entete = { ...meta, format: FORMAT, alg: ALG, cle: identifiant(publique), ephemere: eph.toString("base64"), enveloppe: enveloppe.toString("base64"), morceau: MORCEAU };
    this.entete = Buffer.concat([MAGIE, Buffer.from(`${jsonTrie(entete)}\n`)]);
    if (this.entete.length > ENTETE_MAX) throw new ErreurSauvegarde("en-tête trop long");
    this.#aad = createHash("sha256").update(this.entete).digest();
    this.octets = this.entete.length;
  }

  #morceau(clair, dernier) {
    const chiffre = sceller(this.#cle, nonce(this.#n, dernier), clair, this.#aad);
    this.#n += 1;
    this.octets += chiffre.length;
    return chiffre;
  }

  /** Les morceaux pleins prêts à partir. Un morceau plein ne part que si d'autres octets le suivent. */
  ecrire(octets) {
    if (this.#fini) throw new ErreurSauvegarde("chiffrement déjà fini");
    if (octets.length) {
      this.#tampon.push(octets);
      this.#taille += octets.length;
    }
    const sortie = [];
    if (this.#taille > MORCEAU) {
      let tout = Buffer.concat(this.#tampon);
      while (tout.length > MORCEAU) {
        sortie.push(this.#morceau(tout.subarray(0, MORCEAU), false));
        tout = tout.subarray(MORCEAU);
      }
      this.#tampon = [Buffer.from(tout)];
      this.#taille = tout.length;
    }
    return sortie;
  }

  /** Le dernier morceau (même vide, même plein), marqué « dernier ». */
  finir() {
    if (this.#fini) throw new ErreurSauvegarde("chiffrement déjà fini");
    this.#fini = true;
    const dernier = this.#morceau(Buffer.concat(this.#tampon), true);
    this.#tampon = [];
    this.#cle.fill(0);
    return dernier;
  }
}

/** Un flux d'octets clairs (itérable asynchrone) rendu chiffré : l'en-tête, puis les morceaux. */
export async function* chiffrer(source, publique, meta = {}) {
  const c = new Chiffrement(publique, meta);
  yield c.entete;
  for await (const bloc of source) for (const m of c.ecrire(Buffer.from(bloc))) yield m;
  yield c.finir();
}

/** Lit exactement ce qu'il faut d'un flux d'octets, et garde le reste. */
class Lecteur {
  #it;
  #tampon = Buffer.alloc(0);
  #fini = false;

  constructor(source) {
    // Un flux (une réponse de fetch, un fichier) ou une simple liste de blocs.
    this.#it = source[Symbol.asyncIterator]?.() ?? source[Symbol.iterator]();
  }

  async #encore() {
    if (this.#fini) return false;
    const { value, done } = await this.#it.next();
    if (done) {
      this.#fini = true;
      return false;
    }
    if (value.length) this.#tampon = this.#tampon.length ? Buffer.concat([this.#tampon, value]) : Buffer.from(value);
    return true;
  }

  /** Jusqu'à n octets ; moins seulement à la fin du flux. */
  async lire(n) {
    while (this.#tampon.length < n && (await this.#encore()));
    const o = this.#tampon.subarray(0, n);
    this.#tampon = this.#tampon.subarray(o.length);
    return o;
  }

  /** Une ligne, saut compris, de `max` octets au plus ; sans saut à la fin si le flux finit avant ou si elle est trop longue. */
  async ligne(max) {
    for (;;) {
      const i = this.#tampon.indexOf(10);
      if (i >= 0 && i < max) {
        const o = this.#tampon.subarray(0, i + 1);
        this.#tampon = this.#tampon.subarray(i + 1);
        return o;
      }
      if (this.#tampon.length >= max || !(await this.#encore())) {
        const o = this.#tampon.subarray(0, max);
        this.#tampon = this.#tampon.subarray(o.length);
        return o;
      }
    }
  }

  async fermer() {
    await this.#it.return?.();
  }
}

async function enteteDe(lecteur) {
  const magie = await lecteur.lire(MAGIE.length);
  if (!magie.equals(MAGIE)) throw new ErreurSauvegarde("ce n'est pas une sauvegarde chiffrée de MEGGA");
  const ligne = await lecteur.ligne(ENTETE_MAX);
  if (ligne[ligne.length - 1] !== 10) throw new ErreurSauvegarde("en-tête tronqué");
  let entete;
  try {
    entete = JSON.parse(ligne.toString("utf8"));
  } catch {
    throw new ErreurSauvegarde("en-tête illisible");
  }
  if (entete === null || typeof entete !== "object" || entete.format !== FORMAT || entete.alg !== ALG || entete.morceau !== MORCEAU)
    throw new ErreurSauvegarde("format de sauvegarde inconnu");
  return { entete, aad: createHash("sha256").update(magie).update(ligne).digest() };
}

/** L'en-tête d'un export chiffré, lu en tête d'un flux d'octets (le reste du flux n'est pas lu). */
export async function lireEntete(source) {
  const lecteur = new Lecteur(source);
  try {
    return (await enteteDe(lecteur)).entete;
  } finally {
    await lecteur.fermer();
  }
}

/**
 * Le contenu clair d'un export chiffré, morceau par morceau, avec sa clé de données (un Buffer de 32 octets).
 * Un morceau abîmé, enlevé, échangé ou ajouté, un en-tête retouché, une mauvaise clé : ErreurSauvegarde.
 * Chaque morceau rendu est authentifié, mais l'export n'est entier qu'à la fin du flux : qui s'en sert ne doit rien
 * tenir pour acquis avant.
 */
export async function* dechiffrer(source, donnees) {
  if (!Buffer.isBuffer(donnees) || donnees.length !== 32) throw new ErreurSauvegarde("clé de données invalide");
  const lecteur = new Lecteur(source);
  try {
    const { aad } = await enteteDe(lecteur);
    const plein = MORCEAU + SCEAU;
    let n = 0;
    let courant = await lecteur.lire(plein);
    for (;;) {
      const apres = courant.length === plein ? await lecteur.lire(plein) : Buffer.alloc(0);
      const dernier = apres.length === 0;
      let clair;
      try {
        clair = ouvrir(donnees, nonce(n, dernier), courant, aad);
      } catch {
        throw new ErreurSauvegarde("morceau refusé : export abîmé, tronqué, ou mauvaise clé de données");
      }
      n += 1;
      if (clair.length) yield clair;
      if (dernier) return;
      courant = apres;
    }
  } finally {
    await lecteur.fermer();
  }
}
