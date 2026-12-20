#!/usr/bin/env node
// Les vecteurs bge-m3 des spécialistes du catalogue, pour le Portrait de l'écran 7 (lot O5b) : un vecteur par spécialiste,
// calculé sur son nom et sa phrase en français (console/src/lib/clone-specialistes.json), suivis de son seul nom anglais
// (commun/specialistes.json). Ce sont des textes publics de MEGGA : aucune donnée d'un titulaire n'y entre. Le fichier écrit,
// commun/specialistes-vecteurs.json, est lu par l'instance (commun/specialistes-vecteurs.ts). À relancer après chaque
// export du catalogue ; un essai vérifie qu'il couvre exactement les spécialistes et la VERSION (test/portrait-vecteurs.test.ts).
//
// La recette 2 (le français, et le nom anglais seul) a remplacé la recette 1 (le français, puis le nom et la description en
// anglais) le 20.12.2026, après comparaison des deux sur le jeu d'essai (rappel moyen à 30 candidats : 0,912 contre 0,855 ;
// le meilleur des deux scores, 0,890, ne gagnait pas). Les descriptions anglaises, pensées pour une grande entreprise ou pour
// la Chine (« win narratives » pour les devis, les plateformes chinoises pour le recrutement), éloignaient le bon spécialiste
// d'une PME ; la phrase française est écrite pour le client. Le nom anglais, deux à quatre mots neutres, garde une prise pour
// un métier dit en anglais.
//
// Le calcul passe par l'API REST de Workers AI, avec un jeton du compte Cloudflare de MEGGA limité à Workers AI, lu dans
// l'environnement (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN), jamais écrit ni affiché. Par exemple, le jeton gardé dans un
// fichier hors du dépôt :
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --verifier
//   node --env-file=$HOME/.config/megga/cloudflare-ai.env clone/outils/vecteurs-catalogue.mjs --jeu
//   node clone/outils/vecteurs-catalogue.mjs --verifier-textes
// --verifier recalcule les phrases témoins et les compare aux vecteurs gardés (cosinus d'au moins 0,99) : une dérive du
// modèle chez le fournisseur se voit avant de fausser le classement ; il contrôle aussi que les textes du catalogue n'ont pas
// changé. --verifier-textes ne fait que ce second contrôle, sans jeton ni réseau. --jeu calcule les vecteurs des métiers du
// jeu d'essai (test/portrait-metiers.json, le texte du client, qui ne dépend pas de la recette) pour le calibrage réel
// (test/portrait-metiers.test.ts).

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const ici = new URL("..", import.meta.url);
export const MODELE = "@cf/baai/bge-m3";
/** La façon de composer le texte d'un spécialiste ; à changer avec texteSpecialiste, et le fichier à recalculer. */
export const RECETTE = 2;
/** Le fichier écrit, lu par l'instance. */
export const FICHIER = "commun/specialistes-vecteurs.json";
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

/** Le texte vectorisé d'un spécialiste (recette 2) : nom et phrase en français, puis le seul nom anglais. */
export function texteSpecialiste(s, fr, recette = RECETTE) {
  if (recette !== 2) throw new Error(`recette inconnue : ${recette}`);
  return `${fr.nom}. ${fr.phrase}.\n${s.nom}.`;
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

/** Vrai si le fichier a été calculé, dans la recette du script, sur les textes actuels du catalogue (sans réseau). */
export function verifierTextes(fichier) {
  if (fichier.statut !== "calcule" || fichier.recette !== RECETTE) return false;
  return empreinteTextes(textesCatalogue()) === fichier.textes;
}

/** Les témoins recalculés contre ceux du fichier : la liste des cosinus, et vrai si tous tiennent. */
export async function verifier(fichier, a, f = fetch) {
  if (fichier.statut !== "calcule" || !fichier.temoins.length) return { ok: false, cosinus: [], raison: "fichier non calculé" };
  const neufs = await vectoriser(fichier.temoins.map((t) => t.texte), a, f);
  const c = fichier.temoins.map((t, i) => cosinus(decoder(t.vecteur), decoder(encoder(neufs[i]))));
  const textes = verifierTextes(fichier);
  return { ok: c.every((x) => x >= SEUIL_DERIVE) && textes, cosinus: c, textes };
}

/** Les vecteurs des métiers du jeu d'essai, pour le calibrage réel. */
export async function vecteursJeu(a, f = fetch) {
  const jeu = lire("test/portrait-metiers.json");
  const cas = jeu.cas.filter((c) => c.travail.trim());
  const v = await vectoriser(cas.map((c) => c.travail), a, f);
  return { statut: "calcule", modele: MODELE, jeu: empreinteTextes(cas.map((c) => ({ id: c.id, texte: c.travail }))), metiers: Object.fromEntries(cas.map((c, i) => [c.id, encoder(v[i])])) };
}

/** L'action demandée : le calcul, --verifier, --verifier-textes ou --jeu. */
export function options(args) {
  if (args.length > 1) throw new Error("une seule action à la fois");
  const x = args[0];
  if (x === undefined) return { action: "calcul" };
  if (["--verifier", "--verifier-textes", "--jeu"].includes(x)) return { action: x.slice(2) };
  throw new Error(`option inconnue : ${x}`);
}

async function principal() {
  const o = options(process.argv.slice(2));
  if (o.action === "verifier-textes") {
    const ok = verifierTextes(lire(FICHIER));
    console.log(`${FICHIER} : textes du catalogue ${ok ? "inchangés, recette " + RECETTE : "changés ou autre recette (relancer le calcul)"}`);
    if (!ok) process.exit(1);
    return;
  }
  const a = acces();
  if (o.action === "verifier") {
    const r = await verifier(lire(FICHIER), a);
    console.log(`${FICHIER} : témoins ${r.cosinus.map((x) => x.toFixed(4)).join(", ") || "aucun"} ; textes du catalogue ${r.textes ? "inchangés" : "changés (relancer le calcul)"}`);
    if (!r.ok) process.exit(1);
    return;
  }
  if (o.action === "jeu") {
    const x = await vecteursJeu(a);
    writeFileSync(new URL("test/portrait-metiers-vecteurs.json", ici), `${JSON.stringify(x, null, 1)}\n`);
    console.log(`${Object.keys(x.metiers).length} métiers vectorisés`);
    return;
  }
  const x = await calculer(a);
  writeFileSync(new URL(FICHIER, ici), enJson(x));
  const caracteres = textesCatalogue().reduce((n, t) => n + t.texte.length, 0);
  console.log(`${FICHIER} : ${Object.keys(x.specialistes).length} spécialistes, ${x.temoins.length} témoins, catalogue ${x.catalogue}, recette ${x.recette}, environ ${Math.ceil(caracteres / 4)} jetons lus`);
}

if (import.meta.main) {
  principal().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
