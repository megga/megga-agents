// Le relevé des confirmations de D3 (décision 3 de Julien : une seconde au 95e centile, et les confirmations ratées),
// remonté sans le journal de Cloudflare : la console le rend sur /api/sante avec le jeton interne, la veille de l'objet le
// cumule (base_confirmations) et GET /admin/console/base le montre (sli.confirmations). La vraie classe ConsoleConteneur,
// un faux conteneur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { jetonInterne } from "../../../porte/src/agent.js";
import { BORNES_CONFIRMATION_MS, CONFIRMATIONS_JOURS, cumulerConfirmations, resumerConfirmations } from "../src/index.js";
import { ADMIN, muet, objet } from "./outils.js";

const SEAUX = BORNES_CONFIRMATION_MS.length + 1;
const MIDI = Date.UTC(2026, 11, 2, 12);
const JOUR = 86_400_000;
const jourDe = (t) => new Date(t).toISOString().slice(0, 10);

/** Un jour du relevé de la console, à partir de temps en ms (rangés comme la console les range) et de ratées. */
function jourDuReleve(jour, temps = [], ratees = 0) {
  const seaux = new Array(SEAUX).fill(0);
  for (const ms of temps) {
    const i = BORNES_CONFIRMATION_MS.findIndex((b) => ms <= b);
    seaux[i < 0 ? SEAUX - 1 : i]++;
  }
  return { jour, n: temps.length, seaux, max_ms: temps.length ? Math.max(...temps) : null, ratees };
}

const releve = (instance, ...jours) => ({ instance, jours });

test("les bornes des seaux sont celles de la console, avec une borne juste à 1000 ms", () => {
  const source = readFileSync(new URL("../../src/lib/donnees/recopie.ts", import.meta.url), "utf8");
  const m = /export const BORNES_CONFIRMATION_MS = \[([^\]]+)\] as const;/.exec(source);
  assert.ok(m, "les bornes dans console/src/lib/donnees/recopie.ts");
  assert.deepEqual(m[1].split(",").map((x) => Number(x.trim().replace(/_/g, ""))), [...BORNES_CONFIRMATION_MS]);
  assert.ok(BORNES_CONFIRMATION_MS.includes(1000));
  assert.deepEqual([...BORNES_CONFIRMATION_MS].sort((a, b) => a - b), [...BORNES_CONFIRMATION_MS]);
});

test("le cumul : un relevé de la même instance remplace le précédent, une instance neuve s'ajoute, jamais deux fois", () => {
  const j = jourDe(MIDI);
  let e = cumulerConfirmations(undefined, releve("a", jourDuReleve(j, [40, 60], 0)), MIDI);
  // Relue à la veille suivante : la console compte depuis son démarrage, le même relevé ne compte pas deux fois.
  e = cumulerConfirmations(e, releve("a", jourDuReleve(j, [40, 60], 0)), MIDI + 240_000);
  e = cumulerConfirmations(e, releve("a", jourDuReleve(j, [40, 60, 900], 1)), MIDI + 480_000);
  assert.deepEqual(resumerConfirmations(e).jours, [{ jour: j, n: 3, p95_ms: 900, max_ms: 900, ratees: 1 }]);
  // Un relevé en retard sur celui gardé (moins de mesures) : ignoré.
  e = cumulerConfirmations(e, releve("a", jourDuReleve(j, [40], 0)), MIDI + 500_000);
  assert.equal(resumerConfirmations(e).cumul.n, 3);
  // La console a redémarré (le relevé en mémoire est perdu) : une instance neuve, qui repart de zéro, s'ajoute.
  e = cumulerConfirmations(e, releve("b", jourDuReleve(j, [30], 2)), MIDI + 720_000);
  e = cumulerConfirmations(e, releve("b", jourDuReleve(j, [30, 35], 2)), MIDI + 960_000);
  assert.deepEqual(resumerConfirmations(e).jours, [{ jour: j, n: 5, p95_ms: 900, max_ms: 900, ratees: 3 }]);
  // Une lecture ratée (aucun relevé) ne change rien.
  assert.deepEqual(cumulerConfirmations(e, null, MIDI + 1_200_000), e);
});

