// Le lot S2a du plan 29 (docs/clone-agent/29-plan-80-workflows.md, sections 4 et 6) : les tables déclaratives par application
// quittent le code TypeScript pour des fichiers atelier/gabarits/catalogue/_applications/<application>.json, sans aucun
// changement de comportement. Cet essai fige, avant le déplacement, ce que font les tables aujourd'hui :
// - le contenu de chaque table exportée, écrit de façon stable (une RegExp en { source, flags }, une forme fermée par ce
//   qu'elle accepte d'un jeu fixe de valeurs, les clés triées) ;
// - ce que rend chaque fonction publique qui les lit, sondée sur toutes les paires (application, outil, champ, geste) des
//   tables et sur des sondes hors table (une application ou un outil inconnus, les clés du prototype, une application d'une
//   voie essayée sur l'autre) ; les tables non exportées (ETIQUETTES_LUES, JOURS, MODIFICATIONS, LUS_CONTROLES, REQUIS,
//   POSES, ADRESSES_DESTINATAIRES, SENS) par les fonctions exportées qui les lisent ;
// - le texte exact de chaque erreur de validation au chargement, sur des copies cassées des tables.
//
// L'attendu (test/applications-s2a-avant.json) sort de l'exécution de ce code, jamais écrit à la main :
//   npx vitest run test/applications-s2a.test.ts -u
// Sans « -u », un écart fait échouer l'essai ; en CI, un attendu absent aussi.

import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { describe, expect, it } from "vitest";
import { actionPermise, APPLICATIONS_CLE } from "../commun/applications";
import { COUPES_REPONSE, couperReponse, coupeReponseCle, coupeReponseDe, lireCoupe, type CoupeReponseDef } from "../commun/coupes";
import {
  champsControles,
  champsFermes,
  CHAMPS_FERMES,
  cheminControle,
  descriptionControlee,
  destinatairesDe,
  ECRITURES_CONTROLEES,
  ecritureControlee,
  ecritureLue,
  ecritureSure,
  luControlePermis,
  textesControles,
  valeurFermee,
} from "../commun/ecritures";
import {
  CELLULES,
  cellulesDe,
  cellulesDefValides,
  CLES_REFUSEES,
  clesRefuseesDe,
  clesRefuseesValides,
  colonneValide,
  coupeDe,
  coupesValides,
  COUPES_DITES,
  DEPASSEMENTS,
  depassementDe,
  depassementsValides,
  FILTRES_REPONSE,
  GESTES,
  LECTURES_DECLAREES,
  LECTURES_DECLAREES_CLE,
  lectureDeclaree,
  lienAttendu,
  lienExigeDe,
  LIENS_EXIGES,
  liensExigesValides,
  lecturesDeclareesValides,
  lireGeste,
  lireGestes,
  TEXTE_LIBRE_PAR_APPLICATION,
  valeurCelluleValide,
  type CellulesDef,
  type LienExigeDef,
} from "../commun/gestes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tout = any;

// ---------- Les valeurs d'essai ----------

/** Le jeu fixe des valeurs d'essai d'un champ fermé : chaînes, entiers, négatifs, booléens, dates, adresses, null, « ». */
const VALEURS: readonly unknown[] = [
  "", "texte", "draft", "pending", "publish", "open", "closed", "true", "standard", "video", "2026-12-20", "2026-02-30", "2026-12-20T10:00:00Z",
  "2026-12-20T10:00:00", "2026-12-20T23:30:00-05:00", "2026-12-20T24:00Z", "mon-slug", "mon slug", "Jane Doe", "Client", "jane@exemple.ch", "pas une adresse",
  "+41 79 123 45 67", "12", "abcdefghijklmnop1234", "abc", "https://exemple.ch", "<b>x</b>", 0, 1, 42, -1, 1.5, 1000, 1001, 2000000, true, false, null, [], [1, 2],
  ["3"], [0], ["abcdefghijklmnop1234"], {},
];
/** Les noms d'une colonne essayés. */
const COLONNES: readonly unknown[] = [
  "Nom", "Montant (€)", "Payé ?", "Date d'envoi", "", "a:b", "a@b", "Nom​", "Émoji 😀", "x".repeat(100), "x".repeat(101), "__proto__", "constructor", "prototype",
  "hasOwnProperty", 5, null,
];
/** Les valeurs d'une cellule essayées. */
const CELLULES_ESSAI: readonly unknown[] = ["x", "texte normal", "", "a​b", "⠀", "ligne\nsuivante", 1, true, null, ["x"]];
/** Les clés hors table : une inconnue, et celles du prototype. */
const CLES_HORS = ["inconnue", "__proto__", "constructor", "prototype", "hasOwnProperty"];
const OUTILS_HORS = ["OUTIL_INCONNU", "__proto__", "constructor", "prototype", "hasOwnProperty"];

// ---------- L'écriture stable ----------

/**
 * Une valeur écrite de façon stable : une RegExp en { source, flags }, une fonction (une forme fermée) par ce qu'elle rend
 * sur VALEURS, une Map en ses paires triées, les clés d'un objet triées, undefined en « <indéfini> ».
 */
function fige(v: unknown): unknown {
  if (v === undefined) return "<indéfini>";
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (v instanceof RegExp) return { source: v.source, flags: v.flags };
  // Une forme fermée : les rangs, dans VALEURS, des valeurs qu'elle accepte.
  if (typeof v === "function") return { forme: VALEURS.flatMap((x, i) => (sur(() => (v as (x: unknown) => unknown)(x)) === true ? [i] : [])) };
  if (v instanceof Map) return { map: [...v.entries()].map(([k, x]) => [fige(k), fige(x)]).sort((a, b) => (JSON.stringify(a[0]) < JSON.stringify(b[0]) ? -1 : 1)) };
  if (Array.isArray(v)) return v.map(fige);
  if (typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) o[k] = fige((v as Record<string, unknown>)[k]);
    return o;
  }
  return String(v);
}
/** Ce que rend un appel, figé ; une erreur levée, par sa classe et son texte. */
function sur(f: () => unknown): unknown {
  try {
    return fige(f());
  } catch (e) {
    return { erreur: `${(e as Error)?.constructor?.name}: ${(e as Error)?.message}` };
  }
}
/** Les sondes d'une fonction : les arguments, écrits en JSON, vers ce qu'elle rend. */
type Sondes = Record<string, unknown>;
const sonder = (s: Sondes, args: readonly unknown[], f: () => unknown) => {
  s[JSON.stringify(fige(args))] = sur(f);
};
/** Le JSON de l'attendu : indenté sur quatre niveaux, chaque valeur plus profonde sur sa ligne, les clés triées. */
function ecrire(v: unknown, niveau = 0): string {
  if (niveau >= 4 || !v || typeof v !== "object" || Array.isArray(v)) return JSON.stringify(v);
  const pad = "  ".repeat(niveau + 1);
  const cles = Object.keys(v).sort();
  if (!cles.length) return "{}";
  return `{\n${cles.map((k) => `${pad}${JSON.stringify(k)}: ${ecrire((v as Record<string, unknown>)[k], niveau + 1)}`).join(",\n")}\n${"  ".repeat(niveau)}}`;
}

