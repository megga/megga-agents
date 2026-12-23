// Le sas de pseudonymisation (docs/clone-agent/12-confidentialite.md, « Le sas »).
//
// Avant un modèle extérieur, chaque donnée qui identifie devient un jeton typé, stable pour la tâche seulement :
// [TITULAIRE] (et [PRENOM_TITULAIRE] pour son prénom seul), [PERSONNE_1] (et [PRENOM_1] pour son prénom seul), [COURRIEL_1], [TELEPHONE_1], [ADRESSE_1],
// [ORGANISATION_1], [NUMERO_1] (un numéro de client, de dossier, de contrat), [LIEN_1] (une adresse web), [VALEUR_1] (une
// valeur entière d'une liste fermée d'outil tiers, listes.ts).
// La table des jetons voyage dans le fil de la tâche, que l'instance garde chiffré ; elle ne sort jamais vers un
// fournisseur. Au retour, chaque jeton reprend sa vraie valeur.
//
// Les valeurs connues de l'instance, celles du détecteur d'entités maison (detecteur.ts, lot C3.3), des formats (courriels,
// téléphones, adresses, codes postaux, liens, numéros) et des règles sur les noms propres et les entreprises.

import type { Connu } from "../../commun/modele";

export interface Table {
  jetons: Record<string, string>;
  compteurs: Record<string, number>;
}

export const nouvelleTable = (): Table => ({ jetons: {}, compteurs: {} });

const GENRES_JETON = "TITULAIRE|PRENOM_TITULAIRE|PERSONNE_\\d+|PRENOM_\\d+|ORGANISATION_\\d+|COURRIEL_\\d+|TELEPHONE_\\d+|ADRESSE_\\d+|NUMERO_\\d+|LIEN_\\d+|VALEUR_\\d+";
const JETON = new RegExp(`\\[(?:${GENRES_JETON})\\]`, "g");
/** La forme d'un jeton neutralisé (« (TITULAIRE) ») : celle qu'un jeton écrit par un tiers prend dans le sas. */
const JETON_NEUTRE = new RegExp(`\\((?:${GENRES_JETON})\\)`);
const DECOUPE = new RegExp(`(${JETON.source})`, "g");
const LETTRE = "\\p{L}\\p{N}";

/** Un texte entrant qui a la forme d'un jeton n'en est pas un : ses crochets deviennent des parenthèses (« (COURRIEL_2) »). */
export const neutraliserJetons = (s: string): string => s.replace(JETON, (j) => `(${j.slice(1, -1)})`);

/**
 * Les accents écrits à part (« e » suivi de son accent) réunis à leur lettre, comme les syllabes du coréen : la forme où le sas
 * cherche. Jamais toute la forme NFC, qui remplace aussi une lettre par sa voisine (le signe kelvin par un « K ») : une autre
 * adresse deviendrait celle d'un contact.
 */
