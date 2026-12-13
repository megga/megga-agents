// L'anonymisation des relevés (S7, plan 29) : une réponse JSON d'une application, réduite à sa seule structure. Module pur, sans
// réseau, sans fichier : le script de relevé (releve-structures.mjs) ne peut rien écrire qui n'en soit sorti, et ses essais
// (anonymisation.test.mjs) passent avant tout appel réel.
//
// Ce qui sort ne dépend jamais d'une valeur de la réponse, seulement de sa FORME :
//  - une chaîne devient la valeur fabriquée de sa classe (e-mail, adresse, date, identifiant…), toujours la même, jamais tirée de
//    la valeur (ni coupe, ni empreinte, ni longueur) ;
//  - un nombre devient 42 (entier) ou 4.5 (décimal), un booléen true, null reste null, la chaîne vide reste vide ;
//  - une clé d'objet n'est gardée que si elle figure dans une liste FERMÉE : les noms de propriétés du schéma de sortie de l'outil
//    et de son schéma d'entrée (donnés à anonymiser()), et CLES_COURANTES (des noms de champs d'API courants, écrits ici et
//    relus). Toute autre clé est une donnée possible : elle est comptée, et son objet devient un « dictionnaire », sans aucune de
//    ses clés ;
//  - un tableau est réduit à un seul élément type : les formes de tous ses éléments, fusionnées (union des clés, champ absent
//    ailleurs marqué facultatif, types différents en union, seize formes au plus).
// Au-delà des bornes (profondeur, nombre de valeurs, clés d'un objet, formes d'une union), la réduction REFUSE
// (ErreurAnonymisation) : jamais une troncature qui laisserait passer une valeur.
//
// Ce que la liste fermée ne dit pas : une clé de la liste qui porterait elle-même une donnée (un schéma qui nommerait une
// propriété d'après un client). Les noms du schéma viennent du fournisseur de l'outil, pas du compte d'essai ; le fichier d'un
// relevé se relit tout de même en entier avant d'entrer dans le dépôt.

/** Les valeurs fabriquées, une par classe de chaîne. Fermées : le fichier d'un relevé n'en porte aucune autre. */
export const EXEMPLES_CHAINE = Object.freeze({
  vide: "",
  texte: "Texte d'exemple",
  email: "exemple@exemple.test",
  url: "https://exemple.test/exemple",
  uuid: "00000000-0000-4000-8000-000000000000",
  date_heure: "2026-01-01T00:00:00Z",
  date: "2026-01-01",
  entier_chaine: "12345",
  decimal_chaine: "12.5",
  telephone: "+99900000000",
  booleen_chaine: "true",
  identifiant: "id_exemple_0000",
});
export const EXEMPLE_ENTIER = 42;
export const EXEMPLE_DECIMAL = 4.5;

export const BORNES = Object.freeze({ profondeur: 16, valeurs: 200_000, cles: 5000, chaineAnalysee: 4096 });

export class ErreurAnonymisation extends Error {
  /** @param {"profondeur"|"taille"|"cles"|"type"} code */
  constructor(code) {
    super(`anonymisation refusée : ${code}`);
    this.code = code;
  }
}

// ---- les chaînes --------------------------------------------------------------------------------------------------------

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RE_URL = /^(?:https?|ftp):\/\/\S+$|^www\.\S+$/i;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_DATE_HEURE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RE_ENTIER = /^-?\d{1,30}$/;
const RE_DECIMAL = /^-?\d{1,30}[.,]\d{1,30}$/;
const RE_TELEPHONE = /^\+\d[\d\s().-]{6,20}$/;
const RE_BOOLEEN = /^(?:true|false)$/i;
const RE_OPAQUE = /^[A-Za-z0-9_\-+=/.:]{12,}$/;

