#!/usr/bin/env node
// Le relevé des structures (S7, plan 29) : sur un compte d'essai d'une application, appelle ses outils et n'enregistre que la
// STRUCTURE de chaque réponse (outils/anonymisation.mjs), dans clone/test/schemas/<application>.json, avec les schémas d'entrée et
// de sortie de l'outil. Le fichier entre dans le dépôt public : il ne porte aucune valeur d'une réponse réelle.
//
// À lancer à la main depuis clone/ :
//   node outils/releve-structures.mjs --application hubspot --a-blanc    # le plan : ce qui serait appelé ; n'appelle aucun outil
//   node outils/releve-structures.mjs --application hubspot              # les lectures
//   node outils/releve-structures.mjs --application hubspot --autoriser A,B   # les lectures, et les outils A et B
//   --autoriser A,B     des écritures, ou des outils au nom ambigu, que l'opérateur nomme un à un (jamais un outil du plancher)
//   --seulement A,B     seuls ces outils sont appelés ; une écriture ou un ambigu doit être aussi dans --autoriser
//   --arguments <fichier>  (avec --seulement) les vrais arguments de ces outils, {"<outil>": {"<champ>": …}}, droits 600, hors du
//                       dépôt : un identifiant, un nom du compte d'essai. Sans lui, ils sont faits du seul schéma d'entrée
//   --sortie <dossier>  autre dossier que test/schemas ; --liste <fichier>  (avec --a-blanc) une liste d'outils écrite à la main
//   --delai <ms>  --plafond <octets>  --pause <ms>  --max-outils <n>
//   --voie cle|fournisseur   la voie de l'application ; d'office « cle » pour une application déclarée à clé (la section « cle » de
//                       _applications/<application>.json) sans correspondance du fournisseur de connexions dans _gestes.json,
//                       « fournisseur » pour une autre ; à préciser pour une application des deux voies (Stripe, Notion)
// À blanc, le script lit tout de même la liste des outils de l'application avec la clé d'essai (lecture seule, comme la garde des
// gestes) ; avec --liste, il ne lit rien. Aucun outil n'est appelé et le compte n'est pas lu.
// La clé d'essai : CLE_ESSAI ou ~/.config/megga/fournisseur-essai.env (comme la garde des gestes). Le compte d'essai :
// ~/.config/megga/releve-comptes.json, {"<application>": {"utilisateur": "…", "compte": "…"}}, droits 600. Ni la clé ni le compte ne
// sont écrits ni affichés, et aucune valeur d'une réponse non plus : seuls sortent le nom d'un outil, son état, une classe d'erreur
// et le nombre de clés fabriquées.
// Une application à clé se relève par la seconde voie (outils/releve-cle.mjs) : le code des Workers d'applications tourne sur
// le Mac, la clé d'essai se lit dans ~/.config/megga/releve-cles.json (droits 600), et la liste vient du moteur, sans clé à blanc.
// Avant tout appel réel, le script rejoue l'auto-contrôle de l'anonymisation et lance anonymisation.test.mjs ; s'ils échouent,
// il sort en 2 sans rien appeler.
// Sortie 0 : relevé écrit (ou plan montré) ; 1 : un fichier refusé par la dernière vérification de forme ; 2 : le relevé n'a pas
// pu se faire (clé, compte, essai d'anonymisation, réseau, argument).

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ErreurAnonymisation, ErreurForme, anonymiser, autoControle, classeChaine, cleSuspecte, clesFabriquees, estAnonymise, nomsDePropriete, verifierForme } from "./anonymisation.mjs";
import { DOSSIER_APPLICATIONS, FICHIER_CLE, Illisible, OUTIL, SLUG, URL_API, VERSION, deprecie, lireCle, lireListe, vivantsDe } from "./garde-gestes.mjs";

// Les sorties du script, prises au chargement : le code des Workers d'applications (seconde voie) fait taire la console.
const ecrireLigne = console.log.bind(console);
const ecrireErreur = console.error.bind(console);

const DOSSIER_SCHEMAS = new URL("../test/schemas/", import.meta.url);
const TABLE_GESTES = new URL("../../atelier/gabarits/catalogue/_gestes.json", import.meta.url);
const FICHIER_COMPTES = join(homedir(), ".config", "megga", "releve-comptes.json");
const ESSAI = fileURLToPath(new URL("./anonymisation.test.mjs", import.meta.url));
const MARQUE = "releve-megga";
const VERSION_FORMAT = 2;
const IDENTIFIANT = /^[A-Za-z0-9_-]{1,100}$/;
const TAILLE_FICHIER_MAX = 8 << 20;

/** Le format des appels d'outil de l'API : le seul endroit où ses chemins et ses noms de champs sont écrits. */
export const API = Object.freeze({
  chemin: (outil) => `${URL_API}/tools/execute/${outil}`,
  entete: "x-api-key",
  corps: (d) => ({ user_id: d.utilisateur, connected_account_id: d.compte, arguments: d.arguments, ...(d.version ? { version: d.version } : {}) }),
  lire: (c) => ({ utilisateur: c?.user_id, compte: c?.connected_account_id, arguments: c?.arguments, version: c?.version }),
  codesCompte: Object.freeze([1706, 1810, 1812, 1824]),
});

/** Pourquoi un outil n'a pas de réponse relevée. Fermée : le fichier n'en porte aucune autre. */
export const RAISONS = Object.freeze([
  "exclue_plancher",
  "ambigue",
  "non_autorisee",
  "ecriture_non_nommee",
  "arguments_indevinables",
  "plafond",
  "erreur_arguments",
  "erreur_outil",
  "erreur_reseau",
  "trop_grande",
  "illisible",
]);
const GENRES = ["lecture", "ecriture", "ambigu", "plancher"];

// ---- quels outils appeler -----------------------------------------------------------------------------------------------

