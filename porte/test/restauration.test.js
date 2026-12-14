// Les lignées et la restauration (docs/base-cloudflare/README.md, 5.9 et 5.11 ; phase 3) : l'état de la recopie, la
// réserve de l'amorce (/_effacements, /_restauration), l'objet qui suit le service « restauration » à l'alarme, le
// registre d'effacements, l'export du jour, la suppression des lignées abandonnées, les alertes de la base.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";
import { ALERTES_BASE, SEUILS_BASE, alertesDeLaBase } from "../src/alertes.js";
import { Registre, empreinte } from "../src/effacements.js";
import { servirExports } from "../src/exports.js";
import { recevoir } from "../src/index.js";
import { EtatRecopie, RESTAURATION_MAX_MS, RETENTION_LIGNEE_MS, dossierDe } from "../src/recopie.js";
import { nettoyer, nettoyerBase } from "../src/releves.js";
import { crc32Base64, servirReserve } from "../src/reserve.js";
import { R2Simule } from "./outils/r2.js";

const EXPORT = "quotidien/20261128T020000Z-0123456789abcdef.export";
const CLE_DONNEES = "ab".repeat(32);

function stockageMemoire() {
  const m = new Map();
  return {
    m,
    get: async (k) => structuredClone(m.get(k)),
    put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async (k) => m.delete(k),
    list: async ({ prefix = "" } = {}) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
  };
}

function etatRecopie(h = { t: 1_800_000_000_000 }) {
  const alertes = [];
  const etat = new EtatRecopie(stockageMemoire(), { maintenant: () => h.t, attendre: async (ms) => void (h.t += ms), alerter: async (q, m) => alertes.push([q, m]) });
  return { etat, h, alertes };
}

/** Écrit un fichier de niveau 0 dans la lignée du bail courant, comme la réserve (debut, puis fin). */
async function ecrire(etat, txid) {
  const e = await etat.charger();
  const d = await etat.debut({ bail: e.bail.id, operation: "put", niveau: 0, max: txid });
  assert.equal(d.ok, true, JSON.stringify(d));
  await etat.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: txid });
}

test("une restauration à un instant donné : lignée neuve, le service normal retenu, la source lisible, la bascule vérifiée", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.nouveauBail("normal");
  for (let t = 1; t <= 5; t++) await ecrire(etat, t);
  const avant = h.t;
  h.t += 3_600_000;
  // Les demandes mal formées : refusées avant tout changement.
  for (const [demande, raison] of [
    [{ quand: h.t + 1000 }, /futur/],
    [{ quand: h.t - RETENTION_LIGNEE_MS - 1 }, /fenêtre/],
    [{}, /l'un des deux/],
    [{ quand: avant, export: EXPORT, cle_donnees: CLE_DONNEES }, /l'un des deux/],
    [{ export: "quotidien/../x", cle_donnees: CLE_DONNEES }, /clé d'export/],
    [{ export: EXPORT, cle_donnees: "x" }, /clé de données/],
  ]) await assert.rejects(etat.ouvrirRestauration(demande), raison);
  assert.equal((await etat.charger()).restauration, null);
  const o = await etat.ouvrirRestauration({ quand: avant + 10 });
  assert.deepEqual(o.source, 1);
  assert.equal(o.cible, 2);
  await assert.rejects(etat.ouvrirRestauration({ quand: avant + 10 }), /déjà en cours/);
  // Le service normal ne peut plus prendre de bail ; le service « restauration » écrit la lignée 2 et lit la 1.
  await assert.rejects(etat.nouveauBail("normal"), /restauration est en cours/);
  const b = await etat.nouveauBail("restauration");
  assert.deepEqual([b.lignee, b.source], [2, 1]);
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  assert.deepEqual([props.lignee, props.source, props.service], [2, 1, "restauration"]);
  const etat1 = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] });
  assert.equal(etat1.temoin, 0);
  assert.equal(etat1.temoin_source, 5);
  assert.equal(etat1.restauration.quand, new Date(avant + 10).toISOString().replace(/\.\d{3}Z$/, "Z"));
  // Le compte rendu : le secret du bail exigé.
  assert.deepEqual(await etat.compteRenduRestauration({ bail: b.bail, secret: "faux", compte_rendu: { ok: true, txid: 1 } }), { ok: false, code: "secret" });
  // La lignée 2 reçoit un instantané entier (TXID 1), puis le compte rendu ; la bascule n'a lieu qu'après.
  await ecrire(etat, 1);
  assert.equal((await etat.charger()).lignee, 1, "pas de bascule sur le premier fichier");
  assert.deepEqual(await etat.compteRenduRestauration({ bail: b.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1, duree_s: 4.2 } }), { ok: true });
  await etat.retirerBail();
  const fin = await etat.terminerRestauration();
  assert.deepEqual([fin.bascule, fin.lignee, fin.ancienne], [true, 2, 1]);
  const e = await etat.charger();
  assert.equal(e.lignee, 2);
  assert.deepEqual(e.abandonnees.map((a) => a.lignee), [1]);
  assert.equal(e.restauration.cle_donnees, null);
  // Le service normal repart sur la lignée 2.
  assert.equal((await etat.nouveauBail("normal")).lignee, 2);
});

test("une restauration sans compte rendu, ou au témoin trop bas, est abandonnée : la lignée courante ne change pas", async () => {
  for (const cas of ["sans", "echec", "temoin"]) {
    const { etat } = etatRecopie();
    await etat.incarnation(undefined);
    await etat.nouveauBail("normal");
    await ecrire(etat, 1);
    await etat.retirerBail();
    const o = await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
    assert.equal(o.source, null);
    const b = await etat.nouveauBail("restauration");
    const p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] });
    assert.equal(p.restauration.cle_donnees, CLE_DONNEES, "la clé de données, avec le secret");
    assert.equal((await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] })).restauration.cle_donnees, undefined, "une seule fois");
    if (cas === "echec") await etat.compteRenduRestauration({ bail: b.bail, secret: p.secret, compte_rendu: { ok: false, raison: "export abîmé" } });
    if (cas === "temoin") await etat.compteRenduRestauration({ bail: b.bail, secret: p.secret, compte_rendu: { ok: true, txid: 9 } });
    await etat.retirerBail();
    const fin = await etat.terminerRestauration();
    assert.equal(fin.bascule, false, cas);
    const e = await etat.charger();
    assert.equal(e.lignee, 1);
    assert.equal(e.restauration.etape, "echec");
    assert.deepEqual(e.abandonnees.map((a) => a.lignee), [2]);
    // Une nouvelle restauration prend un numéro jamais donné : la 3, pas la 2 dont des fichiers peuvent rester.
    assert.equal((await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES })).cible, 3);
  }
});

test("un instant ne se cherche jamais dans la lignée d'une restauration abandonnée, même pleine (trouvé par l'exercice local)", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.nouveauBail("normal");
  await ecrire(etat, 4);
  h.t += 10_000;
  const quand = h.t;
  h.t += 10_000;
  await etat.retirerBail();
  await etat.ouvrirRestauration({ quand });
  await etat.nouveauBail("restauration");
  await ecrire(etat, 1); // la lignée 2 reçoit tout l'état restauré, puis le service meurt sans compte rendu
  await etat.retirerBail();
  assert.equal((await etat.terminerRestauration()).bascule, false);
  h.t += 10_000;
  // La 2 a des fichiers et un témoin, mais n'a jamais été la courante : l'instant se cherche dans la 1.
  assert.equal(etat.ligneeA(quand), 1);
  assert.equal((await etat.ouvrirRestauration({ quand })).source, 1);
});

test("l'instant donné choisit la lignée qui le contient, courante ou abandonnée encore dans la fenêtre", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.nouveauBail("normal");
  await ecrire(etat, 3);
  const dansLa1 = h.t + 1000;
  h.t += 60_000;
  const o = await etat.ouvrirRestauration({ quand: dansLa1 });
  const b = await etat.nouveauBail("restauration");
  const p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] });
  await ecrire(etat, 1);
  await etat.compteRenduRestauration({ bail: b.bail, secret: p.secret, compte_rendu: { ok: true, txid: 1 } });
  await etat.retirerBail();
  await etat.terminerRestauration();
  h.t += 60_000;
  await etat.nouveauBail("normal");
  await ecrire(etat, 2);
  h.t += 60_000;
  // Un instant d'avant la bascule est dans la lignée 1 (abandonnée), un instant d'après dans la 2.
  assert.equal(etat.ligneeA(dansLa1), 1);
  assert.equal(etat.ligneeA(h.t - 1000), o.cible);
  // La lignée 1 sort de la fenêtre 192 h après sa fermeture : elle est à supprimer, jamais la courante.
  assert.deepEqual(await etat.ligneesASupprimer(), []);
  h.t += RETENTION_LIGNEE_MS;
  assert.deepEqual(await etat.ligneesASupprimer(), [1]);
  await etat.ligneeSupprimee(1);
  assert.deepEqual(await etat.ligneesASupprimer(), []);
  assert.throws(() => etat.ligneeA(dansLa1), /fenêtre/);
});

