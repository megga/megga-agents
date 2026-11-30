// Le relais des alertes de l'atelier (question 24 du plan de la base chez Cloudflare ; R53) : à chaque passe du
// déclencheur, l'objet de l'atelier envoie lui-même à MEGGA les alertes de sa base, une fois par genre, puis quand il
// est levé ; l'atelier sans réponse à son déclencheur depuis 15 minutes devient l'alerte « injoignable ».
import assert from "node:assert/strict";
import { test } from "node:test";
import { EVALUATION_MAX_MS, INJOIGNABLE, INJOIGNABLE_MS, courrielDuRelais, francais, heureUtc, relayerAlertesAtelier } from "../src/alertes.js";
import { Atelier } from "../src/agent.js";
import { declencher, recevoir } from "../src/index.js";

const ADRESSE = "julien@example.com";
const T0 = Date.UTC(2026, 11, 3, 14, 0, 0);
const MINUTE = 60_000;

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

/** L'objet de l'atelier, le conteneur arrêté, et une liaison de courriel qui note ce qu'elle envoie (ou refuse). */
function atelier({ adresse = ADRESSE, env = {} } = {}) {
  const stock = stockageMemoire();
  if (adresse) stock.m.set("relais_adresse", adresse);
  const envoyes = [];
  const liaison = { refuser: false, send: async (m) => {
    if (liaison.refuser) throw Object.assign(new Error(ADRESSE), { code: "E_REFUS" });
    envoyes.push(m);
  } };
  let alarme = null;
  const ctx = {
    id: { name: "megga", toString: () => "e".repeat(64) },
    blockConcurrencyWhile: (f) => f(),
    waitUntil: () => {},
    storage: { ...stock, getAlarm: async () => alarme, setAlarm: async (t) => void (alarme = t), deleteAlarm: async () => void (alarme = null) },
    container: { running: false, setInactivityTimeout: async () => {} },
    exports: {},
  };
  const a = new Atelier(ctx, { ADMIN_TOKEN: "admin", PORTE_URL: "https://porte", COURRIEL: liaison, COURRIEL_DE: "alertes@notifications.megga.ai", ...env });
  return { a, stock, envoyes, liaison };
}

const alerte = (quoi, message, quand = T0, resolue = null) => ({ quand, quoi, message, resolue });

test("sans adresse, rien ne part et rien ne change ; l'adresse se pose, ne se rend jamais, et se retire", async () => {
  const o = atelier({ adresse: null });
  o.stock.m.set("alertes", [alerte("base_export", "aucun export réussi depuis 49 h")]);
  assert.deepEqual(await o.a.relayerAlertes(200, T0), { actif: false });
  assert.equal(o.envoyes.length, 0);
  assert.equal(o.stock.m.get("relais_alertes"), undefined);
  assert.equal((await o.a.base()).relais.actif, false);

  await assert.rejects(o.a.poserRelais("pas une adresse"), /adresse invalide/);
  await assert.rejects(o.a.poserRelais(`${ADRESSE}\r\nBcc: autre@example.com`), /adresse invalide/);
  assert.equal(await o.a.poserRelais(ADRESSE), true);
  const etat = await o.a.base();
  assert.equal(etat.relais.actif, true);
  assert.ok(!JSON.stringify(etat).includes(ADRESSE)); // l'état ne rend jamais l'adresse
  // Posée, l'alerte en cours part à la passe suivante.
  assert.equal((await o.a.relayerAlertes(200, T0)).envoye, true);
  assert.equal(o.envoyes.length, 1);
  assert.equal(await o.a.poserRelais(""), false);
  assert.equal(o.stock.m.get("relais_adresse"), undefined);
  // Sans la liaison de courriel, le relais n'est pas actif non plus.
  const sans = atelier({ env: { COURRIEL: undefined } });
  assert.deepEqual(await sans.a.relayerAlertes(200, T0), { actif: false });
  assert.equal((await sans.a.base()).relais.actif, false);
});