test("le cumul refuse un relevé mal formé, et un jour hors d'hier à demain", () => {
  const j = jourDe(MIDI);
  const bon = jourDuReleve(j, [50]);
  const mauvais = [
    releve("a b", bon), // un identifiant hors de la forme
    releve("x".repeat(65), bon),
    { instance: "a", jours: "non" },
    releve("a", { ...bon, n: 2 }), // les seaux ne font pas n
    releve("a", { ...bon, seaux: bon.seaux.slice(1) }),
    releve("a", { ...bon, n: -1 }),
    releve("a", { ...bon, ratees: 1.5 }),
    releve("a", { ...bon, max_ms: "50" }),
    releve("a", { ...bon, jour: "02.12.2026" }),
    releve("a", jourDuReleve(jourDe(MIDI - 2 * JOUR), [50])),
    releve("a", jourDuReleve(jourDe(MIDI + 2 * JOUR), [50])),
    // Un maximum qui ne va pas avec les seaux : le 95e centile, borné par lui, mentirait.
    releve("a", { ...jourDuReleve(j, [20_000]), max_ms: 0 }),
    releve("a", { ...jourDuReleve(j, [20_000]), max_ms: null }),
    releve("a", { ...jourDuReleve(j, [40]), max_ms: 60 }),
    releve("a", { ...jourDuReleve(j, [40]), max_ms: 25 }),
    // Des comptes hors de toute mesure réelle : le cumul resterait inexact.
    releve("a", { ...jourDuReleve(j, []), ratees: Number.MAX_SAFE_INTEGER }),
  ];
  for (const r of mauvais) assert.deepEqual(cumulerConfirmations({}, r, MIDI), {}, JSON.stringify(r).slice(0, 80));
  // Au changement de mois, des jours bien écrits mais inexistants tombent entre hier et demain : refusés aussi.
  const premier = Date.UTC(2026, 11, 1, 12);
  for (const jour of ["2026-11-31", "2026-11-99"]) {
    assert.deepEqual(cumulerConfirmations({}, releve("a", jourDuReleve(jour, [50])), premier), {}, jour);
  }
  // Hier et demain sont permis : la veille d'après minuit lit encore la fin d'hier, et une horloge un peu en avance.
  const e = cumulerConfirmations({}, releve("a", jourDuReleve(jourDe(MIDI - JOUR), [50]), jourDuReleve(jourDe(MIDI + JOUR), [70])), MIDI);
  assert.deepEqual(Object.keys(e).sort(), [jourDe(MIDI - JOUR), jourDe(MIDI + JOUR)]);
});

test("le 95e centile au rang le plus proche, lu à la borne de son seau, jamais au-delà du maximum", () => {
  const j = jourDe(MIDI);
  const p95 = (temps) => resumerConfirmations(cumulerConfirmations({}, releve("a", jourDuReleve(j, temps)), MIDI)).cumul.p95_ms;
  // 20 mesures : la 19e. Une seule au-dessus d'une seconde : le seuil tient, lu exactement à la borne de 1000 ms.
  assert.equal(p95([...new Array(19).fill(1000), 5000]), 1000);
  // Deux au-dessus : le 95e centile passe la seconde.
  assert.equal(p95([...new Array(18).fill(980), 1100, 5000]), 1250);
  // Le seau au-delà de 10 s : le maximum.
  assert.equal(p95([12_000]), 12_000);
  // Jamais au-delà du maximum mesuré.
  assert.equal(p95([31, 32, 33]), 33);
  // Aucune mesure : pas de centile.
  const vide = resumerConfirmations(cumulerConfirmations({}, releve("a", jourDuReleve(j, [], 4)), MIDI));
  assert.deepEqual(vide.cumul, { depuis: j, n: 0, p95_ms: null, max_ms: null, ratees: 4 });
  assert.deepEqual(resumerConfirmations(undefined), { jours: [], cumul: { depuis: null, n: 0, p95_ms: null, max_ms: null, ratees: 0 } });
});

