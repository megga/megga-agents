// La console sur les outils de la base (phase 6, lot 3 ; docs/base-cloudflare/phase-6-lot-3.md) : l'emprunt des outils de
// Conteneur, le démarrage sous l'option B, le gel, l'arrêt doux, une visite pendant l'arrêt, la veille (D5), les chemins
// internes refusés depuis Internet, et l'administration par jeton. La vraie classe ConsoleConteneur, un faux conteneur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Atelier, Conteneur, OUTILS_DE_LA_BASE, exporterDUneCellule, jetonInterne } from "../../../porte/src/agent.js";
import Worker, { ConsoleConteneur, VEILLE_MS, cheminInterne } from "../src/index.js";
import { ADMIN, CLE_PUBLIQUE, NEON, estPageAttente, horlogeEssai, muet, objet } from "./outils.js";

const SANTE = "/api/sante";

test("chaque outil emprunté lit ce qui existe dans ConsoleConteneur ; ses propres méthodes aussi", () => {
  // Les outils de la porte, posés sur la vraie classe : les mêmes fonctions que celles de l'atelier, donc des clients.
  for (const nom of OUTILS_DE_LA_BASE) {
    assert.equal(typeof ConsoleConteneur.prototype[nom], "function", nom);
    assert.equal(ConsoleConteneur.prototype[nom], Atelier.prototype[nom], nom);
    assert.ok(Object.hasOwn(ConsoleConteneur.prototype, nom), nom);
  }
  assert.ok(ConsoleConteneur.prototype instanceof Conteneur);
  // Ce que lisent les outils empruntés, l'export des cellules et chaque méthode de la classe : un membre de la classe, un
  // champ que posent Conteneur, la classe ou l'outil lui-même, ou ctx, env, constructor. Les champs des autres classes de
  // agent.js (AgentClient, Atelier) ne comptent pas : ConsoleConteneur ne les pose jamais (relecture de la PR 301, point 15).
  // Ni super dans un outil emprunté, ni champ privé.
  const agent = readFileSync(new URL("../../../porte/src/agent.js", import.meta.url), "utf8");
  const debut = agent.indexOf("export class Conteneur ");
  const fin = agent.indexOf("\nclass ", debut);
  assert.ok(debut >= 0 && fin > debut, "la classe Conteneur dans agent.js");
  const outils = [...OUTILS_DE_LA_BASE.map((nom) => [nom, String(ConsoleConteneur.prototype[nom])]), ["exporterDUneCellule", String(exporterDUneCellule)]];
  const sources = [agent.slice(debut, fin), readFileSync(new URL("../src/index.js", import.meta.url), "utf8"), ...outils.map(([, corps]) => corps)];
  const champs = new Set(sources.flatMap((s) => [...s.matchAll(/this\.([A-Za-z_$][\w$]*)\s*(\?\?=|=(?!=)|-=|\+=)/g)].map((x) => x[1])));
  champs.add("attenteMs"); // un champ de classe (attenteMs = …), sans « this. »
  // Lu seulement par « ?. », donc sans effet ici : le cache du suivi des clients (AgentClient), vidé après une
  // restauration ; la console ne l'a jamais.
  const sansEffet = new Set(["cacheSuivi"]);
  for (const [nom, corps] of outils)
    for (const x of sansEffet) assert.equal(corps.split(`this.${x}`).length, corps.split(`this.${x}?.`).length, `${nom} : this.${x} hors de « ?. »`);
  const lus = (corps) => [...new Set([...corps.matchAll(/this\.([A-Za-z_$][\w$]*)/g)].map((x) => x[1]))];
  const connu = (x) => x in ConsoleConteneur.prototype || champs.has(x) || sansEffet.has(x) || ["ctx", "env", "constructor"].includes(x);
  for (const [nom, corps] of outils) {
    assert.ok(!/\bsuper\b/.test(corps) && !/this\.#/.test(corps), nom);
    assert.deepEqual(lus(corps).filter((x) => !connu(x)), [], nom);
  }
  const propres = Object.getOwnPropertyNames(ConsoleConteneur.prototype).filter((n) => n !== "constructor" && !OUTILS_DE_LA_BASE.includes(n));
  for (const nom of propres) assert.deepEqual(lus(String(ConsoleConteneur.prototype[nom])).filter((x) => !connu(x)), [], nom);
  // Le port et la santé de la console, sur la classe ; la famille, l'identifiant et la juridiction de sa recopie.
  assert.deepEqual([ConsoleConteneur.port, ConsoleConteneur.cheminSante, ConsoleConteneur.famille, ConsoleConteneur.juridiction], [3000, SANTE, "console", "eu"]);
});

test("l'état de la recopie de la console : un seul par objet ; ses alertes nommées comme celles de Conteneur", async () => {
  const { o } = objet();
  const r = o.recopie();
  assert.equal(r, o.recopie(), "un seul état par objet");
  // Les alertes de la recopie : le même nom que sous Conteneur (recopie_…, et celles déjà nommées gardent leur nom).
  await r.alerter("temoin", "essai");
  await r.alerter("exports_plafond", "essai");
  assert.deepEqual((await o.etat()).alertes.map((a) => a.quoi), ["recopie_temoin", "exports_plafond"]);
});

test("sous l'option B : la base locale, sans adresse Neon d'aucune source, le jeton interne, la clé publique, quatre interceptions", async () => {
  // La console basculée le 02.12.2026 garde DATABASE_URL_NEON dans son objet, et peut-être CONSOLE_BASE_URL sur le Worker.
  const { o, journal } = objet({ secrets: { DATABASE_URL_NEON: NEON }, env: { CONSOLE_BASE_URL: NEON, COURRIEL: { send: async () => {} }, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" } });
  await o.ctx.storage.put("migration_neon_copie", { neon: {} });
  const r = await o.fetch(new Request("https://console.megga.ai/admin"));
  assert.equal(r.status, 200);
  const env = journal.starts[0].env;
  assert.equal(env.MEGGA_RECOPIE, "1");
  assert.equal(env.DATABASE_URL, "sqlite:////data/base.db");
  // Ni le secret du Worker (CONSOLE_BASE_URL), ni l'adresse gardée pour le retour arrière : l'amorce les refuserait.
  assert.ok(!("CONSOLE_BASE_URL" in env) && !("DATABASE_URL_NEON" in env));
  assert.doesNotMatch(JSON.stringify(env), /neon|mdp|postgres/i);
  // Neon retiré : l'adresse gardée et l'empreinte de la copie sont effacées de l'objet à ce démarrage, au journal par leur nom.
  assert.deepEqual(await o.ctx.storage.get("secrets"), {});
  assert.equal(await o.ctx.storage.get("migration_neon_copie"), undefined);
  assert.ok((await o.base()).audit.some((a) => a.action === "oublier Neon" && a.resultat === "retirés du stockage : DATABASE_URL_NEON"));
  assert.equal(env.INTERNE_TOKEN, await jetonInterne(ADMIN, "console"));
  assert.equal(env.MEGGA_SAUVEGARDES_CLE, CLE_PUBLIQUE);
  assert.equal(env.BETTER_AUTH_SECRET, "secret-auth");
  assert.equal(env.COURRIEL_URL, "http://courriel.interne/envoyer");
  assert.deepEqual(journal.interceptions.map(([h]) => h), ["courriel.interne", "r2.megga.internal", "exports.megga.internal", "effacements.megga.internal"]);
  const props = journal.interceptions[1][1].reserve;
  // Le registre d'effacements (D6, lot 4) : le bail de ce démarrage, rien d'autre (jamais le secret).
  assert.deepEqual(journal.interceptions[3][1].effacements, { bail: props.bail });
  assert.deepEqual([props.famille, props.identifiant, props.juridiction, props.service], ["console", "console", "eu", "normal"]);
  assert.match(props.dossier, /^console\/console\/[0-9a-f]{32}$/);
  // Sous l'option B, sans ADMIN_TOKEN, la console ne démarre pas : ni export ni arrêt doux sans jeton interne.
  const sans = objet({ env: { ADMIN_TOKEN: undefined } });
  await muet(async () => estPageAttente(await sans.o.fetch(new Request("https://console.megga.ai/"))));
  assert.equal(sans.journal.starts.length, 0);
});

test("le gel : la page d'attente pour tous, sur les deux adresses, rien n'est demandé au conteneur ; l'arrêt doux d'abord", async () => {
  const { o, journal } = objet();
  await o.fetch(new Request("https://console.megga.ai/admin"));
  const r = await muet(() => o.geler("essai"));
  assert.ok(r.r.gel && r.r.arret?.doux, "le gel arrête la console en douceur");
  // L'arrêt doux : /interne/vider avec le jeton interne, puis SIGTERM ; jamais destroy().
  const vider = journal.requetes.find((x) => x.chemin === "/interne/vider");
  assert.equal(vider.port, 3000);
  assert.equal(vider.methode, "POST");
  assert.equal(vider.entetes["x-megga-interne"], await jetonInterne(ADMIN, "console"));
  assert.deepEqual(journal.signaux, [15]);
  assert.equal(journal.detruit, 0);
  assert.match(r.lignes.join("\n"), /"evt":"console_arret","raison":"gel","doux":true/);
  const avant = { requetes: journal.requetes.length, starts: journal.starts.length, santes: journal.santes };
  for (const url of ["https://console.megga.ai/admin", "https://app.megga.ai/accueil/x", "https://console.megga.ai/api/sante", "https://app.megga.ai/api/auth/sign-in/email"]) {
    await estPageAttente(await o.fetch(new Request(url, url.endsWith("email") ? { method: "POST", body: "{}" } : {})));
  }
  assert.deepEqual({ requetes: journal.requetes.length, starts: journal.starts.length, santes: journal.santes }, avant);
  // Sous le gel, la veille ne relance rien.
  await o.alarm();
  assert.equal(journal.starts.length, avant.starts);
  // Le dégel : l'alarme, tout de suite, relance la console.
  assert.deepEqual(await o.degeler(), { degele: true });
  assert.ok((await o.ctx.storage.getAlarm()) <= Date.now());
  await o.alarm();
  assert.equal(journal.starts.length, avant.starts + 1);
});

test("l'arrêt doux, puis une visite pendant l'arrêt : la page d'attente tout de suite ; la suivante relance la console", async () => {
  // Un vidage lent : l'arrêt dure, une visite arrive pendant ce temps.
  let lacher;
  const lent = new Promise((ok) => (lacher = ok));
  const { o, journal } = objet({ options: { repondre: async (chemin) => (chemin === "/interne/vider" ? (await lent, Response.json({ en_cours: 1, fermes: 1, restants: 0, ms: 5 })) : null) } });
  await o.fetch(new Request("https://console.megga.ai/"));
  const { lignes } = await muet(async () => {
    const arret = o.arreterEnDouceur("redémarrage");
    await new Promise((r) => setTimeout(r, 5));
    assert.ok(o.arret, "l'arrêt est en cours");
    const t0 = Date.now();
    await estPageAttente(await o.fetch(new Request("https://console.megga.ai/admin")));
    assert.ok(Date.now() - t0 < 200, "la visite n'attend pas la fin de l'arrêt");
    assert.equal(journal.starts.length, 1, "rien n'est relancé pendant l'arrêt");
    lacher();
    const r = await arret;
    assert.equal(r.doux, true);
  });
  assert.match(lignes.join("\n"), /"evt":"console_vider","statut":200,"en_cours":1,"fermes":1,"restants":0,"ms":5/);
  assert.equal(o.repond, false);
  // Après l'arrêt, la visite suivante relance la console, vérifiée de nouveau.
  const santes = journal.santes;
  assert.equal((await o.fetch(new Request("https://console.megga.ai/admin"))).status, 200);
  assert.equal(journal.starts.length, 2);
  assert.equal(journal.santes, santes + 1);
});

test("un conteneur qui ne s'arrête pas : destroy() en dernier recours, avec une alerte ; un démarrage attend la fin de l'arrêt", async () => {
  const horloge = horlogeEssai();
  try {
    const { o, c, journal } = objet();
    await o.fetch(new Request("https://console.megga.ai/"));
    c.signal = async (n) => void journal.signaux.push(n); // SIGTERM reçu, mais le conteneur tourne encore
    const r = await muet(async () => {
      const arret = o.arreterEnDouceur("redémarrage");
      const demarrage = o.pret(); // un démarrage demandé pendant l'arrêt : il attend sa fin
      const fin = await arret;
      await demarrage;
      return fin;
    });
    assert.equal(r.r.doux, false);
    assert.equal(journal.detruit, 1);
    assert.equal((await o.etat()).alertes.some((a) => a.quoi === "arret"), true);
    assert.equal(journal.starts.length, 2, "relancée après l'arrêt, jamais pendant");
  } finally {
    horloge.remettre();
  }
});

test("l'amorce qui répond pendant la préparation : sa réponse ne sort jamais, la page d'attente à la place", async () => {
  let preparation = false;
  const { o, journal } = objet({
    options: { repondre: () => (preparation ? Response.json({ ok: false, etat: "refus", raison: "restauration en retard sur le témoin (3 < 7)" }, { status: 503, headers: { "x-megga-amorce": "preparation" } }) : null) },
  });
  await o.fetch(new Request("https://console.megga.ai/"));
  preparation = true; // le conteneur a été relancé entre deux requêtes : l'amorce prépare la base, et répond à toute adresse
  const r = await o.fetch(new Request("https://console.megga.ai/admin/clients"));
  await estPageAttente(r);
  assert.equal(o.repond, false, "la requête suivante revérifie la console");
  assert.equal(journal.requetes.length, 2);
});

test("les chemins internes ne viennent jamais d'Internet : refusés au bord, l'objet n'est pas joint", async () => {
  let appels = 0;
  const env = { ADMIN_TOKEN: ADMIN, CONSOLE: { jurisdiction: () => ({ getByName: () => ({ fetch: async () => (appels++, new Response("console")) }) }) } };
  for (const chemin of ["/interne/vider", "/interne/exporter", "/interne/inviter", "/interne", "/INTERNE/vider", "//interne/vider", "/%69nterne/vider", "/%2Finterne/vider"]) {
    const r = await Worker.fetch(new Request(`https://console.megga.ai${chemin}`, { method: "POST", headers: { "x-megga-interne": "x" } }), env, {});
    assert.equal(r.status, 404, chemin);
  }
  assert.equal(appels, 0);
  // Ce qui lui ressemble sans l'être passe : /internet, /api/interne.
  for (const chemin of ["/internet", "/api/interne", "/connexion"]) assert.equal(cheminInterne(chemin), false, chemin);
  await Worker.fetch(new Request("https://console.megga.ai/internet"), env, {});
  assert.equal(appels, 1);
});

test("la veille (D5) : l'alarme relance une console arrêtée et se repose ; le déclencheur repose une alarme perdue", async () => {
  const { o, c, journal } = objet();
  // Le déclencheur, sans alarme posée : il en pose une, tout de suite.
  const v = await o.veillerBase();
  assert.ok(v.alarme <= Date.now() + 1000);
  assert.deepEqual(await o.veillerBase(), v, "une alarme déjà posée n'est pas déplacée");
  await o.alarm();
  assert.equal(journal.starts.length, 1, "la console est allumée sans visite");
  const prochaine = await o.ctx.storage.getAlarm();
  assert.ok(prochaine > Date.now() + VEILLE_MS - 5_000 && prochaine <= Date.now() + VEILLE_MS);
  // Arrêtée par la plateforme (un déploiement, une panne) : la veille la relance, vérifiée de nouveau.
  c.running = false;
  await o.alarm();
  assert.equal(journal.starts.length, 2);
  // Un démarrage en échec : une alerte, et l'alarme revient plus tôt (une minute).
  c.start = () => {
    throw new Error("aucune instance disponible");
  };
  c.running = false;
  await muet(() => o.alarm());
  assert.ok((await o.etat()).alertes.some((a) => a.quoi === "veille"));
  assert.ok((await o.ctx.storage.getAlarm()) <= Date.now() + 60_000);
});

test("la veille sous l'option B : l'écart de recopie lu sur /api/sante, l'export du jour, les alertes de la base", async () => {
  let ecart = 0.4;
  const { o, journal } = objet({
    options: { sante: () => Response.json({ ok: true, revision: "x", base: ecart === null ? { erreur: "ECONNREFUSED" } : { txid: 9, txid_recopie: 9, ecart_txid: 0, ecart_s: ecart } }) },
  });
  await o.recopie().activer(true);
  // L'export du jour passe par l'enveloppe de la classe (exporterSiDu, emprunté, appelle this.exporter) : comptée ici.
  const parLaClasse = [];
  const enveloppe = o.exporter;
  o.exporter = (genre, maintenant) => (parLaClasse.push(genre), enveloppe.call(o, genre, maintenant));
  const deux = Date.UTC(2026, 11, 1, 2);
  await o.veiller(deux);
  const sli = await o.ctx.storage.get("base_sli");
  assert.deepEqual(sli.ecart_recopie_s, { actuel: 0.4, p95: null, max: 0.4, echantillons: 1, rates: 0 });
  // La santé lue par la veille porte le jeton interne : sans lui, elle ne rend pas l'état de la recopie.
  assert.equal(journal.santesJetons.at(-1), await jetonInterne(ADMIN, "console"));
  // L'export du jour, demandé au conteneur à /interne/exporter (après 1 h UTC), le mensuel d'abord le premier du mois.
  const exports = journal.requetes.filter((r) => r.chemin === "/interne/exporter").map((r) => JSON.parse(r.corps).genre);
  assert.deepEqual(exports, ["mensuel", "quotidien"]);
  assert.deepEqual(parLaClasse, ["mensuel", "quotidien"], "exporterSiDu passe par l'enveloppe de la classe");
  assert.equal(journal.requetes.filter((r) => r.chemin === "/interne/exporter").every((r) => r.entetes["x-megga-interne"]), true);
  assert.equal((await o.ctx.storage.get("exports")).dernier.genre, "quotidien");
  // Un écart qui grandit : l'alerte de la base ; une lecture ratée compte comme telle ; revenu à rien, l'alerte se lève.
  ecart = 300;
  await o.veiller(deux + 60_000);
  assert.ok((await o.etat()).alertes.some((a) => a.quoi === "base_ecart" && !a.resolue));
  ecart = null;
  await o.veiller(deux + 120_000);
  assert.deepEqual((await o.ctx.storage.get("base_sli")).ecart_recopie_s, { actuel: null, p95: null, max: 300, echantillons: 2, rates: 1 });
  ecart = 0;
  await o.veiller(deux + 180_000);
  assert.ok(!(await o.etat()).alertes.some((a) => a.quoi === "base_ecart" && !a.resolue));
  // Hors de l'option B : la console ne démarre pas (Neon est retiré) ; ni relevé, ni export.
  const hors = objet({ optionB: false });
  await muet(() => assert.rejects(hors.o.veiller(deux), /pas sur l'option B/));
  assert.equal(await hors.o.ctx.storage.get("base_sli"), undefined);
  assert.equal(hors.journal.starts.length, 0);
  assert.equal(hors.journal.requetes.filter((r) => r.chemin === "/interne/exporter").length, 0);
});

test("la veille revérifie une console qui ne répond plus : relancée avec le même bail, son amorce refuse, et elle est arrêtée pour un bail neuf", async () => {
  const horloge = horlogeEssai();
  try {
    let refus = false;
    const { o, journal } = objet({
      options: {
        sante: () =>
          refus
            ? new Response(JSON.stringify({ ok: false, etat: "refus", raison: "secret déjà remis" }), { status: 503, headers: { "content-type": "application/json", "x-megga-amorce": "preparation" } })
            : Response.json({ ok: true, revision: "x", base: { txid: 1, txid_recopie: 1, ecart_txid: 0, ecart_s: 0 } }),
      },
    });
    await o.recopie().activer(true);
    const deux = Date.UTC(2026, 11, 1, 2);
    await o.veiller(deux);
    assert.deepEqual([journal.starts.length, o.repond], [1, true]);
    // La plateforme relance le conteneur avec le même bail : l'amorce refuse, faute de secret. Sans la revérification, la
    // veille passait (le relevé raté compté), et la console restait coupée jusqu'à une visite.
    refus = true;
    await muet(() => assert.rejects(o.veiller(deux + 240_000), /refus de l'amorce : secret déjà remis/));
    assert.deepEqual(journal.signaux, [15], "arrêtée en douceur : le prochain démarrage tire un bail neuf");
    assert.ok((await o.etat()).alertes.some((a) => /refus/.test(a.quoi) && !a.resolue));
  } finally {
    horloge.remettre();
  }
});

test("un redémarrage demandé se fait à l'alarme, en douceur ; jamais sous le gel ni pendant une restauration", async () => {
  const { o, journal } = objet();
  await o.fetch(new Request("https://console.megga.ai/"));
  assert.equal(await o.redemarrer(), true);
  assert.equal(journal.signaux.length, 0, "rien ne s'arrête avant l'alarme");
  await muet(() => o.alarm());
  assert.deepEqual(journal.signaux, [15]);
  assert.equal(journal.starts.length, 2);
  assert.equal(await o.ctx.storage.get("a_redemarrer"), undefined);
  // Sous le gel : ce qui tourne est peut-être un service de la base ; rien n'est demandé.
  const gelee = objet();
  await gelee.o.fetch(new Request("https://console.megga.ai/"));
  await gelee.ctx.storage.put("gel", { depuis: Date.now(), raison: "restauration", restauration: false });
  assert.equal(await gelee.o.redemarrer(), false);
  assert.equal(await gelee.ctx.storage.get("a_redemarrer"), undefined);
});

test("Neon retiré : aucun secret ne se range dans l'objet de la console, une adresse de base moins que tout", async () => {
  const { o } = objet();
  await o.fetch(new Request("https://console.megga.ai/"));
  await assert.rejects(o.poserSecrets({ DATABASE_URL: NEON }), /DATABASE_URL refusé/);
  await assert.rejects(o.poserSecrets({ DATABASE_URL_NEON: NEON }), /DATABASE_URL_NEON refusé/);
  await assert.rejects(o.poserSecrets({ GESTIONNAIRES: "x" }), /aucun secret reconnu/);
  assert.equal(await o.ctx.storage.get("secrets"), undefined);
  assert.equal(await o.ctx.storage.get("a_redemarrer"), undefined);
});

/** Le Worker avec l'objet de la console derrière CONSOLE, comme getByName le rendrait (RPC : ses méthodes, en direct). */
function workerAvec(o, env = {}) {
  return { ADMIN_TOKEN: ADMIN, EXPORTS_EU: o.env.EXPORTS_EU, CONSOLE: { jurisdiction: (j) => ({ getByName: (nom) => (assert.deepEqual([j, nom], ["eu", "console"]), o) }) }, ...env };
}
const admin = (chemin, { methode = "GET", corps, jeton = ADMIN, qui } = {}) =>
  new Request(`https://console.megga.ai/admin/console${chemin}`, { method: methode, headers: { authorization: `Bearer ${jeton}`, ...(qui === undefined ? {} : { "x-megga-qui": qui }) }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });

test("l'administration : un jeton à part, l'état de la base, le gel, le dégel, les refus nommés, la version de l'objet", async () => {
  const { o, journal } = objet();
  const env = workerAvec(o);
  for (const r of [await Worker.fetch(admin("/base", { jeton: "faux" }), env), await Worker.fetch(new Request("https://console.megga.ai/admin/console/base"), env), await Worker.fetch(admin("/base"), { ...env, ADMIN_TOKEN: undefined })])
    assert.equal(r.status, 401);
  const etat = await (await Worker.fetch(admin("/base"), env)).json();
  assert.equal(etat.gel, null);
  assert.equal(etat.versions.protocole, 2);
  assert.ok("alarme" in etat);
  assert.equal((await Worker.fetch(admin("/base/inconnue", { methode: "POST" }), env)).status, 404);
  assert.equal((await Worker.fetch(admin("/base/geler"), env)).status, 405);
  // Le gel par la route, au journal de la console ; puis la page d'attente pour tous.
  await o.fetch(new Request("https://console.megga.ai/"));
  const gel = await muet(() => Worker.fetch(admin("/base/geler", { methode: "POST", corps: { raison: "essai du lot 3" } }), env));
  assert.equal(gel.r.status, 200);
  assert.equal((await gel.r.json()).gel.raison, "essai du lot 3");
  assert.deepEqual(journal.signaux, [15]);
  // Neon retiré : ni migrer ni revenir.
  for (const action of ["migrer", "revenir"]) assert.equal((await Worker.fetch(admin(`/base/${action}`, { methode: "POST" }), env)).status, 404, action);
  // Restaurer : un instant mal écrit, 400 ; un instant que la console n'a pas, 409.
  assert.equal((await Worker.fetch(admin("/base/restaurer", { methode: "POST", corps: { quand: "hier" } }), env)).status, 400);
  assert.equal((await muet(() => Worker.fetch(admin("/base/restaurer", { methode: "POST", corps: { quand: "2026-11-30T10:00:00Z" } }), env))).r.status, 409);
  const degel = await muet(() => Worker.fetch(admin("/base/degeler", { methode: "POST" }), env));
  assert.deepEqual(await degel.r.json(), { degele: true });
  const actions = (await o.base()).audit.map((a) => a.action);
  assert.deepEqual(actions, ["geler", "restaurer", "dégeler"]);
  // Un objet qui tourne encore l'ancien code : 409, rien n'est fait.
  const ancien = await Worker.fetch(admin("/base/geler", { methode: "POST" }), { ...env, VERSION_PORTE: { id: "nouvelle", tag: "n" } });
  assert.equal(ancien.status, 409);
  assert.equal((await o.gel()), null);
});

test("l'administration : les exports listés et lus par leur en-tête, l'export à la demande ; plus de route pour une adresse Neon", async () => {
  const { o, journal } = objet();
  const env = workerAvec(o);
  assert.deepEqual(await (await Worker.fetch(admin("/base/exports"), env)).json(), { exports: [] });
  await o.recopie().activer(true);
  await o.fetch(new Request("https://console.megga.ai/"));
  const r = await muet(() => Worker.fetch(admin("/base/exporter", { methode: "POST", corps: { genre: "quotidien" } }), env));
  assert.equal(r.r.status, 200);
  assert.equal((await r.r.json()).cle, "quotidien/20261130T020000Z-0123456789abcdef.export");
  assert.equal(journal.requetes.at(-1).chemin, "/interne/exporter");
  // La liste lit le seau des exports dans le dossier de la console seulement.
  const { incarnation } = (await o.base()).recopie;
  await env.EXPORTS_EU.put(`quotidien/console/console/${incarnation}/20261130T020000Z-0123456789abcdef.export`, "MEGGA-SAUVEGARDE\n{\"entete\":1}\ncontenu chiffré");
  await env.EXPORTS_EU.put(`quotidien/clients/autre/${"0".repeat(32)}/20261130T020000Z-fedcba9876543210.export`, "x");
  const liste = await (await Worker.fetch(admin("/base/exports"), env)).json();
  assert.deepEqual(liste.exports.map((e) => e.cle), ["quotidien/20261130T020000Z-0123456789abcdef.export"]);
  const entete = await Worker.fetch(admin("/base/exports/quotidien/20261130T020000Z-0123456789abcdef.export"), env);
  assert.equal(await entete.text(), "MEGGA-SAUVEGARDE\n{\"entete\":1}\n");
  assert.equal((await Worker.fetch(admin("/base/exports/quotidien/../../x"), env)).status, 404);
  // Sous le gel, aucun export : le conteneur allumé peut être celui d'un service.
  await o.ctx.storage.put("gel", { depuis: Date.now(), raison: "restauration", restauration: true });
  const avantGel = journal.requetes.filter((x) => x.chemin === "/interne/exporter").length;
  const sousGel = await muet(() => Worker.fetch(admin("/base/exporter", { methode: "POST", corps: { genre: "quotidien" } }), env));
  assert.equal(sousGel.r.status, 409);
  assert.match((await sousGel.r.json()).erreur, /gelée/);
  assert.equal(journal.requetes.filter((x) => x.chemin === "/interne/exporter").length, avantGel);
  await o.ctx.storage.delete("gel");
  // Neon retiré : la route qui rangeait l'adresse Neon de la console (D9) n'existe plus.
  for (const methode of ["PUT", "POST"]) assert.equal((await Worker.fetch(admin("/secrets", { methode, corps: { DATABASE_URL_NEON: NEON } }), env)).status, 404, methode);
  assert.equal(await o.ctx.storage.get("secrets"), undefined);
  // Un objet qui tourne encore l'ancien code : l'invitation attend (409), rien n'est créé.
  const ancien = { ...env, VERSION_PORTE: { id: "nouvelle", tag: "n" } };
  assert.equal((await Worker.fetch(admin("/inviter", { methode: "POST", corps: { courriel: "chef@megga.test" } }), ancien)).status, 409);
  assert.equal(journal.requetes.filter((r) => r.chemin === "/interne/inviter").length, 0);
});

test("l'invitation d'un superadmin (admin:inviter) : créée par la console à sa route interne, le lien rendu, rien au journal de l'objet", async () => {
  const lien = "https://console.megga.ai/admin/invitation/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
  const { o, journal } = objet({
    options: { repondre: (chemin, { corps }) => (chemin === "/interne/inviter" ? (JSON.parse(corps).courriel === "chef@megga.test" ? Response.json({ lien }) : Response.json({ erreur: "Adresse e-mail invalide." }, { status: 400 })) : null) },
  });
  const env = workerAvec(o);
  const r = await Worker.fetch(admin("/inviter", { methode: "POST", corps: { courriel: "chef@megga.test" } }), env);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { lien });
  assert.equal(r.headers.get("cache-control"), "no-store");
  const appel = journal.requetes.find((x) => x.chemin === "/interne/inviter");
  assert.equal(appel.entetes["x-megga-interne"], await jetonInterne(ADMIN, "console"));
  const refus = await Worker.fetch(admin("/inviter", { methode: "POST", corps: { courriel: "pas une adresse" } }), env);
  assert.equal(refus.status, 409);
  assert.equal((await refus.json()).erreur, "Adresse e-mail invalide.");
  const audit = JSON.stringify((await o.base()).audit);
  assert.doesNotMatch(audit, /chef@megga\.test|invitation\/Ab/);
  // Sous le gel, rien ne démarre pour une invitation.
  await o.ctx.storage.put("gel", { depuis: Date.now(), raison: "essai", restauration: false });
  const gelee = await Worker.fetch(admin("/inviter", { methode: "POST", corps: { courriel: "chef@megga.test" } }), env);
  assert.equal(gelee.status, 409);
  assert.match((await gelee.json()).erreur, /gelée/);
});

test("le déclencheur du Worker joint l'objet de la console et repose sa veille", async () => {
  const appels = [];
  const env = { CONSOLE: { jurisdiction: (j) => ({ getByName: (nom) => ({ veillerBase: async () => (appels.push([j, nom]), { alarme: 1 }) }) }) } };
  const attentes = [];
  await Worker.scheduled({}, env, { waitUntil: (p) => attentes.push(p) });
  await Promise.all(attentes);
  assert.deepEqual(appels, [["eu", "console"]]);
});

// La naissance de la console sur l'option B, en production depuis le retrait de Neon (14.12.2026) : avant, elle naissait
// sur Neon et migrait ; la route « activer » n'existait que sur le banc.
test("activer : une console neuve naît sur l'option B, par le jeton de ce Worker, au journal ; l'alarme la démarre tout de suite", async () => {
  const { o, journal } = objet({ optionB: false });
  const env = workerAvec(o);
  assert.equal((await Worker.fetch(admin("/base/activer", { methode: "POST", jeton: "faux" }), env)).status, 401);
  assert.equal((await Worker.fetch(admin("/base/activer"), env)).status, 405);
  // L'objet qui tourne encore l'ancien code : 409, rien n'est fait.
  assert.equal((await Worker.fetch(admin("/base/activer", { methode: "POST" }), { ...env, VERSION_PORTE: { id: "nouvelle", tag: "n" } })).status, 409);
  assert.equal(await o.recopie().active(), false);
  const r = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), env));
  assert.equal(r.r.status, 200);
  assert.deepEqual(await r.r.json(), { active: true, deja: false, base_vide: false, neon_effacees: [] });
  assert.equal(await o.recopie().active(), true);
  assert.ok((await o.ctx.storage.getAlarm()) <= Date.now(), "l'alarme tout de suite : la console n'attend pas une visite");
  assert.deepEqual((await o.base()).audit.map((a) => [a.action, a.resultat]), [["activer", "activée"]]);
  await muet(() => o.alarm());
  assert.equal(journal.starts.length, 1, "démarrée à l'alarme");
  assert.equal(journal.starts[0].env.DATABASE_URL, "sqlite:////data/base.db");
  // Déjà active : rien ne redémarre.
  const deja = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), env));
  assert.deepEqual(await deja.r.json(), { active: true, deja: true, neon_effacees: [] });
  assert.equal(await o.ctx.storage.get("a_redemarrer"), undefined);
});

test("activer : refusée sous le gel, et avec une adresse Neon gardée sans base_vide ; base_vide la retire, au journal", async () => {
  const gelee = objet({ optionB: false });
  await gelee.ctx.storage.put("gel", { depuis: Date.now(), raison: "essai" });
  const g = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), workerAvec(gelee.o)));
  assert.equal(g.r.status, 409);
  assert.match((await g.r.json()).erreur, /gelée/);
  assert.equal(await gelee.o.recopie().active(), false);
  // Le secret du Worker resté posé, et l'adresse que l'objet garde de D9 : refus, leurs noms seulement.
  const { o, journal } = objet({ optionB: false, secrets: { DATABASE_URL_NEON: NEON }, env: { CONSOLE_BASE_URL: NEON } });
  const env = workerAvec(o);
  const refus = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), env));
  assert.equal(refus.r.status, 409);
  const erreur = (await refus.r.json()).erreur;
  assert.match(erreur, /DATABASE_URL_NEON, CONSOLE_BASE_URL : une base Neon jamais migrée/);
  assert.match(erreur, /neon\//);
  assert.doesNotMatch(erreur + refus.lignes.join("\n"), /secret@|neon\.tech/, "jamais une valeur");
  assert.equal(await o.recopie().active(), false);
  assert.match((await o.base()).audit.at(-1).resultat, /^refusé : /);
  // base_vide : une personne confirme qu'elle part d'une base vide ; l'adresse de l'objet retirée, le journal le dit.
  const oui = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST", corps: { base_vide: true }, qui: "julien" }), env));
  assert.equal(oui.r.status, 200);
  assert.deepEqual(await oui.r.json(), { active: true, deja: false, base_vide: true, neon_effacees: ["DATABASE_URL_NEON"] });
  assert.deepEqual(await o.ctx.storage.get("secrets"), {});
  const audit = (await o.base()).audit.map((a) => a.resultat);
  assert.ok(audit.some((x) => /^activée sur une base vide, confirmée \(écartées : DATABASE_URL_NEON, CONSOLE_BASE_URL\)$/.test(x)), audit.join(" | "));
  assert.equal(journal.starts.length, 0, "rien ne démarre avant l'alarme");
  // Seul true confirme : « oui », 1 ou une chaîne ne valent rien.
  const autre = objet({ optionB: false, secrets: { DATABASE_URL: NEON } });
  for (const base_vide of ["oui", 1, "true"]) {
    assert.equal((await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST", corps: { base_vide }, qui: "julien" }), workerAvec(autre.o)))).r.status, 409, String(base_vide));
  }
  assert.equal(await autre.o.recopie().active(), false);
});

test("activer avec base_vide sans personne nommée (X-Megga-Qui) : 400, rien ne change, le refus au journal", async () => {
  const { o } = objet({ optionB: false, secrets: { DATABASE_URL_NEON: NEON } });
  const env = workerAvec(o);
  for (const qui of [undefined, "", "pas valide !"]) {
    const r = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST", corps: { base_vide: true }, qui }), env));
    assert.equal(r.r.status, 400, String(qui));
    assert.match((await r.r.json()).erreur, /X-Megga-Qui/);
  }
  assert.equal(await o.recopie().active(), false);
  assert.deepEqual(await o.ctx.storage.get("secrets"), { DATABASE_URL_NEON: NEON });
  assert.equal((await o.base()).audit.at(-1).resultat, "refusé : base_vide sans X-Megga-Qui");
});

test("activer la console lève l'alerte hors de l'option B encore ouverte, au journal ; déjà active, de même, avec les adresses effacées", async () => {
  const { o } = objet({ optionB: false });
  const env = workerAvec(o);
  await muet(() => o.fetch(new Request("https://console.megga.ai/")));
  const ouvertes = async () => ((await o.ctx.storage.get("alertes")) ?? []).filter((a) => a.quoi === "hors_option_b" && !a.resolue);
  assert.equal((await ouvertes()).length, 1);
  await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), env));
  assert.equal((await ouvertes()).length, 0, "levée par l'activation");
  assert.equal((await o.base()).audit.at(-1).resultat, "activée, alerte hors_option_b levée");
  // Déjà active : l'alerte d'une visite restée en vol levée aussi, et l'adresse Neon effacée nommée dans la réponse.
  await o.alerterHorsOptionB();
  await o.ctx.storage.put("secrets", { DATABASE_URL_NEON: NEON });
  const deja = await muet(() => Worker.fetch(admin("/base/activer", { methode: "POST" }), env));
  assert.deepEqual(await deja.r.json(), { active: true, deja: true, neon_effacees: ["DATABASE_URL_NEON"] });
  assert.equal((await ouvertes()).length, 0);
  assert.equal((await o.base()).audit.at(-1).resultat, "déjà active, alerte hors_option_b levée");
});

