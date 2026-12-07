// Les avis de licence des Workers d'applications (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md).
//
// Chaque paquet qui entre dans le code d'un Worker d'applications garde son avis de licence, comme sa licence le demande
// (MIT, ISC, BSD, Apache-2.0) : la liste vient de ce que le bundler a vraiment pris (son métafichier), jamais d'une liste
// tenue à la main. Les intégrations d'Activepieces n'ont pas de fichier de licence dans leurs paquets : leur avis est celui
// du dépôt d'origine (applications/sources/LICENSE-activepieces), hors de packages/ee, que nous n'utilisons pas.
//
// Une intégration publiée est déjà assemblée (`dependencies: {}`) : les bibliothèques qu'elle recopie (axios, undici,
// xmlrpc, sax…) n'apparaissent pas dans le métafichier. Elles sont déclarées à la main, par paquet et par version exacte,
// dans applications/embarquees.json, avec leurs avis dans applications/sources/embarquees/. Un paquet d'intégration pris
// par une famille sans déclaration à sa version exacte fait échouer l'outil : une mise à jour se relit avant de passer.
//
//   node outils/licences-applications.mjs            écrit applications/LICENCES.md et applications/src/licences.ts
//   node outils/licences-applications.mjs --verifier échoue si l'un des deux n'est plus à jour, ou si une licence n'est pas permise

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAMILLES = ["a", "b"];
export const PERMISES = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD"]);

