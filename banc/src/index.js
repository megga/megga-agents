// Le banc de la passerelle SQL (phase 0 du plan, docs/base-cloudflare/README.md, sections 5.4 et 7).
// Un prototype pour mesurer, sans le durcissement de la phase 1. Il ne se déploie jamais dans « megga-agents » :
// son propre Worker, « megga-agents-banc », ses propres objets et son propre conteneur, aucun client réel.
//
// Une « cellule » imite celle d'un client : un objet qui garde la base SQLite et pilote un conteneur. Le conteneur
// atteint la base par http://base.megga, une interception sortante vers l'entrée « Passerelle », qui retrouve l'objet
// par ses props, jamais par ce que le conteneur envoie.
//
// L'entrée publique ne sert que les commandes du banc (lancer, arrêter, état), derrière un jeton. Elle ne sert jamais
// de SQL. En local seulement (BANC_LOCAL=1, sans conteneur), /v1/* répond, l'objet étant nommé par x-banc-objet :
// c'est ce qu'emploie banc/pytest_passerelle.py.

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import PROGRAMME from "../conteneur/banc.py";
import AMORCE from "../conteneur/amorce.py";
import PROGRAMME_B from "../conteneur/b.py";
import { espaceAtelier, espaceB1, essaisR2, webhookDuBanc } from "./phase1.js";
import { transmettreWebhook } from "../../porte/src/webhook.js";

// La phase 1 (docs/base-cloudflare/phase-1.md) : le vrai code de la porte et l'image de production.
// La phase 3 : l'entrée des exports (le vrai servirExports de la porte, sur le seau du banc).
export { CelluleAtelier, CelluleB1, Exports, FauxClaude, Mesure, Reserve, Signal } from "./phase1.js";

const HOTE_BASE = "base.megga";
// Option B : la recopie de la base du conteneur vers R2 passe par cette adresse, interceptée (aucune clé dans le conteneur).
const HOTE_RESERVE = "r2.megga";
const XMLNS = "http://s3.amazonaws.com/doc/2006-03-01/";
const MARQUE_CURSEUR = "~curseur~";
const PORT = 8080;
const DEMARRAGE_MS = 180_000;
const INACTIVITE_MS = 10 * 60 * 1000;
const IDEM_MS = 15 * 60 * 1000;
const PRAGMAS_PERMIS = new Set(["table_info", "table_xinfo", "index_list", "index_info", "index_xinfo", "foreign_key_list", "foreign_keys"]);
const MOTS_REFUSES = new Set(["ATTACH", "DETACH", "VACUUM", "BEGIN", "COMMIT", "END", "ROLLBACK", "SAVEPOINT", "RELEASE"]);

/** Le texte sans ses littéraux ni ses commentaires : pour juger une instruction sans être trompé par une chaîne. */
function squelette(sql) {
  let sortie = "";
  for (let i = 0; i < sql.length; ) {
    const c = sql[i];
    if (c === "'") {
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") i += 2;
        else if (sql[i] === "'") {
          i++;
          break;
        } else i++;
      }
      sortie += " '' ";
    } else if (c === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
    } else if (c === "/" && sql[i + 1] === "*") {
      const fin = sql.indexOf("*/", i + 2);
      i = fin < 0 ? sql.length : fin + 2;
    } else {
      sortie += c;
      i++;
    }
  }
  return sortie;
}

export class ErreurPasserelle extends Error {
  constructor(genre, message, reessayable = false) {
    super(message);
    this.genre = genre;
    this.reessayable = reessayable;
  }
}

/** Refuse ce qui sort de la liste blanche (plan, 5.4). Lève une erreur « programmation ». */
export function verifier(sql) {
  const s = squelette(sql).trim().replace(/;\s*$/, "");
  if (s.includes(";")) throw new ErreurPasserelle("programmation", "une seule instruction par appel");
  const premier = (s.match(/^[A-Za-z]+/) ?? [""])[0].toUpperCase();
  if (MOTS_REFUSES.has(premier)) throw new ErreurPasserelle("programmation", `instruction refusée : ${premier}`);
  if (premier === "PRAGMA") {
    const nom = (s.match(/^PRAGMA\s+(?:"?(?:main|temp)"?\.)?"?([A-Za-z_]+)"?/i) ?? [])[1]?.toLowerCase();
    if (!PRAGMAS_PERMIS.has(nom)) throw new ErreurPasserelle("programmation", `PRAGMA refusé : ${nom ?? "?"}`);
    if (nom === "foreign_keys" && s.includes("=")) throw new ErreurPasserelle("programmation", "PRAGMA foreign_keys en lecture seulement");
  }
  if (/\b(__cf_|_passerelle_)/i.test(s)) throw new ErreurPasserelle("programmation", "table interne refusée");
}

/** L'erreur de SQLite, rangée dans une classe de la DB-API (plan, 5.4). */
function classer(e) {
  if (e instanceof ErreurPasserelle) return e;
  const m = String(e?.message ?? e);
  if (/constraint failed/i.test(m)) return new ErreurPasserelle("integrite", m);
  if (/syntax error|no such (table|column|function|index)|already exists|incomplete input|unrecognized token|has no column|wrong number of arguments|too many SQL variables/i.test(m))
    return new ErreurPasserelle("programmation", m);
  if (/disk is full|SQLITE_FULL|too big|string or blob too big/i.test(m)) return new ErreurPasserelle("operation", m);
  return new ErreurPasserelle("operation", m, /overloaded|reset|internal error|network/i.test(m));
}

function versSql(v) {
  if (v && typeof v === "object" && typeof v.$b64 === "string") return Uint8Array.from(atob(v.$b64), (c) => c.charCodeAt(0)).buffer;
  return v;
}