export const composer = (s: string): string => s.replace(/\P{M}\p{M}+|[\u1100-\u11ff]+/gu, (x) => x.normalize("NFC"));

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Le comparateur, créé une fois : localeCompare avec une langue et des options en crée un à chaque appel (vingt fois plus
// lent), pour le même verdict.
const COLLATEUR = new Intl.Collator("fr", { sensitivity: "base" });
const pareil = (a: string, b: string) => COLLATEUR.compare(a, b) === 0;
/** Sans la casse de A à Z, et elle seule : `toLowerCase` et le drapeau « i » rapprochent aussi des lettres d'autres écritures. */
const sansCasse = (s: string) => s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
/** Un lien écrit sans protocole (« exemple.fr/dossier »), quel que soit le genre que le détecteur lui donne. */
const LIEN_NU = /(?<![^\s/])(?=[^\s/]*\/)[^\s/]*?[\p{L}\p{N}]{2}\.[\p{L}\p{N}]/u;
/** Un domaine, une adresse ou un pseudo (« exemple.fr », « julie92 ») : une référence, jamais un nom. */
const REFERENCE = /@|[\p{L}\p{N}]{2}\.[\p{L}\p{N}]|^(?=\S*\d)\S+$/u;
/**
 * Deux valeurs d'un genre sont-elles la même, donc un seul jeton, qui rend la première au retour ? Un nom se reconnaît sans sa
 * casse ni ses accents, comme une organisation, une adresse postale ou un téléphone. Une adresse e-mail, un numéro ou une autre
 * référence, sans sa casse : le titulaire tape « ab12345 » et le mail dit « AB12345 », le modèle doit y voir la même ; à un
 * accent près, c'en est une autre. Le chemin d'un lien distingue aussi la casse.
 */
const memeValeur = (a: string, b: string, genre: string): boolean =>
  genre === "COURRIEL"
    ? sansCasse(a) === sansCasse(b)
    : genre === "LIEN" || LIEN_NU.test(a) || LIEN_NU.test(b)
      ? a === b
      : genre === "NUMERO" || REFERENCE.test(a) || REFERENCE.test(b)
        ? sansCasse(a) === sansCasse(b)
        : pareil(a, b);

/** Un jeton d'une valeur de liste fermée (listes.ts) : lié à sa valeur au signe près, jamais repris par un autre texte. */
const estJetonValeur = (j: string) => j.startsWith("[VALEUR_");

/**
 * Le jeton d'une valeur : celui qu'elle a déjà dans la table, ou un nouveau. Jamais un jeton [VALEUR_n] : « Camille » d'un
 * message reste le titulaire, même si une liste porte « Camille ».
 */
function jetonDe(table: Table, valeur: string, genre: string): string {
  for (const [j, v] of Object.entries(table.jetons)) if (!estJetonValeur(j) && (genre === "TITULAIRE" || j.startsWith(`[${genre}`)) && memeValeur(v, valeur, genre)) return j;
  if (genre === "TITULAIRE") {
    table.jetons["[TITULAIRE]"] ??= valeur;
    return "[TITULAIRE]";
  }
  // [PERSONNE_n] et [PRENOM_n] vont ensemble (le prénom seul d'une personne connue porte son numéro) : aucun des deux ne prend
  // un numéro que l'autre a déjà, sinon un prénom en remplacerait un autre dans la table.
  const autre = genre === "PERSONNE" ? "PRENOM" : genre === "PRENOM" ? "PERSONNE" : null;
  let n = (table.compteurs[genre] ?? 0) + 1;
  while (table.jetons[`[${genre}_${n}]`] !== undefined || (autre && table.jetons[`[${autre}_${n}]`] !== undefined)) n++;
  table.compteurs[genre] = n;
  const j = `[${genre}_${n}]`;
  table.jetons[j] = valeur;
  return j;
}

/** Le texte porte-t-il la forme d'un jeton neutralisé (« (COURRIEL_1) ») ? Un modèle qui lui remettrait ses crochets écrirait un vrai jeton. */
export const porteJetonNeutre = (s: string): boolean => JETON_NEUTRE.test(s);

/**
 * Les jetons des valeurs entières d'une liste fermée d'outil tiers (listes.ts), liés chacun à une seule valeur, au signe près
 * (jamais `pareil`) : le retour rend exactement la valeur de la liste. Une valeur que la table porte déjà telle quelle reprend
 * son jeton, quel qu'il soit (« Atelier Lumen », [ORGANISATION_1] dans un message, l'est aussi dans la liste) ; une autre en
 * prend un neuf, [VALEUR_n], gardé d'un tour à l'autre. Au plus `max` jetons [VALEUR_n] dans la table de la tâche : chacun
 * allonge la table, que chaque texte de la tâche relit ensuite (l'étape 4). Une valeur au-delà n'a pas de jeton : l'appelant
 * la retire de sa liste. `nouveaux` : les jetons posés ici.
 */
export function jetonsDeValeurs(table: Table, valeurs: Iterable<string>, max: number): { jetons: Map<string, string>; nouveaux: [string, string][] } {
  const deja = new Map<string, string>();
  let compte = 0;
  for (const [j, v] of Object.entries(table.jetons)) {
    if (estJetonValeur(j)) compte++;
    // Un jeton d'un autre genre passe devant un [VALEUR_n] de la même valeur.
    if (!deja.has(v) || (estJetonValeur(deja.get(v)!) && !estJetonValeur(j))) deja.set(v, j);
  }
  const jetons = new Map<string, string>();
  const nouveaux: [string, string][] = [];
  for (const v of new Set(valeurs)) {
    const j = deja.get(v);
    if (j) jetons.set(v, j);
    else if (compte < max) {
      const n = (table.compteurs.VALEUR ?? 0) + 1;
      table.compteurs.VALEUR = n;
      const nouveau = `[VALEUR_${n}]`;
      table.jetons[nouveau] = v;
      deja.set(v, nouveau);
      jetons.set(v, nouveau);
      nouveaux.push([nouveau, v]);
      compte++;
    }
  }
  return { jetons, nouveaux };
}

/**
 * L'étape 4 du sas, seule, sur un texte déjà pseudonymisé : chaque valeur de `entrees` y devient son jeton, hors des jetons
 * déjà posés, quelle que soit sa casse ou sa coupure de ligne. Pour des jetons posés après coup (les listes, jugées après les
 * messages) : le contrôle de sortie les cherche ensuite partout. Les plus longues d'abord ; à longueur égale, un [VALEUR_n]
 * après les autres jetons.
 */
export function masquerValeurs(texte: string, entrees: [string, string][]): Resultat {
  let masques = 0;
  let t = texte;
  const ordre = [...entrees].sort((a, b) => b[1].length - a[1].length || Number(estJetonValeur(a[0])) - Number(estJetonValeur(b[0])));
  for (const [j, v] of ordre) {
    if (!v || v.length < 3) continue;
    const motif = new RegExp(`(?<![${LETTRE}])${echapper(composer(v).trim()).replace(/\s+/g, "\\s+")}(?![${LETTRE}])`, "giu");
    t = remplacerHorsJetons(t, motif, () => {
      masques++;
      return j;
    });
  }
  return { texte: t, masques };
}

/** Remplace dans `texte`, hors des jetons déjà posés : seule la forme exacte d'un jeton du sas est épargnée (« [ACME] » ne l'est pas). */
function remplacerHorsJetons(texte: string, motif: RegExp, par: (m: string, ou: number, dans: string) => string): string {
  return texte
    .split(DECOUPE)
    .map((morceau, i) => (i % 2 === 1 ? morceau : morceau.replace(motif, par)))
    .join("");
}

const GENRE_CONNU: Record<Connu["genre"], string> = {
  titulaire: "TITULAIRE",
  personne: "PERSONNE",
  organisation: "ORGANISATION",
  courriel: "COURRIEL",
  telephone: "TELEPHONE",
  adresse: "ADRESSE",
  identifiant: "NUMERO",
};

interface ValeurConnue {
  valeur: string;
  genre: string;
  /** La personne dont `valeur` est le prénom seul. */
  prenomDe?: string;
}

/** Les valeurs connues hors courriels et téléphones, les plus longues d'abord, avec le prénom seul d'une personne connue. */
function valeursConnues(connus: Connu[]): ValeurConnue[] {
  const valeurs: ValeurConnue[] = [];
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "");
    if (valeur.length < 2 || c.genre === "courriel" || c.genre === "telephone") continue;
    valeurs.push({ valeur, genre: GENRE_CONNU[c.genre] });
    const mots = valeur.trim().split(/\s+/);
    if ((c.genre === "personne" || c.genre === "titulaire") && mots.length > 1 && mots[0].length > 2) {
      valeurs.push({ valeur: mots[0], genre: c.genre === "titulaire" ? "TITULAIRE" : "PRENOM", prenomDe: valeur });
    }
  }
  return valeurs.sort((a, b) => b.valeur.length - a.valeur.length);
}

