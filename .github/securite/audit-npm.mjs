#!/usr/bin/env node
// L'audit des dépendances npm d'un paquet (securite.yml, dependances-npm) : `npm audit --json` lu avec la liste des
// exceptions (exceptions-audit.json, à côté). Une exception porte sur un avis d'un paquet, jamais sur le paquet entier.
//   node .github/securite/audit-npm.mjs <paquet>      (depuis la racine du dépôt ; le verrou seul est lu, sans npm ci)
// Sortie 1 si :
// - une faille haute ou critique vient d'un avis qui n'est pas dans la liste ;
// - une exception est échue (l'échéance est le dernier jour où elle vaut) ;
// - une exception ne sert plus (son avis n'est plus parmi les failles hautes ou critiques du paquet) : la retirer ;
// - une exception est mal écrite.
// Sortie 2 : l'audit n'a pas pu être lu (registre muet, réponse illisible).

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FICHIER_EXCEPTIONS = new URL("./exceptions-audit.json", import.meta.url);
const GRAVES = new Set(["high", "critical"]);
const AVIS = /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

const estUnJour = (j) => typeof j === "string" && JOUR.test(j) && !Number.isNaN(Date.parse(`${j}T00:00:00Z`));

// Les avis hauts ou critiques d'un rapport de `npm audit --json`, une fois chacun : la clé est « avis paquet ».
// Dans le rapport, `via` porte soit un avis (un objet), soit le nom d'un paquet qui transmet la faille (une chaîne).
export function avisGraves(rapport) {
  const avis = new Map();
  for (const faille of Object.values(rapport.vulnerabilities ?? {})) {
    for (const via of faille.via ?? []) {
      if (typeof via !== "object" || !GRAVES.has(via.severity)) continue;
      const id = String(via.url ?? "").split("/").pop() || `sans identifiant (${via.source})`;
      avis.set(`${id} ${via.name}`, { avis: id, paquet: via.name, gravite: via.severity, titre: via.title ?? "" });
    }
  }
  return [...avis.values()];
}

// Les problèmes d'un paquet : une liste vide, et le job passe. `aujourdhui` est un jour AAAA-MM-JJ.
export function juger(rapport, exceptions, aujourdhui) {
  return jugerAvis(avisGraves(rapport), exceptions, aujourdhui, "les failles hautes ou critiques");
}

// La même règle sur une liste d'avis déjà lue (l'audit Python s'en sert aussi, audit-python.mjs). `parmi` : ce que la liste porte.
export function jugerAvis(graves, exceptions, aujourdhui, parmi) {
  const problemes = [];
  const valables = new Set();
  const vues = new Set();
  for (const e of exceptions) {
    const cle = `${e?.avis} ${e?.paquet}`;
    if (!AVIS.test(e?.avis ?? "") || typeof e?.paquet !== "string" || !e.paquet || typeof e?.raison !== "string" || !e.raison.trim() || !estUnJour(e?.pose) || !estUnJour(e?.echeance) || e.echeance < e.pose) {
      problemes.push(`exception mal écrite (avis, paquet, raison, pose et echeance en AAAA-MM-JJ) : ${JSON.stringify(e)}`);
      continue;
    }
    if (vues.has(cle)) {
      problemes.push(`exception en double : ${cle}`);
      continue;
    }
    vues.add(cle);
    if (!graves.some((a) => a.avis === e.avis && a.paquet === e.paquet)) {
      problemes.push(`exception inutile, à retirer : ${cle} n'est plus parmi ${parmi}`);
      continue;
    }
    if (e.echeance < aujourdhui) {
      problemes.push(`exception échue le ${e.echeance} : ${cle}`);
      continue;
    }
    valables.add(cle);
  }
  for (const a of graves) {
    if (!vues.has(`${a.avis} ${a.paquet}`)) problemes.push(`faille${{ critical: " critique", high: " haute" }[a.gravite] ?? ""} hors liste : ${a.avis} ${a.paquet} (${a.titre})`);
  }
  return { problemes, graves, valables: valables.size };
}

// Les exceptions d'un paquet, lues dans le fichier : un paquet sans entrée n'en a aucune.
export function exceptionsDe(paquet, fichier = FICHIER_EXCEPTIONS) {
  const tout = JSON.parse(readFileSync(fichier, "utf8"));
  const liste = tout[paquet] ?? [];
  if (!Array.isArray(liste)) throw new Error(`exceptions-audit.json : « ${paquet} » n'est pas une liste`);
  return liste;
}

function lancer(paquet) {
  if (!paquet) {
    console.error("usage : node .github/securite/audit-npm.mjs <paquet>");
    return 2;
  }
  // npm audit sort en 1 dès qu'il trouve une faille : seul son JSON compte ici.
  const p = spawnSync("npm", ["audit", "--json"], { cwd: paquet, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  let rapport;
  try {
    rapport = JSON.parse(p.stdout);
  } catch {
    rapport = null;
  }
  if (!rapport || rapport.error || typeof rapport.vulnerabilities !== "object" || !rapport.metadata?.vulnerabilities) {
    console.error(`${paquet} : l'audit n'a pas pu être lu.`, rapport?.error?.summary ?? p.stderr?.slice(0, 500) ?? "");
    return 2;
  }
  const c = rapport.metadata.vulnerabilities;
  console.log(`${paquet} : ${c.total} faille(s) ; ${c.critical} critique(s), ${c.high} haute(s), ${c.moderate} modérée(s), ${c.low} basse(s).`);
  const { problemes, graves, valables } = juger(rapport, exceptionsDe(paquet), new Date().toISOString().slice(0, 10));
  console.log(`${graves.length} avis haut(s) ou critique(s), ${valables} sous exception valable.`);
  for (const probleme of problemes) console.log(`::error::${paquet} : ${probleme}`);
  return problemes.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(lancer(process.argv[2]));
