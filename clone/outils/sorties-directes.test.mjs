// Aucune sortie nouvelle hors de `fetch` dans les Workers d'applications (sous-lot 26.4) : `cloudflare:sockets`,
// `net.connect(`, `tls.connect(`, le nom `WebSocket` ou `EventSource`, l'import de `net` ou de `tls`, hors des occurrences
// relues (outils/sorties-directes.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONNUES, MOTIFS, nouvelles } from "./sorties-directes.mjs";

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
  // Connus : seulement les trois paquets qui recopient undici, le même nombre chacun.
  const avec = Object.entries(CONNUES).filter(([, m]) => m.WebSocket !== undefined || m.EventSource !== undefined);
  assert.equal(avec.length, 3);
  for (const [, m] of avec) assert.deepEqual([m.WebSocket, m.EventSource], [28, 10]);
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { WebSocket: 1, EventSource: 1 } }), ["paquet-nouveau@1.0.0 : WebSocket ×1", "paquet-nouveau@1.0.0 : EventSource ×1"]);
  const [copie] = avec[0];
  assert.deepEqual(nouvelles({ [copie]: { WebSocket: 29 } }), [`${copie} : WebSocket ×29`]);
});
