// outils/liste-relais.mjs : la liste des entreprises contrôlée avant d'être posée. Ses fautes, une par une : test/relais-entreprises-liste.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const SCRIPT = new URL("./liste-relais.mjs", import.meta.url).pathname;
const lancer = (entree, ...args) => {
  const r = spawnSync("node", [SCRIPT, ...args], { input: typeof entree === "string" ? entree : JSON.stringify(entree), encoding: "utf8" });
  return { statut: r.status, sortie: r.stdout + r.stderr };
};
const entreprise = (n, x = {}) => ({ empreintes: [n.toString(16).padStart(64, "0")], adresse: `https://gestes-${n}.exemple.test/mcp`, whatsapp: [String(100000000000000 + n)], instagram: [], ...x });

/** Rien de la liste ne se lit dans ce qui s'affiche, pas même un morceau. */
function rienRepete(sortie, l) {
  for (const e of l) for (const v of [...e.empreintes, ...e.whatsapp, ...e.instagram, e.adresse, new URL(e.adresse).hostname]) assert.ok(!sortie.includes(v.slice(0, 12)), "une valeur est répétée");
}

test("une liste juste passe, avec son compte et sa taille ; rien n'en est répété", () => {
  const l = [entreprise(1), entreprise(2)];
  const r = lancer(l);
  assert.equal(r.statut, 0, r.sortie);
  assert.match(r.sortie, new RegExp(`juste : 2 entreprise\\(s\\), ${JSON.stringify(l).length} octets sur 5000`));
  rienRepete(r.sortie, l);
});

test("une adresse ou un compte communs à deux entreprises, une adresse de MEGGA, une liste vide de sens : refusées sans être répétées", () => {
  const un = entreprise(1);
  for (const [l, faute] of [
    [[un, entreprise(2, { adresse: un.adresse })], /entreprise 2 : son adresse est déjà dans la liste/],
    [[un, entreprise(2, { whatsapp: un.whatsapp })], /entreprise 2 : un compte est déjà dans la liste/],
    [[un, entreprise(2, { instagram: un.whatsapp })], /entreprise 2 : un compte est déjà dans la liste/],
    [[un, entreprise(2, { adresse: "https://clone.megga.ai/mcp" })], /entreprise 2 : son adresse est refusée/],
  ]) {
    const r = lancer(l);
    assert.equal(r.statut, 1);
    assert.match(r.sortie, faute);
    rienRepete(r.sortie, l);
  }
  for (const brut of ["", "{", "{}", '[{"adresse":"https://gestes-1.exemple.test/mcp"}]']) {
    const r = lancer(brut);
    assert.equal(r.statut, 1);
    assert.ok(!r.sortie.includes("exemple.test"));
  }
});

test("une liste juste mais trop grande pour un secret est refusée", () => {
  const l = Array.from({ length: 40 }, (_, i) => entreprise(i + 1));
  const r = lancer(l);
  assert.equal(r.statut, 1);
  assert.match(r.sortie, /ne tient pas dans un secret/);
  rienRepete(r.sortie, l);
});

test("la liste ne passe pas en argument, et n'est pas répétée", () => {
  const r = lancer("", JSON.stringify([entreprise(1)]));
  assert.equal(r.statut, 2);
  assert.ok(!r.sortie.includes("exemple.test"));
});
