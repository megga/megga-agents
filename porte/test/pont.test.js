import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { AgentEurope } from "../src/agent.js";
import { declencher } from "../src/index.js";
import { attenteMs, passerLePont, reglage } from "../src/pont.js";

// Le pont avec le clone des gestionnaires, côté porte (src/pont.js, docs/pont-agent-clone.md, partie 5c) : ce qui part au
// clone et ce qui n'y part jamais, l'accusé selon le tableau du contrat, les essais qui s'espacent, l'effacement d'un visiteur.

const MINUTE = 60_000;
const CLE = "une-cle-du-pont-pour-les-essais-0123456789";
const REGLE = { CLE_PONT: CLE, CLONE_URL: "https://clone.exemple.ch" };
const ANNA = "+41790000002";
const PAUL = "+41790000077";
const REF = "K7Q.1766400000.3fa9c1d2";
const REF2 = "ZT4.1766400500.3fa9c1d2";
const question = (ref = REF, personne = ANNA, gestionnaire = "greg@agence.ch") => ({ ref, personne, gestionnaire, question: "La villa est-elle libre ?", nom: "Anna Essai", sujet: "la villa", langue: "fr" });

const vraiFetch = globalThis.fetch;
const vraieErreur = console.error;
const vraiJournal = console.log;
/** Le faux clone : ses appels, ses réponses par route, et ce que la porte a écrit dans ses journaux. */
let clone;
let sorties;
beforeEach(() => {
  sorties = [];
  console.error = (...a) => sorties.push(a.join(" "));
  console.log = (...a) => sorties.push(a.join(" "));
  clone = {
    appels: [], lies: ["greg@agence.ch"], reponses: [], liees: ["essai"], aRelever: [], refus: {}, pendant: {},
    de: (chemin) => clone.appels.filter((x) => x.chemin === chemin).map((x) => x.corps),
  };
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url);
    const cle = `${o.method ?? "GET"} ${u.pathname}`;
    clone.appels.push({ chemin: cle, url: String(url), corps: o.body ? JSON.parse(o.body) : null, entetes: o.headers, redirect: o.redirect });
    await clone.pendant[cle]?.();
    const refus = clone.refus[cle];
    if (refus === 0) throw new TypeError("réseau");
    if (refus) return Response.json({ erreur: "non" }, { status: refus });
    if (cle === "GET /pont/liens") return Response.json({ liees: clone.liees, aRelever: clone.aRelever });
    if (cle === "POST /pont/liens") return Response.json({ lies: clone.lies, muets: clone.muets ?? 0 });
    if (cle === "POST /pont/questions") return Response.json({ etat: "recue" }, { status: 202 });
    if (cle === "GET /pont/reponses") return Response.json({ reponses: clone.reponses });
    return new Response(null, { status: 204 });
  };
});
afterEach(() => {
  globalThis.fetch = vraiFetch;
  console.error = vraieErreur;
  console.log = vraiJournal;
});

/** L'objet d'une entreprise : son stockage, son conteneur et le noyau qui y répond. */
function objet({ running = true, env = REGLE } = {}) {
  const stock = new Map([["recopie", { active: true }], ["activite_le", Date.now() - MINUTE]]);
  const noyau = { appels: [], ouvertes: [], closes: [], reponse: () => Response.json({ etat: "remise" }), questions: null, effacer: null };
  let alarme = null;
  const conteneur = {
    running,
    setInactivityTimeout: async () => {},
    getTcpPort: () => ({
      fetch: async (u, o = {}) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        const corps = o.body ? JSON.parse(o.body) : null;
        noyau.appels.push({ chemin, corps, jeton: o.headers?.["x-megga-interne"] });
        if (chemin === "/interne/pont/questions") return noyau.questions ? noyau.questions() : Response.json({ ouvertes: noyau.ouvertes, closes: noyau.closes });
        if (chemin === "/interne/pont/reponse") return noyau.reponse(corps);
        if (chemin === "/interne/effacer") return Response.json({ tables: { megga_questions: 1 }, confirme: true });
        return new Response("{}");
      },
    }),
  };
  const ctx = {
    id: { name: "essai", toString: () => "essai" },
    blockConcurrencyWhile: (f) => f(),
    storage: {
      getAlarm: async () => alarme,
      setAlarm: async (t) => void (alarme = t),
      get: async (k) => structuredClone(stock.get(k)),
      put: async (k, v) => void stock.set(k, structuredClone(v)),
      delete: async (k) => stock.delete(k),
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
    container: conteneur,
  };
  const ANNUAIRE = { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }), first: async () => null, all: async () => ({ results: [] }) }) }), batch: async () => [] };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE, ...env });
  let reveils = 0;
  a.demarrer = async () => {
    if (!conteneur.running) reveils++;
    conteneur.running = true;
  };
  const lus = () => noyau.appels.filter((x) => x.chemin === "/interne/pont/questions").length;
  const remises = () => noyau.appels.filter((x) => x.chemin === "/interne/pont/reponse").map((x) => x.corps);
  return { a, stock, noyau, conteneur, reveils: () => reveils, lus, remises, passe: (x = {}) => a.passerLePont({ liee: true, aRelever: true, ...x }) };
}
const DEPOTS = "POST /pont/questions";
const ACCUSES = "POST /pont/reponses/acquitter";
const EFFACES = "POST /pont/questions/effacer";