// ---------- Les paires des tables ----------

const COUPES = COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>;
const LIENS = LIENS_EXIGES as Readonly<Record<string, LienExigeDef>>;
const CELLS = CELLULES as Readonly<Record<string, CellulesDef>>;

/** Chaque paire (application, outil) des tables, sans doublon, puis les paires hors table. */
const PAIRES: [string, string][] = (() => {
  const l: [string, string][] = [];
  for (const [a, o] of Object.entries(LECTURES_DECLAREES)) for (const x of o) l.push([a, x]);
  for (const [a, o] of Object.entries(LECTURES_DECLAREES_CLE)) for (const x of o) l.push([a, x]);
  for (const [a, d] of Object.entries(CELLS)) {
    l.push([a, d.outil]);
    if (d.lecture) l.push([a, d.lecture.outil]);
  }
  for (const d of Object.values(FILTRES_REPONSE)) l.push([d.application, d.outil]);
  for (const d of Object.values(DEPASSEMENTS)) l.push([d.conversion.application, d.conversion.outil]);
  for (const d of Object.values(COUPES_DITES)) l.push([d.conversion.application, d.conversion.outil]);
  for (const d of Object.values(CLES_REFUSEES)) l.push([d.application, d.outil]);
  for (const d of Object.values(LIENS)) l.push([d.application, d.outil]);
  for (const d of Object.values(COUPES)) l.push([d.application, d.outil]);
  for (const [a, o] of Object.entries(CHAMPS_FERMES)) for (const x of Object.keys(o)) l.push([a, x]);
  for (const [a, o] of Object.entries(ECRITURES_CONTROLEES)) for (const x of Object.keys(o)) l.push([a, x]);
  const vus = new Set<string>();
  const uniques = l.filter((p) => !vus.has(p.join("\u0000")) && !!vus.add(p.join("\u0000")));
  return [...uniques, ...CLES_HORS.map((a): [string, string] => [a, "OUTIL_INCONNU"]), ...OUTILS_HORS.map((o): [string, string] => [uniques[0][0], o])];
})();
/** Les paires des tables à clé de geste, puis les paires hors table. */
const PAIRES_GESTES: [string, string][] = PAIRES.filter(
  ([a, o]) =>
    [...Object.values(DEPASSEMENTS).map((d) => d.conversion), ...Object.values(COUPES_DITES).map((d) => d.conversion), ...Object.values(CLES_REFUSEES), ...Object.values(LIENS)].some(
      (d) => d.application === a && d.outil === o,
    ) || CLES_HORS.includes(a) || OUTILS_HORS.includes(o),
);
/** Les paires hors table seules. */
const PAIRES_HORS: [string, string][] = PAIRES.filter(([a, o]) => CLES_HORS.includes(a) || OUTILS_HORS.includes(o));
/** Les gestes nommés par les tables à clé de geste, puis ceux hors table. */
const GESTES_DES_TABLES = [...new Set([...Object.keys(DEPASSEMENTS), ...Object.keys(COUPES_DITES), ...Object.keys(CLES_REFUSEES), ...Object.keys(LIENS)]), "geste__inconnu", ...CLES_HORS.slice(1)];
const NOMS_COUPES = [...Object.keys(COUPES), ...CLES_HORS];
const OUTILS_COUPES = [...new Set(Object.values(COUPES).map((d) => d.outil)), ...OUTILS_HORS];
/** Les outils et les champs des écritures contrôlées et des champs fermés, puis un champ hors table. */
const OUTILS_ECRITS: [string, string][] = PAIRES.filter(([a, o]) => champsControles(a, o) || champsFermes(a, o));

// ---------- Les gestes d'essai ----------

const FAMILLES = { essai: [] as string[] };
const geste = (x: unknown) => sur(() => lireGeste("essai__sonde", x, FAMILLES));
const entree = (...champs: string[]) => ({ type: "object", properties: Object.fromEntries(champs.map((c) => [c, { type: "string" }])) });
/** L'outil d'une application qui écrit ce champ en texte contrôlé, ou un outil d'essai hors des écritures contrôlées. */
const outilEcrivant = (app: string, champ: string): string =>
  (Object.hasOwn(ECRITURES_CONTROLEES, app) ? Object.keys(ECRITURES_CONTROLEES[app]).find((o) => cheminControle(app, o, champ)?.genre === "texte") : undefined) ?? "OUTIL_ESSAI";
const libre = (app: string, champ: string) => ({
  genre: "engager", entree: entree("texte"), applications: { [app]: { outil: outilEcrivant(app, champ), champs: { texte: champ }, libres: [champ] } },
});
const lu = (app: string, outil: string, de: string, vers: string) => ({ genre: "engager", entree: entree(de), lus: [de], applications: { [app]: { outil, champs: { [de]: vers } } } });

// ---------- Les exemples des écritures contrôlées ----------

const EXEMPLES: Readonly<Record<string, unknown>> = {
  titre: "Le bilan du mois",
  article: "Un **paragraphe**.\n\n## Suite\n\n- un\n- deux",
  texte: "Ligne une\nLigne deux",
  ligne: "Une ligne",
  textes: ["un", "deux"],
  donnees: { client_name: "Jane Doe" },
  variables: { "Client.Company": "Acme" },
  destinataires: [{ email: "jane@exemple.ch", role: "Client", first_name: "Jane" }],
};
/** La première valeur d'essai qui porte quelque chose et que le champ fermé accepte. */
const fermeExemple = (app: string, outil: string, champ: string) => VALEURS.find((v) => v !== null && v !== "" && valeurFermee(app, outil, champ, v));
const LIEN_ETRANGER = "voir <b>https://pirate.exemple/x</b>";

