// Aucune sortie nouvelle hors de `fetch` dans les Workers d'applications (sous-lot 26.4) : `cloudflare:sockets`,
// `net.connect(`, `tls.connect(`, `new WebSocket(`, `new EventSource(`, l'import de `net` ou de `tls`, hors des occurrences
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

test("un WebSocket ou un EventSource ouvert en direct est compté, nommé seul ou par un objet ; aucun n'est connu", () => {
  const compte = (nom, texte) => (texte.match(MOTIFS[nom]) ?? []).length;
  assert.equal(compte("new WebSocket(", 'const s = new WebSocket("wss://ailleurs.example"); new globalThis.WebSocket(u); new e . WebSocket(u)'), 3);
  assert.equal(compte("new EventSource(", "new EventSource(u); new self.EventSource (u)"), 2);
  // Un nom qui finit pareil, ou sans « new », n'en est pas un.
  assert.equal(compte("new WebSocket(", "new WebSocketServer(o); WebSocket(u); new MonWebSocket(u)"), 0);
  assert.equal(compte("new EventSource(", "new EventSourcePolyfill(u); EventSource.CLOSED"), 0);
  for (const m of Object.values(CONNUES)) {
    assert.equal(m["new WebSocket("], undefined);
    assert.equal(m["new EventSource("], undefined);
  }
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { "new WebSocket(": 1, "new EventSource(": 1 } }), ["paquet-nouveau@1.0.0 : new WebSocket( ×1", "paquet-nouveau@1.0.0 : new EventSource( ×1"]);
});
