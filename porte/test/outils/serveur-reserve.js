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
// Et pour la phase 3 (la restauration, le registre, les exports ; docs/base-cloudflare/phase-3.md) :
//   POST /_harnais/demarrer?service=restauration   le bail du service « restauration » (une restauration ouverte)
//   POST /_harnais/restaurer?quand=<ms>       ouvre une restauration à un instant donné (une lignée neuve)
//   POST /_harnais/restaurer?export=<clé>&cle_donnees=<hex>   ouvre une restauration depuis un export
//   POST /_harnais/terminer                  le service arrêté : son bail retiré, la bascule ou l'abandon
//   POST /_harnais/retirer                   retire le bail courant (un conteneur arrêté)
//   POST /_harnais/effacer?personne=…        inscrit une personne au registre d'effacements
//   GET  /_harnais/exports                   les clés du seau des exports simulé
// Et pour la phase 4 (la migration depuis Neon et son retour ; docs/base-cloudflare/phase-4.md) :
//   POST /_harnais/migrer?genre=aller|retour ouvre une migration (la copie) ou un retour arrière
//   POST /_harnais/demarrer?service=migration le bail du service « migration » pour l'étape en cours
//   POST /_harnais/terminer_migration         le service arrêté : son bail retiré, l'étape conclue
//   GET  /_harnais/migration                  l'état de la migration (sans empreinte)
// Chaque démarrage a aussi son entrée des exports (src/exports.js) sur un second port : { port_exports }.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { Readable } from "node:stream";
import { Registre } from "../../src/effacements.js";
import { servirExports } from "../../src/exports.js";
import { EtatRecopie } from "../../src/recopie.js";
import { servirReserve } from "../../src/reserve.js";
import { R2Simule } from "./r2.js";

const portHarnais = Number(process.argv[2] ?? 9010);
const fichierCapture = process.argv[3] || null;
// 127.0.0.1 par défaut ; RESERVE_ADRESSE=0.0.0.0 pour un conteneur Docker du poste (essai de l'image, données fabriquées).
const ADRESSE = process.env.RESERVE_ADRESSE ?? "127.0.0.1";

