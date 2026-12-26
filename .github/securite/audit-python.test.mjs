// Les essais du filtre de l'audit Python (audit-python.mjs), joués par le job « filtre de l'audit » de securite.yml.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { avisPython, jugerPython, nonAudites } from "./audit-python.mjs";

const GHSA = "GHSA-rr9w-vmjp-9cg9";
const faille = (id = "CVE-2026-137940", aliases = [GHSA], fix_versions = []) => ({ id, aliases, fix_versions, description: "" });
const rapport = (...vulns) => ({ dependencies: [{ name: "pillow", version: "13.0.0", vulns }, { name: "httpx", version: "0.28.1", vulns: [] }], fixes: [] });
const exception = { avis: GHSA, paquet: "pillow", raison: "une raison", pose: "2026-12-22", echeance: "2027-01-15" };

test("l'avis de Pillow passe sous son exception, jusqu'au 15 janvier compris", () => {
  assert.deepEqual(jugerPython(rapport(faille()), [exception], "2026-12-22").problemes, []);
  assert.deepEqual(jugerPython(rapport(faille()), [exception], "2027-01-15").problemes, []);
  assert.match(jugerPython(rapport(faille()), [exception], "2027-01-16").problemes[0], /exception échue le 2027-01-15/);
});

test("sans exception, ou pour une autre faille du même paquet, l'audit échoue", () => {
  assert.match(jugerPython(rapport(faille()), [], "2026-12-22").problemes[0], /^faille hors liste : GHSA-rr9w-vmjp-9cg9 pillow/);
  const { problemes } = jugerPython(rapport(faille(), faille("PYSEC-2026-1", [], ["13.0.1"])), [exception], "2026-12-22");
  assert.equal(problemes.length, 1);
  assert.match(problemes[0], /hors liste : PYSEC-2026-1 pillow \(13\.0\.0, corrigé en 13\.0\.1\)/);
});

test("Pillow corrigé, l'exception devenue inutile fait échouer", () => {
  assert.match(jugerPython(rapport(), [exception], "2026-12-22").problemes[0], /exception inutile, à retirer/);
});

test("un avis rendu sous son GHSA ou sous son CVE est le même", () => {
  assert.deepEqual(avisPython(rapport(faille(), faille(GHSA, ["CVE-2026-137940"]))).map((a) => a.avis), [GHSA]);
});

test("un paquet du gel absent du rapport, ou sauté, se voit", () => {
  const r = rapport();
  assert.deepEqual(nonAudites(r, "pillow==13.0.0\nhttpx==0.28.1\n"), []);
  r.dependencies.push({ name: "autre", skip_reason: "introuvable" });
  assert.deepEqual(nonAudites(r, "Pillow==13.0.0\nautre==1\npypdf==7.2.0\nx @ file:///y\n"), ["autre", "pypdf", "x"]);
});

test("sans rapport lisible, la sortie est 2", () => {
  const p = spawnSync(process.execPath, [fileURLToPath(new URL("./audit-python.mjs", import.meta.url)), "/nulle/part.json", "/nulle/part.txt"]);
  assert.equal(p.status, 2);
});