test("une alerte part une fois par genre tant qu'il reste en cours, puis une fois quand il est levé", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("base_export", "aucun export réussi depuis 49 h"), alerte("arret", "ancienne", T0 - MINUTE, T0 - 1)]);
  const r1 = await o.a.relayerAlertes(200, T0);
  assert.deepEqual([r1.envoye, r1.nouveaux, r1.leves], [true, ["base_export"], []]);
  assert.equal(o.envoyes.length, 1);
  const m = o.envoyes[0];
  assert.equal(m.to, ADRESSE);
  assert.deepEqual(m.from, { email: "alertes@notifications.megga.ai", name: "MEGGA" });
  assert.equal(m.subject, "Atelier : alerte de la base");
  assert.equal(m.text, [`base_export : aucun export réussi depuis 49 h (${heureUtc(T0)})`, "Détail : GET /admin/atelier/base"].map(francais).join("\n"));
  assert.ok(!m.text.includes("ancienne")); // une alerte déjà levée ne part pas

  // La même alerte encore en cours, même répétée (son compte avance) : rien de plus.
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h");
  assert.deepEqual(await o.a.relayerAlertes(200, T0 + 5 * MINUTE), { actif: true, envoye: false });
  // Un autre message du même genre : toujours rien (le genre est déjà signalé).
  await o.a.noterAlerte("base_export", "un autre message");
  assert.equal((await o.a.relayerAlertes(200, T0 + 10 * MINUTE)).envoye, false);
  assert.equal(o.envoyes.length, 1);

  // Un genre nouveau : seul lui part.
  await o.a.noterAlerte("recopie_migration", "migration en échec (copie) : raison");
  const r2 = await o.a.relayerAlertes(200, T0 + 15 * MINUTE);
  assert.deepEqual(r2.nouveaux, ["recopie_migration"]);
  assert.equal(o.envoyes[1].subject, "Atelier : alerte de la base");
  assert.ok(o.envoyes[1].text.includes("recopie_migration") && !o.envoyes[1].text.includes("base_export"));

  // Les deux levés : un courriel les dit levés, une seule fois.
  o.stock.m.set("alertes", o.stock.m.get("alertes").map((a) => ({ ...a, resolue: a.resolue ?? T0 + 20 * MINUTE })));
  const r3 = await o.a.relayerAlertes(200, T0 + 20 * MINUTE);
  assert.deepEqual(r3.leves.sort(), ["base_export", "recopie_migration"]);
  assert.equal(o.envoyes[2].subject, "Atelier : alertes levées");
  assert.ok(o.envoyes[2].text.includes(francais("Levée : base_export")));
  assert.equal((await o.a.relayerAlertes(200, T0 + 25 * MINUTE)).envoye, false);
  assert.equal(o.envoyes.length, 3);

  // Le même genre de nouveau, après sa levée : il repart.
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h");
  assert.equal((await o.a.relayerAlertes(200, T0 + 30 * MINUTE)).envoye, true);
  assert.equal(o.envoyes.length, 4);
});

test("un envoi refusé se reprend à la passe suivante, sans journaliser l'adresse", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  o.liaison.refuser = true;
  const erreurs = [];
  const ancien = console.error;
  console.error = (...x) => erreurs.push(x.join(" "));
  try {
    const r = await o.a.relayerAlertes(200, T0);
    assert.deepEqual([r.envoye, r.nouveaux], [false, ["refus"]]);
  } finally {
    console.error = ancien;
  }
  assert.equal(o.stock.m.get("relais_alertes"), undefined);
  assert.ok(erreurs.length && erreurs.every((e) => !e.includes(ADRESSE) && e.includes("E_REFUS")));
  o.liaison.refuser = false;
  assert.equal((await o.a.relayerAlertes(200, T0 + 5 * MINUTE)).envoye, true);
  assert.equal(o.envoyes.length, 1);
});