/** Les paquets pris par le bundler pour une famille. */
function paquets(famille) {
  const dossier = mkdtempSync(join(tmpdir(), "licences-"));
  try {
    execFileSync("npx", ["wrangler", "deploy", "--dry-run", "-c", `applications/${famille}.jsonc`, "--outdir", dossier, "--metafile", join(dossier, "meta.json")], { cwd: ICI, stdio: "ignore" });
    const meta = JSON.parse(readFileSync(join(dossier, "meta.json"), "utf8"));
    const l = new Set();
    for (const f of Object.keys(meta.inputs)) {
      const x = f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      if (x) l.add(x[1]);
      else if (/(^|\/)sources\/notion\//.test(f)) l.add("@activepieces/piece-notion (sources)");
    }
    return l;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const ACTIVEPIECES = readFileSync(join(ICI, "applications/sources/LICENSE-activepieces"), "utf8");

const paquetJson = (nom) => JSON.parse(readFileSync(join(ICI, "node_modules", nom, "package.json"), "utf8"));

function avis(nom) {
  if (nom.startsWith("@activepieces/")) {
    const version = nom.includes("(sources)") ? JSON.parse(readFileSync(join(ICI, "applications/sources/notion/package.json"), "utf8")).version : paquetJson(nom).version;
    return { nom, version, licence: "MIT", texte: ACTIVEPIECES };
  }
  const dir = join(ICI, "node_modules", nom);
  const pj = paquetJson(nom);
  const licence = typeof pj.license === "string" ? pj.license : pj.license?.type ?? "";
  const fichier = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\..*)?$/i.test(f));
  const texte = fichier ? readFileSync(join(dir, fichier), "utf8") : `${licence} (${pj.author?.name ?? pj.author ?? "voir le paquet"})`;
  return { nom, version: pj.version, licence, texte };
}

/** Un paquet d'intégration publié, déjà assemblé : ses bibliothèques ne se voient pas dans le métafichier. */
const assemble = (nom) => nom.startsWith("@activepieces/piece-") && !nom.includes("(sources)") && Object.keys(paquetJson(nom).dependencies ?? {}).length === 0;

/**
 * Les bibliothèques recopiées dans les paquets assemblés, d'après la déclaration (applications/embarquees.json). `pris` :
 * les paquets assemblés que prennent les familles, « nom@version ». Lève une erreur pour un paquet sans déclaration à sa
 * version exacte, une déclaration qui ne sert plus, une bibliothèque inconnue ou une licence hors de la liste permise.
 */
export function embarquees(pris, declaration) {
  const manquants = pris.filter((p) => !Object.hasOwn(declaration.paquets, p));
  if (manquants.length) throw new Error(`bibliothèques recopiées à déclarer dans applications/embarquees.json (paquet nouveau ou changé de version) : ${manquants.join(", ")}`);
  const inutiles = Object.keys(declaration.paquets).filter((p) => !pris.includes(p));
  if (inutiles.length) throw new Error(`déclarations sans paquet pris dans applications/embarquees.json : ${inutiles.join(", ")}`);
  const parBibliotheque = new Map();
  for (const p of pris)
    for (const b of declaration.paquets[p]) {
      if (!Object.hasOwn(declaration.bibliotheques, b)) throw new Error(`bibliothèque sans avis dans applications/embarquees.json : ${b}`);
      parBibliotheque.set(b, [...(parBibliotheque.get(b) ?? []), p.replace(/@[^@]+$/, "")]);
    }
  const l = [...parBibliotheque].sort(([a], [b]) => (a < b ? -1 : 1)).map(([nom, dans]) => ({ nom, ...declaration.bibliotheques[nom], dans }));
  const refusees = l.filter((x) => !PERMISES.has(x.licence));
  if (refusees.length) throw new Error(`licence non permise : ${refusees.map((x) => `${x.nom} (${x.licence})`).join(", ")}`);
  return l;
}

function produire() {
  const noms = new Set();
  for (const f of FAMILLES) for (const p of paquets(f)) noms.add(p);
  const l = [...noms].sort().map(avis);
  const refusees = l.filter((x) => !PERMISES.has(x.licence));
  const declaration = JSON.parse(readFileSync(join(ICI, "applications/embarquees.json"), "utf8"));
  const pris = [...noms].filter(assemble).map((n) => `${n}@${paquetJson(n).version}`);
  const e = embarquees(pris, declaration).map((x) => ({ ...x, texte: readFileSync(join(ICI, "applications/sources/embarquees", x.avis), "utf8") }));
  const md = [
    "# Avis de licence des Workers d'applications",
    "",
    "Écrit par `outils/licences-applications.mjs`, à partir de ce que le bundler prend vraiment. Ne pas modifier à la main.",
    "",
    "| Paquet | Version | Licence |",
    "|---|---|---|",
    ...l.map((x) => `| ${x.nom} | ${x.version} | ${x.licence} |`),
    "",
    "Recopiées dans les intégrations publiées (déclarées dans `applications/embarquees.json`) :",
    "",
    "| Bibliothèque | Version | Licence | Dans |",
    "|---|---|---|---|",
    ...e.map((x) => `| ${x.nom} | ${x.version} | ${x.licence} | ${x.dans.map((d) => d.replace("@activepieces/", "")).join(", ")} |`),
    "",
    ...l.flatMap((x) => [`## ${x.nom} ${x.version}`, "", "```", x.texte.trim(), "```", ""]),
    ...e.flatMap((x) => [`## ${x.nom} ${x.version}`, "", "```", x.texte.trim(), "```", ""]),
  ].join("\n");
  const ts = [
    "// Écrit par outils/licences-applications.mjs : les avis de licence de tout ce que porte un Worker d'applications, gardés",
    "// dans son code comme leurs licences le demandent. Ne pas modifier à la main.",
    "",
    `export const LICENCES = ${JSON.stringify([...l.map((x) => `${x.nom} ${x.version} (${x.licence})\n\n${x.texte.trim()}`), ...e.map((x) => `${x.nom} ${x.version} (${x.licence}), dans ${x.dans.join(", ")}\n\n${x.texte.trim()}`)].join("\n\n----------\n\n"))};`,
    "",
  ].join("\n");
  return { md, ts, refusees };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let r;
  try {
    r = produire();
  } catch (x) {
    console.error(x.message);
    process.exit(1);
  }
  const { md, ts, refusees } = r;
  if (refusees.length) {
    console.error(`licence non permise : ${refusees.map((x) => `${x.nom} (${x.licence || "inconnue"})`).join(", ")}`);
    process.exit(1);
  }
  const FICHIERS = { "applications/LICENCES.md": md, "applications/src/licences.ts": ts };
  if (process.argv.includes("--verifier")) {
    const vieux = Object.entries(FICHIERS).filter(([f, t]) => !existsSync(join(ICI, f)) || readFileSync(join(ICI, f), "utf8") !== t);
    if (vieux.length) {
      console.error(`à refaire (node outils/licences-applications.mjs) : ${vieux.map(([f]) => f).join(", ")}`);
      process.exit(1);
    }
  } else for (const [f, t] of Object.entries(FICHIERS)) writeFileSync(join(ICI, f), t);
}
