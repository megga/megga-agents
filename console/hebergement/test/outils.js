// Les outils des essais du Worker megga-console : un faux conteneur, un faux stockage d'objet, l'objet de la console avec
// eux, et une horloge d'essai (scheduler.wait avance le temps sans attendre), sur le modèle de porte/test.
import assert from "node:assert/strict";
import { R2Simule } from "../../../porte/test/outils/r2.js";
import { ConsoleConteneur, PAGE_ATTENTE } from "../src/index.js";

/** Une réponse est la page d'attente : 503, HTML, le texte français, rien de technique. */
export async function estPageAttente(r) {
  assert.equal(r.status, 503);
  assert.match(r.headers.get("content-type"), /^text\/html/);
  assert.equal(r.headers.get("retry-after"), "10");
  const texte = await r.text();
  assert.equal(texte, PAGE_ATTENTE);
  assert.match(texte, /La console se réveille/);
  assert.match(texte, /lang="fr"/);
  assert.doesNotMatch(texte, /error|erreur|exception|stack|conteneur|container|503|\bat\s/i);
}

export const SECRETS = { BETTER_AUTH_SECRET: "secret-auth" };
export const VARS = { BETTER_AUTH_URL: "https://console.megga.ai", ATELIER_URL: "https://megga-agents.api-963.workers.dev" };
export const ADMIN = "jeton-admin-console";
export const NEON = "postgresql://role:secret@ep-essai.eu-central-1.aws.neon.tech/neondb";
export const CLE_PUBLIQUE = "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=";

export function stockageMemoire() {
  const m = new Map();
  let alarme = null;
  return {
    m,
    get: async (k) => structuredClone(m.get(k)),
    put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async (k) => m.delete(k),
    list: async ({ prefix = "" } = {}) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
    getAlarm: async () => alarme,
    setAlarm: async (t) => void (alarme = t),
    deleteAlarm: async () => void (alarme = null),
  };
}

/**
 * Un faux conteneur : il note son démarrage, ses interceptions, ses signaux et chaque requête reçue (le port, le chemin,
 * les en-têtes, le corps). `sante` : ce que rend /api/sante (un statut, un corps, ou une erreur levée) ; `demarre` : un
 * échec de start() ; `repondre(chemin, requete)` : une réponse propre à un chemin (sinon 200 « console »).
 */
export function conteneur({ sante = 200, demarre = null, repondre = null } = {}) {
  const journal = { starts: [], requetes: [], inactivite: [], interceptions: [], signaux: [], detruit: 0, santes: 0, santesJetons: [] };
  const c = {
    running: false,
    async interceptOutboundHttp(hote, cible) {
      journal.interceptions.push([hote, cible]);
    },
    start(opts) {
      if (demarre) throw demarre;
      journal.starts.push(opts);
      c.running = true;
    },
    async signal(n) {
      journal.signaux.push(n);
      c.running = false;
    },
    async destroy() {
      journal.detruit++;
      c.running = false;
    },
    async setInactivityTimeout(ms) {
      journal.inactivite.push(ms);
    },
    getTcpPort(port) {
      return {
        async fetch(entree, init) {
          const r = new Request(entree, init);
          const chemin = new URL(r.url).pathname;
          if (chemin === "/api/sante") {
            journal.santes++;
            journal.santesJetons.push(r.headers.get("x-megga-interne"));
            const s = typeof sante === "function" ? sante() : sante;
            if (s instanceof Error) throw s;
            if (s instanceof Response) return s;
            return Response.json({ ok: s === 200 }, { status: s });
          }
          const corps = r.body ? await r.text() : "";
          journal.requetes.push({ port, url: r.url, chemin, entetes: Object.fromEntries(r.headers), corps, methode: r.method });
          const propre = repondre ? await repondre(chemin, { corps, entetes: Object.fromEntries(r.headers) }) : null;
          if (propre) return propre;
          if (chemin === "/interne/vider") return Response.json({ en_cours: 0, fermes: 0, restants: 0, ms: 1 });
          if (chemin === "/interne/exporter") {
            const { genre } = JSON.parse(corps);
            return Response.json({ cle: `${genre}/20261130T020000Z-0123456789abcdef.export`, octets: 1234, lignes: 56, duree_s: 0.5 });
          }
          return new Response("console", { status: 200 });
        },
      };
    },
  };
  return { c, journal };
}

/**
 * L'objet de la console avec un faux conteneur et un stockage en mémoire ; `env` s'ajoute aux liaisons de base. Sur
 * l'option B par défaut : Neon est retiré, une console hors de l'option B ne démarre pas (optionB: false).
 */
export function objet({ env = {}, secrets = null, options = {}, sansNom = false, optionB = true } = {}) {
  const { c, journal } = conteneur(options);
  const stock = stockageMemoire();
  if (secrets) stock.m.set("secrets", secrets);
  if (optionB) stock.m.set("recopie", { active: true });
  const attentes = [];
  const ctx = {
    ...(sansNom ? {} : { id: { name: "console", toString: () => "c".repeat(64) } }),
    storage: stock,
    container: c,
    blockConcurrencyWhile: (f) => f(),
    waitUntil: (p) => attentes.push(p),
    exports: { CourrielSortant: (o) => ({ courriel: o }), Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }), EffacementsSortant: ({ props }) => ({ effacements: props }) },
  };
  const o = new ConsoleConteneur(ctx, { ...VARS, ...SECRETS, ADMIN_TOKEN: ADMIN, RECOPIES_EU: new R2Simule(), EXPORTS_EU: new R2Simule(), SAUVEGARDES_CLE_PUBLIQUE: CLE_PUBLIQUE, ...env });
  o.attenteMs = 300; // une visite abandonne vite dans les essais
  return { o, c, journal, stock, ctx, attentes };
}

/**
 * Une horloge d'essai : Date.now avance avec scheduler.wait, qui n'attend qu'une milliseconde. Le démarrage de Conteneur
 * (180 s au plus) et l'arrêt doux (60 s au plus) se jouent ainsi en un instant. Rend la fonction qui remet tout.
 */
export function horlogeEssai() {
  let decalage = 0;
  const maintenant = Date.now;
  Date.now = () => maintenant() + decalage;
  globalThis.scheduler = {
    wait: async (ms) => {
      decalage += ms;
      await new Promise((r) => setTimeout(r, 1));
    },
  };
  return {
    avancer: (ms) => void (decalage += ms),
    remettre: () => {
      Date.now = maintenant;
      delete globalThis.scheduler;
    },
  };
}

/** Tait console.log et console.error le temps de `f` ; rend ce qu'ils auraient écrit. */
export async function muet(f) {
  const [log, err] = [console.log, console.error];
  const lignes = [];
  console.log = (...a) => lignes.push(a.join(" "));
  console.error = (...a) => lignes.push(a.join(" "));
  try {
    const r = await f();
    return { r, lignes };
  } finally {
    [console.log, console.error] = [log, err];
  }
}
