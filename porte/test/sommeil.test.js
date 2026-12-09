import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentEurope } from "../src/agent.js";

// Le sommeil d'un client (06.12.2026) : sans conversation depuis 15 minutes, l'alarme arrête son conteneur en douceur,
// puis repasse sans le toucher et ne le réveille que pour ce qui est dû.

const MINUTE = 60_000;

// Un faux objet : stockage avec alarme, conteneur qui s'arrête au SIGTERM, annuaire qui garde ses requêtes.
function objet({ running = true, prochain = null } = {}) {
  const journal = [];
  const stock = new Map();
  const sql = [];
  let alarme = null;
  const conteneur = {
    running,
    setInactivityTimeout: async () => {},
    signal: async (n) => { journal.push(["signal", n]); conteneur.running = false; },
    destroy: async () => { journal.push(["destroy"]); conteneur.running = false; },
    getTcpPort: () => ({
      fetch: async (u) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        journal.push(["conteneur", chemin]);
        if (chemin === "/interne/rappels") return Response.json({ prochain });
        return new Response("{}", { headers: { "content-type": "application/json" } });
      },
    }),
  };
  const ctx = {
    id: { name: "essai", toString: () => "essai" },
    blockConcurrencyWhile: (f) => f(),
    storage: {
      getAlarm: async () => alarme,
      setAlarm: async (t) => { alarme = t; },
      get: async (k) => stock.get(k),
      put: async (k, v) => stock.set(k, v),
      delete: async (k) => stock.delete(k),
      list: async ({ prefix = "" } = {}) => new Map([...stock].filter(([k]) => k.startsWith(prefix))),
    },
    container: conteneur,
  };
  const ANNUAIRE = {
    prepare: (q) => ({ bind: (...v) => ({ run: async () => sql.push([q, v]), first: async () => null, all: async () => ({ results: [] }) }) }),
    batch: async (l) => Promise.all(l.map((e) => e.run())),
  };
  const a = new AgentEurope(ctx, { ADMIN_TOKEN: "admin", ANNUAIRE });
  // Le démarrage du conteneur, sans plateforme : il tourne, et c'est noté.
  a.demarrer = async () => { journal.push(["demarrer"]); conteneur.running = true; };
  return { a, journal, stock, sql, conteneur, alarme: () => alarme };
}

const conteneurAppele = (journal, chemin) => journal.some((j) => j[0] === "conteneur" && j[1] === chemin);

test("un objet d'avant le sommeil compte comme actif à l'instant : sa veille continue", async () => {
  const { a, journal, stock, conteneur, alarme } = objet();
  const avant = Date.now();
  await a.alarm();
  assert.ok(stock.get("activite_le") >= avant);
  assert.equal(conteneur.running, true);
  assert.ok(conteneurAppele(journal, "/interne/rappels"));
  assert.ok(alarme() <= Date.now() + 4 * MINUTE);
});

test("une conversation de moins de 15 minutes garde le conteneur éveillé", async () => {
  const { a, journal, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 14 * MINUTE);
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal"));
});

test("chaque conversation repousse le sommeil", async () => {
  const { a, stock } = objet();
  stock.set("activite_le", 0);
  const avant = Date.now();
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.ok(stock.get("activite_le") >= avant);
});

test("après 15 minutes sans conversation : le dernier relevé, l'arrêt doux, puis une passe dans 15 minutes", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  stock.set("releve_le", Date.now() - MINUTE); // un relevé récent n'empêche pas le dernier
  stock.set("a_redemarrer", true);
  await a.alarm();
  const ordre = journal.filter((j) => j[0] !== "conteneur" || j[1] !== "/sante").map((j) => j.slice(0, 2).join(" "));
  assert.ok(ordre.indexOf("conteneur /interne/releve") < ordre.indexOf("conteneur /interne/vider"));
  assert.ok(ordre.indexOf("conteneur /interne/vider") < ordre.indexOf("signal 15"));
  assert.equal(conteneur.running, false);
  assert.ok(!conteneurAppele(journal, "/interne/rappels"));
  assert.equal(stock.get("a_redemarrer"), undefined);
  assert.ok(!journal.some((j) => j[0] === "destroy"));
  const t = alarme() - Date.now();
  assert.ok(t > 14 * MINUTE && t <= 15 * MINUTE);
  // Le dernier relevé vient d'être essayé : le sommeil n'est signalé qu'au rythme des relevés.
  assert.equal(sql.filter(([q]) => q.startsWith("UPDATE etats")).length, 0);
});

