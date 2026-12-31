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

/** Ce qui suit une ordonnance de santé : ce qu'elle prescrit, qui la signe, sa date, à qui elle est. Toute autre est fermée. */
const SUITE_ORDONNANCE =
  String.raw`(?:mon|ma|mes|votre|vos|notre|nos|son|sa|ses|leur|un|une|m[ée]de\w*|docteur|dr|dentiste|dermato\w*|gyn[ée]co\w*|ophtalmo\w*|p[ée]diatre|psy\w*|sage-femme|g[ée]n[ée]raliste|sp[ée]cialiste|pharmac\w*|cabinet|` +
  String.raw`m[ée]dic\w*|lunettes?|lentilles?|verres?|semelles?|bas|soins?|kin[ée]\w*|physio\w*|ost[ée]o\w*|massages?|s[ée]ances?|traitements?|cr[èe]mes?|antibio\w*|antal\w*|antid\w*|anti-\w*|pilules?|contracepti\w*|insuline|m[ée]thadone|vaccins?|` +
  String.raw`prises? de sang|sang|analyses?|radio\w*|irm|scanners?|[ée]chograph\w*|examens?|bilans?|renouvellement|sortie|suivi|mois|semaine|jour|ann[ée]e|\d)`;
/**
 * Des tournures qu'un mot de santé commence ou borde et qui n'en parlent pas : une décision de justice, l'identité de genre.
 * Fermées, comme les concepts qui ne sont pas ouverts.
 */
const TOURNURES_FERMEES = new RegExp(
  String.raw`\b(?:p[ée]nale?s?|p[ée]naux|penal[ei]|strafrecht\w*|p[ée]nitentiaires?|ordonnances? (?:judiciaires?|(?:de la |de l'|des |du |de |d')(?!${SUITE_ORDONNANCE}(?!\w))[^\s]+)|` +
    String.raw`(?:le|la|du|au|un|une|les|des|aux|par) juges?|procureure?s?|hospitalisations? (?:d'office|sous contrainte|sans (?:son |mon )?consentement)|` +
    String.raw`(?:th[ée]rapies?|hormonoth[ée]rapies?|traitements?|chirurgies?|op[ée]rations?|parcours) (?:hormona(?:l|le|ux) )?(?:de |d')(?:conversion|transition|r[ée]orientation|r[ée]assignation|r[ée]attribution|affirmation)|` +
    String.raw`(?:r[ée](?:assignation|attribution|orientation)) sexuelle|(?:f[ée]min|mascul|virili)isante?s?|` +
    String.raw`conversion therap\w*|gender[- ](?:reassignment|affirming|transition)|sex (?:change|reassignment)|konversionstherapie\w*|geschlechtsangleich\w*|geschlechtsumwandlung\w*|di (?:conversione|transizione)|riassegnazione (?:di genere|del sesso|sessuale))(?!\w)`,
  "i",
);

