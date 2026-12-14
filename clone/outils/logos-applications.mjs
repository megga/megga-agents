#!/usr/bin/env node
// Les logos des applications, servis depuis notre domaine (sous-lot 26.1 du plan 26, « le secret ») : le navigateur du
// titulaire ne les charge jamais chez le fournisseur de connexions. Ce script les copie une fois dans les fichiers statiques
// de la console (console/public/logos/<nom>.<ext>) et écrit le manifeste lu par le clone (commun/logos.json) : le clone ne
// donne un logo que s'il y est, la console n'admet que ce dossier (lib/clone-outils.ts, logoAdmis).
//
// Les noms copiés : les applications à bouton (commun/applications-bouton.json), les applications à clé
// (commun/applications.ts), les serveurs du catalogue (LOGO_DE, commun/tiers.ts) et les comptes directs (Gmail, Google Agenda,
// Outlook). À relancer quand l'une de ces listes change ; l'essai du clone (test/secret-26-1.test.ts) le rappelle.
//   node outils/logos-applications.mjs
// Aucune clé : l'adresse des logos est publique. Chaque fichier est relu avant d'être gardé : une image PNG, WebP ou JPEG
// reconnue à ses premiers octets, ou un SVG analysé comme du XML et admis élément par élément, attribut par attribut, sur
// des listes fermées (svgPropre). Un logo refusé ou introuvable va dans « absents » : la carte montre l'initiale.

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

const SVG_NS = "http://www.w3.org/2000/svg";
/** Les espaces de noms qu'un logo peut déclarer : le SVG, xlink ; ceux d'un éditeur (Inkscape) sont retirés au passage. */
const ESPACES = { svg: SVG_NS, xlink: "http://www.w3.org/1999/xlink" };
const EDITEURS = { sodipodi: "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd", inkscape: "http://www.inkscape.org/namespaces/inkscape" };

/** Les éléments admis, par leur nom (jamais préfixé) : ceux des logos copiés. Ni set, ni animate*, ni a, ni use, ni feImage. */
const ELEMENTS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polygon", "polyline", "defs", "linearGradient", "radialGradient", "stop",
  "clipPath", "mask", "filter", "image", "style", "title", "desc",
  "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap",
  "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feMerge", "feMergeNode",
  "feMorphology", "feOffset", "fePointLight", "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
]);
/** Les seuls éléments qui portent du texte. */
const AVEC_TEXTE = new Set(["style", "title", "desc"]);

/** Les attributs admis, par leur nom (sans préfixe) : la géométrie, la peinture, les dégradés, les filtres. Jamais « on… ». */
const ATTRIBUTS = new Set([
  "id", "class", "style", "transform", "version", "viewBox", "preserveAspectRatio", "width", "height", "x", "y", "x1", "x2", "y1", "y2",
  "cx", "cy", "r", "rx", "ry", "fx", "fy", "d", "points", "fill", "fill-opacity", "fill-rule", "clip-rule", "clip-path", "clipPathUnits",
  "mask", "maskUnits", "maskContentUnits", "mask-type", "filter", "filterUnits", "primitiveUnits", "opacity", "color", "display", "visibility",
  "overflow", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
  "stroke-opacity", "vector-effect", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod",
  "result", "in", "in2", "mode", "stdDeviation", "flood-color", "flood-opacity", "color-interpolation-filters", "values", "operator",
  "k1", "k2", "k3", "k4", "dx", "dy", "type", "data-name", "enable-background", "href", "role", "aria-label", "aria-labelledby", "aria-hidden",
]);
/** Une image intégrée : du PNG en base64, rien d'autre. */
const PNG_INTEGRE = /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/;
/**
 * Dans une valeur ou une feuille de style : une référence interne « url(#id) » seulement ; jamais une règle « @ » (import,
 * police, espace de noms), ni image-set, ni expression, ni un schéma d'adresse exécutable.
 */
