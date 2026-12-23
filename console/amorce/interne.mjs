// Les routes internes de la console sous l'option B (phase 6, lot 3), servies dans le processus de Next, avant lui
// (console.mjs les pose) : ce que l'objet de la console demande au conteneur, sur le port 3000, avec le jeton interne
// (x-megga-interne, INTERNE_TOKEN). Sans ce jeton, 404 : la route n'existe pas. Le Worker les refuse aussi depuis Internet.
//  - POST /interne/vider : l'arrêt doux de la porte (porte/src/arret.js) la demande avant SIGTERM. Les flux longs (les
//    réponses en text/event-stream : CopilotKit) sont fermés ; les autres requêtes en cours ont 20 s pour finir. Next
//    attend ses requêtes en cours avant de sortir : sans cela, un flux ouvert retiendrait l'arrêt au-delà des 45 s de
//    Litestream et des 60 s de la porte, qui ferait destroy(), sans dernière recopie.
//  - POST /interne/exporter {genre, cle_publique, effacements} : l'export chiffré de la base (console/sauvegarde, lot 5),
//    que l'objet demande (porte/src/agent.js, exporterDUneCellule) ; rend {cle, octets, lignes, duree_s}.
// À SIGTERM, la même chose sans attendre la demande : les flux longs fermés tout de suite, puis, 20 s plus tard, ce qui reste
// coupé, pour que Next finisse server.close() et sorte dans le délai de Litestream.
// Et, pour toute requête de ce serveur, le reste d'un corps dont la réponse est déjà partie (jeterLeReste).

import { timingSafeEqual } from "node:crypto";
import { Server } from "node:http";

/** Un délai en secondes lu dans l'environnement (les essais le raccourcissent), rendu en millisecondes. */
function delaiMs(nom, defaut) {
  const v = Number(process.env[nom] ?? defaut);
  return (Number.isFinite(v) && v >= 0 ? v : defaut) * 1000;
}

