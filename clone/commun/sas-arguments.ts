// Les règles du sas sur ce qui part vers un outil tiers (docs/clone-agent/19-plan-c4-6.md) : le texte des arguments, le refus
// (une donnée sensible, un secret) et le « personnel ». Elles ne lisent aucune base : les valeurs connues sont reçues. Le filtre
// d'un titulaire les compose (src/titulaire/tiers.ts, filtre) ; celui d'une entreprise est à la fin de ce fichier.

import { BORNE_SECRETS, classer, CONCEPTS_A, contientA, contientFormatA, lectureDesSignes, lectures, lectureVocabulaire, motifConcept, motsRecolles } from "../passerelle/src/classes";
import { lisible, nouvelleTable, pseudonymiser } from "../passerelle/src/pseudonymes";
import { normaliser } from "./autonomie";
import { enForme } from "./formes-unicode";
import type { Connu } from "./modele";
import { contientSecret } from "./secrets";

/** Les mots d'un nom d'outil, en majuscules sans accent : « GITHUB_LIST_REPOS », « listRepos », « notes-lire ». */
export const motsDuNom = (nom: string) =>
  nom
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

/** Tout le texte d'arguments, clés comprises. */
export const texteArguments = (v: unknown): string =>
  Array.isArray(v) ? v.map(texteArguments).join("\n") : v && typeof v === "object" ? Object.entries(v).map(([k, w]) => `${k}\n${texteArguments(w)}`).join("\n") : v == null ? "" : String(v);

// Les crochets ôtés : « [ACME] » ne passe pas pour un jeton du sas.
const sansCrochets = (x: string) => x.replace(/[[\]]/g, " ");
// Un argument qui porte du JSON se juge aussi sans ses échappements (« \\nJulie »).
export const lecturesArguments = (x: string) => [...new Set([x, lisible(x)].map(sansCrochets))];

/** Une donnée sensible ou un secret, dans l'une des lectures du texte entier (lecturesArguments). */
export const refusArguments = (entiers: readonly string[]): boolean => entiers.some((t, i) => contientA(t, i > 0) || contientSecret(t));

/**
 * Ce que le sas masquerait avant un modèle, dans les arguments : une valeur connue (`connus`), un format, un nom propre. `texte` :
 * les arguments entiers, `entiers` leurs lectures ; `choix` : voir filtre (src/titulaire/tiers.ts).
 */
export function personnelArguments(texte: string, entiers: readonly string[], connus: Connu[], choix?: { reste: string; valeurs: readonly string[] }): boolean {
  if (lecturesArguments(choix?.reste ?? texte).some((t) => pseudonymiser(t, nouvelleTable(), connus).masques > 0)) return true;
  if (!choix) return false;
  // Le texte entier aussi, ces valeurs seules exemptées : un nom coupé entre deux valeurs (« Doris », « Day ») reste un nom.
  const fixes = new Set(choix.valeurs.map(sansCrochets));
  if (entiers.some((t) => pseudonymiser(t, nouvelleTable(), connus, false, fixes).masques > 0)) return true;
  for (const v of choix.valeurs) {
    const x = sansCrochets(v);
    if (pseudonymiser(x, nouvelleTable(), connus, false, new Set([x])).masques > 0) return true;
  }
  return false;
}

// ---------- Le profil « entreprise » ----------
// L'entreprise tient déjà le dossier : un mot de santé peut lui aller. Tout le reste du refus d'un titulaire vaut pour elle. Le
// code d'un titulaire ne nomme rien de ce qui suit (test/sas-profils.test.ts).

/**
 * Les concepts de santé ouverts pour une entreprise, par leur nom dans CONCEPTS_A (passerelle/src/classes.ts). Une liste fermée :
 * un concept ajouté là-bas naît fermé ici.
 */
