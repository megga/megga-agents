import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";
import { recevoir } from "../src/index.js";
import { defiAbonnement, egal, numerosDe, signatureValide } from "../src/meta.js";
import { agentDe } from "../src/zones.js";

const SECRET = "secret-essai";
const signe = (c) => "sha256=" + createHmac("sha256", SECRET).update(c).digest("hex");
const corps = (numero = "100000000000001") =>
  JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: numero }, messages: [{ from: "41790000000", id: "w1", type: "text", text: { body: "Bonjour" } }] } }] }] });

// Un faux annuaire D1.
function annuaire(clients) {
  return {
    prepare: (sql) => ({
      bind: (v) => ({
        first: async () => clients.find((c) => c.actif !== 0 && (sql.includes("numero_id") ? c.numero_id === v : c.id === v)) ?? null,
      }),
    }),
  };
}

// Une fausse liaison de Durable Objects, qui note les juridictions et les envois.
function liaison(journal) {
  return {
    jurisdiction: (j) => ({
      getByName: (nom) => ({
        fetch: async (r) => {
          journal.push({ j, nom, chemin: new URL(r.url).pathname, signature: r.headers.get("x-hub-signature-256"), corps: await r.text() });
          return new Response("reçu 1");
        },
        poserSecrets: async (s) => {
          journal.push({ j, nom, secrets: Object.keys(s) });
          return Object.keys(s);
        },
      }),
    }),
  };
}

const CLIENTS = [
  { id: "essai-eu", numero_id: "100000000000001", zone: "europe", config: "{}" },
  { id: "essai-us", numero_id: "100000000000002", zone: "etats-unis", config: "{}" },
  { id: "eteint", numero_id: "100000000000003", zone: "europe", config: "{}", actif: 0 },
];

function env(journal) {
  return { META_APP_SECRET: SECRET, META_VERIFY_TOKEN: "jeton", ADMIN_TOKEN: "admin", ANNUAIRE: annuaire(CLIENTS), AGENTS_EUROPE: liaison(journal), AGENTS_ETATS_UNIS: liaison(journal) };
}

test("signature", async () => {
  const c = corps();
  assert.equal(await signatureValide(c, signe(c), SECRET), true);
  assert.equal(await signatureValide(c, signe(c), "autre"), false);
  assert.equal(await signatureValide(c, "sha256=xyz", SECRET), false);
  assert.equal(await signatureValide(c, signe(c), ""), false);
});

test("numéros d'un webhook", () => {
  assert.deepEqual(numerosDe(JSON.parse(corps())), ["100000000000001"]);
  assert.deepEqual(numerosDe({ object: "autre" }), []);
});

test("abonnement du webhook", () => {
  assert.equal(defiAbonnement("https://x/meta?hub.mode=subscribe&hub.verify_token=jeton&hub.challenge=42", "jeton"), "42");
  assert.equal(defiAbonnement("https://x/meta?hub.mode=subscribe&hub.verify_token=faux&hub.challenge=42", "jeton"), null);
  assert.equal(defiAbonnement("https://x/meta?hub.mode=subscribe&hub.verify_token=&hub.challenge=42", ""), null);
  assert.ok(egal("abc", "abc") && !egal("abc", "abd") && !egal("abc", "abcd"));
});

test("chaque client va dans sa juridiction", () => {
  const journal = [];
  const e = env(journal);
  assert.ok(agentDe(e, { id: "a", zone: "europe" }));
  assert.equal(agentDe(e, { id: "a", zone: "suisse" }), null);
  assert.equal(agentDe(e, { id: "a", zone: "client" }), null);
});

test("un webhook signé est transmis tel quel au bon client", async () => {
  const journal = [];
  const c = corps();
  const r = await recevoir(new Request("https://porte/meta", { method: "POST", body: c, headers: { "x-hub-signature-256": signe(c) } }), env(journal));
  assert.equal(await r.text(), "reçu 1");
  assert.deepEqual(journal, [{ j: "eu", nom: "essai-eu", chemin: "/whatsapp", signature: signe(c), corps: c }]);
});

