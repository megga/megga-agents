// Le relais des alertes de l'atelier (question 24 du plan de la base chez Cloudflare ; R53) : à chaque passe du
// déclencheur, l'objet de l'atelier envoie lui-même un e-mail à MEGGA pour les alertes de sa base, une fois par genre,
// puis quand il est levé ; l'atelier sans réponse à son déclencheur depuis 15 minutes devient l'alerte « injoignable ».
// Les relectures de la PR 284 ont ajouté : la dernière alerte en cours d'un genre gardée dans la liste sous la borne de
// 30, une règle à la borne, l'envoi borné dans le temps, l'échec visible, la pose au journal et comptée, les pannes de
// transmission non relayées.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_MAX_MS, EVALUATION_MAX_MS, INJOIGNABLE, INJOIGNABLE_MS, courrielDuRelais, heureUtc, relayerAlertesAtelier, rendreRelais } from "../src/alertes.js";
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

/** L'objet de l'atelier, le conteneur arrêté, et une liaison d'e-mail qui note ce qu'elle envoie (ou refuse, ou pend). */
function atelier({ adresse = ADRESSE, env = {} } = {}) {
  const stock = stockageMemoire();
  if (adresse) stock.m.set("relais_adresse", adresse);
  const envoyes = [];
  const liaison = {
    refuser: false,
    pendre: false,
    send: async (m) => {
      if (liaison.pendre) return new Promise(() => {});
      if (liaison.refuser) throw Object.assign(new Error(ADRESSE), { code: "E_REFUS" });
      envoyes.push(m);
    },
  };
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
/** Un texte rendu par le gabarit, ses espaces insécables remises en espaces : les essais lisent les mots. */
const brut = (s) => s.replace(/[\u00a0\u202f]/g, " ");
const LIEN_BASE = "https://porte/admin/atelier/base";

/** Ce que `f` écrit aux journaux (console.log, warn, error), sans rien afficher. */
async function journaux(f) {
  const lignes = [];
  const anciens = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(anciens)) console[k] = (...x) => lignes.push(x.map(String).join(" "));
  try {
    await f();
  } finally {
    Object.assign(console, anciens);
  }
  return lignes;
}

/** Toutes les images d'un e-mail viennent du site, et il y en a. */
const imagesDuSite = (html) => {
  const images = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map((m) => new URL(m[1]));
  return images.length > 0 && images.every((u) => u.origin === "https://megga.ai" && u.pathname.startsWith("/courriels/"));
};

