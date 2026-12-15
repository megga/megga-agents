// Toute écriture de `titulaires.statut` doit porter `MAJ_SANS_LE`, la constante qui tient `sans_le` dans la même
// requête (src/porte/paiement.ts). Cet essai lit le dépôt, donc il tourne sous Node et non dans workerd comme le reste.
//
// Ce qui l'a motivé : une troisième écriture de `statut` existait, dans l'échéance de pause de l'instance
// (src/titulaire/abonnement.ts), et ne touchait pas `sans_le`. Une course avec une résiliation laissait alors « pause »
// et une date ensemble, et le moteur d'effacement à venir aurait pris ce compte pour un compte à effacer. Une quatrième
// écriture qui oublierait la constante rouvrirait le même trou, sans bruit.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

function fichiers(dossier) {
  return readdirSync(dossier).flatMap((n) => {
    const c = join(dossier, n);
    return statSync(c).isDirectory() ? fichiers(c) : n.endsWith(".ts") ? [c] : [];
  });
}

test("toute écriture de `statut` tient `sans_le` dans la même requête", () => {
  const fautifs = [];
  let vues = 0;
  for (const f of fichiers(SRC)) {
    // La requête va de « UPDATE titulaires SET » à son « WHERE ». Pas de borne sur les guillemets : le SQL en contient
    // (`statut = 'pause'`), et s'arrêter au premier couperait la requête avant la constante.
    for (const m of readFileSync(f, "utf8").matchAll(/UPDATE titulaires SET[\s\S]{0,400}?WHERE/g)) {
      if (!/\bstatut\s*=/.test(m[0])) continue;
      vues += 1;
      if (!m[0].includes("MAJ_SANS_LE")) fautifs.push(`${f.slice(SRC.length)} : ${m[0].slice(0, 70)}`);
    }
  }
  // Les trois écritures connues : le paiement, l'accès offert par l'équipe, l'échéance de pause de l'instance.
  assert.ok(vues >= 3, `seulement ${vues} écriture(s) de statut trouvée(s) : la recherche ne voit plus le code`);
  assert.deepEqual(fautifs, [], "une écriture de `statut` ne tient pas `sans_le`");
});