function versJson(v) {
  if (v instanceof ArrayBuffer) {
    let s = "";
    for (const o of new Uint8Array(v)) s += String.fromCharCode(o);
    return { $b64: btoa(s) };
  }
  return v;
}

/** Le centre de données qui sert cette requête sortante (sans rien envoyer : une simple trace publique). */
async function colo() {
  try {
    const t = await (await fetch("https://www.cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5000) })).text();
    return Object.fromEntries(t.split("\n").filter((l) => /^(colo|loc)=/.test(l)).map((l) => l.split("=")));
  } catch {
    return null;
  }
}

export class Cellule extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.inscrite = false;
    this.inscriptionPar = null;
    this.appels = 0;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS _passerelle_idem (cle TEXT PRIMARY KEY, reponse TEXT NOT NULL, quand INTEGER NOT NULL)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS _passerelle_meta (cle TEXT PRIMARY KEY, valeur INTEGER NOT NULL)");
      this.sql.exec("INSERT OR IGNORE INTO _passerelle_meta (cle, valeur) VALUES ('generation', 0)");
      // Option B : l'époque du conteneur en service. Elle avance à chaque démarrage ; la réserve refuse toute écriture
      // d'une époque périmée, pour qu'un ancien conteneur encore vivant ne puisse jamais écrire dans la recopie.
      this.sql.exec("INSERT OR IGNORE INTO _passerelle_meta (cle, valeur) VALUES ('epoque', 0)");
      // Après un déploiement, l'objet redémarre et le conteneur peut tourner encore : l'interception est reposée ici
      // (plan, 5.4). BANC_REENREGISTRER=0 la laisse de côté, pour essayer si elle survit sans cela.
      if (ctx.container?.running && env.BANC_REENREGISTRER !== "0") await this.inscrire("constructeur");
    });
  }

  async inscrire(par) {
    const passerelle = this.ctx.exports.Passerelle({ props: { objet: this.ctx.id.toString(), juridiction: "eu" } });
    await this.ctx.container.interceptOutboundHttp(HOTE_BASE, passerelle);
    this.inscrite = true;
    this.inscriptionPar = par;
  }

  /** Une instruction, dans la transaction implicite de l'appel. Sans contrôle : verifier() est fait avant. */
  executer(sql, params) {
    const [avant] = this.sql.exec("SELECT total_changes()").raw().toArray()[0];
    const curseur = this.sql.exec(sql, ...(params ?? []).map(versSql));
    const lignes = curseur.raw().toArray().map((l) => l.map(versJson));
    const colonnes = curseur.columnNames;
    // changes() garde la valeur de la dernière écriture : on ne la prend que si cette instruction a écrit.
    const [apres, changes, dernier] = this.sql.exec("SELECT total_changes(), changes(), last_insert_rowid()").raw().toArray()[0];
    const changees = apres > avant ? changes : 0;
    return { colonnes, lignes, changees, dernier_id: dernier, lues: curseur.rowsRead, ecrites: curseur.rowsWritten };
  }

  /** Rend la réponse gardée pour cette clé, s'il y en a une (écriture rejouée après une coupure). */
  dejaFait(idem) {
    if (!idem) return null;
    const l = this.sql.exec("SELECT reponse FROM _passerelle_idem WHERE cle = ?", idem).toArray()[0];
    return l ? JSON.parse(l.reponse) : null;
  }

  garder(idem, reponse, ecrit) {
    if (ecrit) this.sql.exec("UPDATE _passerelle_meta SET valeur = valeur + 1 WHERE cle = 'generation'");
    if (idem) this.sql.exec("INSERT INTO _passerelle_idem (cle, reponse, quand) VALUES (?, ?, ?)", idem, JSON.stringify(reponse), Date.now());
  }

  purger() {
    if (++this.appels % 500 === 0) this.sql.exec("DELETE FROM _passerelle_idem WHERE quand < ?", Date.now() - IDEM_MS);
  }

  async requete({ sql, params, idem }) {
    try {
      verifier(sql);
      const r = this.ctx.storage.transactionSync(() => {
        const deja = this.dejaFait(idem);
        if (deja) return { ...deja, rejoue: true };
        const rep = this.executer(sql, params);
        this.garder(idem, rep, rep.ecrites > 0 || rep.changees > 0);
        return rep;
      });
      this.purger();
      return { ok: true, ...r };
    } catch (e) {
      const c = classer(e);
      return { ok: false, genre: c.genre, message: c.message, reessayable: c.reessayable };
    }
  }

  /** Toutes les instructions dans une transaction : tout ou rien (plan, 5.4). */
  async lot({ instructions, idem }) {
    try {
      for (const i of instructions) verifier(i.sql);
      const r = this.ctx.storage.transactionSync(() => {
        const deja = this.dejaFait(idem);
        if (deja) return { ...deja, rejoue: true };
        const resultats = instructions.map((i) => this.executer(i.sql, i.params));
        const rep = { resultats };
        this.garder(idem, rep, resultats.some((x) => x.ecrites > 0 || x.changees > 0));
        return rep;
      });
      this.purger();
      return { ok: true, ...r };
    } catch (e) {
      const c = classer(e);
      return { ok: false, genre: c.genre, message: c.message, reessayable: c.reessayable };
    }
  }

  async sante() {
    const generation = this.sql.exec("SELECT valeur FROM _passerelle_meta WHERE cle = 'generation'").toArray()[0]?.valeur;
    const fk = this.sql.exec("PRAGMA foreign_keys").raw().toArray()[0]?.[0];
    return { ok: true, taille_octets: this.sql.databaseSize, generation, foreign_keys: fk };
  }

  /** Démarre le conteneur au besoin, pose l'interception, attend qu'il réponde. */
  async demarrer() {
    const c = this.ctx.container;
    const debut = Date.now();
    let demarre = false;
    if (!c.running) {
      c.start({
        entrypoint: ["python3", "-u", "-c", "import os;exec(compile(os.environ['BANC_PROGRAMME'],'banc.py','exec'))"],
        env: { BANC_PROGRAMME: PROGRAMME, NEON_HOTE: this.env.NEON_HOTE ?? "", PORT: String(PORT) },
        enableInternet: true,
      });
      demarre = true;
      await this.inscrire("demarrage");
    } else if (!this.inscrite && this.env.BANC_REENREGISTRER !== "0") {
      await this.inscrire("reprise");
    }
    await c.setInactivityTimeout(INACTIVITE_MS);
    return { demarre, attente_ms: await this.attendre(debut) };
  }

  /** Attend que le conteneur réponde sur /sante ; rend le temps écoulé depuis `debut`. */
  async attendre(debut) {
    const port = this.ctx.container.getTcpPort(PORT);
    let derniere;
    while (Date.now() - debut < DEMARRAGE_MS) {
      try {
        const r = await port.fetch("http://container/sante", { signal: AbortSignal.timeout(2000) });
        await r.body?.cancel();
        if (r.ok) return Date.now() - debut;
        derniere = `santé ${r.status}`;
      } catch (e) {
        derniere = String(e?.message ?? e);
      }
      await scheduler.wait(500);
    }
    throw new Error(`le conteneur ne répond pas : ${derniere}`);
  }

  /** L'aller et retour direct de l'objet au conteneur (sans la passerelle) : la distance entre les deux. */
  async distance(n = 20) {
    const port = this.ctx.container.getTcpPort(PORT);
    const durees = [];
    for (let i = 0; i < n; i++) {
      const debut = Date.now();
      const r = await port.fetch("http://container/sante");
      await r.body?.cancel();
      durees.push(Date.now() - debut);
    }
    durees.sort((a, b) => a - b);
    return { n, p50: durees[Math.floor(n / 2)], max: durees[n - 1] };
  }

  async banc(parametres = {}) {
    const demarrage = await this.demarrer();
    const objet_conteneur_ms = await this.distance();
    const r = await this.ctx.container.getTcpPort(PORT).fetch("http://container/banc", {
      method: "POST",
      body: JSON.stringify(parametres),
      headers: { "content-type": "application/json" },
    });
    const mesure = await r.json();
    return {
      ...mesure,
      objet: { demarrage, objet_conteneur_ms, interception: this.inscriptionPar ?? "aucune dans cette vie de l'objet", colo: await colo() },
      base: await this.sante(),
    };
  }

  async arreter() {
    const c = this.ctx.container;
    const tournait = c.running;
    if (tournait) await c.destroy();
    this.inscrite = false;
    this.inscriptionPar = null;
    return { ok: true, tournait };
  }

  async etat() {
    return { ok: true, conteneur: this.ctx.container.running, interception: this.inscriptionPar, epoque: this.epoqueCourante(), base: await this.sante() };
  }

  // Option B (phase 0 bis) : la base vit dans le conteneur ; Litestream la recopie vers R2 par la réserve.

  epoqueCourante() {
    return this.sql.exec("SELECT valeur FROM _passerelle_meta WHERE cle = 'epoque'").toArray()[0]?.valeur ?? 0;
  }

  avancerEpoque() {
    return this.sql.exec("UPDATE _passerelle_meta SET valeur = valeur + 1 WHERE cle = 'epoque' RETURNING valeur").toArray()[0].valeur;
  }

  /** Démarre le conteneur de l'option B au besoin : une époque neuve, puis l'interception de la réserve, avec elle. */
  async demarrerB() {
    const c = this.ctx.container;
    const debut = Date.now();
    if (c.running) return { demarre: false, epoque: this.epoqueCourante(), attente_ms: await this.attendre(debut) };
    const epoque = this.avancerEpoque();
    c.start({
      entrypoint: ["python3", "-u", "-c", "import os;exec(compile(os.environ['BANC_AMORCE'],'amorce.py','exec'))"],
      env: { BANC_AMORCE: AMORCE, BANC_B: PROGRAMME_B, LITESTREAM_VERSION: this.env.LITESTREAM_VERSION, LITESTREAM_SHA256: this.env.LITESTREAM_SHA256, PORT: String(PORT) },
      enableInternet: true,
    });
    const client = this.ctx.id.name ?? this.ctx.id.toString();
    await c.interceptOutboundHttp(HOTE_RESERVE, this.ctx.exports.ReservePrototype({ props: { client, epoque, objet: this.ctx.id.toString(), juridiction: "eu" } }));
    await c.setInactivityTimeout(INACTIVITE_MS);
    return { demarre: true, epoque, attente_ms: await this.attendre(debut) };
  }

  async conteneurB(chemin, corps) {
    const options = corps === undefined ? {} : { method: "POST", body: JSON.stringify(corps), headers: { "content-type": "application/json" } };
    const r = await this.ctx.container.getTcpPort(PORT).fetch(`http://container${chemin}`, options);
    return r.json();
  }

  async lancerB(p = {}) {
    const demarrage = await this.demarrerB();
    return { demarrage, mesure: await this.conteneurB("/banc", p), verification: await this.conteneurB("/verifier") };
  }

  async ecrireB(p = {}) {
    const demarrage = await this.demarrerB();
    return { demarrage, ecriture: await this.conteneurB("/ecrire", p) };
  }

  async appelB(chemin, corps) {
    if (!this.ctx.container.running) return { ok: false, message: "conteneur arrêté" };
    return this.conteneurB(chemin, corps);
  }

  /**
   * Une panne pendant des écritures continues : brutale (destroy, l'équivalent d'un arrêt de la machine) ou douce
   * (SIGTERM, comme un déploiement). Puis redémarrage, restauration depuis R2, et comparaison.
   */
  async panneB({ mode = "brutal", ecrire_s = 10, par_seconde = 50, taille = 500, aleatoire = false } = {}) {
    const c = this.ctx.container;
    await this.demarrerB();
    await this.conteneurB("/ecrire", { par_seconde, taille, aleatoire });
    await scheduler.wait(ecrire_s * 1000);
    const avant = await this.conteneurB("/progres");
    const t0 = Date.now();
    if (mode === "doux") {
      if (typeof c.signal !== "function") return { ok: false, message: "signal() indisponible" };
      await c.signal(15);
      while (c.running && Date.now() - t0 < 90_000) await scheduler.wait(250);
    } else {
      await c.destroy();
    }
    const arret_ms = Date.now() - t0;
    const encore_allume = c.running;
    const redemarrage = await this.demarrerB();
    const apres = await this.conteneurB("/verifier");
    return { ok: true, mode, avant, arret_ms, encore_allume, redemarrage, apres, perte_lignes: (avant.seq ?? 0) - (apres.max_seq ?? 0) };
  }
}