test("endormi, l'objet ne touche pas au conteneur et signale qu'il dort, au rythme des relevés", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.ok(!journal.some((j) => j[0] === "demarrer" || j[0] === "conteneur"));
  const signal = sql.filter(([q]) => q.startsWith("UPDATE etats"));
  assert.equal(signal.length, 1);
  assert.match(signal[0][0], /'\$\.demarre', json\('false'\), '\$\.endormi', json\(\?\)/);
  assert.deepEqual(signal[0][1].slice(1), ["true", "[]", 0, "essai"]);
  assert.ok(alarme() - Date.now() > 14 * MINUTE);

  // Moins d'un quart d'heure plus tard : rien de plus.
  await a.alarm();
  assert.equal(sql.filter(([q]) => q.startsWith("UPDATE etats")).length, 1);
});

test("endormi, l'alarme suivante vient au plus tard au prochain rappel", async () => {
  const { a, stock, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  const rappel = Date.now() + 5 * MINUTE;
  stock.set("prochain_rappel", rappel);
  await a.alarm();
  assert.equal(alarme(), rappel);
});

test("un rappel échu réveille le conteneur, et compte comme une conversation", async () => {
  const dans1h = Date.now() / 1000 + 3600;
  const { a, journal, stock, conteneur } = objet({ running: false, prochain: dans1h });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("prochain_rappel", Date.now() - 1000);
  const avant = Date.now();
  await a.alarm();
  assert.ok(journal.some((j) => j[0] === "demarrer"));
  assert.ok(conteneurAppele(journal, "/interne/rappels"));
  assert.equal(conteneur.running, true);
  assert.ok(stock.get("activite_le") >= avant);
  // Le prochain rappel, appris du conteneur, est gardé pour le sommeil suivant.
  assert.equal(stock.get("prochain_rappel"), Math.round(dans1h * 1000));
});

test("un message arrivé pendant le sommeil est gardé, et l'alarme, tout de suite, réveille le conteneur pour le rejouer", async () => {
  const { a, journal, stock, conteneur, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  const r = await a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: "{}" }));
  assert.equal(r.status, 202);
  assert.equal(stock.get("webhooks").length, 1);
  assert.ok(alarme() <= Date.now());
  await a.alarm();
  assert.ok(journal.some((j) => j[0] === "demarrer"));
  assert.ok(conteneurAppele(journal, "/whatsapp"));
  assert.equal(conteneur.running, true);
});

test("un message reçu pendant l'arrêt doux garde son réveil tout de suite, pas au prochain quart d'heure", async () => {
  const { a, stock, conteneur, alarme } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // La plateforme délivre les requêtes pendant les attentes de l'arrêt doux : une personne écrit juste après le SIGTERM.
  const sigterm = conteneur.signal;
  conteneur.signal = async (n) => {
    await sigterm(n);
    const r = await a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: "{}" }));
    assert.equal(r.status, 202);
  };
  await a.alarm();
  assert.equal(stock.get("webhooks").length, 1);
  assert.ok(alarme() <= Date.now(), `l'alarme du message gardé est repoussée de ${Math.round((alarme() - Date.now()) / 1000)} s`);
  // Au passage suivant, le message compte comme une conversation : le conteneur se rallume et le rejoue.
  await a.alarm();
  assert.equal(conteneur.running, true);
});