test("sans clé, avec une clé trop courte ou sans adresse en https : rien ne se passe, sans erreur", async () => {
  for (const env of [{}, { CLE_PONT: CLE }, { CLONE_URL: REGLE.CLONE_URL }, { ...REGLE, CLE_PONT: "courte" }, { ...REGLE, CLONE_URL: "http://clone.exemple.ch" }, { ...REGLE, CLONE_URL: "pas une adresse" }]) {
    assert.equal(reglage(env), null);
    assert.equal(await passerLePont(env), null);
    const attendus = [];
    declencher({}, env, { waitUntil: (p) => attendus.push(p) });
    assert.equal(attendus.length, 3); // les alertes, leur relais, les recharges : rien de plus
    const o = objet({ env });
    o.noyau.ouvertes = [question()];
    assert.equal(await o.passe(), null);
    await o.a.effacerPersonne(ANNA);
    assert.equal(o.lus(), 0);
  }
  assert.deepEqual(clone.appels, []);
  assert.deepEqual(sorties.filter((x) => /pont/.test(x)), []);
});

test("le déclencheur ne visite que les entreprises qui ont quelque chose à faire, et l'une en panne ne retient pas les autres", async () => {
  clone.liees = ["liee", "en-panne", "eteinte"];
  clone.aRelever = ["a-relever", "liee", "../megga"];
  const visites = [];
  const env = {
    ...REGLE,
    ANNUAIRE: { prepare: () => ({ all: async () => ({ results: [["en-panne", 1], ["a-relever", 1], ["eteinte", 0], ["liee", 1], ["sans-lien", 1]].map(([id, actif]) => ({ id, actif, zone: "europe" })) }) }) },
    AGENTS_EUROPE: { jurisdiction: () => ({ getByName: (id) => ({ passerLePont: async (x) => (visites.push([id, x]), id === "en-panne" ? Promise.reject(new Error("panne")) : null) }) }) },
  };
  const attendus = [];
  declencher({}, env, { waitUntil: (p) => attendus.push(p) });
  assert.equal(attendus.length, 4);
  await Promise.all(attendus);
  assert.deepEqual(Object.fromEntries(visites), {
    "en-panne": { liee: true, aRelever: false }, "a-relever": { liee: false, aRelever: true }, liee: { liee: true, aRelever: true }, eteinte: { liee: false, aRelever: false },
  });
  assert.equal(clone.appels[0].entetes.authorization, `Bearer ${CLE}`);
  assert.equal(clone.appels[0].redirect, "manual");
  // Le clone injoignable : aucune entreprise n'est visitée.
  visites.length = 0;
  clone.refus["GET /pont/liens"] = 0;
  await passerLePont(env);
  clone.refus["GET /pont/liens"] = 503;
  await passerLePont(env);
  assert.deepEqual(visites, []);
});

