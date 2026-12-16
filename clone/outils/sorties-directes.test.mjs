// Aucune sortie nouvelle hors de `fetch` dans les Workers d'applications (sous-lot 26.4) : `cloudflare:sockets`,
// `net.connect(`, `tls.connect(`, le nom `WebSocket`, `EventSource` ou `getBuiltinModule`, l'import de `net`, de `tls` ou de
// `dns`, hors des occurrences relues (outils/sorties-directes.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compter, CONNUES, MOTIFS, nouvelles } from "./sorties-directes.mjs";

test("les Workers d'applications n'ouvrent aucune socket nouvelle hors du filtre de sortie", () => {
  execFileSync("node", [join(dirname(fileURLToPath(import.meta.url)), "sorties-directes.mjs"), "--verifier"], { stdio: "inherit" });
});

test("une occurrence nouvelle, ou plus nombreuse, est signalée", () => {
  assert.deepEqual(nouvelles(CONNUES), []);
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { "cloudflare:sockets": 1 } }), ["paquet-nouveau@1.0.0 : cloudflare:sockets ×1"]);
  assert.deepEqual(nouvelles({ "@activepieces/piece-mailer-lite@0.10.4": { "import net": 2 } }), ["@activepieces/piece-mailer-lite@0.10.4 : import net ×2"]);
  assert.deepEqual(nouvelles({ "@activepieces/piece-mailer-lite@0.10.5": { "import net": 1 } }), ["@activepieces/piece-mailer-lite@0.10.5 : import net ×1"]);
});

test("un WebSocket ou un EventSource est compté partout où son nom paraît ; seule la copie d'undici est connue", () => {
  const compte = (nom, texte) => (texte.match(MOTIFS[nom]) ?? []).length;
  assert.equal(compte("WebSocket", 'const s = new WebSocket("wss://ailleurs.example"); new globalThis.WebSocket(u); new e . WebSocket(u)'), 3);
  assert.equal(compte("EventSource", "new EventSource(u); new self.EventSource (u)"), 2);
  // Sans « new » en face du nom : par une chaîne, par Reflect.construct, par un alias réduit.
  assert.equal(compte("WebSocket", 'new globalThis["WebSocket"](u); Reflect.construct(WebSocket, [u]); var W=globalThis.WebSocket; new W(u)'), 3);
  assert.equal(compte("EventSource", "new self['EventSource'](u); Reflect.construct(EventSource,[u]); var E=self.EventSource; new E(u)"), 3);
  // Un nom qui ne fait que commencer ou finir pareil n'en est pas un.
  assert.equal(compte("WebSocket", "new WebSocketServer(o); new MonWebSocket(u)"), 0);
  assert.equal(compte("EventSource", "new EventSourcePolyfill(u); new MonEventSource(u)"), 0);
  // Connus : seulement les cinq paquets qui recopient undici (Freshservice depuis le lot A3, Formbricks depuis le lot A7),
  // le même nombre chacun.
  const avec = Object.entries(CONNUES).filter(([, m]) => m.WebSocket !== undefined || m.EventSource !== undefined);
  assert.equal(avec.length, 5);
  for (const [, m] of avec) assert.deepEqual([m.WebSocket, m.EventSource], [28, 10]);
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { WebSocket: 1, EventSource: 1 } }), ["paquet-nouveau@1.0.0 : WebSocket ×1", "paquet-nouveau@1.0.0 : EventSource ×1"]);
  const [copie] = avec[0];
  assert.deepEqual(nouvelles({ [copie]: { WebSocket: 29 } }), [`${copie} : WebSocket ×29`]);
});

test("l'import de net, tls ou dns est compté sous toutes ses formes, getBuiltinModule partout où il paraît (seconde relecture du 13.12.2026)", () => {
  const compte = (nom, texte) => (texte.match(MOTIFS[nom]) ?? []).length;
  // Statique, dynamique, par require (et le __require du bundler), entre guillemets simples, doubles ou graves.
  assert.equal(compte("import net", 'import("node:net"); import(\'net\'); import(`net`); require(`node:net`); require("net"); __require("node:net"); import * as n from "net"; import"node:net"'), 8);
  assert.equal(compte("import tls", 'await import("node:tls"); require(`node:tls`); require(\'tls\'); from"tls"'), 4);
  assert.equal(compte("import dns", 'import("node:dns"); require(`dns`); require("node:dns/promises"); from"dns"; import(\'dns/promises\')'), 5);
  // Un module qui ne fait que commencer pareil n'en est pas un.
  assert.equal(compte("import net", 'import("netlify"); require("network"); from "node:net2"'), 0);
  assert.equal(compte("import dns", 'require("dnsimple"); import("node:dns2")'), 0);
  // Un import dynamique de cloudflare:sockets porte son nom : compté.
  assert.equal(compte("cloudflare:sockets", 'await import("cloudflare:sockets"); import(`cloudflare:sockets`)'), 2);
  // getBuiltinModule rend net, tls ou dns sans import : compté par son nom, appelé, en chaîne ou par un alias réduit.
  assert.equal(compte("getBuiltinModule", 'process.getBuiltinModule("node:net"); var g=process.getBuiltinModule; g("tls"); globalThis.process["getBuiltinModule"]("dns")'), 3);
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { "import dns": 1, getBuiltinModule: 1 } }), ["paquet-nouveau@1.0.0 : import dns ×1", "paquet-nouveau@1.0.0 : getBuiltinModule ×1"]);
});

test("les occurrences d'un paquet sont la somme de ses fichiers", () => {
  const l = {};
  compter(l, "paquet@1.0.0", 'require("net")');
  compter(l, "paquet@1.0.0", 'require("node:net"); require("tls")');
  compter(l, "autre@2.0.0", 'require("dns")');
  assert.deepEqual(l, { "paquet@1.0.0": { "import net": 2, "import tls": 1 }, "autre@2.0.0": { "import dns": 1 } });
});