test("après une attente expirée, la source devient une lignée abandonnée quand la neuve est complète", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.nouveauBail("normal");
  await ecrire(etat, 1);
  const e = await etat.charger();
  await etat.debut({ bail: e.bail.id, operation: "put", niveau: 0, max: 2 }); // une écriture qui ne finit jamais
  const b = await etat.nouveauBail("normal", { attenteMs: 1000 });
  assert.equal(b.lignee_neuve, true);
  assert.equal(b.source, 1);
  await ecrire(etat, 1);
  const apres = await etat.charger();
  assert.equal(apres.source, null);
  assert.deepEqual(apres.abandonnees.map((a) => a.lignee), [1]);
  // Une restauration ouverte pendant qu'une écriture de l'ancien titulaire traîne : abandonnée, jamais mêlée.
  await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
  const f = await etat.charger();
  await etat.debut({ bail: f.bail.id, operation: "put", niveau: 0, max: 2 });
  await assert.rejects(etat.nouveauBail("restauration", { attenteMs: 1000 }), /attente des écritures expirée/);
  assert.equal((await etat.charger()).restauration.etape, "echec");
});

test("la réserve sert le registre et le compte rendu au seul détenteur du secret du bail", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await etat.nouveauBail("restauration");
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  const registre = new Registre(stockageMemoire());
  await registre.inscrire("+41790000001");
  const objet = {
    reserveEtat: (a) => etat.pourReserve(a),
    reserveBail: (a) => etat.bail(a),
    reserveEffacements: async ({ bail }) => (etat.bailValide(bail) ? { ok: true, ...(await registre.tout()) } : { ok: false }),
    reserveRestauration: (a) => etat.compteRenduRestauration(a),
  };
  const appel = (chemin, { methode = "GET", secret, corps } = {}) => {
    const h = new Headers({ "x-megga-protocoles": "1,2" });
    if (secret) h.set("x-megga-secret", secret);
    if (corps) h.set("content-length", String(Buffer.byteLength(corps)));
    return servirReserve(new Request(`http://r2.megga.internal${chemin}`, { method: methode, headers: h, body: corps }), { props, r2: new R2Simule(), objet });
  };
  assert.equal((await appel("/_effacements")).status, 403);
  assert.equal((await appel("/_effacements", { secret: "0".repeat(32) })).status, 403);
  const r = await (await appel("/_effacements", { secret: props.secret })).json();
  assert.equal(r.entrees.length, 1);
  assert.ok(r.entrees[0].quand > 0, "l'heure de la demande, pour le rejeu daté");
  assert.match(r.cle, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(r).includes("+4179"), "jamais le numéro");
  assert.equal((await appel("/_restauration", { methode: "POST", corps: '{"ok":true,"txid":1}' })).status, 403);
  assert.equal((await appel("/_restauration", { methode: "POST", secret: props.secret, corps: "pas du json" })).status, 400);
  assert.equal((await appel("/_restauration", { methode: "POST", secret: props.secret, corps: '{"ok":true,"txid":1}' })).status, 200);
  assert.equal((await etat.charger()).restauration.rapport.txid, 1);
  assert.equal((await appel("/_restauration", { secret: props.secret })).status, 405);
});

test("l'empreinte du registre est celle du noyau (HMAC-SHA256, noyau/effacement.py)", async () => {
  // Calculées par noyau.effacement.empreinte("ab" * 32, …).
  assert.equal(await empreinte("ab".repeat(32), "+41790000001"), "348f48a693ac5deb9208a603e9045941574c269fb4139ccf346ae6364b3f72a7");
  assert.equal(await empreinte("ab".repeat(32), "api:crm:Zoé"), "d6df48351ed9ad5a41905af43748393e713295cd657bc5df8d5d6b573595741d");
  const r = new Registre(stockageMemoire());
  assert.deepEqual(await r.tout(), { cle: null, entrees: [] });
  assert.equal((await r.inscrire("+41790000001")).nouvelle, true);
  assert.equal((await r.inscrire("+41790000001")).nouvelle, false);
  assert.equal(await r.nombre(), 1);
});

// Un objet de client avec un faux conteneur, comme test/gel.test.js, et un stockage qui sait lister.
function cellule({ running = false, env = {} } = {}) {
  const journal = [];
  const stock = stockageMemoire();
  let alarme = null;
  const c = {
    running,
    start: (o) => {
      journal.push(["start", o]);
      c.running = true;
    },
    signal: async (n) => {
      journal.push(["signal", n]);
      c.running = false;
    },
    destroy: async () => {
      journal.push(["destroy"]);
      c.running = false;
    },
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u, o = {}) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        journal.push(["conteneur", chemin, o.body ?? null]);
        if (chemin === "/interne/effacer") return Response.json({ tables: { megga_fil: 3, agno_runs: 2 }, confirme: true });
        if (chemin === "/interne/exporter") {
          const { genre } = JSON.parse(o.body);
          if (c.exportEnEchec) return Response.json({ erreur: "export en échec" }, { status: 503 });
          return Response.json({ cle: `${genre}/20261128T020000Z-0123456789abcdef.export`, octets: 1234, lignes: 56, duree_s: 0.5 });
        }
        if (chemin === "/sante") return Response.json({ ok: true });
        return new Response("ok");
      },
    }),
  };
  const seau = new R2Simule();
  const ctx = {
    id: { name: "exercices", toString: () => "f".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => alarme, setAlarm: async (t) => void (alarme = t) },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }) },
  };
  const annuaire = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "exercices", zone: "europe", config: '{"id":"exercices"}', incarnation: null }), run: async () => ({ meta: { changes: 1 } }) }) }) };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", RECOPIES_EU: seau, EXPORTS_EU: new R2Simule(), SAUVEGARDES_CLE_PUBLIQUE: "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=", ANNUAIRE: annuaire, ...env });
  // Le démarrage du service normal, sans la sonde de santé ni l'annuaire : seulement ce que fait la recopie.
  a.demarrer = async () => {
    if (await a.gel()) throw new Error("cellule gelée");
    if (!c.running) {
      await a.recopie().incarnation(undefined);
      await a.recopie().nouveauBail("normal");
      c.start({ env: { normal: true } });
    }
  };
  return { a, c, journal, stock, seau, alarme: () => alarme };
}

test("l'objet restaure à un instant donné : gel, arrêt doux, service « restauration », bascule vérifiée, dégel", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  const r = o.a.recopie();
  await ecrire(r, 1);
  await ecrire(r, 2);
  await new Promise((f) => setTimeout(f, 20));
  const quand = Date.now() - 5; // après l'ouverture de la lignée 1 : un instant d'avant la cellule n'est dans aucune lignée
  const demande = await o.a.restaurer({ quand });
  assert.deepEqual([demande.source, demande.cible], [1, 2]);
  assert.ok(await o.a.gel(), "gelée tout de suite (les webhooks sont gardés)");
  assert.equal(o.c.running, true, "la route rend tout de suite : l'arrêt doux se fait à l'alarme");
  assert.ok(o.alarme() <= Date.now());
  // L'alarme arrête le service normal en douceur et lance le service : un conteneur sans secret, la réserve et l'entrée
  // des exports interceptées.
  await o.a.alarm();
  assert.ok(o.journal.some((j) => j[0] === "signal"), "arrêtée en douceur");
  const [, depart] = o.journal.filter((j) => j[0] === "start").at(-1);
  assert.deepEqual(depart.env, { MEGGA_RECOPIE: "1", DATABASE_URL: "sqlite:////data/base.db" });
  assert.deepEqual(o.journal.filter((j) => j[0] === "interception").slice(-2).map((j) => j[1]), ["r2.megga.internal", "exports.megga.internal"]);
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  assert.deepEqual([props.service, props.lignee, props.source], ["restauration", 2, 1]);
  // Tant que le conteneur tourne, l'alarme le suit sans rien changer.
  await o.a.alarm();
  assert.equal((await r.charger()).lignee, 1);
  // Le service écrit la lignée 2, rend compte, s'arrête.
  await ecrire(r, 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1, duree_s: 3 } });
  o.c.running = false;
  await o.a.alarm();
  const e = await r.charger();
  assert.equal(e.lignee, 2);
  assert.equal(await o.a.gel(), null, "dégelée : la restauration avait posé le gel");
  const [h] = (await o.a.base()).restaurations;
  assert.deepEqual([h.genre, h.ok, h.lignee, h.service_s], ["instant", true, 2, 3]);
  // Le service normal repart, sur la lignée 2.
  await o.a.alarm();
  assert.equal((await r.charger()).bail.lignee, 2);
  assert.ok((await o.a.base()).audit.some((x) => x.action === "restaurer"));
});

