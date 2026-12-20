#!/usr/bin/env node
// Les vecteurs bge-m3 des spécialistes du catalogue, pour le Portrait de l'écran 7 (lot O5b) : un vecteur par spécialiste,
// calculé sur son nom et sa phrase en français (console/src/lib/clone-specialistes.json) et sa description en anglais
// (commun/specialistes.json). Ce sont des textes publics de MEGGA : aucune donnée d'un titulaire n'y entre. Le fichier écrit,
// commun/specialistes-vecteurs.json, est lu par l'instance (commun/specialistes-vecteurs.ts). À relancer après chaque
// export du catalogue ; un essai vérifie qu'il couvre exactement les spécialistes et la VERSION (test/portrait-vecteurs.test.ts).
//
// Le calcul passe par l'API REST de Workers AI, avec un jeton du compte Cloudflare de MEGGA limité à Workers AI, lu dans
// l'environnement (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN), jamais écrit ni affiché. Par exemple, le jeton gardé dans un
// fichier hors du dépôt :
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --verifier
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --jeu
// --verifier recalcule les phrases témoins et les compare aux vecteurs gardés (cosinus d'au moins 0,99) : une dérive du
// modèle chez le fournisseur se voit avant de fausser le classement. --jeu calcule les vecteurs des métiers du jeu d'essai
// (test/portrait-metiers.json) pour le calibrage réel (test/portrait-metiers.test.ts).
//
// --texte=fr calcule une seconde version, à comparer avec la première, dans un fichier à part
// (commun/specialistes-vecteurs-fr.json) : le nom et la phrase en français, suivis du seul nom anglais, sans la description
// anglaise. Sur les vrais vecteurs (20.12.2026), le bon spécialiste d'une PME tombait loin quand sa description anglaise est
// pensée pour une grande entreprise ou pour la Chine (les devis, les achats, le recrutement) ; la phrase française est
// écrite pour le client. Le nom anglais, deux à quatre mots neutres (« Proposal Strategist »), garde une prise pour un métier
// dit en anglais sans ramener la description. Le jeu ne dépend pas de la recette (c'est le texte du client) : --jeu ne la
// prend pas.
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --texte=fr
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --verifier --texte=fr

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const ici = new URL("..", import.meta.url);
export const MODELE = "@cf/baai/bge-m3";
/** La façon de composer le texte d'un spécialiste ; à changer avec texteSpecialiste, et le fichier à recalculer. */
export const RECETTE = 1;
/** Les versions calculables : la recette et le fichier de chacune. La 1 est celle que l'instance lit. */
export const VERSIONS = {
  mixte: { recette: 1, fichier: "commun/specialistes-vecteurs.json" },
  fr: { recette: 2, fichier: "commun/specialistes-vecteurs-fr.json" },
};
export const DIMENSIONS = 1024;
/** Le cosinus au-dessous duquel un témoin recalculé dit que le modèle a changé. */
export const SEUIL_DERIVE = 0.99;
const PAR_APPEL = 50;
/** Des phrases témoins, une par langue du produit, et un métier bref. */
export const TEMOINS = [
  "Je tiens une boulangerie à Sion et je relance mes clients pour les commandes de fêtes.",
  "Ich bin Treuhänder in Zürich und erstelle Buchhaltungen und Steuererklärungen für kleine Firmen.",
  "Sono architetto a Lugano e preparo preventivi e piani per i miei clienti.",
  "I run a small plumbing company and send quotes and invoices to my customers.",
  "plombier",
];

const lire = (chemin) => JSON.parse(readFileSync(new URL(chemin, ici), "utf8"));

/**
 * Le texte vectorisé d'un spécialiste. Recette 1 : nom et phrase en français, puis nom et description en anglais. Recette 2
 * (--texte=fr) : nom et phrase en français, puis le seul nom anglais.
 */
export function texteSpecialiste(s, fr, recette = RECETTE) {
  if (recette === 2) return `${fr.nom}. ${fr.phrase}.\n${s.nom}.`;
  if (recette !== 1) throw new Error(`recette inconnue : ${recette}`);
  return `${fr.nom}. ${fr.phrase}.\n${s.nom}. ${s.description}`;
}

