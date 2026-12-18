#!/usr/bin/env node
// La garde des gestes (W13) : la table des gestes des workflows (atelier/gabarits/catalogue/_gestes.json) comparée aux listes
// d'outils vivantes du fournisseur, avant un déploiement du clone qui touche les gestes. Le relais écarte les outils dépréciés
// et refuse une liste de versions mêlées (relais/src, la lecture des outils) ; le pont refuse un outil absent et un chemin
// dont le premier nom n'est pas déclaré par l'outil (src/titulaire/workflows.ts, pont). Les essais tournent sur des listes
// écrites à la main (test/outils/<application>.json, plan 29 S3) : seule la liste vivante montre la dérive.
//
// À lancer à la main depuis clone/, avec la clé d'essai du projet de MEGGA chez le fournisseur, dans CLE_ESSAI ou dans
// ~/.config/megga/fournisseur-essai.env (une ligne CLE_ESSAI=…), jamais écrite ni affichée :
//   node outils/garde-gestes.mjs
// Lecture seule : la liste des outils de chaque application, page par page, dépréciés compris ; aucun outil exécuté, aucun
// compte connecté. Seules les correspondances qui portent une version (celles du fournisseur) sont comparées ; les autres
// (applications à clé, nos propres Workers, et l'application d'essai) sont dites et laissées.
// Sortie 0 : rien de bloquant ; 1 : au moins un problème bloquant ; 2 : la garde n'a pas pu lire (clé absente ou refusée,
// réseau, réponse illisible).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const URL_API = "https://backend.composio.dev/api/v3.1";
const TABLE = new URL("../../atelier/gabarits/catalogue/_gestes.json", import.meta.url);
export const DOSSIER_APPLICATIONS = new URL("../../atelier/gabarits/catalogue/_applications/", import.meta.url);
export const FICHIER_CLE = join(homedir(), ".config", "megga", "fournisseur-essai.env");
export const SLUG = /^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/;
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,500}$/;
const PAGES_MAX = 20;
/** Comme le relais : le nom d'un outil qu'il garde, la forme d'une version, et combien d'outils il garde au plus. */
export const OUTIL = /^[A-Za-z0-9_]{1,100}$/;
export const VERSION = /^[A-Za-z0-9._-]{1,40}$/;
const OUTILS_MAX = 1000;

const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * La règle du clone (commun/fournisseur.ts) : une clé du schéma d'entrée qui nomme le fournisseur, à tout niveau, et
 * l'instance n'offre pas l'outil (src/titulaire/tiers.ts, cleNommee). Le script copié sans le dossier (releve-structures.mjs
 * n'en prend que VERSION) prend le nom dans l'adresse de l'API.
 */
const REGLE = new URL("../commun/fournisseur.ts", import.meta.url);
const nommeFournisseur = existsSync(REGLE) ? (await import(REGLE.href)).nommeFournisseur : (t) => t.toLowerCase().includes(new URL(URL_API).hostname.split(".").at(-2));
export const cleNommee = (v) => !!v && typeof v === "object" && Object.entries(v).some(([k, w]) => nommeFournisseur(k) || cleNommee(w));

/**
 * Les fichiers des applications (atelier/gabarits/catalogue/_applications/<application>.json, lot S2a), lus tels quels :
 * par nom de fichier, son contenu. Le clone les relit à son chargement (commun/tables-applications.ts) ; la garde n'y lit
 * que les cellules et les noms des formes d'identifiants.
 */
export function lireApplications(dossier = DOSSIER_APPLICATIONS) {
  const applications = {};
  for (const f of readdirSync(dossier).filter((n) => n.endsWith(".json")).sort())
    applications[f.slice(0, -".json".length)] = JSON.parse(readFileSync(new URL(f, dossier), "utf8"));
  return applications;
}

// Les clés d'une correspondance (commun/gestes.ts, Correspondance), rangées par ce qu'elles portent. Une clé que la garde ne
// connaît pas est un problème bloquant : la garde est à compléter avant de conclure.

/**
 * Les noms des formes d'identifiants (« identifiants ») des fichiers des applications, sans doublon, dans l'ordre des noms
 * de fichiers puis de leurs clés : chacun, une clé de correspondance qui porte une liste de chemins.
 */