test("sans adresse, rien ne part ; l'adresse se pose, ne se rend jamais, entre au journal sans elle, et se retire", async () => {
  const o = atelier({ adresse: null });
  o.stock.m.set("alertes", [alerte("base_export", "aucun export réussi depuis 49 h")]);
  assert.deepEqual(await o.a.relayerAlertes(200, T0), { actif: false });
  assert.equal(o.envoyes.length, 0);
  assert.equal(o.stock.m.get("relais_alertes"), undefined);
  assert.equal((await o.a.base()).relais.actif, false);

  await assert.rejects(o.a.poserRelais("pas une adresse"), /adresse invalide/);
  await assert.rejects(o.a.poserRelais(`${ADRESSE}\r\nBcc: autre@example.com`), /adresse invalide/);
  assert.equal(o.stock.m.get("audit"), undefined); // un refus n'entre pas au journal
  assert.equal(await o.a.poserRelais(ADRESSE), true);
  const etat = await o.a.base();
  assert.equal(etat.relais.actif, true);
  assert.ok(!JSON.stringify(etat).includes(ADRESSE)); // l'état ne rend jamais l'adresse, ni son journal
  assert.deepEqual(etat.audit.map((x) => [x.action, x.resultat]), [["relais", "adresse posée"]]);
  // Posée, l'alerte en cours part à la passe suivante.
  assert.equal((await o.a.relayerAlertes(200, T0)).envoye, true);
  assert.equal(o.envoyes.length, 1);
  assert.equal(await o.a.poserRelais(""), false);
  assert.equal(o.stock.m.get("relais_adresse"), undefined);
  assert.deepEqual((await o.a.base()).audit.map((x) => x.resultat), ["adresse posée", "adresse retirée"]);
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
  assert.equal(brut(m.subject), "Atelier : alerte de la base");
  // Rendu par le gabarit, en clair : le genre, son message et son heure, et le lien vers l'état de la base.
  assert.ok(brut(m.text).includes(`base_export : aucun export réussi depuis 49 h, ${heureUtc(T0)}`), m.text);
  assert.ok(brut(m.text).includes(`Voir la base : ${LIEN_BASE}`) && m.html.includes(`href="${LIEN_BASE}"`));
  assert.ok(imagesDuSite(m.html) && !/megga\.ch/.test(m.html + m.text));
  assert.ok(!m.text.includes("ancienne") && !m.html.includes("ancienne")); // une alerte déjà levée ne part pas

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
  assert.equal(brut(o.envoyes[1].subject), "Atelier : alerte de la base");
  assert.ok(brut(o.envoyes[1].text).includes("recopie_migration") && !brut(o.envoyes[1].text).includes("base_export"));

  // Les deux levés : un e-mail les dit levés, une seule fois.
  o.stock.m.set("alertes", o.stock.m.get("alertes").map((a) => ({ ...a, resolue: a.resolue ?? T0 + 20 * MINUTE })));
  const r3 = await o.a.relayerAlertes(200, T0 + 20 * MINUTE);
  assert.deepEqual(r3.leves.sort(), ["base_export", "recopie_migration"]);
  assert.equal(brut(o.envoyes[2].subject), "Atelier : alertes levées");
  assert.ok(brut(o.envoyes[2].text).includes("Levée : base_export"));
  assert.equal((await o.a.relayerAlertes(200, T0 + 25 * MINUTE)).envoye, false);
  assert.equal(o.envoyes.length, 3);

  // Le même genre de nouveau, après sa levée : il repart.
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h");
  assert.equal((await o.a.relayerAlertes(200, T0 + 30 * MINUTE)).envoye, true);
  assert.equal(o.envoyes.length, 4);
});

test("dans la même passe, un genre levé et un genre nouveau partent dans le même e-mail", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("base_export", "aucun export réussi depuis 49 h")]);
  await o.a.relayerAlertes(200, T0);
  o.stock.m.set("alertes", [alerte("base_export", "aucun export réussi depuis 49 h", T0, T0 + MINUTE), alerte("refus", "image trop ancienne", T0 + MINUTE)]);
  const r = await o.a.relayerAlertes(200, T0 + 5 * MINUTE);
  assert.deepEqual([r.nouveaux, r.leves], [["refus"], ["base_export"]]);
  assert.equal(o.envoyes.length, 2);
  assert.ok(brut(o.envoyes[1].text).includes("refus") && brut(o.envoyes[1].text).includes("Levée : base_export"));
});

test("un envoi refusé se reprend à la passe suivante et se voit dans l'état, sans journaliser l'adresse", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  o.liaison.refuser = true;
  let r;
  const lignes = await journaux(async () => (r = await o.a.relayerAlertes(200, T0)));
  assert.deepEqual([r.envoye, r.nouveaux], [false, ["refus"]]);
  assert.deepEqual(o.stock.m.get("relais_alertes"), { genres: [], dernier: null, echec: { quand: T0, code: "E_REFUS" } });
  assert.deepEqual((await o.a.base()).relais.echec, { quand: T0, code: "E_REFUS" });
  assert.ok(lignes.length && lignes.every((l) => !l.includes(ADRESSE)) && lignes.some((l) => l.includes("E_REFUS")));
  o.liaison.refuser = false;
  const lignes2 = await journaux(async () => (r = await o.a.relayerAlertes(200, T0 + 5 * MINUTE)));
  assert.equal(r.envoye, true);
  assert.equal(o.envoyes.length, 1);
  assert.deepEqual(o.stock.m.get("relais_alertes"), { genres: ["refus"], dernier: T0 + 5 * MINUTE, echec: null });
  assert.ok(lignes2.length && lignes2.every((l) => !l.includes(ADRESSE))); // un envoi réussi ne journalise pas l'adresse non plus
});

