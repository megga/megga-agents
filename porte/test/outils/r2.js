// Un R2 simulé, en mémoire, pour les essais de la réserve et de l'entrée des exports (plan, section 7, phase 1).
// Il suit l'API de la liaison des Workers sur ce qu'elles emploient : put (sha256, md5, onlyIf, métadonnées),
// get (plages, onlyIf), head, delete, list (préfixe, délimiteur, curseur, limite), envoi en plusieurs parties.
// Les écarts connus avec le vrai R2 sont notés là où ils comptent ; le vrai R2 est essayé à part, sur le banc.
import { createHash, randomBytes } from "node:crypto";

const MIN_PARTIE = 5 * 1024 * 1024;
const LISTE_MAX = 1000;

export class ErreurR2 extends Error {
  constructor(message, code) {
    super(`${message} (${code})`);
    this.code = code;
  }
}

async function octets(valeur) {
  if (valeur === null || valeur === undefined) return new Uint8Array(0);
  if (typeof valeur === "string") return new TextEncoder().encode(valeur);
  if (valeur instanceof ArrayBuffer) return new Uint8Array(valeur.slice(0));
  if (ArrayBuffer.isView(valeur)) return new Uint8Array(valeur.buffer.slice(valeur.byteOffset, valeur.byteOffset + valeur.byteLength));
  if (typeof valeur.arrayBuffer === "function" && !(valeur instanceof ReadableStream)) return new Uint8Array(await valeur.arrayBuffer());
  if (valeur instanceof ReadableStream) return new Uint8Array(await new Response(valeur).arrayBuffer());
  throw new TypeError("valeur R2 inconnue");
}

const hex = (o) => Buffer.from(o).toString("hex");
const enOctets = (v) => (typeof v === "string" ? Buffer.from(v, "hex") : Buffer.from(new Uint8Array(v)));

