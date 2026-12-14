// La migration d'une cellule de Neon vers l'option B, et son retour arrière (docs/base-cloudflare/README.md, 6.2 ; phase 4) :
// l'état de la recopie (src/recopie.js), la réserve (/_migration, un bail en lecture seule), l'objet qui mène le service
// « migration » à l'alarme (src/agent.js) et ses routes (src/index.js).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";
import { recevoir } from "../src/index.js";
import { CLE_EMPREINTES, EtatRecopie, MIGRATION_MAX_MS } from "../src/recopie.js";
import { servirReserve } from "../src/reserve.js";
import { R2Simule } from "./outils/r2.js";

const NEON = "postgresql://role:secret@ep-essai.eu-central-1.aws.neon.tech/essai";
const EMP = { megga_fil: { lignes: 3, sha256: "a".repeat(64) }, agno_sessions: { lignes: 1, sha256: "b".repeat(64) } };
const EMP_APRES = { megga_fil: { lignes: 2, sha256: "c".repeat(64) }, agno_sessions: { lignes: 1, sha256: "b".repeat(64) } };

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
  const stock = stockageMemoire();
  const etat = new EtatRecopie(stock, { maintenant: () => h.t, attendre: async (ms) => void (h.t += ms), alerter: async (q, m) => alertes.push([q, m]) });
  return { etat, h, alertes, stock };
}

async function ecrire(etat, txid) {
  const e = await etat.charger();
  const d = await etat.debut({ bail: e.bail.id, operation: "put", niveau: 0, max: txid });
  assert.equal(d.ok, true, JSON.stringify(d));
  await etat.fin({ ticket: d.ticket, succes: true, operation: "put", niveau: 0, max: txid });
}

const copieReussie = (txid) => ({ ok: true, etape: "copie", txid, lignes: 4, tables: 2, neon: EMP, attendu: EMP_APRES, touchees: ["megga_fil"], effacees: 1, ecarts: [], comparees: 4, duree_s: 1.5 });
const verificationReussie = () => ({ ok: true, etape: "verification", lignes: 3, tables: 2, ecarts: [], comparees: 1, duree_s: 1.1 });

test("l'état de la migration : une lignée neuve pour la copie, le bail du service, la vérification, la bascule", async () => {
  const { etat, h, stock } = etatRecopie();
  await assert.rejects(etat.ouvrirMigration({ proprietaire: "essai" }), /incarnation absente/);
  await etat.incarnation(undefined);
  const o = await etat.ouvrirMigration({ proprietaire: "essai" });
  assert.equal(o.lignee, 1, "la lignée 1, jamais écrite");
  await assert.rejects(etat.ouvrirMigration({ proprietaire: "essai" }), /déjà en cours/);
  // Aucun autre service ne prend de bail pendant la migration.
  await assert.rejects(etat.nouveauBail("normal"), /migration est en cours/);
  await assert.rejects(etat.nouveauBail("restauration"), /aucune restauration/);
  const b = await etat.nouveauBail("migration");
  assert.deepEqual([b.lignee, b.source], [1, null]);
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  assert.deepEqual([props.service, props.lecture], ["migration", false], "la copie écrit sa lignée");
  // /_etat : l'étape et le propriétaire ; une amorce qui ne sait pas servir la migration est refusée, avec la raison.
  const p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
  assert.deepEqual(p.migration, { id: (await etat.charger()).migration.id, etape: "copie", proprietaire: "essai" });
  // Le compte rendu : le secret, la bonne étape et une forme valide exigés.
  assert.deepEqual(await etat.compteRenduMigration({ bail: b.bail, secret: "faux", compte_rendu: copieReussie(1) }), { ok: false, code: "secret" });
  assert.deepEqual(await etat.compteRenduMigration({ bail: b.bail, secret: props.secret, compte_rendu: { ...copieReussie(1), etape: "verification" } }), { ok: false, code: "etape" });
  assert.deepEqual(await etat.compteRenduMigration({ bail: b.bail, secret: props.secret, compte_rendu: { ...copieReussie(1), neon: { "../x": {} } } }), { ok: false, code: "forme" });
  assert.deepEqual(await etat.compteRenduMigration({ bail: b.bail, secret: props.secret, compte_rendu: { ...copieReussie(1), ecarts: ["drop table"] } }), { ok: false, code: "forme" });
  await ecrire(etat, 1);
  await ecrire(etat, 2);
  assert.deepEqual(await etat.compteRenduMigration({ bail: b.bail, secret: props.secret, compte_rendu: copieReussie(2) }), { ok: true });
  assert.equal(stock.m.get(CLE_EMPREINTES).neon.megga_fil.lignes, 3, "les empreintes à part");
  assert.ok(!JSON.stringify(await etat.resume()).includes("a".repeat(64)), "l'administration ne voit jamais une empreinte");
  await etat.retirerBail();
  assert.deepEqual(await etat.terminerMigration(), { suite: "verification" });
  // La vérification : un bail en lecture seule ; les empreintes remises une fois, avec le secret.
  const v = await etat.nouveauBail("migration");
  const pv = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  assert.deepEqual([pv.lignee, pv.lecture], [1, true]);
  const ev = await etat.pourReserve({ bail: v.bail, remettre: true, protocoles: [1, 2, 3] });
  assert.equal(ev.migration.etape, "verification");
  assert.deepEqual([ev.migration.neon, ev.migration.attendu, ev.migration.touchees], [EMP, EMP_APRES, ["megga_fil"]]);
  assert.equal((await etat.pourReserve({ bail: v.bail, remettre: true, protocoles: [1, 2, 3] })).migration.neon, undefined, "une seule fois");
  await etat.compteRenduMigration({ bail: v.bail, secret: pv.secret, compte_rendu: verificationReussie() });
  await etat.retirerBail();
  h.t += 1000;
  const fin = await etat.terminerMigration();
  assert.deepEqual(fin, { bascule: true, lignee: 1 });
  const e = await etat.charger();
  assert.equal(e.active, true);
  assert.equal(e.lignees[1].ouverte, h.t, "la lignée de la copie est la courante depuis la bascule");
  assert.equal(stock.m.get(CLE_EMPREINTES), undefined, "les empreintes oubliées après la bascule");
  // Le service normal reprend la main, sur la lignée de la copie.
  assert.equal((await etat.nouveauBail("normal")).lignee, 1);
});