test("une restauration en échec laisse la cellule gelée sur sa lignée, avec une alerte à acquitter ; un gel d'avant reste", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.geler("enquête");
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  o.c.running = false; // le service s'arrête sans compte rendu
  await o.a.alarm();
  assert.equal((await o.a.recopie().charger()).restauration.etape, "service", "pas de conclusion dans les 30 s d'un lancement sans compte rendu");
  await o.a.avancerRestauration(Date.now() + 31_000);
  const e = await o.a.recopie().charger();
  assert.equal(e.lignee, 1);
  assert.ok(await o.a.gel());
  const alertes = o.stock.m.get("alertes");
  assert.ok(alertes.some((a) => a.quoi === "recopie_restauration" && !a.resolue));
  await o.a.resoudreAlertes();
  assert.ok(o.stock.m.get("alertes").some((a) => a.quoi === "recopie_restauration" && !a.resolue), "jamais levée par un /sante sain");
  // Une restauration réussie ensuite ne dégèle pas un gel posé avant elle.
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  await ecrire(o.a.recopie(), 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } });
  o.c.running = false;
  await o.a.alarm();
  assert.equal((await o.a.recopie().charger()).lignee, 3);
  assert.ok(await o.a.gel(), "le gel d'avant reste");
});

test("effacer une personne : le registre d'abord, puis la base ; gelée, le rejeu s'en chargera", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  const r = await o.a.effacerPersonne("+41790000001");
  assert.deepEqual([r.inscrite, r.nouvelle, r.faite, r.lignes, r.confirme], [true, true, true, 5, true]);
  assert.equal(await o.a.registre().nombre(), 1);
  assert.ok(![...o.stock.m.keys()].some((k) => k.includes("+4179")), "le numéro n'est jamais une clé du stockage");
  assert.ok(!JSON.stringify(o.stock.m.get("audit")).includes("+4179"), "ni dans l'audit");
  await o.a.geler("essai");
  const g = await o.a.effacerPersonne("api:crm:abc");
  assert.deepEqual([g.inscrite, g.faite, g.rejeu], [true, false, true]);
  assert.equal(await o.a.registre().nombre(), 2);
  await assert.rejects(o.a.effacerPersonne("Zoé"), /personne/);
});

test("l'export du jour : une fois par jour après 1 h UTC, le mensuel au premier du mois, un échec réessayé 30 minutes plus tard", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.effacerPersonne("+41790000001");
  const nuit = Date.parse("2026-12-01T00:30:00Z");
  assert.equal(await o.a.exporterSiDu(nuit), null, "pas avant 1 h");
  const r = await o.a.exporterSiDu(Date.parse("2026-12-01T01:02:00Z"));
  assert.equal(r.genre, "quotidien");
  const envoyes = o.journal.filter((j) => j[1] === "/interne/exporter").map((j) => JSON.parse(j[2]));
  assert.deepEqual(envoyes.map((x) => x.genre), ["mensuel", "quotidien"]);
  assert.equal(envoyes[0].effacements.entrees.length, 1, "le registre joint à l'export");
  // Sa clé ne part jamais en clair vers le noyau : scellée pour la clé publique des sauvegardes.
  assert.equal(envoyes[0].effacements.cle, undefined);
  assert.equal(envoyes[0].effacements.cle_scellee.cle, "e2a047c0c60b22c8");
  assert.ok(!JSON.stringify(envoyes[0]).includes(await o.a.registre().cle()));
  assert.equal(await o.a.exporterSiDu(Date.parse("2026-12-01T05:00:00Z")), null, "une fois par jour");
  o.c.exportEnEchec = true;
  assert.equal(await o.a.exporterSiDu(Date.parse("2026-12-02T01:00:00Z")), null);
  assert.equal(o.stock.m.get("exports").echecs, 1);
  assert.equal(await o.a.exporterSiDu(Date.parse("2026-12-02T01:10:00Z")), null);
  assert.equal(o.stock.m.get("exports").echecs, 1, "pas réessayé avant 30 minutes");
  o.c.exportEnEchec = false;
  assert.equal((await o.a.exporterSiDu(Date.parse("2026-12-02T01:31:00Z"))).genre, "quotidien");
  assert.equal(o.stock.m.get("exports").echecs, 0);
  // Sans la clé publique des sauvegardes : aucun export, jamais en clair.
  const sans = cellule({ env: { SAUVEGARDES_CLE_PUBLIQUE: "" } });
  await sans.a.recopie().activer();
  assert.equal(await sans.a.exporterSiDu(Date.parse("2026-12-01T02:00:00Z")), null);
  assert.ok(!sans.journal.some((j) => j[1] === "/interne/exporter"));
});

test("la suppression des lignées abandonnées : seulement après la fenêtre, jamais la courante, une fois par jour", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  const r = o.a.recopie();
  await ecrire(r, 1);
  const e = await r.charger();
  const dossier = dossierDe({ famille: "clients", identifiant: "exercices", incarnation: e.incarnation });
  for (const n of [1, 2, 3]) for (let i = 1; i <= 3; i++) await o.seau.put(`${dossier}/${n}/0000/${String(i).padStart(16, "0")}-${String(i).padStart(16, "0")}.ltx`, "x");
  await o.seau.put(`clients/autre/${"0".repeat(32)}/1/0000/x.ltx`, "x");
  // La lignée 1 abandonnée il y a plus de 192 h ; la 2, la courante, portée abandonnée elle aussi et depuis aussi longtemps
  // (un état abîmé) ; la 3 abandonnée il y a une heure. Le conteneur est arrêté : aucun bail ne tient la courante.
  const vieux = Date.now() - RETENTION_LIGNEE_MS - 1;
  Object.assign(e, { lignee: 2, bail: null, temoins: { 1: 1, 2: 1, 3: 1 },
    abandonnees: [{ lignee: 1, fermee: vieux }, { lignee: 2, fermee: vieux }, { lignee: 3, fermee: Date.now() - 3_600_000 }] });
  await r.enregistrer();
  const p = await o.a.purgerLignees();
  assert.deepEqual(p, { fichiers: 3, supprimees: [1] });
  const restantes = [...o.seau.objets.keys()];
  assert.equal(restantes.filter((k) => k.startsWith(`${dossier}/1/`)).length, 0);
  assert.equal(restantes.filter((k) => k.startsWith(`${dossier}/2/`)).length, 3, "jamais la courante, même portée abandonnée");
  assert.equal(restantes.filter((k) => k.startsWith(`${dossier}/3/`)).length, 3, "ni une lignée encore dans la fenêtre");
  assert.ok(restantes.includes(`clients/autre/${"0".repeat(32)}/1/0000/x.ltx`));
  assert.equal(await o.a.purgerLignees(), null, "une fois par jour");
});

test("les alertes de la base : les seuils du plan, levées quand la mesure redescend", async () => {
  const m = Date.parse("2026-11-28T12:00:00Z");
  const sain = { octets: 50e6, disque_libre_octets: 3e9, restauration_s: 1.2, ecart_recopie_s: { actuel: 0, p95: 0.5, max: 1, echantillons: 1000, rates: 0 }, verrou: { max_ms: 3 }, boucle: { max_ms: 20 } };
  assert.deepEqual(alertesDeLaBase({ base: sain, dernierExport: { quand: m - 3_600_000 }, maintenant: m }), []);
  const quoi = (b, x = {}) => alertesDeLaBase({ base: { ...sain, ...b }, dernierExport: { quand: m - 3_600_000 }, maintenant: m, ...x }).map((a) => a.quoi);
  assert.deepEqual(quoi({ ecart_recopie_s: { actuel: 12, p95: 0.5 } }), ["base_ecart"]);
  assert.deepEqual(quoi({ ecart_recopie_s: { actuel: 0, p95: 3 } }), ["base_ecart"]);
  assert.deepEqual(quoi({ ecart_recopie_s: { echantillons: 10, rates: 20 } }), ["base_ecart"]);
  assert.deepEqual(quoi({ octets: 1.1 * 1024 ** 3 }), ["base_taille"]);
  assert.deepEqual(quoi({ octets: 1.5 * 1024 ** 3, disque_libre_octets: 2 * 1024 ** 3 }), ["base_taille", "base_disque"]);
  assert.deepEqual(quoi({ verrou: { max_ms: 1200 } }), ["base_verrou"]);
  assert.deepEqual(quoi({ boucle: { max_ms: 3700 } }), ["base_verrou"]);
  // L'heure de la dernière lenteur : récente, l'alerte tient ; vieille de plus d'une heure, elle se lève (01.12.2026).
  const s = (ms) => (m - ms) / 1000;
  assert.deepEqual(quoi({ boucle: { max_ms: 1966, derniere_lente: s(10 * 60_000) } }), ["base_verrou"]);
  assert.deepEqual(quoi({ boucle: { max_ms: 1966, derniere_lente: s(SEUILS_BASE.verrou_fenetre_ms + 1000) } }), []);
  assert.deepEqual(quoi({ verrou: { max_ms: 1200, derniere_lente: s(2 * 3_600_000) } }), []);
  assert.deepEqual(quoi({ verrou: { max_ms: 1200, derniere_lente: s(2 * 3_600_000) }, boucle: { max_ms: 1500, derniere_lente: s(60_000) } }), ["base_verrou"]);
  assert.deepEqual(quoi({ restauration_s: 31 }), ["base_restauration"]);
  assert.deepEqual(quoi({}, { dernierExport: { quand: m - SEUILS_BASE.export_age_ms - 1 } }), ["base_export"]);
  assert.deepEqual(alertesDeLaBase({ base: null, dernierExport: null, active_depuis: m - 49 * 3_600_000, maintenant: m }).map((a) => a.quoi), ["base_export"]);
  assert.ok([...ALERTES_BASE].every((q) => q.startsWith("base_")));
  // L'objet note une alerte nouvelle, la lève quand la mesure redescend, sans attendre une personne.
  const o = cellule();
  await o.stock.put("base_sli", { ...sain, octets: 1.2 * 1024 ** 3, quand: Date.now() });
  await o.stock.put("exports", { dernier: { quand: Date.now() } });
  assert.deepEqual((await o.a.evaluerBase()).map((a) => a.quoi), ["base_taille"]);
  assert.equal(o.stock.m.get("alertes").filter((a) => !a.resolue).length, 1);
  await o.a.evaluerBase();
  assert.equal(o.stock.m.get("alertes").length, 1, "pas deux fois la même");
  await o.a.resoudreAlertes();
  assert.equal(o.stock.m.get("alertes").filter((a) => !a.resolue).length, 1, "un /sante sain ne la lève pas");
  await o.stock.put("base_sli", { ...sain, quand: Date.now() });
  await o.a.evaluerBase();
  assert.equal(o.stock.m.get("alertes").filter((a) => !a.resolue).length, 0);
});