const URL_INTERNE = /^url\(\s*(["']?)#[A-Za-z0-9_.:-]+\1\s*\)/i;
function valeurSure(v) {
  if (/@|image-set\s*\(|image\s*\(|src\s*\(|expression\s*\(|javascript:|vbscript:|data:/i.test(v)) return false;
  for (const m of v.matchAll(/url\s*\(/gi)) if (!URL_INTERNE.test(v.slice(m.index))) return false;
  return true;
}

const NOM_XML = /^[A-Za-z_][A-Za-z0-9._-]*(?::[A-Za-z_][A-Za-z0-9._-]*)?/;

/**
 * Un SVG lu comme du XML, strictement : une déclaration XML (version, encodage, autonomie) et des commentaires au plus, puis
 * un seul élément racine <svg> dans l'espace de noms du SVG. Refusés d'emblée : toute entité ou référence de caractère
 * (« & »), toute barre oblique inverse, toute déclaration de document, section CDATA ou instruction. Chaque élément et
 * chaque attribut, par son nom, doit être dans les listes ci-dessus ; un élément ou un attribut préfixé n'est admis que pour
 * xlink:href, xml:space et les déclarations d'espaces connus. Ce qu'un éditeur ajoute (sodipodi:, inkscape:) est retiré.
 * Rend le texte gardé, ou null.
 */
export function svgPropre(t) {
  if (t.includes("&") || t.includes("\\") || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(t)) return null;
  const retraits = []; // [début, fin) des morceaux d'éditeur à retirer
  let i = 0;
  const espaces = () => {
    while (i < t.length && /\s/.test(t[i])) i++;
  };
  const commentaires = () => {
    for (;;) {
      espaces();
      if (!t.startsWith("<!--", i)) return true;
      const f = t.indexOf("-->", i + 4);
      if (f < 0 || t.slice(i + 4, f).includes("--")) return false;
      i = f + 3;
    }
  };
  espaces();
  if (t.startsWith("<?xml", i)) {
    const f = t.indexOf("?>", i);
    if (f < 0 || !/^<\?xml(\s+(version|encoding|standalone)\s*=\s*("[A-Za-z0-9._-]*"|'[A-Za-z0-9._-]*'))*\s*$/.test(t.slice(i, f))) return null;
    // Un seul encodage admis : l'UTF-8, dans lequel le fichier est lu.
    for (const e of t.slice(i, f).matchAll(/encoding\s*=\s*["']([^"']*)["']/g)) if (!/^utf-8$/i.test(e[1])) return null;
    i = f + 2;
  }
  if (!commentaires()) return null;
  const pile = [];
  let racine = false;
  for (;;) {
    if (!pile.length && racine) break;
    const lt = t.indexOf("<", i);
    if (lt < 0) return null;
    // Le texte entre deux balises : seulement dans style, title et desc ; ailleurs, des espaces.
    const texte = t.slice(i, lt);
    if (texte.trim()) {
      const parent = pile.at(-1);
      if (!parent || !AVEC_TEXTE.has(parent.nom)) return null;
    }
    // La feuille de style jugée entière, à sa fermeture : le navigateur recolle ses morceaux (autour d'un commentaire).
    if (pile.at(-1)?.brut === "style") pile.at(-1).texte += texte;
    i = lt;
    if (t.startsWith("<!--", i)) {
      if (!commentaires()) return null;
      continue;
    }
    if (t.startsWith("</", i)) {
      const m = /^<\/([A-Za-z_][A-Za-z0-9._:-]*)\s*>/.exec(t.slice(i, i + 200));
      const ouvert = pile.pop();
      if (!m || !ouvert || m[1] !== ouvert.brut || (ouvert.brut === "style" && !valeurSure(ouvert.texte))) return null;
      i += m[0].length;
      if (ouvert.retire !== undefined && !pile.some((x) => x.retire !== undefined)) retraits.push([ouvert.retire, i]);
      continue;
    }
    // Une déclaration, une section CDATA, une instruction : refusées.
    if (t[i + 1] === "!" || t[i + 1] === "?") return null;
    const debut = i;
    i++;
    const n = NOM_XML.exec(t.slice(i, i + 200));
    if (!n) return null;
    const brut = n[0];
    i += brut.length;
    const [prefixe, nom] = brut.includes(":") ? brut.split(":", 2) : [null, brut];
    // Un élément d'éditeur (sodipodi:namedview) : retiré avec ce qu'il contient, ses attributs lus sans être jugés.
    const editeur = prefixe !== null && Object.hasOwn(EDITEURS, prefixe);
    const dansEditeur = editeur || pile.some((x) => x.retire !== undefined);
    if (!dansEditeur && (prefixe !== null || !ELEMENTS.has(nom))) return null;
    if (!racine && nom !== "svg") return null;
    // Aucun élément dans style, title ou desc : ni balise qui couperait leur texte, ni élément d'éditeur retiré qui le recollerait.
    if (AVEC_TEXTE.has(pile.at(-1)?.brut)) return null;
    const vus = new Set();
    let ferme = false;
    for (;;) {
      const avant = i;
      espaces();
      if (t.startsWith("/>", i)) {
        i += 2;
        ferme = true;
        break;
      }
      if (t[i] === ">") {
        i++;
        break;
      }
      if (i === avant) return null; // un attribut sans espace avant lui
      const a = NOM_XML.exec(t.slice(i, i + 200));
      if (!a) return null;
      const debutAttribut = avant;
      i += a[0].length;
      espaces();
      if (t[i] !== "=") return null;
      i++;
      espaces();
      const q = t[i];
      if (q !== '"' && q !== "'") return null;
      const f = t.indexOf(q, i + 1);
      if (f < 0) return null;
      const valeur = t.slice(i + 1, f);
      i = f + 1;
      if (valeur.includes("<") || vus.has(a[0])) return null;
      vus.add(a[0]);
      if (dansEditeur) continue;
      const [pa, la] = a[0].includes(":") ? a[0].split(":", 2) : [null, a[0]];
      // Ce qu'un éditeur ajoute à un élément du SVG, et la déclaration de son espace : retirés.
      if ((pa !== null && Object.hasOwn(EDITEURS, pa)) || (pa === "xmlns" && Object.hasOwn(EDITEURS, la) && valeur === EDITEURS[la])) {
        retraits.push([debutAttribut, i]);
        continue;
      }
      if (pa === null && la === "xmlns") {
        if (valeur !== SVG_NS) return null;
        continue;
      }
      if (pa === "xmlns") {
        if (!Object.hasOwn(ESPACES, la) || valeur !== ESPACES[la]) return null;
        continue;
      }
      if (pa === "xml" && la === "space" && /^(default|preserve)$/.test(valeur)) continue;
      if (pa !== null && !(pa === "xlink" && la === "href")) return null;
      if (!ATTRIBUTS.has(la)) return null;
      // Un lien : seulement l'image intégrée d'un élément image, en PNG.
      if (la === "href") {
        if (nom !== "image" || !PNG_INTEGRE.test(valeur)) return null;
        continue;
      }
      if (!valeurSure(valeur)) return null;
    }
    // La racine dans l'espace de noms du SVG, déclaré.
    if (!racine && !vus.has("xmlns")) return null;
    // Une image sans son PNG intégré n'est rien.
    if (!dansEditeur && nom === "image" && !(vus.has("href") || vus.has("xlink:href"))) return null;
    racine = true;
    const element = { brut, nom, texte: "", ...(editeur && !pile.some((x) => x.retire !== undefined) ? { retire: debut } : {}) };
    if (ferme) {
      if (element.retire !== undefined) retraits.push([debut, i]);
      continue;
    }
    pile.push(element);
  }
  if (!commentaires() || i !== t.length) return null;
  let r = t;
  for (const [d, f] of retraits.sort((x, y) => y[0] - x[0])) r = r.slice(0, d) + r.slice(f);
  return r;
}

/** Un SVG sûr à servir depuis notre domaine (svgPropre). */
export const svgSur = (t) => svgPropre(t) !== null;

/**
 * Un SVG tel qu'il est gardé : sans la déclaration de document standard du SVG 1.1 (que la plupart portent, et qu'aucun
 * navigateur ne va chercher), ni commentaire. Une autre déclaration reste, et le SVG est refusé (svgPropre).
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
  const t = svgPropre(svgGarde(new TextDecoder("utf-8", { fatal: true }).decode(b)));
  return t !== null && !NOMME.test(t) ? { ext: "svg", octets: new TextEncoder().encode(t) } : null;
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
