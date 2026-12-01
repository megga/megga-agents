// L'outil de la migration (commande.ts, lot 6) en un seul fichier, pour l'image de la console (phase 6, lot 3 ;
// docs/base-cloudflare/phase-6-lot-3.md). La sortie autonome de Next ne porte ni les sources TypeScript, ni better-auth, ni
// kysely : l'outil les emporte ici, résolus comme sous le chargeur (scripts/chargeur.mjs) : « @/ » vers src/, la condition
// react-server (server-only vide). Seul pg reste dehors : sa classe Pool ne survit pas à l'empaquetage (mesuré le
// 30.11.2026 : « Class extends value #<Object> is not a constructor »), et la sortie autonome de Next le porte déjà, à la
// même version (node_modules/pg).
//
//   node migration/construire.mjs <fichier de sortie>
//
// Lancé par console/Dockerfile, à la construction ; l'amorce le lance pour le service « migration »
// (amorce/migration.mjs), comme le noyau lance python -m noyau.migration.
import { builtinModules } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const CONSOLE = join(dirname(fileURLToPath(import.meta.url)), "..");
const sortie = process.argv[2];
if (!sortie || process.argv.length !== 3) {
  console.error("usage : node migration/construire.mjs <fichier de sortie>");
  process.exit(2);
}

const debut = performance.now();
const paquet = await rolldown({
  input: join(CONSOLE, "migration", "commande.ts"),
  platform: "node",
  tsconfig: join(CONSOLE, "tsconfig.json"),
  resolve: { conditionNames: ["react-server", "node", "import", "module", "require", "default"] },
  external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`), "pg", "pg-native", "cloudflare:sockets"],
  transform: { target: "node24" },
  logLevel: "warn",
});
// Un module ES : require() reste possible pour le code CommonJS emporté.
const { output } = await paquet.write({
  file: resolve(sortie),
  format: "esm",
  codeSplitting: false,
  banner: "import { createRequire as __creerRequire } from \"node:module\"; const require = __creerRequire(import.meta.url);",
});
await paquet.close();
console.log(JSON.stringify({ evt: "outil_migration", fichier: resolve(sortie), octets: output.reduce((n, o) => n + (o.code?.length ?? 0), 0), ms: Math.round(performance.now() - debut) }));
