// Refait src/components/clone/icones-specialistes.ts : une icône 3D par spécialiste du catalogue (src/lib/clone-specialistes.json),
// nommée par son nom d'icône dans src/components/clone/specialistes/. Une icône absente du dossier n'est pas citée : la
// pastille garde alors le seul fond de sa catégorie. node scripts/icones-specialistes.mjs, depuis console/.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ici = join(dirname(fileURLToPath(import.meta.url)), "..");
const table = JSON.parse(readFileSync(join(ici, "src/lib/clone-specialistes.json"), "utf8"));
const icones = [...new Set(table.specialistes.map((s) => s.icone))].filter((n) => /^[a-z0-9-]+$/.test(n) && existsSync(join(ici, "src/components/clone/specialistes", `${n}.webp`)));

const lignes = [
  "// Généré par scripts/icones-specialistes.mjs : ne pas modifier à la main.",
  "// Les icônes 3D des spécialistes, par nom d'icône ; chargées avec la fenêtre « Nouvel agent » seulement.",
  "",
  ...icones.map((n, i) => `import i${i} from "./specialistes/${n}.webp";`),
  "",
  "export const ICONES_SPECIALISTES: Record<string, string> = {",
  ...icones.map((n, i) => `  "${n}": i${i}.src,`),
  "};",
  "",
];
writeFileSync(join(ici, "src/components/clone/icones-specialistes.ts"), lignes.join("\n"));
console.log(`${icones.length} icônes`);