export const CONCEPTS_OUVERTS_ENTREPRISE: readonly string[] = [
  "diagnostic", "ordonnance et médicaments", "médical", "médecin", "soignants", "psychologue et psychiatre", "thérapie", "maladie", "allergie",
  "maladies chroniques", "cancer", "santé courante", "dépression et santé mentale", "santé mentale et dépendances", "grossesse", "hospitalisation",
  "séropositivité", "handicap", "affections et examens courants",
];

/** Les motifs des concepts ouverts et des autres : bâtis au premier usage, le Worker d'un titulaire ne les bâtit jamais. */
let motifs: { ouverts: RegExp[]; fermes: RegExp[] } | undefined;
function lesMotifs() {
  const de = (ouverts: boolean) => CONCEPTS_A.filter((c) => CONCEPTS_OUVERTS_ENTREPRISE.includes(c.concept) === ouverts).map((c) => motifConcept(c));
  return (motifs ??= { ouverts: de(true).map((r) => new RegExp(r.source, "gi")), fermes: de(false) });
}

/**
 * La lecture où se cherchent les mots ouverts, et la place de chacun de ses signes dans le texte : celle du vocabulaire
 * (lectureVocabulaire), coupée aussi entre une lettre et un chiffre, pour qu'un numéro collé à un mot (« grossesse_4111… »)
 * s'en sépare. `colle` : sans les traits d'union dans les mots (« anti-dépresseurs »).
 */
function lireOuverts(t: string, colle: boolean): { texte: string; places: number[] } {
  const signes: string[] = [];
  const places: number[] = [];
  const poser = (c: string, i: number) => (signes.push(c), places.push(i));
  const blanc = (i: number) => signes.at(-1) !== " " && poser(" ", i);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (/[\s_]/.test(c)) blanc(i);
    else if (colle && c === "-" && /\p{L}/u.test(t[i - 1] ?? "") && /\p{L}/u.test(t[i + 1] ?? "")) continue;
    else {
      if (/^(?:\p{Ll}\p{Lu}|\p{L}\p{N}|\p{N}\p{L})$/u.test((signes.at(-1) ?? "") + c)) blanc(i);
      poser(/[\u2018\u2019\u02BC\u2032]/.test(c) ? "'" : /[\p{Pd}\u2212]/u.test(c) ? "-" : c, i);
    }
  }
  return { texte: signes.join(""), places };
}

type Plage = [debut: number, fin: number];
/** Les mots et les tournures ouverts d'un texte, à leurs places, avec les « _ » qui les collent au reste. */
function plagesOuvertes(t: string): Plage[] {
  const chercher = (colle: boolean) => {
    const { texte, places } = lireOuverts(t, colle);
    return lesMotifs().ouverts.flatMap((r) => [...texte.matchAll(r)].map((m): Plage => [places[m.index], places[m.index + m[0].length - 1] + 1]));
  };
  const l = chercher(false);
  // Un mot trouvé sans son trait d'union seulement : là où rien ne l'est avec lui, pour ne pas prendre le mot d'à côté.
  if (t.includes("-")) l.push(...chercher(true).filter(([a, b]) => !l.some(([x, y]) => a < y && x < b)));
  const reunies: Plage[] = [];
  for (let [a, b] of l.sort((x, y) => x[0] - y[0])) {
    while (t[a - 1] === "_") a--;
    while (t[b] === "_") b++;
    const d = reunies.at(-1);
    if (d && a <= d[1]) d[1] = Math.max(d[1], b);
    else reunies.push([a, b]);
  }
  return reunies;
}

/** Le texte, chaque plage remplacée par ce que `par` en fait. */
function remplacerPlages(t: string, plages: readonly Plage[], par: (pris: string) => string): string {
  let r = "";
  let ici = 0;
  for (const [a, b] of plages) {
    r += t.slice(ici, a) + par(t.slice(a, b));
    ici = b;
  }
  return r + t.slice(ici);
}

/** Les invisibles que la lecture des détecteurs retire, hors tabulation et fins de ligne (passerelle/src/classes.ts). */
const INVISIBLES = /(?![\t\n\r])[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]/gu;

