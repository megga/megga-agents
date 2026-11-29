// La réserve sur ce poste, pour les essais avec le vrai binaire de Litestream (phase 1 : la capture des opérations,
// l'aller et retour local, l'amorce). Le vrai code de la réserve (src/reserve.js) et de l'état de la recopie
// (src/recopie.js), un R2 simulé en mémoire, un objet simulé en mémoire. Rien ne sort de ce poste.
//
//   node --import ./test/bouchons/enregistrer.js test/outils/serveur-reserve.js <port du harnais> [capture.jsonl]
//
// Comme sur Cloudflare, chaque conteneur a sa propre interception, avec les props de son bail : ici, un port par
// démarrage. Un conteneur périmé garde son port et ses props (son ancien bail), comme il garderait son interception.
//
// Le harnais, sur le port du harnais (jamais servi par la porte) :
//   POST /_harnais/demarrer?service=normal   un bail neuf et son port : { port, bail, lignee, source, attente_ms }
//   GET  /_harnais/etat                      l'état de la recopie (sans secret)
//   POST /_harnais/temoin?valeur=N           force le témoin de la lignée courante (essai d'une recopie tronquée)
//   POST /_harnais/lignee                    une lignée neuve, en préparation depuis la courante
//   POST /_harnais/retenir?ms=N              chaque écriture attend N ms avant R2 (essai d'une écriture en cours)
//   POST /_harnais/muette?oui=1              la réserve ne répond plus à /_etat (essai d'une réserve muette)
//   GET  /_harnais/objets                    les clés du R2 simulé et leur taille
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { Readable } from "node:stream";
import { EtatRecopie } from "../../src/recopie.js";
import { servirReserve } from "../../src/reserve.js";
import { R2Simule } from "./r2.js";

const portHarnais = Number(process.argv[2] ?? 9010);
const fichierCapture = process.argv[3] || null;
// 127.0.0.1 par défaut ; RESERVE_ADRESSE=0.0.0.0 pour un conteneur Docker du poste (essai de l'image, données fabriquées).
const ADRESSE = process.env.RESERVE_ADRESSE ?? "127.0.0.1";

const stockage = new Map();
const etat = new EtatRecopie(
  { get: async (k) => structuredClone(stockage.get(k)), put: async (k, v) => void stockage.set(k, structuredClone(v)) },
  { attendre: (ms) => new Promise((r) => setTimeout(r, ms)), alerter: async (quoi, m) => console.error(`ALERTE ${quoi} : ${m}`) },
);
const r2 = new R2Simule();
let retenirMs = 0;
let muette = false;
const objet = {
  reserveEtat: (a) => etat.pourReserve(a),
  reserveBail: (a) => etat.bail(a),
  reserveDebut: async (a) => {
    const d = await etat.debut(a);
    if (d.ok && retenirMs) await new Promise((r) => setTimeout(r, retenirMs));
    return d;
  },
  reserveFin: (a) => etat.fin(a),
};
const IDENTITE = { famille: "clients", identifiant: "essai-local", juridiction: "eu", objet: "0".repeat(64) };