const LECTURES = new Set(["list", "get", "search", "find", "fetch", "retrieve", "read", "query", "lookup", "count", "show", "describe", "view", "browse"]);
/** Des verbes d'écriture, comme mots entiers. */
const ECRITURES = new Set(["create", "add", "update", "edit", "patch", "set", "upsert", "insert", "append", "modify", "rename", "move", "assign", "tag", "untag", "mark", "complete", "reopen", "log", "duplicate", "clone", "copy", "upload", "put", "write", "save"]);
/** Les plus longs, cherchés aussi à l'intérieur des mots collés. */
const ECRITURES_RACINES = ["create", "update", "upsert", "insert", "append", "modify", "rename", "upload", "duplicate"];
/** Des actions dont on ne sait pas l'effet : jamais une lecture, jamais appelées sans le nom de l'opérateur. */
const ACTIONS = new Set(["run", "rerun", "execute", "exec", "start", "stop", "restart", "retry", "apply", "submit", "import", "export", "enroll", "subscribe", "unsubscribe", "sync", "reset", "rotate", "generate", "convert", "share", "grant", "approve", "reject", "accept", "decline", "schedule", "book", "claim", "lock", "unlock", "activate", "pause", "resume", "install", "uninstall", "connect", "disconnect", "link", "unlink", "follow", "unfollow", "like", "react", "vote", "call", "dial", "print", "sql"]);
/** Des mots de liaison : un nom qui en porte fait plus d'une chose ou n'en dit pas assez ; jamais une lecture appelée d'office. */
const LIAISONS = new Set(["and", "or", "then", "to", "with", "by", "from", "into", "replace"]);
/**
 * Le plancher du plan : payer, signer, supprimer, envoyer, en masse ou en campagne. Une de ces racines, n'importe où dans le nom
 * (aussi à l'intérieur d'un mot, aussi dans des mots collés) : l'outil n'est jamais appelé, même pour une lecture. Dans le doute,
 * le plancher.
 */
const RACINES_PLANCHER = ["send", "delet", "remov", "destroy", "purg", "eras", "wipe", "trash", "drop", "void", "pay", "sign", "envelope", "refund", "charge", "transfer", "payout", "withdraw", "capture", "redeem", "checkout", "campaign", "broadcast", "bulk", "batch", "mass", "blast", "newsletter"];
/**
 * Les gestes qui atteignent une vraie personne ou qui se défont mal. Ceux-là sont des verbes : au plancher n'importe où dans le
 * nom, même sous un verbe de lecture (« chercher puis archiver »).
 */
const RACINES_GESTES = ["reply", "forward", "publish", "invite", "notify", "dispatch", "trigger", "cancel", "merge", "finalize", "revoke", "deactivate", "disable", "archive", "transition"];
/** Ceux-là sont aussi des noms (lister des messages, des commentaires se lit) : au plancher dès que le nom n'est pas une lecture. */
const RACINES_GESTES_NOMS = ["post", "comment", "message", "sms", "email", "mail"];

/** Les mots d'un nom d'outil, en minuscules, sans le nom de l'application au début. */
export function jetons(outil, application) {
  const t = outil
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((x) => x.toLowerCase());
  const app = application.replace(/_/g, "");
  let acc = "";
  let i = 0;
  while (i < t.length && acc.length < app.length && app.startsWith(acc + t[i])) acc += t[i++];
  return acc === app && acc ? t.slice(i) : t;
}

/**
 * Ce qu'est un outil : « plancher » (jamais appelé), « lecture », « ecriture » (appelée seulement nommée), ou « ambigu » (tout
 * le reste : appelé seulement nommé). Une lecture, appelée d'office, doit réunir quatre conditions : son premier mot après
 * l'application est un verbe de lecture ; ses étiquettes portent readOnlyHint ; aucun mot d'écriture, d'action ou du plancher
 * n'apparaît dans son nom ; son nom ne porte aucun mot de liaison (and, or, then, to, with, by, from, into, replace). Un
 * catalogue sans étiquettes n'a donc aucune lecture d'office.
 */
export function genreDe(x, application) {
  const nom = String(x?.slug ?? "");
  const mots = jetons(nom, application);
  const reste = mots.join("");
  const tags = Array.isArray(x?.tags) ? x.tags.filter((t) => typeof t === "string") : [];
  if (tags.includes("destructiveHint") || [...RACINES_PLANCHER, ...RACINES_GESTES].some((r) => reste.includes(r))) return "plancher";
  const ecrit = mots.some((m) => ECRITURES.has(m)) || ECRITURES_RACINES.some((r) => reste.includes(r));
  const agit = mots.some((m) => ACTIONS.has(m));
  const verbeLecture = LECTURES.has(mots[0]) && !ecrit && !agit;
  if (!verbeLecture && RACINES_GESTES_NOMS.some((r) => reste.includes(r))) return "plancher";
  const ecritParTags = tags.some((t) => t === "createHint" || t === "updateHint");
  const lie = mots.some((m) => LIAISONS.has(m));
  if (verbeLecture && !lie && !ecritParTags && tags.includes("readOnlyHint")) return "lecture";
  if (ecrit) return tags.includes("readOnlyHint") ? "ambigu" : "ecriture";
  return "ambigu";
}

/** Du moins au plus strict : une lecture est appelée d'office, une écriture et un ambigu seulement nommés, le plancher jamais. */
const RANG = Object.freeze({ lecture: 0, ecriture: 1, ambigu: 2, plancher: 3 });
const connu = (g) => (Object.hasOwn(RANG, g) ? g : "plancher");
const plusStrict = (a, b) => (RANG[connu(a)] >= RANG[connu(b)] ? connu(a) : connu(b));

/**
 * Appeler cet outil ou non, et pourquoi. Le plancher n'est jamais levé. Une lecture est appelée ; une écriture ou un ambigu
 * seulement si l'opérateur le nomme dans `autoriser`. `seulement` limite aux outils nommés, sans rien lever d'autre. `genreVoie` : le
 * classement d'une autre voie (releve-cle.mjs) ; le genre retenu est le plus strict des deux, le sien et celui lu dans le nom
 * (genreDe) : une lecture pour la voie que le nom laisse ambiguë reste ambiguë, et le plancher passe toujours.
 */
export function decider(x, application, { autoriser = [], seulement = [] } = {}, genreVoie = genreDe) {
  const parNom = genreDe(x, application);
  const genre = genreVoie === genreDe ? parNom : plusStrict(parNom, genreVoie(x, application));
  const nom = x.slug;
  if (genre === "plancher") return { appeler: false, genre, raison: "exclue_plancher" };
  if (seulement.length && !seulement.includes(nom)) return { appeler: false, genre, raison: "non_autorisee" };
  if (genre === "lecture" || autoriser.includes(nom)) return { appeler: true, genre };
  return { appeler: false, genre, raison: genre === "ecriture" ? "ecriture_non_nommee" : "ambigue" };
}

// ---- les schémas, réduits, et les arguments d'essai --------------------------------------------------------------------

