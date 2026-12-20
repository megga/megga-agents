// Chargé avant le service de fiche (node --import) : à la sortie du processus, sa mémoire la plus haute (maxRSS, en Ko)
// et sa durée depuis son lancement, écrites dans le fichier BANC_MESURE. Le service ne change pas.
import { writeFileSync } from "node:fs";

const fichier = process.env.BANC_MESURE;
if (fichier) {
  process.on("exit", () => {
    writeFileSync(fichier, JSON.stringify({ rss_max_ko: process.resourceUsage().maxRSS, duree_ms: performance.now() }));
  });
}