test("zone États-Unis, client éteint, numéro inconnu", async () => {
  const journal = [];
  for (const n of ["100000000000002", "100000000000003", "100000000000099"]) {
    const c = corps(n);
    await recevoir(new Request("https://porte/meta", { method: "POST", body: c, headers: { "x-hub-signature-256": signe(c) } }), env(journal));
  }
  assert.deepEqual(journal.map((x) => [x.j, x.nom]), [["us", "essai-us"]]);
});

test("webhook sans signature valide : rien n'est transmis", async () => {
  const journal = [];
  const r = await recevoir(new Request("https://porte/meta", { method: "POST", body: corps(), headers: { "x-hub-signature-256": "sha256=" + "0".repeat(64) } }), env(journal));
  assert.equal(r.status, 401);
  assert.equal(journal.length, 0);
});

test("secrets d'un client : jeton exigé, écriture seule", async () => {
  const journal = [];
  const put = (jeton, id = "essai-eu") =>
    recevoir(new Request(`https://porte/admin/clients/${id}/secrets`, { method: "PUT", body: JSON.stringify({ GESTION_CLE: "cle-de-gestion" }), headers: { authorization: `Bearer ${jeton}` } }), env(journal));
  assert.equal((await put("faux")).status, 401);
  assert.equal((await put("admin", "inconnu")).status, 404);
  const r = await put("admin");
  assert.equal(await r.text(), "rangés : GESTION_CLE");
  assert.equal(JSON.stringify(journal).includes("cle-de-gestion"), false);
});

test("l'objet ne garde que les secrets prévus, sans les rendre", async () => {
  const stock = new Map();
  const ctx = { storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v) }, container: { running: false } };
  const a = new AgentEurope(ctx, {});
  assert.deepEqual(await a.poserSecrets({ GESTION_CLE: "g", AUTRE: "y" }), ["GESTION_CLE"]);
  assert.deepEqual(stock.get("secrets"), { GESTION_CLE: "g" });
  await assert.rejects(a.poserSecrets({ AUTRE: "y" }));
});

test("Neon retiré : une adresse de base est refusée, jamais rangée ; une cellule hors de l'option B ne démarre pas", async () => {
  const stock = new Map();
  const ctx = { storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v) }, container: { running: false } };
  const a = new AgentEurope(ctx, {});
  for (const k of ["DATABASE_URL", "DATABASE_URL_NEON"]) {
    await assert.rejects(a.poserSecrets({ [k]: "postgresql://x", GESTION_CLE: "g" }), new RegExp(`${k} refusé`));
  }
  assert.equal(stock.get("secrets"), undefined, "rien n'est rangé, pas même la clé posée avec l'adresse");
  await assert.rejects(a.lancerConteneur(ctx.container), /pas sur l'option B : l'activer/);
});

test("la clé du vocal (VOCAL_CLE) se range avec les autres secrets du client", async () => {
  const stock = new Map([["secrets", { GESTION_CLE: "g" }]]);
  const ctx = { storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v) }, container: { running: false } };
  const a = new AgentEurope(ctx, {});
  assert.deepEqual(await a.poserSecrets({ VOCAL_CLE: "v".repeat(40) }), ["VOCAL_CLE"]);
  assert.deepEqual(stock.get("secrets"), { GESTION_CLE: "g", VOCAL_CLE: "v".repeat(40) });
});

test("les comptes du panneau d'Alix (SITE_COMPTES) et la clé qui les signe (SITE_PANNEAU_CLE) se rangent avec les autres secrets du client", async () => {
  const stock = new Map([["secrets", { GESTION_CLE: "g" }]]);
  const ctx = { storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v) }, container: { running: false } };
  const a = new AgentEurope(ctx, {});
  const comptes = JSON.stringify({ "julien-essai": "+41790000001" });
  assert.deepEqual(await a.poserSecrets({ SITE_COMPTES: comptes, SITE_PANNEAU_CLE: "p".repeat(40) }), ["SITE_COMPTES", "SITE_PANNEAU_CLE"]);
  assert.deepEqual(stock.get("secrets"), { GESTION_CLE: "g", SITE_COMPTES: comptes, SITE_PANNEAU_CLE: "p".repeat(40) });
});

