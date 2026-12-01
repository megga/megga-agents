// Le registre d'effacements de la console (phase 6 de la base, lot 4 ; D6) : le chemin du conteneur vers l'objet
// (effacements.megga.internal, avec le bail du démarrage), l'inscription au bail du service normal, et l'entrée que le
// conteneur appelle. Le vrai registre de la porte (porte/src/effacements.js), dans le stockage de l'objet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { empreinte } from "../../../porte/src/effacements.js";
import { inscrireAuRegistre } from "../src/index.js";
import { muet, objet } from "./outils.js";

/** Un objet de la console passé à l'option B et démarré : son bail est celui du service normal. */
async function demarre() {
  const x = objet();
  await x.o.recopie().activer(true);
  await x.o.fetch(new Request("https://console.megga.ai/admin"));
  const bail = (await x.o.recopie().charger()).bail.id;
  return { ...x, bail };
}

test("au démarrage, le chemin du registre porte le bail de ce démarrage ; sans l'entrée, une alerte, et la console tourne", async () => {
  const { journal, bail } = await demarre();
  const [hote, cible] = journal.interceptions.at(-1);
  assert.equal(hote, "effacements.megga.internal");
  assert.deepEqual(cible.effacements, { bail });
  const sans = objet();
  delete sans.ctx.exports.EffacementsSortant;
  await sans.o.recopie().activer(true);
  let r;
  await muet(async () => (r = await sans.o.fetch(new Request("https://console.megga.ai/admin"))));
  assert.equal(r.status, 200);
  assert.ok((await sans.o.etat()).alertes.some((a) => a.quoi === "recopie_effacements"));
});

test("inscrire : au bail en service, le registre garde l'empreinte du compte, jamais l'identifiant ; une seconde fois, pas nouvelle", async () => {
  const { o, bail, stock } = await demarre();
  const journal = [];
  const log = console.log;
  console.log = (x) => journal.push(String(x));
  try {
    assert.deepEqual(await o.inscrireEffacement({ bail, personne: "compte:Ab12" }), { ok: true, nouvelle: true });
    assert.deepEqual(await o.inscrireEffacement({ bail, personne: "compte:Ab12" }), { ok: true, nouvelle: false });
  } finally {
    console.log = log;
  }
  const { cle, entrees } = await o.registre().tout();
  assert.deepEqual(entrees.map((x) => x.e), [await empreinte(cle, "compte:Ab12")]);
  assert.doesNotMatch(JSON.stringify([...stock.m.keys()]) + journal.join(""), /Ab12/);
});

test("refusé : un autre bail (un conteneur périmé), un service à part, une forme inconnue", async () => {
  const { o, bail } = await demarre();
  assert.deepEqual(await o.inscrireEffacement({ bail: "autre", personne: "compte:u1" }), { ok: false, code: "bail" });
  assert.deepEqual(await o.inscrireEffacement({ personne: "compte:u1" }), { ok: false, code: "bail" });
  for (const personne of ["u1", "+41790000000", "compte:", "compte:a b", "compte:ondine@exemple.fr", 42])
    assert.deepEqual(await o.inscrireEffacement({ bail, personne }), { ok: false, code: "forme" }, String(personne));
  const e = await o.recopie().charger();
  e.bail.service = "restauration";
  assert.deepEqual(await o.inscrireEffacement({ bail, personne: "compte:u1" }), { ok: false, code: "bail" });
  assert.equal(await o.registre().nombre(), 0);
});

test("l'entrée du conteneur : POST /inscrire seulement ; 400, 403, 503 ; la réponse ne dit que si l'inscription est nouvelle", async () => {
  const { o, bail } = await demarre();
  const req = (corps, { methode = "POST", chemin = "/inscrire" } = {}) =>
    new Request(`http://effacements.megga.internal${chemin}`, { method: methode, ...(methode === "POST" ? { body: JSON.stringify(corps) } : {}) });
  assert.equal((await inscrireAuRegistre(req({}, { methode: "GET" }), o, { bail })).status, 404);
  assert.equal((await inscrireAuRegistre(req({}, { chemin: "/autre" }), o, { bail })).status, 404);
  assert.equal((await inscrireAuRegistre(req({ personne: "u1" }), o, { bail })).status, 400);
  assert.equal((await inscrireAuRegistre(req({ personne: "compte:u1" }), o, { bail: "perime" })).status, 403);
  const r = await inscrireAuRegistre(req({ personne: "compte:u1" }), o, { bail });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { nouvelle: true });
  const injoignable = { inscrireEffacement: async () => { throw new Error("objet injoignable"); } };
  let r503;
  await muet(async () => (r503 = await inscrireAuRegistre(req({ personne: "compte:u1" }), injoignable, { bail })));
  assert.equal(r503.status, 503);
});