/** Les routes SQL de la passerelle, vers la méthode de l'objet. */
async function servirSql(requete, stub) {
  const url = new URL(requete.url);
  let r;
  if (url.pathname === "/v1/sante" && requete.method === "GET") r = await stub.sante();
  else if (requete.method === "POST" && (url.pathname === "/v1/requete" || url.pathname === "/v1/lot")) {
    const corps = await requete.json();
    r = url.pathname === "/v1/requete" ? await stub.requete(corps) : await stub.lot(corps);
  } else return Response.json({ ok: false, genre: "interface", message: "route inconnue" }, { status: 404 });
  return Response.json(r);
}

/**
 * Le gestionnaire de l'interception sortante : l'objet vient de ses props, jamais du conteneur.
 * Un conteneur ne peut donc atteindre que la base de sa propre cellule.
 */
export class Passerelle extends WorkerEntrypoint {
  async fetch(requete) {
    const { objet, juridiction } = this.ctx.props ?? {};
    if (!objet) return Response.json({ ok: false, genre: "interface", message: "objet manquant" }, { status: 400 });
    const espace = juridiction ? this.env.CELLULES.jurisdiction(juridiction) : this.env.CELLULES;
    return servirSql(requete, espace.get(espace.idFromString(objet)));
  }
}

// La réserve (option B) : le petit sous-ensemble de l'API S3 dont Litestream a besoin, servi sur le seau R2 par sa
// liaison. Chaque clé est rangée sous le dossier du client de ses props : un conteneur ne voit que le sien.

