// Lot 6.6 : l'entrée par API. Un logiciel parle à l'agent d'un client à travers la porte.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { AgentEurope, jetonInterne } from "../src/agent.js";
import { clientParNumero, inscrire, lister } from "../src/annuaire.js";
import { recevoir } from "../src/index.js";

const CLE = "mga_" + "a".repeat(43);

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_annuaire.sql", "0002_versions.sql"]) db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
  // Un client d'avant la migration : il garde son numéro.
  db.prepare("INSERT INTO clients (id, numero_id, zone, config, version) VALUES (?, ?, ?, ?, ?)").run("ancien", "100000000000009", "europe", "{}", 2);
  db.exec(readFileSync(new URL("../migrations/0003_sans_whatsapp.sql", import.meta.url), "utf8"));
  const requete = (sql, args = []) => ({
    bind: (...a) => requete(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => requete(sql) };
}

// Une fausse liaison : l'objet du client note ce qu'il reçoit et répond comme le conteneur.
function liaison(journal, reponse = () => Response.json({ reponse: "Bonjour !" })) {
  return {
    jurisdiction: (j) => ({
      getByName: (nom) => ({
        fetch: async (r) => {
          journal.push({ j, nom, chemin: new URL(r.url).pathname + new URL(r.url).search, auth: r.headers.get("authorization"), corps: await r.text(), ...(r.headers.get("x-gestion-compte") != null ? { compte: r.headers.get("x-gestion-compte") } : {}) });
          return reponse();
        },
        cles: async (methode, chemin, corps) => {
          journal.push({ j, nom, cles: methode, chemin, corps });
          return { statut: 200, donnees: { cles: [] } };
        },
      }),
    }),
  };
}

async function env(journal, reponse) {
  const annuaire = d1();
  await inscrire(annuaire, "cabinet", { version: 1, config: { version: 1, id: "cabinet", zone: "europe", nom_agent: "Alix" } });
  return { ADMIN_TOKEN: "admin", ANNUAIRE: annuaire, AGENTS_EUROPE: liaison(journal, reponse), AGENTS_ETATS_UNIS: liaison(journal, reponse) };
}

const message = (e, id, corps, cle = CLE, extra = {}, hote = "porte") => {
  const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
  return recevoir(
    new Request(`https://${hote}/api/${id}/messages`, {
      method: "POST",
      body: texte,
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json", "content-length": String(new TextEncoder().encode(texte).length), ...extra },
    }),
    e,
  );
};

test("l'annuaire : un client sans WhatsApp, et la migration garde les numéros", async () => {
  const journal = [];
  const e = await env(journal);
  const tous = await lister(e.ANNUAIRE);
  assert.deepEqual(tous.map((c) => [c.id, c.numero_id]), [["ancien", "100000000000009"], ["cabinet", null]]);
  assert.deepEqual(await clientParNumero(e.ANNUAIRE, "100000000000009"), { id: "ancien", zone: "europe" });
  // Deux clients sans numéro ne se gênent pas ; un numéro mal formé reste refusé.
  await inscrire(e.ANNUAIRE, "site", { version: 1, config: { version: 1, id: "site", zone: "europe", whatsapp: null } });
  await assert.rejects(inscrire(e.ANNUAIRE, "faux", { version: 1, config: { id: "faux", zone: "europe", whatsapp: { numero_id: "abc" } } }), (x) => x.statut === 400);
  await assert.rejects(inscrire(e.ANNUAIRE, "faux", { version: 1, config: { id: "faux", zone: "europe", whatsapp: {} } }), (x) => x.statut === 400);
});

test("un message par API : transmis tel quel au conteneur du client, réponse rendue", async () => {
  const journal = [];
  const e = await env(journal);
  const r = await message(e, "cabinet", { personne: "patient-42", texte: "Bonjour" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { reponse: "Bonjour !" });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/api/messages", auth: `Bearer ${CLE}`, corps: JSON.stringify({ personne: "patient-42", texte: "Bonjour" }) }]);
});

test("la porte refuse sans réveiller le conteneur : clé, méthode, taille, client", async () => {
  const journal = [];
  const e = await env(journal);
  assert.equal((await message(e, "cabinet", { texte: "x" }, "")).status, 401);
  assert.equal((await message(e, "cabinet", { texte: "x" }, "mga_court")).status, 401);
  assert.equal((await message(e, "cabinet", { texte: "x" }, "admin")).status, 401);
  assert.equal((await message(e, "cabinet", "x".repeat(17 * 1024))).status, 413);
  assert.equal((await message(e, "inconnu", { texte: "x" })).status, 404);
  assert.equal((await message(e, "Cabinet", { texte: "x" })).status, 404);
  const get = await recevoir(new Request("https://porte/api/cabinet/messages", { headers: { authorization: `Bearer ${CLE}` } }), e);
  assert.equal(get.status, 405);
  const sansLongueur = await recevoir(new Request("https://porte/api/cabinet/messages", { method: "POST", body: new ReadableStream({ start: (c) => c.close() }), duplex: "half", headers: { authorization: `Bearer ${CLE}` } }), e);
  assert.equal(sansLongueur.status, 411);
  assert.deepEqual(journal, []);
});

test("la réponse du conteneur : statut, type et attente seulement", async () => {
  const journal = [];
  const e = await env(journal, () => new Response(JSON.stringify({ erreur: "trop de messages pour cette clé", attente: 12 }), { status: 429, headers: { "content-type": "application/json", "retry-after": "12", "x-interne": "secret" } }));
  const r = await message(e, "cabinet", { personne: "p1", texte: "x" });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get("retry-after"), "12");
  assert.equal(r.headers.get("x-interne"), null);
});

test("un conteneur injoignable : 503, sans texte du message dans le journal", async () => {
  const journal = [];
  const e = await env(journal, () => {
    throw new Error("le conteneur ne répond pas");
  });
  const erreurs = [];
  const avant = console.error;
  console.error = (...a) => erreurs.push(a.join(" "));
  try {
    const r = await message(e, "cabinet", { personne: "p1", texte: "mon secret médical" });
    assert.equal(r.status, 503);
  } finally {
    console.error = avant;
  }
  assert.equal(erreurs.length, 1);
  assert.ok(!erreurs[0].includes("médical") && !erreurs[0].includes("p1"));
});

test("chaque réponse de l'API : jamais gardée, jamais devinée", async () => {
  const e = await env([]);
  const injoignable = await env([], () => {
    throw new Error("le conteneur ne répond pas");
  });
  const nue = (init) => recevoir(new Request("https://porte/api/cabinet/messages", { headers: { authorization: `Bearer ${CLE}` }, ...init }), e);
  const avant = console.error;
  console.error = () => {};
  let reponses;
  try {
    reponses = [
      await message(e, "cabinet", { personne: "p1", texte: "x" }),
      await message(e, "cabinet", { texte: "x" }, ""),
      await message(e, "inconnu", { texte: "x" }),
      await recevoir(new Request("https://api.megga.ai/admin/clients", { headers: { authorization: "Bearer admin" } }), e),
      await nue({}),
      await nue({ method: "POST", body: new ReadableStream({ start: (c) => c.close() }), duplex: "half" }),
      await message(e, "cabinet", "x".repeat(17 * 1024)),
      await message(injoignable, "cabinet", { personne: "p1", texte: "x" }),
    ];
  } finally {
    console.error = avant;
  }
  const vues = reponses.map((r) => [r.status, r.headers.get("content-type"), r.headers.get("cache-control"), r.headers.get("x-content-type-options")]);
  assert.deepEqual(vues, [200, 401, 404, 404, 405, 411, 413, 503].map((statut) => [statut, "application/json", "no-store", "nosniff"]));
});

test("une cellule gelée répond en JSON", async () => {
  const ctx = {
    id: { name: "cabinet" },
    blockConcurrencyWhile: (f) => f(),
    storage: { get: async (k) => (k === "gel" ? { raison: "bascule" } : undefined), put: async () => {} },
    container: { running: true, setInactivityTimeout: async () => {} },
  };
  const objet = new AgentEurope(ctx, { ADMIN_TOKEN: "admin" });
  const e = { ...(await env([])), AGENTS_EUROPE: { jurisdiction: () => ({ getByName: () => objet }) } };
  const r = await message(e, "cabinet", { personne: "p1", texte: "x" });
  assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("retry-after")], [503, "application/json", "60"]);
  assert.deepEqual([r.headers.get("cache-control"), r.headers.get("x-content-type-options")], ["no-store", "nosniff"]);
  assert.deepEqual(await r.json(), { erreur: "agent injoignable" });
});

