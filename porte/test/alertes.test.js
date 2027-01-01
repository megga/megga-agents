// Les alertes envoyées (20.11.2026) : le déclencheur fait évaluer l'atelier, la porte envoie les courriels.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXEMPLES } from "../../clone/test/courriels-exemples.ts";
import { rendreCourriel } from "../../clone/commun/courriels.ts";
import { courrielValide, donneesValides, francais, evaluerAlertes, evaluerRecharges } from "../src/alertes.js";
import { declencher, recevoir, stripeBienForme } from "../src/index.js";

const COURRIEL = { a: "julien@example.com", sujet: "Alerte : Tours en échec, Exemple SA", texte: "Tours en échec : 12 %." };
const exemple = (id) => structuredClone(EXEMPLES.find((e) => e.id === id));
// Les e-mails que l'atelier envoie, avec les liens qu'il emploie (l'espace des clients, les alertes de la console).
const PERMIS = {
  "e-inscrit": { ...exemple("e-inscrit"), lien: "https://app.megga.ai" },
  "e-filleul": { ...exemple("e-filleul"), lien: "https://app.megga.ai" },
  "e-parrain": { ...exemple("e-parrain"), lien: "https://app.megga.ai" },
  "e-plafond": { ...exemple("e-plafond"), lien: "https://app.megga.ai" },
  "i-regle": { ...exemple("i-regle"), lien: "https://console.megga.ai/admin/sante" },
};

function poster(corps, env, jeton = "admin") {
  return recevoir(
    new Request("https://porte.essai/admin/courriel", {
      method: "POST",
      headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
      body: JSON.stringify(corps),
    }),
    env,
  );
}

/** Ce que `f` écrit aux journaux (console.log, warn, error), sans rien afficher. */
async function journaux(f) {
  const lignes = [];
  const anciens = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(anciens)) console[k] = (...x) => lignes.push(x.map(String).join(" "));
  try {
    await f();
  } finally {
    Object.assign(console, anciens);
  }
  return lignes;
}

/** Toutes les images d'un e-mail viennent du site, et il y en a. */
const imagesDuSite = (html) => {
  const images = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map((m) => new URL(m[1]));
  return images.length > 0 && images.every((u) => u.origin === "https://megga.ai" && u.pathname.startsWith("/courriels/"));
};

test("l'ancienne forme : une adresse, un sujet d'une ligne, un texte borné", () => {
  assert.deepEqual(courrielValide(COURRIEL), COURRIEL);
  for (const faux of [
    { ...COURRIEL, a: "pas une adresse" },
    { ...COURRIEL, a: ["julien@example.com"] },
    { ...COURRIEL, sujet: "Alerte\r\nBcc: autre@example.com" },
    { ...COURRIEL, sujet: "" },
    { ...COURRIEL, texte: "x".repeat(4001) },
    null,
    [],
  ]) {
    assert.equal(courrielValide(faux), null);
  }
});

test("la nouvelle forme : les e-mails de l'atelier seulement, des champs bornés, rien en trop", () => {
  for (const d of Object.values(PERMIS)) {
    assert.deepEqual(courrielValide({ a: COURRIEL.a, donnees: d }), { a: COURRIEL.a, donnees: d, theme: "clair" }, d.id);
    assert.deepEqual(courrielValide({ a: COURRIEL.a, donnees: d, theme: "sombre" })?.theme, "sombre");
  }
  const { seuil, ...sansSeuil } = PERMIS["i-regle"];
  assert.ok(seuil && donneesValides(sansSeuil)); // le seuil est facultatif (Rétabli, Sans données)
  assert.deepEqual(donneesValides({ ...PERMIS["e-inscrit"], plein: true }), { ...PERMIS["e-inscrit"], plein: true }); // facultatif
  // Un e-mail qui n'est pas celui de l'atelier : refusé (codes, sécurité, argent, relais de la porte, inconnu).
  for (const id of ["c-inscription", "s-connexion", "a-refus", "p-parrain", "n-achat", "i-relais", "reponse", "x", "__proto__", "constructor", "toString"])
    assert.equal(donneesValides({ ...exemple(id), id }), null, id);
  const e = PERMIS["e-parrain"];
  const r = PERMIS["i-regle"];
  for (const faux of [
    { ...e, conversations: 100_001 },
    { ...e, conversations: -1 },
    { ...e, conversations: 1.5 },
    { ...e, conversations: "200" },
    { ...e, recompenses: 1001 },
    { ...e, autre: 1 },
    { ...e, lien: "https://exemple.com" },
    { ...e, lien: "http://app.megga.ai" },
    { ...e, lien: "https://app.megga.ai.exemple.com" },
    { ...e, lien: "https://app.megga.ai/?x=<b>" },
    { ...e, lien: "https://app.megga.ai//exemple.com" },
    { ...e, lien: "https://app.megga.ai/a/..//exemple.com" },
    { ...e, lien: "https://app.megga.ai/.//exemple.com" },
    { ...e, lien: "https://app.megga.ai/clone/.." },
    { ...e, lien: "javascript:alert(1)" },
    { ...e, lien: `https://app.megga.ai/${"a".repeat(300)}` },
    { ...PERMIS["e-filleul"], code: "abc<b>" },
    { ...PERMIS["e-filleul"], code: "X".repeat(21) },
    { ...r, regle: "x".repeat(81) },
    { ...r, entreprise: "x".repeat(81) },
    { ...r, entreprise: "Atelier\r\nBcc: x@y.ch" },
    { ...r, valeur: "x".repeat(41) },
    { ...r, seuil: "x".repeat(61) },
    { ...r, apercu: "x".repeat(201) },
    { ...r, etat: "Panique" },
    { ...r, regle: " " },
    { ...r, periode: undefined },
    { ...PERMIS["e-inscrit"], plein: "oui" },
    { ...PERMIS["e-inscrit"], plein: false },
    { ...PERMIS["e-plafond"], plein: true },
    { id: "e-plafond", lien: "https://app.megga.ai" },
    null,
    [],
  ])
    assert.equal(donneesValides(faux), null, JSON.stringify(faux)?.slice(0, 80));
  // Une forme mêlée, un thème inconnu, un champ en trop au premier niveau : refusés.
  assert.equal(courrielValide({ ...COURRIEL, donnees: e }), null);
  assert.equal(courrielValide({ a: COURRIEL.a, donnees: e, theme: "rose" }), null);
  assert.equal(courrielValide({ a: COURRIEL.a, donnees: e, html: "<p>" }), null);
  assert.equal(courrielValide({ a: COURRIEL.a, donnees: null }), null);
  assert.equal(courrielValide({ a: "x", donnees: e }), null);
});

