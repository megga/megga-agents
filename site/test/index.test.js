// Le Worker de megga.ai, sans Cloudflare : un faux ASSETS qui lit public/, une fausse liaison d'envoi, une fausse limite.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { defautsDe, empreintesDe, FICHIERS } from "../reprendre-maquette.mjs";
import Worker, { lireMessage, securityTxt } from "../src/index.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const EMPREINTES = JSON.parse(readFileSync(new URL("../empreintes.json", import.meta.url), "utf8"));

/** Les fichiers de public/, comme les sert Cloudflare : /a/ lit a/index.html, /a renvoie vers /a/, /404 lit 404.html. */
const ASSETS = {
  async fetch(requete) {
    const chemin = new URL(requete.url).pathname;
    const dossier = join(PUBLIC, chemin);
    if (!chemin.endsWith("/") && existsSync(join(dossier, "index.html"))) return new Response(null, { status: 307, headers: { location: `${chemin}/` } });
    const fichier = chemin.endsWith("/") ? join(dossier, "index.html") : existsSync(dossier) ? dossier : `${dossier}.html`;
    if (!existsSync(fichier)) return new Response("introuvable", { status: 404 });
    return new Response(readFileSync(fichier), { headers: { "content-type": fichier.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream" } });
  },
};

function environnement({ limite = true, envoi = null } = {}) {
  const envois = [];
  return {
    envois,
    env: {
      ASSETS,
      APP_URL: "https://app.megga.ai",
      CONTACT: "support@megga.ai",
      EXPEDITEUR: "contact@notifications.megga.ai",
      MICROSOFT_APPLICATION_ID: "11139c37-e038-4859-a519-4a71fd8250b8",
      LIMITE: { limit: async () => ({ success: limite }) },
      COURRIEL: {
        send: async (m) => {
          if (envoi) throw envoi;
          envois.push(m);
          return { messageId: "1" };
        },
      },
    },
  };
}

const MESSAGE = { prenom: "Camille", nom: "Martin", courriel: "Camille@Exemple.ch", telephone: "+41 79 000 00 00", message: "Bonjour,\nune question.", sujet: "Vos données", site: "" };

const poster = (corps, entetes = {}) =>
  new Request("https://megga.ai/contact/envoyer", {
    method: "POST",
    headers: { origin: "https://megga.ai", "content-type": "application/json", "cf-connecting-ip": "1.2.3.4", ...entetes },
    body: typeof corps === "string" ? corps : JSON.stringify(corps),
  });

test("www.megga.ai renvoie vers megga.ai, chemin et paramètres gardés", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://www.megga.ai/conditions/?a=1"), env);
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("location"), "https://megga.ai/conditions/?a=1");
  assert.match(r.headers.get("strict-transport-security"), /max-age=63072000/);
});

test("la racine renvoie vers l'application, pour l'instant (302)", async () => {
  const { env } = environnement();
  for (const chemin of ["/", "/index.html"]) {
    const r = await Worker.fetch(new Request(`https://megga.ai${chemin}`), env);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "https://app.megga.ai/");
  }
});

test("les pages légales et Contact sont servies, avec les en-têtes de sécurité", async () => {
  const { env } = environnement();
  for (const page of ["conditions", "confidentialite", "cookies", "mentions-legales", "contact"]) {
    const r = await Worker.fetch(new Request(`https://megga.ai/${page}/`), env);
    assert.equal(r.status, 200, page);
    const csp = r.headers.get("content-security-policy");
    for (const e of EMPREINTES) assert.ok(csp.includes(`'${e}'`), `${page} : ${e}`);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /default-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline[^;]*;[^;]*script-src|script-src[^;]*unsafe-inline/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(r.headers.get("set-cookie"), null);
  }
});

test("une page sans sa barre finale y est renvoyée", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/conditions"), env);
  assert.equal(r.status, 307);
  assert.equal(r.headers.get("location"), "/conditions/");
});