/** Le jeton d'une valeur connue, trouvée dans le texte sous la forme `m`. */
function jetonConnu(table: Table, v: ValeurConnue, m: string): string {
  if (v.genre === "PRENOM" && v.prenomDe) {
    // Le prénom porte le même numéro que la personne : le modèle voit le lien, pas le nom. Une table d'une version d'avant a
    // pu donner ce numéro à un autre prénom : celui-ci en prend alors un neuf.
    const j = jetonDe(table, v.prenomDe, "PERSONNE").replace("PERSONNE", "PRENOM");
    return pareil((table.jetons[j] ??= v.valeur), v.valeur) ? j : jetonDe(table, v.valeur, "PRENOM");
  }
  // Le prénom seul du titulaire a son propre jeton, qui rend le prénom : [TITULAIRE] reste son nom entier. Vu avant lui
  // (une description d'outil, un message qui ne porte que le prénom), il fixerait sinon [TITULAIRE] au prénom pour toute
  // la tâche ; et un homonyme (« Pierre Martin ») ne reçoit jamais le nom de famille du titulaire au retour.
  if (v.genre === "TITULAIRE" && v.prenomDe) {
    table.jetons["[PRENOM_TITULAIRE]"] = v.valeur;
    return "[PRENOM_TITULAIRE]";
  }
  // Une référence garde l'écriture du texte : c'est elle qui repart vers un outil. Un nom, celle que l'instance connaît.
  const reference = v.genre === "NUMERO" || LIEN_NU.test(v.valeur) || REFERENCE.test(v.valeur);
  return jetonDe(table, reference ? m.replace(/\s+/g, " ") : v.valeur, v.genre);
}

// Des mots qui prennent une majuscule sans être des noms de personnes.
const PAS_DES_NOMS = new Set(
  (
    "Bonjour Bonsoir Salut Merci Cordialement Bien Belle Bonne Cher Chère Chers Je Tu Il Elle On Nous Vous Ils Elles Le La Les " +
    "Un Une Des Ce Cette Mon Ma Mes Ton Ta Ses Notre Votre Re Objet Oui Non Lundi Mardi Mercredi Jeudi Vendredi Samedi Dimanche " +
    "Janvier Février Mars Avril Mai Juin Juillet Août Septembre Octobre Novembre Décembre MEGGA Hello Hi Dear Thanks Regards " +
    "Envoie Réponds Rappelle Retiens Préviens Dis Écris Trie Range Peux Pourrais Voici Voilà Mais Et Ou Donc Car Si Quand " +
    "Ensuite Puis Alors Après Avant Aussi Enfin Sinon Pour Dans Sur Avec Sans Then Also"
  ).split(" "),
);