export const nomsDesFormes = (applications) => [...new Set(Object.values(applications).flatMap((f) => (objet(f?.identifiants) ? Object.keys(f.identifiants) : [])))];

/**
 * Des listes de chemins de l'outil : les textes libres, les entiers, et chaque forme d'identifiant des fichiers. Un script
 * copié sans le dossier (releve-structures.mjs n'en prend que VERSION) n'a aucune forme : chaque clé de forme lui est alors
 * inconnue, donc bloquante.
 */
export const LISTES_CHEMINS = Object.freeze(["libres", "entiers", ...(existsSync(DOSSIER_APPLICATIONS) ? nomsDesFormes(lireApplications()) : [])]);
/** Des objets dont les clés sont des chemins de l'outil. */
export const OBJETS_CHEMINS = Object.freeze(["constantes", "dates", "prefixes", "identite"]);
/**
 * Le reste : « champs » (ses valeurs sont des chemins) ; « cellules » (des champs du geste, le chemin est écrit dans le
 * fichier de l'application, atelier/gabarits/catalogue/_applications/<application>.json, « cellules ») ; « filtres » (des champs du geste) ; « coupe » et « version » (aucun chemin) ;
 * « grille » (lot A8 : des champs du geste, les chemins sont écrits dans le fichier de l'application, « grilles »).
 */
export const CLES_CONNUES = Object.freeze(["outil", "version", "champs", "cellules", "filtres", "coupe", "grille", ...LISTES_CHEMINS, ...OBJETS_CHEMINS]);

const premier = (chemin) => chemin.split(".")[0];

/** Un outil déprécié : le booléen de l'outil, celui de son bloc « deprecated », ou la marque dans ses étiquettes ou son nom. */
export const deprecie = (x) =>
  x?.is_deprecated === true ||
  x?.deprecated?.is_deprecated === true ||
  (Array.isArray(x?.tags) && x.tags.some((t) => typeof t === "string" && t.toLowerCase() === "deprecated")) ||
  (typeof x?.name === "string" && /\(deprecated\)/i.test(x.name));

/** Les cellules des fichiers des applications (« cellules ») : par application, l'outil d'écriture et le chemin de l'objet de la ligne. */
export function extraireCellules(applications) {
  const cellules = {};
  for (const [a, f] of Object.entries(applications))
    if (f?.cellules && typeof f.cellules.outil === "string" && typeof f.cellules.chemin === "string") {
      // W15 : la recherche (la formule) et la modification d'une ligne posent aussi leurs cellules, chacune sur son outil.
      const { recherche: r, modification: m } = f.cellules;
      const autres = {
        ...(typeof r?.outil === "string" && typeof r.formule === "string" ? { [r.outil]: r.formule } : {}),
        ...(typeof m?.outil === "string" && typeof m.chemin === "string" ? { [m.outil]: m.chemin } : {}),
      };
      cellules[a] = { outil: f.cellules.outil, chemin: f.cellules.chemin, ...(Object.keys(autres).length ? { autres } : {}) };
    } else if (objet(f?.grilles) && Object.keys(f.grilles).length) {
      // Lot A8 : les grilles (Google Sheets), par outil ; les cellules à `valeurs` (un ajout) ou `donnees` (une modification),
      // et la plage d'un ajout, posée elle aussi par le pont.
      const [[outil, g], ...reste] = Object.entries(f.grilles);
      const chemin = (x) => x?.valeurs ?? x?.donnees;
      const plages = Object.fromEntries(Object.entries(f.grilles).flatMap(([o, x]) => (typeof x?.plage === "string" ? [[o, x.plage]] : [])));
      cellules[a] = { outil, chemin: chemin(g), ...(reste.length ? { autres: Object.fromEntries(reste.map(([o, x]) => [o, chemin(x)])) } : {}), plages };
    } else {
      // W15 : une écriture contrôlée en « cellules » (Coda, update_row_by_id) reçoit les cellules dans son champ.
      const recues = Object.entries(objet(f?.ecritures_controlees) ? f.ecritures_controlees : {}).flatMap(([outil, champs]) =>
        Object.entries(objet(champs) ? champs : {}).filter(([, v]) => v === "cellules").map(([champ]) => [outil, champ]),
      );
      if (recues.length) {
        const [[outil, chemin], ...reste] = recues;
        cellules[a] = { outil, chemin, ...(reste.length ? { autres: Object.fromEntries(reste) } : {}) };
      }
    }
  return cellules;
}

