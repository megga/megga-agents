// Le calcul des vecteurs du catalogue (vecteurs-catalogue.mjs) sans réseau : un faux Workers AI rend des vecteurs
// déterministes ; on vérifie les textes, l'encodage, le fichier écrit, la vérification des témoins et le refus sans jeton.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { acces, calculer, cosinus, decoder, DIMENSIONS, empreinteTextes, encoder, enJson, options, RECETTE, texteSpecialiste, textesCatalogue, TEMOINS, verifier, verifierTextes } from "./vecteurs-catalogue.mjs";

const ACCES = { compte: "compte-essai", jeton: "jeton-essai" };

/** Un vecteur déterministe d'un texte. */
function vecteur(texte, derive = 0) {
  let h = 2166136261;
  for (const c of texte) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return Array.from({ length: DIMENSIONS }, (_, i) => Math.sin(h + i * 1.37) + derive * Math.cos(i));
}

/** Un faux Workers AI ; note les appels. */
function faux({ derive = 0, statut = 200 } = {}) {
  const appels = [];
  const f = async (url, init) => {
    appels.push({ url, init });
    if (url.includes("/ai/models/search")) return new Response(JSON.stringify({ result: [{ name: "@cf/baai/bge-m3", id: "version-essai" }] }));
    if (statut !== 200) return new Response("non", { status: statut });
    const { text } = JSON.parse(init.body);
    return new Response(JSON.stringify({ success: true, result: { shape: [text.length, DIMENSIONS], data: text.map((t) => vecteur(t, derive)) } }));
  };
  return { f, appels };
}

test("les textes : les 283 spécialistes, triés, le français puis le seul nom anglais", () => {
  const t = textesCatalogue();
  assert.equal(t.length, 283);
  assert.deepEqual(t.map((x) => x.id), [...t.map((x) => x.id)].sort());
  const marque = t.find((x) => x.id === "design-brand-guardian");
  assert.equal(marque.texte, "Gardien de marque. Garde votre image cohérente partout.\nBrand Guardian.");
  assert.equal(RECETTE, 2);
});

test("l'encodage en octets signés garde le sens (cosinus d'au moins 0,999)", () => {
  const v = vecteur("essai");
  assert.ok(cosinus(v, decoder(encoder(v))) > 0.999);
  assert.equal(Buffer.from(encoder(v), "base64").length, DIMENSIONS);
});

test("le fichier calculé : statut, catalogue, 283 vecteurs, témoins, jeton jamais écrit, par lots de 50", async () => {
  const { f, appels } = faux();
  const x = await calculer(ACCES, f);
  assert.equal(x.statut, "calcule");
  assert.equal(x.catalogue, 2);
  assert.equal(x.version_modele, "version-essai");
  assert.equal(Object.keys(x.specialistes).length, 283);
  assert.equal(x.temoins.length, TEMOINS.length);
  assert.equal(x.textes, empreinteTextes(textesCatalogue()));
  const json = enJson(x);
  assert.deepEqual(JSON.parse(json), x);
  assert.ok(!json.includes("jeton-essai"));
  const vecteurs = appels.filter((a) => a.url.includes("/ai/run/"));
  assert.equal(vecteurs.length, Math.ceil(283 / 50) + 1);
  assert.equal(vecteurs[0].init.headers.authorization, "Bearer jeton-essai");
  assert.ok(vecteurs.every((a) => a.url === "https://api.cloudflare.com/client/v4/accounts/compte-essai/ai/run/@cf/baai/bge-m3"));
});

test("--verifier : les mêmes témoins tiennent, un modèle qui dérive est refusé", async () => {
  const x = await calculer(ACCES, faux().f);
  assert.equal((await verifier(x, ACCES, faux().f)).ok, true);
  const derive = await verifier(x, ACCES, faux({ derive: 3 }).f);
  assert.equal(derive.ok, false);
  assert.ok(derive.cosinus.some((c) => c < 0.99));
  // Un fichier non calculé ne passe jamais.
  assert.equal((await verifier({ ...x, statut: "a_calculer" }, ACCES, faux().f)).ok, false);
});

test("une erreur de Workers AI arrête le calcul sans rien dire de la requête ; sans jeton, un refus clair", async () => {
  await assert.rejects(calculer(ACCES, faux({ statut: 403 }).f), /Workers AI a répondu 403/);
  assert.throws(() => acces({}), /CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN/);
});

test("une autre recette est refusée", () => {
  assert.throws(() => texteSpecialiste({ nom: "x", description: "y" }, { nom: "a", phrase: "b" }, 1), /recette inconnue/);
});

test("--verifier-textes : sans réseau, le fichier livré suit les textes et la recette du catalogue", async () => {
  const livre = JSON.parse(readFileSync(new URL("../commun/specialistes-vecteurs.json", import.meta.url), "utf8"));
  assert.equal(verifierTextes(livre), true);
  const x = await calculer(ACCES, faux().f);
  assert.equal(x.recette, 2);
  assert.equal(verifierTextes(x), true);
  assert.equal(verifierTextes({ ...x, recette: 1 }), false);
  assert.equal(verifierTextes({ ...x, textes: "autre" }), false);
  assert.equal(verifierTextes({ ...x, statut: "a_calculer" }), false);
  assert.equal((await verifier({ ...x, textes: "autre" }, ACCES, faux().f)).ok, false);
});

test("les options : une action à la fois", () => {
  assert.deepEqual(options([]), { action: "calcul" });
  assert.deepEqual(options(["--verifier"]), { action: "verifier" });
  assert.deepEqual(options(["--verifier-textes"]), { action: "verifier-textes" });
  assert.deepEqual(options(["--jeu"]), { action: "jeu" });
  assert.throws(() => options(["--texte=fr"]), /option inconnue/);
  assert.throws(() => options(["--verifier", "--jeu"]), /une seule action/);
});
