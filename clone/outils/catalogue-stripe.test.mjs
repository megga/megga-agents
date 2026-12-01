// Le script du catalogue de Stripe (outils/catalogue-stripe.mjs) : sa grille est celle du clone (commun/offres.ts), ses clés de
// prix sont celles que la porte cherche, son portail porte la métadonnée que la porte lit. Aucun appel à Stripe.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { configurationPortail, EVENEMENTS, plan, PRIX } from "./catalogue-stripe.mjs";

test("la grille du script est celle de commun/offres.ts", () => {
  const offres = readFileSync(new URL("../commun/offres.ts", import.meta.url), "utf8");
  const bloc = offres.match(/export const PRIX[^=]*= \{([\s\S]*?)\n\};/)[1];
  for (const [o, p] of Object.entries(PRIX)) {
    const x = bloc.match(new RegExp(`${o}: \\{ mois: ([\\d_]+), an: ([\\d_]+) \\}`));
    assert.ok(x, o);
    assert.deepEqual([Number(x[1].replace(/_/g, "")), Number(x[2].replace(/_/g, ""))], [p.mois, p.an]);
  }
});

test("neuf produits (une offre, une devise), dix-huit prix, aux clés que la porte cherche", () => {
  assert.equal(plan().length, 9);
  assert.ok(plan().every((o) => new Set(o.prix.map((x) => x.intervalle)).size === o.prix.length && o.prix.every((x) => x.devise === o.devise)));
  const cles = plan().flatMap((o) => o.prix.map((x) => x.cle));
  assert.equal(cles.length, 18);
  assert.ok(cles.every((c) => /^clone_(plus|pro|ultra)_(mois|an)_(chf|eur|usd)$/.test(c)));
  assert.deepEqual(plan().find((o) => o.cle === "clone_plus_eur").prix.find((x) => x.cle === "clone_plus_an_eur"), { cle: "clone_plus_an_eur", montant: 19900, devise: "eur", intervalle: "year" });
});

test("le portail du clone : la métadonnée lue par la porte, la baisse au renouvellement, la résiliation à la fin de la période", () => {
  const c = configurationPortail([{ id: "prod_1", prix: ["p1", "p2"] }]);
  assert.equal(c["metadata[usage]"], "clone");
  assert.equal(c["features[subscription_cancel][mode]"], "at_period_end");
  assert.equal(c["features[subscription_update][schedule_at_period_end][conditions][0][type]"], "decreasing_item_amount");
  assert.equal(c["features[subscription_update][products][0][prices][1]"], "p2");
  assert.equal(c["features[subscription_update][trial_update_behavior]"], "continue_trial");
});

test("les événements suivis sont ceux que la porte applique", () => {
  const porte = readFileSync(new URL("../src/porte/paiement.ts", import.meta.url), "utf8");
  const suivis = porte.match(/const SUIVIS = new Set\(\[([\s\S]*?)\]\)/)[1].match(/"[\w.]+"/g).map((x) => x.slice(1, -1));
  assert.deepEqual([...EVENEMENTS].sort(), [...suivis].sort());
});