test("une copie en échec, sans compte rendu ou au témoin trop bas : la lignée abandonnée, une neuve pour la suivante", async () => {
  for (const cas of ["sans", "echec", "temoin", "ecarts"]) {
    const { etat } = etatRecopie();
    await etat.incarnation(undefined);
    await etat.ouvrirMigration({ proprietaire: "essai" });
    const b = await etat.nouveauBail("migration");
    const p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
    await ecrire(etat, 1);
    if (cas === "echec") await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: { ok: false, etape: "copie", raison: "le rôle Neon peut encore écrire" } });
    if (cas === "temoin") await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: copieReussie(5) });
    if (cas === "ecarts") await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: { ...copieReussie(1), ecarts: ["megga_fil"] } });
    await etat.retirerBail();
    const fin = await etat.terminerMigration();
    assert.ok(fin.raison, cas);
    const e = await etat.charger();
    assert.deepEqual([e.migration.etape, e.migration.echouee_a, e.active], ["echec", "copie", false], cas);
    assert.deepEqual(e.abandonnees.map((a) => a.lignee), [1], cas);
    assert.equal(e.lignee, 2, "une lignée neuve attend la prochaine copie");
    // La copie suivante écrit la 2 (jamais une lignée déjà écrite).
    e.migration.historise = true;
    assert.equal((await etat.ouvrirMigration({ proprietaire: "essai" })).lignee, 2);
  }
});

test("une vérification avec un écart, ou sans compte rendu : rien ne bascule, la cellule reste sur Neon", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.ouvrirMigration({ proprietaire: "essai" });
  let b = await etat.nouveauBail("migration");
  let p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
  await ecrire(etat, 1);
  await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: copieReussie(1) });
  await etat.retirerBail();
  await etat.terminerMigration();
  b = await etat.nouveauBail("migration");
  p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
  await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: { ...verificationReussie(), ecarts: ["agno_sessions"] } });
  await etat.retirerBail();
  const fin = await etat.terminerMigration();
  assert.match(fin.raison, /écarts dans 1 table/);
  const e = await etat.charger();
  assert.deepEqual([e.active, e.migration.etape, e.migration.echouee_a, e.lignee], [false, "echec", "verification", 2]);
  // Sans compte rendu de la vérification : de même.
  e.migration.historise = true;
  await etat.ouvrirMigration({ proprietaire: "essai" });
  b = await etat.nouveauBail("migration");
  p = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
  await ecrire(etat, 1);
  await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: copieReussie(1) });
  await etat.retirerBail();
  await etat.terminerMigration();
  await etat.nouveauBail("migration");
  await etat.retirerBail();
  assert.match((await etat.terminerMigration()).raison, /aucun compte rendu/);
  assert.equal((await etat.charger()).active, false);
});

test("le retour arrière : la lignée courante lue sans écrire, la cellule sur Neon après ; en échec, elle reste sur l'option B", async () => {
  for (const reussi of [false, true]) {
    const { etat } = etatRecopie();
    await etat.incarnation(undefined);
    await assert.rejects(etat.ouvrirRetour({ proprietaire: "essai" }), /pas sur l'option B/);
    await etat.activer(true);
    await etat.nouveauBail("normal");
    await assert.rejects(etat.ouvrirRetour({ proprietaire: "essai" }), /pas complète/);
    await ecrire(etat, 1);
    await ecrire(etat, 2);
    await etat.retirerBail();
    const o = await etat.ouvrirRetour({ proprietaire: "essai" });
    assert.equal(o.lignee, 1);
    const b = await etat.nouveauBail("migration");
    const p = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
    assert.deepEqual([p.lignee, p.lecture], [1, true], "le retour ne fait que lire la recopie");
    const s = await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
    assert.deepEqual([s.temoin, s.migration.etape], [2, "retour"]);
    await etat.compteRenduMigration({ bail: b.bail, secret: p.secret, compte_rendu: reussi ? { ok: true, etape: "retour", lignes: 9, tables: 2, ecarts: [], comparees: 9 } : { ok: false, etape: "retour", raison: "le rôle Neon ne peut pas encore écrire" } });
    await etat.retirerBail();
    const fin = await etat.terminerMigration();
    const e = await etat.charger();
    if (reussi) {
      assert.deepEqual(fin, { retour: true, lignee: 1 });
      assert.deepEqual([e.active, e.migration.etape, e.lignee], [false, "revenue", 2]);
      assert.deepEqual(e.abandonnees.map((a) => a.lignee), [1], "la lignée de l'option B, gardée le temps de la fenêtre puis supprimée");
    } else {
      assert.deepEqual([e.active, e.migration.etape, e.migration.echouee_a, e.lignee], [true, "echec", "retour", 1]);
      assert.deepEqual(e.abandonnees, [], "la lignée courante entière");
      assert.equal((await etat.nouveauBail("normal")).lignee, 1, "le service normal repart sur l'option B");
    }
  }
});

test("une amorce qui ne sait pas servir la migration (une image d'avant) : refusée tout de suite, l'étape en échec", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.ouvrirMigration({ proprietaire: "essai" });
  const b = await etat.nouveauBail("migration");
  assert.deepEqual(await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2] }), { ok: false, code: "version" });
  await etat.retirerBail();
  const fin = await etat.terminerMigration();
  assert.match(fin.raison, /image trop ancienne/);
});