function xmlEchapper(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function xmlLire(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function xml(corps, statut = 200) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${corps}`, { status: statut, headers: { "content-type": "application/xml" } });
}

function erreurS3(statut, code, message) {
  return xml(`<Error><Code>${code}</Code><Message>${xmlEchapper(message)}</Message></Error>`, statut);
}

/** Le corps d'une requête S3, décodé s'il arrive en « aws-chunked » (des morceaux préfixés de leur taille). */
async function corpsS3(requete) {
  const brut = new Uint8Array(await requete.arrayBuffer());
  const encodage = requete.headers.get("content-encoding") ?? "";
  const empreinte = requete.headers.get("x-amz-content-sha256") ?? "";
  if (!encodage.includes("aws-chunked") && !empreinte.startsWith("STREAMING-")) return brut;
  const morceaux = [];
  let i = 0;
  for (;;) {
    const fin = brut.indexOf(13, i);
    const taille = parseInt(new TextDecoder().decode(brut.subarray(i, fin)).split(";")[0], 16);
    i = fin + 2;
    if (!taille) break;
    morceaux.push(brut.subarray(i, i + taille));
    i += taille + 2;
  }
  const sortie = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
  let position = 0;
  for (const m of morceaux) {
    sortie.set(m, position);
    position += m.length;
  }
  return sortie;
}

// La réserve du prototype de la phase 0 bis, gardée comme trace ; celle de la phase 1 est porte/src/reserve.js.
export class ReservePrototype extends WorkerEntrypoint {
  async fetch(requete) {
    const { client, epoque, objet, juridiction } = this.ctx.props ?? {};
    if (!client || !objet) return erreurS3(403, "AccessDenied", "props manquantes");
    const url = new URL(requete.url);
    const morceaux = url.pathname.split("/").slice(1);
    const seau = decodeURIComponent(morceaux.shift() ?? "");
    const cle = morceaux.map((m) => decodeURIComponent(m)).join("/");
    const p = url.searchParams;
    const methode = requete.method;
    const base = `${client}/`;
    const R2 = this.env.RESERVE;
    // Un seul écrivain par recopie : un conteneur d'une époque périmée (un plus récent a démarré) n'écrit plus rien.
    if (methode !== "GET" && methode !== "HEAD") {
      const espace = juridiction ? this.env.CELLULES.jurisdiction(juridiction) : this.env.CELLULES;
      const courante = await espace.get(espace.idFromString(objet)).epoqueCourante();
      if (courante !== epoque) return erreurS3(403, "AccessDenied", `époque ${epoque} périmée, la courante est ${courante}`);
    }
    if (!cle) {
      if (methode === "HEAD") return new Response(null, { status: 200 });
      if (methode === "GET" && p.has("location")) return xml(`<LocationConstraint xmlns="${XMLNS}">auto</LocationConstraint>`);
      if (methode === "GET") return this.lister(p, seau, base);
      if (methode === "POST" && p.has("delete")) {
        const corps = new TextDecoder().decode(await corpsS3(requete));
        const cles = [...corps.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((m) => xmlLire(m[1]));
        for (let i = 0; i < cles.length; i += 1000) await R2.delete(cles.slice(i, i + 1000).map((k) => base + k));
        const calme = /<Quiet>\s*true\s*<\/Quiet>/i.test(corps);
        return xml(`<DeleteResult xmlns="${XMLNS}">${calme ? "" : cles.map((k) => `<Deleted><Key>${xmlEchapper(k)}</Key></Deleted>`).join("")}</DeleteResult>`);
      }
      return erreurS3(501, "NotImplemented", `${methode} sur le seau`);
    }
    const pleine = base + cle;
    if (methode === "POST" && p.has("uploads")) {
      const envoi = await R2.createMultipartUpload(pleine);
      return xml(`<InitiateMultipartUploadResult xmlns="${XMLNS}"><Bucket>${xmlEchapper(seau)}</Bucket><Key>${xmlEchapper(cle)}</Key><UploadId>${xmlEchapper(envoi.uploadId)}</UploadId></InitiateMultipartUploadResult>`);
    }
    if (methode === "PUT" && p.has("uploadId")) {
      const partie = await R2.resumeMultipartUpload(pleine, p.get("uploadId")).uploadPart(Number(p.get("partNumber")), await corpsS3(requete));
      return new Response(null, { status: 200, headers: { etag: `"${partie.etag}"` } });
    }
    if (methode === "POST" && p.has("uploadId")) {
      const corps = new TextDecoder().decode(await corpsS3(requete));
      const parties = [...corps.matchAll(/<Part>([\s\S]*?)<\/Part>/g)].map((m) => ({
        partNumber: Number(/<PartNumber>\s*(\d+)\s*<\/PartNumber>/.exec(m[1])[1]),
        etag: xmlLire(/<ETag>([\s\S]*?)<\/ETag>/.exec(m[1])[1]).replace(/^"|"$/g, ""),
      }));
      const o = await R2.resumeMultipartUpload(pleine, p.get("uploadId")).complete(parties);
      return xml(`<CompleteMultipartUploadResult xmlns="${XMLNS}"><Bucket>${xmlEchapper(seau)}</Bucket><Key>${xmlEchapper(cle)}</Key><ETag>${xmlEchapper(o.httpEtag)}</ETag></CompleteMultipartUploadResult>`);
    }
    if (methode === "DELETE" && p.has("uploadId")) {
      await R2.resumeMultipartUpload(pleine, p.get("uploadId")).abort();
      return new Response(null, { status: 204 });
    }
    if (methode === "PUT") {
      const corps = await corpsS3(requete);
      const md5 = requete.headers.get("content-md5");
      try {
        // Content-MD5, quand il est donné, est vérifié par R2 : un fichier abîmé en route est refusé.
        const o = await R2.put(pleine, corps, md5 ? { md5: Uint8Array.from(atob(md5), (c) => c.charCodeAt(0)).buffer } : {});
        return new Response(null, { status: 200, headers: { etag: o.httpEtag } });
      } catch (e) {
        return erreurS3(400, "BadDigest", String(e?.message ?? e));
      }
    }
    if (methode === "GET" || methode === "HEAD") {
      const plage = methode === "GET" && requete.headers.has("range");
      const o = methode === "HEAD" ? await R2.head(pleine) : await R2.get(pleine, plage ? { range: requete.headers } : {});
      if (!o) return methode === "HEAD" ? new Response(null, { status: 404 }) : erreurS3(404, "NoSuchKey", "clé absente");
      const entetes = { etag: o.httpEtag, "last-modified": o.uploaded.toUTCString(), "content-type": "application/octet-stream", "accept-ranges": "bytes" };
      if (plage && o.range) {
        const debut = o.range.suffix !== undefined ? o.size - o.range.suffix : (o.range.offset ?? 0);
        const longueur = o.range.suffix !== undefined ? o.range.suffix : (o.range.length ?? o.size - debut);
        return new Response(o.body, { status: 206, headers: { ...entetes, "content-range": `bytes ${debut}-${debut + longueur - 1}/${o.size}`, "content-length": String(longueur) } });
      }
      return new Response(methode === "GET" ? o.body : null, { status: 200, headers: { ...entetes, "content-length": String(o.size) } });
    }
    if (methode === "DELETE") {
      await R2.delete(pleine);
      return new Response(null, { status: 204 });
    }
    return erreurS3(501, "NotImplemented", methode);
  }

  /** ListObjects (v1) et ListObjectsV2, sur le seul dossier du client. */
  async lister(p, seau, base) {
    const v2 = p.get("list-type") === "2";
    const prefixe = p.get("prefix") ?? "";
    const delimiteur = p.get("delimiter") || undefined;
    const max = Math.min(Number(p.get("max-keys") ?? 1000) || 1000, 1000);
    const options = { prefix: base + prefixe, limit: max };
    if (delimiteur) options.delimiter = delimiteur;
    const jeton = v2 ? p.get("continuation-token") : null;
    const marque = v2 ? p.get("start-after") : p.get("marker");
    if (jeton) options.cursor = jeton;
    else if (marque?.startsWith(MARQUE_CURSEUR)) options.cursor = marque.slice(MARQUE_CURSEUR.length);
    else if (marque) options.startAfter = base + marque;
    const l = await this.env.RESERVE.list(options);
    const contenus = l.objects
      .map((o) => `<Contents><Key>${xmlEchapper(o.key.slice(base.length))}</Key><LastModified>${o.uploaded.toISOString()}</LastModified><ETag>${xmlEchapper(o.httpEtag)}</ETag><Size>${o.size}</Size><StorageClass>STANDARD</StorageClass></Contents>`)
      .join("");
    const prefixes = (l.delimitedPrefixes ?? []).map((x) => `<CommonPrefixes><Prefix>${xmlEchapper(x.slice(base.length))}</Prefix></CommonPrefixes>`).join("");
    let suite = "";
    if (v2) {
      suite = `<KeyCount>${l.objects.length + (l.delimitedPrefixes?.length ?? 0)}</KeyCount>`;
      if (jeton) suite += `<ContinuationToken>${xmlEchapper(jeton)}</ContinuationToken>`;
      if (l.truncated) suite += `<NextContinuationToken>${xmlEchapper(l.cursor)}</NextContinuationToken>`;
    } else if (l.truncated) suite = `<NextMarker>${xmlEchapper(MARQUE_CURSEUR + l.cursor)}</NextMarker>`;
    return xml(
      `<ListBucketResult xmlns="${XMLNS}"><Name>${xmlEchapper(seau)}</Name><Prefix>${xmlEchapper(prefixe)}</Prefix>${delimiteur ? `<Delimiter>${xmlEchapper(delimiteur)}</Delimiter>` : ""}<MaxKeys>${max}</MaxKeys><IsTruncated>${l.truncated}</IsTruncated>${suite}${contenus}${prefixes}</ListBucketResult>`,
    );
  }
}

/** Ce que la recopie d'un client contient dans R2 : nombre de fichiers, octets, les plus récents. */
async function inventaire(env, client) {
  let curseur;
  let n = 0;
  let octets = 0;
  const recents = [];
  do {
    const l = await env.RESERVE.list({ prefix: `${client}/`, cursor: curseur, limit: 1000 });
    for (const o of l.objects) {
      n += 1;
      octets += o.size;
      recents.push({ cle: o.key.slice(client.length + 1), octets: o.size, quand: o.uploaded.toISOString() });
    }
    curseur = l.truncated ? l.cursor : undefined;
  } while (curseur);
  recents.sort((a, b) => (a.quand < b.quand ? 1 : -1));
  return { ok: true, fichiers: n, octets, recents: recents.slice(0, 8) };
}

/** Le jeton du banc, comparé à temps constant. Sans jeton posé, tout est refusé. */
async function autorise(requete, env) {
  if (!env.BANC_JETON) return false;
  const donne = new TextEncoder().encode((requete.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const attendu = new TextEncoder().encode(env.BANC_JETON);
  return donne.byteLength === attendu.byteLength && crypto.subtle.timingSafeEqual(donne, attendu);
}

export default {
  async fetch(requete, env) {
    const url = new URL(requete.url);
    if (env.BANC_LOCAL === "1" && url.pathname.startsWith("/v1/")) {
      const objet = requete.headers.get("x-banc-objet");
      if (!objet) return Response.json({ ok: false, genre: "interface", message: "objet manquant" }, { status: 400 });
      return servirSql(requete, env.CELLULES.getByName(objet));
    }
    if (!(await autorise(requete, env))) return new Response("refusé", { status: 401 });
    if (url.pathname.startsWith("/p1/")) return phase1(url, requete, env);
    if (url.pathname.startsWith("/p5/")) return phase5(url, requete, env);
    // Une indication de lieu (weur, eeur) ne vaut qu'à la création de l'objet : une cellule neuve par essai.
    const espace = env.CELLULES.jurisdiction("eu");
    const indice = url.searchParams.get("indice");
    const optionB = url.pathname.startsWith("/b/");
    const nom = url.searchParams.get("cellule") || (optionB ? "b" : "banc");
    const id = espace.idFromName(nom);
    const cellule = indice ? espace.get(id, { locationHint: indice }) : espace.get(id);
    const corps = async () => (requete.method === "POST" ? await requete.json().catch(() => ({})) : undefined);
    try {
      if (optionB) {
        const action = url.pathname.slice(3);
        if (action === "lancer") return Response.json(await cellule.lancerB(await corps()));
        if (action === "ecrire") return Response.json(await cellule.ecrireB(await corps()));
        if (action === "panne") return Response.json(await cellule.panneB(await corps()));
        if (action === "epoque" && requete.method === "POST") return Response.json({ ok: true, epoque: await cellule.avancerEpoque() });
        if (action === "stop") return Response.json(await cellule.appelB("/stop", {}));
        if (["progres", "verifier", "journal"].includes(action)) return Response.json(await cellule.appelB(`/${action}`));
        if (action === "r2") return Response.json(await inventaire(env, nom));
        if (action === "arreter") return Response.json(await cellule.arreter());
        if (action === "etat") return Response.json(await cellule.etat());
      }
      if (url.pathname === "/banc/lancer" && requete.method === "POST") return Response.json(await cellule.banc(await requete.json().catch(() => ({}))));
      if (url.pathname === "/banc/arreter" && requete.method === "POST") return Response.json(await cellule.arreter());
      if (url.pathname === "/banc/etat" && requete.method === "GET") return Response.json(await cellule.etat());
    } catch (e) {
      return Response.json({ ok: false, erreur: String(e?.message ?? e) }, { status: 500 });
    }
    return new Response("route inconnue", { status: 404 });
  },
};

/**
 * La forme d'une erreur levée par l'appel d'un objet (l'essai du « remplacer », docs/base-cloudflare/banc-remplacer.md) :
 * son nom, le début de son message (celui de la plateforme, jamais un contenu du banc), ses drapeaux et le nom de ses
 * propriétés propres. Écrite aussi dans le journal (wrangler tail), sous « banc_erreur_objet », quand c'est l'erreur
 * d'un appel d'objet (elle porte au moins un drapeau de la plateforme) ou quand l'appelant l'affirme.
 */
function formeErreur(e, quoi, appelObjet = false) {
  const f = {
    nom: String(e?.name ?? typeof e).slice(0, 40),
    message: String(e?.message ?? e).slice(0, 200),
    retryable: e?.retryable ?? null,
    overloaded: e?.overloaded ?? null,
    remote: e?.remote ?? null,
    durableObjectReset: e?.durableObjectReset ?? null,
    proprietes: e && typeof e === "object" ? Object.keys(e).slice(0, 12) : [],
    quand: Date.now(),
  };
  const plateforme = ["retryable", "overloaded", "remote", "durableObjectReset"].some((k) => e?.[k] !== undefined);
  if (appelObjet || plateforme) console.warn(JSON.stringify({ evt: "banc_erreur_objet", quoi, ...f }));
  return f;
}

/** Une requête tenue dans la cellule (/banc/tenir), par une liaison neuve : sa durée, ou l'erreur de la plateforme. */
async function tenir(env, nom, ms) {
  const espace = espaceB1(env);
  const debut = Date.now();
  try {
    const r = await espace.get(espace.idFromName(nom)).fetch(new Request(`http://agent/banc/tenir?ms=${ms}`));
    return { statut: r.status, debut, fin: Date.now(), corps: await r.json().catch(() => null) };
  } catch (e) {
    return { statut: "erreur", debut, fin: Date.now(), erreur: formeErreur(e, "tenir", true) };
  }
}

