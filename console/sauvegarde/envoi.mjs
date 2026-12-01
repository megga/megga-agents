// L'envoi d'un export chiffré à l'entrée des exports (porte/src/exports.js), et sa lecture pour une restauration.
//
// L'entrée choisit la clé, en création seule. Elle exige pour chaque corps sa longueur et sa somme SHA-256
// (x-megga-sha256). Un export jusqu'à 32 Mio part en un envoi ; au-delà, en parties de 16 Mio, par un envoi scellé :
// chaque partie rend un reçu, renvoyé tel quel à la fin. Aucune clé de R2 ici : le conteneur ne parle qu'à l'entrée.

import { createHash } from "node:crypto";
import { openSync, closeSync, readSync, readFileSync, statSync } from "node:fs";
import { ErreurSauvegarde } from "./chiffrement.mjs";

export const SIMPLE_MAX = 32 * 1024 * 1024;
export const PARTIE = 16 * 1024 * 1024;
export const DELAI_MS = 120_000;
export const GENRES = ["quotidien", "mensuel"];
export const CLE_EXPORT = /^(quotidien|mensuel)\/[0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.export$/;
const ESSAIS = 3;

/** L'adresse de l'entrée des exports : une interception sortante du Worker, jamais Internet. */
export function adresseExports(env = process.env) {
  return String(env.MEGGA_EXPORTS_URL || "http://exports.megga.internal").replace(/\/+$/, "");
}

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

const delaiDepasse = () => new DOMException("délai dépassé", "TimeoutError");

/**
 * Une requête à l'entrée. Un 503 avec « retry-after » (la mémoire de l'entrée prise par d'autres corps : rien n'a été
 * écrit) se réessaie ; tout autre refus est rendu tel quel, sans nouvel essai (un export ne s'écrit pas deux fois).
 * Le délai couvre toute la réponse d'un envoi. Pour une lecture (`options.controle`, un AbortController), il ne couvre
 * que l'arrivée de la réponse : son corps est surveillé à part, morceau par morceau (surveiller).
 */
async function requete(url, methode, chemin, corps, entetes, options) {
  const delai = options.delaiMs ?? DELAI_MS;
  for (let essai = 1; ; essai++) {
    let r;
    const controle = options.controle;
    const minuterie = controle ? setTimeout(() => controle.abort(delaiDepasse()), delai) : null;
    try {
      r = await fetch(`${url}${chemin}`, { method: methode, body: corps, headers: entetes, signal: controle?.signal ?? AbortSignal.timeout(delai), redirect: "error" });
    } catch (e) {
      throw new ErreurSauvegarde(`entrée des exports injoignable (${e?.name ?? "erreur"})`);
    } finally {
      clearTimeout(minuterie);
    }
    if (r.status === 503 && r.headers.get("retry-after") && essai < ESSAIS) {
      await r.arrayBuffer().catch(() => {});
      await pause(Math.min(Number(r.headers.get("retry-after")) || 1, 5) * (options.pauseMs ?? 1000));
      continue;
    }
    if (!r.ok) {
      const raison = await r.json().then((d) => d?.erreur, () => "");
      throw new ErreurSauvegarde(`entrée des exports : ${r.status} ${String(raison ?? "").slice(0, 120)}`.trim());
    }
    return r;
  }
}

async function requeteJson(url, methode, chemin, corps, entetes, options) {
  const r = await requete(url, methode, chemin, corps, entetes, options);
  if (r.status === 204) return {};
  try {
    return await r.json();
  } catch {
    throw new ErreurSauvegarde("entrée des exports : réponse illisible");
  }
}

const envoyerCorps = (url, methode, chemin, corps, options) =>
  requeteJson(url, methode, chemin, corps, { "x-megga-sha256": createHash("sha256").update(corps).digest("hex"), "content-type": "application/octet-stream" }, options);

function resume(d) {
  if (typeof d?.cle !== "string" || !CLE_EXPORT.test(d.cle)) throw new ErreurSauvegarde("entrée des exports : réponse sans clé");
  return { cle: d.cle, octets: d.octets ?? null };
}

/**
 * L'export chiffré (`fichier`) vers le seau des exports, par l'entrée : en un envoi, ou en parties au-delà de 32 Mio.
 * Rend { cle, octets } : la clé est choisie par l'entrée.
 */
export async function envoyer(fichier, genre, options = {}) {
  if (!GENRES.includes(genre)) throw new ErreurSauvegarde("genre d'export inconnu");
  const url = options.url ?? adresseExports();
  const simpleMax = options.simpleMax ?? SIMPLE_MAX;
  const partie = options.partie ?? PARTIE;
  const taille = statSync(fichier).size;
  if (taille <= simpleMax) return resume(await envoyerCorps(url, "PUT", `/${genre}`, readFileSync(fichier), options));
  const { envoi } = await requeteJson(url, "POST", `/${genre}/envois`, undefined, {}, options);
  if (typeof envoi !== "string" || !envoi) throw new ErreurSauvegarde("entrée des exports : réponse sans envoi");
  const fd = openSync(fichier, "r");
  try {
    const parties = [];
    for (let n = 1, lu = 0; lu < taille; n++) {
      if (n > 10_000) throw new ErreurSauvegarde("export trop gros : plus de 10 000 parties");
      const tampon = Buffer.allocUnsafe(Math.min(partie, taille - lu));
      let pris = 0;
      while (pris < tampon.length) {
        const k = readSync(fd, tampon, pris, tampon.length - pris, lu + pris);
        if (k === 0) throw new ErreurSauvegarde("export raccourci pendant l'envoi");
        pris += k;
      }
      lu += pris;
      const { etag } = await envoyerCorps(url, "PUT", `/envois/${envoi}/${n}`, tampon, options);
      if (typeof etag !== "string") throw new ErreurSauvegarde("entrée des exports : partie sans reçu");
      parties.push({ n, etag });
    }
    return resume(await requeteJson(url, "POST", `/envois/${envoi}/fin`, JSON.stringify({ parties }), { "content-type": "application/json" }, options));
  } catch (e) {
    // Un envoi qui échoue est abandonné : ses parties ne restent pas dans le seau.
    await requete(url, "DELETE", `/envois/${envoi}`, undefined, {}, options).catch(() => {});
    throw e;
  } finally {
    closeSync(fd);
  }
}

/**
 * Le corps d'une lecture, coupé si aucun morceau n'arrive pendant `delai` : une restauration longue (une grosse base)
 * n'a pas de limite de durée, une lecture figée en a une. La coupure rejette la lecture en cours (TimeoutError).
 */
function surveiller(corps, controle, delai) {
  const lecteur = corps.getReader();
  return new ReadableStream({
    async pull(c) {
      const minuterie = setTimeout(() => controle.abort(delaiDepasse()), delai);
      try {
        const { value, done } = await lecteur.read();
        if (done) c.close();
        else c.enqueue(value);
      } finally {
        clearTimeout(minuterie);
      }
    },
    cancel(raison) {
      return lecteur.cancel(raison);
    },
  });
}

/**
 * Un export lu par l'entrée (elle ne le rend qu'au service « restauration ») : le flux de ses octets chiffrés, et sa
 * taille annoncée. Rien n'est écrit sur le disque. `delaiMs` borne l'attente de la réponse, puis de chaque morceau.
 */
export async function telecharger(cle, options = {}) {
  if (typeof cle !== "string" || !CLE_EXPORT.test(cle)) throw new ErreurSauvegarde("clé d'export invalide");
  const controle = new AbortController();
  const r = await requete(options.url ?? adresseExports(), "GET", `/${cle}`, undefined, {}, { ...options, controle });
  if (!r.body) throw new ErreurSauvegarde("export illisible");
  return { flux: surveiller(r.body, controle, options.delaiMs ?? DELAI_MS), octets: Number(r.headers.get("content-length")) || null };
}
