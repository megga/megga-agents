#!/usr/bin/env node
// La copie du catalogue des applications à bouton (docs/clone-agent/27-applications-a-cle.md, « La recherche par nom ») :
// commun/applications-bouton.json, lue par la recherche par nom du clone (commun/recherche-applications.ts). Elle garde,
// pour chaque application dont le fournisseur de connexions gère la connexion (composio_managed_auth_schemes non vide), son nom court et son
// nom ; les autres n'y entrent pas (le relais les refuserait au branchement). Rien d'autre : ni logo, ni description.
//
// À lancer par Julien, avec la clé du projet de MEGGA chez le fournisseur de connexions dans CLE_CATALOGUE_APPLICATIONS, jamais écrite ni affichée :
//   CLE_CATALOGUE_APPLICATIONS=… node outils/catalogue-applications.mjs
// Lu page par page (GET /toolkits de l'API v3.1). Une application dont la liste ne dit pas comment elle se connecte est relue
// seule (GET /toolkits/<nom court>). Le fichier est réécrit en entier, trié, une application par ligne : le diff se relit.
// Le dépôt est livré avec une copie vide : tant que l'outil n'a pas tourné, la recherche par nom passe par la recherche en
// direct.

import { writeFileSync } from "node:fs";

const URL_API = process.env.CATALOGUE_APPLICATIONS_URL ?? "https://backend.composio.dev/api/v3.1";
const FICHIER = new URL("../commun/applications-bouton.json", import.meta.url);
const SLUG = /^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/;
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,500}$/;
const PAGES_MAX = 200;

/** Un nom tel que la recherche le compare : sans caractère de contrôle ni invisible, ramassé, 80 caractères au plus. */
export const nom = (t) =>
  typeof t === "string"
    ? t
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80)
    : "";

/** La connexion est-elle gérée par le fournisseur ? true, false, ou null quand l'élément ne le dit pas. */
export const geree = (x) => (Array.isArray(x?.composio_managed_auth_schemes) ? x.composio_managed_auth_schemes.length > 0 : null);

/** Les applications gardées : un nom court valable, un nom, une connexion gérée ; sans doublon, triées par nom court. */
export function garder(items) {
  const vues = new Map();
  for (const x of items) {
    if (typeof x?.slug !== "string" || !SLUG.test(x.slug) || x.is_deprecated === true || geree(x) !== true) continue;
    vues.set(x.slug, nom(x.name) || x.slug);
  }
  return [...vues.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Le fichier : une application par ligne. */
export const contenu = (applications, date) =>
  `{\n  "mis_a_jour": ${JSON.stringify(date)},\n  "applications": [${applications.length ? `\n${applications.map((a) => `    ${JSON.stringify(a)}`).join(",\n")}\n  ` : ""}]\n}\n`;

async function lire(cle, chemin) {
  const r = await fetch(`${URL_API}${chemin}`, { headers: { "x-api-key": cle, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!r.ok) {
    // La raison donnée par le fournisseur (son code d'erreur, jamais la clé) : une clé inconnue, d'un autre genre, expirée.
    const raison = await r
      .json()
      .then((c) => (typeof c?.error?.slug === "string" ? c.error.slug.replace(/[^A-Za-z0-9_]/g, "").slice(0, 60) : ""))
      .catch(() => "");
    throw new Error(`Le catalogue a répondu ${r.status}${raison ? ` (${raison})` : ""} pour ${chemin.split("?")[0]}`);
  }
  return r.json();
}

async function principal() {
  const cle = process.env.CLE_CATALOGUE_APPLICATIONS ?? "";
  if (cle.length < 8) throw new Error("CLE_CATALOGUE_APPLICATIONS : la clé du projet, à poser dans l'environnement");
  const items = [];
  let curseur;
  for (let page = 0; ; page++) {
    if (page >= PAGES_MAX) throw new Error(`Plus de ${PAGES_MAX} pages : rien n'est écrit`);
    const q = new URLSearchParams({ limit: "100", include_deprecated: "false", ...(curseur ? { cursor: curseur } : {}) });
    const c = await lire(cle, `/toolkits?${q}`);
    items.push(...(Array.isArray(c.items) ? c.items : []));
    curseur = typeof c.next_cursor === "string" && CURSEUR.test(c.next_cursor) ? c.next_cursor : undefined;
    if (!curseur) break;
  }
  // Ce que la liste ne dit pas, relu application par application.
  let relues = 0;
  for (const x of items) {
    if (geree(x) !== null || typeof x?.slug !== "string" || !SLUG.test(x.slug)) continue;
    const d = await lire(cle, `/toolkits/${encodeURIComponent(x.slug)}`);
    x.composio_managed_auth_schemes = Array.isArray(d.composio_managed_auth_schemes) ? d.composio_managed_auth_schemes : [];
    relues++;
  }
  const applications = garder(items);
  if (!applications.length) throw new Error("Aucune application gardée : rien n'est écrit");
  writeFileSync(FICHIER, contenu(applications, new Date().toISOString().slice(0, 10)));
  console.log(`${items.length} applications lues (${relues} relues seules), ${applications.length} gardées dans commun/applications-bouton.json.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  principal().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