/** Où une correspondance pose ses cellules : le chemin de la création, ou celui de son outil (W15), ou undefined. */
const cheminCellules = (c, cellule) =>
  !cellule ? undefined : cellule.outil === c.outil ? cellule.chemin : objet(cellule.autres) && Object.hasOwn(cellule.autres, c.outil) ? cellule.autres[c.outil] : undefined;

/** Les chemins que pose ou décrit une correspondance, chacun avec sa source ; les clés inconnues de la garde, à part. */
export function cheminsDe(c, cellule) {
  const chemins = [];
  for (const [champ, ch] of Object.entries(objet(c.champs) ? c.champs : {})) if (typeof ch === "string") chemins.push({ chemin: ch, source: "champs", champ });
  for (const k of LISTES_CHEMINS) for (const ch of Array.isArray(c[k]) ? c[k] : []) if (typeof ch === "string") chemins.push({ chemin: ch, source: k });
  for (const k of OBJETS_CHEMINS) for (const ch of Object.keys(objet(c[k]) ? c[k] : {})) chemins.push({ chemin: ch, source: k });
  const chemin = cheminCellules(c, cellule);
  if (c.cellules !== undefined && chemin) chemins.push({ chemin, source: "cellules" });
  const plage = c.grille !== undefined && objet(cellule?.plages) && Object.hasOwn(cellule.plages, c.outil) ? cellule.plages[c.outil] : undefined;
  if (plage) chemins.push({ chemin: plage, source: "grille" });
  return chemins;
}

/** Les outils vivants d'une liste, comme le relais les garde : un nom valable, non dépréciés. */
export const vivantsDe = (items) => items.filter((x) => typeof x?.slug === "string" && OUTIL.test(x.slug) && !deprecie(x));

/**
 * La comparaison, sans réseau. `table` : le contenu de _gestes.json ; `listes` : par application, les outils tels que la liste
 * du fournisseur les rend, dépréciés compris ; `cellules` : extraireCellules(lireApplications()) ; `vues` : pour une application
 * de plus de OUTILS_MAX outils vivants, les noms que le relais lit (ses cinq pages). Rend, par correspondance, ses problèmes
 * (bloquants) et ses informations ; par application, les siens ; et les applications laissées faute de version.
 */
