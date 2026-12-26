#!/usr/bin/env node
// L'audit des dépendances Python (securite.yml, dependances-python) : le rapport JSON de pip-audit lu avec la liste des
// exceptions (« python » dans exceptions-audit.json), sous la même règle que npm (audit-npm.mjs, jugerAvis). pip-audit ne donne
// pas de gravité : toute faille connue compte.
//   node .github/securite/audit-python.mjs <rapport.json> <gel.txt>
// Sortie 1 : une faille hors liste, une exception échue, inutile ou mal écrite. Sortie 2 : le rapport manque, ne se lit pas,
// ou ne couvre pas tous les paquets du gel.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exceptionsDe, jugerAvis } from "./audit-npm.mjs";

const nomDe = (n) => String(n).toLowerCase().replace(/[-_.]+/g, "-");

// Les paquets du gel (`uv pip freeze`) que le rapport n'a pas audités : absents, ou sautés par pip-audit.
export function nonAudites(rapport, gel) {
  const audites = new Set(rapport.dependencies.filter((d) => Array.isArray(d.vulns)).map((d) => nomDe(d.name)));
  const voulus = gel.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => nomDe(l.split(/[=@\s]/)[0]));
  return voulus.filter((n) => !audites.has(n));
}

// Les avis du rapport, une fois chacun, sous leur identifiant GHSA quand ils en ont un.
export function avisPython(rapport) {
  const avis = new Map();
  for (const d of rapport.dependencies) {
    for (const v of d.vulns ?? []) {
      const id = [v.id, ...(v.aliases ?? [])].find((i) => /^GHSA-/.test(i)) ?? v.id;
      const correctif = v.fix_versions?.length ? `corrigé en ${v.fix_versions.join(", ")}` : "sans correctif publié";
      avis.set(`${id} ${d.name}`, { avis: id, paquet: d.name, titre: `${d.version}, ${correctif}` });
    }
  }
  return [...avis.values()];
}

export const jugerPython = (rapport, exceptions, aujourdhui) =>
  jugerAvis(avisPython(rapport), exceptions, aujourdhui, "les failles connues");

function lancer(fichier, gel) {
  let rapport, manquent;
  try {
    rapport = JSON.parse(readFileSync(fichier, "utf8"));
    if (!Array.isArray(rapport.dependencies) || !rapport.dependencies.length) throw new Error("aucun paquet audité");
    manquent = nonAudites(rapport, readFileSync(gel, "utf8"));
  } catch (e) {
    console.error(`python : l'audit n'a pas pu être lu. ${e.message}`);
    return 2;
  }
  if (manquent.length) {
    console.error(`::error::python : paquets non audités : ${manquent.join(", ")}`);
    return 2;
  }
  const { problemes, graves, valables } = jugerPython(rapport, exceptionsDe("python"), new Date().toISOString().slice(0, 10));
  console.log(`python : ${rapport.dependencies.length} paquets, ${graves.length} avis, ${valables} sous exception valable.`);
  for (const probleme of problemes) console.log(`::error::python : ${probleme}`);
  return problemes.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(lancer(process.argv[2], process.argv[3]));