const stockage = new Map();
const stock = {
  get: async (k) => structuredClone(stockage.get(k)),
  put: async (k, v) => void stockage.set(k, structuredClone(v)),
  delete: async (k) => stockage.delete(k),
  list: async ({ prefix = "" } = {}) => new Map([...stockage].filter(([k]) => k.startsWith(prefix))),
};
// RESERVE_TABLES : les tables qu'un compte rendu de migration peut nommer, séparées par des virgules (la console de MEGGA,
// phase 6, lot 3) ; sans elle, celles du noyau.
const TABLES = process.env.RESERVE_TABLES ? process.env.RESERVE_TABLES.split(",") : null;
const etat = new EtatRecopie(stock, { attendre: (ms) => new Promise((r) => setTimeout(r, ms)), alerter: async (quoi, m) => console.error(`ALERTE ${quoi} : ${m}`), tables: TABLES });
const registre = new Registre(stock);
const r2 = new R2Simule();
const r2Exports = new R2Simule();
let retenirMs = 0;
let muette = false;
// Le compte rendu du service « restauration » retenu (essai d'une bascule interrompue) : un conteneur tué pendant ce
// temps ne le remet jamais.
let retenirRapportMs = 0;
const objet = {
  reserveEtat: (a) => etat.pourReserve(a),
  reserveBail: (a) => etat.bail(a),
  reserveDebut: async (a) => {
    const d = await etat.debut(a);
    if (d.ok && retenirMs) await new Promise((r) => setTimeout(r, retenirMs));
    return d;
  },
  reserveFin: (a) => etat.fin(a),
  reserveEffacements: async ({ bail }) => {
    const r = await etat.remettreRegistre({ bail });
    return r.ok ? { ok: true, ...(await registre.tout()) } : r;
  },
  reserveRestauration: (a) => etat.compteRenduRestauration(a),
  reserveMigration: (a) => etat.compteRenduMigration(a),
};
// Le propriétaire des essais : un client (par défaut), ou l'atelier (phase 5 de la base) : RESERVE_FAMILLE=atelier,
// RESERVE_IDENTIFIANT=megga, RESERVE_PROPRIETAIRE=megga (celui que la migration et la restauration annoncent au service).
const IDENTITE = { famille: process.env.RESERVE_FAMILLE ?? "clients", identifiant: process.env.RESERVE_IDENTIFIANT ?? "essai-local", juridiction: "eu", objet: "0".repeat(64) };
const PROPRIETAIRE = process.env.RESERVE_PROPRIETAIRE ?? "essai-recopie";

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
  if (url.pathname === "/_restauration" && retenirRapportMs) {
    await new Promise((r) => setTimeout(r, retenirRapportMs));
    if (req.socket.destroyed) return; // le conteneur est mort avant que son compte rendu n'arrive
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

async function servirEntree(req, res, props) {
  const url = new URL(req.url, "http://exports.megga.internal");
  const sansCorps = req.method === "GET" || req.method === "HEAD";
  const requete = new Request(url, { method: req.method, headers: req.headers, body: sansCorps ? undefined : Readable.toWeb(req), duplex: "half" });
  const reponse = await servirExports(requete, { props, r2: r2Exports, objet });
  res.writeHead(reponse.status, Object.fromEntries(reponse.headers));
  if (!reponse.body) return res.end();
  for await (const morceau of reponse.body) res.write(morceau);
  res.end();
}

async function ecouter(servirUne, props) {
  const serveur = createServer((req, res) =>
    servirUne(req, res, props).catch((e) => {
      console.error("harnais :", e);
      res.writeHead(500);
      res.end();
    }),
  );
  await new Promise((r) => serveur.listen(0, ADRESSE, r));
  return serveur.address().port;
}

/** Un démarrage : un bail neuf, et deux interceptions (deux ports) qui gardent leurs props : la réserve, les exports. */
async function demarrer(service) {
  await etat.incarnation(undefined);
  const b = await etat.nouveauBail(service, { attenteMs: 5000 });
  const props = await etat.props(IDENTITE);
  return { port: await ecouter(servir, props), port_exports: await ecouter(servirEntree, props), ...b };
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
  if (action === "retenir_rapport" && methode === "POST") {
    retenirRapportMs = Number(url.searchParams.get("ms") ?? 0);
    return { retenir_rapport_ms: retenirRapportMs };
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
  if (action === "restaurer" && methode === "POST") {
    const quand = url.searchParams.get("quand");
    return etat.ouvrirRestauration(quand ? { quand: Number(quand), proprietaire: PROPRIETAIRE } : { export: url.searchParams.get("export"), cle_donnees: url.searchParams.get("cle_donnees"), proprietaire: PROPRIETAIRE });
  }
  if (action === "terminer" && methode === "POST") {
    await etat.retirerBail();
    return etat.terminerRestauration();
  }
  if (action === "retirer" && methode === "POST") return { retire: await etat.retirerBail() };
  if (action === "migrer" && methode === "POST") {
    await etat.incarnation(undefined);
    return url.searchParams.get("genre") === "retour" ? etat.ouvrirRetour({ proprietaire: PROPRIETAIRE }) : etat.ouvrirMigration({ proprietaire: PROPRIETAIRE });
  }
  if (action === "terminer_migration" && methode === "POST") {
    await etat.retirerBail();
    const fin = await etat.terminerMigration();
    // L'objet conclut ensuite (les secrets, l'historique : finirMigration) ; le harnais n'a que l'état de la recopie.
    if (etat.migrationAFinir()) {
      etat.etat.migration.historise = true;
      await etat.enregistrer();
    }
    return fin;
  }
  if (action === "migration") return (await etat.resume()).migration;
  if (action === "effacer" && methode === "POST") {
    const r = await registre.inscrire(url.searchParams.get("personne") ?? "");
    return { nouvelle: r.nouvelle };
  }
  if (action === "exports") return [...r2Exports.objets.values()].map((o) => ({ cle: o.key, octets: o.size }));
  // L'en-tête d'un export (ce que GET /admin/clients/:id/base/exports/<clé> rend), en base64 : sa clé de données s'ouvre
  // avec la clé privée, sur le poste qui la garde.
  if (action === "entete") {
    const [genre, nom] = (url.searchParams.get("cle") ?? "").split("/");
    const o = [...r2Exports.objets.values()].find((x) => x.key.startsWith(`${genre}/`) && x.key.endsWith(`/${nom}`));
    if (!o) return { erreur: "export inconnu" };
    const corps = Buffer.from(await (await r2Exports.get(o.key)).arrayBuffer());
    const fin = corps.indexOf(10, corps.indexOf(10) + 1);
    return { entete: corps.subarray(0, fin + 1).toString("base64") };
  }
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
