// La dictée en direct des notes de la gestion du site (14.12.2026) : la porte vérifie la forme (clé, longueur, compte),
// transmet tel quel au conteneur et rend la réponse sans qu'elle soit gardée (no-store).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { inscrire } from "../src/annuaire.js";
import { recevoir } from "../src/index.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_annuaire.sql", "0002_versions.sql", "0003_sans_whatsapp.sql"]) db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
  const requete = (sql, args = []) => ({
    bind: (...a) => requete(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => requete(sql) };
}

function liaison(journal, reponse) {
  return {
    jurisdiction: (j) => ({
      getByName: (nom) => ({
        fetch: async (r) => {
          journal.push({ j, nom, chemin: new URL(r.url).pathname, auth: r.headers.get("authorization"), compte: r.headers.get("x-gestion-compte"), corps: await r.text() });
          return reponse();
        },
      }),
    }),
  };
}

async function env(journal, reponse) {
  const annuaire = d1();
  await inscrire(annuaire, "cabinet", { version: 1, config: { version: 1, id: "cabinet", zone: "europe", nom_agent: "Alix" } });
  return { ADMIN_TOKEN: "admin", ANNUAIRE: annuaire, AGENTS_EUROPE: liaison(journal, () => reponse()), AGENTS_ETATS_UNIS: liaison(journal, () => reponse()) };
}

const CLE_SITE = "s".repeat(40);
const dicter = (e, route, corps, { cle = CLE_SITE, methode = "POST", id = "cabinet", compte, longueur } = {}) => {
  const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
  return recevoir(
    new Request(`https://porte/site/${id}/${route}`, {
      method: methode,
      body: methode === "POST" ? texte : undefined,
      headers: {
        authorization: `Bearer ${cle}`,
        "content-type": "application/json",
        "content-length": longueur ?? String(new TextEncoder().encode(texte).length),
        ...(compte != null ? { "x-gestion-compte": compte } : {}),
      },
    }),
    e,
  );
};

test("la dictée : le jeton et la remise au propre transmis tels quels, la réponse jamais gardée", async () => {
  const journal = [];
  let reponse = () => Response.json({ jeton: "jt_0123456789", adresse: "wss://api.elevenlabs.io/v1/speech-to-text/realtime?token=jt_0123456789", mots: ["Dupont"], duree: 300 });
  const e = await env(journal, () => reponse());
  const r = await dicter(e, "dictee", { mots: ["Dupont"] }, { compte: "greg@agence.ch" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await r.json()).jeton, "jt_0123456789");
  assert.deepEqual(journal, [{ j: "eu", nom: "cabinet", chemin: "/site/dictee", auth: `Bearer ${CLE_SITE}`, compte: "greg@agence.ch", corps: JSON.stringify({ mots: ["Dupont"] }) }]);
  journal.length = 0;
  reponse = () => Response.json({ texte: "Rappeler Mme Dupont." });
  const p = await dicter(e, "dictee/propre", { texte: "rappeler madame dupond" });
  assert.equal(p.status, 200);
  assert.equal(p.headers.get("cache-control"), "no-store");
  assert.deepEqual(await p.json(), { texte: "Rappeler Mme Dupont." });
  assert.deepEqual([journal[0].chemin, journal[0].compte], ["/site/dictee/propre", null]);
  journal.length = 0;
  // Un refus du conteneur (débit, ElevenLabs) passe tel quel, toujours sans être gardé.
  reponse = () => Response.json({ erreur: "trop de demandes" }, { status: 429, headers: { "retry-after": "60" } });
  const trop = await dicter(e, "dictee", {});
  assert.equal(trop.status, 429);
  assert.equal(trop.headers.get("cache-control"), "no-store");
  assert.equal(trop.headers.get("retry-after"), "60");
  // 10 000 caractères de plusieurs octets tiennent (64 Kio), au-delà 413.
  reponse = () => Response.json({ texte: "ok" });
  assert.equal((await dicter(e, "dictee/propre", { texte: "’".repeat(10_000) })).status, 200);
  journal.length = 0;
  // Ni clé, ni longueur, ni compte bien formés, ni client connu : le conteneur n'est pas réveillé.
  assert.equal((await dicter(e, "dictee/propre", { texte: "a".repeat(65 * 1024) })).status, 413);
  for (const route of ["dictee", "dictee/propre"]) {
    assert.equal((await dicter(e, route, {}, { cle: "court" })).status, 401, route);
    assert.equal((await dicter(e, route, {}, { cle: "" })).status, 401, route);
    assert.equal((await dicter(e, route, {}, { longueur: "abc" })).status, 411, route);
    assert.equal((await dicter(e, route, {}, { compte: "pas-une-adresse" })).status, 400, route);
    assert.equal((await dicter(e, route, {}, { compte: "a b@c.ch" })).status, 400, route);
    assert.equal((await dicter(e, route, {}, { methode: "GET" })).status, 405, route);
    assert.equal((await dicter(e, route, {}, { id: "inconnu" })).status, 404, route);
  }
  assert.equal((await dicter(e, "dictee/autre", {})).status, 404);
  assert.equal((await dicter(e, "dictee/propre/x", {})).status, 404);
  // Sur l'hôte de l'API, rien d'autre que /api/…
  const hote = await recevoir(new Request("https://api.megga.ai/site/cabinet/dictee", { method: "POST", body: "{}", headers: { authorization: `Bearer ${CLE_SITE}`, "content-length": "2" } }), e);
  assert.equal(hote.status, 404);
  assert.deepEqual(journal, []);
});

test("les autres routes du site gardent leur borne de 16 Kio et ne transmettent pas le compte", async () => {
  const journal = [];
  const e = await env(journal, () => Response.json({ signale: "x" }, { status: 202 }));
  assert.equal((await dicter(e, "bien", { x: "y".repeat(17 * 1024) })).status, 413);
  const r = await dicter(e, "bien", { reference: "G8LR2DW8" }, { compte: "greg@agence.ch" });
  assert.equal(r.status, 202);
  assert.equal(r.headers.get("cache-control"), null);
  assert.equal(journal[0].compte, null);
});