// Le temps laissé aux requêtes en cours (hors flux longs) pour finir : à /interne/vider, puis après SIGTERM.
export const ATTENTE_REQUETES_MS = delaiMs("MEGGA_ATTENTE_REQUETES_S", 20);
// Le reste d'un corps, une fois sa réponse partie : lu sans être gardé, dans ces deux limites (octets reçus, durée) relues
// toutes les RESTE_PAS_MS, puis la connexion est fermée. RESTE_MAX dépasse le plus gros envoi admis, celui des pièces (25 Mio,
// src/lib/clone-pieces.ts) : refusé, il garde sa connexion si son reste arrive en RESTE_MS.
export const RESTE_MAX = 32 * 1024 * 1024;
export const RESTE_MS = 5000;
const RESTE_PAS_MS = 10;
// Le corps d'une demande d'export : le registre d'effacements scellé y voyage (quelques Ko par millier d'effacements).
const CORPS_MAX = 16 * 1024 * 1024;
const ROUTES = new Set(["/interne/vider", "/interne/exporter"]);
// Les routes de CopilotKit (src/app/api/copilotkit, src/app/api/accueil/[client]/copilotkit) : des flux longs, même avant
// leurs premiers en-têtes.
const FLUX = /^\/api\/(copilotkit|accueil\/[^/]+\/copilotkit)(\/|$)/;

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Un code de texte (celui de la cause d'abord), sinon le nom : jamais un message, jamais le code numérique d'une DOMException. */
const codeOuNom = (e) => {
  const texte = (x) => (typeof x === "string" && x ? x : null);
  return texte(e?.cause?.code) ?? texte(e?.code) ?? texte(e?.name) ?? "erreur";
};
const chemin = (url) => {
  try {
    return new URL(url ?? "/", "http://console").pathname;
  } catch {
    return "";
  }
};

/** Le jeton présenté est-il le jeton interne ? Comparé en temps constant ; sans jeton attendu, jamais. */
export function jetonValide(presente, attendu) {
  if (!attendu || typeof presente !== "string") return false;
  const a = Buffer.from(presente);
  const b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Une réponse qui est (ou sera) un flux long : son type, ou la route qui la sert. */
export function fluxLong(req, res) {
  const type = String(res.getHeader?.("content-type") ?? "");
  return type.startsWith("text/event-stream") || /content-type:\s*text\/event-stream/i.test(res._header ?? "") || FLUX.test(chemin(req.url));
}

function lireCorps(req, max) {
  return new Promise((ok, echec) => {
    const morceaux = [];
    let n = 0;
    req.on("data", (m) => {
      n += m.length;
      if (n > max) {
        echec(Object.assign(new Error("corps trop gros"), { statut: 413 }));
        req.destroy();
      } else morceaux.push(m);
    });
    req.on("end", () => ok(Buffer.concat(morceaux).toString("utf8")));
    req.on("error", echec);
  });
}

function repondre(res, statut, corps) {
  const texte = JSON.stringify(corps);
  res.writeHead(statut, { "content-type": "application/json", "cache-control": "no-store", "content-length": Buffer.byteLength(texte) });
  res.end(texte);
}

/**
 * Pose les routes internes sur tout serveur HTTP de ce processus (celui de Next), et le relais de SIGTERM. `exporter(o)` :
 * l'export de la base, o = {genre, publique, effacements}. Rend {enCours, vider, fermerFlux, retirer} (les essais).
 */
export function installer({
  jeton = process.env.INTERNE_TOKEN,
  exporter = null,
  attenteMs = ATTENTE_REQUETES_MS,
  resteMax = RESTE_MAX,
  resteMs = RESTE_MS,
  serveur = Server,
  surSigterm = true,
} = {}) {
  let restes = new Set(); // les minuteries des restes en train d'être jetés ; null une fois retiré
  let arret = false; // SIGTERM reçu : un reste ne retient plus sa connexion

  /**
   * Une réponse partie avant la fin du corps : le reste est jeté, pour que la requête suivante de la connexion soit lue. Par
   * `_dump`, ce que Node fait lui-même d'un corps que rien n'a lu (lib/_http_server.js, resOnFinish), puis `resume` : une
   * requête détruite en cours de lecture laisse sa connexion en pause. Détruite, elle n'émet plus rien et sa `socket` est nulle :
   * d'où la minuterie, et la `socket` prise à l'arrivée.
   */
  const jeterLeReste = (req, socket) => {
    if (req.complete || socket.destroyed || !restes) return;
    const dejaLus = socket.bytesRead;
    const debut = performance.now();
    req._dump();
    socket.resume();
    const minuterie = setInterval(() => {
      const assez = arret || socket.bytesRead - dejaLus > resteMax || performance.now() - debut > resteMs;
      if (!req.complete && !socket.destroyed && !assez) return;
      clearInterval(minuterie);
      restes.delete(minuterie);
      if (!req.complete) socket.destroy();
    }, RESTE_PAS_MS).unref();
    restes.add(minuterie);
  };

  const enCours = new Map(); // la réponse, et sa requête
  const suivre = (req, res) => {
    enCours.set(res, req);
    const fin = () => enCours.delete(res);
    res.once("close", fin);
    res.once("finish", fin);
    const { socket } = req;
    res.once("finish", () => jeterLeReste(req, socket));
  };
  const autres = (sauf) => [...enCours.keys()].filter((r) => r !== sauf);

  /** Ferme les flux longs en cours ; rend leur nombre. */
  const fermerFlux = (sauf = null) => {
    let n = 0;
    for (const res of autres(sauf)) {
      if (!fluxLong(enCours.get(res), res)) continue;
      res.destroy();
      n++;
    }
    return n;
  };

  /** /interne/vider : les flux longs fermés, les autres requêtes attendues (au plus attenteMs). */
  const vider = async (moi = null) => {
    const debut = performance.now();
    const en_cours = autres(moi).length;
    const fermes = fermerFlux(moi);
    const limite = Date.now() + attenteMs;
    while (autres(moi).length && Date.now() < limite) await pause(50);
    return { en_cours, fermes, restants: autres(moi).length, ms: Math.round(performance.now() - debut) };
  };

  const servir = async (route, req, res) => {
    if (!jetonValide(req.headers["x-megga-interne"], jeton)) {
      req.resume();
      return repondre(res, 404, { erreur: "introuvable" });
    }
    if (req.method !== "POST") {
      req.resume();
      return repondre(res, 405, { erreur: "méthode" });
    }
    if (route === "/interne/vider") {
      req.resume();
      const r = await vider(res);
      console.log(JSON.stringify({ evt: "console_vider", ...r }));
      return repondre(res, 200, r);
    }
    // /interne/exporter
    let d;
    try {
      d = JSON.parse(await lireCorps(req, CORPS_MAX));
    } catch (e) {
      return repondre(res, e?.statut ?? 400, { erreur: "demande d'export illisible" });
    }
    if (!exporter) return repondre(res, 503, { erreur: "export indisponible dans ce conteneur" });
    try {
      const r = await exporter({ genre: d?.genre, publique: d?.cle_publique || process.env.MEGGA_SAUVEGARDES_CLE, effacements: d?.effacements ?? {} });
      console.log(JSON.stringify({ evt: "console_export", genre: d?.genre, octets: r.octets, lignes: r.lignes, duree_s: r.duree_s }));
      return repondre(res, 200, { cle: r.cle, octets: r.octets, lignes: r.lignes, duree_s: r.duree_s });
    } catch (e) {
      // Le message d'une erreur de la sauvegarde ne porte ni contenu ni clé (console/sauvegarde) ; les autres, leur nom.
      const erreur = e?.name === "ErreurSauvegarde" ? String(e.message) : codeOuNom(e);
      console.log(JSON.stringify({ evt: "console_export_echec", genre: d?.genre, erreur: erreur.slice(0, 200) }));
      return repondre(res, 503, { erreur: erreur.slice(0, 200) });
    }
  };

  const emettre = serveur.prototype.emit;
  serveur.prototype.emit = function (evenement, ...args) {
    if (evenement === "request") {
      const [req, res] = args;
      suivre(req, res);
      const route = chemin(req.url);
      if (ROUTES.has(route)) {
        servir(route, req, res).catch(() => {
          if (!res.headersSent) repondre(res, 500, { erreur: "interne" });
          else res.destroy();
        });
        return true;
      }
    }
    return emettre.call(this, evenement, ...args);
  };

  // SIGTERM (relayé par Litestream) : Next ferme son port et attend ses requêtes en cours. Les flux longs sont fermés
  // tout de suite ; ce qui reste après attenteMs est coupé, pour que Next sorte à temps.
  // Avant d'écouter, Next n'a pas encore posé son propre écouteur (start-server.js le pose à « listening ») : cet écouteur-ci
  // empêche le processus de mourir du signal, et personne d'autre ne le ferait sortir ; la porte ferait destroy() à 60 s,
  // sans dernière recopie. Alors la sortie tout de suite, en 0 : rien n'est en cours (relecture de la PR 301, point 1).
  const auSigterm = () => {
    arret = true;
    const fermes = fermerFlux();
    const seul = process.listenerCount("SIGTERM") === 0;
    console.log(JSON.stringify({ evt: "console_sigterm", en_cours: enCours.size, fermes, ...(seul ? { avant_ecoute: true } : {}) }));
    if (seul) return void process.exit(0);
    setTimeout(() => {
      const restants = [...enCours.keys()];
      if (restants.length) console.log(JSON.stringify({ evt: "console_sigterm_coupees", n: restants.length }));
      for (const res of restants) res.destroy();
    }, attenteMs).unref();
  };
  if (surSigterm) process.once("SIGTERM", auSigterm);

  return {
    enCours,
    vider,
    fermerFlux,
    retirer() {
      serveur.prototype.emit = emettre;
      process.off("SIGTERM", auSigterm);
      for (const minuterie of restes ?? []) clearInterval(minuterie);
      restes = null;
    },
  };
}