test("un e-mail du relais impossible à rendre (l'adresse de la porte absente) compte comme refusé, et se reprend", async () => {
  const o = atelier({ env: { PORTE_URL: undefined } });
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  let r;
  const lignes = await journaux(async () => (r = await o.a.relayerAlertes(200, T0)));
  assert.deepEqual([r.envoye, o.envoyes.length], [false, 0]);
  assert.deepEqual(o.stock.m.get("relais_alertes").echec, { quand: T0, code: "rendu" });
  assert.ok(lignes.every((l) => !l.includes(ADRESSE) && !l.includes("image trop ancienne")));
  o.a.env.PORTE_URL = "https://porte";
  assert.equal((await o.a.relayerAlertes(200, T0 + 5 * MINUTE)).envoye, true);
  assert.equal(o.envoyes.length, 1);
});

test("l'envoi ne rend que son issue : jamais l'adresse, même par l'appel de l'objet", async () => {
  const o = atelier();
  assert.deepEqual(await o.a.envoyerRelais("Atelier : essai", "texte"), { envoye: true });
  o.liaison.refuser = true;
  await journaux(async () => assert.deepEqual(await o.a.envoyerRelais("Atelier : essai", "texte"), { envoye: false, code: "E_REFUS" }));
  assert.equal(await atelier({ adresse: null }).a.envoyerRelais("Atelier : essai", "texte"), null);
});

test("une erreur du stockage après un e-mail parti ne le compte jamais comme refusé", async () => {
  const o = atelier();
  await o.stock.put("relais_alertes", { genres: [], dernier: null, echec: { quand: T0, code: "E_REFUS" } });
  const get = o.a.ctx.storage.get;
  o.a.ctx.storage.get = async (k) => {
    if (k === "relais_alertes" && o.envoyes.length) throw new Error("stockage indisponible");
    return get(k);
  };
  assert.deepEqual(await o.a.envoyerRelais("Atelier : essai", "texte"), { envoye: true });
  assert.equal(o.envoyes.length, 1);
});

test("un envoi sans réponse est abandonné après son délai : le relais n'est jamais retenu, l'échec se voit", async () => {
  assert.equal(ENVOI_MAX_MS, 30_000);
  const o = atelier();
  o.a.envoiMaxMs = 20;
  o.stock.m.set("alertes", [alerte("arret", "arrêt de dernier recours")]);
  o.liaison.pendre = true;
  let r;
  await journaux(async () => (r = await o.a.relayerAlertes(503, T0)));
  assert.equal(r.envoye, false);
  assert.equal(o.stock.m.get("relais_alertes").echec.code, "delai");
  // La passe suivante n'attend pas la précédente : son statut compte, et l'envoi part.
  o.liaison.pendre = false;
  r = await o.a.relayerAlertes(503, T0 + 5 * MINUTE);
  assert.equal(r.envoye, true);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut: 503 });
});

test("l'atelier sans réponse à son déclencheur 15 minutes : l'alerte « injoignable », relayée, puis levée par une évaluation réussie", async () => {
  const o = atelier();
  // Des échecs pendant moins de 15 minutes : aucune alerte.
  for (const m of [0, 5, 10]) assert.equal((await o.a.relayerAlertes(m === 5 ? 0 : 503, T0 + m * MINUTE)).envoye ?? false, false);
  assert.deepEqual(o.stock.m.get("alertes") ?? [], []);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut: 503 });
  // À 15 minutes : l'alerte, et son e-mail (avec le gel s'il y en a un).
  await o.stock.put("gel", { raison: "migration de l atelier vers l option B", quand: T0 });
  const r = await o.a.relayerAlertes(503, T0 + INJOIGNABLE_MS);
  assert.deepEqual([r.envoye, r.nouveaux], [true, [INJOIGNABLE]]);
  assert.equal(brut(o.envoyes[0].subject), "Atelier : plus de réponse");
  assert.ok(brut(o.envoyes[0].text).includes(brut(`aucune réponse au déclencheur depuis le ${heureUtc(T0)}`)));
  assert.ok(brut(o.envoyes[0].text).includes("Atelier : Gelé"));
  // Les passes suivantes : la même alerte, rien de plus.
  await o.a.relayerAlertes(0, T0 + INJOIGNABLE_MS + 5 * MINUTE);
  assert.equal(o.envoyes.length, 1);
  assert.equal(o.stock.m.get("alertes").filter((a) => a.quoi === INJOIGNABLE).length, 1);
  // Le conteneur répond de nouveau (un démarrage) : l'alerte reste, sa mesure seule la lève.
  await o.a.resoudreAlertes();
  assert.equal(o.stock.m.get("alertes").find((a) => a.quoi === INJOIGNABLE).resolue, null);
  // Une évaluation réussie : levée, et un e-mail le dit.
  await o.stock.delete("gel");
  const r2 = await o.a.relayerAlertes(200, T0 + 30 * MINUTE);
  assert.deepEqual(r2.leves, [INJOIGNABLE]);
  assert.equal(brut(o.envoyes[1].subject), "Atelier : de nouveau joignable");
  assert.equal(o.stock.m.get("alertes").find((a) => a.quoi === INJOIGNABLE).resolue, T0 + 30 * MINUTE);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: null, statut: 200 });
  // Un nouvel échec repart de zéro.
  await o.a.relayerAlertes(503, T0 + 35 * MINUTE);
  assert.equal(o.stock.m.get("declencheur").echec_depuis, T0 + 35 * MINUTE);
  assert.equal(o.envoyes.length, 2);
});