/** Les motifs des concepts ouverts et des autres : bâtis au premier usage, le Worker d'un titulaire ne les bâtit jamais. */
let motifs: { ouverts: RegExp[]; fermes: RegExp[] } | undefined;
function lesMotifs() {
  const de = (ouverts: boolean) => CONCEPTS_A.filter((c) => CONCEPTS_OUVERTS_ENTREPRISE.includes(c.concept) === ouverts).map((c) => motifConcept(c));
  return (motifs ??= { ouverts: de(true).map((r) => new RegExp(r.source, "gi")), fermes: [...de(false), TOURNURES_FERMEES] });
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

/** Les mots d'une plage, au plus : « _ » seul en relie davantage, et chacun fait relire le texte. */
const MOTS_PLAGE = 8;
/** Les restes d'un texte à juger, au plus : au-delà, le texte est refusé. */
const RESTES_MAX = 60;

/**
 * Un texte sans ses mots ouverts, ou `null` si une plage a plus de MOTS_PLAGE mots. Une tournure ouverte se finit parfois par un mot quelconque (« sevrage aux … »), qui peut
 * commencer une tournure fermée : elle est donc ôtée en entier, puis en gardant ses derniers mots, puis ses premiers.
 */
function sansOuverts(t: string): string[] | null {
  const plages = plagesOuvertes(t);
  if (!plages.length) return [t];
  const mots = plages.map(([a, b]) => [...t.slice(a, b).matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m): Plage => [a + m.index, a + m.index + m[0].length]));
  const restes = new Set([remplacerPlages(t, plages, () => " ")]);
  let long = 0;
  for (const m of mots) long = Math.max(long, m.length);
  if (long > MOTS_PLAGE) return null;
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
 * signe à signe (un mot accentué, ou coupé par un invisible) ; ce qui reste jugé avec ses « _ », puis sans eux. `juges` : les
 * restes déjà jugés, les mêmes d'une lecture à l'autre.
 */
function resteFerme(brut: string, lu: boolean, juges: Set<string>): boolean {
  const ferme = (x: string) => {
    if (juges.has(x)) return false;
    if (juges.add(x).size > RESTES_MAX) return true;
    return contientA(x, lu) || contientSecret(x) || (x.includes("_") && contientA(x.replace(/_/g, " "), lu));
  };
  const restes = sansOuverts(brut);
  if (restes === null) return true;
  for (const t of new Set([brut, ...restes])) {
    const signes = lectureDesSignes(t, BORNE_SECRETS);
    if (signes === null || (sansOuverts(signes)?.some(ferme) ?? true)) return true;
  }
  return false;
}

/** Le vocabulaire fermé, ou une donnée qu'un mot ouvert borde, dans un texte dont les formats ont déjà été jugés. */
function vocabulaireFerme(brut: string, lu: boolean): boolean {
  const t = enForme(brut, "NFC");
  const juges = new Set<string>();
  // Le texte, ses invisibles lus comme des blancs, et ses mots recollés d'une ligne à l'autre, comme le classement les lit.
  for (const x of new Set([t, t.replace(INVISIBLES, " "), motsRecolles(t), motsRecolles(t, "", true), motsRecolles(t, "-", true)])) {
    const ls = lectures(x);
    if (ls === null) return true;
    const mots = ls.map(lectureVocabulaire);
    // Les concepts fermés sur le texte entier : un mot de santé ôté ne cache pas « ordonnance de protection ».
    if (lesMotifs().fermes.some((r) => mots.some((l) => r.test(l)))) return true;
    // Aucun mot ouvert : le refus d'un titulaire, tel quel.
    if (!plagesOuvertes(x).length && !mots.some((l) => plagesOuvertes(l).length) && contientA(x, lu)) return true;
    if (resteFerme(x, lu, juges)) return true;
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
 * Les mots d'une clé d'argument qui nomment une personne, sa coordonnée ou sa naissance, en quatre langues, seuls ou collés à un
 * numéro ou à un nom (« patientid »). « nom », « name » et « id » seuls n'y sont pas : ils nomment aussi un soin ou un service.
 * Un numéro de dossier ou de rendez-vous n'y est pas non plus : que l'enregistrement soit celui de la personne, seul le serveur
 * de l'entreprise peut le vérifier (docs/clone-agent/31-plan-entreprises.md, section 5).
 */
const CLIENTELE = "PATIENTE?|CLIENTE?|CUSTOMER|USER|MEMBRE|MEMBER|PATIENTEN|PATIENTIN|PATIENTINNEN|KUNDEN?|KUNDIN|KUNDINNEN|PAZIENTE|PAZIENTI|CLIENTI|PACIENTE";
const MOTS_DE_PERSONNE =
  `${CLIENTELE}|PERSONNE|PERSON|PERSONA|VISITEUR|VISITEUSE|VISITOR|USAGER|UTILISATEUR|UTILISATRICE|BENEFICIAIRE|BENEFICIARY|GUEST|BUYER|LOCATAIRE|ABONNEE?|ENFANT|CONJOINTE?|` +
  "ASSUREE?|INSURED|INSURANCENUMBER|AVS|AHV|NSS|SECURITESOCIALE|CODICEFISCALE|PROSPECT|DESTINATAIRE|RECIPIENT|EXPEDITEUR|SENDER|BENUTZER|UTENTE|UTENTI|" +
  "PRENOM|FIRSTNAME|LASTNAME|FULLNAME|SURNAME|NOMFAMILLE|NOMCOMPLET|FAMILYNAME|PSEUDO|HANDLE|VORNAME|NACHNAME|FAMILIENNAME|COGNOME|" +
  "NAISSANCE|NELE|NEELE|ANNIVERSAIRE|BIRTH|BIRTHDATE|BIRTHDAY|DOB|GEBOREN|GEBURTSDATUM|GEBURTSTAG|NASCITA|" +
  "CONTACT|TELEPHONE|TEL|PHONE|MOBILE|PORTABLE|NATEL|TELEFON|TELEFONO|CELLULARE|WHATSAPP|INSTAGRAM|COURRIEL|EMAIL|MAIL|ADRESSE|ADDRESS|INDIRIZZO";
const DE_PERSONNE = new RegExp(
  `^(?:(?:ID|NO|NUM|NUMERO|NOM|NAME|REF|CODE|DOSSIER)?(?:${MOTS_DE_PERSONNE})S?(?:ID|NO|NR|NUM|NUMERO|NUMBER|NUMMER|NOM|NAME|REF|CODE)?S?|(?:LEAD|ACCOUNT|WA|PS|IGS)ID)$`,
);
/** Les mots d'un nom de champ, sans ceux qui les relient (« nom_de_famille »). */
const motsDuChamp = (x: string) => motsDuNom(x).filter((m) => !/^(?:DE|DU|D|OF|DI)$/.test(m));
/** Un mot de personne : seul, ou en deux mots qui se suivent (« first_name »). */
const dePersonne = (mots: readonly string[]): boolean => mots.some((m, i) => DE_PERSONNE.test(m) || DE_PERSONNE.test(m + (mots[i + 1] ?? "")));
/** Un nombre de personnes (« nb_personnes », « guests ») n'en nomme aucune. */
const compte = (mots: readonly string[]): boolean => mots.some((m) => /^(?:NB|NBR|NOMBRE|COUNT|ANZAHL)$/.test(m)) || (mots.length === 1 && /^(?:PERSONNES|PERSONS|PERSONEN|GUESTS)$/.test(mots[0]));
/** Une clé nomme-t-elle une personne, dans une de ses lectures ? */
const nommeUnePersonne = (cle: string): boolean => (lectures(cle) ?? ["personne"]).map(motsDuChamp).some((mots) => !compte(mots) && dePersonne(mots));
/** Une clé de personne, à toute profondeur. */
const cleDePersonne = (v: unknown): boolean => !!v && typeof v === "object" && (Array.isArray(v) ? v.some(cleDePersonne) : Object.entries(v).some(([k, w]) => nommeUnePersonne(k) || cleDePersonne(w)));
/** Les clés d'un JSON écrit dans une valeur (« {"patient_id": 12} »). */
const CLE_ECRITE = /"([^"\\]{1,100})"\s*:/g;

/** Les valeurs d'arguments, à toute profondeur, sans leurs clés. */
const valeursArguments = (v: unknown): string[] => (v && typeof v === "object" ? Object.values(v).flatMap(valeursArguments) : v == null ? [] : [String(v)]);
/** Les clés d'arguments sous le premier niveau. */
const clesProfondes = (v: unknown, profondeur = 0): string[] =>
  v && typeof v === "object" ? Object.entries(v).flatMap(([k, w]) => [...(profondeur > 0 && !Array.isArray(v) ? [k] : []), ...clesProfondes(w, profondeur + 1)]) : [];

/** Un mot de personne puis un numéro annoncé (« client no 12 », « contact id: 48 », « patient : 4821 »). */
const NUMERO_ANNONCE = new RegExp(
  String.raw`(?<![A-Z\d])(?:${MOTS_DE_PERSONNE})S?[\s_'"-]*(?:(?:ID|NO|N°|NR|NUM|NUMERO|NUMBER|NUMMER|REF|CODE)(?![A-Z])[\s.:=#'"°]*[A-Z-]{0,4}\d|[:=#][\s'"]*[A-Z-]{0,4}\d{3})`,
);
/** Un mot de personne suivi d'un numéro, sans rien qui l'annonce : quatre chiffres au moins, et pas une année. */
const NUMERO_NU = new RegExp(String.raw`(?<![A-Z\d])(?:${MOTS_DE_PERSONNE})S?\s+(?!(?:19|20)\d\d(?!\d))\d{4}`);
/** Des noms de produits dont la casse ressemble à celle d'un champ. */
const PRODUITS = /^(?:iphones?|whatsapp)$/i;

/** Une valeur écrit-elle le nom d'un champ de personne (« patient_id », « patientId »), ou le numéro d'une personne ? */
function champEcrit(valeur: string): boolean {
  return (lectures(valeur) ?? ["patient_id"]).some((l) => {
    for (const [mot] of l.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
      const m = motsDuChamp(mot);
      if (m.length > 1 && !PRODUITS.test(mot) && !compte(m) && dePersonne(m)) return true;
    }
    const nu = l.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
    return NUMERO_ANNONCE.test(nu) || NUMERO_NU.test(nu);
  });
}
/** Un filtre en morceaux : une valeur qui n'est qu'un mot de personne, et un numéro dans une autre (« ["patient", "=", 4821] »). */
const SEUL = new RegExp(`^(?:${CLIENTELE})S?$`);
const filtreEnMorceaux = (valeurs: readonly string[]): boolean =>
  valeurs.some((v) => (lectures(v) ?? []).some((l) => SEUL.test(motsDuNom(l).join(" ")))) && valeurs.some((v) => /^\s*(?!(?:19|20)\d\d\s*$)\d{3,}\s*$/.test(v));

/** Les mots d'un nom qui ne désignent personne à eux seuls, sauf en dernière place (« Nguyen Thi Van »). */
const PARTICULES = new Set("de du des la le les di da do dos das del della dello degli van von den der ten ter zu el al of et".split(" "));
/** Un nom collé se cherche au milieu d'autres mots : plus court, il s'y trouverait par hasard. */
const COLLE_MIN = 8;
const sansChiffres = (x: string) => x.replace(/\p{N}+/gu, " ").replace(/ +/g, " ").trim();

/**
 * Le nom d'une personne connue, en entier ou par un seul de ses mots (« Camille Exemple » se désigne aussi par « Exemple »),
 * avec ou sans ses chiffres, ou collé. Lu comme les règles dures lisent le leur (normaliser).
 */
function nommeUnConnu(textes: readonly string[], connus: readonly Connu[]): boolean {
  const noms = connus.filter((c) => c.genre === "personne" || c.genre === "titulaire").map((c) => normaliser(c.valeur).split(" "));
  const seuls = new Set(noms.flatMap((n) => n.filter((x, i) => !PARTICULES.has(x) || i === n.length - 1).flatMap((x) => [x, ...sansChiffres(x).split(" ")])).filter((x) => x.length > 1));
  const colles = noms.filter((n) => n.length > 1).flatMap((n) => [n.join(""), [...n].reverse().join("")]).filter((x) => x.length >= COLLE_MIN);
  if (!seuls.size) return false;
  return textes.flatMap(lecturesArguments).some((v) => {
    const lus = [v, v.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")].map(normaliser);
    const suite = lus[0].replaceAll(" ", "");
    return lus.some((l) => [...l.split(" "), ...sansChiffres(l).split(" ")].some((x) => seuls.has(x))) || colles.some((x) => suite.includes(x));
  });
}

/** Le texte des arguments d'un geste, au plus : une recherche, une date, un service. */
const SIGNES_GESTE = 500;

/**
 * Ce qu'un geste d'entreprise peut envoyer : « refus » (refusEntreprise), « personnel » (ce que le sas d'un titulaire masquerait, ou
 * une clé d'argument ou une valeur qui nomme une personne) ou « libre ». Des arguments trop longs, ou que la lecture ne peut pas
 * finir, sont refusés.
 */
export function filtreEntreprise(e: Record<string, unknown>, connus: Connu[]): "refus" | "personnel" | "libre" {
  try {
    const texte = texteArguments(e);
    if (texte.length > SIGNES_GESTE) return "refus";
    const entiers = lecturesArguments(texte);
    if (refusEntreprise(entiers)) return "refus";
    if (cleDePersonne(e) || entiers.some((t) => [...t.matchAll(CLE_ECRITE)].some((m) => nommeUnePersonne(m[1])))) return "personnel";
    const valeurs = valeursArguments(e);
    return valeurs.some(champEcrit) || filtreEnMorceaux(valeurs) || nommeUnConnu([...valeurs, ...clesProfondes(e)], connus) || personnelArguments(texte, entiers, connus) ? "personnel" : "libre";
  } catch {
    return "refus";
  }
}
