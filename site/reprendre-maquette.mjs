// Reprendre les pages de la maquette du site (la maquette fait foi) : node reprendre-maquette.mjs <dossier>
//
// <dossier> : les fichiers de la maquette du site, exportés tels quels. Le script
// copie dans public/ les seuls fichiers mis en ligne (FICHIERS), vérifie qu'aucun n'appelle un tiers, puis écrit dans
// empreintes.json l'empreinte de chaque script écrit dans une page : la politique de sécurité du Worker n'en accepte
// aucun autre. Rien d'autre n'est changé : une page de la maquette part en ligne à l'octet près.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Les images des e-mails de MEGGA Agent (megga.ai/courriels/) : elles ne viennent pas de la maquette du site, la reprise les garde. */
export const GARDES = ["courriels"];

export const FICHIERS = [
  "conditions/index.html",
  "confidentialite/index.html",
  "cookies/index.html",
  "mentions-legales/index.html",
  "contact/index.html",
  "404.html",
  "polices/poppins.css",
  "polices/poppins-400.woff2",
  "polices/poppins-500.woff2",
  "polices/poppins-600.woff2",
  "polices/LICENCE-Poppins.txt",
  "img/c-brio.webp",
  "img/c-mimo.webp",
  "img/c-nilo.webp",
  "img/c-tilo.webp",
  "img/c-zephi.webp",
];

/** Les scripts écrits dans une page HTML, dans l'ordre, sans ceux qu'elle charge. Un navigateur lit aussi <SCRIPT> et </script x>. */
export function scriptsDe(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)].filter((m) => !/\bsrc\s*=/i.test(m[1])).map((m) => m[2]);
}

/** Les empreintes (sha256, en base 64) de ces scripts. */
export function empreintesDe(html) {
  return scriptsDe(html).map((s) => `sha256-${createHash("sha256").update(s, "utf8").digest("base64")}`);
}

/** Ce qu'une page mise en ligne ne doit jamais contenir : un appel à un tiers, une marque de travail, un script chargé. */
export function defautsDe(chemin, html) {
  const d = [];
  if (/fonts\.(googleapis|gstatic)\.com/.test(html)) d.push("Google Fonts");
  if (/<mark\b/.test(html)) d.push("une marque de travail (<mark>)");
  if (/<script\b[^>]*\bsrc\s*=/i.test(html)) d.push("un script chargé d'ailleurs");
  // Un script à attributs (type="module"…), un gestionnaire dans une balise (onclick=…), un lien javascript: : la politique
  // de sécurité du Worker les bloquerait en ligne, alors que la maquette les jouerait.
  if (/<script\b[^>]+>/i.test(html)) d.push("un script à attributs");
  if (/<[^>]+\son[a-z]+\s*=/i.test(html)) d.push("un gestionnaire d'événement dans une balise (on…=)");
  if (/javascript:/i.test(html)) d.push("un lien javascript:");
  if (/\bsrc="https?:/.test(html) || /<link[^>]+href="https?:/.test(html)) d.push("une ressource chez un tiers");
  if (/connexion\/index\.html/.test(html)) d.push("un lien vers le prototype de connexion");
  // Une page qui regarde son adresse se tait ailleurs que sur megga.ai : jusqu'au 26.12.2026, le formulaire de contact disait
  // « Envoyé » à l'adresse provisoire sans rien envoyer. Le site change d'adresse (SITE_HOTE), ses pages n'ont pas à le savoir.
  // Les écritures courantes seulement : ce que fait vraiment la page Contact, les essais le vérifient.
  if (/\bhostname\b|\blocation\s*\??\.\s*(host|href|origin)\b|\bdocument\s*\.\s*(domain|URL)\b/.test(scriptsDe(html).join("\n"))) d.push("un script qui lit l'adresse du site");
  return d.map((x) => `${chemin} : ${x}`);
}

function principal() {
  const source = process.argv[2];
  if (!source) {
    console.error("usage : node reprendre-maquette.mjs <dossier de la maquette>");
    process.exit(2);
  }
  const ici = dirname(fileURLToPath(import.meta.url));
  const publie = join(ici, "public");
  const defauts = [];
  const empreintes = new Set();
  mkdirSync(publie, { recursive: true });
  for (const f of readdirSync(publie)) if (!GARDES.includes(f)) rmSync(join(publie, f), { recursive: true, force: true });
  for (const f of FICHIERS) {
    mkdirSync(dirname(join(publie, f)), { recursive: true });
    copyFileSync(join(source, f), join(publie, f));
    if (f.endsWith(".html")) {
      const html = readFileSync(join(publie, f), "utf8");
      defauts.push(...defautsDe(f, html));
      for (const e of empreintesDe(html)) empreintes.add(e);
    }
  }
  if (defauts.length) {
    console.error(`à corriger dans la maquette d'abord :\n${defauts.join("\n")}`);
    process.exit(1);
  }
  writeFileSync(join(ici, "empreintes.json"), `${JSON.stringify([...empreintes].sort(), null, 2)}\n`);
  console.log(`${FICHIERS.length} fichiers repris, ${empreintes.size} scripts autorisés.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) principal();
