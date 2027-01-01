// Le Worker de megga.ai, sans Cloudflare : un faux ASSETS qui lit public/, une fausse liaison d'envoi, une fausse limite.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { defautsDe, empreintesDe, FICHIERS, LENIS, pagesDe, scriptsDe } from "../reprendre-maquette.mjs";
import { composer, ENTREPRISES, PAGES } from "../reprendre-vitrine.mjs";
import Worker, { cleVisiteur, entetesSecurite, lireDemande, lireMessage, Plafond, securityTxt } from "../src/index.js";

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

/** Le plafond du jour, avec le vrai objet sur un stockage en mémoire. */
function plafond(max = 100) {
  const stockage = new Map();
  const objet = new Plafond({ storage: { get: async (k) => stockage.get(k), put: async (k, v) => void stockage.set(k, v) } }, { PLAFOND_JOUR: String(max) });
  return { stockage, idFromName: (n) => n, get: () => ({ fetch: () => objet.fetch() }) };
}

function environnement({ limite = true, envoi = null, max = 100 } = {}) {
  const envois = [];
  const cles = [];
  const p = plafond(max);
  return {
    envois,
    cles,
    stockage: p.stockage,
    env: {
      PLAFOND: p,
      ASSETS,
      CONTACT: "support@megga.ai",
      EXPEDITEUR: "contact@notifications.megga.ai",
      MICROSOFT_APPLICATION_ID: "11139c37-e038-4859-a519-4a71fd8250b8",
      LIMITE: {
        limit: async ({ key }) => {
          cles.push(key);
          return { success: limite };
        },
      },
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

const MESSAGE = { prenom: "Camille", nom: "Martin", courriel: "Camille@Exemple.ch", telephone: "+41 79 000 00 00", message: "Bonjour,\nune question.", sujet: "Vos données", pays: "CH", site: "" };
const DEMANDE = { entreprise: "Atelier Martin", metier: "Hôtel", pays: "Suisse", taille: "6 à 20", forfait: "pro", prenom: "Camille", nom: "Martin", courriel: "Camille@Exemple.ch", telephone: "", outils: "Google Agenda", message: "Les horaires.\nLes prix.", site: "" };

const poster = (corps, entetes = {}) =>
  new Request("https://megga.ai/contact/envoyer", {
    method: "POST",
    headers: { origin: "https://megga.ai", "content-type": "application/json", "cf-connecting-ip": "1.2.3.4", ...entetes },
    body: typeof corps === "string" ? corps : JSON.stringify(corps),
  });

test("www.megga.ai et http renvoient vers https://megga.ai, chemin et paramètres gardés, port retiré", async () => {
  const { env } = environnement();
  for (const depart of ["https://www.megga.ai/conditions/?a=1", "http://www.megga.ai:8080/conditions/?a=1", "http://megga.ai/conditions/?a=1"]) {
    const r = await Worker.fetch(new Request(depart), env);
    assert.equal(r.status, 301, depart);
    assert.equal(r.headers.get("location"), "https://megga.ai/conditions/?a=1");
    assert.match(r.headers.get("strict-transport-security"), /max-age=63072000/);
  }
});

test("la racine sert la vitrine, sans renvoi", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/"), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("location"), null);
  assert.equal(await r.text(), readFileSync(join(PUBLIC, "index.html"), "utf8"));
});

test("robots.txt de megga.ai : tout se lit, avec le plan du site, qui ne nomme que des pages servies", async () => {
  const { env } = environnement();
  const robots = await (await Worker.fetch(new Request("https://megga.ai/robots.txt"), env)).text();
  assert.equal(robots, "User-agent: *\nAllow: /\nSitemap: https://megga.ai/sitemap.xml\n");
  const plan = [...readFileSync(join(PUBLIC, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(plan.some((adresse) => adresse === "https://megga.ai/entreprises/"));
  for (const adresse of plan) assert.equal((await Worker.fetch(new Request(adresse), env)).status, 200, adresse);
});

test("les pages légales et Contact sont servies, avec les en-têtes de sécurité", async () => {
  const { env } = environnement();
  for (const page of ["conditions", "confidentialite", "cookies", "mentions-legales", "contact", "prix", "entreprises", "entreprises/demande"]) {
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
    // Aucune page réécrite par Cloudflare (le masquage des adresses e-mail, un script que la politique refuserait).
    assert.match(r.headers.get("cache-control") ?? "", /(^|, )no-transform$/, page);
  }
});

test("no-transform s'ajoute à ce que la réponse dit de son cache, une seule fois", () => {
  const cas = [
    [undefined, "no-transform"],
    ["no-store", "no-store, no-transform"],
    ["public, max-age=3600", "public, max-age=3600, no-transform"],
    ["public, no-transform", "public, no-transform"],
  ];
  for (const [avant, apres] of cas) {
    const h = new Headers(avant ? { "cache-control": avant } : {});
    assert.equal(entetesSecurite(h).get("cache-control"), apres, String(avant));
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
  for (const chemin of ["/support/", "/confidentialité", "/404", "/404.html", "/a/b/c", "/connexion/index.html"]) {
    const r = await Worker.fetch(new Request(`https://megga.ai${chemin}`), env);
    assert.equal(r.status, 404, chemin);
    assert.match(await r.text(), /<h1>Page introuvable<\/h1>/);
    assert.ok(r.headers.get("content-security-policy"));
  }
});

test("seules les lectures sont permises hors du formulaire, et la réponse le dit (Allow)", async () => {
  const { env } = environnement();
  for (const chemin of ["/conditions/", "/.well-known/security.txt", "/.well-known/microsoft-identity-association.json", "/"]) {
    for (const methode of ["POST", "DELETE", "PUT"]) {
      const r = await Worker.fetch(new Request(`https://megga.ai${chemin}`, { method: methode, body: methode === "DELETE" ? undefined : "x" }), env);
      assert.equal(r.status, 405, `${methode} ${chemin}`);
      assert.equal(r.headers.get("allow"), "GET, HEAD");
    }
  }
  const formulaire = await Worker.fetch(new Request("https://megga.ai/contact/envoyer"), env);
  assert.equal(formulaire.status, 405);
  assert.equal(formulaire.headers.get("allow"), "POST");
  // HEAD : les en-têtes, sans corps.
  const tete = await Worker.fetch(new Request("https://megga.ai/.well-known/security.txt", { method: "HEAD" }), env);
  assert.equal(tete.status, 200);
  assert.equal(await tete.text(), "");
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
    { telephone: "0".repeat(41) },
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

test("chaque page de public/ : reprise par un des deux scripts, chaque script autorisé, rien chez un tiers", () => {
  assert.deepEqual(pagesDe(PUBLIC), [...FICHIERS.filter((f) => f.endsWith(".html")), ...PAGES].sort());
  const vues = new Set();
  for (const f of pagesDe(PUBLIC)) {
    const html = readFileSync(join(PUBLIC, f), "utf8");
    assert.deepEqual(defautsDe(f, html), []);
    for (const e of empreintesDe(html)) {
      assert.ok(EMPREINTES.includes(e), `${f} : script sans empreinte, relancer reprendre-vitrine.mjs`);
      vues.add(e);
    }
  }
  assert.deepEqual([...vues].sort(), [...EMPREINTES].sort(), "une empreinte ne sert plus");
});

test("les pages Entreprises en ligne sont celles de pages/", () => {
  for (const page of Object.keys(ENTREPRISES)) assert.equal(readFileSync(join(PUBLIC, page), "utf8"), composer(page), `${page} : relancer reprendre-vitrine.mjs`);
});

test("la vitrine ne garde aucune marque de travail", () => {
  for (const f of PAGES) assert.doesNotMatch(readFileSync(join(PUBLIC, f), "utf8"), /à fournir|maquette|brouillon à relire|Julien/i, f);
});

/** Une page sans ses scripts, écrits comme les lit un navigateur (<SCRIPT>, </script x>). */
const sansScripts = (html) => html.split(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/i).join("");

test("aucun lien, image, style ou script de nos pages ne mène à rien, et chaque ancre existe", () => {
  for (const f of pagesDe(PUBLIC)) {
    const html = readFileSync(join(PUBLIC, f), "utf8");
    // Sans les scripts : ils composent des adresses par morceaux.
    for (const [, lien] of sansScripts(html).matchAll(/\b(?:href|src)="([^"]*)"/g)) {
      if (/^(https:|mailto:|data:)/.test(lien)) continue;
      const url = new URL(lien, `https://megga.ai/${f.replace(/index\.html$/, "")}`);
      const chemin = join(PUBLIC, decodeURIComponent(url.pathname), url.pathname.endsWith("/") ? "index.html" : "");
      assert.ok(existsSync(chemin), `${f} : ${lien}`);
      // La page Demande lit le forfait dans l'ancre : ses valeurs sont vérifiées plus bas.
      if (url.hash && !url.pathname.endsWith("/demande/")) assert.ok(readFileSync(chemin, "utf8").includes(`id="${decodeURIComponent(url.hash.slice(1))}"`), `${f} : ${lien}, ancre absente`);
    }
  }
});

test("les prix affichés : l'année vaut dix mois, et la page Demande connaît chaque forfait", () => {
  const html = readFileSync(join(PUBLIC, "entreprises/index.html"), "utf8");
  const prix = [...html.matchAll(/data-m="(\d+)" data-a="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(prix, [[149, 1490], [349, 3490], [790, 7900], [1790, 17900]]);
  const liens = [...html.matchAll(/href="demande\/#([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(liens, ["depart", "essentiel", "pro", "business", "entreprise"]);
  for (const forfait of liens) assert.ok(lireDemande({ ...DEMANDE, forfait })?.message, forfait);
});

test("les prix d'entreprise sont les mêmes partout : la page Entreprises, la demande, la page Prix", () => {
  const lire = (f) => readFileSync(join(PUBLIC, f), "utf8").replaceAll("&nbsp;", " ").replaceAll("&#8239;", " ").replace(/[\u00a0\u202f]/g, " ");
  const entreprises = lire("entreprises/index.html");
  const demande = lire("entreprises/demande/index.html");
  const mois = [...entreprises.matchAll(/data-m="(\d+)"/g)].map((m) => Number(m[1]));
  const ecrit = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  ["Départ", "Essentiel", "Pro", "Business"].forEach((nom, i) => assert.ok(demande.includes(`${nom}, ${ecrit(mois[i])} CHF par mois`), nom));
  assert.ok(lire("prix/index.html").includes(`Dès ${mois[0]} CHF par mois, hors taxes`));
  assert.ok(entreprises.match(/<meta name="description" content="([^"]*)"/)[1].includes(`dès ${mois[0]} CHF par mois`));
});

test("la vitrine ne promet ni la réflexion approfondie, ni des applications fermées en production", () => {
  const texte = (f) => readFileSync(join(PUBLIC, f), "utf8").replaceAll("&nbsp;", " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  // Aucune tâche du clone ne lance cette gamme ; à retirer d'ici quand le moteur la lance.
  assert.doesNotMatch(texte("prix/index.html"), /réflexion approfondie/i);
  // Les deux voies des applications tierces, clone/wrangler.jsonc : le jour où l'une s'ouvre, cet essai demande de relire ces pages.
  const clone = readFileSync(join(PUBLIC, "../../clone/wrangler.jsonc"), "utf8");
  for (const voie of ["COMPOSIO", "APPLICATIONS_CLE"]) assert.match(clone, new RegExp(`"${voie}": "ferme"`), `${voie} est ouverte : l'accueil, les Intégrations et la page Prix sont à relire`);
  for (const f of ["index.html", "integrations/index.html", "prix/index.html"]) {
    const html = readFileSync(join(PUBLIC, f), "utf8").replace(/&nbsp;|&#8239;|[\u00a0\u202f]/g, " ");
    // Le HTML entier : les descriptions et les noms lus à voix haute comptent aussi.
    assert.doesNotMatch(html, /1\s?800|Notion|HubSpot|Stripe|Dropbox|Trello|Asana|Airtable|QuickBooks|PayPal|Zoom|Calendly|Typeform|Google (Drive|Sheets|Docs|Meet)|WhatsApp|MailChimp|Slack|Odoo|Par sa clé|formulaires/i, f);
    // Les logos sans nom : seuls Gmail et Google Agenda sont dessinés dans la page, Outlook est une image.
    const fonds = new Set([...html.matchAll(/class="(?:tuile|lgo|px-c app|k-logo)[^"]*" style="--tc:(#[0-9A-F]{6})/gi)].map((m) => m[1].toUpperCase()));
    // Google Drive a le même bleu que Google Agenda : un seul dessin sur ce bleu.
    const bleus = new Set([...html.matchAll(/style="--tc:#4285F4[^"]*"[^>]*>(<svg\b[\s\S]*?<\/svg>)/g)].map((m) => m[1].match(/ d="([^"]+)"/)[1]));
    assert.ok(bleus.size <= 1, f);
    assert.deepEqual([...fonds].filter((c) => !["#EA4335", "#4285F4", "#E3EEF9"].includes(c)), [], f);
  }
  // Le blog, article par article.
  for (const f of PAGES.filter((f) => f.startsWith("blog/"))) {
    const html = readFileSync(join(PUBLIC, f), "utf8").replace(/&nbsp;|&#8239;|[\u00a0\u202f]/g, " ");
    assert.doesNotMatch(html, /1\s?800|Notion|HubSpot|Stripe|Dropbox|Trello|Airtable|QuickBooks|PayPal|Zoom|Calendly|Typeform|Google (Drive|Sheets|Docs|Meet)|MailChimp|Slack|Odoo|FreeAgent|Zoho|Asana|WhatsApp|Par sa clé|formulaire|comptabilité connectée/i, f);
    // L'ancien onboarding, et les envois sans accord (clone/src/titulaire/moteur.ts, « envois_autonomes »).
    assert.doesNotMatch(html, /six questions|laissé faire seul|envoie seul|envoyé seule/i, f);
  }
  assert.ok(existsSync(join(PUBLIC, "img/outlook.svg")));
  assert.match(texte("prix/index.html"), /Google ou Microsoft, avec votre accord\. Les autres applications ne sont pas encore ouvertes\./);
  assert.match(texte("integrations/index.html"), /Les autres applications ne sont pas encore ouvertes\./);
});

test("tant que les Conditions disent la bêta gratuite, la page Prix le dit aussi et ne vend pas d'essai", () => {
  const texte = (f) => readFileSync(join(PUBLIC, f), "utf8").replaceAll("&nbsp;", " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  const prix = texte("prix/index.html");
  assert.match(texte("conditions/index.html"), /Pendant la bêta, votre compte est gratuit : il reçoit 25 crédits par mois, sans carte ni abonnement/);
  assert.match(prix, /Pendant la bêta, votre clone est gratuit : 25 crédits par mois, sans carte ni abonnement\. Plus, Pro et Ultra ouvriront ensuite\./);
  assert.doesNotMatch(prix, /14 jours|Essayer (Plus|Pro|Ultra)/);
});

test("« Créer mon clone » mène à l'inscription du clone, pas à la connexion", () => {
  assert.ok(existsSync(join(PUBLIC, "../../console/src/app/clone/inscription/page.tsx")));
  for (const f of PAGES) {
    const html = readFileSync(join(PUBLIC, f), "utf8");
    const liens = [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>Créer mon clone<\/a>/g)].map((x) => x[1]);
    assert.ok(liens.length > 0, f);
    assert.ok(!html.includes("/connexion/inscription"), f);
    for (const l of liens) assert.equal(l, "https://app.megga.ai/clone/inscription", f);
  }
});

test("chaque page de la vitrine suit « réduire les animations » de l'appareil, et reste lisible sans JavaScript", () => {
  for (const f of PAGES) {
    const html = readFileSync(join(PUBLIC, f), "utf8");
    const tete = scriptsDe(html.split("</head>")[0]).find((s) => s.includes('classList.add("rm")'));
    for (const [reduit, adresse, attendu] of [[true, "", true], [false, "", false], [false, "?rm", true]]) {
      const classes = new Set();
      runInNewContext(tete, { location: { search: adresse }, matchMedia: (q) => ({ matches: reduit && q === "(prefers-reduced-motion: reduce)" }), document: { documentElement: { classList: { add: (c) => classes.add(c) } } } });
      assert.equal(classes.has("rm"), attendu, f);
    }
    assert.match(html, /html:not\(\.js\) \.q-rep \{\s*height: auto;?\s*\}/, f);
    if (/<form\b/.test(html)) assert.match(html, /<noscript><p class="ct-err large">[^<]*support@megga\.ai/, f);
    assert.doesNotMatch(html, /class="px-prix" data-m="\d+" data-a="\d+"><\/span>/, f);
  }
  assert.deepEqual(defautsDe("p", '<a class="btn" href="#">Créer</a>'), ["p : un lien qui ne mène nulle part"]);
});

test("les images et la police des e-mails sont servies par megga.ai/courriels/, que la maquette ne contient pas", async () => {
  const fichiers = readdirSync(join(PUBLIC, "courriels"));
  assert.ok(fichiers.length > 0);
  for (const f of fichiers) {
    if (f === "LICENCE-Figtree.txt") continue;
    const octets = readFileSync(join(PUBLIC, "courriels", f));
    if (f.endsWith(".woff2")) {
      assert.match(f, /^figtree-[a-z-]+\.woff2$/, f);
      assert.equal(octets.subarray(0, 4).toString("latin1"), "wOF2", `${f} : pas une police woff2`);
      continue;
    }
    assert.match(f, /^[a-z0-9-]+\.png$/, f);
    assert.deepEqual([...octets.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${f} : pas un PNG`);
  }
  const r = await Worker.fetch(new Request("https://megga.ai/courriels/logo-clair.png"), environnement().env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const police = await Worker.fetch(new Request("https://megga.ai/polices/poppins-500.woff2"), environnement().env);
  assert.equal(police.headers.get("access-control-allow-origin"), "*");
  const page = await Worker.fetch(new Request("https://megga.ai/contact/"), environnement().env);
  assert.equal(page.headers.get("access-control-allow-origin"), null);
});

test("les liens des pages restent sur megga.ai, app.megga.ai ou des adresses e-mail", () => {
  for (const f of pagesDe(PUBLIC)) {
    const html = sansScripts(readFileSync(join(PUBLIC, f), "utf8"));
    for (const [, lien] of html.matchAll(/href="([^"]+)"/g)) {
      if (/^(\.\.?\/|\/|#|mailto:support@megga\.ai$)/.test(lien)) continue;
      assert.ok(/^https:\/\/(app\.megga\.ai|developers\.google\.com|myaccount\.google\.com|account\.live\.com|myapps\.microsoft\.com|stripe\.com|edoeb\.admin\.ch|cloudflare\.com)(\/|$|[?#])/.test(lien) || /^([a-z-]+\/)+(#[a-z]+)?$/.test(lien), `${f} : ${lien}`);
    }
  }
});

test("le téléphone tel qu'on l'écrit ; les caractères de contrôle retirés ; une adresse avec un contrôle refusée", async () => {
  for (const telephone of ["079/123 45 67", "+41 79 000 00 00, int. 12", "(022) 555-12-12"]) {
    assert.ok(lireMessage({ ...MESSAGE, telephone })?.message, telephone);
  }
  assert.equal(lireMessage({ ...MESSAGE, telephone: "1".repeat(41) }), null);
  const lu = lireMessage({ ...MESSAGE, prenom: "Cam\u202Eille\u0000", nom: "Mar\u2028tin", message: "Ligne 1\r\nLigne 2\u0007\tfin" }).message;
  assert.equal(lu.prenom, "Cam ille");
  assert.equal(lu.nom, "Mar tin");
  assert.equal(lu.message, "Ligne 1\nLigne 2\tfin");
  for (const courriel of ["a\u0000b@exemple.ch", "a@exe\u0085mple.ch", "a@b"]) assert.equal(lireMessage({ ...MESSAGE, courriel }), null, JSON.stringify(courriel));
});

test("la clé de la limite : l'IPv4 entière, le préfixe /64 en IPv6", () => {
  assert.equal(cleVisiteur("1.2.3.4"), "1.2.3.4");
  assert.equal(cleVisiteur("2001:db8:aaaa:bbbb:1:2:3:4"), "2001:db8:aaaa:bbbb::/64");
  assert.equal(cleVisiteur("2001:DB8:AAAA:BBBB:ffff::1"), "2001:db8:aaaa:bbbb::/64");
  assert.equal(cleVisiteur("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(cleVisiteur("2001:0db8:0000:0001::abcd"), "2001:db8:0:1::/64");
  assert.equal(cleVisiteur(null), "inconnue");
});

test("dix adresses d'un même /64 : une seule clé, la limite les arrête ensemble", async () => {
  const { env, cles } = environnement();
  for (let i = 1; i <= 10; i++) await Worker.fetch(poster(MESSAGE, { "cf-connecting-ip": `2001:db8:1:2::${i.toString(16)}` }), env);
  assert.deepEqual([...new Set(cles)], ["2001:db8:1:2::/64"]);
});

test("le plafond du jour, pour tous : au-delà, plus rien ne part jusqu'au lendemain ; un robot ou un refus ne compte pas", async () => {
  const { env, envois, stockage } = environnement({ max: 2 });
  assert.equal((await Worker.fetch(poster(MESSAGE), env)).status, 204);
  assert.equal((await Worker.fetch(poster({ ...MESSAGE, site: "robot" }), env)).status, 204);
  assert.equal((await Worker.fetch(poster({ ...MESSAGE, courriel: "faux" }), env)).status, 400);
  assert.equal((await Worker.fetch(poster(MESSAGE, { "cf-connecting-ip": "5.6.7.8" }), env)).status, 204);
  const trop = await Worker.fetch(poster(MESSAGE, { "cf-connecting-ip": "9.9.9.9" }), env);
  assert.equal(trop.status, 429);
  assert.equal(envois.length, 2);
  // Le lendemain, le compte repart.
  stockage.set("compte", { jour: "2000-01-01", n: 2 });
  assert.equal((await Worker.fetch(poster(MESSAGE), env)).status, 204);
  assert.equal(envois.length, 3);
  // Sans l'objet du plafond, rien ne part.
  const sans = environnement();
  delete sans.env.PLAFOND;
  assert.equal((await Worker.fetch(poster(MESSAGE), sans.env)).status, 429);
  assert.equal(sans.envois.length, 0);
});

test("un corps trop long n'est jamais lu en entier : la taille annoncée, puis le flux borné", async () => {
  const { env, envois } = environnement();
  const annonce = new Request("https://megga.ai/contact/envoyer", {
    method: "POST",
    headers: { origin: "https://megga.ai", "content-type": "application/json", "content-length": "100000000" },
    body: JSON.stringify(MESSAGE),
  });
  assert.equal((await Worker.fetch(annonce, env)).status, 413);
  let lus = 0;
  const flux = new ReadableStream({
    pull(c) {
      lus += 4096;
      c.enqueue(new TextEncoder().encode("x".repeat(4096)));
      if (lus > 1_000_000) c.close();
    },
  });
  const sansTaille = new Request("https://megga.ai/contact/envoyer", { method: "POST", headers: { origin: "https://megga.ai", "content-type": "application/json" }, body: flux, duplex: "half" });
  assert.equal((await Worker.fetch(sansTaille, env)).status, 413);
  assert.ok(lus < 40_000, `lu : ${lus}`);
  assert.equal(envois.length, 0);
});

test("la reprise refuse ce que la politique de sécurité bloquerait en ligne", () => {
  assert.deepEqual(defautsDe("p", "<script>ok()</script>"), []);
  assert.deepEqual(defautsDe("p", LENIS), []);
  assert.equal(defautsDe("p", '<script src="/tiers/autre.js"></script>').length, 2);
  assert.equal(defautsDe("p", '<script src="https://cdn.example/lenis.min.js"></script>').length, 3);
  assert.deepEqual(defautsDe("p", '<script type="module">x()</script>'), ["p : un script à attributs"]);
  assert.deepEqual(defautsDe("p", '<button onclick="x()">'), ["p : un gestionnaire d'événement dans une balise (on…=)"]);
  assert.deepEqual(defautsDe("p", '<a href="javascript:x()">'), ["p : un lien javascript:"]);
  for (const lecture of ["location.hostname==='megga.ai'", "location.host", "location.origin", "location.href.includes('megga.ai')", "window.location?.hostname", "location['hostname']", "new URL(document.URL).host", "document.domain"]) {
    assert.deepEqual(defautsDe("p", `<script>if(${lecture})envoyer()</script>`), ["p : un script qui lit l'adresse du site"], lecture);
  }
  assert.deepEqual(defautsDe("p", "<script>const {hostname}=location</script>"), ["p : un script qui lit l'adresse du site"]);
  assert.deepEqual(defautsDe("p", "<p>location.hostname</p><script>location.hash</script>"), []);
  assert.equal(empreintesDe('<script src="/a.js"></script><script>b()</script>').length, 1);
  // Un script se lit comme le lit un navigateur : en majuscules, ou fermé par une balise à attributs.
  assert.deepEqual(scriptsDe("<SCRIPT>a()</SCRIPT><p></p><script>b()</script\t\n bar><script>c()</script >"), ["a()", "b()", "c()"]);
  assert.deepEqual(defautsDe("p", "<SCRIPT>location.hostname</script\n x>"), ["p : un script qui lit l'adresse du site"]);
});

// Adresse provisoire (02.12.2026) : le site répond à SITE_HOTE, jamais à megga.ai, sans renvoi vers l'application.
const PROVISOIRE = "megga-ai.api-963.workers.dev";

test("adresse provisoire : les pages et la vitrine se servent, rien pour les moteurs de recherche", async () => {
  const { env } = environnement();
  const e = { ...env, SITE_HOTE: PROVISOIRE };
  const page = await Worker.fetch(new Request(`https://${PROVISOIRE}/conditions/`), e);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
  const racine = await Worker.fetch(new Request(`https://${PROVISOIRE}/`), e);
  assert.equal(racine.status, 200);
  assert.equal(racine.headers.get("location"), null);
  assert.equal(racine.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
  const robots = await Worker.fetch(new Request(`https://${PROVISOIRE}/robots.txt`), e);
  assert.equal(robots.status, 200);
  assert.equal(await robots.text(), "User-agent: *\nDisallow: /\n");
});

test("adresse provisoire : http et toute autre adresse renvoient vers elle, jamais vers megga.ai", async () => {
  const { env } = environnement();
  const e = { ...env, SITE_HOTE: PROVISOIRE };
  for (const depart of [`http://${PROVISOIRE}/conditions/?a=1`, "https://megga.ai/conditions/?a=1"]) {
    const r = await Worker.fetch(new Request(depart), e);
    assert.equal(r.status, 301, depart);
    assert.equal(r.headers.get("location"), `https://${PROVISOIRE}/conditions/?a=1`);
  }
});

test("adresse provisoire : security.txt et le formulaire de contact suivent l'adresse", async () => {
  const { env, envois } = environnement();
  const e = { ...env, SITE_HOTE: PROVISOIRE };
  const txt = await (await Worker.fetch(new Request(`https://${PROVISOIRE}/.well-known/security.txt`), e)).text();
  assert.match(txt, new RegExp(`Policy: https://${PROVISOIRE.replaceAll(".", "\\.")}/mentions-legales/`));
  assert.match(txt, new RegExp(`Canonical: https://${PROVISOIRE.replaceAll(".", "\\.")}/\\.well-known/security\\.txt`));
  for (const origin of ["https://megga.ai", `http://${PROVISOIRE}`, `https://${PROVISOIRE}.pirate.example`, `https://autre.${PROVISOIRE}`, "null"]) {
    const refusee = new Request(`https://${PROVISOIRE}/contact/envoyer`, { method: "POST", headers: { origin, "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" }, body: JSON.stringify(MESSAGE) });
    assert.equal((await Worker.fetch(refusee, e)).status, 403, origin);
  }
  const bonne = new Request(`https://${PROVISOIRE}/contact/envoyer`, { method: "POST", headers: { origin: `https://${PROVISOIRE}`, "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" }, body: JSON.stringify(MESSAGE) });
  assert.equal((await Worker.fetch(bonne, e)).status, 204);
  assert.equal(envois.length, 1);
});

/** Un objet qui accepte tout : ce que les scripts touchent en plus du formulaire (menu, défilement, listes) ne compte pas ici. */
const indifferent = () =>
  new Proxy(function () {}, {
    get: (_, p) => (p === Symbol.toPrimitive ? () => 0 : p === Symbol.iterator ? [][Symbol.iterator].bind([]) : p === "length" ? 0 : p === "matches" ? false : indifferent()),
    set: () => true,
    apply: () => indifferent(),
    construct: () => indifferent(),
  });

/**
 * Un formulaire tel que le Worker le sert à cette adresse, son script joué dans un navigateur réduit à ce qu'il touche :
 * le formulaire, son bouton et ses deux annonces n'existent que si le HTML servi les contient. fetch revient au Worker
 * (page.env, qu'un essai peut changer), avec l'origine que poserait un vrai navigateur ; page.reseau le remplace (une panne).
 */
async function pageFormulaire(chemin, hote, env, reseau = null) {
  const html = await (await Worker.fetch(new Request(`https://${hote}${chemin}`), env)).text();
  const formulaire = html.match(/<form\b[^>]*id="form"[\s\S]*?<\/form>/)[0];
  const action = formulaire.match(/\baction="([^"]+)"/)?.[1];
  const champs = Object.fromEntries([...formulaire.matchAll(/<(?:input|textarea)\b[^>]*\bname="([^"]+)"[^>]*>/g)].map(([balise, nom]) => [nom, balise.match(/\bvalue="([^"]*)"/)?.[1] ?? ""]));
  const balise = (id) => html.match(new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];
  const [, texteBouton] = formulaire.match(/<button\b[^>]*\btype="submit"[^>]*>([^<]*)<\/button>/) ?? [];
  const ecouteurs = {};
  const bouton = { textContent: texteBouton, disabled: false, set innerHTML(h) { this.textContent = h.split(/<[^>]+>/).join(""); } };
  const page = {
    env,
    reseau,
    champs,
    action,
    appels: [],
    retenus: 0,
    bouton,
    erreur: { hidden: /\shidden\b/.test(balise("envoi-err") ?? "") },
    annonce: { textContent: "" },
    envoyer: () => ecouteurs.submit({ preventDefault: () => void page.retenus++ }),
    vue: () => [page.bouton.textContent, page.bouton.disabled, page.annonce.textContent, page.erreur.hidden],
  };
  const form = {
    champs,
    elements: new Proxy({}, { get: (_, nom) => ({ get value() { return champs[nom]; }, set value(v) { champs[nom] = v; } }) }),
    getAttribute: (nom) => (nom === "action" ? action : null),
    querySelector: (s) => (s === 'button[type="submit"]' && texteBouton !== undefined ? bouton : s === ".ct-tel-code" ? { textContent: code } : indifferent()),
    querySelectorAll: () => [],
    addEventListener: (type, f) => (ecouteurs[type] = f),
  };
  const code = formulaire.match(/class="ct-tel-code"[^>]*>([^<]*)</)?.[1];
  const elements = { "#form": form, "#envoi-err": balise("envoi-err") && page.erreur, "#envoi-ok": balise("envoi-ok") && page.annonce };
  const document = new Proxy({}, { get: (_, p) => (p === "querySelector" ? (s) => (s in elements ? elements[s] : indifferent()) : p === "querySelectorAll" ? () => [] : p === "getElementById" ? (id) => elements[`#${id}`] ?? indifferent() : indifferent()) });
  const contexte = {
    location: new URL(`https://${hote}${chemin}`),
    document,
    scrollY: 0,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame() {},
    addEventListener() {},
    setTimeout() {},
    clearTimeout() {},
    getComputedStyle: () => indifferent(),
    IntersectionObserver: class { observe() {} disconnect() {} },
    FormData: class {
      constructor(f) { this.f = f; }
      [Symbol.iterator]() { return Object.entries(this.f.champs)[Symbol.iterator](); }
    },
    fetch: async (vers, options) => {
      const url = new URL(vers, `https://${hote}${chemin}`);
      page.appels.push(`${options.method} ${url}`);
      if (page.reseau) return page.reseau();
      return Worker.fetch(new Request(url, { ...options, headers: { ...options.headers, origin: `https://${hote}`, "cf-connecting-ip": "1.2.3.4" } }), page.env);
    },
  };
  contexte.window = contexte;
  for (const script of scriptsDe(html)) if (/__PAYS\s*=|\bfetch\(/.test(script)) runInNewContext(script, contexte);
  return page;
}

const FORMULAIRES = [
  ["/contact/", MESSAGE, "/contact/envoyer"],
  ["/entreprises/demande/", DEMANDE, "/entreprises/demande/envoyer"],
];

test("les deux formulaires envoient partout où le Worker les sert, l'adresse provisoire comprise, et disent « Envoyé » après la réponse", async () => {
  for (const [chemin, valeurs, vers] of FORMULAIRES) {
    for (const [hote, plus] of [[PROVISOIRE, { SITE_HOTE: PROVISOIRE }], ["megga.ai", {}]]) {
      const cas = `${hote}${chemin}`;
      const { env, envois } = environnement();
      const page = await pageFormulaire(chemin, hote, { ...env, ...plus });
      assert.deepEqual(Object.keys(page.champs).sort(), Object.keys(valeurs).sort(), "les champs de la page sont ceux que lit le Worker");
      assert.equal(page.action, vers);
      assert.deepEqual(page.vue(), ["Envoyer", false, "", true], cas);
      Object.assign(page.champs, valeurs);
      const envoi = page.envoyer();
      // Tant que la réponse n'est pas là : le bouton est bloqué, rien n'est annoncé. Le navigateur n'envoie pas lui-même.
      assert.deepEqual(page.vue(), ["Envoyer", true, "", true], cas);
      assert.equal(page.retenus, 1);
      await envoi;
      assert.deepEqual(page.appels, [`POST https://${hote}${vers}`]);
      assert.equal(envois.length, 1, cas);
      assert.equal(envois[0].replyTo, "camille@exemple.ch");
      assert.deepEqual(page.vue(), ["Envoyé", true, "Envoyé", true], cas);
    }
  }
});

test("la page Contact pose l'indicatif du pays choisi devant un numéro qui n'en a pas", async () => {
  for (const [telephone, attendu] of [["79 000 00 00", /^Téléphone : \+41 79 000 00 00$/m], ["+33 6 00 00 00 00", /^Téléphone : \+33 6 00 00 00 00$/m]]) {
    const { env, envois } = environnement();
    const page = await pageFormulaire("/contact/", "megga.ai", env);
    Object.assign(page.champs, { ...MESSAGE, telephone });
    await page.envoyer();
    assert.match(envois[0].text, attendu);
  }
});

test("ce que le navigateur laisse passer, le Worker l'accepte : une adresse e-mail, et le numéro le plus long avec son indicatif", async () => {
  for (const [chemin, valeurs] of FORMULAIRES) {
    const html = readFileSync(join(PUBLIC, chemin, "index.html"), "utf8");
    const motif = new RegExp(`^(?:${html.match(/name="courriel"[^>]*\bpattern="([^"]+)"/)[1]})$`, "v");
    const lire = chemin === "/contact/" ? lireMessage : lireDemande;
    for (const courriel of ["a@b", "camille@exemple", "camille@exemple.c", "camille", "camille@exemple.ch", "c.martin+essai@mail.exemple.ch"]) {
      assert.equal(motif.test(courriel), !!lire({ ...valeurs, courriel }), `${chemin} ${courriel}`);
    }
  }
  const contact = readFileSync(join(PUBLIC, "contact/index.html"), "utf8");
  const indicatifs = [...contact.matchAll(/\["[A-Z]{2}", "[^"]*", "(\d+)"/g)].map((m) => m[1].length);
  assert.ok(indicatifs.length > 200);
  const numero = Number(contact.match(/name="telephone"[^>]*\bmaxlength="(\d+)"/)[1]);
  assert.ok(lireMessage({ ...MESSAGE, telephone: `+${"9".repeat(Math.max(...indicatifs))} ${"0".repeat(numero)}` })?.message);
});

test("une liste fermée sort du parcours au clavier, sur les deux formulaires", () => {
  for (const [chemin] of FORMULAIRES) {
    const html = readFileSync(join(PUBLIC, chemin, "index.html"), "utf8");
    assert.match(html.match(/\n\.ct-options \{([^}]*)\}/)[1], /visibility: hidden/, chemin);
    assert.match(html.match(/\n\.ct-liste\.ouverte \.ct-options \{([^}]*)\}/)[1], /visibility: visible/, chemin);
  }
});

test("un envoi raté à l'adresse provisoire : l'erreur s'affiche, jamais « Envoyé », et on peut réessayer", async () => {
  const pannes = [
    ["refus du service d'envoi", { envoi: new Error("refus") }, null],
    ["trop de messages", { limite: false }, null],
    ["réseau coupé", {}, () => Promise.reject(new TypeError("Failed to fetch"))],
  ];
  const avant = console.error;
  console.error = () => {};
  try {
    for (const [chemin, valeurs] of FORMULAIRES) {
      for (const [panne, reglages, reseau] of pannes) {
        const cas = `${chemin} ${panne}`;
        const { env, envois } = environnement(reglages);
        const page = await pageFormulaire(chemin, PROVISOIRE, { ...env, SITE_HOTE: PROVISOIRE }, reseau);
        Object.assign(page.champs, valeurs);
        await page.envoyer();
        assert.equal(page.appels.length, 1, cas);
        assert.equal(envois.length, 0, cas);
        assert.deepEqual(page.vue(), ["Envoyer", false, "", false], cas);
        // La panne passée, le même message repart et l'erreur s'efface.
        const repare = environnement();
        page.env = { ...repare.env, SITE_HOTE: PROVISOIRE };
        page.reseau = null;
        await page.envoyer();
        assert.equal(repare.envois.length, 1, cas);
        assert.deepEqual(page.vue(), ["Envoyé", true, "Envoyé", true], cas);
      }
    }
  } finally {
    console.error = avant;
  }
});

const demander = (corps, entetes = {}) =>
  new Request("https://megga.ai/entreprises/demande/envoyer", {
    method: "POST",
    headers: { origin: "https://megga.ai", "content-type": "application/json", "cf-connecting-ip": "1.2.3.4", ...entetes },
    body: JSON.stringify(corps),
  });

test("la demande d'une entreprise part au support, avec ce que demande « Nouvelle entreprise »", async () => {
  const { env, envois } = environnement();
  assert.equal((await Worker.fetch(demander(DEMANDE), env)).status, 204);
  const [m] = envois;
  assert.equal(m.to, "support@megga.ai");
  assert.equal(m.replyTo, "camille@exemple.ch");
  assert.equal(m.subject, "Demande d'entreprise : Atelier Martin, forfait Pro");
  assert.equal(m.html, undefined);
  assert.equal(m.text, `Entreprise : Atelier Martin
Métier : Hôtel
Pays : Suisse
Taille : 6 à 20 personnes
Forfait : Pro
Responsable : Camille Martin <camille@exemple.ch>
Outils : Google Agenda

Ce que ses clients demandent le plus souvent :
Les horaires.
Les prix.
`);
});

test("une demande mal remplie est refusée : champ requis vide ou trop long, choix hors des listes", async () => {
  const { env, envois } = environnement();
  for (const faux of [
    { entreprise: "" }, { metier: " " }, { prenom: "" }, { nom: "" }, { courriel: "a@b" }, { message: "\n" },
    { entreprise: "x".repeat(121) }, { metier: "x".repeat(121) }, { outils: "x".repeat(301) }, { telephone: "0".repeat(41) }, { message: "x".repeat(3001) },
    { pays: "Ailleurs" }, { taille: "12" }, { forfait: "gratuit" }, { forfait: "constructor" }, { forfait: "__proto__" }, { forfait: ["pro"], pays: null },
  ]) assert.equal((await Worker.fetch(demander({ ...DEMANDE, ...faux }), env)).status, 400, JSON.stringify(faux).slice(0, 60));
  assert.equal(lireDemande(null), null);
  assert.equal(lireDemande([DEMANDE]), null);
  assert.equal(envois.length, 0);
});

test("la demande a les mêmes protections que le contact : origine, format, piège, retours à la ligne, limite et plafond partagés", async () => {
  const { env, envois, cles } = environnement({ max: 2 });
  assert.equal((await Worker.fetch(demander(DEMANDE, { origin: "https://ailleurs.example" }), env)).status, 403);
  assert.equal((await Worker.fetch(demander(DEMANDE, { "content-type": "text/plain" }), env)).status, 415);
  assert.equal((await Worker.fetch(new Request("https://megga.ai/entreprises/demande/envoyer"), env)).status, 405);
  assert.equal((await Worker.fetch(demander({ ...DEMANDE, site: "https://spam.example" }), env)).status, 204);
  assert.equal(envois.length, 0);
  assert.equal((await Worker.fetch(demander({ ...DEMANDE, entreprise: "A\r\nBcc: autre@exemple.ch", outils: "x\nForfait : Entreprise" }), env)).status, 204);
  assert.doesNotMatch(envois[0].subject, /[\r\n]/);
  assert.equal(envois[0].text.match(/^Forfait : /gm).length, 1);
  // Un message de contact compte dans le même plafond : le troisième envoi du jour ne part pas.
  assert.equal((await Worker.fetch(poster(MESSAGE), env)).status, 204);
  assert.equal((await Worker.fetch(demander(DEMANDE), env)).status, 429);
  assert.equal(envois.length, 2);
  assert.deepEqual([...new Set(cles)], ["1.2.3.4"]);
});

test("sans SITE_HOTE, le Worker sert megga.ai comme avant, sans noindex", async () => {
  const { env } = environnement();
  const r = await Worker.fetch(new Request("https://megga.ai/conditions/"), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), null);
});

test("Cookiebot : son script s'ajoute au début du <head> des pages HTML, ses domaines sont dans la politique", async () => {
  const { env } = environnement();
  const posé = [];
  const attributs = [];
  globalThis.HTMLRewriter = class {
    regles = [];
    on(sel, h) { this.regles.push([sel, h]); return this; }
    transform(r) {
      for (const [sel, h] of this.regles) h.element({ prepend: (html, o) => posé.push([sel, html, o]), append: () => {}, setAttribute: (nom, v) => attributs.push([sel, nom, v]) });
      return r;
    }
  };
  try {
    const r = await Worker.fetch(new Request("https://megga.ai/conditions/"), env);
    assert.equal(posé.length, 1);
    assert.equal(posé[0][0], "head");
    assert.match(posé[0][1], /^<script id="Cookiebot" src="https:\/\/consent\.cookiebot\.com\/uc\.js" data-cbid="[0-9a-f-]{36}" data-blockingmode="auto"/);
    assert.equal(posé[0][2].html, true);
    const csp = r.headers.get("content-security-policy");
    assert.match(csp, /script-src [^;]*https:\/\/consent\.cookiebot\.com/);
    assert.match(csp, /connect-src [^;]*https:\/\/consentcdn\.cookiebot\.com/);
    assert.match(csp, /frame-src https:\/\/consentcdn\.cookiebot\.com/);
    // Les pages légales gardent un thème : leurs scripts attendent le bandeau. Ceux de la vitrine n'attendent pas.
    for (const page of ["conditions", "confidentialite", "cookies", "mentions-legales"]) await Worker.fetch(new Request(`https://megga.ai/${page}/`), env);
    assert.deepEqual(attributs, []);
    for (const f of PAGES) {
      attributs.length = 0;
      await Worker.fetch(new Request(`https://megga.ai/${f.replace(/index\.html$/, "")}`), env);
      assert.deepEqual(attributs, [["script", "data-cookieconsent", "ignore"]], f);
      const enregistre = /localStorage|sessionStorage|indexedDB|cookieStore|\bdocument\s*\.\s*cookie\b/;
      assert.doesNotMatch(scriptsDe(readFileSync(join(PUBLIC, f), "utf8")).join("\n"), enregistre, `${f} enregistre quelque chose chez le visiteur`);
      assert.doesNotMatch(readFileSync(join(PUBLIC, "tiers/lenis.min.js"), "utf8"), enregistre);
    }
  } finally {
    delete globalThis.HTMLRewriter;
  }
});

test("le favicon : ses liens s'ajoutent à la fin du <head> de chaque page, 404 comprise, et chaque fichier est servi", async () => {
  const { env } = environnement();
  const ajouts = [];
  globalThis.HTMLRewriter = class {
    on(sel, h) { if (sel === "head") h.element({ prepend: () => {}, append: (html, o) => ajouts.push([html, o]) }); return this; }
    transform(r) { return r; }
  };
  try {
    for (const chemin of ["/", "/conditions/", "/nulle-part"]) {
      ajouts.length = 0;
      await Worker.fetch(new Request(`https://megga.ai${chemin}`), env);
      assert.equal(ajouts.length, 1, chemin);
      assert.equal(ajouts[0][1].html, true);
      const liens = [...ajouts[0][0].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(liens, ["/favicon.ico", "/favicon.svg", "/apple-touch-icon.png"]);
      for (const l of liens) assert.equal((await Worker.fetch(new Request(`https://megga.ai${l}`), env)).status, 200, l);
    }
  } finally {
    delete globalThis.HTMLRewriter;
  }
  // Le même dessin que l'espace client.
  assert.equal(readFileSync(join(PUBLIC, "favicon.svg"), "utf8"), readFileSync(join(PUBLIC, "../../console/src/app/icon.svg"), "utf8"));
});

test("en ligne : tout megga.ai par ses deux routes, et l'ancienne adresse y renvoie, sans casser les e-mails ni les textes légaux", async () => {
  const conf = readFileSync(join(PUBLIC, "../wrangler.jsonc"), "utf8");
  assert.doesNotMatch(conf, /"SITE_HOTE"/);
  assert.match(conf, /"workers_dev": true/);
  const routes = [...conf.matchAll(/\{ "pattern": "([^"]+)", "zone_name": "megga\.ai" \}/g)].map((m) => m[1]);
  assert.equal(routes.length, conf.match(/"pattern"/g).length);
  assert.deepEqual(routes, ["megga.ai/*", "www.megga.ai/*"]);
  const { env } = environnement();
  for (const chemin of ["/", "/entreprises/?a=1", "/contact/"]) {
    const r = await Worker.fetch(new Request(`https://${PROVISOIRE}${chemin}`), env);
    assert.equal(r.status, 302); // jamais gardé par un navigateur
    assert.equal(r.headers.get("location"), `https://megga.ai${chemin}`);
  }
  // Ce que prennent les e-mails déjà envoyés, et les textes légaux, sans renvoi : rien ne casse pendant la bascule.
  for (const chemin of ["/courriels/logo-bandeau.png", "/polices/poppins-400.woff2", "/conditions/", "/confidentialite/", "/cookies/", "/mentions-legales/"]) {
    const r = await Worker.fetch(new Request(`https://${PROVISOIRE}${chemin}`), env);
    assert.equal(r.status, 200, chemin);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.equal(r.headers.get("access-control-allow-origin"), /^\/(courriels|polices)\//.test(chemin) ? "*" : null, chemin);
  }
  // Une autre adresse ne sert rien, et l'ancienne n'accepte aucun formulaire.
  assert.equal((await Worker.fetch(new Request("https://www.megga.ai/conditions/"), env)).status, 301);
  assert.equal((await Worker.fetch(new Request(`https://${PROVISOIRE}/contact/envoyer`, { method: "POST" }), env)).status, 302);
});