test("une réponse de l'objet qui n'est pas du JSON : son corps est rendu à la plateforme", async () => {
  let rendu = false;
  const corps = new ReadableStream({ cancel: () => { rendu = true; } });
  const r = await message(await env([], () => new Response(corps, { status: 503, headers: { "content-type": "text/plain" } })), "cabinet", { personne: "p1", texte: "x" });
  assert.equal(rendu, true); // avant de lire la réponse : relayé, ce corps ne finirait jamais
  assert.deepEqual([r.status, await r.json()], [503, { erreur: "agent injoignable" }]);
});

test("une réponse de l'objet qui n'est pas du JSON n'est jamais un succès", async () => {
  for (const [recu, rendu] of [[200, 502], [202, 502], [302, 502], [500, 500], [503, 503]]) {
    const r = await message(await env([], () => new Response("ok", { status: recu, headers: { "content-type": "text/plain" } })), "cabinet", { personne: "p1", texte: "x" });
    assert.deepEqual([r.status, await r.json()], [rendu, { erreur: "agent injoignable" }]);
  }
});

test("un annuaire injoignable répond en JSON", async () => {
  const annuaire = { prepare: () => { throw new Error("D1 ne répond pas"); } };
  const avant = console.error;
  console.error = () => {};
  let r;
  try {
    r = await message({ ...(await env([])), ANNUAIRE: annuaire }, "cabinet", { personne: "p1", texte: "x" });
  } finally {
    console.error = avant;
  }
  assert.deepEqual([r.status, r.headers.get("cache-control"), r.headers.get("x-content-type-options")], [503, "no-store", "nosniff"]);
  assert.deepEqual(await r.json(), { erreur: "agent injoignable" });
});

test("les clés : jeton d'administration, méthodes et chemins bornés", async () => {
  const journal = [];
  const e = await env(journal);
  const appel = (methode, chemin = "", corps, jeton = "admin") =>
    recevoir(new Request(`https://porte/admin/clients/cabinet/cles${chemin}`, { method: methode, body: corps ? JSON.stringify(corps) : undefined, headers: { authorization: `Bearer ${jeton}` } }), e);
  assert.equal((await appel("GET", "", null, "autre")).status, 401);
  assert.equal((await appel("GET")).status, 200);
  assert.equal((await appel("POST", "", { id: "0123456789ab", logiciel: "dossier", empreinte: "0".repeat(64) })).status, 200);
  assert.equal((await appel("DELETE", "/0123456789ab")).status, 200);
  assert.equal((await appel("DELETE", "/autre")).status, 400);
  assert.equal((await appel("DELETE")).status, 405);
  assert.equal((await appel("PUT")).status, 405);
  assert.deepEqual(journal.map((j) => [j.cles, j.chemin]), [["GET", ""], ["POST", ""], ["DELETE", "/0123456789ab"]]);
});

test("l'objet du client : les clés passent au conteneur avec le jeton interne", async () => {
  const appels = [];
  const ctx = {
    id: { name: "cabinet" },
    blockConcurrencyWhile: (f) => f(),
    storage: { get: async () => undefined, put: async () => {} },
    container: {
      running: true,
      setInactivityTimeout: async () => {},
      getTcpPort: () => ({
        fetch: async (u, o) => {
          appels.push([o.method, new URL(u).pathname, o.headers["x-megga-interne"], o.body ?? null]);
          return Response.json({ ok: true });
        },
      }),
    },
  };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin" });
  a.demarrer = async () => {};
  const jeton = await jetonInterne("admin", "cabinet");
  assert.deepEqual(await a.cles("POST", "", { id: "x" }), { statut: 200, donnees: { ok: true } });
  await a.cles("DELETE", "/0123456789ab");
  assert.deepEqual(appels, [["POST", "/interne/cles", jeton, '{"id":"x"}'], ["DELETE", "/interne/cles/0123456789ab", jeton, null]]);
  await assert.rejects(a.cles("GET", "/../rappels"), /chemin de clé/);
  // Le suivi d'une personne venue par API se lit aussi.
  await a.suivre("/conversations/api:dossier:patient-42");
  assert.equal(appels.at(-1)[1], "/interne/suivi/conversations/api%3Adossier%3Apatient-42");
});