test("hors de l'option B, une visite ou une alarme lève l'alerte à acquitter : la console ne se tait pas", async () => {
  const { o } = objet({ optionB: false });
  await muet(() => o.fetch(new Request("https://console.megga.ai/")));
  const alertes = () => o.ctx.storage.get("alertes");
  assert.ok((await alertes()).some((a) => a.quoi === "hors_option_b" && !a.resolue && /aucune base où tourner/.test(a.message)));
  await muet(() => o.alarm());
  assert.equal((await alertes()).filter((a) => a.quoi === "hors_option_b").length, 1, "la même alerte compte ses passages");
  // Un /sante sain ne la lève pas : une personne l'acquitte.
  await o.resoudreAlertes();
  assert.ok((await alertes()).some((a) => a.quoi === "hors_option_b" && !a.resolue));
  await o.acquitter();
  assert.ok((await alertes()).every((a) => a.resolue));
});

test("une console active qui ne redémarre pas oublie à sa veille l'adresse Neon et les restes de la migration", async () => {
  const { o, c, journal } = objet({ secrets: { DATABASE_URL_NEON: NEON } });
  await o.ctx.storage.put("migration_empreintes", { x: 1 });
  c.running = true; // allumée avant ce code : aucun démarrage ne passe par oublierNeon
  await muet(() => o.alarm());
  assert.equal(journal.starts.length, 0);
  assert.deepEqual(await o.ctx.storage.get("secrets"), {});
  assert.equal(await o.ctx.storage.get("migration_empreintes"), undefined);
  assert.deepEqual((await o.base()).audit.filter((a) => a.action === "oublier Neon").map((a) => a.resultat), ["retirés du stockage : DATABASE_URL_NEON"]);
  // La veille suivante n'a plus rien à effacer : rien de plus au journal.
  await muet(() => o.alarm());
  assert.equal((await o.base()).audit.filter((a) => a.action === "oublier Neon").length, 1);
});