test("toute autre adresse : la page introuvable, en 404", async () => {
  const { env } = environnement();
  for (const chemin of ["/specialistes", "/confidentialité", "/404", "/404.html", "/a/b/c", "/connexion/index.html"]) {
    const r = await Worker.fetch(new Request(`https://megga.ai${chemin}`), env);
    assert.equal(r.status, 404, chemin);
    assert.match(await r.text(), /<h1>Page introuvable<\/h1>/);
    assert.ok(r.headers.get("content-security-policy"));
  }
});

test("seules les lectures sont permises hors du formulaire", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/conditions/", { method: "POST", body: "x" }), env);
  assert.equal(r.status, 405);
});

test("security.txt : le contact, l'expiration à six mois, la politique et l'adresse canonique", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/.well-known/security.txt"), env);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/plain/);
  const t = await r.text();
  assert.match(t, /^Contact: mailto:support@megga\.ai$/m);
  assert.match(t, /^Policy: https:\/\/megga\.ai\/mentions-legales\/#4-signaler-une-faille$/m);
  assert.match(t, /^Canonical: https:\/\/megga\.ai\/\.well-known\/security\.txt$/m);
  assert.match(t, /^Preferred-Languages: fr, en$/m);
  const expire = Date.parse(t.match(/^Expires: (.+)$/m)[1]);
  assert.ok(expire > Date.now() + 170 * 86_400_000 && expire < Date.now() + 190 * 86_400_000);
  assert.equal(securityTxt({ CONTACT: "" }), null);
  assert.equal(securityTxt({ CONTACT: "pas une adresse" }), null);
  const sans = await Worker.fetch(new Request("https://megga.ai/.well-known/security.txt"), { ...env, CONTACT: "" });
  assert.equal(sans.status, 404);
});

test("le fichier du domaine d'éditeur chez Microsoft", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/.well-known/microsoft-identity-association.json"), env);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(await r.json(), { associatedApplications: [{ applicationId: "11139c37-e038-4859-a519-4a71fd8250b8" }] });
  const sans = await Worker.fetch(new Request("https://megga.ai/.well-known/microsoft-identity-association.json"), { ...env, MICROSOFT_APPLICATION_ID: "" });
  assert.equal(sans.status, 404);
});

test("le formulaire part vers le support seulement, la réponse à l'adresse donnée", async () => {
  const { env, envois } = environnement();
  const r = await Worker.fetch(poster(MESSAGE), env);
  assert.equal(r.status, 204);
  assert.equal(envois.length, 1);
  const [m] = envois;
  assert.equal(m.to, "support@megga.ai");
  assert.deepEqual(m.from, { email: "contact@notifications.megga.ai", name: "megga.ai" });
  assert.equal(m.replyTo, "camille@exemple.ch");
  assert.equal(m.subject, "Contact : Vos données, Camille Martin");
  assert.match(m.text, /^Sujet : Vos données$/m);
  assert.match(m.text, /^De : Camille Martin <camille@exemple\.ch>$/m);
  assert.match(m.text, /^Téléphone : \+41 79 000 00 00$/m);
  assert.match(m.text, /Bonjour,\nune question\./);
  assert.equal(m.html, undefined);
});

test("un sujet inconnu devient le sujet par défaut ; sans téléphone, pas de ligne", async () => {
  const { env, envois } = environnement();
  await Worker.fetch(poster({ ...MESSAGE, sujet: "Autre chose", telephone: "" }), env);
  assert.equal(envois[0].subject, "Contact : Une question sur votre clone, Camille Martin");
  assert.doesNotMatch(envois[0].text, /Téléphone/);
});

test("un retour à la ligne dans le nom ne fabrique aucun en-tête", async () => {
  const { env, envois } = environnement();
  await Worker.fetch(poster({ ...MESSAGE, prenom: "Camille\r\nBcc: autre@exemple.ch", nom: "Martin" }), env);
  assert.doesNotMatch(envois[0].subject, /[\r\n]/);
  assert.equal(envois[0].to, "support@megga.ai");
});

test("le champ piège rempli : réponse normale, rien ne part", async () => {
  const { env, envois } = environnement();
  const r = await Worker.fetch(poster({ ...MESSAGE, site: "https://spam.example" }), env);
  assert.equal(r.status, 204);
  assert.equal(envois.length, 0);
});