// Un mot à majuscule, dans tout alphabet (« Γιώργος »), composé compris (« Anne-Sophie »).
const MOT_PROPRE = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}?[\\p{Ll}'’]+)*";
// Un titre qui annonce un nom : suivi d'un mot à majuscule (« Dr Martin », « Me Dupont ») ; abrégé avec un point, il
// annonce un nom même écrit sans majuscule (« dr. martin dupont »). Sans point, « M » ou « Me » sont trop courants.
// « M. » ne précède qu'un mot à majuscule : en fin de phrase (« Taille M. Ensuite… »), il n'annonce rien d'autre.
const TITRE = "(?:[Dd]r|[Dd]octeur|[Pp]rof|[Mm]onsieur|[Mm]adame|[Mm]ademoiselle|M\\.|Mme|Mlle|Me|Mr|Mrs|Ms|Herr|Frau)";
const TITRE_POINT = "(?:[Dd]r|[Pp]rof|Mme|Mlle|Me|Mr|Mrs|Ms|Sr|Sra)\\.";
// Une date (jj-mm-aaaa, jj.mm.aaaa) n'est jamais le début d'un téléphone.
const DATE = /^\d{1,2}[-./]\d{1,2}[-./]\d{4}(?!\d)/;

export interface Resultat {
  texte: string;
  masques: number;
}

/**
 * Des valeurs fixes d'une liste déclarée, que les règles des noms propres prennent pour des personnes : les groupes de canaux
 * par défaut de Google Analytics (« Organic Search »), dont le nom est écrit par Google, jamais par un client. Seulement
 * celles de plusieurs mots à majuscule (un mot seul n'est pas masqué). Hors des consignes, et pour la seule règle des mots
 * à majuscule (pseudonymiser, `fixes`) : une valeur connue, un format, un nom collé à elle restent masqués (G1).
 */
export const VALEURS_FIXES: ReadonlySet<string> = new Set([
  "Organic Search", "Paid Search", "Organic Social", "Paid Social", "Organic Video", "Paid Video", "Organic Shopping",
  "Paid Shopping", "Paid Other", "Mobile Push Notifications",
]);

/** Une valeur ramenée à sa forme de comparaison avec `fixes` : espaces ramassés, bords ôtés. */
const ramasser = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Pseudonymise un texte. La table est complétée en place. `consignes` : les consignes du système, où la fin d'une ligne et
 * le début de la suivante (« …Assistant\nWhen you write ») ne font pas un nom ; partout ailleurs (messages, résultats
 * d'outils, dossier du tour), un nom coupé par une ligne (« Julie\nMartin », un e-mail coupé à 72 colonnes) est masqué.
 * `fixes` (G1) : des valeurs d'une liste déclarée (« Last Month »), que la seule règle des mots à majuscule à la suite
 * (l'étape 3) laisse passer quand ce qu'elle prendrait en est une, entière, ou plusieurs une par ligne (une liste
 * d'arguments) ; jamais collée à d'autres mots à majuscule (« Organic Search Martin »). Une liste sans aucun nom : la
 * passerelle n'y met que VALEURS_FIXES, le filtre des outils tiers une seule valeur jugée seule (tiers.ts, choixDe).
 * Jamais pour une valeur connue, un format, une entreprise à forme juridique, un nom après un titre (« Mr. ») ou un mot
 * qui l'annonce (« à »), ni une valeur déjà masquée ailleurs (l'étape 4).
 * `noms` à faux (V1, les descriptions d'outils) : sans les règles sur les noms propres (l'étape 3). Les valeurs connues, celles
 * du détecteur, les formats et les valeurs déjà masquées dans la tâche le restent ; un nom de produit (« Invoice Ninja »,
 * « Google Drive ») n'y est pas pris pour une personne.
 */
export function pseudonymiser(texte: string, table: Table, connus: Connu[], consignes = false, fixes?: ReadonlySet<string>, noms = true): Resultat {
  let masques = 0;
  const compter = (j: string) => {
    masques++;
    return j;
  };
  // Ce que la règle des mots à majuscule prendrait : une valeur fixe entière, ou des valeurs fixes une par ligne. Jamais un
  // jeton : une valeur fixe n'entre pas dans la table, l'étape 4 et le contrôle de sortie (fuite) ne la cherchent pas.
  const fixe = (m: string) => !!fixes?.size && m.split("\n").every((l) => fixes.has(l) && ramasser(l) === l);
  // Un texte entrant qui a la forme d'un jeton (« [COURRIEL_2] » écrit par un tiers) n'en est pas un : ses crochets deviennent
  // des parenthèses. Tout jeton du texte sortant est donc posé ici, et le retour ne ré-identifie que ceux-là.
  let t = neutraliserJetons(texte);

  // 1. Les liens d'abord : leur chemin dit souvent qui (un profil, un dossier partagé), et une adresse e-mail ou un téléphone
  // qu'il porte ne doit pas le couper. « www. » au milieu d'un mot ou d'une adresse e-mail n'en ouvre pas un. Une adresse Google
  // aussi sans protocole, quel que soit son sous-domaine (« docs.google.com/… », « sheets.google.com/… »,
  // « script.google.com/… », bloc G du plan 29), cherchée seulement au début d'un mot pointé : une longue suite « a.a.a… »
  // reste lue en un passage. Sa ponctuation finale reste dehors, comme l'italique qui l'entoure (« _https://…_ ») ; il s'arrête
  // à un échappement resté dans le texte (« …\\nNathan »), pas à une autre barre (« …/julie\\_martin »). Il garde ses accents
  // comme ils sont écrits, réunis à leur lettre partout ailleurs.
  t = remplacerHorsJetons(
    t,
    /(?:https?:\/\/|www\.(?<![a-z\d]www\.)(?<!@[\p{L}\p{N}.-]{0,64}www\.)|(?<![\w.@-])(?:[\w-]+\.)*google\.com\/)(?:[^\s<>"')\]\\]|\\+(?![\\"/bfnrtu]))+/giu,
    (m, ou, dans) => {
      const fin = m.match(dans[ou - 1] === "_" ? /[.,;:!?_]+$/ : /[.,;:!?]+$/)?.[0] ?? "";
      return compter(jetonDe(table, m.slice(0, m.length - fin.length), "LIEN")) + fin;
    },
  );
  t = composer(t);
  //    Puis les courriels et les téléphones, connus ou non : un prénom ne doit pas être remplacé au milieu d'une adresse
  //    (« julie.martin@… »).
  for (const c of connus) {
    const valeur = composer(c.valeur ?? "");
    if ((c.genre !== "courriel" && c.genre !== "telephone") || valeur.length < 3) continue;
    const genre = GENRE_CONNU[c.genre];
    // Le début d'une adresse plus longue (« …@exemple.co » dans « …@exemple.co.uk ») en est une autre, laissée au motif général.
    // Une majuscule (« …@exemple.fr.Julie ») ou une seconde adresse collée ouvrent autre chose : l'adresse connue s'arrête là.
    const suite = c.genre === "courriel" ? `|(?-i:[.-][\\p{Ll}\\p{N}])(?![${LETTRE}._%+-]*@)` : "";
    const motif = new RegExp(`(?<![${LETTRE}._%+-])${echapper(valeur)}(?![${LETTRE}]${suite})`, "giu");
    t = remplacerHorsJetons(t, motif, (m) => (memeValeur(m, valeur, genre) ? compter(jetonDe(table, valeur, genre)) : m));
  }
  // Sans « @ », aucune adresse : le motif n'est pas lancé (il relit chaque mot depuis chacune de ses lettres). Des mots à
  // majuscule collés après une adresse en minuscules (« …@exemple.fr.Merci ») sont ceux de la phrase suivante ; un mot tout en
  // capitales est la fin de l'adresse (« …@exemple.com.BR »).
  if (t.includes("@"))
    t = remplacerHorsJetons(t, /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, (m) => {
      const a = m.match(/^[^@]+@[\p{Ll}\p{N}.-]+\.\p{Ll}{2,}(?=(?:\.\p{Lu}(?:\p{Ll}[\p{L}\p{N}-]*)?)+$)/u)?.[0] ?? m;
      return compter(jetonDe(table, a, "COURRIEL")) + m.slice(a.length);
    });
  // Les téléphones, séparés par des espaces, des points ou des tirets ; « (415) 555-0134 » aussi.
  // Un morceau qui commence par une date garde la date, et la suite est cherchée à nouveau (« le 05-11-2026 06 12 34 56 78 »).
  const telephones = (x: string): string => {
    const tel = /(?<![\w+])(?:(?:\+\d{1,3}|0)[\s.-]?\d(?:[\s.-]?\d){7,11}|\(\d{2,4}\)[\s.-]?\d(?:[\s.-]?\d){6,9})(?![\w])/g;
    let sortie = "";
    let i = 0;
    for (let m = tel.exec(x); m; m = tel.exec(x)) {
      const d = m[0].match(DATE);
      if (d) {
        // La date reste ; la recherche reprend juste après elle.
        sortie += x.slice(i, m.index + d[0].length);
        i = tel.lastIndex = m.index + d[0].length;
        continue;
      }
      sortie += x.slice(i, m.index) + compter(jetonDe(table, m[0], "TELEPHONE"));
      i = m.index + m[0].length;
    }
    return sortie + x.slice(i);
  };
  t = remplacerHorsJetons(t, /[\s\S]+/g, telephones);

  // 2. Les autres valeurs connues de l'instance, les plus longues d'abord ; et le prénom seul d'une personne connue.
  for (const v of valeursConnues(connus)) {
    // Une valeur connue est trouvée même coupée par une ligne (« Claire\nBernard ») : sinon son prénom seul serait masqué.
    const motif = new RegExp(`(?<![${LETTRE}])${echapper(v.valeur.trim()).replace(/\s+/g, "\\s+")}(?![${LETTRE}])`, "giu");
    t = remplacerHorsJetons(t, motif, (m) => compter(jetonConnu(table, v, m)));
  }

  // Les adresses postales.
  t = remplacerHorsJetons(
    t,
    /\b\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.|boulevard|bd|chemin|ch\.|route|impasse|place|all[ée]e|quai)\s+[^\n,.;]{2,60}/giu,
    (m) => compter(jetonDe(table, m, "ADRESSE")),
  );

  // Un code postal et sa ville (« à 69003 Lyon », « CH-1003 Lausanne », en début de ligne ou après une virgule), sur une
  // même ligne ; jamais une année (« 2026 Paris »), ni un nombre au milieu d'une phrase (« 1500 Kunden », « 12500 Euros »).
  t = remplacerHorsJetons(
    t,
    new RegExp(
      `(?:(?<=(?:^|\\n|,)[ \\t]*)|(?<=(?:^|[^${LETTRE}])(?:à|a|au|en|in|nach|zu|de|from|to)[ \\t]+)|(?<![${LETTRE}])(?=(?:CH|F|D|B|L)-))(?:(?:CH|F|D|B|L)-)?(?!(?:19|20)\\d\\d\\b)\\d{4,5}[ \\t]+${MOT_PROPRE}(?:[ \\t-]+${MOT_PROPRE})*`,
      "gu",
    ),
    (m) => compter(jetonDe(table, m, "ADRESSE")),
  );
  // Les numéros annoncés (« n° client 4829173 », « dossier FR-2026-00123 », « réf. AB12345 ») : cinq chiffres au moins, ni
  // un montant (« facture 1250.00 € »), ni une quantité (« commande 150 pièces »). Puis toute suite d'au moins sept chiffres
  // qui n'est ni un téléphone (déjà masqué), ni une date, ni un horodatage.
  const UNITE = "(?:€|eur(?:os?)?|chf|francs?|franken|\\$|usd|%|pi[èe]ces?|unit[ée]s?|st[üu]ck|kg|g|m|km|h|min|jours?|mois)";
  t = remplacerHorsJetons(
    t,
    new RegExp(
      `(?<=(?:\\bn[°º]|\\bno\\.?|\\bnum[ée]ro|\\br[ée]f(?:[ée]rence)?\\.?|\\bdossier|\\bcontrat|\\bclient|\\bfacture|\\bcommande|\\bticket|\\bcompte|\\bpolice|#)\\s*(?:client|dossier|contrat|de\\s+\\w+)?\\s*:?\\s*)(?=(?:[A-Z./-]*\\d){5})(?![\\d\\s]+[.,]\\d{1,2}(?!\\d))[A-Z0-9][A-Z0-9./-]*\\d(?![\\d.,]*\\s*${UNITE}(?![${LETTRE}]))`,
      "giu",
    ),
    (m) => compter(jetonDe(table, m, "NUMERO")),
  );
  t = remplacerHorsJetons(t, /(?<![\p{L}\p{N}./-])\d{7,}(?![\p{L}\p{N}])/gu, (m) => (/^1[5-9]\d{8}(?:\d{3})?$/.test(m) ? m : compter(jetonDe(table, m, "NUMERO"))));
  // Les entreprises à forme juridique (« Atelier Martin SARL », « ACME AG »).
  t = remplacerHorsJetons(
    t,
    new RegExp(`(?:${MOT_PROPRE}|\\p{Lu}{2,})(?:[\\s&-]+(?:${MOT_PROPRE}|\\p{Lu}{2,}))*\\s+(?:SA|SARL|SAS|SASU|EURL|SNC|S[àa]rl|GmbH|AG|Ltd|Inc|LLC|SpA|Srl|BV|NV)\\b`, "gu"),
    (m) => compter(jetonDe(table, m, "ORGANISATION")),
  );

  if (noms) {
    // 3. Les noms propres : deux mots à majuscule ou plus (« Julie Martin »), puis un prénom seul après un mot qui
    //    l'annonce (« à Julie », « Bonjour Paul »). Masquer trop vaut mieux que masquer trop peu.
    t = remplacerHorsJetons(
      t,
      new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE_POINT}\\s*)[\\p{L}'’-]{2,}(?:\\s+(?!(?:et|and|und|y|e|ou|or|de|du|des|le|la|les|est|a)\\b)[\\p{L}'’-]{2,})?`, "gu"),
      (m) => compter(jetonDe(table, m, "PERSONNE")),
    );
    // Un mot courant en tête de phrase (« Taille M. Ensuite… ») n'est pas un nom.
    t = remplacerHorsJetons(t, new RegExp(`(?<=(?:^|[^${LETTRE}])${TITRE}\\s+)${MOT_PROPRE}(?:\\s+${MOT_PROPRE})?`, "gu"), (m) =>
      PAS_DES_NOMS.has(m.split(/\s+/)[0]) ? m : compter(jetonDe(table, m, "PERSONNE")),
    );
    // Dans les consignes, un nom tient sur une ligne (voir plus haut). Le jeton prend le texte tel qu'il est écrit, espaces et
    // retours à la ligne compris, pour que la table ne garde que ce qui est vraiment masqué.
    const ENTRE = consignes ? "[^\\S\\r\\n\\u2028\\u2029]+" : "\\s+";
    t = remplacerHorsJetons(t, new RegExp(`(?<![${LETTRE}])${MOT_PROPRE}(?:${ENTRE}${MOT_PROPRE})+`, "gu"), (m) => {
      const mots = [...m.matchAll(/\S+/g)];
      let i = 0;
      while (i < mots.length && PAS_DES_NOMS.has(mots[i][0])) i++;
      const reste = mots.length - i;
      if (reste === 0 || (reste === 1 && i === 0)) return m;
      const debut = mots[i].index ?? 0;
      if (fixe(m.slice(debut))) return m;
      return m.slice(0, debut) + compter(jetonDe(table, m.slice(debut).replace(/\s+/g, " "), reste >= 2 ? "PERSONNE" : "PRENOM"));
    });
    t = remplacerHorsJetons(
      t,
      new RegExp(`(?<=(?:^|[^${LETTRE}])(?:à|a|de|avec|pour|chez|Bonjour|Salut|Merci|Cher|Chère|Dear|Hi|Hello)\\s+)${MOT_PROPRE}(?![${LETTRE}])`, "gu"),
      (m) => (PAS_DES_NOMS.has(m) ? m : compter(jetonDe(table, m, "PRENOM"))),
    );
  }

  // 4. Une valeur masquée une fois l'est partout, quelle que soit sa casse ou sa coupure de ligne (« Process Automation »
  //    dans un titre, « process automation » plus bas) : le contrôle de sortie (fuite) cherche les mêmes valeurs de la même façon.
  const etape4 = masquerValeurs(t, Object.entries(table.jetons));
  return { texte: etape4.texte, masques: masques + etape4.masques };
}

/** Rend les vraies valeurs. */
export function reidentifier(texte: string, table: Table): string {
  return texte.replace(JETON, (j) => table.jetons[j] ?? j);
}

/**
 * Pseudonymise, ou ré-identifie, toutes les chaînes d'un objet (les entrées d'un outil). `cle` traite ses clés : pour un
 * résultat d'outil, neutraliserJetons (une clé choisie par un tiers, « [COURRIEL_2] », ne passe pas pour un jeton) ; sans elle,
 * les clés restent telles quelles.
 */
export function transformer(v: unknown, f: (s: string) => string, cle?: (k: string) => string): unknown {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => transformer(x, f, cle));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [cle ? cle(k) : k, transformer(x, f, cle)]));
  return v;
}

/** Un échappement JSON. « \\u0000 » reste tel quel : son signe sépare les morceaux (sousEchappements). */
const ECHAPPEMENT = /\\(?:(["\\/bfnrt])|u(?!0000)([\da-fA-F]{4}))/g;
const SIGNES: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
const desechapper = (s: string) => s.replace(ECHAPPEMENT, (_, c?: string, u?: string) => (u ? String.fromCharCode(parseInt(u, 16)) : (SIGNES[c!] ?? c!)));
const echappe = (s: string) => s.search(ECHAPPEMENT) >= 0;
/** Une fin de ligne, une barre qui n'échappe rien (« \\d », une coupure), ou une suite de signes et d'échappements entiers. */
const SUITES = new RegExp(`\\n|\\\\(?!${ECHAPPEMENT.source.slice(2)})|(?:[^\\\\\\n]+|${ECHAPPEMENT.source})+`, "g");
/** Un texte qui porte du JSON, entier ou coupé, et un échappement. Un chemin (« C:\\nathan ») seul n'en est pas un. */
const porteJson = (s: string) => /[[{,]\s*"|"\s*:|\\"/.test(s) && echappe(s);
/** Du JSON dans du JSON : au-delà, le texte reste échappé, et sa lecture bornée. */
const NIVEAUX_JSON = 4;

/**
 * Les morceaux d'un texte entre ses guillemets, chacun lu par `voir` sans ses échappements, puis rendu avec eux (`refaire`) ; un
 * morceau qui porte lui-même du JSON est découpé à son tour. Une chaîne JSON n'a pas de vraie fin de ligne : un morceau échappé
 * qui en a une (la dernière chaîne d'une réponse coupée, et ce qui la suit) est lu ligne à ligne.
 */
function morceler(s: string, voir: (morceau: string, echappe: boolean) => () => string, refaire: (rendu: string, lu: string, brut: string) => string, niveau = NIVEAUX_JSON): () => string {
  if (!niveau || !porteJson(s)) return voir(s, niveau < NIVEAUX_JSON);
  const l = (s.match(/"|\\$|(?:[^"\\]+|\\[\s\S])+/g) ?? [])
    .flatMap((x) => (echappe(x) ? (x.match(SUITES) ?? []) : [x]))
    .map((x): (() => string) => {
      if (x === '"') return () => x;
      if (!echappe(x)) return voir(x, niveau < NIVEAUX_JSON);
      const lu = desechapper(x);
      const rendre = morceler(lu, voir, refaire, niveau - 1);
      return () => refaire(rendre(), lu, x);
    });
  return () => l.map((f) => f()).join("");
}

/** Entre deux morceaux passés ensemble par le sas : aucun de ses motifs ne le traverse (listes.ts, ENTRE_VALEURS). */
const ENTRE_MORCEAUX = "\n\u0000\n";

/**
 * Passe par `f` (le sas) un texte qui peut porter du JSON sans en être : un résultat d'outil tiers dans son enveloppe
 * (src/titulaire/tiers.ts), une réponse coupée. Lu échappé, le « n » d'un « \\n » se collerait au mot qui le suit : un lien, un
 * nom, un téléphone en début de ligne ne se verraient pas. Les morceaux passent ensemble (chaque appel du sas relit toute la
 * table) ; `aPart` : ceux qui étaient échappés dans un second appel, que `f` reconnaît (`echappe`).
 */
export function sousEchappements(texte: string, f: (s: string, echappe: boolean) => string, aPart = false): string {
  if (!porteJson(texte)) return f(texte, false);
  const lots: [string[], string[]] = [[], []];
  const rendre = morceler(
    texte.replaceAll("\u0000", " "),
    (x, echappe) => {
      const lot = lots[aPart && echappe ? 1 : 0];
      const i = lot.push(x) - 1;
      return () => lot[i];
    },
    // Où rien n'est masqué, le morceau revient signe pour signe. Ailleurs, un séparateur de ligne d'Unicode reste écrit par son
    // code : tel quel, il couperait la ligne.
    (rendu, lu, brut) => (rendu === lu ? brut : JSON.stringify(rendu).slice(1, -1).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`)),
  );
  lots.forEach((lot, k) => {
    if (!lot.length) return;
    const rendus = f(lot.join(ENTRE_MORCEAUX), k === 1).split(ENTRE_MORCEAUX);
    lot.splice(0, lot.length, ...(rendus.length === lot.length ? rendus : lot.map((x) => f(x, k === 1))));
  });
  return rendre();
}

