import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { AgentEurope } from "../src/agent.js";
import { leverEndormi, signalerSommeil } from "../src/releves.js";

// Le sommeil d'un client (06.12.2026) : sans conversation depuis 15 minutes, l'alarme arrête son conteneur en douceur,
// puis repasse sans le toucher et ne le réveille que pour ce qui est dû.

const MINUTE = 60_000;

// Un faux objet : stockage avec alarme, conteneur qui s'arrête au SIGTERM, annuaire qui garde ses requêtes.
function objet({ running = true, prochain = null } = {}) {
  const journal = [];
  const stock = new Map([["recopie", { active: true }]]); // une cellule sur l'option B (Neon est retiré)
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
  // Pour les essais du réveil : le vrai passage de tout démarrage (lancerConteneur), sans plateforme.
  const parLancer = () => {
    conteneur.start = () => { journal.push(["start"]); conteneur.running = true; };
    a.environnement = async () => ({});
    // Sur l'option B, lancerConteneur démarre par la recopie : remplacée par un simple start, sans plateforme.
    a.demarrerRecopie = async (c, env) => c.start({ env });
    a.demarrer = async () => { journal.push(["demarrer"]); if (!conteneur.running) await a.lancerConteneur(conteneur); };
  };
  return { a, journal, stock, sql, conteneur, alarme: () => alarme, parLancer };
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
  // L'arrêt doux est rangé tout de suite : la ligne ne dit pas « démarré » un quart d'heure de plus.
  assert.equal(stock.get("sommeil_doux"), true);
  const signal = sql.filter(([q]) => q.startsWith("UPDATE etats"));
  assert.equal(signal.length, 1);
  assert.deepEqual(signal[0][1].slice(1), ["true", "[]", 0, "essai"]);
});

test("endormi, l'objet ne touche pas au conteneur et signale qu'il dort, au rythme des relevés", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("releve_le", Date.now() - 16 * MINUTE);
  stock.set("sommeil_doux", true); // arrêté en douceur par l'objet (arreterEnDouceur)
  const avant = Date.now();
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.ok(!journal.some((j) => j[0] === "demarrer" || j[0] === "conteneur"));
  const signal = sql.filter(([q]) => q.startsWith("UPDATE etats"));
  assert.equal(signal.length, 1);
  assert.match(signal[0][0], /'\$\.demarre', json\('false'\), '\$\.endormi', json\(\?\)/);
  assert.ok(signal[0][1][0] >= avant); // l'heure avance : la règle « Agent silencieux » ne se lève pas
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

test("un message reçu pendant /interne/vider, le conteneur encore allumé, est gardé et non transmis", async () => {
  const { a, journal, stock, conteneur, alarme } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // Le trou que l'essai d'au-dessus ne voit pas : le faux conteneur s'arrête au SIGTERM, alors que le vrai reste allumé
  // pendant tout /interne/vider (arret.js, VIDER_MS : 120 s) et encore après le SIGTERM. Ce sont des attentes réseau, donc
  // la plateforme délivre les requêtes : un webhook y voit un conteneur « allumé » qui est en train de s'arrêter.
  let gardee = null;
  const port = conteneur.getTcpPort;
  conteneur.getTcpPort = (p) => {
    const vrai = port(p);
    return {
      fetch: async (u) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        const r = await vrai.fetch(u);
        // Délivrée en parallèle, comme le fait la plateforme : l'attendre jusqu'au bout bloquerait l'arrêt qu'elle attend
        // (pret attend this.arret). Un tour de boucle lui suffit pour atteindre sa décision, pendant que vider dure encore.
        if (chemin === "/interne/vider" && !gardee) {
          gardee = a.fetch(new Request("http://agent/whatsapp", { method: "POST", body: "{}" }));
          await new Promise((f) => setTimeout(f, 0));
        }
        return r;
      },
    };
  };
  await a.alarm();
  assert.equal(conteneur.running, false);
  const r = await gardee;
  assert.equal(r.status, 202);
  assert.equal(stock.get("webhooks")?.length, 1, "le webhook doit être gardé, pas confié à un conteneur qui s'arrête");
  assert.ok(!conteneurAppele(journal, "/whatsapp"), "rien ne part vers le conteneur pendant son arrêt");
  assert.ok(alarme() <= Date.now(), `le rejeu attend ${Math.round((alarme() - Date.now()) / 1000)} s`);
});