const TYPES = new Set(["string", "number", "integer", "boolean", "array", "object", "null"]);
const NOM_PROPRIETE = /^[A-Za-z_$][A-Za-z0-9_$.@:-]{0,99}$/;
const BORNES_SCHEMA = ["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems"];
const PROFONDEUR_SCHEMA = 10;
const objet = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Un nom de propriété qu'un schéma peut porter : la forme d'un nom de champ, jamais celle d'une donnée. */
const nomSur = (k) => typeof k === "string" && NOM_PROPRIETE.test(k) && k !== "__proto__" && !cleSuspecte(k);
/** Une valeur d'énumération qui ne ressemble pas à une donnée : un mot de code (minuscules, majuscules, camelCase), court, texte. */
const CODE = /^(?:[a-z0-9]+(?:[_.:-][a-z0-9]+)*|[A-Z0-9]+(?:[_.:-][A-Z0-9]+)*|[a-z]+(?:[A-Z][a-z0-9]+)+)$/;
const valeurSure = (v) => {
  if (typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= 1_000_000 && String(v).length <= 12;
  return typeof v === "string" && v.length <= 40 && CODE.test(v) && (v.match(/\d/g) ?? []).length <= 3 && classeChaine(v) === "texte";
};
const enumSure = (e) => Array.isArray(e) && e.length > 0 && e.length <= 100 && e.every(valeurSure);
const borneSure = (v) => Number.isFinite(v) && Math.abs(v) <= 1_000_000;

/**
 * Un schéma d'un outil, réduit à ce qui décrit la forme : ni description, ni exemple, ni valeur par défaut. Une énumération ou
 * une borne qui ressemble à une donnée (e-mail, nom propre, nombre long) est retirée ; un nom de propriété qui en a la forme aussi.
 */
export function reduireSchema(s, profondeur = 0) {
  if (!objet(s) || profondeur > PROFONDEUR_SCHEMA) return null;
  const r = {};
  if (typeof s.type === "string" && TYPES.has(s.type)) r.type = s.type;
  else if (Array.isArray(s.type) && s.type.length <= 7 && s.type.every((t) => TYPES.has(t))) r.type = [...s.type];
  if (typeof s.format === "string" && /^[a-z0-9-]{1,40}$/.test(s.format)) r.format = s.format;
  if (s.nullable === true) r.nullable = true;
  if (typeof s.additionalProperties === "boolean") r.additionalProperties = s.additionalProperties;
  for (const k of BORNES_SCHEMA) if (borneSure(s[k])) r[k] = s[k];
  if (enumSure(s.enum)) r.enum = [...s.enum];
  if (Array.isArray(s.required)) r.required = s.required.filter(nomSur).sort();
  if (objet(s.properties)) {
    const p = {};
    for (const k of Object.keys(s.properties).sort().slice(0, 200)) {
      if (!nomSur(k)) continue;
      const v = reduireSchema(s.properties[k], profondeur + 1);
      if (v) p[k] = v;
    }
    r.properties = p;
  }
  const items = reduireSchema(s.items, profondeur + 1);
  if (items) r.items = items;
  for (const k of ["oneOf", "anyOf", "allOf"]) {
    if (!Array.isArray(s[k])) continue;
    const l = s[k].slice(0, 20).map((v) => reduireSchema(v, profondeur + 1)).filter(Boolean);
    if (l.length) r[k] = l;
  }
  return r;
}

/** Le schéma réduit est-il dans le format, avec les mêmes contrôles sur ses valeurs ? Lève ErreurForme. */
export function verifierSchema(s, profondeur = 0) {
  const refus = () => {
    throw new ErreurForme("schema");
  };
  if (!objet(s) || profondeur > PROFONDEUR_SCHEMA) refus();
  const permis = new Set(["type", "format", "nullable", "additionalProperties", "enum", "required", "properties", "items", "oneOf", "anyOf", "allOf", ...BORNES_SCHEMA]);
  for (const k of Object.keys(s)) if (!permis.has(k)) refus();
  if (s.type !== undefined && !(typeof s.type === "string" ? TYPES.has(s.type) : Array.isArray(s.type) && s.type.every((t) => TYPES.has(t)))) refus();
  if (s.format !== undefined && !(typeof s.format === "string" && /^[a-z0-9-]{1,40}$/.test(s.format))) refus();
  if (s.nullable !== undefined && s.nullable !== true) refus();
  if (s.additionalProperties !== undefined && typeof s.additionalProperties !== "boolean") refus();
  for (const k of BORNES_SCHEMA) if (s[k] !== undefined && !borneSure(s[k])) refus();
  if (s.enum !== undefined && !enumSure(s.enum)) refus();
  if (s.required !== undefined && !(Array.isArray(s.required) && s.required.every(nomSur))) refus();
  if (s.properties !== undefined) {
    if (!objet(s.properties) || Object.keys(s.properties).length > 200) refus();
    for (const [k, v] of Object.entries(s.properties)) {
      if (!nomSur(k)) refus();
      verifierSchema(v, profondeur + 1);
    }
  }
  if (s.items !== undefined) verifierSchema(s.items, profondeur + 1);
  for (const k of ["oneOf", "anyOf", "allOf"])
    if (s[k] !== undefined) {
      if (!Array.isArray(s[k]) || s[k].length > 20) refus();
      for (const v of s[k]) verifierSchema(v, profondeur + 1);
    }
}

/** Les noms que les schémas d'un outil déclarent : la liste fermée, avec CLES_COURANTES, des clés que sa réponse peut garder. */
const clesDeSchemas = (entree, sortie, enPlus = []) => new Set([...nomsDePropriete(entree), ...nomsDePropriete(sortie), ...enPlus]);

const NOM_COUPE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
/**
 * Les noms que MEGGA déclare dans les coupes d'une application (`coupes.<coupe>.chemins` et `exiges` de
 * _applications/<application>.json), par outil : des noms de clés, jamais une valeur. Pour la seule voie à clé (releve-cle.mjs),
 * dont les outils n'ont pas de schéma de sortie, ils s'ajoutent à la liste fermée d'un outil (relever, ecrireReleve, l'option
 * `coupes`), pour que le contrôle des coupes (29-essais-comptes.md, 1.3) se fasse. La première voie ne les prend pas. Une
 * application sans fichier n'en a aucun.
 */
export function clesDesCoupes(application, dossier = DOSSIER_APPLICATIONS) {
  let f;
  try {
    f = JSON.parse(readFileSync(new URL(`${application}.json`, dossier), "utf8"));
  } catch {
    return {};
  }
  const parOutil = {};
  for (const c of Object.values(objet(f?.coupes) ? f.coupes : {})) {
    if (!objet(c) || typeof c.outil !== "string") continue;
    const noms = (parOutil[c.outil] ??= new Set());
    for (const chemin of [...(Array.isArray(c.chemins) ? c.chemins : []), ...(Array.isArray(c.exiges) ? c.exiges : [])])
      if (typeof chemin === "string") for (const m of chemin.split(".")) if (NOM_COUPE.test(m.replace(/\[\]$/, ""))) noms.add(m.replace(/\[\]$/, ""));
  }
  return Object.fromEntries(Object.entries(parOutil).map(([k, v]) => [k, [...v].sort()]));
}
const enPlusDe = (coupes, outil) => (Object.hasOwn(coupes, outil) ? coupes[outil] : []);

const MOTS_MARQUE = /^(?:name|title|subject|summary|label)$/i;
const MOTS_BORNE = /^(?:limit|per_page|page_size|pagesize|max_results|maxresults|count|top)$/i;

/** Une valeur d'essai évidente pour un champ, faite de son seul schéma. Jamais lue d'ailleurs. `ctx.indevinable` : une énumération ou un booléen requis. */
function valeurEssai(s, nom, profondeur, ctx) {
  if (!objet(s) || profondeur > 6) return MARQUE;
  if (Array.isArray(s.enum) && s.enum.length) {
    ctx.indevinable = true;
    return s.enum[0];
  }
  for (const k of ["oneOf", "anyOf", "allOf"]) if (Array.isArray(s[k]) && s[k].length) return valeurEssai(s[k][0], nom, profondeur + 1, ctx);
  const type = Array.isArray(s.type) ? (s.type.find((t) => t !== "null") ?? "string") : (s.type ?? (objet(s.properties) ? "object" : "string"));
  switch (type) {
    case "integer":
    case "number": {
      let v = Number.isFinite(s.minimum) ? Math.max(1, s.minimum) : 1;
      if (Number.isFinite(s.maximum)) v = Math.min(v, s.maximum);
      return v;
    }
    case "boolean":
      ctx.indevinable = true;
      return false;
    case "array":
      return [valeurEssai(s.items, nom, profondeur + 1, ctx)];
    case "object": {
      const o = {};
      for (const k of Array.isArray(s.required) ? s.required : []) if (nomSur(k) && objet(s.properties) && Object.hasOwn(s.properties, k)) o[k] = valeurEssai(s.properties[k], k, profondeur + 1, ctx);
      return o;
    }
    default: {
      if (s.format === "date-time") return "2026-01-01T00:00:00Z";
      if (s.format === "date") return "2026-01-01";
      if (s.format === "email" || /e-?mail/i.test(nom)) return `${MARQUE}@exemple.test`;
      if (s.format === "uri" || s.format === "url" || /(?:^|_)(?:url|link|website)$/i.test(nom)) return `https://exemple.test/${MARQUE}`;
      if (s.format === "uuid") return "00000000-0000-4000-8000-000000000000";
      if (/phone/i.test(nom)) return "+99900000000";
      return MARQUE;
    }
  }
}

/**
 * Les arguments d'un appel, faits du seul schéma d'entrée : les champs requis, des valeurs évidentes, « releve-megga » pour un
 * texte. Une écriture marque aussi son nom, son titre ou son sujet quand le schéma les connaît ; une lecture borne sa page à 1.
 * `indevinable` : un champ requis à valeurs fermées (énumération) ou un booléen requis, qu'on ne devine pas pour autre chose
 * qu'une lecture ; l'appelant ne fait alors pas l'appel.
 */
export function fabriquerArguments(schema, genre) {
  const s = objet(schema) ? schema : {};
  const p = objet(s.properties) ? s.properties : {};
  const a = {};
  const ctx = { indevinable: false };
  for (const k of Array.isArray(s.required) ? s.required : []) if (nomSur(k) && Object.hasOwn(p, k)) a[k] = valeurEssai(p[k], k, 0, ctx);
  for (const [k, v] of Object.entries(p)) {
    if (!nomSur(k) || Object.hasOwn(a, k) || !objet(v)) continue;
    const type = Array.isArray(v.type) ? v.type[0] : v.type;
    if (MOTS_BORNE.test(k) && (type === "integer" || type === "number")) a[k] = Math.max(1, Number.isFinite(v.minimum) ? v.minimum : 1);
    else if (genre === "ecriture" && MOTS_MARQUE.test(k) && (type === "string" || type === undefined) && !Array.isArray(v.enum)) a[k] = MARQUE;
  }
  return { arguments: a, indevinable: genre !== "lecture" && ctx.indevinable };
}

// ---- l'appel -------------------------------------------------------------------------------------------------------------

async function lireBorne(r, max) {
  const lecteur = r.body?.getReader();
  if (!lecteur) {
    const t = await r.text();
    return t.length > max ? null : t;
  }
  const morceaux = [];
  let n = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await lecteur.cancel().catch(() => {});
      return null;
    }
    morceaux.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(morceaux));
}

