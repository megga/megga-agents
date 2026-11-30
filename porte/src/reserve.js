// La réserve (option B ; plan, docs/base-cloudflare/README.md, section 5.4) : http://r2.megga.internal.
//
// Une interception sortante servie à côté du conteneur, avec les props posées par son objet. Elle sert à Litestream,
// sur le seau des recopies de la juridiction du propriétaire, le sous-ensemble exact de l'API S3 qu'il emploie, relevé
// par la capture de la phase 1 (docs/base-cloudflare/phase-1.md, section 2). Tout le reste répond 501.
//
// - Le conteneur n'a aucune clé R2. Litestream s'annonce avec le secret de son bail comme identifiant de clé : l'amorce
//   l'a reçu une seule fois (GET /_etat) et ne le donne qu'à Litestream.
// - Les clés ont la forme de celles de Litestream (<lignée>/<niveau>/<min>-<max>.ltx), sous le dossier du propriétaire
//   (<famille>/<identifiant>/<incarnation>/) ; la lignée courante seule en écriture, sa source en lecture seule.
// - Chaque écriture est déclarée à l'objet avant (bail, témoin, plafonds) et après (témoin) ; elle se fait en création
//   seule, et une écriture rejouée à l'identique (même SHA-256) est acceptée.
// - Chaque corps est lu en flux, de longueur annoncée et plafonnée ; sa somme SHA-256 (x-amz-content-sha256) est
//   exigée et vérifiée, parties comprises ; « aws-chunked » est refusé.
// - Les journaux gardent l'opération, la taille, la durée et le résultat : jamais un contenu ni l'en-tête authorization.

import { WorkerEntrypoint } from "cloudflare:workers";
import { LIAISONS } from "./recopie.js";

const XMLNS = "http://s3.amazonaws.com/doc/2006-03-01/";
// Le nom de seau que Litestream emploie (sa configuration, noyau/amorce.py) : un nom fixe, le vrai seau vient des props.
export const SEAU = "recopie";
// Une requête porte au plus une partie (part-size de Litestream, 16 Mio dans noyau/amorce.py) ou un envoi simple.
export const CORPS_MAX = 32 * 1024 * 1024;
const XML_MAX = 1024 * 1024;
// Le compte rendu du service « migration » : les empreintes de deux fois une centaine de tables au plus.
const COMPTE_RENDU_MIGRATION_MAX = 64 * 1024;
// Les opérations de lecture, seules permises à un bail en lecture seule (la vérification et le retour d'une migration).
const LECTURES = new Set(["ListObjectsV2", "GetObject", "HeadObject"]);
const LISTE_MAX = 1000;
const LIGNEE = /^[1-9][0-9]{0,8}$/;
const NIVEAU = /^000([0-9])$/;
const FICHIER = /^([0-9a-f]{16})-([0-9a-f]{16})\.ltx$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MD5_B64 = /^[A-Za-z0-9+/]{22}==$/;
const HORODATAGE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;
const UPLOAD_ID = /^[A-Za-z0-9._~+/=-]{1,1024}$/;
// L'identifiant d'envoi rendu à Litestream : celui de R2, un tilde, et un jeton gardé dans les métadonnées de l'objet,
// qui fait reconnaître une fin d'envoi rejouée (constat 6 de la revue de sécurité).
const JETON_ENVOI = /^[0-9a-f]{32}$/;
// La mémoire d'un isolat pour les corps tenus en entier (parties, suppressions, fins d'envoi) : au-delà, 503 SlowDown,
// que Litestream réessaie. Un envoi simple passe en flux, vérifié par R2 (constat 7).
const MEMOIRE_MAX = 48 * 1024 * 1024;
let enMemoire = 0;
// /_bail et /_etat répondent sans identifiant de clé : au plus 20 appels par bail et par 10 s dans un isolat ; au-delà,
// 503 sans appeler l'objet (constat 15). L'amorce en fait un toutes les 10 s.
const APPELS_ETAT_MAX = 20;
const FENETRE_ETAT_MS = 10_000;
const appelsEtat = new Map();
const META_TEMPS = "x-amz-meta-litestream-timestamp";
// Les en-têtes x-amz-* acceptés. Tout autre (copie, chiffrement, sommes CRC, étiquettes, droits) répond 501.
const AMZ_PERMIS = new Set(["x-amz-date", "x-amz-content-sha256", META_TEMPS, "x-amz-checksum-crc32"]);
const CRC32_B64 = /^[A-Za-z0-9+/]{6}==$/;

// La liste blanche, relevée par la capture du 28.11.2026 (Litestream 0.5.18, docs/base-cloudflare/phase-1.md, section 2) :
// pour chaque opération, la méthode, la cible (seau ou objet), les paramètres exigés et permis. x-id est le nom
// d'opération que le SDK de Litestream (AWS SDK Go v2) ajoute à PutObject, GetObject et UploadPart.
// AbortMultipartUpload n'est pas dans la capture : le SDK ne l'envoie qu'après l'échec d'une partie.
const OPERATIONS = [
  { nom: "ListObjectsV2", methode: "GET", cible: "seau", requis: ["list-type", "prefix"], permis: ["list-type", "prefix", "continuation-token", "delimiter"] },
  { nom: "DeleteObjects", methode: "POST", cible: "seau", requis: ["delete"], permis: ["delete"] },
  { nom: "CreateMultipartUpload", methode: "POST", cible: "objet", requis: ["uploads"], permis: ["uploads"] },
  { nom: "UploadPart", methode: "PUT", cible: "objet", requis: ["partNumber", "uploadId", "x-id"], permis: ["partNumber", "uploadId", "x-id"] },
  { nom: "CompleteMultipartUpload", methode: "POST", cible: "objet", requis: ["uploadId"], permis: ["uploadId"] },
  { nom: "AbortMultipartUpload", methode: "DELETE", cible: "objet", requis: ["uploadId"], permis: ["uploadId", "x-id"] },
  { nom: "PutObject", methode: "PUT", cible: "objet", requis: ["x-id"], permis: ["x-id"] },
  { nom: "GetObject", methode: "GET", cible: "objet", requis: ["x-id"], permis: ["x-id"] },
  { nom: "HeadObject", methode: "HEAD", cible: "objet", requis: [], permis: [] },
];