test("sous la borne de 30, la dernière alerte en cours d'un genre ne sort jamais de la liste : « injoignable » et base_export derrière dix alertes à acquitter", async () => {
  const o = atelier();
  o.stock.m.set("alertes", Array.from({ length: 10 }, (_, i) => alerte("recopie_bail", `lignée ${i} ouverte après 10 ms d'attente`)));
  await o.a.relayerAlertes(200, T0);
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h");
  for (let k = 0; k <= 3; k++) await o.a.relayerAlertes(503, T0 + 5 * MINUTE + k * 5 * MINUTE);
  let alertes = o.stock.m.get("alertes");
  assert.ok(alertes.some((a) => a.quoi === "base_export" && !a.resolue));
  assert.equal(alertes.filter((a) => a.quoi === INJOIGNABLE && !a.resolue).length, 1);
  assert.equal(alertes.filter((a) => a.quoi === "recopie_bail").length, 10); // aucune alerte à acquitter perdue non plus
  assert.deepEqual(o.envoyes.map((m) => brut(m.subject)), ["Atelier : alertes de la base", "Atelier : alerte de la base", "Atelier : plus de réponse"]); // les dix, puis base_export, puis l'atelier injoignable
  // Au-delà de dix, les doublons d'un genre qui se lève seul partent d'abord : une seule transmission reste.
  for (let i = 0; i < 5; i++) await o.a.noterAlerte("transmission", `réseau ${i}`);
  alertes = o.stock.m.get("alertes");
  assert.deepEqual(alertes.filter((a) => a.quoi === "transmission").map((a) => a.message), ["réseau 4"]);
  assert.equal(alertes.length, 13);
});

test("au-delà de dix, les alertes levées partent avant les doublons", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("base_export", "levée", T0, T0 + 1), ...Array.from({ length: 8 }, (_, i) => alerte("recopie_bail", `lignée ${i}`)), alerte("transmission", "réseau 0")]);
  await o.a.noterAlerte("transmission", "réseau 1");
  const alertes = o.stock.m.get("alertes");
  assert.ok(!alertes.some((a) => a.quoi === "base_export")); // la levée est partie
  assert.deepEqual(alertes.filter((a) => a.quoi === "transmission").map((a) => a.message), ["réseau 0", "réseau 1"]); // le doublon est resté
});