test("le relevé chiffré garde les SLI de la base : des nombres seulement, rangés aussi dans les chiffres du jour", () => {
  const b = nettoyerBase({ jour: "2026-11-28", octets: 1000, restauration_s: 1.5, ecart_recopie_s: { actuel: 0.2, p95: 1, max: 3, texte: "x" }, verrou: { max_ms: "beaucoup" }, intrus: "+41790000001" });
  assert.equal(b.ecart_recopie_s.p95, 1);
  assert.equal(b.verrou.max_ms, null);
  const h = nettoyerBase({ jour: "2026-12-01", verrou: { max_ms: 1200, derniere_lente: 1796094533 }, boucle: { max_ms: 1966, derniere_lente: "hier" } });
  assert.equal(h.verrou.derniere_lente, 1796094533);
  assert.equal(h.boucle.derniere_lente, null);
  assert.ok(!JSON.stringify(b).includes("+4179") && !JSON.stringify(b).includes("texte"));
  const r = nettoyer({ forme: 1, jours: { "2026-11-28": { tours: 3 } }, base: { jour: "2026-11-28", octets: 2048, restauration_s: 0.9, ecart_recopie_s: { p95: 0.5, max: 1 } } });
  assert.deepEqual(r.jours["2026-11-28"].base, { base_octets: 2048, restauration_s: 0.9, ecart_recopie_s: 0.5, ecart_recopie_max_s: 1, verrou_max_ms: null, boucle_max_ms: null });
  assert.equal(nettoyer({ forme: 1, jours: { "2026-11-28": {} } }).base, undefined);
});

test("les routes de la base : restaurer, effacer, exporter, les exports et leur en-tête ; l'atelier, sans l'effacement", async () => {
  const o = cellule();
  const appels = [];
  const agent = new Proxy(o.a, {
    get: (cible, nom) => (["restaurer", "effacerPersonne", "exporter", "activerOptionB"].includes(nom) ? async (...a) => (appels.push([nom, ...a]), { ok: true }) : typeof cible[nom] === "function" ? cible[nom].bind(cible) : cible[nom]),
  });
  await o.a.recopie().activer();
  await o.a.recopie().incarnation(undefined);
  const e = await o.a.recopie().charger();
  const dossier = dossierDe({ famille: "clients", identifiant: "exercices", incarnation: e.incarnation });
  const exports = o.a.env.EXPORTS_EU;
  const enTete = 'MEGGA-SAUVEGARDE\n{"alg":"x"}\n';
  await exports.put(`quotidien/${dossier}/20261128T020000Z-0123456789abcdef.export`, enTete + "contenu chiffré");
  const env = {
    ADMIN_TOKEN: "admin", EXPORTS_EU: exports,
    ANNUAIRE: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "exercices", zone: "europe", config: "{}" }) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => agent }) },
    ATELIER: { jurisdiction: () => ({ getByName: () => agent }) },
  };
  const appel = (chemin, methode = "POST", corps) =>
    recevoir(new Request(`https://porte${chemin}`, { method: methode, headers: { authorization: "Bearer admin" }, body: corps === undefined ? undefined : JSON.stringify(corps) }), env);
  assert.equal((await appel("/admin/clients/exercices/base/restaurer", "POST", { quand: "hier" })).status, 400);
  assert.equal((await appel("/admin/clients/exercices/base/restaurer", "POST", { quand: "2026-11-28T10:00:00Z" })).status, 200);
  assert.deepEqual(appels.at(-1), ["restaurer", { quand: Date.parse("2026-11-28T10:00:00Z") }, null]);
  await appel("/admin/clients/exercices/base/restaurer", "POST", { export: EXPORT, cle_donnees: CLE_DONNEES });
  assert.deepEqual(appels.at(-1), ["restaurer", { export: EXPORT, cle_donnees: CLE_DONNEES }, null]);
  await appel("/admin/clients/exercices/base/effacer", "POST", { personne: "+41790000001" });
  assert.deepEqual(appels.at(-1), ["effacerPersonne", "+41790000001", null]);
  await appel("/admin/clients/exercices/base/exporter", "POST", { genre: "mensuel" });
  assert.deepEqual(appels.at(-1), ["exporter", "mensuel"]);
  const liste = await (await appel("/admin/clients/exercices/base/exports", "GET")).json();
  assert.deepEqual(liste.exports.map((x) => x.cle), ["quotidien/20261128T020000Z-0123456789abcdef.export"]);
  const entete = await appel("/admin/clients/exercices/base/exports/quotidien/20261128T020000Z-0123456789abcdef.export", "GET");
  assert.equal(await entete.text(), enTete, "l'en-tête seul, jamais le contenu");
  assert.equal((await appel("/admin/clients/exercices/base/exports/quotidien/../x", "GET")).status, 404);
  // L'atelier se restaure depuis la phase 5 ; il ne garde aucune personne : pas d'effacement (porte/test/atelier-base.test.js).
  assert.equal((await appel("/admin/atelier/base/restaurer", "POST", { quand: "2026-11-28T10:00:00Z" })).status, 200);
  assert.equal((await appel("/admin/atelier/base/effacer", "POST", { personne: "+41790000001" })).status, 404);
  assert.equal((await recevoir(new Request("https://porte/admin/clients/exercices/base/effacer", { method: "POST", body: "{}" }), env)).status, 401);
});

test("relecture de la phase 3 : pendant une restauration, le dégel est refusé et le gel n'arrête pas le service", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await assert.rejects(o.a.degeler(), /restauration est en cours/);
  await o.a.alarm(); // l'arrêt doux du service normal, puis le service « restauration »
  const departs = o.journal.filter((j) => j[0] === "start").length;
  assert.equal(o.c.running, true);
  const g = await o.a.geler("une personne gèle pendant la restauration");
  assert.equal(g.restauration, true);
  assert.equal(o.c.running, true, "le service de restauration n'est pas arrêté par le gel");
  assert.equal(o.journal.filter((j) => j[0] === "start").length, departs);
  // La route de dégel répond 409 avec la raison.
  const env = {
    ADMIN_TOKEN: "admin",
    ANNUAIRE: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "exercices", zone: "europe", config: "{}" }) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => o.a }) },
  };
  const r = await recevoir(new Request("https://porte/admin/clients/exercices/base/degeler", { method: "POST", headers: { authorization: "Bearer admin" } }), env);
  assert.equal(r.status, 409);
});

test("relecture de la phase 3 : un objet évincé avant le gel, ou entre la bascule et sa fin, reprend à l'alarme", async () => {
  // Évincé entre l'ouverture de la restauration et le gel : l'alarme pose le gel et lance le service.
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.recopie().ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
  assert.equal(await o.a.gel(), null);
  await o.a.alarm();
  assert.ok(await o.a.gel(), "le gel reposé par l'alarme");
  assert.ok((await o.a.recopie().charger()).restauration.lance, "le service lancé");
  // Le service rend compte et s'arrête ; l'objet bascule, puis il est évincé avant la fin (l'historique, le dégel).
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  await ecrire(o.a.recopie(), 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } });
  o.c.running = false;
  await o.a.recopie().retirerBail();
  await o.a.recopie().terminerRestauration();
  assert.equal((await o.a.base()).restaurations.length, 0);
  await o.a.alarm(); // la reprise
  const b = await o.a.base();
  assert.equal(b.restaurations.length, 1);
  assert.equal(b.gel, null, "dégelée");
  await o.a.alarm();
  assert.equal((await o.a.base()).restaurations.length, 1, "sans doublon");
});