/** Une condition R2 (R2Conditional ou Headers) : vraie si l'opération peut se faire sur `objet` (ou son absence). */
function conditionTenue(onlyIf, objet) {
  if (!onlyIf) return true;
  const c =
    onlyIf instanceof Headers
      ? { etagMatches: onlyIf.get("if-match") ?? undefined, etagDoesNotMatch: onlyIf.get("if-none-match") ?? undefined }
      : onlyIf;
  const nettoyer = (e) => String(e).replace(/^W\//, "").replace(/^"|"$/g, "");
  if (c.etagMatches !== undefined) {
    if (!objet) return false;
    if (c.etagMatches !== "*" && nettoyer(c.etagMatches) !== objet.etag) return false;
  }
  if (c.etagDoesNotMatch !== undefined) {
    if (c.etagDoesNotMatch === "*" && objet) return false;
    if (objet && nettoyer(c.etagDoesNotMatch) === objet.etag) return false;
  }
  if (c.uploadedBefore && objet && !(objet.uploaded < c.uploadedBefore)) return false;
  if (c.uploadedAfter && objet && !(objet.uploaded > c.uploadedAfter)) return false;
  return true;
}

function plageDe(range, taille) {
  if (!range) return null;
  if (range instanceof Headers) {
    const h = range.get("range");
    if (!h) return null;
    const m = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
    if (!m || (m[1] === "" && m[2] === "")) throw new ErreurR2("get: plage invalide", 10039);
    if (m[1] === "") return { suffix: Number(m[2]) };
    return m[2] === "" ? { offset: Number(m[1]) } : { offset: Number(m[1]), length: Number(m[2]) - Number(m[1]) + 1 };
  }
  return range;
}

function vue(o, avecCorps, plage) {
  const base = {
    key: o.key,
    version: o.version,
    size: o.size,
    etag: o.etag,
    httpEtag: `"${o.etag}"`,
    uploaded: o.uploaded,
    httpMetadata: { ...o.httpMetadata },
    customMetadata: { ...o.customMetadata },
    checksums: { ...(o.sha256 ? { sha256: new Uint8Array(o.sha256).buffer } : {}), ...(o.md5 ? { md5: new Uint8Array(o.md5).buffer } : {}) },
    storageClass: "Standard",
    writeHttpMetadata(h) {
      if (o.httpMetadata.contentType) h.set("content-type", o.httpMetadata.contentType);
    },
  };
  if (!avecCorps) return base;
  let debut = 0;
  let fin = o.size;
  if (plage) {
    if (plage.suffix !== undefined) debut = Math.max(0, o.size - plage.suffix);
    else {
      debut = plage.offset ?? 0;
      if (plage.length !== undefined) fin = Math.min(o.size, debut + plage.length);
    }
    if (debut > o.size) throw new ErreurR2("get: plage hors de l'objet", 10039);
    base.range = plage;
  }
  const morceau = o.donnees.subarray(debut, fin);
  return {
    ...base,
    body: new Response(morceau).body,
    bodyUsed: false,
    arrayBuffer: async () => morceau.buffer.slice(morceau.byteOffset, morceau.byteOffset + morceau.byteLength),
    text: async () => new TextDecoder().decode(morceau),
  };
}

export class R2Simule {
  constructor() {
    this.objets = new Map();
    this.envois = new Map();
    this.operations = [];
    // Pannes à injecter : une fonction (operation, cle) qui lève, ou rien.
    this.panne = null;
  }

  noter(operation, cle) {
    this.operations.push({ operation, cle });
    if (this.panne) this.panne(operation, cle);
  }

  async head(cle) {
    this.noter("head", cle);
    const o = this.objets.get(cle);
    return o ? vue(o, false) : null;
  }

  async get(cle, options = {}) {
    this.noter("get", cle);
    const o = this.objets.get(cle);
    if (!o) return null;
    if (!conditionTenue(options.onlyIf, o)) return vue(o, false);
    return vue(o, true, plageDe(options.range, o.size));
  }

  async put(cle, valeur, options = {}) {
    this.noter("put", cle);
    const donnees = await octets(valeur);
    const existant = this.objets.get(cle);
    if (!conditionTenue(options.onlyIf, existant)) return null;
    const sha256 = createHash("sha256").update(donnees).digest();
    const md5 = createHash("md5").update(donnees).digest();
    if (options.sha256 !== undefined && !enOctets(options.sha256).equals(sha256))
      throw new ErreurR2("put: The SHA-256 checksum you specified did not match what we received", 10037);
    if (options.md5 !== undefined && !enOctets(options.md5).equals(md5))
      throw new ErreurR2("put: The Content-MD5 you specified did not match what we received", 10037);
    const o = {
      key: cle,
      version: randomBytes(16).toString("hex"),
      size: donnees.byteLength,
      etag: md5.toString("hex"),
      uploaded: new Date(),
      httpMetadata: options.httpMetadata instanceof Headers ? {} : { ...(options.httpMetadata ?? {}) },
      customMetadata: { ...(options.customMetadata ?? {}) },
      // Le vrai R2 ne garde une somme que si elle a été donnée à l'envoi (MD5 toujours pour un envoi simple).
      sha256: options.sha256 !== undefined ? sha256 : null,
      md5,
      donnees,
    };
    this.objets.set(cle, o);
    return vue(o, false);
  }

  async delete(cles) {
    const liste = Array.isArray(cles) ? cles : [cles];
    if (liste.length > LISTE_MAX) throw new ErreurR2("delete: plus de 1000 clés", 10001);
    for (const cle of liste) {
      this.noter("delete", cle);
      this.objets.delete(cle);
    }
  }

  async list(options = {}) {
    this.noter("list", options.prefix ?? "");
    const prefixe = options.prefix ?? "";
    const limite = Math.min(options.limit ?? LISTE_MAX, LISTE_MAX);
    const depuis = options.cursor ? Buffer.from(options.cursor, "base64url").toString() : (options.startAfter ?? null);
    const cles = [...this.objets.keys()].filter((k) => k.startsWith(prefixe) && (depuis === null || k > depuis)).sort((a, b) => (Buffer.from(a) < Buffer.from(b) ? -1 : 1));
    const objects = [];
    const delimitedPrefixes = [];
    let derniere = null;
    let truncated = false;
    for (const k of cles) {
      if (objects.length + delimitedPrefixes.length >= limite) {
        truncated = true;
        break;
      }
      if (options.delimiter) {
        const reste = k.slice(prefixe.length);
        const i = reste.indexOf(options.delimiter);
        if (i >= 0) {
          const p = prefixe + reste.slice(0, i + options.delimiter.length);
          if (!delimitedPrefixes.includes(p)) delimitedPrefixes.push(p);
          derniere = k;
          continue;
        }
      }
      objects.push(vue(this.objets.get(k), false));
      derniere = k;
    }
    return { objects, delimitedPrefixes, truncated, ...(truncated ? { cursor: Buffer.from(derniere).toString("base64url") } : {}) };
  }

  async createMultipartUpload(cle, options = {}) {
    this.noter("createMultipartUpload", cle);
    const uploadId = randomBytes(24).toString("base64url");
    this.envois.set(uploadId, { cle, parties: new Map(), options });
    return this.resumeMultipartUpload(cle, uploadId);
  }

  resumeMultipartUpload(cle, uploadId) {
    const r2 = this;
    const envoi = () => {
      const e = r2.envois.get(uploadId);
      if (!e || e.cle !== cle) throw new ErreurR2("multipart: envoi inconnu", 10024);
      return e;
    };
    return {
      key: cle,
      uploadId,
      async uploadPart(numero, valeur) {
        r2.noter("uploadPart", cle);
        const e = envoi();
        if (!Number.isInteger(numero) || numero < 1 || numero > 10000) throw new ErreurR2("uploadPart: numéro de partie", 10001);
        const donnees = await octets(valeur);
        const etag = createHash("md5").update(donnees).digest("hex");
        e.parties.set(numero, { donnees, etag });
        return { partNumber: numero, etag };
      },
      async abort() {
        r2.noter("abortMultipartUpload", cle);
        envoi();
        r2.envois.delete(uploadId);
      },
      async complete(parties) {
        r2.noter("completeMultipartUpload", cle);
        const e = envoi();
        if (!parties.length) throw new ErreurR2("complete: aucune partie", 10011);
        const morceaux = [];
        let precedent = 0;
        for (const [i, p] of parties.entries()) {
          if (p.partNumber <= precedent) throw new ErreurR2("complete: parties dans le désordre", 10025);
          precedent = p.partNumber;
          const gardee = e.parties.get(p.partNumber);
          if (!gardee || gardee.etag !== String(p.etag).replace(/^"|"$/g, "")) throw new ErreurR2("complete: partie inconnue ou etag faux", 10025);
          if (i < parties.length - 1 && gardee.donnees.byteLength < MIN_PARTIE) throw new ErreurR2("complete: partie trop petite", 10011);
          morceaux.push(gardee.donnees);
        }
        const existant = r2.objets.get(cle);
        if (!conditionTenue(e.options.onlyIf, existant)) {
          r2.envois.delete(uploadId);
          throw new ErreurR2("complete: précondition non tenue", 10031);
        }
        const donnees = Buffer.concat(morceaux);
        const etagParties = createHash("md5").update(Buffer.concat(parties.map((p) => Buffer.from(String(p.etag).replace(/^"|"$/g, ""), "hex")))).digest("hex");
        const o = {
          key: cle,
          version: randomBytes(16).toString("hex"),
          size: donnees.byteLength,
          etag: `${etagParties}-${parties.length}`,
          uploaded: new Date(),
          httpMetadata: { ...(e.options.httpMetadata ?? {}) },
          customMetadata: { ...(e.options.customMetadata ?? {}) },
          sha256: null,
          md5: null,
          donnees: new Uint8Array(donnees),
        };
        r2.objets.set(cle, o);
        r2.envois.delete(uploadId);
        return vue(o, false);
      },
    };
  }
}

export const sha256hex = (donnees) => createHash("sha256").update(donnees).digest("hex");
export { hex };