test("api.megga.ai : l'adresse publique ne sert que l'entrée par API", async () => {
  const journal = [];
  const e = await env(journal);
  const r = await message(e, "cabinet", { personne: "patient-42", texte: "Bonjour" }, CLE, {}, "api.megga.ai");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { reponse: "Bonjour !" });
  assert.equal(journal.length, 1);
  // Ni Meta, ni l'administration, ni l'atelier, ni le pilotage, ni la page d'accueil
  const essais = [
    ["GET", "/"],
    ["GET", "/meta?hub.mode=subscribe"],
    ["POST", "/meta"],
    ["GET", "/admin/clients"],
    ["GET", "/admin/clients/cabinet/cles"],
    ["POST", "/admin/redemarrer"],
    ["GET", "/atelier/catalogue"],
    ["POST", "/pilotage/releve"],
    ["POST", "/api/cabinet/autre"],
    ["POST", "/api/cabinet/messages/en-trop"],
  ];
  for (const [methode, chemin] of essais) {
    const x = await recevoir(new Request(`https://api.megga.ai${chemin}`, { method: methode, headers: { authorization: "Bearer admin" } }), e);
    assert.equal(x.status, 404, `${methode} ${chemin}`);
  }
  assert.equal(journal.length, 1);
  // L'hôte se règle (API_HOTE) ; workers.dev sert toujours l'administration et, en secours, l'API.
  const e2 = { ...e, API_HOTE: "api.essai.invalid" };
  assert.equal((await recevoir(new Request("https://api.essai.invalid/admin/clients", { headers: { authorization: "Bearer admin" } }), e2)).status, 404);
  assert.equal((await recevoir(new Request("https://megga-agents.essai.workers.dev/admin/clients/cabinet/cles", { headers: { authorization: "Bearer admin" } }), e)).status, 200);
  assert.equal((await message(e, "cabinet", { personne: "p1", texte: "x" }, CLE, {}, "megga-agents.essai.workers.dev")).status, 200);
});

// Lot 7.4 : le site d'un client (un bien entré en ligne, une demande d'information), transmis tel quel.
const CLE_SITE = "s".repeat(40);
const duSite = (e, id, route, corps, cle = CLE_SITE, methode = "POST") => {
  const texte = JSON.stringify(corps);
  return recevoir(
    new Request(`https://porte/site/${id}/${route}`, {
      method: methode,
      body: methode === "POST" ? texte : undefined,
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json", "content-length": String(new TextEncoder().encode(texte).length) },
    }),
    e,
  );
};

test("le site d'un client : transmis tel quel, refusé sans réveiller le conteneur", async () => {
  const journal = [];
  const e = await env(journal, () => Response.json({ signale: "G8LR2DW8" }, { status: 202 }));
  const r = await duSite(e, "cabinet", "bien", { reference: "G8LR2DW8" });
  assert.equal(r.status, 202);
  assert.deepEqual(await r.json(), { signale: "G8LR2DW8" });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/bien", auth: `Bearer ${CLE_SITE}`, corps: JSON.stringify({ reference: "G8LR2DW8" }) }]);
  assert.equal((await duSite(e, "cabinet", "demande", { nom: "Anna" })).status, 202);
  // Un avis sur les accès nominatifs du site (06.12.2026) : la même route, la même clé, transmis tel quel.
  const avis = { evenement: "connexion", id: "0123456789ab", site: "geneve", t: 1765000000 };
  assert.equal((await duSite(e, "cabinet", "acces", avis)).status, 202);
  assert.deepEqual(journal.at(-1), { j: "eu", nom: "cabinet", chemin: "/site/acces", auth: `Bearer ${CLE_SITE}`, corps: JSON.stringify(avis) });
  // Le rappel d'une note changé dans la gestion (étape 4 des notes) : la même route, la même clé, transmis tel quel.
  assert.equal((await duSite(e, "cabinet", "notes", { note: "n0123456789ab" })).status, 202);
  assert.deepEqual(journal.at(-1), { j: "eu", nom: "cabinet", chemin: "/site/notes", auth: `Bearer ${CLE_SITE}`, corps: JSON.stringify({ note: "n0123456789ab" }) });
  // Une recherche de client enregistrée dans la gestion (21.12.2026) : la même route, la même clé, transmise telle quelle.
  assert.equal((await duSite(e, "cabinet", "recherche", { recherche: "r0123456789" })).status, 202);
  assert.deepEqual(journal.at(-1), { j: "eu", nom: "cabinet", chemin: "/site/recherche", auth: `Bearer ${CLE_SITE}`, corps: JSON.stringify({ recherche: "r0123456789" }) });
  journal.length = 0;
  assert.equal((await duSite(e, "cabinet", "recherche", { recherche: "r0123456789" }, "court")).status, 401);
  assert.equal((await duSite(e, "cabinet", "notes", { note: "n0123456789ab" }, "court")).status, 401);
  assert.equal((await duSite(e, "cabinet", "acces", avis, "court")).status, 401);
  assert.equal((await duSite(e, "cabinet", "bien", {}, "court")).status, 401);
  assert.equal((await duSite(e, "cabinet", "bien", {}, "")).status, 401);
  assert.equal((await duSite(e, "cabinet", "bien", { x: "y".repeat(17 * 1024) })).status, 413);
  assert.equal((await duSite(e, "inconnu", "bien", {})).status, 404);
  assert.equal((await duSite(e, "cabinet", "bien", {}, CLE_SITE, "GET")).status, 405);
  assert.equal((await duSite(e, "cabinet", "autre", {})).status, 404);
  // Sur l'hôte de l'API, rien d'autre que /api/…
  const hote = await recevoir(new Request("https://api.megga.ai/site/cabinet/bien", { method: "POST", body: "{}", headers: { authorization: `Bearer ${CLE_SITE}`, "content-length": "2" } }), e);
  assert.equal(hote.status, 404);
  assert.deepEqual(journal, []);
});

test("le vocal demandé par l'équipe : transmis tel quel au conteneur, qui vérifie sa clé", async () => {
  const journal = [];
  const e = await env(journal, () => Response.json({ etat: "parti" }));
  const corps = JSON.stringify({ numero: "+41790000001", texte: "La villa est vendue." });
  const vocal = (cle = CLE_SITE, id = "cabinet") => recevoir(new Request(`https://porte/vocal/${id}`, {
    method: "POST", body: corps, headers: { authorization: `Bearer ${cle}`, "content-length": String(new TextEncoder().encode(corps).length) },
  }), e);
  const r = await vocal();
  assert.equal(r.status, 200);
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/vocal", auth: `Bearer ${CLE_SITE}`, corps }]);
  journal.length = 0;
  assert.equal((await vocal("court")).status, 401);
  assert.equal((await vocal(CLE_SITE, "inconnu")).status, 404);
  assert.deepEqual(journal, []);
});