test("la réserve : /_migration au seul détenteur du secret ; un bail en lecture seule ne peut rien écrire", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.activer(true);
  await etat.nouveauBail("normal");
  await ecrire(etat, 1);
  await etat.retirerBail();
  await etat.ouvrirRetour({ proprietaire: "essai" });
  await etat.nouveauBail("migration");
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  const r2 = new R2Simule();
  const objet = {
    reserveEtat: (a) => etat.pourReserve(a), reserveBail: (a) => etat.bail(a), reserveDebut: (a) => etat.debut(a), reserveFin: (a) => etat.fin(a),
    reserveMigration: (a) => etat.compteRenduMigration(a), reserveRestauration: () => ({ ok: false, code: "bail" }),
  };
  const sha = (d) => createHash("sha256").update(d).digest("hex");
  const s3 = (chemin, methode = "GET", corps) => {
    const h = new Headers({ authorization: `AWS4-HMAC-SHA256 Credential=${props.secret}/20261128/auto/s3/aws4_request, SignedHeaders=host, Signature=00`,
      "x-amz-date": "20261128T000000Z", "x-amz-content-sha256": sha(corps ?? "") });
    if (corps !== undefined) h.set("content-length", String(Buffer.byteLength(corps)));
    return servirReserve(new Request(`http://r2.megga.internal${chemin}`, { method: methode, headers: h, body: corps }), { props, r2, objet });
  };
  const cle = `1/0000/${(2).toString(16).padStart(16, "0")}-${(2).toString(16).padStart(16, "0")}.ltx`;
  const ecriture = await s3(`/recopie/${cle}?x-id=PutObject`, "PUT", "ltx");
  assert.equal(ecriture.status, 403);
  assert.match(await ecriture.text(), /MEGGA-LECTURE/);
  assert.equal((await s3(`/recopie/?delete`, "POST", "<Delete></Delete>")).status, 403);
  // Les envois en plusieurs parties aussi : au retour, ce bail porte sur la lignée vivante de la cellule (relecture de la
  // phase 4, I4 ; la réserve est la seule garde, debut() ne regarde pas la lecture seule).
  const id = encodeURIComponent(`envoi~${"a".repeat(32)}`);
  for (const [chemin, methode, corps] of [[`/recopie/${cle}?uploads`, "POST", ""], [`/recopie/${cle}?partNumber=1&uploadId=${id}&x-id=UploadPart`, "PUT", "ltx"],
    [`/recopie/${cle}?uploadId=${id}`, "POST", "<CompleteMultipartUpload></CompleteMultipartUpload>"], [`/recopie/${cle}?uploadId=${id}&x-id=AbortMultipartUpload`, "DELETE", undefined]]) {
    const r = await s3(chemin, methode, corps);
    assert.equal(r.status, 403, `${methode} ${chemin}`);
    assert.match(await r.text(), /MEGGA-LECTURE/, `${methode} ${chemin}`);
  }
  assert.equal((await s3(`/recopie/?list-type=2&prefix=1/`)).status, 200, "la lecture reste permise");
  const appel = (corps, secret = props.secret) => {
    const h = new Headers({ "content-length": String(Buffer.byteLength(corps)) });
    if (secret) h.set("x-megga-secret", secret);
    return servirReserve(new Request("http://r2.megga.internal/_migration", { method: "POST", headers: h, body: corps }), { props, r2, objet });
  };
  assert.equal((await appel('{"ok":true,"etape":"retour","ecarts":[]}', null)).status, 403);
  assert.equal((await appel('{"ok":true,"etape":"retour","ecarts":"x"}')).status, 400);
  assert.equal((await appel("x".repeat(70 * 1024))).status, 400, "un compte rendu borné");
  assert.equal((await appel('{"ok":true,"etape":"retour","ecarts":[],"lignes":3}')).status, 200);
  assert.equal((await etat.charger()).migration.rapport.lignes, 3);
});

// L'objet d'un client, avec un faux conteneur (comme test/restauration.test.js).
function cellule({ secrets = { DATABASE_URL: NEON }, env = {} } = {}) {
  const journal = [];
  const stock = stockageMemoire();
  if (secrets) stock.m.set("secrets", secrets);
  let alarme = null;
  const c = {
    running: false,
    start: (o) => (journal.push(["start", o]), (c.running = true)),
    signal: async (n) => (journal.push(["signal", n]), (c.running = false)),
    destroy: async () => (journal.push(["destroy"]), (c.running = false)),
    interceptOutboundHttp: async (hote, cible) => journal.push(["interception", hote, cible]),
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u, o = {}) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        journal.push(["conteneur", chemin, o.body ?? null]);
        if (chemin === "/interne/exporter") {
          const { genre } = JSON.parse(o.body);
          return Response.json({ cle: `${genre}/20261128T020000Z-0123456789abcdef.export`, octets: 1234, lignes: 56, duree_s: 0.5 });
        }
        if (chemin === "/interne/rappels") return Response.json({ prochain: null });
        if (chemin === "/sante" && c.sante) return c.sante();
        if (chemin === "/sante" && c.santeRefus) return Response.json({ ok: false, etat: "refus", raison: c.santeRefus }, { status: 503 });
        return Response.json({ ok: true });
      },
    }),
  };
  const ctx = {
    id: { name: "canari", toString: () => "f".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => alarme, setAlarm: async (t) => void (alarme = t) },
    container: c,
    exports: { Reserve: ({ props }) => ({ reserve: props }), Exports: ({ props }) => ({ exports: props }) },
  };
  // Un annuaire qui garde l'incarnation inscrite (migrations/0005_incarnation.sql).
  const ligne = { id: "canari", zone: "europe", config: '{"id":"canari"}', incarnation: null };
  const annuaire = {
    prepare: (sql) => ({
      bind: (...v) => ({
        first: async () => ({ ...ligne }),
        run: async () => {
          if (sql.startsWith("UPDATE clients SET incarnation")) ligne.incarnation = v[0];
          return { meta: { changes: 1 } };
        },
      }),
    }),
  };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", RECOPIES_EU: new R2Simule(), EXPORTS_EU: new R2Simule(), SAUVEGARDES_CLE_PUBLIQUE: "gY2BCLNBmrr7VZaNi66Muf+Wdu0K9vnNeDfjCkd+7nc=", ANNUAIRE: annuaire, ...env });
  // Le démarrage normal, sans la sonde de santé : l'environnement qu'il remettrait au conteneur.
  a.demarrer = async () => {
    if (await a.gel()) throw new Error("cellule gelée");
    if (!c.running) {
      const env = await a.environnement();
      if (await a.recopie().active()) await a.demarrerRecopie(c, env);
      else c.start({ env });
    }
  };
  a.environnement = async () => ({ ...((await stock.get("secrets")) ?? {}), INTERNE_TOKEN: "interne" });
  return { a, c, journal, stock, alarme: () => alarme };
}