test("la porte rend la nouvelle forme avec le gabarit, l'ancienne en texte seul ; jeton d'administration exigé", async () => {
  const envoyes = [];
  const env = { ADMIN_TOKEN: "admin", COURRIEL_DE: "alertes@megga.ai", COURRIEL: { send: async (m) => envoyes.push(m) } };
  assert.equal((await poster(COURRIEL, env, "faux")).status, 401);
  assert.equal((await poster({ a: COURRIEL.a, donnees: PERMIS["e-filleul"] }, env, "faux")).status, 401);
  assert.equal(envoyes.length, 0);
  // L'ancienne forme : texte seul, sans HTML.
  assert.equal((await poster(COURRIEL, env)).status, 200);
  assert.deepEqual(envoyes.pop(), { to: COURRIEL.a, from: { email: "alertes@megga.ai", name: "MEGGA" }, subject: COURRIEL.sujet, text: francais(COURRIEL.texte) });
  // La nouvelle : le sujet, le texte et le HTML du gabarit, au thème demandé (clair par défaut).
  for (const d of Object.values(PERMIS))
    for (const theme of [undefined, "clair", "sombre"]) {
      const r = await poster({ a: COURRIEL.a, donnees: d, ...(theme ? { theme } : {}) }, env);
      assert.equal(r.status, 200, d.id);
      const rendu = rendreCourriel(d, { theme: theme ?? "clair" });
      const m = envoyes.pop();
      assert.deepEqual(m, { to: COURRIEL.a, from: { email: "alertes@megga.ai", name: "MEGGA" }, subject: rendu.sujet, text: rendu.texte, html: rendu.html });
      assert.ok(!/megga\.ch/.test(m.html + m.text), d.id); // les images viennent de megga.ai
      assert.ok(imagesDuSite(m.html) && m.html.includes(`href="${d.lien}"`), d.id);
    }
  assert.ok(rendreCourriel(PERMIS["i-regle"], { theme: "sombre" }).html !== rendreCourriel(PERMIS["i-regle"]).html);
  // Le code du filleul et les nombres arrivent dans l'e-mail ; un nom d'entreprise est échappé.
  await poster({ a: COURRIEL.a, donnees: { ...PERMIS["i-regle"], entreprise: "<b>Atelier</b> & Cie" } }, env);
  const m = envoyes.pop();
  assert.ok(m.html.includes("&lt;b&gt;Atelier&lt;/b&gt; &amp; Cie") && !m.html.includes("<b>Atelier"));
  await poster({ a: COURRIEL.a, donnees: PERMIS["e-filleul"] }, env);
  assert.ok(envoyes.pop().text.includes(PERMIS["e-filleul"].code));
  // Refusés : 400, sans rien envoyer, sans l'adresse ni un texte aux journaux ni dans la réponse.
  let refus;
  const lignes = await journaux(async () => {
    for (const corps of [{ ...COURRIEL, a: "x" }, { a: COURRIEL.a, donnees: { ...exemple("c-inscription") } }, { a: COURRIEL.a, donnees: { ...PERMIS["i-regle"], regle: "x".repeat(81) } }]) {
      refus = await poster(corps, env);
      assert.equal(refus.status, 400);
      assert.ok(!(await refus.text()).includes(COURRIEL.a));
    }
  });
  assert.equal(envoyes.length, 0);
  assert.ok(lignes.every((l) => !l.includes(COURRIEL.a) && !l.includes("Atelier Morel")));
  const refuse = { ...env, COURRIEL: { send: async () => { throw Object.assign(new Error("julien@example.com"), { code: "E_REFUS" }); } } };
  let r2;
  const lignes2 = await journaux(async () => (r2 = await poster({ a: COURRIEL.a, donnees: PERMIS["i-regle"] }, refuse)));
  assert.equal(r2.status, 502);
  assert.ok(!(await r2.text()).includes("julien@example.com"));
  assert.ok(lignes2.length && lignes2.every((l) => !l.includes(COURRIEL.a) && !l.includes("Atelier Morel")) && lignes2.some((l) => l.includes("E_REFUS")));
  assert.equal((await poster(COURRIEL, { ADMIN_TOKEN: "admin" })).status, 503); // liaison absente
});