/**
 * Un texte sans ses mots ouverts. Une tournure ouverte se finit parfois par un mot quelconque (« sevrage aux … »), qui peut
 * commencer une tournure fermée : elle est donc ôtée en entier, puis en gardant ses derniers mots, puis ses premiers.
 */
function sansOuverts(t: string): string[] {
  const plages = plagesOuvertes(t);
  if (!plages.length) return [t];
  const mots = plages.map(([a, b]) => [...t.slice(a, b).matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m): Plage => [a + m.index, a + m.index + m[0].length]));
  const restes = new Set([remplacerPlages(t, plages, () => " ")]);
  let long = 0;
  for (const m of mots) long = Math.max(long, m.length);
  for (let k = 1; k < long; k++) {
    // Les plages réduites à leurs k premiers mots, puis à leurs k derniers : le reste touche ce qui l'entoure, comme dans le texte.
    const debuts = plages.map(([a, b], i): Plage => [a, mots[i].length > k ? mots[i][k][0] : b]);
    const fins = plages.map(([a, b], i): Plage => [mots[i].length > k ? mots[i][mots[i].length - k - 1][1] : a, b]);
    for (const l of [debuts, fins]) {
      const x = remplacerPlages(t, l, () => " ");
      restes.add(remplacerPlages(x, plagesOuvertes(x), () => " "));
    }
  }
  // Un mot de même allure à la place de chacun, pour une tournure fermée qui tient à un nom (« le salaire de … »).
  restes.add(remplacerPlages(t, plages, (x) => (/^_*\p{Lu}/u.test(x) ? "Qq" : "qq")));
  return [...restes];
}

/**
 * Reste-t-il, sans ses mots ouverts, une donnée sensible ou un secret ? Les mots ôtés du texte tel quel, puis de sa lecture
 * signe à signe (un mot accentué, ou coupé par un invisible) ; ce qui reste jugé avec ses « _ », puis sans eux.
 */
function resteFerme(brut: string, lu: boolean): boolean {
  const ferme = (x: string) => contientA(x, lu) || contientSecret(x) || (x.includes("_") && contientA(x.replace(/_/g, " "), lu));
  for (const t of new Set([brut, ...sansOuverts(brut)])) {
    const signes = lectureDesSignes(t, BORNE_SECRETS);
    if (signes === null || sansOuverts(signes).some(ferme)) return true;
  }
  return false;
}

/** Le vocabulaire fermé, ou une donnée qu'un mot ouvert borde, dans un texte dont les formats ont déjà été jugés. */
function vocabulaireFerme(brut: string, lu: boolean): boolean {
  const t = enForme(brut, "NFC");
  // Le texte, ses invisibles lus comme des blancs, et ses mots recollés d'une ligne à l'autre, comme le classement les lit.
  for (const x of new Set([t, t.replace(INVISIBLES, " "), motsRecolles(t), motsRecolles(t, "", true), motsRecolles(t, "-", true)])) {
    const ls = lectures(x);
    if (ls === null) return true;
    const mots = ls.map(lectureVocabulaire);
    // Les concepts fermés sur le texte entier : un mot de santé ôté ne cache pas « ordonnance de protection ».
    if (lesMotifs().fermes.some((r) => mots.some((l) => r.test(l)))) return true;
    // Aucun mot ouvert : le refus d'un titulaire, tel quel.
    if (!plagesOuvertes(x).length && !mots.some((l) => plagesOuvertes(l).length) && contientA(x, lu)) return true;
    if (resteFerme(x, lu)) return true;
  }
  return false;
}

/**
 * Le refus du profil « entreprise », sur les mêmes lectures que celui d'un titulaire : tout format (une carte, un IBAN, un numéro
 * d'assuré, une clé), tout secret, et tout le vocabulaire de classe A hors des concepts ouverts. Un texte que la lecture ne peut
 * pas finir est refusé.
 */