test("une question part une seule fois, vers le seul gestionnaire lié, sans le numéro du visiteur", async () => {
  const o = objet();
  o.noyau.ouvertes = [{ ...question(), champ_neuf: "à ne pas envoyer" }, question(REF2, PAUL, "sans-lien@agence.ch")];
  assert.deepEqual(await o.passe(), { effacees: 0, relevees: 0, deposees: 1, fermees: 0 });
  // Les liens d'abord, avec les seules adresses.
  assert.deepEqual(clone.de("POST /pont/liens"), [{ client: "essai", gestionnaires: ["greg@agence.ch", "sans-lien@agence.ch"] }]);
  assert.ok(clone.appels.findIndex((x) => x.chemin === "POST /pont/liens") < clone.appels.findIndex((x) => x.chemin === DEPOTS));
  assert.deepEqual(clone.de(DEPOTS), [{ client: "essai", gestionnaire: "greg@agence.ch", ref: REF, question: "La villa est-elle libre ?", nom: "Anna Essai", sujet: "la villa", langue: "fr" }]);
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 1);
  const parti = JSON.stringify(clone.appels);
  assert.ok(!parti.includes(ANNA.slice(1)) && !parti.includes(PAUL.slice(1)));
  // Ni dans le stockage de l'objet, ni dans les journaux : aucun numéro, aucun texte, aucune adresse.
  for (const trace of [JSON.stringify([...o.stock]), sorties.join("\n")]) for (const x of [ANNA.slice(1), PAUL.slice(1), "villa", "greg@"]) assert.ok(!trace.includes(x), x);
  assert.equal(o.noyau.appels.find((x) => x.chemin === "/interne/pont/questions").jeton, await o.a.jeton());
});

test("le clone ne dit pas qui est lié : aucune question ne part", async () => {
  for (const refus of [0, 500, 401]) {
    clone.refus["POST /pont/liens"] = refus;
    const o = objet();
    o.noyau.ouvertes = [question()];
    await o.passe();
  }
  assert.deepEqual(clone.de(DEPOTS), []);
});

test("éteinte ou gelée, l'entreprise ne dépose rien", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  await o.passe({ liee: false });
  o.stock.set("gel", { depuis: 1 });
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  await o.passe();
  assert.equal(o.lus(), 0);
  assert.deepEqual(o.remises(), []);
  assert.deepEqual(clone.de(DEPOTS), []);
});

test("le tableau du contrat : l'accusé part pour ce qui est arrivé à sa fin, pas pour un envoi en échec", async () => {
  const cas = [
    [() => Response.json({ etat: "remise" }), true], [() => Response.json({ etat: "gardee" }), true],
    [() => Response.json({ etat: "deja" }), true], [() => Response.json({ etat: "inconnue" }), true, true],
    [() => Response.json({ etat: "incertaine" }), true, true],
    [() => Response.json({ erreur: "trop long" }, { status: 400 }), true, true],
    [() => Response.json({ erreur: "introuvable" }, { status: 404 }), true, true],
    // Une image d'avant le pont n'a pas la route : ce 404-là ne fait pas perdre une réponse validée.
    [() => Response.json({ detail: "Not Found" }, { status: 404 }), false],
    [() => Response.json({ erreur: "envoi impossible" }, { status: 503 }), false], [() => new Response("", { status: 401 }), false],
    [() => Response.json({ etat: "autre" }), false], [() => Promise.reject(new Error("coupé")), false],
  ];
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui, elle est libre." }];
  for (const [i, [reponse, accuse, alerte]] of cas.entries()) {
    clone.appels.length = 0;
    const o = objet();
    o.noyau.reponse = reponse;
    await o.passe();
    assert.deepEqual(o.remises(), [{ ref: REF, reponse: "Oui, elle est libre." }], `cas ${i}`);
    assert.deepEqual(clone.de(ACCUSES), accuse ? [{ client: "essai", refs: [REF] }] : [], `cas ${i}`);
    const alertes = (o.stock.get("alertes") ?? []).filter((x) => x.quoi === "pont");
    assert.equal(alertes.length, alerte ? 1 : 0, `cas ${i}`);
    // Le conteneur qui répond de nouveau ne la lève pas : quelqu'un doit la lire.
    await o.a.resoudreAlertes();
    assert.ok((o.stock.get("alertes") ?? []).every((x) => x.quoi !== "pont" || !x.resolue), `cas ${i}`);
    assert.ok(!JSON.stringify(alertes).includes("libre"));
  }
});