test("une requête en cours sur un conteneur déjà éveillé n'est pas coupée sous elle", async () => {
  const { a, journal, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // Une lecture longue (index.js, FICHE_PDF_MS : 180 s) part vers un conteneur déjà allumé : elle ne pose ni veille ni
  // réveil, et son heure n'est notée qu'à la réponse. La veille, elle, passe toutes les 4 minutes : elle tombe dedans.
  let finir;
  const port = conteneur.getTcpPort;
  conteneur.getTcpPort = (p) => {
    const vrai = port(p);
    return {
      fetch: async (u) => {
        const chemin = new URL(typeof u === "string" ? u : u.url).pathname;
        if (chemin !== "/site/fiche-pdf") return vrai.fetch(u);
        journal.push(["conteneur", chemin]);
        await new Promise((f) => (finir = f));
        return new Response("%PDF");
      },
    };
  };
  const lecture = a.fetch(new Request("http://agent/site/fiche-pdf"));
  await new Promise((f) => setTimeout(f, 0));
  assert.ok(conteneurAppele(journal, "/site/fiche-pdf"));
  await a.alarm();
  assert.equal(conteneur.running, true, "le conteneur est arrêté sous une requête en cours");
  assert.ok(!journal.some((j) => j[0] === "signal"));
  finir();
  assert.equal((await lecture).status, 200);
  // La requête finie, c'est bien elle qui retenait le conteneur : avec une heure aussi vieille, la passe suivante l'endort.
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(conteneur.running, false);
});

test("une requête en vol dont le retrait n'est jamais passé ne retient pas le conteneur pour toujours", async () => {
  const { a, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // Le retrait de la fin peut ne jamais passer : la plateforme emporte les continuations d'une requête entrante annulée,
  // et lireFichePdf abandonne sa course au bout de 180 s en laissant l'appel en vol. L'entrée reste alors en place, et un
  // simple compteur bloquerait le sommeil de ce client pour toute la vie de l'instance, sans trace.
  a.enVol = new Map([[1, Date.now() - 31 * MINUTE]]);
  await a.alarm();
  assert.equal(conteneur.running, false, "une requête perdue depuis plus de 30 minutes retient encore le conteneur");
  assert.equal(a.enVol.size, 0);
});

test("une requête en vol depuis peu retient le conteneur, elle, même sans aucune autre activité", async () => {
  const { a, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  a.enVol = new Map([[1, Date.now() - 2 * MINUTE]]);
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.equal(a.enVol.size, 1);
});

test("une requête ordinaire élague elle aussi les entrées perdues, sans attendre la passe du sommeil", async () => {
  const { a, conteneur } = objet();
  // L'élagage est dans Conteneur.fetch et pas seulement dans endormir, parce que l'atelier remplit la même carte par
  // cette méthode et n'a pas d'endormir : sans cela ses entrées perdues s'accumuleraient pour la vie de l'instance.
  // enVolSuivant est posé avec la carte : sans lui, la requête suivante reprend la clé 1, écrase l'entrée périmée et la
  // retire dans son propre finally. L'essai passerait alors sans rien prouver.
  a.enVol = new Map([[7, Date.now() - 31 * MINUTE]]);
  a.enVolSuivant = 7;
  assert.equal((await a.fetch(new Request("http://agent/site/journal"))).status, 200);
  assert.equal(a.enVol.size, 0, "l'entrée perdue est encore là après une requête");
  assert.equal(conteneur.running, true);
});

test("entre une requête perdue et une vivante, le sommeil ne retire que la perdue, et le dit", async () => {
  const { a, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // Le seul cas où la boucle de l'élagage trie vraiment : une entrée au-delà de la borne, une en deçà. La vivante doit
  // retenir le conteneur, la perdue doit partir, et la ligne du journal est la seule trace du phénomène.
  a.enVol = new Map([[1, Date.now() - 31 * MINUTE], [2, Date.now() - 29 * MINUTE]]);
  const log = console.log;
  const lignes = [];
  console.log = (l) => lignes.push(l);
  try {
    await a.alarm();
  } finally {
    console.log = log;
  }
  assert.equal(conteneur.running, true, "la requête vivante ne retient plus le conteneur");
  assert.deepEqual([...a.enVol.keys()], [2]);
  const dit = lignes.map((l) => JSON.parse(l)).find((l) => l.evt === "en_vol_perdues");
  assert.equal(dit?.perdues, 1);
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

// « Endormi » n'est écrit que si c'est vrai (relectures du 09.12.2026).

const signaux = (sql) => sql.filter(([q]) => q.startsWith("UPDATE etats SET maj_le"));
const levees = (sql) => sql.filter(([q]) => q.startsWith("UPDATE etats SET etat = json_set(etat, '$.endormi', json('false'))"));
const passe = (stock) => stock.set("releve_le", Date.now() - 16 * MINUTE);

test("un arrêt qui n'aboutit pas : rien n'est rangé « endormi », la demande de redémarrage reste, la veille suivante réessaie", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  stock.set("a_redemarrer", true);
  stock.set("sommeil_doux", true); // le témoin d'un arrêt d'avant ne survit pas à un nouvel arrêt
  // Ni SIGTERM ni destroy() n'aboutissent : le conteneur reste allumé.
  conteneur.signal = async () => { throw new Error("refusé"); };
  conteneur.destroy = async () => { journal.push(["destroy"]); throw new Error("refusé"); };
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.ok(journal.some((j) => j[0] === "destroy"));
  assert.equal(stock.get("sommeil_doux"), undefined);
  assert.equal(stock.get("a_redemarrer"), true);
  assert.ok(stock.get("alertes").some((x) => x.quoi === "arret" && !x.resolue));
  const t = alarme() - Date.now();
  assert.ok(t > 3 * MINUTE && t <= 4 * MINUTE, `la veille suivante dans ${Math.round(t / 1000)} s`);
  // Le rythme des relevés n'y est pour rien (releve_le est retiré après un arrêt qui n'est pas doux) : un conteneur
  // allumé n'est jamais signalé.
  assert.equal(stock.get("releve_le"), undefined);
  assert.equal(signaux(sql).length, 0);
  assert.equal(await signalerSommeil(a), false);
  assert.equal(signaux(sql).length, 0);
});

test("après un arrêt qui n'est pas doux, le relevé du réveil n'attend pas non plus le quart d'heure", async () => {
  const { a, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  conteneur.signal = async () => { throw new Error("refusé"); };
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.equal(stock.get("sommeil_doux"), undefined); // pas de témoin : l'arrêt n'a pas été doux
  assert.ok(stock.get("releve_le") > 0, "le signal du sommeil pose l'heure du relevé, doux ou non");
  // Au réveil, le relevé doit être forcé quand même : sinon la ligne d'état dit le client arrêté (« demarre: false »,
  // écrit par signalerSommeil dans les deux cas) jusqu'à un quart d'heure après son retour.
  await a.leverSommeil();
  assert.equal(stock.has("releve_le"), false);
});

test("un arrêt de dernier recours (destroy) : arrêté, rangé tout de suite en panne, jamais « endormi »", async () => {
  const { a, journal, stock, sql, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  conteneur.signal = async () => { throw new Error("refusé"); };
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.ok(journal.some((j) => j[0] === "destroy"));
  assert.equal(stock.get("sommeil_doux"), undefined);
  // Sans attendre le quart d'heure : la panne est rangée, endormi est faux.
  assert.equal(signaux(sql).length, 1);
  const [, endormi, pannes, n24, client] = signaux(sql)[0][1];
  assert.equal(endormi, "false");
  assert.deepEqual(JSON.parse(pannes).map((x) => x.quoi), ["arret"]);
  assert.equal(n24, 1);
  assert.equal(client, "essai");

  // La panne acquittée par une personne : elle quitte la ligne, mais cet arrêt-là ne devient pas un sommeil.
  await a.acquitter();
  passe(stock);
  await a.alarm();
  assert.equal(signaux(sql).length, 2);
  assert.deepEqual(signaux(sql)[1][1].slice(1, 3), ["false", "[]"]);
  assert.ok(!journal.some((j) => j[0] === "demarrer"));
});

test("un conteneur trouvé arrêté sans que l'objet l'ait arrêté (panne, plateforme) n'est pas rangé « endormi »", async () => {
  const { a, stock, sql } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  passe(stock);
  await a.alarm();
  assert.equal(signaux(sql).length, 1);
  assert.equal(signaux(sql)[0][1][1], "false");
});

test("l'arrêt doux du sommeil pose le témoin ; au réveil, la ligne ne dit plus « endormi » et le relevé n'attend pas", async () => {
  const { a, journal, stock, sql, conteneur, alarme, parLancer } = objet();
  parLancer();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.equal(stock.get("sommeil_doux"), true);
  assert.equal(signaux(sql).at(-1)[1][1], "true");
  assert.equal(levees(sql).length, 0);
  assert.ok(alarme() - Date.now() > 14 * MINUTE);

  // Un message par l'API réveille le conteneur, hors de l'alarme.
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(await a.levee, true);
  assert.equal(conteneur.running, true);
  assert.equal(stock.get("sommeil_doux"), undefined);
  assert.equal(levees(sql).length, 1);
  assert.deepEqual(levees(sql)[0][1], ["essai"]);
  assert.equal(stock.get("releve_le"), undefined);
  // Réveillé, il a sa veille : le relevé vient au passage suivant, dans 4 minutes au plus, pas au quart d'heure.
  assert.ok(alarme() <= Date.now() + 4 * MINUTE);
  journal.length = 0;
  await a.alarm();
  assert.ok(conteneurAppele(journal, "/interne/releve"));
  // Éveillé, une requête de plus n'écrit rien.
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(levees(sql).length, 1);
});

test("l'annuaire en panne au réveil ne retient pas le conteneur", async () => {
  const { a, stock, conteneur, parLancer } = objet({ running: false });
  parLancer();
  stock.set("sommeil_doux", true);
  a.env.ANNUAIRE.prepare = () => { throw new Error("annuaire indisponible"); };
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(conteneur.running, true);
  assert.equal(await a.levee, false);
  assert.equal(stock.get("sommeil_doux"), undefined);
});

test("seul l'arrêt du sommeil pose le témoin ; une relance pendant un démarrage le lève", async () => {
  const { a, journal, stock, conteneur, parLancer } = objet();
  await a.arreterEnDouceur("redémarrage");
  assert.equal(conteneur.running, false);
  assert.equal(stock.get("sommeil_doux"), undefined);
  // Le témoin posé pendant un démarrage en cours (l'alarme a endormi le conteneur) : le lancement qui suit le lève.
  parLancer();
  stock.set("sommeil_doux", true);
  await a.lancerConteneur(conteneur);
  assert.ok(journal.some((j) => j[0] === "start"));
  assert.equal(stock.get("sommeil_doux"), undefined);
});

test("une restauration lève le témoin avant de démarrer son conteneur", async () => {
  // La migration depuis Neon est retirée (14.12.2026) : la restauration est le seul service qui démarre son conteneur.
  for (const demarrage of ["demarrerRestauration"]) {
    const { a, journal, stock, sql, conteneur } = objet({ running: false });
    stock.set("sommeil_doux", true);
    conteneur.start = () => { journal.push(["start"]); };
    await a[demarrage](conteneur).catch(() => {}); // sans plateforme, la suite échoue : seul l'ordre compte
    await a.levee;
    assert.equal(stock.get("sommeil_doux"), undefined, demarrage);
    assert.equal(levees(sql).length, 1, demarrage);
  }
});

test("une requête en train de réveiller le conteneur : la passe du sommeil ne l'arrête pas sous elle", async () => {
  const { a, journal, stock, sql, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  let finir;
  a.demarrage = new Promise((r) => (finir = r)); // un démarrage en cours (pret)…
  a.reveil = a.demarrage; // … qui a lancé le conteneur (lancerConteneur)
  assert.equal(a.reveilEnCours, true);
  assert.equal(await a.endormir(), false);
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal"));
  assert.equal(signaux(sql).length, 0);
  // Arrêté mais en train de démarrer : pas signalé non plus.
  conteneur.running = false;
  passe(stock);
  assert.equal(await signalerSommeil(a), false);
  assert.equal(await a.endormir(), false);
  finir();
  // Le démarrage fini, le réveil retombe seul ; une simple vérification de santé (pret, conteneur allumé) n'en est pas un.
  a.demarrage = undefined;
  assert.equal(a.reveilEnCours, false);
  conteneur.running = true;
  a.reveil = undefined;
  a.demarrage = Promise.resolve();
  assert.equal(a.reveilEnCours, false);
});

test("par le vrai chemin (pret, lancerConteneur) : le réveil est marqué, la passe du sommeil attend, puis il retombe", async () => {
  const { a, journal, stock, conteneur, parLancer } = objet({ running: false });
  parLancer();
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  let finir;
  const attente = new Promise((r) => (finir = r));
  const lancer = a.demarrer;
  a.demarrer = async () => { await lancer(); await attente; }; // lancé, pas encore prêt
  const pret = a.pret();
  // Avant même le lancement : un démarrage en cours sur un conteneur arrêté est un réveil.
  assert.equal(a.reveilEnCours, true);
  for (let i = 0; i < 20 && !conteneur.running; i++) await new Promise((r) => setImmediate(r));
  assert.equal(conteneur.running, true);
  assert.equal(a.reveilEnCours, true); // allumé, marqué par lancerConteneur
  assert.equal(await a.endormir(), false);
  assert.ok(!journal.some((j) => j[0] === "signal"));
  finir();
  await pret;
  assert.equal(a.reveilEnCours, false);
});

test("une conversation arrivée pendant le dernier relevé : le conteneur n'est pas arrêté", async () => {
  const { a, journal, stock, sql, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  const port = conteneur.getTcpPort;
  conteneur.getTcpPort = (p) => ({
    fetch: async (u) => {
      if (new URL(typeof u === "string" ? u : u.url).pathname === "/interne/releve") stock.set("activite_le", Date.now() + 1000);
      return port(p).fetch(u);
    },
  });
  assert.equal(await a.endormir(), false);
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal"));
  assert.equal(signaux(sql).length, 0);
});

test("une requête pendant l'arrêt doux pose la veille ; une réponse en erreur n'est pas une conversation, sauf 429", async () => {
  const { a, stock, conteneur, alarme } = objet();
  const statut = { v: 404 };
  const port = conteneur.getTcpPort;
  conteneur.getTcpPort = (p) => ({
    fetch: async (u) => (new URL(typeof u === "string" ? u : u.url).pathname === "/api/messages" ? new Response("", { status: statut.v }) : port(p).fetch(u)),
  });
  const avant = Date.now() - 16 * MINUTE;
  stock.set("activite_le", avant);
  for (const v of [404, 500, 503]) {
    statut.v = v;
    await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
    assert.equal(stock.get("activite_le"), avant, `statut ${v}`);
  }
  assert.equal(alarme(), null); // allumé, sans arrêt en cours : la veille n'est pas reposée par la requête
  a.arret = Promise.resolve({ tournait: true }); // un arrêt doux en cours
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.ok(alarme() !== null && alarme() <= Date.now() + 4 * MINUTE);
  a.arret = undefined;
  statut.v = 429;
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.ok(stock.get("activite_le") > avant);
});

test("un annuaire qui ne répond pas au réveil ne retient pas le conteneur", async () => {
  const { a, stock, conteneur, parLancer } = objet({ running: false });
  parLancer();
  stock.set("sommeil_doux", true);
  a.env.ANNUAIRE.prepare = () => ({ bind: () => ({ run: () => new Promise(() => {}) }) });
  await a.fetch(new Request("http://agent/api/messages", { method: "POST", body: "{}" }));
  assert.equal(conteneur.running, true);
});

test("l'échec d'un signal du sommeil ne compte pas comme un relevé raté", async () => {
  const { a, stock, conteneur } = objet();
  stock.set("releve_echec", { depuis: 1, essais: 3, quand: 2, message: "annuaire indisponible", sommeil: true });
  const { releverSiDu } = await import("../src/releves.js");
  const port = { fetch: async () => new Response("non", { status: 500 }) };
  assert.equal(await releverSiDu(a, port, "jeton"), false);
  assert.equal(stock.get("releve_echec").essais, 1);
  assert.equal(stock.get("releve_echec").sommeil, undefined);
  assert.equal(conteneur.running, true);
});

test("des webhooks gardés pendant un gel empêchent le sommeil : l'alarme les rejoue", async () => {
  const { a, journal, stock, conteneur } = objet();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  stock.set("gel_webhooks_n", 1);
  stock.set("gel_webhook_0", { quand: Date.now(), corps: "{}", signature: "" });
  assert.equal(await a.endormir(), false);
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal"));
});

test("un démarrage pendant l'écriture du signal : la ligne ne reste pas « endormi »", async () => {
  const { a, stock, sql, conteneur } = objet({ running: false });
  stock.set("sommeil_doux", true);
  passe(stock);
  const prepare = a.env.ANNUAIRE.prepare;
  a.env.ANNUAIRE.prepare = (q) => {
    const p = prepare(q);
    return { bind: (...v) => { const b = p.bind(...v); return { ...b, run: async () => { if (q.includes("maj_le")) conteneur.running = true; return b.run(); } }; } };
  };
  assert.equal(await signalerSommeil(a), true);
  assert.equal(signaux(sql)[0][1][1], "true");
  assert.equal(levees(sql).length, 1);
  assert.ok(sql.indexOf(levees(sql)[0]) > sql.indexOf(signaux(sql)[0]));
});

test("l'export du jour rallume le conteneur : il n'est pas signalé endormi, et la veille suivante vient dans 4 minutes", async () => {
  const { a, stock, sql, conteneur, alarme } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("sommeil_doux", true);
  passe(stock);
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

test("un seul relevé raté au coucher ne rend pas le client silencieux, et l'échec du signal ne le remplace pas", async () => {
  const { a, stock, sql } = objet({ running: false });
  stock.set("sommeil_doux", true);
  const echec = { depuis: 1, essais: 1, quand: 2, message: "relevé 500" };
  stock.set("releve_echec", echec);
  passe(stock);
  const avant = Date.now();
  assert.equal(await signalerSommeil(a), true);
  assert.ok(signaux(sql)[0][1][0] >= avant);
  assert.deepEqual(stock.get("releve_echec"), echec);
  const prepare = a.env.ANNUAIRE.prepare;
  a.env.ANNUAIRE.prepare = () => { throw new Error("annuaire indisponible"); };
  passe(stock);
  assert.equal(await signalerSommeil(a), false);
  assert.deepEqual(stock.get("releve_echec"), echec);
  a.env.ANNUAIRE.prepare = prepare;
});

test("le sommeil ne masque pas un relevé qui échoue de suite : l'heure n'avance pas, l'échec reste", async () => {
  const { a, stock, sql } = objet({ running: false });
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("sommeil_doux", true);
  const echec = { depuis: 1, essais: 2, quand: 2, message: "relevé 500" };
  stock.set("releve_echec", echec);
  passe(stock);
  await a.alarm();
  assert.equal(signaux(sql).length, 1);
  assert.equal(signaux(sql)[0][1][0], null); // COALESCE(NULL, maj_le) : « Agent silencieux » se lèvera
  assert.equal(signaux(sql)[0][1][1], "true");
  assert.deepEqual(stock.get("releve_echec"), echec);
});

test("l'échec du signal est gardé à part, et le signal suivant qui réussit l'efface", async () => {
  const { a, stock, sql } = objet({ running: false });
  stock.set("sommeil_doux", true);
  passe(stock);
  const prepare = a.env.ANNUAIRE.prepare;
  a.env.ANNUAIRE.prepare = () => { throw new Error("annuaire indisponible"); };
  assert.equal(await signalerSommeil(a), false);
  assert.equal(stock.get("releve_echec").sommeil, true);
  assert.equal(stock.get("releve_echec").message, "annuaire indisponible");
  a.env.ANNUAIRE.prepare = prepare;
  passe(stock);
  const avant = Date.now();
  assert.equal(await signalerSommeil(a), true);
  assert.ok(signaux(sql)[0][1][0] >= avant); // l'échec du signal seul ne retient pas l'heure
  assert.equal(stock.get("releve_echec"), undefined);
});

test("les deux écritures sur un vrai SQLite : seuls les champs du sommeil changent, pour ce client seul", async () => {
  const base = new DatabaseSync(":memory:");
  base.exec("CREATE TABLE etats (client TEXT PRIMARY KEY, etat TEXT NOT NULL, maj_le INTEGER NOT NULL)");
  const depart = JSON.stringify({ demarre: true, pannes_en_cours: [], pannes_24h: 0, image: { version: "1" }, rappels_en_attente: 2, derniere_activite: 5 });
  for (const c of ["essai", "autre"]) base.prepare("INSERT INTO etats VALUES (?, ?, 100)").run(c, depart);
  const ligne = (c) => { const l = base.prepare("SELECT etat, maj_le FROM etats WHERE client = ?").get(c); return { etat: JSON.parse(l.etat), maj_le: l.maj_le }; };
  const { a, stock } = objet({ running: false });
  a.env.ANNUAIRE = { prepare: (q) => ({ bind: (...v) => ({ run: async () => base.prepare(q).run(...v) }) }) };
  stock.set("sommeil_doux", true);
  stock.set("alertes", [{ quand: Date.now(), quoi: "webhooks", message: "privé : ne sort pas", resolue: null }]);
  passe(stock);
  const avant = Date.now();
  assert.equal(await signalerSommeil(a), true);
  let l = ligne("essai");
  assert.ok(l.maj_le >= avant);
  assert.equal(l.etat.demarre, false);
  assert.equal(l.etat.endormi, true);
  assert.deepEqual(Object.keys(l.etat.pannes_en_cours[0]).sort(), ["quand", "quoi"]);
  assert.equal(l.etat.pannes_en_cours[0].quoi, "webhooks");
  assert.equal(l.etat.pannes_24h, 1);
  assert.deepEqual([l.etat.image, l.etat.rappels_en_attente, l.etat.derniere_activite], [{ version: "1" }, 2, 5]);
  assert.deepEqual(ligne("autre"), { etat: JSON.parse(depart), maj_le: 100 });

  // Un relevé en échec : l'heure reste, le reste s'écrit.
  stock.set("releve_echec", { depuis: 1, essais: 2, quand: 1, message: "relevé 500" });
  stock.delete("sommeil_doux");
  passe(stock);
  const heure = l.maj_le;
  assert.equal(await signalerSommeil(a), true);
  l = ligne("essai");
  assert.equal(l.maj_le, heure);
  assert.equal(l.etat.endormi, false);

  // La levée au réveil ne touche que « endormi ».
  base.prepare("UPDATE etats SET etat = json_set(etat, '$.endormi', json('true')) WHERE client = 'essai'").run();
  assert.equal(await leverEndormi(a), true);
  l = ligne("essai");
  assert.equal(l.etat.endormi, false);
  assert.equal(l.maj_le, heure);
  assert.deepEqual(ligne("autre"), { etat: JSON.parse(depart), maj_le: 100 });
});

// Un client toujours éveillé (18.12.2026) : nommé dans le secret CLIENTS_TOUJOURS_EVEILLES, il ne dort jamais ; les autres
// dorment comme avant.

const eveiller = (a, liste) => { a.env.CLIENTS_TOUJOURS_EVEILLES = liste; };

test("la liste des clients toujours éveillés : un secret absent ou vide n'en nomme aucun", async () => {
  const { clientsToujoursEveilles } = await import("../src/agent.js");
  assert.deepEqual([...clientsToujoursEveilles({})], []);
  assert.deepEqual([...clientsToujoursEveilles({ CLIENTS_TOUJOURS_EVEILLES: "" })], []);
  assert.deepEqual([...clientsToujoursEveilles({ CLIENTS_TOUJOURS_EVEILLES: " autre ,essai,, " })], ["autre", "essai"]);
});

test("un client toujours éveillé ne s'endort pas après 15 minutes sans conversation : la veille repasse dans 4 minutes", async () => {
  const { a, journal, stock, sql, conteneur, alarme } = objet();
  eveiller(a, "autre, essai");
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal" || j[0] === "destroy"));
  assert.ok(!conteneurAppele(journal, "/interne/vider"));
  // Le chemin d'un client éveillé : les rappels, le relevé du quart d'heure, et jamais le signal du sommeil.
  assert.ok(conteneurAppele(journal, "/interne/rappels"));
  assert.ok(conteneurAppele(journal, "/interne/releve"));
  assert.equal(signaux(sql).length, 0);
  assert.equal(stock.get("sommeil_doux"), undefined);
  const t = alarme() - Date.now();
  assert.ok(t > 3 * MINUTE && t <= 4 * MINUTE, `la veille suivante dans ${Math.round(t / 1000)} s`);
  // Les passes suivantes, des heures plus tard : toujours éveillé.
  journal.length = 0;
  await a.alarm();
  assert.equal(conteneur.running, true);
  assert.ok(!journal.some((j) => j[0] === "signal"));
  // L'administration le voit (GET /admin/clients) ; un client hors de la liste n'a pas ce champ.
  assert.equal((await a.etat()).toujours_eveille, true);
  eveiller(a, "autre");
  assert.equal("toujours_eveille" in (await a.etat()), false);
});

test("un client toujours éveillé dont le conteneur s'est arrêté (déploiement, panne, plateforme) est relancé à la passe suivante", async () => {
  const { a, journal, stock, sql, conteneur, alarme, parLancer } = objet({ running: false });
  parLancer();
  eveiller(a, "essai");
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  await a.alarm();
  assert.ok(journal.some((j) => j[0] === "start"));
  assert.equal(conteneur.running, true);
  assert.ok(conteneurAppele(journal, "/interne/rappels"));
  assert.equal(signaux(sql).length, 0);
  assert.ok(alarme() - Date.now() <= 4 * MINUTE);
});

test("un client qui dormait quand le réglage arrive est réveillé à la passe suivante, sans message, et n'est plus dit « endormi »", async () => {
  const { a, journal, stock, sql, conteneur, alarme, parLancer } = objet();
  parLancer();
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  // Avant le réglage : il s'endort, et sa ligne d'état le dit.
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.equal(stock.get("sommeil_doux"), true);
  assert.equal(signaux(sql).at(-1)[1][1], "true");
  assert.ok(alarme() - Date.now() > 14 * MINUTE);
  // Le réglage arrive pendant le sommeil (wrangler secret put) : la passe suivante le réveille, sans aucun message.
  eveiller(a, "essai");
  journal.length = 0;
  await a.alarm();
  assert.ok(journal.some((j) => j[0] === "start"));
  assert.equal(conteneur.running, true);
  assert.equal(stock.get("sommeil_doux"), undefined);
  assert.equal(await a.levee, true);
  assert.equal(levees(sql).length, 1);
  assert.ok(alarme() - Date.now() <= 4 * MINUTE);
  assert.equal(signaux(sql).length, 1, "aucun nouveau signal du sommeil une fois réveillé");
});

test("un client hors de la liste s'endort comme avant ; retiré de la liste, un client se rendort à la passe suivante", async () => {
  const { a, journal, stock, conteneur, alarme } = objet();
  eveiller(a, "autre");
  stock.set("activite_le", Date.now() - 16 * MINUTE);
  await a.alarm();
  assert.equal(conteneur.running, false);
  assert.ok(journal.some((j) => j[0] === "signal" && j[1] === 15));
  assert.equal(stock.get("sommeil_doux"), true);
  assert.ok(alarme() - Date.now() > 14 * MINUTE);

  const b = objet();
  eveiller(b.a, "essai");
  b.stock.set("activite_le", Date.now() - 16 * MINUTE);
  await b.a.alarm();
  assert.equal(b.conteneur.running, true);
  // Le secret retiré (wrangler secret delete) : sans conversation depuis plus de SOMMEIL_MS, il s'endort tout de suite.
  delete b.a.env.CLIENTS_TOUJOURS_EVEILLES;
  await b.a.alarm();
  assert.equal(b.conteneur.running, false);
  assert.equal(b.stock.get("sommeil_doux"), true);
});

test("un client toujours éveillé mais gelé n'est pas relancé : l'alarme se repose sans toucher au conteneur", async () => {
  const { a, journal, stock, alarme } = objet({ running: false });
  eveiller(a, "essai");
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  stock.set("gel", { depuis: Date.now(), raison: "essai" });
  await a.alarm();
  assert.ok(!journal.some((j) => j[0] === "demarrer" || j[0] === "start"));
  assert.ok(!conteneurAppele(journal, "/interne/rappels"));
  const t = alarme() - Date.now();
  assert.ok(t > 3 * MINUTE && t <= 4 * MINUTE, `la passe suivante dans ${Math.round(t / 1000)} s`);
});

test("un objet dont le nom est inconnu dort, même quand la liste des clients toujours éveillés est posée", async () => {
  const { a, journal, stock, alarme } = objet({ running: false });
  // Un objet qui n'a jamais connu son nom (R46) : ni nom dans son identifiant, ni nom gardé.
  await new Promise((r) => setTimeout(r, 0));
  a.ctx.id = { toString: () => "sans-nom" };
  a.nomGarde = undefined;
  stock.delete("nom");
  eveiller(a, "essai");
  stock.set("activite_le", Date.now() - 3 * 3600_000);
  assert.equal(await a.toujoursEveille(), false);
  await a.alarm();
  assert.ok(!journal.some((j) => j[0] === "demarrer" || j[0] === "start"));
  const t = alarme() - Date.now();
  assert.ok(t > 14 * MINUTE && t <= 15 * MINUTE, `la passe suivante dans ${Math.round(t / 1000)} s`);
});