test("à la borne de 30 : d'abord les doublons à acquitter, puis la plus ancienne alerte qui se lève seule, jamais « injoignable »", async () => {
  const o = atelier();
  // Une alerte à acquitter seule de son genre (la plus ancienne), 26 doublons à acquitter, trois alertes de la base, injoignable.
  o.stock.m.set("alertes", [alerte("recopie_restauration", "restauration en échec", T0 - 3), ...Array.from({ length: 25 }, (_, i) => alerte("webhooks", `gardés ${i}`)),
    alerte("base_ecart", "écart"), alerte("base_taille", "taille"), alerte("base_disque", "disque"), alerte(INJOIGNABLE, "aucune réponse")]);
  await o.a.noterAlerte("webhooks", "gardés 25"); // 31 : le plus ancien doublon à acquitter part
  let alertes = o.stock.m.get("alertes");
  assert.equal(alertes.length, 30);
  assert.ok(alertes.some((a) => a.quoi === "recopie_restauration") && !alertes.some((a) => a.message === "gardés 0"));
  assert.equal(alertes.filter((a) => a.quoi.startsWith("base_")).length, 3);
  // Plus aucun doublon à acquitter : la plus ancienne alerte d'un genre qui se lève seul part, jamais injoignable.
  o.stock.m.set("alertes", [alerte("recopie_restauration", "restauration en échec"), alerte(INJOIGNABLE, "aucune réponse"),
    ...Array.from({ length: 12 }, (_, i) => alerte(["arret", "refus", "webhooks", "recopie_bail", "recopie_temoin", "recopie_plafond", "exports_plafond",
      "recopie_incarnation", "recopie_effacements", "recopie_confirmations", "base_effacements", "base_purge"][i], `seule ${i}`)),
    ...["base_ecart", "base_taille", "base_disque", "base_verrou", "base_restauration", "base_export", "transmission", "demarrage", "rappels", "genre_a", "genre_b",
      "genre_c", "genre_d", "genre_e", "genre_f", "genre_g"].map((q) => alerte(q, "seule"))]);
  assert.equal(o.stock.m.get("alertes").length, 30);
  await o.a.noterAlerte("genre_h", "nouvelle");
  alertes = o.stock.m.get("alertes");
  assert.equal(alertes.length, 30);
  assert.ok(!alertes.some((a) => a.quoi === "base_ecart")); // la plus ancienne qui se lève seule
  assert.ok(alertes.some((a) => a.quoi === INJOIGNABLE) && alertes.some((a) => a.quoi === "genre_h") && alertes.some((a) => a.quoi === "recopie_restauration"));
  assert.equal(alertes.filter((a) => ["arret", "refus", "webhooks", "recopie_bail"].includes(a.quoi)).length, 4); // les alertes à acquitter restent
});

test("un statut hors de 2xx compte comme un échec du déclencheur (un 401, un 404, un 503)", async () => {
  for (const statut of [401, 404, 503]) {
    const o = atelier();
    await o.a.relayerAlertes(statut, T0);
    assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut });
    await o.a.relayerAlertes(statut, T0 + INJOIGNABLE_MS);
    assert.ok(o.stock.m.get("alertes").some((a) => a.quoi === INJOIGNABLE), String(statut));
  }
});

test("sans évaluation (statut null), l'état du déclencheur ne change pas ; les alertes partent quand même", async () => {
  const o = atelier();
  await o.stock.put("declencheur", { echec_depuis: T0, statut: 503 });
  o.stock.m.set("alertes", [alerte("webhooks", "50 webhooks gardés")]);
  assert.equal((await o.a.relayerAlertes(null, T0 + 60 * MINUTE)).envoye, true);
  assert.deepEqual(o.stock.m.get("declencheur"), { echec_depuis: T0, statut: 503 });
  assert.ok(!o.stock.m.get("alertes").some((a) => a.quoi === INJOIGNABLE));
});

test("une seule passe à la fois : deux appels ensemble n'envoient qu'un e-mail", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("base_purge", "suppression des lignées abandonnées en échec")]);
  const [r1, r2] = await Promise.all([o.a.relayerAlertes(200, T0), o.a.relayerAlertes(200, T0)]);
  assert.equal(r1, r2);
  assert.equal(o.envoyes.length, 1);
});

test("une panne de transmission n'est pas relayée, même quand elle va et vient", async () => {
  const o = atelier();
  await o.a.noterAlerte("transmission", "réseau");
  assert.deepEqual(await o.a.relayerAlertes(200, T0), { actif: true, envoye: false });
  await o.a.resoudreAlertes();
  await o.a.noterAlerte("transmission", "réseau");
  assert.deepEqual(await o.a.relayerAlertes(200, T0 + 5 * MINUTE), { actif: true, envoye: false });
  assert.equal(o.envoyes.length, 0);
});