/** Les textes des spécialistes, triés par identifiant ; une erreur si les deux catalogues ne parlent pas des mêmes. */
export function textesCatalogue(d = lire("commun/specialistes.json"), console_ = lire("../console/src/lib/clone-specialistes.json"), recette = RECETTE) {
  const fr = new Map(console_.specialistes.map((s) => [s.id, s]));
  const ids = d.specialistes.map((s) => s.id);
  const manquants = ids.filter((id) => !fr.has(id));
  const enTrop = [...fr.keys()].filter((id) => !ids.includes(id));
  if (manquants.length || enTrop.length) throw new Error(`catalogues différents : ${[...manquants, ...enTrop].join(", ")}`);
  return d.specialistes
    .map((s) => ({ id: s.id, texte: texteSpecialiste(s, fr.get(s.id), recette) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** L'empreinte de tous les textes vectorisés, dans l'ordre des identifiants. */
export function empreinteTextes(textes) {
  return createHash("sha256").update(textes.map((t) => `${t.id}\n${t.texte}`).join("\n\n")).digest("hex");
}

/** Un vecteur en octets signés, à l'échelle de sa plus grande valeur, en base64. */
export function encoder(v) {
  const max = Math.max(...v.map(Math.abs)) || 1;
  const q = Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / max) * 127))));
  return Buffer.from(q.buffer).toString("base64");
}

/** Un vecteur rangé, décodé et normé. */
export function decoder(b64) {
  const b = Buffer.from(b64, "base64");
  const q = new Int8Array(b.buffer, b.byteOffset, b.length);
  const n = Math.hypot(...q) || 1;
  return Float32Array.from(q, (x) => x / n);
}

export function cosinus(a, b) {
  const na = Math.hypot(...a) || 1;
  const nb = Math.hypot(...b) || 1;
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s / na / nb;
}

/** L'accès à Workers AI, lu dans l'environnement ; une erreur claire s'il manque. */
export function acces(env = process.env) {
  const compte = env.CLOUDFLARE_ACCOUNT_ID;
  const jeton = env.CLOUDFLARE_API_TOKEN;
  if (!compte || !jeton) throw new Error("CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN manquent dans l'environnement (un jeton limité à Workers AI).");
  return { compte, jeton };
}

const entetes = (jeton) => ({ authorization: `Bearer ${jeton}`, "content-type": "application/json", "user-agent": "megga-outils/1" });

/** Les vecteurs de ces textes, par lots ; f est fetch (remplacé dans les essais). */
export async function vectoriser(textes, { compte, jeton }, f = fetch) {
  const vecteurs = [];
  for (let i = 0; i < textes.length; i += PAR_APPEL) {
    const lot = textes.slice(i, i + PAR_APPEL);
    const r = await f(`https://api.cloudflare.com/client/v4/accounts/${compte}/ai/run/${MODELE}`, {
      method: "POST",
      headers: entetes(jeton),
      body: JSON.stringify({ text: lot, truncate_inputs: true }),
    });
    // Le statut seulement : jamais le corps, qui pourrait rendre la requête.
    if (!r.ok) throw new Error(`Workers AI a répondu ${r.status}`);
    const d = await r.json();
    const v = d?.result?.data ?? d?.result?.response;
    if (!Array.isArray(v) || v.length !== lot.length || !v.every((x) => Array.isArray(x) && x.length === DIMENSIONS)) throw new Error("vecteurs illisibles");
    vecteurs.push(...v);
  }
  return vecteurs;
}

/** La version du modèle relevée chez le fournisseur (son identifiant dans le catalogue des modèles), ou null. */
export async function versionModele({ compte, jeton }, f = fetch) {
  try {
    const r = await f(`https://api.cloudflare.com/client/v4/accounts/${compte}/ai/models/search?search=bge-m3`, { headers: entetes(jeton) });
    if (!r.ok) return null;
    const d = await r.json();
    const m = (d?.result ?? []).find((x) => x?.name === MODELE);
    return typeof m?.id === "string" ? m.id : null;
  } catch {
    return null;
  }
}

/** Le fichier des vecteurs, calculé de bout en bout. */
export async function calculer(a, f = fetch, version = lire("commun/specialistes.json").version, recette = RECETTE) {
  const textes = textesCatalogue(undefined, undefined, recette);
  const vecteurs = await vectoriser(textes.map((t) => t.texte), a, f);
  const temoins = await vectoriser(TEMOINS, a, f);
  return {
    statut: "calcule",
    modele: MODELE,
    version_modele: await versionModele(a, f),
    catalogue: version,
    recette,
    dimensions: DIMENSIONS,
    textes: empreinteTextes(textes),
    calcule_le: new Date().toISOString().slice(0, 10),
    specialistes: Object.fromEntries(textes.map((t, i) => [t.id, encoder(vecteurs[i])])),
    temoins: TEMOINS.map((texte, i) => ({ texte, vecteur: encoder(temoins[i]) })),
  };
}

