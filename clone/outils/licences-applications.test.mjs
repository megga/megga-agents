// Les avis de licence des Workers d'applications sont à jour, et aucune licence non permise n'y entre (sous-lot 26.4).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { embarquees } from "./licences-applications.mjs";

const ICI = dirname(fileURLToPath(import.meta.url));
const declaration = JSON.parse(readFileSync(join(ICI, "../applications/embarquees.json"), "utf8"));

test("les avis de licence des Workers d'applications sont à jour", () => {
  execFileSync("node", [join(ICI, "licences-applications.mjs"), "--verifier"], { stdio: "inherit" });
});

test("un paquet d'intégration qui change de version sans déclaration de ses bibliothèques recopiées : l'outil échoue", () => {
  const pris = Object.keys(declaration.paquets);
  assert.ok(embarquees(pris, declaration).length > 0);
  // Odoo passe en 0.3.6 sans mise à jour de applications/embarquees.json.
  const change = pris.map((p) => (p.startsWith("@activepieces/piece-odoo@") ? "@activepieces/piece-odoo@0.3.6" : p));
  assert.throws(() => embarquees(change, declaration), /à déclarer.*piece-odoo@0\.3\.6/);
  // Un paquet nouveau, une bibliothèque sans avis, une licence hors de la liste : refusés aussi.
  assert.throws(() => embarquees([...pris, "@activepieces/piece-nouvelle@1.0.0"], declaration), /à déclarer/);
  const sansAvis = { ...declaration, paquets: { ...declaration.paquets, [pris[0]]: [...declaration.paquets[pris[0]], "inconnue"] } };
  assert.throws(() => embarquees(pris, sansAvis), /sans avis/);
  const horsListe = { ...declaration, bibliotheques: { ...declaration.bibliotheques, sax: { ...declaration.bibliotheques.sax, licence: "BlueOak-1.0.0" } } };
  assert.throws(() => embarquees(pris, horsListe), /licence non permise : sax/);
});
