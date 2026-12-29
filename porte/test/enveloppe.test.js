import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";

// Les conversations du mois épuisées : l'objet garde l'état, le conteneur qui tourne le reçoit, l'endormi n'est pas réveillé.
function objet({ running = true, statut = 200 } = {}) {
  const recus = [];
  const stock = new Map();
  const ctx = {
    id: { name: "essai" },
    blockConcurrencyWhile: (f) => f(),
    storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v), delete: async (k) => stock.delete(k), list: async () => new Map() },
    container: {
      running,
      setInactivityTimeout: async () => {},
      getTcpPort: () => ({
        fetch: async (u, o) => {
          recus.push([new URL(u).pathname, JSON.parse(o.body), Boolean(o.headers["x-megga-interne"])]);
          return new Response("{}", { status: statut });
        },
      }),
    },
  };
  const annuaire = { prepare: () => ({ bind: () => ({ first: async () => ({ id: "essai", zone: "europe", actif: 1, config: "{}" }) }) }) };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE: annuaire });
  a.demarrer = async () => { throw new Error("ne doit pas démarrer"); };
  return { a, recus, stock };
}

test("un conteneur qui tourne reçoit l'arrêt, puis la reprise", async () => {
  const { a, recus, stock } = objet();
  assert.deepEqual(await a.enveloppe(true), { vide: true, conteneur: true });
  assert.equal(stock.get("enveloppe_vide"), true);
  assert.deepEqual(await a.enveloppe(false), { vide: false, conteneur: true });
  assert.equal(stock.has("enveloppe_vide"), false);
  assert.deepEqual(recus, [["/interne/enveloppe", { vide: true }, true], ["/interne/enveloppe", { vide: false }, true]]);
});

test("un conteneur endormi n'est pas réveillé : il lit l'état en démarrant", async () => {
  const { a, recus } = objet({ running: false });
  assert.deepEqual(await a.enveloppe(true), { vide: true, conteneur: false });
  assert.deepEqual(recus, []);
  assert.equal((await a.environnement()).ENVELOPPE_VIDE, "1");
  await a.enveloppe(false);
  assert.equal("ENVELOPPE_VIDE" in (await a.environnement()), false);
});

test("un conteneur qui refuse : l'erreur remonte, l'atelier redemandera", async () => {
  const { a } = objet({ statut: 404 }); // une image d'avant
  await assert.rejects(a.enveloppe(true), /enveloppe 404/);
});
