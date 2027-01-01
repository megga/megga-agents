// L'entrée des entreprises du relais n'est reliée que par leur Worker (plan 26.E, E3). Une liaison se déclare chez l'appelant et rien,
// dans le relais, ne liste qui l'appelle : cet essai lit donc toutes les configurations du dépôt, trouvées par git.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { MARQUE_ENTREPRISES } from "../commun/relais.ts";

const RACINE = new URL("../../", import.meta.url).pathname;
const PERMISE = "clone/entreprises/wrangler.jsonc";
const ENTREE = "RelaisEntreprises";

/** Les fichiers du dépôt, ceux qui ne sont pas encore suivis compris : une configuration, ou un script qui en bâtit une. */
const fichiers = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: RACINE, encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter((f) => /\.(jsonc?|toml|ya?ml|sh)$/.test(f));
const lire = (f) => {
  try {
    return readFileSync(join(RACINE, f), "utf8");
  } catch {
    return ""; // Suivi par git, mais effacé du dossier.
  }
};
const enObjet = (f, texte) => ts.parseConfigFileTextToJson(f, texte).config;

/** Le nom cherché dans le texte, puis dans les valeurs lues : un échappement JSON l'écrirait autrement. */
export function nomme(f, texte) {
  if (texte.includes(ENTREE)) return true;
  return /\.jsonc?$/.test(f) && /\\u00/i.test(texte) && (JSON.stringify(enObjet(f, texte)) ?? "").includes(ENTREE);
}

test("les configurations de Worker du dépôt sont bien trouvées", () => {
  const workers = fichiers.filter((f) => /\.(jsonc|toml)$/.test(f) && /"?compatibility_date"?\s*[:=]/.test(lire(f)));
  for (const dossier of ["banc/", "clone/applications/", "clone/e2e/", "clone/passerelle/", "clone/relais/", "clone/entreprises/", "console/hebergement/", "porte/", "site/"]) assert.ok(workers.some((f) => f.startsWith(dossier)), `aucune configuration trouvée dans ${dossier}`);
  assert.ok(workers.includes("clone/wrangler.jsonc"));
  // Aucune configuration de wrangler n'échappe au filtre par sa forme.
  for (const f of fichiers.filter((x) => /^wrangler\./.test(basename(x)))) assert.ok(workers.includes(f), f);
});

test("seul le Worker des entreprises nomme l'entrée, une fois, avec sa marque", () => {
  assert.deepEqual(fichiers.filter((f) => nomme(f, lire(f))), [PERMISE]);
  const { services, env } = enObjet(PERMISE, lire(PERMISE));
  assert.deepEqual(services.filter((s) => s.service === "megga-clone-relais"), [{ binding: "RELAIS", service: "megga-clone-relais", entrypoint: ENTREE, props: { appelant: MARQUE_ENTREPRISES } }]);
  assert.equal(env, undefined, "un environnement de plus aurait ses propres liaisons");
});

test("une autre configuration qui la nommerait est vue, même par un échappement", () => {
  const liaison = (e) => `{ "services": [{ "binding": "R", "service": "megga-clone-relais", "entrypoint": "${e}" }] } // fin`;
  assert.ok(nomme("x.jsonc", liaison("RelaisEntreprises")));
  assert.ok(nomme("x.jsonc", liaison("Relais\\u0045ntreprises")));
  assert.ok(!nomme("x.jsonc", liaison("Relais")));
});