test("le cumul passe minuit, additionne les jours qui ne changent plus, oublie au-delà de 14 jours, et borne les instances", () => {
  const j0 = jourDe(MIDI);
  let e = cumulerConfirmations({}, releve("a", jourDuReleve(j0, [100, 200])), MIDI);
  // Après minuit, la console rend encore la fin d'hier, et le début d'aujourd'hui.
  const lendemain = MIDI + JOUR;
  const j1 = jourDe(lendemain);
  e = cumulerConfirmations(e, releve("a", jourDuReleve(j0, [100, 200, 300]), jourDuReleve(j1, [2000])), lendemain);
  const r = resumerConfirmations(e);
  assert.deepEqual(r.jours.map((x) => [x.jour, x.n]), [[j0, 3], [j1, 1]]);
  assert.deepEqual(r.cumul, { depuis: j0, n: 4, p95_ms: 2000, max_ms: 2000, ratees: 0 });
  // Deux jours plus tard, le premier ne change plus : ses relevés sont additionnés, le total ne bouge pas.
  e = cumulerConfirmations(e, null, MIDI + 2 * JOUR);
  assert.deepEqual(e[j0].instances, {});
  assert.equal(e[j0].anciens.n, 3);
  assert.deepEqual(resumerConfirmations(e).cumul, r.cumul);
  // Au-delà de 14 jours, oublié.
  e = cumulerConfirmations(e, null, MIDI + CONFIRMATIONS_JOURS * JOUR);
  assert.deepEqual(Object.keys(e), [j1]);
  // Trente redémarrages dans un jour : au plus 24 relevés gardés à part, les plus vieux additionnés, rien de perdu.
  let f = {};
  for (let i = 0; i < 30; i++) f = cumulerConfirmations(f, releve(`i${i}`, jourDuReleve(j0, [10 * (i + 1)], 1)), MIDI + i * 1000);
  assert.equal(Object.keys(f[j0].instances).length, 24);
  assert.ok(f[j0].instances.i29, "la dernière instance reste à part");
  assert.deepEqual(resumerConfirmations(f).cumul, { depuis: j0, n: 30, p95_ms: 300, max_ms: 300, ratees: 30 });
});

test("un jour gardé sans `instances` (ou qui n'est pas un objet) est réparé : le cumul repart", async () => {
  const j = jourDe(MIDI);
  for (const abime of [{ anciens: null }, { instances: null, anciens: null }, null, 5]) {
    const e = cumulerConfirmations({ [j]: abime }, releve("a", jourDuReleve(j, [40, 60], 1)), MIDI);
    assert.deepEqual(resumerConfirmations(e).cumul, { depuis: j, n: 2, p95_ms: 60, max_ms: 60, ratees: 1 }, JSON.stringify(abime));
  }
  // Un jour d'avant-hier abîmé ne bloque pas non plus l'addition des jours qui ne changent plus.
  assert.doesNotThrow(() => cumulerConfirmations({ [jourDe(MIDI - 3 * JOUR)]: null }, null, MIDI));
  // Par la veille : le cumul gardé abîmé, sli.confirmations n'est plus vide.
  const { o } = objet({ options: { sante: () => Response.json({ ok: true, revision: "x", base: { ecart_s: 0.1 }, confirmations: releve("a", jourDuReleve(j, [40], 0)) }) } });
  await o.recopie().activer(true);
  o.exporterSiDu = async () => null;
  await o.ctx.storage.put("base_confirmations", { [j]: { anciens: null } });
  await o.veiller(MIDI);
  assert.equal((await o.ctx.storage.get("base_sli")).confirmations.cumul.n, 1);
});