test("la typographie française du texte seul", () => {
  assert.equal(francais("Tours en échec : 12 % ; « oui » ?"), "Tours en échec\u00a0: 12 %\u00a0; «\u00a0oui\u00a0»\u00a0?");
  assert.equal(francais("Prix: 3"), "Prix\u00a0: 3");
});

test("le déclencheur demande l'évaluation à l'atelier, avec le jeton de MEGGA", async () => {
  const vues = [];
  const atelier = { fetch: async (r) => { vues.push([r.method, new URL(r.url).pathname, r.headers.get("authorization")]); return new Response("{}"); } };
  assert.equal(await evaluerAlertes({ ADMIN_TOKEN: "admin" }, atelier), 200);
  assert.deepEqual(vues, [["POST", "/atelier/alertes/evaluer", "Bearer admin"]]);
  assert.equal(await evaluerAlertes({ ADMIN_TOKEN: "admin" }, { fetch: async () => { throw new Error("injoignable"); } }), 0);
  assert.equal(await evaluerAlertes({ ADMIN_TOKEN: "admin" }, null), null);

  const attendus = [];
  const relais = [];
  atelier.relayerAlertes = async (statut) => (relais.push(statut), "relayé");
  // Le relevé de l'atelier : après l'évaluation (lente ici), qui a réveillé son conteneur.
  const releves = [];
  const fetchAvant = atelier.fetch;
  let evaluee = false;
  atelier.fetch = async (r) => {
    const rep = await fetchAvant(r);
    if (new URL(r.url).pathname === "/atelier/alertes/evaluer") await new Promise((ok) => setTimeout(ok, 20)).then(() => (evaluee = true));
    return rep;
  };
  atelier.relever = async () => (releves.push(evaluee), "relevé");
  const env = { ADMIN_TOKEN: "admin", ATELIER: { jurisdiction: () => ({ getByName: () => atelier }) } };
  declencher({}, env, { waitUntil: (p) => attendus.push(p) });
  // L'évaluation, le relais des alertes de l'atelier (avec le statut de l'évaluation), son relevé, les recharges.
  assert.deepEqual(await Promise.all(attendus), [200, "relayé", "relevé", 200]);
  assert.deepEqual(relais, [200]);
  assert.deepEqual(releves, [true]);
  // Après les alertes, les recharges sous le seuil (Stripe).
  assert.deepEqual(vues.slice(1).map((v) => v[1]), ["/atelier/alertes/evaluer", "/atelier/recharges/evaluer"]);
  assert.equal(await evaluerRecharges({ ADMIN_TOKEN: "admin" }, null), null);
  // Un relevé qui échoue (un objet encore ancien, sans relever) ne lève rien.
  atelier.relever = async () => { throw new Error("objet ancien"); };
  const autres = [];
  declencher({}, env, { waitUntil: (p) => autres.push(p) });
  assert.equal((await Promise.all(autres))[2], null);
});

test("un événement de Stripe : signature et longueur bien formées, sinon l'atelier ne se réveille pas", async () => {
  const signature = "t=1794950000,v1=" + "a".repeat(64);
  const entetes = (s, l = "20") => new Headers({ "stripe-signature": s, "content-length": l });
  assert.equal(stripeBienForme(entetes(signature)), true);
  assert.equal(stripeBienForme(entetes("t=1794950000,v0=abc,v1=" + "b".repeat(64))), true);
  for (const faux of [entetes(""), entetes("t=x,v1=" + "a".repeat(64)), entetes("t=1,v1=court"), entetes(signature, String(300 * 1024)),
    new Headers({ "stripe-signature": signature })]) {
    assert.equal(stripeBienForme(faux), false);
  }
  const vus = [];
  const env = { ATELIER: { jurisdiction: () => ({ getByName: () => ({ fetch: async (r) => { vus.push(new URL(r.url).pathname); return new Response("{}"); } }) }) } };
  const corps = '{"type":"x"}';
  const envoyer = (s) => recevoir(new Request("https://porte.essai/stripe", { method: "POST", headers: { "stripe-signature": s, "content-length": String(corps.length) }, body: corps }), env);
  assert.equal((await envoyer("t=1,v1=faux")).status, 400);
  assert.deepEqual(vus, []);
  assert.equal((await envoyer(signature)).status, 200);
  assert.deepEqual(vus, ["/stripe"]);
});