test("refusé : une autre origine, un autre format, trop de messages, trop long, une autre méthode", async () => {
  const { env, envois } = environnement();
  assert.equal((await Worker.fetch(poster(MESSAGE, { origin: "https://ailleurs.example" }), env)).status, 403);
  assert.equal((await Worker.fetch(poster(MESSAGE, { origin: "" }), env)).status, 403);
  assert.equal((await Worker.fetch(poster(MESSAGE, { "content-type": "text/plain" }), env)).status, 415);
  assert.equal((await Worker.fetch(poster("{pas du json", {}), env)).status, 400);
  assert.equal((await Worker.fetch(poster("x".repeat(20_001)), env)).status, 413);
  assert.equal((await Worker.fetch(new Request("https://megga.ai/contact/envoyer"), env)).status, 405);
  const limite = environnement({ limite: false });
  assert.equal((await Worker.fetch(poster(MESSAGE), limite.env)).status, 429);
  assert.equal(envois.length + limite.envois.length, 0);
});

test("un formulaire mal rempli est refusé", async () => {
  const { env, envois } = environnement();
  for (const faux of [
    { prenom: "" },
    { nom: " " },
    { courriel: "pas-une-adresse" },
    { courriel: "a@b" },
    { telephone: "appelez-moi" },
    { message: "" },
    { message: "x".repeat(5001) },
    { prenom: "x".repeat(81) },
  ]) {
    const r = await Worker.fetch(poster({ ...MESSAGE, ...faux }), env);
    assert.equal(r.status, 400, JSON.stringify(faux).slice(0, 60));
  }
  assert.equal(envois.length, 0);
  assert.equal(lireMessage(null), null);
  assert.equal(lireMessage([MESSAGE]), null);
});

test("un envoi refusé : 502, et le journal ne garde ni l'adresse ni le message", async () => {
  const { env } = environnement({ envoi: Object.assign(new Error("refus pour camille@exemple.ch"), { code: "E_DELIVERY_FAILED" }) });
  const journal = [];
  const avant = console.error;
  console.error = (...a) => journal.push(a.join(" "));
  try {
    const r = await Worker.fetch(poster(MESSAGE), env);
    assert.equal(r.status, 502);
  } finally {
    console.error = avant;
  }
  assert.equal(journal.length, 1);
  assert.doesNotMatch(journal[0], /camille|Bonjour/i);
  assert.match(journal[0], /E_DELIVERY_FAILED/);
});

test("public/ est la copie de la maquette : tous les fichiers, chaque script autorisé, rien chez un tiers", () => {
  const vues = new Set();
  for (const f of FICHIERS) {
    assert.ok(existsSync(join(PUBLIC, f)), f);
    if (!f.endsWith(".html")) continue;
    const html = readFileSync(join(PUBLIC, f), "utf8");
    assert.deepEqual(defautsDe(f, html), []);
    for (const e of empreintesDe(html)) {
      assert.ok(EMPREINTES.includes(e), `${f} : script sans empreinte, relancer reprendre-maquette.mjs`);
      vues.add(e);
    }
  }
  assert.deepEqual([...vues].sort(), [...EMPREINTES].sort(), "une empreinte ne sert plus");
});

test("les liens des pages restent sur megga.ai, app.megga.ai ou des adresses e-mail", () => {
  for (const f of FICHIERS.filter((x) => x.endsWith(".html"))) {
    const html = readFileSync(join(PUBLIC, f), "utf8");
    for (const [, lien] of html.matchAll(/href="([^"]+)"/g)) {
      if (/^(\.\.\/|\/|#|mailto:support@megga\.ai$)/.test(lien)) continue;
      assert.ok(/^https:\/\/(app\.megga\.ai|developers\.google\.com\/terms\/api-services-user-data-policy|myaccount\.google\.com|account\.live\.com|myapps\.microsoft\.com|stripe\.com|edoeb\.admin\.ch|cloudflare\.com)/.test(lien) || /^[a-z-]+\/$/.test(lien), `${f} : ${lien}`);
    }
  }
});