test("une confirmation ratée lève une alerte à chaque hausse du compte du jour, jamais à chaque veille", async () => {
  const j = jourDe(MIDI);
  let ratees = 0;
  const { o } = objet({ options: { sante: () => Response.json({ ok: true, revision: "x", base: { ecart_s: 0.1 }, confirmations: releve("a", jourDuReleve(j, [40], ratees)) }) } });
  await o.recopie().activer(true);
  o.exporterSiDu = async () => null;
  const alertes = async () => (await o.etat()).alertes.filter((a) => a.quoi === "recopie_confirmations");
  await o.veiller(MIDI);
  assert.equal((await alertes()).length, 0, "aucune ratée, aucune alerte");
  ratees = 2;
  await o.veiller(MIDI + 240_000);
  ratees = 2;
  await o.veiller(MIDI + 480_000);
  let a = await alertes();
  assert.equal(a.length, 1, "une hausse, une alerte, pas une de plus à la veille suivante");
  assert.equal(a[0].fois ?? 1, 1);
  assert.match(a[0].message, /^2 confirmation\(s\) ratée\(s\) le \d{4}-\d{2}-\d{2} \(2 de plus\)$/);
  // Un démarrage réussi de la console (resoudreAlertes) ne la lève pas : seule une personne l'acquitte.
  await o.resoudreAlertes();
  assert.equal((await alertes()).filter((x) => !x.resolue).length, 1, "toujours en cours après un démarrage réussi");
  ratees = 3;
  await o.veiller(MIDI + 720_000);
  a = await alertes();
  assert.equal(a.length, 2, "une nouvelle hausse, une nouvelle alerte");
  assert.match(a[1].message, /^3 confirmation\(s\) ratée\(s\) .* \(1 de plus\)$/);
});

test("un arrêt doux (le gel) : les confirmations relevées juste avant SIGTERM, jamais perdues", async () => {
  // Le relevé d'avant l'arrêt lit l'heure réelle (vider ne reçoit pas d'heure) : l'essai aussi.
  const t = Date.now();
  const j = jourDe(t);
  const temps = [40];
  const { o, journal } = objet({
    options: { sante: () => Response.json({ ok: true, revision: "x", base: { ecart_s: 0.1 }, confirmations: releve("avant", jourDuReleve(j, temps, 0)) }) },
  });
  await o.recopie().activer(true);
  o.exporterSiDu = async () => null;
  await o.fetch(new Request("https://console.megga.ai/"));
  await o.veiller(t);
  assert.equal((await o.ctx.storage.get("base_confirmations"))[j].instances.avant.n, 1);
  // Une confirmation de plus après la dernière veille, puis le gel : relevée avant que le processus s'arrête.
  temps.push(55);
  const santes = journal.santes;
  await muet(() => o.geler("essai"));
  assert.ok(journal.signaux.length >= 1, "la console s'est arrêtée");
  assert.equal(journal.santes, santes + 1, "un relevé, avant SIGTERM");
  assert.equal((await o.ctx.storage.get("base_confirmations"))[j].instances.avant.n, 2, "la confirmation d'après la veille n'est pas perdue");
  assert.equal((await o.base()).sli.confirmations.cumul.n, 2, "GET …/base la montre pendant le gel, sans attendre une veille");
});

test("un redémarrage : les confirmations relevées dans l'arrêt doux, l'écart relevé une seule fois pour la veille", async () => {
  // Le relevé d'avant l'arrêt lit l'heure réelle (vider ne reçoit pas d'heure) : l'essai aussi.
  const t = Date.now();
  const j = jourDe(t);
  let instance = "avant";
  const { o, journal } = objet({
    options: { sante: () => Response.json({ ok: true, revision: "x", base: { txid: 9, txid_recopie: 9, ecart_txid: 0, ecart_s: 0.1 }, confirmations: releve(instance, jourDuReleve(j, [40], 0)) }) },
  });
  await o.recopie().activer(true);
  o.exporterSiDu = async () => null;
  await o.fetch(new Request("https://console.megga.ai/"));
  await o.ctx.storage.put("a_redemarrer", true);
  const arreter = o.arreterEnDouceur.bind(o);
  o.arreterEnDouceur = async (...a) => {
    const r = await arreter(...a);
    instance = "apres"; // la console relancée compte depuis zéro, sous un identifiant neuf
    return r;
  };
  await muet(() => o.veiller(t));
  assert.ok(journal.signaux.length >= 1, "la console s'est arrêtée");
  const sli = await o.ctx.storage.get("base_sli");
  assert.equal(sli.confirmations.cumul.n, 2, "la confirmation d'avant l'arrêt n'est pas perdue");
  assert.equal(sli.ecart_recopie_s.echantillons + sli.ecart_recopie_s.rates, 1, "un seul relevé de l'écart");
});