test("relecture de la phase 3 : une restauration réussie après un échec dégèle ; une alarme en cours ne la retarde pas", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  o.c.running = false;
  await o.a.avancerRestauration(Date.now() + 31_000); // sans compte rendu : échec, la cellule reste gelée
  assert.ok(await o.a.gel());
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  await ecrire(o.a.recopie(), 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } });
  o.c.running = false;
  await o.a.alarm();
  assert.equal(await o.a.gel(), null, "le gel laissé par la restauration ratée est levé par la suivante");
  // Une restauration demandée pendant une alarme qui repose la veille : l'alarme suivante est tout de suite.
  const p = cellule();
  await p.a.recopie().activer();
  await p.a.pret();
  await ecrire(p.a.recopie(), 1);
  p.a.traiterAlarme = async () => {
    await p.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
    await p.a.ctx.storage.setAlarm(Date.now() + 240_000); // la veille, posée à la fin du passage
  };
  await p.a.alarm();
  assert.ok(p.alarme() <= Date.now() + 1000);
});

test("relecture de la phase 3 : les webhooks gardés d'une personne effacée ne reviennent pas", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  const corps = (...de) => JSON.stringify({ entry: [{ changes: [{ value: { messages: de.map((f) => ({ from: f })) } }] }] });
  const t = Date.now(); // des webhooks de moins de 24 heures (au-delà, le rejeu les laisse)
  await o.stock.put("webhooks", [{ quand: t - 3, corps: corps("41790000001"), signature: "s" }, { quand: t - 2, corps: corps("41790000001", "41790000002"), signature: "s" }, { quand: t - 1, corps: corps("41790000002"), signature: "s" }]);
  await o.stock.put("gel_webhooks_n", 2);
  await o.stock.put("gel_webhook_0", { quand: t - 4, corps: corps("41790000001"), signature: "s" });
  await o.stock.put("gel_webhook_1", { quand: t - 5, corps: corps("41790000003"), signature: "s" });
  await o.a.geler("essai");
  const r = await o.a.effacerPersonne("+41790000001");
  assert.equal(r.webhooks_retires, 2);
  assert.deepEqual(o.stock.m.get("webhooks").map((w) => w.quand), [t - 2, t - 1], "le webhook mêlé reste");
  assert.equal(o.stock.m.has("gel_webhook_0"), false);
  assert.ok(o.stock.m.has("gel_webhook_1"));
  // Au rejeu, le webhook mêlé passe avec l'en-tête qui dit au noyau de ne pas lire ses messages à elle ; les autres sans.
  await o.stock.delete("gel");
  o.c.running = true;
  const vus = [];
  const port = o.c.getTcpPort();
  o.c.getTcpPort = () => ({ fetch: async (u, opts = {}) => (vus.push(opts.headers ?? {}), port.fetch(u, opts)) });
  await o.a.rejouerWebhooks("jeton");
  assert.deepEqual(vus.map((h) => h["x-megga-effaces"] ?? null), [null, "+41790000001", null]);
  // Une personne effacée avant d'écrire (elle est revenue) : ses messages gardés après l'effacement se lisent.
  const w = { quand: Date.now() + 60_000, corps: corps("41790000001"), signature: "s" };
  assert.equal((await o.a.entetesDeRejeu(w, "jeton"))["x-megga-effaces"], undefined);
});

test("seconde relecture de la phase 3 : l'heure du registre, le gel d'une personne, la version 1, les alertes, la clé de l'export", async () => {
  // Une nouvelle demande d'effacement remplace l'heure de la première.
  const h = { t: 1_000 };
  const reg = new Registre(stockageMemoire(), { maintenant: () => h.t });
  await reg.inscrire("+41790000001");
  h.t = 9_000;
  assert.equal((await reg.inscrire("+41790000001")).nouvelle, false);
  assert.deepEqual((await reg.entrees()).map((e) => e.quand), [9_000]);
  // Un gel posé par une personne pendant une restauration n'est pas levé par sa fin, même écrit « restauration ».
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  await o.a.ctx.storage.setAlarm(null);
  await o.a.geler("restauration");
  assert.ok(o.alarme() <= Date.now(), "le gel repose l'alarme d'une restauration en cours");
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  await ecrire(o.a.recopie(), 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } });
  o.c.running = false;
  await o.a.alarm();
  assert.equal((await o.a.recopie().charger()).lignee, 2);
  assert.ok(await o.a.gel(), "le gel de la personne reste");
  // Une amorce d'avant la phase 3 (version 1) est refusée tant que le registre n'est pas vide.
  const p = cellule();
  await p.a.recopie().incarnation(undefined);
  const b = await p.a.recopie().nouveauBail("normal");
  assert.equal((await p.a.reserveEtat({ bail: b.bail, remettre: true, protocoles: [] })).v, 1);
  await p.a.registre().inscrire("+41790000001");
  assert.deepEqual(await p.a.reserveEtat({ bail: b.bail, remettre: true, protocoles: [] }), { ok: false, code: "version" });
  assert.equal((await p.a.reserveEtat({ bail: b.bail, protocoles: [1, 2] })).v, 2);
  // Le témoin lu avant un DeleteObjects de Litestream (sans annonce) n'est jamais refusé pour la version.
  assert.equal((await p.a.reserveEtat({ bail: b.bail })).ok, true);
  // La même alerte qui se répète ne se double pas.
  for (let i = 0; i < 5; i++) await p.a.noterAlerte("recopie_restauration", "la même");
  assert.deepEqual(p.stock.m.get("alertes").filter((a) => a.quoi === "recopie_restauration").map((a) => a.fois), [5]);
  // La clé publique part avec la demande d'export : l'enveloppe et le sceau suivent la même.
  const q = cellule();
  await q.a.recopie().activer();
  await q.a.exporter("quotidien");
  const demande = JSON.parse(q.journal.filter((j) => j[1] === "/interne/exporter").at(-1)[2]);
  assert.equal(demande.cle_publique, "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=");
});

test("relecture de la phase 3 : les alertes à acquitter restent, les SLI périmés ne lèvent rien, une cellule Neon ne s'active pas", async () => {
  const o = cellule();
  await o.a.noterAlerte("recopie_restauration", "à acquitter");
  for (let i = 0; i < 15; i++) await o.a.noterAlerte("transmission", `panne ${i}`);
  const alertes = o.stock.m.get("alertes");
  assert.equal(alertes.length, 10);
  assert.ok(alertes.some((a) => a.quoi === "recopie_restauration"), "jamais poussée dehors");
  // Une alerte de la base, puis un relevé qui échoue (des SLI de plus d'une heure) : elle n'est pas levée à tort.
  const p = cellule();
  await p.stock.put("base_sli", { octets: 1.5 * 1024 ** 3, disque_libre_octets: 3e9, quand: Date.now() });
  await p.stock.put("exports", { dernier: { quand: Date.now() } });
  await p.a.evaluerBase();
  await p.stock.put("base_sli", { octets: 1.5 * 1024 ** 3, disque_libre_octets: 3e9, quand: Date.now() - 2 * 3_600_000 });
  await p.a.evaluerBase();
  assert.ok(p.stock.m.get("alertes").some((a) => a.quoi === "base_taille" && !a.resolue));
  const q = cellule();
  await q.stock.put("secrets", { DATABASE_URL_NEON: "postgresql://garde" });
  await assert.rejects(q.a.activerOptionB(), /base Neon/);
});

test("relecture de la phase 3 : l'échange en version 1 pour une amorce d'avant ; le service de restauration l'exige en version 2", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  const b = await etat.nouveauBail("normal");
  assert.equal((await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [] })).v, 1, "sans annonce : version 1");
  assert.equal((await etat.pourReserve({ bail: b.bail, protocoles: [1, 2] })).v, 2);
  await ecrire(etat, 1);
  await etat.retirerBail();
  await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
  const r = await etat.nouveauBail("restauration");
  // Le témoin lu avant un DeleteObjects du Litestream du service ne fait pas échouer la restauration (troisième relecture).
  assert.equal((await etat.pourReserve({ bail: r.bail })).ok, true);
  assert.equal((await etat.charger()).restauration.rapport ?? null, null);
  assert.deepEqual(await etat.pourReserve({ bail: r.bail, remettre: true, protocoles: [] }), { ok: false, code: "version" });
  assert.equal((await etat.charger()).restauration.rapport.ok, false, "l'échec est rendu tout de suite, sans attendre le délai");
  await etat.retirerBail();
  assert.equal((await etat.terminerRestauration()).bascule, false);
});