test("un état sans réponse s'accuse sans réveiller le conteneur", async () => {
  const o = objet({ running: false });
  o.stock.set("pont_lu_le", Date.now());
  clone.reponses = ["refusee", "expiree", "fermee", "indisponible"].map((etat, i) => ({ ref: `Q${i}.1.00000000`, etat }));
  await o.passe();
  assert.equal(clone.de(ACCUSES)[0].refs.length, 4);
  assert.equal(o.reveils(), 0);
  assert.deepEqual(o.remises(), []);
});

test("un envoi en échec se rapporte de plus en plus tard, puis l'attente s'oublie quand il passe", async () => {
  assert.deepEqual([1, 2, 3, 4, 5, 50].map((n) => attenteMs(n) + 30_000), [5, 10, 20, 40, 60, 60].map((x) => x * MINUTE));
  const o = objet();
  o.noyau.reponse = () => Response.json({ erreur: "envoi impossible" }, { status: 503 });
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  await o.passe();
  await o.passe(); // trop tôt : pas rapportée
  assert.equal(o.remises().length, 1);
  const cle = `pont_attente:${REF}`;
  for (const n of [2, 3]) {
    o.stock.set(cle, { ...o.stock.get(cle), jusqua: Date.now() - 1 });
    await o.passe();
    assert.equal(o.remises().length, n);
    assert.equal(o.stock.get(cle).n, n);
    assert.ok(o.stock.get(cle).jusqua > Date.now() + attenteMs(n) - 5000);
  }
  // Une autre réponse n'attend pas la première.
  clone.reponses.push({ ref: REF2, etat: "repondue", reponse: "Non." });
  o.noyau.reponse = () => Response.json({ etat: "remise" });
  await o.passe();
  assert.deepEqual(clone.de(ACCUSES).at(-1), { client: "essai", refs: [REF2] });
  o.stock.set(cle, { ...o.stock.get(cle), jusqua: Date.now() - 1 });
  await o.passe();
  assert.ok(clone.de(ACCUSES).at(-1).refs.includes(REF));
  assert.equal(o.stock.has(cle), false);
});

test("un envoi peut-être arrivé attend une heure avant son seul autre essai", async () => {
  const o = objet();
  o.noyau.reponse = () => Response.json({ erreur: "envoi impossible", incertain: true }, { status: 503 });
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  await o.passe();
  const { n, jusqua } = o.stock.get(`pont_attente:${REF}`);
  assert.equal(n, 1);
  assert.ok(jusqua > Date.now() + 59 * MINUTE && jusqua <= Date.now() + 60 * MINUTE);
  assert.deepEqual(clone.de(ACCUSES), []);
});

test("un envoi en échec depuis trois jours se signale une fois, et la réponse reste rapportée", async () => {
  const o = objet();
  o.noyau.reponse = () => Response.json({ erreur: "envoi impossible" }, { status: 503 });
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  const cle = `pont_attente:${REF}`;
  const alertes = () => (o.stock.get("alertes") ?? []).filter((x) => x.quoi === "pont");
  await o.passe();
  assert.equal(alertes().length, 0);
  for (const n of [2, 3]) {
    o.stock.set(cle, { ...o.stock.get(cle), jusqua: 0, quand: Date.now() - 73 * 60 * MINUTE });
    await o.passe();
    assert.equal(o.remises().length, n);
    assert.equal(alertes().length, 1);
    assert.equal(alertes()[0].fois ?? 1, 1);
  }
  assert.deepEqual(clone.de(ACCUSES), []);
});

test("le visiteur effacé pendant la remise : « inconnue » ne lève aucune alerte", async () => {
  const o = objet();
  o.noyau.reponse = () => {
    o.stock.set(`pont_effacer:${REF}`, { quand: Date.now(), depot: 0 });
    return Response.json({ etat: "inconnue" });
  };
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  await o.passe();
  assert.equal(o.remises().length, 1);
  assert.deepEqual((o.stock.get("alertes") ?? []).filter((x) => x.quoi === "pont"), []);
});

test("l'accusé perdu : la réponse est rapportée de nouveau, et le noyau dit « deja »", async () => {
  const o = objet();
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  clone.refus[ACCUSES] = 500;
  await o.passe();
  delete clone.refus[ACCUSES];
  o.noyau.reponse = () => Response.json({ etat: "deja" });
  await o.passe();
  assert.equal(o.remises().length, 2);
  assert.equal(clone.de(ACCUSES).length, 2);
});