/** Le JSON du fichier, une ligne par spécialiste (un diff lisible d'un calcul à l'autre). */
export function enJson(x) {
  const { specialistes, temoins, ...tete } = x;
  const lignes = Object.entries(specialistes).map(([id, v]) => `    ${JSON.stringify(id)}: ${JSON.stringify(v)}`);
  const t = temoins.map((w) => `    ${JSON.stringify(w)}`);
  const debut = JSON.stringify(tete, null, 2).replace(/\n}$/, "");
  return `${debut},\n  "specialistes": {\n${lignes.join(",\n")}\n  },\n  "temoins": [\n${t.join(",\n")}\n  ]\n}\n`;
}

/** Les témoins recalculés contre ceux du fichier : la liste des cosinus, et vrai si tous tiennent. */
export async function verifier(fichier, a, f = fetch) {
  if (fichier.statut !== "calcule" || !fichier.temoins.length) return { ok: false, cosinus: [], raison: "fichier non calculé" };
  const neufs = await vectoriser(fichier.temoins.map((t) => t.texte), a, f);
  const c = fichier.temoins.map((t, i) => cosinus(decoder(t.vecteur), decoder(encoder(neufs[i]))));
  const textes = empreinteTextes(textesCatalogue(undefined, undefined, fichier.recette ?? RECETTE));
  return { ok: c.every((x) => x >= SEUIL_DERIVE) && textes === fichier.textes, cosinus: c, textes: textes === fichier.textes };
}

/** Les vecteurs des métiers du jeu d'essai, pour le calibrage réel. */
export async function vecteursJeu(a, f = fetch) {
  const jeu = lire("test/portrait-metiers.json");
  const cas = jeu.cas.filter((c) => c.travail.trim());
  const v = await vectoriser(cas.map((c) => c.travail), a, f);
  return { statut: "calcule", modele: MODELE, jeu: empreinteTextes(cas.map((c) => ({ id: c.id, texte: c.travail }))), metiers: Object.fromEntries(cas.map((c, i) => [c.id, encoder(v[i])])) };
}

/** Les options de la ligne de commande : l'action (calcul, --verifier, --jeu) et la version (--texte=fr). */
export function options(args) {
  let action = "calcul";
  let version = "mixte";
  for (const x of args) {
    if (x === "--verifier" || x === "--jeu") {
      if (action !== "calcul") throw new Error("une seule action à la fois");
      action = x.slice(2);
    } else if (x.startsWith("--texte=")) {
      version = x.slice("--texte=".length);
      if (!Object.hasOwn(VERSIONS, version) || version === "mixte") throw new Error(`texte inconnu : ${version} (seul --texte=fr existe)`);
    } else throw new Error(`option inconnue : ${x}`);
  }
  if (action === "jeu" && version !== "mixte") throw new Error("le jeu ne dépend pas de la recette : --jeu sans --texte");
  return { action, version, ...VERSIONS[version] };
}

async function principal() {
  const o = options(process.argv.slice(2));
  const a = acces();
  if (o.action === "verifier") {
    const r = await verifier(lire(o.fichier), a);
    console.log(`${o.fichier} : témoins ${r.cosinus.map((x) => x.toFixed(4)).join(", ") || "aucun"} ; textes du catalogue ${r.textes ? "inchangés" : "changés (relancer le calcul)"}`);
    if (!r.ok) process.exit(1);
    return;
  }
  if (o.action === "jeu") {
    const x = await vecteursJeu(a);
    writeFileSync(new URL("test/portrait-metiers-vecteurs.json", ici), `${JSON.stringify(x, null, 1)}\n`);
    console.log(`${Object.keys(x.metiers).length} métiers vectorisés`);
    return;
  }
  const x = await calculer(a, fetch, undefined, o.recette);
  writeFileSync(new URL(o.fichier, ici), enJson(x));
  const caracteres = textesCatalogue(undefined, undefined, o.recette).reduce((n, t) => n + t.texte.length, 0);
  console.log(`${o.fichier} : ${Object.keys(x.specialistes).length} spécialistes, ${x.temoins.length} témoins, catalogue ${x.catalogue}, recette ${x.recette}, environ ${Math.ceil(caracteres / 4)} jetons lus`);
}

if (import.meta.main) {
  principal().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
