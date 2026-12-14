// La console du banc (src/banc.js, wrangler.banc.jsonc ; phase 6, lot 7, essai 7) : sa seule route à elle, « activer », et
// rien d'autre ; la production ne la sert jamais.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AgentEurope } from "../../../porte/src/agent.js";
import { EtatRecopie } from "../../../porte/src/recopie.js";
import Banc, { ConsoleConteneur as ConsoleDuBanc } from "../src/banc.js";
import { ConsoleConteneur } from "../src/index.js";
import { ADMIN } from "./outils.js";

const ROUTE = "https://megga-console-banc.api-963.workers.dev/admin/console/base/activer";

/** Un faux espace d'objets : il compte les appels à activerOptionB. */
function espace(reponse = { active: true, deja: false }) {
  const appels = { activer: 0, juridiction: null, nom: null };
  return {
    appels,
    jurisdiction(j) {
      appels.juridiction = j;
      return {
        getByName(nom) {
          appels.nom = nom;
          return {
            async activerOptionB() {
              appels.activer++;
              if (reponse instanceof Error) throw reponse;
              return reponse;
            },
            async repartirSurNeon() {
              appels.neon = (appels.neon ?? 0) + 1;
              if (reponse instanceof Error) throw reponse;
              return { neon: true };
            },
          };
        },
      };
    },
  };
}

const poster = (env, { jeton = ADMIN, methode = "POST", url = ROUTE } = {}) =>
  Banc.fetch(new Request(url, { method: methode, headers: jeton ? { authorization: `Bearer ${jeton}` } : {} }), env, {});

test("activer : refusé sans le jeton, ou avec un autre", async () => {
  const CONSOLE = espace();
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { jeton: null })).status, 401);
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { jeton: "un-autre" })).status, 401);
  assert.equal((await poster({ CONSOLE }, { jeton: "" })).status, 401, "sans ADMIN_TOKEN posé, jamais ouvert");
  assert.equal(CONSOLE.appels.activer, 0);
});

test("activer : POST seulement", async () => {
  const CONSOLE = espace();
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { methode: "GET" })).status, 405);
  assert.equal(CONSOLE.appels.activer, 0);
});