/** Le service « migration » lancé par la dernière alarme : ses props et son environnement. */
function dernierService(o) {
  const [, depart] = o.journal.filter((j) => j[0] === "start").at(-1);
  const props = o.journal.filter((j) => j[0] === "interception").at(-1)[2].reserve;
  return { env: depart.env, props };
}

async function servirEtape(o, compte_rendu, { txid = null } = {}) {
  const { props } = dernierService(o);
  const r = o.a.recopie();
  await r.pourReserve({ bail: props.bail, remettre: true, protocoles: [1, 2, 3] });
  if (txid) for (let t = 1; t <= txid; t++) await ecrire(r, t);
  assert.deepEqual(await o.a.reserveMigration({ bail: props.bail, secret: props.secret, compte_rendu }), { ok: true });
  o.c.running = false;
}

test("l'objet migre une cellule : gel d'abord, copie, vérification, bascule ; l'adresse Neon gardée à part ; le gel levé par une personne", async () => {
  const o = cellule();
  await assert.rejects(o.a.migrer(), /geler d'abord/);
  await o.a.pret(); // la cellule tourne sur Neon
  assert.equal(o.journal.at(-1)[1].env.DATABASE_URL, NEON);
  await o.a.geler("migration du canari");
  assert.equal(o.c.running, false, "l'arrêt doux");
  const m = await o.a.migrer();
  assert.deepEqual([m.lignee, m.etape], [1, "copie"]);
  await assert.rejects(o.a.degeler(), /migration est en cours/);
  // Un webhook pendant la migration : gardé.
  await o.a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: '{"entry":[]}', headers: { "x-hub-signature-256": "s" } }));
  // La copie : un conteneur avec la réserve et l'adresse Neon, sans aucun secret de MEGGA ni l'entrée des exports.
  await o.a.alarm();
  let s = dernierService(o);
  assert.deepEqual(s.env, { MEGGA_RECOPIE: "1", DATABASE_URL: "sqlite:////data/base.db", DATABASE_URL_NEON: NEON });
  assert.deepEqual([s.props.service, s.props.lignee, s.props.lecture], ["migration", 1, false]);
  assert.ok(!o.journal.some((j) => j[0] === "interception" && j[1] === "exports.megga.internal"));
  await o.a.alarm(); // le service tourne : l'alarme le suit
  await servirEtape(o, copieReussie(1), { txid: 1 });
  await o.a.alarm(); // la copie conclue
  assert.equal((await o.a.recopie().charger()).migration.etape, "verification");
  await o.a.alarm(); // la vérification lancée
  s = dernierService(o);
  assert.deepEqual([s.props.lignee, s.props.lecture, s.env.DATABASE_URL_NEON], [1, true, NEON]);
  await servirEtape(o, verificationReussie());
  await o.a.alarm();
  const base = await o.a.base();
  assert.equal(base.recopie.active, true);
  assert.equal(base.recopie.migration.etape, "basculee");
  assert.deepEqual(o.stock.m.get("secrets"), { DATABASE_URL_NEON: NEON }, "l'adresse Neon gardée à part, jamais remise au service normal");
  assert.ok(base.gel, "la cellule reste gelée : une personne lit le compte rendu, puis lève le gel");
  assert.equal(base.migrations.at(-1).ok, true);
  assert.equal(base.migrations.at(-1).copie.touchees[0], "megga_fil");
  assert.ok(!JSON.stringify(base).includes("a".repeat(64)), "aucune empreinte dans GET …/base");
  assert.deepEqual([base.surveillance.a_venir, base.surveillance.en_cours], [true, false], "la surveillance commence au dégel");
  // Le dégel : le service normal sur la base locale, sans l'adresse Neon ; le webhook gardé rejoué.
  await o.a.degeler();
  const surveillance = (await o.a.base()).surveillance;
  assert.deepEqual([surveillance.a_venir, surveillance.en_cours], [false, true]);
  await o.a.alarm();
  const normal = o.journal.filter((j) => j[0] === "start").at(-1)[1].env;
  assert.equal(normal.DATABASE_URL, "sqlite:////data/base.db");
  assert.equal(normal.DATABASE_URL_NEON, undefined);
  assert.ok(o.journal.some((j) => j[0] === "conteneur" && j[1] === "/whatsapp"), "le webhook gardé pendant la migration est rejoué");
  // La surveillance : un export juste après la bascule (et le mensuel du mois), puis chaque heure.
  const exports = o.journal.filter((j) => j[0] === "conteneur" && j[1] === "/interne/exporter").map((j) => JSON.parse(j[2]).genre);
  assert.deepEqual(exports, ["mensuel", "quotidien"]);
  const dernier = o.stock.m.get("exports").dernier.quand;
  assert.equal(await o.a.exporterSiDu(dernier + 30 * 60_000), null, "pas avant une heure");
  assert.equal((await o.a.exporterSiDu(dernier + 61 * 60_000)).genre, "quotidien");
  assert.ok(base.audit.some((x) => x.action === "migrer"));
});

