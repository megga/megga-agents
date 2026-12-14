// La console sur les outils de la base (phase 6, lot 3 ; docs/base-cloudflare/phase-6-lot-3.md) : l'emprunt des outils de
// Conteneur, le démarrage sous l'option B, le gel, l'arrêt doux, une visite pendant l'arrêt, la veille (D5), les chemins
// internes refusés depuis Internet, et l'administration par jeton. La vraie classe ConsoleConteneur, un faux conteneur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Atelier, Conteneur, OUTILS_DE_LA_BASE, exporterDUneCellule, jetonInterne } from "../../../porte/src/agent.js";
import { CLE_EMPREINTES, CLE_NEON_COPIE } from "../../../porte/src/recopie.js";
import { TABLES } from "../../migration/liste.ts";
import Worker, { ConsoleConteneur, VEILLE_MS, adresseNeonDirecte, cheminInterne } from "../src/index.js";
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
  // Lu seulement par « ?. », donc sans effet ici : le cache du suivi des clients (AgentClient), vidé après une restauration
  // ou une migration ; la console ne l'a jamais.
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

test("l'état de la recopie de la console : ses 29 tables, rien du noyau ; ses alertes nommées comme celles de Conteneur", async () => {
  const { o } = objet();
  const r = o.recopie();
  assert.equal(r, o.recopie(), "un seul état par objet");
  // Plus compte_accord (lot 1 de l'audit), clone_inscription_defaite (relecture de la PR 329) et admin_clone_remboursement
  // (lot 3 de l'audit, 3.6), puis clone_accord_cle (sous-lot 26.8).
  assert.equal(TABLES.length, 25 + 4);
  for (const t of TABLES) assert.equal(r.tableValide(t.nom), true, t.nom);
  for (const nom of ["megga_fil", "agno_sessions", "inconnue", "__proto__", "constructor", "USER"]) assert.equal(r.tableValide(nom), false, nom);
  // Les alertes de la recopie : le même nom que sous Conteneur (recopie_…, et celles déjà nommées gardent leur nom).
  await r.alerter("temoin", "essai");
  await r.alerter("exports_plafond", "essai");
  assert.deepEqual((await o.etat()).alertes.map((a) => a.quoi), ["recopie_temoin", "exports_plafond"]);
  const conteneur = new Conteneur({ storage: o.ctx.storage, container: o.ctx.container, blockConcurrencyWhile: (f) => f() }, {});
  assert.equal(conteneur.recopie().tableValide("megga_fil"), true, "la porte garde les tables du noyau");
  assert.equal(conteneur.recopie().tableValide("user"), false);
});