test("l'atelier sans réponse à son déclencheur 15 minutes : l'alerte « injoignable », relayée, puis levée par une évaluation réussie", async () => {
  const o = atelier();
  // Des échecs pendant moins de 15 minutes : aucune alerte.
  for (const m of [0, 5, 10]) assert.equal((await o.a.relayerAlertes(m === 5 ? 0 : 503, T0 + m * MINUTE)).envoye ?? false, false);
  assert.deepEqual(o.stock.m.get("alertes") ?? [], []);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut: 503 });
  // À 15 minutes : l'alerte, et son courriel (avec le gel s'il y en a un).
  await o.stock.put("gel", { raison: "migration de l atelier vers l option B", quand: T0 });
  const r = await o.a.relayerAlertes(503, T0 + INJOIGNABLE_MS);
  assert.deepEqual([r.envoye, r.nouveaux], [true, [INJOIGNABLE]]);
  assert.equal(o.envoyes[0].subject, "Atelier : plus de réponse");
  assert.ok(o.envoyes[0].text.includes(`aucune réponse au déclencheur depuis le ${heureUtc(T0)}`));
  assert.ok(o.envoyes[0].text.includes("L'atelier est gelé."));
  // Les passes suivantes : la même alerte, rien de plus.
  await o.a.relayerAlertes(0, T0 + INJOIGNABLE_MS + 5 * MINUTE);
  assert.equal(o.envoyes.length, 1);
  assert.equal(o.stock.m.get("alertes").filter((a) => a.quoi === INJOIGNABLE).length, 1);
  // Le conteneur répond de nouveau (un démarrage) : l'alerte reste, sa mesure seule la lève.
  await o.a.resoudreAlertes();
  assert.equal(o.stock.m.get("alertes").find((a) => a.quoi === INJOIGNABLE).resolue, null);
  // Une évaluation réussie : levée, et un courriel le dit.
  await o.stock.delete("gel");
  const r2 = await o.a.relayerAlertes(200, T0 + 30 * MINUTE);
  assert.deepEqual(r2.leves, [INJOIGNABLE]);
  assert.equal(o.envoyes[1].subject, "Atelier : de nouveau joignable");
  assert.equal(o.stock.m.get("alertes").find((a) => a.quoi === INJOIGNABLE).resolue, T0 + 30 * MINUTE);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: null, statut: 200 });
  // Un nouvel échec repart de zéro.
  await o.a.relayerAlertes(503, T0 + 35 * MINUTE);
  assert.equal(o.stock.m.get("declencheur").echec_depuis, T0 + 35 * MINUTE);
  assert.equal(o.envoyes.length, 2);
});

test("sans évaluation (statut null), l'état du déclencheur ne change pas ; les alertes partent quand même", async () => {
  const o = atelier();
  await o.stock.put("declencheur", { echec_depuis: T0, statut: 503 });
  o.stock.m.set("alertes", [alerte("webhooks", "50 webhooks gardés")]);
  assert.equal((await o.a.relayerAlertes(null, T0 + 60 * MINUTE)).envoye, true);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut: 503 });
  assert.ok(!o.stock.m.get("alertes").some((a) => a.quoi === INJOIGNABLE));
});

test("une seule passe à la fois : deux appels ensemble n'envoient qu'un courriel", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("base_purge", "suppression des lignées abandonnées en échec")]);
  const [r1, r2] = await Promise.all([o.a.relayerAlertes(200, T0), o.a.relayerAlertes(200, T0)]);
  assert.equal(r1, r2);
  assert.equal(o.envoyes.length, 1);
});

test("le courriel du relais : des genres, des messages et des heures, sans tiret long ni point médian, borné", () => {
  const c = courrielDuRelais({ nouvelles: [alerte("base_export", "x".repeat(500)), alerte("refus", "y")], leves: ["arret"], gel: true });
  assert.equal(c.sujet, "Atelier : alertes de la base");
  const lignes = c.texte.split("\n");
  assert.equal(lignes[0], `base_export : ${"x".repeat(200)} (${heureUtc(T0)})`); // un message borné à 200 caractères
  assert.deepEqual(lignes.slice(2), ["L'atelier est gelé.", "Levée : arret", "Détail : GET /admin/atelier/base"]);
  assert.equal(courrielDuRelais({ leves: ["arret"] }).sujet, "Atelier : alerte levée");
  assert.equal(courrielDuRelais({ nouvelles: [alerte(INJOIGNABLE, "z")], leves: ["arret"] }).sujet, "Atelier : alerte de la base");
  const long = courrielDuRelais({ nouvelles: Array.from({ length: 40 }, (_, i) => alerte(`genre_${i}`, "m".repeat(200))) });
  assert.ok(long.texte.length <= 4000);
  assert.equal(heureUtc(T0), "03.12.2026, 14 h 00 UTC");
  for (const t of [c.sujet, c.texte]) assert.ok(!/[\u2014\u2013\u00b7]/.test(t));
});