/**
 * Un appel d'outil, au nom du compte d'essai. Rend le statut et le corps analysé, ou une classe : « reseau »,
 * « trop_grande », « illisible ». Rien n'en est écrit ni affiché ici.
 */
export async function executer(cle, d, { fetch = globalThis.fetch, delai = 30_000, plafond = 1 << 20 } = {}) {
  if (!OUTIL.test(d.outil) || !IDENTIFIANT.test(d.utilisateur) || !IDENTIFIANT.test(d.compte)) throw new Illisible("demande invalide");
  let r;
  try {
    r = await fetch(API.chemin(d.outil), {
      method: "POST",
      headers: { [API.entete]: cle, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(API.corps(d)),
      redirect: "error",
      signal: AbortSignal.timeout(delai),
    });
  } catch {
    return { classe: "reseau" };
  }
  let texte;
  try {
    texte = await lireBorne(r, plafond);
  } catch {
    return { statut: r.status, classe: "reseau" };
  }
  if (texte === null) return { statut: r.status, classe: "trop_grande" };
  try {
    return { statut: r.status, corps: JSON.parse(texte) };
  } catch {
    return { statut: r.status, classe: "illisible" };
  }
}

export class Arret extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** Ce que dit un appel : des données à réduire, une raison de ne pas relever, ou l'arrêt du relevé (clé ou compte). */
export function interpreter(res) {
  if (res.classe === "reseau") return { raison: "erreur_reseau" };
  if (res.statut === 401 || res.statut === 403) throw new Arret("cle_refusee");
  const e = objet(res.corps?.error) ? res.corps.error : {};
  if (API.codesCompte.includes(Number(e.code))) throw new Arret("compte");
  if (res.classe === "trop_grande") return { raison: "trop_grande" };
  if (res.classe === "illisible") return { raison: "illisible" };
  if (res.statut === 400 || res.statut === 422) return { raison: "erreur_arguments" };
  if (res.statut === 408 || res.statut === 429 || res.statut >= 500) return { raison: "erreur_reseau" };
  if (res.statut !== 200) return { raison: "erreur_outil" };
  if (!objet(res.corps) || res.corps.successful !== true) return { raison: "erreur_outil" };
  return { donnees: res.corps.data ?? null };
}

// ---- le relevé d'une application ----------------------------------------------------------------------------------------

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Relever les outils d'une liste. `appeler(outil, arguments)` rend ce que rend executer(). Un outil non appelé garde ses schémas
 * et une réponse « non relevée ». Rend, par nom d'outil, {genre, entree, sortie, reponse} ; seule une forme sortie de
 * anonymiser() entre dans `reponse`, avec pour liste fermée de clés les noms des schémas de l'outil.
 */
export async function relever({ application, outils, options = {}, appeler, pause = 0, maxOutils = 150, journal = () => {}, genre = genreDe, lire = interpreter, coupes = {} }) {
  const rendus = {};
  const liste = outils.filter((x) => typeof x?.slug === "string" && OUTIL.test(x.slug) && !deprecie(x));
  const vus = new Set();
  let appels = 0;
  for (const x of liste.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))) {
    if (vus.has(x.slug)) continue;
    vus.add(x.slug);
    const d = decider(x, application, options, genre);
    const entree = reduireSchema(x.input_parameters);
    const sortie = reduireSchema(x.output_parameters);
    const non = (raison) => {
      rendus[x.slug] = { genre: d.genre, entree, sortie, reponse: { non_relevee: raison } };
      journal(`${x.slug} : non relevée (${raison})`);
    };
    if (!d.appeler) {
      non(d.raison);
      continue;
    }
    if (appels >= maxOutils) {
      non("plafond");
      continue;
    }
    const args = options.valeurs ? { arguments: options.valeurs[x.slug], indevinable: false } : fabriquerArguments(x.input_parameters, d.genre);
    if (args.indevinable) {
      non("arguments_indevinables");
      continue;
    }
    if (appels++ > 0 && pause > 0) await dormir(pause);
    let res = await appeler(x.slug, args.arguments);
    // Une limite de débit se retente une fois ; une panne ou un délai, seulement pour une lecture (une écriture a pu se faire).
    if (res.statut === 429 || (d.genre === "lecture" && (res.classe === "reseau" || res.statut >= 500))) {
      await dormir(Math.max(pause * 4, 500));
      res = await appeler(x.slug, args.arguments);
    }
    let i;
    try {
      i = lire(res);
    } catch (e) {
      // Un arrêt (clé refusée, compte à reconnecter) emporte ce qui était déjà relevé : l'appelant l'écrit avant de sortir.
      if (e instanceof Arret) e.rendus = rendus;
      throw e;
    }
    if (i.raison) {
      non(i.raison);
      continue;
    }
    let reponse;
    try {
      reponse = anonymiser(i.donnees, { cles: clesDeSchemas(entree, sortie, enPlusDe(coupes, x.slug)) });
    } catch (e) {
      if (!(e instanceof ErreurAnonymisation)) throw e;
      non(e.code === "type" ? "illisible" : "trop_grande");
      continue;
    }
    rendus[x.slug] = { genre: d.genre, entree, sortie, reponse };
    const n = clesFabriquees(reponse);
    journal(`${x.slug} : relevée, ${n} clé${n > 1 ? "s" : ""} fabriquée${n > 1 ? "s" : ""}`);
  }
  return rendus;
}