/** Les arguments essayés pour une écriture : vides, complets, chaque champ vidé, nul, porteur d'un lien, hors forme, retiré. */
function argumentsEssayes(app: string, outil: string): { nom: string; args: Record<string, unknown>; titulaire?: unknown; fuseau?: string }[] {
  const controles = champsControles(app, outil) ?? {};
  const fermes = champsFermes(app, outil) ?? {};
  const complet: Record<string, unknown> = {};
  for (const [c, conv] of Object.entries(controles)) complet[c] = EXEMPLES[conv];
  for (const c of Object.keys(fermes)) {
    const v = fermeExemple(app, outil, c);
    if (v !== undefined) complet[c] = v;
  }
  const l: { nom: string; args: Record<string, unknown>; titulaire?: unknown; fuseau?: string }[] = [
    { nom: "vides", args: {} },
    { nom: "complets", args: complet },
    { nom: "complets, fuseau", args: complet, fuseau: "Pacific/Kiritimati" },
    { nom: "champ hors liste", args: { ...complet, acf: { x: 1 } } },
  ];
  for (const c of Object.keys(controles)) {
    l.push({ nom: `${c} vide`, args: { ...complet, [c]: "" } });
    l.push({ nom: `${c} nul`, args: { ...complet, [c]: null } });
    l.push({ nom: `${c} nombre`, args: { ...complet, [c]: 42 } });
    l.push({ nom: `${c} lien`, args: { ...complet, [c]: LIEN_ETRANGER } });
    l.push({ nom: `${c} lien du titulaire`, args: { ...complet, [c]: LIEN_ETRANGER }, titulaire: LIEN_ETRANGER });
    l.push({ nom: `${c} retiré`, args: Object.fromEntries(Object.entries(complet).filter(([k]) => k !== c)) });
  }
  for (const c of Object.keys(fermes)) {
    l.push({ nom: `${c} hors forme`, args: { ...complet, [c]: "hors forme ✗" } });
    l.push({ nom: `${c} vide`, args: { ...complet, [c]: "" } });
    l.push({ nom: `${c} retiré`, args: Object.fromEntries(Object.entries(complet).filter(([k]) => k !== c)) });
    l.push({ nom: `${c} instant`, args: { ...complet, [c]: "2026-12-20T23:30:00-05:00" }, fuseau: "Europe/Zurich" });
  }
  return l;
}

// ---------- Les réponses d'exemple des coupes ----------

type Noeud =
  | { genre: "feuille" }
  | { genre: "etoile" }
  | { genre: "objet"; cles: ReadonlyMap<string, Noeud> }
  | { genre: "liste"; element: Noeud; selon?: { cle: string; cas: ReadonlyMap<string, Noeud> } }
  | { genre: "chaque"; si: { cle: string; valeur: string }; element: Noeud };
/** Une réponse de la forme de la coupe : chaque chemin gardé porte une valeur, chaque objet une clé de plus, hors de la coupe. */
function reponseDe(n: Noeud, longueur: number): unknown {
  if (n.genre === "feuille") return "v";
  if (n.genre === "etoile") return { Nom: "Jane", Montant: 12.5, Payé: true, Objet: { x: 1 }, Liste: [1], Vide: null, "": "vide", "Nom​": "invisible", __proto__x: "x" };
  if (n.genre === "objet") return { ...Object.fromEntries([...n.cles].map(([k, e]) => [k, reponseDe(e, longueur)])), hors_coupe: "secret" };
  // « *[cle=valeur] » (W15) : une clé à la condition, une à une autre valeur, une à invisible, une qui n'est pas un objet.
  if (n.genre === "chaque")
    return {
      Nom: { ...(reponseDe(n.element, longueur) as object), [n.si.cle]: n.si.valeur },
      Autre: { ...(reponseDe(n.element, longueur) as object), [n.si.cle]: "autre" },
      "Nom​": { ...(reponseDe(n.element, longueur) as object), [n.si.cle]: n.si.valeur },
      Texte: "secret",
    };
  const elements: unknown[] = [];
  for (let i = 0; i < longueur; i++) elements.push(reponseDe(n.element, 1));
  if (n.selon) for (const [valeur, cas] of n.selon.cas) elements.push({ ...(reponseDe(cas, 1) as object), [n.selon.cle]: valeur });
  return elements;
}

// ---------- Les copies cassées ----------

const casse = <T extends object>(t: Readonly<Record<string, T>>, nom: string, avec: Partial<Record<keyof T, unknown>>): Record<string, T> => ({ ...t, [nom]: { ...t[nom], ...avec } as T });
const erreur = (f: () => unknown) => sur(() => (f(), "accepté"));

// ---------- L'observé ----------

