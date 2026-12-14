// La console du banc (src/banc.js, wrangler.banc.jsonc ; phase 6, lot 7, essai 7) : sa seule route à elle, « activer », et
// rien d'autre ; la production ne la sert jamais.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AgentEurope } from "../../../porte/src/agent.js";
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

test("activer : refusé dès qu'une adresse Neon est posée (jamais sur une base vide)", async () => {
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
  const refus = await poster({ CONSOLE: espace(new Error("cette cellule garde l'adresse d'une base Neon jamais migrée : l'activer l'ouvrirait sur une base vide")), ADMIN_TOKEN: ADMIN });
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
  await assert.rejects(activer.call(objet({ env: { CONSOLE_BASE_URL: "postgres://u:mdp@neon.test/console" } })), /base vide/);
  await assert.rejects(activer.call(objet({ gel: { depuis: 1 } })), /gelée/);
  assert.deepEqual(await activer.call(objet({ active: true })), { active: true, deja: true }, "aucun redémarrage pour rien");
});

test("Neon retiré : le banc n'a plus de route pour remettre une console sur Neon", async () => {
  const CONSOLE = espace();
  const r = await poster({ CONSOLE, ADMIN_TOKEN: ADMIN }, { url: "https://megga-console-banc.api-963.workers.dev/admin/console/base/repartir-sur-neon" });
  assert.equal(r.status, 404, "passée au Worker de la console, qui ne la connaît pas");
  assert.equal(CONSOLE.appels.activer, 0);
  assert.equal(ConsoleDuBanc.prototype.repartirSurNeon, undefined);
});
