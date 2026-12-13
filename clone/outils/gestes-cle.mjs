// La garde hors réseau des correspondances des applications à clé (lot N1 du plan 29) : chaque correspondance de la table des
// gestes (atelier/gabarits/catalogue/_gestes.json) pour une application faite par un paquet d'intégration est relue contre
// le paquet installé, tel que le Worker d'applications l'offre au modèle (applications/src/moteur.ts, outils).
//
// Une fonction pure (verifierGestesCle) fait le contrôle sur ce que le chargeur a lu ; le chargeur (chargerApplications) tire
// la liste des applications des familles (applications/familles/*.ts) et charge les paquets réels. Rien n'y est figé : une
// application de la table sans paquet (une intégration de nos sources, une application d'essai) n'est pas lue ici.
//
// La garde des correspondances du fournisseur de connexions (garde-gestes.mjs) se lance sans installer les paquets : elle
// n'importe rien d'ici.
//
//   node outils/gestes-cle.mjs     relit la table livrée ; code 1 au premier problème

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cheminsDe, extraireCellules, lireApplications } from "./garde-gestes.mjs";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");
const RACINE = join(ICI, "..");
const require = createRequire(join(ICI, "package.json"));

/** Une version épinglée : des chiffres et des points, sans « ^ », « ~ » ni intervalle. */
const EXACTE = /^\d+\.\d+\.\d+$/;
const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const premier = (chemin) => chemin.split(".")[0];

/**
 * Les applications d'une famille faites par un paquet publié, lues dans son texte : le nom court, le paquet et son export.
 * Une intégration de nos sources (« ../sources/… ») n'en est pas.
 */
export function applicationsDeFamille(texte) {
  const l = [];
  for (const m of texte.matchAll(/\n {2}([a-z0-9_]+): async \(\) =>[^\n]*?\(await import\("(@activepieces\/piece-[a-z0-9-]+)"\)\)\.([A-Za-z0-9_]+)\)/g))
    l.push({ application: m[1], paquet: m[2], export: m[3] });
  return l;
}

/**
 * Les problèmes des correspondances d'applications à clé faites par un paquet. `applications` : par nom court, la version
 * déclarée dans package.json, la version installée, les actions offertes au modèle (leurs noms) et les champs de chaque
 * action ({ type, required, options }). `cellules` : celles des fichiers des applications (extraireCellules).
 *
 * Pour chaque correspondance : l'action existe et est offerte ; le premier nom de chaque chemin posé est un champ de l'action ;
 * chaque champ requis de l'action est posé ; une constante d'une liste à choix vaut une de ses options. Une correspondance
 * qui porte une version est celle du fournisseur de connexions : laissée. Pour chaque application lue : sa version installée
 * égale la version exacte déclarée.
 */
export function verifierGestesCle(table, applications, cellules = {}) {
  const problemes = [];
  const lues = new Map();
  for (const [app, a] of Object.entries(applications)) {
    if (typeof a.declaree !== "string" || !EXACTE.test(a.declaree)) problemes.push(`${app} : version déclarée non épinglée (${a.declaree ?? "absente"})`);
    else if (a.installee !== a.declaree) problemes.push(`${app} : version installée ${a.installee ?? "absente"}, déclarée ${a.declaree}`);
  }
  for (const [nom, g] of Object.entries(objet(table?.gestes) ? table.gestes : {})) {
    for (const [app, c] of Object.entries(objet(g?.applications) ? g.applications : {})) {
      // Une correspondance qui porte sa version est celle du fournisseur de connexions (Stripe est sur les deux voies) : relue
      // par garde-gestes.mjs.
      const a = Object.hasOwn(applications, app) && c?.version === undefined ? applications[app] : undefined;
      if (!a) continue;
      lues.set(app, (lues.get(app) ?? 0) + 1);
      const ici = `${nom}, ${app}`;
      if (!a.offertes.includes(c.outil)) {
        problemes.push(`${ici} : action ${c.outil} absente ou non offerte au modèle`);
        continue;
      }
      const props = a.props[c.outil] ?? {};
      const chemins = cheminsDe(c, cellules[app]);
      const poses = new Set(chemins.map((x) => premier(x.chemin)));
      for (const x of chemins) if (!Object.hasOwn(props, premier(x.chemin))) problemes.push(`${ici} : champ inconnu de l'action : ${premier(x.chemin)} (${x.source})`);
      for (const [k, p] of Object.entries(props)) if (p.required && !poses.has(k)) problemes.push(`${ici} : champ requis non posé : ${k}`);
      for (const [ch, v] of Object.entries(objet(c.constantes) ? c.constantes : {})) {
        const k = premier(ch);
        const p = Object.hasOwn(props, k) ? props[k] : undefined;
        const multiple = p?.type === "STATIC_MULTI_SELECT_DROPDOWN" && /^[a-zA-Z0-9_]+\.\d+$/.test(ch);
        if (!p || !(p.type === "STATIC_DROPDOWN" ? ch === k : multiple)) continue;
        const options = (p.options ?? []).map((o) => o?.value);
        if (!options.includes(v)) problemes.push(`${ici} : constante ${ch} hors des options (${JSON.stringify(v)})`);
      }
    }
  }
  return { problemes, lues: Object.fromEntries([...lues].sort()) };
}