// ---- le fichier ---------------------------------------------------------------------------------------------------------

export class ErreurEcriture extends Error {
  constructor(code) {
    super(`écriture refusée : ${code}`);
    this.code = code;
  }
}

/**
 * Le fichier d'un relevé est-il exactement dans le format ? Lève ErreurForme. `coupes` : les noms des coupes permis en plus
 * (voie à clé, clesDesCoupes). `formes` faux : la forme de chaque réponse n'est pas jugée (un fichier déjà écrit, relu avant
 * d'être réécrit : ecrireReleve juge alors chaque réponse qu'il garde).
 */
export function verifierReleve(f, coupes = {}, { formes = true } = {}) {
  const cles = (o, k) => {
    const a = Object.keys(o).sort();
    const b = [...k].sort();
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) throw new ErreurForme("fichier");
  };
  if (!objet(f)) throw new ErreurForme("fichier");
  cles(f, ["format", "application", "version_outils", "outils"]);
  if (f.format !== VERSION_FORMAT || typeof f.application !== "string" || !SLUG.test(f.application)) throw new ErreurForme("fichier");
  if (f.version_outils !== null && !(typeof f.version_outils === "string" && VERSION.test(f.version_outils))) throw new ErreurForme("fichier");
  if (!objet(f.outils)) throw new ErreurForme("fichier");
  for (const [nom, o] of Object.entries(f.outils)) {
    if (!OUTIL.test(nom) || !objet(o)) throw new ErreurForme("fichier");
    cles(o, ["genre", "entree", "sortie", "reponse", "cles_fabriquees"]);
    if (!GENRES.includes(o.genre)) throw new ErreurForme("fichier");
    for (const sch of [o.entree, o.sortie]) if (sch !== null) verifierSchema(sch);
    if (!objet(o.reponse)) throw new ErreurForme("fichier");
    if (Object.hasOwn(o.reponse, "non_relevee")) {
      cles(o.reponse, ["non_relevee"]);
      if (!RAISONS.includes(o.reponse.non_relevee) || o.cles_fabriquees !== null) throw new ErreurForme("fichier");
    } else {
      if (!Number.isInteger(o.cles_fabriquees) || o.cles_fabriquees < 0 || o.cles_fabriquees > 1_000_000) throw new ErreurForme("fichier");
      // La liste fermée, appliquée au fichier fini, sans rien devoir à l'anonymiseur : les noms de ses deux schémas et CLES_COURANTES.
      if (formes) verifierForme(o.reponse, clesDeSchemas(o.entree, o.sortie, enPlusDe(coupes, nom)));
    }
  }
}