/** Un texte tel qu'il se lit, sans les échappements du JSON qu'il porte : pour la classe et le détecteur. Il ne sort jamais. */
export const lisible = (texte: string): string => morceler(texte, (x) => () => x, (x) => x)();

/**
 * Un chemin Windows (« C:\\Users\\nathan », « \\\\serveur\\nathan »), sur sa ligne et hors guillemets. Sa barre peut se lire comme
 * un échappement et prendre une lettre au mot qui la suit : il se lit aussi avec elle. À tout niveau d'échappement, ses barres
 * ont la même longueur ; une autre (la fin de ligne qui le suit) le termine, comme une fin de ligne avant une majuscule.
 */
const CHEMIN = (() => {
  const suite = (n: number) => `\\${n}(?!\\\\|[nrt]\\p{Lu})[^\\\\"\\n]*`;
  return new RegExp(`(?<![${LETTRE}\\\\])(?:[A-Za-z]:(?=(\\\\+))(?:${suite(1)})+|(\\\\+)\\2(?!\\\\)[^\\\\"\\n]+(?:${suite(2)})+)`, "gu");
})();
/** Ses morceaux où une barre peut avoir pris une lettre. */
const chemins = (s: string): string[] => (s.includes("\\") ? (s.match(CHEMIN) ?? []).filter((c) => /\\[bfnrtu]/.test(c)) : []);