test("sous l'option B : la base locale, sans adresse Neon d'aucune source, le jeton interne, la clé publique, quatre interceptions", async () => {
  const { o, journal } = objet({ secrets: { DATABASE_URL_NEON: NEON }, env: { COURRIEL: { send: async () => {} }, COURRIEL_EXPEDITEUR: "code@notifications.megga.ai" } });
  await o.recopie().activer(true);
  const r = await o.fetch(new Request("https://console.megga.ai/admin"));
  assert.equal(r.status, 200);
  const env = journal.starts[0].env;
  assert.equal(env.MEGGA_RECOPIE, "1");
  assert.equal(env.DATABASE_URL, "sqlite:////data/base.db");
  // Ni le secret du Worker (CONSOLE_BASE_URL), ni l'adresse gardée pour le retour arrière : l'amorce les refuserait.
  assert.ok(!("CONSOLE_BASE_URL" in env) && !("DATABASE_URL_NEON" in env));
  assert.doesNotMatch(JSON.stringify(env), /neon|mdp|postgres/i);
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
  await sans.o.recopie().activer(true);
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
  // Sur Neon : ni relevé, ni export.
  const neon = objet();
  await neon.o.veiller(deux);
  assert.equal(await neon.o.ctx.storage.get("base_sli"), undefined);
  assert.equal(neon.journal.requetes.filter((r) => r.chemin === "/interne/exporter").length, 0);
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

test("un redémarrage demandé (de nouveaux secrets) se fait à l'alarme, en douceur ; jamais sous le gel ni pendant une migration", async () => {
  const { o, journal } = objet();
  await o.fetch(new Request("https://console.megga.ai/"));
  assert.equal(await o.redemarrer(), true);
  assert.equal(journal.signaux.length, 0, "rien ne s'arrête avant l'alarme");
  await muet(() => o.alarm());
  assert.deepEqual(journal.signaux, [15]);
  assert.equal(journal.starts.length, 2);
  assert.equal(await o.ctx.storage.get("a_redemarrer"), undefined);
  // Sous le gel : ce qui tourne est peut-être un service de la base ; rien n'est demandé.
  const gelee = objet({ secrets: { DATABASE_URL: NEON } });
  await gelee.o.fetch(new Request("https://console.megga.ai/"));
  await gelee.ctx.storage.put("gel", { depuis: Date.now(), raison: "migration", restauration: false });
  assert.equal(await gelee.o.redemarrer(), false);
  assert.equal(await gelee.ctx.storage.get("a_redemarrer"), undefined);
});

test("D9 : l'adresse Neon rangée dans l'objet, jamais rendue ; directe seulement ; sur Neon, un redémarrage, sous l'option B, aucun", async () => {
  assert.equal(adresseNeonDirecte(NEON), true);
  for (const mauvaise of ["postgresql://r:x@ep-essai-pooler.eu-central-1.aws.neon.tech/neondb", "postgresql://r:x@EP-ESSAI-POOLER.eu-central-1.aws.neon.tech/neondb", "postgresql://r:x@ep-essai.neon.tech/", "https://ep-essai.neon.tech/db", "pas une adresse", ""])
    assert.equal(adresseNeonDirecte(mauvaise), false, mauvaise);
  const { o } = objet();
  await o.fetch(new Request("https://console.megga.ai/"));
  await assert.rejects(o.poserSecrets({ DATABASE_URL: "postgresql://r:x@ep-essai-pooler.eu-central-1.aws.neon.tech/neondb" }), /directe est attendue/);
  await assert.rejects(o.poserSecrets({ AUTRE: "x" }), /aucun secret reconnu/);
  assert.deepEqual(await o.poserSecrets({ DATABASE_URL: NEON, AUTRE: "x" }), ["DATABASE_URL"]);
  assert.deepEqual(await o.ctx.storage.get("secrets"), { DATABASE_URL: NEON });
  assert.equal(await o.ctx.storage.get("a_redemarrer"), true, "sur Neon, la console relira son adresse");
  // Jamais l'adresse (son mot de passe, son hôte) ; le journal de la console dit seulement les noms rangés et les refus.
  assert.doesNotMatch(JSON.stringify(await o.base()), /neon\.tech|role:secret|:secret@/);
  // Sous l'option B : l'adresse gardée pour le retour arrière se repose sans rien redémarrer.
  const b = objet();
  await b.o.recopie().activer(true);
  await b.o.fetch(new Request("https://console.megga.ai/"));
  assert.deepEqual(await b.o.poserSecrets({ DATABASE_URL_NEON: NEON }), ["DATABASE_URL_NEON"]);
  assert.equal(await b.ctx.storage.get("a_redemarrer"), undefined);
});

test("le compte rendu d'une migration de la console nomme ses tables ; un nom hors de la liste est refusé", async () => {
  const { o } = objet({ secrets: { DATABASE_URL: NEON } });
  await o.ctx.storage.put("gel", { depuis: Date.now(), raison: "migration", restauration: false });
  await muet(() => o.migrer());
  const r = o.recopie();
  const bail = await r.nouveauBail("migration");
  const e = await r.charger();
  const empreintes = Object.fromEntries(TABLES.map((t) => [t.nom, { lignes: 1, sha256: "a".repeat(64) }]));
  const base = { ok: true, etape: "copie", txid: 3, neon: empreintes, attendu: empreintes, touchees: [], ecarts: [], lignes: 25, tables: 25, duree_s: 1, effacees: 0, comparees: 25 };
  // Un nom du noyau, une table inconnue : mal formé.
  for (const mauvais of [{ ...base, ecarts: ["megga_fil"] }, { ...base, neon: { ...empreintes, inconnue: { lignes: 1, sha256: "a".repeat(64) } } }]) {
    assert.deepEqual(await o.reserveMigration({ bail: bail.bail, secret: e.bail.secret, compte_rendu: mauvais }), { ok: false, code: "forme" });
  }
  assert.deepEqual(await o.reserveMigration({ bail: bail.bail, secret: e.bail.secret, compte_rendu: base }), { ok: true });
  assert.deepEqual((await r.charger()).migration.rapport.ecarts, []);
});

test("après la bascule, les empreintes de Neon de la copie sont gardées et rendues au retour ; un retour qui a écrit puis échoué les remplace", async () => {
  const horloge = horlogeEssai();
  try {
    const { o } = objet({ secrets: { DATABASE_URL: NEON } });
    const r = o.recopie();
    const empreintes = (sha) => Object.fromEntries(TABLES.map((t) => [t.nom, { lignes: 1, sha256: sha.repeat(64) }]));
    const neonCopie = empreintes("a");
    // Un passage du service « migration » : un bail, ce que la réserve lui rend, son compte rendu, puis l'arrêt.
    const passage = async (compteRendu) => {
      const b = await r.nouveauBail("migration");
      const etat = await r.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
      assert.deepEqual(await o.reserveMigration({ bail: b.bail, secret: etat.secret, compte_rendu: { ok: true, ecarts: [], touchees: [], lignes: 25, tables: 25, duree_s: 1, comparees: 25, ...compteRendu } }), { ok: true });
      await r.retirerBail();
      return { etat, fin: await r.terminerMigration() };
    };
    await o.ctx.storage.put("gel", { depuis: Date.now(), raison: "migration", restauration: false });
    await muet(() => o.migrer());
    const e = await r.charger();
    e.temoins[e.migration.lignee] = 3; // la copie recopiée jusqu'au TXID 3
    await r.enregistrer();
    assert.deepEqual((await passage({ etape: "copie", txid: 3, neon: neonCopie, attendu: empreintes("b") })).fin, { suite: "verification" });
    const verif = await passage({ etape: "verification" });
    assert.deepEqual(verif.etat.migration.neon, neonCopie, "la vérification reçoit les empreintes de la copie");
    assert.equal(verif.fin.bascule, true);
    // Basculée : les empreintes de la copie oubliées, celles de Neon gardées à part.
    assert.equal(await o.ctx.storage.get(CLE_EMPREINTES), undefined);
    assert.deepEqual((await o.ctx.storage.get(CLE_NEON_COPIE)).neon, neonCopie);
    // La fin de la bascule, comme l'alarme la fait : l'adresse rangée sous DATABASE_URL_NEON, l'étape close.
    await muet(() => o.finirMigration());
    assert.deepEqual(await o.ctx.storage.get("secrets"), { DATABASE_URL_NEON: NEON });
    // Le retour arrière : la cellule gelée par une personne, puis le service reçoit les empreintes de Neon à la copie.
    await muet(() => o.revenir());
    let b = await r.nouveauBail("migration");
    let etat = await r.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
    assert.deepEqual([etat.migration.etape, etat.migration.neon], ["retour", neonCopie]);
    // Une seule fois, avec le secret : un second appel ne les rend plus.
    assert.equal((await r.pourReserve({ bail: b.bail, protocoles: [1, 2, 3] })).migration.neon, undefined);
    // Ce retour écrit chez Neon, puis trouve un écart : il échoue, et Neon porte son écriture. Les empreintes d'après
    // l'écriture, mal formées (une table hors de la liste), sont refusées ; bien formées, elles remplacent celles de la copie.
    const neonApres = empreintes("c");
    const retour = (compteRendu) => ({ ok: true, etape: "retour", ecarts: [], touchees: [], lignes: 25, tables: 25, duree_s: 1, comparees: 25, ...compteRendu });
    assert.deepEqual(await o.reserveMigration({ bail: b.bail, secret: etat.secret, compte_rendu: retour({ ecarts: ["user"], neon: { ...neonApres, inconnue: neonApres.user } }) }), { ok: false, code: "forme" });
    assert.deepEqual((await o.ctx.storage.get(CLE_NEON_COPIE)).neon, neonCopie);
    assert.deepEqual(await o.reserveMigration({ bail: b.bail, secret: etat.secret, compte_rendu: retour({ ecarts: ["user"], neon: neonApres }) }), { ok: true });
    await r.retirerBail();
    assert.match((await r.terminerMigration()).raison, /écarts dans 1 table/);
    await muet(() => o.finirMigration());
    assert.deepEqual((await o.ctx.storage.get(CLE_NEON_COPIE)).neon, neonApres);
    // Le retour suivant reçoit ce que Neon porte vraiment : les empreintes d'après l'écriture.
    await muet(() => o.revenir());
    b = await r.nouveauBail("migration");
    etat = await r.pourReserve({ bail: b.bail, remettre: true, protocoles: [1, 2, 3] });
    assert.deepEqual([etat.migration.etape, etat.migration.neon], ["retour", neonApres]);
    assert.deepEqual(await o.reserveMigration({ bail: b.bail, secret: etat.secret, compte_rendu: retour({ neon: empreintes("d") }) }), { ok: true });
    await r.retirerBail();
    assert.equal((await r.terminerMigration()).retour, true);
    // Revenue sur Neon : les empreintes gardées ne disent plus rien.
    assert.equal(await o.ctx.storage.get(CLE_NEON_COPIE), undefined);
  } finally {
    horloge.remettre();
  }
});

/** Le Worker avec l'objet de la console derrière CONSOLE, comme getByName le rendrait (RPC : ses méthodes, en direct). */
function workerAvec(o, env = {}) {
  return { ADMIN_TOKEN: ADMIN, EXPORTS_EU: o.env.EXPORTS_EU, CONSOLE: { jurisdiction: (j) => ({ getByName: (nom) => (assert.deepEqual([j, nom], ["eu", "console"]), o) }) }, ...env };
}
const admin = (chemin, { methode = "GET", corps, jeton = ADMIN } = {}) =>
  new Request(`https://console.megga.ai/admin/console${chemin}`, { method: methode, headers: { authorization: `Bearer ${jeton}` }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });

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
  // Migrer sans adresse Neon rangée : refusé et nommé, au journal aussi.
  const migrer = await muet(() => Worker.fetch(admin("/base/migrer", { methode: "POST" }), env));
  assert.equal(migrer.r.status, 409);
  assert.match((await migrer.r.json()).erreur, /aucune base Neon/);
  // Restaurer : un instant mal écrit, 400 ; la cellule sur Neon, 409.
  assert.equal((await Worker.fetch(admin("/base/restaurer", { methode: "POST", corps: { quand: "hier" } }), env)).status, 400);
  assert.equal((await muet(() => Worker.fetch(admin("/base/restaurer", { methode: "POST", corps: { quand: "2026-11-30T10:00:00Z" } }), env))).r.status, 409);
  const degel = await muet(() => Worker.fetch(admin("/base/degeler", { methode: "POST" }), env));
  assert.deepEqual(await degel.r.json(), { degele: true });
  const actions = (await o.base()).audit.map((a) => a.action);
  assert.deepEqual(actions, ["geler", "migrer", "restaurer", "dégeler"]);
  // Un objet qui tourne encore l'ancien code : 409, rien n'est fait.
  const ancien = await Worker.fetch(admin("/base/geler", { methode: "POST" }), { ...env, VERSION_PORTE: { id: "nouvelle", tag: "n" } });
  assert.equal(ancien.status, 409);
  assert.equal((await o.gel()), null);
});