test("le journal des conversations, pour la gestion du site : lu, jamais gardé", async () => {
  const journal = [];
  const e = await env(journal, () => Response.json({ total: 1, personnes: [] }));
  const lire = (chemin, cle = CLE_SITE, methode = "GET") =>
    recevoir(new Request(`https://porte${chemin}`, { method: methode, headers: { authorization: `Bearer ${cle}` } }), e);
  const r = await lire("/site/cabinet/journal?jours=7&qui=Marion"); // qui : jamais transmis
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { total: 1, personnes: [] });
  assert.equal(journal.length, 1);
  assert.equal(journal[0].chemin, "/site/journal?jours=7");
  assert.equal(journal[0].auth, `Bearer ${CLE_SITE}`);
  journal.length = 0;
  assert.equal((await lire("/site/cabinet/journal?jours=abc")).status, 200);
  assert.equal(journal[0].chemin, "/site/journal?jours=1");
  journal.length = 0;
  assert.equal((await lire("/site/cabinet/journal", "court")).status, 401);
  assert.equal((await lire("/site/cabinet/journal", CLE_SITE, "POST")).status, 405);
  assert.equal((await lire("/site/inconnu/journal")).status, 404);
  assert.deepEqual(journal, []);
  // Le compte signé par la gestion passe au noyau, qui le vérifie ; « jours » part tel qu'elle l'a signé, ou pas du tout.
  const COMPTE = `v3:julien-essai:${Math.floor(Date.now() / 1000) + 120}:${"a".repeat(64)}`;
  const signe = (chemin, compte = COMPTE) =>
    recevoir(new Request(`https://porte${chemin}`, { headers: { authorization: `Bearer ${CLE_SITE}`, "x-gestion-compte": compte } }), e);
  assert.equal((await signe("/site/cabinet/journal?jours=7&qui=Marion")).status, 200);
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/journal?jours=7", auth: `Bearer ${CLE_SITE}`, corps: "", compte: COMPTE }]);
  journal.length = 0;
  assert.equal((await signe("/site/cabinet/journal")).status, 200);
  assert.equal(journal[0].chemin, "/site/journal");
  journal.length = 0;
  // Mal formé : rien ne réveille le conteneur.
  assert.equal((await signe("/site/cabinet/journal", "v3:julien-essai:1:court")).status, 403);
  assert.equal((await signe("/site/cabinet/journal?jours=abc")).status, 400);
  assert.deepEqual(journal, []);
});

test("le panneau d'Alix de la gestion : le fil et un tour relayés avec la clé et le compte signé, jamais gardés", async () => {
  const journal = [];
  let reponse = () => Response.json({ reponse: "Douze biens.", id: "a1", quand: 1766000000.5 }, { headers: { "x-interne": "non" } });
  const e = await env(journal, () => reponse());
  // Le compte signé par la gestion : la porte n'en vérifie que la forme, le conteneur la signature.
  const SIGNE = `v2:julien-essai:1766000120:${"ab".repeat(32)}`;
  const lire = (requete, { cle = CLE_SITE, methode = "GET", id = "cabinet", compte = SIGNE } = {}) =>
    recevoir(new Request(`https://porte/site/${id}/conversation${requete}`, {
      method: methode, headers: { authorization: `Bearer ${cle}`, ...(compte != null ? { "x-gestion-compte": compte } : {}) },
    }), e);
  const ecrire = (corps, { cle = CLE_SITE, id = "cabinet", longueur, compte = SIGNE } = {}) => {
    const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
    return recevoir(new Request(`https://porte/site/${id}/conversation`, {
      method: "POST", body: texte,
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json", "content-length": longueur ?? String(new TextEncoder().encode(texte).length),
        ...(compte != null ? { "x-gestion-compte": compte } : {}) },
    }), e);
  };
  const journaux = [];
  const console0 = { log: console.log, error: console.error, warn: console.warn };
  for (const k of Object.keys(console0)) console[k] = (...a) => journaux.push(a.join(" "));
  // Un tour : le corps passe tel quel, avec la clé et l'en-tête tel quel ; la réponse revient telle quelle, sans en-tête du conteneur.
  const corps = { texte: "Combien de biens à Cologny ?" };
  const r = await ecrire(corps);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.deepEqual(await r.json(), { reponse: "Douze biens.", id: "a1", quand: 1766000000.5 });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/conversation", auth: `Bearer ${CLE_SITE}`, corps: JSON.stringify(corps), compte: SIGNE }]);
  journal.length = 0;
  // Le fil : la borne seulement, rien d'autre de l'adresse ; le compte n'y passe plus, il reste dans l'en-tête.
  reponse = () => Response.json({ messages: [], suite: null });
  const fil = await lire("?compte=julien-essai&avant=1766000000.25&personne=%2B41790000001");
  assert.equal(fil.status, 200);
  assert.equal(fil.headers.get("cache-control"), "no-store");
  assert.deepEqual(await fil.json(), { messages: [], suite: null });
  assert.deepEqual(journal.map((x) => [x.chemin, x.auth, x.corps, x.compte]), [["/site/conversation?avant=1766000000.25", `Bearer ${CLE_SITE}`, "", SIGNE]]);
  journal.length = 0;
  assert.equal((await lire("")).status, 200);
  assert.equal(journal[0].chemin, "/site/conversation");
  assert.equal((await lire("?compte=julien-essai")).status, 200);
  assert.equal(journal[1].chemin, "/site/conversation");
  journal.length = 0;
  // La signature v3 (lot 5 du panneau) : même forme, l'en-tête tel quel, la borne telle quelle ; le conteneur la vérifie.
  const SIGNE_V3 = `v3:julien-essai:1766000120:${"ab".repeat(32)}`;
  assert.equal((await lire("?avant=1766000000.25", { compte: SIGNE_V3 })).status, 200);
  assert.deepEqual(journal.map((x) => [x.chemin, x.compte]), [["/site/conversation?avant=1766000000.25", SIGNE_V3]]);
  journal.length = 0;
  assert.equal((await lire("", { compte: SIGNE_V3.replace("v3:", "v4:") })).status, 400);
  assert.equal(journal.length, 0);
  // Un débit dépassé passe avec son attente ; un refus du conteneur, tel quel.
  reponse = () => Response.json({ erreur: "trop de messages pour cette personne", attente: 42 }, { status: 429, headers: { "retry-after": "42" } });
  const trop = await ecrire(corps);
  assert.equal(trop.status, 429);
  assert.equal(trop.headers.get("retry-after"), "42");
  assert.equal((await trop.json()).attente, 42);
  reponse = () => Response.json({ erreur: "compte refusé" }, { status: 403 });
  assert.equal((await ecrire({ texte: "Bonjour" }, { compte: `v2:inconnu:1766000120:${"ab".repeat(32)}` })).status, 403);
  journal.length = 0;
  // Ni clé, ni compte signé bien formé, ni méthode, ni paramètres, ni corps trop gros, ni client inconnu ne réveillent le conteneur.
  assert.equal((await lire("", { cle: "court" })).status, 401);
  assert.equal((await ecrire(corps, { cle: "court" })).status, 401);
  for (const methode of ["PUT", "DELETE", "PATCH"]) assert.equal((await lire("", { methode })).status, 405, methode);
  const malFormes = [null, "", "julien-essai", "v1:julien-essai:1766000120:" + "ab".repeat(32), "v2:Julien:1766000120:" + "ab".repeat(32),
    "v2:+41790000001:1766000120:" + "ab".repeat(32), "v2:julien-essai:abc:" + "ab".repeat(32), "v2:julien-essai:1766000120:" + "AB".repeat(32),
    "v2:julien-essai:1766000120:" + "ab".repeat(31), `${SIGNE}:x`];
  for (const compte of malFormes) {
    assert.equal((await lire("", { compte })).status, 400, String(compte));
    assert.equal((await ecrire(corps, { compte })).status, 400, String(compte));
  }
  for (const mauvais of ["?avant=abc", "?avant=-1", "?avant=1e9"]) assert.equal((await lire(mauvais)).status, 400, mauvais);
  assert.equal((await ecrire({ texte: "x".repeat(32 * 1024) })).status, 413);
  assert.equal((await ecrire(corps, { longueur: "abc" })).status, 411);
  assert.equal((await lire("", { id: "inconnu" })).status, 404);
  assert.equal((await ecrire(corps, { id: "inconnu" })).status, 404);
  assert.deepEqual(journal, []);
  // La porte ne journalise ni le compte, ni sa signature.
  Object.assign(console, console0);
  assert.ok(journaux.every((l) => !l.includes("julien-essai") && !l.includes("ab".repeat(32))), journaux.join("\n"));
});

