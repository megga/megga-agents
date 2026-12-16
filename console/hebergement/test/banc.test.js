// La console du banc (src/banc.js, wrangler.banc.jsonc ; phase 6, lot 7, essai 7) : le Worker de la console tel quel, sous un
// « main » à part. Sa route « activer » est passée en production avec le retrait de Neon (test/base.test.js l'essaie).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Banc, * as banc from "../src/banc.js";
import Worker, * as production from "../src/index.js";

test("le banc sert le Worker de la production tel quel : la même entrée, la même classe, rien en plus", () => {
  assert.equal(Banc, Worker);
  assert.equal(banc.ConsoleConteneur, production.ConsoleConteneur);
  assert.deepEqual(Object.keys(banc).filter((k) => k !== "default").sort(), Object.keys(production).filter((k) => k !== "default").sort());
});

test("la production ne sert jamais l'entrée du banc ; le banc n'a ni route de production ni seau de la production", () => {
  const sans = (t) => t.replace(/^\s*\/\/.*$/gm, "");
  const prod = sans(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.match(prod, /"main": "src\/index\.js"/);
  assert.doesNotMatch(prod, /banc/);
  const b = sans(readFileSync(new URL("../wrangler.banc.jsonc", import.meta.url), "utf8"));
  assert.match(b, /"name": "megga-console-banc"/);
  assert.match(b, /"main": "src\/banc\.js"/);
  assert.match(b, /"workers_dev": true/);
  assert.doesNotMatch(b, /"routes"|"pattern"|custom_domain|console\.megga\.ai|app\.megga\.ai|clone\.megga\.ai|megga-agents\.api|megga-recopies-eu|megga-exports-eu|send_email|script_name|"services"/);
  assert.match(b, /"bucket_name": "megga-agents-banc"/);
});