test("les simples accusés de Meta ne réveillent pas le conteneur ; un envoi refusé, si", () => {
  const statut = (s) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "100000000000001" }, statuses: [{ status: s }] } }] }] });
  for (const s of ["sent", "delivered", "read"]) assert.deepEqual(numerosDe(statut(s)), []);
  assert.deepEqual(numerosDe(statut("failed")), ["100000000000001"]);
});

test("l'accusé d'un bien envoyé depuis Match (repère « bien:<clé> ») réveille le conteneur, remis ou lu ; aucun autre", () => {
  const statut = (s, repere) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "100000000000001" }, statuses: [{ status: s, ...(repere === undefined ? {} : { biz_opaque_callback_data: repere }) }] } }] }] });
  const REPERE = `bien:${"0123456789abcdef".repeat(2)}`;
  for (const s of ["delivered", "read", "failed"]) assert.deepEqual(numerosDe(statut(s, REPERE)), ["100000000000001"], s);
  assert.deepEqual(numerosDe(statut("sent", REPERE)), [], "l'envoi lui-même a déjà rendu la main");
  for (const repere of ["", "bien:", "bien:abc", `${REPERE}0`, `x${REPERE}`, REPERE.toUpperCase(), 12, null, {}]) {
    for (const s of ["delivered", "read"]) assert.deepEqual(numerosDe(statut(s, repere)), [], String(repere));
  }
});

test("une configuration trop longue pour une variable part en parties, et se recolle à l'identique", async () => {
  const { variablesDeConfiguration, OCTETS_MAX_VARIABLE } = await import("../src/agent.js");
  const courte = JSON.stringify({ id: "a", nom_agent: "Alix" });
  assert.deepEqual(variablesDeConfiguration(courte), { CLIENT_CONFIG: courte });
  // 23 000 octets, avec des accents et un émoji (deux unités UTF-16) : aucune partie ne dépasse la limite,
  // aucun caractère n'est coupé.
  const longue = JSON.stringify({ consignes: "Écris à Greg, à Genève, Dubaï, Marbella 🎉 ".repeat(520) });
  const env = variablesDeConfiguration(longue);
  assert.equal(env.CLIENT_CONFIG, undefined);
  const n = Number(env.CLIENT_CONFIG_PARTIES);
  assert.ok(n > 1);
  const parties = Array.from({ length: n }, (_, i) => env[`CLIENT_CONFIG_${i + 1}`]);
  for (const p of parties) assert.ok(new TextEncoder().encode(p).length <= 16000 && new TextEncoder().encode(p).length <= OCTETS_MAX_VARIABLE);
  assert.equal(parties.join(""), longue);
});

test("l'entretien d'une conversation : jeton, méthode, client, transmis à l'objet du client", async () => {
  const appels = [];
  const e = {
    ...env([]),
    AGENTS_EUROPE: {
      jurisdiction: (j) => ({
        getByName: (nom) => ({
          entretenir: async (action, personne, ident) => {
            appels.push({ j, nom, action, personne, ident });
            if (!/^\+\d{6,20}$/.test(personne)) throw new Error("personne");
            return { statut: 200, donnees: { ok: action } };
          },
        }),
      }),
    },
  };
  const admin = { authorization: "Bearer admin", "content-type": "application/json" };
  const r = (chemin, init = {}) => recevoir(new Request(`https://porte/admin/clients/${chemin}`, init), e);
  assert.equal((await r("essai-eu/oublier", { method: "POST", body: '{"personne":"+41790000000"}' })).status, 401);
  assert.equal((await r("essai-eu/oublier", { method: "GET", headers: admin })).status, 405);
  assert.equal((await r("inconnu/oublier", { method: "POST", headers: admin, body: '{"personne":"+41790000000"}' })).status, 404);
  assert.equal((await r("essai-eu/oublier", { method: "POST", headers: admin, body: "pas du json" })).status, 400);
  assert.equal((await r("essai-eu/oublier", { method: "POST", headers: admin, body: '{"personne":"greg"}' })).status, 400);
  assert.deepEqual(await (await r("essai-eu/oublier", { method: "POST", headers: admin, body: '{"personne":"+41790000000"}' })).json(), { ok: "oublier" });
  assert.deepEqual(await (await r("essai-eu/rappels?personne=%2B41790000000", { headers: admin })).json(), { ok: "rappels" });
  const annule = await r("essai-eu/rappels/annuler", { method: "POST", headers: admin, body: '{"personne":"+41790000000","id":"abc123"}' });
  assert.deepEqual(await annule.json(), { ok: "annuler" });
  assert.deepEqual(appels.at(-1), { j: "eu", nom: "essai-eu", action: "annuler", personne: "+41790000000", ident: "abc123" });
});