test("une clé que le conteneur refuse n'est pas une conversation : le sommeil n'est pas repoussé", async () => {
  const { a, stock, conteneur } = objet();
  const vrai = conteneur.getTcpPort;
  conteneur.getTcpPort = (p) => {
    const port = vrai(p);
    return {
      fetch: async (u) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        return chemin === "/api/messages" ? new Response("clé refusée", { status: 401 }) : port.fetch(u);
      },
    };
  };
  const avant = Date.now() - 16 * MINUTE;
  stock.set("activite_le", avant);
  const r = await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(r.status, 401);
  assert.equal(stock.get("activite_le"), avant);
});

// « Endormi » n'est écrit que si c'est vrai (relecture du 09.12.2026).

const signaux = (sql) => sql.filter(([q]) => q.startsWith("UPDATE etats"));

test("un arrêt qui n'aboutit pas : rien n'est rangé « endormi », la demande de redémarrage reste, la veille suivante réessaie", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  stock.set("a_redemarrer", true);
  // Ni SIGTERM ni destroy() n'aboutissent : le conteneur reste allumé.
  conteneur.signal = async () => { throw new Error("refusé"); };
  conteneur.destroy = async () => { journal.push(["destroy"]); throw new Error("refusé"); };
  // Le relevé d'avant l'arrêt échoue ici (le faux conteneur rend « {} ») : rien d'autre que le signal n'écrirait l'état.
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.ok(journal.some((j) => j[0] === "destroy"));
  assert.equal(signaux(sql).length, 0);
  assert.equal(stock.get("a_redemarrer"), true);
  assert.ok(stock.get("alertes").some((x) => x.quoi === "arret" && !x.resolue));
  const t = alarme() - Date.now();
  assert.ok(t > 3 * MINUTE && t <= 4 * MINUTE, `la veille suivante dans ${Math.round(t / 1000)} s`);

  // Même le rythme des relevés passé, un conteneur allumé n'est jamais signalé endormi.
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  const { signalerSommeil } = await import("../src/releves.js");
  assert.equal(await signalerSommeil(a), false);
  assert.equal(signaux(sql).length, 0);
});

test("un arrêt de dernier recours (destroy) : arrêté, mais rangé en panne, pas « endormi », jusqu'à l'acquittement", async () => {
  const { a, journal, stock, sql, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  conteneur.signal = async () => { throw new Error("refusé"); };
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.ok(journal.some((j) => j[0] === "destroy"));
  assert.equal(signaux(sql).length, 0); // le dernier relevé vient d'être essayé

  // Un quart d'heure plus tard, la passe du sommeil : la panne est rangée, endormi est faux.
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(signaux(sql).length, 1);
  const [, endormi, pannes, n24, client] = signaux(sql)[0][1];
  assert.equal(endormi, "false");
  assert.deepEqual(JSON.parse(pannes).map((x) => x.quoi), ["arret"]);
  assert.equal(n24, 1);
  assert.equal(client, "essai");
  assert.ok(!journal.some((j) => j[0] === "demarrer"));

  // La panne acquittée par une personne : la passe suivante le range endormi.
  await a.acquitter();
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(signaux(sql).length, 2);
  assert.deepEqual(signaux(sql)[1][1].slice(1, 3), ["true", "[]"]);
});

test("l'export du jour rallume le conteneur : il n'est pas signalé endormi, et la veille suivante le rendort", async () => {
  const { a, stock, sql, conteneur, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  const recopie = a.recopie();
  recopie.active = async () => true;
  a.recopie = () => recopie;
  a.exporterSiDu = async () => { conteneur.running = true; };
  a.purgerLignees = async () => {};
  a.evaluerBase = async () => {};
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.equal(signaux(sql).length, 0);
  const t = alarme() - Date.now();
  assert.ok(t > 3 * MINUTE && t <= 4 * MINUTE);
});