test("la veille lit le relevé sur /api/sante avec le jeton interne, le cumule, et GET …/base le montre ; un relevé raté ne coûte que lui", async () => {
  const j = jourDe(MIDI);
  let corps = { ok: true, revision: "x", base: { txid: 9, txid_recopie: 9, ecart_txid: 0, ecart_s: 0.2 }, confirmations: releve("a", jourDuReleve(j, [40, 1200], 1)) };
  const { o, journal } = objet({ options: { sante: () => Response.json(corps) } });
  await o.recopie().activer(true);
  // Sans export dans cet essai : seul le relevé compte.
  o.exporterSiDu = async () => null;
  await o.veiller(MIDI);
  assert.equal(journal.santesJetons.at(-1), await jetonInterne(ADMIN, "console"));
  let sli = await o.ctx.storage.get("base_sli");
  assert.deepEqual(sli.confirmations.cumul, { depuis: j, n: 2, p95_ms: 1200, max_ms: 1200, ratees: 1 });
  assert.equal(sli.ecart_recopie_s.actuel, 0.2);
  // La veille suivante relit le même relevé : rien ne compte deux fois.
  await o.veiller(MIDI + 240_000);
  assert.equal((await o.ctx.storage.get("base_sli")).confirmations.cumul.n, 2);
  // Un redémarrage de la console : une instance neuve, ajoutée au cumul du jour gardé par l'objet.
  corps = { ...corps, confirmations: releve("b", jourDuReleve(j, [30])) };
  await o.veiller(MIDI + 480_000);
  sli = (await o.base()).sli;
  assert.deepEqual(sli.confirmations.jours, [{ jour: j, n: 3, p95_ms: 1200, max_ms: 1200, ratees: 1 }]);
  // Des nombres seulement : ni l'identifiant de l'instance, ni rien d'autre que des comptes et des durées.
  assert.doesNotMatch(JSON.stringify(sli.confirmations), /"a"|"b"|instance/);
  // Une santé sans relevé (une console d'avant ce relevé), ou un relevé mal formé : l'écart est relevé, le cumul reste.
  corps = { ok: true, revision: "x", base: { txid: 9, txid_recopie: 9, ecart_txid: 0, ecart_s: 0.3 } };
  await o.veiller(MIDI + 720_000);
  corps = { ...corps, confirmations: { instance: "c", jours: [{ jour: j, n: 5, seaux: [], max_ms: 1, ratees: 0 }] } };
  await o.veiller(MIDI + 960_000);
  sli = await o.ctx.storage.get("base_sli");
  assert.equal(sli.ecart_recopie_s.actuel, 0.3);
  assert.equal(sli.confirmations.cumul.n, 3);
  // Le stockage du cumul en panne : le relevé de l'écart passe quand même, et le cumul calculé reste lisible.
  const put = o.ctx.storage.put;
  o.ctx.storage.put = async (k, v) => {
    if (k === "base_confirmations") throw new Error("stockage en panne");
    return put(k, v);
  };
  corps = { ...corps, base: { ...corps.base, ecart_s: 0.5 } };
  const { lignes } = await muet(() => o.veiller(MIDI + 1_200_000));
  o.ctx.storage.put = put;
  sli = await o.ctx.storage.get("base_sli");
  assert.equal(sli.ecart_recopie_s.actuel, 0.5);
  assert.equal(sli.confirmations.cumul.n, 3);
  assert.ok(lignes.some((l) => /relevé des confirmations : Error/.test(l)));
  // La réponse de l'amorce (la base se prépare) n'est pas un relevé, même rendue en 200 : seul son en-tête l'écarte.
  const amorce = objet({
    options: {
      sante: () => new Response(JSON.stringify({ ok: false, confirmations: releve("z", jourDuReleve(j, [10])) }), { status: 200, headers: { "content-type": "application/json", "x-megga-amorce": "preparation" } }),
    },
  });
  await amorce.o.recopie().activer(true);
  amorce.o.exporterSiDu = async () => null;
  amorce.o.ctx.container.running = true;
  await muet(() => amorce.o.releverBase(MIDI));
  assert.equal((await amorce.o.ctx.storage.get("base_sli")).confirmations.cumul.n, 0);
});