class ErreurS3 extends Error {
  constructor(statut, code, message) {
    super(message);
    this.statut = statut;
    this.code = code;
  }
}

export const xmlEchapper = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Le texte d'un élément XML, entités décodées (nommées et numériques : le SDK écrit les guillemets en &#34;). */
export function xmlTexte(s) {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/g, (_, e) => {
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "amp") return "&";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    const n = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    if (!Number.isFinite(n) || n > 0x10ffff) throw new ErreurS3(400, "MalformedXML", "entité");
    return String.fromCodePoint(n);
  });
}

function xml(corps, statut = 200) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${corps}`, { status: statut, headers: { "content-type": "application/xml" } });
}

function reponseErreur(e, ressource, idRequete) {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${e.code}</Code><Message>${xmlEchapper(e.message)}</Message><Resource>${xmlEchapper(ressource)}</Resource><RequestId>${idRequete}</RequestId></Error>`,
    { status: e.statut, headers: { "content-type": "application/xml", "x-amz-request-id": idRequete, ...(e.statut === 503 ? { "retry-after": "1" } : {}) } },
  );
}

const hexa = (tampon) => [...new Uint8Array(tampon)].map((o) => o.toString(16).padStart(2, "0")).join("");
const base64 = (tampon) => btoa(String.fromCharCode(...new Uint8Array(tampon)));
const base64url = (tampon) => base64(tampon).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Égalité à temps constant de deux textes (même longueur requise). */
export function egalConstant(a, b) {
  const x = new TextEncoder().encode(String(a ?? ""));
  const y = new TextEncoder().encode(String(b ?? ""));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/** L'identifiant de clé d'une signature AWS v4 (Credential=<identifiant>/<date>/...). */
export function identifiantDeCle(autorisation) {
  const m = /^AWS4-HMAC-SHA256 Credential=([^/,\s]{1,128})\//.exec(autorisation ?? "");
  return m ? m[1] : null;
}

/** La longueur annoncée d'un corps, exigée et plafonnée. */
function longueurDe(requete, plafond) {
  const annoncee = requete.headers.get("content-length");
  if (annoncee === null || !/^[0-9]{1,12}$/.test(annoncee)) throw new ErreurS3(411, "MissingContentLength", "longueur annoncée exigée");
  const longueur = Number(annoncee);
  if (longueur > plafond) throw new ErreurS3(400, "EntityTooLarge", `corps de ${longueur} octets au-delà de ${plafond}`);
  return longueur;
}

/**
 * La mémoire de l'isolat, partagée par la réserve et l'entrée des exports (src/exports.js) : prend `octets` pour un corps
 * qui sera tenu en entier, ou rend faux si le budget est dépassé. `memoire` : le compte de la requête ({ octets }), à
 * rendre à sa fin (rendreMemoire).
 */
export function prendreMemoire(octets, memoire) {
  if (enMemoire + octets > MEMOIRE_MAX) return false;
  enMemoire += octets;
  memoire.octets += octets;
  return true;
}

export function rendreMemoire(memoire) {
  enMemoire -= memoire.octets;
  memoire.octets = 0;
}

/**
 * Le corps lu en flux dans un tampon de `longueur` octets, jamais plus : rend { corps }, ou { erreur } (« long » dès
 * qu'il dépasse la longueur annoncée, « court » s'il s'arrête avant).
 */
export async function lireExactement(requete, longueur) {
  const sortie = new Uint8Array(longueur);
  let position = 0;
  if (requete.body) {
    const lecteur = requete.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      if (position + value.byteLength > longueur) {
        await lecteur.cancel().catch(() => {});
        return { erreur: "long" };
      }
      sortie.set(value, position);
      position += value.byteLength;
    }
  }
  return position === longueur ? { corps: sortie } : { erreur: "court" };
}

/**
 * Le corps lu en flux, refusé dès qu'il dépasse la longueur annoncée ou le plafond. `memoire` : le compte des octets
 * tenus par la requête, rendus à la fin (servirReserve).
 */
async function lireCorps(requete, plafond, memoire) {
  const longueur = longueurDe(requete, plafond);
  if (!prendreMemoire(longueur, memoire)) throw new ErreurS3(503, "SlowDown", "trop de corps en mémoire : réessayer");
  const { corps, erreur } = await lireExactement(requete, longueur);
  if (erreur) throw new ErreurS3(400, "IncompleteBody", `corps plus ${erreur} que sa longueur annoncée`);
  return corps;
}

const TABLE_CRC32 = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** La somme CRC32 (IEEE) d'un corps, en base64 sur quatre octets gros-boutistes, comme x-amz-checksum-crc32. */
export function crc32Base64(corps) {
  let c = 0xffffffff;
  for (const o of corps) c = TABLE_CRC32[(c ^ o) & 0xff] ^ (c >>> 8);
  c = (c ^ 0xffffffff) >>> 0;
  return base64(new Uint8Array([c >>> 24, (c >>> 16) & 0xff, (c >>> 8) & 0xff, c & 0xff]));
}

/** Le MD5 d'un corps en base64 (les Workers le calculent ; ailleurs, null : la somme SHA-256 suffit). */
async function md5Base64(corps) {
  try {
    return base64(await crypto.subtle.digest("MD5", corps));
  } catch {
    return null;
  }
}

