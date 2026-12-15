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
    // La requête va de « UPDATE ... SET » à la fin de la chaîne qui la porte (backtick ou guillemet), et non à son
    // « WHERE » : un WHERE de sous-requête couperait trop tôt, et une requête sans WHERE avalerait sa voisine. Le nom de
    // la table est accepté tel quel ou interpolé, et la casse est ignorée : c'est du SQL, pas du JavaScript. Les
    // apostrophes restent dedans, le SQL en contient (`statut = 'pause'`) ; ce sont le backtick et le guillemet
    // double qui ferment la chaîne, le dépôt n'écrivant pas de requête entre apostrophes.
    for (const m of readFileSync(f, "utf8").matchAll(/UPDATE\s+(?:OR\s+\w+\s+)?(?:titulaires|\$\{[^}]*\})\s+SET[^`"]*/gi)) {
      if (!/\bstatut\s*=/.test(m[0])) continue;
      vues += 1;
      if (!/MAJ_SANS_LE/.test(m[0])) fautifs.push(`${f.slice(SRC.length)} : ${m[0].replace(/\s+/g, " ").slice(0, 80)}`);
    }
  }
  // Les trois écritures connues : le paiement, l'accès offert par l'équipe, l'échéance de pause de l'instance.
  assert.ok(vues >= 3, `seulement ${vues} écriture(s) de statut trouvée(s) : la recherche ne voit plus le code`);
  assert.deepEqual(fautifs, [], "une écriture de `statut` ne tient pas `sans_le`");
});