test("le panneau d'Alix de la gestion : 504 au-delà de 90 s, le temps qu'Alix se réveille et réponde", async (t) => {
  const journal = [];
  let rendre;
  const e = await env(journal, () => new Promise((r) => (rendre = r)));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const texte = JSON.stringify({ texte: "Bonjour" });
  const enCours = recevoir(new Request("https://porte/site/cabinet/conversation", {
    method: "POST", body: texte,
    headers: { authorization: `Bearer ${CLE_SITE}`, "content-type": "application/json", "content-length": String(texte.length),
      "x-gestion-compte": `v2:julien-essai:1766000120:${"ab".repeat(32)}` },
  }), e);
  while (journal.length === 0) await new Promise((r) => setImmediate(r));
  let fini = false;
  enCours.then(() => (fini = true));
  t.mock.timers.tick(89_999);
  await new Promise((r) => setImmediate(r));
  assert.equal(fini, false, "à 89,999 s, la porte attend encore");
  t.mock.timers.tick(1);
  const r = await enCours;
  assert.equal(r.status, 504);
  assert.equal(r.headers.get("cache-control"), null);
  rendre(Response.json({ reponse: "trop tard" }));
});

test("le panneau d'Alix de la gestion : la trace d'une action et les rappels relayés avec la clé et le compte signé", async () => {
  const journal = [];
  let reponse = () => Response.json({ id: "t1", quand: 1766000000.5 }, { headers: { "x-interne": "non" } });
  const e = await env(journal, () => reponse());
  const SIGNE = `v2:julien-essai:1766000120:${"ab".repeat(32)}`;
  const demander = (chemin, { methode = "GET", corps, cle = CLE_SITE, id = "cabinet", compte = SIGNE } = {}) => {
    const entetes = { authorization: `Bearer ${cle}`, ...(compte != null ? { "x-gestion-compte": compte } : {}) };
    if (corps != null) Object.assign(entetes, { "content-type": "application/json", "content-length": String(new TextEncoder().encode(corps).length) });
    return recevoir(new Request(`https://porte/site/${id}/${chemin}`, { method: methode, body: corps, headers: entetes }), e);
  };
  // La trace : le corps tel quel, la clé et le compte signé ; la réponse telle quelle, sans en-tête du conteneur.
  const corps = JSON.stringify({ texte: "Villa A masquée." });
  const r = await demander("conversation/trace", { methode: "POST", corps });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.deepEqual(await r.json(), { id: "t1", quand: 1766000000.5 });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/conversation/trace", auth: `Bearer ${CLE_SITE}`, corps, compte: SIGNE }]);
  journal.length = 0;
  // Les rappels : rien de l'adresse ne passe.
  reponse = () => Response.json({ rappels: [] });
  const l = await demander("rappels?personne=%2B41790000001&compte=autre");
  assert.equal(l.status, 200);
  assert.equal(l.headers.get("cache-control"), "no-store");
  assert.deepEqual(await l.json(), { rappels: [] });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/rappels", auth: `Bearer ${CLE_SITE}`, corps: "", compte: SIGNE }]);
  journal.length = 0;
  // Un débit dépassé passe avec son attente.
  reponse = () => Response.json({ erreur: "trop de messages pour cette personne", attente: 42 }, { status: 429, headers: { "retry-after": "42" } });
  const trop = await demander("conversation/trace", { methode: "POST", corps });
  assert.equal(trop.status, 429);
  assert.equal(trop.headers.get("retry-after"), "42");
  journal.length = 0;
  // Une autre méthode, ni clé, ni compte signé bien formé, ni corps trop gros, ni client inconnu ne réveillent le conteneur.
  for (const methode of ["GET", "PUT", "DELETE", "PATCH"]) assert.equal((await demander("conversation/trace", { methode })).status, 405, methode);
  for (const methode of ["POST", "PUT", "DELETE", "PATCH"]) assert.equal((await demander("rappels", { methode })).status, 405, methode);
  assert.equal((await demander("conversation/trace", { methode: "POST", corps, cle: "court" })).status, 401);
  assert.equal((await demander("rappels", { cle: "court" })).status, 401);
  for (const compte of [null, "", "julien-essai", `${SIGNE}:x`]) {
    assert.equal((await demander("conversation/trace", { methode: "POST", corps, compte })).status, 400, String(compte));
    assert.equal((await demander("rappels", { compte })).status, 400, String(compte));
  }
  assert.equal((await demander("conversation/trace", { methode: "POST", corps: JSON.stringify({ texte: "x".repeat(32 * 1024) }) })).status, 413);
  assert.equal((await demander("conversation/trace", { methode: "POST", corps, id: "inconnu" })).status, 404);
  assert.equal((await demander("rappels", { id: "inconnu" })).status, 404);
  assert.equal((await demander("conversation/autre", { methode: "POST", corps })).status, 404);
  assert.deepEqual(journal, []);
});