test("le retour arrière d'une cellule basculée : gel, service, la cellule sur Neon, son adresse remise", async () => {
  const o = cellule({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await assert.rejects(o.a.revenir(), /geler d'abord/);
  await o.a.geler("incident pendant la surveillance");
  const ret = await o.a.revenir();
  assert.equal(ret.etape, "retour");
  await o.a.alarm();
  const s = dernierService(o);
  assert.deepEqual([s.props.service, s.props.lecture, s.env.DATABASE_URL_NEON], ["migration", true, NEON]);
  await servirEtape(o, { ok: true, etape: "retour", lignes: 9, tables: 2, ecarts: [], comparees: 9 });
  await o.a.alarm();
  const base = await o.a.base();
  assert.deepEqual([base.recopie.active, base.recopie.migration.etape], [false, "revenue"]);
  assert.deepEqual(o.stock.m.get("secrets"), { DATABASE_URL: NEON }, "l'adresse Neon remise");
  await o.a.degeler();
  await o.a.alarm();
  assert.equal(o.journal.filter((j) => j[0] === "start").at(-1)[1].env.DATABASE_URL, NEON, "le service normal repart sur Neon");
});

test("une migration en échec : la cellule reste gelée sur Neon, avec une alerte à acquitter ; dégelée, elle repart sur Neon", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  await servirEtape(o, { ok: false, etape: "copie", raison: "le rôle Neon peut encore écrire dans 17 table(s)" });
  await o.a.alarm();
  const base = await o.a.base();
  assert.deepEqual([base.recopie.active, base.recopie.migration.etape], [false, "echec"]);
  assert.ok(o.stock.m.get("alertes").some((x) => x.quoi === "recopie_migration" && !x.resolue));
  assert.deepEqual(o.stock.m.get("secrets"), { DATABASE_URL: NEON }, "rien n'a changé dans les secrets");
  await o.a.degeler();
  await o.a.alarm();
  assert.equal(o.journal.filter((j) => j[0] === "start").at(-1)[1].env.DATABASE_URL, NEON);
  // La suivante : sur une lignée neuve.
  await o.a.geler("migration, second essai");
  assert.equal((await o.a.migrer()).lignee, 2);
});

test("un service de migration muet (une image sans amorce) est arrêté après quelques minutes, pas après deux heures", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + 60_000);
  assert.equal((await o.a.recopie().charger()).migration.etape, "copie", "il démarre encore");
  await o.a.avancerMigration(lance + 7 * 60_000);
  const m = (await o.a.recopie().charger()).migration;
  assert.equal(m.etape, "echec");
  assert.match(m.raison, /jamais appelé la réserve/);
  assert.ok(o.journal.some((j) => j[0] === "signal"), "arrêté en douceur");
});

test("les refus de la migration : déjà sur l'option B, sans base Neon, un gel de restauration", async () => {
  const sans = cellule({ secrets: null });
  await sans.a.geler("x");
  await assert.rejects(sans.a.migrer(), /aucune base Neon/);
  const active = cellule();
  await active.a.recopie().activer(true);
  await active.a.geler("x");
  await assert.rejects(active.a.migrer(), /déjà sur l'option B/);
  const gelRestauration = cellule();
  await gelRestauration.stock.put("gel", { depuis: 1, raison: "restauration", restauration: true });
  await assert.rejects(gelRestauration.a.migrer(), /geler d'abord/);
  const neon = cellule();
  await neon.a.geler("x");
  await assert.rejects(neon.a.revenir(), /pas sur l'option B/);
  // Les routes.
  const o = cellule();
  const appels = [];
  const agent = new Proxy(o.a, { get: (cible, nom) => (["migrer", "revenir"].includes(nom) ? async () => (appels.push(nom), { ok: true }) : typeof cible[nom] === "function" ? cible[nom].bind(cible) : cible[nom]) });
  const env = {
    ADMIN_TOKEN: "admin",
    ANNUAIRE: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "canari", zone: "europe", config: "{}" }) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => agent }) },
    ATELIER: { jurisdiction: () => ({ getByName: () => agent }) },
  };
  const appel = (chemin) => recevoir(new Request(`https://porte${chemin}`, { method: "POST", headers: { authorization: "Bearer admin" } }), env);
  assert.equal((await appel("/admin/clients/canari/base/migrer")).status, 200);
  assert.equal((await appel("/admin/clients/canari/base/revenir")).status, 200);
  assert.deepEqual(appels, ["migrer", "revenir"]);
  // L'atelier a sa migration depuis la phase 5 (porte/test/atelier-base.test.js).
  assert.equal((await appel("/admin/atelier/base/migrer")).status, 200);
  assert.equal((await recevoir(new Request("https://porte/admin/clients/canari/base/migrer", { method: "POST" }), env)).status, 401);
});

