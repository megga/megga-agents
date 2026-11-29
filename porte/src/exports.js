// L'entrée des exports (option B ; plan, docs/base-cloudflare/README.md, section 5.4) : http://exports.megga.internal.
//
// Une interception sortante servie à côté du conteneur, avec les props de son objet, sur le seau des exports de sa
// juridiction (EXPORTS_EU, EXPORTS_US : créés en phase 3, avec leurs verrous et leurs règles de cycle de vie).
// - Elle n'accepte que l'écriture d'un export, dont elle choisit elle-même la clé :
//   <genre>/<famille>/<identifiant>/<incarnation>/<horodatage>-<aléa>.export, genre quotidien ou mensuel ;
//   en création seule, avec un plafond de taille et un nombre d'exports par jour, comptés par l'objet ; d'un genre que
//   l'objet a demandé (src/agent.js, exporter).
// - Un export plus gros qu'une requête part en plusieurs parties : l'envoi est un jeton scellé (la clé et l'envoi R2),
//   que seul ce conteneur, pendant ce bail, peut compléter. Chaque partie rend un reçu scellé (son ETag et sa taille) :
//   à la fin, leur somme tient le plafond de taille, sans que l'entrée garde rien.
// - Elle ne rend un export en lecture qu'au service « restauration », désigné par l'objet dans les props.
// - Les exports sont chiffrés dans le conteneur (phase 3) : l'entrée ne voit que des octets, vérifiés par leur SHA-256.

import { WorkerEntrypoint } from "cloudflare:workers";
import { egalConstant, lireExactement, objetDe, prendreMemoire, rendreMemoire, seauDe } from "./reserve.js";

export const PARTIE_MAX = 32 * 1024 * 1024;
export const EXPORT_MAX = 4 * 1024 ** 3;
const GENRES = new Set(["quotidien", "mensuel"]);
const SHA256 = /^[0-9a-f]{64}$/;
const NOM = /^(quotidien|mensuel)\/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export)$/;