/**
 * Un webhook du banc par le vrai chemin de la porte (transmettreWebhook, porte/src/webhook.js) : une liaison neuve à
 * chaque essai, la relance d'une erreur de réinitialisation et sa ligne « webhook_relance ». Chaque réponse et chaque
 * erreur vues sont rendues. « livre » : la dernière réponse de l'objet est en 2xx (servi, ou gardé en 202). « perdu » :
 * transmettreWebhook a levé (la porte l'aurait abandonné, son journal « transmission en échec »), ou la dernière réponse
 * n'est pas en 2xx : transmettreWebhook ne lit pas le statut, et la porte a déjà répondu à Meta, qui ne renvoie rien.
 */
async function webhookPorte(env, nom) {
  const espace = espaceB1(env);
  const { corps, signature } = await webhookDuBanc();
  const statuts = [];
  const erreurs = [];
  const lier = () => {
    const objet = espace.get(espace.idFromName(nom));
    return {
      fetch: async (r) => {
        try {
          const x = await objet.fetch(r);
          statuts.push(x.status);
          return x;
        } catch (e) {
          erreurs.push(formeErreur(e, "webhook", true));
          throw e;
        }
      },
    };
  };
  const debut = Date.now();
  try {
    await transmettreWebhook(lier, corps, signature, undefined, nom);
  } catch {
    return { perdu: true, leve: true, debut, fin: Date.now(), statuts, erreurs };
  }
  const dernier = statuts.at(-1);
  const livre = typeof dernier === "number" && dernier >= 200 && dernier < 300;
  return { perdu: !livre, leve: false, debut, fin: Date.now(), statuts, erreurs };
}