export function comparer(table, listes, cellules = {}, vues = {}) {
  const correspondances = [];
  const laissees = {};
  const lues = new Map();
  for (const [geste, g] of Object.entries(table?.gestes ?? {})) {
    const requisGeste = new Set(Array.isArray(g?.entree?.required) ? g.entree.required : []);
    for (const [application, c] of Object.entries(g?.applications ?? {})) {
      if (typeof c?.version !== "string") {
        laissees[application] = (laissees[application] ?? 0) + 1;
        continue;
      }
      lues.set(application, new Set([...(lues.get(application) ?? []), c.version]));
      const r = { geste, application, outil: c.outil, problemes: [], infos: [] };
      correspondances.push(r);
      const inconnues = Object.keys(c).filter((k) => !CLES_CONNUES.includes(k));
      if (inconnues.length) r.problemes.push(`clé de correspondance que la garde ne lit pas : ${inconnues.join(", ")}`);
      const cellule = Object.hasOwn(cellules, application) ? cellules[application] : undefined;
      if (c.cellules !== undefined && !cellule) r.problemes.push("cellules sans chemin trouvé dans le fichier de l'application (_applications, « cellules »)");
      if (c.cellules !== undefined && cellule && !cheminCellules(c, cellule)) r.problemes.push(`cellules écrites pour ${cellule.outil}, pas pour cet outil`);
      const items = Array.isArray(listes?.[application]) ? listes[application] : [];
      // Un même nom deux fois : la version vivante l'emporte sur la dépréciée.
      const memes = items.filter((x) => x?.slug === c.outil);
      const x = memes.find((m) => !deprecie(m)) ?? memes[0];
      if (!x) {
        r.problemes.push("outil absent de la liste");
        continue;
      }
      if (deprecie(x)) r.problemes.push("outil déprécié : le relais l'écarte");
      else if (Array.isArray(vues?.[application]) && vivantsDe(items).length > OUTILS_MAX && !vues[application].includes(c.outil))
        r.problemes.push(`outil hors des ${OUTILS_MAX} que lit le relais`);
      const schema = objet(x.input_parameters) ? x.input_parameters : {};
      if (cleNommee(schema)) r.problemes.push("schéma d'entrée avec une clé qui nomme le fournisseur : l'instance n'offre pas l'outil");
      const proprietes = new Set(Object.keys(objet(schema.properties) ? schema.properties : {}));
      const chemins = cheminsDe(c, cellule);
      const inconnus = new Map();
      for (const { chemin, source } of chemins) {
        const p = premier(chemin);
        if (!proprietes.has(p)) inconnus.set(p, [...(inconnus.get(p) ?? []), source]);
      }
      for (const [p, sources] of inconnus) r.problemes.push(`champ inconnu de l'outil : ${p} (${[...new Set(sources)].join(", ")})`);
      const poses = new Set(chemins.map(({ chemin }) => premier(chemin)));
      const requis = Array.isArray(schema.required) ? schema.required.filter((k) => typeof k === "string") : [];
      for (const k of requis) {
        if (!poses.has(k)) {
          r.problemes.push(`champ requis par l'outil, jamais posé : ${k}`);
          continue;
        }
        // Posé seulement par un champ facultatif du geste : l'appel part sans lui quand le titulaire ne le donne pas.
        const sources = chemins.filter(({ chemin }) => premier(chemin) === k);
        const toujours = sources.some(({ source, champ }) => source !== "champs" || requisGeste.has(champ));
        if (!toujours) {
          const champs = [...new Set(sources.map(({ champ }) => champ))];
          r.infos.push(`champ requis par l'outil, posé seulement si le geste reçoit ${champs.join(" ou ")} : ${k}`);
        }
      }
    }
  }
  const applications = [];
  for (const [application, dansTable] of [...lues].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const a = { application, problemes: [], infos: [] };
    const vivants = vivantsDe(Array.isArray(listes?.[application]) ? listes[application] : []);
    // Comme le relais : une seule version pour tous les outils vivants (ou aucune nulle part).
    const versions = [...new Set(vivants.map((x) => (typeof x.version === "string" && VERSION.test(x.version) && x.version.toLowerCase() !== "latest" ? x.version : "")))];
    if (versions.length > 1) a.problemes.push(`versions mêlées dans la liste : ${versions.map((v) => v || "sans version").sort().join(", ")} ; le relais la refuse`);
    // L'écart de version, pour information : l'appel prend la version de la liste, la table n'en garde qu'une note.
    const ecarts = versions.length === 1 && versions[0] ? [...dansTable].filter((v) => v !== versions[0]).sort() : [];
    if (ecarts.length) a.infos.push(`version ${ecarts.join(", ")} dans la table, ${versions[0]} dans la liste ; l'appel prend celle de la liste`);
    if (vivants.length > OUTILS_MAX) a.infos.push(`${vivants.length} outils vivants : le relais en lit ${OUTILS_MAX} au plus`);
    if (a.problemes.length || a.infos.length) applications.push(a);
  }
  const bloquants = [...correspondances, ...applications].reduce((n, x) => n + x.problemes.length, 0);
  const informations = [...correspondances, ...applications].reduce((n, x) => n + x.infos.length, 0);
  return { correspondances, applications, laissees, lues: lues.size, bloquants, informations };
}