/**
 * Écrire le relevé d'une application. Rien n'est écrit qui ne soit sorti de anonymiser() (ou du fichier déjà là, relu et
 * vérifié) : une réponse brute, ou une forme qui n'en sort pas, est refusée ; le texte du fichier est ensuite relu et vérifié
 * en entier. `rendus` : ce que rend relever() ; les outils du fichier déjà là qui ne sont pas relevés cette fois sont gardés
 * s'ils sont encore dans `noms`.
 */
export function ecrireReleve({ application, version = null, rendus, noms = null, dossier = DOSSIER_SCHEMAS, coupes = {} }) {
  if (!SLUG.test(application)) throw new ErreurEcriture("application");
  const dir = dossier instanceof URL ? fileURLToPath(dossier) : dossier;
  const chemin = join(dir, `${application}.json`);
  const outils = {};
  if (existsSync(chemin)) {
    let ancien;
    try {
      ancien = JSON.parse(readFileSync(chemin, "utf8"));
      verifierReleve(ancien, coupes, { formes: false });
    } catch {
      throw new ErreurEcriture("fichier existant hors format");
    }
    if (ancien.application !== application) throw new ErreurEcriture("fichier existant d'une autre application");
    // Une réponse déjà écrite n'est gardée que si elle tient encore dans la liste fermée d'aujourd'hui (ses schémas, et les coupes
    // pour la voie à clé) : un nom retiré d'une coupe fait partir la réponse, jamais refuser le fichier.
    for (const [nom, o] of Object.entries(ancien.outils)) {
      if (noms && !noms.includes(nom)) continue;
      if (!Object.hasOwn(o.reponse, "non_relevee")) {
        try {
          verifierForme(o.reponse, clesDeSchemas(o.entree, o.sortie, enPlusDe(coupes, nom)));
        } catch (e) {
          if (!(e instanceof ErreurForme)) throw e;
          continue;
        }
      }
      outils[nom] = o;
    }
  }
  for (const [nom, o] of Object.entries(rendus)) {
    if (!OUTIL.test(nom)) throw new ErreurEcriture("outil");
    const nonRelevee = objet(o.reponse) && Object.hasOwn(o.reponse, "non_relevee");
    if (!nonRelevee && !estAnonymise(o.reponse)) throw new ErreurEcriture("réponse non anonymisée");
    // Une réponse déjà relevée n'est remplacée que par une nouvelle réponse relevée : un outil non appelé ce coup-ci (--seulement,
    // panne, écriture non nommée) garde la sienne, et ses schémas se mettent à jour. Si les nouveaux schémas ne portent plus ses
    // clés, ou si l'outil est passé au plancher, la structure ne correspond plus à l'outil : elle s'en va.
    const ancien = outils[nom];
    if (nonRelevee && ancien && !Object.hasOwn(ancien.reponse, "non_relevee") && o.genre !== "plancher") {
      let garde = true;
      try {
        verifierForme(ancien.reponse, clesDeSchemas(o.entree ?? null, o.sortie ?? null, enPlusDe(coupes, nom)));
      } catch (e) {
        if (!(e instanceof ErreurForme)) throw e;
        garde = false;
      }
      if (garde) {
        outils[nom] = { genre: o.genre, entree: o.entree ?? null, sortie: o.sortie ?? null, reponse: ancien.reponse, cles_fabriquees: ancien.cles_fabriquees };
        continue;
      }
    }
    outils[nom] = { genre: o.genre, entree: o.entree ?? null, sortie: o.sortie ?? null, reponse: o.reponse, cles_fabriquees: nonRelevee ? null : clesFabriquees(o.reponse) };
  }
  const tries = Object.fromEntries(Object.entries(outils).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const fichier = { format: VERSION_FORMAT, application, version_outils: version, outils: tries };
  const texte = `${JSON.stringify(fichier, null, 2)}\n`;
  if (texte.length > TAILLE_FICHIER_MAX) throw new ErreurEcriture("fichier trop grand");
  try {
    verifierReleve(JSON.parse(texte), coupes);
  } catch (e) {
    if (e instanceof ErreurForme) throw new ErreurEcriture(`forme (${e.code})`);
    throw e;
  }
  mkdirSync(dir, { recursive: true });
  const provisoire = `${chemin}.${process.pid}.tmp`;
  writeFileSync(provisoire, texte, { mode: 0o644 });
  renameSync(provisoire, chemin);
  return { chemin, outils: Object.keys(tries).length };
}

// ---- l'essai d'anonymisation, avant tout appel réel ---------------------------------------------------------------------

/** Rejoue l'auto-contrôle et lance anonymisation.test.mjs. Faux au moindre échec. */
export function essaiAnonymisation({ fichier = ESSAI } = {}) {
  if (!autoControle().ok) return false;
  // Un environnement réduit : le sous-essai ne reçoit ni la clé d'essai ni le contexte d'un lanceur d'essais.
  const env = Object.fromEntries(["PATH", "HOME"].filter((k) => typeof process.env[k] === "string").map((k) => [k, process.env[k]]));
  const r = spawnSync(process.execPath, ["--test", fichier], { stdio: "ignore", timeout: 180_000, env });
  return r.status === 0;
}

// ---- la ligne de commande -----------------------------------------------------------------------------------------------

function lireArguments(argv) {
  const a = { voie: null, aBlanc: false, autoriser: [], seulement: [], delai: 30_000, plafond: 1 << 20, pause: 300, maxOutils: 150 };
  const liste = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === "--application") a.application = v();
    else if (k === "--a-blanc") a.aBlanc = true;
    else if (k === "--voie") a.voie = v();
    else if (k === "--ecritures") throw new Illisible("--ecritures n'existe plus : nommer chaque écriture dans --autoriser");
    else if (k === "--autoriser") a.autoriser = liste(v());
    else if (k === "--seulement") a.seulement = liste(v());
    else if (k === "--arguments") a.arguments = v() ?? "";
    else if (k === "--sortie") a.sortie = v();
    else if (k === "--liste") a.liste = v();
    else if (k === "--delai") {
      a.delai = Number(v());
      a.delaiDonne = true;
    }
    else if (k === "--plafond") a.plafond = Number(v());
    else if (k === "--pause") a.pause = Number(v());
    else if (k === "--max-outils") a.maxOutils = Number(v());
    else throw new Illisible("argument inconnu");
  }
  if (typeof a.application !== "string" || !SLUG.test(a.application)) throw new Illisible("--application manquant ou invalide");
  for (const n of [...a.autoriser, ...a.seulement]) if (!OUTIL.test(n)) throw new Illisible("nom d'outil invalide dans --autoriser ou --seulement");
  const dans = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
  if (!dans(a.delai, 1000, 120_000) || !dans(a.plafond, 1024, 4 << 20) || !dans(a.pause, 0, 10_000) || !dans(a.maxOutils, 1, 1000)) throw new Illisible("valeur hors bornes");
  if (a.arguments !== undefined && !a.seulement.length) throw new Illisible("--arguments demande --seulement");
  if (a.liste !== undefined && !a.aBlanc) throw new Illisible("--liste n'existe qu'avec --a-blanc");
  if (a.voie !== null && a.voie !== "cle" && a.voie !== "fournisseur") throw new Illisible("--voie vaut cle ou fournisseur");
  return a;
}