test("le panneau d'Alix de la gestion : les appels attendus relayés en GET seul, sans rien de l'adresse (lot 5)", async () => {
  const journal = [];
  const appels = { appels: [{ personne: "+41790001111", nom: "Anne Essai", quand: 1766000000.5 }] };
  const e = await env(journal, () => Response.json(appels, { headers: { "x-interne": "non" } }));
  const SIGNE = `v3:julien-essai:1766000120:${"ab".repeat(32)}`;
  const demander = (chemin, { methode = "GET", cle = CLE_SITE, id = "cabinet", compte = SIGNE } = {}) => {
    const entetes = { authorization: `Bearer ${cle}`, ...(compte != null ? { "x-gestion-compte": compte } : {}) };
    return recevoir(new Request(`https://porte/site/${id}/${chemin}`, { method: methode, headers: entetes }), e);
  };
  const r = await demander("appels?jours=30&personne=%2B41790001111");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.deepEqual(await r.json(), appels);
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/appels", auth: `Bearer ${CLE_SITE}`, corps: "", compte: SIGNE }]);
  journal.length = 0;
  for (const methode of ["POST", "PUT", "DELETE", "PATCH"]) assert.equal((await demander("appels", { methode })).status, 405, methode);
  assert.equal((await demander("appels", { cle: "court" })).status, 401);
  for (const compte of [null, "", "julien-essai", `${SIGNE}:x`]) assert.equal((await demander("appels", { compte })).status, 400, String(compte));
  assert.equal((await demander("appels", { id: "inconnu" })).status, 404);
  assert.equal((await demander("appels/autre")).status, 404);
  assert.deepEqual(journal, []);
});

test("le panneau d'Alix de la gestion : 504 au-delà de 90 s pour la trace et les rappels (réveil du conteneur)", async (t) => {
  for (const [chemin, methode] of [["conversation/trace", "POST"], ["rappels", "GET"]]) {
    const journal = [];
    let rendre;
    const e = await env(journal, () => new Promise((r) => (rendre = r)));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const corps = methode === "POST" ? JSON.stringify({ texte: "Bonjour" }) : undefined;
    const enCours = recevoir(new Request(`https://porte/site/cabinet/${chemin}`, {
      method: methode, body: corps,
      headers: { authorization: `Bearer ${CLE_SITE}`, "x-gestion-compte": `v2:julien-essai:1766000120:${"ab".repeat(32)}`,
        ...(corps ? { "content-type": "application/json", "content-length": String(corps.length) } : {}) },
    }), e);
    while (journal.length === 0) await new Promise((r) => setImmediate(r));
    let fini = false;
    enCours.then(() => (fini = true));
    t.mock.timers.tick(89_999);
    await new Promise((r) => setImmediate(r));
    assert.equal(fini, false, `${chemin} : à 89,999 s, la porte attend encore`);
    t.mock.timers.tick(1);
    assert.equal((await enCours).status, 504, chemin);
    rendre(Response.json({}));
    t.mock.timers.reset();
  }
});

test("un bien envoyé depuis Match : relayé tel quel, en POST seulement, avec la clé et le compte signé", async () => {
  const journal = [];
  const e = await env(journal, () => Response.json({ etat: "en_route", motif: null }));
  const SIGNE = `v3:julien-essai:1766000120:${"ab".repeat(32)}`;
  const corps = JSON.stringify({ cle: "0123456789abcdef".repeat(2), slug: "villa-essai" });
  const demander = ({ methode = "POST", cle = CLE_SITE, compte = SIGNE, texte = corps } = {}) => recevoir(new Request("https://porte/site/cabinet/match?numero=x", {
    method: methode, body: methode === "GET" ? undefined : texte,
    headers: { authorization: `Bearer ${cle}`, "content-length": String(texte.length), ...(compte ? { "x-gestion-compte": compte } : {}) } }), e);
  const r = await demander();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { etat: "en_route", motif: null });
  assert.deepEqual(journal.map((x) => [x.chemin, x.corps, x.compte]), [["/site/match", corps, SIGNE]]);
  journal.length = 0;
  for (const methode of ["GET", "PUT", "DELETE"]) assert.equal((await demander({ methode })).status, 405, methode);
  assert.equal((await demander({ cle: "court" })).status, 401);
  assert.equal((await demander({ compte: null })).status, 400);
  assert.equal((await demander({ texte: "x".repeat(33 * 1024) })).status, 413);
  assert.deepEqual(journal, [], "rien de tout cela ne réveille le conteneur");
});