/** Vérifie la somme SHA-256 annoncée d'un corps lu ; rend l'empreinte en hexadécimal. */
async function verifierSha256(requete, corps) {
  const annoncee = requete.headers.get("x-amz-content-sha256") ?? "";
  const calculee = hexa(await crypto.subtle.digest("SHA-256", corps));
  if (annoncee !== calculee) throw new ErreurS3(400, "XAmzContentSHA256Mismatch", "la somme SHA-256 ne correspond pas au corps");
  return calculee;
}

/** Une clé de Litestream : <lignée>/<niveau>/<min>-<max>.ltx. Rend ses morceaux, ou null. */
export function analyserCle(cle) {
  const morceaux = cle.split("/");
  if (morceaux.length !== 3) return null;
  const [lignee, dossier, fichier] = morceaux;
  const n = NIVEAU.exec(dossier);
  const f = FICHIER.exec(fichier);
  if (!LIGNEE.test(lignee) || !n || !f) return null;
  const min = parseInt(f[1], 16);
  const max = parseInt(f[2], 16);
  const niveau = Number(n[1]);
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || min > max) return null;
  // Un fichier de niveau 0 porte un seul TXID (Replica.syncOnce de Litestream 0.5.18) ; un instantané (9) part de 1.
  if (niveau === 0 && min !== max) return null;
  if (niveau === 9 && min !== 1) return null;
  return { lignee: Number(lignee), niveau, min, max };
}

/** Un préfixe de liste permis : <lignée>/, <lignée>/<niveau>/, ou <lignée>/generations/ (recherche des recopies v0.3). */
function analyserPrefixe(prefixe) {
  const m = /^([1-9][0-9]{0,8})\/(000[0-9]\/|generations\/)?$/.exec(prefixe);
  return m ? { lignee: Number(m[1]) } : null;
}

