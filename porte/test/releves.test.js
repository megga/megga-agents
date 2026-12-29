// Le relevé chiffré (20.11.2026) : rangé par l'objet de chaque client, lu d'un coup par la console de MEGGA.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { AgentEurope, Atelier } from "../src/agent.js";
import { idValide } from "../src/annuaire.js";
import { recevoir } from "../src/index.js";
import { CLE_ATELIER, CLIENTS_PAR_PAGE, JOURS_RELEVE_MAX, RELEVE_MS, joursARelire, lireReleves, nettoyer, ranger, releverSiDu } from "../src/releves.js";

const AUJOURDHUI = new Date().toISOString().slice(0, 10);
const NUMERO = "+41790000000";

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_annuaire.sql", "0002_versions.sql", "0003_sans_whatsapp.sql", "0004_releves.sql"]) {
    db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
  }
  db.prepare("INSERT INTO clients (id, numero_id, zone, config, version) VALUES (?, ?, ?, ?, ?)").run("essai", "100000000000001", "europe", "{}", 3);
  db.prepare("INSERT INTO clients (id, numero_id, zone, config, version) VALUES (?, ?, ?, ?, ?)").run("muet", "100000000000002", "etats-unis", "{}", 1);
  const requete = (sql, args = []) => ({
    bind: (...a) => requete(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => requete(sql), brut: db };
}

const jour = (tours) => ({
  tours, tours_api: 0, tours_en_echec: 0, secours: 0, personnes: 1,
  modeles: { "claude-sonnet-5-5": { fournisseur: "Anthropic", tours, entree: 100, sortie: 10, cache_lecture: 0, cache_ecriture: 0 } },
  journal: { tour_echec: { nombre: 0, quantite: 0 } },
  delais: { lecture: { nombre: 1, moyenne: 2.5 }, reponse: { nombre: 1, moyenne: 8 }, lentes: 0 },
});
const RELEVE = { forme: 1, image: { version: "0.7.0", revision: "dede0e8" }, rappels_en_attente: 2, derniere_activite: 1795000000, jours: { [AUJOURDHUI]: jour(4) } };

test("le relevé est reconstruit champ par champ : rien de privé ne passe", () => {
  const sale = structuredClone(RELEVE);
  sale.personne = NUMERO;
  sale.messages = ["Bonjour Greg"];
  sale.image.revision = NUMERO;
  const j = sale.jours[AUJOURDHUI];
  j.conversations = [{ personne: NUMERO, texte: "Bonjour" }];
  j.modeles[NUMERO] = { fournisseur: "Greg Dupont +33 6 12 34 56 78", tours: 1 };
  j.modeles["claude-sonnet-5-5"].fournisseur = "<script>";
  j.journal["Bonjour Greg"] = { nombre: 1, quantite: 1 };
  j.journal.tour_echec.detail = "RuntimeError chez +41790000000";
  j.tours = "dix";
  sale.jours["pas un jour"] = jour(1);
  const propre = nettoyer(sale);
  const texte = JSON.stringify(propre);
  for (const prive of ["4179", "Greg", "Bonjour", "RuntimeError", "script", "dix"]) assert.ok(!texte.includes(prive), prive);
  assert.equal(propre.jours[AUJOURDHUI].tours, 0);
  assert.equal(propre.jours[AUJOURDHUI].modeles["claude-sonnet-5-5"].fournisseur, null);
  assert.deepEqual(Object.keys(propre.jours), [AUJOURDHUI]);
  assert.deepEqual(propre.image, { version: "0.7.0", revision: null });
  // Un modèle au nom non permis garde ses jetons, sous « inconnu », sans son nom ni son fournisseur.
  assert.deepEqual(propre.jours[AUJOURDHUI].modeles.inconnu, { fournisseur: null, tours: 1, entree: 0, sortie: 0, cache_lecture: 0, cache_ecriture: 0 });
  const point = nettoyer({ ...RELEVE, jours: { [AUJOURDHUI]: { ...jour(1), modeles: { "?": { tours: 2, entree: 50 }, "inconnu": { entree: 5 } } } } });
  assert.deepEqual(point.jours[AUJOURDHUI].modeles, { inconnu: { fournisseur: null, tours: 2, entree: 55, sortie: 0, cache_lecture: 0, cache_ecriture: 0 } });
});

test("les outils et les délais : des noms d'outil permis et des nombres, rien d'autre", () => {
  const j = {
    ...jour(3),
    outils: {
      rappeler: { appels: 3, echecs: 1, duree: 1.5, mesures: 3, arguments: "relancer Greg" },
      "Greg +41790000000": { appels: 2, echecs: 0, duree: 0.2, mesures: 2 },
      "<script>": { appels: "beaucoup" },
    },
    delais: { lecture: { nombre: 2, moyenne: 3, mediane: 2.5, p95: 4 }, reponse: { nombre: 2, moyenne: 9, mediane: "trop longtemps", p95: 12 }, lentes: 0 },
  };
  const p = nettoyer({ ...RELEVE, jours: { [AUJOURDHUI]: j } }).jours[AUJOURDHUI];
  assert.deepEqual(p.outils, { rappeler: { appels: 3, echecs: 1, duree: 1.5, mesures: 3 }, autre: { appels: 2, echecs: 0, duree: 0.2, mesures: 2 } });
  assert.deepEqual(p.delais.lecture, { nombre: 2, moyenne: 3, mediane: 2.5, p95: 4 });
  assert.deepEqual(p.delais.reponse, { nombre: 2, moyenne: 9, mediane: 0, p95: 12 });
  const texte = JSON.stringify(p);
  for (const prive of ["Greg", "4179", "script", "relancer", "longtemps"]) assert.ok(!texte.includes(prive), prive);
  // Un relevé d'avant (sans outils ni centiles) reste lisible.
  assert.deepEqual(nettoyer(RELEVE).jours[AUJOURDHUI].delais.reponse, { nombre: 1, moyenne: 8, mediane: null, p95: null });
});

test("un relevé sans la forme attendue est refusé", () => {
  assert.equal(nettoyer(null), null);
  assert.equal(nettoyer({ ...RELEVE, forme: 2 }), null);
  assert.equal(nettoyer({ ...RELEVE, jours: { hier: jour(1) } }), null);
});

test("ranger puis lire : un rang par jour, l'état, et les clients sans relevé", async () => {
  const db = d1();
  const maintenant = Date.now();
  await ranger(db, "essai", nettoyer(RELEVE), { demarre: true, alertes: [{ quand: maintenant - 1000, quoi: "releve", message: "secret", resolue: null }] }, maintenant);
  await ranger(db, "essai", nettoyer({ ...RELEVE, jours: { [AUJOURDHUI]: jour(6) } }), { demarre: true, alertes: [] }, maintenant + 1);
  const ancien = new Date(maintenant - 500 * 86400 * 1000).toISOString().slice(0, 10);
  db.brut.prepare("INSERT INTO releves (client, jour, chiffres, maj_le) VALUES ('essai', ?, '{}', 1)").run(ancien);
  await ranger(db, "essai", nettoyer(RELEVE), { demarre: true, alertes: [] }, maintenant + 2);
  assert.equal(db.brut.prepare("SELECT count(*) AS n FROM releves WHERE jour = ?").get(ancien).n, 0); // plus de 400 jours : effacé
  const lu = await lireReleves(db, 7, "", maintenant);
  const [essai, muet] = lu.clients;
  assert.equal(essai.id, "essai");
  assert.equal(essai.jours[AUJOURDHUI].tours, 4);
  assert.equal(essai.releve_le, maintenant + 2);
  assert.deepEqual(essai.etat.image, { version: "0.7.0", revision: "dede0e8" });
  assert.equal(essai.etat.rappels_en_attente, 2);
  assert.deepEqual([muet.id, muet.etat, muet.releve_le, muet.jours], ["muet", null, null, {}]);
  // L'état rangé ne garde que le genre et l'heure des pannes : pas leur message.
  await ranger(db, "essai", nettoyer(RELEVE), { demarre: true, alertes: [{ quand: maintenant, quoi: "releve", message: "secret", resolue: null }, { quand: maintenant, quoi: "pont", message: "peut-être arrivée", resolue: null }] }, maintenant + 3);
  const etat = (await lireReleves(db, 7, "", maintenant)).clients[0].etat;
  assert.deepEqual(etat.pannes_en_cours, [{ quoi: "releve", quand: maintenant }]); // « pont » n'est pas une panne du conteneur
  assert.equal(etat.pannes_24h, 1);
  assert.ok(!JSON.stringify(etat).includes("secret"));
});

// Un faux objet de client : stockage, et le conteneur qui rend son relevé.
function objet(env, reponse = () => Response.json(RELEVE)) {
  const stock = new Map([["recopie", { active: true }]]); // une cellule sur l'option B (Neon est retiré)
  const vus = [];
  const port = {
    fetch: async (u, o = {}) => {
      vus.push([new URL(u).pathname + new URL(u).search, o.headers?.["x-megga-interne"] ?? null]);
      if (new URL(u).pathname === "/interne/rappels") return Response.json({ prochain: null });
      return new URL(u).pathname === "/interne/releve" ? reponse() : new Response("ok");
    },
  };
  const ctx = {
    id: { name: "essai" },
    blockConcurrencyWhile: (f) => f(),
    storage: {
      getAlarm: async () => null,
      setAlarm: async () => {},
      get: async (k) => stock.get(k),
      put: async (k, v) => stock.set(k, v),
      delete: async (k) => stock.delete(k),
      // Comme le stockage d'un objet : lister par préfixe (le registre d'effacements, phase 3).
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
    container: { running: true, setInactivityTimeout: async () => {}, getTcpPort: () => port },
  };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ...env });
  a.demarrer = async () => {};
  return { a, port, vus, stock };
}