/** Les commandes du banc de la phase 1 : /p1/<action>?cellule=<nom>, derrière le jeton du banc. */
async function phase1(url, requete, env) {
  const action = url.pathname.slice(4);
  const nom = url.searchParams.get("cellule") || (action === "mesures" ? "mesures" : "b1");
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(nom)) return new Response("cellule", { status: 400 });
  const espace = espaceB1(env);
  const c = espace.get(espace.idFromName(nom));
  const corps = requete.method === "POST" ? await requete.json().catch(() => ({})) : {};
  try {
    const actions = {
      lancer: () => c.lancer(),
      etat: () => c.etatB1(),
      message: () => c.message(corps.texte ?? "Bonjour", corps.personne),
      "tour-long": () => c.tourLong(corps),
      arret: () => c.eteindre(),
      geler: () => c.geler(corps.raison ?? "banc"),
      degeler: () => c.degeler(),
      webhooks: () => c.webhooks(corps.n ?? 1),
      successeur: () => c.successeur(corps),
      "bail-ecriture": () => c.bailPendantEcriture(corps),
      forcer: () => c.forcer(corps),
      refus: () => c.demarrerRefus(corps),
      regler: () => c.regler(corps),
      capture: () => c.capture(),
      mesures: () => c.mesures(),
      r2: () => essaisR2(env),
      inventaire: () => inventaireB1(env, nom),
      // La phase 3 (docs/base-cloudflare/phase-3.md) : les exercices de reprise, par les vraies méthodes de la porte.
      restaurer: () => c.restaurer(corps.quand !== undefined ? { quand: Date.parse(corps.quand) } : { export: corps.export, cle_donnees: corps.cle_donnees }),
      effacer: () => c.effacerPersonne(corps.personne),
      exporter: () => c.exporter(corps.genre ?? "quotidien"),
      exports: () => exportsB1(env, c),
      entete: () => enteteB1(env, c, corps.cle),
      panne: () => c.panne(),
      compter: () => c.compter(corps.personne),
      base: () => c.base(),
      // La phase 4 (docs/base-cloudflare/phase-4.md) : la migration depuis une branche Neon d'essai et son retour arrière,
      // par les vraies méthodes de la porte. Le secret : l'adresse de la branche (jamais une base de production).
      secrets: () => c.poserSecrets({ DATABASE_URL: String(corps.DATABASE_URL ?? "") }),
      migrer: () => c.migrer(),
      revenir: () => c.revenir(),
      // L'essai du « remplacer » (docs/base-cloudflare/banc-remplacer.md).
      tenir: () => tenir(env, nom, Number(corps.ms) || 20_000),
      webhook: () => webhookPorte(env, nom),
      // Le sommeil d'un client (PR 382, porte/src/agent.js, endormir) : l'alarme tout de suite, la conversation reculée.
      alarme: () => c.alarmeBanc(corps),
    };
    if (!actions[action]) return new Response("action inconnue", { status: 404 });
    return Response.json(await actions[action]());
  } catch (e) {
    // La forme de l'erreur, pour l'essai du « remplacer » : un appel de l'objet arrêté par sa réinitialisation.
    return Response.json({ ok: false, erreur: String(e?.message ?? e).slice(0, 300), forme: formeErreur(e, action) }, { status: 500 });
  }
}

