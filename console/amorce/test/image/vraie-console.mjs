// La vraie console sous le vrai Litestream (phase 6, lot 7 ; plan, section 7, essais 5 et 6) : les outils des scénarios de
// ce dossier. Ils tournent DANS l'image de la console (server.js de Next, /usr/local/bin/litestream, l'amorce de l'image),
// le dépôt monté en lecture seule pour la vraie réserve de la porte (porte/test/outils/serveur-reserve.js, R2 simulé) :
//
//   docker run --rm -v "$PWD":/depot:ro -w /depot/console --entrypoint node \
//     -e MEGGA_LITESTREAM_ESSAI=/usr/local/bin/litestream <image> amorce/test/image/<scénario>.mjs
//
// Rien ne sort du conteneur : la réserve, son R2 et le registre d'effacements sont simulés dans le conteneur, les données
// sont fabriquées. Jamais Neon : un Postgres local seulement (CONSOLE_BASE_ESSAI_URL), pour l'essai 5.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { Banc, attendreQue, envDeBase, lancerAmorce, pause, portLibre } from "../outils.mjs";

export { pause, attendreQue };

/** L'adresse publique de la console vue par Better Auth (les origines admises, les cookies) : celle du navigateur. */
export const URL_PUBLIQUE = process.env.ESSAI_URL_PUBLIQUE || "http://localhost:3311";
export const SECRET = "secret-des-essais-du-lot-7-qui-ne-sert-qu-ici-0123456789";
export const JETON_INTERNE = "jeton-interne-des-essais-du-lot-7-0123456789";
/**
 * L'amorce de l'image, pas celle du dépôt monté : à côté d'elle, server.js, console.mjs, les services et l'outil de la
 * migration construit (amorce/outils/migration.mjs), tels que l'image les porte.
 */
export const AMORCE_IMAGE = process.env.ESSAI_AMORCE || "/console/amorce/amorce.mjs";

/** Un contexte d'essai minimal pour Banc.ouvrir (ses crochets de fin). */
export function contexte() {
  const fins = [];
  // Dans l'ordre où ils sont posés, comme node:test : les processus d'abord (Banc.ouvrir), leur dossier ensuite ; chacun à
  // part, pour qu'un crochet en échec n'empêche pas les suivants (le DROP de la base d'essai).
  return {
    after: (f) => fins.push(f),
    async fermer() {
      for (const f of fins) {
        try {
          await f();
        } catch (e) {
          console.error(`nettoyage : ${e?.message ?? e}`);
        }
      }
    },
  };
}

/**
 * Le banc de la vraie console : la vraie réserve de la porte, et le registre d'effacements que l'objet de la console sert
 * au conteneur (effacements.megga.internal, lot 4) joué par un petit serveur qui inscrit au registre de la réserve.
 */
export async function ouvrirBanc(t) {
  const b = await Banc.ouvrir(t);
  b.inscriptions = 0;
  // L'heure de chaque inscription au registre : une restauration à un instant d'avant (console-e2e.mjs) doit la rejouer.
  b.inscriptionsLe = [];
  const registre = createServer((req, res) => {
    const morceaux = [];
    req.on("data", (m) => morceaux.push(m));
    // Le contrat du Worker (console/hebergement/src/index.js, inscrireAuRegistre) : 404 hors de POST /inscrire, 400 pour un
    // corps illisible ou une personne mal formée, 200 {nouvelle} une fois inscrite ; un refus de la réserve est un 503.
    req.on("end", async () => {
      if (req.method !== "POST" || new URL(req.url, "http://registre").pathname !== "/inscrire") {
        res.writeHead(404);
        return res.end();
      }
      let personne;
      try {
        personne = JSON.parse(Buffer.concat(morceaux).toString("utf8")).personne;
      } catch {
        personne = null;
      }
      if (typeof personne !== "string" || !/^compte:[A-Za-z0-9_-]{1,128}$/.test(personne)) {
        res.writeHead(400);
        return res.end();
      }
      try {
        const r = await b.harnais(`effacer?personne=${encodeURIComponent(personne)}`);
        if (typeof r?.nouvelle !== "boolean") throw new Error("registre : réponse sans nouvelle");
        b.inscriptions += 1;
        b.inscriptionsLe.push(Date.now());
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ nouvelle: r.nouvelle }));
      } catch {
        res.writeHead(503);
        res.end();
      }
    });
  });
  await new Promise((ok) => registre.listen(0, "127.0.0.1", ok));
  t.after(() => new Promise((ok) => registre.close(ok)));
  b.urlRegistre = `http://127.0.0.1:${registre.address().port}`;
  return b;
}