test("l'objet du client transmet l'entretien au conteneur, avec le jeton interne", async () => {
  const vus = [];
  let alarme = null;
  const ctx = {
    id: { name: "essai-eu" },
    blockConcurrencyWhile: (f) => f(),
    storage: { get: async () => undefined, put: async () => {}, getAlarm: async () => alarme, setAlarm: async (t) => { alarme = t; } },
    container: {
      running: true,
      setInactivityTimeout: async () => {},
      getTcpPort: () => ({
        fetch: async (u, o = {}) => {
          vus.push({ chemin: new URL(u).pathname, methode: o.method ?? "GET", jeton: o.headers["x-megga-interne"], corps: o.body ?? null });
          return Response.json({ ok: true });
        },
      }),
    },
  };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin" });
  a.demarrer = async () => {};
  await assert.rejects(a.entretenir("oublier", "greg"), /personne/);
  await assert.rejects(a.entretenir("annuler", "+41790000000", "x y"), /identifiant/);
  assert.deepEqual(await a.entretenir("oublier", "+41790000000"), { statut: 200, donnees: { ok: true } });
  await a.entretenir("rappels", "+41790000000");
  await a.entretenir("annuler", "+41790000000", "abc123");
  assert.deepEqual(vus.map((v) => [v.chemin, v.methode, v.corps]), [
    ["/interne/oublier", "POST", '{"personne":"+41790000000"}'],
    ["/interne/rappels/%2B41790000000", "GET", null],
    ["/interne/rappels/annuler", "POST", '{"personne":"+41790000000","id":"abc123"}'],
  ]);
  assert.ok(vus.every((v) => /^[0-9a-f]{64}$/.test(v.jeton)) && alarme !== null);
});

test("un webhook refusé « à réessayer » (l'objet réinitialisé par un déploiement) est relancé une fois, sur une liaison neuve", async () => {
  const { transmettreWebhook, RELANCE_WEBHOOK_MS } = await import("../src/webhook.js");
  const c = corps();
  const attentes = [];
  const attendre = async (ms) => attentes.push(ms);
  const erreur = (proprietes) => Object.assign(new Error("Durable Object reset because its code was updated."), proprietes);
  // Une fausse liaison qui, comme celles de Cloudflare, reste cassée après sa première exception ; `lier` en rend une
  // neuve à chaque appel. Les échecs prévus passent d'une liaison à la suivante.
  const objet = (echecs) => {
    const recus = [];
    let liaisons = 0;
    const lier = () => {
      liaisons++;
      let cassee = null;
      return {
        fetch: async (r) => {
          if (cassee) throw cassee;
          recus.push({ signature: r.headers.get("x-hub-signature-256"), corps: await r.text() });
          if (echecs.length) throw (cassee = echecs.shift());
          return new Response("reçu 1");
        },
      };
    };
    return { recus, lier, liaisons: () => liaisons };
  };
  // Réinitialisé une fois : relancé une seconde plus tard, sur une liaison neuve, le même corps et la même signature.
  const a = objet([erreur({ retryable: true })]);
  await transmettreWebhook(a.lier, new TextEncoder().encode(c), signe(c), attendre);
  assert.equal(a.recus.length, 2);
  assert.equal(a.liaisons(), 2);
  assert.deepEqual(a.recus[1], { signature: signe(c), corps: c });
  assert.deepEqual(attentes, [RELANCE_WEBHOOK_MS]);
  // Une seule relance : un second refus remonte.
  const b = objet([erreur({ retryable: true }), erreur({ retryable: true })]);
  await assert.rejects(transmettreWebhook(b.lier, new TextEncoder().encode(c), signe(c), attendre));
  assert.equal(b.recus.length, 2);
  // L'objet réinitialisé, reconnu sans `retryable` (non documenté) : par la propriété du runtime, ou par le message.
  for (const e of [erreur({ durableObjectReset: true }), erreur({})]) {
    const f = objet([e]);
    await transmettreWebhook(f.lier, new TextEncoder().encode(c), signe(c), attendre);
    assert.equal(f.recus.length, 2);
  }
  // Chaque signe seul, sur un message neutre : la propriété du runtime, puis l'erreur « à réessayer ».
  for (const e of [Object.assign(new Error("x"), { durableObjectReset: true }), Object.assign(new Error("x"), { retryable: true })]) {
    const f = objet([e]);
    await transmettreWebhook(f.lier, new TextEncoder().encode(c), signe(c), attendre);
    assert.equal(f.recus.length, 2);
  }
  // Une erreur de l'objet lui-même (il a gardé le webhook) ou une surcharge, même après une réinitialisation : pas de relance.
  for (const e of [new Error("le conteneur ne répond pas"), erreur({ retryable: true, overloaded: true }), erreur({ durableObjectReset: true, overloaded: true })]) {
    const d = objet([e]);
    await assert.rejects(transmettreWebhook(d.lier, new TextEncoder().encode(c), signe(c), attendre));
    assert.equal(d.recus.length, 1);
  }
});