test("un relevé au plus par quart d'heure, avec le jeton interne ; le premier reprend deux semaines", async () => {
  const db = d1();
  const { a, port, vus } = objet({ ANNUAIRE: db });
  const t = Date.now();
  assert.equal(await releverSiDu(a, port, "jeton", t), true);
  assert.deepEqual(vus, [[`/interne/releve?jours=${JOURS_RELEVE_MAX}`, "jeton"]]);
  assert.equal(await releverSiDu(a, port, "jeton", t + RELEVE_MS - 1), false);
  assert.equal(await releverSiDu(a, port, "jeton", t + RELEVE_MS), true);
  assert.equal(vus.at(-1)[0], "/interne/releve?jours=2");
  assert.equal((await lireReleves(db, 1)).clients[0].releve_le, t + RELEVE_MS);
});

test("après une absence, les jours manqués sont relus (deux semaines au plus)", () => {
  const jour = 86400000;
  const midi = Math.floor(Date.now() / jour) * jour + jour / 2;
  assert.equal(joursARelire(midi - 3600000, midi), 2);
  assert.equal(joursARelire(midi - jour, midi), 2);
  assert.equal(joursARelire(midi - 3 * jour, midi), 4);
  assert.equal(joursARelire(midi - 60 * jour, midi), JOURS_RELEVE_MAX);
  assert.equal(joursARelire(undefined, midi), JOURS_RELEVE_MAX);
});