test("le déclencheur : le relais après l'évaluation, avec son statut ; sans réponse, un échec après l'attente", async () => {
  const vus = [];
  const relayeur = { relayerAlertes: async (s) => (vus.push(s), "relayé") };
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.resolve(503)), "relayé");
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.reject(new Error("injoignable"))), "relayé");
  assert.equal(await relayerAlertesAtelier(relayeur, new Promise(() => {}), 20), "relayé"); // jamais de réponse
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.resolve(null)), "relayé");
  assert.deepEqual(vus, [503, 0, 0, null]);
  assert.equal(EVALUATION_MAX_MS, 120_000);
  assert.equal(await relayerAlertesAtelier(null, Promise.resolve(200)), null);
  // Un relais en échec ne lève rien.
  const erreurs = [];
  const ancien = console.error;
  console.error = (...x) => erreurs.push(x.join(" "));
  try {
    assert.equal(await relayerAlertesAtelier({ relayerAlertes: async () => { throw new Error("objet injoignable"); } }, Promise.resolve(200)), null);
  } finally {
    console.error = ancien;
  }
  assert.equal(erreurs.length, 1);

  // Par le vrai déclencheur et le vrai objet : l'évaluation en échec, puis 15 minutes plus tard, un courriel.
  const o = atelier();
  o.a.fetch = async () => new Response("cellule gelée", { status: 503 });
  const env = { ADMIN_TOKEN: "admin", ATELIER: { jurisdiction: () => ({ getByName: () => o.a }) } };
  const passe = async () => {
    const attendus = [];
    declencher({}, env, { waitUntil: (p) => attendus.push(p) });
    return Promise.all(attendus);
  };
  const [statut] = await passe();
  assert.equal(statut, 503);
  assert.equal(o.stock.m.get("declencheur").statut, 503);
  await o.stock.put("declencheur", { echec_depuis: Date.now() - INJOIGNABLE_MS, statut: 503 });
  await passe();
  assert.equal(o.envoyes.length, 1);
  assert.equal(o.envoyes[0].subject, "Atelier : plus de réponse");
});

test("les routes du relais : le jeton exigé, l'adresse jamais rendue, l'essai", async () => {
  const o = atelier({ adresse: null });
  const env = { ADMIN_TOKEN: "admin", ATELIER: { jurisdiction: () => ({ getByName: () => o.a }) } };
  const appel = (chemin, corps, methode = "PUT", jeton = "admin") =>
    recevoir(new Request(`https://porte.essai${chemin}`, { method: methode, headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
      ...(corps === undefined ? {} : { body: typeof corps === "string" ? corps : JSON.stringify(corps) }) }), env);
  assert.equal((await appel("/admin/atelier/relais", { a: ADRESSE }, "PUT", "faux")).status, 401);
  assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST", "faux")).status, 401);
  assert.equal(o.stock.m.get("relais_adresse"), undefined);
  assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST")).status, 503); // pas d'adresse
  assert.equal((await appel("/admin/atelier/relais", "pas du json")).status, 400);
  assert.equal((await appel("/admin/atelier/relais", {})).status, 400);
  const refus = await appel("/admin/atelier/relais", { a: "pas une adresse" });
  assert.equal(refus.status, 400);
  assert.ok(!(await refus.text()).includes("pas une adresse"));
  const pose = await appel("/admin/atelier/relais", { a: ADRESSE });
  assert.equal(pose.status, 200);
  assert.ok(!(await pose.text()).includes(ADRESSE));
  assert.equal(o.stock.m.get("relais_adresse"), ADRESSE);
  const etat = await appel("/admin/atelier/base", undefined, "GET");
  const texte = await etat.text();
  assert.equal(JSON.parse(texte).relais.actif, true);
  assert.ok(!texte.includes(ADRESSE));
  assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST")).status, 200);
  assert.deepEqual([o.envoyes.length, o.envoyes[0].subject], [1, "Atelier : essai du relais des alertes"]);
  o.liaison.refuser = true;
  const ancien = console.error;
  console.error = () => {};
  try {
    assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST")).status, 502);
  } finally {
    console.error = ancien;
  }
  assert.equal((await appel("/admin/atelier/relais", { a: "" })).status, 200);
  assert.equal(o.stock.m.get("relais_adresse"), undefined);
  assert.equal((await appel("/admin/atelier/relais", undefined, "GET")).status, 404); // jamais lue par une route
});
