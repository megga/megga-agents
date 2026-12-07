// Aucune sortie nouvelle hors de `fetch` dans les Workers d'applications (sous-lot 26.4) : `cloudflare:sockets`,
// `net.connect(`, `tls.connect(`, l'import de `net` ou de `tls`, hors des occurrences relues (outils/sorties-directes.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONNUES, nouvelles } from "./sorties-directes.mjs";

test("les Workers d'applications n'ouvrent aucune socket nouvelle hors du filtre de sortie", () => {
  execFileSync("node", [join(dirname(fileURLToPath(import.meta.url)), "sorties-directes.mjs"), "--verifier"], { stdio: "inherit" });
});

test("une occurrence nouvelle, ou plus nombreuse, est signalée", () => {
  assert.deepEqual(nouvelles(CONNUES), []);
  assert.deepEqual(nouvelles({ "paquet-nouveau@1.0.0": { "cloudflare:sockets": 1 } }), ["paquet-nouveau@1.0.0 : cloudflare:sockets ×1"]);
  assert.deepEqual(nouvelles({ "@activepieces/piece-mailer-lite@0.10.4": { "import net": 2 } }), ["@activepieces/piece-mailer-lite@0.10.4 : import net ×2"]);
  assert.deepEqual(nouvelles({ "@activepieces/piece-mailer-lite@0.10.5": { "import net": 1 } }), ["@activepieces/piece-mailer-lite@0.10.5 : import net ×1"]);
});