/** Ce qu'on garde d'une requête : sa forme, jamais un contenu ni l'en-tête authorization. */
function capter(requete, reponse, octets, ms) {
  if (!fichierCapture) return;
  const url = new URL(requete.url);
  const forme = url.pathname
    .replace(/\/[0-9]+\/000[0-9]\/[0-9a-f]{16}-[0-9a-f]{16}\.ltx$/, "/<lignee>/<niveau>/<min>-<max>.ltx")
    .replace(/^\/recopie\/?$/, "/<seau>")
    .replace(/^\/recopie\//, "/<seau>/");
  const parametres = Object.fromEntries(
    [...url.searchParams].map(([k, v]) => [k, ["x-id", "list-type", "delete", "uploads", "delimiter"].includes(k) ? v : k === "prefix" ? v.replace(/^[0-9]+/, "<lignee>") : "<valeur>"]),
  );
  const entetes = {};
  for (const [k, v] of requete.headers) {
    if (k === "authorization") entetes[k] = v.replace(/Credential=[^/]+/, "Credential=<identifiant>").replace(/Signature=[0-9a-f]+/, "Signature=<signature>");
    else if (k === "x-amz-content-sha256") entetes[k] = /^[0-9a-f]{64}$/.test(v) ? "<sha256 hex>" : v;
    else if (["x-amz-date", "amz-sdk-invocation-id", "content-md5", "host", "x-amz-checksum-crc32"].includes(k)) entetes[k] = "<valeur>";
    else if (k === "x-amz-meta-litestream-timestamp") entetes[k] = "<horodatage>";
    else if (k === "content-length") entetes[k] = "<n>";
    else entetes[k] = v;
  }
  appendFileSync(fichierCapture, JSON.stringify({ t: new Date().toISOString(), methode: requete.method, chemin: forme, parametres, entetes, octets, statut: reponse.status, ms }) + "\n");
}

async function servir(req, res, props) {
  const debut = Date.now();
  const url = new URL(req.url, "http://r2.megga.internal");
  if (muette && url.pathname === "/_etat") {
    res.writeHead(503);
    return res.end();
  }
  const sansCorps = req.method === "GET" || req.method === "HEAD";
  const requete = new Request(url, { method: req.method, headers: req.headers, body: sansCorps ? undefined : Readable.toWeb(req), duplex: "half" });
  let octets = 0;
  const reponse = await servirReserve(requete, { props, r2, objet, journal: (e) => (octets = e.octets ?? 0) });
  capter(requete, reponse, octets, Date.now() - debut);
  res.writeHead(reponse.status, Object.fromEntries(reponse.headers));
  if (req.method === "HEAD" || !reponse.body) return res.end();
  for await (const morceau of reponse.body) res.write(morceau);
  res.end();
}

/** Un démarrage : un bail neuf, et une interception (un port) qui garde ses props. */
async function demarrer(service) {
  await etat.incarnation(undefined);
  const b = await etat.nouveauBail(service, { attenteMs: 5000 });
  const props = await etat.props(IDENTITE);
  const serveur = createServer((req, res) =>
    servir(req, res, props).catch((e) => {
      console.error("réserve :", e);
      res.writeHead(500);
      res.end();
    }),
  );
  await new Promise((r) => serveur.listen(0, ADRESSE, r));
  return { port: serveur.address().port, ...b };
}

async function harnais(url, methode) {
  const action = url.pathname.slice("/_harnais/".length);
  const e = await etat.charger();
  if (action === "demarrer" && methode === "POST") return demarrer(url.searchParams.get("service") ?? "normal");
  if (action === "etat") return { ...(await etat.resume()), muette, retenir_ms: retenirMs };
  if (action === "temoin" && methode === "POST") {
    e.temoins[e.lignee] = Number(url.searchParams.get("valeur"));
    await etat.enregistrer();
    return { temoins: e.temoins };
  }
  if (action === "lignee" && methode === "POST") {
    e.source = e.lignee;
    e.lignee += 1;
    e.temoins[e.lignee] = 0;
    await etat.enregistrer();
    return { lignee: e.lignee, source: e.source };
  }
  if (action === "retenir" && methode === "POST") {
    retenirMs = Number(url.searchParams.get("ms") ?? 0);
    return { retenir_ms: retenirMs };
  }
  if (action === "muette" && methode === "POST") {
    muette = url.searchParams.get("oui") === "1";
    return { muette };
  }
  if (action === "objets") return [...r2.objets.values()].map((o) => ({ cle: o.key, octets: o.size }));
  return { erreur: "action inconnue" };
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://harnais");
    const r = await harnais(url, req.method);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(r));
  } catch (e) {
    console.error("harnais :", e);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ erreur: String(e?.message ?? e) }));
  }
}).listen(portHarnais, ADRESSE, () => console.log(`harnais de la réserve locale sur http://${ADRESSE}:${portHarnais}`));