test("un relevé en échec ne range rien, reste hors des pannes, et ne se retente qu'au quart d'heure suivant", async () => {
  const db = d1();
  const { a, port, vus, stock } = objet({ ANNUAIRE: db }, () => new Response("panne", { status: 500 }));
  const t = Date.now();
  assert.equal(await releverSiDu(a, port, "jeton", t), false);
  assert.equal(await releverSiDu(a, port, "jeton", t + 1), false);
  assert.equal(vus.length, 1);
  assert.equal(await releverSiDu(a, port, "jeton", t + RELEVE_MS), false);
  assert.deepEqual(stock.get("releve_echec"), { depuis: t, essais: 2, quand: t + RELEVE_MS, message: "relevé 500" });
  assert.equal(stock.get("alertes"), undefined); // les pannes du conteneur restent les siennes
  assert.equal((await a.etat()).releve_echec.essais, 2);
  assert.equal((await lireReleves(db, 1)).clients[0].releve_le, null);
  const mal = objet({ ANNUAIRE: db }, () => Response.json({ forme: 1, jours: {} }));
  assert.equal(await releverSiDu(mal.a, mal.port, "jeton"), false);
  assert.equal(mal.stock.get("releve_echec").message, "relevé mal formé");
  // Un relevé qui repasse efface l'échec.
  const ok = objet({ ANNUAIRE: db });
  ok.stock.set("releve_echec", { depuis: 1, essais: 3 });
  assert.equal(await releverSiDu(ok.a, ok.port, "jeton"), true);
  assert.equal(ok.stock.get("releve_echec"), undefined);
});

test("à l'alarme : rappels puis relevé ; un relevé en panne n'arrête pas les rappels", async () => {
  const db = d1();
  const { a, vus } = objet({ ANNUAIRE: db });
  await a.alarm();
  assert.deepEqual(vus.map(([chemin]) => chemin), ["/interne/rappels", `/interne/releve?jours=${JOURS_RELEVE_MAX}`]);
  assert.equal((await lireReleves(db, 1)).clients[0].jours[AUJOURDHUI].tours, 4);
  const enPanne = objet({ ANNUAIRE: db }, () => new Response("panne", { status: 503 }));
  await enPanne.a.alarm();
  assert.equal(enPanne.stock.get("echecs_alarme"), undefined); // l'alarme a réussi : les rappels sont partis
  assert.equal(enPanne.stock.get("alertes"), undefined);
  assert.equal(enPanne.stock.get("releve_echec").message, "relevé 503");
});