/** L'environnement de la vraie console (ce que l'objet lui remet), sans le bail ni la réserve. */
export function envConsole(extra = {}) {
  return {
    BETTER_AUTH_SECRET: SECRET,
    BETTER_AUTH_URL: URL_PUBLIQUE,
    APP_URL: URL_PUBLIQUE.replace("//localhost", "//app.localhost"),
    CONSOLE_INSCRIPTION: "ouverte",
    INTERNE_TOKEN: JETON_INTERNE,
    ...extra,
  };
}

/**
 * Un conteneur de la vraie console : un bail neuf, puis l'amorce de l'image, qui restaure la base et lance Litestream,
 * qui lance Next. Attend la santé de la console elle-même (pas celle de l'amorce, signée x-megga-amorce). Rend le processus
 * de l'amorce, son port, et le temps jusqu'à la santé.
 */
export async function demarrerConsole(b, { service = "normal", env = {}, port = null, attendre = true } = {}) {
  const d = await b.harnais(`demarrer?service=${service}`);
  if (!d.port) throw new Error(`bail refusé : ${JSON.stringify(d)}`);
  const lePort = port ?? (await portLibre());
  const t0 = Date.now();
  const p = lancerAmorce(
    null,
    envDeBase({
      MEGGA_RECOPIE: "1",
      MEGGA_RESERVE_URL: `http://127.0.0.1:${d.port}`,
      MEGGA_EXPORTS_URL: `http://127.0.0.1:${d.port_exports}`,
      MEGGA_EFFACEMENTS_URL: b.urlRegistre,
      MEGGA_LITESTREAM: process.env.MEGGA_LITESTREAM_ESSAI || "/usr/local/bin/litestream",
      MEGGA_DOSSIER_BASE: b.donnees,
      DATABASE_URL: `sqlite:///${b.donnees}/base.db`,
      MEGGA_VERIFICATION_BAIL_S: "2",
      HOSTNAME: "0.0.0.0",
      PORT: String(lePort),
      ...envConsole(env),
    }),
    { fichier: join(b.dossier, `console-${d.port}.log`), argv: [AMORCE_IMAGE] },
  );
  b.processus.push(p);
  p.port = lePort;
  b.courant = p;
  if (attendre) {
    const ok = await attendreQue(async () => (await santeConsole(lePort)) || p.exitCode !== null || p.signalCode !== null, 120_000, 200);
    if (!ok || !(await santeConsole(lePort))) throw new Error(`la console ne répond pas :\n${p.journal().slice(-4000)}`);
  }
  p.pret_ms = Date.now() - t0;
  return p;
}

/** Vrai si la console elle-même répond (200, sans la signature de l'amorce). */
export async function santeConsole(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/sante`, { signal: AbortSignal.timeout(5000) });
    await r.body?.cancel();
    return r.status === 200 && !r.headers.get("x-megga-amorce");
  } catch {
    return false;
  }
}

/** L'état de la recopie lu par la santé, avec le jeton interne (lot 3). */
export async function etatBase(port) {
  const r = await fetch(`http://127.0.0.1:${port}/api/sante`, { headers: { "x-megga-interne": JETON_INTERNE } });
  return (await r.json()).base ?? null;
}

/** Les événements JSON du journal d'un conteneur, d'un type donné. */
export function evenements(p, evt) {
  const vus = [];
  for (const ligne of p.journal().split("\n")) {
    const i = ligne.indexOf("{");
    if (i < 0) continue;
    try {
      const o = JSON.parse(ligne.slice(i));
      if (o?.evt === evt) vus.push(o);
    } catch {
      // une ligne qui n'est pas un événement
    }
  }
  return vus;
}

/**
 * Un navigateur : ses cookies, son origine ; les appels à la console d'un port de ce conteneur, ou d'une adresse entière
 * (la console du banc, essai 7 : ESSAI_URL_PUBLIQUE à son adresse).
 */