/** La classe d'une chaîne. Une chaîne trop longue pour l'analyse est du texte, sans expression régulière. */
export function classeChaine(s) {
  if (s === "") return "vide";
  if (s.length > BORNES.chaineAnalysee) return "texte";
  if (RE_EMAIL.test(s)) return "email";
  if (RE_URL.test(s)) return "url";
  if (RE_UUID.test(s)) return "uuid";
  if (RE_DATE_HEURE.test(s)) return "date_heure";
  if (RE_DATE.test(s)) return "date";
  if (RE_ENTIER.test(s)) return "entier_chaine";
  if (RE_DECIMAL.test(s)) return "decimal_chaine";
  if (RE_TELEPHONE.test(s)) return "telephone";
  if (RE_BOOLEEN.test(s)) return "booleen_chaine";
  if (RE_OPAQUE.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s)) return "identifiant";
  return "texte";
}

// ---- les clés -----------------------------------------------------------------------------------------------------------

const FORME_CLE = /^[A-Za-z_$@#][A-Za-z0-9_$@#.:-]{0,63}$/;
const CLES_INTERDITES = new Set(["__proto__", "constructor", "prototype", "hasOwnProperty", "toString", "valueOf", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);

/**
 * Des noms de champs d'API courants, en minuscules (une clé se compare en minuscules), sans nom propre ni marque. Fermée : la
 * compléter se fait ici, à la main, d'après le nombre de clés fabriquées que dit le relevé.
 */
export const CLES_COURANTES = Object.freeze([
  "id", "uuid", "key", "name", "title", "label", "description", "summary", "text", "body", "content", "subject", "message", "email", "phone",
  "status", "state", "type", "kind", "category", "role", "code", "url", "link", "href", "data", "items", "results", "result", "records", "rows",
  "values", "value", "list", "entries", "count", "total", "size", "limit", "offset", "page", "pages", "per_page", "next", "previous", "cursor",
  "next_cursor", "has_more", "created_at", "updated_at", "deleted_at", "createdat", "updatedat", "created", "updated", "date", "time", "timestamp",
  "start", "end", "owner", "author", "user", "users", "account", "company", "contact", "contacts", "address", "city", "country", "currency",
  "amount", "price", "quantity", "tags", "labels", "parent", "children", "meta", "metadata", "properties", "attributes", "fields", "error",
  "errors", "success", "successful", "version", "active", "enabled", "first_name", "last_name", "language", "locale", "timezone",
]);
const COURANTES = new Set(CLES_COURANTES);

/** Une clé est-elle un nom de champ plutôt qu'une donnée possible ? Que si elle est dans `cles` (les noms des schémas) ou dans CLES_COURANTES. */
export function cleAutorisee(k, cles) {
  return typeof k === "string" && FORME_CLE.test(k) && !CLES_INTERDITES.has(k) && (COURANTES.has(k.toLowerCase()) || (cles?.has(k) ?? false));
}

/**
 * Une clé a-t-elle la forme d'une donnée ? Sert à écarter les noms de propriétés d'un schéma qui en auraient la forme ; la
 * décision de garder une clé d'une réponse ne passe jamais par elle (cleAutorisee).
 */
export function cleSuspecte(k) {
  if (typeof k !== "string" || k.length === 0 || k.length > 64) return true;
  if (!FORME_CLE.test(k) || CLES_INTERDITES.has(k)) return true;
  if (/^[^@]+@[^@]+\.[^@]+$/.test(k) || RE_UUID.test(k)) return true;
  if (/^[\d.:-]+$/.test(k)) return true;
  if ((k.match(/\d/g) ?? []).length >= 4) return true;
  for (const seg of k.split(/[_.:$@#-]+/)) {
    if (!seg) continue;
    const chiffres = (seg.match(/\d/g) ?? []).length;
    const lettres = (seg.match(/[A-Za-z]/g) ?? []).length;
    if (seg.length >= 8 && chiffres >= 2 && lettres >= 1) return true;
    if (seg.length >= 12 && /^[0-9a-f]+$/i.test(seg)) return true;
    const hautes = (seg.match(/[A-Z]/g) ?? []).length;
    if (seg.length >= 10 && hautes < seg.length && hautes / seg.length >= 0.3 && /[a-z]/.test(seg)) return true;
  }
  return false;
}

/** Tous les noms de propriétés d'un schéma réduit, à toute profondeur. */
export function nomsDePropriete(schema, sortie = new Set(), profondeur = 0) {
  if (!schema || typeof schema !== "object" || profondeur > 12) return sortie;
  for (const [k, v] of Object.entries(schema.properties ?? {})) {
    sortie.add(k);
    nomsDePropriete(v, sortie, profondeur + 1);
  }
  nomsDePropriete(schema.items, sortie, profondeur + 1);
  for (const c of ["oneOf", "anyOf", "allOf"]) for (const v of Array.isArray(schema[c]) ? schema[c] : []) nomsDePropriete(v, sortie, profondeur + 1);
  return sortie;
}

// ---- les formes ---------------------------------------------------------------------------------------------------------

const REGISTRE = new WeakSet();
/** Cette forme sort-elle d'anonymiser() ? Une copie (structuredClone, JSON) n'en sort pas : elle n'est pas reconnue. */
export const estAnonymise = (x) => typeof x === "object" && x !== null && REGISTRE.has(x);

const ORDRE = ["null", "booleen", "entier", "decimal", "chaine", "objet", "tableau", "dictionnaire"];
const cleDeForme = (n) => (n.t === "chaine" ? `chaine:${n.classe}` : n.t);
const sansDrapeau = (n) => {
  if (!n || n.facultatif === undefined) return n;
  const { facultatif: _f, ...reste } = n;
  return reste;
};
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function aplatir(n, sortie) {
  if (n.t === "union") for (const f of n.formes) aplatir(f, sortie);
  else sortie.push(sansDrapeau(n));
}

function fusionnerMemeForme(a, b) {
  switch (a.t) {
    case "objet": {
      const champs = Object.create(null);
      for (const k of [...new Set([...Object.keys(a.champs), ...Object.keys(b.champs)])].sort(compare)) {
        const x = a.champs[k];
        const y = b.champs[k];
        if (x && y) {
          const f = fusionner(sansDrapeau(x), sansDrapeau(y));
          champs[k] = x.facultatif || y.facultatif ? { ...f, facultatif: true } : f;
        } else champs[k] = { ...(x ?? y), facultatif: true };
      }
      return { t: "objet", champs };
    }
    case "tableau":
      return { t: "tableau", element: a.element && b.element ? fusionner(a.element, b.element) : (a.element ?? b.element) };
    case "dictionnaire":
      return { t: "dictionnaire", valeur: fusionner(a.valeur, b.valeur) };
    default:
      return a;
  }
}

/** La forme qui couvre les deux : la même forme fusionnée, ou une union des formes distinctes. */
export function fusionner(a, b) {
  const toutes = [];
  aplatir(a, toutes);
  aplatir(b, toutes);
  const groupes = new Map();
  for (const f of toutes) {
    const c = cleDeForme(f);
    groupes.set(c, groupes.has(c) ? fusionnerMemeForme(groupes.get(c), f) : f);
  }
  const formes = [...groupes.entries()]
    .sort(([x], [y]) => ORDRE.indexOf(x.split(":")[0]) - ORDRE.indexOf(y.split(":")[0]) || compare(x, y))
    .map(([, f]) => f);
  if (formes.length > 16) throw new ErreurAnonymisation("taille");
  return formes.length === 1 ? formes[0] : { t: "union", formes };
}

const profondEgeler = (n) => {
  if (n === null || typeof n !== "object" || Object.isFrozen(n)) return n;
  for (const v of Array.isArray(n) ? n : Object.values(n)) profondEgeler(v);
  return Object.freeze(n);
};

const objetSimple = (v) => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

function forme(v, ctx, profondeur) {
  if (profondeur > BORNES.profondeur) throw new ErreurAnonymisation("profondeur");
  if (++ctx.valeurs > BORNES.valeurs) throw new ErreurAnonymisation("taille");
  if (v === null) return { t: "null" };
  switch (typeof v) {
    case "boolean":
      return { t: "booleen", exemple: true };
    case "number":
      if (!Number.isFinite(v)) throw new ErreurAnonymisation("type");
      return Number.isInteger(v) ? { t: "entier", exemple: EXEMPLE_ENTIER } : { t: "decimal", exemple: EXEMPLE_DECIMAL };
    case "string": {
      const classe = classeChaine(v);
      return { t: "chaine", classe, exemple: EXEMPLES_CHAINE[classe] };
    }
    case "object":
      break;
    default:
      throw new ErreurAnonymisation("type");
  }
  if (Array.isArray(v)) {
    let element = null;
    for (const x of v) {
      const f = forme(x, ctx, profondeur + 1);
      element = element ? fusionner(element, f) : f;
    }
    return { t: "tableau", element };
  }
  if (!objetSimple(v)) throw new ErreurAnonymisation("type");
  const cles = Object.keys(v).sort(compare);
  if (cles.length > BORNES.cles) throw new ErreurAnonymisation("cles");
  const enfants = cles.map((k) => forme(v[k], ctx, profondeur + 1));
  if (cles.length === 0) return { t: "objet", champs: Object.create(null) };
  const inconnues = cles.filter((k) => !cleAutorisee(k, ctx.cles)).length;
  // Une clé hors de la liste fermée : l'objet entier devient un dictionnaire, sans aucune de ses clés.
  if (inconnues > 0) {
    for (const k of cles) if (!cleAutorisee(k, ctx.cles)) ctx.fabriquees.add(k);
    return { t: "dictionnaire", valeur: enfants.reduce((a, b) => fusionner(a, b)) };
  }
  const champs = Object.create(null);
  cles.forEach((k, i) => {
    champs[k] = enfants[i];
  });
  return { t: "objet", champs };
}

const COMPTES = new WeakMap();
/** Combien de clés DISTINCTES la réduction de cette forme a fabriquées (celles qui n'étaient pas dans la liste fermée) : le nombre, jamais les noms. */
export const clesFabriquees = (f) => COMPTES.get(f) ?? 0;

/**
 * La structure d'une valeur JSON (déjà analysée) : voir l'en-tête. `cles` : les noms de propriétés que les schémas de l'outil
 * déclarent (un ensemble de chaînes). Rend une forme gelée, reconnue par estAnonymise(). Lève ErreurAnonymisation au-delà des
 * bornes ou pour un type qui n'est pas du JSON.
 */
export function anonymiser(valeur, { cles = new Set() } = {}) {
  const ctx = { valeurs: 0, cles: cles instanceof Set ? cles : new Set(cles), fabriquees: new Set() };
  const f = profondEgeler(forme(valeur, ctx, 0));
  REGISTRE.add(f);
  COMPTES.set(f, ctx.fabriquees.size);
  return f;
}

// ---- la vérification de forme -------------------------------------------------------------------------------------------

export class ErreurForme extends Error {
  constructor(code) {
    super(`forme refusée : ${code}`);
    this.code = code;
  }
}
const refuser = (code) => {
  throw new ErreurForme(code);
};
const exactement = (o, cles, code) => {
  const k = Object.keys(o).sort();
  if (k.length !== cles.length || k.some((x, i) => x !== [...cles].sort()[i])) refuser(code);
};

/**
 * Une forme est-elle exactement dans le format attendu ? Aucune clé en trop, chaque valeur d'exemple égale à la valeur
 * fabriquée de sa classe, chaque clé d'objet dans la liste fermée (`autorisees` et CLES_COURANTES, la même règle que anonymiser(), vue
 * ici sans lui), les bornes tenues. Lève ErreurForme, d'un code seulement : jamais la clé ni la valeur en cause.
 */
export function verifierForme(n, autorisees = new Set(), profondeur = 0, champ = false) {
  if (profondeur > BORNES.profondeur + 1) refuser("profondeur");
  if (n === null || typeof n !== "object" || Array.isArray(n) || !objetSimple(n)) refuser("noeud");
  const facultatif = champ && n.facultatif === true;
  if (n.facultatif !== undefined && !(champ && n.facultatif === true)) refuser("facultatif");
  const cles = (...k) => exactement(n, facultatif ? [...k, "facultatif"] : k, "cles");
  switch (n.t) {
    case "null":
      return cles("t");
    case "booleen":
      cles("t", "exemple");
      if (n.exemple !== true) refuser("exemple");
      return;
    case "entier":
      cles("t", "exemple");
      if (n.exemple !== EXEMPLE_ENTIER) refuser("exemple");
      return;
    case "decimal":
      cles("t", "exemple");
      if (n.exemple !== EXEMPLE_DECIMAL) refuser("exemple");
      return;
    case "chaine":
      cles("t", "classe", "exemple");
      if (!Object.hasOwn(EXEMPLES_CHAINE, n.classe) || n.exemple !== EXEMPLES_CHAINE[n.classe]) refuser("exemple");
      return;
    case "objet": {
      cles("t", "champs");
      if (!objetSimple(n.champs)) refuser("champs");
      const ks = Object.keys(n.champs);
      if (ks.length > BORNES.cles) refuser("cles");
      for (const k of ks) {
        if (!cleAutorisee(k, autorisees)) refuser("cle");
        verifierForme(n.champs[k], autorisees, profondeur + 1, true);
      }
      return;
    }
    case "tableau":
      cles("t", "element");
      if (n.element !== null) verifierForme(n.element, autorisees, profondeur + 1);
      return;
    case "dictionnaire":
      cles("t", "valeur");
      return verifierForme(n.valeur, autorisees, profondeur + 1);
    case "union": {
      cles("t", "formes");
      if (!Array.isArray(n.formes) || n.formes.length < 2 || n.formes.length > 16) refuser("union");
      for (const f of n.formes) {
        if (f?.t === "union") refuser("union");
        verifierForme(f, autorisees, profondeur + 1);
      }
      return;
    }
    default:
      refuser("noeud");
  }
}

// ---- l'auto-contrôle ----------------------------------------------------------------------------------------------------

/**
 * Les vecteurs que le script de relevé rejoue avant tout appel réel (en plus de lancer anonymisation.test.mjs) : des réponses
 * pleines de marqueurs, dont aucun ne doit ressortir, et une même entrée qui donne deux fois la même sortie.
 */
export function autoControle() {
  const echecs = [];
  const M = (i) => `zqx${String(i).padStart(4, "0")}k`;
  const reponse = {
    data: {
      [`${M(1)}@${M(1)}.test`]: { id: M(2), titre: `Dossier ${M(3)}` },
      items: [
        { id: M(4), email: `${M(5)}@${M(5)}.test`, url: `https://${M(6)}.test/${M(6)}`, total: 7340291, amount: 8801.25, active: false, phone: "+9990004321" },
        { id: M(7), name: null, meta: { [M(8)]: M(8) } },
      ],
      jeton: `eyJ${M(9)}9`,
      date: "2024-02-29T10:11:12Z",
      [M(10)]: [M(11), M(12)],
      Nom: M(13),
      [M(13)]: "même chaîne",
    },
  };
  let a;
  let b;
  try {
    a = JSON.stringify(anonymiser(reponse));
    b = JSON.stringify(anonymiser(structuredClone(reponse)));
  } catch {
    return { ok: false, echecs: ["l'anonymisation a levé sur une réponse ordinaire"] };
  }
  for (let i = 1; i <= 13; i++) if (a.toLowerCase().includes(M(i).toLowerCase().slice(0, 7))) echecs.push(`un marqueur ressort (${i})`);
  for (const chiffres of ["7340291", "8801", "9990004321"]) if (a.includes(chiffres)) echecs.push("un nombre ressort");
  if (a !== b) echecs.push("deux passes donnent deux sorties");
  try {
    verifierForme(JSON.parse(a));
    const liste = JSON.stringify(anonymiser({ items: reponse.data.items }));
    if (!liste.includes('"email"') || !liste.includes('"items"')) echecs.push("une clé de la liste a disparu");
    if (liste.includes(M(8).slice(0, 7))) echecs.push("une clé hors liste ressort");
  } catch {
    echecs.push("la sortie n'est pas dans le format");
  }
  return { ok: echecs.length === 0, echecs };
}