test("GET /admin/releves : le jeton de MEGGA, des jours bornés, sans réveiller aucun conteneur", async () => {
  const db = d1();
  await ranger(db, "essai", nettoyer(RELEVE), { demarre: true, alertes: [] });
  const env = { ADMIN_TOKEN: "admin", ANNUAIRE: db };
  const lire = (chemin, jeton = "admin") => recevoir(new Request(`https://porte.essai${chemin}`, { headers: { authorization: `Bearer ${jeton}` } }), env);
  assert.equal((await lire("/admin/releves", "faux")).status, 401);
  for (const faux of ["abc", "0", "93", "1000", "-1"]) assert.equal((await lire(`/admin/releves?jours=${faux}`)).status, 400);
  assert.equal((await lire("/admin/releves?apres=A%20B")).status, 400);
  const r = await lire("/admin/releves?jours=30");
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.jours, 30);
  assert.deepEqual(d.clients.map((c) => c.id), ["essai", "muet"]);
  assert.equal(d.clients[0].jours[AUJOURDHUI].tours, 4);
  assert.equal(d.suivant, null);
});

test("les relevés se lisent par pages de 50 clients", async () => {
  const db = d1();
  for (let i = 0; i < 120; i++) {
    const id = `client-${String(i).padStart(3, "0")}`;
    db.brut.prepare("INSERT INTO clients (id, numero_id, zone, config, version) VALUES (?, NULL, 'europe', '{}', 1)").run(id);
    await ranger(db, id, nettoyer(RELEVE), { demarre: true, alertes: [] });
  }
  const vus = [];
  let apres = "";
  do {
    const page = await lireReleves(db, 7, apres);
    assert.ok(page.clients.length <= CLIENTS_PAR_PAGE);
    vus.push(...page.clients.map((c) => c.id));
    for (const c of page.clients) if (c.id.startsWith("client-")) assert.equal(c.jours[AUJOURDHUI].tours, 4);
    apres = page.suivant;
  } while (apres);
  assert.equal(vus.length, 122);
  assert.equal(new Set(vus).size, 122);
  await assert.rejects(lireReleves(db, 93), RangeError);
});

// Le relevé de l'atelier (03.12.2026) : sa version et sa révision, lues sur /sante, rangées dans etats sous une clé
// qu'aucun client ne peut prendre ; lues avec ceux des clients, sans réveiller son conteneur.
const SANTE = { ok: true, service: "atelier", version: "0.9.0", revision: "abc123def456", config: 3, schema: 12, pilotage: true, stripe: { rattrape: true } };