test("un genre levé dont l'entrée est sortie de la liste avant la passe est dit levé ; sa prochaine apparition repart", async () => {
  const o = atelier();
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h");
  await o.a.relayerAlertes(200, T0);
  o.stock.m.set("alertes", o.stock.m.get("alertes").map((a) => ({ ...a, resolue: T0 + MINUTE })));
  for (let i = 0; i < 10; i++) await o.a.noterAlerte("recopie_bail", `lignée ${i}`); // la levée sort de la liste avant la passe
  assert.ok(!o.stock.m.get("alertes").some((a) => a.quoi === "base_export"));
  const r = await o.a.relayerAlertes(200, T0 + 5 * MINUTE);
  assert.deepEqual([r.nouveaux, r.leves], [["recopie_bail"], ["base_export"]]);
  assert.ok(brut(o.envoyes.at(-1).text).includes("Levée : base_export"));
  assert.deepEqual(o.stock.m.get("relais_alertes").genres, ["recopie_bail"]);
  await o.a.acquitter();
  await o.a.relayerAlertes(200, T0 + 10 * MINUTE);
  await o.a.noterAlerte("base_export", "aucun export réussi depuis 49 h"); // deux jours plus tard
  const r2 = await o.a.relayerAlertes(200, T0 + 2 * 24 * 60 * MINUTE);
  assert.deepEqual(r2.nouveaux, ["base_export"]);
  assert.equal(brut(o.envoyes.at(-1).subject), "Atelier : alerte de la base");
});

test("une adresse posée de nouveau reçoit les alertes déjà en cours", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  await o.a.relayerAlertes(200, T0);
  assert.equal(o.envoyes.length, 1);
  await o.a.poserRelais("autre@example.com");
  assert.equal((await o.a.relayerAlertes(200, T0 + 5 * MINUTE)).envoye, true);
  assert.deepEqual(o.envoyes.map((m) => m.to), [ADRESSE, "autre@example.com"]);
});

test("une adresse posée pendant un envoi, même la même, reçoit à la passe suivante les alertes en cours", async () => {
  for (const nouvelle of ["autre@example.com", ADRESSE]) {
    const o = atelier();
    o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
    const send = o.liaison.send;
    let lacher = null;
    o.liaison.send = (m) => new Promise((r) => { lacher = () => (o.envoyes.push(m), r()); });
    const passe = o.a.relayerAlertes(200, T0);
    while (!lacher) await new Promise((r) => setImmediate(r));
    await o.a.poserRelais(nouvelle); // pendant l'envoi
    lacher();
    await journaux(() => passe);
    assert.equal(o.stock.m.get("relais_alertes"), undefined, nouvelle); // rien d'écrit après la pose
    o.liaison.send = send;
    assert.equal((await o.a.relayerAlertes(200, T0 + 5 * MINUTE)).envoye, true, nouvelle);
    assert.deepEqual(o.envoyes.map((m) => m.to), [ADRESSE, nouvelle]);
  }
});

test("l'échec affiché s'efface quand plus rien n'attend, ou après un e-mail réussi, l'essai compris", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  o.liaison.refuser = true;
  await journaux(() => o.a.relayerAlertes(200, T0));
  assert.equal((await o.a.base()).relais.echec.code, "E_REFUS");
  await o.a.acquitter(); // l'alerte acquittée pendant la panne : plus rien n'attend
  assert.deepEqual(await o.a.relayerAlertes(200, T0 + 5 * MINUTE), { actif: true, envoye: false });
  assert.equal((await o.a.base()).relais.echec, null);
  await o.a.noterAlerte("arret", "arrêt de dernier recours");
  await journaux(() => o.a.relayerAlertes(200, T0 + 10 * MINUTE));
  assert.equal((await o.a.base()).relais.echec.code, "E_REFUS");
  // Un e-mail d'essai refusé ne l'efface pas ; réussi, si.
  await journaux(async () => assert.deepEqual(await o.a.envoyerRelais("Atelier : essai du relais des alertes", "essai"), { envoye: false, code: "E_REFUS" }));
  assert.deepEqual((await o.a.base()).relais.echec, { quand: T0 + 10 * MINUTE, code: "E_REFUS" });
  o.liaison.refuser = false;
  assert.deepEqual(await o.a.envoyerRelais("Atelier : essai du relais des alertes", "essai"), { envoye: true });
  assert.equal((await o.a.base()).relais.echec, null);
  assert.equal((await o.a.relayerAlertes(200, T0 + 15 * MINUTE)).envoye, true); // l'alerte en attente part quand même
});