test("activer : refusé dès qu'une adresse Neon est posée (la console de production se migre)", async () => {
  const CONSOLE = espace();
  const r = await poster({ CONSOLE, ADMIN_TOKEN: ADMIN, CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/console" });
  assert.equal(r.status, 409);
  assert.doesNotMatch(await r.text(), /mdp|neon\.test/, "l'adresse n'est jamais rendue");
  assert.equal(CONSOLE.appels.activer, 0);
});

test("activer : la méthode de la porte, sur l'objet unique de la console, en juridiction UE", async () => {
  const CONSOLE = espace();
  const r = await poster({ CONSOLE, ADMIN_TOKEN: ADMIN });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { active: true, deja: false });
  assert.deepEqual(CONSOLE.appels, { activer: 1, juridiction: "eu", nom: "console" });
  const refus = await poster({ CONSOLE: espace(new Error("cette cellule a une base Neon : la migrer (phase 4), pas l'activer")), ADMIN_TOKEN: ADMIN });
  assert.equal(refus.status, 409);
});

test("tout le reste passe au Worker de la console tel quel", async () => {
  // Un chemin interne venu d'Internet : refusé au bord par le Worker de la console, sans joindre l'objet.
  const CONSOLE = espace();
  const r = await Banc.fetch(new Request("https://megga-console-banc.api-963.workers.dev/interne/vider", { method: "POST" }), { CONSOLE, ADMIN_TOKEN: ADMIN }, {});
  assert.equal(r.status, 404);
  assert.equal(CONSOLE.appels.activer, 0);
  assert.equal(typeof Banc.scheduled, "function");
});

test("la production ne sert jamais l'entrée du banc ; le banc n'a ni route de production ni seau de la production", () => {
  const sans = (t) => t.replace(/^\s*\/\/.*$/gm, "");
  const production = sans(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.match(production, /"main": "src\/index\.js"/);
  assert.doesNotMatch(production, /banc/);
  const banc = sans(readFileSync(new URL("../wrangler.banc.jsonc", import.meta.url), "utf8"));
  assert.match(banc, /"name": "megga-console-banc"/);
  assert.match(banc, /"main": "src\/banc\.js"/);
  assert.match(banc, /"workers_dev": true/);
  assert.doesNotMatch(banc, /"routes"|"pattern"|custom_domain|console\.megga\.ai|app\.megga\.ai|clone\.megga\.ai|megga-agents\.api|megga-recopies-eu|megga-exports-eu|send_email|script_name|"services"/);
  assert.match(banc, /"bucket_name": "megga-agents-banc"/);
});

test("la classe du banc : celle de la production, plus activerOptionB de la porte ; la production ne l'a pas", () => {
  assert.ok(ConsoleDuBanc.prototype instanceof ConsoleConteneur);
  assert.equal(ConsoleDuBanc.famille, "console");
  assert.equal(typeof ConsoleDuBanc.prototype.activerOptionB, "function");
  assert.equal(ConsoleConteneur.prototype.activerOptionB, undefined, "jamais dans la classe de production");
  assert.equal(typeof AgentEurope.prototype.activerOptionB, "function");
});

test("la méthode du banc garde elle-même : une adresse Neon, le gel, une console déjà active", async () => {
  const activer = ConsoleDuBanc.prototype.activerOptionB;
  const objet = (o = {}) => ({ env: o.env ?? {}, gel: async () => o.gel ?? null, recopie: () => ({ active: async () => o.active ?? false }) });
  await assert.rejects(activer.call(objet({ env: { CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/console" } })), /se migre/);
  await assert.rejects(activer.call(objet({ gel: { depuis: 1 } })), /gelée/);
  assert.deepEqual(await activer.call(objet({ active: true })), { active: true, deja: true }, "aucun redémarrage pour rien");
});

const NEON = "https://megga-console-banc.api-963.workers.dev/admin/console/base/repartir-sur-neon";

test("repartir sur Neon : le jeton, POST, jamais avec CONSOLE_BASE_URL ; sinon la méthode de l'objet", async () => {
  const CONSOLE = espace();
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { url: NEON, jeton: "un-autre" })).status, 401);
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { url: NEON, methode: "GET" })).status, 405);
  assert.equal((await poster({ CONSOLE, ADMIN_TOKEN: ADMIN, CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/c" }, { url: NEON })).status, 409);
  assert.equal(CONSOLE.appels.neon, undefined);
  const r = await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { url: NEON });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { neon: true });
  assert.equal(CONSOLE.appels.neon, 1);
  assert.equal(CONSOLE.appels.activer, 0, "jamais activer à la place");
});

/** Un stockage en mémoire, et un objet de la console du banc autour (seulement ce que repartirSurNeon lit). */
function objetBanc({ env = {}, gel = { depuis: 1, restauration: false }, running = false, secrets = { DATABASE_URL: "postgres://u:p@ep-x.eu-central-1.aws.neon.tech/neondb" }, recopie = null } = {}) {
  const donnees = new Map(Object.entries({ gel, secrets, ...(recopie ? { recopie } : {}) }).filter(([, v]) => v != null));
  const stockage = { async get(k) { return donnees.get(k); }, async put(k, v) { donnees.set(k, structuredClone(v)); }, async delete(k) { donnees.delete(k); } };
  const audit = [];
  const o = Object.create(ConsoleDuBanc.prototype);
  Object.assign(o, { env, ctx: { storage: stockage, container: { running } }, auditer: async (a, r) => audit.push([a, r]) });
  o.recopie = () => (o.etatRecopie ??= new EtatRecopie(stockage));
  return { o, donnees, audit };
}

const ACTIVE = { active: true, incarnation: "inc", inscrite: true, lignee: 3, source: null, temoins: { 1: 4, 3: 12 }, lignees: { 1: { ouverte: 1, fermee: 2 }, 3: { ouverte: 3, fermee: null } }, niveaux: {}, bail: null, retires: [] };

test("repartir sur Neon : ses gardes (production, gel, conteneur, adresse, migration ou restauration en cours)", async () => {
  await assert.rejects(objetBanc({ env: { CONSOLE_BASE_URL: "postgres://u:p@h/c" }, recopie: ACTIVE }).o.repartirSurNeon(), /production/);
  await assert.rejects(objetBanc({ gel: null, recopie: ACTIVE }).o.repartirSurNeon(), /geler d'abord/);
  await assert.rejects(objetBanc({ gel: { depuis: 1, restauration: true }, recopie: ACTIVE }).o.repartirSurNeon(), /geler d'abord/, "le gel d'une restauration ne compte pas");
  await assert.rejects(objetBanc({ running: true, recopie: ACTIVE }).o.repartirSurNeon(), /tourne encore/);
  await assert.rejects(objetBanc({ secrets: {}, recopie: ACTIVE }).o.repartirSurNeon(), /aucune adresse Neon/);
  await assert.rejects(objetBanc({ recopie: { ...ACTIVE, migration: { etape: "copie" } } }).o.repartirSurNeon(), /migration est en cours/);
  await assert.rejects(objetBanc({ recopie: { ...ACTIVE, restauration: { etape: "service" } } }).o.repartirSurNeon(), /restauration est en cours/);
  const { o, donnees } = objetBanc({ recopie: { ...ACTIVE, active: false } });
  assert.deepEqual(await o.repartirSurNeon(), { neon: true, deja: true });
  assert.equal(donnees.get("recopie").active, false);
});

test("repartir sur Neon : comme la fin d'un retour arrière, la lignée de l'option B abandonnée, une lignée neuve et vide", async () => {
  const { o, donnees, audit } = objetBanc({ recopie: ACTIVE });
  const r = await o.repartirSurNeon();
  assert.deepEqual(r, { neon: true, abandonnee: 3, lignee: 4 });
  const e = donnees.get("recopie");
  assert.equal(e.active, false);
  assert.equal(e.lignee, 4);
  assert.equal(e.temoins[4], 0);
  assert.equal(e.temoins[3], 12, "la lignée abandonnée garde son témoin pour la fenêtre de restauration");
  assert.ok(e.abandonnees.some((a) => a.lignee === 3));
  assert.ok(e.lignees[3].fermee, "fermée");
  assert.deepEqual(e.lignees[4], { ouverte: null, fermee: null });
  assert.equal(e.incarnation, "inc", "la même incarnation : la migration ouvrira la lignée 4");
  assert.equal(audit.length, 1);
  // Puis la migration s'ouvre sur cette lignée neuve (porte/src/recopie.js, ouvrirMigration).
  const m = await o.recopie().ouvrirMigration({ proprietaire: "console" });
  assert.equal(m.lignee, 4);
});

test("la production n'a jamais repartirSurNeon", () => {
  assert.equal(ConsoleConteneur.prototype.repartirSurNeon, undefined);
  assert.equal(typeof ConsoleDuBanc.prototype.repartirSurNeon, "function");
});