test("l'administration : les exports listés et lus par leur en-tête, l'export à la demande, l'adresse Neon posée (D9)", async () => {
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
  // D9 : PUT seulement ; une adresse par le regroupement refusée ; rendue par son nom seul.
  assert.equal((await Worker.fetch(admin("/secrets", { methode: "POST", corps: { DATABASE_URL: NEON } }), env)).status, 405);
  const pooler = await Worker.fetch(admin("/secrets", { methode: "PUT", corps: { DATABASE_URL_NEON: "postgresql://r:x@ep-a-pooler.eu-central-1.aws.neon.tech/neondb" } }), env);
  assert.equal(pooler.status, 400);
  // L'hôte d'une adresse postgres: garde sa casse : « -POOLER » est aussi le regroupement.
  const majuscules = await Worker.fetch(admin("/secrets", { methode: "PUT", corps: { DATABASE_URL_NEON: "postgresql://r:x@EP-A-POOLER.eu-central-1.aws.neon.tech/neondb" } }), env);
  assert.equal(majuscules.status, 400);
  const pose = await Worker.fetch(admin("/secrets", { methode: "PUT", corps: { DATABASE_URL_NEON: NEON } }), env);
  assert.equal(await pose.text(), "rangés : DATABASE_URL_NEON");
  assert.equal(pose.headers.get("cache-control"), "no-store");
  // D9 au journal de la console : les refus et les noms rangés, jamais une adresse.
  const d9 = (await o.base()).audit.filter((a) => a.action === "secrets");
  assert.deepEqual(d9.map((a) => a.resultat), [
    "refusé : DATABASE_URL_NEON : une adresse postgres:// directe est attendue (pas « -pooler »)",
    "refusé : DATABASE_URL_NEON : une adresse postgres:// directe est attendue (pas « -pooler »)",
    "rangés : DATABASE_URL_NEON",
  ]);
  assert.doesNotMatch(JSON.stringify((await o.base()).audit), /role:secret|ep-essai|ep-a-pooler|neon\.tech/i);
  // Un objet qui tourne encore l'ancien code : D9 et l'invitation attendent aussi (409), rien n'est rangé ni créé.
  const ancien = { ...env, VERSION_PORTE: { id: "nouvelle", tag: "n" } };
  const secretsAncien = await Worker.fetch(admin("/secrets", { methode: "PUT", corps: { DATABASE_URL_NEON: NEON.replace("neondb", "autre") } }), ancien);
  assert.equal(secretsAncien.status, 409);
  assert.equal((await o.ctx.storage.get("secrets")).DATABASE_URL_NEON, NEON);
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