function atelier(env, { running = true, sante = () => Response.json(SANTE) } = {}) {
  const stock = new Map();
  const vus = [];
  const port = {
    fetch: async (u) => {
      vus.push(new URL(u).pathname);
      return new URL(u).pathname === "/sante" ? sante() : new Response("inconnu", { status: 404 });
    },
  };
  const ctx = {
    id: { name: "megga" },
    blockConcurrencyWhile: (f) => f(),
    storage: {
      getAlarm: async () => null,
      setAlarm: async () => {},
      get: async (k) => stock.get(k),
      put: async (k, v) => stock.set(k, v),
      delete: async (k) => stock.delete(k),
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
    container: { running, start: () => vus.push("start"), setInactivityTimeout: async () => {}, getTcpPort: () => port },
  };
  return { a: new Atelier(ctx, { ADMIN_TOKEN: "admin", ...env }), vus, stock, ctx };
}

test("l'atelier range sa révision au plus par quart d'heure, et seulement elle", async () => {
  const db = d1();
  const { a, vus } = atelier({ ANNUAIRE: db });
  const t = Date.now();
  assert.equal(idValide(CLE_ATELIER), false); // jamais l'identifiant d'un client
  assert.equal(await a.relever(t), true);
  assert.equal(await a.relever(t + RELEVE_MS - 1), false);
  assert.deepEqual(vus, ["/sante"]);
  const lu = await lireReleves(db, 1, "", t);
  assert.deepEqual(lu.atelier, { etat: { image: { version: "0.9.0", revision: "abc123def456" } }, releve_le: t });
  assert.deepEqual(lu.clients.map((c) => c.id), ["essai", "muet"]); // l'atelier n'est pas un client
  assert.ok(!JSON.stringify(lu.atelier).includes("stripe"));
  assert.equal(await a.relever(t + RELEVE_MS), true);
  assert.equal((await lireReleves(db, 1, "muet")).atelier.releve_le, t + RELEVE_MS); // le même à chaque page
  // Une révision qui n'en est pas une (sans MEGGA_REVISION, le noyau rend « inconnue ») n'est pas rangée telle quelle.
  const sans = atelier({ ANNUAIRE: db }, { sante: () => Response.json({ ...SANTE, revision: "inconnue" }) });
  assert.equal(await sans.a.relever(), true);
  assert.equal((await lireReleves(db, 1)).atelier.etat.image.revision, null);
});

test("sans relevé de l'atelier, la lecture le dit (null), même sans client", async () => {
  const db = d1();
  assert.equal((await lireReleves(db, 1)).atelier, null);
  db.brut.exec("DELETE FROM clients");
  assert.deepEqual((await lireReleves(db, 1)).clients, []);
  assert.equal((await lireReleves(db, 1)).atelier, null);
});

test("le relevé de l'atelier ne réveille jamais son conteneur, ni un service qui n'est pas le normal", async () => {
  const db = d1();
  const arrete = atelier({ ANNUAIRE: db }, { running: false });
  assert.equal(await arrete.a.relever(), false);
  assert.deepEqual(arrete.vus, []); // ni /sante, ni démarrage
  const gele = atelier({ ANNUAIRE: db });
  gele.stock.set("gel", { depuis: 1, raison: "essai" });
  assert.equal(await gele.a.relever(), false);
  assert.deepEqual(gele.vus, []);
  assert.equal(gele.stock.get("releve_le"), undefined); // le quart d'heure n'est pas consommé
  // Une restauration, un arrêt doux ou un démarrage en cours : pas de /sante, le quart d'heure gardé.
  for (const poser of [
    (o) => (o.a.restaurationEnCours = async () => true),
    (o) => (o.a.arret = new Promise(() => {})),
    (o) => (o.a.demarrage = new Promise(() => {})),
  ]) {
    const o = atelier({ ANNUAIRE: db });
    poser(o);
    assert.equal(await o.a.relever(), false);
    assert.deepEqual(o.vus, []);
    assert.equal(o.stock.get("releve_le"), undefined);
  }
  assert.equal((await lireReleves(db, 1)).atelier, null);
});

test("un relevé de l'atelier en échec ne range rien et garde son échec à part", async () => {
  const db = d1();
  const panne = atelier({ ANNUAIRE: db }, { sante: () => new Response("panne", { status: 503 }) });
  const t = Date.now();
  assert.equal(await panne.a.relever(t), false);
  assert.deepEqual(panne.stock.get("releve_echec"), { depuis: t, essais: 1, quand: t, message: "santé 503" });
  assert.equal(panne.stock.get("alertes"), undefined);
  assert.deepEqual((await panne.a.base()).releve, { le: t, echec: { depuis: t, essais: 1, quand: t, message: "santé 503" } }); // ce que lit l'opérateur
  // L'échec consomme le quart d'heure : pas de nouvel essai avant RELEVE_MS.
  assert.equal(await panne.a.relever(t + RELEVE_MS - 1), false);
  assert.equal(panne.stock.get("releve_echec").essais, 1);
  assert.equal(await panne.a.relever(t + RELEVE_MS), false);
  assert.equal(panne.stock.get("releve_echec").essais, 2);
  // Une santé qui n'est pas celle de l'atelier (un autre service) n'est pas prise pour la sienne.
  const autre = atelier({ ANNUAIRE: db }, { sante: () => Response.json({ ...SANTE, service: "agent" }) });
  assert.equal(await autre.a.relever(), false);
  assert.equal(autre.stock.get("releve_echec").message, "santé mal formée");
  assert.equal((await lireReleves(db, 1)).atelier, null);
  // Un relevé qui repasse efface l'échec.
  const ok = atelier({ ANNUAIRE: db });
  ok.stock.set("releve_echec", { depuis: 1, essais: 3 });
  assert.equal(await ok.a.relever(), true);
  assert.equal(ok.stock.get("releve_echec"), undefined);
});

test("GET /admin/releves rend aussi le relevé de l'atelier", async () => {
  const db = d1();
  const t = Date.now();
  assert.equal(await atelier({ ANNUAIRE: db }).a.relever(t), true);
  const r = await recevoir(new Request("https://porte.essai/admin/releves?jours=1", { headers: { authorization: "Bearer admin" } }), { ADMIN_TOKEN: "admin", ANNUAIRE: db });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.deepEqual(d.atelier, { etat: { image: { version: "0.9.0", revision: "abc123def456" } }, releve_le: t });
});