test("troisième relecture : une personne au registre n'arrête jamais les suppressions de Litestream (compaction, rétention)", async () => {
  // Le vrai objet et la vraie réserve : DeleteObjects lit le témoin par reserveEtat, sans annonce de version.
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  const props = await o.a.recopie().props({ famille: "clients", identifiant: "exercices", juridiction: "eu", objet: "f".repeat(64) });
  const sha = (d) => createHash("sha256").update(d).digest("hex");
  const hexa = (n) => n.toString(16).padStart(16, "0");
  const cle = (i) => `1/0000/${hexa(i)}-${hexa(i)}.ltx`;
  const envoyer = (chemin, { methode = "GET", corps, entetes = {} } = {}) => {
    const h = new Headers({
      authorization: `AWS4-HMAC-SHA256 Credential=${props.secret}/20261128/auto/s3/aws4_request, SignedHeaders=host, Signature=00`,
      "x-amz-date": "20261128T000000Z",
      "x-amz-content-sha256": sha(corps ?? ""),
      ...entetes,
    });
    if (corps !== undefined) h.set("content-length", String(Buffer.byteLength(corps)));
    return servirReserve(new Request(`http://r2.megga.internal${chemin}`, { method: methode, headers: h, body: corps }), { props, r2: o.seau, objet: o.a });
  };
  const supprimer = (cles) => {
    const d = `<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${cles.map((k) => `<Object><Key>${k}</Key></Object>`).join("")}</Delete>`;
    const md5 = createHash("md5").update(d).digest("base64");
    return envoyer("/recopie?delete", { methode: "POST", corps: d, entetes: { "content-md5": md5, "x-amz-checksum-crc32": crc32Base64(Buffer.from(d)), "content-type": "application/xml" } });
  };
  for (let i = 1; i <= 3; i++) assert.equal((await envoyer(`/recopie/${cle(i)}?x-id=PutObject`, { methode: "PUT", corps: `l${i}` })).status, 200);
  assert.equal((await supprimer([cle(1)])).status, 200);
  await o.a.effacerPersonne("+41790000001");
  const r = await supprimer([cle(2)]);
  assert.equal(r.status, 200, await r.text());
  assert.ok(!(o.stock.m.get("alertes") ?? []).some((a) => a.quoi === "refus"), "aucune fausse alerte « image trop ancienne »");
});

test("troisième relecture : le rejeu des webhooks gardés n'écrase ni un webhook gardé pendant lui, ni un oubli", async () => {
  const o = cellule({ running: true });
  const de = (numero) => JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: numero, text: { body: "x" } }] } }] }] });
  await o.a.garderWebhook(de("41790000002"), "sig-a", Date.now());
  await o.a.garderWebhook(de("41790000003"), "sig-b", Date.now());
  let appels = 0;
  o.c.getTcpPort = () => ({
    fetch: async () => {
      appels++;
      if (appels === 1) {
        // Pendant le rejeu : un nouveau webhook arrive, et la personne du premier est effacée ; son rejeu échoue.
        await o.a.garderWebhook(de("41790000004"), "sig-c", Date.now());
        await o.a.oublierWebhooksDe("+41790000002");
        return new Response("non", { status: 500 });
      }
      return new Response("ok");
    },
  });
  await assert.rejects(o.a.rejouerWebhooks("jeton"), /1 webhook/);
  assert.deepEqual((o.stock.m.get("webhooks") ?? []).map((w) => w.signature), ["sig-c"]);
});

test("troisième relecture : une restauration ouverte pendant l'attente d'un démarrage normal n'est jamais écrasée", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  const b = await etat.nouveauBail("normal");
  await ecrire(etat, 1);
  // Une écriture de l'ancien titulaire encore en cours : le démarrage suivant l'attend.
  const d = await etat.debut({ bail: b.bail, operation: "put", niveau: 0, max: 2 });
  let fois = 0;
  etat.attendre = async (ms) => {
    h.t += ms;
    if (fois++ === 0) {
      // Pendant l'attente : une restauration s'ouvre (restaurer), puis l'écriture finit.
      await etat.ouvrirRestauration({ export: EXPORT, cle_donnees: CLE_DONNEES });
      await etat.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: 2 });
    }
  };
  await assert.rejects(etat.nouveauBail("normal"), /restauration/);
  assert.equal((await etat.charger()).bail, null, "aucun bail normal tiré pendant la restauration");
  await etat.nouveauBail("restauration");
  assert.equal((await etat.charger()).bail.service, "restauration");
});

test("troisième relecture : un quotidien en échec après un mensuel réussi est réessayé le jour même", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  const vrai = o.a.exporter.bind(o.a);
  let refus = true;
  o.a.exporter = async (genre, m) => {
    if (genre === "quotidien" && refus) throw new Error("quotidien en échec");
    return vrai(genre, m);
  };
  assert.equal(await o.a.exporterSiDu(Date.parse("2026-12-01T01:02:00Z")), null);
  assert.equal(o.stock.m.get("exports").echecs, 1);
  refus = false;
  assert.equal((await o.a.exporterSiDu(Date.parse("2026-12-01T01:40:00Z")))?.genre, "quotidien");
  const genres = o.journal.filter((j) => j[1] === "/interne/exporter").map((j) => JSON.parse(j[2]).genre);
  assert.deepEqual(genres, ["mensuel", "quotidien"], "le mensuel une seule fois");
  assert.equal(await o.a.exporterSiDu(Date.parse("2026-12-01T05:00:00Z")), null, "puis plus rien ce jour-là");
});

test("troisième relecture : un passage de la purge arrêté au plafond entre au journal", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  const r = o.a.recopie();
  await ecrire(r, 1);
  const e = await r.charger();
  const dossier = dossierDe({ famille: "clients", identifiant: "exercices", incarnation: e.incarnation });
  const cle = (n, i) => `${dossier}/${n}/0000/${String(i).padStart(16, "0")}-${String(i).padStart(16, "0")}.ltx`;
  for (let i = 1; i <= 5; i++) await o.seau.put(cle(1, i), "x");
  for (let i = 1; i <= 10_000; i++) await o.seau.put(cle(2, i), "x");
  const vieux = Date.now() - RETENTION_LIGNEE_MS - 1;
  Object.assign(e, { lignee: 3, temoins: { 1: 1, 2: 1, 3: 1 }, abandonnees: [{ lignee: 1, fermee: vieux }, { lignee: 2, fermee: vieux }] });
  e.bail.lignee = 3;
  await r.enregistrer();
  const p = await o.a.purgerLignees();
  assert.deepEqual(p.supprimees, [1]);
  const audit = o.stock.m.get("audit").filter((a) => a.action === "lignées supprimées");
  assert.equal(audit.length, 1);
  assert.match(audit[0].resultat, /^1, la 2 en partie/);
});

test("troisième relecture : les exercices, la fenêtre garantie, l'image du dernier démarrage, le journal, l'incarnation de l'annuaire", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  const env = (exercices) => ({
    ADMIN_TOKEN: "admin", EXPORTS_EU: o.a.env.EXPORTS_EU, CLIENT_EXERCICES: exercices,
    ANNUAIRE: { prepare: (sql) => ({ bind: () => ({ first: async () => (sql.includes("incarnation") ? { incarnation: "c".repeat(32) } : { id: "exercices", zone: "europe", config: "{}" }) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => o.a }) },
  });
  const appel = (chemin, corps, e = env("exercices"), methode = "POST") =>
    recevoir(new Request(`https://porte${chemin}`, { method: methode, headers: { authorization: "Bearer admin" }, body: corps === undefined ? undefined : JSON.stringify(corps) }), e);
  // La route des exercices ne sert que le client des exercices (CLIENT_EXERCICES vide : refusée partout).
  assert.equal((await appel("/admin/clients/exercices/base/exercice", { action: "panne" }, env(""))).status, 403);
  assert.equal((await appel("/admin/clients/exercices/base/exercice", { action: "panne" }, env("autre"))).status, 403);
  assert.equal((await appel("/admin/clients/exercices/base/exercice", { action: "autre" })).status, 409);
  const p = await appel("/admin/clients/exercices/base/exercice", { action: "panne" });
  assert.equal(p.status, 200);
  assert.ok(o.journal.some((j) => j[0] === "destroy"), "destroy(), sans arrêt doux");
  assert.equal((await o.a.recopie().charger()).bail, null);
  // La bascule interrompue : le prochain compte rendu est perdu (la réserve répond, l'objet n'apprend rien), une fois.
  assert.equal((await appel("/admin/clients/exercices/base/exercice", { action: "perdre_rapport" })).status, 200);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  o.c.running = false;
  await o.a.alarm();
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  assert.deepEqual(await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } }), { ok: true });
  assert.equal((await o.a.recopie().charger()).restauration.rapport ?? null, null, "le compte rendu est perdu");
  assert.equal(o.stock.m.get("exercice_perdre_rapport"), undefined, "une seule fois");
  // Un instant de plus de 7 jours est refusé avant tout gel.
  const q = cellule();
  await q.a.recopie().activer();
  await q.a.pret();
  await ecrire(q.a.recopie(), 1);
  await assert.rejects(q.a.restaurer({ quand: Date.now() - 170 * 3_600_000 }), /fenêtre/);
  assert.equal(await q.a.gel(), null);
  // L'image du dernier démarrage : les versions que son amorce a annoncées, dans GET …/base.
  const b = (await q.a.recopie().charger()).bail;
  await q.a.reserveEtat({ bail: b.id, remettre: true, protocoles: [1, 2] });
  assert.deepEqual((await q.a.base()).amorce.protocoles, [1, 2]);
  // Le journal : le gel, le dégel et l'acquittement y entrent.
  const r = cellule();
  const e = { ...env("exercices"), AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => r.a }) } };
  await appel("/admin/clients/exercices/base/geler", { raison: "essai" }, e);
  await appel("/admin/clients/exercices/base/degeler", undefined, e);
  await appel("/admin/clients/exercices/base/acquitter", undefined, e);
  assert.deepEqual((r.stock.m.get("audit") ?? []).map((a) => a.action), ["geler", "dégeler", "acquitter"]);
  // Les exports d'une cellule dont l'objet a perdu son état : l'incarnation de l'annuaire.
  const s = cellule();
  const dossier = dossierDe({ famille: "clients", identifiant: "exercices", incarnation: "c".repeat(32) });
  await s.a.env.EXPORTS_EU.put(`quotidien/${dossier}/20261128T020000Z-0123456789abcdef.export`, "MEGGA-SAUVEGARDE\n{}\n");
  const liste = await (await appel("/admin/clients/exercices/base/exports", undefined, { ...env("exercices"), EXPORTS_EU: s.a.env.EXPORTS_EU, AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => s.a }) } }, "GET")).json();
  assert.deepEqual(liste.exports.map((x) => x.cle), ["quotidien/20261128T020000Z-0123456789abcdef.export"]);
});