/** Les familles du Worker d'applications, lues dans leurs fichiers. */
function familles() {
  return ["a", "b"].flatMap((f) => applicationsDeFamille(readFileSync(join(ICI, "applications/familles", `${f}.ts`), "utf8")));
}

/** Le moteur des Workers d'applications et la liste des applications, construits pour Node (un seul fichier, effacé après). */
async function moteur() {
  const { build } = await import("esbuild");
  const dossier = mkdtempSync(join(tmpdir(), "gestes-cle-"));
  try {
    const sortie = join(dossier, "moteur.mjs");
    await build({
      stdin: { contents: 'export { outils } from "./applications/src/moteur"; export { applicationCle } from "./commun/applications";', resolveDir: ICI, loader: "ts" },
      bundle: true,
      platform: "node",
      format: "esm",
      outfile: sortie,
      logLevel: "silent",
    });
    return await import(pathToFileURL(sortie).href);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Les applications à clé faites par un paquet, lues dans les paquets installés, comme verifierGestesCle les attend. */
export async function chargerApplications() {
  const { outils, applicationCle } = await moteur();
  const declarees = JSON.parse(readFileSync(join(ICI, "package.json"), "utf8")).dependencies ?? {};
  const l = {};
  for (const f of familles()) {
    const a = applicationCle(f.application);
    if (!a) throw new Error(`${f.application} : application inconnue de commun/applications.ts`);
    const i = require(f.paquet)[f.export];
    if (!i || typeof i.actions !== "function") throw new Error(`${f.application} : export ${f.export} illisible dans ${f.paquet}`);
    const props = {};
    for (const x of Object.values(i.actions())) {
      // Comme le Worker les offre : sans les champs exclus de l'application (champsExclus, applications/src/moteur.ts).
      const exclus = a.champsExclus && Object.hasOwn(a.champsExclus, x.name) ? a.champsExclus[x.name] : [];
      props[x.name] = Object.fromEntries(Object.entries(x.props ?? {}).filter(([k]) => !exclus.includes(k)).map(([k, p]) => [k, { type: p.type, required: p.required === true, options: p.options?.options ?? [] }]));
    }
    l[f.application] = {
      paquet: f.paquet,
      declaree: declarees[f.paquet],
      installee: require(`${f.paquet}/package.json`).version,
      offertes: outils(i, a).map((o) => o.nom),
      props,
    };
  }
  return l;
}

/** La table livrée et les cellules des fichiers des applications (atelier/gabarits/catalogue/_applications). */
export function tableLivree() {
  return {
    table: JSON.parse(readFileSync(join(RACINE, "atelier/gabarits/catalogue/_gestes.json"), "utf8")),
    cellules: extraireCellules(lireApplications()),
  };
}

async function principal() {
  const { table, cellules } = tableLivree();
  const r = verifierGestesCle(table, await chargerApplications(), cellules);
  for (const p of r.problemes) console.log(`  bloquant : ${p}`);
  console.log(`Lues contre leur paquet : ${Object.entries(r.lues).map(([a, n]) => `${a} (${n})`).join(", ")}. ${r.problemes.length} problème(s).`);
  process.exit(r.problemes.length ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`)
  principal().catch((e) => {
    console.error(e.message);
    process.exit(2);
  });