/** Masque dans les chemins les valeurs dont une barre a pu prendre la première lettre. */
function masquerChemins(texte: string, valeurs: { valeur: string; jeton: (m: string) => string }[]): Resultat {
  const lus = chemins(texte);
  if (!lus.length) return { texte, masques: 0 };
  let masques = 0;
  let t = lus.join(ENTRE_MORCEAUX);
  for (const { valeur, jeton } of valeurs) {
    const v = composer(valeur).trim();
    if (v.length < 3 || !/^[bfnrtu]/i.test(v)) continue;
    t = remplacerHorsJetons(t, new RegExp(`(?<=\\\\)${echapper(v).replace(/\s+/g, "\\s+")}(?![${LETTRE}])`, "giu"), (m) => {
      masques++;
      return jeton(m);
    });
  }
  if (!masques) return { texte, masques };
  const rendus = t.split(ENTRE_MORCEAUX);
  let i = 0;
  return { texte: texte.replace(CHEMIN, (c) => (/\\[bfnrtu]/.test(c) ? rendus[i++] : c)), masques };
}

/** masquerValeurs sur un texte qui peut porter du JSON ou un chemin. */
export function masquerValeursLues(texte: string, entrees: [string, string][]): Resultat {
  let masques = 0;
  const t = sousEchappements(texte, (x) => {
    const r = masquerValeurs(x, entrees);
    masques += r.masques;
    return r.texte;
  });
  const r = masquerChemins(t, entrees.map(([j, valeur]) => ({ valeur, jeton: () => j })));
  return { texte: r.texte, masques: masques + r.masques };
}

