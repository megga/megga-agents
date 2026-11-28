// Le registre d'effacements d'une cellule (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, 5.9 ; ADR-014).
//
// Une demande d'effacement d'une personne entre ici avant d'être faite dans la base (noyau/effacement.py) : sous une
// empreinte HMAC-SHA256 de son identifiant, à clé, jamais sous le numéro. La clé, tirée au premier effacement, vit dans le
// stockage de l'objet (un jeton d'administration changé ne rend pas le registre illisible). Le registre est rejoué par
// l'amorce après chaque restauration (au démarrage, à un instant donné, depuis un export) et après un retour arrière, et
// joint à chaque export, chiffré avec lui : une personne effacée ne revient jamais par une copie.
//
// Une entrée par clé du stockage (« effacement:<empreinte> »), avec l'heure de la demande : le rejeu n'efface que les
// lignes d'avant cette heure (plus une marge), jamais ce qu'une personne effacée a écrit en revenant plus tard
// (relecture de la phase 3). Le registre grandit sans peser sur l'état de la recopie, relu à chaque écriture de la réserve.
//
// Joint à un export, le registre part sans sa clé en clair : la clé est scellée pour la clé publique des sauvegardes
// (X25519, HKDF-SHA256, AES-256-GCM, comme noyau/sauvegarde.py), que seule la clé privée, hors de la plateforme, ouvre.

const PREFIXE = "effacement:";
const CLE = "effacements_cle";
// Au-delà, une alerte : un registre aussi long dit un abus ou une erreur, et l'amorce le relit à chaque démarrage.
export const EFFACEMENTS_ALERTE = 10_000;

const hexa = (o) => [...new Uint8Array(o)].map((x) => x.toString(16).padStart(2, "0")).join("");
const deHexa = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));

/** L'empreinte d'une personne : HMAC-SHA256 de son identifiant (UTF-8) sous la clé (hexadécimal), comme noyau/effacement.py. */
export async function empreinte(cle, personne) {
  const k = await crypto.subtle.importKey("raw", deHexa(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hexa(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(personne)));
}

export class Registre {
  /** `stockage` : celui de l'objet (get, put, list). */
  constructor(stockage, { maintenant = () => Date.now() } = {}) {
    this.stockage = stockage;
    this.maintenant = maintenant;
  }

  /** La clé du registre, tirée au premier usage. */
  async cle() {
    let cle = await this.stockage.get(CLE);
    if (!cle) {
      cle = hexa(crypto.getRandomValues(new Uint8Array(32)));
      await this.stockage.put(CLE, cle);
    }
    return cle;
  }

  /**
   * Inscrit une personne ; rend { empreinte, nouvelle } (jamais le numéro). L'heure est celle de la dernière demande :
   * une personne effacée, revenue, puis effacée de nouveau, l'est jusqu'à cette dernière demande (seconde relecture de la
   * phase 3 : garder la première heure laissait revenir ce qu'elle avait écrit entre les deux).
   */
  async inscrire(personne) {
    const e = await empreinte(await this.cle(), personne);
    const deja = await this.stockage.get(PREFIXE + e);
    await this.stockage.put(PREFIXE + e, { quand: this.maintenant() });
    return { empreinte: e, nouvelle: !deja };
  }

  /**
   * Parmi ces personnes (des numéros « +41… »), celles inscrites au registre après `quandMs` (l'heure où un webhook a été
   * gardé) : leurs messages de ce webhook ne doivent plus être lus au rejeu.
   */
  async effacesApres(personnes, quandMs) {
    // Une lecture par expéditeur, jamais tout le registre : un rejeu de milliers de webhooks sur un registre long reste
    // court (troisième relecture). Sans clé, personne n'a jamais été effacée ici.
    const cle = await this.stockage.get(CLE);
    if (!cle) return [];
    const sortie = [];
    for (const p of new Set(personnes)) {
      const v = await this.stockage.get(PREFIXE + (await empreinte(cle, p)));
      if (v && Number(v.quand) >= quandMs) sortie.push(p);
    }
    return sortie;
  }

  /** Les entrées du registre : [{ e (l'empreinte), quand (ms) }]. */
  async entrees() {
    const lues = await this.stockage.list({ prefix: PREFIXE });
    return [...lues].map(([k, v]) => ({ e: k.slice(PREFIXE.length), quand: Number(v?.quand) || 0 }));
  }

  /** Tout le registre, pour l'amorce (GET /_effacements) : { cle, entrees }. Sans entrée, la clé n'est pas tirée. */
  async tout() {
    const entrees = await this.entrees();
    return { cle: entrees.length ? await this.cle() : null, entrees };
  }

  /** Le registre joint à un export : les entrées, et la clé scellée pour la clé publique des sauvegardes (jamais en clair). */
  async pourExport(publique) {
    const entrees = await this.entrees();
    if (!entrees.length) return { entrees: [] };
    return { entrees, cle_scellee: await sceller(publique, await this.cle()) };
  }

  async nombre() {
    return (await this.stockage.list({ prefix: PREFIXE })).size;
  }
}

const b64 = (o) => btoa(String.fromCharCode(...new Uint8Array(o)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const INFO_SCEAU = new TextEncoder().encode("megga sceau 1");

/**
 * Scelle un court texte pour la clé publique des sauvegardes (32 octets X25519 en base64) : une clé éphémère, l'échange
 * X25519, HKDF-SHA256 (sel : la clé éphémère puis la publique), AES-256-GCM. Rend { alg, cle, ephemere, nonce, chiffre } ;
 * noyau/sauvegarde.py (ouvrir_sceau) l'ouvre avec la clé privée.
 */
export async function sceller(publique, texte) {
  const pub = deB64(String(publique ?? ""));
  if (pub.length !== 32) throw new Error("clé publique des sauvegardes absente ou invalide");
  const destinataire = await crypto.subtle.importKey("raw", pub, { name: "X25519" }, false, []);
  const eph = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const ephPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const partage = await crypto.subtle.deriveBits({ name: "X25519", public: destinataire }, eph.privateKey, 256);
  const hkdf = await crypto.subtle.importKey("raw", partage, "HKDF", false, ["deriveKey"]);
  const sel = new Uint8Array([...ephPub, ...pub]);
  const cle = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: sel, info: INFO_SCEAU }, hkdf, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const chiffre = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: INFO_SCEAU }, cle, new TextEncoder().encode(texte));
  const id = hexa(await crypto.subtle.digest("SHA-256", pub)).slice(0, 16);
  return { alg: "X25519-HKDF-SHA256-AES256GCM", cle: id, ephemere: b64(ephPub), nonce: b64(nonce), chiffre: b64(chiffre) };
}
