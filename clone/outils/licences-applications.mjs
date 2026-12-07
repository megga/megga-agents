// Les avis de licence des Workers d'applications (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md).
//
// Chaque paquet qui entre dans le code d'un Worker d'applications garde son avis de licence, comme sa licence le demande
// (MIT, ISC, BSD, Apache-2.0) : la liste vient de ce que le bundler a vraiment pris (son métafichier), jamais d'une liste
// tenue à la main. Les intégrations d'Activepieces n'ont pas de fichier de licence dans leurs paquets : leur avis est celui
// du dépôt d'origine (applications/sources/LICENSE-activepieces), hors de packages/ee, que nous n'utilisons pas.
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
const PERMISES = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD"]);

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

function avis(nom) {
  if (nom.startsWith("@activepieces/")) {
    const version = nom.includes("(sources)") ? JSON.parse(readFileSync(join(ICI, "applications/sources/notion/package.json"), "utf8")).version : JSON.parse(readFileSync(join(ICI, "node_modules", nom, "package.json"), "utf8")).version;
    return { nom, version, licence: "MIT", texte: ACTIVEPIECES };
  }
  const dir = join(ICI, "node_modules", nom);
  const pj = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const licence = typeof pj.license === "string" ? pj.license : pj.license?.type ?? "";
  const fichier = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\..*)?$/i.test(f));
  const texte = fichier ? readFileSync(join(dir, fichier), "utf8") : `${licence} (${pj.author?.name ?? pj.author ?? "voir le paquet"})`;
  return { nom, version: pj.version, licence, texte };
}

function produire() {
  const noms = new Set();
  for (const f of FAMILLES) for (const p of paquets(f)) noms.add(p);
  const l = [...noms].sort().map(avis);
  const refusees = l.filter((x) => !PERMISES.has(x.licence));
  const md = [
    "# Avis de licence des Workers d'applications",
    "",
    "Écrit par `outils/licences-applications.mjs`, à partir de ce que le bundler prend vraiment. Ne pas modifier à la main.",
    "",
    "| Paquet | Version | Licence |",
    "|---|---|---|",
    ...l.map((x) => `| ${x.nom} | ${x.version} | ${x.licence} |`),
    "",
    ...l.flatMap((x) => [`## ${x.nom} ${x.version}`, "", "```", x.texte.trim(), "```", ""]),
  ].join("\n");
  const ts = [
    "// Écrit par outils/licences-applications.mjs : les avis de licence de tout ce que porte un Worker d'applications, gardés",
    "// dans son code comme leurs licences le demandent. Ne pas modifier à la main.",
    "",
    `export const LICENCES = ${JSON.stringify(l.map((x) => `${x.nom} ${x.version} (${x.licence})\n\n${x.texte.trim()}`).join("\n\n----------\n\n"))};`,
    "",
  ].join("\n");
  return { md, ts, refusees };
}

const { md, ts, refusees } = produire();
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