/** Le compte rendu : une ligne par correspondance, ses remarques dessous, les listes, les laissées, puis le bilan. */
export function rendre(res) {
  const lignes = [];
  for (const r of res.correspondances) {
    lignes.push(`${r.geste} · ${r.application} · ${r.outil} : ${r.problemes.length ? "à corriger" : "bon"}`);
    for (const p of r.problemes) lignes.push(`  bloquant : ${p}`);
    for (const i of r.infos) lignes.push(`  information : ${i}`);
  }
  for (const a of res.applications) {
    lignes.push(`liste de ${a.application} :`);
    for (const p of a.problemes) lignes.push(`  bloquant : ${p}`);
    for (const i of a.infos) lignes.push(`  information : ${i}`);
  }
  const laissees = Object.entries(res.laissees).sort(([a], [b]) => (a < b ? -1 : 1));
  if (laissees.length) lignes.push(`Sans version, non comparées (applications à clé ou d'essai) : ${laissees.map(([a, n]) => `${a} (${n})`).join(", ")}.`);
  const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  lignes.push(
    `Bilan : ${pluriel(res.correspondances.length, "correspondance")} sur ${pluriel(res.lues, "application")}, ${pluriel(res.bloquants, "problème")} ${res.bloquants > 1 ? "bloquants" : "bloquant"}, ${pluriel(res.informations, "information")}.`,
  );
  return lignes.join("\n");
}

export class Illisible extends Error {}

/** La clé d'essai : l'environnement d'abord, sinon le fichier. Jamais affichée. */
export function lireCle() {
  const env = (process.env.CLE_ESSAI ?? "").trim();
  if (env) return env;
  let texte = "";
  try {
    texte = readFileSync(FICHIER_CLE, "utf8");
  } catch {
    return "";
  }
  const m = texte.match(/^\s*(?:export\s+)?CLE_ESSAI\s*=\s*(.*)$/m);
  return m ? m[1].trim().replace(/^(["'])(.*)\1$/, "$2") : "";
}

/**
 * La liste des outils d'une application, page par page. `commeLeRelais` : sans les dépréciés et cinq pages au plus, comme le
 * relais la lit ; sinon toute la liste, dépréciés compris.
 */
export async function lireListe(cle, application, commeLeRelais = false) {
  if (!SLUG.test(application)) throw new Illisible(`${application} : nom d'application invalide`);
  const items = [];
  let curseur;
  for (let page = 0; ; page++) {
    if (commeLeRelais && page >= OUTILS_MAX / 200) break;
    if (page >= PAGES_MAX) throw new Illisible(`${application} : plus de ${PAGES_MAX} pages d'outils`);
    const q = new URLSearchParams({ toolkit_slug: application, limit: "200", include_deprecated: String(!commeLeRelais), ...(curseur ? { cursor: curseur } : {}) });
    let r;
    try {
      r = await fetch(`${URL_API}/tools?${q}`, { headers: { "x-api-key": cle, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      throw new Illisible(`${application} : liste injoignable (${e?.name ?? "erreur"})`);
    }
    if (r.status === 401 || r.status === 403) throw new Illisible(`clé d'essai refusée (${r.status})`);
    if (!r.ok) throw new Illisible(`${application} : la liste a répondu ${r.status}`);
    const c = await r.json().catch(() => null);
    if (!objet(c) || !Array.isArray(c.items)) throw new Illisible(`${application} : liste illisible`);
    items.push(...c.items);
    curseur = typeof c.next_cursor === "string" && CURSEUR.test(c.next_cursor) ? c.next_cursor : undefined;
    if (!curseur) break;
  }
  return items;
}

async function principal() {
  const cle = lireCle();
  if (cle.length < 8) {
    console.error(`Clé d'essai absente : CLE_ESSAI dans l'environnement, ou une ligne CLE_ESSAI=… dans ${FICHIER_CLE}.`);
    process.exit(2);
  }
  const table = JSON.parse(readFileSync(TABLE, "utf8"));
  const cellules = extraireCellules(lireApplications());
  const applications = new Set();
  for (const g of Object.values(table.gestes ?? {})) for (const [a, c] of Object.entries(g?.applications ?? {})) if (typeof c?.version === "string") applications.add(a);
  const listes = {};
  const vues = {};
  for (const a of [...applications].sort()) {
    listes[a] = await lireListe(cle, a);
    // Au-delà de ce que le relais garde, ce qu'il lit vraiment.
    if (vivantsDe(listes[a]).length > OUTILS_MAX) vues[a] = (await lireListe(cle, a, true)).map((x) => x?.slug);
  }
  const res = comparer(table, listes, cellules, vues);
  console.log(rendre(res));
  process.exit(res.bloquants ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`)
  principal().catch((e) => {
    console.error(e instanceof Illisible ? `Garde impossible : ${e.message}.` : e.message);
    process.exit(2);
  });
