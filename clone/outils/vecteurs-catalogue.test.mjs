// Le calcul des vecteurs du catalogue (vecteurs-catalogue.mjs) sans réseau : un faux Workers AI rend des vecteurs
// déterministes ; on vérifie les textes, l'encodage, le fichier écrit, la vérification des témoins et le refus sans jeton.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { acces, calculer, cosinus, decoder, DIMENSIONS, empreinteTextes, encoder, enJson, options, texteSpecialiste, textesCatalogue, TEMOINS, verifier, VERSIONS } from "./vecteurs-catalogue.mjs";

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

test("les textes : les 283 spécialistes, triés, en français puis en anglais", () => {
  const t = textesCatalogue();
  assert.equal(t.length, 283);
  assert.deepEqual(t.map((x) => x.id), [...t.map((x) => x.id)].sort());
  const marque = t.find((x) => x.id === "design-brand-guardian");
  assert.match(marque.texte, /^Gardien de marque\. Garde votre image cohérente partout\.\nBrand Guardian\. /);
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
  assert.equal((await verifier(JSON.parse(readFileSync(new URL("../commun/specialistes-vecteurs.json", import.meta.url), "utf8")), ACCES, faux().f)).ok, false);
});

test("une erreur de Workers AI arrête le calcul sans rien dire de la requête ; sans jeton, un refus clair", async () => {
  await assert.rejects(calculer(ACCES, faux({ statut: 403 }).f), /Workers AI a répondu 403/);
  assert.throws(() => acces({}), /CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN/);
});

test("--texte=fr : nom et phrase en français, puis le seul nom anglais, sans la description", () => {
  const t = textesCatalogue(undefined, undefined, 2);
  assert.equal(t.length, 283);
  const marque = t.find((x) => x.id === "design-brand-guardian");
  assert.equal(marque.texte, "Gardien de marque. Garde votre image cohérente partout.\nBrand Guardian.");
  assert.notEqual(empreinteTextes(t), empreinteTextes(textesCatalogue()));
  assert.throws(() => texteSpecialiste({ nom: "x", description: "y" }, { nom: "a", phrase: "b" }, 3), /recette inconnue/);
});

test("--texte=fr : un fichier à part, en recette 2, que --verifier contrôle avec ses propres textes", async () => {
  const x = await calculer(ACCES, faux().f, 2, 2);
  assert.equal(x.recette, 2);
  assert.equal(x.textes, empreinteTextes(textesCatalogue(undefined, undefined, 2)));
  assert.equal(Object.keys(x.specialistes).length, 283);
  assert.equal((await verifier(x, ACCES, faux().f)).ok, true);
  // Le fichier mixte relu comme s'il était en recette 2 ne tient plus : les textes ont changé.
  const mixte = await calculer(ACCES, faux().f);
  assert.equal((await verifier({ ...mixte, recette: 2 }, ACCES, faux().f)).textes, false);
  assert.notEqual(VERSIONS.fr.fichier, VERSIONS.mixte.fichier);
});

test("les options : une action, une version, et le jeu sans recette", () => {
  assert.deepEqual(options([]), { action: "calcul", version: "mixte", ...VERSIONS.mixte });
  assert.deepEqual(options(["--texte=fr"]), { action: "calcul", version: "fr", ...VERSIONS.fr });
  assert.deepEqual(options(["--verifier", "--texte=fr"]), { action: "verifier", version: "fr", ...VERSIONS.fr });
  assert.equal(options(["--jeu"]).action, "jeu");
  assert.throws(() => options(["--jeu", "--texte=fr"]), /le jeu ne dépend pas de la recette/);
  assert.throws(() => options(["--texte=en"]), /texte inconnu/);
  assert.throws(() => options(["--texte=mixte"]), /texte inconnu/);
  assert.throws(() => options(["--verifier", "--jeu"]), /une seule action/);
  assert.throws(() => options(["--autre"]), /option inconnue/);
});