/** Ce que la recopie d'une cellule de la phase 1 contient dans R2 : par lignée et par niveau. */
async function inventaireB1(env, nom) {
  const parNiveau = {};
  let curseur;
  let n = 0;
  do {
    const l = await env.RECOPIES_EU.list({ prefix: `clients/${nom}/`, cursor: curseur, limit: 1000 });
    for (const o of l.objects) {
      const m = /\/([0-9]+)\/(000[0-9])\//.exec(o.key);
      const k = m ? `${m[1]}/${m[2]}` : "autre";
      parNiveau[k] = parNiveau[k] ?? { fichiers: 0, octets: 0 };
      parNiveau[k].fichiers += 1;
      parNiveau[k].octets += o.size;
      n += 1;
    }
    curseur = l.truncated ? l.cursor : undefined;
  } while (curseur);
  return { fichiers: n, par_niveau: parNiveau };
}

/** Les exports d'une cellule de la phase 3, dans le seau du banc. */
async function exportsB1(env, c) {
  const incarnation = (await c.base()).recopie?.incarnation;
  const sortie = [];
  for (const genre of ["quotidien", "mensuel"]) {
    const l = await env.EXPORTS_EU.list({ prefix: `${genre}/clients/` });
    for (const o of l.objects) if (incarnation && o.key.includes(`/${incarnation}/`)) sortie.push({ cle: `${genre}/${o.key.split("/").at(-1)}`, octets: o.size });
  }
  return { exports: sortie };
}