async function sceller(secret, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(`curseur:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte))).slice(0, 32);
}

/** Un curseur de R2 rendu au conteneur : scellé par un HMAC, lié au préfixe de la liste. */
async function curseurSortant(secret, prefixe, curseur) {
  const corps = base64url(new TextEncoder().encode(curseur));
  return `${corps}.${await sceller(secret, `${prefixe}\n${corps}`)}`;
}

async function curseurEntrant(secret, prefixe, jeton) {
  const m = /^([A-Za-z0-9_-]{1,4096})\.([A-Za-z0-9_-]{32})$/.exec(jeton ?? "");
  if (!m || !egalConstant(m[2], await sceller(secret, `${prefixe}\n${m[1]}`))) throw new ErreurS3(400, "InvalidArgument", "curseur refusé");
  const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
  return new TextDecoder().decode(Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)));
}

/** L'opération de la liste blanche qui correspond à la requête, ou une erreur 501. */
function operationDe(methode, cible, parametres) {
  const noms = new Set(parametres.keys());
  for (const op of OPERATIONS) {
    if (op.methode !== methode || op.cible !== cible) continue;
    if (!op.requis.every((p) => noms.has(p))) continue;
    if (![...noms].every((p) => op.permis.includes(p))) continue;
    if (noms.has("x-id") && parametres.get("x-id") !== op.nom) continue;
    return op;
  }
  throw new ErreurS3(501, "NotImplemented", `opération hors de la liste blanche : ${methode} ${cible} ${[...noms].sort().join(",")}`);
}

function verifierEntetes(requete, op) {
  for (const [nom] of requete.headers) {
    if (nom.startsWith("x-amz-") && !AMZ_PERMIS.has(nom)) throw new ErreurS3(501, "NotImplemented", `en-tête refusé : ${nom}`);
  }
  if (requete.headers.has(META_TEMPS) && !["PutObject", "CreateMultipartUpload"].includes(op.nom)) throw new ErreurS3(400, "InvalidRequest", "métadonnée inattendue");
  // Le SDK calcule une somme CRC32 pour DeleteObjects, la seule opération qui l'exige (capture de la phase 1).
  if (requete.headers.has("x-amz-checksum-crc32") && (op.nom !== "DeleteObjects" || !CRC32_B64.test(requete.headers.get("x-amz-checksum-crc32"))))
    throw new ErreurS3(400, "InvalidRequest", "somme CRC32 inattendue");
  const encodage = (requete.headers.get("content-encoding") ?? "").toLowerCase();
  if (encodage.includes("aws-chunked")) throw new ErreurS3(400, "InvalidRequest", "aws-chunked refusé");
  if (encodage && encodage !== "identity") throw new ErreurS3(400, "InvalidRequest", "encodage refusé");
  const ecrit = ["PutObject", "UploadPart", "DeleteObjects", "CompleteMultipartUpload", "CreateMultipartUpload"].includes(op.nom);
  const somme = requete.headers.get("x-amz-content-sha256");
  if (ecrit && !SHA256.test(somme ?? "")) throw new ErreurS3(400, "InvalidRequest", "somme SHA-256 du corps exigée");
  if (requete.headers.has("content-md5") && (op.nom !== "DeleteObjects" || !MD5_B64.test(requete.headers.get("content-md5"))))
    throw new ErreurS3(400, "InvalidDigest", "Content-MD5 inattendu ou invalide");
}

function metadonnees(requete) {
  const t = requete.headers.get(META_TEMPS);
  if (t === null) return {};
  if (t.length > 64 || !HORODATAGE.test(t)) throw new ErreurS3(400, "InvalidArgument", "horodatage de Litestream invalide");
  return { "litestream-timestamp": t };
}

function entetesObjet(o) {
  const h = { etag: o.httpEtag, "last-modified": o.uploaded.toUTCString(), "content-type": "application/octet-stream", "accept-ranges": "bytes" };
  const t = o.customMetadata?.["litestream-timestamp"];
  if (t) h[META_TEMPS] = t;
  return h;
}

/** Une plage d'octets simple (bytes=a-b ou bytes=a-), comme Litestream en demande ; rend une option R2, ou null. */
function plageDe(requete) {
  const h = requete.headers.get("range");
  if (h === null) return null;
  const m = /^bytes=([0-9]{1,15})-([0-9]{0,15})$/.exec(h.trim());
  if (!m) throw new ErreurS3(416, "InvalidRange", "plage refusée");
  const offset = Number(m[1]);
  if (m[2] === "") return { offset };
  const fin = Number(m[2]);
  if (fin < offset) throw new ErreurS3(416, "InvalidRange", "plage inversée");
  return { offset, length: fin - offset + 1 };
}

/** Le contenu des éléments <nom>…</nom>, lu en un seul passage (aucune expression régulière quadratique : constat 14). */
function elements(texte, nom, max = 10000) {
  const ouvrant = `<${nom}>`;
  const fermant = `</${nom}>`;
  const sortie = [];
  for (let i = texte.indexOf(ouvrant); i >= 0; i = texte.indexOf(ouvrant, i)) {
    const j = texte.indexOf(fermant, i + ouvrant.length);
    if (j < 0) throw new ErreurS3(400, "MalformedXML", `${nom} non fermé`);
    sortie.push(texte.slice(i + ouvrant.length, j));
    if (sortie.length > max) throw new ErreurS3(400, "MalformedXML", `trop de ${nom}`);
    i = j + fermant.length;
  }
  return sortie;
}

function partiesDe(texte) {
  if (/<!DOCTYPE|<!ENTITY/i.test(texte)) throw new ErreurS3(400, "MalformedXML", "déclaration refusée");
  const parties = elements(texte, "Part").map((m) => {
    const [numero] = elements(m, "PartNumber", 1);
    const [etag] = elements(m, "ETag", 1);
    if (!/^\s*[0-9]{1,5}\s*$/.test(numero ?? "") || !etag || etag.length > 200) throw new ErreurS3(400, "MalformedXML", "partie incomplète");
    return { partNumber: Number(numero.trim()), etag: xmlTexte(etag).trim().replace(/^"|"$/g, "") };
  });
  if (!parties.length || parties.length > 10000) throw new ErreurS3(400, "MalformedXML", "parties");
  for (let i = 1; i < parties.length; i++) if (parties[i].partNumber <= parties[i - 1].partNumber) throw new ErreurS3(400, "InvalidPartOrder", "parties dans le désordre");
  return parties;
}

function clesDe(texte) {
  if (/<!DOCTYPE|<!ENTITY/i.test(texte)) throw new ErreurS3(400, "MalformedXML", "déclaration refusée");
  const cles = elements(texte, "Object", LISTE_MAX).map((o) => {
    const [k] = elements(o, "Key", 1);
    if (k === undefined) throw new ErreurS3(400, "MalformedXML", "objet sans clé");
    return xmlTexte(k);
  });
  if (!cles.length) throw new ErreurS3(400, "MalformedXML", "clés à effacer");
  return { cles, calme: elements(texte, "Quiet", 1).some((q) => q.trim().toLowerCase() === "true") };
}

/** Un appel à l'objet : une panne (objet injoignable) devient une erreur passagère, que Litestream réessaie. */
async function appeler(f) {
  try {
    return await f();
  } catch {
    throw new ErreurS3(503, "ServiceUnavailable", "objet injoignable");
  }
}

function refusDebut(r) {
  if (r.code === "bail") return new ErreurS3(403, "AccessDenied", "MEGGA-BAIL-RETIRE : le bail de ce conteneur est retiré");
  if (r.code === "temoin") return new ErreurS3(409, "OperationAborted", `MEGGA-TEMOIN : TXID déjà dépassé (témoin ${r.temoin})`);
  if (r.code === "debit") return new ErreurS3(503, "SlowDown", "plafond d'écriture atteint");
  // Une autre écriture de la même clé est en cours : à réessayer, sa fin dira laquelle est gardée.
  if (r.code === "concurrent") return new ErreurS3(503, "ServiceUnavailable", "MEGGA-CONCURRENT : une autre écriture de cette clé est en cours");
  return new ErreurS3(403, "AccessDenied", "écriture refusée");
}

/**
 * Sert une requête de Litestream. `ctx` : { props, r2 (le seau des recopies de la juridiction), objet (l'objet du
 * propriétaire : reserveEtat, reserveBail, reserveDebut, reserveFin), journal(evenement) }.
 */
export async function servirReserve(requete, { props, r2, objet, journal = () => {} }) {
  const debut = Date.now();
  const idRequete = crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase();
  const url = new URL(requete.url);
  let op = { nom: "?" };
  let octets = 0;
  let niveau = null;
  let reponse;
  const memoire = { octets: 0 };
  try {
    if (!props?.dossier || !props?.bail || !props?.secret || !LIGNEE.test(String(props.lignee ?? ""))) throw new ErreurS3(403, "AccessDenied", "props incomplètes");
    // Les routes de l'amorce : avant toute autre chose, sans identifiant de clé. /_etat et /_bail sans secret (l'amorce
    // le reçoit de /_etat) ; /_effacements, /_restauration et /_migration avec le secret du bail (x-megga-secret), que
    // seule l'amorce a.
    if (["/_etat", "/_bail", "/_effacements", "/_restauration", "/_migration"].includes(url.pathname)) {
      op = { nom: url.pathname.slice(1) };
      const methode = ["_restauration", "_migration"].includes(op.nom) ? "POST" : "GET";
      if (requete.method !== methode || url.search) throw new ErreurS3(405, "MethodNotAllowed", `${methode} seul`);
      const fenetre = Math.floor(Date.now() / FENETRE_ETAT_MS);
      const compte = appelsEtat.get(props.bail);
      const n = compte?.fenetre === fenetre ? compte.n + 1 : 1;
      if (appelsEtat.size > 1000) appelsEtat.clear();
      appelsEtat.set(props.bail, { fenetre, n });
      if (n > APPELS_ETAT_MAX) throw new ErreurS3(503, "SlowDown", "trop d'appels : réessayer");
      const json = (e) => Response.json(e, { headers: { "cache-control": "no-store" } });
      if (op.nom === "_bail") return (reponse = json(await appeler(() => objet.reserveBail({ bail: props.bail }))));
      if (op.nom === "_etat") {
        // Les versions de l'échange que l'amorce sait lire (une amorce d'avant la phase 3 n'en annonce aucune : version 1).
        const protocoles = (requete.headers.get("x-megga-protocoles") ?? "").split(",").map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 8);
        const e = await appeler(() => objet.reserveEtat({ bail: props.bail, remettre: true, protocoles }));
        if (!e.ok && e.code === "version") throw new ErreurS3(403, "AccessDenied", "MEGGA-VERSION : image trop ancienne pour ce service");
        if (!e.ok) throw new ErreurS3(403, "AccessDenied", "MEGGA-BAIL-RETIRE : le bail de ce conteneur est retiré");
        return (reponse = json(e));
      }
      if (!egalConstant(requete.headers.get("x-megga-secret"), props.secret)) throw new ErreurS3(403, "AccessDenied", "secret du bail exigé");
      if (op.nom === "_effacements") {
        // Le registre porte sa clé en clair : remis une seule fois par bail, à l'amorce (relecture des phases 1 à 3, I5).
        const e = await appeler(() => objet.reserveEffacements({ bail: props.bail }));
        if (!e.ok && e.code === "remis") throw new ErreurS3(403, "AccessDenied", "MEGGA-REGISTRE-REMIS : le registre d'effacements est déjà remis à ce bail");
        if (!e.ok) throw new ErreurS3(403, "AccessDenied", "MEGGA-BAIL-RETIRE : le bail de ce conteneur est retiré");
        return (reponse = json({ cle: e.cle, entrees: e.entrees }));
      }
      // Le compte rendu du service « restauration » : un petit JSON ({ok, txid, ...} ou {ok: false, raison}) ; celui du
      // service « migration » porte en plus les empreintes des tables (phase 4), d'où un plafond plus haut.
      const corps = await lireCorps(requete, op.nom === "_migration" ? COMPTE_RENDU_MIGRATION_MAX : 4096, memoire);
      let compte_rendu;
      try {
        compte_rendu = JSON.parse(new TextDecoder().decode(corps));
      } catch {
        throw new ErreurS3(400, "MalformedJSON", "compte rendu illisible");
      }
      const a = { bail: props.bail, secret: props.secret, compte_rendu };
      const e = await appeler(() => (op.nom === "_migration" ? objet.reserveMigration(a) : objet.reserveRestauration(a)));
      if (!e.ok) throw new ErreurS3(e.code === "forme" ? 400 : 403, "AccessDenied", `compte rendu refusé (${e.code ?? "?"}) : aucun service de ce genre servi par ce bail`);
      return (reponse = json({ ok: true }));
    }
    // Litestream seul : son identifiant de clé est le secret du bail.
    if (!egalConstant(identifiantDeCle(requete.headers.get("authorization")), props.secret)) throw new ErreurS3(403, "InvalidAccessKeyId", "identifiant de clé refusé");
    const morceaux = url.pathname.split("/").slice(1);
    const seau = decodeURIComponent(morceaux.shift() ?? "");
    if (seau !== SEAU) throw new ErreurS3(404, "NoSuchBucket", "seau inconnu");
    const cle = morceaux.map((m) => decodeURIComponent(m)).join("/");
    op = operationDe(requete.method, cle ? "objet" : "seau", url.searchParams);
    verifierEntetes(requete, op);
    // La vérification et le retour arrière d'une migration (phase 4) ne font que lire la recopie : toute écriture refusée.
    if (props.lecture && !LECTURES.has(op.nom)) throw new ErreurS3(403, "AccessDenied", "MEGGA-LECTURE : ce service ne fait que lire la recopie");
    // La lignée courante, et sa source quand elle est en préparation (posée par l'objet : une lignée neuve après une
    // attente expirée, ou une restauration) : la source en lecture seule, pour la restaurer.
    const lisibles = new Set([props.lignee, ...(props.source ? [props.source] : [])]);
    const p = url.searchParams;
    if (op.cible === "seau") {
      if (op.nom === "ListObjectsV2") return (reponse = await lister(p, props, lisibles, r2, journal));
      // DeleteObjects
      const corps = await lireCorps(requete, XML_MAX, memoire);
      octets = corps.byteLength;
      await verifierSha256(requete, corps);
      if (requete.headers.has("x-amz-checksum-crc32") && crc32Base64(corps) !== requete.headers.get("x-amz-checksum-crc32"))
        throw new ErreurS3(400, "BadDigest", "somme CRC32 ne correspond pas");
      if (requete.headers.has("content-md5")) {
        const md5 = await md5Base64(corps);
        if (md5 !== null && md5 !== requete.headers.get("content-md5")) throw new ErreurS3(400, "BadDigest", "Content-MD5 ne correspond pas");
      }
      const { cles, calme } = clesDe(new TextDecoder().decode(corps));
      const etat = await appeler(() => objet.reserveEtat({ bail: props.bail }));
      if (!etat.ok) throw refusDebut({ code: "bail" });
      for (const k of cles) {
        const a = analyserCle(k);
        if (!a || a.lignee !== props.lignee) throw new ErreurS3(403, "AccessDenied", "clé hors de la lignée courante");
        // Litestream ne supprime jamais le dernier fichier de niveau 0 : personne d'autre non plus.
        if (a.niveau === 0 && a.max >= etat.temoin) throw new ErreurS3(403, "AccessDenied", "dernier fichier de niveau 0 protégé");
      }
      const d = await appeler(() => objet.reserveDebut({ bail: props.bail, operation: "delete", octets }));
      if (!d.ok) throw refusDebut(d);
      let succes = false;
      try {
        await r2.delete(cles.map((k) => `${props.dossier}/${k}`));
        succes = true;
      } finally {
        await objet.reserveFin({ ticket: d.ticket, succes, operation: "delete", lignee: d.lignee }).catch(() => {});
      }
      return (reponse = xml(`<DeleteResult xmlns="${XMLNS}">${calme ? "" : cles.map((k) => `<Deleted><Key>${xmlEchapper(k)}</Key></Deleted>`).join("")}</DeleteResult>`));
    }
    const a = analyserCle(cle);
    if (!a) throw new ErreurS3(403, "AccessDenied", "clé hors de la forme de Litestream");
    niveau = a.niveau;
    const ecriture = !["GetObject", "HeadObject"].includes(op.nom);
    if (ecriture ? a.lignee !== props.lignee : !lisibles.has(a.lignee)) throw new ErreurS3(403, "AccessDenied", "lignée refusée");
    const pleine = `${props.dossier}/${cle}`;
    if (op.nom === "GetObject" || op.nom === "HeadObject") {
      const plage = op.nom === "GetObject" ? plageDe(requete) : null;
      let o;
      try {
        o = op.nom === "HeadObject" ? await r2.head(pleine) : await r2.get(pleine, plage ? { range: plage } : {});
      } catch (e) {
        if (/range|plage/i.test(String(e?.message))) throw new ErreurS3(416, "InvalidRange", "plage hors de l'objet");
        throw new ErreurS3(503, "ServiceUnavailable", "R2 indisponible");
      }
      if (!o) {
        if (op.nom === "HeadObject") return (reponse = new Response(null, { status: 404, headers: { "x-amz-request-id": idRequete } }));
        throw new ErreurS3(404, "NoSuchKey", "clé absente");
      }
      if (op.nom === "HeadObject") return (reponse = new Response(null, { status: 200, headers: { ...entetesObjet(o), "content-length": String(o.size) } }));
      octets = o.size;
      if (plage) {
        const debutPlage = plage.offset;
        const longueur = Math.min(plage.length ?? o.size - debutPlage, o.size - debutPlage);
        octets = longueur;
        return (reponse = new Response(o.body, { status: 206, headers: { ...entetesObjet(o), "content-range": `bytes ${debutPlage}-${debutPlage + longueur - 1}/${o.size}`, "content-length": String(longueur) } }));
      }
      return (reponse = new Response(o.body, { status: 200, headers: { ...entetesObjet(o), "content-length": String(o.size) } }));
    }
    if (op.nom === "PutObject") {
      const somme = requete.headers.get("x-amz-content-sha256");
      const options = { sha256: somme, customMetadata: metadonnees(requete), onlyIf: new Headers({ "if-none-match": "*" }) };
      // Dans un Worker, le corps passe en flux, de longueur fixée, et R2 vérifie sa somme SHA-256 ; ailleurs (essais),
      // il est lu en entier et vérifié ici.
      let corps;
      if (typeof FixedLengthStream === "function" && requete.body) {
        octets = longueurDe(requete, CORPS_MAX);
        corps = requete.body.pipeThrough(new FixedLengthStream(octets));
      } else {
        corps = await lireCorps(requete, CORPS_MAX, memoire);
        octets = corps.byteLength;
        await verifierSha256(requete, corps);
      }
      return (reponse = await ecrire({ props, r2, objet, pleine, a, octets, somme, operation: "put", faire: () => r2.put(pleine, corps, options) }));
    }
    if (op.nom === "CreateMultipartUpload") {
      const jeton = hexa(crypto.getRandomValues(new Uint8Array(16)));
      const customMetadata = { ...metadonnees(requete), "megga-envoi": jeton };
      // L'ouverture d'un envoi est déclarée à l'objet, comme une partie : le bail vérifié, l'ouverture comptée dans le débit
      // (relecture des phases 1 à 3 : sans compte, des milliers d'envois s'ouvraient de suite).
      const d = await appeler(() => objet.reserveDebut({ bail: props.bail, operation: "envoi", octets: 0 }));
      if (!d.ok) throw refusDebut(d);
      let envoi = null;
      try {
        envoi = await r2.createMultipartUpload(pleine, { customMetadata });
      } finally {
        await objet.reserveFin({ ticket: d.ticket, succes: Boolean(envoi), operation: "envoi", lignee: d.lignee }).catch(() => {});
      }
      return (reponse = xml(`<InitiateMultipartUploadResult xmlns="${XMLNS}"><Bucket>${SEAU}</Bucket><Key>${xmlEchapper(cle)}</Key><UploadId>${xmlEchapper(`${envoi.uploadId}~${jeton}`)}</UploadId></InitiateMultipartUploadResult>`));
    }
    const brut = p.get("uploadId") ?? "";
    const tilde = brut.lastIndexOf("~");
    const uploadId = brut.slice(0, tilde);
    const jeton = brut.slice(tilde + 1);
    if (tilde < 1 || !UPLOAD_ID.test(uploadId) || !JETON_ENVOI.test(jeton)) throw new ErreurS3(404, "NoSuchUpload", "envoi inconnu");
    if (op.nom === "UploadPart") {
      const numero = Number(p.get("partNumber"));
      if (!Number.isInteger(numero) || numero < 1 || numero > 10000) throw new ErreurS3(400, "InvalidArgument", "partNumber");
      const corps = await lireCorps(requete, CORPS_MAX, memoire);
      octets = corps.byteLength;
      await verifierSha256(requete, corps);
      // Une partie est déclarée à l'objet : le bail vérifié, ses octets comptés (constat 9).
      const d = await appeler(() => objet.reserveDebut({ bail: props.bail, operation: "partie", octets }));
      if (!d.ok) throw refusDebut(d);
      let partie = null;
      try {
        partie = await r2.resumeMultipartUpload(pleine, uploadId).uploadPart(numero, corps);
      } catch (e) {
        throw /10024|inconnu|NoSuchUpload|not found/i.test(String(e?.message)) ? new ErreurS3(404, "NoSuchUpload", "envoi inconnu") : new ErreurS3(503, "ServiceUnavailable", "R2 indisponible");
      } finally {
        await objet.reserveFin({ ticket: d.ticket, succes: Boolean(partie), operation: "partie", lignee: d.lignee }).catch(() => {});
      }
      return (reponse = new Response(null, { status: 200, headers: { etag: `"${partie.etag}"` } }));
    }
    if (op.nom === "AbortMultipartUpload") {
      const b = await appeler(() => objet.reserveBail({ bail: props.bail }));
      if (!b.valide) throw refusDebut({ code: "bail" });
      await r2.resumeMultipartUpload(pleine, uploadId).abort().catch(() => {});
      return (reponse = new Response(null, { status: 204 }));
    }
    // CompleteMultipartUpload
    const corps = await lireCorps(requete, XML_MAX, memoire);
    await verifierSha256(requete, corps);
    const parties = partiesDe(new TextDecoder().decode(corps));
    reponse = await ecrire({
      props, r2, objet, pleine, a, octets: 0, somme: null, envoi: jeton, operation: "complete",
      faire: async () => {
        // La liaison n'offre pas de condition sur un envoi en plusieurs parties : la création seule se vérifie avant, et
        // l'objet refuse toute autre écriture de cette clé tant que celle-ci est en cours (src/recopie.js, debut).
        if (await r2.head(pleine)) return null;
        try {
          return await r2.resumeMultipartUpload(pleine, uploadId).complete(parties);
        } catch (e) {
          throw /10024|inconnu|NoSuchUpload|not found/i.test(String(e?.message)) ? new ErreurS3(404, "NoSuchUpload", "envoi inconnu") : new ErreurS3(400, "InvalidPart", "parties refusées");
        }
      },
      apresRefus: () => r2.resumeMultipartUpload(pleine, uploadId).abort().catch(() => {}),
    });
    if (reponse.status === 200 && reponse.headers.has("etag")) {
      const etag = reponse.headers.get("etag");
      reponse = xml(`<CompleteMultipartUploadResult xmlns="${XMLNS}"><Bucket>${SEAU}</Bucket><Key>${xmlEchapper(cle)}</Key><ETag>${xmlEchapper(etag)}</ETag></CompleteMultipartUploadResult>`);
    }
    return reponse;
  } catch (e) {
    const err = e instanceof ErreurS3 ? e : new ErreurS3(503, "ServiceUnavailable", "erreur passagère");
    reponse = reponseErreur(err, url.pathname, idRequete);
    return reponse;
  } finally {
    rendreMemoire(memoire);
    journal({ evt: "reserve", op: op.nom, statut: reponse?.status ?? 0, octets, ms: Date.now() - debut, niveau, famille: props?.famille ?? null, identifiant: props?.identifiant ?? null });
  }
}

/** Une écriture (envoi simple ou fin d'un envoi en plusieurs parties) : déclarée avant et après, en création seule. */
async function ecrire({ props, r2, objet, pleine, a, octets, somme, envoi = null, operation, faire, apresRefus = async () => {} }) {
  const d = await appeler(() => objet.reserveDebut({ bail: props.bail, operation, niveau: a.niveau, max: a.max, octets, envoi }));
  if (!d.ok) {
    // Une écriture déjà faite, rejouée à l'identique (réponse perdue, nouvel essai du SDK) : acceptée sans rien changer.
    if (d.code === "temoin") {
      const rejouee = await identique(r2, pleine, somme, envoi);
      if (rejouee) return new Response(null, { status: 200, headers: { etag: rejouee } });
      await apresRefus();
    }
    throw refusDebut(d);
  }
  let o = null;
  let succes = false;
  try {
    o = await faire();
    succes = Boolean(o);
  } catch (e) {
    if (e instanceof ErreurS3) throw e;
    if (/10037|checksum|did not match/i.test(String(e?.message))) throw new ErreurS3(400, "BadDigest", "somme refusée par R2");
    throw new ErreurS3(503, "ServiceUnavailable", "R2 indisponible");
  } finally {
    await objet.reserveFin({ ticket: d.ticket, succes, operation, niveau: a.niveau, max: a.max, lignee: d.lignee }).catch(() => {});
  }
  if (!o) {
    const rejouee = await identique(r2, pleine, somme, envoi);
    if (rejouee) return new Response(null, { status: 200, headers: { etag: rejouee } });
    await apresRefus();
    throw new ErreurS3(412, "PreconditionFailed", "MEGGA-CREATION-SEULE : la clé existe avec un autre contenu");
  }
  return new Response(null, { status: 200, headers: { etag: o.httpEtag } });
}

/**
 * L'ETag de l'objet s'il est le même envoi, rejoué : la même somme SHA-256 (envoi simple), ou le même jeton d'envoi
 * (envoi en plusieurs parties, dont R2 ne garde pas de somme entière). Sinon null.
 */
async function identique(r2, pleine, somme, envoi = null) {
  if (!somme && !envoi) return null;
  const o = await r2.head(pleine).catch(() => null);
  if (!o) return null;
  if (envoi) return o.customMetadata?.["megga-envoi"] === envoi ? o.httpEtag : null;
  const gardee = o.checksums?.sha256;
  return gardee && hexa(gardee) === somme ? o.httpEtag : null;
}

async function lister(p, props, lisibles, r2, journal) {
  if (p.get("list-type") !== "2") throw new ErreurS3(501, "NotImplemented", "ListObjects v1");
  const prefixe = p.get("prefix") ?? "";
  const a = analyserPrefixe(prefixe);
  if (!a || !lisibles.has(a.lignee)) throw new ErreurS3(403, "AccessDenied", "préfixe refusé");
  const delimiteur = p.get("delimiter");
  if (delimiteur !== null && delimiteur !== "/") throw new ErreurS3(501, "NotImplemented", "délimiteur");
  const max = LISTE_MAX;
  const base = `${props.dossier}/`;
  const options = { prefix: base + prefixe, limit: max };
  if (delimiteur) options.delimiter = delimiteur;
  const jeton = p.get("continuation-token");
  if (jeton) options.cursor = await curseurEntrant(props.secret, prefixe, jeton);
  const l = await r2.list(options).catch(() => {
    throw new ErreurS3(503, "ServiceUnavailable", "R2 indisponible");
  });
  const objets = [];
  for (const o of l.objects) {
    // Toute clé hors du dossier est écartée et signalée : la liaison ne devrait jamais en rendre.
    if (!o.key.startsWith(base)) {
      journal({ evt: "reserve_anomalie", quoi: "cle_hors_dossier" });
      continue;
    }
    objets.push(o);
  }
  const contenus = objets
    .map((o) => `<Contents><Key>${xmlEchapper(o.key.slice(base.length))}</Key><LastModified>${o.uploaded.toISOString()}</LastModified><ETag>${xmlEchapper(o.httpEtag)}</ETag><Size>${o.size}</Size><StorageClass>STANDARD</StorageClass></Contents>`)
    .join("");
  const prefixes = (l.delimitedPrefixes ?? []).filter((x) => x.startsWith(base)).map((x) => `<CommonPrefixes><Prefix>${xmlEchapper(x.slice(base.length))}</Prefix></CommonPrefixes>`).join("");
  let suite = `<KeyCount>${objets.length + (l.delimitedPrefixes?.length ?? 0)}</KeyCount>`;
  if (jeton) suite += `<ContinuationToken>${xmlEchapper(jeton)}</ContinuationToken>`;
  if (l.truncated) suite += `<NextContinuationToken>${xmlEchapper(await curseurSortant(props.secret, prefixe, l.cursor))}</NextContinuationToken>`;
  return xml(
    `<ListBucketResult xmlns="${XMLNS}"><Name>${SEAU}</Name><Prefix>${xmlEchapper(prefixe)}</Prefix>${delimiteur ? `<Delimiter>/</Delimiter>` : ""}<MaxKeys>${max}</MaxKeys><IsTruncated>${Boolean(l.truncated)}</IsTruncated>${suite}${contenus}${prefixes}</ListBucketResult>`,
  );
}

// Les objets des propriétaires, par famille et juridiction : une table fermée.
const OBJETS = {
  "clients/eu": { liaison: "AGENTS_EUROPE", juridiction: "eu" },
  "clients/us": { liaison: "AGENTS_ETATS_UNIS", juridiction: "us" },
  "atelier/eu": { liaison: "ATELIER", juridiction: "eu" },
  // La console de MEGGA (phase 6) : son objet vit dans son propre Worker, megga-console, qui porte la liaison CONSOLE. La
  // porte n'a pas cette liaison : chez elle, des props de cette famille restent refusées (« objet introuvable »).
  "console/eu": { liaison: "CONSOLE", juridiction: "eu" },
};

/** L'objet du propriétaire, retrouvé par ses props (jamais par ce que le conteneur envoie). */
export function objetDe(env, props) {
  const t = OBJETS[`${props?.famille}/${props?.juridiction}`];
  const espace = t && env[t.liaison]?.jurisdiction(t.juridiction);
  if (!espace || !props?.objet) throw new Error("objet introuvable");
  // R46 : par son nom, jamais par idFromString. Un objet joint par idFromString n'a pas de nom (ctx.id.name : documentation de
  // Cloudflare, Durable Objects, api/id) ; et sur le banc, l'instance est restée sans nom toute sa vie quand c'était son
  // premier appel (phase-4.md, 5.13). Le nom des props (props.identifiant) doit redonner props.objet : sinon, refus
  // (jamais un autre objet).
  const id = typeof props.identifiant === "string" && props.identifiant ? espace.idFromName(props.identifiant) : null;
  if (!id || id.toString() !== props.objet) throw new Error("objet introuvable");
  return espace.get(id);
}

/** Le seau d'un usage (recopies ou exports) dans la juridiction des props. */
export function seauDe(env, props, usage) {
  const nom = LIAISONS[props?.juridiction]?.[usage];
  if (!nom || !env[nom]) throw new Error(`seau ${usage} absent pour la juridiction`);
  return env[nom];
}

const journalJson = (e) => console.log(JSON.stringify(e));

export class Reserve extends WorkerEntrypoint {
  async fetch(requete) {
    const props = this.ctx.props ?? {};
    let r2;
    let objet;
    try {
      r2 = seauDe(this.env, props, "recopies");
      objet = objetDe(this.env, props);
    } catch {
      return reponseErreur(new ErreurS3(503, "ServiceUnavailable", "réserve mal configurée"), "/", "0");
    }
    return servirReserve(requete, { props, r2, objet, journal: journalJson });
  }
}
