// L'outil qui refait la copie du catalogue des applications à bouton (outils/catalogue-applications.mjs) : ce qu'il garde,
// et la forme du fichier, que la recherche par nom relit (commun/recherche-applications.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { contenu, garder } from "./catalogue-applications.mjs";

test("seulement les applications dont la connexion est gérée, un nom court valable, triées, sans doublon", () => {
  const items = [
    { slug: "zoho", name: "Zoho", composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "bexio", name: " Bexio​ ", composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "cle_api", name: "Clé API", composio_managed_auth_schemes: [] },
    { slug: "sans_dire", name: "Sans dire" },
    { slug: "Mauvais Slug", name: "x", composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "../x", name: "x", composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "ancienne", name: "Ancienne", is_deprecated: true, composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "bexio", name: "Bexio", composio_managed_auth_schemes: ["OAUTH2"] },
    { slug: "sans_nom", composio_managed_auth_schemes: ["API_KEY"] },
  ];
  assert.deepEqual(garder(items), [["bexio", "Bexio"], ["sans_nom", "sans_nom"], ["zoho", "Zoho"]]);
});

test("le fichier : du JSON lisible, une application par ligne ; la copie livrée a la même forme", () => {
  const t = contenu([["bexio", "Bexio"], ["zoho", "Zoho"]], "2026-12-07");
  assert.deepEqual(JSON.parse(t), { mis_a_jour: "2026-12-07", applications: [["bexio", "Bexio"], ["zoho", "Zoho"]] });
  assert.equal(t.split("\n").filter((l) => l.startsWith('    ["')).length, 2);
  const livree = readFileSync(new URL("../commun/applications-bouton.json", import.meta.url), "utf8");
  const j = JSON.parse(livree);
  assert.equal(livree, contenu(j.applications, j.mis_a_jour));
});