test("le panneau d'Alix de la gestion, lot 4 : le tour relu, sa pièce, son arrêt et l'envoi préparé, relayés tels quels", async () => {
  const journal = [];
  let reponse = () => Response.json({ en_cours: true, etapes: [{ code: "photos", n: 2 }] }, { headers: { "x-interne": "non" } });
  const e = await env(journal, () => reponse());
  const SIGNE = `v2:julien-essai:1766000120:${"ab".repeat(32)}`;
  const TOUR = "0123456789abcdef".repeat(2);
  const demander = (chemin, { methode = "GET", corps, cle = CLE_SITE, id = "cabinet", compte = SIGNE } = {}) => {
    const entetes = { authorization: `Bearer ${cle}`, ...(compte != null ? { "x-gestion-compte": compte } : {}) };
    if (corps != null) Object.assign(entetes, { "content-type": "application/json", "content-length": String(new TextEncoder().encode(corps).length) });
    return recevoir(new Request(`https://porte/site/${id}/${chemin}`, { method: methode, body: corps, headers: entetes }), e);
  };
  // Le tour relu : le tour seul passe de l'adresse ; la réponse telle quelle, sans en-tête du conteneur.
  const r = await demander(`conversation/tour?tour=${TOUR}&compte=autre&personne=%2B41790000090`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.deepEqual(await r.json(), { en_cours: true, etapes: [{ code: "photos", n: 2 }] });
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: `/site/conversation/tour?tour=${TOUR}`, auth: `Bearer ${CLE_SITE}`, corps: "", compte: SIGNE }]);
  journal.length = 0;
  // La pièce : les octets et leur type tels quels, jamais gardés, jamais interprétés sous un autre type.
  const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x00, 0xff]);
  reponse = () => new Response(PDF, { headers: { "content-type": "application/pdf", "x-interne": "non" } });
  const p = await demander(`conversation/piece?n=1&tour=${TOUR}`);
  assert.equal(p.status, 200);
  assert.equal(p.headers.get("content-type"), "application/pdf");
  assert.equal(p.headers.get("cache-control"), "no-store");
  assert.equal(p.headers.get("x-content-type-options"), "nosniff");
  assert.equal(p.headers.get("x-interne"), null);
  assert.deepEqual(new Uint8Array(await p.arrayBuffer()), PDF);
  assert.equal(journal[0].chemin, `/site/conversation/piece?tour=${TOUR}&n=1`);
  journal.length = 0;
  // L'arrêt et le geste : le corps tel quel, la clé et le compte signé.
  reponse = () => Response.json({ arrete: true });
  const arret = JSON.stringify({ tour: TOUR });
  assert.deepEqual(await (await demander("conversation/arreter", { methode: "POST", corps: arret })).json(), { arrete: true });
  reponse = () => Response.json({ etat: "envoye", nom: "Paul Essai" });
  const geste = JSON.stringify({ geste: "envoyer" });
  assert.deepEqual(await (await demander("envoi", { methode: "POST", corps: geste })).json(), { etat: "envoye", nom: "Paul Essai" });
  // Avec `quand` (l'envoi montré par la gestion) : le corps tel quel aussi, octet pour octet.
  const gesteQuand = JSON.stringify({ geste: "annuler", quand: 1766140000.123456 });
  await demander("envoi", { methode: "POST", corps: gesteQuand });
  reponse = () => Response.json({ envoi: null });
  assert.deepEqual(await (await demander("envoi?numero=%2B41790000090")).json(), { envoi: null });
  assert.deepEqual(journal.map((x) => [x.chemin, x.corps, x.compte]), [
    ["/site/conversation/arreter", arret, SIGNE], ["/site/envoi", geste, SIGNE], ["/site/envoi", gesteQuand, SIGNE],
    ["/site/envoi", "", SIGNE]]);
  journal.length = 0;
  // Ni méthode, ni tour ou numéro mal formés, ni clé, ni compte signé, ni corps trop gros, ni client inconnu ne réveillent
  // le conteneur.
  for (const methode of ["POST", "PUT", "DELETE"]) {
    assert.equal((await demander(`conversation/tour?tour=${TOUR}`, { methode })).status, 405, methode);
    assert.equal((await demander(`conversation/piece?tour=${TOUR}&n=1`, { methode })).status, 405, methode);
  }
  for (const methode of ["GET", "PUT", "DELETE"]) assert.equal((await demander("conversation/arreter", { methode })).status, 405, methode);
  for (const methode of ["PUT", "DELETE", "PATCH"]) assert.equal((await demander("envoi", { methode })).status, 405, methode);
  for (const mauvais of ["", "?tour=", "?tour=abc", `?tour=${TOUR.toUpperCase()}`, `?tour=${TOUR}0`]) {
    assert.equal((await demander(`conversation/tour${mauvais}`)).status, 400, mauvais);
  }
  for (const mauvais of [`?tour=${TOUR}`, `?tour=${TOUR}&n=0`, `?tour=${TOUR}&n=-1`, `?tour=${TOUR}&n=1000`, `?tour=${TOUR}&n=x`, "?n=1"]) {
    assert.equal((await demander(`conversation/piece${mauvais}`)).status, 400, mauvais);
  }
  assert.equal((await demander(`conversation/tour?tour=${TOUR}`, { cle: "court" })).status, 401);
  assert.equal((await demander("envoi", { methode: "POST", corps: geste, cle: "court" })).status, 401);
  for (const compte of [null, "", "julien-essai", `${SIGNE}:x`]) {
    assert.equal((await demander(`conversation/piece?tour=${TOUR}&n=1`, { compte })).status, 400, String(compte));
    assert.equal((await demander("envoi", { methode: "POST", corps: geste, compte })).status, 400, String(compte));
  }
  assert.equal((await demander("conversation/arreter", { methode: "POST", corps: JSON.stringify({ tour: "x".repeat(32 * 1024) }) })).status, 413);
  assert.equal((await demander("envoi", { id: "inconnu" })).status, 404);
  assert.equal((await demander("conversation/pieces", {})).status, 404);
  assert.deepEqual(journal, []);
});

test("le panneau d'Alix de la gestion, lot 4 : 504 au-delà de 90 s pour les routes neuves (réveil du conteneur)", async (t) => {
  const TOUR = "0123456789abcdef".repeat(2);
  for (const [chemin, methode] of [[`conversation/tour?tour=${TOUR}`, "GET"], [`conversation/piece?tour=${TOUR}&n=1`, "GET"],
    ["conversation/arreter", "POST"], ["envoi", "GET"], ["envoi", "POST"]]) {
    const journal = [];
    let rendre;
    const e = await env(journal, () => new Promise((r) => (rendre = r)));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const corps = methode === "POST" ? JSON.stringify(chemin === "envoi" ? { geste: "envoyer" } : { tour: TOUR }) : undefined;
    const enCours = recevoir(new Request(`https://porte/site/cabinet/${chemin}`, {
      method: methode, body: corps,
      headers: { authorization: `Bearer ${CLE_SITE}`, "x-gestion-compte": `v2:julien-essai:1766000120:${"ab".repeat(32)}`,
        ...(corps ? { "content-type": "application/json", "content-length": String(corps.length) } : {}) },
    }), e);
    while (journal.length === 0) await new Promise((r) => setImmediate(r));
    let fini = false;
    enCours.then(() => (fini = true));
    t.mock.timers.tick(89_999);
    await new Promise((r) => setImmediate(r));
    assert.equal(fini, false, `${chemin} : à 89,999 s, la porte attend encore`);
    t.mock.timers.tick(1);
    assert.equal((await enCours).status, 504, chemin);
    rendre(Response.json({}));
    t.mock.timers.reset();
  }
});

