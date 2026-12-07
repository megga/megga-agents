#!/usr/bin/env node
// Les logos des applications, servis depuis notre domaine (sous-lot 26.1 du plan 26, « le secret ») : le navigateur du
// titulaire ne les charge jamais chez le fournisseur de connexions. Ce script les copie une fois dans les fichiers statiques
// de la console (console/public/logos/<nom>.<ext>) et écrit le manifeste lu par le clone (commun/logos.json) : le clone ne
// donne un logo que s'il y est, la console n'admet que ce dossier (lib/clone-outils.ts, logoAdmis).
//
// Les noms copiés : les applications à bouton (commun/applications-bouton.json), les applications à clé
// (commun/applications.ts), les serveurs du catalogue (LOGO_DE, commun/tiers.ts) et les comptes directs (Gmail, Google Agenda,
// Outlook). À relancer quand l'une de ces listes change ; l'essai du clone (test/logos.test.ts) le rappelle.
//   node outils/logos-applications.mjs
// Aucune clé : l'adresse des logos est publique. Chaque fichier est relu avant d'être gardé : une image PNG, WebP ou JPEG
// reconnue à ses premiers octets, ou un SVG sans script, sans gestionnaire d'évènement, sans lien ni ressource externe. Un
// logo refusé ou introuvable va dans « absents » : la carte montre l'initiale.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SOURCE = process.env.LOGOS_SOURCE ?? "https://logos.composio.dev/api/";
const DOSSIER = new URL("../../console/public/logos/", import.meta.url);
const MANIFESTE = new URL("../commun/logos.json", import.meta.url);
const NOM = /^[a-z0-9_]{1,40}$/;
const POIDS_MAX = 200_000;
/** Les comptes directs : leur logo, sous le nom court que la console lit (lib/clone-utilisation.ts). */
const DIRECTS = ["gmail", "googlecalendar", "outlook"];

/** Les noms de LOGO_DE, lus dans le texte de commun/tiers.ts (le module importe un JSON que Node ne lit pas sans attribut). */
export function nomsLogoDe(source) {
  const bloc = /export const LOGO_DE[^=]*=\s*\{([^}]*)\}/.exec(source)?.[1];
  if (!bloc) throw new Error("LOGO_DE introuvable dans commun/tiers.ts");
  return [...bloc.matchAll(/:\s*"([a-z0-9_]+)"/g)].map((x) => x[1]);
}

/** Tous les noms à copier, sans doublon, triés. */
export async function noms() {
  const bouton = JSON.parse(readFileSync(new URL("../commun/applications-bouton.json", import.meta.url), "utf8")).applications.map((x) => x[0]);
  const { APPLICATIONS_CLE } = await import("../commun/applications.ts");
  const logoDe = nomsLogoDe(readFileSync(new URL("../commun/tiers.ts", import.meta.url), "utf8"));
  return [...new Set([...bouton, ...APPLICATIONS_CLE.map((a) => a.logo), ...logoDe, ...DIRECTS])].filter((n) => NOM.test(n)).sort();
}

/**
 * Un SVG sûr à servir depuis notre domaine : il s'ouvre sur <svg>, sans script ni gestionnaire d'évènement, sans objet
 * étranger, sans déclaration de document, et chaque lien ou ressource est interne (« #… ») ou une image intégrée en base64.
 */
export function svgSur(t) {
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t)) return false;
  if (/<script|<foreignObject|<iframe|<embed|<object|<!DOCTYPE|<!ENTITY|@import|javascript:/i.test(t)) return false;
  if (/\son[a-z]+\s*=/i.test(t)) return false;
  for (const m of t.matchAll(/(?:href|src)\s*=\s*["']([^"']*)["']/gi)) if (!/^#|^data:image\/(png|jpeg|webp|gif);base64,/i.test(m[1].trim())) return false;
  for (const m of t.matchAll(/url\(\s*["']?([^"')]*)/gi)) if (!m[1].trim().startsWith("#")) return false;
  return true;
}

/**
 * Un SVG tel qu'il est gardé : sans la déclaration de document standard du SVG 1.1 (que la plupart portent, et qu'aucun
 * navigateur ne va chercher), ni commentaire. Une autre déclaration reste, et le SVG est refusé (svgSur).
 */
export const svgGarde = (t) => t.replace(/<!DOCTYPE svg PUBLIC "[^"<>[\]]*" "[^"<>[\]]*">/i, "").replace(/<!--[\s\S]*?-->/g, "");

/** Le nom du fournisseur ou d'Activepieces dans un fichier : il n'est pas gardé. */
const NOMME = /composio|activepieces/i;

/** L'image gardée et son extension, reconnue à ses premiers octets ; null si elle n'est pas sûre. */
export function image(octets, type) {
  const b = octets;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return /png/.test(type) ? { ext: "png", octets: b } : null;
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return /webp/.test(type) ? { ext: "webp", octets: b } : null;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return /jpe?g/.test(type) ? { ext: "jpg", octets: b } : null;
  if (!/svg/.test(type)) return null;
  const t = svgGarde(new TextDecoder("utf-8", { fatal: true }).decode(b));
  return svgSur(t) && !NOMME.test(t) ? { ext: "svg", octets: new TextEncoder().encode(t) } : null;
}

async function principal() {
  const liste = await noms();
  // Le dossier refait en entier : un logo qui n'est plus demandé n'y reste pas.
  rmSync(DOSSIER, { recursive: true, force: true });
  mkdirSync(DOSSIER, { recursive: true });
  const logos = {};
  const absents = [];
  let poids = 0;
  for (const nom of liste) {
    const r = await fetch(`${SOURCE}${nom}`, { redirect: "error", signal: AbortSignal.timeout(20_000), headers: { accept: "image/svg+xml,image/png,image/webp,image/jpeg" } }).catch(() => null);
    const lus = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    let i = null;
    try {
      i = lus && lus.length > 0 && lus.length <= POIDS_MAX ? image(lus, r.headers.get("content-type") ?? "") : null;
    } catch {
      // Un SVG qui n'est pas de l'UTF-8 : refusé.
    }
    if (!i) {
      absents.push(nom);
      continue;
    }
    writeFileSync(new URL(`${nom}.${i.ext}`, DOSSIER), i.octets);
    logos[nom] = `${nom}.${i.ext}`;
    poids += i.octets.length;
  }
  writeFileSync(MANIFESTE, `${JSON.stringify({ mis_a_jour: new Date().toISOString().slice(0, 10), logos, absents }, null, 2)}\n`);
  console.log(`${Object.keys(logos).length} logos copiés (${poids} octets), ${absents.length} absents : ${absents.join(", ") || "aucun"}.`);
  console.log(`${readdirSync(DOSSIER).length} fichiers dans console/public/logos.`);
}

if (import.meta.url === `file://${process.argv[1]}`)
  principal().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