export const refusEntreprise = (entiers: readonly string[]): boolean =>
  entiers.some(
    (t, i) =>
      contientFormatA(t) ||
      contientSecret(t) ||
      // Une carte coupée entre deux cellules, que seul le classement d'un texte sans ses échappements lit.
      (i > 0 && classer([], true, [], [t]).raisons.some((r) => r !== "vocabulaire")) ||
      vocabulaireFerme(t, i > 0),
  );

/**
 * Les mots d'une clé d'argument qui nomment une personne ou sa coordonnée, en français et en anglais, seuls ou collés à un
 * numéro ou à un nom (« patientid »). « nom », « name » et « id » seuls n'y sont pas : ils nomment aussi un soin ou un service.
 */
const DE_PERSONNE = new RegExp(
  "^(?:ID|NO|NUM|NUMERO|NOM|NAME)?(?:" +
    "PERSONNE|PERSON|PATIENTE?|CLIENTE?|CUSTOMER|VISITEUR|VISITEUSE|VISITOR|USAGER|UTILISATEUR|UTILISATRICE|USER|CONTACT|PRENOM|FIRSTNAME|LASTNAME|FULLNAME|SURNAME|" +
    "TELEPHONE|TEL|PHONE|MOBILE|NATEL|WHATSAPP|COURRIEL|EMAIL|MAIL" +
    ")S?(?:ID|NO|NUM|NUMERO|NUMBER|NOM|NAME)?$",
);
/** Une clé nomme-t-elle une personne ? Par un mot, ou par deux qui se suivent (« first_name »), dans chaque lecture de la clé. */
const nommeUnePersonne = (cle: string): boolean =>
  (lectures(cle) ?? ["personne"]).some((l) => {
    const mots = motsDuNom(l);
    return mots.some((m, i) => DE_PERSONNE.test(m) || DE_PERSONNE.test(m + (mots[i + 1] ?? "")));
  });
/** Une clé de personne, à toute profondeur. */
const cleDePersonne = (v: unknown): boolean => !!v && typeof v === "object" && (Array.isArray(v) ? v.some(cleDePersonne) : Object.entries(v).some(([k, w]) => nommeUnePersonne(k) || cleDePersonne(w)));
/** Les clés d'un JSON écrit dans une valeur (« {"patient_id": 12} »). */
const CLE_ECRITE = /"([^"\\]{1,100})"\s*:/g;

/**
 * Un mot du nom d'une personne connue, seul : « Camille Exemple » se désigne aussi par « Exemple ». À partir de trois signes, un
 * mot plus court étant le plus souvent une particule. Lu comme les règles dures lisent le leur (normaliser).
 */
function nommeUnConnu(entiers: readonly string[], connus: readonly Connu[]): boolean {
  const mots = connus.filter((c) => c.genre === "personne" || c.genre === "titulaire").flatMap((c) => normaliser(c.valeur).split(" ")).filter((x) => x.length >= 3);
  return mots.length > 0 && entiers.some((t) => mots.some((x) => ` ${normaliser(t)} `.includes(` ${x} `)));
}

/**
 * Ce qu'un geste d'entreprise peut envoyer : « refus » (refusEntreprise), « personnel » (ce que le sas d'un titulaire masquerait, ou
 * une clé d'argument ou un mot qui nomme une personne) ou « libre ». Des arguments que la lecture ne peut pas finir sont refusés.
 */
export function filtreEntreprise(e: Record<string, unknown>, connus: Connu[]): "refus" | "personnel" | "libre" {
  try {
    const texte = texteArguments(e);
    const entiers = lecturesArguments(texte);
    if (refusEntreprise(entiers)) return "refus";
    if (cleDePersonne(e) || entiers.some((t) => [...t.matchAll(CLE_ECRITE)].some((m) => nommeUnePersonne(m[1])))) return "personnel";
    return nommeUnConnu(entiers, connus) || personnelArguments(texte, entiers, connus) ? "personnel" : "libre";
  } catch {
    return "refus";
  }
}