test("l'état du relais : les genres signalés, le dernier envoi gardé après un échec, l'échec, le déclencheur", async () => {
  const o = atelier();
  o.stock.m.set("alertes", [alerte("refus", "image trop ancienne")]);
  await o.a.relayerAlertes(503, T0);
  await o.a.noterAlerte("arret", "arrêt de dernier recours");
  o.liaison.refuser = true;
  await journaux(() => o.a.relayerAlertes(503, T0 + 5 * MINUTE));
  assert.deepEqual((await o.a.base()).relais, { actif: true, genres: ["refus"], dernier: T0, echec: { quand: T0 + 5 * MINUTE, code: "E_REFUS" },
    declencheur: { echec_depuis: T0, statut: 503 } });
});

test("l'e-mail du relais : des genres, des messages et des heures, borné, le gel et les levées toujours là, rendu par le gabarit", () => {
  const c = courrielDuRelais({ nouvelles: [alerte("base_export", "x".repeat(500)), alerte("refus", "y")], leves: ["arret"], gel: true }, LIEN_BASE);
  assert.equal(c.id, "i-relais");
  assert.equal(c.sujet, "Atelier : alertes de la base");
  assert.equal(c.lien, LIEN_BASE);
  assert.deepEqual(c.lignes[0], ["base_export", `${"x".repeat(200)}, ${heureUtc(T0)}`]); // un message borné à 200 caractères
  assert.deepEqual(c.lignes.slice(2), [["Atelier", "Gelé"], ["Levée", "arret"]]);
  assert.equal(c.apercu, `base_export : ${"x".repeat(200)}`.slice(0, 140));
  assert.equal(courrielDuRelais({ leves: ["arret"] }, LIEN_BASE).sujet, "Atelier : alerte levée");
  assert.equal(courrielDuRelais({ nouvelles: [alerte(INJOIGNABLE, "z")], leves: ["arret"] }, LIEN_BASE).sujet, "Atelier : alerte de la base");
  // Trop d'alertes : celles qui ne tiennent plus sont comptées ; le gel et les levées restent.
  const leves = Array.from({ length: 12 }, (_, i) => `genre_leve_${i}`);
  const long = courrielDuRelais({ nouvelles: Array.from({ length: 40 }, (_, i) => alerte(`genre_${i}`, "m".repeat(200))), leves, gel: true }, LIEN_BASE);
  const l = long.lignes;
  assert.equal(l.at(-14)[0], "Autres alertes");
  assert.deepEqual(l.slice(-13), [["Atelier", "Gelé"], ...leves.map((q) => ["Levée", q])]);
  // Le compte des alertes en trop est juste.
  const montrees = l.filter(([g]) => /^genre_[0-9]+$/.test(g)).length;
  assert.equal(Number(l.at(-14)[1]), 40 - montrees);
  // Toutes les tailles : le texte rendu ne dépasse jamais 4 000 caractères, le lien de la base toujours là.
  for (let m = 0; m <= 200; m += 13)
    for (let n = 1; n <= 40; n += 3)
      for (const nl of [0, 5, 40]) {
        const x = rendreRelais({ nouvelles: Array.from({ length: n }, (_, i) => alerte(`recopie_genre_${i}`, "m".repeat(m))),
          leves: Array.from({ length: nl }, (_, i) => `${"y".repeat(58)}${String(i).padStart(2, "0")}`), gel: true }, "https://porte/");
        assert.ok(x.texte.length <= 4000, `${m} ${n} ${nl} : ${x.texte.length}`);
        assert.ok(brut(x.texte).includes(`Voir la base : ${LIEN_BASE}`));
      }
  assert.equal(heureUtc(T0), "03.12.2026, 14 h 00 UTC");
  const r = rendreRelais({ nouvelles: [alerte("base_export", "<b>x</b> & y")], gel: true }, "https://porte");
  assert.ok(r.html.includes("&lt;b&gt;x&lt;/b&gt; &amp; y") && !r.html.includes("<b>x</b>")); // échappé par le gabarit
  assert.ok(!/megga\.ch/.test(r.html) && r.html.includes(`href="${LIEN_BASE}"`));
  for (const t of [c.sujet, r.sujet, r.texte])
    assert.ok(!/[\u2014\u2013\u00b7]/.test(t));
  // Sans l'adresse de la porte, le gabarit refuse le lien : rien n'est rendu.
  assert.throws(() => rendreRelais({ nouvelles: [alerte("a", "b")] }, undefined));
});

