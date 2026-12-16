// Les fiches des annonces du site, construites comme la gestion les envoie à Alix (GET /annonces/<slug>/fiche) : par
// la fonction ficheDe de la gestion elle-même (templates/myproperties/gestion/fiche.mjs du dépôt du site), jamais
// recopiée ici. Lecture seule : rien n'est écrit dans le dépôt du site.
//
//   node fiche/banc/fiches.mjs <objets.json> <chassis.json> <gestion/fiche.mjs>  > fiches.json
//
// Une ligne par annonce et par langue : { slug, langue, masquee, fiche, fichiers } ; `fichiers` : les noms des photos,
// dans l'ordre de l'annonce (la première fait la couverture).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const [objets, chassis, gestion] = process.argv.slice(2);
if (!objets || !chassis || !gestion) {
  process.stderr.write("usage : node fiche/banc/fiches.mjs <objets.json> <chassis.json> <gestion/fiche.mjs>\n");
  process.exit(2);
}
const { ficheDe } = await import(pathToFileURL(resolve(gestion)).href);
const donnees = JSON.parse(readFileSync(objets, "utf8"));
const lesChassis = JSON.parse(readFileSync(chassis, "utf8"));
// Comme la route de la gestion : les noms anglais des communes, et le courtier (ici celui de l'annonce, la route prenant
// celui qui demande).
const communes = Object.fromEntries(donnees.facettes.filter((f) => f.champ === "localite_slug").map((f) => [f.nom, (f.en || {}).nom || f.nom]));
const lignes = [];
for (const [masquee, liste] of [[false, donnees.annonces], [true, donnees.masquees || []]]) {
  for (const annonce of liste) {
    const contact = donnees.courtiers.find((c) => c.slug === annonce.courtier) || donnees.courtiers[0] || null;
    for (const langue of ["fr", "en"]) {
      const fiche = ficheDe(annonce, { langue, chassis: lesChassis, communes, contact });
      lignes.push({ slug: annonce.slug, langue, masquee, fiche, fichiers: (annonce.photos || []).map(([f]) => f) });
    }
  }
}
process.stdout.write(JSON.stringify(lignes));