test("pendant une migration, aucune restauration ne s'ouvre (elle arrêterait le service « migration »)", async () => {
  const o = cellule({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.geler("retour arrière");
  await o.a.revenir();
  await o.a.alarm();
  assert.equal(o.c.running, true, "le service « migration » tourne");
  const depuis = o.journal.length;
  // Une restauration depuis un export (un instant ici serait refusé pour une autre raison : aucune lignée ne le contient).
  await assert.rejects(o.a.restaurer({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "a".repeat(64) }), /migration est en cours/);
  await o.a.alarm();
  assert.equal(o.c.running, true, "le service « migration » tourne toujours");
  assert.ok(!o.journal.slice(depuis).some((j) => j[0] === "signal"), "jamais arrêté");
  assert.equal((await r.charger()).migration.etape, "retour");
});

test("un effacement demandé pendant une migration est à redemander après elle ; pendant un retour, une alerte le rappelle", async () => {
  const o = cellule({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.geler("retour arrière");
  await o.a.revenir();
  await o.a.alarm();
  const reponse = await o.a.effacerPersonne("+41790000042");
  assert.deepEqual([reponse.inscrite, reponse.faite, reponse.rejeu, reponse.migration], [true, false, false, true]);
  await servirEtape(o, { ok: true, etape: "retour", lignes: 9, tables: 2, ecarts: [], comparees: 9 });
  await o.a.alarm();
  assert.equal((await r.charger()).migration.etape, "revenue");
  assert.ok(o.stock.m.get("alertes").some((x) => x.quoi === "base_effacements" && /à redemander/.test(x.message)));
});

// La première relecture de la phase 4.

test("relecture 1 : une amorce qui refuse après avoir reçu le secret (ou relancée par la plateforme) fait échouer l'étape tout de suite", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const { props } = dernierService(o);
  await o.a.recopie().pourReserve({ bail: props.bail, remettre: true, protocoles: [1, 2, 3] });
  o.c.santeRefus = "migration : la lignée de la copie n'est pas neuve";
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + 10_000);
  const m = (await o.a.recopie().charger()).migration;
  assert.equal(m.etape, "echec", "pas deux heures d'attente");
  assert.match(m.raison, /refus de l'amorce : migration : la lignée de la copie n'est pas neuve/);
  assert.equal(o.c.running, false, "arrêté en douceur");
});

test("relecture 1 : de même pour le service « restauration » (le même défaut depuis la phase 3)", async () => {
  const o = cellule({ secrets: null });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.restaurer({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "a".repeat(64) });
  await o.a.alarm();
  o.c.santeRefus = "le secret de la recopie a déjà été remis : un autre processus l'a demandé";
  const lance = (await r.charger()).restauration.lance;
  await o.a.avancerRestauration(lance + 10_000);
  const rest = (await r.charger()).restauration;
  assert.equal(rest.etape, "echec");
  assert.match(rest.raison, /refus de l'amorce/);
});

test("relecture 1 : une attente expirée avant un retour ou une restauration garde les écritures de l'ancien titulaire ; le successeur écrit ailleurs", async () => {
  for (const genre of ["retour", "restauration"]) {
    const { etat } = etatRecopie();
    await etat.incarnation(undefined);
    await etat.activer(true);
    await etat.nouveauBail("normal");
    await ecrire(etat, 1);
    // Une écriture de l'ancien titulaire, déclarée et pas encore rendue.
    const e = await etat.charger();
    assert.equal((await etat.debut({ bail: e.bail.id, operation: "put", niveau: 0, max: 2 })).ok, true);
    if (genre === "retour") await etat.ouvrirRetour({ proprietaire: "essai" });
    else await etat.ouvrirRestauration({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "a".repeat(64) });
    await assert.rejects(etat.nouveauBail(genre === "retour" ? "migration" : "restauration", { attenteMs: 1000 }), /attente des écritures expirée/);
    if (genre === "retour") etat.etat.migration.historise = true;
    const b = await etat.nouveauBail("normal", { attenteMs: 1000 });
    assert.equal(b.lignee_neuve, true, `${genre} : l'écriture tardive ne peut plus tomber dans la lignée du successeur`);
    assert.equal(b.lignee, genre === "retour" ? 2 : 3, "une lignée jamais donnée (la 2 l'a été à la restauration)");
  }
});

test("relecture 1 : après un retour, les alertes de la base sont levées ; un aller en échec rappelle les effacements à redemander", async () => {
  const o = cellule({ secrets: { DATABASE_URL_NEON: NEON } });
  const r = o.a.recopie();
  await r.activer(true);
  await o.a.pret();
  await ecrire(r, 1);
  await o.a.noterAlerte("base_ecart", "écart de recopie de 30 s");
  await o.a.geler("incident");
  await o.a.revenir();
  await o.a.alarm();
  await servirEtape(o, { ok: true, etape: "retour", lignes: 9, tables: 2, ecarts: [], comparees: 9 });
  await o.a.alarm();
  assert.ok(o.stock.m.get("alertes").every((a) => a.quoi !== "base_ecart" || a.resolue), "levée : la cellule n'est plus sur l'option B");
  // Un aller en échec, avec un effacement demandé pendant la migration.
  const n = cellule();
  await n.a.geler("migration");
  await n.a.migrer();
  await n.a.alarm();
  await n.a.effacerPersonne("+41790000043");
  await servirEtape(n, { ok: false, etape: "copie", raison: "essai" });
  await n.a.alarm();
  assert.ok(n.stock.m.get("alertes").some((a) => a.quoi === "base_effacements" && /redemander/.test(a.message)));
});

test("relecture 1 : un dégel qui passe pendant l'ouverture d'une migration la fait refuser", async () => {
  const o = cellule();
  await o.a.geler("migration");
  const lire = o.a.incarnationAnnuaire.bind(o.a);
  o.a.incarnationAnnuaire = async () => {
    await o.a.degeler(); // une autre personne lève le gel pendant l'appel à l'annuaire
    return lire();
  };
  await assert.rejects(o.a.migrer(), /geler d'abord/);
  assert.equal((await o.a.recopie().charger()).migration, null);
});

// La seconde relecture de la phase 4.

test("relecture 2 : un /sante 503 « restauration » (le service qui travaille) ne conclut rien", async () => {
  const o = cellule();
  o.c.sante = () => Response.json({ ok: false, etat: "restauration" }, { status: 503 });
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + 60_000);
  const m = (await o.a.recopie().charger()).migration;
  assert.deepEqual([m.etape, m.rapport], ["copie", null]);
});

test("relecture 2 : le vrai compte rendu arrivé pendant la lecture de /sante garde sa raison", async () => {
  const o = cellule();
  o.c.sante = async () => {
    // Le service rend compte de son échec (la vraie raison) pendant que l'alarme attend /sante, puis passe en refus.
    const { props } = dernierService(o);
    const e = await o.a.recopie().pourReserve({ bail: props.bail, remettre: true, protocoles: [1, 2, 3] });
    await o.a.reserveMigration({ bail: props.bail, secret: e.secret, compte_rendu: { ok: false, etape: "copie", raison: "la base Neon n'est pas en lecture seule" } });
    return Response.json({ ok: false, etat: "refus", raison: "migration en échec" }, { status: 503 });
  };
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + 10_000);
  assert.match((await o.a.recopie().charger()).migration.raison, /pas en lecture seule/, "la vraie raison reste");
});

test("relecture 2 : un secret déjà remis au service se dit comme un redémarrage probable, pas comme une intrusion", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  o.c.santeRefus = "le secret de la recopie a déjà été remis : un autre processus l'a demandé";
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + 10_000);
  assert.match((await o.a.recopie().charger()).migration.raison, /relancé par la plateforme/);
});