test("le déclencheur : le relais après l'évaluation, avec son statut ; sans réponse, un échec après l'attente", async () => {
  const vus = [];
  const relayeur = { relayerAlertes: async (s) => (vus.push(s), "relayé") };
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.resolve(503)), "relayé");
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.reject(new Error("injoignable"))), "relayé");
  assert.equal(await relayerAlertesAtelier(relayeur, new Promise(() => {}), 20), "relayé"); // jamais de réponse
  assert.equal(await relayerAlertesAtelier(relayeur, Promise.resolve(null)), "relayé");
  // Une évaluation qui prend du temps : l'attente par défaut lui laisse le temps de rendre son vrai statut.
  assert.equal(await relayerAlertesAtelier(relayeur, new Promise((r) => setTimeout(() => r(200), 40))), "relayé");
  assert.deepEqual(vus, [503, 0, 0, null, 200]);
  assert.equal(EVALUATION_MAX_MS, 120_000);
  assert.equal(await relayerAlertesAtelier(null, Promise.resolve(200)), null);
  // Un relais en échec ne lève rien.
  const lignes = await journaux(async () =>
    assert.equal(await relayerAlertesAtelier({ relayerAlertes: async () => { throw new Error("objet injoignable"); } }, Promise.resolve(200)), null));
  assert.equal(lignes.length, 1);

  // Par le vrai déclencheur et le vrai objet : l'évaluation en échec, puis 15 minutes plus tard, un e-mail.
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
  assert.equal(brut(o.envoyes[0].subject), "Atelier : plus de réponse");
});

test("les routes du relais : le jeton exigé, l'adresse vérifiée avant l'objet, jamais rendue ni journalisée, l'essai", async () => {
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
  let pose;
  const lignes = await journaux(async () => (pose = await appel("/admin/atelier/relais", { a: ADRESSE })));
  assert.equal(pose.status, 200);
  assert.ok(!(await pose.text()).includes(ADRESSE));
  assert.ok(lignes.every((l) => !l.includes(ADRESSE))); // le journal de l'atelier dit le geste, jamais l'adresse
  assert.equal(o.stock.m.get("relais_adresse"), ADRESSE);
  const etat = await appel("/admin/atelier/base", undefined, "GET");
  const texte = await etat.text();
  assert.equal(JSON.parse(texte).relais.actif, true);
  assert.ok(!texte.includes(ADRESSE));
  assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST")).status, 200);
  assert.deepEqual([o.envoyes.length, o.envoyes[0].subject], [1, "Atelier : essai du relais des alertes"]);
  o.liaison.refuser = true;
  let echec;
  await journaux(async () => (echec = await appel("/admin/atelier/relais/essai", undefined, "POST")));
  assert.equal(echec.status, 502);
  assert.match(await echec.text(), /E_REFUS/);
  assert.equal((await appel("/admin/atelier/relais", { a: "" })).status, 200);
  assert.equal(o.stock.m.get("relais_adresse"), undefined);
  assert.equal((await appel("/admin/atelier/relais", undefined, "GET")).status, 404); // jamais lue par une route
});

test("les routes du relais : une erreur de l'objet rend 503, jamais une adresse refusée", async () => {
  const appels = [];
  const casse = { poserRelais: async () => { appels.push("poser"); throw new Error("méthode inconnue"); }, envoyerRelais: async () => { throw new Error("méthode inconnue"); } };
  const env = { ADMIN_TOKEN: "admin", ATELIER: { jurisdiction: () => ({ getByName: () => casse }) } };
  const appel = (chemin, corps, methode) =>
    recevoir(new Request(`https://porte.essai${chemin}`, { method: methode, headers: { authorization: "Bearer admin", "content-type": "application/json" },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) }), env);
  await journaux(async () => {
    assert.equal((await appel("/admin/atelier/relais", { a: "pas une adresse" }, "PUT")).status, 400);
    assert.deepEqual(appels, []); // refusée par la porte, sans réveiller l'objet
    assert.equal((await appel("/admin/atelier/relais", { a: ADRESSE }, "PUT")).status, 503);
    assert.equal((await appel("/admin/atelier/relais/essai", undefined, "POST")).status, 503);
  });
});
