// Le service de fiche PDF de l'image : l'agent (packs/immobilier/fiche.py) l'appelle comme un processus.
// Il lit sur l'entrée une demande JSON et écrit le PDF sur la sortie ; une erreur sur la sortie d'erreur.
//
//   { "modele": "four-seasons-properties", "fiche": {…}, "photos": ["<base64>", …],
//     "version": "marque" | "anonyme", "sans_prix": false, "serif": "instrument", "marque": "Nom de l'agence" }
//
// Composée, la fiche laisse en dernière ligne de la sortie d'erreur son bilan, { "photos": <photos posées>, … } : une
// photo illisible est sautée, et l'agent le dit (relecture du 27.11.2026) ; le reste du bilan (les textes attendus,
// le nombre d'images, les pieds de page) sert au contrôle avant envoi (packs/immobilier/fiche.py, 10.12.2026).
// Une fiche qui ne peut pas tenir sans rien couper n'est pas composée : « fiche intenable : <constat> : <consigne> »,
// puis, en dernière ligne, { "constat": <constat> }.
//
// Rien ne sort du conteneur : ni réseau, ni fichier. Le modèle choisit les polices et le logo
// (modeles/<modèle>/ressources.js), la mise en page est la même pour tous.
import { FicheIntenable, composerFiche } from "./pdf.js";

const MODELE = /^[a-z0-9][a-z0-9-]{0,62}$/;

async function lireEntree() {
  const morceaux = [];
  for await (const m of process.stdin) morceaux.push(m);
  return JSON.parse(Buffer.concat(morceaux).toString("utf8"));
}

try {
  const d = await lireEntree();
  if (!MODELE.test(String(d.modele ?? ""))) throw new Error("modèle de fiche");
  const ressources = await import(new URL(`../modeles/${d.modele}/ressources.js`, import.meta.url));
  const photos = (d.photos ?? []).map((b) => new Uint8Array(Buffer.from(String(b), "base64")));
  const bilan = { photos: 0 };
  const octets = await composerFiche(d.fiche, photos, {
    version: d.version === "anonyme" ? "anonyme" : "marque",
    sansPrix: Boolean(d.sans_prix),
    serif: d.serif === "gambetta" ? "gambetta" : "instrument",
    ressources,
    bilan,
    marque: String(d.marque ?? ""),
  });
  process.stdout.write(Buffer.from(octets));
  process.stderr.write(`\n${JSON.stringify(bilan)}\n`);
} catch (e) {
  if (e instanceof FicheIntenable) {
    // Le message entier pour l'agent, puis, en dernière ligne, le constat seul (ce que le courtier peut lire).
    process.stderr.write(`fiche intenable : ${String(e.message).slice(0, 500)}\n${JSON.stringify({ constat: String(e.constat).slice(0, 500) })}\n`);
  } else {
    process.stderr.write(String(e?.message ?? e).slice(0, 500));
  }
  process.exitCode = 1;
}