/**
 * La voie d'une application : celle demandée, sinon « cle » pour une application déclarée à clé (section « cle » de son fichier)
 * qu'aucune correspondance du fournisseur de connexions (une version, dans _gestes.json) ne vise, « fournisseur » pour une
 * application non déclarée à clé. Une application des deux voies demande --voie.
 */
export function voieDe(application, demandee, { dossier = DOSSIER_APPLICATIONS, table = () => JSON.parse(readFileSync(TABLE_GESTES, "utf8")) } = {}) {
  // Le seul fichier de cette application : un autre fichier illisible ne la concerne pas.
  const url = new URL(`${application}.json`, dossier);
  let f = null;
  if (existsSync(url)) {
    try {
      f = JSON.parse(readFileSync(url, "utf8"));
    } catch {
      throw new Illisible(`_applications/${application}.json illisible`);
    }
  }
  const aCle = objet(f) && objet(f.cle);
  if (demandee === "cle" && !aCle) throw new Illisible(`${application} n'est pas une application à clé`);
  if (demandee) return demandee;
  if (!aCle) return "fournisseur";
  const t = table();
  const fournisseur = Object.values(objet(t?.gestes) ? t.gestes : {}).some((g) => objet(g?.applications) && Object.hasOwn(g.applications, application) && g.applications[application]?.version !== undefined);
  if (fournisseur) throw new Illisible(`${application} est sur les deux voies : préciser --voie cle ou --voie fournisseur`);
  return "cle";
}

function lireCompte(application, fichier) {
  let texte;
  try {
    if (statSync(fichier).mode & 0o077) throw new Illisible(`droits trop larges sur ${fichier} (chmod 600)`);
    texte = readFileSync(fichier, "utf8");
  } catch (e) {
    if (e instanceof Illisible) throw e;
    throw new Illisible(`compte d'essai : ${fichier} illisible`);
  }
  let c;
  try {
    c = JSON.parse(texte)?.[application];
  } catch {
    c = null;
  }
  const sur = (v) => typeof v === "string" && IDENTIFIANT.test(v);
  if (!objet(c) || !sur(c.utilisateur) || !sur(c.compte)) throw new Illisible(`compte d'essai absent ou invalide pour ${application}`);
  return { utilisateur: c.utilisateur, compte: c.compte };
}

/** Les arguments écrits par l'opérateur (--arguments), par outil. Aucune valeur n'en est dite, même dans une erreur. */
function lireValeurs(fichier) {
  let v;
  try {
    if (statSync(fichier).mode & 0o077) throw new Illisible(`droits trop larges sur ${fichier} (chmod 600)`);
    v = JSON.parse(readFileSync(fichier, "utf8"));
  } catch (e) {
    if (e instanceof Illisible) throw e;
    throw new Illisible(`arguments : ${fichier} illisible`);
  }
  if (!objet(v)) throw new Illisible(`arguments : ${fichier} illisible`);
  return v;
}

/**
 * Les arguments de l'opérateur contre la liste des outils, avant tout appel : chaque outil de --seulement a les siens, avec ses
 * champs requis et aucun champ hors de son schéma. Un outil sans arguments n'est jamais appelé avec des valeurs fabriquées.
 */
export function verifierValeurs(liste, { seulement, valeurs }) {
  if (!valeurs) return;
  for (const nom of seulement) {
    const outil = liste.find((x) => x.slug === nom);
    if (!outil) throw new Illisible(`arguments : ${nom} n'est pas dans la liste des outils`);
    const v = Object.hasOwn(valeurs, nom) ? valeurs[nom] : null;
    if (!objet(v)) throw new Illisible(`arguments : ${nom} n'a pas les siens`);
    const s = objet(outil.input_parameters) ? outil.input_parameters : {};
    const champs = objet(s.properties) ? s.properties : {};
    if (Object.keys(v).some((k) => !Object.hasOwn(champs, k))) throw new Illisible(`arguments : un champ de ${nom} n'est pas dans son schéma`);
    const manque = (Array.isArray(s.required) ? s.required : []).filter((k) => nomSur(k) && !Object.hasOwn(v, k));
    if (manque.length) throw new Illisible(`arguments : ${nom} demande ${manque.join(", ")}`);
  }
}

/** Le plan à blanc : outil par outil, ce qui serait appelé, et le compte. Rien n'est appelé. */
export function montrerPlan(vivants, application, options, log, genre = genreDe) {
  let appeles = 0;
  let exclus = 0;
  let ambigus = 0;
  for (const x of [...vivants].sort((p, q) => (p.slug < q.slug ? -1 : p.slug > q.slug ? 1 : 0))) {
    const r = decider(x, application, options, genre);
    if (r.appeler) appeles++;
    else exclus++;
    if (!r.appeler && r.genre === "ambigu") ambigus++;
    log(`${x.slug} : ${r.appeler ? `appelé (${r.genre})` : `non appelé, ${r.genre} (${r.raison})`}`);
  }
  if (ambigus > 0) {
    const sans = vivants.every((x) => !(Array.isArray(x.tags) && x.tags.includes("readOnlyHint")));
    log(`${ambigus} outil${ambigus > 1 ? "s" : ""} ambigu${ambigus > 1 ? "s" : ""}, à nommer pour les relever${sans ? " (aucune étiquette readOnlyHint dans la liste : aucune lecture n'est appelée d'office)" : ""}`);
  }
  log(`À blanc : ${appeles} outil${appeles > 1 ? "s" : ""} appelé${appeles > 1 ? "s" : ""}, ${exclus} exclu${exclus > 1 ? "s" : ""}. Rien n'a été appelé.`);
}