/**
 * pseudonymiser sur un texte qui peut porter du JSON (un résultat tiers dans son enveloppe, une réponse coupée), lu sans ses
 * échappements, ou un chemin. `message` : un texte que le modèle peut avoir à recopier tel quel (« {"titre":"Contrat\\nAlpha"} ») :
 * un nom n'y passe pas une fin de ligne échappée, que le retour ne rendrait pas.
 */
export function pseudonymiserLu(texte: string, table: Table, connus: Connu[], consignes = false, fixes?: ReadonlySet<string>, message = false): Resultat {
  let masques = 0;
  const avant = Object.keys(table.jetons).length;
  const compter = (r: Resultat) => {
    masques += r.masques;
    return r.texte;
  };
  let t = sousEchappements(texte, (x, echappe) => compter(pseudonymiser(x, table, connus, consignes || echappe, fixes)), message);
  // Lu en deux fois, le premier morceau ne connaît pas les valeurs trouvées dans le second.
  const nouveaux = Object.entries(table.jetons).slice(avant);
  if (message && nouveaux.length && porteJson(texte)) t = compter(masquerValeursLues(t, nouveaux));
  if (chemins(t).length)
    t = compter(
      masquerChemins(t, [
        ...valeursConnues(connus).map((v) => ({ valeur: v.valeur, jeton: (m: string) => jetonConnu(table, v, m) })),
        ...Object.entries(table.jetons).map(([j, valeur]) => ({ valeur, jeton: () => j })),
      ]),
    );
  return { texte: t, masques };
}