test("relecture 2 : les alertes en cours se lisent dans GET …/base avant d'acquitter ; un refus de migrer entre au journal", async () => {
  const o = cellule();
  await o.a.noterAlerte("base_effacements", "1 effacement(s) demandé(s) pendant la migration : à redemander");
  const base = await o.a.base();
  assert.deepEqual(base.alertes.map((a) => a.quoi), ["base_effacements"]);
  // Le refus d'une route de la base entre au journal de la cellule (comme celui du dégel).
  const env = {
    ADMIN_TOKEN: "admin",
    ANNUAIRE: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "canari", zone: "europe", config: "{}" }) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => o.a }) },
  };
  const r = await recevoir(new Request("https://porte/admin/clients/canari/base/migrer", { method: "POST", headers: { authorization: "Bearer admin" } }), env);
  assert.equal(r.status, 409);
  assert.ok((await o.a.base()).audit.some((x) => x.action === "migrer" && /refusé/.test(x.resultat)));
});

// La relecture des phases 1 à 3, les mineurs.

test("l'heure du lancement du service « migration » est celle de son démarrage, pas celle du début de l'alarme (relecture)", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  // Un conteneur encore allumé à l'alarme (relancé par la plateforme) : son arrêt doux passe avant le lancement.
  o.c.running = true;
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
  const debut = Date.now();
  await o.a.alarm();
  const lance = (await o.a.recopie().charger()).migration.lance;
  assert.ok(depart - debut >= 50, "l'arrêt doux a pris son temps avant le lancement");
  assert.ok(lance >= depart, `lancé à ${depart}, noté à ${lance}`);
  // Le conteneur ne paraît pas encore allumé, et rien n'est rendu : 30 s moins 10 ms après le lancement, rien n'est conclu.
  o.c.running = false;
  await o.a.avancerMigration(depart + 29_990);
  assert.equal((await o.a.recopie().charger()).migration.etape, "copie");
});

test("le bail du service « migration » est retiré à la fin de chaque étape, avant sa conclusion : relancé par la plateforme, il ne vaut plus rien", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const copie = dernierService(o).props;
  await servirEtape(o, copieReussie(1), { txid: 1 });
  await o.a.alarm(); // la copie conclue ; la vérification n'est pas encore lancée
  assert.equal((await o.a.recopie().charger()).migration.etape, "verification");
  assert.deepEqual(await o.a.reserveBail({ bail: copie.bail }), { valide: false });
  await o.a.alarm(); // la vérification lancée
  const verification = dernierService(o).props;
  await servirEtape(o, verificationReussie());
  await o.a.alarm(); // la bascule
  assert.equal((await o.a.recopie().charger()).migration.etape, "basculee");
  assert.deepEqual(await o.a.reserveBail({ bail: verification.bail }), { valide: false });
});

test("un service de migration qui tourne encore après deux heures, sans compte rendu, est arrêté : l'étape échoue", async () => {
  const o = cellule();
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  // Le service a appelé la réserve (il n'est pas muet), puis ne rend jamais compte.
  const { props } = dernierService(o);
  await o.a.recopie().pourReserve({ bail: props.bail, remettre: true, protocoles: [1, 2, 3] });
  const lance = (await o.a.recopie().charger()).migration.lance;
  await o.a.avancerMigration(lance + MIGRATION_MAX_MS - 1000);
  assert.deepEqual([o.c.running, (await o.a.recopie().charger()).migration.etape], [true, "copie"]);
  await o.a.avancerMigration(lance + MIGRATION_MAX_MS);
  const m = (await o.a.recopie().charger()).migration;
  assert.equal(o.c.running, false, "arrêté");
  assert.deepEqual([m.etape, m.echouee_a], ["echec", "copie"]);
  assert.match(m.raison, /aucun compte rendu/);
});

test("un gel encore en attente d'un démarrage n'arrête pas le service « migration » lancé entre-temps (relecture de la phase 4, I3)", async () => {
  const o = cellule();
  // Un démarrage à froid du service normal sur Neon : le conteneur lancé, la sonde de santé qui attend.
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
  // Le gel est posé tout de suite, puis attend ce démarrage ; une personne voit le gel et lance la migration.
  const gel = o.a.geler("migration");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(await o.a.gel(), "le gel est déjà posé");
  await o.a.migrer();
  await o.a.alarm(); // arrête le service normal, lance le service « migration »
  assert.equal(dernierService(o).props.service, "migration");
  assert.equal(o.c.running, true);
  // Le démarrage d'avant rend la main : le gel reprend, mais n'arrête pas le service de la migration.
  lacher();
  const g = await gel;
  await demarrage;
  assert.deepEqual([g.arret, g.migration], [null, true]);
  assert.equal(o.c.running, true, "le service « migration » tourne encore");
  await servirEtape(o, copieReussie(1), { txid: 1 });
  await o.a.alarm();
  assert.equal((await o.a.recopie().charger()).migration.etape, "verification", "la copie conclue, pas en échec");
});

test("un arrêt doux encore dans son attente finit avant le lancement du service « migration », qu'il ne détruit pas (relecture de la phase 4, I3)", async () => {
  // Une horloge d'essai : scheduler.wait avance le temps sans attendre.
  const vraie = Date.now;
  let decalage = 0;
  Date.now = () => vraie() + decalage;
  globalThis.scheduler = { wait: async (ms) => { decalage += ms; await new Promise((r) => setTimeout(r, 1)); } };
  try {
    const o = cellule();
    await o.a.pret();
    // Le conteneur met un instant à s'arrêter après SIGTERM.
    let arreter;
    o.c.signal = async (n) => { o.journal.push(["signal", n]); arreter = () => (o.c.running = false); };
    const gel = o.a.geler("migration"); // dans la boucle d'attente de l'arrêt doux
    // Jusqu'à l'envoi de SIGTERM, et pas plus loin : sur une machine chargée, il y faut parfois plus de deux tours.
    for (let i = 0; i < 50 && !arreter; i++) await new Promise((r) => setTimeout(r, 0));
    assert.ok(arreter, "SIGTERM envoyé");
    arreter(); // le conteneur normal est arrêté ; la boucle de l'arrêt doux ne l'a pas encore vu
    o.c.signal = async (n) => (o.journal.push(["signal", n]), (o.c.running = false));
    await o.a.migrer();
    await o.a.alarm();
    const g = await gel;
    assert.equal(dernierService(o).props.service, "migration");
    assert.equal(g.arret.doux, true, "l'arrêt du gel a vu l'arrêt du service normal");
    assert.equal(o.journal.some((j) => j[0] === "destroy"), false, "rien n'est détruit");
    assert.equal(o.c.running, true, "le service « migration » tourne");
  } finally {
    Date.now = vraie;
    delete globalThis.scheduler;
  }
});