test("relecture des phases 1 à 3 : le registre d'effacements n'est remis qu'une fois par bail ; un second appel est refusé et alerté (I5)", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await o.a.registre().inscrire("+41790000001");
  const identite = { famille: "clients", identifiant: "exercices", juridiction: "eu", objet: "f".repeat(64) };
  const appel = (props) => servirReserve(new Request("http://r2.megga.internal/_effacements", { headers: { "x-megga-secret": props.secret } }), { props, r2: new R2Simule(), objet: o.a });
  const props = await o.a.recopie().props(identite);
  // L'amorce, au démarrage : le registre et sa clé.
  const premier = await appel(props);
  assert.equal(premier.status, 200);
  const { cle, entrees } = await premier.json();
  assert.match(cle, /^[0-9a-f]{64}$/);
  assert.equal(entrees.length, 1);
  assert.equal((await o.stock.get("recopie")).bail.registre_remis, true, "enregistré");
  // Ensuite, sous le même bail, plus personne : pas même avec le secret.
  const second = await appel(props);
  assert.equal(second.status, 403);
  const texte = await second.text();
  assert.match(texte, /MEGGA-REGISTRE-REMIS/);
  assert.ok(!texte.includes(cle));
  const alertes = () => (o.stock.m.get("alertes") ?? []).filter((a) => a.quoi === "recopie_effacements" && !a.resolue);
  assert.equal(alertes().length, 1);
  await o.a.resoudreAlertes();
  assert.equal(alertes().length, 1, "l'alerte reste jusqu'à son acquittement");
  // Un démarrage suivant (un bail neuf) le reçoit de nouveau, une fois. La remise est enregistrée avant la réponse :
  // un registre qui ne se lit pas n'ouvre pas un second appel.
  await o.a.recopie().nouveauBail("normal");
  const suivant = await o.a.recopie().props(identite);
  const tout = o.a.registre().tout;
  o.a.registre().tout = async () => {
    throw new Error("stockage");
  };
  assert.equal((await appel(suivant)).status, 503);
  o.a.registre().tout = tout;
  assert.equal((await appel(suivant)).status, 403);
  await o.a.recopie().nouveauBail("normal");
  assert.equal((await appel(await o.a.recopie().props(identite))).status, 200);
});

test("relecture des phases 1 à 3 : l'objet garde l'alerte d'un TXID refusé sous son nom, recopie_temoin, jusqu'à son acquittement (I4)", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  const { bail } = await o.a.recopie().charger();
  // Un saut au niveau 0, déjà refusé avant : son alerte portait un nom en double, qu'un /sante sain levait.
  assert.equal((await o.a.reserveDebut({ bail: bail.id, operation: "put", niveau: 0, max: 5000 })).code, "temoin");
  await o.a.resoudreAlertes();
  const alertes = (o.stock.m.get("alertes") ?? []).filter((a) => !a.resolue);
  assert.deepEqual(alertes.map((a) => a.quoi), ["recopie_temoin"]);
  // Un faux instantané : refusé de même.
  const d = await o.a.reserveDebut({ bail: bail.id, operation: "put", niveau: 9, max: 2 ** 50 });
  assert.deepEqual([d.ok, d.code], [false, "temoin"]);
});

// Les mineurs de la relecture des phases 1 à 3 : les gardes qu'aucun essai ne tenait, et leurs corrections.

test("la purge épargne chaque lignée tenue : la courante, sa source, celles du bail et d'une restauration en cours", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  const e = await etat.charger();
  // Sept lignées portées abandonnées, toutes sorties de la fenêtre ; six sont encore tenues par quelque chose. Une
  // migration restée dans l'état d'une cellule basculée avant le retrait de Neon ne tient plus rien.
  Object.assign(e, {
    lignee: 2, source: 1, bail: { id: "b", lignee: 3, source: 4 },
    restauration: { etape: "service", cible: 5, source: 6 }, migration: { etape: "basculee", lignee: 7 },
    abandonnees: [1, 2, 3, 4, 5, 6, 7].map((lignee) => ({ lignee, fermee: h.t - RETENTION_LIGNEE_MS - 1 })),
  });
  assert.deepEqual(await etat.ligneesASupprimer(), [7]);
  // La restauration finie : ses lignées ne sont plus tenues.
  e.restauration.etape = "echec";
  assert.deepEqual(await etat.ligneesASupprimer(), [5, 6, 7]);
  // Le bail retiré : les siennes non plus.
  e.bail = null;
  assert.deepEqual(await etat.ligneesASupprimer(), [3, 4, 5, 6, 7]);
});

test("un instant ne se cherche jamais dans une lignée dont les fichiers sont supprimés", async () => {
  const { etat, h } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.nouveauBail("normal");
  await ecrire(etat, 3);
  const quand = h.t + 1000;
  h.t += 60_000;
  // Une restauration bascule sur la lignée 2 : la 1, abandonnée, contient encore l'instant.
  await etat.ouvrirRestauration({ quand });
  const b = await etat.nouveauBail("restauration");
  const p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] });
  await ecrire(etat, 1);
  await etat.compteRenduRestauration({ bail: b.bail, secret: p.secret, compte_rendu: { ok: true, txid: 1 } });
  await etat.retirerBail();
  assert.equal((await etat.terminerRestauration()).bascule, true);
  h.t += 60_000;
  assert.equal(etat.ligneeA(quand), 1);
  // Ses fichiers supprimés (ici à la main, avant l'heure) : l'instant, encore dans la fenêtre, n'est plus dans aucune lignée.
  await etat.ligneeSupprimee(1);
  assert.throws(() => etat.ligneeA(quand), /aucune lignée ne contient cet instant/);
  await assert.rejects(etat.ouvrirRestauration({ quand }), /aucune lignée ne contient cet instant/);
});

test("l'heure du lancement du service « restauration » est celle de son démarrage, pas celle du début de l'alarme (relecture)", async () => {
  const o = cellule();
  const r = o.a.recopie();
  await r.activer();
  await o.a.pret();
  await ecrire(r, 1);
  // L'arrêt doux du service normal passe avant le lancement : 60 ms ici, jusqu'à trois minutes sur la plateforme.
  o.c.signal = async () => {
    await new Promise((f) => setTimeout(f, 60));
    o.c.running = false;
  };
  const demarrer = o.c.start;
  let depart = null;
  o.c.start = (options) => {
    depart = Date.now();
    demarrer(options);
  };
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  const debut = Date.now();
  await o.a.alarm();
  const lance = (await r.charger()).restauration.lance;
  assert.ok(depart - debut >= 50, "l'arrêt doux a pris son temps avant le lancement");
  assert.ok(lance >= depart, `lancé à ${depart}, noté à ${lance}`);
  // Le conteneur ne paraît pas encore allumé, et rien n'est rendu : 30 s moins 10 ms après le lancement, rien n'est conclu.
  o.c.running = false;
  await o.a.avancerRestauration(depart + 29_990);
  assert.equal((await r.charger()).restauration.etape, "service");
  // Passé les 30 s, l'arrêt se constate.
  await o.a.avancerRestauration(lance + 30_000);
  assert.equal((await r.charger()).restauration.etape, "echec");
});