test("réglée ailleurs, une question déposée se ferme une fois ; une question jamais déposée ne se ferme pas", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  await o.passe();
  Object.assign(o.noyau, { ouvertes: [], closes: [REF, REF2] });
  assert.equal((await o.passe()).fermees, 1);
  await o.passe();
  assert.deepEqual(clone.de("POST /pont/questions/fermer"), [{ client: "essai", ref: REF }]);
  // Rouverte chez l'entreprise (une base restaurée) : elle ne se dépose pas une seconde fois.
  Object.assign(o.noyau, { ouvertes: [question()], closes: [] });
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 1);
});

test("un conteneur endormi ne se réveille que pour une conversation pas encore lue, et une panne espace les réveils", async () => {
  const o = objet({ running: false });
  await o.passe();
  assert.equal(o.reveils(), 1); // sa dernière conversation n'avait pas été lue
  o.conteneur.running = false;
  await o.passe();
  assert.equal(o.reveils(), 1);
  // Une conversation de plus, le clone en panne au dépôt : réveillé une fois, puis plus tard seulement.
  o.stock.set("activite_le", Date.now() + 1000);
  o.noyau.ouvertes = [question()];
  clone.refus[DEPOTS] = 500;
  await o.passe();
  assert.equal(o.reveils(), 2);
  o.conteneur.running = false;
  await o.passe();
  assert.equal(o.reveils(), 2);
  // L'attente finie et le clone revenu : la question part.
  o.stock.set("pont_panne", { n: 1, jusqua: Date.now() - 1 });
  delete clone.refus[DEPOTS];
  assert.equal((await o.passe()).deposees, 1);
  assert.equal(o.stock.has("pont_panne"), false);
});

test("un dépôt refusé pour de bon ne se rejoue pas ; au plafond du jour, une heure plus tard", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  clone.refus[DEPOTS] = 429;
  await o.passe();
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 1);
  const cle = `pont_question:${REF}`;
  o.stock.set(cle, { ...o.stock.get(cle), apres: Date.now() - 1 });
  clone.refus[DEPOTS] = 400;
  await o.passe();
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 2);
});

test("une question qui attend se relit à son heure, conteneur endormi et sans nouvelle conversation", async () => {
  for (const attente of ["plafond", "muet"]) {
    const o = objet({ running: false });
    clone.appels.length = 0;
    o.noyau.ouvertes = [question()];
    if (attente === "plafond") clone.refus[DEPOTS] = 429;
    else Object.assign(clone, { lies: [], muets: 1 });
    await o.passe();
    assert.equal(o.reveils(), 1, attente);
    const heure = o.stock.get("pont_relire");
    assert.ok(heure > Date.now() + 25 * MINUTE && heure <= Date.now() + 60 * MINUTE, attente);
    // Avant l'heure, il dort.
    o.conteneur.running = false;
    await o.passe();
    assert.equal(o.reveils(), 1, attente);
    // À l'heure dite, le clone revenu : la question part, et plus rien ne le réveille.
    delete clone.refus[DEPOTS];
    Object.assign(clone, { lies: ["greg@agence.ch"], muets: 0 });
    o.stock.set("pont_relire", Date.now() - 1);
    const cle = `pont_question:${REF}`;
    if (o.stock.has(cle)) o.stock.set(cle, { ...o.stock.get(cle), apres: Date.now() - 1 });
    assert.equal((await o.passe()).deposees, 1, attente);
    assert.equal(o.reveils(), 2, attente);
    assert.equal(o.stock.has("pont_relire"), false, attente);
    o.conteneur.running = false;
    await o.passe();
    assert.equal(o.reveils(), 2, attente);
  }
});

test("relue avant l'heure pour une autre raison, une question au plafond garde son heure", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  clone.refus[DEPOTS] = 429;
  await o.passe();
  const heure = o.stock.get("pont_relire");
  await o.passe();
  assert.equal(o.stock.get("pont_relire"), heure);
  assert.equal(clone.de(DEPOTS).length, 1);
});