/** Ce que le détecteur lit d'un texte : sans ses échappements, et ses chemins avec toutes leurs lettres. */
export function lecturesDetecteur(texte: string): string[] {
  const lu = lisible(texte);
  return [lu, ...(lu === texte ? [] : chemins(texte).map((c) => c.replace(/\\+/g, "\\")))];
}

/**
 * Le dernier contrôle avant la sortie : aucune valeur de la table ni aucune valeur connue ne doit apparaître en clair
 * dans ce qui part. Rend la première fuite trouvée (son genre, jamais sa valeur), ou null.
 */
export function fuite(sortantBrut: string, table: Table, connus: Connu[]): string | null {
  // Les échappements JSON (« \\n », « \\" », « \\u00e9 », imbriqués) ne doivent pas cacher un nom collé à eux ou écrit avec eux.
  // Un jeton posé par le sas n'est jamais une fuite : « [LIEN_1] » ne trahit pas « Lien Nguyen ».
  const sortant = composer(
    sortantBrut.replace(/(?<!\\)\\+u([\da-fA-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))).replace(/(?<!\\)\\+[nrt"/]/g, " "),
  )
    // Un chemin aussi avec les lettres que ses barres ont pu prendre.
    .concat("\n", ...chemins(sortantBrut).map((c) => `${composer(c.replace(/\\+/g, " "))}\n`))
    .replace(JETON, " ");
  const valeurs = [...Object.entries(table.jetons).map(([j, v]) => ({ v, g: j })), ...connus.map((c) => ({ v: c.valeur, g: c.genre }))];
  // Le prénom seul d'une personne connue compte aussi.
  for (const c of connus) if (c.genre === "personne" || c.genre === "titulaire") valeurs.push({ v: c.valeur.trim().split(/\s+/)[0], g: c.genre });
  for (const { v, g } of valeurs) {
    if (!v || v.length < 3) continue;
    if (new RegExp(`(?<![${LETTRE}])${echapper(composer(v).trim()).replace(/\s+/g, "\\s+")}(?![${LETTRE}])`, "iu").test(sortant)) return g;
  }
  return null;
}