export class Appareil {
  biscuits = new Map();
  constructor(port, nom = "appareil") {
    this.port = port;
    this.nom = nom;
  }
  get base() {
    return typeof this.port === "string" ? this.port.replace(/\/+$/, "") : `http://127.0.0.1:${this.port}`;
  }
  entetes(plus = {}) {
    const cookie = [...this.biscuits].map(([k, v]) => `${k}=${v}`).join("; ");
    return {
      ...(cookie ? { cookie } : {}),
      origin: URL_PUBLIQUE,
      "user-agent": `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 ${this.nom}`,
      ...plus,
    };
  }
  prendre(r) {
    for (const c of r.headers.getSetCookie()) {
      const [paire, ...attributs] = c.split(";");
      const i = paire.indexOf("=");
      const nom = paire.slice(0, i).trim();
      const valeur = paire.slice(i + 1).trim();
      if (!valeur || attributs.some((a) => /^\s*max-age=0\s*$/i.test(a))) this.biscuits.delete(nom);
      else this.biscuits.set(nom, valeur);
    }
  }
  /**
   * Un appel ; sur un 429 de la limite de débit de Better Auth, attend le délai qu'elle donne puis réessaie. Rend
   * {statut, corps, ms}.
   */
  async appeler(chemin, { corps, methode = corps === undefined ? "GET" : "POST", entetes = {}, garder = true } = {}) {
    for (let i = 0; i < 6; i++) {
      const t0 = performance.now();
      const r = await fetch(`${this.base}${chemin}`, {
        method: methode,
        headers: { ...this.entetes(entetes), ...(corps === undefined ? {} : { "content-type": "application/json" }) },
        body: corps === undefined ? undefined : JSON.stringify(corps),
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
      });
      const ms = Math.round(performance.now() - t0);
      // garder : false pour une sonde, qui ne doit pas changer les cookies (un refus de Better Auth efface celui de la
      // session : relu ensuite, l'appareil n'enverrait plus rien, et tout paraîtrait refusé).
      if (garder) this.prendre(r);
      const texte = await r.text();
      if (r.status === 429) {
        await pause((Number(r.headers.get("x-retry-after") ?? 10) + 1) * 1000);
        continue;
      }
      let json = null;
      try {
        json = texte ? JSON.parse(texte) : null;
      } catch {
        json = null;
      }
      return { statut: r.status, corps: json, ms };
    }
    throw new Error(`${chemin} : toujours limité`);
  }
  /**
   * La session de cet appareil, par une sonde qui garde ses cookies : null seulement quand la console répond 200 sans session
   * (refusée) ; toute autre réponse (503 de la page d'attente, 5xx) est une erreur, jamais un refus.
   */
  async session() {
    const r = await this.appeler("/api/auth/get-session", { garder: false });
    if (r.statut !== 200) throw new Error(`get-session ${this.nom} : ${r.statut}`);
    return r.corps?.session ?? null;
  }
}

/** Exige un statut ; sinon une erreur qui dit l'appel et sa réponse. */
export function exiger(r, statut, quoi) {
  if (r.statut !== statut) throw new Error(`${quoi} : ${r.statut} ${JSON.stringify(r.corps)?.slice(0, 400)}`);
  return r.corps;
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(texte) {
  let bits = "";
  for (const c of texte.replace(/=+$/, "").toUpperCase()) bits += BASE32.indexOf(c).toString(2).padStart(5, "0");
  const octets = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) octets.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(octets);
}

/**
 * Le code à six chiffres d'une application d'authentification (RFC 6238 : SHA-1, 30 s), d'après l'adresse otpauth:// que
 * Better Auth donne. Comme @better-auth/utils/otp, le secret est le texte que l'adresse porte en base32.
 */
export function codeDe(uri, decalage = 0) {
  const u = new URL(uri);
  const secret = base32(u.searchParams.get("secret"));
  const periode = Number(u.searchParams.get("period") ?? 30);
  const n = Math.floor(Date.now() / 1000 / periode) + decalage;
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(n));
  const h = createHmac("sha1", secret).update(compteur).digest();
  const o = h[h.length - 1] & 0xf;
  const v = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(v % 1_000_000).padStart(Number(u.searchParams.get("digits") ?? 6), "0");
}

/** Un mot de passe et une adresse neufs pour un compte d'essai (des données fabriquées). */
export function compteEssai(prefixe) {
  const j = randomBytes(4).toString("hex");
  return { nom: `Essai ${prefixe} ${j}`, courriel: `${prefixe}-${j}@essai.megga.test`, motDePasse: `essai-lot7-${randomBytes(6).toString("hex")}` };
}

/** Une empreinte courte, pour dire qu'une valeur a changé sans l'écrire. */
export const empreinte = (v) => createHash("sha256").update(String(v)).digest("hex").slice(0, 12);

/** Le résultat d'un scénario : une ligne JSON par mesure ou constat, puis la sortie en échec au premier écart. */
export function rapporteur() {
  const lignes = [];
  return {
    noter(o) {
      lignes.push(o);
      console.log(JSON.stringify(o));
    },
    verifier(condition, quoi, detail = null) {
      const o = { constat: quoi, ok: !!condition, ...(detail === null ? {} : { detail }) };
      lignes.push(o);
      console.log(JSON.stringify(o));
      if (!condition) throw new Error(`ÉCHEC : ${quoi}${detail === null ? "" : ` (${JSON.stringify(detail)})`}`);
    },
    lignes,
  };
}