test("le visiteur effacé : ses questions et elles seules sont effacées chez le clone, tout de suite", async () => {
  const o = objet();
  o.noyau.ouvertes = [question(), question(REF2, PAUL)];
  await o.passe();
  await o.a.effacerPersonne(ANNA);
  assert.deepEqual(clone.de(EFFACES), [{ client: "essai", refs: [REF] }]);
  assert.equal(o.stock.has(`pont_effacer:${REF}`), false);
  assert.ok(o.noyau.appels.some((x) => x.chemin === "/interne/effacer"));
  // Même si le noyau la montrait encore, elle ne repart pas.
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 2);
});

test("le clone en panne ou la cellule gelée : l'effacement attend, et part au passage suivant", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  await o.passe();
  clone.refus[EFFACES] = 500;
  const r = await o.a.effacerPersonne(ANNA);
  assert.equal(r.faite, true); // la base, elle, est effacée
  clone.refus[EFFACES] = 0;
  await o.passe();
  // Sa réponse, validée entre-temps, ne part pas.
  clone.reponses = [{ ref: REF, etat: "repondue", reponse: "Oui." }];
  await o.passe();
  assert.deepEqual(o.remises(), []);
  delete clone.refus[EFFACES];
  clone.appels.length = 0;
  o.stock.set("gel", { depuis: 1 });
  assert.equal((await o.passe({ liee: false, aRelever: false })).effacees, 1);
  assert.deepEqual(clone.de(EFFACES), [{ client: "essai", refs: [REF] }]);
  assert.equal(o.stock.has(`pont_effacer:${REF}`), false);
  // Gelée au moment de la demande : inscrite, et partie au clone quand même.
  const g = objet();
  g.noyau.ouvertes = [question()];
  await g.passe();
  g.stock.set("gel", { depuis: 1 });
  clone.appels.length = 0;
  assert.equal((await g.a.effacerPersonne(ANNA)).faite, false);
  assert.equal(clone.de(EFFACES).length, 1);
});

test("effacé pendant un passage : la question lue ne part plus, ou elle est effacée avant la fin du passage", async () => {
  // Entre la lecture des questions et leur dépôt.
  const o = objet();
  o.noyau.ouvertes = [question()];
  clone.pendant["POST /pont/liens"] = () => o.a.effacerPersonne(ANNA);
  await o.passe();
  assert.deepEqual(clone.de(DEPOTS), []);
  // Pendant le dépôt lui-même.
  clone.pendant = {};
  clone.appels.length = 0;
  const p = objet();
  p.noyau.ouvertes = [question()];
  clone.pendant[DEPOTS] = () => p.a.effacerPersonne(ANNA);
  await p.passe();
  const ordre = clone.appels.map((x) => x.chemin);
  assert.ok(ordre.indexOf(EFFACES) > ordre.indexOf(DEPOTS));
  assert.deepEqual(clone.de(EFFACES).at(-1), { client: "essai", refs: [REF] });
});

test("un dépôt dont la réponse s'est perdue : l'effacement est redemandé tant qu'il peut encore arriver", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  clone.refus[DEPOTS] = 0;
  await o.passe();
  await o.a.effacerPersonne(ANNA);
  const cle = `pont_effacer:${REF}`;
  assert.equal(o.stock.has(cle), true);
  o.stock.set(cle, { ...o.stock.get(cle), depot: Date.now() - 3 * MINUTE });
  await o.passe();
  assert.equal(o.stock.has(cle), false);
  delete clone.refus[DEPOTS];
  await o.passe();
  assert.equal(clone.de(DEPOTS).length, 1); // le premier essai seulement
});

test("deux passages en même temps : un seul travaille ; ce qui a plus de dix jours s'oublie", async () => {
  const o = objet();
  o.noyau.ouvertes = [question()];
  o.stock.set("pont_question:VIEUX.1.00000000", { e: "x", quand: Date.now() - 11 * 24 * 60 * MINUTE, depose: true });
  const [un, deux] = await Promise.all([o.passe(), o.passe()]);
  assert.deepEqual([un.deposees, deux], [1, null]);
  assert.equal(clone.de(DEPOTS).length, 1);
  assert.equal(o.stock.has("pont_question:VIEUX.1.00000000"), false);
});