test("le retour ne s'ouvre ni pendant une restauration ni pendant une migration ; une copie ne reprend jamais une lignée déjà écrite (relecture de la phase 4, I4)", async () => {
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.activer(true);
  await etat.nouveauBail("normal");
  await ecrire(etat, 1);
  await etat.retirerBail();
  // Une restauration ouverte : le retour ramènerait dans Neon la lignée d'avant elle.
  await etat.ouvrirRestauration({ export: "quotidien/20261128T020000Z-0123456789abcdef.export", cle_donnees: "c".repeat(64) });
  await assert.rejects(etat.ouvrirRetour({ proprietaire: "essai" }), /restauration est en cours/);
  await etat.abandonnerRestauration("essai");
  await etat.ouvrirRetour({ proprietaire: "essai" });
  await assert.rejects(etat.ouvrirRetour({ proprietaire: "essai" }), /migration est déjà en cours/);
  // Une cellule sur Neon dont la lignée courante a déjà reçu un fichier, un compactage, ou a été donnée à une copie.
  for (const marque of [(e) => (e.temoins[e.lignee] = 3), (e) => (e.niveaux = { [e.lignee]: { 1: 2 } }), (e) => (e.lignees[e.lignee] = { ouverte: null, fermee: null, migration: true })]) {
    const { etat: n } = etatRecopie();
    await n.incarnation(undefined);
    const e = await n.charger();
    marque(e);
    await n.enregistrer();
    const avant = e.lignee;
    const o = await n.ouvrirMigration({ proprietaire: "essai" });
    assert.notEqual(o.lignee, avant, "une lignée neuve pour la copie");
    assert.deepEqual((await n.charger()).abandonnees.map((a) => a.lignee), [avant]);
    assert.equal((await n.charger()).temoins[o.lignee], 0);
  }
});

test("le service « migration » ne reçoit que la réserve et l'adresse Neon : aucun autre secret du client ni de MEGGA (relecture de la phase 4, I4)", async () => {
  const o = cellule({ secrets: { DATABASE_URL: NEON, GESTIONNAIRES: "+41790000000", GESTION_CLE: "g", SITE_CLE: "s", VOCAL_CLE: "v" },
    env: { META_TOKEN: "meta", ANTHROPIC_API_KEY: "anthropic", COMPOSIO_API_KEY: "composio" } });
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const { env } = dernierService(o);
  assert.deepEqual(Object.keys(env).sort(), ["DATABASE_URL", "DATABASE_URL_NEON", "MEGGA_RECOPIE"]);
  assert.equal(env.DATABASE_URL_NEON, NEON);
  assert.equal(o.journal.filter((j) => j[0] === "interception").length, 1, "la réserve seule, jamais l'entrée des exports");
});

test("la surveillance de 24 heures se compte depuis le dégel, pas depuis la bascule (relecture de la phase 4)", async () => {
  const vraie = Date.now;
  let decalage = 0;
  Date.now = () => vraie() + decalage;
  try {
    const o = cellule();
    await o.a.geler("migration");
    await o.a.migrer();
    await o.a.alarm();
    await servirEtape(o, copieReussie(1), { txid: 1 });
    await o.a.alarm();
    await o.a.alarm();
    await servirEtape(o, verificationReussie());
    await o.a.alarm();
    assert.equal((await o.a.recopie().charger()).migration.etape, "basculee");
    // La bascule la nuit, le dégel 25 heures plus tard : la surveillance commence alors, avec son export.
    decalage += 25 * 3_600_000;
    await o.a.degeler();
    await o.a.alarm();
    const base = await o.a.base();
    assert.equal(base.surveillance.en_cours, true);
    const exports = o.journal.filter((j) => j[0] === "conteneur" && j[1] === "/interne/exporter").map((j) => JSON.parse(j[2]).genre);
    assert.ok(exports.includes("quotidien"), "un export juste après le dégel");
    const dernier = o.stock.m.get("exports").dernier.quand;
    assert.equal((await o.a.exporterSiDu(dernier + 61 * 60_000))?.genre, "quotidien", "puis chaque heure");
    // Un second dégel (après un gel pendant la surveillance) ne la relance pas.
    const depuis = (await o.a.base()).surveillance.depuis;
    await o.a.geler("un coup d'œil");
    decalage += 3_600_000;
    await o.a.degeler();
    assert.equal((await o.a.base()).surveillance.depuis, depuis);
  } finally {
    Date.now = vraie;
  }
});

test("un lancement raté du service « migration » ne laisse rien allumé, et son bail ne sert plus (relecture de la phase 4)", async () => {
  const o = cellule();
  o.c.interceptOutboundHttp = async () => {
    throw new Error("panne passagère de la plateforme");
  };
  await o.a.geler("migration");
  await o.a.migrer();
  await o.a.alarm();
  const e = await o.a.recopie().charger();
  assert.deepEqual([e.migration.etape, o.c.running, e.bail], ["echec", false, null]);
  // Un bail « migration » resté par ailleurs ne sert pas une migration finie (l'amorce la prendrait pour un retour).
  const { etat } = etatRecopie();
  await etat.incarnation(undefined);
  await etat.ouvrirMigration({ proprietaire: "essai" });
  const b = await etat.nouveauBail("migration");
  await etat.echouerMigration("essai");
  assert.deepEqual(await etat.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] }), { ok: false, code: "bail" });
});
