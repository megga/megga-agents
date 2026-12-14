// Écrit les e-mails de MEGGA Agent rendus avec les données de la maquette (version 55), dans les deux thèmes, pour les
// regarder dans un navigateur ou les envoyer à une boîte d'essai.
//
//   node outils/apercu-courriels.mjs <dossier>           images servies par https://megga-ai.api-963.workers.dev/courriels/
//   node outils/apercu-courriels.mjs <dossier> --local   images et police lues dans site/public/ (avant déploiement)
//
// Chaque e-mail donne <id>-clair.html, <id>-sombre.html, <id>-systeme.html (suit l'appareil) et <id>.txt ; « Pause » et « Bienvenue » sont rendus aussi avec
// chacune des huit mascottes (<id>-<mascotte>-<thème>.html). index.html les montre tous.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MASCOTTES, rendreCourriel } from "../commun/courriels.ts";
import { EXEMPLES } from "../test/courriels-exemples.ts";

const [dossier, ...drapeaux] = process.argv.slice(2);
if (!dossier) {
  console.error("Usage : node outils/apercu-courriels.mjs <dossier> [--local]");
  process.exit(1);
}
const ici = dirname(fileURLToPath(import.meta.url));
const publique = resolve(ici, "../../site/public");
const options = drapeaux.includes("--local") ? { images: pathToFileURL(join(publique, "courriels")).href, polices: pathToFileURL(join(publique, "polices")).href } : {};
mkdirSync(dossier, { recursive: true });

const pages = [];
const ecrire = (nom, d) => {
  for (const theme of ["clair", "sombre", "systeme"]) {
    const r = rendreCourriel(d, { ...options, theme, annee: 2026 });
    writeFileSync(join(dossier, `${nom}-${theme}.html`), r.html);
    if (theme === "clair") writeFileSync(join(dossier, `${nom}.txt`), `Sujet : ${r.sujet}\nAperçu : ${r.apercu}\n\n${r.texte}\n`);
    pages.push({ nom, theme, sujet: r.sujet });
  }
};
for (const d of EXEMPLES) {
  ecrire(d.id, d);
  // Une vraie adresse est plus longue que celle de la maquette : elle doit se couper dans sa colonne.
  if (d.id === "s-adresse") ecrire(`${d.id}-long`, { ...d, adresse: "julie.marchand-dupont@exemple.ch" });
  if (d.id === "a-pause" || d.id === "n-bienvenue") {
    for (const m of MASCOTTES) if (m !== "nilo") ecrire(`${d.id}-${m}`, { ...d, agent: { ...d.agent, prenom: m[0].toUpperCase() + m.slice(1), mascotte: m } });
    ecrire(`${d.id}-image`, { ...d, agent: { prenom: "Iris", image: "https://megga-ai.api-963.workers.dev/courriels/visage-ouma.png" } });
  }
}
const lignes = pages
  .filter((p) => p.theme === "clair")
  .map((p) => `<li><a href="${p.nom}-clair.html">${p.nom}</a> · <a href="${p.nom}-sombre.html">Graphite</a> · <a href="${p.nom}-systeme.html">système</a> · <a href="${p.nom}.txt">texte</a> · ${p.sujet}</li>`)
  .join("\n");
writeFileSync(join(dossier, "index.html"), `<!doctype html><meta charset="utf-8"><title>E-mails MEGGA Agent</title><ul>${lignes}</ul>`);
console.log(`${pages.length} e-mails écrits dans ${resolve(dossier)}`);