test("un service de restauration qui tourne encore après deux heures, sans compte rendu, est arrêté : la restauration échoue, la cellule reste gelée", async () => {
  const o = cellule();
  const r = o.a.recopie();
  await r.activer();
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  const lance = (await r.charger()).restauration.lance;
  // Il tourne, sans compte rendu : suivi sans rien conclure jusqu'au délai.
  await o.a.avancerRestauration(lance + RESTAURATION_MAX_MS - 1000);
  assert.deepEqual([o.c.running, (await r.charger()).restauration.etape], [true, "service"]);
  await o.a.avancerRestauration(lance + RESTAURATION_MAX_MS);
  const e = await r.charger();
  assert.equal(o.c.running, false, "arrêté");
  assert.deepEqual([e.restauration.etape, e.lignee], ["echec", 1]);
  assert.match(e.restauration.raison, /aucun compte rendu/);
  assert.ok(await o.a.gel(), "la cellule reste gelée : une personne décide");
});

test("le bail du service de restauration est retiré avant la bascule : relancé par la plateforme, il n'écrit pas dans la lignée devenue la courante", async () => {
  const o = cellule();
  const r = o.a.recopie();
  await r.activer();
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].exports;
  await ecrire(r, 1);
  await o.a.reserveRestauration({ bail: props.bail, secret: props.secret, compte_rendu: { ok: true, txid: 1 } });
  o.c.running = false;
  await o.a.alarm();
  assert.equal((await r.charger()).lignee, props.lignee, "basculée sur la lignée du service");
  // Un conteneur relancé garde son interception, donc ce bail : la réserve le refuse.
  assert.deepEqual(await o.a.reserveBail({ bail: props.bail }), { valide: false });
  assert.equal((await o.a.reserveDebut({ bail: props.bail, operation: "put", niveau: 0, max: 2 })).code, "bail");
});

test("l'entrée des exports n'ouvre qu'un export du genre que l'objet a demandé, un seul par demande (relecture)", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T01:02:00Z") });
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  const props = await o.a.recopie().props({ famille: "clients", identifiant: "exercices", juridiction: "eu", objet: "f".repeat(64) });
  const seau = o.a.env.EXPORTS_EU;
  const genres = () => [...seau.objets.keys()].map((k) => k.split("/")[0]);
  // Ce que le conteneur envoie à l'entrée des exports : un export simple, ou l'ouverture d'un envoi en plusieurs parties.
  const exporter = (genre) => {
    const corps = "export chiffré";
    const entetes = { "content-length": String(Buffer.byteLength(corps)), "x-megga-sha256": createHash("sha256").update(corps).digest("hex") };
    return servirExports(new Request(`http://exports.megga.internal/${genre}`, { method: "PUT", body: corps, headers: entetes }), { props, r2: seau, objet: o.a });
  };
  const ouvrir = (genre) => servirExports(new Request(`http://exports.megga.internal/${genre}/envois`, { method: "POST" }), { props, r2: seau, objet: o.a });
  // Sans demande de l'objet : rien, ni mensuel (gardé un an sous verrou), ni quotidien.
  const refus = await exporter("mensuel");
  assert.equal(refus.status, 403);
  assert.deepEqual(await refus.json(), { erreur: "genre d'export non demandé" });
  assert.equal((await exporter("quotidien")).status, 403);
  assert.equal((await ouvrir("mensuel")).status, 403);
  assert.deepEqual([seau.objets.size, seau.envois.size], [0, 0]);
  // L'objet demande un quotidien. Le conteneur tente d'abord un mensuel, envoie son quotidien, puis un second quotidien.
  const port = o.c.getTcpPort();
  let noyau = async (genre) => {
    const statuts = [(await exporter(genre === "quotidien" ? "mensuel" : "quotidien")).status];
    const r = await exporter(genre);
    statuts.push(r.status, (await exporter(genre)).status);
    return Response.json({ ...(await r.json()), statuts });
  };
  const vus = [];
  o.c.getTcpPort = () => ({
    fetch: async (u, options = {}) => {
      if (new URL(u).pathname !== "/interne/exporter") return port.fetch(u, options);
      const r = await noyau(JSON.parse(options.body).genre);
      const d = await r.clone().json().catch(() => ({}));
      if (d.statuts) vus.push(d.statuts);
      return r;
    },
  });
  const dernier = await o.a.exporter("quotidien");
  assert.deepEqual(vus, [[403, 201, 403]]);
  assert.match(dernier.cle, /^quotidien\//);
  assert.deepEqual(genres(), ["quotidien"]);
  // Un conteneur qui répond sans avoir rien envoyé : sa demande est finie, elle ne sert plus après coup.
  noyau = async () => Response.json({ erreur: "export en échec" }, { status: 503 });
  await assert.rejects(o.a.exporter("mensuel"), /export mensuel refusé/);
  assert.equal((await exporter("mensuel")).status, 403);
  // Un export plus long que l'attente de la porte (aucune réponse) s'envoie quand même, une fois ; en plusieurs parties ici.
  noyau = async () => {
    throw new Error("délai dépassé");
  };
  await assert.rejects(o.a.exporter("mensuel"), /délai dépassé/);
  assert.equal((await ouvrir("mensuel")).status, 201);
  assert.equal((await ouvrir("mensuel")).status, 403);
  // Une heure après une demande restée sans réponse, elle ne vaut plus.
  await assert.rejects(o.a.exporter("mensuel"), /délai dépassé/);
  t.mock.timers.tick(3_600_000);
  assert.equal((await exporter("mensuel")).status, 403);
  assert.deepEqual(genres(), ["quotidien"]);
});

test("un arrêt doux du gel encore dans son attente finit avant le lancement du service « restauration », qu'il ne détruit pas (relecture de la phase 4, I3)", async () => {
  const vraie = Date.now;
  let decalage = 0;
  Date.now = () => vraie() + decalage;
  globalThis.scheduler = { wait: async (ms) => { decalage += ms; await new Promise((r) => setTimeout(r, 1)); } };
  try {
    const o = cellule();
    await o.a.recopie().activer();
    await o.a.pret();
    await ecrire(o.a.recopie(), 1);
    let arreter;
    o.c.signal = async (n) => { o.journal.push(["signal", n]); arreter = () => (o.c.running = false); };
    const gel = o.a.geler("enquête"); // dans la boucle d'attente de l'arrêt doux
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(arreter, "SIGTERM envoyé");
    arreter();
    o.c.signal = async (n) => (o.journal.push(["signal", n]), (o.c.running = false));
    await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
    await o.a.alarm();
    const g = await gel;
    assert.equal(g.arret.doux, true);
    assert.equal(o.journal.some((j) => j[0] === "destroy"), false, "rien n'est détruit");
    assert.equal(o.c.running, true, "le service « restauration » tourne");
    assert.equal((await o.a.recopie().charger()).bail?.service, "restauration", "son bail n'est pas retiré par l'arrêt du gel");
  } finally {
    Date.now = vraie;
    delete globalThis.scheduler;
  }
});

test("un gel encore en attente d'un démarrage n'arrête pas le service « restauration » lancé entre-temps (relecture des corrections de la phase 4)", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.arreterEnDouceur("essai");
  // Un démarrage du service normal : le conteneur lancé, la sonde de santé qui attend.
  let lacher;
  const sonde = new Promise((r) => (lacher = r));
  const demarrer = o.a.demarrer;
  o.a.demarrer = async () => {
    await demarrer();
    await sonde;
  };
  const demarrage = o.a.pret().catch((e) => e);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(o.c.running, true, "le service normal démarre");
  const gel = o.a.geler("enquête");
  await new Promise((r) => setTimeout(r, 0));
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm(); // arrête le service normal, lance le service « restauration »
  assert.equal(o.c.running, true);
  lacher();
  const g = await gel;
  await demarrage;
  assert.deepEqual([g.arret, g.restauration], [null, true]);
  assert.equal(o.c.running, true, "le service « restauration » tourne encore");
  assert.equal((await o.a.recopie().charger()).bail?.service, "restauration");
});

test("un lancement raté du service « restauration » ne laisse rien allumé, et son bail ne sert plus (relecture de la phase 4)", async () => {
  const o = cellule();
  await o.a.recopie().activer();
  await o.a.pret();
  await ecrire(o.a.recopie(), 1);
  await o.a.arreterEnDouceur("essai");
  o.c.interceptOutboundHttp = async () => {
    throw new Error("panne passagère de la plateforme");
  };
  await o.a.restaurer({ export: EXPORT, cle_donnees: CLE_DONNEES });
  await o.a.alarm();
  const e = await o.a.recopie().charger();
  assert.deepEqual([e.restauration.etape, o.c.running, e.bail], ["echec", false, null]);
});