test("la porte relance le webhook d'un objet réinitialisé, depuis la route de Meta, sur une liaison neuve", async () => {
  const journal = [];
  const c = corps();
  let liaisons = 0;
  let premier = true;
  const cassante = {
    jurisdiction: (j) => ({
      getByName: (nom) => {
        liaisons++;
        let cassee = null;
        return {
          fetch: async (r) => {
            if (cassee) throw cassee;
            journal.push({ j, nom, corps: await r.text() });
            if (premier) {
              premier = false;
              throw (cassee = Object.assign(new Error("Durable Object reset because its code was updated."), { retryable: true }));
            }
            return new Response("reçu 1");
          },
        };
      },
    }),
  };
  const e = { ...env([]), AGENTS_EUROPE: cassante };
  const r = await recevoir(new Request("https://porte/meta", { method: "POST", body: c, headers: { "x-hub-signature-256": signe(c) } }), e);
  assert.equal(await r.text(), "reçu 1");
  assert.deepEqual(journal, [{ j: "eu", nom: "essai-eu", corps: c }, { j: "eu", nom: "essai-eu", corps: c }]);
  // Une liaison pour savoir si le client est servi ici, puis une neuve à chaque essai.
  assert.equal(liaisons, 3);
});

test("le module d'entrée du Worker n'exporte que des fonctions et des classes (sinon le runtime refuse de démarrer)", async () => {
  const module = await import("../src/index.js");
  const autres = Object.entries(module).filter(([nom, v]) => nom !== "default" && typeof v !== "function").map(([nom]) => nom);
  assert.deepEqual(autres, []);
});

test("PUT /admin/clients/:id/secrets avec DATABASE_URL sur une vraie cellule : refusé (400), la valeur jamais rendue ni rangée", async () => {
  const stock = new Map([["secrets", { GESTION_CLE: "g" }]]);
  const ctx = { storage: { get: async (k) => stock.get(k), put: async (k, v) => stock.set(k, v) }, container: { running: false } };
  const cellule = new AgentEurope(ctx, {});
  const e = { ...env([]), AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => cellule }) } };
  const valeur = "postgresql://role:motdepasse@ep-essai.neon.tech/neondb";
  for (const corps of [{ DATABASE_URL: valeur }, { DATABASE_URL: valeur, GESTION_CLE: "autre" }, { DATABASE_URL_NEON: valeur }]) {
    const r = await recevoir(new Request("https://porte/admin/clients/essai-eu/secrets", { method: "PUT", body: JSON.stringify(corps), headers: { authorization: "Bearer admin" } }), e);
    assert.equal(r.status, 400);
    const texte = await r.text();
    assert.match(texte, /refusé : la base d'une cellule est locale/);
    assert.doesNotMatch(texte, /motdepasse|neon\.tech|postgresql/);
  }
  assert.deepEqual(stock.get("secrets"), { GESTION_CLE: "g" }, "rien n'est rangé");
});