const json = (v, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
const refus = (status, erreur) => json({ erreur }, status);
// La mémoire de l'isolat est prise par d'autres corps (ceux de la réserve compris) : à réessayer.
const occupe = () => Response.json({ erreur: "trop de corps en mémoire : réessayer" }, { status: 503, headers: { "cache-control": "no-store", "retry-after": "1" } });

const hexa = (tampon) => [...new Uint8Array(tampon)].map((o) => o.toString(16).padStart(2, "0")).join("");
const b64url = (o) => btoa(String.fromCharCode(...o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (s) => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b + "=".repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

async function sceau(secret, texte) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(`exports:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte)))).slice(0, 32);
}

/** Le jeton d'un envoi en plusieurs parties : la clé et l'envoi R2, scellés avec le secret du bail. */
async function jetonEnvoi(secret, cle, uploadId) {
  const corps = b64url(new TextEncoder().encode(JSON.stringify([cle, uploadId])));
  return `${corps}.${await sceau(secret, corps)}`;
}

async function lireJeton(secret, jeton) {
  const m = /^([A-Za-z0-9_-]{1,4096})\.([A-Za-z0-9_-]{32})$/.exec(jeton ?? "");
  if (!m || !egalConstant(m[2], await sceau(secret, m[1]))) return null;
  try {
    const [cle, uploadId] = JSON.parse(new TextDecoder().decode(deB64url(m[1])));
    return typeof cle === "string" && typeof uploadId === "string" ? { cle, uploadId } : null;
  } catch {
    return null;
  }
}

/**
 * Le reçu d'une partie, rendu à la place de son ETag : l'ETag, la taille, et un sceau qui les lie à l'envoi et au numéro.
 * Le noyau le renvoie tel quel à la fin de l'envoi.
 */
async function recuPartie(secret, uploadId, numero, etag, octets) {
  return `${etag}:${octets}:${await sceau(secret, `partie\n${uploadId}\n${numero}\n${etag}\n${octets}`)}`;
}

async function lireRecu(secret, uploadId, numero, recu) {
  const m = /^([^:\s]{1,200}):([0-9]{1,12}):([A-Za-z0-9_-]{32})$/.exec(recu ?? "");
  if (!m || !egalConstant(m[3], await sceau(secret, `partie\n${uploadId}\n${numero}\n${m[1]}\n${m[2]}`))) return null;
  return { etag: m[1], octets: Number(m[2]) };
}

/** Le refus d'une écriture par l'objet (reserveDebut) : un plafond, un genre qu'il n'a pas demandé, ou un bail retiré. */
const refusObjet = (d) => (d.code === "debit" ? refus(429, "plafond d'exports atteint") : refus(403, d.code === "genre" ? "genre d'export non demandé" : "refusé"));

function horodatage(t = new Date()) {
  return t.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function alea() {
  return hexa(crypto.getRandomValues(new Uint8Array(8)));
}

/** Ce qu'un corps annonce, jugé avant de le lire : sa longueur, plafonnée, et sa somme SHA-256 (x-megga-sha256). */
function corpsAnnonce(requete, plafond) {
  const annoncee = requete.headers.get("content-length");
  if (!/^[0-9]{1,12}$/.test(annoncee ?? "")) return { erreur: [411, "longueur annoncée exigée"] };
  if (Number(annoncee) > plafond) return { erreur: [413, "trop gros"] };
  const somme = requete.headers.get("x-megga-sha256") ?? "";
  if (!SHA256.test(somme)) return { erreur: [400, "somme SHA-256 exigée (x-megga-sha256)"] };
  return { longueur: Number(annoncee), somme };
}

/** Le corps annoncé (corpsAnnonce), lu en flux, jamais au-delà de sa longueur, et vérifié par sa somme SHA-256. */
async function corpsVerifie(requete, { longueur, somme }) {
  const { corps, erreur } = await lireExactement(requete, longueur);
  if (erreur) return { erreur: [400, "longueur fausse"] };
  if (hexa(await crypto.subtle.digest("SHA-256", corps)) !== somme) return { erreur: [400, "somme SHA-256 fausse"] };
  return { corps };
}

/**
 * Sert une requête du noyau. `ctx` : { props, r2 (le seau des exports de la juridiction), objet (reserveBail,
 * reserveDebut, reserveFin), journal }.
 */
export async function servirExports(requete, { props, r2, objet, journal = () => {} }) {
  const debut = Date.now();
  const url = new URL(requete.url);
  const morceaux = url.pathname.split("/").filter(Boolean);
  let op = "?";
  let octets = 0;
  let reponse;
  // Les octets des corps tenus en entier par cette requête, pris sur la mémoire de l'isolat et rendus à la fin.
  const memoire = { octets: 0 };
  try {
    if (!props?.dossier || !props?.bail || !props?.secret) return (reponse = refus(403, "props incomplètes"));
    const methode = requete.method;
    // La lecture : le service restauration seul.
    if (methode === "GET") {
      op = "lire";
      if (props.service !== "restauration") return (reponse = refus(403, "lecture réservée au service restauration"));
      if (morceaux.length === 0) {
        const liste = [];
        for (const genre of GENRES) {
          let curseur;
          do {
            const l = await r2.list({ prefix: `${genre}/${props.dossier}/`, cursor: curseur, limit: 1000 });
            for (const o of l.objects) liste.push({ cle: `${genre}/${o.key.split("/").at(-1)}`, octets: o.size, quand: o.uploaded.toISOString() });
            curseur = l.truncated ? l.cursor : undefined;
          } while (curseur);
        }
        return (reponse = json({ exports: liste }));
      }
      const m = NOM.exec(morceaux.join("/"));
      if (!m) return (reponse = refus(404, "export inconnu"));
      const o = await r2.get(`${m[1]}/${props.dossier}/${m[2]}`);
      if (!o) return (reponse = refus(404, "export inconnu"));
      octets = o.size;
      return (reponse = new Response(o.body, { headers: { "content-length": String(o.size), "content-type": "application/octet-stream" } }));
    }
    // Toute écriture : un bail valide.
    const bail = await objet.reserveBail({ bail: props.bail });
    if (!bail.valide) return (reponse = refus(403, "bail retiré"));
    if (methode === "PUT" && morceaux.length === 1 && GENRES.has(morceaux[0])) {
      op = "export";
      // Avant de lire le corps : ce qu'il annonce, la mémoire de l'isolat, puis le bail et les plafonds (relecture des
      // phases 1 à 3, I6). Un corps qui dément son annonce est refusé après, son export compté.
      const annonce = corpsAnnonce(requete, PARTIE_MAX);
      if (annonce.erreur) return (reponse = refus(...annonce.erreur));
      if (!prendreMemoire(annonce.longueur, memoire)) return (reponse = occupe());
      const d = await objet.reserveDebut({ bail: props.bail, operation: "export", octets: annonce.longueur, genre: morceaux[0] });
      if (!d.ok) return (reponse = refusObjet(d));
      const cle = `${morceaux[0]}/${props.dossier}/${horodatage()}-${alea()}.export`;
      let o = null;
      try {
        const { corps, erreur } = await corpsVerifie(requete, annonce);
        if (erreur) return (reponse = refus(...erreur));
        octets = corps.byteLength;
        o = await r2.put(cle, corps, { sha256: annonce.somme, onlyIf: new Headers({ "if-none-match": "*" }) });
      } finally {
        await objet.reserveFin({ ticket: d.ticket, succes: Boolean(o), operation: "export", lignee: d.lignee }).catch(() => {});
      }
      if (!o) return (reponse = refus(409, "clé déjà prise"));
      return (reponse = json({ cle: `${morceaux[0]}/${cle.split("/").at(-1)}`, octets }, 201));
    }
    if (methode === "POST" && morceaux.length === 2 && GENRES.has(morceaux[0]) && morceaux[1] === "envois") {
      op = "envoi";
      // Chaque envoi ouvert est compté (64 par jour), dans le budget des exports, jamais dans celui de la recopie.
      const d = await objet.reserveDebut({ bail: props.bail, operation: "envoi_export", octets: 0, genre: morceaux[0] });
      if (!d.ok) return (reponse = refusObjet(d));
      const cle = `${morceaux[0]}/${props.dossier}/${horodatage()}-${alea()}.export`;
      let envoi = null;
      try {
        envoi = await r2.createMultipartUpload(cle);
      } finally {
        await objet.reserveFin({ ticket: d.ticket, succes: Boolean(envoi), operation: "envoi_export", lignee: d.lignee }).catch(() => {});
      }
      return (reponse = json({ envoi: await jetonEnvoi(props.secret, cle, envoi.uploadId) }, 201));
    }
    if (morceaux[0] === "envois" && morceaux.length >= 2) {
      const e = await lireJeton(props.secret, morceaux[1]);
      if (!e || !e.cle.includes(`/${props.dossier}/`)) return (reponse = refus(403, "envoi refusé"));
      const envoi = r2.resumeMultipartUpload(e.cle, e.uploadId);
      if (methode === "PUT" && morceaux.length === 3 && /^[1-9][0-9]{0,4}$/.test(morceaux[2])) {
        op = "partie";
        // Comme un export simple : l'annonce, la mémoire, le bail et les plafonds, puis le corps.
        const annonce = corpsAnnonce(requete, PARTIE_MAX);
        if (annonce.erreur) return (reponse = refus(...annonce.erreur));
        if (!prendreMemoire(annonce.longueur, memoire)) return (reponse = occupe());
        // Chaque partie compte dans le volume du jour du propriétaire : un export ne grossit pas sans limite.
        const d = await objet.reserveDebut({ bail: props.bail, operation: "partie_export", octets: annonce.longueur });
        if (!d.ok) return (reponse = refusObjet(d));
        let partie = null;
        try {
          const { corps, erreur } = await corpsVerifie(requete, annonce);
          if (erreur) return (reponse = refus(...erreur));
          octets = corps.byteLength;
          partie = await envoi.uploadPart(Number(morceaux[2]), corps);
        } finally {
          await objet.reserveFin({ ticket: d.ticket, succes: Boolean(partie), operation: "partie_export", lignee: d.lignee }).catch(() => {});
        }
        return (reponse = json({ etag: await recuPartie(props.secret, e.uploadId, Number(morceaux[2]), partie.etag, octets) }));
      }
      if (methode === "POST" && morceaux.length === 3 && morceaux[2] === "fin") {
        op = "fin";
        // Le corps de la fin, lu avec un plafond (constat 7) et sur la mémoire de l'isolat : une liste de parties, rien de plus.
        let parties = null;
        const taille = requete.headers.get("content-length") ?? "";
        if (/^[0-9]{1,7}$/.test(taille) && Number(taille) <= 1024 * 1024) {
          if (!prendreMemoire(Number(taille), memoire)) return (reponse = occupe());
          const { corps } = await lireExactement(requete, Number(taille));
          try {
            parties = corps ? JSON.parse(new TextDecoder().decode(corps))?.parties : null;
          } catch {
            parties = null;
          }
        }
        if (!Array.isArray(parties) || !parties.length || parties.length > 10000 || !parties.every((p) => Number.isInteger(p?.n) && typeof p?.etag === "string"))
          return (reponse = refus(400, "parties : [{n, etag}]"));
        // Le plafond de taille, avant de finir (un export fini ne s'efface plus : le seau est sous verrou) : la somme des
        // parties, d'après leurs reçus. Au-delà, l'envoi est abandonné.
        const finies = [];
        let total = 0;
        for (const p of parties) {
          const recu = await lireRecu(props.secret, e.uploadId, p.n, p.etag);
          if (!recu) return (reponse = refus(400, "parties : l'ETag de chaque partie, tel que l'entrée l'a rendu"));
          total += recu.octets;
          finies.push({ partNumber: p.n, etag: recu.etag });
        }
        if (total > EXPORT_MAX) {
          await envoi.abort().catch(() => {});
          return (reponse = refus(413, "trop gros"));
        }
        const d = await objet.reserveDebut({ bail: props.bail, operation: "export", octets: 0 });
        if (!d.ok) return (reponse = refusObjet(d));
        let o = null;
        try {
          if (!(await r2.head(e.cle))) o = await envoi.complete(finies);
        } finally {
          await objet.reserveFin({ ticket: d.ticket, succes: Boolean(o), operation: "export", lignee: d.lignee }).catch(() => {});
        }
        if (!o) return (reponse = refus(409, "clé déjà prise"));
        // Les reçus disaient moins que R2 : un reçu forgé (il faut le secret du bail). Rien ne l'efface, c'est signalé.
        if (o.size > EXPORT_MAX) journal({ evt: "exports_anomalie", quoi: "export_tres_gros" });
        octets = o.size;
        return (reponse = json({ cle: `${e.cle.split("/")[0]}/${e.cle.split("/").at(-1)}`, octets: o.size }, 201));
      }
      if (methode === "DELETE" && morceaux.length === 2) {
        op = "abandon";
        await envoi.abort().catch(() => {});
        return (reponse = new Response(null, { status: 204 }));
      }
    }
    return (reponse = refus(405, "seule l'écriture d'un export est permise"));
  } catch {
    return (reponse = refus(503, "erreur passagère"));
  } finally {
    rendreMemoire(memoire);
    journal({ evt: "exports", op, statut: reponse?.status ?? 0, octets, ms: Date.now() - debut, famille: props?.famille ?? null, identifiant: props?.identifiant ?? null });
  }
}

export class Exports extends WorkerEntrypoint {
  async fetch(requete) {
    const props = this.ctx.props ?? {};
    let r2;
    let objet;
    try {
      r2 = seauDe(this.env, props, "exports");
      objet = objetDe(this.env, props);
    } catch {
      return refus(503, "entrée des exports mal configurée");
    }
    return servirExports(requete, { props, r2, objet, journal: (e) => console.log(JSON.stringify(e)) });
  }
}