test("la fiche PDF d'une annonce, pour la gestion du site : paramètres vérifiés, PDF rendu tel quel, jamais gardé", async () => {
  const journal = [];
  let reponse = () => new Response("%PDF-1.7 fiche", {
    headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="villa-cologny.pdf"', "x-interne": "non" },
  });
  const e = await env(journal, () => reponse());
  const lire = (requete, cle = CLE_SITE, methode = "GET", id = "cabinet", compte) =>
    recevoir(new Request(`https://porte/site/${id}/fiche-pdf?${requete}`, { method: methode, headers: { authorization: `Bearer ${cle}`, ...(compte != null ? { "x-gestion-compte": compte } : {}) } }), e);
  const r = await lire("slug=villa-cologny&version=marque&langue=fr&compte=ignore@ailleurs.ch&autre=x", CLE_SITE, "GET", "cabinet", "greg@agence.ch");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  assert.equal(r.headers.get("content-disposition"), 'attachment; filename="villa-cologny.pdf"');
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.equal(new TextDecoder().decode(await r.arrayBuffer()).slice(0, 5), "%PDF-");
  // Le compte part dans l'en-tête, jamais dans l'adresse (ni celui de l'URL, ignoré).
  assert.deepEqual(journal.map((x) => [x.chemin, x.auth, x.compte]), [
    ["/site/fiche-pdf?slug=villa-cologny&version=marque&langue=fr", `Bearer ${CLE_SITE}`, "greg@agence.ch"],
  ]);
  journal.length = 0;
  assert.equal((await lire("slug=villa-cologny&version=anonyme&langue=en")).status, 200);
  assert.deepEqual([journal[0].chemin, journal[0].compte], ["/site/fiche-pdf?slug=villa-cologny&version=anonyme&langue=en", ""]);
  journal.length = 0;
  // Une erreur du conteneur passe telle quelle, sans pièce jointe.
  reponse = () => Response.json({ erreur: "annonce inconnue" }, { status: 404 });
  const absente = await lire("slug=inconnue&version=marque&langue=fr");
  assert.equal(absente.status, 404);
  assert.deepEqual(await absente.json(), { erreur: "annonce inconnue" });
  journal.length = 0;
  // Ni clé, ni paramètres mal formés, ni client inconnu ne réveillent le conteneur.
  for (const mauvais of ["version=marque&langue=fr", "slug=Villa&version=marque&langue=fr", "slug=a/b&version=marque&langue=fr",
    `slug=${"a".repeat(121)}&version=marque&langue=fr`, "slug=v&version=autre&langue=fr", "slug=v&version=marque&langue=de"]) {
    assert.equal((await lire(mauvais)).status, 400, mauvais);
  }
  for (const compte of ["pas-une-adresse", "a b@c.ch"]) assert.equal((await lire("slug=v&version=marque&langue=fr", CLE_SITE, "GET", "cabinet", compte)).status, 400, compte);
  assert.equal((await lire("slug=v&version=marque&langue=fr", "court")).status, 401);
  assert.equal((await lire("slug=v&version=marque&langue=fr", CLE_SITE, "PUT")).status, 405);
  assert.equal((await lire("slug=v&version=marque&langue=fr", CLE_SITE, "GET", "inconnu")).status, 404);
  assert.deepEqual(journal, []);
});

test("la carte d'un brouillon de fiche, pour l'éditeur de la gestion : corps vérifié, JSON rendu tel quel, jamais gardé", async () => {
  const journal = [];
  const carte = { pages: 3, hauteur_utile: 739.3, carte: [{ page: 1, genre: "couverture", hauteur: null, blocs: [{ genre: "couverture" }] }], photos: { posees: 1 } };
  let reponse = () => Response.json(carte, { headers: { "x-interne": "non" } });
  const e = await env(journal, () => reponse());
  const fiche = { titre: "Villa", accroche: "", description: ["Un texte."], details: [], equipements: [], photos: [] };
  const corpsBon = { slug: "villa-cologny", version: "anonyme", langue: "fr", fiche };
  const poster = (corps, { requete = "carte=1", cle = CLE_SITE, id = "cabinet", compte, longueur } = {}) => {
    const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
    return recevoir(new Request(`https://porte/site/${id}/fiche-pdf?${requete}`, {
      method: "POST", body: texte,
      headers: { authorization: `Bearer ${cle}`, "content-type": "application/json", "content-length": longueur ?? String(new TextEncoder().encode(texte).length), ...(compte != null ? { "x-gestion-compte": compte } : {}) },
    }), e);
  };
  const r = await poster(corpsBon, { compte: "greg@agence.ch" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-interne"), null);
  assert.deepEqual(await r.json(), carte);
  // Le corps passe tel quel, le compte dans l'en-tête, la clé de même.
  assert.deepEqual(journal.map((x) => [x.chemin, x.auth, x.compte, JSON.parse(x.corps)]), [
    ["/site/fiche-pdf?carte=1", `Bearer ${CLE_SITE}`, "greg@agence.ch", corpsBon],
  ]);
  journal.length = 0;
  // Un refus du conteneur passe tel quel.
  reponse = () => Response.json({ erreur: "fiche refusée", raison: "la fiche anonyme ne part pas" }, { status: 422 });
  const refus = await poster(corpsBon);
  assert.equal(refus.status, 422);
  assert.deepEqual(await refus.json(), { erreur: "fiche refusée", raison: "la fiche anonyme ne part pas" });
  journal.length = 0;
  // Ni clé, ni corps mal formé, ni corps trop gros, ni client inconnu ne réveillent le conteneur.
  for (const mauvais of ["pas du JSON", [], { ...corpsBon, slug: "Villa" }, { ...corpsBon, slug: "a".repeat(121) }, { ...corpsBon, version: "autre" },
    { ...corpsBon, langue: "de" }, { ...corpsBon, fiche: undefined }, { ...corpsBon, fiche: [] }, { ...corpsBon, fiche: "texte" }]) {
    assert.equal((await poster(mauvais)).status, 400, JSON.stringify(mauvais));
  }
  assert.equal((await poster(corpsBon, { requete: "" })).status, 400);
  assert.equal((await poster(corpsBon, { compte: "pas-une-adresse" })).status, 400);
  assert.equal((await poster(corpsBon, { cle: "court" })).status, 401);
  assert.equal((await poster({ ...corpsBon, fiche: { ...fiche, description: ["x".repeat(256 * 1024)] } })).status, 413);
  assert.equal((await poster(corpsBon, { longueur: String(256 * 1024 + 1) })).status, 413);
  assert.equal((await poster(corpsBon, { longueur: "abc" })).status, 411);
  assert.equal((await poster(corpsBon, { id: "inconnu" })).status, 404);
  assert.deepEqual(journal, []);
});