/**
 * La fin d'un relevé, pour les deux voies : le fichier écrit (ce qui était relevé avant un arrêt compris) et le compte rendu.
 * Rend le code de sortie.
 */
export function finirReleve({ application, version, rendus, arret, noms, dossier, coupes = {}, d }) {
  const { chemin, outils: n } = Object.keys(rendus).length || !arret ? ecrireReleve({ application, version, rendus, noms, dossier: dossier ?? DOSSIER_SCHEMAS, coupes }) : { chemin: null, outils: 0 };
  if (arret) {
    d.erreur(arret.code === "cle_refusee" ? "Relevé arrêté : clé d'essai refusée." : "Relevé arrêté : le compte d'essai est à reconnecter.");
    if (chemin) d.log(`Ce qui était déjà relevé est écrit dans ${chemin} (${n} outil${n > 1 ? "s" : ""}, vérifié comme d'habitude).`);
    return 2;
  }
  const relevees = Object.values(rendus).filter((o) => !Object.hasOwn(o.reponse, "non_relevee"));
  const fabriquees = relevees.reduce((t, o) => t + clesFabriquees(o.reponse), 0);
  d.log(`Relevé écrit : ${n} outil${n > 1 ? "s" : ""} dans ${chemin}, dont ${relevees.length} avec une structure de réponse.`);
  d.log(`${fabriquees} clé${fabriquees > 1 ? "s" : ""} fabriquée${fabriquees > 1 ? "s" : ""} : une clé hors des schémas de l'outil et de CLES_COURANTES (outils/anonymisation.mjs) n'est jamais gardée ; si ce nombre est trop haut, compléter la liste à la main. À relire en entier avant d'ajouter le fichier au dépôt.`);
  return 0;
}

/**
 * Le script, sans process.exit : rend le code de sortie. `deps` remplace ce qui touche au réseau, aux fichiers de l'opérateur et
 * à l'essai d'anonymisation, pour les essais.
 */
export async function principal(argv, deps = {}) {
  const d = {
    cle: () => lireCle(),
    liste: lireListe,
    executer,
    compte: lireCompte,
    fichierComptes: FICHIER_COMPTES,
    essai: essaiAnonymisation,
    dormir,
    voie: voieDe,
    log: (l) => ecrireLigne(l),
    erreur: (l) => ecrireErreur(l),
    ...deps,
  };
  try {
    const a = lireArguments(argv);
    if (a.arguments !== undefined) a.valeurs = lireValeurs(a.arguments);
    const options = { autoriser: a.autoriser, seulement: a.seulement, valeurs: a.valeurs };
    // L'essai d'anonymisation avant tout : au complet pour un appel réel, l'auto-contrôle seul pour un plan à blanc.
    if (!(a.aBlanc ? autoControle().ok : d.essai())) {
      d.erreur("Relevé impossible : l'essai d'anonymisation (outils/anonymisation.test.mjs) n'est pas vert. Aucun appel n'a été fait.");
      return 2;
    }
    if (d.voie(a.application, a.voie) === "cle") {
      if (a.liste !== undefined) throw new Illisible("--liste n'existe pas pour une application à clé : la liste vient du moteur");
      const { principalCle } = await import("./releve-cle.mjs");
      return await principalCle(a, d);
    }
    let outils;
    let version = null;
    // En mode réel, le compte d'essai se lit et se vérifie avant la liste : rien ne part vers le réseau sans lui.
    const compte = a.aBlanc ? null : d.compte(a.application, d.fichierComptes);
    if (a.liste !== undefined) {
      try {
        outils = JSON.parse(readFileSync(a.liste, "utf8"));
      } catch {
        throw new Illisible(`liste d'outils absente ou illisible : ${a.liste}`);
      }
      if (!Array.isArray(outils)) throw new Illisible(`liste d'outils illisible : ${a.liste} n'est pas une liste`);
    } else {
      const cle = d.cle();
      if (cle.length < 8) throw new Illisible(`clé d'essai absente : CLE_ESSAI dans l'environnement, ou une ligne CLE_ESSAI=… dans ${FICHIER_CLE}`);
      outils = await d.liste(cle, a.application, true);
    }
    const vivants = vivantsDe(outils);
    const versions = [...new Set(vivants.map((x) => (typeof x.version === "string" && VERSION.test(x.version) && x.version.toLowerCase() !== "latest" ? x.version : "")))];
    if (versions.length > 1) throw new Illisible("versions mêlées dans la liste des outils");
    version = versions[0] || null;
    verifierValeurs(vivants, options);
    if (a.aBlanc) {
      montrerPlan(vivants, a.application, options, d.log);
      return 0;
    }
    const cle = d.cle();
    let rendus;
    let arret = null;
    try {
      rendus = await relever({
        application: a.application,
        outils,
        options,
        pause: a.pause,
        maxOutils: a.maxOutils,
        journal: (l) => d.log(l),
        appeler: (outil, args) => d.executer(cle, { outil, version: version ?? undefined, utilisateur: compte.utilisateur, compte: compte.compte, arguments: args }, { delai: a.delai, plafond: a.plafond }),
      });
    } catch (e) {
      if (!(e instanceof Arret)) throw e;
      arret = e;
      rendus = e.rendus ?? {};
    }
    return finirReleve({ application: a.application, version, rendus, arret, noms: vivants.map((x) => x.slug), dossier: a.sortie, d });
  } catch (e) {
    if (e instanceof Arret) {
      d.erreur(e.code === "cle_refusee" ? "Relevé arrêté : clé d'essai refusée." : "Relevé arrêté : le compte d'essai est à reconnecter.");
      return 2;
    }
    if (e instanceof ErreurEcriture || e instanceof ErreurForme) {
      d.erreur(`Fichier refusé : ${e.message}. Rien n'a été écrit.`);
      return 1;
    }
    d.erreur(e instanceof Illisible ? `Relevé impossible : ${e.message}.` : "Relevé impossible : erreur inattendue.");
    return 2;
  }
}

/** Lancé directement ? Le chemin de lancement (peut passer par un lien, un espace, un accent) contre celui du module, résolus. */
const lanceDirectement = () => {
  try {
    return typeof process.argv[1] === "string" && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (lanceDirectement()) principal(process.argv.slice(2)).then((code) => process.exit(code));