/** L'en-tête d'un export (en base64), comme la route de la porte : la clé de données s'ouvre sur le poste qui garde la clé privée. */
async function enteteB1(env, c, cle) {
  const m = /^(quotidien|mensuel)\/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export)$/.exec(String(cle ?? ""));
  const incarnation = (await c.base()).recopie?.incarnation;
  if (!m || !incarnation) return { erreur: "export inconnu" };
  const l = await env.EXPORTS_EU.list({ prefix: `${m[1]}/clients/` });
  const o = l.objects.find((x) => x.key.endsWith(`/${incarnation}/${m[2]}`));
  if (!o) return { erreur: "export inconnu" };
  const debut = new Uint8Array(await (await env.EXPORTS_EU.get(o.key, { range: { offset: 0, length: 16384 } })).arrayBuffer());
  const fin = debut.indexOf(10, debut.indexOf(10) + 1);
  return { entete: btoa(String.fromCharCode(...debut.slice(0, fin + 1))) };
}

/**
 * Les commandes de l'atelier du banc (phase 5 ; docs/base-cloudflare/phase-5.md) : /p5/<action>, derrière le jeton du
 * banc, par les vraies méthodes de la porte. Un seul atelier, « megga », comme en production. Le secret : l'adresse d'une
 * base fabriquée sur une branche Neon d'essai (jamais une base de production).
 */
async function phase5(url, requete, env) {
  const action = url.pathname.slice(4);
  const espace = espaceAtelier(env);
  const a = espace.get(espace.idFromName("megga"));
  const corps = requete.method === "POST" ? await requete.json().catch(() => ({})) : {};
  try {
    const actions = {
      base: () => a.base(),
      secrets: () => a.poserSecrets({ DATABASE_URL: String(corps.DATABASE_URL ?? "") }),
      requete: () => a.requete(String(corps.chemin ?? "/sante"), String(corps.methode ?? "GET"), corps.corps ?? null),
      geler: () => a.geler(corps.raison ?? "banc"),
      degeler: () => a.degeler(),
      acquitter: () => a.acquitter(),
      migrer: () => a.migrer(),
      revenir: () => a.revenir(),
      exporter: () => a.exporter(corps.genre ?? "quotidien"),
      exports: () => exportsAtelier(env, a),
      entete: () => enteteAtelier(env, a, corps.cle),
      restaurer: () => a.restaurer(corps.quand !== undefined ? { quand: Date.parse(corps.quand) } : { export: corps.export, cle_donnees: corps.cle_donnees }),
      regler: () => a.regler(corps),
    };
    if (!actions[action]) return new Response("action inconnue", { status: 404 });
    return Response.json(await actions[action]());
  } catch (e) {
    return Response.json({ ok: false, erreur: String(e?.message ?? e).slice(0, 300) }, { status: 500 });
  }
}

/** Les exports de l'atelier du banc, dans le seau du banc (sous quotidien/atelier/ et mensuel/atelier/). */
async function exportsAtelier(env, a) {
  const incarnation = (await a.base()).recopie?.incarnation;
  const sortie = [];
  for (const genre of ["quotidien", "mensuel"]) {
    const l = await env.EXPORTS_EU.list({ prefix: `${genre}/atelier/` });
    for (const o of l.objects) if (incarnation && o.key.includes(`/${incarnation}/`)) sortie.push({ cle: `${genre}/${o.key.split("/").at(-1)}`, octets: o.size });
  }
  return { exports: sortie };
}

/** L'en-tête d'un export de l'atelier du banc (en base64) : sa clé de données s'ouvre sur le poste qui garde la clé du banc. */
async function enteteAtelier(env, a, cle) {
  const m = /^(quotidien|mensuel)\/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export)$/.exec(String(cle ?? ""));
  const incarnation = (await a.base()).recopie?.incarnation;
  if (!m || !incarnation) return { erreur: "export inconnu" };
  const l = await env.EXPORTS_EU.list({ prefix: `${m[1]}/atelier/` });
  const o = l.objects.find((x) => x.key.endsWith(`/${incarnation}/${m[2]}`));
  if (!o) return { erreur: "export inconnu" };
  const debut = new Uint8Array(await (await env.EXPORTS_EU.get(o.key, { range: { offset: 0, length: 16384 } })).arrayBuffer());
  const fin = debut.indexOf(10, debut.indexOf(10) + 1);
  return { entete: btoa(String.fromCharCode(...debut.slice(0, fin + 1))) };
}