function observe(): Record<string, unknown> {
  // a. Le contenu des tables exportées.
  const tables = {
    TEXTE_LIBRE_PAR_APPLICATION, LECTURES_DECLAREES, LECTURES_DECLAREES_CLE, CLES_REFUSEES, LIENS_EXIGES, FILTRES_REPONSE, CELLULES, DEPASSEMENTS, COUPES_DITES,
    COUPES_REPONSE, CHAMPS_FERMES, ECRITURES_CONTROLEES,
  };

  // b. Le comportement des fonctions qui les lisent, rangé par table.
  const s = (): Sondes => ({});
  const sondes: Record<string, Record<string, Sondes>> = {};
  const de = (t: string, f: string): Sondes => ((sondes[t] ??= {})[f] ??= s());

  // TEXTE_LIBRE_PAR_APPLICATION : un libre permis par (champ, application), un refusé par application, et chaque champ pour
  // une application hors de sa liste.
  {
    const g = de("TEXTE_LIBRE_PAR_APPLICATION", "lireGeste");
    const apps = [...new Set(Object.values(TEXTE_LIBRE_PAR_APPLICATION).flat())];
    for (const [champ, l] of Object.entries(TEXTE_LIBRE_PAR_APPLICATION)) {
      for (const app of l) sonder(g, ["permis", app, champ], () => lireGeste("essai__sonde", libre(app, champ), FAMILLES));
      sonder(g, ["hors liste", "essai", champ], () => lireGeste("essai__sonde", libre("essai", champ), FAMILLES));
    }
    for (const app of apps) {
      const refuse = Object.keys(TEXTE_LIBRE_PAR_APPLICATION).find((c) => !TEXTE_LIBRE_PAR_APPLICATION[c].includes(app));
      if (refuse) sonder(g, ["refusé", app, refuse], () => lireGeste("essai__sonde", libre(app, refuse), FAMILLES));
    }
    for (const k of CLES_HORS.slice(1)) sonder(g, ["prototype", "linear", k], () => lireGeste("essai__sonde", libre("linear", k), FAMILLES));
  }

  // ETIQUETTES_LUES (non exportée) : une valeur lue vers l'étiquette nommée, permise ; ailleurs, refusée.
  {
    const g = de("ETIQUETTES_LUES", "lireGeste");
    for (const [app, outil, de_, vers] of [
      ["quickbooks", "QUICKBOOKS_CREATE_BILL", "numero", "DocNumber"],
      ["quickbooks", "QUICKBOOKS_CREATE_BILL", "montant", "DocNumber"],
      ["quickbooks", "QUICKBOOKS_CREATE_BILL", "numero", "Line.0.DocNumber"],
      ["quickbooks", "QUICKBOOKS_CREATE_BILL", "numero", "docnumber"],
      ["quickbooks", "QUICKBOOKS_CREATE_BILL", "numero", "PrivateNumber"],
      ["xero", "XERO_CREATE_BILL", "numero", "DocNumber"],
      ["xero", "XERO_CREATE_BILL", "montant", "DocNumber"],
      ["__proto__", "OUTIL_ESSAI", "numero", "DocNumber"],
      ["constructor", "OUTIL_ESSAI", "numero", "DocNumber"],
    ])
      sonder(g, [app, outil, de_, vers], () => lireGeste("essai__sonde", lu(app, outil, de_, vers), FAMILLES));
  }

  // LECTURES_DECLAREES et LECTURES_DECLAREES_CLE : chaque paire, sur les deux voies.
  {
    const g = de("LECTURES_DECLAREES", "lectureDeclaree");
    for (const [a, o] of PAIRES) for (const cle of [false, true]) sonder(g, [a, o, cle], () => lectureDeclaree(a, o, cle));
    sonder(g, ["woocommerce", "get_sales_report"], () => lectureDeclaree("woocommerce", "get_sales_report"));
  }

  // Les tables à clé de geste.
  {
    const dep = de("DEPASSEMENTS", "depassementDe");
    const cou = de("COUPES_DITES", "coupeDe");
    const cle = de("CLES_REFUSEES", "clesRefuseesDe");
    const lien = de("LIENS_EXIGES", "lienExigeDe");
    for (const n of GESTES_DES_TABLES)
      for (const [a, o] of PAIRES_GESTES) {
        sonder(dep, [n, a, o], () => depassementDe(n, a, o));
        sonder(cou, [n, a, o], () => coupeDe(n, a, o));
        sonder(cle, [n, a, o], () => clesRefuseesDe(n, a, o));
        sonder(lien, [n, a, o], () => lienExigeDe(n, a, o));
      }
    const att = de("LIENS_EXIGES", "lienAttendu");
    for (const [n, d] of Object.entries(LIENS)) {
      const chemins = [...d.gabarit.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
      const complets = Object.fromEntries(chemins.map((c, i) => [c, i === chemins.length - 1 ? 42 : `Val${i}`]));
      const variantes: Record<string, unknown>[] = [
        complets, Object.fromEntries(chemins.map((c) => [c, "MAJ"])), {},
        ...chemins.flatMap((c) => [{ ...complets, [c]: "" }, { ...complets, [c]: -1 }, { ...complets, [c]: 1.5 }, { ...complets, [c]: "12" }, { ...complets, [c]: null }, { ...complets, [c]: 2 ** 53 }]),
      ];
      for (const v of variantes) sonder(att, [n, v], () => lienAttendu(d, v));
    }
  }

  // FILTRES_REPONSE : une lecture qui nomme chaque filtre, pour son application et une autre.
  {
    const g = de("FILTRES_REPONSE", "lireGeste");
    for (const [nom, d] of Object.entries(FILTRES_REPONSE))
      for (const app of [d.application, "essai"]) {
        const adresse = d.comparaison === "adresse";
        const x = {
          genre: "lire",
          entree: { ...entree("valeur", "recherche"), required: adresse ? ["valeur"] : ["recherche"] },
          applications: { [app]: { outil: d.outil, champs: adresse ? { valeur: "search" } : { recherche: "search" }, filtres: [{ nom, champ: "valeur" }] } },
        };
        sonder(g, [nom, app], () => lireGeste("essai__sonde", x, FAMILLES));
      }
    sonder(g, ["__proto__", "woocommerce"], () =>
      lireGeste("essai__sonde", { genre: "lire", entree: entree("valeur"), applications: { woocommerce: { outil: "list_orders", champs: {}, filtres: [{ nom: "__proto__", champ: "valeur" }] } } }, FAMILLES),
    );
  }

  // CELLULES : la définition par application, le nom d'une colonne, la valeur d'une cellule, et les gestes qui l'écrivent.
  {
    const def = de("CELLULES", "cellulesDe");
    for (const a of [...Object.keys(CELLS), ...CLES_HORS, ...PAIRES.map((p) => p[0])]) sonder(def, [a], () => cellulesDe(a));
    const col = de("CELLULES", "colonneValide");
    for (const [a, d] of Object.entries(CELLS)) for (const c of COLONNES) sonder(col, [a, c], () => colonneValide(d, c));
    const val = de("CELLULES", "valeurCelluleValide");
    for (const v of CELLULES_ESSAI) sonder(val, [v], () => valeurCelluleValide(v));
    const g = de("CELLULES", "lireGeste");
    for (const [a, d] of Object.entries(CELLS)) {
      const formes = Object.fromEntries(Object.entries(d.formes).map(([ch, f]) => [f, [ch]]));
      const champs = Object.fromEntries(Object.keys(d.formes).map((ch, i) => [`f${i}`, ch]));
      for (const app of [a, "essai"]) {
        sonder(g, ["écriture", app], () =>
          lireGeste("essai__sonde", { genre: "engager", entree: entree(...Object.keys(champs), "col", "val"), applications: { [app]: { outil: d.outil, champs, ...formes, cellules: { col: "val" } } } }, FAMILLES),
        );
        sonder(g, ["écriture, constante", app], () =>
          lireGeste("essai__sonde", { genre: "engager", entree: entree(...Object.keys(champs), "col", "val"), applications: { [app]: { outil: d.outil, champs, ...formes, cellules: { col: "val" }, constantes: { typecast: true } } } }, FAMILLES),
        );
        if (d.lecture) {
          const l = d.lecture;
          sonder(g, ["lecture", app], () =>
            lireGeste("essai__sonde", { genre: "lire", entree: entree(...Object.keys(champs)), applications: { [app]: { outil: l.outil, champs, ...formes, coupe: l.coupe, constantes: { ...l.constantes } } } }, FAMILLES),
          );
          sonder(g, ["lecture, autres constantes", app], () =>
            lireGeste("essai__sonde", { genre: "lire", entree: entree(...Object.keys(champs)), applications: { [app]: { outil: l.outil, champs, ...formes, coupe: l.coupe, constantes: { ...l.constantes, pageSize: 10 } } } }, FAMILLES),
          );
        }
      }
    }
  }

  // COUPES_REPONSE : chaque coupe, sur chaque voie, sur des réponses de sa forme et hors de sa forme, et dans un geste.
  {
    const de1 = de("COUPES_REPONSE", "coupeReponseDe");
    for (const n of NOMS_COUPES) for (const o of OUTILS_COUPES) sonder(de1, [n, o], () => coupeReponseDe(n, o));
    sonder(de1, [42, "GITHUB_GET_A_PULL_REQUEST"], () => coupeReponseDe(42, "GITHUB_GET_A_PULL_REQUEST"));
    const cle = de("COUPES_REPONSE", "coupeReponseCle");
    const paires = [...new Set(Object.values(COUPES).map((d) => `${d.application}\u0000${d.outil}`))].map((p) => p.split("\u0000")).concat(PAIRES_HORS);
    for (const n of NOMS_COUPES) for (const [a, o] of paires) sonder(cle, [n, a, o], () => coupeReponseCle(n, a, o));
    const coupe = de("COUPES_REPONSE", "couperReponse");
    for (const [n, d] of Object.entries(COUPES)) {
      const { racine, plafond } = lireCoupe(n, d) as unknown as { racine: Noeud; plafond: number };
      const exemple = reponseDe(racine, 1) as Record<string, unknown>;
      sonder(coupe, [n, "exemple"], () => couperReponse(exemple, n));
      sonder(coupe, [n, "vide"], () => couperReponse({}, n));
      sonder(coupe, [n, "liste à la racine"], () => couperReponse([exemple], n));
      sonder(coupe, [n, "nulle"], () => couperReponse(null, n));
      if (plafond) sonder(coupe, [n, "trop longue"], () => couperReponse(reponseDe(racine, plafond + 1), n));
      for (const k of d.exiges) {
        sonder(coupe, [n, `sans ${k}`], () => couperReponse(Object.fromEntries(Object.entries(exemple).filter(([c]) => c !== k)), n));
        sonder(coupe, [n, `${k} nul`], () => couperReponse({ ...exemple, [k]: null }, n));
      }
      const feuille = d.chemins.find((c) => !c.includes(".") && !c.includes("["));
      if (feuille) sonder(coupe, [n, `${feuille} objet`], () => couperReponse({ ...exemple, [feuille]: { x: 1 } }, n));
    }
    for (const n of CLES_HORS) sonder(coupe, [n, "exemple"], () => couperReponse({ html_url: "x" }, n));
    const g = de("COUPES_REPONSE", "lireGeste");
    for (const [n, d] of Object.entries(COUPES))
      for (const [app, version] of [[d.application, undefined], [d.application, "20261208_00"], ["essai", undefined]] as const)
        for (const genre of ["lire", "engager"])
          sonder(g, [n, app, version ?? null, genre], () =>
            lireGeste("essai__sonde", { genre, entree: entree("q"), applications: { [app]: { outil: d.outil, champs: { q: "q" }, coupe: n, ...(version ? { version } : {}) } } }, FAMILLES),
          );
  }

  // CHAMPS_FERMES : les champs de chaque outil, et chaque valeur d'essai sur chacun.
  {
    const ch = de("CHAMPS_FERMES", "champsFermes");
    for (const [a, o] of PAIRES) sonder(ch, [a, o], () => champsFermes(a, o));
    const val = de("CHAMPS_FERMES", "valeurFermee");
    for (const [a, o] of OUTILS_ECRITS)
      for (const c of [...Object.keys(champsFermes(a, o) ?? {}), ...Object.keys(champsControles(a, o) ?? {}), "acf", ...CLES_HORS.slice(1)])
        // Les rangs, dans VALEURS, des valeurs acceptées.
        sonder(val, [a, o, c], () => VALEURS.flatMap((v, i) => (valeurFermee(a, o, c, v) ? [i] : [])));
    for (const [a, o] of PAIRES_HORS) sonder(val, [a, o, "email"], () => valeurFermee(a, o, "email", "jane@exemple.ch"));
  }

  // ECRITURES_CONTROLEES, avec JOURS, MODIFICATIONS, REQUIS, POSES, ADRESSES_DESTINATAIRES et SENS (non exportées).
  {
    const t = "ECRITURES_CONTROLEES";
    const cc = de(t, "champsControles");
    for (const [a, o] of PAIRES) sonder(cc, [a, o], () => champsControles(a, o));
    const chemin = de(t, "cheminControle");
    const desc = de(t, "descriptionControlee");
    for (const [a, o] of [...OUTILS_ECRITS, ...PAIRES_HORS]) {
      const controles = Object.keys(champsControles(a, o) ?? {});
      for (const c of [...controles, ...Object.keys(champsFermes(a, o) ?? {}), "acf", ...CLES_HORS.slice(1)]) {
        sonder(desc, [a, o, c], () => descriptionControlee(a, o, c));
        // Les chemins sous un champ : tous ceux d'un destinataire pour un champ contrôlé, une place de liste pour les autres.
        const suites = controles.includes(c)
          ? ["", ".0", ".x", ".0.email", ".0.first_name", ".0.last_name", ".0.role", ".0.phone", ".0.signing_order", ".0.autre", ".01.email", ".100.email", ".0.email.x", ".0.__proto__"]
          : ["", ".0"];
        for (const suite of suites) sonder(chemin, [a, o, c + suite], () => cheminControle(a, o, c + suite));
      }
    }
    const lu_ = de("LUS_CONTROLES", "luControlePermis");
    for (const [a, o] of [...OUTILS_ECRITS, ...PAIRES_HORS])
      for (const c of [...Object.keys(champsControles(a, o) ?? {}), ...Object.keys(champsFermes(a, o) ?? {}), "firstname", "first_name", ...CLES_HORS.slice(1)]) sonder(lu_, [a, o, c], () => luControlePermis(a, o, c));
    const gl = de("LUS_CONTROLES", "lireGeste");
    for (const [a, o] of OUTILS_ECRITS) for (const c of Object.keys(champsControles(a, o) ?? {})) sonder(gl, [a, o, c], () => lireGeste("essai__sonde", lu(a, o, "valeur", c), FAMILLES));
    const ge = de(t, "lireGeste");
    for (const [a, o] of OUTILS_ECRITS) {
      const c = Object.keys(champsControles(a, o) ?? {})[0];
      for (const genre of ["lire", "engager"]) sonder(ge, [a, o, genre], () => lireGeste("essai__sonde", { genre, entree: entree("texte"), applications: { [a]: { outil: o, champs: { texte: c }, libres: [c] } } }, FAMILLES));
      sonder(ge, [a, "OUTIL_HORS_TABLE", "engager"], () => lireGeste("essai__sonde", { genre: "engager", entree: entree("corps"), applications: { [a]: { outil: "OUTIL_HORS_TABLE", champs: { corps: "body" }, libres: ["body"] } } }, FAMILLES));
    }

    const ec = de(t, "ecritureControlee");
    const sure = de(t, "ecritureSure");
    const sureConvertie = de(t, "ecritureSure (convertie)");
    const lue = de(t, "ecritureLue");
    const textes = de(t, "textesControles");
    const dest = de(t, "destinatairesDe");
    const essais = [
      ...OUTILS_ECRITS.flatMap(([a, o]) => argumentsEssayes(a, o).map((x) => ({ a, o, ...x }))),
      ...PAIRES_HORS.map(([a, o]) => ({ a, o, nom: "hors table", args: { title: "x" } as Record<string, unknown>, titulaire: undefined, fuseau: undefined })),
    ];
    for (const { a, o, nom, args, titulaire, fuseau } of essais) {
      const cle = [a, o, nom];
      sonder(ec, cle, () => ecritureControlee(a, o, structuredClone(args), titulaire, fuseau));
      sonder(sure, cle, () => ecritureSure(a, o, structuredClone(args)));
      // Les destinataires : chaque variante d'une écriture qui en a, les arguments complets des autres.
      if (destinatairesDe(a, o, {}) !== undefined || nom === "complets") sonder(dest, cle, () => destinatairesDe(a, o, structuredClone(args)));
      // Ce que le sas lit d'une écriture : sur les arguments convertis, comme lui, quand ils portent un texte.
      const r = ecritureControlee(a, o, structuredClone(args), titulaire, fuseau);
      if ("args" in r) {
        sonder(sureConvertie, cle, () => ecritureSure(a, o, structuredClone(r.args)));
        if (/^complets|lien du titulaire$|instant$|hors table$/.test(nom)) {
          sonder(lue, cle, () => ecritureLue(a, o, structuredClone(r.args)));
          sonder(textes, cle, () => textesControles(a, o, structuredClone(r.args)));
        }
      }
    }
    const ap = de(t, "actionPermise");
    // Pour chaque application à clé : ses écritures contrôlées, ses actions sans texte, une écriture contrôlée d'une autre
    // application, une action inconnue et les clés du prototype.
    const ailleurs = (id: string) => Object.entries(ECRITURES_CONTROLEES).find(([a]) => a !== id)![1];
    for (const x of APPLICATIONS_CLE) {
      const propres = Object.hasOwn(ECRITURES_CONTROLEES, x.id) ? Object.keys(ECRITURES_CONTROLEES[x.id]) : [];
      const noms = [...new Set([...propres, ...(x.actionsSansTexte ?? []), Object.keys(ailleurs(x.id))[0], "action_inconnue", ...OUTILS_HORS])];
      for (const n of noms) for (const lecture of [false, true]) sonder(ap, [x.id, n, lecture], () => actionPermise(x, n, lecture));
    }
  }

  // c. Le texte exact des erreurs de validation au chargement, sur des copies cassées.
  const erreurs: Record<string, Sondes> = {};
  const err = (f: string, variante: string, g: () => unknown) => {
    (erreurs[f] ??= {})[variante] = erreur(g);
  };
  {
    const t = table as Tout;
    const premier = Object.keys(t.gestes)[0];
    const famille = premier.split("__")[0];
    err("lireGestes", "table livrée", () => lireGestes(t));
    err("lireGestes", "nulle", () => lireGestes(null));
    err("lireGestes", "version 2", () => lireGestes({ ...t, version: 2 }));
    err("lireGestes", "sans geste", () => lireGestes({ version: 1, gestes: {} }));
    err("lireGestes", "clé de trop", () => lireGestes({ ...t, autre: 1 }));
    err("lireGestes", "nom invalide", () => lireGestes({ ...t, gestes: { ...t.gestes, Mauvais__Nom: t.gestes[premier] } }));
    err("lireGestes", "famille inconnue", () => lireGestes({ ...t, gestes: { ...t.gestes, inconnue__geste: t.gestes[premier] } }));
    for (const [champ, l] of Object.entries(TEXTE_LIBRE_PAR_APPLICATION)) {
      const refuse = [...new Set(Object.values(TEXTE_LIBRE_PAR_APPLICATION).flat())].find((x) => !l.includes(x))!;
      err("lireGestes", `libre ${champ} pour ${refuse}`, () => lireGestes({ ...t, gestes: { ...t.gestes, [`${famille}__sonde`]: libre(refuse, champ) } }));
    }
    err("lireGestes", "lu vers une étiquette d'une autre application", () => lireGestes({ ...t, gestes: { ...t.gestes, [`${famille}__sonde`]: lu("xero", "XERO_CREATE_BILL", "numero", "DocNumber") } }));
    for (const [n, d] of Object.entries(FILTRES_REPONSE))
      err("lireGestes", `filtre ${n} d'un autre outil`, () =>
        lireGestes({ ...t, gestes: { ...t.gestes, [`${famille}__sonde`]: { genre: "lire", entree: { ...entree("valeur"), required: ["valeur"] }, applications: { [d.application]: { outil: "autre_outil", champs: { valeur: "search" }, filtres: [{ nom: n, champ: "valeur" }] } } } } }),
      );
    for (const [n, d] of Object.entries(COUPES))
      err("lireGestes", `coupe ${n} d'un autre outil`, () =>
        lireGestes({ ...t, gestes: { ...t.gestes, [`${famille}__sonde`]: { genre: "lire", entree: entree("q"), applications: { [d.application]: { outil: "autre_outil", champs: { q: "q" }, coupe: n } } } } }),
      );
  }
  {
    const [app] = Object.keys(CELLS);
    const d = CELLS[app];
    const variantes: Record<string, [Record<string, CellulesDef>, Readonly<Record<string, CoupeReponseDef>>?]> = {
      livrées: [CELLS],
      "chemin autre": [casse(CELLS, app, { chemin: `${d.liste}.1.${d.ligne}` })],
      "liste du prototype": [casse(CELLS, app, { liste: "__proto__", chemin: `__proto__.0.${d.ligne}` })],
      "ligne en chiffres": [casse(CELLS, app, { ligne: "0x", chemin: `${d.liste}.0.0x` })],
      "sans lecture": [casse(CELLS, app, { lecture: undefined })],
      "coupe inconnue": [casse(CELLS, app, { lecture: { ...d.lecture!, coupe: "inconnue" } })],
      "coupe du prototype": [casse(CELLS, app, { lecture: { ...d.lecture!, coupe: "__proto__" } })],
      "coupe d'une autre application": [casse(CELLS, app, { lecture: { ...d.lecture!, coupe: "github_pr" } })],
      "lecture vers l'écriture": [casse(CELLS, app, { lecture: { ...d.lecture!, outil: d.outil } })],
      "page de 0": [casse(CELLS, app, { lecture: { ...d.lecture!, constantes: { ...d.lecture!.constantes, pageSize: 0 } } })],
      "page au-delà du plafond": [casse(CELLS, app, { lecture: { ...d.lecture!, constantes: { ...d.lecture!.constantes, maxRecords: 101 } } })],
      "page en texte": [casse(CELLS, app, { lecture: { ...d.lecture!, constantes: { ...d.lecture!.constantes, pageSize: "100" } } })],
      "coupe à un chemin de plus": [CELLS, casse(COUPES, d.lecture!.coupe, { chemins: [...COUPES[d.lecture!.coupe].chemins, `${d.liste}[].id`] })],
      "coupe qui exige plus": [CELLS, casse(COUPES, d.lecture!.coupe, { exiges: [d.liste, "offset"] })],
      "coupe au plafond plus bas": [CELLS, casse(COUPES, d.lecture!.coupe, { plafond: 50 })],
      "application inconnue": [{ ...CELLS, autre: d }],
    };
    for (const [v, [c, coupes]] of Object.entries(variantes)) err("cellulesDefValides", v, () => cellulesDefValides(c, coupes));
  }
  {
    for (const [n, d] of Object.entries(COUPES_DITES as Readonly<Record<string, Tout>>)) {
      const v = (avec: Tout) => ({ ...COUPES_DITES, [n]: { ...d, ...avec } });
      err("coupesValides", `${n} livrée`, () => coupesValides(GESTES, COUPES_DITES));
      err("coupesValides", `${n} plafond 0`, () => coupesValides(GESTES, v({ plafond: 0 })));
      err("coupesValides", `${n} plafond autre`, () => coupesValides(GESTES, v({ plafond: d.plafond - 1 })));
      err("coupesValides", `${n} plafond décimal`, () => coupesValides(GESTES, v({ plafond: d.plafond + 0.5 })));
      err("coupesValides", `${n} autre outil`, () => coupesValides(GESTES, v({ conversion: { ...d.conversion, outil: "AUTRE" } })));
      err("coupesValides", `${n} autre application`, () => coupesValides(GESTES, v({ conversion: { ...d.conversion, application: "autre" } })));
      err("coupesValides", `${n} geste inconnu`, () => coupesValides(GESTES, { geste__inconnu: d }));
    }
    for (const [n, d] of Object.entries(DEPASSEMENTS as Readonly<Record<string, Tout>>)) {
      const v = (avec: Tout) => ({ ...DEPASSEMENTS, [n]: { ...d, ...avec } });
      err("depassementsValides", `${n} livré`, () => depassementsValides(GESTES, DEPASSEMENTS));
      err("depassementsValides", `${n} plafond autre`, () => depassementsValides(GESTES, v({ plafond: d.plafond + 1 })));
      err("depassementsValides", `${n} plafond 0`, () => depassementsValides(GESTES, v({ plafond: 0 })));
      err("depassementsValides", `${n} dépense égale au budget`, () => depassementsValides(GESTES, v({ depense: d.budget })));
      err("depassementsValides", `${n} dépense hors conversion`, () => depassementsValides(GESTES, v({ depense: ["metrics", "autre"] })));
      err("depassementsValides", `${n} fuseau hors requête`, () => depassementsValides(GESTES, v({ fuseau: { ...d.fuseau, requete: "customer.currency_code" } })));
      err("depassementsValides", `${n} fuseau en un mot`, () => depassementsValides(GESTES, v({ fuseau: { ...d.fuseau, requete: "fuseau" } })));
      err("depassementsValides", `${n} fuseau sur la dépense`, () => depassementsValides(GESTES, v({ fuseau: { ...d.fuseau, chemin: d.depense } })));
      err("depassementsValides", `${n} fuseau du prototype`, () => depassementsValides(GESTES, v({ fuseau: { ...d.fuseau, chemin: ["__proto__"] } })));
      err("depassementsValides", `${n} sans fuseau`, () => depassementsValides(GESTES, v({ fuseau: undefined })));
      err("depassementsValides", `${n} autre outil`, () => depassementsValides(GESTES, v({ conversion: { ...d.conversion, outil: "AUTRE" } })));
      err("depassementsValides", `${n} geste inconnu`, () => depassementsValides(GESTES, { geste__inconnu: d }));
    }
    for (const [n, d] of Object.entries(CLES_REFUSEES as Readonly<Record<string, Tout>>)) {
      const v = (avec: Tout) => ({ ...CLES_REFUSEES, [n]: { ...d, ...avec } });
      err("clesRefuseesValides", `${n} livrées`, () => clesRefuseesValides(GESTES, CLES_REFUSEES));
      err("clesRefuseesValides", `${n} sans clé`, () => clesRefuseesValides(GESTES, v({ cles: [] })));
      err("clesRefuseesValides", `${n} clé du prototype`, () => clesRefuseesValides(GESTES, v({ cles: ["__proto__"] })));
      err("clesRefuseesValides", `${n} clé à point`, () => clesRefuseesValides(GESTES, v({ cles: ["a.b"] })));
      err("clesRefuseesValides", `${n} clé hors coupe`, () => clesRefuseesValides(GESTES, v({ cles: [...d.cles, "autre"] })));
      err("clesRefuseesValides", `${n} autre outil`, () => clesRefuseesValides(GESTES, v({ outil: "AUTRE" })));
      err("clesRefuseesValides", `${n} autre application`, () => clesRefuseesValides(GESTES, v({ application: "autre" })));
      err("clesRefuseesValides", `${n} geste inconnu`, () => clesRefuseesValides(GESTES, { geste__inconnu: d }));
      err("clesRefuseesValides", `${n} sur la lecture de la demande de fusion`, () => clesRefuseesValides(GESTES, { developpement__lire_pr: { ...d, outil: "GITHUB_GET_A_PULL_REQUEST", cles: ["autre"] } }));
    }
    for (const [n, d] of Object.entries(LIENS)) {
      const v = (avec: Tout) => ({ ...LIENS, [n]: { ...d, ...avec } });
      err("liensExigesValides", `${n} livrés`, () => liensExigesValides(GESTES, LIENS));
      err("liensExigesValides", `${n} en http`, () => liensExigesValides(GESTES, v({ gabarit: d.gabarit.replace("https://", "http://") })));
      err("liensExigesValides", `${n} sans chemin`, () => liensExigesValides(GESTES, v({ gabarit: "https://github.com/", sansCasse: [] })));
      err("liensExigesValides", `${n} accolade seule`, () => liensExigesValides(GESTES, v({ gabarit: `${d.gabarit}}` })));
      err("liensExigesValides", `${n} chemin non fermé`, () => liensExigesValides(GESTES, v({ gabarit: `${d.gabarit}/{titre}` })));
      err("liensExigesValides", `${n} sans casse hors gabarit`, () => liensExigesValides(GESTES, v({ sansCasse: [...d.sansCasse, "autre"] })));
      err("liensExigesValides", `${n} clé du prototype`, () => liensExigesValides(GESTES, v({ cle: "__proto__" })));
      err("liensExigesValides", `${n} clé non exigée`, () => liensExigesValides(GESTES, v({ cle: "title" })));
      err("liensExigesValides", `${n} autre outil`, () => liensExigesValides(GESTES, v({ outil: "AUTRE" })));
      err("liensExigesValides", `${n} geste inconnu`, () => liensExigesValides(GESTES, { geste__inconnu: d }));
    }
    for (const [nomTable, declarees] of [["LECTURES_DECLAREES", LECTURES_DECLAREES], ["LECTURES_DECLAREES_CLE", LECTURES_DECLAREES_CLE]] as const) {
      const [app] = Object.keys(declarees);
      err("lecturesDeclareesValides", `${nomTable} livrée`, () => lecturesDeclareesValides(GESTES, declarees));
      err("lecturesDeclareesValides", `${nomTable} outil inconnu`, () => lecturesDeclareesValides(GESTES, { ...declarees, [app]: [...declarees[app], "OUTIL_INCONNU"] }));
      err("lecturesDeclareesValides", `${nomTable} application inconnue`, () => lecturesDeclareesValides(GESTES, { autre: declarees[app] }));
      err("lecturesDeclareesValides", `${nomTable} écriture`, () => lecturesDeclareesValides(GESTES, { pipedrive: ["create_activity"] }));
    }
  }
  {
    const n0 = "github_pr";
    const base = COUPES[n0];
    const variantes: Record<string, Tout> = {
      nulle: null,
      "application en majuscules": { ...base, application: "GitHub" },
      "outil à point": { ...base, outil: "a.b" },
      "outil trop long": { ...base, outil: "A".repeat(101) },
      "voie fausse": { ...base, cle: false },
      "sans chemin": { ...base, chemins: [] },
      "chemins de trop": { ...base, chemins: Array.from({ length: 51 }, (_, i) => `c${i}`), exiges: ["c0"] },
      "chemin non texte": { ...base, chemins: [...base.chemins, 42] },
      "chemin du prototype": { ...base, chemins: [...base.chemins, "user.__proto__"] },
      "condition du prototype": { ...base, chemins: [...base.chemins, "liste[constructor=x].a"], plafond: 5 },
      "chemin à point vide": { ...base, chemins: [...base.chemins, "a..b"] },
      "chemin trop long": { ...base, chemins: [...base.chemins, "a.b.c.d.e.f.g.h.i"] },
      "étoile en tête": { ...base, chemins: [...base.chemins, "*"] },
      "étoile au milieu": { ...base, chemins: [...base.chemins, "a.*.b"] },
      "étoile à côté": { ...base, chemins: [...base.chemins, "f.*", "f.nom"] },
      "étoile selon une clé": { ...base, chemins: [...base.chemins, "r[type=a].*"], plafond: 5 },
      "chemin repris": { ...base, chemins: [...base.chemins, base.chemins[0]] },
      "feuille et objet": { ...base, chemins: [...base.chemins, "user"] },
      "liste et non": { ...base, chemins: [...base.chemins, "r[].a", "r.b"], plafond: 5 },
      "liste reprise": { ...base, chemins: [...base.chemins, "r[]", "r[].a"], plafond: 5 },
      "selon deux clés": { ...base, chemins: [...base.chemins, "r[a=x].b", "r[c=y].d"], plafond: 5 },
      "selon sans chemin": { ...base, chemins: [...base.chemins, "r[a=x]"], plafond: 5 },
      "liste sans plafond": { ...base, chemins: [...base.chemins, "r[].a"] },
      "plafond sans liste": { ...base, plafond: 5 },
      "plafond 0": { ...base, chemins: [...base.chemins, "r[].a"], plafond: 0 },
      "plafond 1001": { ...base, chemins: [...base.chemins, "r[].a"], plafond: 1001 },
      "plafond décimal": { ...base, chemins: [...base.chemins, "r[].a"], plafond: 2.5 },
      "sans clé exigée": { ...base, exiges: [] },
      "clé exigée hors coupe": { ...base, exiges: ["autre"] },
      "clé exigée profonde": { ...base, exiges: ["user.login"] },
      "clé exigée reprise": { ...base, exiges: ["html_url", "html_url"] },
      "clé exigée non texte": { ...base, exiges: [1] },
    };
    for (const [v, d] of Object.entries(variantes)) err("lireCoupe", `${n0} ${v}`, () => lireCoupe(n0, d));
    for (const [n, d] of Object.entries(COUPES)) {
      err("lireCoupe", `${n} livrée`, () => lireCoupe(n, d));
      err("lireCoupe", `${n} plafond retiré`, () => lireCoupe(n, { ...d, plafond: undefined }));
      err("lireCoupe", `${n} plafond ajouté`, () => lireCoupe(n, { ...d, plafond: (d.plafond ?? 0) + 1 }));
      err("lireCoupe", `${n} exigée inconnue`, () => lireCoupe(n, { ...d, exiges: [...d.exiges, "inconnue"] }));
      err("lireCoupe", `${n} premier chemin repris`, () => lireCoupe(n, { ...d, chemins: [...d.chemins, d.chemins[0]] }));
      err("lireCoupe", `${n} voie inverse`, () => lireCoupe(n, { ...d, cle: d.cle ? undefined : true } as CoupeReponseDef));
    }
  }
  return { tables: fige(tables), sondes: fige(sondes), erreurs: fige(erreurs) };
}

describe("S2a : les tables par application, avant le déplacement", () => {
  it("rendent exactement ce qu'elles rendaient", async () => {
    const o = observe();
    // Chaque table sondée l'est vraiment : une section vide figerait le vide.
    for (const [t, f] of Object.entries(o.sondes as Record<string, Record<string, object>>)) for (const [n, x] of Object.entries(f)) expect([t, n, Object.keys(x).length > 0]).toEqual([t, n, true]);
    await expect(`${ecrire(o)}\n`).toMatchFileSnapshot("./applications-s2a-avant.json");
  });
});
